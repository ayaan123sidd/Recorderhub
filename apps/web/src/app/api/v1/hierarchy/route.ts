// Reporting hierarchy management (Super Admin only).
// GET: every assignable user with their role and manager.
// PUT: change one user's level (role) and/or who they report to.

import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import { cacheDel } from '@/lib/cache';
import { COUNSELORS_CACHE_KEY } from '@/lib/cache-service';
import { requireAdmin } from '@/lib/require-session';
import { getAccessLevel, toManagerIdList, validateReportsTo, type AccessLevel } from '@/lib/access-control';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Role values stored on the user for each level (SALES is the existing counselor value)
const ROLE_FOR_LEVEL: Record<string, string> = {
  ADMIN: 'ADMIN',
  MANAGER: 'MANAGER',
  TEAM_LEAD: 'TEAM_LEAD',
  COUNSELOR: 'SALES',
};

const RANK: Record<AccessLevel, number> = { SUPER_ADMIN: 0, ADMIN: 1, MANAGER: 2, TEAM_LEAD: 3, COUNSELOR: 4 };

const isGuest = (u: any) => u?.isGuest === true || String(u?.role || '').toUpperCase() === 'GUEST';

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const all = await (UserModel as any)
      .find({})
      .select('_id firstName lastName email role reportsTo isActive isGuest')
      .sort({ firstName: 1 })
      .lean()
      .exec();
    const users = all.filter((u: any) => getAccessLevel(u.role) !== 'SUPER_ADMIN');
    // Super Admin is always the top of the tree; returned only for display (cannot be reassigned)
    const superAdmins = all
      .filter((u: any) => getAccessLevel(u.role) === 'SUPER_ADMIN')
      .map((u: any) => ({ _id: String(u._id), name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email, email: u.email }));

    return NextResponse.json({
      superAdmins,
      users: users
        .filter((u: any) => !isGuest(u))
        .map((u: any) => ({
          _id: String(u._id),
          name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
          email: u.email,
          level: getAccessLevel(u.role),
          reportsTo: toManagerIdList(u.reportsTo),
          isActive: u.isActive !== false,
        })),
    });
  } catch (err: any) {
    console.error('Error loading hierarchy:', err);
    return NextResponse.json({ message: 'Could not load hierarchy.' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = (await req.json().catch(() => null)) || {};
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json({ message: 'Invalid user.' }, { status: 400 });
    }

    const user = await (UserModel as any).findById(userId).select('_id role reportsTo isGuest').lean().exec();
    if (!user || getAccessLevel(user.role) === 'SUPER_ADMIN') {
      return NextResponse.json({ message: 'User not found.' }, { status: 404 });
    }
    if (isGuest(user)) {
      return NextResponse.json({ message: 'Resigned (guest) users cannot be placed in the hierarchy.' }, { status: 400 });
    }

    const update: any = {};

    // New level, if given
    let level = getAccessLevel(user.role);
    if (body.level !== undefined) {
      const wanted = String(body.level || '').toUpperCase();
      if (!ROLE_FOR_LEVEL[wanted]) {
        return NextResponse.json({ message: 'Invalid role.' }, { status: 400 });
      }
      level = wanted as AccessLevel;
      update.role = ROLE_FOR_LEVEL[wanted];
    }

    // New manager(s), if given: a list of user ids (a single id is accepted too; empty = nobody)
    let reportsTo: string[] = toManagerIdList(user.reportsTo);
    if (body.reportsTo !== undefined) {
      reportsTo = toManagerIdList(body.reportsTo);
      const error = await validateReportsTo(userId, reportsTo);
      if (error) return NextResponse.json({ message: error }, { status: 400 });
      update.reportsTo = reportsTo;
    }

    // Admins sit at the top; everyone else must report to people above their own level
    if (level === 'ADMIN' && reportsTo.length > 0) {
      update.reportsTo = [];
      reportsTo = [];
    }
    if (reportsTo.length > 0) {
      const managers = await (UserModel as any).find({ _id: { $in: reportsTo } }).select('role firstName').lean().exec();
      const tooLow = managers.find((m: any) => RANK[getAccessLevel(m.role)] >= RANK[level]);
      if (tooLow) {
        return NextResponse.json(
          { message: `${tooLow.firstName || 'A selected manager'} is not at a higher level than this user (e.g. a Counselor reports to a Team Lead or Sales Manager).` },
          { status: 400 },
        );
      }
    }
    // Keep old single-id records consistent once the level changes
    if (update.role && update.reportsTo === undefined && !Array.isArray(user.reportsTo)) {
      update.reportsTo = reportsTo;
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ message: 'Nothing to change.' }, { status: 400 });
    }

    await (UserModel as any).updateOne({ _id: userId }, { $set: update }).exec();
    await cacheDel(COUNSELORS_CACHE_KEY).catch(() => {});

    return NextResponse.json({ success: true, userId, level, reportsTo });
  } catch (err: any) {
    console.error('Error updating hierarchy:', err);
    return NextResponse.json({ message: 'Could not update hierarchy.' }, { status: 500 });
  }
}
