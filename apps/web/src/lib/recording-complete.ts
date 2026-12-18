import { NextResponse } from 'next/server';
import { getAwsConfig, getS3Client } from '@/lib/aws';
import { CallModel } from '@/lib/models';
import { withDbRetry } from '@/lib/db';
import { patchCallInCache } from '@/lib/cache-service';
import { HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';

export function recordingCorsPreflight() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Call-Id',
    },
  });
}

export interface CompleteUploadInput {
  recordingId?: string;
  callId?: string;
  s3Key?: string;
}

export interface CompleteUploadResult {
  ok: boolean;
  status: number;
  body: Record<string, any>;
}

export function parseRecordingTimestamp(str?: string): Date | null {
  if (!str) return null;
  const match14 = str.match(/(?:^|\D)(20\d{12})(?:\D|$)/);
  if (match14) {
    const s = match14[1];
    return new Date(
      Date.UTC(
        parseInt(s.slice(0, 4), 10),
        parseInt(s.slice(4, 6), 10) - 1,
        parseInt(s.slice(6, 8), 10),
        parseInt(s.slice(8, 10), 10),
        parseInt(s.slice(10, 12), 10),
        parseInt(s.slice(12, 14), 10),
      ),
    );
  }
  const matchEpoch = str.match(/(?:^|\D)(1[6789]\d{11})(?:\D|$)/);
  if (matchEpoch) {
    const ms = Number(matchEpoch[1]);
    if (!isNaN(ms) && ms > 1000000000000) return new Date(ms);
  }
  return null;
}

const parseTimestamp = parseRecordingTimestamp;

function buildPhoneRegex(digits: string): RegExp {
  const clean = digits.replace(/\D/g, '').slice(-10);
  return new RegExp(clean.split('').join('\\s*') + '$');
}

export function buildS3CandidateKeys(recordingId: string, preferredKey?: string | null): string[] {
  const keys: string[] = [];
  if (preferredKey) keys.push(preferredKey);
  if (!recordingId) return keys;

  const parts = recordingId.split('_');
  const agentPrefix1 = parts.length >= 2 ? parts.slice(0, 2).join('_') : '';
  const agentPrefix2 = parts.length >= 1 ? parts[0] : '';

  const exts = ['webm', 'mp3', 'm4a', 'wav', '3gp', ''];
  if (agentPrefix1) {
    for (const ext of exts) {
      keys.push(ext ? `recordings/${agentPrefix1}/${recordingId}.${ext}` : `recordings/${agentPrefix1}/${recordingId}`);
    }
  }
  if (agentPrefix2 && agentPrefix2 !== agentPrefix1) {
    for (const ext of exts) {
      keys.push(ext ? `recordings/${agentPrefix2}/${recordingId}.${ext}` : `recordings/${agentPrefix2}/${recordingId}`);
    }
  }
  for (const ext of exts) {
    keys.push(ext ? `recordings/${recordingId}.${ext}` : `recordings/${recordingId}`);
  }
  keys.push(`${recordingId}.webm`, `${recordingId}.mp3`, `${recordingId}.m4a`);
  return Array.from(new Set(keys));
}

export async function findAndVerifyS3Object(
  s3Info: NonNullable<ReturnType<typeof getS3Client>>,
  recordingId: string,
  preferredKey?: string | null,
): Promise<{ key: string; contentType?: string; contentLength?: number } | null> {
  const candidates = buildS3CandidateKeys(recordingId, preferredKey);
  for (const key of candidates) {
    try {
      const head = await s3Info.client.send(new HeadObjectCommand({ Bucket: s3Info.bucket, Key: key }));
      if ((head.ContentLength ?? 0) > 0) {
        return { key, contentType: head.ContentType, contentLength: head.ContentLength };
      }
    } catch {
      // candidate key not present
    }
  }

  // Prefix fallback by counselor folder + last 10 phone digits
  const parts = (recordingId || '').split('_');
  const agentPrefix = parts.length >= 2 ? parts.slice(0, 2).join('_') : parts[0] || '';
  const digits = (recordingId || '').replace(/\D/g, '');
  const cleanDigits = digits.length >= 10 ? digits.slice(-10) : '';
  if (agentPrefix && cleanDigits) {
    try {
      const listRes = await s3Info.client.send(
        new ListObjectsV2Command({
          Bucket: s3Info.bucket,
          Prefix: `recordings/${agentPrefix}/`,
          MaxKeys: 50,
        }),
      );
      const matched = listRes.Contents?.find((o) => o.Key && o.Key.includes(cleanDigits) && (o.Size ?? 0) > 0);
      if (matched?.Key) {
        const head = await s3Info.client.send(new HeadObjectCommand({ Bucket: s3Info.bucket, Key: matched.Key }));
        return { key: matched.Key, contentType: head.ContentType, contentLength: head.ContentLength };
      }
    } catch {
      // ignore listing fallback error
    }
  }
  return null;
}

/**
 * Shared recording completion handler used by both `/api/v1/recordings/upload-complete`
 * and `/api/v1/recordings/[id]/upload-complete`.
 * Verifies the uploaded audio object exists in MinIO/S3 before marking COMPLETED.
 */
export async function completeRecordingUpload(input: CompleteUploadInput): Promise<CompleteUploadResult> {
  const { recordingId, callId, s3Key } = input;
  if (!recordingId && !callId) {
    return { ok: false, status: 400, body: { success: false, message: 'recordingId or callId is required' } };
  }

  const audioUrl = `/api/v1/recordings/${recordingId || callId}/audio`;
  const targetDate = parseTimestamp(recordingId) || parseTimestamp(callId);
  const escapedRecordingId = recordingId
    ? String(recordingId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    : 'NONE';

  // 1. Locate target Call document cleanly without rejecting WhatsApp Web records
  const existingCall = await withDbRetry(async () => {
    const orClauses: any[] = [];
    if (callId) {
      orClauses.push({ idempotencyKey: callId });
      if (/^[0-9a-fA-F]{24}$/.test(callId)) {
        orClauses.push({ _id: callId });
      }
    }
    if (recordingId) {
      orClauses.push({ idempotencyKey: recordingId });
      orClauses.push({ audioUrl: { $regex: escapedRecordingId } });
      orClauses.push({ s3Key: { $regex: escapedRecordingId } });
    }
    if (s3Key) {
      orClauses.push({ s3Key });
    }

    let doc = orClauses.length > 0
      ? await (CallModel as any).findOne({ $or: orClauses }).sort({ createdAt: -1 }).lean().exec()
      : null;

    // Fallback matching by 10-digit phone number + narrow timestamp window
    if (!doc) {
      const targetStr = recordingId || callId || '';
      const digitsOnly = targetStr.replace(/\D/g, '');
      const cleanDigits = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';
      if (cleanDigits.length === 10) {
        const isWa = Boolean(
          (callId && /^WA_/i.test(callId)) || (recordingId && /^WA_/i.test(recordingId)),
        );
        const query: any = {
          phoneNumber: { $regex: buildPhoneRegex(cleanDigits) },
          $or: [
            { recordingStatus: { $in: ['PENDING_UPLOAD', 'PENDING', 'NONE', 'FAILED'] } },
            { audioUrl: { $exists: false } },
            { audioUrl: null },
          ],
        };
        if (isWa) {
          query.channel = { $in: ['WHATSAPP', 'WHATSAPP_WEB'] };
        }
        if (targetDate) {
          query.startTime = {
            $gte: new Date(targetDate.getTime() - 180000),
            $lte: new Date(targetDate.getTime() + 180000),
          };
        }
        doc = await (CallModel as any).findOne(query).sort({ startTime: -1, createdAt: -1 }).lean().exec();
      }
    }
    return doc;
  });

  if (!existingCall) {
    return {
      ok: false,
      status: 409,
      body: {
        success: false,
        code: 'CALL_NOT_FOUND',
        message: 'Call record not yet synchronized; keep recording queued and retry after metadata sync.',
      },
    };
  }

  // 2. Verify actual object exists in MinIO / S3 when object storage is configured
  let resolvedS3Key = s3Key || existingCall.s3Key || undefined;
  const s3Info = getS3Client();
  if (s3Info) {
    const verified = await findAndVerifyS3Object(s3Info, recordingId || '', resolvedS3Key);
    if (!verified) {
      await (CallModel as any).updateOne(
        { _id: existingCall._id },
        {
          $set: {
            recordingStatus: 'FAILED',
            diagnosticReason: 'Audio object missing or 0 bytes in storage',
          },
        },
      ).catch(() => {});
      return {
        ok: false,
        status: 404,
        body: {
          success: false,
          code: 'OBJECT_NOT_IN_STORAGE',
          message: 'Uploaded audio object was not found in MinIO/S3 storage.',
        },
      };
    }
    resolvedS3Key = verified.key;
  }

  // 3. Mark Call record COMPLETED atomically (idempotent)
  const updateSet: Record<string, any> = {
    recordingStatus: 'COMPLETED',
    audioUrl,
    diagnosticReason: null,
  };
  if (resolvedS3Key) updateSet.s3Key = resolvedS3Key;
  if (!existingCall.status || existingCall.status === 'UNANSWERED' || existingCall.status === 'IN_PROGRESS') {
    updateSet.status = 'ANSWERED';
  }

  const updated = await (CallModel as any).findOneAndUpdate(
    { _id: existingCall._id },
    { $set: updateSet },
    { new: true },
  ).lean().exec();

  if (updated) {
    await patchCallInCache(updated._id?.toString() || updated.idempotencyKey, {
      recordingStatus: 'COMPLETED',
      audioUrl,
      ...(resolvedS3Key ? { s3Key: resolvedS3Key } : {}),
      diagnosticReason: null,
    }).catch(() => {});
    console.log(`Upload complete verified & linked for call ${updated.idempotencyKey || updated._id} (${resolvedS3Key || 'local'})`);
  }

  return {
    ok: true,
    status: 200,
    body: {
      success: true,
      message: 'Recording upload completed successfully',
      audioUrl,
      s3Key: resolvedS3Key || null,
      callId: updated?.idempotencyKey || existingCall.idempotencyKey,
    },
  };
}

export function resolveMimeAndExt(s3Key: string, headContentType?: string): { mime: string; ext: string } {
  const ct = (headContentType || '').toLowerCase();
  if (ct.includes('webm')) return { mime: 'audio/webm', ext: 'webm' };
  if (ct.includes('mpeg') || ct.includes('mp3')) return { mime: 'audio/mpeg', ext: 'mp3' };
  if (ct.includes('wav')) return { mime: 'audio/wav', ext: 'wav' };
  if (ct.includes('3gpp') || ct.includes('3gp')) return { mime: 'audio/3gpp', ext: '3gp' };
  if (ct.includes('amr')) return { mime: 'audio/amr', ext: 'amr' };

  const lower = s3Key.toLowerCase();
  if (lower.endsWith('.webm')) return { mime: 'audio/webm', ext: 'webm' };
  if (lower.endsWith('.mp3')) return { mime: 'audio/mpeg', ext: 'mp3' };
  if (lower.endsWith('.wav')) return { mime: 'audio/wav', ext: 'wav' };
  if (lower.endsWith('.3gp')) return { mime: 'audio/3gpp', ext: '3gp' };
  return { mime: 'audio/mp4', ext: 'm4a' };
}

export function shouldProxyStorageStream(): boolean {
  const { endpoint } = getAwsConfig();
  return Boolean(endpoint);
}
