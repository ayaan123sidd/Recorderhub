import { NextResponse } from 'next/server';
import { getAiConfig } from '@/lib/ai/config';
import { getCostReport } from '@/lib/ai/cost-log';
import { getPrices } from '@/lib/ai/pricing';
import { buildDateMongoFilter } from '@/lib/date-range';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const RANGES = ['Today', 'Yesterday', 'This month', 'All time'];

/** Who and when, so that each recording can be recognised. A call deleted since then keeps its cost, without details. */
async function findCallDetails(callIds: string[]): Promise<Map<string, any>> {
  const ids = callIds.filter((id) => /^[0-9a-fA-F]{24}$/.test(id));
  if (ids.length === 0) return new Map();
  await connectToDatabase();
  const calls = await (CallModel as any)
    .find({ _id: { $in: ids } })
    .select('agentName leadName crmLeadName phoneNumber startTime durationSeconds')
    .lean()
    .exec();
  return new Map(
    calls.map((c: any) => [
      String(c._id),
      {
        counselor: c.agentName || '',
        customer: c.crmLeadName || c.leadName || c.phoneNumber || '',
        startTime: c.startTime || null,
        durationSeconds: c.durationSeconds || 0,
      },
    ]),
  );
}

/**
 * GET ?range=Today|Yesterday|This month|All time: what Call Insights used at Groq, in total and per recording.
 * Super Admin only. Works while the feature is off, to show past cost.
 */
export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  const range = new URL(req.url).searchParams.get('range') || 'This month';
  if (!RANGES.includes(range)) return NextResponse.json({ message: 'Unknown period.' }, { status: 400 });
  try {
    const [report, { prices, checkedAt, upToDate }] = await Promise.all([getCostReport(buildDateMongoFilter(range)), getPrices()]);
    const config = getAiConfig();
    const inUse = Array.from(new Set([config.transcribeModel, config.summaryModel, config.factCheckModel]));
    const details = await findCallDetails(report.recordings.map((r: any) => r.callId));
    return NextResponse.json({
      enabled: config.enabled,
      prices: inUse.map((model) => ({ model, price: prices[model] || null })),
      pricesCheckedAt: checkedAt,
      pricesUpToDate: upToDate,
      ...report,
      recordings: report.recordings.map((r: any) => ({ ...r, call: details.get(r.callId) || null })),
    });
  } catch (err: any) {
    console.error(`[AI] Cost report failed: ${err?.name || 'Error'}`);
    return NextResponse.json({ message: 'Could not load the AI cost.' }, { status: 500 });
  }
}
