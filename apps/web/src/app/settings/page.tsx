'use client';

import React, { useState, useEffect } from 'react';
import { Navigation, useUserRole } from '@/components/Navigation';
import Link from 'next/link';
import { Settings, ShieldCheck, Database, Award, Save, RefreshCw, Shield, CheckCircle2, AlertCircle, Smartphone, LogOut } from 'lucide-react';
import { ApkReleaseManagerModal } from '@/components/ApkReleaseManagerModal';

export default function SettingsPage() {
  const { role: userRole, isAdmin, isSuperAdmin } = useUserRole();
  const [crmUrl, setCrmUrl] = useState('https://pharmlly.com');
  const [crmAccessKey, setCrmAccessKey] = useState('');
  const [crmSecretKey, setCrmSecretKey] = useState('');
  const [crmTesting, setCrmTesting] = useState(false);
  const [crmTestResult, setCrmTestResult] = useState<{ ok: boolean; message: string; totalLeads?: number } | null>(null);
  const [isSyncingWeek, setIsSyncingWeek] = useState(false);
  const [syncWeekResult, setSyncWeekResult] = useState<{ success: boolean; message: string } | null>(null);

  const [retentionDays, setRetentionDays] = useState(365);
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

  useEffect(() => {
    fetch('/api/v1/settings/retention')
      .then((res) => res.json())
      .then((data) => {
        if (data?.retentionDays) {
          setRetentionDays(Number(data.retentionDays));
        }
      })
      .catch(() => {});

    fetch('/api/v1/settings/crm')
      .then((res) => res.json())
      .then((data) => {
        if (data?.baseUrl) setCrmUrl(data.baseUrl);
        if (data?.accessKey) setCrmAccessKey(data.accessKey);
        if (data?.hasSecretKey) setCrmSecretKey('••••••••••••••••');
      })
      .catch(() => {});
  }, []);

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
    setSaveMessage(null);
    try {
      // 1. Save Retention Policy
      const resRet = await fetch('/api/v1/settings/retention', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays }),
      });

      // 2. Save Pharmlly CRM Settings
      const resCrm = await fetch('/api/v1/settings/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: crmUrl,
          accessKey: crmAccessKey.includes('••••') ? undefined : crmAccessKey,
          secretKey: crmSecretKey.includes('••••') ? undefined : crmSecretKey,
        }),
      });

      if (resRet.ok && resCrm.ok) {
        setSaved(true);
        setSaveMessage(`Settings updated: 1-Year Retention policy active and Pharmlly CRM credentials saved.`);
        setTimeout(() => setSaved(false), 4000);

        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'UPDATE_SETTINGS',
            actionCategory: 'SETTINGS',
            description: `Updated S3 data retention to ${retentionDays} days and updated Pharmlly CRM settings`,
            path: '/settings',
            details: { retentionDays, crmUrl },
          });
        }).catch(() => {});
      } else {
        const errData = await resRet.json().catch(() => ({}));
        setSaveMessage(errData?.error || 'Failed to update settings');
      }
    } catch (err: any) {
      setSaveMessage('Error saving settings');
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin && !isSuperAdmin) {
    return (
      <div className="flex min-h-screen bg-[#f8fafc] text-slate-900 font-sans">
        <Navigation />
        <main className="flex-1 p-8 flex items-center justify-center">
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-5 max-w-lg mx-auto shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100 shadow-sm">
              <Shield className="w-8 h-8 text-rose-600" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">System Admin Access Only</h2>
              <p className="text-xs text-slate-500 leading-relaxed max-w-sm mx-auto">
                Organization settings, CRM adapter configuration, and data retention policies are strictly restricted to System Administrators.
              </p>
            </div>
            <div className="pt-2">
              <Link
                href="/calls"
                className="inline-flex items-center space-x-2 bg-[#242938] hover:bg-[#1a1e29] text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md"
              >
                <span>Return to Call Logs</span>
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-navy-950">
      <Navigation />

      <main className="flex-1 p-8 space-y-6 overflow-y-auto">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Organization Settings & Policies</h1>
          <p className="text-sm text-slate-400">Configure Pharmlly CRM integration, weighted QA rubrics, and data retention limits</p>
        </div>

        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Pharmlly CRM Configuration */}
          <div className="glass-panel p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Database className="w-5 h-5 text-brand-400" />
                <h3 className="text-base font-bold text-white">Pharmlly CRM Anti-Fraud Lead Verification</h3>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                GET /api/leads
              </span>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Pharmlly Base API URL</label>
                <input
                  type="text"
                  placeholder="https://pharmlly.com"
                  value={crmUrl}
                  onChange={(e) => setCrmUrl(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">x-api-access-key</label>
                  <input
                    type="text"
                    placeholder="Enter Pharmlly Access Key"
                    value={crmAccessKey}
                    onChange={(e) => setCrmAccessKey(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-brand-500 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">x-api-secret-key</label>
                  <input
                    type="password"
                    placeholder="Enter Pharmlly Secret Key"
                    value={crmSecretKey}
                    onChange={(e) => setCrmSecretKey(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-brand-500 font-mono text-[11px]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleTestPharmlly}
                  disabled={crmTesting}
                  className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold px-3.5 py-2 rounded-lg text-xs flex items-center space-x-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${crmTesting ? 'animate-spin text-brand-400' : 'text-slate-400'}`} />
                  <span>{crmTesting ? 'Testing Connection...' : 'Test Pharmlly API'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleVerifyWeekCalls}
                  disabled={isSyncingWeek}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-3.5 py-2 rounded-lg text-xs flex items-center space-x-1.5 transition-colors disabled:opacity-50 shadow-md shadow-indigo-600/20 cursor-pointer"
                  title="Verify all calls from the past 7 days against Pharmlly leads to detect fake/friend calls"
                >
                  <ShieldCheck className={`w-3.5 h-3.5 ${isSyncingWeek ? 'animate-spin' : ''}`} />
                  <span>{isSyncingWeek ? 'Verifying 7-Day Calls...' : 'Verify 1-Week Calls with Pharmlly'}</span>
                </button>
              </div>

              {crmTestResult && (
                <div className={`p-3 rounded-lg border text-[11px] flex items-center space-x-2 ${
                  crmTestResult.ok ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300' : 'bg-rose-950/40 border-rose-800 text-rose-300'
                }`}>
                  {crmTestResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" /> : <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />}
                  <span>{crmTestResult.message}</span>
                </div>
              )}

              {syncWeekResult && (
                <div className={`p-3 rounded-lg border text-[11px] flex items-center space-x-2 ${
                  syncWeekResult.success ? 'bg-indigo-950/40 border-indigo-800 text-indigo-300' : 'bg-rose-950/40 border-rose-800 text-rose-300'
                }`}>
                  {syncWeekResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0 text-indigo-400" /> : <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />}
                  <span>{syncWeekResult.message}</span>
                </div>
              )}

              <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800/80 space-y-1">
                <p className="font-semibold text-emerald-400">Anti-Fraud Lead Verification Active</p>
                <p className="text-slate-400 text-[11px]">
                  Calls to unregistered numbers are automatically flagged as non-CRM contacts to catch counsellors calling friends. Verified leads are cached for 7 days to eliminate API lag.
                </p>
              </div>
            </div>
          </div>

          {/* QA Weighted Rubric Settings */}
          <div className="glass-panel p-6 space-y-4">
            <div className="flex items-center space-x-2 border-b border-slate-800 pb-3">
              <Award className="w-5 h-5 text-amber-400" />
              <h3 className="text-base font-bold text-white">Weighted QA Scoring Rubric</h3>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center bg-slate-950 p-2.5 rounded border border-slate-800">
                <span className="text-slate-200">Greeting & Mandatory Disclosure</span>
                <span className="font-bold text-brand-400">10 Points</span>
              </div>
              <div className="flex justify-between items-center bg-slate-950 p-2.5 rounded border border-slate-800">
                <span className="text-slate-200">Rapport & Healthcare Empathy</span>
                <span className="font-bold text-brand-400">20 Points</span>
              </div>
              <div className="flex justify-between items-center bg-slate-950 p-2.5 rounded border border-slate-800">
                <span className="text-slate-200">Program / Exam Accuracy</span>
                <span className="font-bold text-brand-400">25 Points</span>
              </div>
              <div className="flex justify-between items-center bg-slate-950 p-2.5 rounded border border-slate-800">
                <span className="text-slate-200">Objection Handling & Fee Structure</span>
                <span className="font-bold text-brand-400">25 Points</span>
              </div>
              <div className="flex justify-between items-center bg-slate-950 p-2.5 rounded border border-slate-800">
                <span className="text-slate-200">Clear Closing & Next Step</span>
                <span className="font-bold text-brand-400">20 Points</span>
              </div>
            </div>
          </div>

          {/* Data Retention & S3 Policy */}
          <div className="lg:col-span-2 glass-panel p-6 space-y-4">
            <div className="flex items-center space-x-2 border-b border-slate-800 pb-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-bold text-white">Data Retention & Encryption Policies</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-300">S3 Audio Recording Retention</label>
                  <span className="text-emerald-400 font-mono text-[11px] font-bold">
                    {retentionDays} Days (~{retentionDays >= 365 ? `${retentionDays % 365 === 0 ? Math.round(retentionDays / 365) : (retentionDays / 365).toFixed(1)} Year${retentionDays >= 730 ? 's' : ''}` : `${Math.round(retentionDays / 30)} Months`})
                  </span>
                </div>
                <div className="flex items-center space-x-2">
                  <input
                    type="number"
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(Number(e.target.value))}
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-brand-500 font-mono"
                  />
                  <div className="flex items-center space-x-1">
                    <button
                      type="button"
                      onClick={() => setRetentionDays(365)}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border transition-colors ${
                        retentionDays === 365 
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' 
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                      title="Set to 1 Year (365 Days)"
                    >
                      1 Year
                    </button>
                    <button
                      type="button"
                      onClick={() => setRetentionDays(180)}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border transition-colors ${
                        retentionDays === 180 
                          ? 'bg-rose-500/20 text-rose-400 border-rose-500/40' 
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                      title="Set to 6 Months (180 Days)"
                    >
                      6 Months
                    </button>
                    <button
                      type="button"
                      onClick={() => setRetentionDays(90)}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border transition-colors ${
                        retentionDays === 90 
                          ? 'bg-rose-500/20 text-rose-400 border-rose-500/40' 
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                      title="Set to 3 Months (90 Days)"
                    >
                      3 Months
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  AWS S3 lifecycle rule automatically expires and permanently purges audio files older than {retentionDays} days. Call metadata and logs in MongoDB remain safely stored for 1 year and beyond.
                </p>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Transcript & AI Analysis Retention</label>
                <input
                  type="text"
                  value="365 Days (Automated TTL)"
                  disabled
                  className="w-full bg-slate-950/60 border border-slate-800 rounded-lg p-2.5 text-slate-400 font-mono"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  MongoDB TTL index automatically purges raw transcripts after 365 days.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="submit"
                disabled={saving}
                className="bg-brand-600 hover:bg-brand-500 text-white font-semibold px-6 py-2.5 rounded-lg text-xs transition-all flex items-center space-x-2 disabled:opacity-50 shadow-md shadow-brand-600/20"
              >
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{saving ? 'Applying S3 Policy...' : 'Save Organization Policies'}</span>
              </button>

              {saveMessage && (
                <span className={`text-xs font-semibold flex items-center space-x-1.5 ${
                  saved ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  {saved ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                  <span>{saveMessage}</span>
                </span>
              )}
            </div>
          </div>
        </form>

        {/* Session Security: log out every user at once */}
        <div className="glass-panel p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
                <LogOut className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Log Out All Users</h3>
                <p className="text-xs text-slate-400">
                  Ends every web dashboard session immediately. Use this after a password change or if an account may be compromised.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogoutAll}
              disabled={loggingOutAll}
              className="inline-flex items-center space-x-2 bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md shadow-amber-600/20 cursor-pointer shrink-0 disabled:opacity-50"
            >
              {loggingOutAll ? <RefreshCw className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
              <span>{loggingOutAll ? 'Logging everyone out...' : 'Log Out All Users'}</span>
            </button>
          </div>

          {logoutAllMessage && (
            <p className={`mt-4 text-xs font-semibold flex items-center space-x-1.5 ${logoutAllMessage.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
              {logoutAllMessage.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{logoutAllMessage.text}</span>
            </p>
          )}
        </div>

        {/* Android APK Over-The-Air (OTA) Auto-Update Management */}
        <div className="glass-panel p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center border border-rose-500/20">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white flex items-center space-x-2">
                  <span>Android App OTA Auto-Update System</span>
                  <span className="bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
                    Active
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  Publish new APK binaries to AWS S3. Connected counselor devices will detect the new build and auto-update.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsApkModalOpen(true)}
              className="inline-flex items-center space-x-2 bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md shadow-rose-600/20 cursor-pointer shrink-0"
            >
              <Smartphone className="w-4 h-4" />
              <span>Manage APK Releases & Upload Build</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-1">
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1">
              <p className="font-semibold text-slate-300">Self-Hosted OTA</p>
              <p className="text-slate-400 text-[11px]">Direct binary delivery via AWS S3 without third-party app store fees or delays.</p>
            </div>
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1">
              <p className="font-semibold text-slate-300">Mandatory / Force Update</p>
              <p className="text-slate-400 text-[11px]">Enforce critical updates across all team devices to prevent call tracking sync issues.</p>
            </div>
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1">
              <p className="font-semibold text-slate-300">Fleet Version Tracking</p>
              <p className="text-slate-400 text-[11px]">Inspect installed APK version and phone hardware model in User Management.</p>
            </div>
          </div>
        </div>

        {/* APK Release Manager Modal */}
        <ApkReleaseManagerModal
          isOpen={isApkModalOpen}
          onClose={() => setIsApkModalOpen(false)}
        />
      </main>
    </div>
  );
}
