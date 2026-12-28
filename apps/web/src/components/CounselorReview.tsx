'use client';

import React from 'react';
import { AlertTriangle, Play } from 'lucide-react';
import { formatTime, Section } from '@/components/AiSummaryReport';
import { StatusBadge, type BadgeTone } from '@/components/ui/StatusBadge';
import { cn } from '@/lib/utils';

export const VERDICT_TONES: Record<string, BadgeTone> = {
  'On track': 'success',
  'Some coaching': 'warning',
  'Needs training': 'error',
};
const RATING_TONES: Record<string, BadgeTone> = { Strong: 'success', Okay: 'warning', 'Needs work': 'error' };
const SCORE_BARS: Record<string, string> = {
  'On track': 'bg-status-successText',
  'Some coaching': 'bg-status-warningText',
  'Needs training': 'bg-status-errorText',
};
const FACT_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  Wrong: { label: 'Looks wrong', tone: 'error' },
  Unclear: { label: 'Check recording', tone: 'warning' },
  'Not checked': { label: 'Promise', tone: 'warning' },
  Correct: { label: 'Correct', tone: 'success' },
  'Not confirmed': { label: 'Could not confirm', tone: 'neutral' },
};
const FACT_ORDER = Object.keys(FACT_LABELS);
const RISK_LABELS: Record<string, string> = { Guarantee: 'Promises a sure result', Pressure: 'Pressure on customer' };

function Quote({ quote, time, onPlay }: { quote: string; time: number; onPlay: (seconds: number) => void }) {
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

function Trend({ trend }: { trend: any }) {
  if (!trend) return null;
  if (trend.averageScore === undefined) {
    return (
      <p className="text-xs text-ink-muted">
        One call is not enough to judge a counselor&apos;s training. The overall picture appears after {trend.needed} scored calls
        ({trend.calls} so far).
      </p>
    );
  }
  return (
    <div className="rounded-control bg-surface-muted border border-line px-3 py-2.5 text-sm">
      <p className="text-ink">
        <span className="font-medium">Across {trend.calls} saved calls:</span> average {trend.averageScore}/100, {trend.verdict.toLowerCase()}
      </p>
      <p className="text-xs text-ink-muted mt-0.5">
        {trend.trainingNeeds.length
          ? `Repeated training need: ${trend.trainingNeeds.map((t: any) => `${t.label} (weak in ${t.weakCalls} of ${t.judgedCalls})`).join(', ')}`
          : 'No skill is repeatedly weak.'}
      </p>
    </div>
  );
}

export function CounselorReview({ coaching: c, trend, onPlay }: { coaching: any; trend: any; onPlay: (seconds: number) => void }) {
  const checks = [...c.factChecks].sort((a: any, b: any) => FACT_ORDER.indexOf(a.status) - FACT_ORDER.indexOf(b.status));
  const wrong = checks.filter((f) => f.status === 'Wrong').length;

  return (
    <>
      <Section title="Counselor performance" aside="AI opinion, for coaching only">
        <div className="border border-line rounded-card">
          <div className="p-4 space-y-3 border-b border-line">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="text-2xl font-semibold text-ink leading-none">
                {c.score ?? '–'}
                <span className="text-sm font-normal text-ink-muted"> / 100</span>
              </p>
              <StatusBadge tone={VERDICT_TONES[c.verdict] || 'neutral'}>{c.verdict}</StatusBadge>
              {c.score !== null && c.judgedPoints < 100 && (
                <span className="text-xs text-ink-muted">Based on {c.judgedPoints} of 100 rubric points</span>
              )}
            </div>
            {c.score !== null && (
              <div className="h-1.5 rounded-full bg-line overflow-hidden" aria-hidden="true">
                <div className={cn('h-full rounded-full', SCORE_BARS[c.verdict])} style={{ width: `${c.score}%` }} />
              </div>
            )}
            <p className="text-sm text-ink leading-relaxed">
              {!c.isCounsellingCall
                ? 'This was not a counselling conversation, so it was not scored.'
                : c.transcriptClear
                  ? c.verdictReason
                  : 'The recording was not clear enough for the AI to score the counselor fairly. Please listen to it yourself.'}
            </p>
            <Trend trend={trend} />
          </div>

          {c.isCounsellingCall && c.transcriptClear && (
            <ul className="divide-y divide-line">
              {c.skills.map((s: any) => (
                <li key={s.key} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-ink">
                      {s.label} <span className="text-xs font-normal text-ink-muted whitespace-nowrap">{s.points} points</span>
                    </p>
                    <StatusBadge tone={RATING_TONES[s.rating] || 'neutral'}>{s.rating === 'Not clear' ? 'Not scored' : s.rating}</StatusBadge>
                  </div>
                  {s.reason && <p className="text-xs text-ink-muted mt-0.5">{s.reason}</p>}
                  {s.time !== null && s.rating !== 'Not clear' && <Quote quote={s.quote} time={s.time} onPlay={onPlay} />}
                  {s.tip && (
                    <p className="text-xs text-ink mt-1">
                      <span className="font-semibold">Next time:</span> {s.tip}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      {c.betterLines.length > 0 && (
        <Section title="Better ways to say it">
          <ul className="divide-y divide-line border border-line rounded-card">
            {c.betterLines.map((b: any, i: number) => (
              <li key={i} className="px-4 py-3">
                <p className="text-xs font-semibold text-ink-muted">Counselor said</p>
                <Quote quote={b.quote} time={b.time} onPlay={onPlay} />
                <p className="text-xs font-semibold text-accent mt-2">Try saying</p>
                <p className="text-sm text-ink mt-0.5">{b.better}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {c.isCounsellingCall && (
        <Section
          title="Was the course information correct?"
          aside="Country, qualification, exam. Fees are not checked."
        >
          {wrong > 0 && (
            <p className="mb-2 flex items-start gap-1.5 text-xs text-status-errorText">
              <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" />
              Listen to the moment and open the source before acting on this. The AI can be mistaken.
            </p>
          )}
          {checks.length ? (
            <ul className="divide-y divide-line border border-line rounded-card">
              {checks.map((f: any, i) => (
                <li key={i} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-ink">{f.claim}</p>
                    <StatusBadge tone={FACT_LABELS[f.status].tone}>{FACT_LABELS[f.status].label}</StatusBadge>
                  </div>
                  <Quote quote={f.quote} time={f.time} onPlay={onPlay} />
                  {f.note && (
                    <p className="text-xs text-ink mt-1">
                      {f.note}{' '}
                      {f.source && (
                        <a href={f.source} target="_blank" rel="noopener noreferrer" className="text-accent font-medium hover:underline">
                          Source: {new URL(f.source).hostname.replace(/^www\./, '')}
                        </a>
                      )}
                    </p>
                  )}
                  {RISK_LABELS[f.risk] && <p className="text-xs font-medium text-status-warningText mt-1">{RISK_LABELS[f.risk]}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">The counselor said nothing about a country, qualification or exam that could be checked.</p>
          )}
          {c.unprovenClaims > 0 && (
            <p className="mt-2 text-xs text-ink-muted">
              {c.unprovenClaims} more {c.unprovenClaims === 1 ? 'statement was' : 'statements were'} left out because the AI could not show the exact words.
            </p>
          )}
        </Section>
      )}
    </>
  );
}
