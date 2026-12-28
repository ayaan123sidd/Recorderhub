// Settings for the AI call summary feature (POC). Server-side only.
// The feature is off unless AI_SUMMARY_ENABLED=true, so deploying this code changes nothing by itself.

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export function getAiConfig() {
  return {
    enabled: (process.env.AI_SUMMARY_ENABLED || '').trim().toLowerCase() === 'true',
    provider: (process.env.AI_PROVIDER || 'groq').trim().toLowerCase(),
    /** In tests on Hindi calls the faster whisper-large-v3-turbo wrote broken English; whisper-large-v3 did not. */
    transcribeModel: process.env.AI_TRANSCRIBE_MODEL || 'whisper-large-v3',
    summaryModel: process.env.AI_SUMMARY_MODEL || 'openai/gpt-oss-120b',
    /** Reviews the counsellor. Must quote Hindi exactly: in tests gpt-oss-120b did, qwen3.8-27b did not. */
    coachingModel: process.env.AI_COACHING_MODEL || process.env.AI_SUMMARY_MODEL || 'openai/gpt-oss-120b',
    /** Calls shorter than this get no counsellor review: too little is said to judge anyone. */
    minReviewSeconds: num(process.env.AI_MIN_REVIEW_SECONDS, 60),
    /** Compares statements about countries, qualifications and exams with exam-facts.ts. */
    factCheckModel: process.env.AI_FACT_CHECK_MODEL || 'qwen/qwen3.8-27b',
    /** Saved transcripts and summaries are deleted automatically after this many days. */
    retentionDays: num(process.env.AI_SUMMARY_RETENTION_DAYS, 15),
    /** Groq's free tier accepts files up to 25 MB; stay a little below it. */
    maxUploadBytes: Math.floor(num(process.env.AI_MAX_UPLOAD_MB, 24) * 1024 * 1024),
    /** Tokens per minute allowed for the summary model (input + output). */
    tokensPerMinute: num(process.env.AI_SUMMARY_TPM, 8000),
    /** Optional. Only needed for formats the provider rejects (AMR) and M4A files over the limit. */
    ffmpegPath: (process.env.FFMPEG_PATH || '').trim(),
  };
}
