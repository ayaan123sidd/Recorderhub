package com.academically.recordhub.ui.screens

import android.media.MediaPlayer
import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.academically.recordhub.data.local.CallEventEntity
import com.academically.recordhub.ui.components.BadgeTone
import com.academically.recordhub.ui.components.RecordHubCard
import com.academically.recordhub.ui.components.RecordHubIconButton
import com.academically.recordhub.ui.components.StatusBadge
import com.academically.recordhub.ui.theme.*
import java.io.File

@Composable
fun RecordingUploadScreen(
    recordings: List<CallEventEntity>,
    onSelectSafFolder: () -> Unit,
    onSyncNow: () -> Unit
) {
    val colors = RecordHubThemeTokens.colors
    val context = androidx.compose.ui.platform.LocalContext.current
    var playingFilePath by remember { mutableStateOf<String?>(null) }
    var mediaPlayer by remember { mutableStateOf<MediaPlayer?>(null) }

    DisposableEffect(Unit) {
        onDispose {
            mediaPlayer?.release()
            mediaPlayer = null
        }
    }

    fun togglePlay(filePath: String) {
        if (playingFilePath == filePath) {
            mediaPlayer?.stop()
            mediaPlayer?.release()
            mediaPlayer = null
            playingFilePath = null
        } else {
            try {
                mediaPlayer?.stop()
                mediaPlayer?.release()
                mediaPlayer = MediaPlayer().apply {
                    setDataSource(filePath)
                    prepare()
                    start()
                    setOnCompletionListener {
                        playingFilePath = null
                    }
                }
                playingFilePath = filePath
                com.academically.recordhub.utils.ActivityTracker.log(
                    context = context,
                    action = "MOBILE_PLAY_RECORDING",
                    actionCategory = "RECORDINGS",
                    description = "Played call recording ${File(filePath).name} on Android",
                    path = "/mobile/uploads"
                )
            } catch (e: Exception) {
                Log.e("RecordingScreen", "Error playing audio file: ${e.message}")
                playingFilePath = null
            }
        }
    }

    var recordingsWithFiles by remember { mutableStateOf<List<CallEventEntity>>(emptyList()) }
    LaunchedEffect(recordings) {
        recordingsWithFiles = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            recordings.filter {
                !it.recordingPath.isNullOrEmpty() && File(it.recordingPath).exists()
            }
        }
    }

    val syncedCount = remember(recordingsWithFiles) {
        recordingsWithFiles.count { it.recordingStatus == "SYNCED" }
    }
    val pendingCount = recordingsWithFiles.size - syncedCount

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
    ) {
        com.academically.recordhub.ui.components.RecordHubTopBar(
            title = "AWS S3 Recordings",
            subtitle = "Cloud audio storage & sync queue"
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // AWS S3 Storage Card
            RecordHubCard {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(colors.secondaryAccent),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Default.CloudDone,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(22.dp)
                                )
                            }

                            Column {
                                Text(
                                    text = "S3 Bucket Connected",
                                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                    color = colors.textPrimary
                                )
                                Text(
                                    text = "ap-south-1 (Mumbai)",
                                    fontSize = 12.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = colors.textSecondary
                                )
                            }
                        }

                        RecordHubIconButton(
                            icon = Icons.Default.Refresh,
                            contentDescription = "Refresh S3 sync queue",
                            onClick = onSyncNow
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (pendingCount == 0) colors.successBg.copy(alpha = 0.6f) else colors.warningBg)
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Sync Queue Status",
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (pendingCount == 0) colors.successText else colors.warningText
                        )
                        StatusBadge(
                            text = if (pendingCount == 0) "All Synced" else "$pendingCount Pending",
                            tone = if (pendingCount == 0) BadgeTone.SUCCESS else BadgeTone.WARNING
                        )
                    }

                    // Action Buttons Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Button(
                            onClick = onSyncNow,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = colors.secondaryAccent,
                                contentColor = Color.White
                            ),
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier
                                .weight(1.2f)
                                .heightIn(min = 44.dp)
                        ) {
                            Icon(Icons.Default.CloudUpload, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Upload to S3", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        }

                        OutlinedButton(
                            onClick = onSelectSafFolder,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = colors.textPrimary),
                            shape = MaterialTheme.shapes.small,
                            border = androidx.compose.foundation.BorderStroke(1.dp, colors.border),
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 44.dp)
                        ) {
                            Icon(Icons.Default.FolderOpen, contentDescription = null, modifier = Modifier.size(16.dp), tint = colors.textSecondary)
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("SAF Folder", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                }
            }

            // Section Title
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Audio Files (${recordingsWithFiles.size})",
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                    color = colors.textPrimary
                )

                Text(
                    text = "$syncedCount in Cloud",
                    fontSize = 12.sp,
                    color = colors.secondaryAccent,
                    fontWeight = FontWeight.SemiBold
                )
            }

            if (recordingsWithFiles.isEmpty()) {
                RecordHubCard {
                    Column(
                        modifier = Modifier
                            .padding(vertical = 24.dp, horizontal = 12.dp)
                            .fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(48.dp)
                                .clip(CircleShape)
                                .background(colors.surfaceContainer),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Default.Mic,
                                contentDescription = null,
                                tint = colors.textSecondary,
                                modifier = Modifier.size(24.dp)
                            )
                        }
                        Text(
                            text = "No Audio Recordings Found",
                            style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                            color = colors.textPrimary
                        )
                        Text(
                            text = "When you complete a SIM or WhatsApp call, the audio recording will automatically be paired and listed here for S3 sync.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center
                        )
                    }
                }
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(bottom = 80.dp)
                ) {
                    items(
                        items = recordingsWithFiles,
                        key = { it.idempotencyKey.ifBlank { "${it.id}_${it.startTime}" } },
                        contentType = { "recording_item" }
                    ) { item ->
                        val file = File(item.recordingPath!!)
                        val isPlaying = playingFilePath == item.recordingPath
                        val isSynced = item.recordingStatus == "SYNCED"
                        val ext = file.extension.uppercase()
                        val sizeKb = (file.length() / 1024)

                        Surface(
                            color = colors.surface,
                            shape = MaterialTheme.shapes.medium,
                            border = androidx.compose.foundation.BorderStroke(
                                1.dp,
                                if (isPlaying) colors.accent else colors.border
                            ),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    modifier = Modifier.weight(1f).padding(end = 8.dp)
                                ) {
                                    // Play / Pause Button
                                    Box(
                                        modifier = Modifier
                                            .size(40.dp)
                                            .clip(CircleShape)
                                            .background(if (isPlaying) colors.accent else colors.surfaceContainer)
                                            .clickable { togglePlay(item.recordingPath) },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            imageVector = if (isPlaying) Icons.Default.Stop else Icons.Default.PlayArrow,
                                            contentDescription = "Play/Stop",
                                            tint = if (isPlaying) Color.White else colors.accent,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }

                                    Column(
                                        verticalArrangement = Arrangement.spacedBy(2.dp),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Text(
                                            text = item.phoneNumber,
                                            fontWeight = FontWeight.SemiBold,
                                            color = colors.textPrimary,
                                            fontSize = 13.5.sp,
                                            fontFamily = FontFamily.Monospace,
                                            maxLines = 1,
                                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                                            softWrap = false
                                        )
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            Surface(
                                                color = colors.surfaceContainer,
                                                shape = RoundedCornerShape(4.dp)
                                            ) {
                                                Text(
                                                    text = ext,
                                                    color = colors.accent,
                                                    fontSize = 9.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                                                    maxLines = 1
                                                )
                                            }
                                            Text(
                                                text = "${item.durationSeconds}s • ${sizeKb} KB",
                                                color = colors.textSecondary,
                                                fontSize = 11.sp,
                                                maxLines = 1,
                                                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                                                softWrap = false
                                            )
                                        }
                                    }
                                }

                                StatusBadge(
                                    text = if (isSynced) "Synced" else "Pending",
                                    tone = if (isSynced) BadgeTone.SUCCESS else BadgeTone.WARNING
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
