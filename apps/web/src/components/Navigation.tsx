'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import {
  BarChart3,
  PhoneCall,
  Mic,
  Users,
  UserCheck,
  Settings,
  History,
  Menu,
  X,
  Smartphone,
  Network,
} from 'lucide-react';

function NavigationInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentView = searchParams.get('view') || 'teams';
  const { isAdmin, isSuperAdmin, isCounselor, mounted } = useUserRole();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { name: 'Analytics', href: '/dashboard', icon: BarChart3 },
    { name: 'Calls', href: '/calls', icon: PhoneCall },
    { name: 'Recordings', href: '/calls?filter=recordings', icon: Mic },
    { name: 'Devices', href: '/device-health', icon: Smartphone },
    ...(mounted && !isCounselor
      ? [{ name: 'Teams', href: '/counselors?view=teams', viewKey: 'teams', icon: Users }]
      : []),
    // User management, audit logs and settings are Super Admin only; Admin is view-only
    ...(mounted && isSuperAdmin
      ? [
          { name: 'Users', href: '/counselors?view=users', viewKey: 'users', icon: UserCheck },
          { name: 'Hierarchy', href: '/hierarchy', icon: Network },
          { name: 'Activity', href: '/activity', icon: History },
          { name: 'Settings', href: '/settings', icon: Settings },
        ]
      : []),
  ];

  const renderLinks = (onNavigate?: () => void) => (
    <nav className="px-3 py-3 space-y-0.5" aria-label="Main navigation">
      {navItems.map((item, idx) => {
        const Icon = item.icon;
        let isActive = false;
        if (item.viewKey) {
          isActive = pathname === '/counselors' && currentView === item.viewKey;
        } else if (item.href === '/calls?filter=recordings') {
          isActive = pathname === '/calls' && searchParams.get('filter') === 'recordings';
        } else if (item.href === '/calls') {
          isActive =
            (pathname === '/calls' && searchParams.get('filter') !== 'recordings') ||
            pathname.startsWith('/calls/');
        } else {
          isActive =
            pathname === item.href ||
            (item.href !== '/dashboard' && pathname.startsWith(item.href));
        }

        return (
          <Link
            key={idx}
            href={item.href}
            onClick={onNavigate}
            className={`flex items-center gap-3 px-3 py-2 rounded-control text-sm transition-colors duration-150 ${
              isActive
                ? 'bg-accent-soft text-accent font-medium'
                : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
            }`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-accent' : 'text-ink-subtle'}`} />
            <span>{item.name}</span>
          </Link>
        );
      })}
    </nav>
  );

  const brandHeader = (
    <div className="px-5 py-3.5 border-b border-line flex items-center gap-3">
      <img
        src="/logo.jpg"
        alt="RecordHub"
        className="w-11 h-11 rounded-control object-contain shrink-0"
      />
      <span className="font-semibold text-ink text-base tracking-tight">RecordHub</span>
    </div>
  );

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 bg-surface border-b border-line px-4 flex items-center justify-between z-40">
        <div className="flex items-center gap-2.5">
          <img
            src="/logo.jpg"
            alt="RecordHub"
            className="w-10 h-10 rounded-control object-contain shrink-0"
          />
          <span className="font-semibold text-ink text-base tracking-tight">RecordHub</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open menu"
          className="p-2 rounded-control text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-ink/25 transition-opacity duration-150"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-surface border-r border-line h-full flex flex-col z-10">
            <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img
                  src="/logo.jpg"
                  alt="RecordHub"
                  className="w-11 h-11 rounded-control object-contain shrink-0"
                />
                <span className="font-semibold text-ink text-base tracking-tight">RecordHub</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="p-1.5 rounded-control text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderLinks(() => setMobileOpen(false))}</div>
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 shrink-0 bg-surface border-r border-line flex-col justify-between h-screen sticky top-0 z-30">
        <div>
          {brandHeader}
          {renderLinks()}
        </div>
        <div className="px-5 py-3.5 border-t border-line text-xs text-ink-subtle">
          Academically Global
        </div>
      </aside>
    </>
  );
}

let cachedCounselorList: any[] | null = null;
let lastCounselorFetchTs = 0;
let activeCounselorFetchPromise: Promise<any[]> | null = null;

async function getCachedCounselorList(): Promise<any[]> {
  const now = Date.now();
  if (cachedCounselorList && now - lastCounselorFetchTs < 60000) {
    return cachedCounselorList;
  }
  if (activeCounselorFetchPromise) {
    return activeCounselorFetchPromise;
  }
  activeCounselorFetchPromise = fetch('/api/v1/auth/counselors')
    .then((res) => res.json())
    .then((data) => {
      if (Array.isArray(data)) {
        cachedCounselorList = data;
        lastCounselorFetchTs = Date.now();
      }
      activeCounselorFetchPromise = null;
      return data;
    })
    .catch(() => {
      activeCounselorFetchPromise = null;
      return cachedCounselorList || [];
    });
  return activeCounselorFetchPromise;
}

export function useUserRole() {
  const router = useRouter();
  const [mounted, setMounted] = React.useState(false);
  const [role, setRole] = React.useState<string>('');
  const [email, setEmail] = React.useState<string>('');
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    setMounted(true);
    const storedRole = localStorage.getItem('userRole');
    const storedEmail = localStorage.getItem('userEmail');

    if (!storedRole || !storedEmail) {
      setRole('');
      setEmail('');
      setIsLoading(false);
      document.cookie = 'recordhub_session=; path=/; max-age=0; SameSite=Lax';
      router.replace('/');
      return;
    }

    setRole(storedRole);
    setEmail(storedEmail);
    setIsLoading(false);

    let cancelled = false;

    // Keep client role/email aligned with the server-verified HTTPOnly session cookie
    fetch('/api/v1/auth/session', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((sessionData) => {
        if (cancelled || !sessionData?.valid || !sessionData?.user?.email) return;
        const sessionEmail = String(sessionData.user.email).toLowerCase();
        const sessionRole = String(sessionData.user.role || '');
        if (sessionEmail !== storedEmail.toLowerCase()) {
          setEmail(sessionEmail);
          localStorage.setItem('userEmail', sessionEmail);
        }
        if (sessionRole && sessionRole !== storedRole) {
          setRole(sessionRole);
          localStorage.setItem('userRole', sessionRole);
        }
      })
      .catch(() => {
        getCachedCounselorList()
          .then((users) => {
            if (cancelled || !Array.isArray(users)) return;
            const current = users.find((u: any) => (u.email || '').toLowerCase() === storedEmail.toLowerCase());
            if (current && current.role && current.role !== storedRole) {
              setRole(current.role);
              localStorage.setItem('userRole', current.role);
            }
          })
          .catch(() => {});
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isAdmin = role === 'ADMIN' || role === 'COMPANY_ADMIN';
  // Head of Sales has the same pages and view-only rights; what they see is wider because of who is below them
  const isManager = role === 'HEAD_OF_SALES' || role === 'MANAGER' || role === 'SALES_MANAGER' || role === 'TEAM_LEAD';
  const isTeamLead = false; // former level: these users are Sales Managers now
  const isCounselor = role === 'COUNSELOR' || role === 'AGENT' || role === 'SALES_AGENT' || role === 'SALES';
  const isAuthenticated = Boolean(email && role);

  return { role, email, isSuperAdmin, isAdmin, isManager, isTeamLead, isCounselor, isAuthenticated, isLoading, mounted };
}

export function Navigation() {
  return (
    <Suspense fallback={<aside className="hidden md:flex w-60 bg-surface border-r border-line h-screen sticky top-0" />}>
      <NavigationInner />
    </Suspense>
  );
}

export default Navigation;
