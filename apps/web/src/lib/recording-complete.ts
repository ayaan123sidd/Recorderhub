import { NextResponse } from 'next/server';
import { getAwsConfig, getS3Client } from '@/lib/aws';
import { CallModel } from '@/lib/models';
import { withDbRetry } from '@/lib/db';
import { patchCallInCache } from '@/lib/cache-service';
import { scheduleCallCrmVerification } from '@/lib/pharmlly-service';
import { HeadObjectCommand } from '@aws-sdk/client-s3';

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

export function getRecordingFallbackUploadUrl(req: Request, recordingId: string): string {
  const requestUrl = new URL(req.url);
  const forwardedProtocol = req.headers.get('x-forwarded-proto')?.split(',')[0].trim().toLowerCase();
  const protocol = forwardedProtocol === 'http' || forwardedProtocol === 'https'
    ? forwardedProtocol
    : requestUrl.protocol.slice(0, -1);
  const host = req.headers.get('host') || requestUrl.host;
  return `${protocol}://${host}/api/v1/recordings/${encodeURIComponent(recordingId)}/upload-data`;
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

export function getStoredRecordingId(audioUrl?: string | null): string | undefined {
  return audioUrl?.match(/\/api\/v1\/recordings\/([^/?#]+)\/audio(?:[?#]|$)/)?.[1];
}

function callIdentifierFilters(callId: string) {
  return [
    { idempotencyKey: callId },
    ...(/^[a-f0-9]{24}$/i.test(callId) ? [{ _id: callId }] : []),
  ];
}

export async function findRecordingCall({ recordingId, callId, s3Key }: CompleteUploadInput) {
  if ([recordingId, callId, s3Key].some((value) => value != null && typeof value !== 'string')) return null;
  const filters: any[] = callId ? callIdentifierFilters(callId) : [];
  if (!callId && recordingId) {
    const escaped = recordingId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filters.push(
      ...callIdentifierFilters(recordingId),
      { audioUrl: { $regex: `/api/v1/recordings/${escaped}/audio(?:[?#]|$)` } },
      { s3Key: { $regex: `(?:^|/)${escaped}(?:\\.[^/.]+)?$` } },
    );
  }
  if (!callId && s3Key) filters.push({ s3Key });
  if (!filters.length) return null;

  const calls = await (CallModel as any).find({ $or: filters }).limit(2).lean().exec();
  if (calls.length !== 1) return null;

  const call = calls[0];
  if (s3Key && s3Key !== call.s3Key) return null;
  const storedRecordingId = getStoredRecordingId(call.audioUrl)
    || call.s3Key?.split('/').pop()?.replace(/\.[^/.]+$/, '');
  if (recordingId && recordingId !== storedRecordingId &&
    recordingId !== call.idempotencyKey && recordingId !== String(call._id)) return null;
  return call;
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
  const candidates = Array.from(new Set([
    ...(preferredKey ? [preferredKey] : []),
    ...buildS3CandidateKeys(recordingId, preferredKey),
  ]));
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

  const existingCall = await withDbRetry(() => findRecordingCall(input));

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
  const storedRecordingId = getStoredRecordingId(existingCall.audioUrl) || recordingId || callId!;
  const audioUrl = `/api/v1/recordings/${storedRecordingId}/audio`;
  let resolvedS3Key = existingCall.s3Key || s3Key || undefined;
  const s3Info = getS3Client();
  if (s3Info) {
    const verified = await findAndVerifyS3Object(s3Info, storedRecordingId, resolvedS3Key);
    if (!verified) {
      if (existingCall.recordingStatus !== 'COMPLETED') {
        await (CallModel as any).updateOne(
          { _id: existingCall._id, recordingStatus: { $ne: 'COMPLETED' } },
          {
            $set: {
              recordingStatus: 'FAILED',
              diagnosticReason: 'Audio object missing or 0 bytes in storage',
            },
          },
        ).catch(() => {});
      }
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

  // Idempotent shortcut if already completed with this recording
  if (existingCall.recordingStatus === 'COMPLETED' && existingCall.audioUrl === audioUrl && (!resolvedS3Key || existingCall.s3Key === resolvedS3Key)) {
    return {
      ok: true,
      status: 200,
      body: {
        success: true,
        message: 'Recording upload already completed',
        audioUrl,
        s3Key: resolvedS3Key || null,
        callId: existingCall.idempotencyKey,
      },
    };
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
    {
      _id: existingCall._id,
      $or: [
        { recordingStatus: { $ne: 'COMPLETED' } },
        { s3Key: resolvedS3Key ?? null },
        { audioUrl },
      ],
    },
    { $set: updateSet },
    { new: true },
  ).lean().exec();

  if (!updated) {
    return { ok: false, status: 409, body: { success: false, message: 'The call recording link changed during this upload.' } };
  }

  await patchCallInCache(updated._id?.toString() || updated.idempotencyKey, {
    recordingStatus: 'COMPLETED',
    audioUrl,
    ...(resolvedS3Key ? { s3Key: resolvedS3Key } : {}),
    diagnosticReason: null,
  }).catch(() => {});
  await scheduleCallCrmVerification([updated]);
  console.log(`Upload complete verified & linked for call ${updated.idempotencyKey || updated._id} (${resolvedS3Key || 'local'})`);

  return {
    ok: true,
    status: 200,
    body: {
      success: true,
      message: 'Recording upload completed successfully',
      audioUrl,
      s3Key: resolvedS3Key || null,
      callId: updated.idempotencyKey || existingCall.idempotencyKey,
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
