/**
 * RecordHub WhatsApp Web Call Tracker - Background Service Worker
 * 
 * Handles:
 * - Communication between content script <-> popup <-> backend API
 * - Tab audio capture for WhatsApp Web call recording
 * - Offscreen document management for MediaRecorder
 * - Call data sync to RecordHub backend via batch-sync API
 */

// ─── In-Flight Guards (Persistent state lives in chrome.storage.local + IndexedDB) ─
const uploadingCallIds = new Set();
const finalizePromises = new Map();
const pendingResyncCallIds = new Set();

function getAppVersionLabel() {
  try {
    const v = chrome?.runtime?.getManifest?.()?.version;
    return `Extension-v${v || '1.0.8'}`;
  } catch {
    return 'Extension-v1.0.8';
  }
}

async function checkWhatsappTabStatus() {
  try {
    if (!chrome?.tabs?.query) return { openTabs: 0, staleTabs: 0, staleTabIds: [] };
    const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
    const staleTabIds = [];
    for (const tab of tabs) {
      if (!tab.id) continue;
      const alive = await new Promise((resolve) => {
        try {
          chrome.tabs.sendMessage(tab.id, { type: 'RECORDHUB_PING' }, (resp) => {
            if (chrome.runtime.lastError || !resp?.ok) resolve(false);
            else resolve(true);
          });
        } catch {
          resolve(false);
        }
      });
      if (!alive) staleTabIds.push(tab.id);
    }
    if (chrome?.action?.setBadgeText) {
      await chrome.action.setBadgeText({ text: staleTabIds.length > 0 ? '!' : '' }).catch(() => {});
      if (staleTabIds.length > 0 && chrome.action.setBadgeBackgroundColor) {
        await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' }).catch(() => {});
      }
    }
    return { openTabs: tabs.length, staleTabs: staleTabIds.length, staleTabIds };
  } catch {
    return { openTabs: 0, staleTabs: 0, staleTabIds: [] };
  }
}

function getBrowserInfo() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  if (ua.includes('Edg/')) return { code: 'EDGE', label: 'Edge' };
  if (ua.includes('OPR/') || ua.includes('Opera')) return { code: 'OPERA', label: 'Opera' };
  if (ua.includes('Brave')) return { code: 'BRAVE', label: 'Brave' };
  if (ua.includes('Chrome/')) return { code: 'CHROME', label: 'Chrome' };
  return { code: 'BROWSER', label: 'Browser' };
}

async function dataUrlToBlob(dataUrl, fallbackMime = 'audio/webm') {
  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx !== -1) {
      const header = dataUrl.slice(5, commaIdx);
      const isBase64 = header.includes(';base64');
      const mime = header.split(';')[0] || fallbackMime;
      if (isBase64) {
        const b64 = dataUrl.slice(commaIdx + 1);
        const binaryStr = atob(b64);
        const len = binaryStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        return new Blob([bytes], { type: mime });
      }
    }
  }
  const res = await fetch(dataUrl);
  return await res.blob();
}

// ─── IndexedDB Audio Queue (Survives MV3 Service Worker Suspension) ──────────
const AUDIO_DB_NAME = 'RecordHubAudioDB';
const AUDIO_STORE_NAME = 'audio_queue';

function openAudioDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AUDIO_DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
        db.createObjectStore(AUDIO_STORE_NAME, { keyPath: 'callId' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try { db.close(); } catch (_) {}
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

async function withAudioDb(mode, executor) {
  const db = await openAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE_NAME, mode);
      let reqResult;
      const req = executor(tx.objectStore(AUDIO_STORE_NAME));
      if (req && typeof req === 'object' && 'onsuccess' in req) {
        req.onsuccess = () => { reqResult = req.result; };
        req.onerror = () => reject(req.error);
      }
      tx.oncomplete = () => resolve(reqResult);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  } finally {
    try { db.close(); } catch (_) {}
  }
}

async function saveAudioToDb(record) {
  return withAudioDb('readwrite', (store) => store.put(record));
}

async function getAudioFromDb(callId) {
  const rec = await withAudioDb('readonly', (store) => store.get(callId));
  return rec || null;
}

async function getAllPendingAudio() {
  const rows = await withAudioDb('readonly', (store) => store.getAll());
  return rows || [];
}

async function deleteAudioFromDb(callId) {
  return withAudioDb('readwrite', (store) => store.delete(callId));
}

function reconstructAudioBlob(audioRecord) {
  if (!audioRecord) return null;
  const mime = audioRecord.mimeType || 'audio/webm';
  if (audioRecord.arrayBuffer) {
    return new Blob([audioRecord.arrayBuffer], { type: mime });
  }
  if (audioRecord.blob && typeof audioRecord.blob.size === 'number' && audioRecord.blob.size > 0) {
    return audioRecord.blob;
  }
  return null;
}

// ─── Persistent Active Calls Map (Survives MV3 Service Worker Suspension) ────
async function getCallsById() {
  const res = await chrome.storage.local.get('recordhub_calls_by_id');
  return res.recordhub_calls_by_id || {};
}

async function saveCallById(callId, callData) {
  if (!callId) return;
  const map = await getCallsById();
  map[callId] = { ...(map[callId] || {}), ...callData, idempotencyKey: callId };
  // Prune oldest entries if > 50
  const keys = Object.keys(map);
  if (keys.length > 50) {
    keys.sort((a, b) => new Date(map[a].startTime || 0) - new Date(map[b].startTime || 0));
    for (let i = 0; i < keys.length - 50; i++) {
      delete map[keys[i]];
    }
  }
  await chrome.storage.local.set({ recordhub_calls_by_id: map });
}

async function getCallById(callId) {
  if (!callId) return null;
  const map = await getCallsById();
  return map[callId] || null;
}

async function getCurrentActiveCall() {
  const res = await chrome.storage.local.get('recordhub_current_call_id');
  const currentId = res.recordhub_current_call_id;
  if (!currentId) return null;
  const call = await getCallById(currentId);
  return call && call.status === 'IN_PROGRESS' ? call : null;
}

function getAuthHeaders(config, includeJson = true) {
  const headers = { 'X-Client-Type': 'extension' };
  if (includeJson) headers['Content-Type'] = 'application/json';
  if (config && config.accessToken) {
    headers['Authorization'] = `Bearer ${config.accessToken}`;
  }
  return headers;
}

/**
 * Extension requests always authenticate via Bearer token without sending/storing
 * browser cookies, so logging in as a counselor never overwrites the web Admin cookie.
 */
function extensionApiFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    credentials: 'omit',
  });
}

// ─── Config Defaults ─────────────────────────────────────────────────────────
const DEFAULT_CONFIG = {
  serverUrl: '',
  counselorEmail: '',
  counselorName: '',
  deviceId: 'CHROME-WHATSAPP-WEB',
  autoRecord: true,
  isLoggedIn: false,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function trackExtensionActivity(config, action, actionCategory, description, details = {}) {
  try {
    if (!config || !config.serverUrl || !config.counselorEmail) return;
    const browser = getBrowserInfo();
    extensionApiFetch(`${config.serverUrl}/api/v1/activity`, {
      method: 'POST',
      headers: getAuthHeaders(config),
      body: JSON.stringify({
        userEmail: config.counselorEmail,
        userName: config.counselorName || undefined,
        action,
        actionCategory,
        description,
        path: '/extension/whatsapp-web',
        device: `${browser.label} Extension`,
        details,
      }),
    }).catch(() => {});
  } catch (_) {}
}

async function getConfig() {
  const result = await chrome.storage.local.get('recordhub_config');
  return { ...DEFAULT_CONFIG, ...(result.recordhub_config || {}) };
}

async function saveConfig(config) {
  await chrome.storage.local.set({ recordhub_config: config });
}

function generateIdempotencyKey(phoneNumber) {
  const now = new Date();
  const ts = now.toISOString().replace(/\D/g, '').slice(0, 14);
  const cleanPhone = (phoneNumber || 'UNKNOWN').replace(/\D/g, '').slice(-10) || 'UNKNOWN';
  return `WA_WEB_${cleanPhone}_${ts}_${Math.random().toString(36).slice(2, 6)}`;
}

function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function stripPhoneDecorators(val) {
  return String(val || '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/^tel:/i, '')
    .replace(/@(?:c\.us|s\.whatsapp\.net|lid|g\.us|broadcast)$/i, '')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, '')
    .trim();
}

function isPhoneNumberLike(val) {
  const s = stripPhoneDecorators(val);
  if (!s || /^(?:ic|wds)[-_]/i.test(s)) return false;
  if (/[a-zA-Z]/.test(s)) return false;
  const digits = s.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function isPlaceholderContactName(val) {
  const s = String(val || '').trim().toLowerCase();
  return !s ||
    s === 'whatsapp contact' ||
    s === 'incoming call' ||
    s === 'contact' ||
    s === 'unknown' ||
    /^(?:ic|wds)[-_]/i.test(s);
}

/**
 * Keeps phoneNumber strictly numeric (or empty string) and marks unsaved callers as 'Unknown'.
 */
function normalizeContactIdentity(rawPhone, rawName) {
  const p = stripPhoneDecorators(rawPhone);
  const n = String(rawName || '').trim();

  let phoneNumber = '';
  if (isPhoneNumberLike(p)) {
    phoneNumber = p;
  } else if (isPhoneNumberLike(n)) {
    phoneNumber = stripPhoneDecorators(n);
  }

  let leadName = 'Unknown';
  if (n && !isPlaceholderContactName(n) && !isPhoneNumberLike(n)) {
    leadName = n;
  }

  return { phoneNumber, leadName };
}

const CONTACT_PHONE_CACHE_KEY = 'recordhub_contact_phones';

function normalizeContactCacheKey(name) {
  const s = String(name || '').replace(/\s+/g, ' ').trim();
  if (!s || isPlaceholderContactName(s) || isPhoneNumberLike(s)) return '';
  return s.toLowerCase();
}

async function rememberContactPhone(name, phone) {
  const key = normalizeContactCacheKey(name);
  const cleanPhone = stripPhoneDecorators(phone);
  if (!key || !isPhoneNumberLike(cleanPhone)) return;
  try {
    const res = await chrome.storage.local.get(CONTACT_PHONE_CACHE_KEY);
    const cache = { ...(res[CONTACT_PHONE_CACHE_KEY] || {}) };
    if (cache[key] === cleanPhone) return;
    cache[key] = cleanPhone;
    const keys = Object.keys(cache);
    if (keys.length > 500) {
      delete cache[keys[0]];
    }
    await chrome.storage.local.set({ [CONTACT_PHONE_CACHE_KEY]: cache });
  } catch (_) {}
}

async function lookupCachedContactPhone(name) {
  const key = normalizeContactCacheKey(name);
  if (!key) return '';
  try {
    const res = await chrome.storage.local.get(CONTACT_PHONE_CACHE_KEY);
    const cached = res[CONTACT_PHONE_CACHE_KEY]?.[key] || '';
    return isPhoneNumberLike(cached) ? cached : '';
  } catch {
    return '';
  }
}

async function resolveContactWithCache(rawPhone, rawName) {
  const normalized = normalizeContactIdentity(rawPhone, rawName);
  if (!normalized.phoneNumber && normalized.leadName !== 'Unknown') {
    const cachedPhone = await lookupCachedContactPhone(normalized.leadName);
    if (cachedPhone) {
      normalized.phoneNumber = cachedPhone;
    }
  } else if (normalized.phoneNumber && normalized.leadName !== 'Unknown') {
    await rememberContactPhone(normalized.leadName, normalized.phoneNumber);
  }
  return normalized;
}

// ─── Call Log Storage ────────────────────────────────────────────────────────

async function getCallLog() {
  const result = await chrome.storage.local.get('recordhub_call_log');
  return result.recordhub_call_log || [];
}

async function addCallToLog(callData) {
  const log = await getCallLog();
  log.unshift(callData);
  // Keep only last 200 calls in local storage
  if (log.length > 200) log.length = 200;
  await chrome.storage.local.set({ recordhub_call_log: log });
}

async function updateCallInLog(idempotencyKey, updates) {
  const log = await getCallLog();
  const idx = log.findIndex(c => c.idempotencyKey === idempotencyKey);
  if (idx !== -1) {
    log[idx] = { ...log[idx], ...updates };
    await chrome.storage.local.set({ recordhub_call_log: log });
  }
}

// ─── Pending Sync Queue ─────────────────────────────────────────────────────

async function getPendingSync() {
  const result = await chrome.storage.local.get('recordhub_pending_sync');
  return result.recordhub_pending_sync || [];
}

async function addToPendingSync(callEvent) {
  if (!callEvent || !callEvent.idempotencyKey) return;
  const pending = await getPendingSync();
  const idx = pending.findIndex((p) => p.idempotencyKey === callEvent.idempotencyKey);
  if (idx !== -1) {
    pending[idx] = { ...pending[idx], ...callEvent };
  } else {
    pending.push(callEvent);
  }
  await chrome.storage.local.set({ recordhub_pending_sync: pending });
}

async function removeFromPendingSync(idempotencyKey) {
  if (!idempotencyKey) return;
  const pending = await getPendingSync();
  const filtered = pending.filter((p) => p.idempotencyKey !== idempotencyKey);
  await chrome.storage.local.set({ recordhub_pending_sync: filtered });
}

async function clearPendingSync() {
  await chrome.storage.local.set({ recordhub_pending_sync: [] });
}

// ─── Backend API Sync ────────────────────────────────────────────────────────

async function syncCallToBackend(callEvent) {
  const config = await getConfig();
  if (!config.serverUrl || !config.counselorEmail) {
    console.warn('[RecordHub] Server URL or counselor email not configured. Queuing for later sync.');
    await addToPendingSync(callEvent);
    return { queued: true };
  }

  try {
    const browser = getBrowserInfo();
    const batchPayload = {
      callEvents: [callEvent],
      completedRecordingIds: [],
      appVersion: getAppVersionLabel(),
      deviceModel: `WhatsApp Web (${browser.label})`,
      androidVersion: navigator.userAgent,
    };

    const response = await extensionApiFetch(`${config.serverUrl}/api/v1/calls/batch-sync`, {
      method: 'POST',
      headers: getAuthHeaders(config),
      body: JSON.stringify(batchPayload),
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error('[RecordHub] Sync failed:', response.status, errBody);
      await addToPendingSync(callEvent);
      return { error: true, status: response.status };
    }

    const result = await response.json();
    console.log('[RecordHub] Call synced successfully:', result);

    trackExtensionActivity(
      config,
      'EXTENSION_SYNC',
      'CALLS',
      `Synced WhatsApp call (${callEvent.phoneNumber || 'Unknown'}, ${callEvent.duration || 0}s)`,
      { idempotencyKey: callEvent.idempotencyKey, duration: callEvent.duration || 0 }
    );

    // Remove from pending queue since sync succeeded
    if (callEvent.idempotencyKey) {
      await removeFromPendingSync(callEvent.idempotencyKey);
    }

    // If there's a recording to upload and we got presigned URLs, handle it
    if (result.uploadUrls && result.uploadUrls.length > 0) {
      return { synced: true, uploadUrls: result.uploadUrls };
    }

    return { synced: true, result };
  } catch (err) {
    console.error('[RecordHub] Network error during sync:', err);
    await addToPendingSync(callEvent);
    return { error: true, message: err.message };
  }
}

async function syncPendingCalls() {
  const config = await getConfig();
  if (!config.serverUrl || !config.counselorEmail) return;

  const pending = await getPendingSync();
  if (pending.length === 0) return;

  try {
    const sanitizedPending = pending.map((p) => {
      const isAns = (p.durationSeconds && p.durationSeconds > 0) || Boolean(p.endTime);
      return {
        ...p,
        counselorEmail: p.counselorEmail || config.counselorEmail,
        agentName: p.agentName || config.counselorName,
        deviceId: p.deviceId || config.deviceId,
        status: isAns ? 'ANSWERED' : (p.status || 'ANSWERED'),
      };
    });

    const browser = getBrowserInfo();
    const batchPayload = {
      callEvents: sanitizedPending,
      completedRecordingIds: [],
      appVersion: getAppVersionLabel(),
      deviceModel: `WhatsApp Web (${browser.label})`,
      androidVersion: navigator.userAgent,
    };

    const response = await extensionApiFetch(`${config.serverUrl}/api/v1/calls/batch-sync`, {
      method: 'POST',
      headers: getAuthHeaders(config),
      body: JSON.stringify(batchPayload),
    });

    if (response.ok) {
      await clearPendingSync();
      console.log(`[RecordHub] Synced ${pending.length} pending calls.`);
      trackExtensionActivity(
        config,
        'EXTENSION_SYNC',
        'CALLS',
        `Synced ${pending.length} pending WhatsApp call(s)`,
        { count: pending.length }
      );
    } else if (response.status === 401) {
      console.warn('[RecordHub] Pending sync paused: 401 authentication required. Keeping queue intact.');
    } else if (response.status >= 400 && response.status < 500) {
      console.warn(`[RecordHub] Pending sync rejected with status ${response.status}. Clearing invalid pending items.`);
      await clearPendingSync();
    } else {
      console.warn(`[RecordHub] Pending sync server error ${response.status}. Will retry.`);
    }
  } catch (err) {
    console.error('[RecordHub] Failed to sync pending calls:', err);
  }
}

// ─── Audio Recording Upload & Retry (IndexedDB + Presigned S3/MinIO) ────────

async function uploadAudioForCall(callId) {
  if (!callId || uploadingCallIds.has(callId)) return false;
  const config = await getConfig();
  if (!config.serverUrl || !config.isLoggedIn) return false;
  if (config.autoRecord === false) return false;

  const audioRecord = await getAudioFromDb(callId);
  const audioBlob = reconstructAudioBlob(audioRecord);
  if (!audioRecord || !audioBlob || audioBlob.size === 0) {
    if (audioRecord) {
      await deleteAudioFromDb(callId).catch(() => {});
    }
    return false;
  }

  uploadingCallIds.add(callId);
  try {
    // Ensure call metadata has finished syncing to MongoDB before linking recording
    if (finalizePromises.has(callId)) {
      await finalizePromises.get(callId).catch(() => {});
    }

    const detectedMime = audioRecord.mimeType || audioBlob.type || 'audio/webm';
    let callData = (await getCallById(callId)) || {};

    if (!callData.synced) {
      await finalizeCallMetadata({
        idempotencyKey: callId,
        phoneNumber: callData.phoneNumber || 'WhatsApp Contact',
        leadName: callData.leadName || callData.phoneNumber || 'WhatsApp Contact',
        direction: callData.direction || 'INCOMING',
        startTime: callData.startTime || audioRecord.createdAt || new Date().toISOString(),
        endTime: callData.endTime || audioRecord.createdAt || new Date().toISOString(),
        durationSeconds: Math.max(1, callData.durationSeconds || 0),
        counselorEmail: callData.counselorEmail || config.counselorEmail,
        agentName: callData.agentName || config.counselorName,
        wasConnected: true,
      });
      callData = (await getCallById(callId)) || callData;
    }

    console.log(`[RecordHub] 🎙️ Uploading audio for ${callId} (${audioBlob.size} bytes, ${detectedMime})...`);

    // 1. Initiate upload to get presigned URL + recordingId
    const initiateRes = await extensionApiFetch(`${config.serverUrl}/api/v1/recordings/upload-initiate`, {
      method: 'POST',
      headers: getAuthHeaders(config),
      body: JSON.stringify({
        callId,
        fileSizeBytes: audioBlob.size,
        mimeType: detectedMime,
        durationSeconds: callData.durationSeconds || 0,
        deviceId: config.deviceId,
        counselorEmail: callData.counselorEmail || config.counselorEmail,
        agentName: callData.agentName || config.counselorName,
      }),
    });

    if (initiateRes.status === 401) {
      console.warn(`[RecordHub] Upload initiate 401 for ${callId}; keeping audio in IndexedDB for retry after login.`);
      await saveAudioToDb({
        ...audioRecord,
        attempts: (audioRecord.attempts || 0) + 1,
        lastError: 'Unauthorized (401) — re-login required',
        lastAttemptAt: new Date().toISOString(),
      }).catch(() => {});
      return false;
    }

    if (!initiateRes.ok) {
      console.error(`[RecordHub] Upload initiate failed for ${callId}:`, initiateRes.status);
      const errText = `Upload initiate rejected (${initiateRes.status})`;
      if (initiateRes.status >= 400 && initiateRes.status < 500 && initiateRes.status !== 404 && initiateRes.status !== 409) {
        await markCallAudioFailed(callId, errText, audioRecord.audioDiagnostics);
        await deleteAudioFromDb(callId).catch(() => {});
      } else {
        await saveAudioToDb({
          ...audioRecord,
          attempts: (audioRecord.attempts || 0) + 1,
          lastError: errText,
          lastAttemptAt: new Date().toISOString(),
        }).catch(() => {});
        chrome.alarms.create('retry-audio-now', { delayInMinutes: 0.5 });
      }
      return false;
    }

    const { presignedPutUrl, recordingId, s3Key, fallbackUploadUrl } = await initiateRes.json();
    const audioUrl = `/api/v1/recordings/${recordingId}/audio`;

    // 2. PUT audio directly to MinIO / AWS S3 presigned URL (no Authorization header on S3 SigV4 URLs)
    let uploadOk = false;
    try {
      const uploadRes = await fetch(presignedPutUrl, {
        method: 'PUT',
        headers: { 'Content-Type': detectedMime },
        body: audioBlob,
      });
      if (uploadRes.ok) {
        uploadOk = true;
        console.log(`[RecordHub] ✅ Direct S3/MinIO PUT succeeded for ${s3Key}`);
      } else {
        console.warn(`[RecordHub] Direct S3/MinIO PUT returned ${uploadRes.status}, trying fallback...`);
      }
    } catch (s3Err) {
      console.warn('[RecordHub] Direct S3/MinIO PUT network error, trying fallback:', s3Err);
    }

    // 2b. Server fallback if direct S3 PUT failed
    if (!uploadOk && fallbackUploadUrl) {
      try {
        const fbRes = await extensionApiFetch(fallbackUploadUrl, {
          method: 'PUT',
          headers: {
            ...getAuthHeaders(config, false),
            'Content-Type': detectedMime,
            'X-Call-Id': callId,
          },
          body: audioBlob,
        });
        if (fbRes.ok) {
          uploadOk = true;
          console.log('[RecordHub] ✅ Server fallback upload succeeded!');
        } else {
          console.error('[RecordHub] Server fallback upload failed:', fbRes.status);
        }
      } catch (fbErr) {
        console.error('[RecordHub] Server fallback upload error:', fbErr);
      }
    }

    if (!uploadOk) {
      const putErr = 'Both direct S3/MinIO PUT and fallback upload failed';
      await saveAudioToDb({
        ...audioRecord,
        attempts: (audioRecord.attempts || 0) + 1,
        lastError: putErr,
        lastAttemptAt: new Date().toISOString(),
      }).catch(() => {});
      trackExtensionActivity(
        config,
        'EXTENSION_UPLOAD_FAILED',
        'RECORDING',
        `Audio PUT failed for ${callId}`,
        { callId, step: 'put', error: putErr }
      );
      chrome.alarms.create('retry-audio-now', { delayInMinutes: 0.5 });
      return false;
    }

    // 3. Confirm upload completion ONCE and verify backend linked & verified S3/MinIO object
    const completeRes = await extensionApiFetch(`${config.serverUrl}/api/v1/recordings/upload-complete`, {
      method: 'POST',
      headers: getAuthHeaders(config),
      body: JSON.stringify({ recordingId, callId, s3Key }),
    });

    if (!completeRes.ok) {
      const compErr = `upload-complete failed (${completeRes.status})`;
      console.error(`[RecordHub] ${compErr} for ${callId}; keeping in IndexedDB for retry.`);
      if (completeRes.status === 409) {
        // Call document wasn't in DB yet — ensure synced flag resets so next retry re-syncs metadata
        await saveCallById(callId, { synced: false });
      }
      await saveAudioToDb({
        ...audioRecord,
        attempts: (audioRecord.attempts || 0) + 1,
        lastError: compErr,
        lastAttemptAt: new Date().toISOString(),
      }).catch(() => {});
      trackExtensionActivity(
        config,
        'EXTENSION_UPLOAD_FAILED',
        'RECORDING',
        `Audio upload-complete failed for ${callId}: ${compErr}`,
        { callId, step: 'complete', status: completeRes.status, s3Key }
      );
      chrome.alarms.create('retry-audio-now', { delayInMinutes: 0.5 });
      return false;
    }

    // 4. Success: remove Blob from IndexedDB and mark call COMPLETED locally
    await deleteAudioFromDb(callId);
    await saveCallById(callId, {
      recordingStatus: 'COMPLETED',
      s3Key,
      audioUrl,
      diagnosticReason: null,
    });
    await updateCallInLog(callId, {
      recordingStatus: 'COMPLETED',
      s3Key,
      audioUrl,
      diagnosticReason: null,
    });

    chrome.runtime.sendMessage({
      type: 'CALL_STATE_UPDATE',
      call: { ...callData, idempotencyKey: callId, recordingStatus: 'COMPLETED', s3Key, audioUrl },
      state: 'ended',
    }).catch(() => {});

    console.log(`[RecordHub] 🎉 Recording confirmed & linked for ${callId}: ${s3Key}`);
    return true;
  } catch (err) {
    console.error(`[RecordHub] Audio upload error for ${callId}:`, err);
    return false;
  } finally {
    uploadingCallIds.delete(callId);
  }
}

async function processPendingAudioQueue() {
  try {
    const items = await getAllPendingAudio();
    for (const item of items) {
      if (item && item.callId) {
        await uploadAudioForCall(item.callId);
      }
    }
  } catch (err) {
    console.error('[RecordHub] Error processing pending audio queue:', err);
  }
}

async function markCallAudioFailed(callId, reason, diagnostics = null, debugLogs = null) {
  if (!callId) return;
  const resolvedReason = reason || 'Audio capture failed';
  const existing = await getCallById(callId);
  if (existing?.recordingStatus === 'COMPLETED') return;

  await saveCallById(callId, {
    recordingStatus: 'FAILED',
    diagnosticReason: resolvedReason,
    ...(diagnostics ? { audioDiagnostics: diagnostics } : {}),
  });
  await updateCallInLog(callId, {
    recordingStatus: 'FAILED',
    diagnosticReason: resolvedReason,
    ...(diagnostics ? { audioDiagnostics: diagnostics } : {}),
  });

  if (existing && existing.status !== 'IN_PROGRESS') {
    await finalizeCallMetadata({
      ...existing,
      recordingStatus: 'FAILED',
      diagnosticReason: resolvedReason,
    }).catch(() => {});
  }

  const config = await getConfig();
  trackExtensionActivity(
    config,
    'EXTENSION_RECORDING_FAILED',
    'RECORDING',
    `Recording failed for ${callId}: ${resolvedReason}`,
    {
      callId,
      reason: resolvedReason,
      diagnostics: diagnostics || existing?.audioDiagnostics || null,
      debugLogs: Array.isArray(debugLogs) ? debugLogs.slice(-15) : undefined,
    }
  );
}

async function persistAndUploadRecording(payload) {
  const sources = payload.attachedSources || [];
  const callId = payload.callId || (await getCurrentActiveCall())?.idempotencyKey;
  console.log(`[RecordHub Background] 📥 Received audio for ${callId || 'UNKNOWN'}. Sources: [${sources.join(', ')}]`);
  if (payload.debugLogs) {
    chrome.storage.local.set({ recordhub_last_call_logs: payload.debugLogs }).catch(() => {});
  }
  if (!payload.audioDataUrl || !callId) {
    return { success: false, callId, reason: !callId ? 'Missing callId' : 'No audio data' };
  }

  const config = await getConfig();
  if (config.autoRecord === false) {
    return { success: false, callId, reason: 'Auto-record disabled in extension policy' };
  }

  const audioBlob = await dataUrlToBlob(payload.audioDataUrl, payload.mimeType || 'audio/webm');
  const arrayBuffer = await audioBlob.arrayBuffer();
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    return { success: false, callId, reason: 'Decoded audio ArrayBuffer is empty (0 bytes)' };
  }

  const resolvedMime = payload.mimeType || audioBlob.type || 'audio/webm';
  console.log(`[RecordHub Background] 📦 Persisting audio ArrayBuffer in IndexedDB for ${callId} (${arrayBuffer.byteLength} bytes).`);

  await saveAudioToDb({
    callId,
    arrayBuffer,
    mimeType: resolvedMime,
    size: arrayBuffer.byteLength,
    attachedSources: sources,
    audioDiagnostics: payload.audioDiagnostics || null,
    attempts: 0,
    createdAt: new Date().toISOString(),
  });

  // Safety net alarm in case service worker suspends during an active upload
  chrome.alarms.create('retry-audio-now', { delayInMinutes: 0.5 });

  const existingCall = await getCallById(callId);
  if (existingCall?.recordingStatus !== 'COMPLETED') {
    await saveCallById(callId, {
      recordingStatus: 'PENDING_UPLOAD',
      diagnosticReason: null,
      audioDiagnostics: payload.audioDiagnostics || null,
    });
    await updateCallInLog(callId, {
      recordingStatus: 'PENDING_UPLOAD',
      diagnosticReason: null,
      audioDiagnostics: payload.audioDiagnostics || null,
    });
  }

  // Trigger upload immediately in background (audio is already safe in IndexedDB)
  const uploadPromise = uploadAudioForCall(callId).catch((err) => {
    console.error('[RecordHub Background] Async upload error:', err);
    return false;
  });

  return { success: true, persisted: true, callId, uploadPromise };
}

// ─── Post-Call Metadata Finalization ─────────────────────────────────────────

async function finalizeCallMetadata(completedCall) {
  if (!completedCall || !completedCall.idempotencyKey) return;
  const callId = completedCall.idempotencyKey;

  if (finalizePromises.has(callId)) {
    pendingResyncCallIds.add(callId);
    return await finalizePromises.get(callId);
  }

  const workPromise = (async () => {
    const config = await getConfig();
    const stored = (await getCallById(callId)) || {};
    const existingAudio = await getAudioFromDb(callId).catch(() => null);
    const durationSec = Math.max(0, completedCall.durationSeconds || stored.durationSeconds || 0);
    const wasConnected = Boolean(completedCall.wasConnected || stored.wasConnected);
    const alreadyCompleted = stored.recordingStatus === 'COMPLETED' && Boolean(stored.audioUrl);
    const alreadyFailed = stored.recordingStatus === 'FAILED' || completedCall.recordingStatus === 'FAILED';

    const expectAudio = Boolean(
      config.autoRecord && !alreadyFailed && (alreadyCompleted || existingAudio || durationSec > 0 || wasConnected)
    );
    const detectedMime = existingAudio?.mimeType || 'audio/webm';
    const finalStatus = (durationSec > 0 || wasConnected || alreadyCompleted || existingAudio) ? 'ANSWERED' : 'UNANSWERED';

    const resolvedRecordingStatus = alreadyCompleted
      ? 'COMPLETED'
      : (alreadyFailed ? 'FAILED' : (expectAudio ? 'PENDING_UPLOAD' : 'NONE'));

    const normalizedId = await resolveContactWithCache(
      completedCall.phoneNumber || stored.phoneNumber,
      completedCall.leadName || stored.leadName
    );
    const payloadCall = {
      organizationId: config.organizationId || '65c1f0000000000000000001',
      idempotencyKey: callId,
      phoneNumber: normalizedId.phoneNumber,
      leadName: normalizedId.leadName,
      direction: completedCall.direction || stored.direction || 'INCOMING',
      status: finalStatus,
      channel: 'WHATSAPP_WEB',
      disposition: 'WhatsApp Web Call',
      startTime: completedCall.startTime || stored.startTime,
      endTime: completedCall.endTime || stored.endTime || new Date().toISOString(),
      durationSeconds: durationSec,
      deviceId: config.deviceId,
      counselorEmail: config.counselorEmail || completedCall.counselorEmail || stored.counselorEmail,
      agentName: config.counselorName || completedCall.agentName || stored.agentName,
      isPrivate: false,
      simSlot: 0,
      hasRecording: expectAudio,
      mimeType: detectedMime,
      recordingStatus: resolvedRecordingStatus,
      ...(alreadyCompleted ? { s3Key: stored.s3Key, audioUrl: stored.audioUrl } : {}),
      ...(alreadyFailed && (completedCall.diagnosticReason || stored.diagnosticReason)
        ? { diagnosticReason: completedCall.diagnosticReason || stored.diagnosticReason }
        : {}),
    };

    console.log(`[RecordHub] 📡 Syncing call ${callId} (${durationSec}s, status: ${finalStatus}, recStatus: ${resolvedRecordingStatus})...`);
    const syncResult = await syncCallToBackend(payloadCall);
    const isSynced = Boolean(!syncResult?.error && !syncResult?.queued);

    await saveCallById(callId, {
      ...payloadCall,
      wasConnected,
      synced: isSynced,
    });
    await updateCallInLog(callId, {
      status: payloadCall.status,
      direction: payloadCall.direction,
      durationSeconds: payloadCall.durationSeconds,
      endTime: payloadCall.endTime,
      recordingStatus: payloadCall.recordingStatus,
      synced: isSynced,
    });

    return { synced: isSynced, existingAudio: Boolean(existingAudio) };
  })();

  finalizePromises.set(callId, workPromise);
  try {
    const res = await workPromise;
    if (res?.existingAudio) {
      await uploadAudioForCall(callId);
    }
    return res;
  } finally {
    finalizePromises.delete(callId);
    if (pendingResyncCallIds.has(callId)) {
      pendingResyncCallIds.delete(callId);
      const latestCall = await getCallById(callId).catch(() => null);
      if (latestCall && isPhoneNumberLike(latestCall.phoneNumber)) {
        await finalizeCallMetadata(latestCall).catch(() => {});
      }
    }
  }
}

// ─── Message Handling ────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        // ── Content Script → Background: Call detected ──
        case 'CALL_STARTED': {
          const config = await getConfig();
          const normalized = await resolveContactWithCache(message.phoneNumber, message.contactName);
          const callId = message.callId || generateIdempotencyKey(normalized.phoneNumber || 'UNKNOWN');
          const callData = {
            idempotencyKey: callId,
            phoneNumber: normalized.phoneNumber,
            leadName: normalized.leadName,
            direction: message.direction || 'INCOMING',
            status: 'IN_PROGRESS',
            channel: 'WHATSAPP_WEB',
            disposition: 'WhatsApp Web Call',
            startTime: message.startTime || new Date().toISOString(),
            durationSeconds: 0,
            deviceId: config.deviceId,
            counselorEmail: config.counselorEmail,
            agentName: config.counselorName,
            isPrivate: false,
            simSlot: 0,
            hasRecording: config.autoRecord,
            recordingStatus: config.autoRecord ? 'PENDING_UPLOAD' : 'NONE',
          };

          await saveCallById(callId, callData);
          await chrome.storage.local.set({ recordhub_current_call_id: callId });
          await addCallToLog(callData);

          chrome.runtime.sendMessage({ type: 'CALL_STATE_UPDATE', call: callData, state: 'active' }).catch(() => {});
          sendResponse({ success: true, callId });
          break;
        }

        case 'CALL_STATE_UPDATE': {
          const target = (message.callId ? await getCallById(message.callId) : null) || (await getCurrentActiveCall());
          if (target) {
            const incomingPhone = isPhoneNumberLike(message.phoneNumber) ? stripPhoneDecorators(message.phoneNumber) : '';
            const incomingName = (!isPlaceholderContactName(message.contactName) && !isPhoneNumberLike(message.contactName))
              ? String(message.contactName).trim()
              : '';
            const hadPhone = isPhoneNumberLike(target.phoneNumber);
            const merged = await resolveContactWithCache(
              incomingPhone || target.phoneNumber,
              incomingName || target.leadName
            );
            target.leadName = merged.leadName;
            target.phoneNumber = merged.phoneNumber;
            await saveCallById(target.idempotencyKey, {
              leadName: target.leadName,
              phoneNumber: target.phoneNumber,
            });
            await updateCallInLog(target.idempotencyKey, {
              leadName: target.leadName,
              phoneNumber: target.phoneNumber,
            });
            if (!hadPhone && target.phoneNumber && target.status !== 'IN_PROGRESS') {
              await finalizeCallMetadata(target);
            } else {
              chrome.runtime.sendMessage({ type: 'POPUP_CALL_UPDATE', call: target, state: 'active' }).catch(() => {});
            }
          }
          sendResponse({ success: true });
          break;
        }

        case 'CALL_CONNECTED': {
          const target = (message.callId ? await getCallById(message.callId) : null) || (await getCurrentActiveCall());
          if (target) {
            target.status = 'IN_PROGRESS';
            target.wasConnected = true;
            if (message.direction) target.direction = message.direction;
            const incomingPhone = isPhoneNumberLike(message.phoneNumber) ? stripPhoneDecorators(message.phoneNumber) : '';
            const incomingName = (!isPlaceholderContactName(message.contactName) && !isPhoneNumberLike(message.contactName))
              ? String(message.contactName).trim()
              : '';
            const merged = await resolveContactWithCache(
              incomingPhone || target.phoneNumber,
              incomingName || target.leadName
            );
            target.leadName = merged.leadName;
            target.phoneNumber = merged.phoneNumber;
            await saveCallById(target.idempotencyKey, {
              status: 'IN_PROGRESS',
              wasConnected: true,
              leadName: target.leadName,
              phoneNumber: target.phoneNumber,
              direction: target.direction,
            });
            await updateCallInLog(target.idempotencyKey, {
              status: 'IN_PROGRESS',
              leadName: target.leadName,
              phoneNumber: target.phoneNumber,
              direction: target.direction,
            });
            chrome.runtime.sendMessage({ type: 'CALL_STATE_UPDATE', call: target, state: 'active' }).catch(() => {});
          }
          sendResponse({ success: true });
          break;
        }

        case 'CALL_HEARTBEAT':
        case 'CALL_DURATION_UPDATE': {
          const target = (message.callId ? await getCallById(message.callId) : null) || (await getCurrentActiveCall());
          if (target && typeof message.duration === 'number') {
            await saveCallById(target.idempotencyKey, { durationSeconds: message.duration });
          }
          sendResponse({ success: true });
          break;
        }

        case 'CALL_ENDED': {
          const target = (message.callId ? await getCallById(message.callId) : null) || (await getCurrentActiveCall());
          if (!target) {
            sendResponse({ success: false, reason: 'Call not found for CALL_ENDED' });
            break;
          }

          const endTime = message.endTime ? new Date(message.endTime) : new Date();
          const startTime = new Date(target.startTime);
          const calculatedSec = Math.round((endTime.getTime() - startTime.getTime()) / 1000);
          const finalDuration = Math.max(0, message.duration !== undefined ? message.duration : calculatedSec);
          const wasConnected = Boolean(message.wasConnected || target.wasConnected);
          const finalStatus = message.status || ((finalDuration > 0 || wasConnected) ? 'ANSWERED' : 'UNANSWERED');

          const incomingPhone = isPhoneNumberLike(message.phoneNumber) ? stripPhoneDecorators(message.phoneNumber) : '';
          const incomingName = (!isPlaceholderContactName(message.contactName) && !isPhoneNumberLike(message.contactName))
            ? String(message.contactName).trim()
            : '';
          const merged = await resolveContactWithCache(
            incomingPhone || target.phoneNumber,
            incomingName || target.leadName
          );

          const completedCall = {
            ...target,
            direction: message.direction || target.direction || 'INCOMING',
            leadName: merged.leadName,
            phoneNumber: merged.phoneNumber,
            endTime: endTime.toISOString(),
            durationSeconds: finalDuration,
            wasConnected,
            status: finalStatus,
          };

          await saveCallById(completedCall.idempotencyKey, completedCall);
          await chrome.storage.local.remove('recordhub_current_call_id');
          await updateCallInLog(completedCall.idempotencyKey, completedCall);
          chrome.runtime.sendMessage({ type: 'CALL_STATE_UPDATE', call: null, state: 'idle' }).catch(() => {});

          await finalizeCallMetadata(completedCall);
          sendResponse({ success: true, callId: completedCall.idempotencyKey });
          break;
        }

        case 'UPLOAD_RECORDING': {
          try {
            const result = await persistAndUploadRecording(message);
            let uploaded = false;
            if (result.uploadPromise) {
              // Keep MV3 service worker alive through the upload roundtrip before responding
              uploaded = await result.uploadPromise;
            }
            if (!result.success) {
              await markCallAudioFailed(
                result.callId || message.callId,
                result.reason || 'Audio persistence failed',
                message.audioDiagnostics,
                message.debugLogs
              );
            }
            sendResponse({
              success: Boolean(result.success),
              persisted: Boolean(result.persisted),
              uploaded: Boolean(uploaded),
              callId: result.callId,
              reason: result.reason,
            });
          } catch (err) {
            console.error('[RecordHub Background] Error persisting/uploading audioDataUrl:', err);
            await markCallAudioFailed(
              message.callId,
              err?.message || 'Audio upload handler failed',
              message.audioDiagnostics,
              message.debugLogs
            ).catch(() => {});
            sendResponse({ success: false, error: err.message });
          }
          break;
        }

        case 'RECORDING_FAILED': {
          const callId = message.callId;
          const reason = message.reason || 'Audio capture failed';
          console.warn(`[RecordHub Background] ⚠️ Recording failed for ${callId}: ${reason}`);
          await markCallAudioFailed(callId, reason, message.diagnostics, message.debugLogs);
          sendResponse({ success: true });
          break;
        }

        // ── Popup → Background ──
        case 'GET_STATUS': {
          const config = await getConfig();
          const callLog = await getCallLog();
          const pendingCount = (await getPendingSync()).length;
          const pendingAudioCount = (await getAllPendingAudio().catch(() => [])).length;
          const activeCallNow = await getCurrentActiveCall();
          const waTabs = await checkWhatsappTabStatus();
          sendResponse({
            isLoggedIn: config.isLoggedIn,
            counselorEmail: config.counselorEmail,
            counselorName: config.counselorName,
            serverUrl: config.serverUrl,
            autoRecord: config.autoRecord,
            activeCall: activeCallNow,
            isRecording: Boolean(activeCallNow),
            recentCalls: callLog.slice(0, 20),
            pendingSyncCount: pendingCount + pendingAudioCount,
            whatsappOpenTabs: waTabs.openTabs,
            whatsappTabNeedsRefresh: waTabs.staleTabs > 0,
          });
          break;
        }

        case 'REFRESH_WHATSAPP_TABS': {
          const waTabs = await checkWhatsappTabStatus();
          for (const tabId of waTabs.staleTabIds) {
            try { await chrome.tabs.reload(tabId); } catch (_) {}
          }
          if (chrome?.action?.setBadgeText) {
            await chrome.action.setBadgeText({ text: '' }).catch(() => {});
          }
          sendResponse({ success: true, reloaded: waTabs.staleTabIds.length });
          break;
        }

        case 'LOGIN': {
          const { serverUrl, email, password } = message;
          try {
            const res = await extensionApiFetch(`${serverUrl}/api/v1/auth/login`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Client-Type': 'extension',
              },
              body: JSON.stringify({ email, password, client: 'extension', tokenOnly: true }),
            });

            if (!res.ok) {
              const errData = await res.json().catch(() => ({ message: 'Login failed' }));
              sendResponse({ success: false, message: errData.message || 'Login failed' });
              break;
            }

            const data = await res.json();
            const browser = getBrowserInfo();
            const config = await getConfig();
            config.serverUrl = serverUrl;
            config.counselorEmail = (data.user.email || '').toLowerCase();
            config.counselorName = `${data.user.firstName || ''} ${data.user.lastName || ''}`.trim();
            config.userRole = data.user.role || '';
            config.organizationId = data.user.organizationId || '65c1f0000000000000000001';
            config.isLoggedIn = true;
            config.accessToken = data.accessToken || '';
            config.deviceId = `${browser.code}-WAWEB-${config.counselorEmail.split('@')[0].toUpperCase()}`;
            await saveConfig(config);

            trackExtensionActivity(
              config,
              'EXTENSION_LOGIN',
              'AUTH',
              `Logged in via WhatsApp Web ${browser.label} Extension`
            );

            // Sync any pending calls and pending audio uploads
            await syncPendingCalls();
            await processPendingAudioQueue();

            sendResponse({ success: true, user: data.user });
          } catch (err) {
            sendResponse({ success: false, message: err.message || 'Network error' });
          }
          break;
        }

        case 'LOGOUT': {
          const config = await getConfig();
          config.isLoggedIn = false;
          config.counselorEmail = '';
          config.counselorName = '';
          config.accessToken = '';
          config.userRole = '';
          await saveConfig(config);
          sendResponse({ success: true });
          break;
        }

        case 'UPDATE_SETTINGS': {
          const config = await getConfig();
          if (message.autoRecord !== undefined) config.autoRecord = message.autoRecord;
          if (message.serverUrl) config.serverUrl = message.serverUrl;
          await saveConfig(config);
          sendResponse({ success: true });
          break;
        }

        case 'FORCE_SYNC': {
          await syncPendingCalls();
          await processPendingAudioQueue();
          const remaining = (await getPendingSync()).length + (await getAllPendingAudio().catch(() => [])).length;
          sendResponse({ success: remaining === 0, remainingPending: remaining });
          break;
        }

        case 'CLEAR_PENDING': {
          await clearPendingSync();
          sendResponse({ success: true });
          break;
        }

        case 'GET_CALL_LOG': {
          const log = await getCallLog();
          sendResponse({ calls: log });
          break;
        }

        default:
          sendResponse({ error: 'Unknown message type' });
      }
    } catch (err) {
      console.error('[RecordHub] Background message handler error:', err);
      sendResponse({ error: err.message });
    }
  })();

  return true; // Keep the message channel open for async responses
});

// ─── Chunked Port Receiver (Large Recordings >8MB) ─────────────────────────

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'recordhub-audio-stream') return;
  let streamMeta = null;
  let chunks = [];

  port.onMessage.addListener(async (msg) => {
    try {
      if (msg.type === 'AUDIO_STREAM_START') {
        streamMeta = msg;
        chunks = new Array(msg.totalChunks || 0);
      } else if (msg.type === 'AUDIO_STREAM_CHUNK' && streamMeta) {
        chunks[msg.index] = msg.chunk || '';
      } else if (msg.type === 'AUDIO_STREAM_END' && streamMeta) {
        const audioDataUrl = chunks.join('');
        const meta = streamMeta;
        streamMeta = null;
        chunks = [];
        const res = await persistAndUploadRecording({
          ...meta,
          audioDataUrl,
        });
        let uploaded = false;
        if (res.uploadPromise) {
          uploaded = await res.uploadPromise;
        }
        if (!res.success) {
          await markCallAudioFailed(
            res.callId || meta.callId,
            res.reason || 'Stream audio persistence failed',
            meta.audioDiagnostics,
            meta.debugLogs
          );
        }
        try { port.postMessage({ ok: res.success, uploaded: Boolean(uploaded), callId: res.callId }); } catch (_) {}
      }
    } catch (err) {
      console.error('[RecordHub Background] Audio stream port error:', err);
      try { port.postMessage({ ok: false, error: err.message }); } catch (_) {}
    }
  });
});

// ─── Periodic Sync Alarm & Startup Recovery ──────────────────────────────────

chrome.alarms.create('periodic-sync', { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'periodic-sync' || alarm.name === 'retry-audio-now') {
    await syncPendingCalls();
    await processPendingAudioQueue();
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await syncPendingCalls();
  await processPendingAudioQueue();
});

// ─── Extension Install/Update ────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    console.log('[RecordHub] WhatsApp Web Call Tracker installed.');
    await saveConfig(DEFAULT_CONFIG);
  } else if (details.reason === 'update') {
    await syncPendingCalls();
    await processPendingAudioQueue();
  }
  await checkWhatsappTabStatus();
});
