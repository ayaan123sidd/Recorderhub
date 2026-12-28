import mongoose, { Schema } from 'mongoose';
import { connectToDatabase } from '@/lib/db';

// One document per call, linked by callId. The calls collection itself is never modified.
const AiCallSummarySchema = new Schema(
  {
    callId: { type: String, required: true, unique: true },
    organizationId: { type: String },
    status: { type: String, enum: ['PROCESSING', 'COMPLETED', 'FAILED'], required: true },
    stage: { type: String, default: '' }, // DOWNLOADING | TRANSCRIBING | SUMMARIZING
    runId: { type: String },
    heartbeatAt: { type: Date },
    errorCode: { type: String, default: '' },
    errorMessage: { type: String, default: '' },
    transcript: { type: Schema.Types.Mixed }, // { text, language, durationSeconds, segments }
    summary: { type: Schema.Types.Mixed },
    coaching: { type: Schema.Types.Mixed }, // review of the counsellor, see CallCoaching
    coachingSkipped: { type: Boolean }, // the call was too short to review
    reviewSource: { type: Schema.Types.Mixed }, // { label, content } the review is based on, kept until it succeeds
    coachingError: { type: String, default: '' },
    coachingModel: { type: String },
    counselorEmail: { type: String },
    provider: { type: String },
    transcribeModel: { type: String },
    summaryModel: { type: String },
    usage: { type: Schema.Types.Mixed },
    requestedBy: { type: String },
    consentConfirmedAt: { type: Date },
    completedAt: { type: Date },
    expiresAt: { type: Date }, // MongoDB deletes the document after this time
  },
  { timestamps: true, collection: 'ai_call_summaries' },
);

const indexReady = new WeakSet<object>();
let separate: Promise<mongoose.Connection> | null = null;

/**
 * Summaries go to AI_SUMMARY_MONGODB_URI when it is set, so testing never writes to the main database.
 * Without it they are stored in the main database.
 */
async function getConnection(): Promise<mongoose.Connection> {
  const uri = (process.env.AI_SUMMARY_MONGODB_URI || '').trim();
  if (!uri) return (await connectToDatabase()).connection;
  separate ??= mongoose
    .createConnection(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 5 })
    .asPromise()
    .catch((err) => {
      separate = null;
      throw err;
    });
  return separate;
}

export async function getSummaryModel(): Promise<mongoose.Model<any>> {
  const connection = await getConnection();
  const model = connection.models.AiCallSummary || connection.model('AiCallSummary', AiCallSummarySchema);
  // The unique index prevents duplicate runs and the expiresAt index deletes old results. They are created
  // here explicitly because the main connection has autoIndex switched off. Creating an index that already exists does nothing.
  if (!indexReady.has(model)) {
    await model.collection.createIndex({ callId: 1 }, { unique: true });
    await model.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await model.collection.createIndex({ counselorEmail: 1 });
    indexReady.add(model);
  }
  return model;
}
