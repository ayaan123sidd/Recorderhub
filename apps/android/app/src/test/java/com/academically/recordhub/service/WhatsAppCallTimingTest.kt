package com.academically.recordhub.service

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WhatsAppCallTimingTest {
    @Test
    fun usesEarlierChronometerWhenNotificationArrivesNearHangUp() {
        val timing = WhatsAppCallTiming(firstPostedAt = 399_000)
        timing.observe(postedAt = 399_000, timerStart = 100_000, ringing = false, connected = true)

        val call = timing.finish(400_000)

        assertEquals(100_000L, call.startedAt)
        assertEquals(400_000L, call.endedAt)
        assertEquals(300, call.durationSeconds)
        assertTrue(call.answered)
    }

    @Test
    fun connectedNotificationExcludesRingingAndKeepsInitialCallTime() {
        val timing = WhatsAppCallTiming(firstPostedAt = 90_000)
        timing.observe(postedAt = 90_000, timerStart = null, ringing = true, connected = false)
        timing.observe(postedAt = 100_000, timerStart = null, ringing = false, connected = true)
        timing.observe(postedAt = 101_000, timerStart = null, ringing = false, connected = true)

        val call = timing.finish(400_000)

        assertEquals(90_000L, call.startedAt)
        assertEquals(300, call.durationSeconds)
    }

    @Test
    fun unansweredAndShortAnsweredCallsRemainDistinct() {
        val ringing = WhatsAppCallTiming(firstPostedAt = 100_000)
        ringing.observe(postedAt = 100_000, timerStart = null, ringing = true, connected = false)
        val unanswered = ringing.finish(120_000)
        assertFalse(unanswered.answered)
        assertEquals(0, unanswered.durationSeconds)

        val connected = WhatsAppCallTiming(firstPostedAt = 100_000)
        connected.observe(postedAt = 100_000, timerStart = 100_000, ringing = false, connected = true)
        val shortCall = connected.finish(100_500)
        assertTrue(shortCall.answered)
        assertEquals(0, shortCall.durationSeconds)
    }

    @Test
    fun observedElapsedTimerRecoversDurationWithoutChronometerExtra() {
        val timing = WhatsAppCallTiming(firstPostedAt = 100_000)
        timing.observe(postedAt = 105_000, timerStart = null, ringing = true, connected = false)
        timing.observe(
            postedAt = 145_000,
            timerStart = null,
            ringing = false,
            connected = true,
            observedElapsedMs = 35_000L
        )

        val call = timing.finish(150_000)

        assertTrue(call.answered)
        assertEquals(40, call.durationSeconds)
        assertEquals(100_000L, call.startedAt)
    }

    @Test
    fun lateConnectedUpdateBeforeHangupDoesNotDropRealCallToOneSecond() {
        val timing = WhatsAppCallTiming(firstPostedAt = 100_000)
        timing.observe(postedAt = 100_000, timerStart = null, ringing = true, connected = false, voipAudioActive = false)
        timing.observeAudioState(now = 104_000, voipAudioActive = true)
        timing.observe(postedAt = 219_000, timerStart = null, ringing = false, connected = true, voipAudioActive = true)

        val call = timing.finish(220_000)

        assertTrue(call.answered)
        assertEquals(116, call.durationSeconds)
    }

    @Test
    fun transientOneSecondNotificationWithoutConnectIsNotAnswered() {
        val timing = WhatsAppCallTiming(firstPostedAt = 100_000)
        timing.observe(postedAt = 100_000, timerStart = null, ringing = false, connected = false)

        val call = timing.finish(101_200)

        assertFalse(call.answered)
        assertEquals(0, call.durationSeconds)
    }
}
