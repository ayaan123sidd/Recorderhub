import { randomUUID } from 'node:crypto';
import { splitAudio, detectFormat, type AudioFormat } from './audio-chunks';
import { convertToMp3, loadCallAudio } from './audio-source';
import { reviewCounselor, verdictFor } from './coaching';
import { getAiConfig } from './config';
import { getAiProvider } from './provider';
import { getSummaryModel } from './summary-store';
import { summarizeTranscript } from './summarize';
import { AiSummaryError, type TranscriptSegment, type TranscriptionResult } from './types';

/** A run with no sign of life for this long (e.g. server restarted) may be started again. */
const STALE_MS = 5 * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;

const MIME: Partial<Record<AudioFormat, string>> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/mp4', // repacked as M4A by splitAudio
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
};

interface Usage {
  audioSeconds: number;
  audioRequests: number;
  promptTokens: number;
  completionTokens: number;
  chatRequests: number;
  downloadMs: number;
  transcribeMs: number;
  summaryMs: number;
  coachingMs: number;
  totalMs: number;
  transcriptReused: boolean;
}

/** The summary is ready but the counsellor review failed, so only the review has to be made again. */
const isReviewPending = (doc: any): boolean => Boolean(doc?.summary && doc.reviewSource?.content && !doc.coaching);

/** What the browser receives. Internal fields stay on the server. */
export function toPublicSummary(doc: any) {
  if (!doc) return null;
  const stale = doc.status === 'PROCESSING' && Date.now() - new Date(doc.heartbeatAt || 0).getTime() > STALE_MS;
  return {
    status: stale ? 'FAILED' : doc.status,
    stage: doc.stage || '',
    errorMessage: stale ? 'Processing was interrupted. Please try again.' : doc.errorMessage || '',
    failedAt: doc.status === 'FAILED' ? doc.heartbeatAt || null : null,
    transcript: doc.transcript || null,
    summary: doc.summary || null,
    coaching: doc.coaching?.version === 2 ? doc.coaching : null,
    coachingError: doc.coachingError || '',
    coachingSkipped: doc.coachingSkipped === true,
    reviewPending: isReviewPending(doc),
    transcribeModel: doc.transcribeModel || '',
    summaryModel: doc.summaryModel || '',
    usage: doc.usage || null,
    completedAt: doc.completedAt || null,
    expiresAt: doc.expiresAt || null,
  };
}

export async function getCallSummary(callId: string) {
  const Model = await getSummaryModel();
  return Model.findOne({ callId, ...notExpired() }).lean().exec();
}

/** MongoDB removes expired documents about once a minute; this hides them in the meantime. */
const notExpired = () => ({ expiresAt: { $not: { $lte: new Date() } } });

const newExpiry = () => new Date(Date.now() + getAiConfig().retentionDays * 24 * 60 * 60 * 1000);

/** Which of these calls have a finished summary: call id -> when it will be deleted. */
export async function findSavedSummaries(callIds: string[]): Promise<Record<string, Date | null>> {
  if (callIds.length === 0) return {};
  const Model = await getSummaryModel();
  const docs = await Model.find({ callId: { $in: callIds }, summary: { $exists: true }, ...notExpired() })
    .select('callId expiresAt')
    .lean()
    .exec();
  return Object.fromEntries(docs.map((d: any) => [d.callId, d.expiresAt || null]));
}

/** A single call says little about a counsellor, so a pattern is only reported from this many calls. */
const MIN_TREND_CALLS = 3;

/** How this counsellor did across their saved calls. onlyVisible keeps the calls the viewer may see. */
export async function getCounselorTrend(email: string, onlyVisible: (callIds: string[]) => Promise<string[]>) {
  if (!email) return null;
  const Model = await getSummaryModel();
  const docs: any[] = await Model.find({ counselorEmail: email, 'coaching.version': 2, 'coaching.score': { $type: 'number' }, ...notExpired() })
    .select('callId coaching.score coaching.skills')
    .sort({ completedAt: -1 })
    .limit(100)
    .lean()
    .exec();
  const visible = new Set(docs.length ? await onlyVisible(docs.map((d) => d.callId)) : []);
  const reviews = docs.filter((d) => visible.has(d.callId)).map((d) => d.coaching);
  if (reviews.length < MIN_TREND_CALLS) return { calls: reviews.length, needed: MIN_TREND_CALLS };

  const averageScore = Math.round(reviews.reduce((sum, r) => sum + r.score, 0) / reviews.length);
  const weak = new Map<string, { label: string; weakCalls: number; judgedCalls: number }>();
  for (const skill of reviews.flatMap((r) => r.skills)) {
    if (skill.rating === 'Not clear') continue;
    const entry = weak.get(skill.key) || { label: skill.label, weakCalls: 0, judgedCalls: 0 };
    entry.judgedCalls++;
    if (skill.rating === 'Needs work') entry.weakCalls++;
    weak.set(skill.key, entry);
  }
  return {
    calls: reviews.length,
    needed: MIN_TREND_CALLS,
    averageScore,
    verdict: verdictFor(averageScore),
    // Weak in at least two calls and in at least half of those where it could be judged
    trainingNeeds: Array.from(weak.values())
      .filter((w) => w.weakCalls >= 2 && w.weakCalls * 2 >= w.judgedCalls)
      .sort((a, b) => b.weakCalls / b.judgedCalls - a.weakCalls / a.judgedCalls),
  };
}

/**
 * Starts processing one call and returns at once; progress is saved on the document.
 * Returns the existing document untouched if it is finished (unless regenerating) or already running.
 */
export async function startCallSummary(call: any, options: { regenerate: boolean; requestedBy: string }) {
  const config = getAiConfig();
  const Model = await getSummaryModel();
  const callId = String(call._id);
  getAiProvider(); // fail early on a bad provider setting

  await Model.deleteOne({ callId, expiresAt: { $lte: new Date() } }).exec();
  const existing: any = await Model.findOne({ callId }).lean().exec();
  if (existing?.status === 'COMPLETED' && !options.regenerate) return { started: false, doc: existing };

  const runId = randomUUID();
  const now = new Date();
  try {
    const doc: any = await Model.findOneAndUpdate(
      {
        callId,
        $or: [{ status: { $ne: 'PROCESSING' } }, { heartbeatAt: { $lt: new Date(Date.now() - STALE_MS) } }],
      },
      {
        $set: {
          status: 'PROCESSING',
          stage: 'DOWNLOADING',
          runId,
          heartbeatAt: now,
          errorCode: '',
          errorMessage: '',
          organizationId: call.organizationId,
          counselorEmail: String(call.counselorEmail || '').toLowerCase().trim(),
          provider: config.provider,
          requestedBy: options.requestedBy,
          consentConfirmedAt: now,
          expiresAt: newExpiry(),
        },
      },
      { new: true, upsert: true },
    )
      .lean()
      .exec();
    // A transcript made with another model is replaced, so that switching to a better model takes effect
    const saved = doc.transcribeModel === config.transcribeModel ? doc : {};
    void processCall(call, callId, runId, saved.transcript, isReviewPending(saved) ? saved.reviewSource : undefined);
    return { started: true, doc };
  } catch (err: any) {
    // Someone else's run holds this call: the upsert hits the unique callId index.
    if (err?.code === 11000) return { started: false, doc: await Model.findOne({ callId }).lean().exec() };
    throw err;
  }
}

async function processCall(
  call: any,
  callId: string,
  runId: string,
  savedTranscript?: TranscriptionResult,
  savedReviewSource?: { label: string; content: string },
) {
  const config = getAiConfig();
  const startedAt = Date.now();
  const usage: Usage = {
    audioSeconds: 0,
    audioRequests: 0,
    promptTokens: 0,
    completionTokens: 0,
    chatRequests: 0,
    downloadMs: 0,
    transcribeMs: 0,
    summaryMs: 0,
    coachingMs: 0,
    totalMs: 0,
    transcriptReused: false,
  };
  // Filtering on runId stops an old, replaced run from overwriting a newer one.
  const save = async (fields: Record<string, unknown>) =>
    (await getSummaryModel()).updateOne({ callId, runId }, { $set: { ...fields, heartbeatAt: new Date() } }).exec();
  const heartbeat = setInterval(() => void save({}).catch(() => {}), HEARTBEAT_MS);

  try {
    let transcript = savedTranscript;
    if (transcript?.text) {
      usage.transcriptReused = true;
    } else {
      const audio = await loadCallAudio(call);
      usage.downloadMs = Date.now() - startedAt;
      await save({ stage: 'TRANSCRIBING' });
      const t = Date.now();
      transcript = await transcribeRecording(audio, usage);
      usage.transcribeMs = Date.now() - t;
      if (!transcript.text) throw new AiSummaryError('NO_SPEECH', 'No speech was found in this recording.', 422);
      // Saved now so that a failed summary can be retried without transcribing again.
      await save({ transcript, transcribeModel: config.transcribeModel, reviewSource: null });
    }

    const { segments, durationSeconds } = transcript;
    let reviewSource = savedReviewSource;
    if (reviewSource) {
      await save({ stage: 'COACHING', coachingError: '' });
    } else {
      await save({ stage: 'SUMMARIZING' });
      const s = Date.now();
      const { summary, label, content } = await summarizeTranscript(transcript, usage);
      usage.summaryMs = Date.now() - s;
      const coachingSkipped = durationSeconds < config.minReviewSeconds;
      if (!coachingSkipped) reviewSource = { label, content };
      // Shown already while the counsellor review is being written
      await save({
        stage: 'COACHING',
        summary,
        summaryModel: config.summaryModel,
        coaching: null,
        coachingError: '',
        coachingSkipped,
        reviewSource: reviewSource || null,
      });
    }

    const c = Date.now();
    let coaching = null;
    let coachingError = '';
    try {
      if (reviewSource) coaching = await reviewCounselor({ ...reviewSource, segments, durationSeconds }, usage);
    } catch (err: any) {
      // The summary is still useful on its own, so it is kept.
      const known = err instanceof AiSummaryError;
      console.error(`[AI] Counsellor review failed call=${callId} code=${known ? err.code : err?.name || 'Error'}`);
      coachingError = known ? err.message : 'Something went wrong while reviewing the counsellor.';
    }
    usage.coachingMs = Date.now() - c;
    usage.totalMs = Date.now() - startedAt;
    await save({ status: 'COMPLETED', stage: '', coaching, coachingError, reviewSource: coaching ? null : reviewSource || null, coachingModel: config.coachingModel, usage, completedAt: new Date(), expiresAt: newExpiry() });
    console.log(
      `[AI] Summary done call=${callId} audio=${Math.round(usage.audioSeconds)}s transcribe=${usage.transcribeMs}ms ` +
        `summary=${usage.summaryMs}ms coaching=${usage.coachingMs}ms tokens=${usage.promptTokens}+${usage.completionTokens}`,
    );
  } catch (err: any) {
    const known = err instanceof AiSummaryError;
    console.error(`[AI] Summary failed call=${callId} code=${known ? err.code : err?.name || 'Error'}`);
    await save({
      status: 'FAILED',
      stage: '',
      errorCode: known ? err.code : 'INTERNAL',
      errorMessage: known ? err.message : 'Something went wrong while creating the summary.',
    }).catch(() => {});
  } finally {
    clearInterval(heartbeat);
  }
}

async function transcribeRecording(audio: Buffer, usage: Usage): Promise<TranscriptionResult> {
  const config = getAiConfig();
  const provider = getAiProvider();
  let data = audio;
  let format = detectFormat(data);
  let chunks = MIME[format] ? splitAudio(data, format, config.maxUploadBytes) : null;
  if (!chunks && config.ffmpegPath) {
    data = await convertToMp3(data, config.ffmpegPath);
    format = 'mp3';
    chunks = splitAudio(data, format, config.maxUploadBytes);
  }
  if (!chunks) {
    throw MIME[format]
      ? new AiSummaryError('AUDIO_TOO_LARGE', `This ${format.toUpperCase()} recording is over the upload limit and needs ffmpeg to be split.`, 413)
      : new AiSummaryError('AUDIO_UNSUPPORTED', 'This recording format is not supported without ffmpeg.', 415);
  }

  const segments: TranscriptSegment[] = [];
  let language = '';
  let durationSeconds = 0;
  for (const chunk of chunks) {
    const part = await provider.transcribe(
      { data: chunk.data, fileName: `audio.${format === 'aac' ? 'm4a' : format}`, mime: MIME[format]! },
      config.transcribeModel,
    );
    usage.audioRequests++;
    usage.audioSeconds += part.durationSeconds;
    language ||= part.language;
    durationSeconds = Math.max(durationSeconds, chunk.start + part.durationSeconds);
    for (const s of part.segments) {
      const start = chunk.start + s.start;
      const end = chunk.start + s.end;
      const middle = (start + end) / 2;
      if (middle >= chunk.keepFrom && middle < chunk.keepTo) segments.push({ start, end, text: s.text });
    }
  }
  return { text: segments.map((s) => s.text).join(' '), language, durationSeconds, segments };
}
