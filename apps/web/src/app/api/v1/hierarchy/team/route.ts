// "Build Team": pick one manager, tick the people under them, save. (Super Admin only)
//
// POST { managerId, managerLevel, memberIds, keepOtherManagers? }
//  - sets the manager's level (Admin / Sales Manager / Team Lead)
//  - ticked people report to this manager (by default this replaces their old manager;
//    with keepOtherManagers they keep their other managers too)
//  - people who reported to this manager but are no longer ticked are taken off this manager
// The whole result is checked (levels, no loops) before anything is written.

import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import { cacheDel } from '@/lib/cache';
import { COUNSELORS_CACHE_KEY } from '@/lib/cache-service';
import { requireAdmin } from '@/lib/require-session';
import { getAccessLevel, toManagerIdList, type AccessLevel } from '@/lib/access-control';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const ROLE_FOR_LEVEL: Record<string, string> = { ADMIN: 'ADMIN', MANAGER: 'MANAGER', TEAM_LEAD: 'TEAM_LEAD', COUNSELOR: 'SALES' };
const RANK: Record<AccessLevel, number> = { SUPER_ADMIN: 0, ADMIN: 1, MANAGER: 2, TEAM_LEAD: 3, COUNSELOR: 4 };
const LABEL: Record<AccessLevel, string> = {
  SUPER_ADMIN: 'Super Admin', ADMIN: 'Admin', MANAGER: 'Sales Manager', TEAM_LEAD: 'Team Lead', COUNSELOR: 'Counselor',
};

const bad = (message: string) => NextResponse.json({ message }, { status: 400 });

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = (await req.json().catch(() => null)) || {};
    const managerId = typeof body.managerId === 'string' ? body.managerId.trim() : '';
    const managerLevel = String(body.managerLevel || '').toUpperCase() as AccessLevel;
    const memberIds = toManagerIdList(body.memberIds);
    const keepOtherManagers = body.keepOtherManagers === true;

    if (!mongoose.Types.ObjectId.isValid(managerId)) return bad('Please choose a manager.');
    if (!['ADMIN', 'MANAGER', 'TEAM_LEAD'].includes(managerLevel)) return bad('Manager level must be Admin, Sales Manager or Team Lead.');
    if (memberIds.includes(managerId)) return bad('A manager cannot be in their own team.');

    // Current state of everyone who can be in the hierarchy
    const docs = await (UserModel as any)
      .find({ role: { $ne: 'SUPER_ADMIN' } })
      .select('_id firstName lastName email role reportsTo isGuest')
      .lean()
      .exec();
    const state = new Map<string, { name: string; level: AccessLevel; reportsTo: string[]; guest: boolean; origLevel: AccessLevel; origReportsTo: string[] }>();
    docs.forEach((d: any) => {
      const level = getAccessLevel(d.role);
      const reportsTo = toManagerIdList(d.reportsTo);
      state.set(String(d._id), {
        name: `${d.firstName || ''} ${d.lastName || ''}`.trim() || d.email,
        level,
        reportsTo,
        guest: d.isGuest === true || String(d.role || '').toUpperCase() === 'GUEST',
        origLevel: level,
        origReportsTo: reportsTo,
      });
    });

    const manager = state.get(managerId);
    if (!manager || manager.level === 'SUPER_ADMIN') return bad('Manager not found.');
    if (manager.guest) return bad(`${manager.name} is a resigned (guest) user.`);

    // 1. Manager's level
    manager.level = managerLevel;
    if (managerLevel === 'ADMIN') manager.reportsTo = []; // Admins sit at the top

    // 2. Ticked people report to this manager
    const memberSet = new Set(memberIds);
    for (const id of memberIds) {
      const m = state.get(id);
      if (!m || m.level === 'SUPER_ADMIN') return bad('A selected person was not found. Refresh and try again.');
      if (m.guest) return bad(`${m.name} is a resigned (guest) user.`);
      if (m.level === 'ADMIN') return bad(`${m.name} is an Admin; Admins cannot be in a team.`);
      m.reportsTo = keepOtherManagers ? Array.from(new Set([...m.reportsTo, managerId])) : [managerId];
    }

    // 3. People no longer ticked are taken off this manager
    state.forEach((u, id) => {
      if (!memberSet.has(id) && u.reportsTo.includes(managerId)) {
        u.reportsTo = u.reportsTo.filter((x) => x !== managerId);
      }
    });

    // 4. Check the result for everyone this save touches: every manager above the person, no loops.
    //    (Affected = anyone whose links changed, plus the manager and the people under the manager.)
    const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
    const affected = new Set<string>([managerId]);
    state.forEach((u, id) => {
      if (!sameList(u.reportsTo, u.origReportsTo) || u.reportsTo.includes(managerId)) affected.add(id);
    });
    for (const id of Array.from(affected)) {
      const u = state.get(id)!;
      for (const mid of u.reportsTo) {
        const boss = state.get(mid);
        if (!boss) continue; // stale link to a deleted user; ignored everywhere else too
        if (RANK[boss.level] >= RANK[u.level]) {
          if (mid === managerId) {
            return bad(`${u.name} is a ${LABEL[u.level]}, so they can't be in the team of a ${LABEL[managerLevel]}. Only people at a lower level can be added.`);
          }
          if (id === managerId) {
            return bad(`${manager.name} reports to ${boss.name} (${LABEL[boss.level]}). As ${LABEL[managerLevel]} they would not be below their own manager. Change ${boss.name}'s level first, or remove that link.`);
          }
          return bad(`${u.name} reports to ${boss.name}, who would no longer be above them.`);
        }
      }
    }
    const visiting = new Set<string>();
    const done = new Set<string>();
    const hasLoop = (id: string): boolean => {
      if (done.has(id)) return false;
      if (visiting.has(id)) return true;
      visiting.add(id);
      for (const mid of state.get(id)?.reportsTo || []) {
        if (state.has(mid) && hasLoop(mid)) return true;
      }
      visiting.delete(id);
      done.add(id);
      return false;
    };
    for (const id of Array.from(state.keys())) {
      if (hasLoop(id)) return bad('This would create a loop (someone would end up reporting to a person below them).');
    }

    // 5. Write only what changed
    let changed = 0;
    for (const [id, u] of Array.from(state.entries())) {
      const set: any = {};
      if (u.level !== u.origLevel) set.role = ROLE_FOR_LEVEL[u.level];
      if (!sameList(u.reportsTo, u.origReportsTo)) set.reportsTo = u.reportsTo;
      if (Object.keys(set).length > 0) {
        await (UserModel as any).updateOne({ _id: id }, { $set: set }).exec();
        changed++;
      }
    }
    await cacheDel(COUNSELORS_CACHE_KEY).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `${manager.name}'s team saved: ${memberIds.length} ${memberIds.length === 1 ? 'person' : 'people'}.`,
      changed,
    });
  } catch (err: any) {
    console.error('Error saving team:', err);
    return NextResponse.json({ message: 'Could not save the team.' }, { status: 500 });
  }
}
