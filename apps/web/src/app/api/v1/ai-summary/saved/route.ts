import { NextResponse } from 'next/server';
import { getAiConfig } from '@/lib/ai/config';
import { findSavedSummaries } from '@/lib/ai/summary-service';
import { filterVisibleCallIds } from '@/lib/ai/visible-calls';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

/** GET ?ids=a,b,c: which of these calls have saved insights, and until when. Uses no AI. Super Admin only. */
export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  if (!getAiConfig().enabled) return NextResponse.json({ saved: {} });
  try {
    const ids = (new URL(req.url).searchParams.get('ids') || '')
      .split(',')
      .filter((id) => /^[0-9a-fA-F]{24}$/.test(id))
      .slice(0, 100);
    const saved = await findSavedSummaries(ids);
    const visible = await filterVisibleCallIds(Object.keys(saved), auth.user);
    return NextResponse.json({ saved: Object.fromEntries(visible.map((id) => [id, saved[id]])) });
  } catch (err: any) {
    console.error(`[AI] Saved insights lookup failed: ${err?.name || 'Error'}`);
    return NextResponse.json({ message: 'Could not load saved insights.' }, { status: 500 });
  }
}
