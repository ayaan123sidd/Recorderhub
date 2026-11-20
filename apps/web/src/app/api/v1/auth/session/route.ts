import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { checkSession } from '@/lib/session-store';
import { SESSION_COOKIE } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Called by middleware on each page load to confirm the session is still valid.
export async function GET() {
  try {
    const result = await checkSession(cookies().get(SESSION_COOKIE)?.value);
    if (!result.ok) {
      return NextResponse.json({ valid: false, reason: result.reason }, { status: 401 });
    }
    return NextResponse.json({
      valid: true,
      user: { email: result.user.email, role: result.user.role },
    });
  } catch (err: any) {
    console.error('Session check failed:', err);
    return NextResponse.json({ valid: false, reason: 'error' }, { status: 500 });
  }
}
