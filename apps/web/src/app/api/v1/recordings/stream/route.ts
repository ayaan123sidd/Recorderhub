import { NextResponse } from 'next/server';
import { getS3Client } from '@/lib/aws';
import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { requireSession } from '@/lib/require-session';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { buildCallScopeCondition, canViewAllCalls } from '@/lib/access-control';
import { serveS3Audio } from '@/lib/audio-stream';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const { searchParams } = new URL(req.url);
    const key = (searchParams.get('key') || '').trim();
    if (!key || !key.startsWith('recordings/') || key.includes('..')) {
      return NextResponse.json({ message: 'Invalid recording key' }, { status: 400 });
    }

    // Hierarchy: users who can't see every call may only stream recordings in their branch
    if (!canViewAllCalls(auth.user)) {
      await connectToDatabase();
      const scopeCondition = await buildCallScopeCondition(auth.user);
      const allowed = await (CallModel as any).exists({ $and: [{ s3Key: key }, scopeCondition] });
      if (!allowed) {
        return NextResponse.json({ message: 'You do not have access to this recording.' }, { status: 403 });
      }
    }

    const s3Info = getS3Client();
    if (!s3Info) {
      return NextResponse.json({ message: 'Storage is not configured' }, { status: 500 });
    }

    const head = await s3Info.client.send(new HeadObjectCommand({ Bucket: s3Info.bucket, Key: key }));
    const fileName = key.split('/').pop()?.replace(/\.[^/.]+$/, '') || 'recording';
    return await serveS3Audio(req, s3Info, key, fileName, head.ContentType);
  } catch (err: any) {
    return NextResponse.json({ message: err.message || 'Audio recording not found' }, { status: 404 });
  }
}
