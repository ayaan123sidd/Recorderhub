package com.academically.recordhub.service

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.telephony.TelephonyManager
import android.util.Log
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.academically.recordhub.data.local.AppDatabase
import com.academically.recordhub.data.local.CallEventEntity
import com.academically.recordhub.utils.AppLogManager
import com.academically.recordhub.utils.CallLogScanner
import com.academically.recordhub.utils.PhoneUtils
import com.academically.recordhub.utils.SimCallRecordingScanner
import com.academically.recordhub.worker.CallSyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit

class WhatsAppCallNotificationListener : NotificationListenerService() {
    private val handler = Handler(Looper.getMainLooper())
    private var pendingEnd: Runnable? = null
    private var activeCallNotificationKey: String? = null
    private var activeCallPackage: String? = null
    private var timing: WhatsAppCallTiming? = null
    private var currentContactTitle: String = "WhatsApp Contact"
    private var currentCallDirection: String = "OUTGOING"
    private var waitingForAudioCallEnd: Boolean = false
    private var lastAudioActiveAt: Long = 0L
    private var audioInactiveChecks: Int = 0

    private val audioManager: AudioManager? by lazy {
        getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    }
    private val telephonyManager: TelephonyManager? by lazy {
        getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
    }

    private val activeCallMonitor = object : Runnable {
        override fun run() {
            val activeTiming = timing ?: return
            val now = System.currentTimeMillis()
            val voipActive = isVoipAudioActive()
            if (voipActive) {
                lastAudioActiveAt = now
                audioInactiveChecks = 0
                activeTiming.observeAudioState(now, true)
            }

            scanActiveWhatsAppNotifications()

            if (waitingForAudioCallEnd) {
                if (voipActive) {
                    handler.postDelayed(this, ACTIVE_CALL_POLL_MS)
                    return
                }
                audioInactiveChecks++
                if (audioInactiveChecks >= 2) {
                    val endedAt = lastAudioActiveAt.takeIf { it > 0L } ?: now
                    finishWhatsAppCall(endedAt)
                    return
                }
            }

            if (timing != null) {
                handler.postDelayed(this, ACTIVE_CALL_POLL_MS)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        AppLogManager.log("INFO", "WhatsAppListener", "WhatsApp NotificationListenerService Initialized (Call Logs Active).")
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        isConnected = true
        instance = this
        AppLogManager.log("INFO", "WhatsAppListener", "NotificationListenerService Connected to OS successfully!")
        scanActiveWhatsAppNotifications()
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        isConnected = false
        AppLogManager.log("WARN", "WhatsAppListener", "NotificationListenerService Disconnected. Requesting rebind...")
        triggerRebind(applicationContext)
    }

    override fun onDestroy() {
        super.onDestroy()
        pendingEnd?.let(handler::removeCallbacks)
        handler.removeCallbacks(activeCallMonitor)
        isConnected = false
        instance = null
        AppLogManager.log("INFO", "WhatsAppListener", "WhatsApp NotificationListenerService Destroyed.")
    }

    private fun isVoipAudioActive(): Boolean {
        val inComm = runCatching { audioManager?.mode == AudioManager.MODE_IN_COMMUNICATION }.getOrDefault(false)
        if (!inComm) return false
        val cellularActive = runCatching {
            @Suppress("DEPRECATION")
            telephonyManager?.callState != TelephonyManager.CALL_STATE_IDLE
        }.getOrDefault(false)
        return !cellularActive
    }

    private fun scanActiveWhatsAppNotifications() {
        try {
            val activeNotifs = activeNotifications ?: return
            for (sbn in activeNotifs) {
                processNotificationPosted(sbn)
            }
        } catch (e: Exception) {
            AppLogManager.log("ERROR", "WhatsAppListener", "Error scanning active notifications: ${e.message}")
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return
        processNotificationPosted(sbn)
    }

    private fun processNotificationPosted(sbn: StatusBarNotification, cancelPendingEnd: Boolean = true): Boolean {
        val packageName = sbn.packageName ?: ""

        if (!isWhatsAppPackage(packageName) || (activeCallPackage != null && activeCallPackage != packageName)) return false

        val notification = sbn.notification ?: return false
        val extras = notification.extras ?: android.os.Bundle()

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
            ?: extras.getCharSequence("android.title")?.toString() ?: ""

        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
            ?: extras.getCharSequence("android.text")?.toString() ?: ""

        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString() ?: ""
        val category = notification.category ?: ""
        val tag = sbn.tag ?: ""
        val template = extras.getString(Notification.EXTRA_TEMPLATE) ?: ""

        val combinedStr = "$title $text $subText $category $tag $template".lowercase()
        val bodyStr = "$text $subText $category $tag $template".lowercase()
        val isOngoing = (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0 ||
                (notification.flags and Notification.FLAG_FOREGROUND_SERVICE) != 0 ||
                (notification.flags and Notification.FLAG_NO_CLEAR) != 0

        val isCallStyle = template.contains("CallStyle", ignoreCase = true)
        val isCategoryCall = category == Notification.CATEGORY_CALL ||
                category.contains("call", ignoreCase = true) ||
                category.contains("voip", ignoreCase = true)

        val actions = notification.actions
        val actionTitles = actions.orEmpty().mapNotNull { it.title?.toString()?.trim()?.lowercase() }.filter { it.isNotEmpty() }
        val hasCallActions = actionTitles.any { actionTitle ->
            CALL_ACTION_KEYWORDS.any { actionTitle.contains(it) }
        }

        // Strict exclusion of text chats / group chats / media summaries (never drop explicit CallStyle / CATEGORY_CALL)
        val isTextMessageTemplate = template.contains("MessagingStyle", ignoreCase = true) ||
                template.contains("BigTextStyle", ignoreCase = true) ||
                template.contains("InboxStyle", ignoreCase = true) ||
                template.contains("BigPictureStyle", ignoreCase = true)

        val hasTextMessagePhrase = bodyStr.contains("mentioned you") ||
                bodyStr.contains("added you") ||
                bodyStr.contains("unread") ||
                bodyStr.contains("reacted") ||
                bodyStr.contains("संदेश") ||
                TEXT_MSG_SUMMARY_REGEX.containsMatchIn(bodyStr) ||
                title.contains("messages)", ignoreCase = true)

        if (!isOngoing || isTextMessageTemplate || (!isCallStyle && !isCategoryCall && !hasCallActions && hasTextMessagePhrase)) {
            return false
        }

        val hasExplicitCallPhrase = combinedStr.contains("whatsapp call") ||
                combinedStr.contains("voice call") ||
                combinedStr.contains("video call") ||
                combinedStr.contains("ongoing voice call") ||
                combinedStr.contains("ongoing video call") ||
                combinedStr.contains("ongoing call") ||
                combinedStr.contains("incoming voice call") ||
                combinedStr.contains("incoming video call") ||
                combinedStr.contains("incoming call") ||
                combinedStr.contains("outgoing call") ||
                combinedStr.contains("calling") ||
                combinedStr.contains("ringing") ||
                combinedStr.contains("call in progress") ||
                combinedStr.contains("return to call") ||
                combinedStr.contains("tap to return") ||
                combinedStr.contains("in call") ||
                combinedStr.contains("आवाज कॉल") ||
                combinedStr.contains("वीडियो कॉल") ||
                combinedStr.contains("चल रही कॉल") ||
                combinedStr.contains("इनकमिंग") ||
                combinedStr.contains("आउटगोइंग")

        val isCallNotification = isCallStyle || isCategoryCall || hasCallActions || hasExplicitCallPhrase || tag.contains("call", ignoreCase = true)
        if (!isCallNotification) return false

        val now = System.currentTimeMillis()
        val postedAt = sbn.postTime.takeIf { it in 1..now } ?: now
        val isIncoming = combinedStr.contains("incoming") || combinedStr.contains("आगमन") || combinedStr.contains("इनकमिंग")
        val callText = "$text $subText".lowercase()

        val observedElapsedMs = parseElapsedDurationMs(text) ?: parseElapsedDurationMs(subText)
        val showsChronometer = extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER) &&
                !extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN)

        val hasIncomingAcceptAction = actionTitles.any { t -> INCOMING_ACCEPT_ACTIONS.any { t.contains(it) } }
        val hasDeclineAction = actionTitles.any { t -> INCOMING_DECLINE_ACTIONS.any { t.contains(it) } }
        val hasConnectedAction = actionTitles.any { t -> CONNECTED_ACTION_KEYWORDS.any { t.contains(it) } }

        val hasConnectedText = observedElapsedMs != null ||
                callText.contains("ongoing") ||
                callText.contains("in progress") ||
                callText.contains("return to call") ||
                callText.contains("tap to return") ||
                callText.contains("in call") ||
                callText.contains("connected") ||
                callText.contains("चल रही कॉल") ||
                ((callText.contains("voice call") || callText.contains("video call")) &&
                        !isIncoming &&
                        !hasIncomingAcceptAction &&
                        !callText.contains("ringing") &&
                        !callText.contains("calling"))

        val isIncomingOffer = hasIncomingAcceptAction ||
                (isIncoming && hasDeclineAction && !showsChronometer && observedElapsedMs == null && !hasConnectedText && !hasConnectedAction)

        val timerStart = notification.`when`
            .takeIf {
                !isIncomingOffer &&
                !callText.contains("ringing") &&
                !callText.contains("calling") &&
                !extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN) &&
                (showsChronometer || hasConnectedText || hasConnectedAction) &&
                it in 1..(now + 5_000L)
            }
            ?.coerceAtMost(now)

        val isRinging = timerStart == null && observedElapsedMs == null && (
                isIncomingOffer ||
                callText.contains("ringing") ||
                callText.contains("calling") ||
                (isIncoming && !hasConnectedText && !hasConnectedAction)
        )
        val isConnected = !isRinging && (timerStart != null || observedElapsedMs != null || hasConnectedText || hasConnectedAction)

        if (cancelPendingEnd) {
            pendingEnd?.let(handler::removeCallbacks)
            pendingEnd = null
            waitingForAudioCallEnd = false
            audioInactiveChecks = 0
        }
        activeCallNotificationKey = sbn.key
        activeCallPackage = packageName
        val candidateTitle = cleanContactTitle(title, text)
        if (timing == null) {
            timing = WhatsAppCallTiming(postedAt)
            currentCallDirection = if (isIncoming) "INCOMING" else "OUTGOING"
            currentContactTitle = candidateTitle
            waitingForAudioCallEnd = false
            audioInactiveChecks = 0
            lastAudioActiveAt = if (isVoipAudioActive()) now else 0L
            AppLogManager.log("INFO", "WhatsAppListener", "Active WhatsApp call detected ($currentContactTitle) [$currentCallDirection].")
            handler.removeCallbacks(activeCallMonitor)
            handler.postDelayed(activeCallMonitor, ACTIVE_CALL_POLL_MS)
        } else if (currentContactTitle == "WhatsApp Contact" && candidateTitle != "WhatsApp Contact") {
            currentContactTitle = candidateTitle
        }
        timing?.observe(
            postedAt = postedAt,
            timerStart = timerStart,
            ringing = isRinging,
            connected = isConnected,
            observedElapsedMs = observedElapsedMs,
            voipAudioActive = isVoipAudioActive()
        )
        return true
    }

    private fun parseElapsedDurationMs(raw: String): Long? {
        if (raw.isBlank()) return null
        val match = ELAPSED_TIMER_REGEX.find(raw) ?: return null
        val hStr = match.groupValues[1]
        val mStr = match.groupValues[2]
        val sStr = match.groupValues[3]
        val hours = if (hStr.isNotEmpty()) hStr.toLongOrNull() ?: return null else 0L
        val mins = mStr.toLongOrNull() ?: return null
        val secs = sStr.toLongOrNull() ?: return null
        if (secs >= 60L || (hStr.isNotEmpty() && mins >= 60L)) return null
        val totalSec = (hours * 3600L) + (mins * 60L) + secs
        return totalSec * 1000L
    }

    private fun cleanContactTitle(rawTitle: String, rawText: String): String {
        val nonGenericTitle = if (rawTitle.isNotBlank() &&
            !rawTitle.equals("WhatsApp", ignoreCase = true) &&
            !rawTitle.equals("WhatsApp Business", ignoreCase = true)
        ) rawTitle else ""

        val candidate = if (nonGenericTitle.isNotBlank()) {
            nonGenericTitle
        } else if (rawText.isNotBlank() && !rawText.contains("call", ignoreCase = true) && !rawText.contains(":")) {
            rawText
        } else {
            "WhatsApp Contact"
        }

        // Clean out common prefix strings like "Incoming voice call • " or "WhatsApp call • "
        var cleaned = PREFIX_INCOMING_REGEX.replace(candidate, "")
        cleaned = PREFIX_OUTGOING_REGEX.replace(cleaned, "")
        cleaned = PREFIX_ONGOING_REGEX.replace(cleaned, "")
        cleaned = PREFIX_WHATSAPP_REGEX.replace(cleaned, "")
        return cleaned.trim().ifBlank { "WhatsApp Contact" }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        sbn ?: return
        if (sbn.key != activeCallNotificationKey || pendingEnd != null) return

        // Re-inspect final state of the removed notification before closing timing
        runCatching { processNotificationPosted(sbn, cancelPendingEnd = false) }

        val endedAt = System.currentTimeMillis()
        val finish = Runnable {
            pendingEnd = null
            val replacement = runCatching {
                activeNotifications?.any {
                    it.key != sbn.key && it.packageName == sbn.packageName && processNotificationPosted(it)
                } == true
            }.getOrDefault(false)
            if (replacement) return@Runnable

            // If WhatsApp temporarily dismissed its heads-up/ongoing notification while call audio is still live, keep tracking
            if (isVoipAudioActive()) {
                waitingForAudioCallEnd = true
                lastAudioActiveAt = System.currentTimeMillis()
                audioInactiveChecks = 0
                timing?.observeAudioState(lastAudioActiveAt, true)
                AppLogManager.log("INFO", "WhatsAppListener", "Notification removed while VoIP audio is still active; waiting for call audio end.")
                return@Runnable
            }
            finishWhatsAppCall(endedAt)
        }
        pendingEnd = finish
        handler.postDelayed(finish, 2200)
    }

    private fun finishWhatsAppCall(endedAt: Long) {
        handler.removeCallbacks(activeCallMonitor)
        waitingForAudioCallEnd = false
        audioInactiveChecks = 0
        lastAudioActiveAt = 0L
        val call = timing?.finish(endedAt) ?: return
        timing = null
        activeCallNotificationKey = null
        activeCallPackage = null
        saveAndSyncWhatsAppCall(call, currentContactTitle, currentCallDirection)
    }

    private fun saveAndSyncWhatsAppCall(call: WhatsAppCallTiming.Result, contactName: String, direction: String) {
        val context = applicationContext
        val db = AppDatabase.getInstance(context)
        val androidId = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID) ?: "ANDROID_WHATSAPP_DEVICE"
        val deviceId = "ANDROID-${Build.MODEL.replace(" ", "_")}-$androidId"

        // Resolve phone number from device contacts when notification only displays a saved contact name
        val rawCandidate = contactName.trim()
        val resolvedPhone = if (PhoneUtils.isPhoneNumberLike(rawCandidate)) {
            PhoneUtils.formatInternationalNumber(rawCandidate, rawCandidate)
        } else {
            PhoneUtils.lookupPhoneByContactName(context, rawCandidate)
                ?: PhoneUtils.formatInternationalNumber(rawCandidate, rawCandidate)
        }
        val cleanPhone = resolvedPhone

        val randomSuffix = (1000..9999).random()
        val idempotencyKey = "WA_${call.endedAt}_${cleanPhone.hashCode()}_$randomSuffix"

        CoroutineScope(Dispatchers.IO).launch {
            try {
                // Skip saving 0s transient notification flickers unless it was an actual ringing incoming/outgoing missed call
                if (!call.answered && call.durationSeconds == 0 && call.source == "transient notification") {
                    AppLogManager.log("INFO", "WhatsAppListener", "Ignored transient WhatsApp notification flicker (<3s, not ringing/connected).")
                    return@launch
                }

                val initialAudio = if (call.answered && call.durationSeconds > 0) {
                    SimCallRecordingScanner.findAudioForCall(
                        context = context,
                        phoneNumber = cleanPhone,
                        startTimeMs = call.startedAt,
                        endTimeMs = call.endedAt,
                        expectedDurationSec = call.durationSeconds,
                        allowVoipPaths = true,
                        contactNameHint = rawCandidate
                    )
                } else {
                    null
                }

                // If Android CallLogScanner already inserted a premature WA_LOG-* entry for this call, upgrade it in place
                val recentEvents = db.callEventDao().getEventsSince(call.startedAt - 60_000L)
                val cleanTail = PhoneUtils.NON_DIGITS_REGEX.replace(cleanPhone, "").takeLast(10)
                val existingWaLog = recentEvents.firstOrNull { evt ->
                    if (!evt.idempotencyKey.startsWith("WA_LOG-")) return@firstOrNull false
                    val delta = Math.abs(evt.startTime - call.startedAt)
                    val evtTail = PhoneUtils.NON_DIGITS_REGEX.replace(evt.phoneNumber, "").takeLast(10)
                    (cleanTail.length >= 7 && evtTail.length >= 7 && cleanTail == evtTail && delta <= 120_000L) || delta <= 30_000L
                }

                if (existingWaLog != null) {
                    val bestDuration = maxOf(call.durationSeconds, existingWaLog.durationSeconds)
                    val upgraded = existingWaLog.copy(
                        idempotencyKey = idempotencyKey,
                        phoneNumber = if (PhoneUtils.isPhoneNumberLike(cleanPhone)) cleanPhone else existingWaLog.phoneNumber,
                        direction = direction,
                        status = if (call.answered || bestDuration > 0) "ANSWERED" else "UNANSWERED",
                        startTime = call.startedAt,
                        endTime = call.endedAt,
                        durationSeconds = bestDuration,
                        recordingPath = existingWaLog.recordingPath ?: initialAudio?.absolutePath,
                        recordingStatus = when {
                            existingWaLog.recordingStatus == "SYNCED" -> "SYNCED"
                            existingWaLog.recordingPath != null || (initialAudio != null && initialAudio.exists()) -> "PENDING_UPLOAD"
                            else -> "NONE"
                        },
                        syncStatus = "PENDING"
                    )
                    db.callEventDao().updateCallEvent(upgraded)
                } else {
                    val event = CallEventEntity(
                        deviceId = deviceId,
                        idempotencyKey = idempotencyKey,
                        phoneNumber = cleanPhone,
                        direction = direction,
                        status = if (call.answered) "ANSWERED" else "UNANSWERED",
                        startTime = call.startedAt,
                        endTime = call.endedAt,
                        durationSeconds = call.durationSeconds,
                        simSlot = 0,
                        isPrivate = false,
                        recordingPath = initialAudio?.absolutePath,
                        recordingStatus = if (initialAudio != null && initialAudio.exists()) "PENDING_UPLOAD" else "NONE",
                        disposition = "WhatsApp Call",
                        syncStatus = "PENDING"
                    )
                    db.callEventDao().insertCallEvent(event)
                }
                AppLogManager.log(
                    "SYNC",
                    "WhatsAppListener",
                    "Saved WhatsApp call (${call.durationSeconds}s, ${call.source}, rec=${initialAudio != null}) [$idempotencyKey]"
                )

                CallSyncWorker.enqueueImmediateSync(context)

                if (call.answered && initialAudio == null) {
                    delay(4500)
                    val linked1 = CallLogScanner.scanRecentCallLogs(context)
                    if (linked1 > 0) {
                        CallSyncWorker.enqueueImmediateSync(context)
                    } else {
                        val delayedRetry = OneTimeWorkRequestBuilder<CallSyncWorker>()
                            .setInitialDelay(12, TimeUnit.SECONDS)
                            .build()
                        WorkManager.getInstance(context).enqueueUniqueWork(
                            "CallSyncWorkerRecordingRetry",
                            ExistingWorkPolicy.REPLACE,
                            delayedRetry
                        )
                    }
                }
            } catch (e: Exception) {
                AppLogManager.log("ERROR", "WhatsAppListener", "Failed to save WhatsApp call event: ${e.message}")
            }
        }
    }

    companion object {
        var instance: WhatsAppCallNotificationListener? = null
        var isConnected: Boolean = false

        private const val ACTIVE_CALL_POLL_MS = 1000L

        private val PREFIX_INCOMING_REGEX = Regex("(?i)incoming (voice|video)? ?call:?")
        private val PREFIX_OUTGOING_REGEX = Regex("(?i)outgoing (voice|video)? ?call:?")
        private val PREFIX_ONGOING_REGEX = Regex("(?i)ongoing (voice|video)? ?call:?")
        private val PREFIX_WHATSAPP_REGEX = Regex("(?i)whatsapp (voice|video)? ?call:?")
        private val ELAPSED_TIMER_REGEX = Regex("(?:^|\\s)(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})(?:\\s|$)")
        private val TEXT_MSG_SUMMARY_REGEX = Regex("(?i)\\b(?:\\d+\\s+(?:new\\s+)?messages?|new messages?)\\b")

        private val INCOMING_ACCEPT_ACTIONS = setOf("answer", "accept", "उत्तर", "जवाब", "কল", "رد")
        private val INCOMING_DECLINE_ACTIONS = setOf("decline", "reject", "अस्वीकार", "رفض")
        private val CONNECTED_ACTION_KEYWORDS = setOf(
            "hang up", "end call", "end", "mute", "unmute", "speaker", "audio",
            "bluetooth", "earpiece", "hold", "record", "समाप्त", "म्यूट", "स्पीकर"
        )
        private val CALL_ACTION_KEYWORDS = INCOMING_ACCEPT_ACTIONS + INCOMING_DECLINE_ACTIONS + CONNECTED_ACTION_KEYWORDS + setOf("dismiss")

        fun isCallActive(): Boolean = instance?.timing != null

        fun isWhatsAppPackage(packageName: String): Boolean {
            if (packageName.isBlank()) return false
            return packageName == "com.whatsapp" ||
                    packageName == "com.whatsapp.w4b" ||
                    packageName.startsWith("com.whatsapp") ||
                    packageName == "com.gbwhatsapp" ||
                    packageName == "com.whatsapp.clone" ||
                    packageName == "com.whatsapp.dual" ||
                    packageName == "com.yowhats" ||
                    packageName == "com.fmwhatsapp"
        }

        fun isNotificationListenerEnabled(context: Context): Boolean {
            return try {
                val enabledListeners = Settings.Secure.getString(
                    context.contentResolver,
                    "enabled_notification_listeners"
                ) ?: ""
                val myPkg = context.packageName
                val myComponentName = ComponentName(context, WhatsAppCallNotificationListener::class.java).flattenToString()
                val myShortComponentName = ComponentName(context, WhatsAppCallNotificationListener::class.java).flattenToShortString()

                val isGrantedInSettings = enabledListeners.contains(myComponentName) ||
                        enabledListeners.contains(myShortComponentName) ||
                        enabledListeners.contains(myPkg)

                val isGrantedViaCompat = androidx.core.app.NotificationManagerCompat.getEnabledListenerPackages(context).contains(myPkg)

                isGrantedInSettings || isGrantedViaCompat
            } catch (e: Exception) {
                false
            }
        }

        private var lastRebindAttemptMs: Long = 0

        fun triggerRebind(context: Context) {
            val now = System.currentTimeMillis()
            if (now - lastRebindAttemptMs < 5_000L) {
                return
            }
            lastRebindAttemptMs = now
            try {
                val componentName = ComponentName(context, WhatsAppCallNotificationListener::class.java)
                requestRebind(componentName)
            } catch (e: Exception) {
                Log.w("WhatsAppListener", "Notification listener rebind failed", e)
            }
        }
    }
}
