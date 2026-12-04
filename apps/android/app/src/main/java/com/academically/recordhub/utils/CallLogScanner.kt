package com.academically.recordhub.utils

import android.content.Context
import android.os.Build
import android.provider.CallLog
import android.provider.Settings
import android.util.Log
import com.academically.recordhub.data.local.AppDatabase
import com.academically.recordhub.data.local.CallEventEntity
import com.academically.recordhub.service.WhatsAppCallNotificationListener
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

object CallLogScanner {

    private const val TAG = "CallLogScanner"
    private val scanMutex = Mutex()

    suspend fun scanRecentCallLogs(context: Context): Int = withContext(Dispatchers.IO) {
        scanMutex.withLock {
            var importedCount = 0
            val db = AppDatabase.getInstance(context)
            val androidId = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID) ?: "ANDROID_DEVICE"
            val deviceId = "ANDROID-${Build.MODEL.replace(" ", "_")}-$androidId"

            try {
                db.callEventDao().clearDemoData()

                val prefs = context.getSharedPreferences("recordhub_prefs", Context.MODE_PRIVATE)
                val now = System.currentTimeMillis()
                var accountCutoffMs = prefs.getLong("account_created_at", 0L)
                if (accountCutoffMs == 0L || accountCutoffMs > now) {
                    // If timestamp missing or in the future due to server clock difference, default to 7 days ago
                    accountCutoffMs = now - (7 * 24 * 60 * 60 * 1000L)
                    prefs.edit().putLong("account_created_at", accountCutoffMs).apply()
                }

                // Cap scan window to recent 7 days or account creation timestamp (with a 5-minute safety buffer)
                val sevenDaysAgo = now - (7 * 24 * 60 * 60 * 1000L)
                val safeAccountCutoff = maxOf(accountCutoffMs - (5 * 60 * 1000L), sevenDaysAgo)
                val effectiveCutoffMs = safeAccountCutoff.coerceAtMost(now)

                val allDbEventsInitial = db.callEventDao().getEventsSince(effectiveCutoffMs).toMutableList()
                val claimedPaths = mutableSetOf<String>()
                allDbEventsInitial.mapNotNull { it.recordingPath }.filter { it.isNotBlank() }.forEach {
                    addClaimedRecording(claimedPaths, File(it))
                }
                val slots = DualSimHelper.getActiveSimSlots(context)
                val slotByAccount = mutableMapOf<Pair<String, String>, Int>()
                val detectedSlots = mutableMapOf<String, Int>()

                val resolver = context.contentResolver
                val selection = "${CallLog.Calls.DATE} >= ?"
                val selectionArgs = arrayOf(effectiveCutoffMs.toString())

                val cursor = resolver.query(
                    CallLog.Calls.CONTENT_URI,
                    null,
                    selection,
                    selectionArgs,
                    "${CallLog.Calls.DATE} DESC"
                )

                cursor?.use { c ->
                    val numberIdx = c.getColumnIndex(CallLog.Calls.NUMBER)
                    val typeIdx = c.getColumnIndex(CallLog.Calls.TYPE)
                    val dateIdx = c.getColumnIndex(CallLog.Calls.DATE)
                    val durationIdx = c.getColumnIndex(CallLog.Calls.DURATION)
                    val accountIdx = c.getColumnIndex(CallLog.Calls.PHONE_ACCOUNT_COMPONENT_NAME)
                    val accountIdIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) c.getColumnIndex(CallLog.Calls.PHONE_ACCOUNT_ID) else -1
                    val nameIdx = c.getColumnIndex(CallLog.Calls.CACHED_NAME)

                    while (c.moveToNext() && importedCount < 100) {
                        val dateMs = if (dateIdx >= 0) c.getLong(dateIdx) else continue
                        if (dateMs < effectiveCutoffMs) {
                            continue
                        }
                        val rawNumber = if (numberIdx >= 0) c.getString(numberIdx) else null
                        if (rawNumber.isNullOrEmpty()) continue

                        val type = if (typeIdx >= 0) c.getInt(typeIdx) else CallLog.Calls.INCOMING_TYPE
                        val durationSec = if (durationIdx >= 0) c.getInt(durationIdx).coerceAtLeast(0) else 0
                        val accountName = if (accountIdx >= 0) c.getString(accountIdx) ?: "" else ""
                        val accountId = if (accountIdIdx >= 0) c.getString(accountIdIdx) ?: "" else ""
                        val cachedName = if (nameIdx >= 0) c.getString(nameIdx) ?: "" else ""

                        val isWhatsApp = accountName.lowercase().contains("whatsapp") ||
                                accountId.lowercase().contains("whatsapp") ||
                                rawNumber.lowercase().contains("whatsapp") ||
                                cachedName.lowercase().contains("whatsapp")

                        val direction = when (type) {
                            CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                            CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                            CallLog.Calls.MISSED_TYPE -> "MISSED"
                            else -> "INCOMING"
                        }

                        val cleanDigits = PhoneUtils.NON_DIGITS_REGEX.replace(rawNumber, "")
                        val tailDigits = cleanDigits.takeLast(10)
                        val formattedPhone = PhoneUtils.formatInternationalNumber(rawNumber, cachedName)
                        val idempotencyKey = if (isWhatsApp) "WA_LOG-$dateMs-$cleanDigits" else "SYS-LOG-$dateMs-$cleanDigits"
                        val endTimeMs = dateMs + (durationSec * 1000L)
                        val simSlot = if (isWhatsApp) -1 else slotByAccount.getOrPut(accountName to accountId) {
                            DualSimHelper.resolveCallSlot(context, accountName, accountId, slots) ?: -1
                        }
                        if (simSlot >= 0) detectedSlots[idempotencyKey] = simSlot

                        // Skip duplicate import if this exact call already exists in Room DB
                        val existing = allDbEventsInitial.firstOrNull { it.idempotencyKey == idempotencyKey }
                        if (existing != null) {
                            var updated = existing
                            var changed = false
                            if (!isWhatsApp && simSlot >= 0 && existing.simSlot != simSlot) {
                                updated = updated.copy(simSlot = simSlot, syncStatus = "PENDING")
                                changed = true
                            }
                            if (durationSec > 0 && existing.durationSeconds == 0) {
                                updated = updated.copy(
                                    status = "ANSWERED",
                                    durationSeconds = durationSec,
                                    endTime = existing.startTime + (durationSec * 1000L),
                                    syncStatus = "PENDING"
                                )
                                changed = true
                            }
                            if (changed) {
                                db.callEventDao().updateCallEvent(updated)
                                val idx = allDbEventsInitial.indexOfFirst { it.id == existing.id }
                                if (idx >= 0) allDbEventsInitial[idx] = updated
                                importedCount++
                            }
                            continue
                        }

                        // Deduplicate WhatsApp CallLog entries against WhatsAppCallNotificationListener events
                        if (isWhatsApp) {
                            val matchingWaEvent = allDbEventsInitial.firstOrNull { evt ->
                                val isEvtWa = evt.idempotencyKey.startsWith("WA_") || evt.disposition.contains("WhatsApp", ignoreCase = true)
                                if (!isEvtWa) return@firstOrNull false
                                val evtDigits = PhoneUtils.NON_DIGITS_REGEX.replace(evt.phoneNumber, "").takeLast(10)
                                val timeDelta = Math.abs(evt.startTime - dateMs)
                                val phoneMatches = tailDigits.length >= 7 && evtDigits.length >= 7 && tailDigits == evtDigits
                                (phoneMatches && timeDelta <= 120_000L) || timeDelta <= 30_000L
                            }
                            if (matchingWaEvent != null) {
                                var upgraded = matchingWaEvent
                                var changed = false
                                if (durationSec > 1 && matchingWaEvent.durationSeconds <= 1 && durationSec > matchingWaEvent.durationSeconds) {
                                    upgraded = upgraded.copy(
                                        status = "ANSWERED",
                                        durationSeconds = durationSec,
                                        endTime = matchingWaEvent.startTime + (durationSec * 1000L),
                                        syncStatus = "PENDING"
                                    )
                                    changed = true
                                }
                                if (!PhoneUtils.isPhoneNumberLike(matchingWaEvent.phoneNumber) && PhoneUtils.isPhoneNumberLike(formattedPhone)) {
                                    upgraded = upgraded.copy(phoneNumber = formattedPhone, syncStatus = "PENDING")
                                    changed = true
                                }
                                if (changed) {
                                    db.callEventDao().updateCallEvent(upgraded)
                                    val idx = allDbEventsInitial.indexOfFirst { it.id == matchingWaEvent.id }
                                    if (idx >= 0) allDbEventsInitial[idx] = upgraded
                                    importedCount++
                                }
                                continue
                            }

                            // Avoid creating a premature 0s/1s WhatsApp row while notification listener is still tracking/debouncing
                            if (durationSec <= 1 && (WhatsAppCallNotificationListener.isCallActive() || (now - dateMs) < 5_000L)) {
                                continue
                            }
                        }

                        if (allDbEventsInitial.any { it.startTime == dateMs && it.phoneNumber == formattedPhone }) {
                            Log.d(TAG, "Skipping system call log import for $cleanDigits as exact matching event already exists.")
                            continue
                        }

                        val isMissedOrUnanswered = type == CallLog.Calls.MISSED_TYPE ||
                                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && type == CallLog.Calls.REJECTED_TYPE) ||
                                durationSec <= 0

                        val callStatus = if (isMissedOrUnanswered) "UNANSWERED" else "ANSWERED"
                        val effectiveDurationSec = if (isMissedOrUnanswered) 0 else durationSec

                        val audioFile = if (isMissedOrUnanswered) null else SimCallRecordingScanner.findAudioForCall(
                            context = context,
                            phoneNumber = rawNumber,
                            startTimeMs = dateMs,
                            endTimeMs = endTimeMs,
                            claimedPaths = claimedPaths,
                            expectedDurationSec = effectiveDurationSec,
                            simSlot = simSlot,
                            allowVoipPaths = isWhatsApp,
                            contactNameHint = cachedName
                        )

                        if (audioFile != null && audioFile.exists()) {
                            addClaimedRecording(claimedPaths, audioFile)
                        }

                        val entity = CallEventEntity(
                            deviceId = deviceId,
                            idempotencyKey = idempotencyKey,
                            phoneNumber = formattedPhone,
                            direction = direction,
                            status = callStatus,
                            startTime = dateMs,
                            endTime = endTimeMs,
                            durationSeconds = effectiveDurationSec,
                            simSlot = simSlot,
                            isPrivate = false,
                            recordingPath = audioFile?.absolutePath,
                            recordingStatus = if (audioFile != null && audioFile.exists()) "PENDING_UPLOAD" else "NONE",
                            disposition = if (isWhatsApp) "WhatsApp Call" else "Imported Phone Call",
                            syncStatus = "PENDING"
                        )

                        val insertedRowId = db.callEventDao().insertCallEvent(entity)
                        if (insertedRowId > 0) {
                            importedCount++
                            allDbEventsInitial.add(entity)
                        }
                    }
                }

                // Secondary pass 1: Attach audio recordings to recent SIM/Cellular calls first
                val twentyFourHoursAgo = now - (24 * 60 * 60 * 1000L)
                val unlinkedCutoffMs = maxOf(effectiveCutoffMs, twentyFourHoursAgo)
                val unlinkedSimEvents = db.callEventDao().getUnlinkedSimEvents(unlinkedCutoffMs).take(30)

                for (evt in unlinkedSimEvents) {
                    val matchedFile = SimCallRecordingScanner.findAudioForCall(
                        context = context,
                        phoneNumber = evt.phoneNumber,
                        startTimeMs = evt.startTime,
                        endTimeMs = evt.endTime,
                        claimedPaths = claimedPaths,
                        expectedDurationSec = evt.durationSeconds,
                        simSlot = detectedSlots[evt.idempotencyKey] ?: evt.simSlot,
                        allowVoipPaths = false
                    )

                    if (matchedFile != null && matchedFile.exists()) {
                        addClaimedRecording(claimedPaths, matchedFile)
                        Log.i(TAG, "Linking audio recording ${matchedFile.name} to SIM call ${evt.idempotencyKey}")
                        db.callEventDao().updateCallEvent(
                            evt.copy(
                                recordingPath = matchedFile.absolutePath,
                                recordingStatus = "PENDING_UPLOAD",
                                syncStatus = "PENDING"
                            )
                        )
                        importedCount++
                    }
                }

                // Secondary pass 2: Attach audio recordings to recent answered WhatsApp calls (e.g. Cube ACR / OEM VoIP recorders)
                val unlinkedWaEvents = db.callEventDao().getUnlinkedWhatsAppEvents(unlinkedCutoffMs).take(30)
                for (evt in unlinkedWaEvents) {
                    val matchedFile = SimCallRecordingScanner.findAudioForCall(
                        context = context,
                        phoneNumber = evt.phoneNumber,
                        startTimeMs = evt.startTime,
                        endTimeMs = evt.endTime,
                        claimedPaths = claimedPaths,
                        expectedDurationSec = evt.durationSeconds,
                        simSlot = -1,
                        allowVoipPaths = true,
                        contactNameHint = evt.phoneNumber
                    )

                    if (matchedFile != null && matchedFile.exists()) {
                        addClaimedRecording(claimedPaths, matchedFile)
                        Log.i(TAG, "Linking audio recording ${matchedFile.name} to WhatsApp call ${evt.idempotencyKey}")
                        db.callEventDao().updateCallEvent(
                            evt.copy(
                                recordingPath = matchedFile.absolutePath,
                                recordingStatus = "PENDING_UPLOAD",
                                syncStatus = "PENDING"
                            )
                        )
                        importedCount++
                    }
                }

                Log.i(TAG, "Imported/linked $importedCount call events with audio recordings")
            } catch (e: Exception) {
                Log.e(TAG, "Error scanning system call logs: ${e.message}", e)
            }

            importedCount
        }
    }

    private fun addClaimedRecording(paths: MutableSet<String>, file: File) {
        paths.add(file.absolutePath)
        paths.add(file.name)
        paths.add(file.name.replaceFirst(Regex("^REC_\\d{13}_"), ""))
    }
}
