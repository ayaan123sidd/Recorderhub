import { createHash, X509Certificate } from 'crypto';
import { inflateRawSync } from 'zlib';

export interface ParsedApkMetadata {
  packageName: string;
  versionCode: number;
  versionName: string;
  minSdkVersion?: number;
  targetSdkVersion?: number;
  hasV1Signature: boolean;
  hasV2OrHigherSignature: boolean;
  isSigned: boolean;
  certSha256?: string;
  certSubject?: string;
  isDebugSigned: boolean;
}

interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_TYPE = 0x0003;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;

const ATTR_ID_MIN_SDK = 0x0101020c;
const ATTR_ID_VERSION_CODE = 0x0101021b;
const ATTR_ID_VERSION_NAME = 0x0101021c;
const ATTR_ID_TARGET_SDK = 0x01010270;

const APK_SIG_V2_BLOCK_ID = 0x7109871a;
const APK_SIG_V3_BLOCK_ID = 0xf05368c0;

function readZipDirectory(buf: Buffer): { entries: ZipEntryMeta[]; cdOffset: number } {
  if (buf.length < 22) {
    throw new Error('File is too small to be a valid APK.');
  }

  // Locate End of Central Directory (EOCD: 0x06054b50)
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        eocdOffset = i;
        break;
      }
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Invalid APK file (ZIP End of Central Directory not found).');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('Corrupted APK file (invalid Central Directory bounds).');
  }

  const entries: ZipEntryMeta[] = [];
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries && cursor + 46 <= cdOffset + cdSize; i++) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Corrupted APK Central Directory entry.');
    }

    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const fileNameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const name = buf.subarray(cursor + 46, cursor + 46 + fileNameLen).toString('utf8');
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  return { entries, cdOffset };
}

function extractZipEntry(buf: Buffer, entry: ZipEntryMeta): Buffer {
  const off = entry.localHeaderOffset;
  if (off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) {
    throw new Error(`Corrupted ZIP local header for ${entry.name}.`);
  }
  const fileNameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const dataStart = off + 30 + fileNameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buf.length) {
    throw new Error(`Truncated APK entry for ${entry.name}.`);
  }

  const slice = buf.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return slice;
  }
  if (entry.compressionMethod === 8) {
    return inflateRawSync(slice);
  }
  throw new Error(`Unsupported compression method (${entry.compressionMethod}) for ${entry.name}.`);
}

function extractFirstCertFromSignerBlock(schemePayload: Buffer): Buffer | undefined {
  // Length-prefixed signers sequence -> first signer -> signedData -> digests -> certificates -> first X.509 cert
  if (schemePayload.length < 16) return undefined;
  const signersSeqLen = schemePayload.readUInt32LE(0);
  if (4 + signersSeqLen > schemePayload.length || signersSeqLen < 8) return undefined;

  const firstSignerLen = schemePayload.readUInt32LE(4);
  if (8 + firstSignerLen > schemePayload.length || firstSignerLen < 8) return undefined;

  const signedDataLen = schemePayload.readUInt32LE(8);
  const signedDataStart = 12;
  const signedDataEnd = signedDataStart + signedDataLen;
  if (signedDataEnd > 8 + firstSignerLen) return undefined;

  let pos = signedDataStart;
  if (pos + 4 > signedDataEnd) return undefined;
  const digestsSeqLen = schemePayload.readUInt32LE(pos);
  pos += 4 + digestsSeqLen;

  if (pos + 4 > signedDataEnd) return undefined;
  const certsSeqLen = schemePayload.readUInt32LE(pos);
  pos += 4;
  if (pos + certsSeqLen > signedDataEnd || certsSeqLen < 4) return undefined;

  const firstCertLen = schemePayload.readUInt32LE(pos);
  pos += 4;
  if (pos + firstCertLen > signedDataEnd || firstCertLen <= 0) return undefined;

  return schemePayload.subarray(pos, pos + firstCertLen);
}

function readApkSigningBlockInfo(buf: Buffer, cdOffset: number): {
  hasV2OrHigherSignature: boolean;
  certSha256?: string;
  certSubject?: string;
} {
  if (cdOffset < 32 || cdOffset > buf.length) {
    return { hasV2OrHigherSignature: false };
  }
  const magic = buf.subarray(cdOffset - 16, cdOffset).toString('ascii');
  if (magic !== 'APK Sig Block 42') {
    return { hasV2OrHigherSignature: false };
  }

  const sizeLow = buf.readUInt32LE(cdOffset - 24);
  const sizeHigh = buf.readUInt32LE(cdOffset - 20);
  if (sizeHigh !== 0) return { hasV2OrHigherSignature: false };

  const blockStart = cdOffset - sizeLow - 8;
  if (blockStart < 0 || blockStart + 8 > cdOffset - 24) {
    return { hasV2OrHigherSignature: false };
  }

  const topSizeLow = buf.readUInt32LE(blockStart);
  const topSizeHigh = buf.readUInt32LE(blockStart + 4);
  if (topSizeLow !== sizeLow || topSizeHigh !== sizeHigh) {
    return { hasV2OrHigherSignature: false };
  }

  let hasV2OrHigherSignature = false;
  let certDer: Buffer | undefined;

  let cursor = blockStart + 8;
  const pairsEnd = cdOffset - 24;
  while (cursor + 12 <= pairsEnd) {
    const pairLenLow = buf.readUInt32LE(cursor);
    const pairLenHigh = buf.readUInt32LE(cursor + 4);
    if (pairLenHigh !== 0 || pairLenLow < 4) break;
    const id = buf.readUInt32LE(cursor + 8);
    const valueStart = cursor + 12;
    const valueEnd = cursor + 8 + pairLenLow;
    if (valueEnd > pairsEnd) break;

    if (id === APK_SIG_V2_BLOCK_ID || id === APK_SIG_V3_BLOCK_ID) {
      hasV2OrHigherSignature = true;
      if (!certDer || id === APK_SIG_V3_BLOCK_ID) {
        const extracted = extractFirstCertFromSignerBlock(buf.subarray(valueStart, valueEnd));
        if (extracted) certDer = extracted;
      }
    }

    cursor = valueEnd;
  }

  if (!certDer) {
    return { hasV2OrHigherSignature };
  }

  const certSha256 = createHash('sha256').update(certDer).digest('hex');
  let certSubject: string | undefined;
  try {
    const x509 = new X509Certificate(certDer);
    certSubject = x509.subject.replace(/\r?\n/g, ', ');
  } catch {
    // Non-fatal if OpenSSL cannot format subject
  }

  return { hasV2OrHigherSignature, certSha256, certSubject };
}

function parseStringPool(buf: Buffer, chunkOffset: number): string[] {
  const headerSize = buf.readUInt16LE(chunkOffset + 2);
  const stringCount = buf.readUInt32LE(chunkOffset + 8);
  const flags = buf.readUInt32LE(chunkOffset + 16);
  const stringsStart = buf.readUInt32LE(chunkOffset + 20);
  const isUtf8 = (flags & 0x00000100) !== 0;

  const offsetsBase = chunkOffset + headerSize;
  const dataBase = chunkOffset + stringsStart;
  const result: string[] = new Array(stringCount);

  for (let i = 0; i < stringCount; i++) {
    const strRelOffset = buf.readUInt32LE(offsetsBase + i * 4);
    let pos = dataBase + strRelOffset;

    if (isUtf8) {
      const c0 = buf[pos++];
      if ((c0 & 0x80) !== 0) pos++;
      let byteLen = buf[pos++];
      if ((byteLen & 0x80) !== 0) {
        byteLen = ((byteLen & 0x7f) << 8) | buf[pos++];
      }
      result[i] = buf.subarray(pos, pos + byteLen).toString('utf8');
    } else {
      let charLen = buf.readUInt16LE(pos);
      pos += 2;
      if ((charLen & 0x8000) !== 0) {
        const low = buf.readUInt16LE(pos);
        pos += 2;
        charLen = ((charLen & 0x7fff) << 16) | low;
      }
      result[i] = buf.subarray(pos, pos + charLen * 2).toString('utf16le');
    }
  }

  return result;
}

function parseBinaryManifest(
  manifestBuf: Buffer
): Omit<ParsedApkMetadata, 'hasV1Signature' | 'hasV2OrHigherSignature' | 'isSigned' | 'certSha256' | 'certSubject' | 'isDebugSigned'> {
  if (manifestBuf.length < 8 || manifestBuf.readUInt16LE(0) !== RES_XML_TYPE) {
    throw new Error('Invalid binary AndroidManifest.xml header.');
  }

  const fileHeaderSize = manifestBuf.readUInt16LE(2);
  const totalSize = manifestBuf.readUInt32LE(4);
  const limit = Math.min(manifestBuf.length, totalSize);

  let strings: string[] = [];
  let resourceIds: number[] = [];

  let packageName = '';
  let versionCode: number | undefined;
  let versionName = '';
  let minSdkVersion: number | undefined;
  let targetSdkVersion: number | undefined;

  let offset = fileHeaderSize;
  while (offset + 8 <= limit) {
    const chunkType = manifestBuf.readUInt16LE(offset);
    const chunkHeaderSize = manifestBuf.readUInt16LE(offset + 2);
    const chunkSize = manifestBuf.readUInt32LE(offset + 4);
    if (chunkSize < 8 || offset + chunkSize > limit) break;

    if (chunkType === RES_STRING_POOL_TYPE) {
      strings = parseStringPool(manifestBuf, offset);
    } else if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      const count = Math.floor((chunkSize - chunkHeaderSize) / 4);
      resourceIds = new Array(count);
      for (let i = 0; i < count; i++) {
        resourceIds[i] = manifestBuf.readUInt32LE(offset + chunkHeaderSize + i * 4);
      }
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE) {
      const bodyOffset = offset + chunkHeaderSize;
      const nameIdx = manifestBuf.readInt32LE(bodyOffset + 4);
      const attrStart = manifestBuf.readUInt16LE(bodyOffset + 8);
      const attrSize = manifestBuf.readUInt16LE(bodyOffset + 10);
      const attrCount = manifestBuf.readUInt16LE(bodyOffset + 12);
      const elementName = nameIdx >= 0 ? strings[nameIdx] : '';

      if (elementName === 'manifest' || elementName === 'uses-sdk') {
        const attrsBase = bodyOffset + attrStart;
        for (let i = 0; i < attrCount; i++) {
          const attrOff = attrsBase + i * attrSize;
          if (attrOff + 20 > offset + chunkSize) break;

          const attrNs = manifestBuf.readInt32LE(attrOff);
          const attrNameIdx = manifestBuf.readInt32LE(attrOff + 4);
          const rawValueIdx = manifestBuf.readInt32LE(attrOff + 8);
          const valueType = manifestBuf[attrOff + 15];
          const valueData = manifestBuf.readInt32LE(attrOff + 16);

          const attrName = attrNameIdx >= 0 ? strings[attrNameIdx] : '';
          const resId = attrNameIdx >= 0 && attrNameIdx < resourceIds.length ? resourceIds[attrNameIdx] : 0;

          if (elementName === 'manifest') {
            if (attrName === 'package' && attrNs === -1) {
              const idx = valueType === 0x03 ? valueData : rawValueIdx;
              if (idx >= 0 && idx < strings.length) packageName = strings[idx];
            } else if (resId === ATTR_ID_VERSION_CODE || attrName === 'versionCode') {
              if (valueType === 0x10 || valueType === 0x11) {
                versionCode = valueData >>> 0;
              }
            } else if (resId === ATTR_ID_VERSION_NAME || attrName === 'versionName') {
              const idx = valueType === 0x03 ? valueData : rawValueIdx;
              if (idx >= 0 && idx < strings.length) {
                versionName = strings[idx];
              } else if (valueType === 0x10 || valueType === 0x11) {
                versionName = String(valueData);
              }
            }
          } else if (elementName === 'uses-sdk') {
            if (resId === ATTR_ID_MIN_SDK || attrName === 'minSdkVersion') {
              if (valueType === 0x10 || valueType === 0x11) minSdkVersion = valueData;
            } else if (resId === ATTR_ID_TARGET_SDK || attrName === 'targetSdkVersion') {
              if (valueType === 0x10 || valueType === 0x11) targetSdkVersion = valueData;
            }
          }
        }
      }
    }

    offset += chunkSize;
  }

  if (!packageName || versionCode === undefined) {
    throw new Error('Could not read package name or versionCode from AndroidManifest.xml.');
  }

  return {
    packageName,
    versionCode,
    versionName: versionName || String(versionCode),
    minSdkVersion,
    targetSdkVersion,
  };
}

/**
 * Inspects an Android APK buffer to extract its true package metadata and verify
 * that it carries an Android signing certificate (v1 JAR or v2/v3 APK Signature Block).
 */
export function inspectApkBuffer(buf: Buffer): ParsedApkMetadata {
  const { entries, cdOffset } = readZipDirectory(buf);
  const manifestEntry = entries.find((e) => e.name === 'AndroidManifest.xml');
  if (!manifestEntry) {
    throw new Error('Invalid APK file: AndroidManifest.xml is missing.');
  }

  const hasCertFile = entries.some((e) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(e.name));
  const hasSfFile = entries.some((e) => /^META-INF\/[^/]+\.SF$/i.test(e.name));
  const hasV1Signature = hasCertFile && hasSfFile;
  const sigInfo = readApkSigningBlockInfo(buf, cdOffset);

  const manifestBuf = extractZipEntry(buf, manifestEntry);
  const manifest = parseBinaryManifest(manifestBuf);

  const isDebugSigned = Boolean(sigInfo.certSubject && /CN=Android Debug/i.test(sigInfo.certSubject));

  return {
    ...manifest,
    hasV1Signature,
    hasV2OrHigherSignature: sigInfo.hasV2OrHigherSignature,
    isSigned: hasV1Signature || sigInfo.hasV2OrHigherSignature,
    certSha256: sigInfo.certSha256,
    certSubject: sigInfo.certSubject,
    isDebugSigned,
  };
}
