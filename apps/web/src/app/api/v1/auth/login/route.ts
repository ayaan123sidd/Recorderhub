import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import bcrypt from 'bcryptjs';
import { SESSION_COOKIE, signSession, sessionCookieOptions } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

async function loginResponse(user: any, skipCookie = false) {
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
  // Token-only clients (e.g. Chrome extension logging in as a counselor) must not
  // overwrite the active admin/manager browser session cookie on localhost / web panel.
  if (!skipCookie) {
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  }
  return res;
}

const invalidCredentials = () =>
  NextResponse.json({ message: 'Invalid username/password' }, { status: 401 });

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = (body.email || '').trim().toLowerCase();
    const rawPass = (body.pass || body.password || '').trim();
    const skipCookie =
      body.tokenOnly === true ||
      body.client === 'extension' ||
      req.headers.get('x-client-type') === 'extension';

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
      return await loginResponse(user, skipCookie);
    }

    // 2. User not found in database
    return invalidCredentials();
  } catch (err: any) {
    console.error('Login error:', err);
    return NextResponse.json({ message: 'Error processing login request' }, { status: 500 });
  }
}
