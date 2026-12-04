package com.academically.recordhub.utils

import android.content.ContentUris
import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import androidx.documentfile.provider.DocumentFile
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

object SimCallRecordingScanner {

    private const val TAG = "SimCallRecordingScanner"
    private const val MAX_WALK_DEPTH = 3

    private val DEFAULT_RECORDING_FOLDERS = listOf(
        "/Recordings/Call",
        "/Recordings/Call Recordings",
        "/Recordings",
        "/CallRecordings",
        "/Call Recordings",
        "/Call",
        "/Music/Recordings/Call",
        "/Music/Recordings/Call Recordings",
        "/SoundRecorder",
        "/Sound_recorder",
        "/MIUI/sound_recorder/call_rec",
        "/MIUI/sound_recorder/app_rec",
        "/MIUI/sound_recorder",
        "/Record/Call",
        "/Sounds/CallRecordings",
        "/Sounds",
        "/VoiceRecorder",
        "/PhoneRecordings",
        "/Recordings/Standard",
        "/CubeCallRecorder/All",
        "/CubeCallRecorder",
        "/Android/data/com.catalinagroup.callrecorder/files",
        "/CallBox/Audio",
        "/Truecaller/Voice"
    )

    private val RECORDER_DIR_MARKERS = listOf(
        "cubecallrecorder",
        "com.catalinagroup.callrecorder",
        "callbox",
        "call_rec",
        "app_rec",
        "recordings/call",
        "callrecordings",
        "call recordings",
        "record/call",
        "phonerecordings",
        "truecaller/voice"
    )

    private val EXCLUDED_DIR_NAMES = setOf(
        ".thumbnails",
        "whatsapp voice notes",
        "whatsapp audio",
        "whatsapp video",
        "notifications",
        "ringtones",
        "alarms",
        "sound_effects"
    )

    private val REGEX_EPOCH_MS = Regex("(\\b1[6789]\\d{11}\\b)")
    private val REGEX_EPOCH_SEC = Regex("(\\b1[6789]\\d{8}\\b)")
    private val REGEX_UNDER = Regex("(\\d{8})[_\\-\\s](\\d{6})")
    private val REGEX_DASHED = Regex("(\\d{4})[\\-\\.](\\d{2})[\\-\\.](\\d{2})[_\\-\\s](\\d{2})[\\-\\.:](\\d{2})[\\-\\.:](\\d{2})")
    private val REGEX_14 = Regex("(\\b20\\d{12}\\b)")
    private val REGEX_SAMSUNG = Regex("(\\b\\d{6})[_\\-](\\d{6}\\b)")
    private val SIM_SUBFOLDER = Regex("(?i)^(?:sim|slot)[ _-]*([12])(?:\\b|_)")
    private val NON_ALNUM_SPLIT = Regex("[^a-z0-9]+")

    data class CandidateMatch(
        val file: File? = null,
        val uri: Uri? = null,
        val fileName: String,
        val score: Long,
        val source: String
    )

    fun findAudioForCall(
        context: Context,
        phoneNumber: String,
        startTimeMs: Long,
        endTimeMs: Long,
        claimedPaths: Set<String> = emptySet(),
        expectedDurationSec: Int = 0,
        simSlot: Int = -1,
        allowVoipPaths: Boolean = false,
        contactNameHint: String? = null
    ): File? {
        val cleanPhone = PhoneUtils.NON_DIGITS_REGEX.replace(phoneNumber, "").takeLast(10)
        val nameTokens = extractContactTokens(contactNameHint ?: if (cleanPhone.length < 7) phoneNumber else null)
        val prefs = context.getSharedPreferences("recordhub_prefs", Context.MODE_PRIVATE)
        val treeUriStr = prefs.getString("custom_recording_tree_uri", null)
        val accountCreatedAtMs = prefs.getLong("account_created_at", 0L)

        val candidates = mutableListOf<CandidateMatch>()

        fun getAudioDuration(setSource: (MediaMetadataRetriever) -> Unit): Int {
            val retriever = MediaMetadataRetriever()
            return try {
                setSource(retriever)
                val time = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                val timeMs = time?.toLongOrNull() ?: 0L
                (timeMs / 1000L).toInt()
            } catch (_: Exception) {
                0
            } finally {
                runCatching { retriever.release() }
            }
        }

        fun extractTimestamp(fileName: String): Pair<Long?, String?> {
            val baseName = fileName.substringBeforeLast(".")

            val matchEpochMs = REGEX_EPOCH_MS.find(baseName)
            if (matchEpochMs != null) {
                val ts = matchEpochMs.value.toLongOrNull()
                if (ts != null && ts > 1000000000000L) {
                    return Pair(ts, matchEpochMs.value)
                }
            }

            val matchUnder = REGEX_UNDER.find(baseName)
            if (matchUnder != null) {
                try {
                    val sdf = SimpleDateFormat("yyyyMMddHHmmss", Locale.US).apply {
                        timeZone = TimeZone.getDefault()
                    }
                    val ts = sdf.parse("${matchUnder.groupValues[1]}${matchUnder.groupValues[2]}")?.time
                    return Pair(ts, matchUnder.value)
                } catch (_: Exception) {}
            }

            val matchDashed = REGEX_DASHED.find(baseName)
            if (matchDashed != null) {
                try {
                    val g = matchDashed.groupValues
                    val formatted = "${g[1]}${g[2]}${g[3]}${g[4]}${g[5]}${g[6]}"
                    val sdf = SimpleDateFormat("yyyyMMddHHmmss", Locale.US).apply {
                        timeZone = TimeZone.getDefault()
                    }
                    val ts = sdf.parse(formatted)?.time
                    return Pair(ts, matchDashed.value)
                } catch (_: Exception) {}
            }

            val match14 = REGEX_14.find(baseName)
            if (match14 != null) {
                try {
                    val sdf = SimpleDateFormat("yyyyMMddHHmmss", Locale.US).apply {
                        timeZone = TimeZone.getDefault()
                    }
                    val ts = sdf.parse(match14.value)?.time
                    return Pair(ts, match14.value)
                } catch (_: Exception) {}
            }

            val matchSamsung = REGEX_SAMSUNG.find(baseName)
            if (matchSamsung != null) {
                try {
                    val formatted = "20${matchSamsung.groupValues[1]}${matchSamsung.groupValues[2]}"
                    val sdf = SimpleDateFormat("yyyyMMddHHmmss", Locale.US).apply {
                        timeZone = TimeZone.getDefault()
                    }
                    val ts = sdf.parse(formatted)?.time
                    return Pair(ts, matchSamsung.value)
                } catch (_: Exception) {}
            }

            val matchEpochSec = REGEX_EPOCH_SEC.find(baseName)
            if (matchEpochSec != null) {
                val tsSec = matchEpochSec.value.toLongOrNull()
                if (tsSec != null && tsSec > 1000000000L) {
                    return Pair(tsSec * 1000L, matchEpochSec.value)
                }
            }

            return Pair(null, null)
        }

        fun stripAllTimestampTokens(baseName: String): String {
            var stripped = baseName
            stripped = REGEX_EPOCH_MS.replace(stripped, " ")
            stripped = REGEX_DASHED.replace(stripped, " ")
            stripped = REGEX_UNDER.replace(stripped, " ")
            stripped = REGEX_14.replace(stripped, " ")
            stripped = REGEX_SAMSUNG.replace(stripped, " ")
            stripped = REGEX_EPOCH_SEC.replace(stripped, " ")
            return stripped
        }

        fun evaluateScore(
            fileName: String,
            fileLastModified: Long,
            fileDurationSec: Int = 0,
            fileSize: Long = 0L,
            pathContext: String = fileName,
            fromDedicatedRecorderDir: Boolean = false
        ): Long {
            if (!isCallRecordingCandidate(fileName, pathContext, allowVoipFormats = allowVoipPaths || fromDedicatedRecorderDir, fromDedicatedRecorderDir = fromDedicatedRecorderDir)) {
                return -1L
            }

            val (parsedTs, _) = extractTimestamp(fileName)
            val effectiveTime = parsedTs ?: fileLastModified

            if (accountCreatedAtMs > 0L && effectiveTime < (accountCreatedAtMs - 60_000L)) {
                return -1L
            }

            if (effectiveTime < (startTimeMs - 15 * 60 * 1000L)) {
                return -1L
            }

            // Reject tiny stub files (< 15KB) or 1-2s sound effects when expected call was >= 15s
            if (expectedDurationSec >= 15) {
                if (fileDurationSec in 1..2) {
                    return -1L
                }
                if (fileSize in 1..15_000L && expectedDurationSec >= 30) {
                    return -1L
                }
            }

            val baseName = fileName.substringBeforeLast(".")
            val nameWithoutDates = stripAllTimestampTokens(baseName)
            val remainingDigits = PhoneUtils.NON_DIGITS_REGEX.replace(nameWithoutDates, "")

            val timeDiffEndSec = Math.abs(effectiveTime - endTimeMs) / 1000L
            val timeDiffStartSec = Math.abs(effectiveTime - startTimeMs) / 1000L
            val minDeltaSec = Math.min(timeDiffEndSec, timeDiffStartSec)

            var score = 0L

            val hasPhoneMatch = cleanPhone.length >= 7 && remainingDigits.contains(cleanPhone)
            val hasMismatchPhone = remainingDigits.length >= 7 && cleanPhone.length >= 7 && !remainingDigits.contains(cleanPhone)
            if (hasMismatchPhone) {
                return -1L
            }

            val lowerName = baseName.lowercase()
            val hasContactNameMatch = nameTokens.isNotEmpty() && nameTokens.all { lowerName.contains(it) }

            // Allow up to 35s pre-start variance for dialer/ringing start timestamp alignment
            if (!hasPhoneMatch && !hasContactNameMatch && effectiveTime < (startTimeMs - 35_000L)) {
                return -1L
            }

            if (hasPhoneMatch) {
                score += 4000L
            } else if (hasContactNameMatch) {
                if (minDeltaSec > 180) return -1L
                score += 2600L - (minDeltaSec * 8L)
            } else {
                // Generic / timestamp-only filename: require tighter proximity for VoIP calls
                val maxGenericDelta = if (allowVoipPaths) 45L else 120L
                if (minDeltaSec > maxGenericDelta) {
                    return -1L
                }
                score += (2000L - (minDeltaSec * 15L))
            }

            if (fromDedicatedRecorderDir) {
                score += 600L
            }

            if (minDeltaSec <= 15) {
                score += 1500L
            } else if (minDeltaSec <= 60) {
                score += 800L
            } else if (minDeltaSec <= 120) {
                score += 300L
            }

            if (expectedDurationSec > 0 && fileDurationSec > 0) {
                val durDelta = Math.abs(fileDurationSec - expectedDurationSec)
                val closeTimeMatch = minDeltaSec <= 30 && (hasPhoneMatch || hasContactNameMatch || fromDedicatedRecorderDir)
                if (durDelta <= 3) {
                    score += 3000L
                } else if (durDelta <= 10) {
                    score += 1500L
                } else if (fileDurationSec < (expectedDurationSec * 0.15) && expectedDurationSec >= 30 && !closeTimeMatch) {
                    return -1L
                } else if (!hasPhoneMatch && !hasContactNameMatch && !closeTimeMatch && durDelta > 15 && durDelta > (expectedDurationSec * 0.5)) {
                    return -1L
                } else {
                    score -= (durDelta * 40L).coerceAtMost(1200L)
                }
            }

            return score
        }

        // --- Source 1: MediaStore Audio ---
        try {
            val mediaUris = mutableListOf(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                try {
                    mediaUris.add(MediaStore.Audio.Media.getContentUri("external"))
                } catch (_: Exception) {}
            }

            val projectionList = mutableListOf(
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.DISPLAY_NAME,
                MediaStore.Audio.Media.DATE_ADDED,
                MediaStore.Audio.Media.DATE_MODIFIED,
                MediaStore.Audio.Media.SIZE,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.DATA
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                projectionList.add(MediaStore.Audio.Media.RELATIVE_PATH)
            }
            val projection = projectionList.toTypedArray()

            for (collectionUri in mediaUris) {
                val cursor = context.contentResolver.query(
                    collectionUri,
                    projection,
                    "${MediaStore.Audio.Media.SIZE} > 0",
                    null,
                    "${MediaStore.Audio.Media.DATE_MODIFIED} DESC"
                )

                cursor?.use { c ->
                    val idIdx = c.getColumnIndex(MediaStore.Audio.Media._ID)
                    val nameIdx = c.getColumnIndex(MediaStore.Audio.Media.DISPLAY_NAME)
                    val modIdx = c.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED)
                    val addIdx = c.getColumnIndex(MediaStore.Audio.Media.DATE_ADDED)
                    val sizeIdx = c.getColumnIndex(MediaStore.Audio.Media.SIZE)
                    val durIdx = c.getColumnIndex(MediaStore.Audio.Media.DURATION)
                    val dataIdx = c.getColumnIndex(MediaStore.Audio.Media.DATA)
                    val relIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        c.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH)
                    } else -1

                    var count = 0
                    while (c.moveToNext() && count < 250) {
                        count++
                        val id = if (idIdx >= 0) c.getLong(idIdx) else -1L
                        val name = if (nameIdx >= 0) c.getString(nameIdx) ?: "" else ""
                        val size = if (sizeIdx >= 0) c.getLong(sizeIdx) else 0L
                        val durMs = if (durIdx >= 0) c.getLong(durIdx) else 0L
                        val durSec = (durMs / 1000L).toInt()
                        val rawPath = if (dataIdx >= 0) c.getString(dataIdx) ?: "" else ""
                        val relPath = if (relIdx >= 0) c.getString(relIdx) ?: "" else ""
                        val modSec = if (modIdx >= 0) c.getLong(modIdx) else 0L
                        val addSec = if (addIdx >= 0) c.getLong(addIdx) else 0L
                        val effectiveModMs = if (modSec > 0) modSec * 1000L else if (addSec > 0) addSec * 1000L else System.currentTimeMillis()

                        val pathContext = "$relPath/$rawPath/$name"
                        val fromDedicatedRecorderDir = isDedicatedRecorderPath(pathContext)
                        val candidateName = name.ifEmpty { File(rawPath).name }
                        if (candidateName.isBlank() || size <= 0L) continue
                        if (!isCallRecordingCandidate(candidateName, pathContext, allowVoipFormats = allowVoipPaths || fromDedicatedRecorderDir, fromDedicatedRecorderDir = fromDedicatedRecorderDir)) {
                            continue
                        }

                        val fileUri = ContentUris.withAppendedId(collectionUri, id)
                        val uriStr = fileUri.toString()
                        if (claimedPaths.contains(uriStr) || claimedPaths.contains(candidateName) || (rawPath.isNotBlank() && claimedPaths.contains(rawPath))) {
                            continue
                        }

                        val (parsedTs, _) = extractTimestamp(candidateName)
                        val candidateTime = parsedTs ?: effectiveModMs
                        if (accountCreatedAtMs > 0L && candidateTime < (accountCreatedAtMs - 60_000L)) continue
                        if (candidateTime < (startTimeMs - 15 * 60 * 1000L) || candidateTime > (endTimeMs + 10 * 60 * 1000L)) continue

                        var finalDurSec = durSec
                        var directFileObj: File? = null
                        if (rawPath.isNotBlank()) {
                            val directFile = File(rawPath)
                            if (directFile.exists() && directFile.canRead() && directFile.length() > 0) {
                                directFileObj = directFile
                                if (finalDurSec <= 0) {
                                    finalDurSec = getAudioDuration { it.setDataSource(directFile.absolutePath) }
                                }
                            }
                        }
                        if (finalDurSec <= 0 && id >= 0L) {
                            finalDurSec = getAudioDuration { it.setDataSource(context, fileUri) }
                        }

                        val score = evaluateScore(candidateName, effectiveModMs, finalDurSec, size, pathContext, fromDedicatedRecorderDir)
                        if (score > 0) {
                            if (directFileObj != null) {
                                candidates.add(CandidateMatch(file = directFileObj, fileName = directFileObj.name, score = score, source = "MediaStore_Direct"))
                            } else {
                                val cleanName = candidateName.ifEmpty { "call_rec_${id}.m4a" }
                                candidates.add(CandidateMatch(uri = fileUri, fileName = cleanName, score = score, source = "MediaStore_Stream"))
                            }
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Error in MediaStore scan: ${e.message}")
        }

        // --- Source 2: SAF Directory Tree URI (recursive up to depth 3) ---
        if (!treeUriStr.isNullOrEmpty()) {
            try {
                val treeUri = Uri.parse(treeUriStr)
                val documentFile = DocumentFile.fromTreeUri(context, treeUri)
                if (documentFile != null && documentFile.isDirectory) {
                    val docFiles = collectSafFiles(documentFile, simSlot, depth = 0)
                    for ((doc, relDir) in docFiles) {
                        val fileName = doc.name ?: continue
                        val pathContext = "$relDir/$fileName"
                        if (!isCallRecordingCandidate(fileName, pathContext, allowVoipFormats = true, fromDedicatedRecorderDir = true)) {
                            continue
                        }
                        if (doc.length() <= 0L) continue
                        val docUriStr = doc.uri.toString()
                        if (claimedPaths.contains(docUriStr) || claimedPaths.contains(fileName)) {
                            continue
                        }

                        val (parsedTs, _) = extractTimestamp(fileName)
                        val candidateTime = parsedTs ?: doc.lastModified()
                        if (accountCreatedAtMs > 0L && candidateTime < (accountCreatedAtMs - 60_000L)) continue
                        if (candidateTime < (startTimeMs - 15 * 60 * 1000L) || candidateTime > (endTimeMs + 10 * 60 * 1000L)) continue

                        val duration = getAudioDuration { it.setDataSource(context, doc.uri) }
                        val score = evaluateScore(fileName, doc.lastModified(), duration, doc.length(), pathContext, fromDedicatedRecorderDir = true)
                        if (score > 0) {
                            candidates.add(CandidateMatch(uri = doc.uri, fileName = fileName, score = score, source = "SAF_Folder"))
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Error scanning SAF tree: ${e.message}")
            }
        }

        // --- Source 3: Known Directory File System (recursive up to depth 3) ---
        val root = Environment.getExternalStorageDirectory()
        val customFolder = prefs.getString("custom_recording_folder", null)?.trim()
        val folderCandidates = mutableListOf<String>()
        if (!customFolder.isNullOrEmpty()) {
            folderCandidates.add(customFolder)
            if (!customFolder.startsWith("/")) folderCandidates.add("/$customFolder")
        }
        folderCandidates.addAll(DEFAULT_RECORDING_FOLDERS)

        for (relPath in folderCandidates.distinct()) {
            try {
                val dir = if (relPath.startsWith("/")) File(root, relPath) else File(relPath)
                if (dir.exists() && dir.isDirectory) {
                    val isDedicated = isDedicatedRecorderPath(relPath) || (!customFolder.isNullOrEmpty() && relPath.contains(customFolder, ignoreCase = true))
                    val files = collectDirFiles(dir, simSlot, depth = 0)
                    for (file in files) {
                        if (file.length() <= 0L || !file.canRead()) continue
                        val pathContext = file.absolutePath
                        if (!isCallRecordingCandidate(file.name, pathContext, allowVoipFormats = allowVoipPaths || isDedicated, fromDedicatedRecorderDir = isDedicated)) {
                            continue
                        }
                        if (claimedPaths.contains(file.absolutePath) || claimedPaths.contains(file.name)) {
                            continue
                        }

                        val (parsedTs, _) = extractTimestamp(file.name)
                        val candidateTime = parsedTs ?: file.lastModified()
                        if (accountCreatedAtMs > 0L && candidateTime < (accountCreatedAtMs - 60_000L)) continue
                        if (candidateTime < (startTimeMs - 15 * 60 * 1000L) || candidateTime > (endTimeMs + 10 * 60 * 1000L)) continue

                        val fileDur = getAudioDuration { it.setDataSource(file.absolutePath) }
                        val score = evaluateScore(file.name, file.lastModified(), fileDur, file.length(), pathContext, fromDedicatedRecorderDir = isDedicated)
                        if (score > 0) {
                            candidates.add(CandidateMatch(file = file, fileName = file.name, score = score, source = "FileSystem_$relPath"))
                        }
                    }
                }
            } catch (_: Exception) {}
        }

        val bestCandidate = candidates.maxByOrNull { it.score }
        if (bestCandidate != null) {
            Log.i(TAG, "Selected best candidate audio file for $phoneNumber (Score: ${bestCandidate.score}, Source: ${bestCandidate.source}): ${bestCandidate.fileName}")
            if (bestCandidate.file != null && bestCandidate.file.exists()) {
                return bestCandidate.file
            }
            if (bestCandidate.uri != null) {
                try {
                    val cleanName = bestCandidate.fileName.ifEmpty { "call_rec_${System.currentTimeMillis()}.m4a" }
                    val pendingDir = File(context.filesDir, "pending_recordings").apply { mkdirs() }
                    val localCopy = File(pendingDir, "REC_${System.currentTimeMillis()}_$cleanName")
                    context.contentResolver.openInputStream(bestCandidate.uri)?.use { input ->
                        localCopy.outputStream().use { output -> input.copyTo(output) }
                    }
                    if (localCopy.exists() && localCopy.length() > 0L) {
                        return localCopy
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Error copying best candidate URI to pending_recordings: ${e.message}")
                }
            }
        }

        return null
    }

    private fun collectSafFiles(dir: DocumentFile, simSlot: Int, depth: Int): List<Pair<DocumentFile, String>> {
        if (depth > MAX_WALK_DEPTH) return emptyList()
        val results = mutableListOf<Pair<DocumentFile, String>>()
        val children = runCatching { dir.listFiles() }.getOrNull() ?: return emptyList()
        for (child in children) {
            val childName = child.name ?: continue
            if (child.isDirectory) {
                val lower = childName.lowercase()
                if (lower in EXCLUDED_DIR_NAMES) continue
                if (SIM_SUBFOLDER.containsMatchIn(childName) && !isSimFolderForCall(childName, simSlot)) continue
                if (depth < MAX_WALK_DEPTH) {
                    for ((nested, rel) in collectSafFiles(child, simSlot, depth + 1)) {
                        results.add(nested to "$childName/$rel")
                    }
                }
            } else if (child.isFile) {
                results.add(child to "")
            }
        }
        return results
    }

    private fun collectDirFiles(dir: File, simSlot: Int, depth: Int): List<File> {
        if (depth > MAX_WALK_DEPTH) return emptyList()
        val results = mutableListOf<File>()
        val children = dir.listFiles() ?: return emptyList()
        for (child in children) {
            if (child.isDirectory) {
                val lower = child.name.lowercase()
                if (lower in EXCLUDED_DIR_NAMES) continue
                if (SIM_SUBFOLDER.containsMatchIn(child.name) && !isSimFolderForCall(child.name, simSlot)) continue
                if (depth < MAX_WALK_DEPTH) {
                    results.addAll(collectDirFiles(child, simSlot, depth + 1))
                }
            } else if (child.isFile) {
                results.add(child)
            }
        }
        return results
    }

    private fun extractContactTokens(rawName: String?): List<String> {
        val text = (rawName ?: "").trim().lowercase()
        if (text.isBlank()) return emptyList()
        val ignored = setOf("whatsapp", "contact", "unknown", "call", "incoming", "outgoing")
        return NON_ALNUM_SPLIT.split(text)
            .filter { it.length >= 3 && it !in ignored }
            .take(3)
    }

    private fun isDedicatedRecorderPath(pathOrFolder: String): Boolean {
        val lower = pathOrFolder.lowercase().replace("\\", "/")
        return RECORDER_DIR_MARKERS.any { lower.contains(it) }
    }

    private fun isSimFolderForCall(name: String, simSlot: Int): Boolean {
        val simNumber = SIM_SUBFOLDER.find(name)?.groupValues?.get(1)?.toInt() ?: return false
        return simSlot < 0 || simNumber == simSlot + 1
    }

    private fun isCallRecordingCandidate(
        fileName: String,
        pathContext: String = fileName,
        allowVoipFormats: Boolean = false,
        fromDedicatedRecorderDir: Boolean = false
    ): Boolean {
        val lowerName = fileName.lowercase()
        val lowerPath = pathContext.lowercase().replace("\\", "/")

        // Exclude temporary/in-progress files still being written by OEM recorders
        if (lowerName.endsWith(".tmp") || lowerName.endsWith(".part") || lowerName.startsWith(".pending-")) {
            return false
        }

        // Exclude WhatsApp voice notes, system notifications, ringtones, alarms, and UI sounds
        if (lowerName.startsWith("aud-") ||
            lowerName.startsWith("ptt-") ||
            lowerPath.contains("whatsapp voice notes") ||
            lowerPath.contains("whatsapp audio") ||
            lowerPath.contains("/notifications/") ||
            lowerPath.contains("/ringtones/") ||
            lowerPath.contains("/alarms/") ||
            lowerPath.contains("sound_effects") ||
            lowerName.contains("notification") ||
            lowerName.contains("ringtone") ||
            lowerName.contains("alarm") ||
            lowerName.contains("tone_") ||
            lowerName.contains("beep") ||
            lowerName.contains("hangup")
        ) {
            return false
        }

        if (lowerName.endsWith(".mp3") || lowerName.endsWith(".m4a") || lowerName.endsWith(".aac") ||
            lowerName.endsWith(".amr") || lowerName.endsWith(".awb") || lowerName.endsWith(".wav") ||
            lowerName.endsWith(".3gp") || lowerName.endsWith(".3ga") || lowerName.endsWith(".mp4") ||
            lowerName.endsWith(".flac")
        ) {
            return true
        }

        // Allow .ogg / .opus only from dedicated call-recording directories (never random WhatsApp voice notes)
        if ((lowerName.endsWith(".ogg") || lowerName.endsWith(".opus")) && (allowVoipFormats && fromDedicatedRecorderDir)) {
            return true
        }

        return false
    }
}
