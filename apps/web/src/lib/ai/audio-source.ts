import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getS3Client } from '@/lib/aws';
import { buildS3CandidateKeys } from '@/lib/recording-complete';
import { AiSummaryError } from './types';

const MAX_RECORDING_BYTES = 300 * 1024 * 1024;

/**
 * Reads a call's recording into memory. Read-only.
 * Uses exact keys only: the player's "same phone number" fallback could return a different call's audio.
 */
export async function loadCallAudio(call: any): Promise<Buffer> {
  const recordingId =
    String(call.audioUrl || '').match(/recordings\/([^/]+)\/audio/)?.[1] || String(call.idempotencyKey || '');
  let storageError = '';

  const s3 = getS3Client();
  if (s3) {
    const keys = call.s3Key ? [String(call.s3Key)] : buildS3CandidateKeys(recordingId);
    for (const Key of keys) {
      try {
        const obj = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key }));
        if ((obj.ContentLength ?? 0) > MAX_RECORDING_BYTES) {
          throw new AiSummaryError('AUDIO_TOO_LARGE', 'This recording is too large to process.', 413);
        }
        const data = Buffer.from(await obj.Body!.transformToByteArray());
        if (data.length > 0) return data;
      } catch (err: any) {
        if (err instanceof AiSummaryError) throw err;
        if (err?.name !== 'NoSuchKey' && err?.name !== 'NotFound') {
          storageError = String(err?.name || 'Error');
          break; // bad credentials or network: other keys would fail the same way
        }
      }
    }
  }

  // Same local folder the recording player falls back to
  if (/^[\w.+-]+$/.test(recordingId)) {
    const cwd = process.cwd();
    const root = /apps[\\/]web$/.test(cwd) ? cwd : path.join(cwd, 'apps', 'web');
    for (const ext of ['.webm', '.mp3', '.m4a', '.wav', '.3gp', '']) {
      const data = await fs.readFile(path.join(root, 'uploads', 'recordings', recordingId + ext)).catch(() => null);
      if (data?.length) return data;
    }
  }

  if (storageError) {
    console.error(`[AI] Recording storage error: ${storageError}`);
    throw new AiSummaryError('STORAGE_ERROR', 'Could not read the recording from storage. Check the AWS S3 credentials.', 502);
  }
  throw new AiSummaryError('AUDIO_NOT_FOUND', 'No audio file was found for this call.', 404);
}

/** Converts any audio to small speech-quality MP3. Used only when FFMPEG_PATH is set. */
export async function convertToMp3(data: Buffer, ffmpegPath: string): Promise<Buffer> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'recordhub-ai-'));
  try {
    const input = path.join(dir, 'input');
    const output = path.join(dir, 'output.mp3');
    await fs.writeFile(input, data);
    await promisify(execFile)(ffmpegPath, ['-v', 'error', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', output], {
      timeout: 300_000,
    });
    return await fs.readFile(output);
  } catch (err: any) {
    console.error(`[AI] Audio conversion failed: ${err?.code || err?.name || 'Error'}`);
    throw new AiSummaryError('AUDIO_CONVERT', 'This recording could not be converted for transcription.', 500);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
