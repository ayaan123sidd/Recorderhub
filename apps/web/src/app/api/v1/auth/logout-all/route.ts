import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { checkSession, revokeAllSessions } from '@/lib/session-store';
import { SESSION_COOKIE, signSession, sessionCookieOptions } from '@/lib/session';
import { AuditLogModel } from '@/lib/models';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const ALLOWED_ROLES = ['SUPER_ADMIN', 'ADMIN', 'COMPANY_ADMIN'];

// Logs every user out of the web dashboard. The admin who clicks it gets a fresh session.
export async function POST() {
  try {
    const result = await checkSession(cookies().get(SESSION_COOKIE)?.value);
    if (!result.ok) {
      return NextResponse.json({ message: 'Your session has expired. Please log in again.' }, { status: 401 });
    }

    // Use the role stored in the database, not the one in the browser.
    const role = String(result.user.role || '').toUpperCase();
    if (!ALLOWED_ROLES.includes(role)) {
      return NextResponse.json({ message: 'Only administrators can log out all users.' }, { status: 403 });
    }

    const revokedAt = await revokeAllSessions(result.user.email);

    // Make sure the new token is issued strictly after the cut-off.
    await new Promise((r) => setTimeout(r, 5));
    const token = await signSession({
      id: result.user._id.toString(),
      email: result.user.email,
      role: result.user.role,
    });

    try {
      await (AuditLogModel as any).create({
        actorUserId: result.user._id.toString(),
        userEmail: result.user.email,
        userName: `${result.user.firstName || ''} ${result.user.lastName || ''}`.trim(),
        userRole: role,
        action: 'LOGOUT_ALL_USERS',
        actionCategory: 'AUTH',
        description: 'Logged out all users from the web dashboard',
        targetResource: 'SESSIONS',
        path: '/settings',
        details: { revokedAt },
      });
    } catch (auditErr) {
      console.warn('Could not write audit log for logout-all:', auditErr);
    }

    const res = NextResponse.json({ success: true, revokedAt, accessToken: token });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    return res;
  } catch (err: any) {
    console.error('Logout-all failed:', err);
    return NextResponse.json({ message: err.message || 'Could not log out all users' }, { status: 500 });
  }
}
