'use client';

import React, { useState, useEffect } from 'react';
import { Navigation, useUserRole } from '@/components/Navigation';
import { UserProfileMenu } from '@/components/UserProfileMenu';
import { PageHeader } from '@/components/ui/PageHeader';
import { AppCard } from '@/components/ui/AppCard';
import { AppButton } from '@/components/ui/AppButton';
import { AppInput } from '@/components/ui/AppInput';
import { StatusBadge } from '@/components/ui/StatusBadge';
import Link from 'next/link';
import { ShieldCheck, Database, Award, Save, RefreshCw, Shield, CheckCircle2, AlertCircle, Smartphone, LogOut } from 'lucide-react';
import { AiCostCard } from '@/components/AiCostCard';
import { ApkReleaseManagerModal } from '@/components/ApkReleaseManagerModal';

export default function SettingsPage() {
  const { isAdmin, isSuperAdmin } = useUserRole();
  const [crmUrl, setCrmUrl] = useState('https://pharmlly.com');
  const [crmAccessKey, setCrmAccessKey] = useState('');
  const [crmSecretKey, setCrmSecretKey] = useState('');
  const [crmTesting, setCrmTesting] = useState(false);
  const [crmTestResult, setCrmTestResult] = useState<{ ok: boolean; message: string; totalLeads?: number } | null>(null);
  const [crmSaving, setCrmSaving] = useState(false);
  // Where the keys in use come from: 'settings' (saved on this page), 'env' (server env file) or 'none'
  const [crmSource, setCrmSource] = useState<'settings' | 'env' | 'none' | ''>('');
  const [isSyncingWeek, setIsSyncingWeek] = useState(false);
  const [syncWeekResult, setSyncWeekResult] = useState<{ success: boolean; message: string } | null>(null);

  const [retentionDays, setRetentionDays] = useState(365);
  // Days that Call Insights are kept, or null while that feature is off
  const [insightDays, setInsightDays] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [isApkModalOpen, setIsApkModalOpen] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [logoutAllMessage, setLogoutAllMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const handleLogoutAll = async () => {
    const confirmed = window.confirm(
      'Log out ALL users from the web dashboard?\n\nEveryone (except you) will have to log in again. The mobile app keeps syncing calls.'
    );
    if (!confirmed) return;

    setLoggingOutAll(true);
    setLogoutAllMessage(null);
    try {
      const res = await fetch('/api/v1/auth/logout-all', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.accessToken) localStorage.setItem('access_token', data.accessToken);
        setLogoutAllMessage({ ok: true, text: 'All users have been logged out. You are still signed in.' });
      } else {
        setLogoutAllMessage({ ok: false, text: data.message || 'Could not log out all users' });
      }
    } catch {
      setLogoutAllMessage({ ok: false, text: 'Network error. Please try again.' });
    } finally {
      setLoggingOutAll(false);
    }
  };

  const loadCrmSettings = () =>
    fetch('/api/v1/settings/crm')
      .then((res) => res.json())
      .then((data) => {
        if (data?.baseUrl) setCrmUrl(data.baseUrl);
        setCrmAccessKey(data?.accessKey || '');
        setCrmSecretKey(data?.hasSecretKey ? '••••••••••••••••' : '');
        if (data?.source) setCrmSource(data.source);
      })
      .catch(() => {});

  useEffect(() => {
    fetch('/api/v1/settings/retention')
      .then((res) => res.json())
      .then((data) => {
        if (data?.retentionDays) {
          setRetentionDays(Number(data.retentionDays));
        }
      })
      .catch(() => {});

    fetch('/api/v1/ai-summary/config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data?.enabled && setInsightDays(data.retentionDays))
      .catch(() => {});

    loadCrmSettings();
  }, []);

  const handleSavePharmlly = async () => {
    setCrmSaving(true);
    setCrmTestResult(null);
    try {
      const res = await fetch('/api/v1/settings/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: crmUrl, accessKey: crmAccessKey, secretKey: crmSecretKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setCrmTestResult({ ok: true, message: data.message || 'Pharmlly keys saved.' });
        await loadCrmSettings();
        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'UPDATE_SETTINGS',
            actionCategory: 'SETTINGS',
            description: 'Updated Pharmlly CRM API keys',
            path: '/settings',
          });
        }).catch(() => {});
      } else {
        setCrmTestResult({ ok: false, message: data?.error || 'Could not save Pharmlly keys.' });
      }
    } catch (err: any) {
      setCrmTestResult({ ok: false, message: err.message || 'Network error reaching server' });
    } finally {
      setCrmSaving(false);
    }
  };

  const handleUseEnvKeys = async () => {
    if (!window.confirm('Remove the keys saved here and use the keys from the server env file?')) return;
    setCrmSaving(true);
    setCrmTestResult(null);
    try {
      const res = await fetch('/api/v1/settings/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearSavedKeys: true }),
      });
      const data = await res.json().catch(() => ({}));
      setCrmTestResult({ ok: Boolean(res.ok && data?.success), message: data?.message || data?.error || 'Done.' });
      await loadCrmSettings();
    } catch (err: any) {
      setCrmTestResult({ ok: false, message: err.message || 'Network error reaching server' });
    } finally {
      setCrmSaving(false);
    }
  };

  const handleTestPharmlly = async () => {
    setCrmTesting(true);
    setCrmTestResult(null);
    try {
      const res = await fetch('/api/v1/crm/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: crmUrl,
          accessKey: crmAccessKey.includes('••••') ? undefined : crmAccessKey,
          secretKey: crmSecretKey.includes('••••') ? undefined : crmSecretKey,
        }),
      });
      const data = await res.json();
      setCrmTestResult(data);
    } catch (err: any) {
      setCrmTestResult({ ok: false, message: err.message || 'Network error reaching server' });
    } finally {
      setCrmTesting(false);
    }
  };

  const handleVerifyWeekCalls = async () => {
    setIsSyncingWeek(true);
    setSyncWeekResult(null);
    try {
      const res = await fetch('/api/v1/crm/verify-week', {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSyncWeekResult({
          success: true,
          message: data.message || `Verified ${data.totalCallsInWeek} calls: ${data.verifiedLeadsCalls} matched CRM leads, ${data.unverifiedCalls} non-CRM calls.`,
        });
      } else {
        setSyncWeekResult({
          success: false,
          message: data.error || data.message || 'Failed to verify past week calls with Pharmlly',
        });
      }
    } catch (err: any) {
      setSyncWeekResult({
        success: false,
        message: err.message || 'Error executing week verification',
      });
    } finally {
      setIsSyncingWeek(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setSaveMessage(null);
    const validDays = Math.min(3650, Math.max(1, Math.round(Number(retentionDays) || 365)));
    setRetentionDays(validDays);
    try {
      const resRet = await fetch('/api/v1/settings/retention', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: validDays }),
      });

      const data = await resRet.json().catch(() => ({}));
      if (resRet.ok && data?.success) {
        setSaved(true);
        const warningSuffix = data.s3Warning ? ` (S3/MinIO note: ${data.s3Warning})` : '';
        setSaveMessage((data.message || `Retention policy updated to ${validDays} days.`) + warningSuffix);
        setTimeout(() => {
          setSaved(false);
          setSaveMessage(null);
        }, 4000);

        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'UPDATE_SETTINGS',
            actionCategory: 'SETTINGS',
            description: `Updated S3 data retention to ${validDays} days`,
            path: '/settings',
            details: { retentionDays: validDays, s3Updated: data.s3Updated },
          });
        }).catch(() => {});
      } else {
        setSaved(false);
        setSaveMessage(data?.error || 'Failed to update retention policy');
      }
    } catch {
      setSaved(false);
      setSaveMessage('Error saving retention policy');
    } finally {
      setSaving(false);
    }
  };

  if (!isSuperAdmin) { // settings: Super Admin only
    return (
      <div className="flex min-h-screen bg-canvas text-ink font-sans">
        <Navigation />
        <main className="flex-1 p-4 sm:p-8 pt-20 md:pt-8 flex items-center justify-center">
          <AppCard className="p-8 sm:p-10 text-center space-y-5 max-w-md mx-auto">
            <div className="w-12 h-12 rounded-control bg-status-errorBg text-status-errorText border border-status-errorBorder flex items-center justify-center mx-auto">
              <Shield className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold text-ink">System Admin Access Only</h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                Organization settings, CRM adapter configuration, and data retention policies are restricted to System Administrators.
              </p>
            </div>
            <div>
              <Link href="/calls">
                <AppButton variant="primary" size="md">
                  Return to Call Logs
                </AppButton>
              </Link>
            </div>
          </AppCard>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-canvas text-ink font-sans">
      <Navigation />

      <main className="flex-1 min-w-0 p-4 sm:p-8 pt-20 md:pt-8 space-y-6 overflow-y-auto">
        <PageHeader
          title="Organization Settings & Policies"
          subtitle="Configure Pharmlly CRM integration, weighted QA rubrics, and data retention limits."
          actions={<UserProfileMenu />}
        />

        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Pharmlly CRM Configuration */}
          <AppCard className="space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-accent" />
                <h2 className="text-base font-semibold text-ink">Pharmlly CRM Anti-Fraud Lead Verification</h2>
              </div>
              <StatusBadge tone="accent">GET /api/leads</StatusBadge>
            </div>

            <div className="space-y-4 text-xs">
              {crmSource && (
                <p className="text-ink-muted">
                  Keys in use:{' '}
                  <span className="font-semibold text-ink">
                    {crmSource === 'settings' ? 'saved on this page' : crmSource === 'env' ? 'server env file' : 'none configured'}
                  </span>
                  {crmSource === 'settings' && (
                    <button type="button" onClick={handleUseEnvKeys} disabled={crmSaving} className="ml-2 underline hover:text-ink">
                      Use server env keys instead
                    </button>
                  )}
                </p>
              )}
              <div>
                <label className="block font-medium text-ink-muted mb-1.5">Pharmlly Base API URL</label>
                <AppInput
                  type="text"
                  placeholder="https://pharmlly.com"
                  value={crmUrl}
                  onChange={(e) => setCrmUrl(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-ink-muted mb-1.5">x-api-access-key</label>
                  <AppInput
                    type="text"
                    placeholder="Enter Pharmlly Access Key"
                    value={crmAccessKey}
                    onChange={(e) => setCrmAccessKey(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-ink-muted mb-1.5">x-api-secret-key</label>
                  <AppInput
                    type="password"
                    placeholder="Enter Pharmlly Secret Key"
                    value={crmSecretKey}
                    onChange={(e) => setCrmSecretKey(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <AppButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleTestPharmlly}
                  disabled={crmTesting}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${crmTesting ? 'animate-spin text-accent' : 'text-ink-muted'}`} />
                  <span>{crmTesting ? 'Testing connection...' : 'Test Pharmlly API'}</span>
                </AppButton>

                <AppButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleSavePharmlly}
                  disabled={crmSaving || crmAccessKey.includes('••••') || crmSecretKey.includes('••••') || !crmAccessKey || !crmSecretKey}
                  title="Tests the new Access Key and Secret Key, and saves them only if Pharmlly accepts them"
                >
                  <span>{crmSaving ? 'Saving...' : 'Test & Save Keys'}</span>
                </AppButton>

                <AppButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleVerifyWeekCalls}
                  disabled={isSyncingWeek}
                  title="Verify all calls from the past 7 days against Pharmlly leads"
                >
                  <ShieldCheck className={`w-3.5 h-3.5 ${isSyncingWeek ? 'animate-spin' : ''}`} />
                  <span>{isSyncingWeek ? 'Verifying 7-day calls...' : 'Verify 1-Week Calls'}</span>
                </AppButton>
              </div>

              {crmTestResult && (
                <div
                  className={`p-3 rounded-control border text-xs flex items-center gap-2 ${
                    crmTestResult.ok
                      ? 'bg-status-successBg border-status-successBorder text-status-successText'
                      : 'bg-status-errorBg border-status-errorBorder text-status-errorText'
                  }`}
                >
                  {crmTestResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                  <span>{crmTestResult.message}</span>
                </div>
              )}

              {syncWeekResult && (
                <div
                  className={`p-3 rounded-control border text-xs flex items-center gap-2 ${
                    syncWeekResult.success
                      ? 'bg-accent-soft border-accent-border text-accent'
                      : 'bg-status-errorBg border-status-errorBorder text-status-errorText'
                  }`}
                >
                  {syncWeekResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                  <span>{syncWeekResult.message}</span>
                </div>
              )}

              <div className="bg-surface-muted p-3.5 rounded-control border border-line space-y-1">
                <p className="font-medium text-accent">Anti-Fraud Lead Verification Active</p>
                <p className="text-ink-muted text-xs leading-relaxed">
                  Calls to unregistered numbers are automatically flagged as non-CRM contacts. Verified leads are cached for 7 days to eliminate API lag.
                </p>
              </div>
            </div>
          </AppCard>

          {/* QA Weighted Rubric Settings */}
          <AppCard className="space-y-4">
            <div className="flex items-center gap-2 border-b border-line pb-3">
              <Award className="w-4 h-4 text-accent" />
              <h2 className="text-base font-semibold text-ink">Weighted QA Scoring Rubric</h2>
            </div>

            <div className="divide-y divide-line border border-line rounded-control overflow-hidden text-xs">
              <div className="flex justify-between items-center bg-surface px-3.5 py-3">
                <span className="text-ink font-medium">Greeting &amp; Mandatory Disclosure</span>
                <span className="font-semibold text-accent tabular-nums">10 Points</span>
              </div>
              <div className="flex justify-between items-center bg-surface px-3.5 py-3">
                <span className="text-ink font-medium">Rapport &amp; Healthcare Empathy</span>
                <span className="font-semibold text-accent tabular-nums">20 Points</span>
              </div>
              <div className="flex justify-between items-center bg-surface px-3.5 py-3">
                <span className="text-ink font-medium">Program / Exam Accuracy</span>
                <span className="font-semibold text-accent tabular-nums">25 Points</span>
              </div>
              <div className="flex justify-between items-center bg-surface px-3.5 py-3">
                <span className="text-ink font-medium">Objection Handling &amp; Fee Structure</span>
                <span className="font-semibold text-accent tabular-nums">25 Points</span>
              </div>
              <div className="flex justify-between items-center bg-surface px-3.5 py-3">
                <span className="text-ink font-medium">Clear Closing &amp; Next Step</span>
                <span className="font-semibold text-accent tabular-nums">20 Points</span>
              </div>
            </div>
          </AppCard>

          {/* Data Retention & S3 Policy */}
          <AppCard className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-2 border-b border-line pb-3">
              <ShieldCheck className="w-4 h-4 text-accent" />
              <h2 className="text-base font-semibold text-ink">Data Retention &amp; Encryption Policies</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-medium text-ink-muted">S3 Audio Recording Retention</label>
                  <span className="text-accent font-mono text-[11px] font-semibold tabular-nums">
                    {retentionDays} Days (~{retentionDays >= 365 ? `${retentionDays % 365 === 0 ? Math.round(retentionDays / 365) : (retentionDays / 365).toFixed(1)} Year${retentionDays >= 730 ? 's' : ''}` : `${Math.round(retentionDays / 30)} Months`})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[140px]">
                    <AppInput
                      type="number"
                      value={retentionDays}
                      onChange={(e) => setRetentionDays(Number(e.target.value))}
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: '1 Year', days: 365 },
                      { label: '6 Months', days: 180 },
                      { label: '3 Months', days: 90 },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => setRetentionDays(preset.days)}
                        className={`px-3 py-2 rounded-control text-xs font-medium border transition-colors cursor-pointer ${
                          retentionDays === preset.days
                            ? 'bg-accent-soft text-accent border-accent-border'
                            : 'bg-surface text-ink-muted border-line hover:text-ink hover:bg-surface-muted'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-ink-muted mt-1.5 leading-relaxed">
                  AWS S3 lifecycle rule automatically purges audio files older than {retentionDays} days. Call metadata in MongoDB remains stored.
                </p>
              </div>

              <div>
                <label className="block font-medium text-ink-muted mb-1.5">Transcript &amp; AI Analysis Retention</label>
                <AppInput
                  type="text"
                  value={`${insightDays ?? 365} Days (Automated TTL)`}
                  disabled
                  className="font-mono bg-surface-muted text-ink-muted"
                />
                <p className="text-xs text-ink-muted mt-1.5 leading-relaxed">
                  MongoDB TTL index automatically purges raw transcripts after {insightDays ?? 365} days.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
              <AppButton type="submit" variant="primary" size="md" disabled={saving}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{saving ? 'Applying policy...' : 'Save organization policies'}</span>
              </AppButton>

              {saveMessage && (
                <span
                  className={`text-xs font-medium flex items-center gap-1.5 ${
                    saved ? 'text-status-successText' : 'text-status-errorText'
                  }`}
                >
                  {saved ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                  <span>{saveMessage}</span>
                </span>
              )}
            </div>
          </AppCard>
        </form>

        <AiCostCard />

        {/* Session Security: log out every user at once */}
        <AppCard>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-control bg-status-warningBg text-status-warningText flex items-center justify-center border border-status-warningBorder shrink-0">
                <LogOut className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Log Out All Users</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Ends every web dashboard session immediately. Use this after a password change or if an account may be compromised.
                </p>
              </div>
            </div>

            <AppButton
              type="button"
              variant="danger"
              size="md"
              onClick={handleLogoutAll}
              disabled={loggingOutAll}
              className="shrink-0"
            >
              {loggingOutAll ? <RefreshCw className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
              <span>{loggingOutAll ? 'Logging everyone out...' : 'Log Out All Users'}</span>
            </AppButton>
          </div>

          {logoutAllMessage && (
            <p
              className={`mt-4 text-xs font-medium flex items-center gap-1.5 ${
                logoutAllMessage.ok ? 'text-status-successText' : 'text-status-errorText'
              }`}
            >
              {logoutAllMessage.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{logoutAllMessage.text}</span>
            </p>
          )}
        </AppCard>

        {/* Android APK Over-The-Air (OTA) Auto-Update Management */}
        <AppCard className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-line pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-control bg-accent-soft text-accent flex items-center justify-center border border-accent-border shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-ink">Android App OTA Auto-Update System</h2>
                  <StatusBadge tone="success">Active</StatusBadge>
                </div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Publish new APK binaries to AWS S3. Connected counselor devices detect the new build and auto-update.
                </p>
              </div>
            </div>

            <AppButton
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setIsApkModalOpen(true)}
              className="shrink-0"
            >
              <Smartphone className="w-4 h-4 text-accent" />
              <span>Manage APK releases</span>
            </AppButton>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-surface-muted p-4 rounded-control border border-line space-y-1">
              <p className="font-medium text-ink">Self-Hosted OTA</p>
              <p className="text-ink-muted leading-relaxed">Direct binary delivery via AWS S3 without app store delays.</p>
            </div>
            <div className="bg-surface-muted p-4 rounded-control border border-line space-y-1">
              <p className="font-medium text-ink">Mandatory / Force Update</p>
              <p className="text-ink-muted leading-relaxed">Enforce critical updates across all team devices to prevent sync issues.</p>
            </div>
            <div className="bg-surface-muted p-4 rounded-control border border-line space-y-1">
              <p className="font-medium text-ink">Fleet Version Tracking</p>
              <p className="text-ink-muted leading-relaxed">Inspect installed APK version and phone hardware in Device Health.</p>
            </div>
          </div>
        </AppCard>

        <ApkReleaseManagerModal
          isOpen={isApkModalOpen}
          onClose={() => setIsApkModalOpen(false)}
        />
      </main>
    </div>
  );
}
