import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, verifySession } from '@/lib/session';

const PROTECTED_PATHS = ['/dashboard', '/calls', '/counselors', '/device-health', '/settings', '/activity', '/hierarchy'];
const SESSION_CACHE_TTL_MS = 15_000;
const sessionCheckCache = new Map<string, { active: boolean; expiresAt: number }>();

/**
 * Asks the server whether the session is still valid (not logged out by an admin,
 * user still active), with a short 15s in-memory cache to avoid blocking every
 * page navigation and prefetch on a MongoDB round-trip.
 */
async function isSessionActive(request: NextRequest, token: string): Promise<boolean | null> {
  const cached = sessionCheckCache.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.active;
  }

  try {
    const res = await fetch(new URL('/api/v1/auth/session', request.nextUrl.origin), {
      headers: { cookie: request.headers.get('cookie') || '' },
      cache: 'no-store',
    });
    if (res.status === 200) {
      sessionCheckCache.set(token, { active: true, expiresAt: Date.now() + SESSION_CACHE_TTL_MS });
      return true;
    }
    if (res.status === 401) {
      sessionCheckCache.set(token, { active: false, expiresAt: Date.now() + SESSION_CACHE_TTL_MS });
      return false;
    }
    return null;
  } catch {
    return null;
  }
}

function redirectToLogin(request: NextRequest, pathname: string) {
  const loginUrl = new URL('/', request.url);
  if (pathname !== '/') loginUrl.searchParams.set('redirect', pathname);
  const res = NextResponse.redirect(loginUrl);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isLoginPage = pathname === '/';
  if (!isProtected && !isLoginPage) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;

  // Cheap local check first: rejects missing, forged, old-format and expired tokens.
  let signedIn = Boolean(await verifySession(token));

  // Then confirm with the server that it hasn't been revoked (skip on prefetch to keep navigation fast).
  const isPrefetch =
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('purpose') === 'prefetch';

  if (signedIn && token && !isPrefetch) {
    const active = await isSessionActive(request, token);
    if (active === false) signedIn = false;
  }

  if (isProtected && !signedIn) return redirectToLogin(request, pathname);

  if (isLoginPage) {
    if (signedIn) return NextResponse.redirect(new URL('/dashboard', request.url));
    // Drop any stale cookie so the login page doesn't bounce back to the dashboard.
    if (token) {
      const res = NextResponse.next();
      res.cookies.delete(SESSION_COOKIE);
      return res;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     * - static assets (.png, .jpg, .svg, .apk, etc.)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|apk|ico)).*)',
  ],
};
