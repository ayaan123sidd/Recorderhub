import { checkCoaching, COACHING_FIELDS, COACHING_RULES } from './coaching';
import { getAiConfig } from './config';
import { checkFacts } from './fact-check';
import { getAiProvider } from './provider';
import { checkSummary, COMMON_RULES, condenseTranscript, estimateTokens, formatTime, object, QUOTE_RULES, SUMMARY_FIELDS, SUMMARY_RULES } from './summarize';
import {
  AiSummaryError,
  type CallCoaching,
  type CallSummary,
  type ChatRequest,
  type KeyMoment,
  type TranscriptionResult,
} from './types';

const MAX_TOKENS = 7000;
/** The answer needs at least this much room. */
const MIN_TOKENS = 3500;

/**
 * Summary and counsellor review in one request. The transcript is by far the largest part of the cost, so it is
 * sent once, and both halves come from the same reading of the call and cannot contradict each other.
 */
export async function analyzeCall(
  transcript: TranscriptionResult,
  usage: { chatRequests: number; promptTokens: number; completionTokens: number },
): Promise<{ summary: CallSummary; coaching: CallCoaching | null }> {
  const config = getAiConfig();
  const provider = getAiProvider();
  const { segments, durationSeconds } = transcript;
  const withReview = durationSeconds >= config.minReviewSeconds;

  const chat = async (request: ChatRequest) => {
    const result = await provider.chat(request, config.summaryModel);
    usage.chatRequests++;
    usage.promptTokens += result.promptTokens;
    usage.completionTokens += result.completionTokens;
    return result.text;
  };
  /** Once more with less thinking and more room when the answer did not fit. */
  const chatWithRetry = (request: ChatRequest) =>
    chat(request).catch((err) => {
      if (!(err instanceof AiSummaryError) || err.code !== 'AI_INCOMPLETE') throw err;
      return chat({ ...request, effort: 'low', maxTokens: Math.round(request.maxTokens * 1.25) });
    });

  const system = `You brief a busy sales manager on a sales or counselling call${withReview ? ' and review how the counsellor ("the agent") handled it' : ''}. The manager wants to know why this customer did or did not join and what to do about it.
${COMMON_RULES}
${QUOTE_RULES}
Say each thing once, in as few words as possible.
Fields:
${SUMMARY_RULES}${withReview ? `\n${COACHING_RULES}` : ''}`;
  const promptTokens = estimateTokens(system) + 100;
  const inputLimit = Math.max(1500, config.tokensPerMinute - MIN_TOKENS - promptTokens);
  const { label, content } = await condenseTranscript(transcript, inputLimit, chatWithRetry);

  // The question and the answer together must stay under the per-minute limit
  const room = config.tokensPerMinute - promptTokens - estimateTokens(content);
  const maxTokens = Math.min(MAX_TOKENS, Math.max(MIN_TOKENS, room));
  const reply = await chatWithRetry({
    system,
    user: `${label} (call length ${formatTime(durationSeconds)}):\n<transcript>\n${content}\n</transcript>`,
    maxTokens,
    effort: withReview && maxTokens === MAX_TOKENS ? 'medium' : 'low',
    schema: {
      name: 'call_analysis',
      schema: object(withReview ? { ...SUMMARY_FIELDS, ...COACHING_FIELDS } : SUMMARY_FIELDS),
    },
  });
  let raw: any;
  try {
    raw = JSON.parse(reply);
  } catch {
    throw new AiSummaryError('AI_BAD_REPLY', 'The AI returned an unreadable summary. Please try again.', 502);
  }

  const summary = checkSummary(raw, segments);
  let coaching: CallCoaching | null = null;
  if (withReview) {
    const draft = checkCoaching(raw, segments, summary);
    // Accuracy depends on the outcome of the fact check, so the result is worked out again with it
    coaching = checkCoaching(raw, segments, summary, await checkFacts(draft.factChecks, usage));
  }
  return { summary: { ...summary, keyMoments: collectMoments(summary, coaching) }, coaching };
}

/** The moments worth hearing are the evidence already shown in the report, so the AI is not asked for them again. */
function collectMoments(summary: CallSummary, coaching: CallCoaching | null): KeyMoment[] {
  const found: { time: number | null; type: KeyMoment['type']; title: string; quote: string }[] = [
    ...(summary.lead ? [{ ...summary.lead, type: 'Lead' as const, title: `What held the lead back: ${summary.lead.reason}` }] : []),
    ...(coaching?.misses || []).map((m) => ({ ...m, type: 'Missed' as const })),
    ...summary.concerns.map((c) => ({ ...c, type: 'Concern' as const, title: c.concern })),
  ];
  const moments: KeyMoment[] = [];
  for (const { time, type, title, quote } of found) {
    if (time === null || moments.some((m) => m.time === time)) continue;
    moments.push({ time, type, title, quote });
  }
  return moments.sort((a, b) => a.time - b.time);
}
