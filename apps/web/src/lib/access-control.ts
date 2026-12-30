// Role hierarchy and call-visibility rules for the web dashboard.
//
// Levels (highest first):
//   SUPER_ADMIN – full control and sees every call; the only role that can create/edit/delete anything.
//   ADMIN       – sees own calls + everyone below them, can filter and export; no edits.
//   HEAD_OF_SALES – above the Sales Managers; sees own calls + everyone below them; no edits.
//   MANAGER     – (Sales Manager) sees own calls + everyone below them, at any depth; no edits.
//   COUNSELOR   – sees only their own calls.
// The former Team Lead level no longer exists: users still stored as TEAM_LEAD count as MANAGER.
// People at the same level never see each other's teams.
//
// "Who reports to whom" lives on each user as `reportsTo`: a list of manager user _ids
// (a person can report to more than one manager). Visibility follows those links, so a
// person sees everyone below them, at any depth.

import mongoose from 'mongoose';
import { DeviceModel, UserModel } from '@/lib/models';

export type AccessLevel = 'SUPER_ADMIN' | 'ADMIN' | 'HEAD_OF_SALES' | 'MANAGER' | 'COUNSELOR';

/** Position in the hierarchy, highest first. People report only to someone with a lower number. */
export const LEVEL_RANK: Record<AccessLevel, number> = {
  SUPER_ADMIN: 0, ADMIN: 1, HEAD_OF_SALES: 2, MANAGER: 3, COUNSELOR: 4,
};

/** Role value stored on the user for each level that can be assigned (SALES is the existing counselor value). */
export const ROLE_FOR_LEVEL: Record<string, string> = {
  ADMIN: 'ADMIN', HEAD_OF_SALES: 'HEAD_OF_SALES', MANAGER: 'MANAGER', COUNSELOR: 'SALES',
};

export function getAccessLevel(role: unknown): AccessLevel {
  const r = String(role || '').toUpperCase().trim();
  if (r === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (r === 'ADMIN' || r === 'COMPANY_ADMIN') return 'ADMIN';
  if (r === 'HEAD_OF_SALES') return 'HEAD_OF_SALES';
  if (r === 'MANAGER' || r === 'SALES_MANAGER' || r === 'TEAM_LEAD') return 'MANAGER';
  return 'COUNSELOR';
}

/** Only Super Admin may change data (users, teams, calls, settings, releases). */
export function canManage(user: any): boolean {
  return getAccessLevel(user?.role) === 'SUPER_ADMIN';
}

/**
 * Only Super Admin sees every call. Everyone else (Admin included) sees their own calls
 * plus everyone below them, so people at the same level never see each other's teams.
 */
export function canViewAllCalls(user: any): boolean {
  return getAccessLevel(user?.role) === 'SUPER_ADMIN';
}

export interface ScopedUser {
  _id: string;
  email: string;
  firstName?: string;
  lastName?: string;
}

/**
 * Returns the signed-in user plus everyone below them in the reporting tree.
 * Safe against loops in bad data (each user is visited once).
 */
export async function getUsersInScope(user: any): Promise<ScopedUser[]> {
  const selfId = user?._id ? String(user._id) : '';
  if (!selfId) return [];

  const result = new Map<string, ScopedUser>();
  result.set(selfId, {
    _id: selfId,
    email: String(user.email || '').toLowerCase(),
    firstName: user.firstName,
    lastName: user.lastName,
  });

  // A counselor has nobody below them; skip the lookups.
  if (getAccessLevel(user.role) === 'COUNSELOR') return Array.from(result.values());

  let frontier = [selfId];
  for (let depth = 0; depth < 20 && frontier.length > 0; depth++) {
    const children = await (UserModel as any)
      .find({ reportsTo: { $in: frontier } })
      .select('_id email firstName lastName')
      .lean()
      .exec();
    frontier = [];
    for (const c of children) {
      const id = String(c._id);
      if (result.has(id)) continue;
      result.set(id, { _id: id, email: String(c.email || '').toLowerCase(), firstName: c.firstName, lastName: c.lastName });
      frontier.push(id);
    }
  }
  return Array.from(result.values());
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const fullNameOf = (u: { firstName?: string; lastName?: string }) =>
  `${u.firstName || ''} ${u.lastName || ''}`.replace(/\s+/g, ' ').trim();

/** Regex fragment for a name, tolerant of extra spaces between words. */
const namePatternOf = (name: string) => name.split(' ').map(escapeRegex).join('\\s+');

/**
 * Full names of these users that belong to exactly one user in the whole system.
 * Calls/devices that carry only a name are matched by these, so two people
 * with the same name never see each other's calls.
 */
async function getUniqueNames(users: ScopedUser[]): Promise<string[]> {
  const wanted = Array.from(new Set(users.map(fullNameOf).filter((n) => n.length >= 3)));
  if (wanted.length === 0) return [];
  const all = await (UserModel as any).find({}).select('firstName lastName').lean().exec();
  const counts = new Map<string, number>();
  all.forEach((u: any) => {
    const n = fullNameOf(u).toLowerCase();
    if (n) counts.set(n, (counts.get(n) || 0) + 1);
  });
  return wanted.filter((n) => counts.get(n.toLowerCase()) === 1);
}

/**
 * MongoDB condition limiting calls to what this user may see,
 * or null when they may see everything.
 * A call belongs to a user by counselor email, user id, or a device registered to that user.
 */
export async function buildCallScopeCondition(user: any): Promise<any | null> {
  if (canViewAllCalls(user)) return null;
  return buildCallConditionForUsers(await getUsersInScope(user));
}

/** MongoDB condition matching calls made by any of these users. */
async function buildCallConditionForUsers(users: ScopedUser[]): Promise<any> {
  const ids = users.map((u) => u._id);
  const emails = users.map((u) => u.email).filter(Boolean);
  const names = await getUniqueNames(users);
  const namePattern = names.length > 0 ? `^\\s*(${names.map(namePatternOf).join('|')})\\s*$` : '';

  // Devices belonging to these users (by user id, email, or the name the app registered)
  const deviceOr: any[] = [{ userId: { $in: ids } }];
  if (emails.length) deviceOr.push({ counselorEmail: { $in: emails } });
  if (namePattern) deviceOr.push({ agentName: { $regex: namePattern, $options: 'i' } });
  const devices = ids.length > 0
    ? await (DeviceModel as any).find({ $or: deviceOr }).select('deviceId').lean().exec()
    : [];
  const deviceIds = devices.map((d: any) => d.deviceId).filter(Boolean);

  const or: any[] = [];
  if (emails.length > 0) {
    or.push({ counselorEmail: { $regex: `^(${emails.map(escapeRegex).join('|')})$`, $options: 'i' } });
  }
  if (ids.length > 0) or.push({ userId: { $in: ids } });
  if (deviceIds.length > 0) or.push({ deviceId: { $in: deviceIds } });
  // Calls that carry only the counselor's name (e.g. added manually by Super Admin)
  if (namePattern) {
    or.push({ agentName: { $regex: namePattern, $options: 'i' } });
    or.push({ counselorName: { $regex: namePattern, $options: 'i' } });
  }

  // Nobody resolvable: match nothing rather than everything.
  if (or.length === 0) return { _id: { $exists: false } };
  return { $or: or };
}

const isGuestUser = (u: any) => u?.isGuest === true || String(u?.role || '').toUpperCase() === 'GUEST';

export interface FilterPerson {
  _id: string;
  name: string;
  email: string;
  level: AccessLevel;
  /** Indent in the tree: 0 = top of what this viewer can see. */
  depth: number;
}

/**
 * People this viewer may pick in the "Person" filter, in tree order (each manager followed by their team).
 * Super Admin: everyone. Others: themselves + everyone below them. A counselor gets only themselves.
 * Someone with several managers is listed once, under the first of them the viewer can see.
 */
export async function getFilterablePeople(viewer: any): Promise<FilterPerson[]> {
  const viewerId = viewer?._id ? String(viewer._id) : '';
  if (!viewerId) return [];

  const all: any[] = await (UserModel as any)
    .find({})
    .select('_id firstName lastName email role reportsTo isGuest')
    .lean()
    .exec();
  const byId = new Map<string, any>(all.map((u) => [String(u._id), u]));
  const childrenOf = new Map<string, string[]>();
  all.forEach((u) => {
    toManagerIdList(u.reportsTo).forEach((m) => {
      if (!childrenOf.has(m)) childrenOf.set(m, []);
      childrenOf.get(m)!.push(String(u._id));
    });
  });

  // Who this viewer may see
  const allowed = new Set<string>();
  if (canViewAllCalls(viewer)) {
    all.forEach((u) => {
      if (!isGuestUser(u) && getAccessLevel(u.role) !== 'SUPER_ADMIN') allowed.add(String(u._id));
    });
  } else {
    allowed.add(viewerId);
    if (getAccessLevel(viewer.role) !== 'COUNSELOR') {
      let frontier = [viewerId];
      for (let depth = 0; depth < 20 && frontier.length > 0; depth++) {
        const next: string[] = [];
        frontier.forEach((id) =>
          (childrenOf.get(id) || []).forEach((c) => {
            if (!allowed.has(c) && byId.has(c)) {
              allowed.add(c);
              next.push(c);
            }
          })
        );
        frontier = next;
      }
    }
  }

  const nameOf = (id: string) => {
    const u = byId.get(id);
    return fullNameOf(u || {}) || String(u?.email || viewer.email || '');
  };
  // Each person sits under their first visible manager; the viewer is always at the top.
  const parentOf = (id: string) =>
    id === viewerId ? '' : toManagerIdList(byId.get(id)?.reportsTo).find((m) => m !== id && allowed.has(m)) || '';
  const kids = new Map<string, string[]>();
  const roots: string[] = [];
  allowed.forEach((id) => {
    const p = parentOf(id);
    if (p) {
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p)!.push(id);
    } else {
      roots.push(id);
    }
  });
  const byName = (a: string, b: string) => nameOf(a).localeCompare(nameOf(b));

  const out: FilterPerson[] = [];
  const visited = new Set<string>();
  const walk = (id: string, depth: number) => {
    if (visited.has(id)) return;
    visited.add(id);
    const u = byId.get(id) || viewer;
    out.push({ _id: id, name: nameOf(id), email: String(u.email || '').toLowerCase(), level: getAccessLevel(u.role), depth });
    (kids.get(id) || []).sort(byName).forEach((k) => walk(k, depth + 1));
  };
  roots.sort(byName).forEach((r) => walk(r, 0));
  // Anyone left over (bad data with a loop) still shows up
  Array.from(allowed).filter((id) => !visited.has(id)).sort(byName).forEach((id) => walk(id, 0));
  return out;
}

/** Reads the Person filter from a request: ?personId=<user id>&includeTeam=true|false (team included by default). */
export function readPersonFilter(searchParams: URLSearchParams): { personId: string; includeTeam: boolean } {
  const personId = (searchParams.get('personId') || '').trim();
  const includeTeam = (searchParams.get('includeTeam') || 'true').toLowerCase() !== 'false';
  return { personId, includeTeam };
}

/**
 * MongoDB condition for the Person filter: that person's calls, plus everyone below them when includeTeam.
 * The person must be someone this viewer may see; otherwise the request is refused.
 */
export async function buildPersonCallCondition(
  viewer: any,
  personId: string,
  includeTeam: boolean
): Promise<{ ok: boolean; condition: any | null; status?: number; message?: string }> {
  if (!personId) return { ok: true, condition: null };
  if (!mongoose.Types.ObjectId.isValid(personId)) {
    return { ok: false, condition: null, status: 400, message: 'Invalid person selected.' };
  }

  const people = await getFilterablePeople(viewer);
  const allowedIds = new Set(people.map((p) => p._id));
  if (!allowedIds.has(personId)) {
    return { ok: false, condition: null, status: 403, message: "You don't have access to this person's calls." };
  }

  const person = await (UserModel as any).findById(personId).select('_id email firstName lastName').lean().exec();
  if (!person) return { ok: false, condition: null, status: 404, message: 'Person not found.' };

  const users = includeTeam
    ? (await getUsersInScope({ ...person, role: 'MANAGER' })).filter((u) => allowedIds.has(u._id))
    : [{ _id: String(person._id), email: String(person.email || '').toLowerCase(), firstName: person.firstName, lastName: person.lastName }];

  return { ok: true, condition: await buildCallConditionForUsers(users) };
}

/**
 * MongoDB filter for devices this user may see, or null when they may see all.
 * A device belongs to a user by user id, email, or the (unique) name the app registered.
 */
export async function buildDeviceScopeFilter(user: any): Promise<any | null> {
  if (canViewAllCalls(user)) return null;
  const users = await getUsersInScope(user);
  const ids = users.map((u) => u._id);
  const emails = users.map((u) => u.email).filter(Boolean);
  const names = await getUniqueNames(users);
  const or: any[] = [{ userId: { $in: ids } }];
  if (emails.length) or.push({ counselorEmail: { $in: emails } });
  if (names.length) or.push({ agentName: { $regex: `^\\s*(${names.map(namePatternOf).join('|')})\\s*$`, $options: 'i' } });
  return { $or: or };
}

/** Stable key describing a user's call scope, for response caches. */
export function getCallScopeCacheKey(user: any): string {
  return canViewAllCalls(user) ? 'all' : `user:${String(user?._id || 'none')}`;
}

/**
 * A user may report to several managers. `reportsTo` is stored as a list of user ids;
 * older records may hold a single id string. This turns either form (or a request value) into a clean list.
 */
export function toManagerIdList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : value ? [value] : [];
  return Array.from(new Set(raw.map((v) => String(v || '').trim()).filter(Boolean)));
}

/**
 * Validates proposed manager(s) for a user.
 * Returns an error message, or null if they are fine.
 */
export async function validateReportsTo(userId: string, reportsTo: string | string[] | null): Promise<string | null> {
  const ids = toManagerIdList(reportsTo);
  if (ids.length === 0) return null;
  if (ids.some((id) => !mongoose.Types.ObjectId.isValid(id))) return 'Invalid manager selected.';
  if (userId && ids.includes(userId)) return 'A user cannot report to themselves.';

  const found = await (UserModel as any).find({ _id: { $in: ids } }).select('_id').lean().exec();
  if (found.length !== ids.length) return 'A selected manager does not exist.';

  if (userId) {
    // No manager may be someone below this user, or the tree would loop.
    // (role MANAGER just forces a full walk of the branch, whatever the user's real role is)
    const below = new Set((await getUsersInScope({ _id: userId, role: 'MANAGER' })).map((u) => u._id));
    if (ids.some((id) => below.has(id))) {
      return 'This would create a loop: a selected manager already reports to this user.';
    }
  }
  return null;
}
