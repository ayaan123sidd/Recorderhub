package com.academically.recordhub.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.academically.recordhub.data.local.CallEventEntity
import com.academically.recordhub.ui.components.RecordHubCard
import com.academically.recordhub.ui.components.RecordHubIconButton
import com.academically.recordhub.ui.theme.RecordHubThemeTokens
import java.text.SimpleDateFormat
import java.util.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AnalyticsScreen(
    callEvents: List<CallEventEntity>
) {
    val colors = RecordHubThemeTokens.colors
    var selectedRange by remember { mutableStateOf("Today") }
    var showBottomSheet by remember { mutableStateOf(false) }
    var selectedSimFilter by remember { mutableStateOf("ALL") }

    val (startTimestamp, endTimestamp, formattedRangeString) = remember(selectedRange) {
        val cal = Calendar.getInstance()
        val now = System.currentTimeMillis()
        val sdf = SimpleDateFormat("dd-MMM hh:mm a", Locale.getDefault())

        when (selectedRange) {
            "Today" -> {
                cal.set(Calendar.HOUR_OF_DAY, 0)
                cal.set(Calendar.MINUTE, 0)
                cal.set(Calendar.SECOND, 0)
                val start = cal.timeInMillis
                cal.set(Calendar.HOUR_OF_DAY, 23)
                cal.set(Calendar.MINUTE, 59)
                cal.set(Calendar.SECOND, 59)
                val end = cal.timeInMillis
                Triple(start, end, "${sdf.format(Date(start))} - ${sdf.format(Date(end))}")
            }
            "Yesterday" -> {
                cal.add(Calendar.DAY_OF_YEAR, -1)
                cal.set(Calendar.HOUR_OF_DAY, 0)
                cal.set(Calendar.MINUTE, 0)
                val start = cal.timeInMillis
                cal.set(Calendar.HOUR_OF_DAY, 23)
                cal.set(Calendar.MINUTE, 59)
                val end = cal.timeInMillis
                Triple(start, end, "${sdf.format(Date(start))} - ${sdf.format(Date(end))}")
            }
            "Week" -> {
                cal.add(Calendar.DAY_OF_YEAR, -7)
                val start = cal.timeInMillis
                Triple(start, now, "${sdf.format(Date(start))} - ${sdf.format(Date(now))}")
            }
            "Month" -> {
                cal.add(Calendar.DAY_OF_YEAR, -30)
                val start = cal.timeInMillis
                Triple(start, now, "${sdf.format(Date(start))} - ${sdf.format(Date(now))}")
            }
            "Year" -> {
                cal.add(Calendar.YEAR, -1)
                val start = cal.timeInMillis
                Triple(start, now, "${sdf.format(Date(start))} - ${sdf.format(Date(now))}")
            }
            else -> {
                Triple(0L, Long.MAX_VALUE, "All Recorded Call History")
            }
        }
    }

    val rangeCalls = remember(callEvents, startTimestamp, endTimestamp, selectedSimFilter) {
        callEvents.filter { call ->
            val inTime = call.startTime in startTimestamp..endTimestamp
            val inSim = when (selectedSimFilter) {
                "SIM1" -> !call.isWhatsAppCall() && call.simSlot == 0
                "SIM2" -> !call.isWhatsAppCall() && call.simSlot == 1
                else -> true
            }
            inTime && inSim
        }
    }

    val totalCalls = rangeCalls.size
    val whatsAppCalls = rangeCalls.count { it.isWhatsAppCall() }
    val sim1Count = rangeCalls.count { !it.isWhatsAppCall() && it.simSlot == 0 }
    val sim2Count = rangeCalls.count { !it.isWhatsAppCall() && it.simSlot == 1 }
    val incomingCalls = rangeCalls.count { it.direction.equals("INCOMING", ignoreCase = true) }
    val outgoingCalls = rangeCalls.count { it.direction.equals("OUTGOING", ignoreCase = true) }
    val missedCalls = rangeCalls.count { it.status.equals("MISSED", ignoreCase = true) || it.status.equals("REJECTED", ignoreCase = true) }
    val totalDurationSecs = rangeCalls.sumOf { it.durationSeconds.toLong() }
    val avgDurationSecs = if (totalCalls > 0) totalDurationSecs / totalCalls else 0L

    val durationFormatted = remember(totalDurationSecs) {
        val mins = totalDurationSecs / 60
        val secs = totalDurationSecs % 60
        if (mins > 0) "${mins}m ${secs}s" else "${secs}s"
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
    ) {
        com.academically.recordhub.ui.components.RecordHubTopBar(
            title = "Analytics",
            subtitle = "Counselor call volume & response metrics"
        )

        // 1. Channel & Date Filter Bar (Stitch)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(colors.background)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    onClick = { selectedSimFilter = "ALL" },
                    shape = RoundedCornerShape(999.dp),
                    color = if (selectedSimFilter == "ALL") colors.surfaceContainer else colors.surface,
                    border = if (selectedSimFilter == "ALL") null else BorderStroke(1.dp, colors.border.copy(alpha = 0.6f))
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Layers,
                            contentDescription = null,
                            tint = if (selectedSimFilter == "ALL") colors.accent else colors.textSecondary,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = "All Channels",
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (selectedSimFilter == "ALL") colors.accent else colors.textSecondary
                        )
                    }
                }

                Surface(
                    onClick = { selectedSimFilter = if (selectedSimFilter == "SIM2") "ALL" else "SIM2" },
                    shape = RoundedCornerShape(999.dp),
                    color = if (selectedSimFilter == "SIM2") colors.surfaceContainer else colors.surface,
                    border = if (selectedSimFilter == "SIM2") null else BorderStroke(1.dp, colors.border.copy(alpha = 0.6f))
                ) {
                    Text(
                        text = "SIM 2",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (selectedSimFilter == "SIM2") colors.accent else colors.textSecondary,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                    )
                }

                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = colors.successBg
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Chat,
                            contentDescription = null,
                            tint = colors.successText,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = "WhatsApp",
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.successText
                        )
                    }
                }
            }

            // 2. Date Range Header Sub-bar
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.border.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.weight(1f).padding(end = 8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.CalendarToday,
                            contentDescription = null,
                            tint = colors.accent,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = formattedRangeString,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = colors.textSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = colors.surfaceMuted,
                        modifier = Modifier.clickable { showBottomSheet = true }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = selectedRange,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 11.5.sp,
                                color = colors.textPrimary,
                                maxLines = 1
                            )
                            Icon(
                                imageVector = Icons.Default.KeyboardArrowDown,
                                contentDescription = "Select Range",
                                tint = colors.textPrimary,
                                modifier = Modifier.size(15.dp)
                            )
                        }
                    }
                }
            }
        }

            // 3. Analytics Content
            if (rangeCalls.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(16.dp),
                    contentAlignment = Alignment.Center
                ) {
                    RecordHubCard(tonal = true) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Schedule,
                                contentDescription = null,
                                tint = colors.textSecondary,
                                modifier = Modifier.size(22.dp)
                            )
                            Column {
                                Text(
                                    text = "Last interaction",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = colors.textPrimary
                                )
                                Text(
                                    text = "No calls recorded in this date range.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = colors.textSecondary
                                )
                            }
                        }
                    }
                }
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .verticalScroll(rememberScrollState())
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        AnalyticsCard(title = "Total Calls", value = "$totalCalls", color = colors.accent, modifier = Modifier.weight(1f))
                        AnalyticsCard(title = "Inbound", value = "$incomingCalls", color = colors.secondaryAccent, modifier = Modifier.weight(1f))
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        AnalyticsCard(title = "Outbound", value = "$outgoingCalls", color = colors.textPrimary, modifier = Modifier.weight(1f))
                        AnalyticsCard(title = "Missed", value = "$missedCalls", color = colors.errorText, modifier = Modifier.weight(1f))
                    }

                    AnalyticsCard(
                        title = "WhatsApp Calls",
                        value = "$whatsAppCalls",
                        color = colors.secondaryAccent,
                        modifier = Modifier.fillMaxWidth()
                    )

                    RecordHubCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceAround,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Total Talk Time", fontSize = 12.sp, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(durationFormatted, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            HorizontalDivider(
                                modifier = Modifier
                                    .height(36.dp)
                                    .width(1.dp),
                                color = colors.border
                            )
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Avg Call Duration", fontSize = 12.sp, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Spacer(modifier = Modifier.height(4.dp))
                                Text("${avgDurationSecs}s", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = colors.accent, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }

                    RecordHubCard {
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Text("Call Channels", fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = colors.textPrimary)

                            ChannelProgressRow(label = "SIM Slot 1", count = sim1Count, total = totalCalls, color = colors.accent)
                            ChannelProgressRow(label = "SIM Slot 2", count = sim2Count, total = totalCalls, color = colors.textSecondary)
                            ChannelProgressRow(label = "WhatsApp", count = whatsAppCalls, total = totalCalls, color = colors.secondaryAccent)
                        }
                    }
                }
            }
        }

    // 4. Date Filter Bottom Sheet
    if (showBottomSheet) {
        ModalBottomSheet(
            onDismissRequest = { showBottomSheet = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = colors.surface,
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                val options = listOf("Today", "Yesterday", "Week", "Month", "Year", "Custom", "All Time")

                options.forEach { option ->
                    val isSelected = selectedRange == option
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                selectedRange = option
                                showBottomSheet = false
                            }
                            .padding(vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (isSelected) {
                            Icon(
                                imageVector = Icons.Default.Check,
                                contentDescription = "Selected",
                                tint = colors.accent,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(12.dp))
                        } else {
                            Spacer(modifier = Modifier.width(32.dp))
                        }

                        Text(
                            text = option,
                            fontSize = 16.sp,
                            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                            color = colors.textPrimary
                        )
                    }
                }

                Spacer(modifier = Modifier.height(20.dp))
            }
        }
    }
}

private fun CallEventEntity.isWhatsAppCall(): Boolean =
    disposition.contains("WhatsApp", ignoreCase = true) ||
        idempotencyKey.startsWith("WA_", ignoreCase = true) ||
        idempotencyKey.startsWith("WA_LOG-", ignoreCase = true)

@Composable
private fun AnalyticsCard(title: String, value: String, color: Color, modifier: Modifier = Modifier) {
    val colors = RecordHubThemeTokens.colors
    RecordHubCard(modifier = modifier) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = title,
                fontSize = 12.sp,
                color = colors.textSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = value,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = color,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun ChannelProgressRow(label: String, count: Int, total: Int, color: Color) {
    val colors = RecordHubThemeTokens.colors
    val fraction = if (total > 0) count.toFloat() / total.toFloat() else 0f
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(label, fontSize = 12.5.sp, color = colors.textPrimary, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("$count (${(fraction * 100).toInt()}%)", fontSize = 12.sp, color = colors.textSecondary, maxLines = 1)
        }
        LinearProgressIndicator(
            progress = { fraction },
            modifier = Modifier
                .fillMaxWidth()
                .height(6.dp)
                .clip(RoundedCornerShape(3.dp)),
            color = color,
            trackColor = colors.surfaceMuted
        )
    }
}
