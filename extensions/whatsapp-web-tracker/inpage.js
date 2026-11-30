/**
 * RecordHub WhatsApp Web Call Tracker - In-Page WebRTC & WebAudio Audio Recorder
 * 
 * Runs in the webpage context (world: "MAIN") to:
 * 1. Accurately detect call start, connect, and hangup via RTCPeerConnection lifecycle
 * 2. Capture counselor's local microphone via getUserMedia / pc.addTrack
 * 3. Capture receiver/client's audio via MULTI-LAYER INTERCEPTION:
 *    a) AudioNode.prototype.connect Fan-Out: taps directly into WhatsApp Web's
 *       internal WebAssembly / AudioWorklet audio pipeline routing to headphones
 *    b) RTCPeerConnection ontrack & getReceivers: taps incoming WebRTC audio tracks
 *    c) HTMLMediaElement srcObject / play: taps any HTML5 audio playback elements
 * 4. Solves Chromium Bug 933677: keeps remote audio decoding active with in-DOM sink
 * 5. Mixes both channels with 1.5x remote gain so receiver is loud and clear with headphones
 * 6. Packages and streams the mixed WebM audio recording upon call completion
 */

(function () {
  'use strict';

  if (window.__recordhub_inpage_injected) return;
  window.__recordhub_inpage_injected = true;
  if (document.documentElement) {
    document.documentElement.dataset.recordhubInpage = '1';
  }

  window.__recordhub_logs = window.__recordhub_logs || [];
  function logDebug(...args) {
    const str = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    window.__recordhub_logs.push({ t: new Date().toISOString().slice(11, 19), msg: str });
    if (window.__recordhub_logs.length > 100) window.__recordhub_logs.shift();
    console.log('[RecordHub Inpage]', ...args);
  }

  logDebug('🚀 Initializing WhatsApp Web two-way audio recorder with WebAudio fan-out & headphone support...');

  let localAudioStream = null;
  let remoteAudioStream = null;
  const knownLocalTracks = new Map(); // trackId -> MediaStreamTrack
  const knownRemoteTracks = new Map(); // trackId -> { track, stream, label }
  const persistentWebAudioStreams = new Set(); // MediaStream instances from AudioNode fan-out
  let remoteAudioSink = null;
  let audioContext = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let isRecordingCall = false;
  let discardStoppedRecording = false;
  let currentCallId = null;
  let activeRecordingCallId = null;
  let activePeerConnections = new Set();
  let terminationTimer = null;
  let terminationWaitRetries = 0;
  let recordingMonitorInterval = null;
  let lastRecorderError = null;
  const completedAudioCallIds = new Set();
  const failedAudioCallIds = new Set();
  const stoppingAudioCallIds = new Set();
  const diagStats = {
    pcCreatedCount: 0,
    trackEventsCount: 0,
    webAudioHooksCount: 0,
    recorderStartCount: 0,
    chunksCollectedCount: 0,
    lastStopReason: null,
  };

  function markBoundedSet(setObj, val) {
    if (!val) return;
    setObj.add(val);
    if (setObj.size > 50) {
      const first = setObj.values().next().value;
      setObj.delete(first);
    }
  }

  function getDiagSnapshot() {
    return {
      pcCreatedCount: diagStats.pcCreatedCount,
      activePcCount: activePeerConnections.size,
      trackEventsCount: diagStats.trackEventsCount,
      webAudioHooksCount: diagStats.webAudioHooksCount,
      recorderStartCount: diagStats.recorderStartCount,
      chunksCollectedCount: diagStats.chunksCollectedCount,
      knownLocalTracks: knownLocalTracks.size,
      knownRemoteTracks: knownRemoteTracks.size,
      persistentWebAudioStreams: persistentWebAudioStreams.size,
      audioContextState: audioContext ? audioContext.state : 'none',
      mediaRecorderState: mediaRecorder ? mediaRecorder.state : 'none',
      uiActive: hasActiveCallUi(),
      lastStopReason: diagStats.lastStopReason,
      lastRecorderError: lastRecorderError || null,
    };
  }

  function emitAudioFailed(callId, reason) {
    if (callId && (completedAudioCallIds.has(callId) || failedAudioCallIds.has(callId))) {
      return;
    }
    if (callId) markBoundedSet(failedAudioCallIds, callId);
    const diagnostics = getDiagSnapshot();
    logDebug('⚠️ Emitting RECORDHUB_AUDIO_FAILED:', callId, reason, diagnostics);
    window.postMessage({
      type: 'RECORDHUB_AUDIO_FAILED',
      callId: callId || null,
      reason,
      diagnostics,
      debugLogs: (window.__recordhub_logs || []).slice(-30),
    }, '*');
  }

  function hasLiveMediaTracks() {
    for (const track of knownLocalTracks.values()) {
      if (track && track.readyState === 'live') return true;
    }
    for (const entry of knownRemoteTracks.values()) {
      if (entry?.track && entry.track.readyState === 'live') return true;
    }
    return false;
  }

  function cancelTerminationTimer() {
    if (terminationTimer) {
      clearTimeout(terminationTimer);
      terminationTimer = null;
    }
    terminationWaitRetries = 0;
  }

  function isLocalMicrophoneActive() {
    if (!localAudioStream) return false;
    const tracks = localAudioStream.getAudioTracks();
    return tracks.some((t) => t.readyState === 'live');
  }

  function isRemoteAudioActive() {
    if (!remoteAudioStream) return false;
    const tracks = remoteAudioStream.getAudioTracks();
    return tracks.some((t) => t.readyState === 'live');
  }

  function hasConnectedPeerConnection() {
    for (const pc of activePeerConnections) {
      if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected') {
        return true;
      }
    }
    return false;
  }

  function hasActiveCallUi() {
    const endCallSelectors = [
      '[data-testid*="end-call"]',
      '[data-testid*="call-cancel"]',
      'button[aria-label*="End call" i]',
      'button[aria-label*="Hang up" i]',
      'button[aria-label*="Leave call" i]',
      'span[data-icon*="ic-call-end"]',
      '[data-icon*="call-end"]',
      'span[data-icon="hangup"]',
      'span[data-icon="call-end"]',
      'span[data-icon="call-cancel"]',
    ];

    for (const sel of endCallSelectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        if (!el.closest('#main') && !el.closest('#side')) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Chromium WebRTC Bug 933677 Workaround:
   * Keeps Chromium's WebRTC audio decoding pipeline active.
   */
  function activateRemoteAudioPipeline(stream) {
    if (!stream) return;
    try {
      if (!remoteAudioSink) {
        remoteAudioSink = document.createElement('audio');
        remoteAudioSink.id = 'recordhub-remote-audio-sink';
        remoteAudioSink.style.position = 'fixed';
        remoteAudioSink.style.top = '-9999px';
        remoteAudioSink.style.left = '-9999px';
        remoteAudioSink.style.width = '1px';
        remoteAudioSink.style.height = '1px';
        remoteAudioSink.style.opacity = '0';
        remoteAudioSink.style.pointerEvents = 'none';
        remoteAudioSink.muted = true;
        remoteAudioSink.autoplay = true;
        remoteAudioSink.playsInline = true;
        (document.body || document.documentElement).appendChild(remoteAudioSink);
      }

      if (remoteAudioSink.srcObject !== stream) {
        remoteAudioSink.srcObject = stream;
      }

      const p = remoteAudioSink.play();
      if (p !== undefined) {
        p.catch((err) => {
          console.debug('[RecordHub Inpage] Note: Remote audio sink play promise:', err);
        });
      }
    } catch (err) {
      console.warn('[RecordHub Inpage] Failed to activate remote audio sink:', err);
    }
  }

  function updateLocalTrack(track) {
    if (!track || track.kind !== 'audio') return;
    try {
      logDebug('🎙️ Bound local audio track:', track.id, track.readyState);
      knownLocalTracks.set(track.id, track);
      localAudioStream = new MediaStream([track]);
      if (isRecordingCall && audioContext) {
        attachStreamToMixer(localAudioStream, 'local');
      } else if (currentCallId && !isRecordingCall) {
        startCallRecording();
      }
    } catch (err) {
      console.warn('[RecordHub Inpage] Error binding local audio track:', err);
    }
  }

  function updateRemoteTrack(track, stream, sourceLabel = 'remote') {
    if (!track || track.kind !== 'audio') return;
    try {
      track.enabled = true;
      const s = stream || new MediaStream([track]);
      remoteAudioStream = s;
      knownRemoteTracks.set(track.id, { track, stream: s, label: sourceLabel });

      logDebug(`🔊 Bound ${sourceLabel} audio track:`, track.id, 'readyState:', track.readyState, 'muted:', track.muted);

      // Keep Chromium decoding active
      activateRemoteAudioPipeline(s);

      // Attach IMMEDIATELY to mixer (do NOT block on unmute event to avoid deadlock)
      if (isRecordingCall && audioContext) {
        attachStreamToMixer(s, sourceLabel);
      } else if (currentCallId && !isRecordingCall) {
        startCallRecording();
      }

      // If muted, also re-attach once unmute fires as extra assurance
      if (track.muted) {
        track.addEventListener('unmute', () => {
          logDebug(`🔊 Track ${track.id} unmuted event received.`);
          activateRemoteAudioPipeline(s);
          if (isRecordingCall && audioContext) {
            attachStreamToMixer(s, sourceLabel);
          }
        }, { once: true });
      }
    } catch (err) {
      console.warn('[RecordHub Inpage] Error binding remote audio track:', err);
    }
  }

  /**
   * Scan SDP for caller phone number or WhatsApp JID
   */
  function inspectSdpForCallerInfo(sdp, source, sdpType) {
    if (!sdp || typeof sdp !== 'string') return;
    try {
      const jidMatch = sdp.match(/(\d{7,15})@(?:s\.whatsapp\.net|c\.us)/);
      if (jidMatch && jidMatch[1]) {
        const phone = `+${jidMatch[1]}`;
        logDebug(`📡 Detected phone number from WebRTC ${source} (${sdpType || ''}) SDP JID:`, phone);
        window.postMessage({ type: 'RECORDHUB_PHONE_DETECTED', phoneNumber: phone, source: source, sdpType: sdpType }, '*');
        return;
      }

      const numMatch = sdp.match(/(?:phone|call|jid|user|peer|caller)[=: ]+["']?(\+?\d{7,15})["']?/i);
      if (numMatch && numMatch[1]) {
        const phone = numMatch[1].startsWith('+') ? numMatch[1] : `+${numMatch[1]}`;
        logDebug(`📡 Detected phone number from WebRTC ${source} (${sdpType || ''}) SDP attribute:`, phone);
        window.postMessage({ type: 'RECORDHUB_PHONE_DETECTED', phoneNumber: phone, source: source, sdpType: sdpType }, '*');
      }
    } catch (err) {
      console.warn('[RecordHub Inpage] Error parsing SDP:', err);
    }
  }

  // ─── 1. Intercept AudioNode.prototype.connect (WebAudio / AudioWorklet Fan-Out) ──
  // WhatsApp Web routes decoded incoming voice from WebAssembly/AudioWorklet
  // directly into AudioContext.destination (the user's headphones).
  // We fan-out any node connecting to destination into a MediaStreamDestination
  // so the recording captures EXACTLY what the user hears in their headphones!

  const origAudioNodeConnect = AudioNode.prototype.connect;
  const hookedAudioNodes = new WeakSet();

  AudioNode.prototype.connect = function (destination, outputIndex, inputIndex) {
    try {
      const ctx = this.context;
      const isLiveAudioCtx = ctx && !(window.OfflineAudioContext && ctx instanceof OfflineAudioContext) && typeof ctx.createMediaStreamDestination === 'function';
      const isDestination = isLiveAudioCtx && destination && (
        destination === ctx.destination ||
        (window.AudioDestinationNode && destination instanceof AudioDestinationNode)
      );

      // If an audio node connects to the speaker/headphone destination, it's receiver voice or call audio!
      if (isDestination && !hookedAudioNodes.has(this) && this !== ctx.__recordhub_dest_node) {
        hookedAudioNodes.add(this);
        diagStats.webAudioHooksCount++;
        logDebug('🎧 Intercepted AudioNode connecting to headphones/destination:', this.constructor.name);

        if (!ctx.__recordhub_stream_dest) {
          ctx.__recordhub_stream_dest = ctx.createMediaStreamDestination();
        }

        // Fan-out: connect this audio node to our recording stream destination as well
        origAudioNodeConnect.call(this, ctx.__recordhub_stream_dest);

        const destStream = ctx.__recordhub_stream_dest.stream;
        persistentWebAudioStreams.add(destStream);
        if (destStream && destStream.getAudioTracks().length > 0) {
          const track = destStream.getAudioTracks()[0];
          logDebug('🎚️ Feeding WebAudio headphone output into recording mixer:', track.id);
          updateRemoteTrack(track, destStream, 'webaudio_remote');
        }
      }
    } catch (err) {
      console.warn('[RecordHub Inpage] Error in AudioNode.connect interceptor:', err);
    }

    return origAudioNodeConnect.apply(this, arguments);
  };

  // ─── 2. Intercept navigator.mediaDevices.getUserMedia (Local Microphone) ───

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

    navigator.mediaDevices.getUserMedia = async function (constraints) {
      try {
        const stream = await origGetUserMedia(constraints);
        try {
          if (constraints && (constraints.audio || constraints.audio === true)) {
            const audioTracks = stream.getAudioTracks();
            if (audioTracks.length > 0) {
              logDebug('🎙️ Captured local mic from getUserMedia.');
              updateLocalTrack(audioTracks[0]);
            }
          }
        } catch (err) {
          console.warn('[RecordHub Inpage] Error capturing local mic stream:', err);
        }
        return stream;
      } catch (permErr) {
        if (constraints && constraints.audio) {
          const reason = `Microphone permission unavailable (${permErr?.name || 'Error'}: ${permErr?.message || 'denied'})`;
          logDebug('⚠️ getUserMedia audio failed:', reason);
          emitAudioFailed(activeRecordingCallId || currentCallId, reason);
        }
        throw permErr;
      }
    };
  }

  // ─── 3. Intercept HTMLMediaElement.prototype.srcObject (WhatsApp Audio Playback) ───

  const origSrcObjectDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');
  if (origSrcObjectDescriptor && origSrcObjectDescriptor.set) {
    const origSetSrcObject = origSrcObjectDescriptor.set;
    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
      set: function (stream) {
        try {
          if (this.id !== 'recordhub-remote-audio-sink' && stream && typeof stream.getAudioTracks === 'function') {
            const tracks = stream.getAudioTracks();
            if (tracks.length > 0) {
              const trackId = tracks[0].id;
              const isLocal = localAudioStream && localAudioStream.getAudioTracks().some((t) => t.id === trackId);
              if (!isLocal) {
                logDebug('🎧 Intercepted WhatsApp audio element srcObject:', trackId);
                updateRemoteTrack(tracks[0], stream, 'element_remote');
              }
            }
          }
        } catch (e) {
          console.warn('[RecordHub Inpage] Error in srcObject interceptor:', e);
        }
        return origSetSrcObject.call(this, stream);
      },
      get: function () {
        return origSrcObjectDescriptor.get ? origSrcObjectDescriptor.get.call(this) : undefined;
      },
      configurable: true,
      enumerable: true,
    });
  }

  // ─── 4. Intercept RTCRtpSender.prototype.replaceTrack ─────────────────────

  if (window.RTCRtpSender && window.RTCRtpSender.prototype.replaceTrack) {
    const origReplaceTrack = window.RTCRtpSender.prototype.replaceTrack;
    window.RTCRtpSender.prototype.replaceTrack = function (track) {
      if (track && track.kind === 'audio') {
        updateLocalTrack(track);
      }
      return origReplaceTrack.apply(this, arguments);
    };
  }

  // ─── 5. Intercept RTCPeerConnection (Remote Audio & Call Lifecycle) ────────

  const OriginalRTCPeerConnection = window.RTCPeerConnection;
  if (OriginalRTCPeerConnection) {
    window.RTCPeerConnection = function (...args) {
      cancelTerminationTimer();
      const pc = new OriginalRTCPeerConnection(...args);
      const isFirst = activePeerConnections.size === 0;
      activePeerConnections.add(pc);
      diagStats.pcCreatedCount++;

      if (isFirst) {
        logDebug('📡 WebRTC RTCPeerConnection created (call init).');
        window.postMessage({ type: 'RECORDHUB_WA_CALL_INIT' }, '*');
      }

      // Intercept createOffer to detect outgoing call at WebRTC level
      const origCreateOffer = pc.createOffer.bind(pc);
      pc.createOffer = function (...args) {
        logDebug('📡 WebRTC pc.createOffer called -> OUTGOING call detected at WebRTC level');
        window.postMessage({ type: 'RECORDHUB_CALL_DIRECTION_DETECTED', direction: 'OUTGOING' }, '*');
        return origCreateOffer(...args);
      };

      // Intercept createAnswer to detect incoming call at WebRTC level
      const origCreateAnswer = pc.createAnswer.bind(pc);
      pc.createAnswer = function (...args) {
        logDebug('📡 WebRTC pc.createAnswer called -> INCOMING call detected at WebRTC level');
        window.postMessage({ type: 'RECORDHUB_CALL_DIRECTION_DETECTED', direction: 'INCOMING' }, '*');
        return origCreateAnswer(...args);
      };

      // Intercept SDP descriptions to extract phone number/JID and confirm direction
      const origSetRemoteDescription = pc.setRemoteDescription.bind(pc);
      pc.setRemoteDescription = function (description) {
        if (description) {
          if (description.type === 'offer') {
            logDebug('📡 WebRTC pc.setRemoteDescription(offer) -> INCOMING call confirmed at WebRTC level');
            window.postMessage({ type: 'RECORDHUB_CALL_DIRECTION_DETECTED', direction: 'INCOMING' }, '*');
          } else if (description.type === 'answer') {
            logDebug('📡 WebRTC pc.setRemoteDescription(answer) -> OUTGOING call confirmed at WebRTC level');
            window.postMessage({ type: 'RECORDHUB_CALL_DIRECTION_DETECTED', direction: 'OUTGOING' }, '*');
          }
          if (description.sdp) {
            inspectSdpForCallerInfo(description.sdp, 'remote', description.type);
          }
        }
        return origSetRemoteDescription(description);
      };

      const origSetLocalDescription = pc.setLocalDescription.bind(pc);
      pc.setLocalDescription = function (description) {
        if (description) {
          if (description.type === 'answer') {
            logDebug('📡 WebRTC pc.setLocalDescription(answer) -> INCOMING call confirmed at WebRTC level');
            window.postMessage({ type: 'RECORDHUB_CALL_DIRECTION_DETECTED', direction: 'INCOMING' }, '*');
          }
          // Do NOT extract phone numbers from local SDP (that belongs to the local counselor, not the remote lead)
        }
        return origSetLocalDescription(description);
      };

      // Intercept pc.addTrack to capture counselor's local audio track
      const origAddTrack = pc.addTrack.bind(pc);
      pc.addTrack = function (track, ...streams) {
        if (track && track.kind === 'audio') {
          logDebug('🎙️ Captured counselor local audio track via pc.addTrack');
          updateLocalTrack(track);
        }
        return origAddTrack(track, ...streams);
      };

      // Listen for remote audio track from client
      pc.addEventListener('track', (event) => {
        try {
          if (event.track && event.track.kind === 'audio') {
            diagStats.trackEventsCount++;
            logDebug('🔊 Captured remote audio track from client via pc.ontrack:', event.track.id);
            const stream = event.streams && event.streams[0]
              ? event.streams[0]
              : new MediaStream([event.track]);

            cancelTerminationTimer();
            updateRemoteTrack(event.track, stream, 'webrtc_remote');

            if (typeof pc.getSenders === 'function') {
              pc.getSenders().forEach((s) => {
                if (s.track && s.track.kind === 'audio') updateLocalTrack(s.track);
              });
            }

            startCallRecording();
          }
        } catch (trackErr) {
          console.warn('[RecordHub Inpage] Error handling remote audio track:', trackErr);
        }
      });

      // Monitor connection state
      pc.addEventListener('connectionstatechange', () => {
        logDebug('📡 WebRTC connectionState:', pc.connectionState);
        if (pc.connectionState === 'connected') {
          activePeerConnections.add(pc);
          cancelTerminationTimer();
          window.postMessage({ type: 'RECORDHUB_WA_CALL_CONNECTED' }, '*');

          scanReceivers();

          if (typeof pc.getSenders === 'function') {
            pc.getSenders().forEach((s) => {
              if (s.track && s.track.kind === 'audio') updateLocalTrack(s.track);
            });
          }

          startCallRecording();
        } else if (pc.connectionState === 'closed') {
          handlePcClosed(pc);
        } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
          logDebug(`📡 WebRTC connectionState: ${pc.connectionState}. Verifying in 1.5s...`);
          setTimeout(() => {
            if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              handlePcClosed(pc);
            }
          }, 1500);
        }
      });

      pc.addEventListener('iceconnectionstatechange', () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          activePeerConnections.add(pc);
          cancelTerminationTimer();
          window.postMessage({ type: 'RECORDHUB_WA_CALL_CONNECTED' }, '*');
          scanReceivers();
          startCallRecording();
        } else if (pc.iceConnectionState === 'closed') {
          handlePcClosed(pc);
        } else if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          logDebug(`📡 WebRTC iceConnectionState: ${pc.iceConnectionState}. Verifying in 1.5s...`);
          setTimeout(() => {
            if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
              handlePcClosed(pc);
            }
          }, 1500);
        }
      });

      const origClose = pc.close.bind(pc);
      pc.close = function () {
        logDebug('📡 pc.close() invoked.');
        handlePcClosed(pc);
        return origClose();
      };

      return pc;
    };

    Object.assign(window.RTCPeerConnection, OriginalRTCPeerConnection);
    window.RTCPeerConnection.prototype = OriginalRTCPeerConnection.prototype;
    if (window.webkitRTCPeerConnection && window.webkitRTCPeerConnection === OriginalRTCPeerConnection) {
      window.webkitRTCPeerConnection = window.RTCPeerConnection;
    }
  }

  function scanReceivers() {
    for (const pc of activePeerConnections) {
      if (typeof pc.getReceivers === 'function') {
        pc.getReceivers().forEach((r) => {
          if (r.track && r.track.kind === 'audio' && r.track.readyState === 'live') {
            const isLocal = knownLocalTracks.has(r.track.id) ||
              (localAudioStream && localAudioStream.getAudioTracks().some((t) => t.id === r.track.id));
            if (!isLocal) {
              if (!knownRemoteTracks.has(r.track.id)) {
                logDebug('🔊 Discovered remote track via scanReceivers():', r.track.id);
                updateRemoteTrack(r.track, new MediaStream([r.track]), 'receiver_scan');
              }
            }
          }
        });
      }
    }
  }

  function handleCallEnded(discardRecording = false, explicitCallId = null, reasonTag = 'unknown') {
    cancelTerminationTimer();
    const resolvedCallId = explicitCallId || activeRecordingCallId || currentCallId;
    diagStats.lastStopReason = reasonTag;

    if (!isRecordingCall && activePeerConnections.size === 0) {
      if (
        !discardRecording &&
        resolvedCallId &&
        !completedAudioCallIds.has(resolvedCallId) &&
        !stoppingAudioCallIds.has(resolvedCallId)
      ) {
        emitAudioFailed(
          resolvedCallId,
          `MediaRecorder never started before call ended (${reasonTag}; pc=${diagStats.pcCreatedCount}, tracks=${diagStats.trackEventsCount}, webAudio=${diagStats.webAudioHooksCount}, err=${lastRecorderError || 'none'})`
        );
      }
      currentCallId = null;
      return;
    }
    if (!activeRecordingCallId && resolvedCallId) {
      activeRecordingCallId = resolvedCallId;
    }
    activePeerConnections.clear();
    logDebug('📵 Call definitively ended. Posting RECORDHUB_WA_CALL_TERMINATED...');
    window.postMessage({ type: 'RECORDHUB_WA_CALL_TERMINATED' }, '*');
    stopCallRecording(discardRecording, resolvedCallId);
    currentCallId = null;
  }

  function normalizeLookupName(str) {
    return String(str || '')
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function coerceWaString(val) {
    if (!val) return '';
    if (typeof val === 'string') return val.trim();
    if (typeof val === 'number') return String(val);
    if (typeof val === 'object') {
      if (typeof val._serialized === 'string') return val._serialized.trim();
      if (typeof val.user === 'string' && typeof val.server === 'string') {
        return `${val.user}@${val.server}`;
      }
      if (typeof val.user === 'string') return val.user.trim();
      if (typeof val.jid === 'string') return val.jid.trim();
      if (typeof val.pnJid === 'string') return val.pnJid.trim();
      if (typeof val.pn === 'string') return val.pn.trim();
      if (typeof val.id === 'string') return val.id.trim();
    }
    return '';
  }

  function extractPhoneFromWaRecord(rec) {
    if (!rec) return '';
    if (typeof rec === 'string') {
      if (/@(?:lid|g\.us|broadcast)/i.test(rec)) return '';
      const jidMatch = rec.match(/(\d{7,15})@(?:c\.us|s\.whatsapp\.net)/i);
      if (jidMatch && jidMatch[1]) return `+${jidMatch[1]}`;
      const digits = rec.replace(/\D/g, '');
      if (digits.length >= 7 && digits.length <= 15 && !/[a-zA-Z]/.test(rec.replace(/^tel:/i, ''))) {
        return `+${digits}`;
      }
      return '';
    }
    if (typeof rec !== 'object') return '';

    const rawCandidates = [
      (rec._serialized || rec.user ? rec : null),
      rec.phoneNumber,
      rec.pnJid,
      rec.pn,
      rec.wid,
      rec.jid,
      rec.peerJid,
      rec.userJid,
      rec.phone,
      rec.value,
      // Only treat rec.id / chatId as a phone JID when it is @c.us or @s.whatsapp.net (never @lid)
      (/@(?:c\.us|s\.whatsapp\.net)$/i.test(coerceWaString(rec.id)) ? rec.id : ''),
      (/@(?:c\.us|s\.whatsapp\.net)$/i.test(coerceWaString(rec.chatId)) ? rec.chatId : ''),
    ];

    for (const item of rawCandidates) {
      const raw = coerceWaString(item);
      if (!raw) continue;
      if (/@(?:lid|g\.us|broadcast)/i.test(raw)) continue;
      const jidMatch = raw.match(/(\d{7,15})@(?:c\.us|s\.whatsapp\.net)/i);
      if (jidMatch && jidMatch[1]) return `+${jidMatch[1]}`;
      const cleaned = raw.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim();
      if (!/[a-zA-Z]/.test(cleaned.replace(/^tel:/i, ''))) {
        const digits = cleaned.replace(/\D/g, '');
        if (digits.length >= 7 && digits.length <= 15) {
          return `+${digits}`;
        }
      }
    }
    return '';
  }

  function namesMatchWa(candidate, targetNorm) {
    const cNorm = normalizeLookupName(candidate);
    if (!cNorm || !targetNorm) return false;
    return cNorm === targetNorm;
  }

  function tryRequireWaModule(name) {
    try {
      if (typeof window.require === 'function') {
        return window.require(name);
      }
    } catch {}
    return null;
  }

  /**
   * Read-only lookup against live WhatsApp Web runtime collections/modules in MAIN world
   * (`WAWebCallCollection`, `WAWebContactCollection`, `WAWebChatCollection`, `WAWebLid1X1MigrationUtils`).
   */
  function resolvePhoneFromWaRuntime({ contactName = '', chatLid = '' } = {}) {
    const targetNorm = normalizeLookupName(contactName);
    const hasUsableName = Boolean(targetNorm && targetNorm !== 'unknown');

    try {
      const lidUtils =
        tryRequireWaModule('WAWebLid1X1MigrationUtils') ||
        tryRequireWaModule('WAWebApiContact') ||
        null;

      const resolveLidRuntime = (rawLid) => {
        const lidStr = coerceWaString(rawLid);
        if (!lidStr || !lidUtils) return '';
        try {
          const widFactory = tryRequireWaModule('WAWebWidFactory');
          const lidWid = widFactory?.createWid?.(lidStr) || widFactory?.createWidFromWidLike?.(lidStr);
          for (const arg of [lidStr, lidWid].filter(Boolean)) {
            if (typeof lidUtils.getPhoneNumber === 'function') {
              const p = extractPhoneFromWaRecord(lidUtils.getPhoneNumber(arg));
              if (p) return p;
            }
            if (typeof lidUtils.toPhoneNumber === 'function') {
              const p = extractPhoneFromWaRecord(lidUtils.toPhoneNumber(arg));
              if (p) return p;
            }
          }
        } catch {}
        return '';
      };

      // 1. Check active / most recent Call model in WAWebCallCollection
      const callMod = tryRequireWaModule('WAWebCallCollection');
      const callCollection = callMod?.CallCollection || callMod?.default || callMod || window.Store?.Call;
      const calls = callCollection?.getModelsArray?.() || callCollection?.models || [];
      for (let i = calls.length - 1; i >= 0 && i >= calls.length - 5; i--) {
        const c = calls[i];
        if (!c || typeof c !== 'object') continue;
        const jid = coerceWaString(c.peerJid || c.jid || c.chat?.id || c.id);
        const directPhone = extractPhoneFromWaRecord(jid) || extractPhoneFromWaRecord(c.peerPhoneNumber);
        if (directPhone) {
          if (!hasUsableName) return directPhone;
          const peerName = normalizeLookupName(c.peerName || c.chat?.formattedTitle || c.chat?.name);
          if (!peerName || peerName === targetNorm) return directPhone;
        }
        if (/@lid$/i.test(jid)) {
          const fromLid = resolveLidRuntime(jid);
          if (fromLid) return fromLid;
        }
      }

      // 2. Direct @lid resolution
      if (chatLid) {
        const fromLid = resolveLidRuntime(chatLid);
        if (fromLid) return fromLid;
      }

      // 3. Contact collection match by saved name / pushname / formattedName
      const contactMod = tryRequireWaModule('WAWebContactCollection');
      const contactCol = contactMod?.ContactCollection || contactMod?.default || contactMod || window.Store?.Contact;
      const contacts = contactCol?.getModelsArray?.() || contactCol?.models || [];
      if (hasUsableName && Array.isArray(contacts)) {
        for (const rec of contacts) {
          if (!rec || typeof rec !== 'object') continue;
          const matched =
            namesMatchWa(rec.name, targetNorm) ||
            namesMatchWa(rec.shortName, targetNorm) ||
            namesMatchWa(rec.verifiedName, targetNorm) ||
            namesMatchWa(rec.pushname, targetNorm) ||
            namesMatchWa(rec.formattedName, targetNorm) ||
            namesMatchWa(rec.displayName, targetNorm);
          if (!matched) continue;
          const p =
            extractPhoneFromWaRecord(rec.phoneNumber) ||
            extractPhoneFromWaRecord(rec.userid) ||
            extractPhoneFromWaRecord(rec.id);
          if (p) return p;
          const rId = coerceWaString(rec.id);
          if (/@lid$/i.test(rId)) {
            const fromLid = resolveLidRuntime(rId);
            if (fromLid) return fromLid;
          }
        }
      }

      // 4. Chat collection match by formattedTitle / name
      const chatMod = tryRequireWaModule('WAWebChatCollection');
      const chatCol = chatMod?.ChatCollection || chatMod?.default || chatMod || window.Store?.Chat;
      const chats = chatCol?.getModelsArray?.() || chatCol?.models || [];
      if (Array.isArray(chats)) {
        for (const ch of chats) {
          if (!ch || typeof ch !== 'object') continue;
          const titleMatch = hasUsableName
            ? (namesMatchWa(ch.formattedTitle, targetNorm) || namesMatchWa(ch.name, targetNorm) || namesMatchWa(ch.contact?.name, targetNorm))
            : Boolean(ch.active);
          if (!titleMatch) continue;
          const p =
            extractPhoneFromWaRecord(ch.contact?.phoneNumber) ||
            extractPhoneFromWaRecord(ch.contact?.id) ||
            extractPhoneFromWaRecord(ch.id);
          if (p) return p;
          const cId = coerceWaString(ch.id);
          if (/@lid$/i.test(cId)) {
            const fromLid = resolveLidRuntime(cId);
            if (fromLid) return fromLid;
          }
        }
      }
    } catch {}
    return '';
  }

  function readAllFromStore(store) {
    return new Promise((resolve) => {
      try {
        const items = [];
        const req = store.openCursor();
        req.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor && items.length < 15000) {
            items.push({ key: cursor.key, value: cursor.value });
            cursor.continue();
          } else {
            resolve(items);
          }
        };
        req.onerror = () => resolve(items);
      } catch {
        resolve([]);
      }
    });
  }

  function getFromStore(store, key) {
    return new Promise((resolve) => {
      if (!key) return resolve(null);
      try {
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function scanIndexedDbForPhone(dbName, { contactName = '', chatLid = '' } = {}) {
    const db = await new Promise((resolve) => {
      try {
        const req = indexedDB.open(dbName);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (!db) return '';

    try {
      const storeNames = Array.from(db.objectStoreNames || []);
      const lidStores = storeNames.filter((n) => /lid/i.test(n));
      const contactStores = storeNames.filter((n) => /^contact/i.test(n));
      const callStores = storeNames.filter((n) => /call/i.test(n));
      const chatStores = storeNames.filter((n) => /^chat/i.test(n));

      const lookupLid = async (rawLid) => {
        const lidStr = coerceWaString(rawLid);
        if (!lidStr || lidStores.length === 0) return '';
        const lidDigits = lidStr.replace(/@.*/, '');
        const lidFull = lidStr.includes('@') ? lidStr : `${lidDigits}@lid`;
        for (const sName of lidStores) {
          const tx = db.transaction(sName, 'readonly');
          const store = tx.objectStore(sName);
          for (const candidateKey of [lidFull, lidDigits, lidStr]) {
            const direct = await getFromStore(store, candidateKey);
            const directPhone = extractPhoneFromWaRecord(direct);
            if (directPhone) return directPhone;
          }
          const rows = await readAllFromStore(store);
          for (const entry of rows) {
            const row = entry.value;
            const rKey = String(entry.key || '');
            const rId = row && typeof row === 'object' ? String(row.id || row.lid || rKey) : rKey;
            if (rId === lidFull || rId === lidDigits || rId.startsWith(`${lidDigits}@`)) {
              const p = extractPhoneFromWaRecord(row);
              if (p) return p;
            }
          }
        }
        return '';
      };

      // 1. Direct @lid match when active chat or call row uses multi-device LID
      if (chatLid) {
        const fromLidMap = await lookupLid(chatLid);
        if (fromLidMap) return fromLidMap;
        for (const sName of contactStores) {
          const tx = db.transaction(sName, 'readonly');
          const store = tx.objectStore(sName);
          const direct = await getFromStore(store, chatLid);
          const p = extractPhoneFromWaRecord(direct);
          if (p) return p;
        }
      }

      // 2. Match saved contact name / displayName / pushname against contact store
      const targetNorm = normalizeLookupName(contactName);
      if (targetNorm && targetNorm !== 'unknown') {
        let tier1Lid = '';
        let tier2Phone = '';
        let tier2Lid = '';

        for (const sName of contactStores) {
          const tx = db.transaction(sName, 'readonly');
          const rows = await readAllFromStore(tx.objectStore(sName));
          for (const entry of rows) {
            const rec = entry.value;
            if (!rec || typeof rec !== 'object') continue;
            const isPrimaryMatch =
              namesMatchWa(rec.name, targetNorm) ||
              namesMatchWa(rec.displayName, targetNorm) ||
              namesMatchWa(rec.formattedName, targetNorm) ||
              namesMatchWa(rec.fullName, targetNorm);
            const altMatch =
              namesMatchWa(rec.shortName, targetNorm) ||
              namesMatchWa(rec.verifiedName, targetNorm) ||
              namesMatchWa(rec.pushname, targetNorm) ||
              namesMatchWa(rec.notifyName, targetNorm);
            if (!isPrimaryMatch && !altMatch) continue;

            const directPhone = extractPhoneFromWaRecord(rec);
            const recId = coerceWaString(rec.id || entry.key);
            if (isPrimaryMatch) {
              if (directPhone) return directPhone;
              if (!tier1Lid && /@lid$/i.test(recId)) {
                tier1Lid = recId;
              }
            } else {
              if (!tier2Phone && directPhone) tier2Phone = directPhone;
              if (!tier2Lid && /@lid$/i.test(recId)) {
                tier2Lid = recId;
              }
            }
          }
        }

        if (tier1Lid) {
          const resolved = await lookupLid(tier1Lid);
          if (resolved) return resolved;
        }
        if (tier2Phone) return tier2Phone;
        if (tier2Lid) {
          const resolved = await lookupLid(tier2Lid);
          if (resolved) return resolved;
        }

        // 3. Fallback: match call-log stores when linked to matching contact/lid
        for (const sName of callStores) {
          const tx = db.transaction(sName, 'readonly');
          const rows = await readAllFromStore(tx.objectStore(sName));
          for (let i = rows.length - 1; i >= 0; i--) {
            const rec = rows[i]?.value;
            if (!rec || typeof rec !== 'object') continue;
            const cName = normalizeLookupName(rec.name || rec.peerName || rec.formattedTitle);
            if (cName !== targetNorm) continue;
            const p = extractPhoneFromWaRecord(rec);
            if (p) return p;
            const peer = coerceWaString(rec.peerJid || rec.jid || rec.id);
            if (/@lid$/i.test(peer)) {
              const resolved = await lookupLid(peer);
              if (resolved) return resolved;
            }
          }
        }

        // 4. Fallback: match chat store by formatted title/name
        for (const sName of chatStores) {
          const tx = db.transaction(sName, 'readonly');
          const rows = await readAllFromStore(tx.objectStore(sName));
          for (const entry of rows) {
            const rec = entry.value;
            if (!rec || typeof rec !== 'object') continue;
            const cName = normalizeLookupName(rec.name || rec.formattedTitle || rec.title);
            if (cName !== targetNorm) continue;
            const p = extractPhoneFromWaRecord(rec);
            if (p) return p;
            const rId = coerceWaString(rec.id || entry.key);
            if (/@lid$/i.test(rId)) {
              const resolved = await lookupLid(rId);
              if (resolved) return resolved;
            }
          }
        }
      }

      return '';
    } catch {
      return '';
    } finally {
      try {
        db.close();
      } catch {}
    }
  }

  /**
   * Read-only lookup against WhatsApp Web's runtime Store modules + IndexedDB databases
   * (`model-storage` / `wawc`: `contact`, `lid-mapping`, `call-log`, `chat`)
   * so saved contacts and `@lid` chats resolve to their real phone numbers even when DOM hides digits.
   */
  async function resolvePhoneFromModelStorage({ contactName = '', chatLid = '' } = {}) {
    const fromRuntime = resolvePhoneFromWaRuntime({ contactName, chatLid });
    if (fromRuntime) return fromRuntime;

    if (typeof indexedDB === 'undefined') return '';
    if (typeof indexedDB.databases !== 'function') return '';

    const dbs = await indexedDB.databases().catch(() => []);
    if (!Array.isArray(dbs)) return '';

    const dbNames = Array.from(
      new Set(
        dbs
          .map((d) => d && d.name)
          .filter((n) => typeof n === 'string' && /^(?:model-storage|wawc)/i.test(n))
      )
    );
    // Prioritize model-storage first
    dbNames.sort((a, b) => (a === 'model-storage' ? -1 : b === 'model-storage' ? 1 : a.localeCompare(b)));

    for (const dbName of dbNames) {
      const phone = await scanIndexedDbForPhone(dbName, { contactName, chatLid });
      if (phone) return phone;
    }

    return '';
  }

  window.addEventListener('message', (event) => {
    if (!event.data || typeof event.data.type !== 'string') return;
    if (event.data.type === 'RECORDHUB_CALL_CONTEXT' && event.data.callId) {
      currentCallId = event.data.callId;
      lastRecorderError = null;
      if (isRecordingCall && !activeRecordingCallId) {
        activeRecordingCallId = event.data.callId;
      } else if (!isRecordingCall && (knownLocalTracks.size > 0 || knownRemoteTracks.size > 0 || persistentWebAudioStreams.size > 0 || activePeerConnections.size > 0)) {
        logDebug('🎙️ Known audio tracks/PC exist at call context bind; starting recorder immediately.');
        startCallRecording();
      }
      logDebug('🔗 Bound recording session to callId:', currentCallId);
    } else if (event.data.type === 'RECORDHUB_RESOLVE_CONTACT_PHONE') {
      const reqCallId = event.data.callId || currentCallId || activeRecordingCallId || null;
      const reqName = event.data.contactName || '';
      const reqLid = event.data.chatLid || '';
      resolvePhoneFromModelStorage({ contactName: reqName, chatLid: reqLid })
        .then((phone) => {
          if (phone) {
            logDebug('📒 Resolved phone number from WhatsApp store/IndexedDB:', phone, 'for:', reqName || reqLid);
            window.postMessage(
              {
                type: 'RECORDHUB_PHONE_DETECTED',
                callId: reqCallId,
                contactName: reqName,
                phoneNumber: phone,
                source: 'wa_model_storage',
              },
              '*'
            );
          }
        })
        .catch(() => {});
    } else if (event.data.type === 'RECORDHUB_STOP_RECORDING') {
      const stopCallId = event.data.callId || activeRecordingCallId || currentCallId;
      if (stopCallId && !activeRecordingCallId) {
        activeRecordingCallId = stopCallId;
      }
      logDebug('🛑 Received immediate stop signal from content script. CallId:', stopCallId);
      handleCallEnded(Boolean(event.data.discard), stopCallId, 'content_stop');
    }
  });

  function schedulePcClosedCheck() {
    if (terminationTimer) clearTimeout(terminationTimer);
    terminationTimer = setTimeout(() => {
      if (activePeerConnections.size === 0 && !hasConnectedPeerConnection()) {
        if (hasActiveCallUi() && (hasLiveMediaTracks() || terminationWaitRetries < 5)) {
          terminationWaitRetries++;
          logDebug(`⚠️ Active call UI/tracks still live after PC close (${terminationWaitRetries}). Rechecking...`);
          schedulePcClosedCheck();
          return;
        }
        logDebug('📵 Verified all connections closed. Finalizing call.');
        handleCallEnded(false, null, 'pc_closed');
      }
    }, 1000);
  }

  function handlePcClosed(pc) {
    activePeerConnections.delete(pc);
    logDebug('📡 RTCPeerConnection closed/disconnected. Remaining active connections:', activePeerConnections.size);

    if (hasConnectedPeerConnection()) {
      logDebug('🔄 Secondary connection closed; primary connection still active.');
      return;
    }

    if (activePeerConnections.size === 0) {
      cancelTerminationTimer();
      logDebug('⏳ All WebRTC peer connections closed. Verifying call state...');
      schedulePcClosedCheck();
    }
  }

  // ─── 6. Audio Mixing & MediaRecorder ───────────────────────────────────────

  let mixerDestination = null;
  const attachedSources = new Map(); // trackId -> { source, gainNode, trackId, label }

  function unlockAudioContext() {
    try {
      if (!audioContext || audioContext.state === 'closed') {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioContext && audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
    } catch (_) {}
  }

  // Pre-unlock AudioContext on any user interaction so autoplay policy never suspends it during calls
  window.addEventListener('pointerdown', unlockAudioContext, { capture: true, passive: true });
  window.addEventListener('click', unlockAudioContext, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAudioContext, { capture: true, passive: true });
  window.addEventListener('touchstart', unlockAudioContext, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' || isRecordingCall) {
      ensureAudioContextRunning();
    }
  });

  function ensureAudioContextRunning() {
    if (!audioContext || audioContext.state === 'closed') {
      unlockAudioContext();
    }
    if (audioContext && audioContext.state === 'suspended') {
      audioContext.resume().catch((err) => {
        console.warn('[RecordHub Inpage] Error resuming AudioContext:', err);
      });
    }
  }

  function attachAllKnownSources() {
    for (const [trackId, track] of Array.from(knownLocalTracks.entries())) {
      if (!track || track.readyState === 'ended') {
        knownLocalTracks.delete(trackId);
        continue;
      }
      attachStreamToMixer(new MediaStream([track]), 'local');
    }
    if (localAudioStream) attachStreamToMixer(localAudioStream, 'local');

    for (const stream of Array.from(persistentWebAudioStreams)) {
      const tracks = stream?.getAudioTracks ? stream.getAudioTracks() : [];
      const liveTrack = tracks.find((t) => t.readyState === 'live');
      if (liveTrack) {
        attachStreamToMixer(stream, 'webaudio_remote');
      }
    }
    for (const [trackId, entry] of Array.from(knownRemoteTracks.entries())) {
      if (!entry?.track || entry.track.readyState === 'ended') {
        knownRemoteTracks.delete(trackId);
        continue;
      }
      attachStreamToMixer(entry.stream, entry.label || 'remote');
    }
    if (remoteAudioStream) attachStreamToMixer(remoteAudioStream, 'remote');
  }

  function startCallRecording() {
    if (isRecordingCall) {
      ensureAudioContextRunning();
      attachAllKnownSources();
      return;
    }

    isRecordingCall = true;
    discardStoppedRecording = false;
    activeRecordingCallId = currentCallId;
    recordedChunks = [];
    diagStats.recorderStartCount++;
    lastRecorderError = null;

    try {
      ensureAudioContextRunning();
      if (!audioContext || audioContext.state === 'closed') {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
      }

      mixerDestination = audioContext.createMediaStreamDestination();
      attachAllKnownSources();

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');

      const recorder = new MediaRecorder(mixerDestination.stream, mimeType ? { mimeType } : undefined);
      mediaRecorder = recorder;
      recorder.__recordhubCallId = activeRecordingCallId || currentCallId;
      const sessionChunks = recordedChunks;
      const sessionSources = attachedSources;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          diagStats.chunksCollectedCount++;
          sessionChunks.push(event.data);
        }
      };

      recorder.onerror = (errEvent) => {
        const errMsg = errEvent?.error?.message || errEvent?.message || 'Unknown MediaRecorder runtime error';
        lastRecorderError = errMsg;
        logDebug('❌ MediaRecorder error event:', errMsg);
        const failedCallId = recorder.__recordhubCallId || activeRecordingCallId || currentCallId;
        if (failedCallId) stoppingAudioCallIds.delete(failedCallId);
        isRecordingCall = false;
        cleanupAudio();
        if (failedCallId) {
          emitAudioFailed(failedCallId, `MediaRecorder runtime error: ${errMsg}`);
        }
      };

      recorder.onstop = async () => {
        const stoppedCallId = recorder.__recordhubCallId || activeRecordingCallId || currentCallId;
        if (stoppedCallId) stoppingAudioCallIds.delete(stoppedCallId);
        const shouldDiscard = discardStoppedRecording;
        const chunksSnapshot = sessionChunks.slice();
        const mime = recorder.mimeType || 'audio/webm';
        const entries = Array.from(sessionSources.values());
        const recordedSources = entries.map((e) => `${e.label}_${e.trackId}`);
        const hasLocalAudio = entries.some((e) => e.label.startsWith('local'));
        const hasRemoteAudio = entries.some((e) => !e.label.startsWith('local'));
        const ctxState = audioContext ? audioContext.state : 'none';
        const diagSnapshot = getDiagSnapshot();

        logDebug('🎙️ MediaRecorder stopped. CallId:', stoppedCallId, 'Chunks:', chunksSnapshot.length, 'Discard:', shouldDiscard);
        cleanupAudio();

        if (shouldDiscard) {
          logDebug('ℹ️ Discarding audio for unanswered/declined call:', stoppedCallId);
          return;
        }

        if (chunksSnapshot.length > 0 && entries.length > 0) {
          const audioBlob = new Blob(chunksSnapshot, { type: mime });
          if (audioBlob.size === 0) {
            emitAudioFailed(stoppedCallId, `Recorded Blob size was 0 bytes (AudioContext state: ${ctxState})`);
            return;
          }
          if (stoppedCallId) {
            markBoundedSet(completedAudioCallIds, stoppedCallId);
          }
          logDebug('📦 Audio recording packaged. Size:', audioBlob.size, 'bytes. Sources:', recordedSources);

          const reader = new FileReader();
          reader.onloadend = () => {
            window.postMessage({
              type: 'RECORDHUB_AUDIO_RECORDED',
              callId: stoppedCallId,
              audioDataUrl: reader.result,
              fileSizeBytes: audioBlob.size,
              mimeType: mime,
              attachedSources: recordedSources,
              audioDiagnostics: {
                ...diagSnapshot,
                hasLocalAudio,
                hasRemoteAudio,
                sourceCount: entries.length,
                audioContextState: ctxState,
              },
              debugLogs: (window.__recordhub_logs || []).slice(-30),
            }, '*');
          };
          reader.onerror = () => {
            completedAudioCallIds.delete(stoppedCallId);
            emitAudioFailed(stoppedCallId, 'FileReader failed to encode recorded audio Blob');
          };
          reader.readAsDataURL(audioBlob);
        } else {
          const reason = entries.length === 0
            ? `No live audio tracks attached (AudioContext state: ${ctxState}, pc=${diagSnapshot.pcCreatedCount})`
            : `No audio chunks collected (AudioContext state: ${ctxState}, sources: ${entries.length})`;
          console.warn('[RecordHub Inpage]', reason);
          emitAudioFailed(stoppedCallId, reason);
        }
      };

      recorder.start(1000); // 1-second timeslices
      logDebug('✅ MediaRecorder started successfully on mixed WebRTC + WebAudio streams.');

      // Active 1-second background monitor to ensure newly appearing remote tracks attach without delay
      if (recordingMonitorInterval) clearInterval(recordingMonitorInterval);
      recordingMonitorInterval = setInterval(() => {
        if (!isRecordingCall) {
          clearInterval(recordingMonitorInterval);
          recordingMonitorInterval = null;
          return;
        }
        ensureAudioContextRunning();
        scanReceivers();
        attachAllKnownSources();
      }, 1000);
    } catch (err) {
      console.error('[RecordHub Inpage] Failed to start MediaRecorder:', err);
      lastRecorderError = err?.message || String(err);
      isRecordingCall = false;
      emitAudioFailed(activeRecordingCallId || currentCallId, `MediaRecorder error: ${lastRecorderError}`);
    }
  }

  function attachStreamToMixer(stream, label) {
    if (!audioContext || !mixerDestination || !stream) return;
    try {
      ensureAudioContextRunning();
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) return;

      const track = audioTracks[0];
      if (!track || track.readyState === 'ended') return;
      track.enabled = true;

      const trackId = track.id;
      if (attachedSources.has(trackId)) {
        return; // Deduplicate strictly by trackId across all labels to avoid double gain/echo
      }

      // If attaching remote audio, guarantee the dummy sink is active to satisfy Chromium's pipeline
      if (label.includes('remote')) {
        activateRemoteAudioPipeline(stream);
      }

      const singleTrackStream = new MediaStream([track]);
      const source = audioContext.createMediaStreamSource(singleTrackStream);
      const gainNode = audioContext.createGain();
      // Boost remote receiver audio to 1.5x to ensure loud & clear playback against headphones
      gainNode.gain.value = label.includes('remote') ? 1.5 : 1.0;

      source.connect(gainNode);
      gainNode.connect(mixerDestination);

      attachedSources.set(trackId, { source, gainNode, trackId, label });
      logDebug(`🎚️ Connected ${label}_${trackId} to recording mixer (gain: ${gainNode.gain.value}). Total active sources: ${attachedSources.size}`);
    } catch (e) {
      console.warn(`[RecordHub Inpage] Could not attach ${label} audio to mixer:`, e);
    }
  }

  function stopCallRecording(discard = false, explicitCallId = null) {
    if (recordingMonitorInterval) {
      clearInterval(recordingMonitorInterval);
      recordingMonitorInterval = null;
    }

    const targetCallId = explicitCallId || activeRecordingCallId || currentCallId;
    if (!isRecordingCall) {
      if (
        !discard &&
        targetCallId &&
        !completedAudioCallIds.has(targetCallId) &&
        !stoppingAudioCallIds.has(targetCallId)
      ) {
        emitAudioFailed(targetCallId, `stopCallRecording called while not recording (${diagStats.lastStopReason || 'no-start'})`);
      }
      return;
    }
    isRecordingCall = false;
    discardStoppedRecording = Boolean(discard);

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try {
        if (targetCallId) markBoundedSet(stoppingAudioCallIds, targetCallId);
        mediaRecorder.__recordhubCallId = targetCallId;
        if (typeof mediaRecorder.requestData === 'function') {
          try { mediaRecorder.requestData(); } catch (_) {}
        }
        mediaRecorder.stop();
      } catch (e) {
        if (targetCallId) stoppingAudioCallIds.delete(targetCallId);
        console.warn('[RecordHub Inpage] Error stopping mediaRecorder:', e);
        cleanupAudio();
        if (!discard && targetCallId) {
          emitAudioFailed(targetCallId, `Error stopping MediaRecorder: ${e?.message || e}`);
        }
      }
    } else {
      if (targetCallId) stoppingAudioCallIds.delete(targetCallId);
      cleanupAudio();
      if (!discard && targetCallId) {
        emitAudioFailed(targetCallId, 'MediaRecorder was already inactive before stop');
      }
    }
  }

  function cleanupAudio() {
    if (recordingMonitorInterval) {
      clearInterval(recordingMonitorInterval);
      recordingMonitorInterval = null;
    }
    // Disconnect WebAudio nodes without closing the unlocked AudioContext so future calls stay unlocked
    for (const entry of attachedSources.values()) {
      try { entry.source?.disconnect(); } catch (_) {}
      try { entry.gainNode?.disconnect(); } catch (_) {}
    }
    attachedSources.clear();
    mixerDestination = null;
    if (remoteAudioSink) {
      try {
        remoteAudioSink.pause();
        remoteAudioSink.srcObject = null;
      } catch (_) {}
    }
    mediaRecorder = null;
    localAudioStream = null;
    remoteAudioStream = null;
    // Prune ended tracks while keeping persistent WebAudio streams for Call #2+
    for (const [tid, track] of knownLocalTracks.entries()) {
      if (!track || track.readyState === 'ended') knownLocalTracks.delete(tid);
    }
    for (const [tid, entry] of knownRemoteTracks.entries()) {
      if (!entry?.track || entry.track.readyState === 'ended') knownRemoteTracks.delete(tid);
    }
    activeRecordingCallId = null;
    discardStoppedRecording = false;
  }

  logDebug('✅ Full WebRTC & WebAudio dual-stream recorder initialized.');
})();
