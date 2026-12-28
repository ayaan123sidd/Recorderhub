// Splits audio into pieces small enough to upload, without needing ffmpeg.
// Pieces overlap a little so a word at a cut is heard whole in at least one of them.

export type AudioFormat = 'mp3' | 'wav' | 'm4a' | 'webm' | 'ogg' | 'flac' | 'aac' | 'amr' | 'unknown';

export interface AudioChunk {
  data: Buffer;
  /** Where this piece starts in the full recording, in seconds. */
  start: number;
  /** Keep only speech in [keepFrom, keepTo) so overlapping parts are not repeated. */
  keepFrom: number;
  keepTo: number;
}

const OVERLAP_SECONDS = 6;

/** Real format from the file's first bytes; phone recordings often have a wrong extension. */
export function detectFormat(b: Buffer): AudioFormat {
  const ascii = (from: number, to: number) => b.toString('latin1', from, to);
  if (b.length < 12) return 'unknown';
  if (ascii(0, 3) === 'ID3') return 'mp3';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  if (ascii(4, 8) === 'ftyp') return 'm4a';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 4) === 'fLaC') return 'flac';
  if (ascii(0, 5) === '#!AMR') return 'amr';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3';
  return 'unknown';
}

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES = [44100, 48000, 32000];

/** Size and length of the MP3 (Layer III) frame at this offset, or null if there is none. */
function mp3Frame(b: Buffer, i: number): { size: number; seconds: number } | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
  const layer = (b[i + 1] >> 1) & 3; // 1 = Layer III
  const bitrateIndex = b[i + 2] >> 4;
  const rateIndex = (b[i + 2] >> 2) & 3;
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null;
  const mpeg1 = version === 3;
  const kbps = (mpeg1 ? BITRATES_V1_L3 : BITRATES_V2_L3)[bitrateIndex];
  const rate = SAMPLE_RATES[rateIndex] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  const size = Math.floor(((mpeg1 ? 144 : 72) * kbps * 1000) / rate) + ((b[i + 2] >> 1) & 1);
  return { size, seconds: (mpeg1 ? 1152 : 576) / rate };
}

function chunkMp3(b: Buffer, maxBytes: number): AudioChunk[] | null {
  let i = 0;
  if (b.toString('latin1', 0, 3) === 'ID3') {
    i = 10 + ((b[6] & 0x7f) << 21) + ((b[7] & 0x7f) << 14) + ((b[8] & 0x7f) << 7) + (b[9] & 0x7f);
  }
  const offsets: number[] = [];
  const times: number[] = [];
  let time = 0;
  let end = i;
  while (i < b.length - 4) {
    const frame = mp3Frame(b, i);
    // Require a second frame right after, so random bytes are not taken for a frame.
    if (frame && (i + frame.size >= b.length - 4 || mp3Frame(b, i + frame.size))) {
      offsets.push(i);
      times.push(time);
      time += frame.seconds;
      i += frame.size;
      end = Math.min(i, b.length);
    } else {
      i++;
    }
  }
  if (offsets.length === 0) return null;
  return cut(offsets, times, end, time, maxBytes, (from, to) => b.subarray(from, to));
}

function chunkWav(b: Buffer, maxBytes: number): AudioChunk[] | null {
  let i = 12;
  let fmt: Buffer | null = null;
  while (i + 8 <= b.length) {
    const id = b.toString('latin1', i, i + 4);
    const size = b.readUInt32LE(i + 4);
    if (id === 'fmt ') fmt = b.subarray(i, i + 8 + size);
    if (id === 'data' && fmt) {
      const byteRate = fmt.readUInt32LE(16);
      const blockAlign = fmt.readUInt16LE(20) || 1;
      if (!byteRate) return null;
      const start = i + 8;
      const end = Math.min(start + size, b.length);
      const step = Math.max(blockAlign, Math.floor(byteRate / 10 / blockAlign) * blockAlign);
      const offsets: number[] = [];
      const times: number[] = [];
      for (let o = start; o < end; o += step) {
        offsets.push(o);
        times.push((o - start) / byteRate);
      }
      const format = fmt;
      return cut(offsets, times, end, (end - start) / byteRate, maxBytes - format.length - 20, (from, to) => {
        const head = Buffer.alloc(12);
        head.write('RIFF', 0, 'latin1');
        head.writeUInt32LE(4 + format.length + 8 + (to - from), 4);
        head.write('WAVE', 8, 'latin1');
        const dataHead = Buffer.alloc(8);
        dataHead.write('data', 0, 'latin1');
        dataHead.writeUInt32LE(to - from, 4);
        return Buffer.concat([head, format, dataHead, b.subarray(from, to)]);
      });
    }
    i += 8 + size + (size % 2);
  }
  return null;
}

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/**
 * Raw AAC (ADTS), which many phones save with an .m4a name. Transcription services reject it, so the same
 * audio frames are repacked, unchanged, into a real M4A file.
 */
function chunkAac(b: Buffer, maxBytes: number): AudioChunk[] | null {
  const rateIndex = (b[2] >> 2) & 15;
  const rate = AAC_RATES[rateIndex];
  if (!rate) return null;
  const objectType = (b[2] >> 6) + 1;
  const channels = ((b[2] & 1) << 2) | (b[3] >> 6);
  const config = Buffer.from([(objectType << 3) | (rateIndex >> 1), ((rateIndex & 1) << 7) | (channels << 3)]);

  const offsets: number[] = [];
  const frames = new Map<number, { data: Buffer; next: number }>();
  let i = 0;
  let end = 0;
  while (i + 7 <= b.length) {
    const size = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5);
    const header = b[i + 1] & 1 ? 7 : 9;
    if (b[i] !== 0xff || (b[i + 1] & 0xf6) !== 0xf0 || size <= header || i + size > b.length) {
      i++;
      continue;
    }
    offsets.push(i);
    frames.set(i, { data: b.subarray(i + header, i + size), next: i + size });
    i += size;
    end = i;
  }
  if (offsets.length === 0) return null;
  const times = offsets.map((_, n) => (n * 1024) / rate);
  return cut(offsets, times, end, (offsets.length * 1024) / rate, maxBytes, (from, to) =>
    buildM4a(offsets.filter((o) => o >= from && o < to).map((o) => frames.get(o)!.data), config, rate, channels),
  );
}

const u16 = (...values: number[]) => Buffer.from(values.flatMap((v) => [(v >> 8) & 255, v & 255]));
const u32 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => out.writeUInt32BE(v, i * 4));
  return out;
};
const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]);
};

/** Minimal single-track M4A file (ISO 14496-12/14) holding these AAC frames. */
function buildM4a(frames: Buffer[], config: Buffer, rate: number, channels: number): Buffer {
  const duration = frames.length * 1024;
  const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const decoderConfig = Buffer.concat([
    Buffer.from([0x04, 13 + 2 + config.length, 0x40, 0x15, 0, 0, 0]), // AAC audio stream
    u32(0, 0), // bitrates not stated
    Buffer.from([0x05, config.length]),
    config,
  ]);
  const esds = box(
    'esds',
    u32(0),
    Buffer.from([0x03, 3 + decoderConfig.length + 3, 0, 1, 0]),
    decoderConfig,
    Buffer.from([0x06, 1, 2]),
  );
  const mp4a = box('mp4a', u16(0, 0, 0, 1), u32(0, 0), u16(channels || 1, 16, 0, 0), u32(rate * 65536), esds);
  const ftyp = box('ftyp', Buffer.from('M4A ', 'latin1'), u32(0), Buffer.from('M4A mp42isom', 'latin1'));
  const moov = (dataOffset: number) =>
    box(
      'moov',
      box('mvhd', u32(0, 0, 0, rate, duration, 0x10000), u16(0x0100, 0), u32(0, 0), matrix, u32(0, 0, 0, 0, 0, 0, 2)),
      box(
        'trak',
        box('tkhd', u32(7, 0, 0, 1, 0, duration, 0, 0), u16(0, 0, 0x0100, 0), matrix, u32(0, 0)),
        box(
          'mdia',
          box('mdhd', u32(0, 0, 0, rate, duration), u16(0x55c4, 0)),
          box('hdlr', u32(0, 0), Buffer.from('soun', 'latin1'), u32(0, 0, 0), Buffer.from([0])),
          box(
            'minf',
            box('smhd', u32(0, 0)),
            box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
            box(
              'stbl',
              box('stsd', u32(0, 1), mp4a),
              box('stts', u32(0, 1, frames.length, 1024)),
              box('stsc', u32(0, 1, 1, frames.length, 1)),
              box('stsz', u32(0, 0, frames.length, ...frames.map((f) => f.length))),
              box('stco', u32(0, 1, dataOffset)),
            ),
          ),
        ),
      ),
    );
  const dataOffset = ftyp.length + moov(0).length + 8;
  return Buffer.concat([ftyp, moov(dataOffset), box('mdat', ...frames)]);
}

function cut(
  offsets: number[],
  times: number[],
  end: number,
  totalSeconds: number,
  maxBytes: number,
  slice: (from: number, to: number) => Buffer,
): AudioChunk[] | null {
  const chunks: AudioChunk[] = [];
  let first = 0;
  let keepFrom = 0;
  for (;;) {
    let last = first; // exclusive
    while (last < offsets.length && (offsets[last + 1] ?? end) - offsets[first] <= maxBytes) last++;
    if (last === first) return null; // a single frame is over the limit
    const done = last >= offsets.length;
    let next = last;
    while (!done && next > first && times[last] - times[next] < OVERLAP_SECONDS) next--;
    if (!done && next <= first) return null; // pieces would be shorter than the overlap
    const keepTo = done ? Infinity : (times[next] + times[last]) / 2;
    chunks.push({ data: slice(offsets[first], done ? end : offsets[last]), start: times[first], keepFrom, keepTo });
    if (done) return chunks;
    first = next;
    keepFrom = keepTo;
  }
}

/** Returns the pieces to upload, or null if this format cannot be split here. */
export function splitAudio(data: Buffer, format: AudioFormat, maxBytes: number): AudioChunk[] | null {
  if (format === 'aac') return chunkAac(data, maxBytes); // always repacked, even when small
  if (data.length <= maxBytes) return [{ data, start: 0, keepFrom: 0, keepTo: Infinity }];
  if (format === 'mp3') return chunkMp3(data, maxBytes);
  if (format === 'wav') return chunkWav(data, maxBytes);
  return null;
}
