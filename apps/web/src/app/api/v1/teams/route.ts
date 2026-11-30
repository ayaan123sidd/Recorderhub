import { NextResponse } from 'next/server';
import { connectToDatabase, withDbRetry } from '@/lib/db';
import { TeamModel, UserModel } from '@/lib/models';
import { cacheGet, cacheSet, cacheDel } from '@/lib/cache';
import { TEAMS_CACHE_KEY, TEAMS_CACHE_TTL } from '@/lib/cache-service';
import mongoose from 'mongoose';
import { requireSession, requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function escapeRegex(str: string): string {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const cached = await cacheGet<any[]>(TEAMS_CACHE_KEY);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      const res = NextResponse.json(cached);
      res.headers.set('X-Cache', 'HIT');
      return res;
    }

    let teams: any[] = [];
    await withDbRetry(async () => {
      teams = await (TeamModel as any).find().sort({ createdAt: -1 }).lean().exec();
    });

    // Format _id as id for frontend compatibility
    const formatted = teams.map((t: any) => ({
      id: t._id ? t._id.toString() : t.id,
      _id: t._id ? t._id.toString() : t.id,
      name: t.name,
      admin: t.admin || '',
      admins: Array.isArray(t.admins) && t.admins.length > 0 ? t.admins : (t.admin ? [t.admin] : []),
      teamLeadEmail: t.teamLeadEmail,
      teamLeadId: t.teamLeadId,
      members: Array.isArray(t.members) ? t.members : [],
      installedRatio: t.installedRatio || `${(t.members || []).length} / ${(t.members || []).length}`,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));

    if (formatted && formatted.length > 0) {
      await cacheSet(TEAMS_CACHE_KEY, formatted, TEAMS_CACHE_TTL);
    }

    const res = NextResponse.json(formatted);
    res.headers.set('X-Cache', 'MISS');
    return res;
  } catch (err: any) {
    console.error('Error fetching teams:', err);
    return NextResponse.json({ message: err.message || 'Error fetching teams' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = await req.json();

    if (!body.name || !body.name.trim()) {
      return NextResponse.json({ message: 'Team name is required' }, { status: 400 });
    }

    const teamName = body.name.trim();
    const admin = (body.admin || '').trim();
    const admins = Array.isArray(body.admins) && body.admins.length > 0 ? body.admins : (admin ? [admin] : []);
    const members = Array.isArray(body.members) ? body.members : [];
    const installedRatio = body.installedRatio || `${members.length} / ${members.length}`;

    // Find if user admin exists
    const adminTrimmed = admin.trim();
    const adminParts = adminTrimmed.split(/\s+/).filter(Boolean);
    const firstNamePart = adminParts[0] || adminTrimmed;
    const lastNamePart = adminParts.slice(1).join(' ');

    let adminUser = null;
    if (body.teamLeadEmail) {
      adminUser = await (UserModel as any).findOne({ email: body.teamLeadEmail.toLowerCase().trim() }).lean().exec();
    }
    if (!adminUser && body.teamLeadId && mongoose.Types.ObjectId.isValid(body.teamLeadId)) {
      adminUser = await (UserModel as any).findById(body.teamLeadId).lean().exec();
    }
    if (!adminUser) {
      adminUser = await (UserModel as any).findOne({
        $or: [
          { email: adminTrimmed.toLowerCase() },
          { email: new RegExp(`^${escapeRegex(adminTrimmed.replace(/\s+/g, ''))}@`, 'i') },
          {
            $and: [
              { firstName: new RegExp(`^${escapeRegex(firstNamePart)}`, 'i') },
              ...(lastNamePart ? [{ lastName: new RegExp(`^${escapeRegex(lastNamePart)}`, 'i') }] : [])
            ]
          },
          { firstName: new RegExp(`^${escapeRegex(adminTrimmed)}`, 'i') }
        ]
      }).lean().exec();
    }

    const teamLeadEmail = body.teamLeadEmail || adminUser?.email || (admin.includes('@') ? admin : undefined);
    const teamLeadId = body.teamLeadId || (adminUser?._id ? adminUser._id.toString() : undefined);

    // Promote assigned user to TEAM_LEAD if they are currently COUNSELOR/AGENT
    if (adminUser && (adminUser.role === 'COUNSELOR' || adminUser.role === 'AGENT' || adminUser.role === 'SALES')) {
      await (UserModel as any).updateOne({ _id: adminUser._id }, { $set: { role: 'TEAM_LEAD' } });
    }

    const newTeam = await (TeamModel as any).findOneAndUpdate(
      { name: new RegExp(`^${escapeRegex(teamName)}$`, 'i') },
      {
        $set: {
          name: teamName,
          admin,
          admins,
          members,
          installedRatio,
          teamLeadEmail,
          teamLeadId,
        },
      },
      { upsert: true, new: true }
    ).lean().exec();

    await cacheDel(TEAMS_CACHE_KEY).catch(() => {});

    return NextResponse.json({
      success: true,
      team: {
        id: newTeam._id ? newTeam._id.toString() : newTeam.id,
        _id: newTeam._id ? newTeam._id.toString() : newTeam.id,
        name: newTeam.name,
        admin: newTeam.admin,
        admins: newTeam.admins,
        teamLeadEmail: newTeam.teamLeadEmail,
        teamLeadId: newTeam.teamLeadId,
        members: newTeam.members,
        installedRatio: newTeam.installedRatio,
      }
    });
  } catch (err: any) {
    console.error('Error creating team:', err);
    return NextResponse.json({ message: err.message || 'Error creating team' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = await req.json();
    const { id, _id, name, admin, admins, members } = body;

    const teamId = id || _id;
    if (!teamId && !name) {
      return NextResponse.json({ message: 'Team ID or name is required' }, { status: 400 });
    }

    const filter = teamId && mongoose.Types.ObjectId.isValid(teamId)
      ? { _id: teamId }
      : { name: new RegExp(`^${escapeRegex(name)}$`, 'i') };

    const updateData: any = {};
    if (name) updateData.name = name.trim();
    if (admin) {
      updateData.admin = admin.trim();
      const adminTrimmed = admin.trim();
      const adminParts = adminTrimmed.split(/\s+/).filter(Boolean);
      const firstNamePart = adminParts[0] || adminTrimmed;
      const lastNamePart = adminParts.slice(1).join(' ');

      let adminUser = null;
      if (body.teamLeadEmail) {
        adminUser = await (UserModel as any).findOne({ email: body.teamLeadEmail.toLowerCase().trim() }).lean().exec();
      }
      if (!adminUser && body.teamLeadId && mongoose.Types.ObjectId.isValid(body.teamLeadId)) {
        adminUser = await (UserModel as any).findById(body.teamLeadId).lean().exec();
      }
      if (!adminUser) {
        adminUser = await (UserModel as any).findOne({
          $or: [
            { email: adminTrimmed.toLowerCase() },
            { email: new RegExp(`^${escapeRegex(adminTrimmed.replace(/\s+/g, ''))}@`, 'i') },
            {
              $and: [
                { firstName: new RegExp(`^${escapeRegex(firstNamePart)}`, 'i') },
                ...(lastNamePart ? [{ lastName: new RegExp(`^${escapeRegex(lastNamePart)}`, 'i') }] : [])
              ]
            },
            { firstName: new RegExp(`^${escapeRegex(adminTrimmed)}`, 'i') }
          ]
        }).lean().exec();
      }

      if (adminUser) {
        updateData.teamLeadEmail = adminUser.email;
        updateData.teamLeadId = adminUser._id.toString();
        if (adminUser.role === 'COUNSELOR' || adminUser.role === 'AGENT' || adminUser.role === 'SALES') {
          await (UserModel as any).updateOne({ _id: adminUser._id }, { $set: { role: 'TEAM_LEAD' } });
        }
      } else if (adminTrimmed.includes('@')) {
        updateData.teamLeadEmail = adminTrimmed.toLowerCase();
      }
    }
    if (body.teamLeadEmail) updateData.teamLeadEmail = body.teamLeadEmail.toLowerCase().trim();
    if (body.teamLeadId) updateData.teamLeadId = body.teamLeadId;
    if (Array.isArray(admins)) updateData.admins = admins;
    if (Array.isArray(members)) {
      updateData.members = members;
      updateData.installedRatio = `${members.length} / ${members.length}`;
    }

    const updated = await (TeamModel as any).findOneAndUpdate(
      filter,
      { $set: updateData },
      { new: true }
    ).lean().exec();

    if (!updated) {
      return NextResponse.json({ message: 'Team not found' }, { status: 404 });
    }

    await cacheDel(TEAMS_CACHE_KEY).catch(() => {});

    return NextResponse.json({
      success: true,
      team: {
        id: updated._id ? updated._id.toString() : updated.id,
        _id: updated._id ? updated._id.toString() : updated.id,
        name: updated.name,
        admin: updated.admin,
        admins: updated.admins,
        teamLeadEmail: updated.teamLeadEmail,
        teamLeadId: updated.teamLeadId,
        members: updated.members,
        installedRatio: updated.installedRatio,
      }
    });
  } catch (err: any) {
    console.error('Error updating team:', err);
    return NextResponse.json({ message: err.message || 'Error updating team' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const name = searchParams.get('name');

    if (!id && !name) {
      return NextResponse.json({ message: 'Team ID or name is required' }, { status: 400 });
    }

    const filter = id && mongoose.Types.ObjectId.isValid(id)
      ? { _id: id }
      : { name: new RegExp(`^${escapeRegex(name || id || '')}$`, 'i') };

    await (TeamModel as any).deleteOne(filter);
    await cacheDel(TEAMS_CACHE_KEY).catch(() => {});

    return NextResponse.json({ success: true, message: 'Team deleted successfully' });
  } catch (err: any) {
    console.error('Error deleting team:', err);
    return NextResponse.json({ message: err.message || 'Error deleting team' }, { status: 500 });
  }
}
