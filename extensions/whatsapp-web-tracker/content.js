/**
 * RecordHub WhatsApp Web Call Tracker - Content Script
 * 
 * Monitors WhatsApp Web calls with multi-layered detection:
 * 1. WebRTC RTCPeerConnection events & SDP inspection from inpage.js (primary)
 * 2. Active Call Banner & Incoming Call Modal text extraction (sub-second phone capture)
 * 3. DOM MutationObserver & button click intercepts
 * 4. Page unload handler to guarantee call end events are never lost
 * 
 * Per requirement: Completely silent during active calls (zero server load).
 * Comprehensive call log + mixed two-way audio recording uploaded only AFTER call has ended!
 */

(function () {
  'use strict';

  if (window.__recordhub_content_injected) return;
  window.__recordhub_content_injected = true;

  // Fallback inject inpage.js only if manifest world:MAIN hasn't already initialized it
  try {
    if (document.documentElement?.dataset?.recordhubInpage !== '1') {
      const script = document.createElement('script');
      script.src = chrome.runtime.getURL('inpage.js');
      (document.head || document.documentElement).appendChild(script);
      console.log('[RecordHub Content] Fallback-injected inpage.js into DOM.');
    }
  } catch (injectErr) {
    console.warn('[RecordHub Content] Inpage injection note:', injectErr);
  }

  // ─── State ─────────────────────────────────────────────────────────────────
  let currentCallState = 'idle'; // 'idle' | 'calling' | 'connected' | 'ended'
  let currentCallId = null;
  let lastEndedCallId = null;
  let idleResetTimer = null;
  let callStartTime = null;
  let callConnectedTime = null;
  let callContactName = '';
  let callPhoneNumber = '';
  let callDirection = null; // null | 'INCOMING' | 'OUTGOING'
  let userInitiatedOutgoingAt = 0; // Timestamp of when user clicked Make Call button
  let durationInterval = null;
  let currentDuration = 0;
  let lastCallEndTime = 0;

  // ─── Selectors ─────────────────────────────────────────────────────────────
  const SELECTORS = {
    callButtons: [
      '[data-testid="audio-call"]',
      '[data-testid="video-call"]',
      'button[aria-label*="Audio call" i]',
      'button[aria-label*="Voice call" i]',
      'button[aria-label*="Video call" i]',
      'span[data-icon="audio-call"]',
      'span[data-icon="video-call"]',
      'span[data-icon*="ic-call"]',
      'span[data-icon*="ic-videocam"]',
    ],
    endCallButtons: [
      '[data-testid="end-call-btn"]',
      '[data-testid*="call-cancel"]',
      '[data-testid*="end-call"]',
      '[data-testid="hangup"]',
      'button[aria-label*="End call" i]',
      'button[aria-label*="Hang up" i]',
      'button[aria-label*="Decline" i]',
      'button[aria-label*="Leave call" i]',
      'div[role="button"][aria-label*="End call" i]',
      'div[role="button"][aria-label*="Hang up" i]',
      'div[role="button"][aria-label*="Decline" i]',
      'span[data-icon*="ic-call-end"]',
      '[data-icon*="call-end"]',
      'span[data-icon="hangup"]',
      'span[data-icon="call-cancel"]',
      'span[data-icon="call-end"]',
      'span[data-icon*="decline"]',
    ],
    acceptCallButtons: [
      '[data-testid="accept-call-btn"]',
      '[data-testid*="call-accept"]',
      '[data-testid*="accept-call"]',
      'button[aria-label*="Accept" i]',
      'button[aria-label*="Answer" i]',
      'div[role="button"][aria-label*="Accept" i]',
      'div[role="button"][aria-label*="Answer" i]',
      'span[data-icon*="accept"]',
      'span[data-icon*="answer"]',
      'span[data-icon="phone-call"]',
      'span[data-icon*="ic-call"]',
    ],
    chatHeaderTitle: [
      '#main header [data-testid="conversation-info-header-chat-title"]',
      '#main header span[dir="auto"]',
      '#main header span[title]',
      '#main header ._21nHd span[dir="auto"]',
      '#main header h2',
    ],
  };

  // ─── Contact Extraction ───────────────────────────────────────────────────

  function isCallStatusText(str) {
    if (!str) return true;
    const s = str.trim().toLowerCase();
    if (s.length < 2) return true;

    // Timers: e.g. 00:00, 01:23, 1:23:45
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) return true;

    // SVG icon / WhatsApp CSS token names (e.g. ic-call-end-filled, ic-mic-off, video-call)
    if (/^(?:ic|wds)[-_][a-z0-9_-]+$/i.test(s)) return true;

    const STATUS_WORDS = [
      'incoming', 'incoming call', 'incoming voice call', 'incoming video call',
      'outgoing', 'outgoing call',
      'voice call', 'video call', 'audio call', 'whatsapp call', 'call',
      'calling', 'calling...', 'ringing', 'ringing...', 'connecting', 'connecting...',
      'connected', 'call ended', 'ended', 'on hold',
      'accept', 'decline', 'answer', 'reject', 'end call', 'hang up', 'leave call',
      'mute', 'unmute', 'turn off mic', 'turn on mic',
      'recordhub', 'recordhub live', 'whatsapp', 'whatsapp web',
      'no recording', 'syncing', 'tap to return to call',
      // WhatsApp Web tab & navigation filters to ignore:
      'all', 'unread', 'favourites', 'favorites', 'groups', 'communities',
      'status', 'channels', 'chats', 'menu', 'new chat', 'search', 'search or start new chat',
      'archived', 'starred messages', 'settings', 'profile', 'log out',
    ];

    if (STATUS_WORDS.includes(s)) return true;
    if (s.startsWith('incoming ') || s.startsWith('calling') || s.startsWith('ringing')) return true;

    return false;
  }

  function stripInvisibleMarks(val) {
    return String(val || '')
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
      .replace(/\u00a0/g, ' ');
  }

  function cleanContactName(name) {
    if (!name) return '';
    const trimmed = stripInvisibleMarks(name).trim();
    if (isCallStatusText(trimmed)) return '';
    return trimmed;
  }

  function stripJidOrTel(val) {
    return stripInvisibleMarks(val)
      .trim()
      .replace(/^tel:/i, '')
      .replace(/@(?:c\.us|s\.whatsapp\.net|lid|g\.us|broadcast)$/i, '')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, '')
      .trim();
  }

  function isPhoneNumberLike(val) {
    const s = stripJidOrTel(val);
    if (!s || isCallStatusText(s)) return false;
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
      isCallStatusText(s);
  }

  /**
   * Separates phoneNumber and saved contactName strictly:
   * - Never copies a saved contact name into phoneNumber.
   * - If the number is unsaved (or name equals the number), marks contactName as 'Unknown'.
   */
  function normalizeContactIdentity(rawPhone, rawName) {
    const candidatePhone = stripJidOrTel(rawPhone);
    const candidateName = stripInvisibleMarks(rawName).trim();

    let resolvedPhone = '';
    if (isPhoneNumberLike(candidatePhone)) {
      resolvedPhone = candidatePhone;
    } else if (isPhoneNumberLike(candidateName)) {
      resolvedPhone = stripJidOrTel(candidateName);
    }

    let resolvedName = 'Unknown';
    if (
      candidateName &&
      !isPlaceholderContactName(candidateName) &&
      !isPhoneNumberLike(candidateName)
    ) {
      resolvedName = candidateName;
    }

    return {
      contactName: resolvedName,
      phoneNumber: resolvedPhone,
    };
  }

  function normalizeMatchLabel(str) {
    return stripInvisibleMarks(str).replace(/\s+/g, ' ').trim().toLowerCase();
  }

  let pendingClickedChatTarget = null;

  function extractIdentifiersFromElement(rootEl) {
    let phoneNumber = '';
    let chatLid = '';
    if (!rootEl) return { phoneNumber, chatLid };
    const candidates = [rootEl, ...rootEl.querySelectorAll('[data-id], [data-jid]')];
    for (let i = candidates.length - 1; i >= 0 && i >= candidates.length - 30; i--) {
      const dataId = candidates[i].getAttribute?.('data-id') || candidates[i].getAttribute?.('data-jid') || '';
      if (!dataId || /@(?:g\.us|broadcast)/i.test(dataId)) continue;
      const phoneJidMatch = dataId.match(/(?:^|_)(\d{7,15})@(?:c\.us|s\.whatsapp\.net)(?:_|$)/i);
      if (phoneJidMatch && phoneJidMatch[1]) {
        phoneNumber = `+${phoneJidMatch[1]}`;
        break;
      }
      if (!chatLid) {
        const lidMatch = dataId.match(/(?:^|_)(\d{6,20}@lid)(?:_|$)/i);
        if (lidMatch && lidMatch[1]) {
          chatLid = lidMatch[1];
        }
      }
    }
    return { phoneNumber, chatLid };
  }

  function mainHeaderMatchesExpectedName(expectedName) {
    const target = normalizeMatchLabel(expectedName);
    if (!target || target === 'unknown' || isPhoneNumberLike(expectedName)) return true;

    const candidates = [];
    for (const sel of SELECTORS.chatHeaderTitle) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        if (!el || el.closest('svg') || el.closest('[data-icon]')) continue;
        const txt = normalizeMatchLabel(el.getAttribute('title') || el.textContent || '');
        if (!txt || isCallStatusText(txt) || /^(?:last seen|online|typing|recording|click here)/i.test(txt)) continue;
        if (txt === target || txt.includes(target) || target.includes(txt)) {
          return true;
        }
        candidates.push(txt);
      }
    }

    // Only reject if we saw real header contact text and none matched expectedName
    return candidates.length === 0;
  }

  /**
   * Extracts peer phone number and/or multi-device `@lid` from clicked call row, `#main`,
   * or `#pane-side` active row when matching the expected call participant.
   */
  function extractChatIdentifiersFromMainChat(expectedName = '') {
    let phoneNumber = '';
    let chatLid = '';

    // 1. Clicked Call-tab / sidebar row metadata captured right when dialing
    if (pendingClickedChatTarget && Date.now() - pendingClickedChatTarget.ts < 15000) {
      const clickedName = normalizeMatchLabel(pendingClickedChatTarget.contactName);
      const targetNorm = normalizeMatchLabel(expectedName);
      if (!targetNorm || !clickedName || clickedName === targetNorm || clickedName.includes(targetNorm) || targetNorm.includes(clickedName)) {
        if (pendingClickedChatTarget.phoneNumber) phoneNumber = pendingClickedChatTarget.phoneNumber;
        if (pendingClickedChatTarget.chatLid) chatLid = pendingClickedChatTarget.chatLid;
        if (phoneNumber) return { phoneNumber, chatLid };
      }
    }

    if (mainHeaderMatchesExpectedName(expectedName)) {
      const mainEl = document.getElementById('main');
      const mainIds = extractIdentifiersFromElement(mainEl);
      phoneNumber = mainIds.phoneNumber || phoneNumber;
      chatLid = chatLid || mainIds.chatLid;

      if (!phoneNumber) {
        const telLink = document.querySelector('#main header a[href^="tel:"]');
        if (telLink) {
          const hrefVal = stripJidOrTel(telLink.getAttribute('href') || '');
          if (isPhoneNumberLike(hrefVal)) phoneNumber = hrefVal;
        }
      }

      if (!phoneNumber) {
        const subtitleEl = document.querySelector('#main header [data-testid="conversation-info-header-chat-subtitle"], #main header span[title]');
        if (subtitleEl && !subtitleEl.closest('svg')) {
          const txt = stripInvisibleMarks(subtitleEl.getAttribute('title') || subtitleEl.textContent || '').trim();
          const phoneMatch = txt.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/);
          if (phoneMatch && isPhoneNumberLike(phoneMatch[0])) {
            phoneNumber = phoneMatch[0].trim();
          }
        }
      }
    }

    // 2. Fallback to selected sidebar chat/call row if its title matches expectedName
    if (!phoneNumber && !chatLid) {
      const selectedRow = document.querySelector('#pane-side [aria-selected="true"]');
      if (selectedRow) {
        const targetNorm = normalizeMatchLabel(expectedName);
        const rowTxt = normalizeMatchLabel(selectedRow.textContent || '');
        if (!targetNorm || (rowTxt && rowTxt.includes(targetNorm))) {
          const sideIds = extractIdentifiersFromElement(selectedRow);
          phoneNumber = sideIds.phoneNumber || phoneNumber;
          chatLid = chatLid || sideIds.chatLid;
        }
      }
    }

    return { phoneNumber, chatLid };
  }

  function extractPhoneFromMainChat(expectedName = '') {
    return extractChatIdentifiersFromMainChat(expectedName).phoneNumber;
  }

  /**
   * Traverse upwards from call action buttons (Accept, End, Hangup, Phone icon)
   * to find the enclosing floating call card, banner, or dialog.
   * STRICT: NEVER inspects #main (the open chat) or #side (contacts list).
   */
  function getCallBannerContainer() {
    const allActionSelectors = [
      ...SELECTORS.acceptCallButtons,
      ...SELECTORS.endCallButtons,
    ];

    for (const selector of allActionSelectors) {
      const els = document.querySelectorAll(selector);
      for (const el of els) {
        if (!el) continue;
        // Strictly reject any buttons inside the open chat (#main) or contacts list (#side)
        if (el.closest('#main') || el.closest('#side')) continue;

        let parent = el.parentElement;
        let bestContainer = null;
        let depth = 0;
        while (parent && depth < 10 && parent !== document.body && parent !== document.documentElement) {
          if (parent.id === 'main' || parent.id === 'side') break;
          const text = (parent.innerText || parent.textContent || '').trim();
          if (text.length > 3) {
            bestContainer = parent;
            const style = window.getComputedStyle ? window.getComputedStyle(parent) : null;
            if (style && (style.position === 'fixed' || style.position === 'absolute' || parseInt(style.zIndex, 10) > 0)) {
              return parent;
            }
          }
          parent = parent.parentElement;
          depth++;
        }
        if (bestContainer) return bestContainer;
      }
    }
    return null;
  }

  /**
   * Extract phone number and contact name from a specific container DOM subtree.
   * STRICT: Aborts immediately if container is within #main or #side.
   */
  function extractContactFromCallContainer(container) {
    if (!container) return null;
    if (container.closest && (container.closest('#main') || container.closest('#side'))) return null;
    if (container.id === 'main' || container.id === 'side') return null;

    let detectedPhone = '';
    let detectedName = '';

    // 1. Check title attributes (skip <svg> icon <title> tags like ic-call-end-filled)
    const titleEls = container.querySelectorAll('[title]');
    for (const tEl of titleEls) {
      if (tEl.closest && (tEl.closest('svg') || tEl.closest('[data-icon]'))) continue;
      const titleVal = (tEl.getAttribute('title') || '').trim();
      if (!titleVal || isCallStatusText(titleVal)) continue;

      if (isPhoneNumberLike(titleVal)) {
        if (!detectedPhone) detectedPhone = stripJidOrTel(titleVal);
      } else if (!detectedName && titleVal.length >= 2 && titleVal.length <= 60) {
        detectedName = titleVal;
      }
    }

    // 2. Scan leaf dir="auto" / span / heading elements (skip icons / nested container concatenation)
    const autoEls = container.querySelectorAll('[dir="auto"], span, h1, h2, h3');
    for (const aEl of autoEls) {
      if (aEl.closest && (aEl.closest('svg') || aEl.closest('[data-icon]') || aEl.closest('button'))) continue;
      if (aEl.querySelector && aEl.querySelector('span, div, button, svg')) continue;
      const txt = stripJidOrTel(aEl.textContent || '');
      if (!txt || isCallStatusText(txt)) continue;

      if (isPhoneNumberLike(txt)) {
        if (!detectedPhone) detectedPhone = txt;
      } else if (!detectedName && txt.length >= 2 && txt.length <= 50) {
        detectedName = txt;
      }
    }

    // 3. Fallback: scan text lines in container (stripping inline call timers & matching exact phone substring)
    if (!detectedPhone || !detectedName) {
      const rawText = container.innerText || container.textContent || '';
      const lines = rawText.split('\n').map((l) => stripJidOrTel(l)).filter(Boolean);

      for (const line of lines) {
        if (isCallStatusText(line)) continue;

        const phoneMatch = line.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/);
        if (phoneMatch && isPhoneNumberLike(phoneMatch[0])) {
          if (!detectedPhone) detectedPhone = phoneMatch[0].trim();
        }

        if (!detectedName && !isPhoneNumberLike(line) && line.length >= 2 && line.length <= 60 && !isCallStatusText(line)) {
          detectedName = line;
        }
      }
    }

    if (detectedPhone || detectedName) {
      return normalizeContactIdentity(detectedPhone, detectedName);
    }

    return null;
  }

  /**
   * Specifically extracts caller info for an INCOMING call.
   * NEVER reads #main (open chat) or #side (contacts sidebar).
   */
  function getIncomingCallContactInfo() {
    let detectedName = '';
    let detectedPhone = '';

    // 1. PRIORITY 1: Inspect incoming/active call banner/card container directly
    const bannerContainer = getCallBannerContainer();
    if (bannerContainer) {
      const bannerContact = extractContactFromCallContainer(bannerContainer);
      if (bannerContact) {
        if (bannerContact.phoneNumber && bannerContact.phoneNumber !== 'WhatsApp Contact' && !isCallStatusText(bannerContact.phoneNumber)) {
          detectedPhone = bannerContact.phoneNumber;
        }
        if (bannerContact.contactName && bannerContact.contactName !== 'WhatsApp Contact' && !isCallStatusText(bannerContact.contactName)) {
          detectedName = bannerContact.contactName;
        }
      }
    }

    // 2. PRIORITY 2: Floating dialogs / modals / portal overlays (EXCLUDING #main and #side)
    if (!detectedName || !detectedPhone) {
      const modals = document.querySelectorAll('[role="alertdialog"], [role="dialog"], div[tabindex="-1"], div[style*="z-index"]');
      for (const modal of modals) {
        if (modal.closest('#main') || modal.closest('#side')) continue; // Strictly ignore open background chat & sidebar
        const contact = extractContactFromCallContainer(modal);
        if (contact) {
          if (!detectedPhone && contact.phoneNumber && contact.phoneNumber !== 'WhatsApp Contact' && !isCallStatusText(contact.phoneNumber)) {
            detectedPhone = contact.phoneNumber;
          }
          if (!detectedName && contact.contactName && contact.contactName !== 'WhatsApp Contact' && !isCallStatusText(contact.contactName)) {
            detectedName = contact.contactName;
          }
        }
        if (detectedName && detectedPhone) break;
      }
    }

    // 3. PRIORITY 3: Document Title (ONLY if title explicitly mentions an incoming call / ringing!)
    if (document.title && /(?:call|ringing)/i.test(document.title)) {
      const title = document.title;
      const phoneMatch = title.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/);
      if (phoneMatch) {
        const digits = phoneMatch[0].replace(/\D/g, '');
        if (digits.length >= 10 && digits.length <= 15) {
          if (!detectedPhone) detectedPhone = phoneMatch[0].trim();
        }
      }
      const nameMatch = title.match(/(?:call from|incoming call from)\s+([^•\-|()]+)/i);
      if (nameMatch && nameMatch[1]) {
        const candidate = cleanContactName(nameMatch[1]);
        if (candidate && !isCallStatusText(candidate)) {
          if (!detectedName) detectedName = candidate;
        }
      }
    }

    if (detectedPhone || detectedName) {
      return normalizeContactIdentity(detectedPhone, detectedName);
    }

    return null;
  }

  function getActiveContactInfo(direction = callDirection) {
    // For INCOMING calls, NEVER inspect #main header!
    if (direction === 'INCOMING') {
      const incoming = getIncomingCallContactInfo();
      if (incoming) return incoming;
      return {
        contactName: 'Unknown',
        phoneNumber: '',
      };
    }

    // For OUTGOING calls:
    // 1. Inspect call banner/container if active
    const bannerContainer = getCallBannerContainer();
    if (bannerContainer) {
      const bannerContact = extractContactFromCallContainer(bannerContainer);
      if (bannerContact && (bannerContact.phoneNumber || (bannerContact.contactName && bannerContact.contactName !== 'Unknown'))) {
        if (!bannerContact.phoneNumber) {
          const jidPhone = extractPhoneFromMainChat(bannerContact.contactName);
          if (jidPhone) bannerContact.phoneNumber = jidPhone;
        }
        return bannerContact;
      }
    }

    // 2. Look in active chat header (#main header)
    let headerName = '';
    let headerPhone = '';

    for (const sel of SELECTORS.chatHeaderTitle) {
      const el = document.querySelector(sel);
      if (el && !el.closest('svg') && !el.closest('[data-icon]')) {
        const candidate = cleanContactName(el.getAttribute('title') || el.textContent || '');
        if (candidate) {
          headerName = candidate;
          break;
        }
      }
    }

    if (headerName && isPhoneNumberLike(headerName)) {
      headerPhone = stripJidOrTel(headerName);
    }

    const headerEl = document.querySelector('#main header') || document.querySelector('header');
    if (headerEl && !headerPhone) {
      const text = headerEl.innerText || headerEl.textContent || '';
      const phoneMatch = text.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/);
      if (phoneMatch && isPhoneNumberLike(phoneMatch[0])) {
        headerPhone = phoneMatch[0].trim();
      }
    }

    if (!headerPhone) {
      headerPhone = extractPhoneFromMainChat();
    }

    if (headerPhone || headerName) {
      return normalizeContactIdentity(headerPhone, headerName);
    }

    return {
      contactName: 'Unknown',
      phoneNumber: '',
    };
  }

  function detectCallDirection() {
    // 1. If user recently clicked the Make Call button in the chat header, it is 100% OUTGOING
    if (Date.now() - userInitiatedOutgoingAt < 6000) {
      return 'OUTGOING';
    }

    // 2. If any Accept call button is present anywhere in the DOM (outside #main and #side), it is 100% INCOMING
    for (const sel of SELECTORS.acceptCallButtons) {
      const btns = document.querySelectorAll(sel);
      for (const btn of btns) {
        if (!btn.closest('#main') && !btn.closest('#side')) {
          return 'INCOMING';
        }
      }
    }

    // 3. Check modal, dialog, or floating banner text outside #main
    const modal = getCallBannerContainer();
    if (modal) {
      const txt = (modal.textContent || '').toLowerCase();
      if (txt.includes('incoming') || txt.includes('call from') || txt.includes('ringing')) {
        return 'INCOMING';
      }
    }

    // 4. If callDirection was already set
    if (callDirection) {
      return callDirection;
    }

    // 5. Default: If an RTCPeerConnection initializes and user didn't click Make Call, it is INCOMING!
    return 'INCOMING';
  }

  // ─── Call Lifecycle ────────────────────────────────────────────────────────

  function generateCallId(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    const suffix = Math.random().toString(36).substring(2, 8);
    return `WA_WEB_${digits || 'UNKNOWN'}_${Date.now()}_${suffix}`;
  }

  function showExtensionReloadBanner() {
    if (document.getElementById('recordhub-reload-banner')) return;
    const banner = document.createElement('div');
    banner.id = 'recordhub-reload-banner';
    banner.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:999999;background:#dc2626;color:#fff;padding:10px 14px;border-radius:10px;font-family:system-ui,sans-serif;font-size:12px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.3);display:flex;align-items:center;gap:10px;';
    banner.textContent = 'RecorderHub extension updated. Refresh WhatsApp Web to record calls.';
    const btn = document.createElement('button');
    btn.textContent = 'Refresh';
    btn.style.cssText = 'background:#fff;color:#991b1b;border:none;border-radius:6px;padding:4px 8px;font-weight:700;cursor:pointer;';
    btn.onclick = () => window.location.reload();
    banner.appendChild(btn);
    (document.body || document.documentElement)?.appendChild(banner);
  }

  function sendToBackground(payload, retriesLeft = 3, onDone = null) {
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          const msg = chrome.runtime.lastError.message || '';
          console.warn('[RecordHub Content] Message warning:', payload.type, msg);
          if (msg.includes('Extension context invalidated')) {
            showExtensionReloadBanner();
          } else if (retriesLeft > 0) {
            const delay = (4 - retriesLeft) * 300;
            setTimeout(() => sendToBackground(payload, retriesLeft - 1, onDone), delay);
            return;
          }
          if (typeof onDone === 'function') {
            onDone({ success: false, error: msg });
          }
          return;
        }
        if (typeof onDone === 'function') onDone(response);
      });
    } catch (err) {
      console.warn('[RecordHub Content] sendMessage failed:', payload.type, err);
      if (String(err?.message || err).includes('Extension context invalidated')) {
        showExtensionReloadBanner();
      }
      if (typeof onDone === 'function') {
        onDone({ success: false, error: err?.message || String(err) });
      }
    }
  }

  function sendRecordingToBackground(data) {
    const audioDataUrl = data?.audioDataUrl || '';
    const callId = data?.callId || currentCallId || lastEndedCallId;
    const CHUNK_THRESHOLD = 8 * 1024 * 1024; // 8MB DataURL -> stream in 2MB chunks over Port

    if (!audioDataUrl || !callId) return;

    if (audioDataUrl.length <= CHUNK_THRESHOLD) {
      sendToBackground(
        {
          type: 'UPLOAD_RECORDING',
          callId,
          audioDataUrl,
          fileSizeBytes: data.fileSizeBytes,
          mimeType: data.mimeType,
          attachedSources: data.attachedSources,
          audioDiagnostics: data.audioDiagnostics,
          debugLogs: data.debugLogs,
        },
        3,
        (res) => {
          if (!res || res.success === false) {
            const errReason = res?.error || res?.reason || 'No ACK from extension background worker for audio upload';
            console.warn('[RecordHub Content] UPLOAD_RECORDING not acknowledged cleanly:', callId, errReason);
            if (!res?.persisted) {
              sendToBackground({
                type: 'RECORDING_FAILED',
                callId,
                reason: errReason,
                diagnostics: data.audioDiagnostics,
                debugLogs: data.debugLogs,
              });
            }
          }
        }
      );
      return;
    }

    let ackReceived = false;
    try {
      const port = chrome.runtime.connect({ name: 'recordhub-audio-stream' });
      const CHUNK_SIZE = 2 * 1024 * 1024;
      const totalChunks = Math.ceil(audioDataUrl.length / CHUNK_SIZE);
      console.log(`[RecordHub Content] 📡 Streaming large recording (${audioDataUrl.length} chars) in ${totalChunks} chunks for ${callId}...`);

      port.onMessage.addListener((ack) => {
        if (ack && ack.ok) {
          ackReceived = true;
          console.log('[RecordHub Content] ✅ Large audio stream persisted by background:', callId);
          try { port.disconnect(); } catch (_) {}
        }
      });

      port.onDisconnect.addListener(() => {
        const errMsg = chrome.runtime.lastError?.message || 'Port disconnected before ack';
        if (!ackReceived) {
          console.warn('[RecordHub Content] Audio stream port disconnected early:', errMsg);
          sendToBackground({
            type: 'UPLOAD_RECORDING',
            callId,
            audioDataUrl,
            fileSizeBytes: data.fileSizeBytes,
            mimeType: data.mimeType,
            attachedSources: data.attachedSources,
            audioDiagnostics: data.audioDiagnostics,
            debugLogs: data.debugLogs,
          });
        }
      });

      port.postMessage({
        type: 'AUDIO_STREAM_START',
        callId,
        totalChunks,
        fileSizeBytes: data.fileSizeBytes,
        mimeType: data.mimeType,
        attachedSources: data.attachedSources,
        audioDiagnostics: data.audioDiagnostics,
        debugLogs: data.debugLogs,
      });

      for (let i = 0; i < totalChunks; i++) {
        port.postMessage({
          type: 'AUDIO_STREAM_CHUNK',
          callId,
          index: i,
          chunk: audioDataUrl.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
        });
      }

      port.postMessage({ type: 'AUDIO_STREAM_END', callId });
    } catch (streamErr) {
      console.warn('[RecordHub Content] Port streaming failed, falling back to sendMessage:', streamErr);
      sendToBackground({
        type: 'UPLOAD_RECORDING',
        callId,
        audioDataUrl,
        fileSizeBytes: data.fileSizeBytes,
        mimeType: data.mimeType,
        attachedSources: data.attachedSources,
        audioDiagnostics: data.audioDiagnostics,
        debugLogs: data.debugLogs,
      });
    }
  }

  let lastPhoneResolveKey = '';
  let lastPhoneResolveAt = 0;

  function requestContactPhoneResolution(contactNameOverride = '', callIdOverride = null) {
    const targetCallId = callIdOverride || currentCallId;
    if (!targetCallId || isPhoneNumberLike(callPhoneNumber)) return;

    const rawName = String(contactNameOverride || callContactName || '').trim();
    const usableName = (!isPlaceholderContactName(rawName) && !isPhoneNumberLike(rawName)) ? rawName : '';
    const chatIds = extractChatIdentifiersFromMainChat(usableName);

    if (chatIds.phoneNumber && isPhoneNumberLike(chatIds.phoneNumber)) {
      const merged = normalizeContactIdentity(chatIds.phoneNumber, usableName || callContactName);
      if (merged.phoneNumber) {
        if (targetCallId === currentCallId) {
          callPhoneNumber = merged.phoneNumber;
          callContactName = merged.contactName;
        }
        sendToBackground({
          type: 'CALL_STATE_UPDATE',
          callId: targetCallId,
          contactName: merged.contactName,
          phoneNumber: merged.phoneNumber,
          direction: callDirection || 'OUTGOING',
        }, 1);
        return;
      }
    }

    if (!usableName && !chatIds.chatLid) return;

    const resolveKey = `${targetCallId}|${usableName}|${chatIds.chatLid}`;
    if (resolveKey === lastPhoneResolveKey && Date.now() - lastPhoneResolveAt < 1500) {
      return;
    }
    lastPhoneResolveKey = resolveKey;
    lastPhoneResolveAt = Date.now();

    window.postMessage(
      {
        type: 'RECORDHUB_RESOLVE_CONTACT_PHONE',
        callId: targetCallId,
        contactName: usableName,
        chatLid: chatIds.chatLid || '',
      },
      '*'
    );
  }

  function resetCallStateToIdle() {
    if (idleResetTimer) {
      clearTimeout(idleResetTimer);
      idleResetTimer = null;
    }
    currentCallState = 'idle';
    currentCallId = null;
    callStartTime = null;
    callConnectedTime = null;
    callContactName = '';
    callPhoneNumber = '';
    currentDuration = 0;
    callDirection = null;
    lastPhoneResolveKey = '';
    lastPhoneResolveAt = 0;
  }

  function onCallStart(direction) {
    if (currentCallState === 'calling' || currentCallState === 'connected') return;
    if (Date.now() - lastCallEndTime < 500) return;
    if (currentCallState === 'ended') {
      resetCallStateToIdle();
    }

    callDirection = direction || detectCallDirection();
    const contact = getActiveContactInfo(callDirection);
    callContactName = contact.contactName;
    callPhoneNumber = contact.phoneNumber;
    currentCallState = 'calling';
    callStartTime = new Date();
    callConnectedTime = null;
    currentDuration = 0;
    currentCallId = generateCallId(callPhoneNumber);

    // Bind callId into inpage.js WebRTC/MediaRecorder session immediately
    window.postMessage({ type: 'RECORDHUB_CALL_CONTEXT', callId: currentCallId }, '*');

    console.log(`[RecordHub] 📞 WhatsApp call initiated (${currentCallId}): ${callContactName} (${callPhoneNumber}) [${callDirection}]`);

    // Notify background locally
    sendToBackground({
      type: 'CALL_STARTED',
      callId: currentCallId,
      contactName: callContactName,
      phoneNumber: callPhoneNumber,
      direction: callDirection,
      status: 'IN_PROGRESS',
      startTime: callStartTime.toISOString(),
    });

    showCallIndicator('Calling...');
    requestContactPhoneResolution(callContactName, currentCallId);
    startDurationTracking();
  }

  function onCallConnected() {
    if (currentCallState === 'idle' || currentCallState === 'ended' || !currentCallId) {
      onCallStart(detectCallDirection());
    }
    if (currentCallState === 'connected') return;

    currentCallState = 'connected';
    callConnectedTime = new Date();

    // Preserve INCOMING if previously detected
    if (!callDirection || (callDirection === 'OUTGOING' && Date.now() - userInitiatedOutgoingAt > 6000)) {
      callDirection = detectCallDirection();
    }

    // Re-resolve contact name
    if (callDirection === 'INCOMING') {
      const incoming = getIncomingCallContactInfo();
      if (incoming) {
        const merged = normalizeContactIdentity(
          incoming.phoneNumber || callPhoneNumber,
          (!isPlaceholderContactName(incoming.contactName) && !isPhoneNumberLike(incoming.contactName))
            ? incoming.contactName
            : callContactName
        );
        callContactName = merged.contactName;
        callPhoneNumber = merged.phoneNumber;
      }
    } else {
      if (!isPhoneNumberLike(callPhoneNumber) || isPlaceholderContactName(callContactName)) {
        const refreshed = getActiveContactInfo('OUTGOING');
        const merged = normalizeContactIdentity(
          refreshed.phoneNumber || callPhoneNumber,
          (!isPlaceholderContactName(refreshed.contactName) && !isPhoneNumberLike(refreshed.contactName))
            ? refreshed.contactName
            : callContactName
        );
        callPhoneNumber = merged.phoneNumber;
        callContactName = merged.contactName;
      }
    }

    console.log(`[RecordHub] 🟢 WhatsApp call connected: ${callContactName} (${callPhoneNumber}) [${callDirection}]`);

    sendToBackground({
      type: 'CALL_CONNECTED',
      callId: currentCallId,
      contactName: callContactName,
      phoneNumber: callPhoneNumber,
      direction: callDirection,
      status: 'IN_PROGRESS',
    });

    requestContactPhoneResolution(callContactName, currentCallId);
    startDurationTracking();
  }

  function onCallEnd(force = false) {
    if (currentCallState === 'idle') return;
    if (currentCallState === 'ended') return;

    const endTime = new Date();
    const endedCallId = currentCallId;
    lastEndedCallId = endedCallId;
    console.log(`[RecordHub Content] 📵 onCallEnd invoked (${endedCallId}). Finalizing call state...`);

    // Final check for contact info before finalizing log
    if (callDirection === 'INCOMING') {
      const incoming = getIncomingCallContactInfo();
      if (incoming) {
        const merged = normalizeContactIdentity(
          incoming.phoneNumber || callPhoneNumber,
          (!isPlaceholderContactName(callContactName) && !isPhoneNumberLike(callContactName))
            ? callContactName
            : incoming.contactName
        );
        callContactName = merged.contactName;
        callPhoneNumber = merged.phoneNumber;
      }
    } else {
      if (!isPhoneNumberLike(callPhoneNumber) || isPlaceholderContactName(callContactName)) {
        const refreshed = getActiveContactInfo('OUTGOING');
        const merged = normalizeContactIdentity(
          refreshed.phoneNumber || callPhoneNumber,
          (!isPlaceholderContactName(callContactName) && !isPhoneNumberLike(callContactName))
            ? callContactName
            : refreshed.contactName
        );
        callPhoneNumber = merged.phoneNumber;
        callContactName = merged.contactName;
      }
    }

    const finalIdentity = normalizeContactIdentity(callPhoneNumber, callContactName);
    callPhoneNumber = finalIdentity.phoneNumber;
    callContactName = finalIdentity.contactName;

    const talkDuration = callConnectedTime
      ? Math.max(0, Math.round((endTime.getTime() - callConnectedTime.getTime()) / 1000))
      : 0;

    const totalDuration = callStartTime
      ? Math.max(0, Math.round((endTime.getTime() - callStartTime.getTime()) / 1000))
      : 0;

    // For answered calls, talkDuration represents actual conversation length.
    const finalDuration = callConnectedTime
      ? Math.max(currentDuration, talkDuration)
      : (callDirection === 'OUTGOING' ? Math.max(currentDuration, totalDuration) : 0);

    const isMissedIncoming = callDirection === 'INCOMING' && !callConnectedTime && finalDuration === 0;

    // Signal inpage WebRTC recorder to stop immediately and package audio (or discard missed ringtone)
    window.postMessage({
      type: 'RECORDHUB_STOP_RECORDING',
      callId: endedCallId,
      discard: isMissedIncoming,
    }, '*');

    console.log(`[RecordHub] 📵 WhatsApp call ended: ${callContactName} (${callPhoneNumber}) [${callDirection}] • Talk time: ${finalDuration}s`);

    currentCallState = 'ended';
    lastCallEndTime = Date.now();

    stopDurationTracking();
    hideCallIndicator();

    // Immediately send final call record to background for post-call cloud logging
    sendToBackground({
      type: 'CALL_ENDED',
      callId: endedCallId,
      contactName: callContactName,
      phoneNumber: callPhoneNumber,
      direction: callDirection,
      duration: finalDuration,
      status: finalDuration > 0 || callConnectedTime ? 'ANSWERED' : 'UNANSWERED',
      wasConnected: Boolean(callConnectedTime),
      endTime: endTime.toISOString(),
    });

    if (idleResetTimer) clearTimeout(idleResetTimer);
    idleResetTimer = setTimeout(resetCallStateToIdle, 2000);
  }

  // ─── Real-Time Duration Display & Contact Polling ──────────────────────────

  let callUiMissingTicks = 0;

  function startDurationTracking() {
    stopDurationTracking();
    callUiMissingTicks = 0;
    durationInterval = setInterval(() => {
      if (callConnectedTime) {
        currentDuration = Math.round((Date.now() - callConnectedTime.getTime()) / 1000);
      } else if (callStartTime) {
        currentDuration = Math.round((Date.now() - callStartTime.getTime()) / 1000);
      }
      updateCallIndicator(currentDuration);

      // Periodic 10s heartbeat to persist duration in service worker storage
      if (currentDuration > 0 && currentDuration % 10 === 0 && currentCallId) {
        sendToBackground({
          type: 'CALL_HEARTBEAT',
          callId: currentCallId,
          duration: currentDuration,
        }, 0);
      }

      // Watchdog: If call is in ringing state ('calling') and has been ringing for > 4s,
      // check if the incoming/outgoing call UI has disappeared.
      // If it disappeared while still in 'calling' state, the call was cancelled/declined/missed.
      // NOTE: Once the call is 'connected', WebRTC peer connection lifecycle (or clicking End Call)
      // is the authoritative source of truth. Never prematurely terminate a connected call via DOM ticks!
      if (currentCallState === 'calling') {
        const elapsed = callStartTime ? (Date.now() - callStartTime.getTime()) : 0;
        if (elapsed > 4000) {
          const hasCallBanner = Boolean(getCallBannerContainer());
          let hasEndBtn = false;
          for (const sel of SELECTORS.endCallButtons) {
            const els = document.querySelectorAll(sel);
            for (const el of els) {
              if (!el.closest('#main') && !el.closest('#side')) {
                hasEndBtn = true;
                break;
              }
            }
            if (hasEndBtn) break;
          }

          if (!hasCallBanner && !hasEndBtn) {
            callUiMissingTicks++;
            if (callUiMissingTicks >= 4) {
              console.log('[RecordHub] 📵 Ringing call UI disappeared without connection. Call declined/cancelled.');
              onCallEnd(true);
              return;
            }
          } else {
            callUiMissingTicks = 0;
          }
        }
      } else {
        callUiMissingTicks = 0;
      }

      // Continuously poll for contact info during call
      if (callDirection === 'INCOMING') {
        const incoming = getIncomingCallContactInfo();
        if (incoming) {
          const prevPhone = callPhoneNumber;
          const prevName = callContactName;
          const merged = normalizeContactIdentity(
            incoming.phoneNumber || callPhoneNumber,
            (!isPlaceholderContactName(incoming.contactName) && !isPhoneNumberLike(incoming.contactName))
              ? incoming.contactName
              : callContactName
          );
          callPhoneNumber = merged.phoneNumber;
          callContactName = merged.contactName;
          if (callPhoneNumber !== prevPhone || callContactName !== prevName) {
            console.log(`[RecordHub] 🎯 Resolved incoming caller (${currentDuration}s): ${callContactName} (${callPhoneNumber})`);
            sendToBackground({
              type: 'CALL_STATE_UPDATE',
              callId: currentCallId,
              contactName: callContactName,
              phoneNumber: callPhoneNumber,
            }, 1);

            const contactEl = document.querySelector('#recordhub-call-indicator .recordhub-indicator-contact');
            if (contactEl) {
              contactEl.textContent = (callContactName && callContactName !== 'Unknown') ? callContactName : (callPhoneNumber || 'Unknown');
            }
          }
        }
      } else {
        if (!isPhoneNumberLike(callPhoneNumber) || isPlaceholderContactName(callContactName)) {
          const refreshed = getActiveContactInfo('OUTGOING');
          const merged = normalizeContactIdentity(
            refreshed.phoneNumber || callPhoneNumber,
            (!isPlaceholderContactName(callContactName) && !isPhoneNumberLike(callContactName))
              ? callContactName
              : refreshed.contactName
          );
          if (merged.phoneNumber !== callPhoneNumber || merged.contactName !== callContactName) {
            callPhoneNumber = merged.phoneNumber;
            callContactName = merged.contactName;
            console.log(`[RecordHub] 🎯 Resolved outgoing contact info during call (${currentDuration}s): ${callContactName} (${callPhoneNumber})`);
            sendToBackground({
              type: 'CALL_STATE_UPDATE',
              callId: currentCallId,
              contactName: callContactName,
              phoneNumber: callPhoneNumber,
            }, 1);

            const contactEl = document.querySelector('#recordhub-call-indicator .recordhub-indicator-contact');
            if (contactEl) {
              contactEl.textContent = (callContactName && callContactName !== 'Unknown') ? callContactName : (callPhoneNumber || 'Unknown');
            }
          }
        }
      }

      if (!isPhoneNumberLike(callPhoneNumber)) {
        requestContactPhoneResolution(callContactName, currentCallId);
      }
    }, 1000);
  }

  function stopDurationTracking() {
    callUiMissingTicks = 0;
    if (durationInterval) {
      clearInterval(durationInterval);
      durationInterval = null;
    }
  }

  // ─── Listen for WebRTC Messages from inpage.js ──────────────────────────────

  window.addEventListener('message', (event) => {
    if (!event.data || typeof event.data.type !== 'string') return;

    switch (event.data.type) {
      case 'RECORDHUB_CALL_DIRECTION_DETECTED': {
        const detectedDir = event.data.direction;
        if (detectedDir === 'INCOMING' && callDirection !== 'INCOMING') {
          console.log('[RecordHub Content] 📡 Verified INCOMING call direction from WebRTC layer.');
          callDirection = 'INCOMING';
          // Purge any misattributed contact info from background chat (#main)
          callContactName = 'Unknown';
          callPhoneNumber = '';
          const incoming = getIncomingCallContactInfo();
          if (incoming) {
            callContactName = incoming.contactName;
            callPhoneNumber = incoming.phoneNumber;
          }
          sendToBackground({
            type: 'CALL_STATE_UPDATE',
            callId: currentCallId,
            contactName: callContactName,
            phoneNumber: callPhoneNumber,
            direction: 'INCOMING',
          }, 1);
          const contactEl = document.querySelector('#recordhub-call-indicator .recordhub-indicator-contact');
          if (contactEl) {
            contactEl.textContent = (callContactName && callContactName !== 'Unknown') ? callContactName : (callPhoneNumber || 'Unknown');
          }
          requestContactPhoneResolution(callContactName, currentCallId);
        } else if (detectedDir === 'OUTGOING') {
          callDirection = 'OUTGOING';
        }
        break;
      }

      case 'RECORDHUB_WA_CALL_INIT': {
        const isOutgoing = (Date.now() - userInitiatedOutgoingAt < 6000);
        const direction = isOutgoing ? 'OUTGOING' : detectCallDirection();
        onCallStart(direction);
        break;
      }

      case 'RECORDHUB_WA_CALL_CONNECTED':
        onCallConnected();
        break;

      case 'RECORDHUB_WA_CALL_TERMINATED':
        console.log('[RecordHub Content] 📵 Received RECORDHUB_WA_CALL_TERMINATED from inpage WebRTC.');
        onCallEnd(true);
        break;

      case 'RECORDHUB_PHONE_DETECTED':
        if (event.data.phoneNumber) {
          console.log('[RecordHub Content] 📡 Received phone number from inpage:', event.data.phoneNumber, event.data.source);
          // Never treat local SDP as the remote lead's number (prevents counselor's own number overwriting lead)
          if (event.data.source === 'local') {
            console.log('[RecordHub Content] Ignoring local SDP phone number:', event.data.phoneNumber);
            break;
          }
          const detectedPhone = stripJidOrTel(event.data.phoneNumber);
          if (!isPhoneNumberLike(detectedPhone)) break;

          const targetCallId = event.data.callId || currentCallId || (currentCallState === 'ended' ? lastEndedCallId : null);
          if (!targetCallId) break;

          const baseName = event.data.contactName || (targetCallId === currentCallId ? callContactName : '');
          const merged = normalizeContactIdentity(detectedPhone, baseName);

          if (targetCallId === currentCallId) {
            callPhoneNumber = merged.phoneNumber;
            callContactName = merged.contactName;
            const contactEl = document.querySelector('#recordhub-call-indicator .recordhub-indicator-contact');
            if (contactEl) {
              contactEl.textContent = (callContactName && callContactName !== 'Unknown') ? callContactName : (callPhoneNumber || 'Unknown');
            }
          }

          sendToBackground({
            type: 'CALL_STATE_UPDATE',
            callId: targetCallId,
            contactName: merged.contactName,
            phoneNumber: merged.phoneNumber,
            direction: callDirection || 'INCOMING',
          }, 1);
        }
        break;

      case 'RECORDHUB_AUDIO_RECORDED':
        console.log('[RecordHub Content] 📦 Received recorded audio package. CallId:', event.data.callId || currentCallId || lastEndedCallId, 'Sources:', event.data.attachedSources);
        sendRecordingToBackground(event.data);
        break;

      case 'RECORDHUB_AUDIO_FAILED':
        console.warn('[RecordHub Content] ⚠️ Audio recording failed:', event.data.reason);
        sendToBackground({
          type: 'RECORDING_FAILED',
          callId: event.data.callId || currentCallId || lastEndedCallId,
          reason: event.data.reason || 'Audio capture failed',
          diagnostics: event.data.diagnostics || null,
          debugLogs: event.data.debugLogs || null,
        });
        break;
    }
  });

  // ─── Button Click & DOM Observers (Secondary Layer) ────────────────────────

  function attachClickListeners() {
    document.addEventListener('click', (e) => {
      // 1. Audio / Video call buttons clicked (Make Outgoing Call)
      const callBtn = e.target.closest(SELECTORS.callButtons.join(', '));
      if (callBtn) {
        userInitiatedOutgoingAt = Date.now();
        callDirection = 'OUTGOING';
        const rowEl = callBtn.closest('[data-id], [data-jid], [role="listitem"], [role="row"]');
        const rowIds = extractIdentifiersFromElement(rowEl);
        let rowName = '';
        if (rowEl && !rowEl.closest('#main header')) {
          const titleSpan = rowEl.querySelector('span[title]:not(svg span), span[dir="auto"]');
          if (titleSpan && !titleSpan.closest('svg')) {
            rowName = cleanContactName(titleSpan.getAttribute('title') || titleSpan.textContent || '');
          }
        }
        pendingClickedChatTarget = (rowIds.phoneNumber || rowIds.chatLid || rowName)
          ? { contactName: rowName, phoneNumber: rowIds.phoneNumber, chatLid: rowIds.chatLid, ts: Date.now() }
          : null;
        const contact = getActiveContactInfo('OUTGOING');
        const mergedClick = normalizeContactIdentity(
          contact.phoneNumber || rowIds.phoneNumber,
          (!isPlaceholderContactName(contact.contactName) && !isPhoneNumberLike(contact.contactName))
            ? contact.contactName
            : rowName
        );
        callContactName = mergedClick.contactName;
        callPhoneNumber = mergedClick.phoneNumber;
        console.log('[RecordHub] Make call button clicked for:', callContactName, callPhoneNumber);
        onCallStart('OUTGOING');
        return;
      }

      // 2. Incoming call accept clicked
      let isAccept = Boolean(e.target.closest(SELECTORS.acceptCallButtons.join(', ')));
      if (!isAccept) {
        const btn = e.target.closest('button, div[role="button"], span[data-icon]');
        if (btn && !btn.closest('#main') && !btn.closest('#side')) {
          const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
          const txt = (btn.innerText || btn.textContent || '').toLowerCase();
          const icon = (btn.getAttribute('data-icon') || '').toLowerCase();
          if (
            aria.includes('accept') || aria.includes('answer') || aria.includes('pick up') ||
            txt.includes('accept') || txt.includes('answer') ||
            icon.includes('accept') || icon.includes('answer') || icon.includes('phone')
          ) {
            if (!aria.includes('decline') && !aria.includes('reject') && !aria.includes('end') && !aria.includes('hang') && !aria.includes('mute') &&
                !txt.includes('decline') && !txt.includes('reject') && !txt.includes('end') && !txt.includes('hang') && !txt.includes('mute') &&
                !icon.includes('decline') && !icon.includes('reject') && !icon.includes('hangup') && !icon.includes('cancel')) {
              isAccept = true;
            }
          }
        }
      }

      if (isAccept) {
        callDirection = 'INCOMING';

        // Direct inspection of button's card container (STRICT: outside #main and #side)
        const card = e.target.closest('div[style*="position"], [role="alertdialog"], [role="dialog"], [data-testid*="call"]') || e.target.parentElement?.parentElement;
        const directContact = (card && !card.closest('#main') && !card.closest('#side'))
          ? extractContactFromCallContainer(card)
          : null;

        if (directContact) {
          const merged = normalizeContactIdentity(
            directContact.phoneNumber || callPhoneNumber,
            (!isPlaceholderContactName(directContact.contactName) && !isPhoneNumberLike(directContact.contactName))
              ? directContact.contactName
              : callContactName
          );
          callContactName = merged.contactName;
          callPhoneNumber = merged.phoneNumber;
        } else {
          const contact = getActiveContactInfo('INCOMING');
          const merged = normalizeContactIdentity(
            contact?.phoneNumber || callPhoneNumber,
            (!isPlaceholderContactName(contact?.contactName) && !isPhoneNumberLike(contact?.contactName))
              ? contact.contactName
              : callContactName
          );
          callContactName = merged.contactName;
          callPhoneNumber = merged.phoneNumber;
        }

        console.log('[RecordHub] Incoming call accept clicked for:', callContactName, callPhoneNumber);
        if (currentCallState === 'idle') {
          onCallStart('INCOMING');
        }
        onCallConnected();
        return;
      }

      // 3. End call button clicked
      if (currentCallState === 'calling' || currentCallState === 'connected') {
        const endBtn = e.target.closest(SELECTORS.endCallButtons.join(', '));
        if (endBtn) {
          console.log('[RecordHub] End call button clicked.');
          onCallEnd(true);
        }
      }
    }, true);
  }

  // Window unload / refresh handler to ensure active call is never left hanging
  window.addEventListener('beforeunload', () => {
    if (currentCallState === 'calling' || currentCallState === 'connected') {
      onCallEnd();
    }
  });

  // ─── Floating HUD Indicator ────────────────────────────────────────────────

  function showCallIndicator(statusText = 'Tracking') {
    let indicator = document.getElementById('recordhub-call-indicator');
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.id = 'recordhub-call-indicator';
      indicator.innerHTML = `
        <div class="recordhub-indicator-content">
          <div class="recordhub-indicator-dot"></div>
          <span class="recordhub-indicator-label">RecordHub Live</span>
          <span class="recordhub-indicator-contact"></span>
          <span class="recordhub-indicator-duration">00:00</span>
        </div>
      `;
      const host = document.body || document.documentElement;
      if (host) host.appendChild(indicator);
    }

    const contactEl = indicator.querySelector('.recordhub-indicator-contact');
    const validContact = (callContactName && !isPlaceholderContactName(callContactName))
      ? callContactName
      : (isPhoneNumberLike(callPhoneNumber) ? callPhoneNumber : 'Unknown');
    if (contactEl) contactEl.textContent = validContact;
    indicator.classList.add('active');
  }

  function updateCallIndicator(seconds) {
    const indicator = document.getElementById('recordhub-call-indicator');
    if (!indicator) return;

    const durationEl = indicator.querySelector('.recordhub-indicator-duration');
    if (durationEl) {
      const mins = Math.floor(seconds / 60);
      const secs = seconds % 60;
      durationEl.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
  }

  function hideCallIndicator() {
    const indicator = document.getElementById('recordhub-call-indicator');
    if (indicator) {
      indicator.classList.remove('active');
      setTimeout(() => indicator.remove(), 400);
    }
  }

  // ─── Init ──────────────────────────────────────────────────────────────────

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === 'RECORDHUB_PING') {
        sendResponse({
          ok: true,
          inpageActive: Boolean(document.documentElement?.dataset?.recordhubInpage),
          callState: currentCallState,
        });
      }
    });
  }

  attachClickListeners();
  console.log('[RecordHub] 🚀 Real-time WhatsApp Web tracker initialized with WebRTC & DOM monitoring.');
})();
