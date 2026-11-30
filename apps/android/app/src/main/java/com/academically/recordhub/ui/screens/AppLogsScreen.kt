package com.academically.recordhub.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.academically.recordhub.ui.components.RecordHubIconButton
import com.academically.recordhub.ui.theme.*
import com.academically.recordhub.utils.AppLogManager

@Composable
fun AppLogsScreen(
    onScanLogsTrigger: () -> Unit,
    onClose: () -> Unit = {}
) {
    val colors = RecordHubThemeTokens.colors
    val context = LocalContext.current
    val clipboardManager = LocalClipboardManager.current
    val logList by AppLogManager.logs.collectAsState()
    var selectedFilter by remember { mutableStateOf("ALL") }

    val filteredLogs = remember(logList, selectedFilter) {
        when (selectedFilter) {
            "SYNC" -> logList.filter { it.level == "SYNC" || it.tag.contains("Sync", ignoreCase = true) || it.tag.contains("S3", ignoreCase = true) }
            "WA" -> logList.filter { it.tag.contains("WhatsApp", ignoreCase = true) || it.message.contains("WhatsApp", ignoreCase = true) }
            "ERR" -> logList.filter { it.level == "ERROR" || it.level == "WARN" }
            else -> logList
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .statusBarsPadding()
    ) {
        // Header + Filter Chips (Stitch)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(colors.background)
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    IconButton(onClick = onClose, modifier = Modifier.size(32.dp)) {
                        Icon(
                            imageVector = Icons.Default.Close,
                            contentDescription = "Close",
                            tint = colors.textPrimary
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.secondarySoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Terminal,
                            contentDescription = null,
                            tint = colors.secondaryAccent,
                            modifier = Modifier.size(20.dp)
                        )
                    }

                    Column {
                        Text(
                            text = "System Telemetry Logs",
                            color = colors.textPrimary,
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                        )
                        Text(
                            text = "Live background diagnostics console",
                            color = colors.textSecondary,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RecordHubIconButton(
                        icon = Icons.Default.ContentCopy,
                        contentDescription = "Copy Logs",
                        onClick = {
                            val allLogText = filteredLogs.joinToString("\n") { "[${it.timestamp}] [${it.level}] [${it.tag}] ${it.message}" }
                            clipboardManager.setText(AnnotatedString(allLogText))
                            Toast.makeText(context, "Copied ${filteredLogs.size} logs to Clipboard!", Toast.LENGTH_SHORT).show()
                        }
                    )

                    RecordHubIconButton(
                        icon = Icons.Default.Delete,
                        contentDescription = "Clear Logs",
                        onClick = { AppLogManager.clear() },
                        contentColor = colors.errorText
                    )
                }
            }

            // Filter Chips Row (Stitch pill chips)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val chipItems = listOf(
                    "ALL" to "All (${logList.size})",
                    "SYNC" to "AWS S3 Sync",
                    "WA" to "WhatsApp",
                    "ERR" to "Warnings"
                )
                chipItems.forEach { (key, label) ->
                    val isSelected = selectedFilter == key
                    Surface(
                        onClick = { selectedFilter = key },
                        shape = RoundedCornerShape(999.dp),
                        color = if (isSelected) colors.secondaryAccent else colors.surface,
                        border = if (isSelected) null else androidx.compose.foundation.BorderStroke(1.dp, colors.border)
                    ) {
                        Text(
                            text = label,
                            color = if (isSelected) Color.White else colors.textSecondary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp)
                        )
                    }
                }
            }
        }
        HorizontalDivider(thickness = 1.dp, color = colors.border)

        // Log Feed Card
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(16.dp)
        ) {
            Surface(
                color = colors.surface,
                shape = MaterialTheme.shapes.medium,
                border = androidx.compose.foundation.BorderStroke(1.dp, colors.border),
                modifier = Modifier.fillMaxSize()
            ) {
                if (filteredLogs.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "No log records found for category '$selectedFilter'",
                            color = colors.textSecondary,
                            fontSize = 13.sp
                        )
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize()
                    ) {
                        items(filteredLogs, key = { it.id }) { log ->
                            val (badgeBg, badgeFg) = when (log.level) {
                                "ERROR" -> colors.errorBg to colors.errorText
                                "WARN" -> colors.warningBg to colors.warningText
                                "SYNC" -> colors.secondarySoft to colors.secondaryAccent
                                else -> colors.surfaceContainer to colors.accent
                            }

                            Column(modifier = Modifier.fillMaxWidth()) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 12.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.Top,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = log.timestamp,
                                        fontFamily = FontFamily.Monospace,
                                        color = colors.textSecondary,
                                        fontSize = 10.5.sp,
                                        modifier = Modifier.width(68.dp)
                                    )

                                    Surface(
                                        color = badgeBg,
                                        shape = RoundedCornerShape(6.dp)
                                    ) {
                                        Text(
                                            text = log.level,
                                            color = badgeFg,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 9.5.sp,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }

                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = log.tag,
                                            color = colors.textPrimary,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 12.5.sp
                                        )
                                        Text(
                                            text = log.message,
                                            color = colors.textSecondary,
                                            fontSize = 12.sp,
                                            lineHeight = 16.sp
                                        )
                                    }
                                }
                                HorizontalDivider(thickness = 1.dp, color = colors.border.copy(alpha = 0.6f))
                            }
                        }
                    }
                }
            }
        }
    }
}
