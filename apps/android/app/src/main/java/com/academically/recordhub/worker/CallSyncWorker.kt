package com.academically.recordhub.worker

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.academically.recordhub.data.local.AppDatabase
import com.academically.recordhub.data.local.CallEventEntity
import com.academically.recordhub.data.remote.BatchSyncRequest
import com.academically.recordhub.data.remote.CallEventDto
import com.academically.recordhub.data.remote.RecordHubApi
import com.academically.recordhub.data.remote.UploadInitiateRequest
import com.academically.recordhub.utils.AppLogManager
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

class CallSyncWorker(
    context: Context,
    params: WorkerParameters
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        // 1. Auto-heal WhatsApp NotificationListener if unbound in background
        try {
            if (com.academically.recordhub.service.WhatsAppCallNotificationListener.isNotificationListenerEnabled(applicationContext)) {
                if (!com.academically.recordhub.service.WhatsAppCallNotificationListener.isConnected || com.academically.recordhub.service.WhatsAppCallNotificationListener.instance == null) {
                    AppLogManager.log("WARN", "CallSyncWorker", "NotificationListener disconnected/unbound. Triggering auto-rebind...")
                    com.academically.recordhub.service.WhatsAppCallNotificationListener.triggerRebind(applicationContext)
                }
            }
        } catch (e: Exception) {
            Log.w("CallSyncWorker", "Error auto-healing WhatsApp listener: ${e.message}")
        }

        // 2. Pre-scan recent call logs & link recordings (waits for active scan via Mutex.withLock)
        try {
            com.academically.recordhub.utils.CallLogScanner.scanRecentCallLogs(applicationContext)
        } catch (e: Exception) {
            Log.w("CallSyncWorker", "Error pre-scanning call logs: ${e.message}")
        }

        val db = AppDatabase.getInstance(applicationContext)
        val pendingEvents = db.callEventDao().getPendingSyncAndRecordingEvents()

        if (pendingEvents.isEmpty()) {
            Log.d("CallSyncWorker", "No pending call events or audio recordings to sync.")
            return Result.success()
        }

        val pendingCallSyncs = pendingEvents.filter {
            it.syncStatus == "PENDING" || (it.recordingStatus == "PENDING_UPLOAD" && !it.recordingPath.isNullOrEmpty() && File(it.recordingPath).exists())
        }
        // Upload newest recordings first so recent calls appear immediately in dashboard
        val pendingAudioUploads = pendingEvents
            .filter { !it.recordingPath.isNullOrEmpty() && File(it.recordingPath).exists() && it.recordingStatus != "SYNCED" }
            .sortedByDescending { it.startTime }

        AppLogManager.log("SYNC", "CallSyncWorker", "Found ${pendingCallSyncs.size} call logs and ${pendingAudioUploads.size} audio recordings pending sync.")

        val prefs = applicationContext.getSharedPreferences("recordhub_prefs", Context.MODE_PRIVATE)
        val baseUrl = com.academically.recordhub.data.remote.ApiConstants.DEFAULT_BASE_URL
        var syncSuccessful = false
        var audioSyncFailed = false

        try {
            AppLogManager.log("SYNC", "CallSyncWorker", "Connecting to Cloud API: $baseUrl ...")
            val api = getApi(baseUrl)

            val counselorEmail = prefs.getString("counselor_email", null)
            var counselorName = prefs.getString("counselor_name", null)

            if (counselorName.isNullOrBlank() && !counselorEmail.isNullOrBlank()) {
                counselorName = counselorEmail.substringBefore("@")
                    .replace(".", " ")
                    .replace("_", " ")
                    .split(" ")
                    .joinToString(" ") { word -> word.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.US) else it.toString() } }
            }

            val token = prefs.getString("access_token", null)
            if (token.isNullOrBlank()) {
                AppLogManager.log("WARN", "CallSyncWorker", "Missing access_token; skipping sync until user signs in.")
                prefs.edit().putBoolean("is_logged_in", false).apply()
                return Result.failure()
            }
            val authHeader = "Bearer $token"

            // Validate counselor account status with server (cached for 12 hours)
            val lastValidated = prefs.getLong("last_session_validation_ts", 0L)
            val now = System.currentTimeMillis()
            val shouldValidateSession = !counselorEmail.isNullOrBlank() && (now - lastValidated > 12 * 60 * 60 * 1000L)

            if (shouldValidateSession && !counselorEmail.isNullOrBlank()) {
                try {
                    val valResp = api.validateSession(
                        authHeader,
                        com.academically.recordhub.data.remote.ValidateSessionRequest(counselorEmail)
                    )
                    if (valResp.code() == 401) {
                        AppLogManager.log("WARN", "CallSyncWorker", "Counselor account ($counselorEmail) deleted/deactivated by admin. Clearing local session.")
                        prefs.edit().putBoolean("is_logged_in", false).remove("access_token").apply()
                        return Result.failure()
                    } else if (valResp.isSuccessful) {
                        prefs.edit().putLong("last_session_validation_ts", now).apply()
                    }
                } catch (e: Exception) {
                    AppLogManager.log("INFO", "CallSyncWorker", "Session validation check skipped (offline/network): ${e.message}")
                }
            }

            val uploadUrlsMap = mutableMapOf<String, com.academically.recordhub.data.remote.UploadUrlInfo>()

            if (pendingCallSyncs.isNotEmpty()) {
                val chunks = pendingCallSyncs.chunked(25)
                var totalSynced = 0

                for (chunk in chunks) {
                    val dtoList = chunk.map { evt ->
                        val isoFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                            timeZone = TimeZone.getTimeZone("UTC")
                        }
                        val hasRec = !evt.recordingPath.isNullOrEmpty() &&
                                File(evt.recordingPath).exists() &&
                                evt.recordingStatus != "SYNCED"
                        val recFile = if (hasRec && !evt.recordingPath.isNullOrEmpty()) File(evt.recordingPath) else null
                        val mime = resolveMimeType(recFile)

                        val isNumberValid = com.academically.recordhub.utils.PhoneUtils.isPhoneNumberLike(evt.phoneNumber)
                        val resolvedLeadName = if (isNumberValid) {
                            com.academically.recordhub.utils.PhoneUtils.lookupContactNameByPhone(applicationContext, evt.phoneNumber)
                                ?: "Unknown"
                        } else {
                            evt.phoneNumber.trim().takeIf {
                                it.isNotBlank() && !it.equals("WhatsApp Contact", ignoreCase = true)
                            } ?: "Unknown"
                        }
                        val resolvedPhone = if (isNumberValid) evt.phoneNumber else ""

                        CallEventDto(
                            deviceId = evt.deviceId,
                            idempotencyKey = evt.idempotencyKey,
                            phoneNumber = resolvedPhone,
                            leadName = resolvedLeadName,
                            direction = evt.direction,
                            status = evt.status,
                            startTime = isoFormat.format(Date(evt.startTime)),
                            endTime = isoFormat.format(Date(evt.endTime)),
                            durationSeconds = evt.durationSeconds,
                            simSlot = evt.simSlot,
                            isPrivate = evt.isPrivate,
                            disposition = evt.disposition,
                            channel = if (evt.disposition.contains("WhatsApp", ignoreCase = true) || evt.idempotencyKey.startsWith("WA_")) "WHATSAPP" else "CELLULAR",
                            agentName = counselorName,
                            counselorEmail = counselorEmail,
                            hasRecording = hasRec,
                            fileSizeBytes = recFile?.length(),
                            mimeType = mime
                        )
                    }

                    val deviceModelStr = "${android.os.Build.MANUFACTURER.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.US) else it.toString() }} ${android.os.Build.MODEL}".trim()
                    val request = BatchSyncRequest(
                        callEvents = dtoList,
                        appVersion = com.academically.recordhub.BuildConfig.VERSION_NAME,
                        deviceModel = deviceModelStr,
                        androidVersion = "Android ${android.os.Build.VERSION.RELEASE}"
                    )
                    val response = api.batchSyncCalls(authHeader, request)

                    if (response.isSuccessful && response.body() != null) {
                        val body = response.body()!!
                        val syncedKeys = body.syncedIds + body.duplicates
                        if (syncedKeys.isNotEmpty()) {
                            db.callEventDao().markEventsSynced(syncedKeys)
                            totalSynced += syncedKeys.size
                        }
                        body.uploadUrls?.forEach { uploadInfo ->
                            uploadUrlsMap[uploadInfo.idempotencyKey] = uploadInfo
                        }
                    } else if (response.code() == 401) {
                        AppLogManager.log("WARN", "CallSyncWorker", "401 Unauthorized in batch sync. Counselor deleted by admin. Logging out.")
                        prefs.edit().putBoolean("is_logged_in", false).remove("access_token").apply()
                        return Result.failure()
                    } else {
                        AppLogManager.log("WARN", "CallSyncWorker", "Batch chunk sync status: ${response.code()}")
                    }
                }

                if (totalSynced > 0 || pendingCallSyncs.isEmpty()) {
                    AppLogManager.log("SYNC", "CallSyncWorker", "SUCCESSFULLY synced $totalSynced call events to Cloud API ($baseUrl)")
                    syncSuccessful = true
                    if (totalSynced > 0 && !counselorEmail.isNullOrBlank()) {
                        try {
                            val deviceLabel = "Android (${android.os.Build.MODEL})"
                            api.logActivity(
                                authHeader,
                                com.academically.recordhub.data.remote.ActivityLogRequest(
                                    userEmail = counselorEmail,
                                    userName = counselorName,
                                    action = "MOBILE_SYNC",
                                    actionCategory = "CALLS",
                                    description = "Synced $totalSynced call log(s) from Android ($deviceLabel)",
                                    path = "/mobile/sync",
                                    device = deviceLabel,
                                    details = mapOf("syncedCount" to totalSynced)
                                )
                            )
                        } catch (_: Exception) {}
                    }
                }
            } else {
                syncSuccessful = true
            }

            // Upload Audio Recording files (1-step direct S3 PUT with immediate server fallback)
            if (syncSuccessful && pendingAudioUploads.isNotEmpty()) {
                for (evt in pendingAudioUploads) {
                    val directUploadInfo = uploadUrlsMap[evt.idempotencyKey]
                    val directOk = if (directUploadInfo != null) {
                        uploadAudioDirect(api, baseUrl, authHeader, directUploadInfo, evt, db)
                    } else {
                        false
                    }
                    if (!directOk && !uploadAudioFile(api, baseUrl, authHeader, db, evt)) {
                        audioSyncFailed = true
                    }
                }
            }
        } catch (e: Exception) {
            AppLogManager.log("ERROR", "CallSyncWorker", "Could not reach $baseUrl: ${e.message}")
        }

        return if (syncSuccessful && !audioSyncFailed) {
            Result.success()
        } else {
            AppLogManager.log("WARN", "CallSyncWorker", "Some calls or recordings are still pending. Will retry.")
            Result.retry()
        }
    }

    private fun resolveMimeType(file: File?): String {
        return when (file?.extension?.lowercase()) {
            "mp3" -> "audio/mpeg"
            "m4a", "mp4" -> "audio/mp4"
            "amr", "awb" -> "audio/amr"
            "wav" -> "audio/wav"
            "3gp", "3ga" -> "audio/3gpp"
            "aac" -> "audio/aac"
            "ogg", "opus" -> "audio/ogg"
            "flac" -> "audio/flac"
            else -> "audio/mp4"
        }
    }

    private fun resolveFallbackUrl(baseUrl: String, recordingId: String, rawFallback: String?): String {
        val candidate = rawFallback?.trim()
        if (!candidate.isNullOrBlank() && (!candidate.contains("localhost") || baseUrl.contains("localhost"))) {
            return candidate
        }
        return "${baseUrl.removeSuffix("/")}/recordings/$recordingId/upload-data"
    }

    private suspend fun uploadAudioDirect(
        api: RecordHubApi,
        baseUrl: String,
        authHeader: String,
        uploadInfo: com.academically.recordhub.data.remote.UploadUrlInfo,
        evt: CallEventEntity,
        db: AppDatabase
    ): Boolean {
        try {
            val file = File(evt.recordingPath ?: return false)
            if (!file.exists() || file.length() == 0L) return false

            val mimeType = resolveMimeType(file)
            val reqBody = file.asRequestBody(mimeType.toMediaTypeOrNull())

            var s3Succeeded = false
            val putUrl = uploadInfo.presignedPutUrl
            if (putUrl.isNotBlank() && (!putUrl.contains("localhost") || baseUrl.contains("localhost"))) {
                AppLogManager.log("SYNC", "AWS S3", "Starting 1-step direct AWS S3 PUT for ${file.name} (${file.length()} bytes)")
                try {
                    val putRequest = Request.Builder()
                        .url(putUrl)
                        .put(reqBody)
                        .header("Content-Type", mimeType)
                        .build()

                    httpClient.newCall(putRequest).execute().use { response ->
                        s3Succeeded = response.isSuccessful
                        if (!s3Succeeded) {
                            AppLogManager.log("WARN", "AWS S3", "Direct S3 PUT returned status ${response.code}. Trying server fallback...")
                        }
                    }
                } catch (s3Err: Exception) {
                    AppLogManager.log("WARN", "AWS S3", "Direct S3 PUT error: ${s3Err.message}. Trying server fallback...")
                }
            }

            if (s3Succeeded) {
                return confirmAudioUpload(api, authHeader, uploadInfo.recordingId, evt, db)
            }

            // Immediate server fallback using the recordingId returned from batch-sync
            val fallbackUrl = resolveFallbackUrl(baseUrl, uploadInfo.recordingId, uploadInfo.fallbackUploadUrl)
            if (fallbackUrl != putUrl) {
                val fallbackRequest = Request.Builder()
                    .url(fallbackUrl)
                    .put(reqBody)
                    .header("Content-Type", mimeType)
                    .header("Authorization", authHeader)
                    .header("X-Call-Id", evt.idempotencyKey)
                    .build()

                httpClient.newCall(fallbackRequest).execute().use { response ->
                    if (response.isSuccessful) {
                        markRecordingSyncedAndCleanup(db, evt)
                        AppLogManager.log("SYNC", "ServerFallback", "Uploaded & confirmed ${file.name} via server fallback.")
                        return true
                    }
                    AppLogManager.log("WARN", "ServerFallback", "Fallback upload returned ${response.code} for ${evt.idempotencyKey}")
                }
            }

            return false
        } catch (e: Exception) {
            AppLogManager.log("ERROR", "AWS S3", "Direct upload error for ${evt.idempotencyKey}: ${e.message}")
            return false
        }
    }

    private suspend fun uploadAudioFile(
        api: RecordHubApi,
        baseUrl: String,
        authHeader: String,
        db: AppDatabase,
        evt: CallEventEntity
    ): Boolean {
        try {
            val file = File(evt.recordingPath ?: return false)
            if (!file.exists() || file.length() == 0L) return false

            AppLogManager.log("SYNC", "RecordingSync", "Initiating upload for ${file.name} (${file.length()} bytes)")

            val mimeType = resolveMimeType(file)
            val prefs = applicationContext.getSharedPreferences("recordhub_prefs", Context.MODE_PRIVATE)
            val counselorEmail = prefs.getString("counselor_email", null)

            val initReq = UploadInitiateRequest(
                callId = evt.idempotencyKey,
                fileSizeBytes = file.length(),
                mimeType = mimeType,
                checksumSha256 = "sha256_${file.name.hashCode()}_${file.length()}",
                durationSeconds = evt.durationSeconds,
                deviceId = evt.deviceId,
                counselorEmail = counselorEmail
            )

            val initRes = api.initiateUpload(authHeader, initReq)
            if (initRes.isSuccessful && initRes.body() != null) {
                val uploadInfo = initRes.body()!!
                val putUrl = uploadInfo.presignedPutUrl
                val reqBody = file.asRequestBody(mimeType.toMediaTypeOrNull())

                var s3UploadSuccess = false

                // Attempt 1: Direct AWS S3 presigned PUT URL
                if (putUrl.isNotBlank() && (!putUrl.contains("localhost") || baseUrl.contains("localhost"))) {
                    try {
                        val putRequest = Request.Builder()
                            .url(putUrl)
                            .put(reqBody)
                            .header("Content-Type", mimeType)
                            .build()

                        httpClient.newCall(putRequest).execute().use { response ->
                            s3UploadSuccess = response.isSuccessful
                            if (!s3UploadSuccess) {
                                AppLogManager.log("WARN", "AWS S3", "Direct S3 PUT returned status ${response.code}. Switching to fallback.")
                            }
                        }
                    } catch (s3Err: Exception) {
                        AppLogManager.log("WARN", "AWS S3", "Direct S3 PUT exception: ${s3Err.message}. Switching to server upload fallback...")
                    }
                }

                if (s3UploadSuccess) {
                    return confirmAudioUpload(api, authHeader, uploadInfo.recordingId, evt, db)
                }

                // Attempt 2: Server Fallback Upload (upload-data already persists S3 + COMPLETED state)
                val fallbackTargetUrl = resolveFallbackUrl(baseUrl, uploadInfo.recordingId, uploadInfo.fallbackUploadUrl)
                AppLogManager.log("SYNC", "ServerFallback", "Uploading binary audio to server endpoint: $fallbackTargetUrl")

                val fallbackRequest = Request.Builder()
                    .url(fallbackTargetUrl)
                    .put(reqBody)
                    .header("Content-Type", mimeType)
                    .header("Authorization", authHeader)
                    .header("X-Call-Id", evt.idempotencyKey)
                    .build()

                httpClient.newCall(fallbackRequest).execute().use { response ->
                    if (response.isSuccessful) {
                        markRecordingSyncedAndCleanup(db, evt)
                        AppLogManager.log("SYNC", "ServerFallback", "Server audio upload succeeded for ${file.name}!")
                        return true
                    } else {
                        AppLogManager.log("ERROR", "ServerFallback", "Server fallback upload failed with status ${response.code}")
                    }
                }
            } else {
                AppLogManager.log("ERROR", "RecordingSync", "initiateUpload failed with status code ${initRes.code()}")
            }
        } catch (e: Exception) {
            AppLogManager.log("ERROR", "RecordingSync", "Audio upload error: ${e.message}")
        }
        return false
    }

    private suspend fun confirmAudioUpload(
        api: RecordHubApi,
        authHeader: String,
        recordingId: String,
        evt: CallEventEntity,
        db: AppDatabase
    ): Boolean {
        val request = com.academically.recordhub.data.remote.UploadCompleteRequest(callId = evt.idempotencyKey)
        val response = api.completeUpload(authHeader, recordingId, request)
        if (!response.isSuccessful) {
            AppLogManager.log("WARN", "RecordingSync", "Server did not confirm the recording (HTTP ${response.code()}).")
            return false
        }
        markRecordingSyncedAndCleanup(db, evt)
        AppLogManager.log("SYNC", "RecordingSync", "Server confirmed the recording for ${evt.idempotencyKey}.")
        return true
    }

    private suspend fun markRecordingSyncedAndCleanup(db: AppDatabase, evt: CallEventEntity) {
        db.callEventDao().updateRecordingStatus(evt.idempotencyKey, "SYNCED")
        val path = evt.recordingPath ?: return
        try {
            val file = File(path)
            val pendingDir = File(applicationContext.filesDir, "pending_recordings").canonicalPath
            val cacheDir = applicationContext.cacheDir.canonicalPath
            val canonical = file.canonicalPath
            // Only remove internal app-copied temp files; never delete original OEM recordings
            if ((canonical.startsWith(pendingDir) || (canonical.startsWith(cacheDir) && file.name.startsWith("REC_"))) && file.exists()) {
                file.delete()
            }
        } catch (_: Exception) {}
    }

    companion object {
        private const val IMMEDIATE_WORK_NAME = "CallSyncWorkerOneTime"

        fun enqueueImmediateSync(context: Context, initialDelayMs: Long = 0L) {
            val builder = OneTimeWorkRequestBuilder<CallSyncWorker>()
            if (initialDelayMs > 0L) {
                builder.setInitialDelay(initialDelayMs, TimeUnit.MILLISECONDS)
            }
            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                IMMEDIATE_WORK_NAME,
                ExistingWorkPolicy.APPEND_OR_REPLACE,
                builder.build()
            )
        }

        val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(30, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .writeTimeout(60, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .build()
        }

        @Volatile
        private var cachedApi: RecordHubApi? = null
        @Volatile
        private var cachedBaseUrl: String? = null

        @Synchronized
        fun getApi(baseUrl: String): RecordHubApi {
            val current = cachedApi
            if (current != null && cachedBaseUrl == baseUrl) {
                return current
            }
            val retrofit = Retrofit.Builder()
                .baseUrl(baseUrl)
                .client(httpClient)
                .addConverterFactory(GsonConverterFactory.create())
                .build()
            val api = retrofit.create(RecordHubApi::class.java)
            cachedApi = api
            cachedBaseUrl = baseUrl
            return api
        }
    }
}
