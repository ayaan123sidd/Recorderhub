'use client';

// Hierarchy-wise "Person" filter.
// The list comes from /api/v1/hierarchy/people, which already holds only the people this
// user may see (the server checks the choice again), so a counselor never sees anyone else.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, Users, User, X } from 'lucide-react';

export interface FilterPerson {
  _id: string;
  name: string;
  email: string;
  level: 'SUPER_ADMIN' | 'ADMIN' | 'HEAD_OF_SALES' | 'MANAGER' | 'COUNSELOR';
  depth: number;
}

const LEVEL_LABEL: Record<FilterPerson['level'], string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin',
  HEAD_OF_SALES: 'Head of Sales',
  MANAGER: 'Sales Manager',
  COUNSELOR: 'Counselor',
};

const LEVEL_STYLE: Record<FilterPerson['level'], string> = {
  SUPER_ADMIN: 'bg-rose-50 text-rose-700',
  ADMIN: 'bg-purple-50 text-purple-700',
  HEAD_OF_SALES: 'bg-teal-50 text-teal-700',
  MANAGER: 'bg-blue-50 text-blue-700',
  COUNSELOR: 'bg-slate-100 text-slate-600',
};

/** Hook: loads the people this user may filter by. */
export function useFilterablePeople() {
  const [people, setPeople] = useState<FilterPerson[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/hierarchy/people', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setPeople(Array.isArray(data.people) ? data.people : []);
        setIsSuperAdmin(data.level === 'SUPER_ADMIN');
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);
  return { people, loaded, isSuperAdmin };
}

/** The chosen person plus everyone listed under them (their team), in list order. */
export function getPersonWithTeam(people: FilterPerson[], personId: string, includeTeam: boolean): FilterPerson[] {
  const idx = people.findIndex((p) => p._id === personId);
  if (idx < 0) return [];
  const out = [people[idx]];
  if (!includeTeam) return out;
  for (let i = idx + 1; i < people.length && people[i].depth > people[idx].depth; i++) out.push(people[i]);
  return out;
}

interface PersonFilterProps {
  people: FilterPerson[];
  isSuperAdmin: boolean;
  personId: string;
  includeTeam: boolean;
  onPersonChange: (personId: string) => void;
  onIncludeTeamChange: (includeTeam: boolean) => void;
}

export function PersonFilter({ people, isSuperAdmin, personId, includeTeam, onPersonChange, onIncludeTeamChange }: PersonFilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    setTimeout(() => searchRef.current?.focus(), 0);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const allLabel = isSuperAdmin ? 'Everyone' : 'Everyone in my team';
  const selected = people.find((p) => p._id === personId) || null;
  const selectedIdx = selected ? people.indexOf(selected) : -1;
  const selectedHasTeam = selectedIdx >= 0 && people[selectedIdx + 1]?.depth > selected!.depth;

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () => (q ? people.filter((p) => p.name.toLowerCase().includes(q) || p.email.includes(q)) : people),
    [people, q]
  );

  const choose = (id: string) => {
    onPersonChange(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative" ref={boxRef}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 min-w-[220px] max-w-[320px] bg-white border border-slate-200 text-slate-800 text-sm font-medium rounded-lg px-4 py-2 pr-8 shadow-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer text-left"
          title="Choose whose calls to see"
        >
          {selected ? <User className="w-4 h-4 text-slate-400 shrink-0" /> : <Users className="w-4 h-4 text-slate-400 shrink-0" />}
          <span className="truncate">{selected ? selected.name : allLabel}</span>
          {selected && (
            <span className={`ml-auto shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${LEVEL_STYLE[selected.level]}`}>
              {LEVEL_LABEL[selected.level]}
            </span>
          )}
          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
        </button>

        {open && (
          <div className="absolute z-50 mt-1 w-[340px] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="p-2 border-b border-slate-100">
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setOpen(false);
                    if (e.key === 'Enter' && visible.length > 0) choose(visible[0]._id);
                  }}
                  placeholder="Search name or email…"
                  className="flex-1 bg-transparent text-sm focus:outline-none"
                />
                {query && (
                  <button type="button" onClick={() => setQuery('')} className="text-slate-400 hover:text-slate-600">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-[360px] overflow-y-auto py-1">
              {!q && (
                <button
                  type="button"
                  onClick={() => choose('')}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-slate-50 ${!personId ? 'bg-rose-50/60 font-semibold' : ''}`}
                >
                  <Users className="w-4 h-4 text-slate-400" />
                  {allLabel}
                </button>
              )}
              {visible.map((p) => (
                <button
                  key={p._id}
                  type="button"
                  onClick={() => choose(p._id)}
                  style={{ paddingLeft: q ? 12 : 12 + Math.min(p.depth, 6) * 16 }}
                  className={`w-full flex items-center gap-2 pr-3 py-2 text-sm text-left hover:bg-slate-50 ${p._id === personId ? 'bg-rose-50/60 font-semibold' : ''}`}
                >
                  {!q && p.depth > 0 && <span className="text-slate-300">↳</span>}
                  <span className="truncate">{p.name}</span>
                  <span className={`ml-auto shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${LEVEL_STYLE[p.level]}`}>
                    {LEVEL_LABEL[p.level]}
                  </span>
                </button>
              ))}
              {visible.length === 0 && <div className="px-3 py-4 text-sm text-slate-400 text-center">No one found</div>}
            </div>
          </div>
        )}
      </div>

      {selected && selectedHasTeam && (
        <div className="flex bg-slate-100 rounded-lg p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => onIncludeTeamChange(true)}
            className={`px-3 py-1.5 rounded-md transition-colors ${includeTeam ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-700'}`}
            title={`${selected.name} + everyone under them`}
          >
            With their team
          </button>
          <button
            type="button"
            onClick={() => onIncludeTeamChange(false)}
            className={`px-3 py-1.5 rounded-md transition-colors ${!includeTeam ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-700'}`}
            title={`Only ${selected.name}'s own calls`}
          >
            Only this person
          </button>
        </div>
      )}
    </div>
  );
}
