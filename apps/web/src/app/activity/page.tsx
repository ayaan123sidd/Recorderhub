'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Navigation, useUserRole } from '@/components/Navigation';
import { UserProfileMenu } from '@/components/UserProfileMenu';
import { PageHeader } from '@/components/ui/PageHeader';
import { AppCard } from '@/components/ui/AppCard';
import { AppButton } from '@/components/ui/AppButton';
import { AppInput } from '@/components/ui/AppInput';
import { StatusBadge } from '@/components/ui/StatusBadge';
import * as XLSX from 'xlsx';
import {
  Activity,
  History,
  Search,
  Filter,
  RefreshCw,
  Download,
  Calendar,
  User,
  Shield,
  ShieldCheck,
  Clock,
  Laptop,
  Globe,
  MapPin,
  Eye,
  X,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Headphones,
  FileSpreadsheet,
  Monitor,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Users,
  Play,
  ArrowUpDown,
  Flame,
  Radio,
  SlidersHorizontal,
  KeyRound,
  FileText
} from 'lucide-react';
import Link from 'next/link';

interface ActivityActionItem {
  _id?: string;
  action: string;
  actionCategory?: string;
  description: string;
  path?: string;
  details?: Record<string, any>;
  timestamp: string;
}

interface ActivityLogItem {
  _id: string;
  sessionId?: string;
  userEmail: string;
  userName?: string;
  userRole?: string;
  startedAt?: string;
  lastActiveAt?: string;
  durationMinutes?: number;
  ipAddress?: string;
  userAgent?: string;
  device?: string;
  currentPath?: string;
  status?: string;
  totalActions?: number;
  latestActivity?: ActivityActionItem;
  activities?: ActivityActionItem[];
  isOnline?: boolean;
  action?: string;
  actionCategory?: string;
  description?: string;
  targetResource?: string;
  path?: string;
  details?: Record<string, any>;
  timestamp?: string;
}

interface ActiveUserSummary {
  userEmail: string;
  userName: string;
  userRole: string;
  lastActive: string;
  lastAction: string;
  lastActionCode?: string;
  lastPage?: string;
  device?: string;
  ipAddress?: string;
  actionsCount: number;
  isOnline: boolean;
}

interface ActivityStats {
  totalDashboardOpensToday: number;
  uniqueUsersToday: number;
  totalRecordingsPlayedToday: number;
  totalActionsToday: number;
  activeUsers: ActiveUserSummary[];
  categoryBreakdown: { _id: string; count: number }[];
}

export default function ActivityAuditPage() {
  const { role: userRole, email: currentUserEmail, isAdmin, isSuperAdmin, mounted } = useUserRole();
  const hasAccess = isSuperAdmin; // audit logs: Super Admin only

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [dateRange, setDateRange] = useState('Today');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Pagination States
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [totalLogs, setTotalLogs] = useState(0);

  // Data States
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [stats, setStats] = useState<ActivityStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [expandedSessions, setExpandedSessions] = useState<Record<string, boolean>>({});

  // Modal State for inspecting single activity
  const [inspectLog, setInspectLog] = useState<ActivityLogItem | null>(null);

  // User options list for filter dropdown
  const [usersList, setUsersList] = useState<Array<{ email: string; name: string; role: string }>>([]);

  const isFetchingRef = useRef(false);

  const fetchActivities = useCallback(async (isSilent = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (!isSilent) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }

    try {
      const params = new URLSearchParams();
      params.set('page', page.toString());
      params.set('limit', limit.toString());

      if (selectedUser && selectedUser !== 'all') {
        params.set('userEmail', selectedUser);
      }
      if (selectedCategory && selectedCategory !== 'all') {
        params.set('category', selectedCategory);
      }
      if (dateRange) {
        params.set('dateRange', dateRange);
      }
      if (dateRange === 'Custom') {
        if (customStartDate) params.set('startDate', customStartDate);
        if (customEndDate) params.set('endDate', customEndDate);
      }
      if (searchQuery.trim()) {
        params.set('search', searchQuery.trim());
      }

      const res = await fetch(`/api/v1/activity?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
        setTotalLogs(data.total || 0);
        setTotalPages(data.totalPages || 1);
        if (data.stats) {
          setStats(data.stats);
        }
        setLastUpdated(new Date());
      }
    } catch (err) {
      console.error('Error loading activity logs:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
      isFetchingRef.current = false;
    }
  }, [page, limit, selectedUser, selectedCategory, dateRange, customStartDate, customEndDate, searchQuery]);

  // Fetch counselor list for user filter dropdown
  useEffect(() => {
    fetch('/api/v1/auth/counselors', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          const formatted = data.map((u: any) => ({
            email: u.email || '',
            name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email?.split('@')[0],
            role: u.role || 'COUNSELOR',
          })).filter((u: any) => Boolean(u.email));
          setUsersList(formatted);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch logs on filter changes
  useEffect(() => {
    fetchActivities();
  }, [fetchActivities]);

  // Auto-refresh timer every 15s when active
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden && document.visibilityState === 'visible') {
        fetchActivities(true);
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchActivities]);

  // Format relative time helper
  const formatRelativeTime = (timestampStr: string) => {
    if (!timestampStr) return '-';
    const date = new Date(timestampStr);
    const now = new Date();
    const diffSecs = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));

    if (diffSecs < 45) return 'Just now';
    if (diffSecs < 90) return '1m ago';
    if (diffSecs < 3600) return `${Math.floor(diffSecs / 60)}m ago`;
    if (diffSecs < 86400) return `${Math.floor(diffSecs / 3600)}h ago`;
    const diffDays = Math.floor(diffSecs / 86400);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
  };

  const formatExactTime = (timestampStr: string) => {
    if (!timestampStr) return '-';
    const date = new Date(timestampStr);
    return date.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  };

  const getRoleBadge = (role: string = '') => {
    const r = role.toUpperCase();
    if (r === 'SUPER_ADMIN') {
      return <StatusBadge tone="error">Super Admin</StatusBadge>;
    }
    if (r === 'ADMIN' || r === 'COMPANY_ADMIN') {
      return <StatusBadge tone="warning">Admin</StatusBadge>;
    }
    if (r === 'HEAD_OF_SALES' || r === 'MANAGER' || r === 'TEAM_LEAD') {
      return <StatusBadge tone="accent">Lead</StatusBadge>;
    }
    return <StatusBadge tone="success">Counselor</StatusBadge>;
  };

  const getActionStyle = (action: string, category: string = '') => {
    const act = (action || '').toUpperCase();
    const cat = (category || '').toUpperCase();

    if (act.includes('OPEN_DASHBOARD') || act.includes('MOBILE_OPEN_TAB') || cat === 'DASHBOARD') {
      return {
        icon: Monitor,
        bg: 'bg-accent-soft text-accent border-accent-border',
        dot: 'bg-accent',
        label: act.includes('MOBILE') ? 'Mobile Screen' : 'Dashboard Open',
      };
    }
    if (act.includes('SYNC') || act.includes('SCAN') || cat === 'CALLS') {
      return {
        icon: Radio,
        bg: 'bg-status-successBg text-status-successText border-status-successBorder',
        dot: 'bg-status-successText',
        label: 'Call Sync',
      };
    }
    if (act.includes('RECORDING') || cat === 'RECORDINGS') {
      return {
        icon: Headphones,
        bg: 'bg-status-warningBg text-status-warningText border-status-warningBorder',
        dot: 'bg-status-warningText',
        label: 'Audio Recording',
      };
    }
    if (act.includes('EXPORT') || cat === 'EXPORTS') {
      return {
        icon: FileSpreadsheet,
        bg: 'bg-status-successBg text-status-successText border-status-successBorder',
        dot: 'bg-status-successText',
        label: 'Data Export',
      };
    }
    if (act.includes('LOGIN') || act.includes('AUTH') || cat === 'AUTH') {
      return {
        icon: KeyRound,
        bg: 'bg-accent-soft text-accent border-accent-border',
        dot: 'bg-accent',
        label: 'Authentication',
      };
    }
    if (act.includes('USER') || cat === 'USER_MANAGEMENT') {
      return {
        icon: UserCheck,
        bg: 'bg-surface-muted text-ink border-line',
        dot: 'bg-ink-muted',
        label: 'User Admin',
      };
    }
    if (act.includes('TEAM') || cat === 'TEAM_MANAGEMENT') {
      return {
        icon: Users,
        bg: 'bg-surface-muted text-ink border-line',
        dot: 'bg-ink-muted',
        label: 'Team Admin',
      };
    }
    if (act.includes('SETTING') || cat === 'SETTINGS') {
      return {
        icon: Shield,
        bg: 'bg-status-errorBg text-status-errorText border-status-errorBorder',
        dot: 'bg-status-errorText',
        label: 'Settings',
      };
    }

    return {
      icon: Clock,
      bg: 'bg-surface-muted text-ink-muted border-line',
      dot: 'bg-ink-subtle',
      label: 'Activity',
    };
  };

  // Export to Excel function
  const handleExportExcel = () => {
    if (!logs.length) return;

    // Sheet 1: User Sessions Summary (1 entry per login session)
    const sessionsSummary = logs.map((sess) => ({
      'Session ID': sess.sessionId || sess._id,
      'User Name': sess.userName || sess.userEmail.split('@')[0],
      'User Email': sess.userEmail,
      'User Role': sess.userRole || 'COUNSELOR',
      'Session Started': sess.startedAt ? formatExactTime(sess.startedAt) : '-',
      'Last Active': sess.lastActiveAt ? formatExactTime(sess.lastActiveAt) : (sess.timestamp ? formatExactTime(sess.timestamp) : '-'),
      'Duration (Mins)': sess.durationMinutes || 1,
      'Online Status': sess.isOnline ? 'Online Now' : (sess.status || 'Active'),
      'Total Actions': sess.totalActions || sess.activities?.length || 1,
      'Latest Action': sess.latestActivity?.action || sess.action || 'OPEN_DASHBOARD',
      'Latest Description': sess.latestActivity?.description || sess.description || '',
      'Latest Path': sess.latestActivity?.path || sess.path || '/dashboard',
      'Device': sess.device || 'Desktop Web',
      'IP Address': sess.ipAddress || '-',
    }));

    // Sheet 2: All Activities Nested In Sessions
    const allActivities: any[] = [];
    logs.forEach((sess) => {
      const acts = sess.activities && sess.activities.length > 0
        ? sess.activities
        : [{
            action: sess.action || 'OPEN_DASHBOARD',
            actionCategory: sess.actionCategory || 'GENERAL',
            description: sess.description || 'Active on dashboard',
            path: sess.path || '/dashboard',
            timestamp: sess.timestamp || sess.startedAt || new Date().toISOString(),
            details: sess.details || {},
          }];

      acts.forEach((act, idx) => {
        allActivities.push({
          'Session ID': sess.sessionId || sess._id,
          'User Name': sess.userName || sess.userEmail.split('@')[0],
          'User Email': sess.userEmail,
          'User Role': sess.userRole || 'COUNSELOR',
          'Action #': acts.length - idx,
          'Action Timestamp': formatExactTime(act.timestamp),
          'Action Code': act.action,
          'Category': act.actionCategory || 'GENERAL',
          'Description / What They Did': act.description,
          'Page / URL': act.path || '/',
          'Device': sess.device || 'Desktop Web',
          'IP Address': sess.ipAddress || '-',
          'Metadata': act.details ? JSON.stringify(act.details) : '',
        });
      });
    });

    const workbook = XLSX.utils.book_new();
    const wsSessions = XLSX.utils.json_to_sheet(sessionsSummary);
    XLSX.utils.book_append_sheet(workbook, wsSessions, 'User Sessions');

    if (allActivities.length > 0) {
      const wsActivities = XLSX.utils.json_to_sheet(allActivities);
      XLSX.utils.book_append_sheet(workbook, wsActivities, 'All Actions Stream');
    }

    const dateStr = new Date().toISOString().split('T')[0];
    XLSX.writeFile(workbook, `RecorderHub_User_Session_Audit_${dateStr}.xlsx`);
  };

  // Reset all filters
  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedUser('all');
    setSelectedCategory('all');
    setDateRange('Today');
    setCustomStartDate('');
    setCustomEndDate('');
    setPage(1);
  };

  if (mounted && !hasAccess) {
    return (
      <div className="flex min-h-screen bg-canvas text-ink">
        <Navigation />
        <main className="flex-1 flex flex-col items-center justify-center p-6 pt-20 md:pt-8">
          <AppCard className="max-w-md w-full text-center space-y-4">
            <div className="w-12 h-12 bg-status-errorBg text-status-errorText border border-status-errorBorder rounded-card flex items-center justify-center mx-auto">
              <Shield className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-semibold text-ink">System Admin Access Only</h1>
            <p className="text-sm text-ink-muted leading-relaxed">
              User activity logs, dashboard access history, and forensic audit records are strictly restricted to System Administrators.
            </p>
            <div className="pt-2">
              <Link href="/dashboard">
                <AppButton variant="primary" size="md">
                  Return to Analytics Dashboard
                </AppButton>
              </Link>
            </div>
          </AppCard>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <Navigation />

      <main className="flex-1 min-w-0 p-4 sm:p-8 pt-20 md:pt-8 space-y-6 overflow-y-auto">
        <div className="max-w-[1440px] mx-auto space-y-6">
          <PageHeader
            title="User Activity & Audit Logs"
            subtitle="Visibility into which user opened the dashboard, when they accessed it, and what actions they performed."
            actions={
              <div className="flex flex-wrap items-center gap-2.5">
                <AppButton
                  variant={autoRefresh ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => setAutoRefresh(!autoRefresh)}
                  title="Toggle 15-second live polling"
                  className={autoRefresh ? 'border-accent-border bg-accent-soft text-accent' : ''}
                >
                  <span className={`w-2 h-2 rounded-full ${autoRefresh ? 'bg-accent' : 'bg-ink-subtle'}`} />
                  {autoRefresh ? 'Auto-Sync (15s)' : 'Sync Paused'}
                </AppButton>

                <AppButton
                  variant="secondary"
                  size="sm"
                  onClick={() => fetchActivities(true)}
                  disabled={refreshing}
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                  Refresh
                </AppButton>

                <AppButton
                  variant="primary"
                  size="sm"
                  onClick={handleExportExcel}
                  disabled={!logs.length}
                >
                  <Download className="w-4 h-4" />
                  Export Excel
                </AppButton>

                <UserProfileMenu />
              </div>
            }
          />

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <AppCard>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-ink-muted uppercase tracking-wider">Dashboard Opens</p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold text-ink tabular-nums">{stats?.totalDashboardOpensToday ?? 0}</span>
                    <span className="text-xs font-medium text-accent">today</span>
                  </div>
                  <p className="text-xs text-ink-subtle mt-1">Opened by team members &amp; leads</p>
                </div>
                <div className="w-9 h-9 rounded-control bg-surface-muted border border-line text-ink-muted flex items-center justify-center shrink-0">
                  <Monitor className="w-4 h-4" />
                </div>
              </div>
            </AppCard>

            <AppCard>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-ink-muted uppercase tracking-wider">Active Users Today</p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold text-ink tabular-nums">{stats?.uniqueUsersToday ?? 0}</span>
                    <span className="text-xs font-medium text-status-successText">unique</span>
                  </div>
                  <p className="text-xs text-ink-subtle mt-1 tabular-nums">
                    {(stats?.activeUsers || []).filter((u) => u.isOnline).length} online in last 15 mins
                  </p>
                </div>
                <div className="w-9 h-9 rounded-control bg-accent-soft border border-accent-border text-accent flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
              </div>
            </AppCard>

            <AppCard>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-ink-muted uppercase tracking-wider">Recordings Listened</p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold text-ink tabular-nums">{stats?.totalRecordingsPlayedToday ?? 0}</span>
                    <span className="text-xs font-medium text-status-warningText">plays</span>
                  </div>
                  <p className="text-xs text-ink-subtle mt-1">Call audio QA &amp; reviews logged today</p>
                </div>
                <div className="w-9 h-9 rounded-control bg-surface-muted border border-line text-ink-muted flex items-center justify-center shrink-0">
                  <Headphones className="w-4 h-4" />
                </div>
              </div>
            </AppCard>

            <AppCard>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-ink-muted uppercase tracking-wider">Total Actions Today</p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold text-ink tabular-nums">{stats?.totalActionsToday ?? 0}</span>
                    <span className="text-xs font-medium text-ink-muted">logged</span>
                  </div>
                  <p className="text-xs text-ink-subtle mt-1">Total forensic events tracked</p>
                </div>
                <div className="w-9 h-9 rounded-control bg-surface-muted border border-line text-ink-muted flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4" />
                </div>
              </div>
            </AppCard>
          </div>

          {/* Active & Recent Users Strip */}
          {stats?.activeUsers && stats.activeUsers.length > 0 && (
            <AppCard>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-accent" />
                  <h2 className="text-xs font-semibold text-ink uppercase tracking-wider">
                    Recent User Activity &amp; Dashboard Sessions
                  </h2>
                  <span className="text-xs text-ink-subtle">(Click any user to filter their history)</span>
                </div>
                {selectedUser !== 'all' && (
                  <button
                    onClick={() => setSelectedUser('all')}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    Clear user filter
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {stats.activeUsers.map((u) => {
                  const isSelected = selectedUser === u.userEmail;
                  const initials = (u.userName || u.userEmail || 'U').substring(0, 1).toUpperCase();
                  return (
                    <button
                      key={u.userEmail}
                      onClick={() => setSelectedUser(isSelected ? 'all' : u.userEmail)}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-control border text-left transition-colors shrink-0 min-w-[230px] ${
                        isSelected
                          ? 'bg-accent-soft border-accent-border ring-1 ring-accent-border'
                          : 'bg-canvas border-line hover:bg-surface-muted'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div className="w-9 h-9 rounded-full bg-surface border border-line text-ink flex items-center justify-center text-sm font-semibold">
                          {initials}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-surface ${
                            u.isOnline ? 'bg-status-successText' : 'bg-ink-subtle'
                          }`}
                          title={u.isOnline ? 'Active in last 15 mins' : 'Offline'}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-ink truncate">{u.userName || u.userEmail.split('@')[0]}</p>
                          <span className="text-[11px] font-medium text-ink-subtle shrink-0 tabular-nums">
                            {formatRelativeTime(u.lastActive)}
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-muted truncate mt-0.5">{u.lastAction}</p>
                        <div className="flex items-center gap-2 mt-1">
                          {getRoleBadge(u.userRole)}
                          <span className="text-[10px] text-ink-subtle tabular-nums">{u.actionsCount} actions</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </AppCard>
          )}

          {/* Filter Controls Bar */}
          <AppCard className="p-4">
            <div className="flex flex-wrap items-center gap-3">
              {/* Search Box */}
              <div className="flex-1 min-w-[240px]">
                <AppInput
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search user email, action, description, IP, or device..."
                  icon={<Search className="w-4 h-4" />}
                />
              </div>

              {/* Filter by User */}
              <div className="min-w-[180px]">
                <select
                  value={selectedUser}
                  onChange={(e) => {
                    setSelectedUser(e.target.value);
                    setPage(1);
                  }}
                  className="w-full px-3 py-2 text-sm bg-surface border border-line rounded-control text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent"
                >
                  <option value="all">All Users ({usersList.length})</option>
                  {usersList.map((u) => (
                    <option key={u.email} value={u.email}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>

              {/* Filter by Action Category */}
              <div className="min-w-[170px]">
                <select
                  value={selectedCategory}
                  onChange={(e) => {
                    setSelectedCategory(e.target.value);
                    setPage(1);
                  }}
                  className="w-full px-3 py-2 text-sm bg-surface border border-line rounded-control text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent"
                >
                  <option value="all">All Categories</option>
                  <option value="DASHBOARD">Dashboard Opens</option>
                  <option value="RECORDINGS">Recordings Played</option>
                  <option value="CALLS">Call Logs Viewed</option>
                  <option value="EXPORTS">Excel / CSV Exports</option>
                  <option value="USER_MANAGEMENT">User Management</option>
                  <option value="TEAM_MANAGEMENT">Team Management</option>
                  <option value="AUTH">Logins &amp; Security</option>
                  <option value="SETTINGS">Settings Changes</option>
                </select>
              </div>

              {/* Filter by Date Range */}
              <div className="min-w-[140px]">
                <select
                  value={dateRange}
                  onChange={(e) => {
                    setDateRange(e.target.value);
                    setPage(1);
                  }}
                  className="w-full px-3 py-2 text-sm bg-surface border border-line rounded-control text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent"
                >
                  <option value="Today">Today</option>
                  <option value="Yesterday">Yesterday</option>
                  <option value="Last 7 Days">Last 7 Days</option>
                  <option value="Last 30 Days">Last 30 Days</option>
                  <option value="All Time">All Time</option>
                  <option value="Custom">Custom Range</option>
                </select>
              </div>

              {/* Custom Date Range Pickers */}
              {dateRange === 'Custom' && (
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => {
                      setCustomStartDate(e.target.value);
                      setPage(1);
                    }}
                    className="px-3 py-2 text-sm bg-surface border border-line rounded-control text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent"
                  />
                  <span className="text-xs text-ink-muted">to</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => {
                      setCustomEndDate(e.target.value);
                      setPage(1);
                    }}
                    className="px-3 py-2 text-sm bg-surface border border-line rounded-control text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent"
                  />
                </div>
              )}

              {/* Reset Filters Button */}
              {(searchQuery || selectedUser !== 'all' || selectedCategory !== 'all' || dateRange !== 'Today') && (
                <AppButton variant="ghost" size="sm" onClick={handleResetFilters}>
                  <X className="w-3.5 h-3.5" />
                  Reset
                </AppButton>
              )}
            </div>
          </AppCard>

          {/* Activity Audit Trail Table */}
          <AppCard padded={false} className="overflow-hidden">
            <div className="px-6 py-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h3 className="text-sm font-semibold text-ink">Activity Audit Trail</h3>
                <StatusBadge tone="neutral" className="tabular-nums">
                  {totalLogs} {totalLogs === 1 ? 'session' : 'sessions'}
                </StatusBadge>
              </div>
              <div className="text-xs text-ink-muted tabular-nums">
                Last synced: {mounted ? lastUpdated.toLocaleTimeString() : '—'}
              </div>
            </div>

            {loading ? (
              <div className="p-16 text-center">
                <RefreshCw className="w-7 h-7 text-accent animate-spin mx-auto mb-3" />
                <p className="text-sm font-medium text-ink">Loading activity audit logs...</p>
                <p className="text-xs text-ink-muted mt-1">Retrieving user sessions and forensic events</p>
              </div>
            ) : logs.length === 0 ? (
              <div className="p-16 text-center">
                <div className="w-12 h-12 bg-surface-muted border border-line rounded-card flex items-center justify-center mx-auto mb-3 text-ink-subtle">
                  <Activity className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-ink">No activity logs match your filters</p>
                <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
                  Try expanding your date range or clearing search filters to view historical team activity.
                </p>
                <AppButton variant="secondary" size="sm" onClick={handleResetFilters} className="mt-4">
                  Clear All Filters
                </AppButton>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-surface-muted border-b border-line text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                      <th className="py-3 px-6">User</th>
                      <th className="py-3 px-4">Session Timing</th>
                      <th className="py-3 px-4">Total Actions</th>
                      <th className="py-3 px-4">Latest Action</th>
                      <th className="py-3 px-4">Device &amp; IP</th>
                      <th className="py-3 px-4">Last Active</th>
                      <th className="py-3 px-6 text-right">Session Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-sm">
                    {logs.map((session) => {
                      const sessionActs =
                        session.activities && session.activities.length > 0
                          ? session.activities
                          : [
                              {
                                action: session.action || 'OPEN_DASHBOARD',
                                actionCategory: session.actionCategory || 'GENERAL',
                                description: session.description || 'Opened Dashboard',
                                path: session.path || '/dashboard',
                                timestamp: session.timestamp || session.startedAt || '',
                                details: session.details || {},
                              },
                            ];

                      const latestAct = session.latestActivity || sessionActs[0];
                      const style = getActionStyle(latestAct.action, latestAct.actionCategory);
                      const IconComponent = style.icon;
                      const initials = (session.userName || session.userEmail || 'U').substring(0, 1).toUpperCase();
                      const sessionIdKey = session.sessionId || session._id;
                      const isExpanded = !!expandedSessions[sessionIdKey];

                      const startStr = session.startedAt ? formatExactTime(session.startedAt) : '-';
                      const startParts = startStr.includes(',') ? startStr.split(',')[1]?.trim() : startStr;

                      return (
                        <React.Fragment key={sessionIdKey}>
                          <tr
                            onClick={() => setExpandedSessions((prev) => ({ ...prev, [sessionIdKey]: !prev[sessionIdKey] }))}
                            className={`transition-colors cursor-pointer group ${
                              isExpanded ? 'bg-accent-soft/40' : 'hover:bg-surface-muted/60'
                            }`}
                          >
                            {/* User Column */}
                            <td className="py-3.5 px-6 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <div className="relative shrink-0">
                                  <div className="w-8 h-8 rounded-full bg-surface-muted border border-line text-ink flex items-center justify-center text-xs font-semibold">
                                    {initials}
                                  </div>
                                  {session.isOnline && (
                                    <span
                                      className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-status-successText border-2 border-surface"
                                      title="Online Now"
                                    />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-ink text-xs">
                                      {session.userName || session.userEmail.split('@')[0]}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-ink-muted truncate max-w-[180px]">{session.userEmail}</p>
                                  <div className="mt-1">{getRoleBadge(session.userRole)}</div>
                                </div>
                              </div>
                            </td>

                            {/* Session Timing */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5 text-xs font-medium text-ink tabular-nums">
                                  <Clock className="w-3.5 h-3.5 text-ink-subtle" />
                                  <span>Started: {startParts}</span>
                                </div>
                                <div className="flex items-center gap-2 text-[11px] text-ink-muted tabular-nums">
                                  <span>Active for {session.durationMinutes || 1}m</span>
                                </div>
                                <div className="mt-0.5">
                                  {session.isOnline ? (
                                    <StatusBadge tone="success">Online Now</StatusBadge>
                                  ) : (
                                    <StatusBadge tone="neutral">Completed / Idle</StatusBadge>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* Total Actions */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-control text-xs font-semibold bg-surface border border-line text-ink group-hover:border-accent-border group-hover:text-accent transition-colors tabular-nums">
                                <span>{session.totalActions || sessionActs.length} actions</span>
                                <ChevronDown
                                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                    isExpanded ? 'rotate-180 text-accent' : 'text-ink-subtle'
                                  }`}
                                />
                              </div>
                            </td>

                            {/* Latest Action */}
                            <td className="py-3.5 px-4 max-w-xs">
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${style.bg}`}
                                  >
                                    <IconComponent className="w-3 h-3" />
                                    {latestAct.action}
                                  </span>
                                  {latestAct.path && (
                                    <code className="text-[10px] text-ink-muted font-mono truncate max-w-[110px]">
                                      {latestAct.path}
                                    </code>
                                  )}
                                </div>
                                <p className="text-xs font-medium text-ink truncate" title={latestAct.description}>
                                  {latestAct.description}
                                </p>
                              </div>
                            </td>

                            {/* Device & IP */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="flex flex-col">
                                <div className="flex items-center gap-1.5 text-xs text-ink font-medium">
                                  <Globe className="w-3.5 h-3.5 text-ink-subtle" />
                                  <span>{session.device || 'Desktop Web'}</span>
                                </div>
                                <div className="flex items-center gap-1 text-[11px] text-ink-muted mt-0.5 font-mono tabular-nums">
                                  <MapPin className="w-3 h-3 text-ink-subtle" />
                                  <span>{session.ipAddress || 'Unknown IP'}</span>
                                </div>
                              </div>
                            </td>

                            {/* Last Active */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="flex flex-col tabular-nums">
                                <span className="text-xs font-semibold text-ink">
                                  {formatRelativeTime(session.lastActiveAt || session.timestamp || '')}
                                </span>
                                <span className="text-[10px] text-ink-muted mt-0.5">
                                  {formatExactTime(session.lastActiveAt || session.timestamp || '')}
                                </span>
                              </div>
                            </td>

                            {/* Actions Column */}
                            <td className="py-3.5 px-6 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => setExpandedSessions((prev) => ({ ...prev, [sessionIdKey]: !prev[sessionIdKey] }))}
                                  className="p-1.5 text-ink-muted hover:text-accent hover:bg-accent-soft rounded-control transition-colors"
                                  title={isExpanded ? 'Collapse session timeline' : 'Expand all actions in this session'}
                                >
                                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </button>
                                <button
                                  onClick={() => setInspectLog(session)}
                                  className="p-1.5 text-ink-muted hover:text-ink hover:bg-surface-muted rounded-control transition-colors"
                                  title="Inspect forensic JSON detail"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* Expanded Session Sub-Row */}
                          {isExpanded && (
                            <tr className="bg-canvas">
                              <td colSpan={7} className="px-6 py-4 border-b border-line">
                                <div className="ml-6 pl-5 border-l-2 border-accent-border space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                    <h4 className="text-[11px] font-semibold text-ink-muted uppercase tracking-wider flex items-center gap-2">
                                      <Activity className="w-3.5 h-3.5 text-accent" />
                                      Session Activity Timeline ({sessionActs.length} events recorded)
                                    </h4>
                                    <span className="text-[11px] text-ink-subtle font-mono">Session ID: {sessionIdKey}</span>
                                  </div>

                                  <div className="space-y-2 max-h-[360px] overflow-y-auto pr-2">
                                    {sessionActs.map((act, idx) => {
                                      const actStyle = getActionStyle(act.action, act.actionCategory);
                                      const ActIcon = actStyle.icon;

                                      return (
                                        <div
                                          key={idx}
                                          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 bg-surface p-3 rounded-control border border-line hover:border-ink-subtle/40 transition-colors"
                                        >
                                          <div className="flex items-center gap-3 min-w-0">
                                            <span className="text-[11px] font-semibold text-ink-subtle w-6 shrink-0 text-center tabular-nums">
                                              #{sessionActs.length - idx}
                                            </span>
                                            <span
                                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${actStyle.bg}`}
                                            >
                                              <ActIcon className="w-3 h-3" />
                                              {act.action}
                                            </span>
                                            <div className="min-w-0">
                                              <p className="text-xs font-medium text-ink truncate" title={act.description}>
                                                {act.description}
                                              </p>
                                              {act.path && (
                                                <code className="text-[10px] text-ink-muted font-mono block truncate mt-0.5">
                                                  Route: {act.path}
                                                </code>
                                              )}
                                            </div>
                                          </div>

                                          <div className="flex items-center gap-3 shrink-0 ml-auto sm:ml-0">
                                            <span className="text-[11px] font-medium text-ink-muted whitespace-nowrap tabular-nums">
                                              {formatExactTime(act.timestamp)}
                                            </span>
                                            {act.details && Object.keys(act.details).length > 0 && (
                                              <button
                                                onClick={() =>
                                                  setInspectLog({
                                                    ...session,
                                                    action: act.action,
                                                    actionCategory: act.actionCategory,
                                                    description: act.description,
                                                    path: act.path,
                                                    timestamp: act.timestamp,
                                                    details: act.details,
                                                  })
                                                }
                                                className="text-[11px] text-accent hover:underline font-medium"
                                              >
                                                Metadata
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Footer */}
            {logs.length > 0 && (
              <div className="px-6 py-3.5 bg-surface-muted/50 border-t border-line flex flex-wrap items-center justify-between gap-4 text-xs text-ink-muted">
                <div className="tabular-nums">
                  Showing page <span className="font-semibold text-ink">{page}</span> of{' '}
                  <span className="font-semibold text-ink">{totalPages}</span> ({totalLogs} total sessions)
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span>Per page:</span>
                    <select
                      value={limit}
                      onChange={(e) => {
                        setLimit(Number(e.target.value));
                        setPage(1);
                      }}
                      className="px-2 py-1 bg-surface border border-line rounded-control text-xs text-ink focus:outline-none focus:border-accent"
                    >
                      <option value={15}>15</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="p-1.5 rounded-control border border-line bg-surface text-ink hover:bg-surface-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                      className="p-1.5 rounded-control border border-line bg-surface text-ink hover:bg-surface-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </AppCard>
        </div>
      </main>

      {/* Inspect Forensic Log Detail Modal */}
      {inspectLog && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectLog(null)}
        >
          <div
            className="max-w-lg w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <AppCard padded={false} className="overflow-hidden shadow-lg">
              <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-surface-muted/50">
                <div className="flex items-center gap-2.5">
                  <Shield className="w-4 h-4 text-accent" />
                  <h3 className="text-sm font-semibold text-ink">Session Forensic Audit Detail</h3>
                </div>
                <button
                  onClick={() => setInspectLog(null)}
                  className="p-1 text-ink-muted hover:text-ink hover:bg-surface-muted rounded-control transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-4 bg-canvas p-4 rounded-control border border-line">
                  <div>
                    <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block">User</span>
                    <span className="font-semibold text-ink">{inspectLog.userName || '-'}</span>
                    <span className="text-xs text-ink-muted block">{inspectLog.userEmail}</span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block">Role &amp; Status</span>
                    <div className="mt-1 flex items-center gap-2">
                      {getRoleBadge(inspectLog.userRole)}
                      {inspectLog.isOnline ? (
                        <StatusBadge tone="success">Online</StatusBadge>
                      ) : (
                        <StatusBadge tone="neutral">Offline</StatusBadge>
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block">Session Started</span>
                    <span className="text-xs font-medium text-ink tabular-nums">
                      {inspectLog.startedAt ? formatExactTime(inspectLog.startedAt) : '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block">Last Active</span>
                    <span className="text-xs font-medium text-ink tabular-nums">
                      {formatExactTime(inspectLog.lastActiveAt || inspectLog.timestamp || '')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block">Device</span>
                    <span className="text-xs font-medium text-ink">{inspectLog.device || 'Desktop Web'}</span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block">IP Address</span>
                    <span className="text-xs font-mono text-ink tabular-nums">{inspectLog.ipAddress || '-'}</span>
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block mb-1">
                    Latest / Inspected Activity
                  </span>
                  <p className="font-medium text-ink">
                    {inspectLog.description || inspectLog.latestActivity?.description || 'Active Session'}
                  </p>
                  <code className="text-xs text-ink-muted font-mono block mt-1">
                    {inspectLog.path || inspectLog.latestActivity?.path || '-'}
                  </code>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-ink-muted uppercase tracking-wider block mb-1">
                    Forensic Metadata / Session Activities
                  </span>
                  <pre className="bg-surface-muted border border-line text-ink p-3.5 rounded-control text-xs font-mono overflow-x-auto max-h-48">
                    {JSON.stringify(
                      inspectLog.details || inspectLog.activities || { status: 'No additional payload' },
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>

              <div className="px-6 py-3.5 bg-surface-muted/50 border-t border-line flex justify-end">
                <AppButton variant="secondary" size="sm" onClick={() => setInspectLog(null)}>
                  Close
                </AppButton>
              </div>
            </AppCard>
          </div>
        </div>
      )}
    </div>
  );
}
