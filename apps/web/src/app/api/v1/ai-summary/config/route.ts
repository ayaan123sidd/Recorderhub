import { NextResponse } from 'next/server';
import { canManage } from '@/lib/access-control';
import { getAiConfig } from '@/lib/ai/config';
import { requireSession } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

/** Tells the Calls page whether to show the Call Insights button. */
export async function GET(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const { enabled, retentionDays } = getAiConfig();
  return NextResponse.json({ enabled, canGenerate: enabled && canManage(auth.user), retentionDays });
}
