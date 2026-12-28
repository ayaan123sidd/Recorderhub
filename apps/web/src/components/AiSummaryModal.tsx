'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Copy, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { formatTime, summaryAsText, SummaryReport, usePlayFrom } from '@/components/AiSummaryReport';
import { AppButton } from '@/components/ui/AppButton';
import { useAudioPlayer } from '@/contexts/AudioPlayerContext';
import { cn } from '@/lib/utils';

const POLL_MS = 3000;

const STAGE_LABELS: Record<string, string> = {
  DOWNLOADING: 'Reading the recording...',
  TRANSCRIBING: 'Transcribing the call...',
  SUMMARIZING: 'Writing the summary...',
  COACHING: 'Reviewing the counselor and checking facts...',
};

export function AiSummaryModal({ call, subtitle, onClose }: { call: any; subtitle: string; onClose: () => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState(false);
  const { playFrom } = usePlayFrom(call);
  const { isPlayerVisible } = useAudioPlayer();
  const [view, setView] = useState<'summary' | 'transcript'>('summary');
  const url = `/api/v1/calls/${encodeURIComponent(String(call._id))}/ai-summary`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not load the insights.');
      setData(body);
      setError('');
    } catch (err: any) {
      setError(err.message || 'Could not load the insights.');
    }
  }, [url]);

  useEffect(() => {
    load();
  }, [load]);

  const result = data?.result;
  const processing = result?.status === 'PROCESSING';

  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [processing, load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const generate = async () => {
    setStarting(true);
    setError('');
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consentConfirmed: consent, regenerate: Boolean(result?.summary) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not start the analysis.');
      setData((prev: any) => ({ ...prev, result: body.result }));
      setConsent(false);
    } catch (err: any) {
      setError(err.message || 'Could not start the analysis.');
    } finally {
      setStarting(false);
    }
  };

  const summary = result?.summary;
  const transcript = result?.transcript;
  const usage = result?.usage;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryAsText(summary, subtitle));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy the summary.');
    }
  };

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4',
        isPlayerVisible && 'pb-28', // keep the buttons clear of the audio player bar
      )}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Call Insights"
        className="bg-surface rounded-2xl max-w-3xl w-full max-h-full flex flex-col shadow-2xl border border-line text-left whitespace-normal"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-line">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-ink">Call Insights</h3>
            <p className="text-xs text-ink-muted mt-0.5">
              {subtitle}
              {transcript?.durationSeconds ? ` • ${formatTime(transcript.durationSeconds)}` : ''}
            </p>
            {summary && result.expiresAt && (
              <p className="text-xs text-ink-muted mt-0.5">
                Saved until {new Date(result.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {summary && (
              <AppButton size="sm" onClick={copy}>
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </AppButton>
            )}
            <AppButton size="sm" variant="ghost" onClick={onClose} aria-label="Close">
              <X className="w-4 h-4" />
            </AppButton>
          </div>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {!data && !error && (
            <p className="flex items-center justify-center py-8 text-sm text-ink-muted">
              <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Loading...
            </p>
          )}

          {(error || (result?.status === 'FAILED' && result.errorMessage)) && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-control bg-status-errorBg border border-status-errorBorder text-status-errorText text-sm">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {error || result.errorMessage}
                {!error && result.failedAt && ` Last tried ${new Date(result.failedAt).toLocaleString()}. You can try again below.`}
              </span>
            </div>
          )}

          {processing && (
            <div role="status" className="flex items-center gap-2 p-3 rounded-control bg-surface-muted border border-line text-ink-muted text-sm">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{STAGE_LABELS[result.stage] || 'Processing...'} Long calls can take a few minutes. You can close this window.</span>
            </div>
          )}

          {data && !summary && !processing && (
            <p className="py-6 text-center text-sm text-ink-muted">
              {data.canGenerate
                ? 'Get the result, next step, customer concerns, counselor performance and a fact check of this call.'
                : 'No insights have been created for this call yet.'}
            </p>
          )}

          {(summary || transcript) && (
            <>
              <div className="flex items-center gap-1.5">
                {(['summary', 'transcript'] as const).map((tab) => (
                  <AppButton key={tab} size="sm" variant={view === tab ? 'primary' : 'secondary'} aria-pressed={view === tab} onClick={() => setView(tab)}>
                    {tab === 'summary' ? 'Summary' : 'Transcript'}
                  </AppButton>
                ))}
              </div>

              {view === 'summary' &&
                (summary ? (
                  <SummaryReport
                    summary={summary}
                    coaching={result.coaching}
                    trend={data.trend}
                    coachingNote={
                      processing
                        ? 'The counselor review is being prepared.'
                        : result.coachingSkipped
                          ? 'This call is too short to review the counselor.'
                          : result.coachingError
                            ? `The counselor review could not be created. ${result.coachingError}`
                            : 'These insights were made with an older version. Regenerate them to add the counselor review.'
                    }
                    call={call}
                    durationSeconds={transcript?.durationSeconds || call.durationSeconds || 0}
                  />
                ) : (
                  <p className="text-sm text-ink-muted">The summary is not ready yet.</p>
                ))}

              {view === 'transcript' &&
                (transcript ? (
                  <div className="text-sm text-ink leading-relaxed">
                    {(transcript.segments || []).map((line: any, i: number) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => playFrom(line.start)}
                        title="Play from here"
                        className="w-full flex gap-3 text-left px-2 py-1 rounded-control hover:bg-surface-muted cursor-pointer focus:outline-none focus-visible:bg-surface-muted"
                      >
                        <span className="text-xs text-ink-muted tabular-nums w-10 shrink-0 pt-0.5">{formatTime(line.start)}</span>
                        <span>{line.text}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-ink-muted">The transcript is not ready yet.</p>
                ))}

              <p className="text-xs text-ink-muted border-t border-line pt-3">
                Created by AI and may contain mistakes. Check names and amounts in the recording before acting on them.
                {usage &&
                  ` ${Math.round(usage.totalMs / 1000)}s total, ${Math.round(usage.audioSeconds)}s of audio sent, ${
                    usage.promptTokens + usage.completionTokens
                  } tokens.`}
              </p>
            </>
          )}
        </div>

        {data?.canGenerate && !processing && (
          <div className="border-t border-line px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0 accent-teal-700" />
              <span className="text-xs text-ink-muted">
                I confirm we have consent to send this recording to an external AI service (Groq).
                {result?.reviewPending
                  ? ' The summary is kept; only the counselor review is made again.'
                  : summary
                    ? ' Regenerating uses AI tokens again; viewing does not.'
                    : ''}
              </span>
            </label>
            <AppButton variant="primary" size="sm" className="shrink-0" onClick={generate} disabled={!consent || starting}>
              {starting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : summary ? (
                <RefreshCw className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {result?.reviewPending ? 'Retry counselor review' : summary ? 'Regenerate' : 'Generate Insights'}
            </AppButton>
          </div>
        )}
      </div>
    </div>
  );
}
