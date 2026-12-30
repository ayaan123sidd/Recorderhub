import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose, { Schema } from 'mongoose';
import { costOf, getPrices, MIN_BILLED_AUDIO_SECONDS } from './pricing';
import { getSummaryConnection } from './summary-store';

export interface CostLine {
  model: string;
  kind: 'audio' | 'chat';
  requests: number;
  audioSeconds: number;
  /** Every request counts for at least the minimum length. */
  billedAudioSeconds: number;
  promptTokens: number;
  /** The part of promptTokens billed at the lower cached price. */
  cachedTokens: number;
  completionTokens: number;
  costUsd: number;
  /** False when the model has no known price, so its cost is missing from the total. */
  priced: boolean;
}

// One document per run. Kept separately from the summary, which is deleted after some days and replaced when
// it is made again. Holds no names, phone numbers or words from the call.
const AiCostSchema = new Schema(
  {
    runId: { type: String, required: true },
    callId: { type: String, required: true },
    status: { type: String, enum: ['COMPLETED', 'FAILED'], required: true },
    provider: { type: String },
    requestedBy: { type: String },
    lines: { type: [Schema.Types.Mixed], default: [] },
    costUsd: { type: Number, required: true },
    createdAt: { type: Date, required: true },
  },
  { collection: 'ai_summary_costs', autoIndex: false, autoCreate: false, versionKey: false },
);

const currentRun = new AsyncLocalStorage<Map<string, CostLine>>();

/** Runs fn and adds every AI request made inside it to lines, even when fn fails later. */
export function measureCost<T>(lines: Map<string, CostLine>, fn: () => Promise<T>): Promise<T> {
  return currentRun.run(lines, fn);
}

export type ApiUse =
  | { kind: 'audio'; model: string; audioSeconds: number }
  | { kind: 'chat'; model: string; promptTokens: number; cachedTokens: number; completionTokens: number };

/** Called by the provider for each request the AI service answered. */
export function recordUse(use: ApiUse) {
  const lines = currentRun.getStore();
  if (!lines) return;
  const key = `${use.kind}:${use.model}`;
  const line: CostLine = lines.get(key) || {
    model: use.model, kind: use.kind, requests: 0, audioSeconds: 0, billedAudioSeconds: 0,
    promptTokens: 0, cachedTokens: 0, completionTokens: 0, costUsd: 0, priced: true,
  };
  line.requests++;
  if (use.kind === 'audio') {
    line.audioSeconds += use.audioSeconds;
    line.billedAudioSeconds += Math.max(use.audioSeconds, MIN_BILLED_AUDIO_SECONDS);
  } else {
    line.promptTokens += use.promptTokens;
    line.cachedTokens += use.cachedTokens;
    line.completionTokens += use.completionTokens;
  }
  lines.set(key, line);
}

async function getCostModel(): Promise<mongoose.Model<any>> {
  const connection = await getSummaryConnection();
  return connection.models.AiSummaryCost || connection.model('AiSummaryCost', AiCostSchema);
}

/**
 * Saves what one run used, at the prices of this moment: a later price change must not alter past cost.
 * Never throws: a logging problem must not break the summary.
 */
export async function saveCost(
  run: { runId: string; callId: string; status: 'COMPLETED' | 'FAILED'; provider: string; requestedBy: string },
  lines: Map<string, CostLine>,
) {
  if (lines.size === 0) return; // nothing was sent to the AI service
  try {
    const { prices } = await getPrices();
    const list = Array.from(lines.values()).map((line) => {
      const cost = costOf(line, prices);
      return { ...line, costUsd: cost ?? 0, priced: cost !== null };
    });
    const Model = await getCostModel();
    await Model.collection.createIndex({ createdAt: -1 });
    await Model.create({ ...run, lines: list, costUsd: list.reduce((sum, l) => sum + l.costUsd, 0), createdAt: new Date() });
  } catch (err: any) {
    console.error(`[AI] Cost log failed call=${run.callId}: ${err?.name || 'Error'}`);
  }
}

/** Recordings listed at most, newest first. The totals always cover all of them. */
const MAX_RECORDINGS = 100;

/** The report for runs in this period; null means all time. */
export function costReportPipeline(period: { $gte?: Date; $lte?: Date } | null): any[] {
  const sumLines = {
    requests: { $sum: '$lines.requests' },
    audioSeconds: { $sum: '$lines.audioSeconds' },
    promptTokens: { $sum: '$lines.promptTokens' },
    cachedTokens: { $sum: '$lines.cachedTokens' },
    completionTokens: { $sum: '$lines.completionTokens' },
    costUsd: { $sum: '$lines.costUsd' },
    priced: { $min: '$lines.priced' },
  };
  return [
    ...(period ? [{ $match: { createdAt: period } }] : []),
    {
      $facet: {
        total: [
          { $set: { requests: { $sum: '$lines.requests' } } },
          {
            $group: {
              _id: null, costUsd: { $sum: '$costUsd' }, runs: { $sum: 1 }, requests: { $sum: '$requests' }, calls: { $addToSet: '$callId' },
            },
          },
          { $project: { _id: 0, costUsd: 1, runs: 1, requests: 1, recordings: { $size: '$calls' } } },
        ],
        byModel: [
          { $unwind: '$lines' },
          { $group: { _id: { model: '$lines.model', kind: '$lines.kind' }, ...sumLines } },
          { $sort: { costUsd: -1, '_id.model': 1 } },
          { $set: { model: '$_id.model', kind: '$_id.kind' } },
          { $unset: '_id' },
        ],
        // One recording can have several runs (made again, or failed first): all of them count towards its cost
        recordings: [
          { $sort: { createdAt: -1 } },
          {
            $group: {
              _id: '$callId',
              costUsd: { $sum: '$costUsd' },
              runs: { $sum: 1 },
              failedRuns: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
              lastRunAt: { $first: '$createdAt' },
              lines: { $push: '$lines' },
            },
          },
          { $sort: { lastRunAt: -1, _id: 1 } },
          { $limit: MAX_RECORDINGS },
          { $set: { callId: '$_id', lines: { $reduce: { input: '$lines', initialValue: [], in: { $concatArrays: ['$$value', '$$this'] } } } } },
          { $unset: '_id' },
        ],
      },
    },
  ];
}

/** Adds up a recording's lines so that each model appears once. */
export function mergeLines(lines: CostLine[]): CostLine[] {
  const merged = new Map<string, CostLine>();
  for (const line of lines) {
    const key = `${line.kind}:${line.model}`;
    const m = merged.get(key);
    if (!m) {
      merged.set(key, { ...line });
      continue;
    }
    m.requests += line.requests;
    m.audioSeconds += line.audioSeconds;
    m.billedAudioSeconds += line.billedAudioSeconds;
    m.promptTokens += line.promptTokens;
    m.cachedTokens += line.cachedTokens;
    m.completionTokens += line.completionTokens;
    m.costUsd += line.costUsd;
    m.priced &&= line.priced;
  }
  return Array.from(merged.values());
}

export async function getCostReport(period: { $gte?: Date; $lte?: Date } | null) {
  const Model = await getCostModel();
  const [found] = await Model.aggregate(costReportPipeline(period)).exec();
  return {
    total: found?.total?.[0] || { costUsd: 0, runs: 0, requests: 0, recordings: 0 },
    byModel: found?.byModel || [],
    recordings: (found?.recordings || []).map((r: any) => ({ ...r, lines: mergeLines(r.lines) })),
  };
}
