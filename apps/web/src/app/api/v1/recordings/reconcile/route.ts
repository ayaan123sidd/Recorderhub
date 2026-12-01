import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { getS3Client } from '@/lib/aws';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { cacheGet, cacheSet } from '@/lib/cache';
import { patchCallInCache } from '@/lib/cache-service';
import { requireAdmin } from '@/lib/require-session';
import { getStoredRecordingId } from '@/lib/recording-complete';
import { scheduleCallCrmVerification } from '@/lib/pharmlly-service';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const RECONCILE_LOCK_KEY = 'lock:recordings:reconcile';
const RECONCILE_LOCK_TTL = 1800; // 30 minutes throttle

export async function GET(req: Request) {
  return POST(req);
}

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const { searchParams } = new URL(req.url);
    const isForced = searchParams.get('force') === 'true';

    // 1. Throttle reconciliation checks to avoid burning serverless CPU
    if (!isForced) {
      const isLocked = await cacheGet<boolean>(RECONCILE_LOCK_KEY);
      if (isLocked) {
        return NextResponse.json({
          success: true,
          message: 'Reconciliation throttled (ran recently). Use ?force=true to force run.',
          reconciledCount: 0,
        });
      }
    }

    await connectToDatabase();

    // 2. First check if any calls actually need reconciliation (Fast indexed query)
    const pendingCalls = await (CallModel as any)
      .find({
        s3Key: { $type: 'string', $ne: '' },
        recordingStatus: { $ne: 'COMPLETED' },
      })
      .sort({ startTime: -1 })
      .limit(300)
      .lean()
      .exec();

    if (!pendingCalls || pendingCalls.length === 0) {
      await cacheSet(RECONCILE_LOCK_KEY, true, RECONCILE_LOCK_TTL);
      return NextResponse.json({
        success: true,
        message: 'All calls already have audio recordings linked.',
        reconciledCount: 0,
      });
    }

    const s3Info = getS3Client();
    if (!s3Info) {
      return NextResponse.json({ message: 'S3 client not configured' }, { status: 500 });
    }

    const command = new ListObjectsV2Command({
      Bucket: s3Info.bucket,
      Prefix: 'recordings/',
      MaxKeys: 500,
    });

    const s3Res = await s3Info.client.send(command);
    const objects = s3Res.Contents || [];

    let reconciledCount = 0;
    const details: any[] = [];
    const reconciledCalls: any[] = [];

    const keyCounts = await (CallModel as any).aggregate([
      { $match: { s3Key: { $in: pendingCalls.map((call: any) => call.s3Key) } } },
      { $group: { _id: '$s3Key', count: { $sum: 1 } } },
    ]);
    const uniqueKeys = new Set(keyCounts.filter((row: any) => row.count === 1).map((row: any) => row._id));
    const pendingByKey = new Map<string, any>(pendingCalls
      .filter((call: any) => uniqueKeys.has(call.s3Key))
      .map((call: any) => [call.s3Key, call]));

    for (const obj of objects) {
      if (!obj.Key || !obj.Size) continue;
      const call = pendingByKey.get(obj.Key);
      if (!call) continue;

      const recordingId = getStoredRecordingId(call.audioUrl) || obj.Key.split('/').pop()!.replace(/\.[^/.]+$/, '');
      const audioUrl = `/api/v1/recordings/${recordingId}/audio`;
      const update = { recordingStatus: 'COMPLETED', s3Key: obj.Key, audioUrl };
      const result = await (CallModel as any).updateOne(
        { _id: call._id, s3Key: obj.Key, recordingStatus: { $ne: 'COMPLETED' } },
        { $set: update },
      );
      if (!result.modifiedCount) continue;

      await patchCallInCache(call._id.toString(), update).catch(() => {});
      reconciledCount++;
      reconciledCalls.push(call);
      details.push({
        phone: call.phoneNumber,
        callId: call.idempotencyKey || call._id,
        s3Key: obj.Key,
        audioUrl,
      });
    }

    // Set throttle lock
    await cacheSet(RECONCILE_LOCK_KEY, true, RECONCILE_LOCK_TTL);
    await scheduleCallCrmVerification(reconciledCalls);

    return NextResponse.json({
      success: true,
      scannedS3Objects: objects.length,
      pendingCallsChecked: pendingCalls.length,
      reconciledCount,
      details,
    });
  } catch (err: any) {
    console.error('Error reconciling S3 recordings:', err);
    return NextResponse.json({ message: err.message || 'Error reconciling recordings' }, { status: 500 });
  }
}
