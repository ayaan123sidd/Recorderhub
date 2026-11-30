import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { requireSession } from '@/lib/require-session';
import { completeRecordingUpload, recordingCorsPreflight } from '@/lib/recording-complete';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export function OPTIONS() {
  return recordingCorsPreflight();
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const auth = await requireSession(req);
    if (!auth.ok) return auth.response;
  }
  try {
    await connectToDatabase();
    const body = await req.json().catch(() => ({}));
    const result = await completeRecordingUpload({
      recordingId: params.id,
      callId: body.callId,
      s3Key: body.s3Key,
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    console.error('Error completing upload:', err);
    return NextResponse.json({ message: err.message || 'Error completing upload' }, { status: 500 });
  }
}
