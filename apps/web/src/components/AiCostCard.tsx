'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw, Sparkles } from 'lucide-react';
import { AppButton } from '@/components/ui/AppButton';
import { AppCard } from '@/components/ui/AppCard';
import { StatusBadge } from '@/components/ui/StatusBadge';

interface CostLine {
  model: string;
  kind: 'audio' | 'chat';
  requests: number;
  audioSeconds: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  priced: boolean;
}

export interface CostReport {
  enabled: boolean;
  /** What Groq charges now for the models in use. */
  prices: { model: string; price: { perHour: number } | { input: number; output: number } | null }[];
  pricesCheckedAt: string | null;
  pricesUpToDate: boolean;
  total: { costUsd: number; runs: number; requests: number; recordings: number };
  byModel: CostLine[];
  recordings: {
    callId: string;
    costUsd: number;
    runs: number;
    failedRuns: number;
    lastRunAt: string;
    lines: CostLine[];
    call: { counselor: string; customer: string; startTime: string | null; durationSeconds: number } | null;
  }[];
}

const RANGES = [
  { value: 'Today', label: 'Today' },
  { value: 'Yesterday', label: 'Yesterday' },
  { value: 'This month', label: 'Month' },
  { value: 'All time', label: 'All' },
];

/** One request costs a fraction of a cent, so small amounts need more decimals. */
export const formatUsd = (value: number) => {
  if (!value) return '$0.00';
  if (value < 0.00001) return '<$0.00001';
  return `$${value.toFixed(value < 0.01 ? 5 : value < 1 ? 4 : 2)}`;
};

const describePrice = (price: CostReport['prices'][number]['price']) => {
  if (!price) return 'no price found';
  return 'perHour' in price ? `$${price.perHour} per hour of audio` : `$${price.input} in, $${price.output} out per million tokens`;
};

const REFRESH_MS = 10_000;

const plural = (n: number, word: string) => `${n.toLocaleString('en-IN')} ${word}${n === 1 ? '' : 's'}`;

const formatDate = (value: string) =>
  new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

const formatLength = (seconds: number) => `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;

const usageOf = (line: CostLine) =>
  line.kind === 'audio'
    ? `${formatLength(line.audioSeconds)} of audio`
    : `${line.promptTokens.toLocaleString('en-IN')} tokens in, ${line.completionTokens.toLocaleString('en-IN')} out`;

export function AiCostReport({ report }: { report: CostReport }) {
  const { total, byModel, recordings } = report;
  const unpriced = byModel.filter((m) => !m.priced).map((m) => m.model);
  const stats: [string, string, string][] = [
    ['Total cost', formatUsd(total.costUsd), plural(total.runs, 'run')],
    ['Average per recording', formatUsd(total.recordings ? total.costUsd / total.recordings : 0), plural(total.recordings, 'recording')],
    ['Average per request', formatUsd(total.requests ? total.costUsd / total.requests : 0), `${plural(total.requests, 'request')} to Groq`],
  ];

  return (
    <div className="space-y-5 text-xs">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {stats.map(([label, value, detail]) => (
          <div key={label} className="bg-surface-muted p-4 rounded-control border border-line space-y-1">
            <p className="text-ink-muted">{label}</p>
            <p className="text-lg font-semibold text-ink tabular-nums">{value}</p>
            <p className="text-ink-muted">{detail}</p>
          </div>
        ))}
      </div>

      {unpriced.length > 0 && (
        <p className="p-3 rounded-control border bg-status-warningBg border-status-warningBorder text-status-warningText flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>No price is set for {unpriced.join(', ')}, so the real cost is higher than shown.</span>
        </p>
      )}

      {total.runs === 0 ? (
        <p className="text-ink-muted">No Groq use recorded in this period.</p>
      ) : (
        <>
          <div>
            <h3 className="font-medium text-ink mb-2">Cost per recording</h3>
            <div className="border border-line rounded-control overflow-auto max-h-96">
              <table className="w-full text-left">
                <thead className="bg-surface-muted text-ink-muted sticky top-0">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Recording</th>
                    <th className="px-3.5 py-2.5 font-medium">Requests to Groq</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {recordings.map((r) => (
                    <tr key={r.callId} className="align-top">
                      <td className="px-3.5 py-3">
                        <p className="text-ink font-medium">
                          {r.call ? [r.call.counselor, r.call.customer].filter(Boolean).join(' • ') || 'Unnamed call' : 'Call no longer available'}
                        </p>
                        {r.call?.startTime && (
                          <p className="text-ink-muted">
                            Call: {formatDate(r.call.startTime)}, {formatLength(r.call.durationSeconds)}
                          </p>
                        )}
                        <p className="text-ink-muted">
                          Summary: {formatDate(r.lastRunAt)}
                          {r.runs > 1 && ` • ${r.runs} runs`}
                          {r.failedRuns > 0 && ` • ${r.failedRuns} failed`}
                        </p>
                      </td>
                      <td className="px-3.5 py-3 space-y-1">
                        {r.lines.map((line) => (
                          <p key={`${line.kind}:${line.model}`} className="text-ink-muted">
                            <span className="text-ink">{line.model}</span>
                            {line.requests > 1 && ` × ${line.requests}`}: {usageOf(line)},{' '}
                            <span className="text-ink tabular-nums">{line.priced ? formatUsd(line.costUsd) : 'no price'}</span>
                          </p>
                        ))}
                      </td>
                      <td className="px-3.5 py-3 text-right font-semibold text-ink tabular-nums">{formatUsd(r.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {total.recordings > recordings.length && (
              <p className="text-ink-muted mt-1.5">
                Showing the latest {recordings.length} of {total.recordings.toLocaleString('en-IN')}. The totals include all of them.
              </p>
            )}
          </div>

          <div>
            <h3 className="font-medium text-ink mb-2">Cost by model</h3>
            <div className="divide-y divide-line border border-line rounded-control overflow-hidden">
              {byModel.map((m) => (
                <div key={`${m.kind}:${m.model}`} className="flex justify-between items-center gap-3 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-ink font-medium truncate">{m.model}</p>
                    <p className="text-ink-muted">
                      {usageOf(m)} • {plural(m.requests, 'request')}
                    </p>
                  </div>
                  <span className="font-semibold text-ink tabular-nums shrink-0">{m.priced ? formatUsd(m.costUsd) : 'No price'}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <div>
        <h3 className="font-medium text-ink mb-2">Groq&apos;s prices now</h3>
        <ul className="text-ink-muted space-y-1">
          {report.prices.map((p) => (
            <li key={p.model}>
              <span className="text-ink">{p.model}</span>: {describePrice(p.price)}
            </li>
          ))}
        </ul>
        <p className={`mt-1.5 ${report.pricesUpToDate ? 'text-ink-muted' : 'text-status-warningText'}`}>
          {report.pricesUpToDate && report.pricesCheckedAt
            ? `Read from Groq's website on ${formatDate(report.pricesCheckedAt)}. Checked again every hour.`
            : `Groq's website could not be read just now, so the last known prices are used${
                report.pricesCheckedAt ? ` (from ${formatDate(report.pricesCheckedAt)})` : ''
              }.`}
        </p>
      </div>

      <p className="text-ink-muted leading-relaxed">
        Worked out from the usage Groq reports for every request and Groq&apos;s price at that time, in US dollars before tax. Groq does not share
        the bill itself with other apps:{' '}
        <a href="https://console.groq.com/settings/billing" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
          open your Groq bill
        </a>
        .
      </p>
    </div>
  );
}

/** Settings section for Super Admin: what Call Insights costs. */
export function AiCostCard() {
  const [range, setRange] = useState('This month');
  const [report, setReport] = useState<CostReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const latest = useRef(0);

  const load = useCallback(async (background = false) => {
    const request = ++latest.current;
    if (!background) {
      setLoading(true);
      setError('');
    }
    let next: CostReport | null = null;
    let problem = '';
    try {
      const res = await fetch(`/api/v1/ai-summary/cost?range=${encodeURIComponent(range)}`, { cache: 'no-store' });
      const body = await res.json().catch(() => null);
      if (res.ok && body) next = body;
      else problem = body?.message || 'Could not load the AI cost.';
    } catch {
      problem = 'Network error. Please try again.';
    }
    if (request !== latest.current) return; // another period was chosen in the meantime
    // When the period was changed, old figures must not stay under the new one. A failed background update keeps them.
    if (next || !background) setReport(next);
    setError(problem);
    if (next) setUpdatedAt(new Date());
    setLoading(false);
  }, [range]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load(true);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <AppCard className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-accent" />
          <h2 className="text-base font-semibold text-ink">AI Summary Cost (Groq)</h2>
          {report && <StatusBadge tone={report.enabled ? 'success' : 'warning'}>{report.enabled ? 'Call Insights on' : 'Call Insights off'}</StatusBadge>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={range === r.value}
              onClick={() => setRange(r.value)}
              className={`px-3 py-1.5 rounded-control text-xs font-medium border transition-colors cursor-pointer ${
                range === r.value
                  ? 'bg-accent-soft text-accent border-accent-border'
                  : 'bg-surface text-ink-muted border-line hover:text-ink hover:bg-surface-muted'
              }`}
            >
              {r.label}
            </button>
          ))}
          {updatedAt && (
            <span className="text-[11px] text-ink-muted tabular-nums px-1">
              Live • {updatedAt.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}
            </span>
          )}
          <AppButton type="button" variant="secondary" size="sm" onClick={() => load()} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-accent' : 'text-ink-muted'}`} />
            <span>Refresh</span>
          </AppButton>
        </div>
      </div>
      {error && (
        <p className="p-3 rounded-control border text-xs bg-status-errorBg border-status-errorBorder text-status-errorText flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {report ? (
        <div className={loading ? 'opacity-50' : ''}>
          <AiCostReport report={report} />
        </div>
      ) : (
        !error && <p className="text-xs text-ink-muted">Loading cost...</p>
      )}
    </AppCard>
  );
}
