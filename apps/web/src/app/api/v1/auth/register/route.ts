import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import { cacheDel } from '@/lib/cache';
import { COUNSELORS_CACHE_KEY } from '@/lib/cache-service';
import bcrypt from 'bcryptjs';
import { requireAdmin } from '@/lib/require-session';
import { toManagerIdList, validateReportsTo } from '@/lib/access-control';
import { ensureProvisionedEmailIndex, newWelcomeInvitation, sendWelcomeInvitation } from '@/lib/welcome-invitations';

const duplicateEmail = () => NextResponse.json(
  { message: 'A user with this email address already exists. Use Edit User to update their account.' },
  { status: 409 },
);

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json().catch(() => null)) || {};
    const { firstName, lastName, role, pass } = body;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : undefined;

    if (!email || typeof firstName !== 'string' || !firstName.trim()) {
      return NextResponse.json({ message: 'Email and First Name are required' }, { status: 400 });
    }
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)) {
      return NextResponse.json({ message: 'Please enter a valid email address.' }, { status: 400 });
    }
    if ((lastName && typeof lastName !== 'string') || (role && typeof role !== 'string') || (pass && typeof pass !== 'string')) {
      return NextResponse.json({ message: 'Invalid user details.' }, { status: 400 });
    }

    await connectToDatabase();
    const emailPattern = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    if (await UserModel.exists({ email: emailPattern })) return duplicateEmail();

    // Hierarchy: optional manager this new user reports to
    const reportsTo = toManagerIdList(body.reportsTo);
    const reportsToError = await validateReportsTo('', reportsTo);
    if (reportsToError) return NextResponse.json({ message: reportsToError }, { status: 400 });

    await ensureProvisionedEmailIndex();
    const rawPass = pass || randomBytes(32).toString('base64url');
    const passwordHash = await bcrypt.hash(rawPass, await bcrypt.genSalt(10));
    const assignedRole = role || 'COUNSELOR';
    const welcomeInvitation = newWelcomeInvitation(passwordHash, assignedRole);
    const newUser = await UserModel.create({
      email,
      firstName,
      lastName: lastName || '',
      role: assignedRole,
      passwordHash,
      phoneNumber: phoneNumber ?? '',
      reportsTo,
      welcomeInvitation,
    });

    const welcomeEmailStatus = welcomeInvitation.pending ? await sendWelcomeInvitation(newUser) : 'skipped';
    await cacheDel(COUNSELORS_CACHE_KEY).catch(() => {});
    const { passwordHash: _passwordHash, welcomeInvitation: _welcomeInvitation, ...publicUser } = newUser.toObject();
    return NextResponse.json({
      ...publicUser,
      welcomeEmailPending: welcomeInvitation.pending,
      welcomeEmailStatus,
      ...(welcomeEmailStatus === 'failed' || welcomeEmailStatus === 'unavailable'
        ? { message: 'User created. The welcome email could not be sent.' }
        : {}),
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      return duplicateEmail();
    }
    console.error('User registration failed', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ message: 'Could not create user.' }, { status: 500 });
  }
}
