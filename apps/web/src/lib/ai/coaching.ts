import { createProof, object, oneOf, text } from './summarize';
import {
  NOT_IDENTIFIED,
  type CallCoaching,
  type CallSummary,
  type CoachingSkill,
  type FactCheck,
  type MissedChance,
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

/**
 * Yes/no questions per skill. They give the same score each time far more reliably than asking for a grade, and show
 * the manager exactly what was missed. Those without a question for the AI are answered in code, so they always match the summary.
 */
const CHECKS: Record<string, { key: string; label: string; ask?: string }[]> = {
  opening: [
    { key: 'introduced', label: 'Gave name and company', ask: 'the agent greeted and said their own name or company. "N/A" if the recording starts later' },
    { key: 'recordingNotice', label: 'Said the call is recorded', ask: 'the agent said the call is recorded. "N/A" if the recording starts later' },
  ],
  rapport: [
    { key: 'askedBackground', label: 'Asked about background', ask: "the agent asked about the customer's qualification, work or situation" },
    { key: 'askedGoal', label: 'Asked about the goal or worry', ask: 'the agent asked what the customer wants, why, or what worries them' },
    { key: 'tailored', label: 'Matched advice to the answers', ask: 'the agent used those answers to recommend something for this customer' },
  ],
  objections: [
    { key: 'explainedClearly', label: 'Explained clearly', ask: 'the main explanation (fees, process, time) was easy to follow. "No" if figures or answers kept changing, no clear total or answer was given when asked, or the customer was left confused' },
    { key: 'answeredWorry', label: 'Answered the worries', ask: 'the agent gave a useful reason or option for the main worry. "N/A" if concerns is empty' },
    { key: 'concernsSettled', label: 'Customer accepted the answers' },
  ],
  closing: [
    { key: 'askedDecision', label: 'Asked for a decision', ask: 'the agent asked the customer to join, pay, book or decide. "N/A" if the customer clearly refused or cannot join' },
    { key: 'nextStep', label: 'Agreed a next step' },
    { key: 'dayFixed', label: 'Fixed a day or time' },
  ],
};
const ANSWERS = ['Yes', 'No', 'N/A'] as const;
type Answer = (typeof ANSWERS)[number];

const PURPOSES = ['Course enquiry', 'Paperwork or payment', 'Student support', 'Other'];
const TOPICS = ['Country', 'Qualification', 'Exam', 'Registration', 'Language test', 'Promise'];
const RISKS = ['Guarantee', 'Pressure', 'None'];

/** A score needs at least this many of the 100 rubric points to be judged. */
const MIN_JUDGED_POINTS = 60;
const MAX_CLAIMS = 6;
const MAX_MISSES = 3;
/** Being weak in an area worth this much rules out "On track", whatever the total. */
const MAJOR_POINTS = 20;

// Accuracy is worked out from the claims below, not rated by the AI
const RATED = RUBRIC.filter((r) => r.key !== 'accuracy').map((r) => r.key);
const askedChecks = (key: string) => CHECKS[key].filter((c) => c.ask);
const skill = (key: string) => object({ ...Object.fromEntries(askedChecks(key).map((c) => [c.key, oneOf(...ANSWERS)])), quote: text });
export const COACHING_FIELDS = {
  callPurpose: oneOf(...PURPOSES),
  transcriptReadable: { type: 'boolean' },
  didWell: text,
  skills: object(Object.fromEntries(RATED.map((key) => [key, skill(key)]))),
  misses: {
    type: 'array',
    items: object({ skill: oneOf(...RATED), title: text, happened: text, quote: text, sayInstead: text }),
  },
  claims: {
    type: 'array',
    items: object({ quote: text, claim: text, topic: text, misheard: { type: 'boolean' }, risk: text }),
  },
};

export const COACHING_RULES = `The remaining fields are a fair, experienced sales trainer's review of the agent, used to decide what to train. Judge only the agent, and only from what was said. Tone and voice cannot be judged from text. The review must agree with concerns, lead and nextAction above.
Speech recognition often drops "thousand" or changes a currency. Never lower a rating or report a miss because of an amount that looks misheard.
- callPurpose: ${PURPOSES[0]} = someone who has not joined yet talks about a course, exam, career path or fees. ${PURPOSES[1]} = mainly about documents, KYC, a loan, payment steps or a link for someone who is already joining. ${PURPOSES[2]} = help for someone who already joined. ${PURPOSES[3]} = wrong number, voicemail, personal call or no real conversation.
- transcriptReadable: false only if most of the call is broken or makes no sense. Wrong words, mixed scripts, odd amounts and missing speaker names are normal and still readable.
- didWell: the agent's main strength on this call, one short sentence.
- skills: answer each question from the whole call with Yes, No or N/A. Yes needs clear words in the transcript. quote: the agent's words that best prove a Yes, or "" if there is none.
${RATED.map((key) => `  - ${key}: ${askedChecks(key).map((c) => `${c.key} = ${c.ask}`).join('; ')}.`).join('\n')}
- misses: the moments that cost the agent the most ground with this customer, at most ${MAX_MISSES}, most costly first. Look for: a buying signal or question that was not used, a worry that was not answered, a confusing or changing answer, talking at length without checking, a need that was not asked about, no clear next step. Look at the whole call, not only its end. Leave out a missing call recording notice, small wording issues and anything about whether exam or country facts are right. Empty if the agent handled the call well.
  - skill: the area to train. title: at most seven words. happened: one short sentence on what went wrong and its effect on the customer.
  - quote: the customer's or agent's line at that moment. Always needed.
  - sayInstead: one or two short sentences the way a counsellor in India would say them, in Hinglish written in Latin letters unless the whole call was in English. It asks a question, shows understanding or checks what the customer thinks, for example "Aapko sabse zyada chinta kis baat ki hai, fees ya time?". It never offers or states anything: no discount, free class, fee, number, date, duration or eligibility rule.
- claims: what the agent stated about which country a course or exam is for, which qualification or experience is needed, which exam, registration or language test applies, and who runs it. Also promises of a sure result and pressure. At most ${MAX_CLAIMS}, most important first, one exam and one country per claim. Leave out fees, discounts, instalments, class times, course length and other details of the institute's own offer. Leave out opinions, small talk, promises to call back or send something, and everything the customer said, including about their own education.
  - quote: the agent's words. claim: a general statement in English that can be understood on its own, naming the exam, country and qualification, for example "A B.Pharm graduate can take exam X to work in country Y". Never include a person's name.
  - topic: one of ${TOPICS.join(', ')}. Use Promise only for a promised result or pressure.
  - misheard: true if the name of the exam, country or qualification looks wrongly transcribed and you cannot tell what was meant.
  - risk: one of ${RISKS.join(', ')}. Guarantee = promises a sure result such as a job, a pass or a salary. Pressure = false urgency or a threat of losing out. Otherwise None.`;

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

const ratingFor = (value: number | null): SkillRating =>
  value === null ? 'Not clear' : value === 1 ? 'Strong' : value >= 0.5 ? 'Okay' : 'Needs work';

/** Answers that follow from the summary of the same call. */
function fromSummary(key: string, s: SummaryFacts): Answer {
  const joined = s.callResult === 'Enrolled' || s.callResult === 'Payment promised';
  const agreed = s.nextAction !== NOT_IDENTIFIED;
  if (key === 'concernsSettled') {
    // Something held the customer back, so not everything was settled even if no single worry was named
    if (!s.concerns.length) return s.lead && s.lead.owner !== 'Customer' ? 'No' : 'N/A';
    return joined || s.concerns.every((c) => c.status === 'Resolved') ? 'Yes' : 'No';
  }
  if (joined) return key === 'nextStep' ? 'Yes' : 'N/A';
  if (s.callResult === 'Not interested' && !agreed) return 'N/A';
  if (key === 'nextStep') return agreed ? 'Yes' : 'No';
  return agreed && s.nextActionWhen !== NOT_IDENTIFIED ? 'Yes' : 'No';
}

const OFFERS = ['discount', 'free', 'muft', 'scholarship', 'offer', 'guarantee', 'refund', 'cashback'];

/** Example lines may be repeated to customers, so one with an offer or a number nobody mentioned on the call is not shown. */
function safeAdvice(line: string, said: string): string {
  const lower = line.toLowerCase();
  const heard = new Set(said.match(/\d+/g));
  const numbers = lower.match(/\d+/g) || [];
  return OFFERS.some((w) => lower.includes(w)) || numbers.some((n) => !heard.has(n)) ? '' : line;
}

type SummaryFacts = Pick<CallSummary, 'callResult' | 'concerns' | 'lead' | 'nextAction' | 'nextActionWhen'>;

/** The AI answers and quotes; the score, the verdict and the final fact status are decided here. */
export function checkCoaching(
  raw: any,
  segments: TranscriptSegment[],
  summary: SummaryFacts,
  verified?: FactCheck[],
): CallCoaching {
  const proof = createProof(segments);
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const pick = (v: unknown, allowed: readonly string[], fallback: string): any =>
    allowed.find((a) => a.toLowerCase() === str(v).toLowerCase()) || fallback;
  const array = (v: unknown): any[] => (Array.isArray(v) ? v : []);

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

  const counselling = raw.callPurpose === PURPOSES[0];
  const transcriptClear = raw.transcriptReadable !== false && !isStuck(segments);
  const canJudge = counselling && transcriptClear;

  // Advice about words that were probably misheard would be wrong advice
  const misheard = factChecks.filter((x) => x.status === 'Unclear').map((x) => x.quote);
  const overlaps = (a: string, b: string) => a.includes(b) || b.includes(a);
  const said = segments.map((x) => x.text).join(' ').toLowerCase();
  const misses: MissedChance[] = [];
  for (const m of canJudge ? array(raw.misses).slice(0, MAX_MISSES) : []) {
    const { quote, time } = proof(m?.quote);
    const happened = str(m?.happened);
    if (time === null || !happened || misheard.some((q) => overlaps(q, quote))) continue;
    misses.push({ skill: pick(m.skill, RATED, 'rapport'), title: str(m.title), happened, quote, time, sayInstead: safeAdvice(str(m.sayInstead), said) });
  }

  const values = new Map<string, number | null>();
  const skills: CoachingSkill[] = RUBRIC.map(({ key, label, points }) => {
    const item = raw.skills?.[key];
    let { quote, time } = proof(item?.quote);
    const checks = (CHECKS[key] || []).map((c) => ({ label: c.label, result: c.ask ? (pick(item?.[c.key], ANSWERS, 'N/A') as Answer) : fromSummary(c.key, summary) }));
    const answered = checks.filter((c) => c.result !== 'N/A');
    let value: number | null = answered.length ? answered.filter((c) => c.result === 'Yes').length / answered.length : null;
    let reason = '';
    let tip = '';
    if (key === 'accuracy') {
      // Scored only on what the fact check confirmed, never on how convincing it sounded.
      const conflicts = factChecks.filter((c) => c.status === 'Wrong');
      const matches = factChecks.filter((c) => c.status === 'Correct');
      ({ quote, time } = conflicts[0] || matches[0] || { quote: '', time: null });
      if (conflicts.length) {
        value = 0;
        reason = `${conflicts.length} ${conflicts.length === 1 ? 'statement' : 'statements'} about a country, qualification or exam looked wrong.`;
        tip = 'Check the official rules before the next call. Listen to the recording first in case the words were misheard.';
      } else if (matches.length) {
        value = 1;
        reason = `${matches.length} ${matches.length === 1 ? 'statement was' : 'statements were'} checked and correct.`;
      } else {
        reason = 'Not scored, because nothing about a country, qualification or exam could be confirmed.';
      }
    }
    if (!canJudge) value = null;
    values.set(key, value);
    // "Strong" is only shown with the agent's own words as proof
    const rating = value === 1 && time === null ? 'Okay' : ratingFor(value);
    return { key, label, points, rating, checks: canJudge ? checks : [], reason, tip, quote, time };
  });

  const judged = skills.filter((s) => s.rating !== 'Not clear');
  const judgedPoints = judged.reduce((sum, s) => sum + s.points, 0);
  const earned = judged.reduce((sum, s) => sum + s.points * (values.get(s.key) ?? 0), 0);
  const score = judgedPoints >= MIN_JUDGED_POINTS ? Math.round((earned / judgedPoints) * 100) : null;
  const verdict = verdictFor(score);
  const heldBack = summary.lead?.owner === 'Counselor' || skills.some((s) => s.rating === 'Needs work' && s.points >= MAJOR_POINTS);

  return {
    version: 3,
    isCounsellingCall: counselling,
    transcriptClear,
    score,
    judgedPoints,
    verdict: verdict === 'On track' && heldBack ? 'Some coaching' : verdict,
    didWell: str(raw.didWell),
    skills,
    misses,
    factChecks,
    unprovenClaims,
  };
}
