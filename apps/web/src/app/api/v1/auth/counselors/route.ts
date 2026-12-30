import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { UserModel, DeviceModel, AppReleaseModel } from '@/lib/models';
import { cacheGet, cacheSet, cacheDel } from '@/lib/cache';
import { COUNSELORS_CACHE_KEY, COUNSELORS_CACHE_TTL } from '@/lib/cache-service';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { requireSession, requireAdmin } from '@/lib/require-session';
import { canViewAllCalls, getAccessLevel, getUsersInScope, toManagerIdList, validateReportsTo } from '@/lib/access-control';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const level = getAccessLevel(auth.user?.role);
    const showPhoneNumbers = level === 'SUPER_ADMIN' || level === 'ADMIN' || level === 'HEAD_OF_SALES' || level === 'MANAGER';
    const showWelcomeStatus = level === 'SUPER_ADMIN';

    // Hierarchy: Super Admin / Admin list everyone; others list only themselves and their branch
    const userFilter: any = { role: { $ne: 'SUPER_ADMIN' } };
    if (!canViewAllCalls(auth.user)) {
      const inScope = await getUsersInScope(auth.user);
      userFilter._id = { $in: inScope.map((u) => u._id) };
    }

    const [counselors, devices, latestRelease] = await Promise.all([
      (UserModel as any)
        .find(userFilter)
        .select(showWelcomeStatus ? '-passwordHash +welcomeInvitation' : '-passwordHash')
        .sort({ createdAt: -1 })
        .lean()
        .exec(),
      (DeviceModel as any).find({}).sort({ lastSyncTimestamp: -1 }).lean().exec(),
      (AppReleaseModel as any).findOne({ isActive: true }).sort({ versionCode: -1 }).lean().exec(),
    ]);

    // Build device lookup map by email, userId, and normalized agentName
    const deviceByEmail = new Map<string, any>();
    const deviceByUserId = new Map<string, any>();
    const deviceByName = new Map<string, any>();

    const normalize = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();

    devices.forEach((dev: any) => {
      if (dev.counselorEmail) {
        const em = dev.counselorEmail.toLowerCase().trim();
        if (!deviceByEmail.has(em)) deviceByEmail.set(em, dev);
      }
      if (dev.userId) {
        const uid = dev.userId.toString();
        if (!deviceByUserId.has(uid)) deviceByUserId.set(uid, dev);
      }
      if (dev.agentName) {
        const normName = normalize(dev.agentName);
        if (normName && !deviceByName.has(normName)) {
          deviceByName.set(normName, dev);
        }
      }
    });

    const latestVerName = latestRelease?.versionName || '';
    const latestVerCode = latestRelease?.versionCode || 0;

    const enrichedCounselors = (counselors || []).map(({ welcomeInvitation, ...c }: any) => {
      const emailLower = (c.email || '').toLowerCase().trim();
      const userIdStr = c._id ? c._id.toString() : '';
      const fullNameNorm = normalize(`${c.firstName || ''} ${c.lastName || ''}`);
      const firstNameNorm = normalize(c.firstName || '');
      const emailPrefixNorm = normalize(emailLower.split('@')[0]);

      const device =
        deviceByEmail.get(emailLower) ||
        deviceByUserId.get(userIdStr) ||
        deviceByName.get(fullNameNorm) ||
        deviceByName.get(firstNameNorm) ||
        deviceByName.get(emailPrefixNorm) ||
        null;

      const installedVersion = device?.appVersion || null;
      let isOutdated = false;
      if (installedVersion && latestVerName) {
        const cleanInstalled = installedVersion.trim().toLowerCase().replace(/^v/, '').replace(/[-_].*$/, '');
        const cleanLatest = latestVerName.trim().toLowerCase().replace(/^v/, '').replace(/[-_].*$/, '');
        isOutdated = cleanInstalled !== cleanLatest;
      }

      return {
        ...c,
        ...(showWelcomeStatus ? { welcomeEmailPending: welcomeInvitation?.pending === true } : {}),
        phoneNumber: showPhoneNumbers ? c.phoneNumber : undefined,
        appVersion: installedVersion,
        deviceModel: device?.deviceModel || null,
        androidVersion: device?.androidVersion || null,
        lastSyncTimestamp: device?.lastSyncTimestamp || null,
        deviceStatus: device?.status || (installedVersion ? 'HEALTHY' : 'OFFLINE'),
        isAppOutdated: isOutdated,
        latestAppVersion: latestVerName || null,
        latestAppVersionCode: latestVerCode || null,
      };
    });

    return NextResponse.json(enrichedCounselors);
  } catch (err: any) {
    console.error('Error fetching counselors:', err);
    return NextResponse.json({ message: err.message || 'Error fetching counselors' }, { status: 500 });
  }
}

import { deleteCounselorCascade } from '@/lib/counselor-actions';

export async function DELETE(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id || id === 'undefined') {
      return NextResponse.json({ message: 'Invalid counselor ID provided' }, { status: 400 });
    }

    await connectToDatabase();
    const targetQuery = mongoose.Types.ObjectId.isValid(id)
      ? { _id: id }
      : { email: id.toLowerCase().trim() };
    const targetUser = await (UserModel as any).findOne(targetQuery).select('role').lean();
    if (targetUser && String(targetUser.role || '').toUpperCase() === 'SUPER_ADMIN') {
      return NextResponse.json({ message: 'Super Admin account cannot be deleted' }, { status: 403 });
    }

    const result = await deleteCounselorCascade(id);
    await cacheDel(COUNSELORS_CACHE_KEY).catch(() => {});
    return NextResponse.json(result);
  } catch (err: any) {
    console.error('Error deleting counselor:', err);
    return NextResponse.json({ message: err.message || 'Error deleting counselor' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const body = await req.json();

    if (!id || id === 'undefined') {
      return NextResponse.json({ message: 'Invalid counselor ID provided' }, { status: 400 });
    }

    const updateData: any = {};
    if (body.firstName !== undefined) updateData.firstName = body.firstName;
    if (body.lastName !== undefined) updateData.lastName = body.lastName;
    if (body.email !== undefined) updateData.email = body.email.toLowerCase();
    if (typeof body.phoneNumber === 'string') updateData.phoneNumber = body.phoneNumber.trim();

    if (body.isGuest !== undefined) {
      updateData.isGuest = Boolean(body.isGuest);
      if (updateData.isGuest) {
        updateData.role = 'GUEST';
        updateData.isActive = false;
        updateData.resignedAt = new Date();
      } else {
        updateData.resignedAt = null;
        if (body.role === 'GUEST') updateData.role = 'COUNSELOR';
      }
    }

    if (body.role !== undefined) {
      updateData.role = body.role;
      if (body.role === 'GUEST') {
        updateData.isGuest = true;
        updateData.isActive = false;
        if (!updateData.resignedAt) updateData.resignedAt = new Date();
      } else if (body.isGuest === undefined && body.role !== 'GUEST') {
        updateData.isGuest = false;
        updateData.resignedAt = null;
      }
    }

    if (body.isActive !== undefined) {
      updateData.isActive = body.isActive;
      if (body.isActive === true && updateData.isGuest !== true) {
        // If reactivating and not explicitly setting guest, make sure isGuest is false
        if (updateData.role === 'GUEST') updateData.role = 'COUNSELOR';
        updateData.isGuest = false;
        updateData.resignedAt = null;
      }
    }

    const rawPass = body.password || body.pass || body.newPassword;
    if (rawPass && typeof rawPass === 'string' && rawPass.trim().length > 0) {
      const salt = await bcrypt.genSalt(10);
      updateData.passwordHash = await bcrypt.hash(rawPass.trim(), salt);
    }

    const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { email: id.toLowerCase() };

    // Hierarchy: who this user reports to (manager's user id, or empty for none)
    if (body.reportsTo !== undefined) {
      const reportsTo = toManagerIdList(body.reportsTo);
      const target = await (UserModel as any).findOne(filter).select('_id').lean().exec();
      if (!target) return NextResponse.json({ message: 'User not found' }, { status: 404 });
      const error = await validateReportsTo(String(target._id), reportsTo);
      if (error) return NextResponse.json({ message: error }, { status: 400 });
      updateData.reportsTo = reportsTo;
    }

    const updated = await (UserModel as any).findOneAndUpdate(filter, { $set: updateData }, { new: true }).select('-passwordHash').exec();

    await cacheDel(COUNSELORS_CACHE_KEY).catch(() => {});

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    console.error('Error updating counselor:', err);
    return NextResponse.json({ message: err.message || 'Error updating counselor' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = await req.json();
    const { ids, action, role, isGuest, isActive } = body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ message: 'No profile IDs provided for bulk operation' }, { status: 400 });
    }

    const validIds = ids.filter(Boolean);
    if (validIds.length === 0) {
      return NextResponse.json({ message: 'No modifiable profiles selected' }, { status: 400 });
    }

    const objectIds = validIds
      .filter((id: string) => mongoose.Types.ObjectId.isValid(id))
      .map((id: string) => new mongoose.Types.ObjectId(id));
    const emails = validIds
      .filter((id: string) => typeof id === 'string' && id.includes('@'))
      .map((em: string) => em.toLowerCase().trim());

    const orClauses: any[] = [];
    if (objectIds.length > 0) orClauses.push({ _id: { $in: objectIds } });
    if (emails.length > 0) orClauses.push({ email: { $in: emails } });

    if (orClauses.length === 0) {
      return NextResponse.json({ message: 'No valid identifier found for selected profiles' }, { status: 400 });
    }

    const queryFilter = {
      $or: orClauses,
      role: { $ne: 'SUPER_ADMIN' },
    };

    let updateData: any = {};

    if (action === 'MARK_GUEST') {
      updateData = {
        role: 'GUEST',
        isGuest: true,
        isActive: false,
        resignedAt: new Date(),
      };
    } else if (action === 'RESTORE_ACTIVE') {
      updateData = {
        role: 'SALES',
        isGuest: false,
        isActive: true,
        resignedAt: null,
      };
    } else if (action === 'SET_ACTIVE') {
      updateData = {
        isActive: true,
      };
    } else if (action === 'SET_INACTIVE') {
      updateData = {
        isActive: false,
      };
    } else {
      if (isGuest !== undefined) {
        updateData.isGuest = Boolean(isGuest);
        if (updateData.isGuest) {
          updateData.role = 'GUEST';
          updateData.isActive = false;
          updateData.resignedAt = new Date();
        } else {
          updateData.resignedAt = null;
        }
      }
      if (role !== undefined) updateData.role = role;
      if (isActive !== undefined) updateData.isActive = isActive;
    }

    const result = await (UserModel as any).updateMany(queryFilter, { $set: updateData }).exec();
    await cacheDel(COUNSELORS_CACHE_KEY).catch(() => {});

    return NextResponse.json({
      success: true,
      modifiedCount: result.modifiedCount || 0,
      matchedCount: result.matchedCount || 0,
      message: `Successfully updated ${result.modifiedCount || 0} user profile(s).`,
    });
  } catch (err: any) {
    console.error('Error in bulk counselor update:', err);
    return NextResponse.json({ message: err.message || 'Error updating profiles' }, { status: 500 });
  }
}


