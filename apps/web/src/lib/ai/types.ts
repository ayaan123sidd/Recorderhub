export const NOT_IDENTIFIED = 'Not identified';

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export type CallResult =
  | 'Enrolled'
  | 'Payment promised'
  | 'Follow-up agreed'
  | 'Undecided'
  | 'Not interested'
  | 'No real conversation'
  | 'Other';

export interface KeyMoment {
  /** Seconds from the start of the recording. */
  time: number;
  type: 'Need' | 'Price' | 'Concern' | 'Interest' | 'Commitment' | 'Lead' | 'Missed' | 'Other';
  title: string;
  /** Exact words from the transcript. */
  quote: string;
}

export interface CallConcern {
  concern: string;
  status: 'Resolved' | 'Partly' | 'Open';
  agentReply: string;
  /** The customer's exact words, or empty. */
  quote: string;
  time: number | null;
}

/** What kept the customer from joining on this call. */
export interface LeadBlocker {
  reason: string;
  /** Who could have changed the result. */
  owner: 'Counselor' | 'Customer' | 'Both' | 'Not clear';
  detail: string;
  quote: string;
  time: number | null;
}

/** A moment where the agent lost ground, with what to say instead. */
export interface MissedChance {
  skill: string;
  title: string;
  happened: string;
  quote: string;
  time: number;
  sayInstead: string;
}

export type SkillRating = 'Strong' | 'Okay' | 'Needs work' | 'Not clear';
export type TrainingVerdict = 'On track' | 'Some coaching' | 'Needs training' | 'Not enough to judge';

export interface CoachingSkill {
  key: string;
  label: string;
  points: number;
  rating: SkillRating;
  /** The yes/no questions behind the rating. */
  checks: { label: string; result: 'Yes' | 'No' | 'N/A' }[];
  reason: string;
  tip: string;
  /** The agent's exact words, or empty. */
  quote: string;
  time: number | null;
}

/** One thing the agent stated about a country, qualification or exam, or a promise that carries a risk. */
export interface FactCheck {
  claim: string;
  quote: string;
  time: number;
  topic: string;
  /** Unclear: probably misheard. Not checked: a promise, which cannot be looked up. */
  status: 'Correct' | 'Wrong' | 'Not confirmed' | 'Unclear' | 'Not checked';
  /** The right information, when confirmed. */
  note: string;
  source: string;
  risk: 'Guarantee' | 'Pressure' | 'None';
}

export interface CallCoaching {
  /** 3: scored from yes/no checks. Version 2 scores are not comparable. */
  version: 3;
  isCounsellingCall: boolean;
  /** False when the transcript is too broken to judge anyone by it. */
  transcriptClear: boolean;
  /** 0 to 100, or null when too little could be judged. */
  score: number | null;
  judgedPoints: number;
  verdict: TrainingVerdict;
  didWell: string;
  skills: CoachingSkill[];
  misses: MissedChance[];
  factChecks: FactCheck[];
  /** Statements left out because their exact words are not in the transcript. */
  unprovenClaims: number;
}

export interface CallSummary {
  version: 2;
  headline: string;
  callResult: CallResult;
  customerName: string;
  customerIntent: string;
  mainDiscussionPoints: string[];
  customerQuestions: string[];
  customerObjections: string[];
  concerns: CallConcern[];
  /** Null when the customer joined or there was no real conversation. */
  lead: LeadBlocker | null;
  customerInterestLevel: 'High' | 'Medium' | 'Low' | 'Not identified';
  customerInterestEvidence: string;
  /** Only what was agreed on the call. */
  nextAction: string;
  nextActionOwner: string;
  nextActionWhen: string;
  /** The AI's own idea, always shown as a suggestion. */
  suggestedNextStep: string;
  importantCommitments: string[];
  amountsMentioned: string[];
  keyMoments: KeyMoment[];
  overallSummary: string;
}

export interface TranscriptionResult {
  text: string;
  language: string;
  durationSeconds: number;
  segments: TranscriptSegment[];
}

export interface ChatRequest {
  system: string;
  user: string;
  maxTokens: number;
  /** How much the model thinks first, if it supports that. Default low. */
  effort?: 'low' | 'medium';
  /** When set, the reply must be JSON matching this schema. */
  schema?: { name: string; schema: Record<string, unknown> };
}

export interface ChatResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
}

/** Implement this to add another AI provider, then register it in provider.ts. */
export interface AiProvider {
  name: string;
  transcribe(audio: { data: Buffer; fileName: string; mime: string }, model: string): Promise<TranscriptionResult>;
  chat(request: ChatRequest, model: string): Promise<ChatResult>;
}

/** An error whose message is safe to show to the user. */
export class AiSummaryError extends Error {
  constructor(
    public code: string,
    message: string,
    public httpStatus = 500,
  ) {
    super(message);
    this.name = 'AiSummaryError';
  }
}
