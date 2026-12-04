import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { CallModel, DeviceModel, UserModel } from '@/lib/models';
import { getS3Client } from '@/lib/aws';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { patchCallInCache } from '@/lib/cache-service';
import { requireSession } from '@/lib/require-session';
import { findRecordingCall, getRecordingFallbackUploadUrl, getStoredRecordingId, parseRecordingTimestamp, recordingCorsPreflight } from '@/lib/recording-complete';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export function OPTIONS() {
  return recordingCorsPreflight();
}

export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const auth = await requireSession(req);
    if (!auth.ok) return auth.response;
  }
  try {
    await connectToDatabase();
    const body = await req.json().catch(() => ({}));
    const { callId, mimeType, deviceId, counselorEmail } = body;
    if (typeof callId !== 'string' || !callId.trim()) {
      return NextResponse.json({ message: 'Call ID is required to start a recording upload.' }, { status: 400 });
    }
    const call = await findRecordingCall({ callId });
    if (!call) {
      return NextResponse.json({ message: 'Wait for the exact call record to sync before uploading audio.' }, { status: 409 });
    }
    const digitsOnly = (callId || '').replace(/\D/g, '');
    const cleanPhone = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : 'CALL';

    const parsedDate = parseRecordingTimestamp(callId);
    const callDate = parsedDate || new Date();

    // Format timestamp as YYYYMMDDHHmmss to mirror native phone recording naming
    const dateStr = callDate.toISOString().replace(/\D/g, '').slice(0, 14);
    const uniqueSuffix = Math.random().toString(36).substring(2, 6);

    let counselorName = body.agentName;
    if (!counselorName && counselorEmail) {
      const user = await (UserModel as any).findOne({ email: counselorEmail.toLowerCase() }).lean().exec();
      if (user && (user.firstName || user.lastName)) {
        counselorName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
      }
    }
    if (!counselorName && deviceId) {
      const dev = await (DeviceModel as any).findOne({ deviceId }).lean().exec();
      if (dev && dev.agentName && dev.agentName !== 'Counselor Agent') {
        counselorName = dev.agentName;
      }
    }
    if (!counselorName && counselorEmail) {
      counselorName = counselorEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase());
    }

    const counselorFolder = (counselorName && counselorName !== 'Counselor Agent')
      ? counselorName.trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '')
      : (counselorEmail ? counselorEmail.split('@')[0].replace(/[._]/g, '_').replace(/[^a-zA-Z0-9_-]/g, '') : (deviceId ? deviceId.replace(/[^a-zA-Z0-9_-]/g, '_') : 'AGENT'));

    const linkedRecordingId = call.s3Key ? (getStoredRecordingId(call.audioUrl) || call.s3Key.split('/').pop()?.replace(/\.[^/.]+$/, '')) : undefined;
    const recordingId = linkedRecordingId || `${counselorFolder}_${cleanPhone}_${dateStr}_${uniqueSuffix}`;
    const ext = mimeType?.includes('mpeg') || mimeType?.includes('mp3') ? 'mp3'
              : mimeType?.includes('wav') ? 'wav'
              : mimeType?.includes('webm') ? 'webm'
              : mimeType?.includes('ogg') || mimeType?.includes('opus') ? 'ogg'
              : mimeType?.includes('3gpp') || mimeType?.includes('3gp') ? '3gp'
              : mimeType?.includes('amr') ? 'amr' : 'm4a';

    const s3Key = call.s3Key || `recordings/${counselorFolder}/${recordingId}.${ext}`;
    const audioUrl = `/api/v1/recordings/${recordingId}/audio`;

    const fallbackUploadUrl = getRecordingFallbackUploadUrl(req, recordingId);

    let presignedPutUrl: string = fallbackUploadUrl;

    const s3Info = getS3Client();
    if (s3Info) {
      try {
        const command = new PutObjectCommand({
          Bucket: s3Info.bucket,
          Key: s3Key,
          ContentType: mimeType || (ext === 'wav' ? 'audio/wav' : ext === 'mp3' ? 'audio/mpeg' : ext === 'webm' ? 'audio/webm' : ext === 'ogg' ? 'audio/ogg' : 'audio/m4a'),
        });

        // Generate 15-minute AWS S3 presigned URL for direct APK upload
        presignedPutUrl = await getSignedUrl(s3Info.client, command, { expiresIn: 900 });
        console.log(`Generated real AWS S3 Presigned URL for key: ${s3Key} in bucket: ${s3Info.bucket}`);
      } catch (s3Err) {
        console.error('Error generating S3 presigned URL, using fallback upload route:', s3Err);
        presignedPutUrl = fallbackUploadUrl;
      }
    }

    if (call.recordingStatus === 'COMPLETED' && call.audioUrl && call.s3Key) {
      return NextResponse.json({
        recordingId,
        s3Key: call.s3Key,
        bucket: s3Info?.bucket || 'academically-recorderhub',
        presignedPutUrl,
        fallbackUploadUrl,
      });
    }

    const update = {
      recordingStatus: 'PENDING_UPLOAD',
      audioUrl,
      s3Key,
      diagnosticReason: null,
    };
    const updatedCall = await (CallModel as any).findOneAndUpdate(
      { _id: call._id, recordingStatus: { $ne: 'COMPLETED' } },
      { $set: update },
      { new: true },
    ).exec();

    if (!updatedCall) {
      return NextResponse.json({ message: 'The call recording link changed during upload setup.' }, { status: 409 });
    }

    await patchCallInCache(updatedCall._id.toString(), update).catch(() => {});

    return NextResponse.json({
      recordingId,
      s3Key,
      bucket: s3Info?.bucket || 'academically-recorderhub',
      presignedPutUrl,
      fallbackUploadUrl,
    });
  } catch (err: any) {
    console.error('Error initiating upload:', err);
    return NextResponse.json({ message: err.message || 'Error initiating upload' }, { status: 500 });
  }
}
