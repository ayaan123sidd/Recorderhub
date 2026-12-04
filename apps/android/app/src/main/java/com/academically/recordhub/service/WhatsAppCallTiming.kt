package com.academically.recordhub.service

internal class WhatsAppCallTiming(private val firstPostedAt: Long) {
    private var chronometerStart: Long? = null
    private var connectedAt: Long? = null
    private var audioCommStartedAt: Long? = null
    private var sawRinging = false
    private var currentlyRinging = false
    private var sawVoipAudioInactive = false
    private var sawConnectedSignal = false

    fun observe(
        postedAt: Long,
        timerStart: Long?,
        ringing: Boolean,
        connected: Boolean,
        observedElapsedMs: Long? = null,
        voipAudioActive: Boolean = false
    ) {
        currentlyRinging = ringing
        sawRinging = sawRinging || ringing
        if (!voipAudioActive) {
            sawVoipAudioInactive = true
        }
        if (timerStart != null) {
            chronometerStart = minOf(chronometerStart ?: timerStart, timerStart)
            sawConnectedSignal = true
        }
        if (observedElapsedMs != null && observedElapsedMs > 0L) {
            val inferredStart = (postedAt - observedElapsedMs).coerceAtLeast(1L)
            chronometerStart = minOf(chronometerStart ?: inferredStart, inferredStart)
            sawConnectedSignal = true
        }
        if (voipAudioActive && audioCommStartedAt == null && (!ringing || sawVoipAudioInactive)) {
            audioCommStartedAt = postedAt
        }
        if (connected) {
            sawConnectedSignal = true
            if (connectedAt == null) connectedAt = postedAt
        }
    }

    fun observeAudioState(now: Long, voipAudioActive: Boolean) {
        if (!voipAudioActive) {
            sawVoipAudioInactive = true
            return
        }
        if (audioCommStartedAt == null && (!currentlyRinging || sawVoipAudioInactive)) {
            audioCommStartedAt = now
        }
    }

    fun hasConnected(): Boolean = chronometerStart != null || connectedAt != null || sawConnectedSignal

    fun finish(endedAt: Long): Result {
        val startedAt = minOf(firstPostedAt, chronometerStart ?: firstPostedAt, endedAt)
        val lifetimeMs = (endedAt - startedAt).coerceAtLeast(0L)
        val hasExplicitConnect = chronometerStart != null || connectedAt != null || sawConnectedSignal
        val audioTransitionedToCall = sawVoipAudioInactive && audioCommStartedAt != null
        val answered = hasExplicitConnect || audioTransitionedToCall || (!sawRinging && (audioCommStartedAt != null || lifetimeMs >= 3_000L))

        val effectiveConnectedAt = when {
            chronometerStart != null -> chronometerStart!!
            connectedAt != null -> {
                val sinceConnectMs = endedAt - connectedAt!!
                // Guard against late UI notification updates (e.g. leaving full-screen call UI right before hangup)
                if (audioCommStartedAt != null && audioCommStartedAt!! < connectedAt!!) {
                    audioCommStartedAt!!
                } else if (sinceConnectMs <= 3_000L && lifetimeMs >= 45_000L) {
                    startedAt
                } else {
                    connectedAt!!
                }
            }
            audioCommStartedAt != null -> audioCommStartedAt!!
            else -> startedAt
        }

        val source = when {
            chronometerStart != null -> "notification chronometer"
            connectedAt != null || sawConnectedSignal -> "connected notification"
            audioCommStartedAt != null -> "voip audio active"
            sawRinging -> "unanswered"
            answered -> "notification lifetime"
            else -> "transient notification"
        }

        val seconds = if (answered) {
            val rawSeconds = ((endedAt - effectiveConnectedAt).coerceAtLeast(0L) / 1000L).toInt()
            if (rawSeconds > 0) {
                rawSeconds
            } else if (lifetimeMs >= 2000L && hasExplicitConnect) {
                1
            } else {
                0
            }
        } else {
            0
        }
        return Result(startedAt, endedAt, seconds, answered, source)
    }

    data class Result(
        val startedAt: Long,
        val endedAt: Long,
        val durationSeconds: Int,
        val answered: Boolean,
        val source: String
    )
}
