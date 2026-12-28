import { buildCallScopeCondition } from '@/lib/access-control';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';

/** Keeps only the calls this user is allowed to see. Private calls are always left out. */
export async function filterVisibleCallIds(ids: string[], user: any): Promise<string[]> {
  if (ids.length === 0) return [];
  await connectToDatabase();
  const scope = await buildCallScopeCondition(user);
  const byId = { _id: { $in: ids }, isPrivate: { $ne: true } };
  const calls = await (CallModel as any).find(scope ? { $and: [byId, scope] } : byId).select('_id').lean().exec();
  return calls.map((c: any) => String(c._id));
}
