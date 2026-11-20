// Server-side (Node runtime) session checks against MongoDB.
import { connectToDatabase } from '@/lib/db';
import { UserModel, AppSettingModel } from '@/lib/models';
import { verifySession, type SessionPayload } from '@/lib/session';

const SETTINGS_ID = 'auth';
const CACHE_MS = 10_000;

let cachedValidAfter: { value: number; fetchedAt: number } | null = null;

/** Tokens issued before this time (ms) are rejected. Set by "log out all users". */
export async function getSessionsValidAfter(): Promise<number> {
  if (cachedValidAfter && Date.now() - cachedValidAfter.fetchedAt < CACHE_MS) {
    return cachedValidAfter.value;
  }
  await connectToDatabase();
  const doc = await (AppSettingModel as any).findById(SETTINGS_ID).lean().exec();
  const value = doc?.sessionsValidAfter ? new Date(doc.sessionsValidAfter).getTime() : 0;
  cachedValidAfter = { value, fetchedAt: Date.now() };
  return value;
}

export async function revokeAllSessions(byEmail: string): Promise<Date> {
  const now = new Date();
  await connectToDatabase();
  await (AppSettingModel as any)
    .updateOne(
      { _id: SETTINGS_ID },
      { $set: { sessionsValidAfter: now, sessionsRevokedBy: byEmail } },
      { upsert: true },
    )
    .exec();
  cachedValidAfter = { value: now.getTime(), fetchedAt: Date.now() };
  return now;
}

export interface SessionCheck {
  ok: boolean;
  reason?: string;
  session?: SessionPayload;
  user?: any;
}

/** Full check: signature, expiry, not revoked, and the user still exists and is active. */
export async function checkSession(token: string | undefined | null): Promise<SessionCheck> {
  const session = await verifySession(token);
  if (!session) return { ok: false, reason: 'invalid' };

  if (session.iat < (await getSessionsValidAfter())) return { ok: false, reason: 'revoked' };

  await connectToDatabase();
  const user = await (UserModel as any).findOne({ email: session.email }).lean().exec();
  if (!user) return { ok: false, reason: 'user_not_found' };
  if (user.isActive === false) return { ok: false, reason: 'deactivated' };
  if (String(user.role || '').toUpperCase() === 'GUEST' || user.isGuest === true) {
    return { ok: false, reason: 'guest' };
  }

  return { ok: true, session, user };
}
