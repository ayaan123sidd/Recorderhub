'use client';

import React from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { Quote, Section } from '@/components/AiSummaryReport';
import { StatusBadge, type BadgeTone } from '@/components/ui/StatusBadge';
import { cn } from '@/lib/utils';

export const VERDICT_TONES: Record<string, BadgeTone> = {
  'On track': 'success',
  'Some coaching': 'warning',
  'Needs training': 'error',
};
const RATING_TONES: Record<string, BadgeTone> = { Strong: 'success', Okay: 'warning', 'Needs work': 'error' };
const FACT_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  Wrong: { label: 'Looks wrong', tone: 'error' },
  Unclear: { label: 'Check recording', tone: 'warning' },
  'Not checked': { label: 'Promise', tone: 'warning' },
  Correct: { label: 'Correct', tone: 'success' },
  'Not confirmed': { label: 'Could not confirm', tone: 'neutral' },
};
const FACT_ORDER = Object.keys(FACT_LABELS);
const RISK_LABELS: Record<string, string> = { Guarantee: 'Promises a sure result', Pressure: 'Pressure on customer' };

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

/** The areas this counselor should be trained on, judging by this call. */
export function trainingAreas(c: any): string[] {
  return c.isCounsellingCall && c.transcriptClear ? c.skills.filter((s: any) => s.rating === 'Needs work').map((s: any) => s.label) : [];
}

const notJudged = (c: any): string =>
  !c.isCounsellingCall
    ? 'This call was not about choosing a course (for example paperwork or support), so the counselor was not reviewed.'
    : !c.transcriptClear
      ? 'The recording was not clear enough for the AI to judge the counselor fairly. Please listen to it yourself.'
      : '';

export function MissedChances({ coaching: c, areas, onPlay }: { coaching: any; areas: string[]; onPlay: (seconds: number) => void }) {
  // Reports made before missed chances existed have rated skills and better lines instead
  const items: any[] = c.misses || [
    ...c.skills
      .filter((s: any) => s.rating === 'Needs work' && s.key !== 'accuracy')
      .map((s: any) => ({ title: s.label, happened: s.reason, quote: s.quote, time: s.time, sayInstead: '', tip: s.tip })),
    ...(c.betterLines || []).map((b: any) => ({ title: 'Could be said better', happened: '', quote: b.quote, time: b.time, sayInstead: b.better })),
  ];
  const blocked = notJudged(c);

  return (
    <Section title="Where the counselor can improve" aside={blocked ? undefined : 'AI opinion, for coaching only'}>
      {blocked ? (
        <p className="text-sm text-ink-muted">{blocked}</p>
      ) : (
        <div className="border border-line rounded-card">
          {items.length > 0 ? (
            <ol className="divide-y divide-line">
              {items.map((m, i) => (
                <li key={i} className="flex gap-3 p-4">
                  <span className="w-5 h-5 shrink-0 rounded-full bg-ink text-surface text-[11px] font-semibold flex items-center justify-center">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{m.title}</p>
                    {m.happened && <p className="text-sm text-ink leading-relaxed mt-0.5">{m.happened}</p>}
                    {typeof m.time === 'number' && <Quote quote={m.quote} time={m.time} onPlay={onPlay} />}
                    {m.sayInstead && (
                      <div className="mt-2 rounded-control bg-accent-soft border border-accent-border px-3 py-2">
                        <p className="text-xs font-semibold text-accent">Better way to say it</p>
                        <p className="text-sm text-ink mt-0.5">{m.sayInstead}</p>
                      </div>
                    )}
                    {m.tip && <p className="text-xs text-ink mt-1">{m.tip}</p>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="p-4 text-sm text-ink-muted">The AI found no clear missed chance on this call.</p>
          )}
          {(areas.length > 0 || c.didWell) && (
            <dl className="border-t border-line px-4 py-3 space-y-2 text-sm">
              {areas.length > 0 && (
                <div>
                  <dt className="text-xs text-ink-muted">Train on</dt>
                  <dd className="font-medium text-ink">{areas.join(', ')}</dd>
                </div>
              )}
              {c.didWell && (
                <div>
                  <dt className="text-xs text-ink-muted">Did well</dt>
                  <dd className="text-ink">{c.didWell}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
      )}
    </Section>
  );
}

const CHECK_STYLES: Record<string, string> = { Yes: 'text-status-successText', No: 'text-status-errorText' };

export function ScoreBreakdown({ coaching: c, trend, onPlay }: { coaching: any; trend: any; onPlay: (seconds: number) => void }) {
  const blocked = notJudged(c);
  if (blocked) return <p className="text-sm text-ink-muted">{blocked}</p>;
  return (
    <div className="space-y-3">
      {c.judgedPoints < 100 && (
        <p className="text-xs text-ink-muted">
          {c.score === null ? 'Too little could be judged for a score: ' : 'Based on '}
          {c.judgedPoints} of 100 points. The rest did not come up on this call.
        </p>
      )}
      <ul className="divide-y divide-line border border-line rounded-card">
        {c.skills.map((s: any) => (
          <li key={s.key} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-medium text-ink">
                {s.label} <span className="text-xs font-normal text-ink-muted whitespace-nowrap">{s.points} points</span>
              </p>
              <StatusBadge tone={RATING_TONES[s.rating] || 'neutral'}>{s.rating === 'Not clear' ? 'Not scored' : s.rating}</StatusBadge>
            </div>
            {s.checks?.some((x: any) => x.result !== 'N/A') && (
              <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {s.checks
                  .filter((x: any) => x.result !== 'N/A')
                  .map((x: any) => (
                    <li key={x.label} className="flex items-center gap-1 text-xs text-ink">
                      {x.result === 'Yes' ? <Check className={cn('w-3.5 h-3.5', CHECK_STYLES.Yes)} aria-hidden="true" /> : <X className={cn('w-3.5 h-3.5', CHECK_STYLES.No)} aria-hidden="true" />}
                      <span className="sr-only">{x.result}:</span>
                      {x.label}
                    </li>
                  ))}
              </ul>
            )}
            {s.reason && <p className="text-xs text-ink-muted mt-1">{s.reason}</p>}
            {s.tip && <p className="text-xs text-ink mt-1">{s.tip}</p>}
            {s.time !== null && s.rating !== 'Not clear' && <Quote quote={s.quote} time={s.time} onPlay={onPlay} />}
          </li>
        ))}
      </ul>
      <Trend trend={trend} />
    </div>
  );
}

export function CourseFacts({ coaching: c, onPlay }: { coaching: any; onPlay: (seconds: number) => void }) {
  const checks = [...c.factChecks].sort((a: any, b: any) => FACT_ORDER.indexOf(a.status) - FACT_ORDER.indexOf(b.status));
  const wrong = checks.some((f) => f.status === 'Wrong');
  return (
    <>
      <p className="mb-2 flex items-start gap-1.5 text-xs text-ink-muted">
        {wrong && <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0 text-status-errorText" />}
        {wrong
          ? 'Listen to the moment and open the source before acting on this. The AI can be mistaken.'
          : 'Covers country, qualification and exam. Fees are not checked.'}
      </p>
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
      {c.unprovenClaims > 0 && (
        <p className="mt-2 text-xs text-ink-muted">
          {c.unprovenClaims} more {c.unprovenClaims === 1 ? 'statement was' : 'statements were'} left out because the AI could not show the exact words.
        </p>
      )}
    </>
  );
}
