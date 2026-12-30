import { NextResponse } from 'next/server';
import { canManage } from '@/lib/access-control';
import { getAiConfig } from '@/lib/ai/config';
import { requireSession } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

/** Tells the pages whether to show Call Insights. Super Admin only: for everyone else it is reported as off. */
export async function GET(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const config = getAiConfig();
  const enabled = config.enabled && canManage(auth.user);
  return NextResponse.json({ enabled, canGenerate: enabled, retentionDays: config.retentionDays });
}
