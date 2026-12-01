import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { promises as fs } from 'fs';
import path from 'path';
import { getS3Client } from '@/lib/aws';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { patchCallInCache } from '@/lib/cache-service';
import { scheduleCallCrmVerification } from '@/lib/pharmlly-service';
import { requireSession } from '@/lib/require-session';
import { findRecordingCall, getStoredRecordingId, recordingCorsPreflight } from '@/lib/recording-complete';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export function OPTIONS() {
  return recordingCorsPreflight();
}

function getUploadsDir() {
  const rootDir = process.cwd();
  if (rootDir.endsWith('apps/web') || rootDir.endsWith('apps\\web')) {
    return path.join(rootDir, 'uploads', 'recordings');
  }
  return path.join(rootDir, 'apps', 'web', 'uploads', 'recordings');
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const auth = await requireSession(req);
    if (!auth.ok) return auth.response;
  }
  try {
    await connectToDatabase();
    const callIdHeader = req.headers.get('x-call-id') || '';
    const call = await findRecordingCall({ recordingId: params.id, callId: callIdHeader });
    if (!call) {
      return NextResponse.json({ message: 'Wait for the exact call record to sync before uploading audio.' }, { status: 409 });
    }
    const recordingId = getStoredRecordingId(call.audioUrl) || params.id;

    const arrayBuffer = await req.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const reqContentType = req.headers.get('content-type') || '';
    const ext = reqContentType.includes('wav') ? 'wav'
              : reqContentType.includes('webm') ? 'webm'
              : reqContentType.includes('mpeg') || reqContentType.includes('mp3') ? 'mp3'
              : reqContentType.includes('3gp') ? '3gp'
              : reqContentType.includes('amr') ? 'amr' : 'm4a';

    const contentType = reqContentType || (ext === 'wav' ? 'audio/wav' : ext === 'webm' ? 'audio/webm' : ext === 'mp3' ? 'audio/mpeg' : 'audio/m4a');

    const s3Key = call.s3Key || `recordings/${recordingId}.${ext}`;
    let uploadedToS3 = false;

    // 1. Upload directly to AWS S3 Bucket
    const s3Info = getS3Client();
    if (s3Info) {
      try {
        const command = new PutObjectCommand({
          Bucket: s3Info.bucket,
          Key: s3Key,
          Body: buffer,
          ContentType: contentType,
        });
        await s3Info.client.send(command);
        uploadedToS3 = true;
        console.log(`Uploaded audio recording ${recordingId} directly to AWS S3 bucket: ${s3Info.bucket}`);
      } catch (s3Err) {
        console.error(`AWS S3 PutObject error for ${recordingId}:`, s3Err);
      }
    }

    // 2. Require S3/MinIO storage when configured so recordings are never silently diverted to local disk
    if (s3Info && !uploadedToS3) {
      return NextResponse.json(
        { success: false, message: 'Failed to store recording in MinIO/S3' },
        { status: 500 }
      );
    }

    const isVercel = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    if (!isVercel && !uploadedToS3) {
      try {
        const uploadsDir = getUploadsDir();
        await fs.mkdir(uploadsDir, { recursive: true });
        await fs.writeFile(path.join(uploadsDir, `${recordingId}.${ext}`), buffer);
      } catch (fsErr) {
        console.warn('Local disk write skipped:', fsErr);
      }
    }

    const audioUrl = `/api/v1/recordings/${recordingId}/audio`;
    const updatedCall = await (CallModel as any).findOneAndUpdate(
      { _id: call._id, s3Key: call.s3Key ?? null, audioUrl: call.audioUrl ?? null },
      { $set: { recordingStatus: 'COMPLETED', audioUrl, s3Key, diagnosticReason: null } },
      { new: true },
    ).lean().exec();
    if (!updatedCall) {
      return NextResponse.json({ message: 'The call recording link changed during this upload.' }, { status: 409 });
    }

    await patchCallInCache(updatedCall._id.toString(), { recordingStatus: 'COMPLETED', audioUrl, s3Key }).catch(() => {});
    await scheduleCallCrmVerification([updatedCall]);

    return NextResponse.json({
      success: true,
      message: 'Audio recording uploaded and attached to call log successfully',
      recordingId,
      audioUrl,
      fileSizeBytes: buffer.length,
    });
  } catch (err: any) {
    console.error('Error handling binary upload:', err);
    return NextResponse.json({ message: err.message || 'Error processing audio upload' }, { status: 500 });
  }
}

export async function POST(req: Request, context: { params: { id: string } }) {
  return PUT(req, context);
}
