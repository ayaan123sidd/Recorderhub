'use client';

import React, { useState, useEffect, Suspense, useMemo, useRef } from 'react';
import { Navigation, useUserRole } from '@/components/Navigation';
import { UserProfileMenu } from '@/components/UserProfileMenu';
import { getCallDirection, normalizeCallContactFields } from '@/lib/call-contact';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Search,
  ChevronDown,
  User,
  Download,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  PlayCircle,
  MessageSquare,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  ArrowUpRight,
  ArrowDownLeft,
  PhoneOutgoing,
  PhoneIncoming,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Calendar,
  X,
  AlertTriangle,
  AlertCircle,
  Mic,
  Clock,
  PhoneCall,
  Flame,
  Volume2,
  Star,
  Bookmark,
  Check,
  Play,
  Pause,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  PhoneMissed
} from 'lucide-react';
import { useAudioPlayer } from '@/contexts/AudioPlayerContext';
import { CALL_DATE_RANGE_OPTIONS, formatCallTime, formatDateRangeSpan } from '@/lib/date-range';

const audioDurationCache = new Map<string, number>();

function getCallAudioDuration(call: any): number | null {
  if (typeof call.recordingDuration === 'number' && call.recordingDuration > 0) return call.recordingDuration;
  if (typeof call.audioDuration === 'number' && call.audioDuration > 0) return call.audioDuration;
  const audioSrc = call.audioUrl || (call.s3Key ? `/api/v1/recordings/stream?key=${encodeURIComponent(call.s3Key)}` : null);
  if (audioSrc && audioDurationCache.has(audioSrc)) {
    return audioDurationCache.get(audioSrc)!;
  }
  return null;
}

function isCallDurationMismatch(call: any): boolean {
  const isAns = (call.status || 'ANSWERED').toUpperCase() === 'ANSWERED';
  const callDur = isAns ? Number(call.durationSeconds || 0) : 0;
  // Unanswered / 0s calls do not have talk time and should never be marked as duration mismatches
  if (!isAns || callDur <= 0) return false;

  // Ignore calls where recording does NOT exist (only compare calls that actually have recordings)
  const hasRecording = (call.audioUrl || call.s3Key || call.recordingStatus === 'COMPLETED' || call.recordingStatus === 'PENDING_UPLOAD') && call.recordingStatus !== 'NONE';
  if (!hasRecording) return false;

  const recDur = getCallAudioDuration(call);

  if (recDur !== null && recDur > 0) {
    // 1. Severe stub/partial file: Call is >= 30s but recording is < 15s -> Mismatch
    if (callDur >= 30 && recDur < 15) return true;

    const diff = Math.abs(callDur - recDur);

    // 2. For short calls (< 30s), a difference >= 10s is a mismatch
    if (callDur < 30) {
      return diff >= 10;
    }

    // 3. For longer calls (>= 30s):
    // Standard VBR MP3 header estimations by browsers can vary by 5-10% (e.g. 8m 46s vs 9m 13s is a 95% match).
    // A true recording mismatch occurs when audio covers < 80% of call talk time AND difference >= 30s.
    const coverageRatio = recDur / callDur;
    if (coverageRatio < 0.80 && diff >= 30) {
      return true;
    }
  }
  return false;
}

function AudioCell({ call, idx, canListen = true }: { call: any; idx: number; canListen?: boolean }) {
  const { currentCall, isPlaying, playCall, duration: activePlayerDuration } = useAudioPlayer();

  const isAnswered = (call.status || 'ANSWERED').toUpperCase() === 'ANSWERED';
  const isPendingUpload = call.recordingStatus === 'PENDING_UPLOAD';
  const isFailedRec = call.recordingStatus === 'FAILED';
  const isCompletedRec = call.recordingStatus === 'COMPLETED' || (Boolean(call.audioUrl) && !isPendingUpload && !isFailedRec && call.recordingStatus !== 'NONE');

  if (!canListen) {
    return (
      <span className="inline-flex items-center space-x-1 text-slate-400 font-medium text-[11px] bg-slate-100 px-2 py-0.5 rounded border border-slate-200" title="Access Restricted: You can only listen to call recordings of counselors in your team.">
        <span>🔒</span>
        <span>Restricted</span>
      </span>
    );
  }

  if (isFailedRec && !call.audioUrl) {
    return (
      <span
        className="inline-flex items-center space-x-1 text-rose-600 font-medium text-[11px] bg-rose-50 px-2 py-0.5 rounded border border-rose-200"
        title={call.diagnosticReason || 'Audio recording capture or upload failed'}
      >
        <AlertCircle className="w-3 h-3" />
        <span>Failed</span>
      </span>
    );
  }

  if (isPendingUpload) {
    const isRecent = call.startTime ? (Date.now() - new Date(call.startTime).getTime()) < 15 * 60 * 1000 : false;
    if (isRecent) {
      return (
        <span className="inline-flex items-center space-x-1 text-amber-600 font-medium text-[11px] bg-amber-50 px-2 py-0.5 rounded border border-amber-200" title="Audio recording is syncing to storage...">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping inline-block mr-0.5" />
          <span>Syncing...</span>
        </span>
      );
    }
    return <span className="text-slate-400 font-medium text-[11px]">No Recording</span>;
  }

  const isBrandNewCall = isAnswered && Number(call.durationSeconds || 0) > 0 && call.recordingStatus === 'NONE' &&
    call.startTime && (Date.now() - new Date(call.startTime).getTime()) < 45 * 1000;
  if (isBrandNewCall) {
    return (
      <span className="inline-flex items-center space-x-1 text-sky-600 font-medium text-[11px] bg-sky-50 px-2 py-0.5 rounded border border-sky-200" title="Waiting for device to upload audio recording...">
        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse inline-block" />
        <span>Checking...</span>
      </span>
    );
  }

  if ((!isAnswered && !isCompletedRec) || call.recordingStatus === 'NONE' || !isCompletedRec) {
    return <span className="text-slate-400 font-medium text-[11px]">No Recording</span>;
  }

  const audioSrc = call.audioUrl || (call.s3Key ? `/api/v1/recordings/stream?key=${encodeURIComponent(call.s3Key)}` : null);

  if (!audioSrc) {
    return <span className="text-slate-400 font-medium text-[11px]">No Recording</span>;
  }

  const isThisCallActive = Boolean(currentCall && (
    (currentCall._id && currentCall._id === call._id) ||
    (currentCall.id && currentCall.id === call.id) ||
    (currentCall.idempotencyKey && currentCall.idempotencyKey === call.idempotencyKey) ||
    (currentCall.audioUrl && currentCall.audioUrl === call.audioUrl)
  ));

  const isThisCallPlaying = isThisCallActive && isPlaying;

  // Track actual audio file duration from active player or call record
  const [actualDuration, setActualDuration] = useState<number | null>(() => {
    if (typeof call.recordingDuration === 'number' && Number.isFinite(call.recordingDuration) && call.recordingDuration > 0) return call.recordingDuration;
    if (typeof call.audioDuration === 'number' && Number.isFinite(call.audioDuration) && call.audioDuration > 0) return call.audioDuration;
    if (audioSrc && audioDurationCache.has(audioSrc)) {
      const cached = audioDurationCache.get(audioSrc)!;
      if (Number.isFinite(cached) && cached > 0) return cached;
    }
    const dur = Number(call.durationSeconds);
    return Number.isFinite(dur) && dur > 0 ? dur : null;
  });

  // When active player is playing this call and reports duration, update cache and state
  useEffect(() => {
    if (isThisCallActive && Number.isFinite(activePlayerDuration) && activePlayerDuration > 0 && audioSrc) {
      const rounded = Math.round(activePlayerDuration);
      if (Number.isFinite(rounded) && rounded > 0) {
        audioDurationCache.set(audioSrc, rounded);
        setActualDuration(rounded);
      }
    }
  }, [isThisCallActive, activePlayerDuration, audioSrc]);

  const normalizedAudioContact = normalizeCallContactFields(
    call.phoneNumber || call.phoneNumberMasked || call.phone,
    call.leadName || call.name,
    call.crmLeadName
  );
  const safePhoneForFile = (normalizedAudioContact.phoneNumber.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Unknown');
  const contactName = (normalizedAudioContact.leadName || 'Unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
  const callTime = formatCallTime(call.startTime);
  const fileTimestamp = callTime ? callTime.replace(/[^a-zA-Z0-9]+/g, '-') : 'Unknown-Time';
  const isWaWeb = (call.channel || '').toUpperCase() === 'WHATSAPP_WEB' || (call.idempotencyKey || '').includes('WA_WEB');
  const s3ExtMatch = (call.s3Key || '').match(/\.(webm|mp3|wav|m4a|3gp)$/i);
  const fileExt = s3ExtMatch ? s3ExtMatch[1].toLowerCase() : (isWaWeb ? 'webm' : 'm4a');
  const downloadFileName = `Recording_${contactName}_${safePhoneForFile}_${fileTimestamp}.${fileExt}`;

  const timeDisplayStr = callTime || 'Unavailable';

  const fallbackDur = (Number.isFinite(call.recordingDuration) && call.recordingDuration > 0) ? call.recordingDuration
    : (Number.isFinite(call.audioDuration) && call.audioDuration > 0) ? call.audioDuration
    : (Number.isFinite(call.durationSeconds) && call.durationSeconds > 0) ? call.durationSeconds : 0;

  const playerDur = (isThisCallActive && Number.isFinite(activePlayerDuration) && activePlayerDuration > 0) ? activePlayerDuration : null;
  const durationSec = actualDuration ?? playerDur ?? fallbackDur;

  const formatAudioDuration = (sec: number) => {
    if (!Number.isFinite(sec) || sec <= 0) {
      sec = fallbackDur;
    }
    const totalSec = Math.round(sec || 0);
    if (!Number.isFinite(totalSec) || totalSec <= 0) return 'Play';
    const mins = Math.floor(totalSec / 60);
    const remainingSecs = totalSec % 60;

    if (!Number.isFinite(mins) || !Number.isFinite(remainingSecs)) return 'Play';

    if (mins === 0) {
      return `${remainingSecs}s`;
    }
    if (remainingSecs === 0) {
      return `${mins}m`;
    }
    return `${mins}m ${remainingSecs}s`;
  };

  const durationLabel = formatAudioDuration(durationSec);

  return (
    <div className="flex flex-col items-center justify-center py-0.5 space-y-1">
      <div className="flex items-center justify-center space-x-1.5">
        <button
          type="button"
          onClick={() => playCall(call)}
          title={isThisCallPlaying ? 'Pause recording (Space)' : 'Play recording (Hotkeys: Space, J/L to skip)'}
          className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all shadow-2xs ${
            isThisCallPlaying
              ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-rose-500/20 ring-2 ring-rose-400/40'
              : isThisCallActive
                ? 'bg-rose-50 text-rose-600 border border-rose-300 hover:bg-rose-100'
                : 'bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700 border border-slate-200'
          }`}
        >
          {isThisCallPlaying ? (
            <>
              <Pause className="w-3.5 h-3.5 text-white fill-current" />
              <div className="flex items-end space-x-0.5 h-3">
                <span className="w-0.5 bg-white rounded-full animate-[bounce_0.6s_infinite] h-3" />
                <span className="w-0.5 bg-white rounded-full animate-[bounce_0.8s_infinite] h-2" />
                <span className="w-0.5 bg-white rounded-full animate-[bounce_0.5s_infinite] h-2.5" />
              </div>
              <span className="text-[11px] font-mono">Playing</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 text-rose-600 fill-current" />
              <span className="text-[11px] font-mono">{durationLabel}</span>
            </>
          )}
        </button>

        <a
          href={audioSrc}
          download={downloadFileName}
          title={`Download audio file: ${downloadFileName}`}
          target="_blank"
          rel="noopener noreferrer"
          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 border border-slate-200 transition-colors shadow-2xs"
        >
          <Download className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="flex items-center space-x-1.5 text-[10px] text-slate-500 font-mono">
        <Clock className="w-2.5 h-2.5 text-slate-400" />
        <span>Rec: {timeDisplayStr}</span>
      </div>
    </div>
  );
}

function SalestrailCallsInner() {
  const { role, email: userEmail, isSuperAdmin, isAdmin, isManager, isTeamLead: rawIsTeamLead, isCounselor: rawIsCounselor } = useUserRole();
  const canVerifyCrm = isSuperAdmin || isAdmin || isManager;
  const showCounselorNumber = canVerifyCrm;
  const { currentCall, isPlayerVisible } = useAudioPlayer();
  const searchParams = useSearchParams();
  const isRecordingsOnly = searchParams.get('filter') === 'recordings';

  const [callsList, setCallsList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [callsToast, setCallsToast] = useState<{ message: string; type?: 'success' | 'error' } | null>(null);

  // Filters from Salestrail UI screenshot
  const [dateRange, setDateRange] = useState('All time');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [repCategory, setRepCategory] = useState('Teams');
  const [subFilter, setSubFilter] = useState('All Teams');
  const [searchQuery, setSearchQuery] = useState('');
  const [anomalyFilter, setAnomalyFilter] = useState<'all' | 'short_calls' | 'recordings' | 'sim' | 'whatsapp' | 'unanswered' | 'long_calls' | 'mismatch' | 'bookmarked' | 'verified_leads' | 'non_crm'>('all');
  const [audioCacheVer, setAudioCacheVer] = useState(0);
  const [isVerifyingWeek, setIsVerifyingWeek] = useState(false);

  // Super Admin: Add & Edit Call Modals State
  const [isAddCallModalOpen, setIsAddCallModalOpen] = useState(false);
  const [isEditCallModalOpen, setIsEditCallModalOpen] = useState(false);
  const [callBeingEdited, setCallBeingEdited] = useState<any | null>(null);
  const [callFormAgent, setCallFormAgent] = useState('');
  const [callFormLead, setCallFormLead] = useState('');
  const [callFormPhone, setCallFormPhone] = useState('');
  const [callFormChannel, setCallFormChannel] = useState<'CELLULAR' | 'WHATSAPP' | 'WHATSAPP_WEB'>('CELLULAR');
  const [callFormDirection, setCallFormDirection] = useState<'OUTGOING' | 'INCOMING' | ''>('OUTGOING');
  const [callFormStatus, setCallFormStatus] = useState<'ANSWERED' | 'UNANSWERED' | 'MISSED' | 'REJECTED'>('ANSWERED');
  const [callFormDurationMin, setCallFormDurationMin] = useState('0');
  const [callFormDurationSec, setCallFormDurationSec] = useState('0');
  const [callFormStartTime, setCallFormStartTime] = useState('');
  const [callFormDisposition, setCallFormDisposition] = useState('');
  const [callFormNotes, setCallFormNotes] = useState('');
  const [callFormTeam, setCallFormTeam] = useState('');
  const [savingCallAction, setSavingCallAction] = useState(false);

  const getLocalDateTimeString = (d = new Date()) => {
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openAddCallModal = () => {
    const defaultAgent = counselorsList[0]?.firstName
      ? `${counselorsList[0].firstName} ${counselorsList[0].lastName || ''}`.trim()
      : 'Counselor Agent';
    setCallFormAgent(defaultAgent);
    setCallFormLead('');
    setCallFormPhone('+91 ');
    setCallFormChannel('CELLULAR');
    setCallFormDirection('OUTGOING');
    setCallFormStatus('ANSWERED');
    setCallFormDurationMin('2');
    setCallFormDurationSec('30');
    setCallFormStartTime(getLocalDateTimeString());
    setCallFormDisposition('Manual Call Record');
    setCallFormNotes('');
    setCallFormTeam('');
    setIsAddCallModalOpen(true);
  };

  const handleSaveNewCall = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingCallAction(true);
      const durSec = callFormStatus === 'ANSWERED'
        ? Number(callFormDurationMin || 0) * 60 + Number(callFormDurationSec || 0)
        : 0;

      const payload = {
        agentName: callFormAgent.trim(),
        leadName: callFormLead.trim() || 'Unknown',
        phoneNumber: callFormPhone.trim(),
        phoneNumberMasked: callFormPhone.trim(),
        channel: callFormChannel,
        direction: callFormDirection,
        status: callFormStatus,
        durationSeconds: durSec,
        startTime: callFormStartTime ? new Date(callFormStartTime).toISOString() : new Date().toISOString(),
        disposition: callFormDisposition.trim() || 'Manual Call Record',
        notes: callFormNotes.trim(),
        team: callFormTeam.trim(),
      };

      const res = await fetch('/api/v1/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setIsAddCallModalOpen(false);
        setCallsToast({ message: `Successfully added call log for ${payload.leadName || payload.phoneNumber}!`, type: 'success' });
        setTimeout(() => setCallsToast(null), 4000);
        void fetchCalls();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.message || 'Failed to add call record');
      }
    } catch (err) {
      console.error('Error creating manual call log:', err);
      alert('Error creating manual call log');
    } finally {
      setSavingCallAction(false);
    }
  };

  const openEditCallModal = (call: any) => {
    setCallBeingEdited(call);
    const durTotal = Number(call.durationSeconds || 0);
    const mins = Math.floor(durTotal / 60);
    const secs = durTotal % 60;
    const callDate = call.startTime ? new Date(call.startTime) : new Date();

    setCallFormAgent(resolveCounselorName(call));
    setCallFormLead(call.leadName || call.name || '');
    setCallFormPhone(call.phoneNumber || call.phoneNumberMasked || call.phone || '');
    const channel = (call.channel || '').toUpperCase();
    setCallFormChannel(channel === 'WHATSAPP' || channel === 'WHATSAPP_WEB' ? channel : 'CELLULAR');
    setCallFormDirection(getCallDirection(call.direction) || '');
    setCallFormStatus((call.status || 'ANSWERED').toUpperCase() as any);
    setCallFormDurationMin(mins.toString());
    setCallFormDurationSec(secs.toString());
    setCallFormStartTime(getLocalDateTimeString(callDate));
    setCallFormDisposition(call.disposition || 'Manual Call Record');
    setCallFormNotes(call.notes || '');
    setCallFormTeam(call.team || call.teamName || '');
    setIsEditCallModalOpen(true);
  };

  const handleSaveEditCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callBeingEdited) return;

    try {
      setSavingCallAction(true);
      const callId = callBeingEdited._id || callBeingEdited.id || callBeingEdited.idempotencyKey;
      const durSec = callFormStatus === 'ANSWERED'
        ? Number(callFormDurationMin || 0) * 60 + Number(callFormDurationSec || 0)
        : 0;

      const payload: any = {
        id: callId,
        agentName: callFormAgent.trim(),
        leadName: callFormLead.trim(),
        phoneNumber: callFormPhone.trim(),
        channel: callFormChannel,
        ...(callFormDirection && getCallDirection(callBeingEdited.direction) !== callFormDirection
          ? { direction: callFormDirection }
          : {}),
        status: callFormStatus,
        durationSeconds: durSec,
        startTime: callFormStartTime ? new Date(callFormStartTime).toISOString() : undefined,
        disposition: callFormDisposition.trim(),
        notes: callFormNotes.trim(),
        team: callFormTeam.trim(),
      };

      const res = await fetch(`/api/v1/calls?id=${encodeURIComponent(callId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setCallsList((prev) =>
          prev.map((c) =>
            (c._id === callId || c.id === callId || c.idempotencyKey === callId || String(c._id) === String(callId))
              ? { ...c, ...payload, phoneNumberMasked: payload.phoneNumber }
              : c
          )
        );
        setIsEditCallModalOpen(false);
        setCallBeingEdited(null);
        setCallsToast({ message: `Successfully updated call record and phone number!`, type: 'success' });
        setTimeout(() => setCallsToast(null), 4000);
        fetchCalls();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.message || 'Failed to update call log');
      }
    } catch (err) {
      console.error('Error updating call log:', err);
      alert('Error updating call log');
    } finally {
      setSavingCallAction(false);
    }
  };

  const handleDeleteCall = async (call: any) => {
    const callId = call._id || call.id || call.idempotencyKey;
    const phone = call.phoneNumber || call.phoneNumberMasked || call.phone || 'Contact';
    const agent = resolveCounselorName(call);

    if (!confirm(`Are you sure you want to permanently delete this call log (${phone} • ${agent})?\n\nThis will remove the record and any associated S3 audio file.`)) {
      return;
    }

    // Optimistic UI removal
    setCallsList((prev) => prev.filter((c) => c._id !== callId && c.id !== callId && c.idempotencyKey !== callId && String(c._id) !== String(callId)));
    setCallsToast({ message: `Deleted call log (${phone})`, type: 'success' });
    setTimeout(() => setCallsToast(null), 4000);

    try {
      await fetch(`/api/v1/calls?id=${encodeURIComponent(callId)}`, {
        method: 'DELETE',
      });
      fetchCalls();
    } catch (err) {
      console.error('Error deleting call log:', err);
    }
  };

  const [reviewingCall, setReviewingCall] = useState<any | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(0);
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [reviewBookmark, setReviewBookmark] = useState<boolean>(false);
  const [savingReview, setSavingReview] = useState(false);

  const openReviewModal = (call: any) => {
    setReviewingCall(call);
    setReviewRating(Number(call.rating || 0));
    setReviewNotes(call.notes || '');
    setReviewBookmark(Boolean(call.isBookmarked));
  };

  const handleSaveReview = async () => {
    if (!reviewingCall) return;
    try {
      setSavingReview(true);
      const callId = reviewingCall._id || reviewingCall.id || reviewingCall.idempotencyKey;
      const res = await fetch('/api/v1/calls/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId,
          rating: reviewRating,
          notes: reviewNotes,
          isBookmarked: reviewBookmark,
        }),
      });
      if (res.ok) {
        setCallsList((prev) =>
          prev.map((c) =>
            (c._id === callId || c.idempotencyKey === callId)
              ? { ...c, rating: reviewRating, notes: reviewNotes, isBookmarked: reviewBookmark }
              : c
          )
        );
        setReviewingCall(null);
      }
    } catch (e) {
      console.error('Error saving review:', e);
    } finally {
      setSavingReview(false);
    }
  };

  const handleVerifyPastWeekCalls = async () => {
    setIsVerifyingWeek(true);
    setCallsToast({ message: 'Scanning & verifying past 7 days of calls with Pharmlly CRM...', type: 'success' });
    try {
      const res = await fetch('/api/v1/crm/verify-week', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        setCallsToast({
          message: `✓ 1-Week Pharmlly Sync Complete! ${data.verifiedLeadsCalls} calls matched CRM leads, ${data.unverifiedCalls} non-CRM calls identified.`,
          type: 'success',
        });
        fetchCalls();
      } else {
        const msg =
          res.status === 403
            ? 'CRM verification requires an Admin or Manager session. If you logged into the Chrome extension with a counselor account, please sign back into the dashboard as Admin.'
            : (data.error || data.message || 'Failed to verify calls with Pharmlly. Check your API keys in Settings or .env.');
        setCallsToast({
          message: msg,
          type: 'error',
        });
      }
    } catch (err: any) {
      setCallsToast({ message: err.message || 'Error executing week verification', type: 'error' });
    } finally {
      setIsVerifyingWeek(false);
    }
  };

  const handleRepCategoryChange = (cat: string) => {
    setRepCategory(cat);
    setCurrentPage(1);
    if (cat === 'Individual') {
      setSubFilter('All Counselors');
    } else {
      setSubFilter('All Teams');
    }
  };

  const [counselorsList, setCounselorsList] = useState<any[]>([]);
  const [assigningDeviceId, setAssigningDeviceId] = useState<string | null>(null);

  // Manual Profile Selection for Counselor Filter
  const [selectedCounselorProfiles, setSelectedCounselorProfiles] = useState<string[]>([]);
  const [isCounselorDropdownOpen, setIsCounselorDropdownOpen] = useState(false);
  const [counselorFilterSearch, setCounselorFilterSearch] = useState('');

  // Server-side pagination & aggregated statistics state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  type SortField = 'user' | 'phone' | 'name' | 'type' | 'startTime' | 'direction' | 'status' | 'duration' | 'audio';
  type SortOrder = 'asc' | 'desc';
  const [sortField, setSortField] = useState<SortField>('startTime');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const [serverStats, setServerStats] = useState({
    totalCount: 0,
    totalDurSec: 0,
    totalTalkTimeStr: '0s',
    outboundCount: 0,
    outboundDurSec: 0,
    outboundTalkTimeStr: '0s',
    inboundCount: 0,
    inboundDurSec: 0,
    inboundTalkTimeStr: '0s',
    answeredCount: 0,
    unansweredCount: 0,
    simCount: 0,
    waCount: 0,
    mismatchCount: 0,
    verifiedLeadsCount: 0,
    nonCrmCount: 0,
    unverifiedCrmCount: 0,
  });

  const isFetchingCounselorsRef = useRef(false);
  const isFetchingTeamsRef = useRef(false);
  const latestRequestIdRef = useRef(0);
  const activeAbortControllerRef = useRef<AbortController | null>(null);
  const crmAbortControllerRef = useRef<AbortController | null>(null);
  const currentViewRef = useRef('');
  const lastStatsRefreshRef = useRef(0);
  const crmAttemptsRef = useRef(new Map<string, number>());
  const allKnownCounselorsRef = useRef<Set<string>>(new Set());

  // Synchronously keep active filters up to date on every render to eliminate stale closures
  const filtersRef = useRef({
    dateRange,
    customStartDate,
    customEndDate,
    repCategory,
    subFilter,
    selectedCounselorProfiles,
    searchQuery,
    anomalyFilter,
    isRecordingsOnly,
    currentPage,
    pageSize,
    sortField,
    sortOrder,
  });

  // Always update synchronously in render body
  filtersRef.current = {
    dateRange,
    customStartDate,
    customEndDate,
    repCategory,
    subFilter,
    selectedCounselorProfiles,
    searchQuery,
    anomalyFilter,
    isRecordingsOnly,
    currentPage,
    pageSize,
    sortField,
    sortOrder,
  };

  const fetchCalls = async (
    targetPage?: number,
    targetPageSize?: number,
    targetSortField?: SortField,
    targetSortOrder?: SortOrder,
    background = false
  ) => {
    if (background && activeAbortControllerRef.current) return;
    const currentFilters = filtersRef.current;
    const pageToFetch = targetPage ?? currentFilters.currentPage;
    const sizeToFetch = targetPageSize ?? currentFilters.pageSize;
    const fieldToFetch = targetSortField ?? currentFilters.sortField;
    const orderToFetch = targetSortOrder ?? currentFilters.sortOrder;

    const requestId = ++latestRequestIdRef.current;

    if (activeAbortControllerRef.current) {
      activeAbortControllerRef.current.abort();
    }
    const abortController = new AbortController();
    activeAbortControllerRef.current = abortController;

    try {
      if (!background) setLoading(true);
      const params = new URLSearchParams({
        page: pageToFetch.toString(),
        pageSize: sizeToFetch.toString(),
        dateRange: currentFilters.dateRange,
        sortField: fieldToFetch,
        sortOrder: orderToFetch,
      });

      if (currentFilters.anomalyFilter && currentFilters.anomalyFilter !== 'all') {
        params.set('anomaly', currentFilters.anomalyFilter);
      } else if (currentFilters.isRecordingsOnly) {
        params.set('anomaly', 'recordings');
      }

      if (currentFilters.dateRange === 'Custom') {
        if (currentFilters.customStartDate) params.set('startDate', currentFilters.customStartDate);
        if (currentFilters.customEndDate) params.set('endDate', currentFilters.customEndDate);
      }

      if (currentFilters.searchQuery.trim()) {
        params.set('search', currentFilters.searchQuery.trim());
      }

      if (currentFilters.repCategory === 'Individual') {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (currentFilters.selectedCounselorProfiles && currentFilters.selectedCounselorProfiles.length > 0) {
          params.set('counselors', currentFilters.selectedCounselorProfiles.join(','));
          const emails: string[] = [];
          currentFilters.selectedCounselorProfiles.forEach((prof) => {
            const target = norm(prof);
            const matched = (counselorsList || []).find((c) => {
              const full = norm(`${c.firstName || ''} ${c.lastName || ''}`);
              const first = norm(c.firstName || '');
              const em = norm(c.email || '');
              return full === target || em === target || (first === target && !c.lastName);
            });
            if (matched?.email) emails.push(matched.email);
          });
          if (emails.length > 0) {
            params.set('counselorEmails', emails.join(','));
          }
        } else if (currentFilters.subFilter !== 'All Counselors') {
          params.set('agentName', currentFilters.subFilter);
          const target = norm(currentFilters.subFilter);
          const matched = (counselorsList || []).find((c) => {
            const full = norm(`${c.firstName || ''} ${c.lastName || ''}`);
            const first = norm(c.firstName || '');
            const em = norm(c.email || '');
            return full === target || em === target || (first === target && !c.lastName);
          });
          if (matched?.email) {
            params.set('counselorEmail', matched.email);
          }
        }
      } else if (currentFilters.repCategory === 'Teams' && currentFilters.subFilter !== 'All Teams') {
        params.set('team', currentFilters.subFilter);
      }

      const view = params.toString();
      if (view !== currentViewRef.current) {
        currentViewRef.current = view;
        lastStatsRefreshRef.current = 0;
        crmAbortControllerRef.current?.abort();
        crmAbortControllerRef.current = null;
      }
      if (background && Date.now() - lastStatsRefreshRef.current < 30_000) {
        params.set('rowsOnly', 'true');
      }

      const res = await fetch(`/api/v1/calls?${params.toString()}`, {
        cache: 'no-store',
        signal: abortController.signal,
      });

      if (res.ok) {
        const data = await res.json();
        // Discard stale responses if a newer request was dispatched
        if (requestId !== latestRequestIdRef.current) return;

        if (Array.isArray(data?.calls) && data.stats !== null) {
          setCallsList(data.calls || []);
          if (data.stats) {
            setServerStats(data.stats);
            lastStatsRefreshRef.current = Date.now();
          }
          if (typeof data.totalRecords === 'number') {
            setTotalRecords(data.totalRecords);
          }
          if (typeof data.totalPages === 'number') {
            setTotalPages(data.totalPages);
          }
          if (canVerifyCrm) {
            void verifyDisplayedCalls(data.calls, requestId);
          }
        } else if (Array.isArray(data)) {
          setCallsList(data);
          setTotalRecords(data.length);
          setTotalPages(Math.ceil(data.length / sizeToFetch) || 1);
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError') return;
      console.error('Error fetching live calls:', err);
    } finally {
      if (requestId === latestRequestIdRef.current) {
        activeAbortControllerRef.current = null;
        setLoading(false);
      }
    }
  };

  const verifyDisplayedCalls = async (calls: any[], requestId: number) => {
    if (crmAbortControllerRef.current) return;
    const now = Date.now();
    const attempts = crmAttemptsRef.current;
    for (const [key, retryAfter] of attempts) {
      if (retryAfter <= now) attempts.delete(key);
    }
    // New records already have a server-side lookup in progress.
    const pending = calls
      .filter((call) => call._id && call.phoneNumber && !call.crmVerificationCurrent &&
        (!call.createdAt || now - new Date(call.createdAt).getTime() >= 15_000))
      .map((call) => ({ id: String(call._id), phoneNumber: call.phoneNumber }))
      .filter(({ id, phoneNumber }) => !attempts.has(`${id}:${phoneNumber}`));
    if (pending.length === 0) return;

    const controller = new AbortController();
    const { signal } = controller;
    crmAbortControllerRef.current = controller;

    try {
      for (let i = 0; i < pending.length && !signal.aborted; i += 10) {
        const batch = pending.slice(i, i + 10);
        const phoneById = new Map(batch.map(({ id, phoneNumber }) => [id, phoneNumber]));
        for (const { id, phoneNumber } of batch) {
          attempts.set(`${id}:${phoneNumber}`, Date.now() + 60_000);
        }
        const res = await fetch('/api/v1/crm/verify-calls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ callIds: batch.map(({ id }) => id) }),
          signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (signal.aborted) return;
        const byId = new Map<string, any>(data.calls.map(({ id, ...fields }: any) => [id, fields]));
        if (byId.size === 0) continue;
        setCallsList((current) => current.map((call) => {
          const id = String(call._id);
          const update = phoneById.get(id) === call.phoneNumber ? byId.get(id) : undefined;
          return update ? { ...call, ...update, crmVerificationCurrent: true } : call;
        }));
        if (requestId === latestRequestIdRef.current) {
          const matched = [...byId.values()].filter((call) => call.isCrmLead === true).length;
          setServerStats((current) => ({
            ...current,
            verifiedLeadsCount: current.verifiedLeadsCount + matched,
            nonCrmCount: current.nonCrmCount + byId.size - matched,
            unverifiedCrmCount: Math.max(0, current.unverifiedCrmCount - byId.size),
          }));
        }
      }
    } catch (err) {
      if (!signal.aborted) console.error('Error verifying displayed calls with Pharmlly:', err);
    } finally {
      if (crmAbortControllerRef.current === controller) crmAbortControllerRef.current = null;
    }
  };

  const fetchProvisionedCounselors = async () => {
    if (isFetchingCounselorsRef.current) return;
    isFetchingCounselorsRef.current = true;
    try {
      const res = await fetch('/api/v1/auth/counselors', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setCounselorsList(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error('Error fetching counselors list:', err);
    } finally {
      isFetchingCounselorsRef.current = false;
    }
  };

  useEffect(() => {
    fetchProvisionedCounselors();
    fetchTeams();

    const handleGlobalPlay = (e: Event) => {
      const target = e.target as HTMLAudioElement;
      if (target && target.tagName === 'AUDIO') {
        const allAudios = document.querySelectorAll('audio');
        allAudios.forEach((audio) => {
          if (audio !== target && !audio.paused) {
            audio.pause();
          }
        });
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('play', handleGlobalPlay, true);
    }

    return () => {
      activeAbortControllerRef.current?.abort();
      crmAbortControllerRef.current?.abort();
      activeAbortControllerRef.current = null;
      crmAbortControllerRef.current = null;
      if (typeof document !== 'undefined') {
        document.removeEventListener('play', handleGlobalPlay, true);
      }
    };
  }, []);

  const hasActiveRecordingSync = useMemo(() => {
    const now = Date.now();
    return callsList.some((call) => {
      const status = (call.status || '').toUpperCase();
      if (status === 'IN_PROGRESS' || status === 'CALLING' || call.recordingStatus === 'PENDING_UPLOAD') {
        return true;
      }
      if (status === 'ANSWERED' && Number(call.durationSeconds || 0) > 0 && call.recordingStatus === 'NONE' && call.startTime) {
        return now - new Date(call.startTime).getTime() < 60_000;
      }
      return false;
    });
  }, [callsList]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        void fetchCalls(undefined, undefined, undefined, undefined, true);
      }
    };
    const intervalMs = hasActiveRecordingSync ? 2000 : 5000;
    const interval = setInterval(refresh, intervalMs);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [canVerifyCrm, counselorsList, hasActiveRecordingSync]);

  const handleAssignCounselor = async (deviceId: string, newCounselorName: string) => {
    if (!deviceId || !newCounselorName) return;
    try {
      setAssigningDeviceId(deviceId);
      const res = await fetch('/api/v1/calls/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, agentName: newCounselorName }),
      });
      if (res.ok) {
        // Optimistically update local call list state for matching deviceId
        setCallsList((prevCalls) =>
          prevCalls.map((c) => (c.deviceId === deviceId ? { ...c, agentName: newCounselorName } : c))
        );
        fetchCalls();
      }
    } catch (err) {
      console.error('Error assigning counselor:', err);
    } finally {
      setAssigningDeviceId(null);
    }
  };

  const resolveCounselorProfile = (call: any) => {
    const userId = String(call.userId || '');
    const byId = userId && counselorsList.find((user) => String(user._id || user.id || '') === userId);
    if (byId) return byId;

    const callEmail = (call.counselorEmail || call.email || '').toLowerCase().trim();
    if (callEmail) {
      return counselorsList.find((user) => (user.email || '').toLowerCase().trim() === callEmail);
    }

    const rawName = (call.agentName || call.counselorName || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!rawName || rawName === 'counselor agent' || rawName === 'counselor') return undefined;
    const matches = counselorsList.filter((user) => {
      const name = `${user.firstName || ''} ${user.lastName || ''}`.toLowerCase().replace(/\s+/g, ' ').trim();
      const alias = (user.email || '').split('@')[0].toLowerCase().trim();
      return rawName === name || rawName === alias;
    });
    if (matches.length === 1) return matches[0];
  };

  const resolveCounselorName = (call: any, profile = resolveCounselorProfile(call)) => {
    if (profile) {
      const fullName = `${profile.firstName || ''} ${profile.lastName || ''}`.replace(/\s+/g, ' ').trim();
      if (fullName) return fullName;
    }

    const rawName = (call.agentName || call.counselorName || call.userName || call.user || '').replace(/\s+/g, ' ').trim();
    if (rawName && rawName !== 'Counselor Agent' && rawName !== 'Counselor' && !rawName.startsWith('ANDROID-')) {
      return rawName;
    }
    const callEmail = (call.counselorEmail || call.email || '').toLowerCase().trim();
    if (callEmail) {
      const prefix = callEmail.split('@')[0];
      return prefix.replace(/[._]/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase());
    }
    if (call.deviceId) {
      const cleanDev = call.deviceId.replace(/^ANDROID-/, '');
      const modelTag = cleanDev.split('-')[0] || cleanDev.slice(0, 10);
      return `Counselor (${modelTag})`;
    }
    return 'Counselor Agent';
  };

  const [teamsList, setTeamsList] = useState<any[]>([]);

  const fetchTeams = async () => {
    try {
      const res = await fetch('/api/v1/teams', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setTeamsList(data);
        }
      }
    } catch (err) {
      console.error('Error fetching calls teams:', err);
    }
  };

  const activeTeams = teamsList;

  const myManagedTeams = useMemo(() => {
    if (isSuperAdmin || isAdmin || isManager) return activeTeams;
    const myEmailLower = (userEmail || '').toLowerCase().trim();
    const myNamePrefix = myEmailLower ? myEmailLower.split('@')[0] : '';

    // Find current user profile from counselorsList if available
    const myUserObj = (counselorsList || []).find((c) => (c.email || '').toLowerCase().trim() === myEmailLower);
    const myFullName = myUserObj ? `${myUserObj.firstName || ''} ${myUserObj.lastName || ''}`.toLowerCase().trim() : '';
    const myFirstName = myUserObj?.firstName ? myUserObj.firstName.toLowerCase().trim() : '';
    const myUserId = myUserObj?._id ? (typeof myUserObj._id === 'string' ? myUserObj._id : myUserObj._id.toString()) : '';

    return activeTeams.filter((team) => {
      const adminStr = (team.admin || '').toLowerCase().trim();
      const teamLeadEmailStr = (team.teamLeadEmail || '').toLowerCase().trim();
      const teamLeadIdStr = (team.teamLeadId || '').toString().trim();
      const adminsArr = Array.isArray(team.admins) ? team.admins.map((a: string) => (a || '').toLowerCase().trim()) : [];

      // 1. Direct ID match
      if (myUserId && teamLeadIdStr && teamLeadIdStr === myUserId) return true;

      // 2. Direct Email match
      if (myEmailLower && teamLeadEmailStr && (teamLeadEmailStr === myEmailLower || myEmailLower.includes(teamLeadEmailStr))) return true;

      // 3. Admin name / alias matcher
      const isLeadMatch = (target: string) => {
        if (!target) return false;
        if (myEmailLower && (target === myEmailLower || target.includes(myEmailLower) || myEmailLower.includes(target))) return true;
        if (myFullName && (target === myFullName || target.includes(myFullName) || myFullName.includes(target))) return true;
        if (myFirstName && (target === myFirstName || target.includes(myFirstName) || myFirstName.includes(target))) return true;
        if (myNamePrefix && (target === myNamePrefix || target.includes(myNamePrefix) || myNamePrefix.includes(target))) return true;

        // Check word parts (e.g. "Zaid" in "Zaid Khan" vs "zaidk", "Surya" in "Surya" vs "suryas")
        const targetWords = target.split(/\s+/).filter((w) => w.length >= 3);
        if (targetWords.some((w) => myNamePrefix.includes(w) || (myFirstName && myFirstName.includes(w)) || (myFullName && myFullName.includes(w)))) {
          return true;
        }
        return false;
      };

      if (isLeadMatch(adminStr)) return true;
      if (adminsArr.some((a) => isLeadMatch(a))) return true;

      return false;
    });
  }, [activeTeams, userEmail, isAdmin, isSuperAdmin, isManager, counselorsList]);

  const isTeamLead = !isSuperAdmin && !isAdmin && !isManager && (rawIsTeamLead || myManagedTeams.length > 0);
  const isCounselor = rawIsCounselor && myManagedTeams.length === 0 && !isAdmin && !isSuperAdmin && !isManager;

  const myTeamMemberIdentifiers = useMemo(() => {
    if (isSuperAdmin || isAdmin || isManager) return [];
    const memberSet = new Set<string>();
    const myEmailLower = (userEmail || '').toLowerCase().trim();
    const myNamePrefix = myEmailLower ? myEmailLower.split('@')[0] : '';

    if (myEmailLower) memberSet.add(myEmailLower);
    if (myNamePrefix) memberSet.add(myNamePrefix);

    const myUserObj = (counselorsList || []).find((c) => (c.email || '').toLowerCase().trim() === myEmailLower);
    if (myUserObj) {
      const full = `${myUserObj.firstName || ''} ${myUserObj.lastName || ''}`.toLowerCase().trim();
      if (full) memberSet.add(full);
      if (myUserObj.firstName) memberSet.add(myUserObj.firstName.toLowerCase().trim());
      if (myUserObj.lastName) memberSet.add(myUserObj.lastName.toLowerCase().trim());
    }

    myManagedTeams.forEach((team) => {
      if (Array.isArray(team.members)) {
        team.members.forEach((m: string) => {
          if (m) {
            const mClean = m.toLowerCase().trim();
            memberSet.add(mClean);

            // Cross-reference with counselorsList (all users in DB)
            const matchingCounselors = (counselorsList || []).filter((c) => {
              const cEmail = (c.email || '').toLowerCase().trim();
              const cFull = `${c.firstName || ''} ${c.lastName || ''}`.toLowerCase().trim();
              const cFirst = (c.firstName || '').toLowerCase().trim();
              const cPrefix = cEmail.split('@')[0];
              const cId = c._id ? c._id.toString() : '';
              return (
                cEmail === mClean ||
                cFull === mClean ||
                cFirst === mClean ||
                cPrefix === mClean ||
                cId === mClean
              );
            });

            matchingCounselors.forEach((mc) => {
              const mcEmail = (mc.email || '').toLowerCase().trim();
              if (mcEmail) {
                memberSet.add(mcEmail);
                memberSet.add(mcEmail.split('@')[0]);
              }
              const mcFull = `${mc.firstName || ''} ${mc.lastName || ''}`.toLowerCase().trim();
              if (mcFull) memberSet.add(mcFull);
              if (mc.firstName) memberSet.add(mc.firstName.toLowerCase().trim());
              if (mc.lastName) memberSet.add(mc.lastName.toLowerCase().trim());
              if (mc._id) memberSet.add(mc._id.toString());
            });
          }
        });
      }
    });

    return Array.from(memberSet);
  }, [myManagedTeams, userEmail, isAdmin, isSuperAdmin, isManager, counselorsList]);

  const canUserAccessCall = (call: any) => {
    // 1. Super Admin & System Admin: Can view and listen to ALL call recordings across all teams
    if (isSuperAdmin || isAdmin) return { canView: true, canListen: true };

    // 2. Manager: Can view call logs and call log time of EVERY counsellor
    if (isManager) return { canView: true, canListen: true };

    const resolvedCounselor = resolveCounselorName(call).toLowerCase();
    const callEmail = (call.counselorEmail || call.email || '').toLowerCase();
    const myEmailLower = (userEmail || '').toLowerCase();
    const myNamePrefix = myEmailLower ? myEmailLower.split('@')[0] : '';

    // 3. Team Lead: Can view & listen to calls of counselors in their team(s) + own calls
    if (isTeamLead) {
      const myUserObj = (counselorsList || []).find((c) => (c.email || '').toLowerCase().trim() === myEmailLower);
      const myFullName = myUserObj ? `${myUserObj.firstName || ''} ${myUserObj.lastName || ''}`.trim().toLowerCase() : '';
      const myFirstName = myUserObj?.firstName ? myUserObj.firstName.toLowerCase().trim() : '';
      const myAgentName = (call.agentName || call.counselorName || '').toLowerCase().trim();

      const isMyOwnCall =
        (callEmail && callEmail === myEmailLower) ||
        (myFullName && resolvedCounselor === myFullName) ||
        (myFirstName && (resolvedCounselor === myFirstName || myAgentName === myFirstName)) ||
        (myNamePrefix && (resolvedCounselor === myNamePrefix || myAgentName === myNamePrefix));

      if (isMyOwnCall) return { canView: true, canListen: true };

      // Check if call's direct team matches any managed team
      const callTeamName = (call.team || call.teamName || call.department || '').toLowerCase().trim();
      if (callTeamName && myManagedTeams.some((t) => (t.name || '').toLowerCase().trim() === callTeamName)) {
        return { canView: true, canListen: true };
      }

      const isMemberInMyTeam = myTeamMemberIdentifiers.some((identifier) => {
        if (!identifier || identifier.length < 2) return false;
        const idLower = identifier.toLowerCase().trim();
        return (
          resolvedCounselor === idLower ||
          (callEmail && (callEmail === idLower || callEmail.split('@')[0] === idLower)) ||
          (call.agentName && call.agentName.toLowerCase().trim() === idLower) ||
          (call.counselorName && call.counselorName.toLowerCase().trim() === idLower) ||
          (call.userId && call.userId.toString() === idLower)
        );
      });

      return { canView: isMemberInMyTeam, canListen: isMemberInMyTeam };
    }

    // 4. Sales User / Counselor: Can ONLY view & listen to their OWN calls
    if (isCounselor) {
      const myUserObj = (counselorsList || []).find((c) => (c.email || '').toLowerCase().trim() === myEmailLower);
      const myFullName = myUserObj ? `${myUserObj.firstName || ''} ${myUserObj.lastName || ''}`.trim().toLowerCase() : '';
      const myFirstName = myUserObj?.firstName ? myUserObj.firstName.toLowerCase().trim() : '';
      const myAgentName = (call.agentName || call.counselorName || '').toLowerCase().trim();

      const isMyOwnCall =
        (callEmail && callEmail === myEmailLower) ||
        (myFullName && resolvedCounselor === myFullName) ||
        (myFirstName && (resolvedCounselor === myFirstName || myAgentName === myFirstName)) ||
        (myNamePrefix && (resolvedCounselor === myNamePrefix || myAgentName === myNamePrefix));

      return { canView: Boolean(isMyOwnCall), canListen: Boolean(isMyOwnCall) };
    }

    return { canView: true, canListen: true };
  };

  // Get unique list of counselor names for dropdown
  const uniqueCounselors = useMemo(() => {
    const names = new Set<string>(allKnownCounselorsRef.current);

    // 1. From counselorsList (all provisioned users)
    (counselorsList || []).forEach((c) => {
      const full = `${(c.firstName || '').trim()} ${(c.lastName || '').trim()}`.replace(/\s+/g, ' ').trim();
      if (full) {
        names.add(full);
        allKnownCounselorsRef.current.add(full);
      } else if (c.name) {
        const cleaned = c.name.replace(/\s+/g, ' ').trim();
        names.add(cleaned);
        allKnownCounselorsRef.current.add(cleaned);
      } else if (c.email) {
        const prefix = c.email.split('@')[0];
        const formatted = prefix.replace(/[._]/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase());
        names.add(formatted);
        allKnownCounselorsRef.current.add(formatted);
      }
    });

    // 2. From actual callsList
    (callsList || []).forEach((call) => {
      const resolved = resolveCounselorName(call);
      if (
        resolved &&
        resolved !== 'Counselor Agent' &&
        resolved !== 'Counselor' &&
        !resolved.startsWith('ANDROID-')
      ) {
        names.add(resolved);
        allKnownCounselorsRef.current.add(resolved);
      }
    });

    return Array.from(names).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [counselorsList, callsList]);

  const displayedTeams = useMemo(() => {
    if (isSuperAdmin || isAdmin || isManager) {
      const userCreatedTeams = teamsList.map((t) => t.name).filter(Boolean);
      const callTeams = callsList.map((c) => c.team || c.teamName || c.department).filter(Boolean);
      const counselorTeams = counselorsList.map((u) => u.team || u.teamName || u.department).filter(Boolean);
      const uniqueRealTeams = Array.from(new Set([...userCreatedTeams, ...callTeams, ...counselorTeams]));

      return uniqueRealTeams.filter(
        (name) =>
          name !== 'Global Sales' &&
          name !== 'NCLEX Counselors' &&
          name !== 'DHA Counselors' &&
          name !== 'Sales Team'
      );
    }

    if (isTeamLead && myManagedTeams.length > 0) {
      return myManagedTeams.map((t) => t.name).filter(Boolean);
    }
    if (isCounselor) {
      return [];
    }

    const userCreatedTeams = teamsList.map((t) => t.name).filter(Boolean);
    const callTeams = callsList.map((c) => c.team || c.teamName || c.department).filter(Boolean);
    const counselorTeams = counselorsList.map((u) => u.team || u.teamName || u.department).filter(Boolean);
    const uniqueRealTeams = Array.from(new Set([...userCreatedTeams, ...callTeams, ...counselorTeams]));

    return uniqueRealTeams.filter(
      (name) =>
        name !== 'Global Sales' &&
        name !== 'NCLEX Counselors' &&
        name !== 'DHA Counselors' &&
        name !== 'Sales Team'
    );
  }, [isSuperAdmin, isAdmin, isManager, isTeamLead, isCounselor, myManagedTeams, teamsList, callsList, counselorsList]);

  const displayedCounselors = useMemo(() => {
    // 1. Super Admin / Admin / Manager see all counselors in the system
    if (isSuperAdmin || isAdmin || isManager) {
      return uniqueCounselors;
    }

    // 2. Team Lead: see counselors in their managed teams + self
    if (isTeamLead) {
      const allowedNames = new Set<string>();

      // Self
      const myEmailLower = (userEmail || '').toLowerCase().trim();
      const myNamePrefix = myEmailLower ? myEmailLower.split('@')[0] : '';
      if (myEmailLower) allowedNames.add(myEmailLower);
      if (myNamePrefix) allowedNames.add(myNamePrefix);

      const myUserObj = (counselorsList || []).find((c) => (c.email || '').toLowerCase().trim() === myEmailLower);
      if (myUserObj) {
        const full = `${myUserObj.firstName || ''} ${myUserObj.lastName || ''}`.trim();
        if (full) allowedNames.add(full);
      }

      // Add all members in managed teams
      myManagedTeams.forEach((team) => {
        const teamNameLower = (team.name || '').toLowerCase().trim();

        // Check counselorsList where user's team matches this team
        (counselorsList || []).forEach((c) => {
          const cTeam = (c.team || c.teamName || c.department || '').toLowerCase().trim();
          const cEmail = (c.email || '').toLowerCase().trim();
          const cId = c._id ? String(c._id) : '';
          const cFull = `${c.firstName || ''} ${c.lastName || ''}`.trim();

          const isInTeamMembers = Array.isArray(team.members) && team.members.some((m: string) => {
            if (!m) return false;
            const mClean = m.toLowerCase().trim();
            return (
              mClean === cEmail ||
              mClean === cId ||
              (cFull && mClean === cFull.toLowerCase()) ||
              (c.firstName && mClean === c.firstName.toLowerCase()) ||
              mClean === cEmail.split('@')[0]
            );
          });

          if (isInTeamMembers || (teamNameLower && cTeam === teamNameLower)) {
            if (cFull) allowedNames.add(cFull);
            if (c.name) allowedNames.add(c.name.trim());
            if (c.email) allowedNames.add(c.email.split('@')[0]);
          }
        });

        if (Array.isArray(team.members)) {
          team.members.forEach((m: string) => {
            if (m && m.trim()) allowedNames.add(m.trim());
          });
        }
      });

      const filtered = uniqueCounselors.filter((c) => {
        const cLower = c.toLowerCase().trim();
        if (allowedNames.has(c)) return true;
        if (Array.from(allowedNames).some((a) => a.toLowerCase().trim() === cLower)) {
          return true;
        }
        return myTeamMemberIdentifiers.some((id) => id && id.toLowerCase().trim() === cLower);
      });

      return filtered.length > 0 ? filtered : uniqueCounselors;
    }

    // 3. Counselor / Sales Agent: see only themselves
    if (isCounselor) {
      const myEmailLower = (userEmail || '').toLowerCase().trim();
      const myUserObj = (counselorsList || []).find((c) => (c.email || '').toLowerCase().trim() === myEmailLower);
      const myFullName = myUserObj ? `${myUserObj.firstName || ''} ${myUserObj.lastName || ''}`.trim().toLowerCase() : '';
      const myFirstName = myUserObj?.firstName ? myUserObj.firstName.toLowerCase().trim() : '';

      const matched = uniqueCounselors.filter((c) => {
        const cLower = c.toLowerCase().trim();
        return (
          cLower === myEmailLower ||
          (myFullName && cLower === myFullName) ||
          (myFirstName && cLower === myFirstName)
        );
      });
      return matched.length > 0 ? matched : [myFullName || myFirstName || (userEmail ? userEmail.split('@')[0] : 'My Calls')];
    }

    return uniqueCounselors;
  }, [isSuperAdmin, isAdmin, isManager, isTeamLead, isCounselor, uniqueCounselors, myManagedTeams, myTeamMemberIdentifiers, counselorsList, userEmail]);

  // 2. Dynamic Summary Stats (Calculated server-side from entire MongoDB dataset of 17,800+ calls)
  const callStats = serverStats;

  // Final calls list to display on current page
  const paginatedCalls = callsList;

  // Trigger fast server-side query on filter or page changes (with search debouncing)
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCalls(currentPage, pageSize, sortField, sortOrder);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, dateRange, customStartDate, customEndDate, repCategory, subFilter, isRecordingsOnly, anomalyFilter, currentPage, pageSize, counselorsList, canVerifyCrm]);

  const handleSort = (field: SortField) => {
    const newOrder = sortField === field ? (sortOrder === 'asc' ? 'desc' : 'asc') : (field === 'startTime' || field === 'duration' ? 'desc' : 'asc');
    setSortField(field);
    setSortOrder(newOrder);
    setCurrentPage(1);
    fetchCalls(1, pageSize, field, newOrder);
  };

  const renderSortHeader = (field: SortField, label: string, extraClasses = '') => {
    const isActive = sortField === field;
    return (
      <th
        onClick={() => handleSort(field)}
        className={`p-4 text-center font-bold whitespace-nowrap cursor-pointer select-none group hover:bg-slate-100/70 transition-colors ${extraClasses}`}
        title={`Sort by ${label} (${isActive ? (sortOrder === 'asc' ? 'Ascending' : 'Descending') : 'Click to sort'})`}
      >
        <div className="flex items-center justify-center space-x-1.5">
          <span>{label}</span>
          <span className="inline-flex items-center">
            {isActive ? (
              sortOrder === 'asc' ? (
                <ArrowUp className="w-3.5 h-3.5 text-brand-600 font-extrabold transition-transform duration-200" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5 text-brand-600 font-extrabold transition-transform duration-200" />
              )
            ) : (
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 opacity-60 group-hover:opacity-100 transition-all duration-200" />
            )}
          </span>
        </div>
      </th>
    );
  };

  const exportCSV = async () => {
    try {
      const params = new URLSearchParams({
        export: 'true',
        dateRange,
        sortField,
        sortOrder,
      });

      if (anomalyFilter && anomalyFilter !== 'all') {
        params.set('anomaly', anomalyFilter);
      }

      if (dateRange === 'Custom') {
        if (customStartDate) params.set('startDate', customStartDate);
        if (customEndDate) params.set('endDate', customEndDate);
      }

      if (searchQuery.trim()) {
        params.set('search', searchQuery.trim());
      }

      if (repCategory === 'Individual') {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (selectedCounselorProfiles && selectedCounselorProfiles.length > 0) {
          params.set('counselors', selectedCounselorProfiles.join(','));
          const emails: string[] = [];
          selectedCounselorProfiles.forEach((prof) => {
            const target = norm(prof);
            const matched = (counselorsList || []).find((c) => {
              const full = norm(`${c.firstName || ''} ${c.lastName || ''}`);
              const first = norm(c.firstName || '');
              const em = norm(c.email || '');
              return full === target || em === target || (first === target && !c.lastName);
            });
            if (matched?.email) emails.push(matched.email);
          });
          if (emails.length > 0) {
            params.set('counselorEmails', emails.join(','));
          }
        } else if (subFilter !== 'All Counselors') {
          params.set('agentName', subFilter);
          const target = norm(subFilter);
          const matched = (counselorsList || []).find((c) => {
            const full = norm(`${c.firstName || ''} ${c.lastName || ''}`);
            const first = norm(c.firstName || '');
            const em = norm(c.email || '');
            return full === target || em === target || (first === target && !c.lastName);
          });
          if (matched?.email) {
            params.set('counselorEmail', matched.email);
          }
        }
      } else if (repCategory === 'Teams' && subFilter !== 'All Teams') {
        params.set('team', subFilter);
      }

      const res = await fetch(`/api/v1/calls?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to export');
      const data = await res.json();
      const exportCalls = Array.isArray(data) ? data : data.calls || [];

      if (exportCalls.length === 0) {
        alert('No call records match the current filter selection to export.');
        return;
      }
      const headers = ['User', 'Phone Number', 'Name', 'Type', 'Call Time (IST)', 'Direction', 'Status', 'Duration'];
      const rows = exportCalls.map((c: any) => {
        const isAns = (c.status || 'ANSWERED').toUpperCase() === 'ANSWERED';
        const durSec = isAns ? Number(c.durationSeconds || 0) : 0;
        const isWaWeb =
          (c.channel || '').toUpperCase() === 'WHATSAPP_WEB' ||
          (c.disposition || '').toLowerCase().includes('web') ||
          (c.idempotencyKey || '').includes('WA_WEB') ||
          (c.idempotencyKey || '').includes('WEB');
        const isWa =
          isWaWeb ||
          (c.channel || '').toUpperCase() === 'WHATSAPP' ||
          (c.disposition || '').toLowerCase().includes('whatsapp') ||
          (c.idempotencyKey || '').startsWith('WA_');

        const normalizedCsvContact = normalizeCallContactFields(
          c.phoneNumber || c.phoneNumberMasked || '',
          c.leadName || c.name || '',
          c.crmLeadName
        );
        const direction = getCallDirection(c.direction);
        return [
          resolveCounselorName(c),
          normalizedCsvContact.phoneNumber || 'Unknown',
          normalizedCsvContact.leadName,
          isWaWeb ? 'WhatsApp Web' : (isWa ? 'WhatsApp' : 'SIM'),
          formatCallTime(c.startTime),
          direction === 'INCOMING' ? 'Inbound' : direction === 'OUTGOING' ? 'Outbound' : 'Unknown',
          isAns ? 'Answered' : 'Unanswered',
          durSec > 0 ? `${Math.floor(durSec / 60)}m:${durSec % 60}s` : '0s',
        ];
      });

      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e: any) => e.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `RecorderHub_Calls_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      try {
        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'EXPORT_CALLS',
            actionCategory: 'EXPORTS',
            description: `Exported ${exportCalls.length} call records to CSV (Date: ${dateRange}, Filter: ${subFilter})`,
            path: '/calls',
            details: {
              exportCount: exportCalls.length,
              dateRange,
              repCategory,
              subFilter,
              format: 'csv',
            },
          });
        }).catch(() => {});
      } catch (e) {}
    } catch (err) {
      console.error('Error exporting CSV:', err);
      alert('Error exporting CSV');
    }
  };

  return (
    <div className="flex h-screen bg-[#f8fafc] text-slate-900 font-sans overflow-hidden">
      {/* Sidebar Navigation */}
      <Navigation />

      {/* Main Content Area */}
      <main className={`flex-1 overflow-y-auto p-8 space-y-6 ${isPlayerVisible ? 'pb-36' : ''}`}>
        {/* Top Notification Toast */}
        {callsToast && (
          <div className={`p-4 rounded-xl flex items-center justify-between shadow-sm animate-in fade-in duration-200 border ${
            callsToast.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}>
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span className="text-sm font-semibold">{callsToast.message}</span>
            </div>
            <button onClick={() => setCallsToast(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Header Right Bar: Profile Menu */}
        <div className="flex items-center justify-end">
          <UserProfileMenu />
        </div>

        {/* Top Filter Toolbar (Matching Salestrail Screenshot) */}
        <div className="flex flex-wrap items-center gap-6 text-xs font-semibold text-slate-700 pb-2">
          {/* Date Range Dropdown */}
          <div className="space-y-1.5">
            <div className="flex items-center space-x-2">
              <label className="block text-slate-900 font-bold text-sm">Date range</label>
              {formatDateRangeSpan(dateRange, customStartDate, customEndDate) && (
                <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                  {formatDateRangeSpan(dateRange, customStartDate, customEndDate)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <select
                  value={dateRange}
                  onChange={(e) => {
                    setDateRange(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="appearance-none bg-white border border-slate-200 text-slate-800 font-medium rounded-xl px-4 py-2.5 pr-8 shadow-sm focus:outline-none min-w-[140px] cursor-pointer hover:border-slate-300 transition-colors"
                >
                  {CALL_DATE_RANGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-3.5 pointer-events-none" />
              </div>

              {dateRange === 'Custom' && (
                <div className="flex items-center space-x-2 bg-white border border-slate-200 px-3 py-1.5 rounded-xl shadow-sm animate-in fade-in duration-200">
                  <div className="flex items-center space-x-1.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-500">From:</span>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => {
                        setCustomStartDate(e.target.value);
                        setCurrentPage(1);
                      }}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center space-x-1.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-500">To:</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => {
                        setCustomEndDate(e.target.value);
                        setCurrentPage(1);
                      }}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer"
                    />
                  </div>
                  {(customStartDate || customEndDate) && (
                    <button
                      onClick={() => {
                        setCustomStartDate('');
                        setCustomEndDate('');
                        setCurrentPage(1);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                      title="Clear custom dates"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Select Sales Reps Dropdown */}
          <div className="space-y-1.5">
            <label className="block text-slate-900 font-bold text-sm">Select sales reps</label>
            <div className="flex items-center space-x-2">
              <div className="relative">
                <select
                  value={repCategory}
                  onChange={(e) => handleRepCategoryChange(e.target.value)}
                  className="appearance-none bg-white border border-slate-200 text-slate-800 font-medium rounded-xl px-4 py-2.5 pr-8 shadow-sm focus:outline-none min-w-[140px] cursor-pointer hover:border-slate-300 transition-colors"
                >
                  <option value="Teams">Teams</option>
                  <option value="Individual">Individual</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-3.5 pointer-events-none" />
              </div>

              {repCategory === 'Individual' ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsCounselorDropdownOpen(!isCounselorDropdownOpen)}
                    className="flex items-center justify-between space-x-2 bg-white border border-slate-200 text-slate-800 font-medium rounded-xl px-4 py-2.5 shadow-sm focus:outline-none min-w-[200px] cursor-pointer hover:border-slate-300 transition-colors text-xs"
                  >
                    <div className="flex items-center space-x-1.5 truncate max-w-[220px]">
                      {selectedCounselorProfiles.length === 0 ? (
                        <span className="text-slate-800">All Counselors</span>
                      ) : selectedCounselorProfiles.length === 1 ? (
                        <span className="text-slate-900 font-semibold truncate">{selectedCounselorProfiles[0]}</span>
                      ) : (
                        <span className="flex items-center space-x-1.5">
                          <span className="bg-purple-100 text-purple-800 font-extrabold px-2 py-0.5 rounded-full text-[11px] border border-purple-200">
                            {selectedCounselorProfiles.length} profiles
                          </span>
                          <span className="truncate text-slate-700">selected</span>
                        </span>
                      )}
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>

                  {isCounselorDropdownOpen && (
                    <div className="absolute left-0 top-full mt-2 w-72 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 p-3 space-y-2.5 animate-in fade-in zoom-in-95 duration-150">
                      {/* Search box */}
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          placeholder="Search counselor profiles..."
                          value={counselorFilterSearch}
                          onChange={(e) => setCounselorFilterSearch(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-purple-500"
                        />
                      </div>

                      {/* Header Actions */}
                      <div className="flex items-center justify-between text-[11px] font-semibold text-purple-700 px-1 border-b border-slate-100 pb-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCounselorProfiles([]);
                            setCurrentPage(1);
                          }}
                          className="hover:underline text-slate-500 cursor-pointer"
                        >
                          All Counselors
                        </button>
                        <div className="space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCounselorProfiles([...displayedCounselors]);
                              setCurrentPage(1);
                            }}
                            className="hover:underline cursor-pointer"
                          >
                            Select All
                          </button>
                          <span>•</span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCounselorProfiles([]);
                              setCurrentPage(1);
                            }}
                            className="hover:underline text-rose-500 cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      {/* Counselors List with Checkboxes */}
                      <div className="max-h-56 overflow-y-auto space-y-0.5 divide-y divide-slate-50">
                        {displayedCounselors
                          .filter((c) => c.toLowerCase().includes(counselorFilterSearch.toLowerCase()))
                          .map((counselor) => {
                            const isChecked = selectedCounselorProfiles.includes(counselor);
                            return (
                              <label
                                key={counselor}
                                className={`flex items-center space-x-2.5 p-2 rounded-lg text-xs cursor-pointer transition-colors ${
                                  isChecked ? 'bg-purple-50 text-purple-900 font-semibold' : 'hover:bg-slate-50 text-slate-700'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    setCurrentPage(1);
                                    if (isChecked) {
                                      setSelectedCounselorProfiles(selectedCounselorProfiles.filter((p) => p !== counselor));
                                    } else {
                                      setSelectedCounselorProfiles([...selectedCounselorProfiles, counselor]);
                                    }
                                  }}
                                  className="w-4 h-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                                />
                                <span className="truncate">{counselor}</span>
                              </label>
                            );
                          })}
                      </div>

                      {/* Done button */}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] text-slate-400">
                          {selectedCounselorProfiles.length} of {displayedCounselors.length} selected
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsCounselorDropdownOpen(false)}
                          className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                        >
                          Apply Filter
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="relative">
                  <select
                    value={subFilter}
                    onChange={(e) => {
                      setSubFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="appearance-none bg-white border border-slate-200 text-slate-800 font-medium rounded-xl px-4 py-2.5 pr-8 shadow-sm focus:outline-none min-w-[160px] cursor-pointer hover:border-slate-300 transition-colors"
                  >
                    <option value="All Teams">All Teams</option>
                    {displayedTeams.map((team) => (
                      <option key={team} value={team}>
                        {team}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-3.5 pointer-events-none" />
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 flex items-center justify-end pt-5 space-x-3">
            {isSuperAdmin && (
              <button
                onClick={openAddCallModal}
                className="flex items-center space-x-2 bg-[#242938] hover:bg-[#1a1e29] text-white font-bold px-4 py-2.5 rounded-xl text-xs shadow-md transition-all cursor-pointer"
                title="Super Admin: Manually Add Call Record"
              >
                <Plus className="w-4 h-4 text-white" />
                <span>+ Add Call Log</span>
              </button>
            )}

            {canVerifyCrm && (
              <button
                onClick={handleVerifyPastWeekCalls}
                disabled={isVerifyingWeek}
                className="flex items-center space-x-2 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 font-semibold px-4 py-2.5 rounded-xl text-xs shadow-xs transition-all cursor-pointer disabled:opacity-50"
                title="Check unverified calls from the past 7 days in Pharmlly"
              >
                <RefreshCw className={`w-4 h-4 ${isVerifyingWeek ? 'animate-spin text-indigo-600' : 'text-indigo-500'}`} />
                <span>{isVerifyingWeek ? 'Verifying 1-Week...' : 'Verify 1-Week CRM Leads'}</span>
              </button>
            )}

            <button
              onClick={exportCSV}
              className="flex items-center space-x-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold px-4 py-2.5 rounded-xl text-xs shadow-sm transition-all cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-500" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Title & Search Bar */}
        <div className="flex items-center justify-between pt-2">
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">
            {isRecordingsOnly ? 'Audio Recordings' : 'Calls'}
          </h1>

          {/* Search Box (Right Aligned) */}
          <div className="relative w-full max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              placeholder="Search name / number"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs font-medium text-slate-800 placeholder-slate-400 shadow-sm focus:outline-none"
            />
          </div>
        </div>

        {/* Quick Anomaly & Performance Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <button
              onClick={() => {
                setAnomalyFilter('all');
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${anomalyFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
            >
              All Calls ({callStats.totalCount})
            </button>

            <button
              onClick={() => {
                setAnomalyFilter('verified_leads');
                setCurrentPage(1);
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${anomalyFilter === 'verified_leads'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                }`}
              title="Show calls confirmed as genuine Pharmlly CRM leads"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Verified CRM Leads ({callStats.verifiedLeadsCount ?? 0})</span>
            </button>

            <button
              onClick={() => {
                setAnomalyFilter('non_crm');
                setCurrentPage(1);
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${anomalyFilter === 'non_crm'
                ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
              title="Show calls with a confirmed no-match result from Pharmlly CRM"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Non-CRM ({callStats.nonCrmCount ?? 0})</span>
            </button>

            <button
              onClick={() => {
                setAnomalyFilter('sim');
                setCurrentPage(1);
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${anomalyFilter === 'sim'
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                }`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>SIM Only ({callStats.simCount})</span>
            </button>

            <button
              onClick={() => {
                setAnomalyFilter('whatsapp');
                setCurrentPage(1);
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${anomalyFilter === 'whatsapp'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>WhatsApp Logs ({callStats.waCount})</span>
            </button>

            <button
              onClick={() => {
                setAnomalyFilter('unanswered');
                setCurrentPage(1);
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${anomalyFilter === 'unanswered'
                ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
            >
              <PhoneMissed className="w-3.5 h-3.5" />
              <span>Unanswered Calls ({callStats.unansweredCount || 0})</span>
            </button>

            <button
              onClick={() => {
                setAnomalyFilter('mismatch');
                setCurrentPage(1);
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${anomalyFilter === 'mismatch'
                ? 'bg-red-600 text-white border-red-600 shadow-xs'
                : 'bg-red-50 text-red-800 border-red-200 hover:bg-red-100'
                }`}
              title="Calls where call talk duration and recording audio duration do not match (ignoring calls without recordings)"
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Duration Mismatch ({callStats.mismatchCount})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
            {/* Total Talk Time */}
            <span className="flex items-center space-x-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200" title="Total talk duration across all answered calls in selection">
              <Clock className="w-3.5 h-3.5 text-slate-600" />
              <span>
                Total Talk: <strong className="text-slate-900">{callStats.totalTalkTimeStr}</strong>{' '}
                <span className="text-slate-500 font-medium">({callStats.totalCount} calls)</span>
              </span>
            </span>

            {/* Outbound Talk Time & Count */}
            <span className="flex items-center space-x-1.5 bg-sky-50 px-3 py-1.5 rounded-xl border border-sky-200 text-sky-900" title="Total talk duration and call count for Outbound calls">
              <PhoneOutgoing className="w-3.5 h-3.5 text-sky-600" />
              <span>
                Outbound: <strong className="text-sky-950">{callStats.outboundTalkTimeStr}</strong>{' '}
                <span className="text-sky-700 font-medium">({callStats.outboundCount} calls)</span>
              </span>
            </span>

            {/* Inbound Talk Time & Count */}
            <span className="flex items-center space-x-1.5 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200 text-emerald-900" title="Total talk duration and call count for Inbound calls">
              <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                Inbound: <strong className="text-emerald-950">{callStats.inboundTalkTimeStr}</strong>{' '}
                <span className="text-emerald-700 font-medium">({callStats.inboundCount} calls)</span>
              </span>
            </span>
          </div>
        </div>

        {/* Calls Table (Matching Salestrail Order) */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm flex flex-col justify-between">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-800 whitespace-nowrap">
              <thead className="bg-white text-slate-900 font-extrabold border-b border-slate-200">
                <tr>
                  {renderSortHeader('user', 'Counselor Name', 'pl-6')}
                  {showCounselorNumber && <th className="p-4 text-center">Counselor Number</th>}
                  {renderSortHeader('name', 'Client Name')}
                  {renderSortHeader('phone', 'Client Number')}
                  {renderSortHeader('type', 'Type')}
                  {renderSortHeader('startTime', 'Call Time (IST)')}
                  {renderSortHeader('direction', 'Direction')}
                  {renderSortHeader('status', 'Status')}
                  {renderSortHeader('duration', 'Duration')}
                  {renderSortHeader('audio', 'Audio Recording', isSuperAdmin ? '' : 'pr-6')}
                  {isSuperAdmin && (
                    <th className="p-4 pr-6 text-center font-bold whitespace-nowrap">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {paginatedCalls.length === 0 ? (
                  <tr>
                    <td colSpan={9 + Number(isSuperAdmin) + Number(showCounselorNumber)} className="p-12 text-center text-slate-500 font-medium">
                      {loading ? (
                        <div className="flex items-center justify-center space-x-2">
                          <RefreshCw className="w-4 h-4 animate-spin text-rose-500" />
                          <span>Syncing live call records from mobile...</span>
                        </div>
                      ) : anomalyFilter === 'verified_leads' ? (
                        <div className="flex flex-col items-center justify-center py-6 space-y-3">
                          <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                            <CheckCircle2 className="w-6 h-6" />
                          </div>
                          <div className="text-center">
                            <h3 className="text-sm font-bold text-slate-800">No Verified CRM Leads Found</h3>
                            <p className="text-xs text-slate-500 max-w-md mt-1">
                              Calls with a confirmed Pharmlly match will appear here.
                            </p>
                          </div>
                          {canVerifyCrm && (
                            <button
                              onClick={handleVerifyPastWeekCalls}
                              disabled={isVerifyingWeek}
                              className="mt-2 flex items-center space-x-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2 rounded-xl shadow-xs cursor-pointer transition-all disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isVerifyingWeek ? 'animate-spin' : ''}`} />
                              <span>{isVerifyingWeek ? 'Verifying...' : '⚡ Verify Past 7 Days with Pharmlly CRM'}</span>
                            </button>
                          )}
                        </div>
                      ) : anomalyFilter === 'non_crm' ? (
                        <div className="flex flex-col items-center justify-center py-6 space-y-3">
                          <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                            <AlertTriangle className="w-6 h-6" />
                          </div>
                          <div className="text-center">
                            <h3 className="text-sm font-bold text-slate-800">No Non-CRM Contacts Found</h3>
                            <p className="text-xs text-slate-500 max-w-md mt-1">
                              Calls with a confirmed no-match result will appear here.
                            </p>
                          </div>
                          {canVerifyCrm && (
                            <button
                              onClick={handleVerifyPastWeekCalls}
                              disabled={isVerifyingWeek}
                              className="mt-2 flex items-center space-x-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold px-4 py-2 rounded-xl shadow-xs cursor-pointer transition-all disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isVerifyingWeek ? 'animate-spin' : ''}`} />
                              <span>{isVerifyingWeek ? 'Verifying...' : '⚡ Verify Past 7 Days with Pharmlly CRM'}</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <span>No {isRecordingsOnly ? 'recordings' : 'calls'} found matching filter. Make a call on your Android phone to log calls live!</span>
                      )}
                    </td>
                  </tr>
                ) : (
                  paginatedCalls.map((call, idx) => {
                    const isWaWeb =
                      (call.channel || '').toUpperCase() === 'WHATSAPP_WEB' ||
                      (call.disposition || '').toLowerCase().includes('web') ||
                      (call.idempotencyKey || '').includes('WA_WEB') ||
                      (call.idempotencyKey || '').includes('WEB');

                    const isWhatsApp =
                      isWaWeb ||
                      (call.channel || '').toUpperCase() === 'WHATSAPP' ||
                      (call.disposition || '').toLowerCase().includes('whatsapp') ||
                      (call.idempotencyKey || '').startsWith('WA_');

                    const rawPhoneInput = (call.phoneNumber || call.phoneNumberMasked || call.phone || '').trim();
                    const rawLeadName = (call.leadName || call.name || '').trim();
                    const normalizedRow = normalizeCallContactFields(
                      rawPhoneInput, rawLeadName,
                      call.crmVerificationCurrent && call.isCrmLead ? call.crmLeadName : undefined,
                    );
                    const cleanPhone = normalizedRow.phoneNumber;
                    const contactName = normalizedRow.leadName;
                    const counselor = resolveCounselorProfile(call);
                    const startTimeStr = formatCallTime(call.startTime) || 'Unavailable';

                    const isRecentLive = call.startTime ? (Date.now() - new Date(call.startTime).getTime()) < 15 * 60 * 1000 : false;
                    const hasRecordedDuration = Number(call.durationSeconds || 0) > 0;
                    const isOngoing = ((call.status || '').toUpperCase() === 'IN_PROGRESS' || (call.status || '').toUpperCase() === 'CALLING')
                      && !call.endTime
                      && !hasRecordedDuration
                      && !call.audioUrl
                      && call.recordingStatus !== 'COMPLETED'
                      && isRecentLive;

                    const isAnswered = !isOngoing && ((call.status || 'ANSWERED').toUpperCase() === 'ANSWERED' || Boolean(call.audioUrl) || call.recordingStatus === 'COMPLETED' || hasRecordedDuration);

                    let calculatedDuration = Number(call.durationSeconds || 0);
                    if (isOngoing && call.startTime) {
                      calculatedDuration = Math.max(0, Math.floor((Date.now() - new Date(call.startTime).getTime()) / 1000));
                    } else if (call.durationSeconds == null && !isWhatsApp && call.startTime && call.endTime) {
                      const diffSec = Math.round((new Date(call.endTime).getTime() - new Date(call.startTime).getTime()) / 1000);
                      if (diffSec > 0) calculatedDuration = diffSec;
                    }

                    const effectiveDuration = (isAnswered || isOngoing) ? calculatedDuration : 0;
                    const durationMins = effectiveDuration > 0 ? Math.floor(effectiveDuration / 60) : 0;
                    const durationSecs = effectiveDuration > 0 ? effectiveDuration % 60 : 0;
                    const durationStr = (isAnswered || isOngoing) && effectiveDuration > 0
                      ? (durationMins > 0 ? (durationSecs > 0 ? `${durationMins}m ${durationSecs}s` : `${durationMins}m`) : `${durationSecs}s`)
                      : '0s';

                    const direction = getCallDirection(call.direction);

                    const isMismatchRow = !isOngoing && isCallDurationMismatch(call);

                    const isThisRowActive = Boolean(currentCall && (
                      (currentCall._id && currentCall._id === call._id) ||
                      (currentCall.id && currentCall.id === call.id) ||
                      (currentCall.idempotencyKey && currentCall.idempotencyKey === call.idempotencyKey) ||
                      (currentCall.audioUrl && currentCall.audioUrl === call.audioUrl)
                    ));

                    return (
                      <tr 
                        key={call.id || call._id || idx} 
                        className={`transition-colors ${
                          isOngoing
                            ? 'bg-amber-50/60 border-l-4 border-amber-500'
                            : isThisRowActive 
                              ? 'bg-rose-50/70 border-l-4 border-rose-500' 
                              : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="p-4 pl-6 font-semibold text-slate-900 text-center whitespace-nowrap">
                          {resolveCounselorName(call, counselor)}
                        </td>
                        {showCounselorNumber && (
                          <td className="p-4 text-center text-slate-400 whitespace-nowrap" title="This call record has no device SIM number.">
                            Unavailable
                          </td>
                        )}
                        <td className="p-4 text-center font-medium whitespace-nowrap">
                          <div className="flex flex-col items-center justify-center space-y-0.5">
                            <div className="flex items-center space-x-1.5">
                              <span className="font-semibold text-slate-800">{contactName}</span>
                              {call.crmVerificationCurrent && call.isCrmLead === true ? (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs"
                                  title={`Verified Pharmlly Lead${call.crmLeadStage ? ` • Stage: ${call.crmLeadStage}` : ''}${call.crmLeadSource ? ` • Source: ${call.crmLeadSource}` : ''}`}
                                >
                                  CRM Lead
                                </span>
                              ) : call.crmVerificationCurrent && call.isCrmLead === false ? (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs"
                                  title="This client number was checked and is absent from Pharmlly CRM"
                                >
                                  Non-CRM
                                </span>
                              ) : cleanPhone ? (
                                <span className="text-[10px] text-slate-500">Unverified</span>
                              ) : null}
                            </div>
                            {call.crmVerificationCurrent && call.crmLeadStage && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                {call.crmLeadStage}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4 text-center font-mono font-medium text-slate-900 whitespace-nowrap">
                          {cleanPhone || <span className="text-slate-400 font-sans">Unavailable</span>}
                        </td>
                        {/* Type */}
                        <td className="p-4 text-center whitespace-nowrap">
                          <span className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                            isWaWeb
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                              : isWhatsApp 
                                ? 'bg-teal-50 text-teal-700 border border-teal-200' 
                                : 'bg-slate-100 text-slate-800'
                          }`}>
                            {isWaWeb ? 'WhatsApp Web' : (isWhatsApp ? 'WhatsApp' : 'SIM')}
                          </span>
                        </td>
                        {/* Call Time */}
                        <td className="p-4 text-center font-mono text-slate-700 text-[11px] whitespace-nowrap">
                          {startTimeStr}
                        </td>
                        {/* Direction */}
                        <td className="p-4 text-center font-medium text-slate-800 whitespace-nowrap">
                          {direction === 'OUTGOING' ? 'Outbound' : direction === 'INCOMING' ? 'Inbound' : 'Unknown'}
                        </td>
                        {/* Status */}
                        <td className="p-4 text-center font-medium whitespace-nowrap">
                          {isOngoing ? (
                            <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs">
                              <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping inline-block" />
                              <span>Live</span>
                            </span>
                          ) : isAnswered ? (
                            <span className="text-slate-800">Answered</span>
                          ) : (
                            <span className="text-slate-500">Unanswered</span>
                          )}
                        </td>
                        {/* Duration */}
                        <td className="p-4 text-center font-semibold text-slate-900 whitespace-nowrap">
                          {isAnswered && effectiveDuration > 0 && effectiveDuration < 15 ? (
                            <div className="flex items-center justify-center space-x-1.5 whitespace-nowrap">
                              <span className="text-amber-800 font-bold">{durationStr}</span>
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs"
                                title="Suspicious short call (< 15s) - click audio to audit pitch"
                              >
                                ⚠️ Short
                              </span>
                            </div>
                          ) : isMismatchRow ? (
                            <div className="flex items-center justify-center space-x-1.5 whitespace-nowrap">
                              <span className="text-red-700 font-bold">{durationStr}</span>
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-red-100 text-red-800 border border-red-300 shadow-2xs"
                                title="Duration mismatch: Call talk time and audio recording length do not match"
                              >
                                ⚠️ Mismatch
                              </span>
                            </div>
                          ) : (
                            <span className="whitespace-nowrap">{durationStr}</span>
                          )}
                        </td>

                        {/* Audio Recording */}
                        <td className={`p-4 text-center whitespace-nowrap ${isSuperAdmin ? '' : 'pr-6'}`}>
                          <AudioCell call={call} idx={idx} canListen={canUserAccessCall(call).canListen} />
                        </td>

                        {/* Super Admin Actions */}
                        {isSuperAdmin && (
                          <td className="p-4 pr-6 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center space-x-1.5">
                              <button
                                onClick={() => openEditCallModal(call)}
                                title="Super Admin: Edit Call Details & Phone Number"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-all cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteCall(call)}
                                title="Super Admin: Delete Call Record & Audio"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-all cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-medium text-slate-700">
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-2">
                <span className="text-slate-500">Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="bg-white border border-slate-200 text-slate-800 font-semibold rounded-lg px-2.5 py-1 focus:outline-none shadow-xs cursor-pointer"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>

              <span className="text-slate-500 font-medium">
                Showing <strong className="text-slate-900">{totalRecords > 0 ? (currentPage - 1) * pageSize + 1 : 0}</strong> to{' '}
                <strong className="text-slate-900">{Math.min(currentPage * pageSize, totalRecords)}</strong> of{' '}
                <strong className="text-slate-900">{totalRecords}</strong> {isRecordingsOnly ? 'recordings' : 'calls'}
              </span>
            </div>

            <div className="flex items-center space-x-1.5">
              <button
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                title="First Page"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>

              <button
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                title="Previous Page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center space-x-1 px-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((pg) => pg === 1 || pg === totalPages || Math.abs(pg - currentPage) <= 1)
                  .map((pg, i, arr) => {
                    const prevPg = arr[i - 1];
                    const showEllipsis = prevPg && pg - prevPg > 1;
                    return (
                      <React.Fragment key={pg}>
                        {showEllipsis && <span className="px-1 text-slate-400 font-bold">...</span>}
                        <button
                          onClick={() => setCurrentPage(pg)}
                          className={`min-w-[32px] h-8 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            currentPage === pg
                              ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/20'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {pg}
                        </button>
                      </React.Fragment>
                    );
                  })}
              </div>

              <button
                onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                disabled={currentPage === totalPages || totalPages === 0}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                title="Next Page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages || totalPages === 0}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                title="Last Page"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Call Quality Coaching & Review Modal */}
        {reviewingCall && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Call Quality Coaching & Review</h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {resolveCounselorName(reviewingCall)} • {reviewingCall.phoneNumber}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewingCall(null)}
                  className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                {/* Star Rating */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Sales Pitch Quality Rating</label>
                  <div className="flex items-center space-x-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setReviewRating(star)}
                        className={`text-2xl transition-transform hover:scale-110 cursor-pointer ${
                          star <= reviewRating ? 'text-amber-400' : 'text-slate-200'
                        }`}
                      >
                        ★
                      </button>
                    ))}
                    <span className="text-xs font-semibold text-slate-500 ml-2">
                      {reviewRating === 5
                        ? '⭐⭐⭐⭐⭐ Excellent'
                        : reviewRating === 4
                        ? '⭐⭐⭐⭐ Good'
                        : reviewRating === 3
                        ? '⭐⭐⭐ Average'
                        : reviewRating === 2
                        ? '⭐⭐ Needs Coaching'
                        : reviewRating === 1
                        ? '⭐ Poor / Malworking'
                        : 'Unrated'}
                    </span>
                  </div>
                </div>

                {/* Quick Tag Pills */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Quick Audit Tags</label>
                  <div className="flex flex-wrap gap-1.5">
                    {['Great Pitch', 'Follow-up Needed', 'Price Objection', 'Rushed / Short', 'Misconduct / Flagged'].map(
                      (tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setReviewNotes((prev) => (prev ? `${prev}, ${tag}` : tag))}
                          className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium border border-slate-200 transition-colors cursor-pointer"
                        >
                          + {tag}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Notes Textarea */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Manager Coaching Notes</label>
                  <textarea
                    rows={3}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Add coaching feedback, notes, or customer response details..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                {/* Bookmark Toggle */}
                <label className="flex items-center space-x-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={reviewBookmark}
                    onChange={(e) => setReviewBookmark(e.target.checked)}
                    className="w-4 h-4 text-brand-600 rounded border-slate-300 focus:ring-brand-500"
                  />
                  <span className="text-xs font-semibold text-slate-700">⭐ Bookmark as exemplary call for team library</span>
                </label>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReviewingCall(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveReview}
                  disabled={savingReview}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-black transition-all shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {savingReview ? 'Saving...' : 'Save Review'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Super Admin: Add Call Log Modal */}
        {isAddCallModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Add Call Log</h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Super Admin Console • Manually Insert Call Record
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddCallModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveNewCall} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Counselor / Agent */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Counselor / Agent</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Shrishti K"
                      value={callFormAgent}
                      onChange={(e) => setCallFormAgent(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>

                  {/* Customer / Lead Name */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Customer / Lead Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Dr. Rajesh Kumar"
                      value={callFormLead}
                      onChange={(e) => setCallFormLead(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                {/* Phone Number */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    required
                    placeholder="+91 99361 67436"
                    value={callFormPhone}
                    onChange={(e) => setCallFormPhone(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-mono text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Channel / Type */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Channel</label>
                    <select
                      value={callFormChannel}
                      onChange={(e) => setCallFormChannel(e.target.value as any)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="CELLULAR">SIM (Cellular)</option>
                      <option value="WHATSAPP">WhatsApp</option>
                      <option value="WHATSAPP_WEB">WhatsApp Web</option>
                    </select>
                  </div>

                  {/* Direction */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Direction</label>
                    <select
                      value={callFormDirection}
                      onChange={(e) => setCallFormDirection(e.target.value as any)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="OUTGOING">Outbound</option>
                      <option value="INCOMING">Inbound</option>
                    </select>
                  </div>

                  {/* Status */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                    <select
                      value={callFormStatus}
                      onChange={(e) => setCallFormStatus(e.target.value as any)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="ANSWERED">Answered</option>
                      <option value="UNANSWERED">Unanswered</option>
                      <option value="MISSED">Missed</option>
                      <option value="REJECTED">Rejected</option>
                    </select>
                  </div>
                </div>

                {/* Duration */}
                {callFormStatus === 'ANSWERED' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Call Duration</label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          value={callFormDurationMin}
                          onChange={(e) => setCallFormDurationMin(e.target.value)}
                          className="w-full bg-transparent text-xs font-semibold text-slate-900 outline-none"
                        />
                        <span className="text-xs text-slate-500 font-medium">Minutes</span>
                      </div>
                      <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={callFormDurationSec}
                          onChange={(e) => setCallFormDurationSec(e.target.value)}
                          className="w-full bg-transparent text-xs font-semibold text-slate-900 outline-none"
                        />
                        <span className="text-xs text-slate-500 font-medium">Seconds</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Date & Time */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Call Date & Time</label>
                  <input
                    type="datetime-local"
                    value={callFormStartTime}
                    onChange={(e) => setCallFormStartTime(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                  />
                </div>

                {/* Disposition & Notes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Disposition / Course</label>
                    <input
                      type="text"
                      placeholder="e.g. NCLEX-RN Inquiry"
                      value={callFormDisposition}
                      onChange={(e) => setCallFormDisposition(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Team / Department</label>
                    <input
                      type="text"
                      placeholder="e.g. Delhi Team"
                      value={callFormTeam}
                      onChange={(e) => setCallFormTeam(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Call Notes (Optional)</label>
                  <textarea
                    rows={2}
                    placeholder="Details about discussion or outcome..."
                    value={callFormNotes}
                    onChange={(e) => setCallFormNotes(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsAddCallModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingCallAction}
                    className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-black transition-all shadow-sm cursor-pointer disabled:opacity-50 flex items-center space-x-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{savingCallAction ? 'Creating Call...' : 'Create Call Log'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Super Admin: Edit Call Log Modal (Edit Phone Number, Lead, Agent, Duration, Status) */}
        {isEditCallModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Edit Call Log & Phone Number</h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Super Admin Console • Modify Call Record & Assigned Number
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditCallModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEditCall} className="space-y-4 text-xs">
                {/* Phone Number (Primary field to edit) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Phone Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="+91 99361 67436"
                    value={callFormPhone}
                    onChange={(e) => setCallFormPhone(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">Super Admin can edit/correct any phone number directly.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Counselor / Agent */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Counselor / Agent</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Shrishti K"
                      value={callFormAgent}
                      onChange={(e) => setCallFormAgent(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>

                  {/* Customer / Lead Name */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Customer / Lead Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Dr. Rajesh Kumar"
                      value={callFormLead}
                      onChange={(e) => setCallFormLead(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Channel / Type */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Channel</label>
                    <select
                      value={callFormChannel}
                      onChange={(e) => setCallFormChannel(e.target.value as any)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="CELLULAR">SIM (Cellular)</option>
                      <option value="WHATSAPP">WhatsApp</option>
                      <option value="WHATSAPP_WEB">WhatsApp Web</option>
                    </select>
                  </div>

                  {/* Direction */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Direction</label>
                    <select
                      value={callFormDirection}
                      onChange={(e) => setCallFormDirection(e.target.value as any)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="" disabled>Unknown</option>
                      <option value="OUTGOING">Outbound</option>
                      <option value="INCOMING">Inbound</option>
                    </select>
                  </div>

                  {/* Status */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                    <select
                      value={callFormStatus}
                      onChange={(e) => setCallFormStatus(e.target.value as any)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="ANSWERED">Answered</option>
                      <option value="UNANSWERED">Unanswered</option>
                      <option value="MISSED">Missed</option>
                      <option value="REJECTED">Rejected</option>
                    </select>
                  </div>
                </div>

                {/* Duration */}
                {callFormStatus === 'ANSWERED' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Call Duration</label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          value={callFormDurationMin}
                          onChange={(e) => setCallFormDurationMin(e.target.value)}
                          className="w-full bg-transparent text-xs font-semibold text-slate-900 outline-none"
                        />
                        <span className="text-xs text-slate-500 font-medium">Minutes</span>
                      </div>
                      <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={callFormDurationSec}
                          onChange={(e) => setCallFormDurationSec(e.target.value)}
                          className="w-full bg-transparent text-xs font-semibold text-slate-900 outline-none"
                        />
                        <span className="text-xs text-slate-500 font-medium">Seconds</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Date & Time */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Call Date & Time</label>
                  <input
                    type="datetime-local"
                    value={callFormStartTime}
                    onChange={(e) => setCallFormStartTime(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                  />
                </div>

                {/* Disposition & Notes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Disposition / Course</label>
                    <input
                      type="text"
                      placeholder="e.g. NCLEX-RN Inquiry"
                      value={callFormDisposition}
                      onChange={(e) => setCallFormDisposition(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Team / Department</label>
                    <input
                      type="text"
                      placeholder="e.g. Delhi Team"
                      value={callFormTeam}
                      onChange={(e) => setCallFormTeam(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Call Notes</label>
                  <textarea
                    rows={2}
                    placeholder="Details about discussion or outcome..."
                    value={callFormNotes}
                    onChange={(e) => setCallFormNotes(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsEditCallModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingCallAction}
                    className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-black transition-all shadow-sm cursor-pointer disabled:opacity-50 flex items-center space-x-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savingCallAction ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function SalestrailCallsPage() {
  return (
    <Suspense fallback={<div className="flex h-screen bg-[#f8fafc] text-slate-900 font-sans"><main className="flex-1 p-8">Loading calls...</main></div>}>
      <SalestrailCallsInner />
    </Suspense>
  );
}
