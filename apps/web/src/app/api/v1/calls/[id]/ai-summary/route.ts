import { NextResponse } from 'next/server';
import { buildCallScopeCondition, canManage } from '@/lib/access-control';
import { getAiConfig } from '@/lib/ai/config';
import { getCallSummary, getCounselorTrend, startCallSummary, toPublicSummary } from '@/lib/ai/summary-service';
import { AiSummaryError } from '@/lib/ai/types';
import { filterVisibleCallIds } from '@/lib/ai/visible-calls';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { requireSession } from '@/lib/require-session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** The call, only if this user is allowed to see it. Out-of-scope calls look the same as missing ones. */
async function findCall(id: string, user: any) {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw new AiSummaryError('BAD_ID', 'Invalid call.', 400);
  await connectToDatabase();
  const scope = await buildCallScopeCondition(user);
  const call = await (CallModel as any)
    .findOne(scope ? { $and: [{ _id: id }, scope] } : { _id: id })
    .select('counselorEmail organizationId idempotencyKey s3Key audioUrl recordingStatus isPrivate')
    .lean()
    .exec();
  if (!call) throw new AiSummaryError('CALL_NOT_FOUND', 'Call not found.', 404);
  if (call.isPrivate) throw new AiSummaryError('CALL_PRIVATE', 'Private calls cannot be processed by AI.', 403);
  return call;
}

function errorResponse(err: any) {
  if (err instanceof AiSummaryError) {
    return NextResponse.json({ message: err.message, code: err.code }, { status: err.httpStatus });
  }
  console.error(`[AI] Summary request failed: ${err?.name || 'Error'}`);
  return NextResponse.json({ message: 'Could not complete the insights request.' }, { status: 500 });
}

const disabled = () => NextResponse.json({ message: 'Call insights are not enabled.' }, { status: 404 });

/** GET: saved transcript, summary and processing status. Never starts processing. */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const config = getAiConfig();
  if (!config.enabled) return disabled();
  try {
    const call = await findCall(params.id, auth.user);
    const canGenerate = canManage(auth.user);
    const result = toPublicSummary(await getCallSummary(String(call._id)));
    const email = String(call.counselorEmail || '').toLowerCase().trim();
    return NextResponse.json({
      result,
      trend: result?.coaching ? await getCounselorTrend(email, (ids) => filterVisibleCallIds(ids, auth.user)) : null,
      canGenerate,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST { consentConfirmed: true, regenerate?: boolean }: starts processing this one recording. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireSession(req, ['SUPER_ADMIN']);
  if (!auth.ok) return auth.response;
  if (!getAiConfig().enabled) return disabled();
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.consentConfirmed !== true) {
      throw new AiSummaryError('CONSENT_REQUIRED', 'Please confirm that this recording may be processed.', 400);
    }
    const call = await findCall(params.id, auth.user);
    if (!call.s3Key && !call.audioUrl) throw new AiSummaryError('AUDIO_NOT_FOUND', 'This call has no recording.', 404);
    const { started, doc } = await startCallSummary(call, {
      regenerate: body.regenerate === true,
      requestedBy: String(auth.user.email || ''),
    });
    return NextResponse.json({ result: toPublicSummary(doc), started }, { status: started ? 202 : 200 });
  } catch (err) {
    return errorResponse(err);
  }
}
