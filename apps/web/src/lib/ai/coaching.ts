import { getAiConfig } from './config';
import { checkFacts } from './fact-check';
import { getAiProvider } from './provider';
import { createQuoteFinder, estimateTokens, formatTime, normalize, object, oneOf, text, COMMON_RULES } from './summarize';
import {
  AiSummaryError,
  type CallCoaching,
  type CoachingSkill,
  type FactCheck,
  type SkillRating,
  type TrainingVerdict,
  type TranscriptSegment,
} from './types';

/** The weighted QA rubric shown on the Settings page. */
export const RUBRIC = [
  { key: 'opening', label: 'Greeting & disclosure', points: 10 },
  { key: 'rapport', label: 'Rapport & understanding the need', points: 20 },
  { key: 'accuracy', label: 'Program information accuracy', points: 25 },
  { key: 'objections', label: 'Objection handling & fees', points: 25 },
  { key: 'closing', label: 'Closing & next step', points: 20 },
] as const;

const RATINGS: SkillRating[] = ['Strong', 'Okay', 'Needs work', 'Not clear'];
const RATING_VALUE: Record<string, number> = { Strong: 1, Okay: 0.5, 'Needs work': 0 };
const TOPICS = ['Country', 'Qualification', 'Exam', 'Registration', 'Language test', 'Promise'];
const RISKS = ['Guarantee', 'Pressure', 'None'];

/** A score needs at least this many of the 100 rubric points to be judged. */
const MIN_JUDGED_POINTS = 60;
const MAX_CLAIMS = 6;
const MAX_TOKENS = 4000;
const MIN_TOKENS = 2200;

const skill = object({ rating: oneOf(...RATINGS), reason: text, quote: text, tip: text });
const COACHING_SCHEMA = object({
  isCounsellingCall: { type: 'boolean' },
  transcriptReadable: { type: 'boolean' },
  verdictReason: text,
  // Accuracy is worked out from the claims below, not rated by the AI
  skills: object(Object.fromEntries(RUBRIC.filter((r) => r.key !== 'accuracy').map((r) => [r.key, skill]))),
  betterLines: { type: 'array', items: object({ quote: text, better: text }) },
  claims: {
    type: 'array',
    items: object({ quote: text, claim: text, topic: text, misheard: { type: 'boolean' }, risk: text }),
  },
});

const COACHING_SYSTEM = `You are a fair, experienced sales trainer reviewing how a counsellor ("the agent") handled a sales or counselling call. Your review is used for coaching.
${COMMON_RULES}
Judge only the agent, and only from what was said. Tone and voice cannot be judged from text. A customer saying no is not the agent's fault by itself.
Speech recognition often drops "thousand" or changes a currency. Never lower a rating or write a better line because of an amount that looks misheard.
Write in clear, simple English. Quotes are the exception: copy a short exact part of the transcript, in the original language and script, without translating, correcting or joining separate parts. Every quote must be the agent's words. Use "" when no quote fits, for example when something was not done.
Fields:
- isCounsellingCall: false for a wrong number, a voicemail, a personal call or a call that ended before any real conversation.
- transcriptReadable: false if large parts are broken, repeated or make no sense, so that the agent cannot be judged fairly. A few wrong words are fine.
- verdictReason: one sentence with the agent's main strength and the main thing to improve.
- skills: rating is one of ${RATINGS.join(', ')}. Strong = clearly done well, and the quote proves it. Okay = done in part or in an average way. Needs work = it was needed on this call and was missed or done badly. Not clear = it did not come up or the transcript cannot show it.
  - opening: Strong = greeted, gave own name and company, and said the call is recorded. Okay = greeted with name or company, but something was missing. Not clear = the recording starts after the greeting.
  - rapport: Strong = asked about the customer's background, need or worry and used the answers. Okay = polite and answered well, but asked little. Needs work = ignored, interrupted or dismissed the customer, or was rude.
  - objections: Strong = understood the worry and answered it with a useful reason or option. Okay = answered only in part. Needs work = ignored it, argued or used pressure. Not clear = no objection and no fee talk.
  - closing: Strong = agreed a specific next step with a day or time. Okay = a next step without a time. Needs work = the call ended without one although the customer was still open.
  reason: one short sentence. tip: one practical sentence for next time, or "" if Strong or Not clear.
- betterLines: at most two lines the agent, not the customer, really said that could be said better. A question about the fee or a request for a discount is the customer speaking. quote is the agent's line; better is what to say instead, in the language of the call, written in Latin letters. Never put a fee, date, promise or eligibility rule in better that the agent did not say. Empty if nothing is worth changing.
- claims: what the agent stated about which country a course or exam is for, which qualification or experience is needed, which exam, registration or language test applies, and who runs it. Also promises of a sure result and pressure. At most ${MAX_CLAIMS}, most important first. Leave out fees, discounts, instalments, class times, course length and other details of the institute's own offer. Leave out opinions, small talk, promises to call back or send something, and everything the customer said, including about their own education.
  - claim: a general statement in English that can be understood on its own, naming the exam, country and qualification, for example "A B.Pharm graduate can take exam X to work in country Y". Never include a person's name.
  - topic: one of ${TOPICS.join(', ')}. Use Promise only for a promised result or pressure.
  - misheard: true if the name of the exam, country or qualification looks wrongly transcribed and you cannot tell what was meant.
  - risk: one of ${RISKS.join(', ')}. Judge it separately from factStatus. Guarantee = promises a sure result such as a job, a pass or a salary. Pressure = false urgency or a threat of losing out. Otherwise None.`;

export async function reviewCounselor(
  source: { label: string; content: string; durationSeconds: number; segments: TranscriptSegment[] },
  usage: { chatRequests: number; promptTokens: number; completionTokens: number },
): Promise<CallCoaching> {
  const config = getAiConfig();
  const user = `${source.label} (call length ${formatTime(source.durationSeconds)}):\n<transcript>\n${source.content}\n</transcript>`;
  // The question and the answer together must stay under the per-minute limit
  const room = config.tokensPerMinute - estimateTokens(COACHING_SYSTEM + user);
  const maxTokens = Math.min(MAX_TOKENS, Math.max(MIN_TOKENS, room));
  const ask = (effort: 'low' | 'medium') =>
    getAiProvider().chat(
      { system: COACHING_SYSTEM, user, maxTokens, effort, schema: { name: 'counsellor_review', schema: COACHING_SCHEMA } },
      config.coachingModel,
    );
  const result =
    maxTokens < MAX_TOKENS
      ? await ask('low')
      : await ask('medium').catch((err) => {
          // It thought for too long and ran out of room for the answer
          if (err instanceof AiSummaryError && err.code === 'AI_INCOMPLETE') return ask('low');
          throw err;
        });
  usage.chatRequests++;
  usage.promptTokens += result.promptTokens;
  usage.completionTokens += result.completionTokens;
  let raw: any;
  try {
    raw = JSON.parse(result.text);
  } catch {
    throw new AiSummaryError('AI_BAD_REPLY', 'The AI returned an unreadable review. Please try again.', 502);
  }
  const draft = checkCoaching(raw, source.segments);
  // Accuracy depends on the outcome of the fact check, so the result is worked out again with it
  return checkCoaching(raw, source.segments, await checkFacts(draft.factChecks, usage));
}

export function verdictFor(score: number | null): TrainingVerdict {
  if (score === null) return 'Not enough to judge';
  return score >= 75 ? 'On track' : score >= 50 ? 'Some coaching' : 'Needs training';
}

/** Speech recognition that gets stuck writes the same line again and again. */
function isStuck(segments: TranscriptSegment[]): boolean {
  const repeats = segments.filter((s, i) => i > 0 && s.text.trim().toLowerCase() === segments[i - 1].text.trim().toLowerCase()).length;
  return repeats >= 5 && repeats / segments.length > 0.04;
}

/** The AI does not always flag these itself. */
const promisesResult = (claim: string) =>
  /guarante|100\s?%|assured/i.test(claim) && !/\b(no|not|never|without|cannot|can't|don't|doesn't|isn't)\b/i.test(claim);

const MIN_SIMILAR_WORDS = 4;
const MIN_SIMILARITY = 0.75;

/**
 * Finds the passage closest to a quote that has a word or two wrong, and returns the transcript's own words,
 * so what is shown as evidence was always really said.
 */
function createSimilarFinder(segments: TranscriptSegment[]) {
  const words = segments.flatMap((s) =>
    s.text
      .split(/\s+/)
      .map((word) => ({ word, key: normalize(word), time: s.start }))
      .filter((w) => w.key),
  );
  return (quote: string): { quote: string; time: number } | null => {
    const wanted = quote.split(/\s+/).map(normalize).filter(Boolean);
    if (wanted.length < MIN_SIMILAR_WORDS) return null;
    let best = { score: 0, at: 0 };
    for (let at = 0; at + wanted.length <= words.length; at++) {
      const left = words.slice(at, at + wanted.length).map((w) => w.key);
      let same = 0;
      for (const key of wanted) {
        const i = left.indexOf(key);
        if (i === -1) continue;
        left.splice(i, 1);
        same++;
      }
      if (same > best.score) best = { score: same, at };
    }
    if (best.score / wanted.length < MIN_SIMILARITY) return null;
    const found = words.slice(best.at, best.at + wanted.length);
    return { quote: found.map((w) => w.word).join(' '), time: found[0].time };
  };
}

/** The AI rates and quotes; the score, the verdict and the final fact status are decided here. */
export function checkCoaching(
  raw: any,
  segments: TranscriptSegment[],
  verified?: FactCheck[],
): CallCoaching {
  const findQuote = createQuoteFinder(segments);
  const findSimilar = createSimilarFinder(segments);
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const pick = (v: unknown, allowed: readonly string[], fallback: string): any =>
    allowed.find((a) => a.toLowerCase() === str(v).toLowerCase()) || fallback;
  const array = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  /** The quote and its time, or empty when those words are not in the transcript. */
  const proof = (v: unknown) => {
    const quote = str(v).replace(/^["“]|["”]$/g, '');
    const time = findQuote(quote);
    return time === null ? findSimilar(quote) || { quote: '', time: null } : { quote, time };
  };

  const factChecks: FactCheck[] = verified ? [...verified] : [];
  let unprovenClaims = 0;
  for (const c of array(raw.claims).slice(0, MAX_CLAIMS)) {
    const claim = str(c?.claim);
    const { quote, time } = proof(c?.quote);
    // Without the agent's exact words there is nothing to hold against them.
    if (!claim) continue;
    if (time === null) {
      unprovenClaims++;
      continue;
    }
    if (verified) continue;
    const topic = pick(c.topic, TOPICS, 'Exam');
    const risk = promisesResult(claim) ? 'Guarantee' : pick(c.risk, RISKS, 'None');
    const status = topic === 'Promise' ? 'Not checked' : c.misheard === true ? 'Unclear' : 'Not confirmed';
    factChecks.push({ claim, quote, time, topic, status, note: '', source: '', risk });
  }

  const counselling = raw.isCounsellingCall !== false;
  const transcriptClear = raw.transcriptReadable !== false && !isStuck(segments);
  const canJudge = counselling && transcriptClear;

  const skills: CoachingSkill[] = RUBRIC.map(({ key, label, points }) => {
    const item = raw.skills?.[key];
    let { quote, time } = proof(item?.quote);
    let rating: SkillRating = pick(item?.rating, RATINGS, 'Not clear');
    let reason = str(item?.reason);
    let tip = str(item?.tip);
    // Praise needs proof; a missed step cannot be quoted.
    if (rating === 'Strong' && time === null) rating = 'Okay';
    if (key === 'accuracy') {
      // Scored only on what the fact check confirmed, never on how convincing it sounded.
      const conflicts = factChecks.filter((c) => c.status === 'Wrong');
      const matches = factChecks.filter((c) => c.status === 'Correct');
      ({ quote, time } = conflicts[0] || matches[0] || { quote: '', time: null });
      if (conflicts.length) {
        rating = 'Needs work';
        reason = `${conflicts.length} ${conflicts.length === 1 ? 'statement' : 'statements'} about a country, qualification or exam looked wrong.`;
        tip = 'Check the official rules before the next call. Listen to the recording first in case the words were misheard.';
      } else if (matches.length) {
        rating = 'Strong';
        reason = `${matches.length} ${matches.length === 1 ? 'statement was' : 'statements were'} checked and correct.`;
      } else {
        rating = 'Not clear';
        reason = 'Not scored, because nothing about a country, qualification or exam could be confirmed.';
      }
    }
    if (!canJudge) rating = 'Not clear';
    return { key, label, points, rating, reason, tip: rating === 'Okay' || rating === 'Needs work' ? tip : '', quote, time };
  });

  // Advice about words that were probably misheard would be wrong advice
  const misheard = factChecks.filter((c) => c.status === 'Unclear').map((c) => c.quote);
  const overlaps = (a: string, b: string) => a.includes(b) || b.includes(a);

  const judged = skills.filter((s) => s.rating !== 'Not clear');
  const judgedPoints = judged.reduce((sum, s) => sum + s.points, 0);
  const earned = judged.reduce((sum, s) => sum + s.points * RATING_VALUE[s.rating], 0);
  const score = judgedPoints >= MIN_JUDGED_POINTS ? Math.round((earned / judgedPoints) * 100) : null;

  return {
    version: 2,
    isCounsellingCall: counselling,
    transcriptClear,
    score,
    judgedPoints,
    verdict: verdictFor(score),
    verdictReason: str(raw.verdictReason),
    skills,
    betterLines: canJudge
      ? array(raw.betterLines)
          .map((b) => ({ ...proof(b?.quote), better: str(b?.better) }))
          .filter((b): b is { quote: string; time: number; better: string } => b.time !== null && Boolean(b.better) && !misheard.some((q) => overlaps(q, b.quote)))
          .slice(0, 2)
      : [],
    factChecks,
    unprovenClaims,
  };
}
