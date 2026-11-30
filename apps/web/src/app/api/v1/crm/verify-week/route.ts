import { NextResponse } from 'next/server';
import { syncPastWeekCalls } from '@/lib/pharmlly-service';
import { getPharmllyCredentials } from '@/lib/pharmlly-client';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Allow sufficient time for 1-week backfill

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const creds = await getPharmllyCredentials();
    if (!creds.accessKey || !creds.secretKey) {
      return NextResponse.json(
        {
          success: false,
          error: 'Pharmlly API credentials are not configured yet. Please add PHARMLLY_API_ACCESS_KEY and PHARMLLY_API_SECRET_KEY to your .env file.',
        },
        { status: 400 }
      );
    }

    const result = await syncPastWeekCalls();
    return NextResponse.json(result);
  } catch (err: any) {
    console.error('Error in /api/v1/crm/verify-week:', err);
    return NextResponse.json(
      {
        success: false,
        error: err.message || 'Internal server error verifying 1-week calls',
      },
      { status: 500 }
    );
  }
}
