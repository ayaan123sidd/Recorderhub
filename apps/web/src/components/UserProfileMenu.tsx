'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { User, LogOut, Building2, Shield, Check, Copy, KeyRound, X, Lock } from 'lucide-react';
import { useUserRole } from './Navigation';
import { StatusBadge, type BadgeTone } from './ui/StatusBadge';
import { AppCard } from './ui/AppCard';
import { AppButton } from './ui/AppButton';
import { AppInput } from './ui/AppInput';

export function UserProfileMenu() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changePwLoading, setChangePwLoading] = useState(false);
  const [changePwError, setChangePwError] = useState<string | null>(null);
  const [changePwSuccess, setChangePwSuccess] = useState<string | null>(null);
  const { role: userRole, email: userEmail } = useUserRole();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = () => {
    try {
      import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
        trackClientActivity({
          userEmail,
          userRole,
          action: 'LOGOUT',
          actionCategory: 'AUTH',
          description: 'Logged out of RecordHub Web Dashboard',
          path: typeof window !== 'undefined' ? window.location.pathname : '/',
        });
      }).catch(() => {});
    } catch {}

    if (typeof window !== 'undefined') {
      localStorage.removeItem('userRole');
      localStorage.removeItem('userEmail');
      localStorage.removeItem('access_token');
      localStorage.removeItem('recordhub_session_id');
      sessionStorage.removeItem('recordhub_session_id');
      document.cookie = 'recordhub_session=; path=/; max-age=0; SameSite=Lax';
      document.cookie = 'access_token=; path=/; max-age=0; SameSite=Lax';
    }
    router.replace('/');
  };

  const getRoleLabel = (role: string) => {
    switch (role.toUpperCase()) {
      case 'SUPER_ADMIN':
        return 'Super Admin';
      case 'ADMIN':
      case 'COMPANY_ADMIN':
        return 'System Admin';
      case 'HEAD_OF_SALES':
        return 'Head of Sales';
      case 'MANAGER':
      case 'SALES_MANAGER':
      case 'TEAM_LEAD': // former level
        return 'Sales Manager';
      case 'COUNSELOR':
      case 'AGENT':
        return 'Counselor';
      default:
        return role;
    }
  };

  const getRoleTone = (role: string): BadgeTone => {
    switch (role.toUpperCase()) {
      case 'SUPER_ADMIN':
      case 'ADMIN':
      case 'COMPANY_ADMIN':
        return 'accent';
      case 'HEAD_OF_SALES':
      case 'MANAGER':
      case 'TEAM_LEAD':
        return 'success';
      default:
        return 'neutral';
    }
  };

  const getUsername = () => {
    if (userEmail && userEmail.includes('@')) {
      const prefix = userEmail.split('@')[0];
      return prefix
        .replace(/[._]/g, ' ')
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
    return 'User';
  };

  const copyOrgId = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText('65c1f0000000000000000001');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePwError(null);
    setChangePwSuccess(null);

    if (newPassword.length < 6) {
      setChangePwError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setChangePwError('New passwords do not match.');
      return;
    }

    setChangePwLoading(true);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
      const res = await fetch('/api/v1/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChangePwError(data.message || 'Failed to change password.');
      } else {
        setChangePwSuccess(data.message || 'Password changed successfully.');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      }
    } catch {
      setChangePwError('Network error while changing password.');
    } finally {
      setChangePwLoading(false);
    }
  };

  return (
    <div className="relative inline-block text-left z-50" ref={menuRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label="User profile menu"
        className="w-9 h-9 rounded-full bg-surface border border-line hover:bg-surface-muted flex items-center justify-center text-ink-muted transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 cursor-pointer"
      >
        <User className="w-4 h-4" />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-72 bg-surface rounded-card border border-line shadow-lg py-2.5 px-3 space-y-3 z-50">
          <div className="p-2.5 bg-surface-muted rounded-control border border-line flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-accent-soft border border-accent-border flex items-center justify-center text-accent font-semibold text-sm shrink-0">
              {getUsername().charAt(0)}
            </div>
            <div className="overflow-hidden min-w-0">
              <p className="font-semibold text-ink text-sm truncate">{getUsername()}</p>
              <p className="text-xs text-ink-muted truncate">{userEmail}</p>
            </div>
          </div>

          <div className="space-y-1.5 px-0.5">
            <span className="text-[11px] font-medium text-ink-subtle uppercase tracking-wider block">
              Access Level
            </span>
            <div className="flex items-center justify-between bg-surface-muted border border-line rounded-control px-3 py-2">
              <div className="flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-ink-muted" />
                <span className="text-xs font-medium text-ink">{getRoleLabel(userRole)}</span>
              </div>
              <StatusBadge tone={getRoleTone(userRole)}>{userRole}</StatusBadge>
            </div>
          </div>

          <div className="space-y-1.5 px-0.5">
            <span className="text-[11px] font-medium text-ink-subtle uppercase tracking-wider block">
              Organisation
            </span>
            <div className="bg-surface-muted border border-line rounded-control p-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <Building2 className="w-3.5 h-3.5 text-ink-muted" />
                <span>Academically Global</span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-ink-muted pt-1.5 border-t border-line">
                <span className="font-mono text-[10px]">ID: 65c1f000...001</span>
                <button
                  onClick={copyOrgId}
                  className="text-accent hover:text-accent-hover font-medium flex items-center gap-1 hover:underline cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-status-successText" />
                      <span className="text-status-successText text-[10px]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span className="text-[10px]">Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="pt-1 border-t border-line space-y-1.5">
            <AppButton
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => {
                setIsOpen(false);
                setChangePwError(null);
                setChangePwSuccess(null);
                setChangePwOpen(true);
              }}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Change password</span>
            </AppButton>
            <AppButton
              variant="danger"
              size="sm"
              className="w-full"
              onClick={handleLogout}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out</span>
            </AppButton>
          </div>
        </div>
      )}

      {changePwOpen && (
        <div className="fixed inset-0 z-50 bg-ink/30 flex items-center justify-center p-4">
          <AppCard className="w-full max-w-sm p-6 relative shadow-lg">
            <button
              type="button"
              onClick={() => setChangePwOpen(false)}
              aria-label="Close"
              className="absolute top-4 right-4 text-ink-subtle hover:text-ink p-1 rounded-control cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-semibold text-ink">Change password</h3>
            <p className="text-xs text-ink-muted mt-1 mb-4">
              Update password for {userEmail}
            </p>

            {changePwError && (
              <div className="mb-3 bg-status-errorBg border border-status-errorBorder text-status-errorText p-2.5 rounded-control text-xs font-medium">
                {changePwError}
              </div>
            )}
            {changePwSuccess && (
              <div className="mb-3 bg-status-successBg border border-status-successBorder text-status-successText p-2.5 rounded-control text-xs font-medium">
                {changePwSuccess}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3">
              <AppInput
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                icon={<Lock className="w-4 h-4" />}
                required
              />
              <AppInput
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 6 chars)"
                icon={<Lock className="w-4 h-4" />}
                required
              />
              <AppInput
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
                icon={<Lock className="w-4 h-4" />}
                required
              />
              <AppButton
                type="submit"
                variant="primary"
                size="md"
                disabled={changePwLoading}
                className="w-full"
              >
                {changePwLoading ? 'Updating...' : 'Update password'}
              </AppButton>
            </form>
          </AppCard>
        </div>
      )}
    </div>
  );
}

export default UserProfileMenu;
