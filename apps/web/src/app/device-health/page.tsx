'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Navigation, useUserRole } from '@/components/Navigation';
import { UserProfileMenu } from '@/components/UserProfileMenu';
import { PageHeader } from '@/components/ui/PageHeader';
import { AppCard } from '@/components/ui/AppCard';
import { AppButton } from '@/components/ui/AppButton';
import { AppInput } from '@/components/ui/AppInput';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Smartphone, CheckCircle2, AlertTriangle, RefreshCw, FolderCheck, Search } from 'lucide-react';

export default function DeviceHealthPage() {
  useUserRole();
  const [devices, setDevices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchDevices = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/devices', {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        const apiDevices = data.devices || data || [];
        setDevices(Array.isArray(apiDevices) ? apiDevices : []);
      }
    } catch (err) {
      console.error('Error fetching live devices:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDevices();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchDevices();
      }
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const getDeviceInactivityInfo = (lastSyncVal: any) => {
    if (!lastSyncVal) return { isInactive: true, text: 'Never synced', level: 'RED' as const };
    const dateMs = new Date(lastSyncVal).getTime();
    if (isNaN(dateMs)) return { isInactive: true, text: 'Unknown', level: 'GRAY' as const };

    const diffMin = Math.floor((Date.now() - dateMs) / (1000 * 60));
    if (diffMin < 20) {
      return { isInactive: false, text: diffMin <= 1 ? 'Just now' : `${diffMin}m ago`, level: 'GREEN' as const };
    }
    if (diffMin < 120) {
      return { isInactive: false, text: `${diffMin}m ago`, level: 'YELLOW' as const };
    }
    const diffHours = Math.floor(diffMin / 60);
    return { isInactive: true, text: `${diffHours}h ${diffMin % 60}m ago (Delayed)`, level: 'RED' as const };
  };

  const totalDevices = devices.length;
  const inactiveCount = devices.filter((d) => getDeviceInactivityInfo(d.lastSyncTimestamp || d.lastSync).isInactive).length;
  const healthyDevices = devices.filter((d) => !getDeviceInactivityInfo(d.lastSyncTimestamp || d.lastSync).isInactive).length;
  const safCount = devices.filter((d) => d.safDirectoryAuthorized !== false && d.safAuthorized !== false).length;
  const safPercentage = totalDevices > 0 ? Math.round((safCount / totalDevices) * 100) : 0;

  const filteredDevices = useMemo(() => {
    return devices.filter((dev) => {
      const name = (dev.agentName || dev.counselorEmail || '').toLowerCase();
      const model = (dev.deviceModel || dev.deviceId || '').toLowerCase();
      const query = searchQuery.toLowerCase();
      return name.includes(query) || model.includes(query);
    });
  }, [devices, searchQuery]);

  return (
    <div className="flex min-h-screen bg-canvas text-ink font-sans">
      <Navigation />

      <main className="flex-1 min-w-0 p-4 sm:p-8 pt-20 md:pt-8 space-y-6 overflow-y-auto">
        <PageHeader
          title="Device Health & Diagnostics"
          subtitle="Monitor counselors' mobile devices, sync latency, and background battery optimization."
          actions={
            <>
              <AppButton variant="secondary" size="md" onClick={fetchDevices}>
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-accent' : 'text-ink-muted'}`} />
                <span>Refresh diagnostics</span>
              </AppButton>
              <UserProfileMenu />
            </>
          }
        />

        {/* Diagnostics Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <AppCard className="space-y-1.5">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="text-xs font-medium uppercase tracking-wider">Total Mobile Fleet</span>
              <Smartphone className="w-4 h-4 text-accent" />
            </div>
            <p className="text-2xl font-semibold text-ink tabular-nums">{totalDevices} Devices</p>
            <p className="text-xs text-ink-muted">Registered counselor phones</p>
          </AppCard>

          <AppCard className="space-y-1.5">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="text-xs font-medium uppercase tracking-wider">Active &amp; Syncing</span>
              <CheckCircle2 className="w-4 h-4 text-status-successText" />
            </div>
            <p className="text-2xl font-semibold text-status-successText tabular-nums">
              {healthyDevices} / {totalDevices}
            </p>
            <p className="text-xs text-ink-muted">Synced within last 2 hours</p>
          </AppCard>

          <AppCard className="space-y-1.5">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="text-xs font-medium uppercase tracking-wider">Inactivity Alert (&gt; 2h)</span>
              <AlertTriangle className="w-4 h-4 text-status-errorText" />
            </div>
            <p className="text-2xl font-semibold text-status-errorText tabular-nums">{inactiveCount} Inactive</p>
            <p className="text-xs text-ink-muted">Phones with delayed syncs</p>
          </AppCard>

          <AppCard className="space-y-1.5">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="text-xs font-medium uppercase tracking-wider">SAF Call Folder</span>
              <FolderCheck className="w-4 h-4 text-accent" />
            </div>
            <p className="text-2xl font-semibold text-accent tabular-nums">{safPercentage}%</p>
            <p className="text-xs text-ink-muted">Call folder authorization</p>
          </AppCard>
        </div>

        {/* Devices Diagnostic Table */}
        <AppCard padded={false} className="overflow-hidden">
          <div className="p-5 border-b border-line flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-ink">Counselor Android Device Fleet</h2>
              <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                Showing {filteredDevices.length} of {totalDevices} devices
              </p>
            </div>

            <div className="w-full sm:max-w-xs">
              <AppInput
                type="text"
                placeholder="Search counselor or model..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                icon={<Search className="w-4 h-4" />}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-ink">
              <thead className="bg-surface-muted text-ink-muted uppercase font-medium text-[11px] border-b border-line">
                <tr>
                  <th className="px-4 py-3">Counselor</th>
                  <th className="px-4 py-3">Device Model</th>
                  <th className="px-4 py-3">Android OS</th>
                  <th className="px-4 py-3">App Version</th>
                  <th className="px-4 py-3">Battery Saver</th>
                  <th className="px-4 py-3">SAF Call Folder</th>
                  <th className="px-4 py-3">Last Sync</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredDevices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-10 text-center text-ink-muted text-sm">
                      {loading ? 'Loading devices...' : 'No connected Android devices matching search.'}
                    </td>
                  </tr>
                ) : (
                  filteredDevices.map((dev) => {
                    const syncInfo = getDeviceInactivityInfo(dev.lastSyncTimestamp || dev.lastSync);
                    const isSafOk = dev.safDirectoryAuthorized !== false && dev.safAuthorized !== false;

                    return (
                      <tr key={dev.id || dev._id || dev.deviceId} className="hover:bg-surface-muted/50 transition-colors">
                        <td className="px-4 py-3.5 font-medium text-ink">
                          <p>{dev.agentName || dev.counselorEmail || 'Counselor Agent'}</p>
                          {dev.counselorEmail && (
                            <p className="text-[11px] text-ink-muted font-mono">{dev.counselorEmail}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-ink">{dev.deviceModel || dev.deviceId || 'Android Phone'}</td>
                        <td className="px-4 py-3.5 text-ink-muted">{dev.androidVersion || 'Android 14'}</td>
                        <td className="px-4 py-3.5 font-mono text-ink-muted tabular-nums">{dev.appVersion || 'v1.0.4'}</td>
                        <td className="px-4 py-3.5">
                          {dev.batteryOptimizationDisabled !== false ? (
                            <StatusBadge tone="success">Unrestricted</StatusBadge>
                          ) : (
                            <StatusBadge tone="warning">Optimized</StatusBadge>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {isSafOk ? (
                            <StatusBadge tone="accent">Authorized</StatusBadge>
                          ) : (
                            <StatusBadge tone="error">Not authorized</StatusBadge>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono tabular-nums">
                          <span
                            className={
                              syncInfo.level === 'GREEN'
                                ? 'text-status-successText'
                                : syncInfo.level === 'YELLOW'
                                ? 'text-status-warningText'
                                : 'text-status-errorText'
                            }
                          >
                            {syncInfo.text}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            tone={
                              syncInfo.level === 'GREEN'
                                ? 'success'
                                : syncInfo.level === 'YELLOW'
                                ? 'warning'
                                : 'error'
                            }
                          >
                            {syncInfo.level === 'GREEN'
                              ? 'Healthy'
                              : syncInfo.level === 'YELLOW'
                              ? 'Sync delay'
                              : 'Inactive (>2h)'}
                          </StatusBadge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </AppCard>
      </main>
    </div>
  );
}
