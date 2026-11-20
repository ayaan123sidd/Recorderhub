import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import bcrypt from 'bcryptjs';
import { SESSION_COOKIE, signSession, sessionCookieOptions } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// First-login accounts that get created in the database on first sign-in.
// Admin accounts are deliberately not listed here: they already exist in the database
// and must only log in with their own password.
const DEFAULT_ACCOUNTS: Record<string, { firstName: string; lastName: string; role: string; pass: string }> = {
  'manager@academically.com': { firstName: 'Sales', lastName: 'Manager', role: 'MANAGER', pass: 'Academically@01' },
  'sachinnegi@academically.com': { firstName: 'Sachin', lastName: 'Negi', role: 'TEAM_LEAD', pass: 'Academically@01' },
  'shrishtik@academically.com': { firstName: 'Shrishti', lastName: 'K', role: 'COUNSELOR', pass: 'Academically@01' },
  'dev@academically.com': { firstName: 'Dev', lastName: 'Admin', role: 'TEAM_LEAD', pass: 'Academically@01' },
  'rajdeep@academically.com': { firstName: 'Rajdeep', lastName: '', role: 'TEAM_LEAD', pass: 'Academically@01' },
  'nasreen@academically.com': { firstName: 'Nasreen', lastName: '', role: 'COUNSELOR', pass: 'Academically@01' },
  'vasantha@academically.com': { firstName: 'Vasantha', lastName: '', role: 'COUNSELOR', pass: 'Academically@01' },
  'manas@academically.com': { firstName: 'Manas', lastName: 'Vikas', role: 'COUNSELOR', pass: 'Academically@01' },
};

async function loginResponse(user: any) {
  const id = user._id.toString();
  const role = user.role || 'COUNSELOR';
  const token = await signSession({ id, email: user.email, role });
  const res = NextResponse.json({
    success: true,
    accessToken: token,
    user: {
      id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role,
      createdAt: user.createdAt,
    },
  });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}

const invalidCredentials = () =>
  NextResponse.json({ message: 'Invalid username/password' }, { status: 401 });

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = (body.email || '').trim().toLowerCase();
    const rawPass = (body.pass || body.password || '').trim();

    if (!email || !rawPass) {
      return NextResponse.json(
        { message: 'Email ID and password are required.' },
        { status: 400 }
      );
    }

    await connectToDatabase();
    const user = await (UserModel as any).findOne({ email }).exec();

    // 1. User found in database: only their own password works.
    if (user) {
      if ((user.role || '').toUpperCase() === 'GUEST' || user.isGuest === true) {
        return NextResponse.json(
          { message: 'This account is marked as a Guest profile (resigned). Login credentials cannot be used to log in.' },
          { status: 403 }
        );
      }

      if (user.isActive === false) {
        return NextResponse.json(
          { message: 'Your account has been deactivated. Please contact your administrator.' },
          { status: 403 }
        );
      }

      let isMatch = false;
      if (user.passwordHash) {
        try {
          isMatch = await bcrypt.compare(rawPass, user.passwordHash);
        } catch (bErr) {
          isMatch = false;
        }
      }

      if (!isMatch) return invalidCredentials();
      return await loginResponse(user);
    }

    // 2. User not in database yet - check pre-configured organization accounts
    const defaultAcc = DEFAULT_ACCOUNTS[email];
    if (defaultAcc) {
      if (rawPass !== defaultAcc.pass) return invalidCredentials();

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(defaultAcc.pass, salt);
      const createdUser = await (UserModel as any).create({
        email,
        firstName: defaultAcc.firstName,
        lastName: defaultAcc.lastName,
        role: defaultAcc.role,
        passwordHash,
        isActive: true,
      });
      return await loginResponse(createdUser);
    }

    // 3. User email not recognized
    return invalidCredentials();
  } catch (err: any) {
    console.error('Login error:', err);
    return NextResponse.json({ message: 'Error processing login request' }, { status: 500 });
  }
}
