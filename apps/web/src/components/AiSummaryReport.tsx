'use client';

import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, Lightbulb, Pause, Play } from 'lucide-react';
import { CourseFacts, MissedChances, ScoreBreakdown, trainingAreas, VERDICT_TONES } from '@/components/CounselorReview';
import { StatusBadge, type BadgeTone } from '@/components/ui/StatusBadge';
import { useAudioPlayer } from '@/contexts/AudioPlayerContext';
import { cn } from '@/lib/utils';

const NONE = 'Not identified';
const has = (value: unknown) => Boolean(value) && value !== NONE;

export const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const RESULT_TONES: Record<string, BadgeTone> = {
  Enrolled: 'success',
  'Payment promised': 'success',
  'Follow-up agreed': 'accent',
  Undecided: 'warning',
  'Not interested': 'error',
};
const INTEREST: Record<string, { level: number; bar: string }> = {
  High: { level: 3, bar: 'bg-status-successText' },
  Medium: { level: 2, bar: 'bg-status-warningText' },
  Low: { level: 1, bar: 'bg-status-errorText' },
};
const CONCERN_TONES: Record<string, BadgeTone> = { Resolved: 'success', Partly: 'warning', Open: 'error' };

const DETAILS: { key: string; label: string }[] = [
  { key: 'callOverview', label: 'Call Overview' },
  { key: 'customerName', label: 'Customer Name' },
  { key: 'customerIntent', label: 'Customer Intent' },
  { key: 'mainDiscussionPoints', label: 'Main Discussion Points' },
  { key: 'customerQuestions', label: 'Customer Questions' },
  { key: 'customerObjections', label: 'Customer Objections / Concerns' },
  { key: 'agentResponse', label: 'Agent Response' },
  { key: 'customerInterestLevel', label: 'Customer Interest Level' },
  { key: 'customerInterestEvidence', label: 'Interest Evidence' },
  { key: 'callOutcome', label: 'Call Outcome' },
  { key: 'nextAction', label: 'Next Action / Follow-up Required' },
  { key: 'importantCommitments', label: 'Important Commitments' },
  { key: 'amountsMentioned', label: 'Amounts Mentioned' },
  { key: 'overallSummary', label: 'Overall Summary' },
];

/** Plays this call from a given second, loading it into the shared player first if needed. */
export function usePlayFrom(call: any) {
  const player = useAudioPlayer();
  const [pending, setPending] = useState<number | null>(null);
  const isActive = Boolean(call?._id) && player.currentCall?._id === call._id;

  useEffect(() => {
    if (pending === null || !isActive || player.isLoading) return;
    player.seek(pending);
    setPending(null);
  }, [pending, isActive, player]);

  return {
    isPlaying: isActive && player.isPlaying,
    position: isActive ? player.currentTime : null,
    toggle: () => player.playCall(call),
    playFrom: (seconds: number) => {
      if (isActive) {
        player.seek(seconds);
        player.resume();
      } else {
        player.playCall(call);
        setPending(seconds);
      }
    },
  };
}

const OWNER_LABELS: Record<string, string> = {
  Counselor: 'Counselor could have changed this',
  Customer: "Customer's own situation",
  Both: 'Counselor and customer both played a part',
};

/** Short plain-text version for pasting into WhatsApp, email or the CRM. */
export function summaryAsText(s: any, coaching: any, subtitle: string): string {
  const lines = [
    `Call insights: ${subtitle}`,
    has(s.headline) ? s.headline : s.callOverview,
    `Interest: ${s.customerInterestLevel}${s.callResult ? ` | Result: ${s.callResult}` : ''}`,
    s.lead && `What held the lead back: ${s.lead.reason}. ${s.lead.detail}`,
    ...(coaching?.misses || []).map((m: any, i: number) => `Improve ${i + 1}: ${m.title}. ${m.happened}${m.sayInstead ? ` Try: "${m.sayInstead}"` : ''}`),
    coaching && coaching.score !== null && `Counselor score: ${coaching.score}/100 (${coaching.verdict})`,
    has(s.nextAction)
      ? `Next step: ${s.nextAction}${has(s.nextActionOwner) ? ` (${s.nextActionOwner}${has(s.nextActionWhen) ? `, ${s.nextActionWhen}` : ''})` : ''}`
      : `Next step: none agreed on the call${has(s.suggestedNextStep) ? `. Suggested: ${s.suggestedNextStep}` : ''}`,
    'Created by AI. Please check the recording.',
  ];
  return lines.filter(Boolean).join('\n');
}

/** A line from the call that plays from that moment. */
export function Quote({ quote, time, onPlay }: { quote: string; time: number; onPlay: (seconds: number) => void }) {
  return (
    <button
      type="button"
      onClick={() => onPlay(time)}
      aria-label={`Play from ${formatTime(time)}`}
      className="mt-1 flex items-start gap-1.5 text-left text-xs text-ink-muted hover:text-accent cursor-pointer rounded-control focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      <Play className="w-3 h-3 mt-0.5 shrink-0" />
      <span>
        <span className="tabular-nums">{formatTime(time)}</span> &ldquo;{quote}&rdquo;
      </span>
    </button>
  );
}

/** Supporting detail, closed until it is needed. The note says what is inside, so it often need not be opened. */
export function Fold({ title, note, open, children }: { title: string; note?: React.ReactNode; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group border-b border-line last:border-b-0">
      <summary className="flex items-center gap-3 px-4 py-3 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden hover:bg-surface-muted focus:outline-none focus-visible:bg-surface-muted">
        <span className="text-sm font-semibold text-ink shrink-0">{title}</span>
        <span className="flex-1 text-right text-xs text-ink-muted">{note}</span>
        <ChevronDown className="w-4 h-4 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <h4 className="text-sm font-semibold text-ink">{title}</h4>
        {aside && <span className="text-xs text-ink-muted">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-control border border-line bg-surface-muted p-3 min-w-0">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="text-base font-semibold text-ink mt-0.5 leading-snug">{value}</p>
      {children}
    </div>
  );
}

interface SummaryReportProps {
  summary: any;
  coaching: any;
  trend: any;
  /** Shown when there is no counselor review. */
  coachingNote: string;
  call: any;
  durationSeconds: number;
}

export function SummaryReport({ summary: s, coaching, trend, coachingNote, call, durationSeconds }: SummaryReportProps) {
  const audio = usePlayFrom(call);
  const moments: any[] = s.keyMoments || [];
  const concerns: any[] = s.concerns || [];
  const resolved = concerns.filter((c) => c.status === 'Resolved').length;
  const interest = INTEREST[s.customerInterestLevel];
  const agreed = has(s.nextAction);
  const lead = s.lead;
  const areas = coaching ? trainingAreas(coaching) : [];
  const facts: any[] = coaching?.factChecks || [];
  const wrongFacts = facts.filter((f) => f.status === 'Wrong').length;
  const correctFacts = facts.filter((f) => f.status === 'Correct').length;
  const at = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / Math.max(durationSeconds, 1)) * 100))}%`;

  const details = (
    <dl className="space-y-3 text-sm">
      {DETAILS.filter(({ key }) => key in s).map(({ key, label }) => {
        const value = s[key];
        return (
          <div key={key}>
            <dt className="font-medium text-ink-muted text-xs">{label}</dt>
            <dd className="text-ink leading-relaxed mt-0.5">
              {Array.isArray(value) && value.length > 0 ? (
                <ul className="list-disc pl-4 space-y-0.5">
                  {value.map((item, i) => (
                    <li key={i}>{String(item)}</li>
                  ))}
                </ul>
              ) : (
                <span className={has(value) && !Array.isArray(value) ? '' : 'text-ink-subtle'}>
                  {has(value) && !Array.isArray(value) ? String(value) : NONE}
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );

  // Summaries made before the manager view existed only have the plain fields.
  if (s.version !== 2) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">This is an older summary. Regenerate it to see the manager view.</p>
        {details}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone={RESULT_TONES[s.callResult] || 'neutral'}>{s.callResult}</StatusBadge>
        <p className="text-lg font-semibold text-ink leading-snug mt-2">{has(s.headline) ? s.headline : s.callOverview}</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Tile label="Customer interest" value={interest ? s.customerInterestLevel : 'Not clear'}>
          <div className="flex gap-0.5 mt-2" aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <span key={n} className={cn('h-1.5 flex-1 rounded-full', interest && n <= interest.level ? interest.bar : 'bg-line')} />
            ))}
          </div>
        </Tile>
        <Tile label="Next step" value={agreed ? 'Agreed' : 'Not agreed'}>
          {agreed && has(s.nextActionWhen) && <p className="text-xs text-ink-muted mt-1">{s.nextActionWhen}</p>}
        </Tile>
        {lead ? (
          <Tile label="Held back by" value={lead.reason} />
        ) : (
          <Tile label="Concerns resolved" value={concerns.length ? `${resolved} of ${concerns.length}` : 'None raised'} />
        )}
        <Tile label="Counselor score" value={coaching && coaching.score !== null ? `${coaching.score} / 100` : 'Not scored'}>
          {coaching && coaching.score !== null && <p className="text-xs text-ink-muted mt-1">{coaching.verdict}</p>}
        </Tile>
      </div>

      {lead && (
        <Section title="What held this lead back">
          <div className="border border-line rounded-card p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-base font-semibold text-ink">{lead.reason}</p>
              {OWNER_LABELS[lead.owner] && <span className="text-xs text-ink-muted">{OWNER_LABELS[lead.owner]}</span>}
            </div>
            <p className="text-sm text-ink leading-relaxed mt-1">{lead.detail}</p>
            {lead.time !== null && <Quote quote={lead.quote} time={lead.time} onPlay={audio.playFrom} />}
          </div>
        </Section>
      )}

      {coaching ? (
        <MissedChances coaching={coaching} areas={areas} onPlay={audio.playFrom} />
      ) : (
        <Section title="Where the counselor can improve">
          <p className="text-sm text-ink-muted">{coachingNote}</p>
        </Section>
      )}

      <div className="rounded-card border border-accent-border bg-accent-soft p-4">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-accent">
          {agreed ? <ArrowRight className="w-3.5 h-3.5" /> : <Lightbulb className="w-3.5 h-3.5" />}
          {agreed ? 'What to do next: agreed on the call' : 'What to do next: AI suggestion, nothing was agreed on the call'}
        </p>
        <p className="text-sm font-medium text-ink mt-1 leading-relaxed">{agreed ? s.nextAction : s.suggestedNextStep}</p>
        {agreed && (has(s.nextActionOwner) || has(s.nextActionWhen)) && (
          <p className="text-xs text-ink-muted mt-1">
            {[has(s.nextActionOwner) && `Who: ${s.nextActionOwner}`, has(s.nextActionWhen) && `When: ${s.nextActionWhen}`].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>

      <div className="border border-line rounded-card overflow-hidden">
        {coaching && (
          <Fold
            title="Score breakdown"
            note={coaching.score === null ? 'Not scored' : <StatusBadge tone={VERDICT_TONES[coaching.verdict] || 'neutral'}>{`${coaching.score} / 100, ${coaching.verdict}`}</StatusBadge>}
          >
            <ScoreBreakdown coaching={coaching} trend={trend} onPlay={audio.playFrom} />
          </Fold>
        )}
        {facts.length > 0 && (
          <Fold
            title="Course information"
            open={wrongFacts > 0}
            note={wrongFacts ? <StatusBadge tone="error">{`${wrongFacts} looked wrong`}</StatusBadge> : [correctFacts && `${correctFacts} correct`, facts.length > correctFacts && `${facts.length - correctFacts} not confirmed`].filter(Boolean).join(', ')}
          >
            <CourseFacts coaching={coaching} onPlay={audio.playFrom} />
          </Fold>
        )}
        {concerns.length > 0 && (
          <Fold title="Customer concerns" note={`${resolved} of ${concerns.length} resolved`}>
          <ul className="divide-y divide-line border border-line rounded-card">
            {concerns.map((c, i) => (
              <li key={i} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{c.concern}</p>
                  {has(c.agentReply) && <p className="text-xs text-ink-muted mt-0.5">Counselor: {c.agentReply}</p>}
                  {typeof c.time === 'number' && <Quote quote={c.quote} time={c.time} onPlay={audio.playFrom} />}
                </div>
                <StatusBadge tone={CONCERN_TONES[c.status]}>{c.status}</StatusBadge>
              </li>
            ))}
          </ul>
          </Fold>
        )}
        {moments.length > 0 && (
          <Fold title="Listen to key moments" note={`${moments.length} ${moments.length === 1 ? 'moment' : 'moments'}`}>
          <div className="flex items-center gap-3 mb-3">
            <button
              type="button"
              onClick={audio.toggle}
              aria-label={audio.isPlaying ? 'Pause recording' : 'Play recording'}
              className="w-8 h-8 shrink-0 rounded-full bg-accent hover:bg-accent-hover text-white flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {audio.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
            </button>
            <div className="relative flex-1 h-8 mx-2.5">
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-line" />
              {audio.position !== null && (
                <div className="absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-accent" style={{ width: at(audio.position) }} />
              )}
              {moments.map((m, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => audio.playFrom(m.time)}
                  title={`${formatTime(m.time)} ${m.title}`}
                  aria-label={`Play from ${formatTime(m.time)}: ${m.title}`}
                  style={{ left: at(m.time) }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-ink text-surface text-[11px] font-semibold ring-2 ring-surface hover:bg-accent hover:z-10 focus:z-10 cursor-pointer focus:outline-none focus-visible:ring-accent"
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <span className="text-xs text-ink-muted tabular-nums shrink-0">{formatTime(audio.position ?? durationSeconds)}</span>
          </div>
          <ol className="divide-y divide-line border border-line rounded-card overflow-hidden">
            {moments.map((m, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => audio.playFrom(m.time)}
                  className="w-full text-left flex items-start gap-3 px-3 py-2.5 hover:bg-surface-muted cursor-pointer focus:outline-none focus-visible:bg-surface-muted"
                >
                  <span className="w-5 h-5 shrink-0 rounded-full bg-ink text-surface text-[11px] font-semibold flex items-center justify-center">{i + 1}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-ink">{m.title}</span>
                    <span className="block text-xs text-ink-muted mt-0.5">&ldquo;{m.quote}&rdquo;</span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-xs text-ink tabular-nums">{formatTime(m.time)}</span>
                    <span className="block text-xs text-ink-muted">{m.type === 'Missed' ? 'Missed chance' : m.type}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          </Fold>
        )}
        <Fold title="Full details">{details}</Fold>
      </div>
    </div>
  );
}
