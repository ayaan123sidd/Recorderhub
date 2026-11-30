import { NextResponse } from 'next/server';
import { getPharmllyCredentials } from '@/lib/pharmlly-client';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const creds = await getPharmllyCredentials();
    const isConfigured = Boolean(creds.accessKey && creds.secretKey);

    await connectToDatabase();
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [totalCallsInWeek, verifiedLeadsCount, unverifiedCount] = await Promise.all([
      (CallModel as any).countDocuments({ startTime: { $gte: oneWeekAgo } }),
      (CallModel as any).countDocuments({ startTime: { $gte: oneWeekAgo }, isCrmLead: true }),
      (CallModel as any).countDocuments({ startTime: { $gte: oneWeekAgo }, isCrmLead: false }),
    ]);

    return NextResponse.json({
      isConfigured,
      baseUrl: creds.baseUrl || 'https://pharmlly.com',
      hasAccessKey: Boolean(creds.accessKey),
      hasSecretKey: Boolean(creds.secretKey),
      weekStats: {
        totalCallsInWeek,
        verifiedLeadsCount,
        unverifiedCount,
        pendingVerificationCount: Math.max(0, totalCallsInWeek - verifiedLeadsCount - unverifiedCount),
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        isConfigured: false,
        error: err.message,
      },
      { status: 500 }
    );
  }
}
