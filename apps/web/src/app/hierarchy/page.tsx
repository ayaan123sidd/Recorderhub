'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Network, Shield, Search, Save, ChevronRight, ChevronDown, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Navigation, useUserRole } from '@/components/Navigation';
import { UserProfileMenu } from '@/components/UserProfileMenu';
import { PageHeader } from '@/components/ui/PageHeader';
import { AppCard } from '@/components/ui/AppCard';
import { AppButton } from '@/components/ui/AppButton';
import { AppInput } from '@/components/ui/AppInput';
import { StatusBadge, type BadgeTone } from '@/components/ui/StatusBadge';

type Level = 'ADMIN' | 'HEAD_OF_SALES' | 'MANAGER' | 'COUNSELOR';

interface HierarchyUser {
  _id: string;
  name: string;
  email: string;
  level: Level;
  reportsTo: string[]; // a person can report to more than one manager
  isActive: boolean;
}

// Super Admin is L1; it cannot be assigned here
const LEVELS: { value: Level; label: string; short: string; tone: BadgeTone; rank: number; hint: string }[] = [
  { value: 'ADMIN', label: 'Admin', short: 'L2', tone: 'accent', rank: 1, hint: 'Sees own branch, view only' },
  { value: 'HEAD_OF_SALES', label: 'Head of Sales', short: 'L3', tone: 'accent', rank: 2, hint: 'Sees own branch, view only' },
  { value: 'MANAGER', label: 'Sales Manager', short: 'L4', tone: 'success', rank: 3, hint: 'Sees own branch, view only' },
  { value: 'COUNSELOR', label: 'Counselor', short: 'L5', tone: 'neutral', rank: 4, hint: 'Sees own calls' },
];
const levelInfo = (l: Level) => LEVELS.find((x) => x.value === l) || LEVELS[LEVELS.length - 1];
const byLevelThenName = (a: HierarchyUser, b: HierarchyUser) =>
  levelInfo(a.level).rank - levelInfo(b.level).rank || a.name.localeCompare(b.name);
const sameIds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

/** Tick-box dropdown for choosing one or more managers. */
function ManagerPicker({
  options,
  value,
  onChange,
  disabled,
  placeholder,
  nameOf,
}: {
  options: HierarchyUser[];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  placeholder: string;
  nameOf: (id: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  const shown = options.filter((o) => !q.trim() || o.name.toLowerCase().includes(q.trim().toLowerCase()));
  const label = value.length === 0 ? placeholder : value.map(nameOf).join(', ');

  return (
    <div className="relative w-full min-w-[160px]" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="h-9 w-full flex items-center justify-between gap-2 bg-surface border border-line rounded-control px-2 text-sm text-ink cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        title={label}
      >
        <span className={`truncate ${value.length === 0 ? 'text-ink-subtle' : ''}`}>
          {value.length > 1 ? `${value.length} managers: ${label}` : label}
        </span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-ink-subtle" />
      </button>

      {open && !disabled && (
        <div className="absolute z-30 mt-1 w-full min-w-[240px] bg-surface border border-line rounded-control shadow-lg p-2 space-y-2">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search managers"
            className="w-full h-8 bg-canvas border border-line rounded-control px-2 text-xs text-ink outline-none"
          />
          <div className="max-h-60 overflow-y-auto">
            {shown.length === 0 ? (
              <div className="px-2 py-3 text-xs text-ink-muted">No eligible managers (a manager must be at a higher level).</div>
            ) : (
              shown.map((m) => (
                <label key={m._id} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-muted cursor-pointer text-sm">
                  <input type="checkbox" checked={value.includes(m._id)} onChange={() => toggle(m._id)} />
                  <span className="truncate text-ink">{m.name}</span>
                  <span className="ml-auto text-[11px] text-ink-subtle whitespace-nowrap">{levelInfo(m.level).label}</span>
                </label>
              ))
            )}
          </div>
          <div className="flex items-center justify-between border-t border-line pt-2">
            <button type="button" className="text-xs text-ink-muted hover:text-ink underline" onClick={() => onChange([])}>
              Clear all
            </button>
            <button type="button" className="text-xs font-semibold text-accent" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Type-to-search box for choosing one person (used for the manager in Build Team). */
function PersonSearchSelect({
  users,
  value,
  onChange,
  placeholder,
}: {
  users: HierarchyUser[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const selected = users.find((u) => u._id === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const term = q.trim().toLowerCase();
  const matches = [...users]
    .sort(byLevelThenName)
    .filter((u) => !term || u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term));

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
    setQ('');
  };

  return (
    <div className="relative" ref={ref}>
      <div className="flex items-center h-10 w-full bg-surface border border-line rounded-control px-3 gap-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
        <Search className="w-4 h-4 text-ink-subtle shrink-0" />
        <input
          value={open ? q : selected ? selected.name : ''}
          placeholder={selected ? selected.name : placeholder}
          onFocus={() => {
            setOpen(true);
            setQ('');
            setActive(0);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, matches.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && matches[active]) {
              e.preventDefault();
              pick(matches[active]._id);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          className="bg-transparent text-ink placeholder:text-ink-subtle outline-none text-sm w-full h-full"
        />
        {selected && !open && <StatusBadge tone={levelInfo(selected.level).tone}>{levelInfo(selected.level).short}</StatusBadge>}
      </div>
      {open && (
        <div className="absolute z-30 mt-1 w-full bg-surface border border-line rounded-control shadow-lg max-h-72 overflow-y-auto py-1">
          {matches.length === 0 ? (
            <div className="px-3 py-3 text-xs text-ink-muted">No one matches "{q}".</div>
          ) : (
            matches.map((u, i) => (
              <button
                key={u._id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(u._id)}
                onMouseEnter={() => setActive(i)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left ${i === active ? 'bg-surface-muted' : ''} ${u._id === value ? 'font-semibold' : ''}`}
              >
                <StatusBadge tone={levelInfo(u.level).tone}>{levelInfo(u.level).short}</StatusBadge>
                <span className="text-sm text-ink truncate">{u.name}</span>
                <span className="ml-auto text-[11px] text-ink-subtle truncate">{u.email}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** Build Team: pick one manager, tick the people under them, save. */
function TeamBuilder({
  users,
  byId,
  nameOf,
  onSaved,
}: {
  users: HierarchyUser[];
  byId: Map<string, HierarchyUser>;
  nameOf: (id: string) => string;
  onSaved: () => Promise<void>;
}) {
  const [managerId, setManagerId] = useState('');
  const [managerLevel, setManagerLevel] = useState<Level>('MANAGER');
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [keepOther, setKeepOther] = useState(false);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const manager = managerId ? byId.get(managerId) : undefined;

  // When a manager is chosen (or data reloads), start from their current team
  useEffect(() => {
    if (!managerId) {
      setTicked(new Set());
      return;
    }
    setTicked(new Set(users.filter((u) => u.reportsTo.includes(managerId)).map((u) => u._id)));
  }, [managerId, users]);

  const chooseManager = (id: string) => {
    setManagerId(id);
    setMsg(null);
    setQ('');
    const m = byId.get(id);
    const level = m && m.level !== 'COUNSELOR' ? m.level : 'MANAGER';
    setManagerLevel(level);
    // Several Admins usually share the same managers, so for Admins "Add" is the default; otherwise "Move"
    setKeepOther(level === 'ADMIN');
  };

  // People above the manager can't be put in their team
  const ancestors = useMemo(() => {
    const out = new Set<string>();
    const stack = manager ? [...manager.reportsTo] : [];
    while (stack.length) {
      const id = stack.pop()!;
      if (out.has(id) || !byId.has(id)) continue;
      out.add(id);
      stack.push(...(byId.get(id)?.reportsTo || []));
    }
    return out;
  }, [manager, byId]);

  const eligible = useMemo(
    () => users
      .filter((u) => u._id !== managerId && !ancestors.has(u._id) && u.level !== 'ADMIN')
      .filter((u) => levelInfo(u.level).rank > levelInfo(managerLevel).rank)
      .sort(byLevelThenName),
    [users, managerId, ancestors, managerLevel],
  );
  const shown = eligible.filter((u) => !q.trim() || u.name.toLowerCase().includes(q.trim().toLowerCase()) || u.email.toLowerCase().includes(q.trim().toLowerCase()));
  // Only people who can be in this team count (e.g. after lowering the manager's level)
  const tickedEligible = eligible.filter((u) => ticked.has(u._id));

  const toggle = (id: string) => {
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setMsg(null);
  };

  const save = async () => {
    if (!managerId) return;
    try {
      setSaving(true);
      setMsg(null);
      const res = await fetch('/api/v1/hierarchy/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ managerId, managerLevel, memberIds: tickedEligible.map((u) => u._id), keepOtherManagers: keepOther }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Could not save the team.');
      await onSaved();
      setMsg({ ok: true, text: data.message || 'Team saved.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message || 'Could not save the team.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-muted">
        Choose a manager, tick the people who work under them, and click Save Team. Do it once for each manager.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-ink-muted mb-1.5">1. Manager (search by name)</label>
          <PersonSearchSelect users={users} value={managerId} onChange={chooseManager} placeholder="Type a name to search…" />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-muted mb-1.5">2. Their level</label>
          <select
            value={managerLevel}
            disabled={!managerId}
            onChange={(e) => {
              setManagerLevel(e.target.value as Level);
              setKeepOther(e.target.value === 'ADMIN');
              setMsg(null);
            }}
            className="h-10 w-full bg-surface border border-line rounded-control px-2 text-sm text-ink cursor-pointer disabled:opacity-60"
          >
            {LEVELS.filter((l) => l.value !== 'COUNSELOR').map((l) => (
              <option key={l.value} value={l.value}>{l.short} · {l.label}</option>
            ))}
          </select>
        </div>
      </div>

      {manager && (
        <>
          <div>
            <label className="block text-xs font-medium text-ink-muted mb-1.5">How should the ticked people be placed?</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {([
                [true, 'Add to ' + manager.name, 'They stay under their current managers too (multiple managers).'],
                [false, 'Move to ' + manager.name, 'They leave their current managers and report only to ' + manager.name + '.'],
              ] as const).map(([value, title, hint]) => (
                <label
                  key={String(value)}
                  className={`flex items-start gap-2 p-3 rounded-control border cursor-pointer ${keepOther === value ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-muted'}`}
                >
                  <input type="radio" className="mt-0.5" name="team-mode" checked={keepOther === value} onChange={() => setKeepOther(value)} />
                  <span>
                    <span className="block text-sm font-semibold text-ink">{title}</span>
                    <span className="block text-xs text-ink-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label className="block text-xs font-medium text-ink-muted">
              3. People under {manager.name} ({tickedEligible.length} ticked)
            </label>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                className="text-accent font-semibold"
                onClick={() => setTicked((prev) => new Set([...Array.from(prev), ...shown.map((u) => u._id)]))}
              >
                Tick all shown
              </button>
              <button
                type="button"
                className="text-ink-muted underline"
                onClick={() => setTicked((prev) => {
                  const next = new Set(prev);
                  shown.forEach((u) => next.delete(u._id));
                  return next;
                })}
              >
                Untick all shown
              </button>
            </div>
          </div>

          <AppInput
            icon={<Search className="w-4 h-4" />}
            placeholder="Search people by name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />

          <div className="max-h-[420px] overflow-y-auto border border-line rounded-control divide-y divide-line/60">
            {shown.length === 0 ? (
              <div className="p-4 text-sm text-ink-muted">
                {eligible.length === 0 ? `Nobody is below the ${levelInfo(managerLevel).label} level yet.` : 'No one matches the search.'}
              </div>
            ) : (
              shown.map((u) => {
                const others = u.reportsTo.filter((id) => id !== managerId && byId.has(id));
                const info = levelInfo(u.level);
                return (
                  <label key={u._id} className={`flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-surface-muted ${ticked.has(u._id) ? 'bg-accent-soft/40' : ''}`}>
                    <input type="checkbox" checked={ticked.has(u._id)} onChange={() => toggle(u._id)} />
                    <StatusBadge tone={info.tone}>{info.short}</StatusBadge>
                    <span className="min-w-0">
                      <span className="block text-sm text-ink font-medium truncate">{u.name}</span>
                      <span className="block text-[11px] text-ink-subtle truncate">
                        {!ticked.has(u._id)
                          ? (others.length > 0 ? `Now under: ${others.map(nameOf).join(', ')}` : 'Not under anyone')
                          : keepOther
                            ? `Will be under: ${[...others.map(nameOf), manager.name].join(', ')}`
                            : others.length > 0
                              ? `Moves from ${others.map(nameOf).join(', ')} to ${manager.name}`
                              : `Will be under: ${manager.name}`}
                      </span>
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            {msg ? (
              <div className={`text-sm flex items-center gap-1.5 ${msg.ok ? 'text-status-successText' : 'text-status-errorText'}`}>
                {msg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                {msg.text}
              </div>
            ) : <span />}
            <AppButton variant="primary" size="md" disabled={saving} onClick={save}>
              <Save className="w-4 h-4 mr-1.5" />
              {saving ? 'Saving…' : 'Save Team'}
            </AppButton>
          </div>
        </>
      )}
    </div>
  );
}

export default function HierarchyPage() {
  const { isSuperAdmin, mounted } = useUserRole();
  const [users, setUsers] = useState<HierarchyUser[]>([]);
  const [superAdmins, setSuperAdmins] = useState<{ _id: string; name: string; email: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { level: Level; reportsTo: string[] }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [rowMessage, setRowMessage] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [search, setSearch] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [tab, setTab] = useState<'team' | 'advanced'>('team');
  // Bulk assign: tick several users and set Level / Reports To for all of them at once
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkLevel, setBulkLevel] = useState<'' | Level>(''); // '' = keep each user's level
  const [bulkReportsTo, setBulkReportsTo] = useState<string[] | null>(null); // null = keep as is
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkResult, setBulkResult] = useState<{ ok: number; failed: number } | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await fetch('/api/v1/hierarchy', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Could not load users.');
      setUsers((data.users || []).map((u: any) => ({ ...u, reportsTo: Array.isArray(u.reportsTo) ? u.reportsTo : [] })));
      setSuperAdmins(data.superAdmins || []);
      setDrafts({});
    } catch (err: any) {
      setLoadError(err.message || 'Could not load users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mounted && isSuperAdmin) load();
  }, [mounted, isSuperAdmin]);

  const byId = useMemo(() => new Map(users.map((u) => [u._id, u])), [users]);
  const nameOf = (id: string) => byId.get(id)?.name || 'Unknown';
  const validManagers = (u: HierarchyUser) => u.reportsTo.filter((id) => byId.has(id));

  const childrenOf = useMemo(() => {
    const map = new Map<string, HierarchyUser[]>();
    users.forEach((u) => {
      u.reportsTo.forEach((mid) => {
        if (!byId.has(mid)) return;
        const list = map.get(mid) || [];
        list.push(u);
        map.set(mid, list);
      });
    });
    map.forEach((list) => list.sort(byLevelThenName));
    return map;
  }, [users, byId]);

  // Everyone below a user (so nobody picks someone under them as their manager)
  const descendantsOf = (id: string) => {
    const out = new Set<string>();
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      (childrenOf.get(cur) || []).forEach((c) => {
        if (!out.has(c._id)) {
          out.add(c._id);
          stack.push(c._id);
        }
      });
    }
    return out;
  };

  const roots = useMemo(
    () => users.filter((u) => u.reportsTo.every((id) => !byId.has(id)) && u.level !== 'COUNSELOR').sort(byLevelThenName),
    [users, byId],
  );
  const unassigned = useMemo(
    () => users.filter((u) => u.level !== 'ADMIN' && u.reportsTo.every((id) => !byId.has(id))),
    [users, byId],
  );
  const unassignedCounselors = unassigned.filter((u) => u.level === 'COUNSELOR');

  const countByLevel = (l: Level) => users.filter((u) => u.level === l).length;

  const draftOf = (u: HierarchyUser) => drafts[u._id] || { level: u.level, reportsTo: validManagers(u) };
  const isDirty = (u: HierarchyUser) => {
    const d = drafts[u._id];
    return Boolean(d && (d.level !== u.level || !sameIds(d.reportsTo, validManagers(u))));
  };

  const setDraft = (u: HierarchyUser, patch: Partial<{ level: Level; reportsTo: string[] }>) => {
    setDrafts((prev) => {
      const next = { ...draftOf(u), ...patch };
      if (next.level === 'ADMIN') next.reportsTo = [];
      // Drop managers that are no longer above the (new) level
      next.reportsTo = next.reportsTo.filter((id) => {
        const m = byId.get(id);
        return m && levelInfo(m.level).rank < levelInfo(next.level).rank;
      });
      return { ...prev, [u._id]: next };
    });
    setRowMessage((prev) => {
      const { [u._id]: _removed, ...rest } = prev;
      return rest;
    });
  };

  const save = async (u: HierarchyUser) => {
    const d = draftOf(u);
    try {
      setSavingId(u._id);
      const res = await fetch('/api/v1/hierarchy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u._id, level: d.level, reportsTo: d.reportsTo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Could not save.');
      setUsers((prev) => prev.map((x) => (x._id === u._id ? { ...x, level: data.level, reportsTo: data.reportsTo || [] } : x)));
      setDrafts((prev) => {
        const { [u._id]: _removed, ...rest } = prev;
        return rest;
      });
      setRowMessage((prev) => ({ ...prev, [u._id]: { ok: true, text: 'Saved' } }));
    } catch (err: any) {
      setRowMessage((prev) => ({ ...prev, [u._id]: { ok: false, text: err.message || 'Could not save.' } }));
    } finally {
      setSavingId(null);
    }
  };

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setBulkResult(null);
  };

  // Managers valid for every selected user: higher level than all of them, and not one of them or below them
  const bulkManagerOptions = useMemo(() => {
    if (selected.size === 0) return [];
    const picked = users.filter((u) => selected.has(u._id));
    const topRank = bulkLevel ? levelInfo(bulkLevel).rank : Math.min(...picked.map((u) => levelInfo(u.level).rank));
    const blocked = new Set<string>(selected);
    picked.forEach((u) => descendantsOf(u._id).forEach((id) => blocked.add(id)));
    return users.filter((m) => !blocked.has(m._id) && levelInfo(m.level).rank < topRank).sort(byLevelThenName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, users, bulkLevel, childrenOf]);

  const canApplyBulk = selected.size > 0 && (bulkLevel !== '' || bulkReportsTo !== null) && !bulkRunning;

  const applyBulk = async () => {
    if (!canApplyBulk) return;
    setBulkRunning(true);
    setBulkResult(null);
    let ok = 0;
    let failed = 0;
    const messages: Record<string, { ok: boolean; text: string }> = {};
    // Higher levels first, so a new Sales Manager exists before counselors are placed under them
    const ids = users.filter((u) => selected.has(u._id)).sort(byLevelThenName).map((u) => u._id);
    for (const id of ids) {
      const body: any = { userId: id };
      if (bulkLevel) body.level = bulkLevel;
      if (bulkReportsTo !== null) body.reportsTo = bulkReportsTo;
      try {
        const res = await fetch('/api/v1/hierarchy', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.message || 'Could not save.');
        ok++;
        messages[id] = { ok: true, text: 'Saved' };
      } catch (err: any) {
        failed++;
        messages[id] = { ok: false, text: err.message || 'Could not save.' };
      }
    }
    await load();
    setRowMessage((prev) => ({ ...prev, ...messages }));
    setBulkResult({ ok, failed });
    // Keep the failed ones ticked so they can be fixed and retried
    setSelected(new Set(ids.filter((id) => !messages[id]?.ok)));
    setBulkRunning(false);
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const unassignedIds = new Set(unassigned.map((u) => u._id));
    return users
      .filter((u) => !onlyUnassigned || unassignedIds.has(u._id))
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
      .sort(byLevelThenName);
  }, [users, search, onlyUnassigned, unassigned]);

  // A person with several managers appears under each of them
  // Open/close teams in the Org Tree. Each place a person appears has its own key (path),
  // so someone with two managers can be opened under one and stay closed under the other.
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const toggleOpen = (key: string) =>
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const expandAll = () => {
    const keys = new Set<string>();
    const walk = (u: HierarchyUser, parentKey: string, path: Set<string>) => {
      if (path.has(u._id)) return;
      const key = `${parentKey}/${u._id}`;
      const kids = childrenOf.get(u._id) || [];
      if (kids.length > 0) keys.add(key);
      const nextPath = new Set(path).add(u._id);
      kids.forEach((k) => walk(k, key, nextPath));
    };
    roots.forEach((r) => walk(r, 'root', new Set()));
    setOpenKeys(keys);
  };

  // A person with several managers appears under each of them
  const renderNode = (u: HierarchyUser, depth: number, path: Set<string>, parentKey: string): React.ReactNode => {
    if (path.has(u._id)) return null;
    const key = `${parentKey}/${u._id}`;
    const nextPath = new Set(path).add(u._id);
    const info = levelInfo(u.level);
    const kids = childrenOf.get(u._id) || [];
    const managers = validManagers(u);
    const isOpen = openKeys.has(key);
    return (
      <div key={key}>
        <div className="flex items-start gap-2 py-1.5" style={{ paddingLeft: depth * 20 }}>
          {kids.length > 0 ? (
            <button
              type="button"
              onClick={() => toggleOpen(key)}
              className="w-5 h-5 -ml-1 mt-0.5 flex items-center justify-center rounded hover:bg-surface-muted text-ink-muted shrink-0"
              aria-label={isOpen ? `Close ${u.name}'s team` : `Open ${u.name}'s team`}
              aria-expanded={isOpen}
            >
              {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          ) : (
            <span className="w-5 h-5 -ml-1 shrink-0" />
          )}
          <StatusBadge tone={info.tone} className="mt-0.5 shrink-0">{info.short}</StatusBadge>
          {/* Full name on the first line (wraps if long); details on a small second line */}
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => kids.length > 0 && toggleOpen(key)}
              title={u.email}
              className={`block text-sm text-ink font-medium text-left break-words ${kids.length > 0 ? 'cursor-pointer hover:underline' : 'cursor-default'}`}
            >
              {u.name}
            </button>
            <div className="text-[11px] text-ink-subtle leading-tight">
              {info.label}
              {kids.length > 0 && ` · ${kids.length} ${kids.length === 1 ? 'person' : 'people'}`}
              {managers.length > 1 && (
                <span title={`Reports to ${managers.map(nameOf).join(', ')}`}> · {managers.length} managers</span>
              )}
            </div>
          </div>
        </div>
        {isOpen && kids.map((k) => renderNode(k, depth + 1, nextPath, key))}
      </div>
    );
  };

  if (mounted && !isSuperAdmin) {
    return (
      <div className="flex min-h-screen bg-canvas text-ink font-sans">
        <Navigation />
        <main className="flex-1 p-4 sm:p-8 pt-20 md:pt-8 flex items-center justify-center">
          <AppCard className="p-8 sm:p-10 text-center space-y-5 max-w-md mx-auto">
            <div className="w-12 h-12 rounded-control bg-status-errorBg text-status-errorText border border-status-errorBorder flex items-center justify-center mx-auto">
              <Shield className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold text-ink">Super Admin Access Only</h2>
              <p className="text-xs text-ink-muted leading-relaxed">Only the Super Admin can change the reporting hierarchy.</p>
            </div>
            <Link href="/calls">
              <AppButton variant="primary" size="md">Return to Call Logs</AppButton>
            </Link>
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
          title="Reporting Hierarchy"
          subtitle="Set each person's level and who they report to (one or more managers). Everyone sees their own calls plus the calls of everyone below them."
          actions={<UserProfileMenu />}
        />

        {/* Level summary */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <AppCard className="p-4 space-y-1">
            <div className="flex items-center gap-2">
              <StatusBadge tone="error">L1</StatusBadge>
              <span className="text-sm font-semibold text-ink">Super Admin</span>
            </div>
            <div className="text-2xl font-semibold text-ink">{superAdmins.length}</div>
            <div className="text-xs text-ink-muted">Sees and edits everything</div>
          </AppCard>
          {LEVELS.map((l) => (
            <AppCard key={l.value} className="p-4 space-y-1">
              <div className="flex items-center gap-2">
                <StatusBadge tone={l.tone}>{l.short}</StatusBadge>
                <span className="text-sm font-semibold text-ink">{l.label}</span>
              </div>
              <div className="text-2xl font-semibold text-ink">{countByLevel(l.value)}</div>
              <div className="text-xs text-ink-muted">{l.hint}</div>
            </AppCard>
          ))}
        </div>

        {loadError && (
          <AppCard className="p-4 flex items-center gap-2 text-sm text-status-errorText">
            <AlertCircle className="w-4 h-4" /> {loadError}
          </AppCard>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-7 gap-6">
          {/* Org tree */}
          <AppCard className="xl:col-span-2 space-y-3 min-w-0">
            <div className="flex items-center gap-2 border-b border-line pb-3">
              <Network className="w-4 h-4 text-accent" />
              <h2 className="text-base font-semibold text-ink">Org Tree</h2>
              <div className="ml-auto flex items-center gap-3 text-xs">
                <button type="button" className="text-accent font-semibold" onClick={expandAll}>Expand all</button>
                <button type="button" className="text-ink-muted underline" onClick={() => setOpenKeys(new Set())}>Collapse all</button>
              </div>
            </div>
            {loading ? (
              <p className="text-sm text-ink-muted">Loading…</p>
            ) : (
              <div>
                {/* Super Admin: always the top of the tree, not assignable */}
                {superAdmins.map((sa) => (
                  <div key={sa._id} className="flex items-center gap-2 py-1.5" title={sa.email}>
                    <StatusBadge tone="error">SA</StatusBadge>
                    <span className="min-w-0">
                      <span className="block text-sm text-ink font-semibold break-words">{sa.name}</span>
                      <span className="block text-[11px] text-ink-subtle leading-tight">Super Admin · full control</span>
                    </span>
                  </div>
                ))}
                {roots.length === 0 ? (
                  <p className="text-sm text-ink-muted pl-5">No hierarchy yet. Assign levels and managers on the right.</p>
                ) : (
                  roots.map((r) => renderNode(r, superAdmins.length > 0 ? 1 : 0, new Set(), 'root'))
                )}
              </div>
            )}
            {unassignedCounselors.length > 0 && (
              <div className="border-t border-line pt-3">
                <div className="text-xs font-semibold text-status-warningText mb-1">
                  Not assigned to anyone ({unassignedCounselors.length})
                </div>
                <div className="text-xs text-ink-muted leading-relaxed">{unassignedCounselors.map((u) => u.name).join(', ')}</div>
              </div>
            )}
          </AppCard>

          {/* Assignment table */}
          <AppCard className="xl:col-span-5 space-y-4 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-3">
              <div className="inline-flex items-center gap-1 bg-surface-muted rounded-control p-1">
                {([['team', 'Build Team'], ['advanced', 'Advanced (table)']] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`px-3 h-8 rounded-control text-sm font-medium transition-colors ${tab === key ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === 'advanced' && (
                <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                  <input type="checkbox" checked={onlyUnassigned} onChange={(e) => setOnlyUnassigned(e.target.checked)} />
                  Only show unassigned ({unassigned.length})
                </label>
              )}
            </div>

            {tab === 'team' ? (
              <TeamBuilder users={users} byId={byId} nameOf={nameOf} onSaved={load} />
            ) : (
            <>
            <AppInput
              icon={<Search className="w-4 h-4" />}
              placeholder="Search by name or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            {(selected.size > 0 || bulkResult) && (
              <div className="rounded-control border border-accent-border bg-accent-soft p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">{selected.size} selected</span>
                  {selected.size > 0 && (
                    <button type="button" className="text-xs text-ink-muted hover:text-ink underline" onClick={() => setSelected(new Set())}>
                      Clear selection
                    </button>
                  )}
                </div>
                {selected.size > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr_auto] gap-2 items-center">
                    <select
                      value={bulkLevel}
                      onChange={(e) => setBulkLevel(e.target.value as '' | Level)}
                      className="h-9 bg-surface border border-line rounded-control px-2 text-sm text-ink cursor-pointer"
                    >
                      <option value="">Level: keep as is</option>
                      {LEVELS.map((l) => (
                        <option key={l.value} value={l.value}>Level: {l.short} · {l.label}</option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2">
                      <ManagerPicker
                        options={bulkManagerOptions}
                        value={bulkReportsTo || []}
                        onChange={(ids) => setBulkReportsTo(ids)}
                        disabled={bulkLevel === 'ADMIN'}
                        placeholder={bulkReportsTo === null ? 'Reports To: keep as is' : 'Reports To: nobody'}
                        nameOf={nameOf}
                      />
                      {bulkReportsTo !== null && (
                        <button type="button" className="text-xs text-ink-muted hover:text-ink underline whitespace-nowrap" onClick={() => setBulkReportsTo(null)}>
                          Keep as is
                        </button>
                      )}
                    </div>
                    <AppButton variant="primary" size="sm" disabled={!canApplyBulk} onClick={applyBulk}>
                      <Save className="w-3.5 h-3.5 mr-1" />
                      {bulkRunning ? 'Applying…' : `Apply to ${selected.size}`}
                    </AppButton>
                  </div>
                )}
                {bulkResult && (
                  <div className={`text-xs flex items-center gap-1 ${bulkResult.failed ? 'text-status-errorText' : 'text-status-successText'}`}>
                    {bulkResult.failed ? <AlertCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                    {bulkResult.ok} updated{bulkResult.failed ? `, ${bulkResult.failed} failed (still ticked, see the reason on each row)` : ''}
                  </div>
                )}
              </div>
            )}

            {/* Visible overflow on wide screens so the Reports To dropdown is not clipped */}
            <div className="overflow-x-auto lg:overflow-visible">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-ink-muted border-b border-line">
                    <th className="py-2 pr-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all shown"
                        checked={filteredUsers.length > 0 && filteredUsers.every((u) => selected.has(u._id))}
                        onChange={(e) => {
                          setSelected((prev) => {
                            const next = new Set(prev);
                            filteredUsers.forEach((u) => (e.target.checked ? next.add(u._id) : next.delete(u._id)));
                            return next;
                          });
                          setBulkResult(null);
                        }}
                      />
                    </th>
                    <th className="py-2 pr-3 font-semibold">User</th>
                    <th className="py-2 pr-3 font-semibold">Level</th>
                    <th className="py-2 pr-3 font-semibold">Reports To</th>
                    <th className="py-2 font-semibold text-right"> </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => {
                    const d = draftOf(u);
                    const myRank = levelInfo(d.level).rank;
                    const blocked = descendantsOf(u._id);
                    const managerOptions = users
                      .filter((m) => m._id !== u._id && !blocked.has(m._id) && levelInfo(m.level).rank < myRank)
                      .sort(byLevelThenName);
                    const msg = rowMessage[u._id];
                    return (
                      <tr key={u._id} className={`border-b border-line/60 align-top ${selected.has(u._id) ? 'bg-accent-soft/40' : ''}`}>
                        <td className="py-3 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Select ${u.name}`}
                            checked={selected.has(u._id)}
                            onChange={() => toggleSelected(u._id)}
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-ink">{u.name}</div>
                          <div className="text-xs text-ink-subtle">{u.email}{!u.isActive && ' · inactive'}</div>
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            value={d.level}
                            onChange={(e) => setDraft(u, { level: e.target.value as Level })}
                            className="h-9 bg-surface border border-line rounded-control px-2 text-sm text-ink cursor-pointer"
                          >
                            {LEVELS.map((l) => (
                              <option key={l.value} value={l.value}>{l.short} · {l.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 pr-3">
                          <ManagerPicker
                            options={managerOptions}
                            value={d.reportsTo}
                            onChange={(ids) => setDraft(u, { reportsTo: ids })}
                            disabled={d.level === 'ADMIN'}
                            placeholder={d.level === 'ADMIN' ? 'Top level' : 'Nobody (unassigned)'}
                            nameOf={nameOf}
                          />
                          {msg && (
                            <div className={`mt-1 text-xs flex items-center gap-1 ${msg.ok ? 'text-status-successText' : 'text-status-errorText'}`}>
                              {msg.ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                              {msg.text}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          <AppButton
                            variant={isDirty(u) ? 'primary' : 'secondary'}
                            size="sm"
                            disabled={!isDirty(u) || savingId === u._id}
                            onClick={() => save(u)}
                          >
                            <Save className="w-3.5 h-3.5 mr-1" />
                            {savingId === u._id ? 'Saving…' : 'Save'}
                          </AppButton>
                        </td>
                      </tr>
                    );
                  })}
                  {!loading && filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-sm text-ink-muted">No users match.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            </>
            )}
          </AppCard>
        </div>
      </main>
    </div>
  );
}
