// Reusable server-side session guard for API routes.
// Usage:
//   const auth = await requireSession(req);
//   if (!auth.ok) return auth.response;
//   // auth.user is now available

import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE } from '@/lib/session';
import { checkSession, type SessionCheck } from '@/lib/session-store';

export interface AuthResult {
  ok: true;
  user: SessionCheck['user'];
  session: SessionCheck['session'];
  response?: never;
}

export interface AuthFailed {
  ok: false;
  response: NextResponse;
  user?: never;
  session?: never;
}

export type AuthGuard = AuthResult | AuthFailed;

/**
 * Verifies the session cookie on an incoming API request.
 * Returns { ok: true, user, session } on success, or
 * { ok: false, response } with a ready-to-return 401/403 on failure.
 *
 * @param allowedRoles - Optional list of roles allowed to access this route.
 *                       If omitted, any authenticated user is allowed.
 */
export async function requireSession(
  req: Request,
  allowedRoles?: string[],
): Promise<AuthGuard> {
  // 1. Try Authorization header first (for Android / API clients)
  let token: string | undefined;
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }

  // 2. Fall back to the HTTP-only session cookie (for web dashboard)
  if (!token) {
    try {
      token = cookies().get(SESSION_COOKIE)?.value;
    } catch {
      // cookies() throws outside a request context in some edge cases – ignore.
    }
  }

  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        { message: 'Authentication required. Please log in.' },
        { status: 401 },
      ),
    };
  }

  const result = await checkSession(token);

  if (!result.ok) {
    const isRevoked = result.reason === 'revoked';
    return {
      ok: false,
      response: NextResponse.json(
        {
          message: isRevoked
            ? 'Your session has been revoked. Please log in again.'
            : 'Your session has expired. Please log in again.',
        },
        { status: 401 },
      ),
    };
  }

  // 3. Optional role check
  if (allowedRoles && allowedRoles.length > 0) {
    const role = String(result.user?.role || '').toUpperCase();
    if (!allowedRoles.map((r) => r.toUpperCase()).includes(role)) {
      return {
        ok: false,
        response: NextResponse.json(
          { message: 'You do not have permission to perform this action.' },
          { status: 403 },
        ),
      };
    }
  }

  return { ok: true, user: result.user, session: result.session };
}

/**
 * Shorthand for anything that changes data or touches critical settings:
 * only SUPER_ADMIN may proceed. Admin and Sales Manager are view-only.
 */
export function requireAdmin(req: Request): Promise<AuthGuard> {
  return requireSession(req, ['SUPER_ADMIN']);
}
