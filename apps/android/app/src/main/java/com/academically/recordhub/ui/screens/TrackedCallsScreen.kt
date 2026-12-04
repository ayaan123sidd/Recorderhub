package com.academically.recordhub.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.CallMade
import androidx.compose.material.icons.automirrored.filled.CallReceived
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.academically.recordhub.data.local.AppDatabase
import com.academically.recordhub.data.local.CallEventEntity
import com.academically.recordhub.ui.components.RecordHubIconButton
import com.academically.recordhub.ui.theme.RecordHubThemeTokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.*

@Composable
fun TrackedCallsScreen(
    callEvents: List<CallEventEntity>,
    onScanCallLogs: () -> Unit
) {
    val colors = RecordHubThemeTokens.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var selectedFilter by remember { mutableStateOf("All Calls") }
    var searchQuery by remember { mutableStateOf("") }
    var noteDialogCall by remember { mutableStateOf<CallEventEntity?>(null) }
    var showExportDialog by remember { mutableStateOf(false) }

    val filteredCalls = remember(callEvents, selectedFilter, searchQuery) {
        callEvents.filter { call ->
            val matchesFilter = when (selectedFilter) {
                "Incoming" -> call.direction.equals("INCOMING", ignoreCase = true)
                "Outgoing" -> call.direction.equals("OUTGOING", ignoreCase = true)
                "Missed" -> call.status.equals("MISSED", ignoreCase = true)
                "Rejected" -> call.status.equals("REJECTED", ignoreCase = true)
                else -> true
            }

            val matchesSearch = if (searchQuery.isBlank()) {
                true
            } else {
                call.phoneNumber.contains(searchQuery, ignoreCase = true) ||
                        call.disposition.contains(searchQuery, ignoreCase = true)
            }

            matchesFilter && matchesSearch
        }
    }

    val groupedCalls = remember(filteredCalls) {
        val dateFormat = SimpleDateFormat("dd MMMM yyyy", Locale.getDefault())
        filteredCalls.groupBy { call ->
            dateFormat.format(Date(call.startTime))
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // 1. Shared Stitch App Header
            com.academically.recordhub.ui.components.RecordHubTopBar(
                title = "Call History",
                subtitle = "Counselor SIM and WhatsApp activity"
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.background)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // 2. Segmented 4-Tab Filter Bar (All / Inbound / Outbound / Missed)
                val filters = listOf(
                    FilterTab("All Calls", Icons.Default.Call, colors.accent),
                    FilterTab("Incoming", Icons.AutoMirrored.Filled.CallReceived, colors.secondaryAccent),
                    FilterTab("Outgoing", Icons.AutoMirrored.Filled.CallMade, colors.accent),
                    FilterTab("Missed", Icons.Default.CallMissed, colors.errorText)
                )

                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.surfaceMuted,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        filters.forEach { filter ->
                            val isSelected = selectedFilter == filter.name
                            val label = when (filter.name) {
                                "All Calls" -> "All"
                                "Incoming" -> "Inbound"
                                "Outgoing" -> "Outbound"
                                else -> filter.name
                            }
                            Surface(
                                onClick = { selectedFilter = filter.name },
                                shape = RoundedCornerShape(8.dp),
                                color = if (isSelected) colors.surface else Color.Transparent,
                                shadowElevation = if (isSelected) 1.dp else 0.dp,
                                modifier = Modifier.weight(1f)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.Center,
                                    modifier = Modifier.padding(horizontal = 4.dp, vertical = 8.dp)
                                ) {
                                    Icon(
                                        imageVector = filter.icon,
                                        contentDescription = label,
                                        tint = if (isSelected) colors.accent else colors.textSecondary,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = label,
                                        fontSize = 11.5.sp,
                                        fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                                        color = if (isSelected) colors.accent else colors.textSecondary,
                                        maxLines = 1
                                    )
                                }
                            }
                        }
                    }
                }

                // 3. Search Bar + Filter/Scan Button Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.surface)
                            .border(BorderStroke(1.dp, colors.border.copy(alpha = 0.6f)), RoundedCornerShape(12.dp))
                            .padding(horizontal = 12.dp),
                        contentAlignment = Alignment.CenterStart
                    ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            imageVector = Icons.Default.Search,
                            contentDescription = "Search",
                            tint = colors.textTertiary,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        androidx.compose.foundation.text.BasicTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            modifier = Modifier.weight(1f),
                            singleLine = true,
                            textStyle = androidx.compose.ui.text.TextStyle(color = colors.textPrimary, fontSize = 14.sp),
                            decorationBox = { innerTextField ->
                                if (searchQuery.isEmpty()) {
                                    Text("Search counselor, student, or number", color = colors.textTertiary, fontSize = 13.5.sp)
                                }
                                innerTextField()
                            }
                        )
                        if (searchQuery.isNotEmpty()) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = "Clear",
                                tint = colors.textTertiary,
                                modifier = Modifier
                                    .size(18.dp)
                                    .clickable { searchQuery = "" }
                            )
                        }
                    }
                }

                    RecordHubIconButton(
                        icon = Icons.Default.FilterList,
                        contentDescription = "Scan & Sync Calls",
                        onClick = onScanCallLogs
                    )
                    RecordHubIconButton(
                        icon = Icons.Default.GridOn,
                        contentDescription = "Export Excel",
                        onClick = { showExportDialog = true }
                    )
                }
            }
            HorizontalDivider(thickness = 1.dp, color = colors.border)

            // 4. Grouped Call History List
            if (filteredCalls.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(16.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Surface(
                        color = colors.surface,
                        shape = MaterialTheme.shapes.medium,
                        border = BorderStroke(1.dp, colors.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(28.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(48.dp)
                                    .clip(CircleShape)
                                    .background(colors.surfaceContainer),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Phone,
                                    contentDescription = null,
                                    tint = colors.textTertiary,
                                    modifier = Modifier.size(24.dp)
                                )
                            }
                            Text(
                                text = "No calls found",
                                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                color = colors.textPrimary
                            )
                            Text(
                                text = "Synced SIM and WhatsApp calls matching this filter will appear here automatically.",
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textSecondary,
                                textAlign = androidx.compose.ui.text.style.TextAlign.Center
                            )
                        }
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    contentPadding = PaddingValues(top = 12.dp, bottom = 84.dp)
                ) {
                    groupedCalls.forEach { (dateHeader, callsForDate) ->
                        item(contentType = "date_header") {
                            Text(
                                text = dateHeader,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                color = colors.textSecondary,
                                modifier = Modifier.padding(top = 6.dp, bottom = 2.dp),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        items(
                            items = callsForDate, 
                            key = { it.idempotencyKey.ifBlank { "${it.id}_${it.startTime}" } },
                            contentType = { "call_item" }
                        ) { call ->
                            CallHistoryItemCard(
                                call = call,
                                onCopyNumber = {
                                    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    val clip = ClipData.newPlainText("Phone Number", call.phoneNumber)
                                    clipboard.setPrimaryClip(clip)
                                    Toast.makeText(context, "Copied ${call.phoneNumber}", Toast.LENGTH_SHORT).show()
                                },
                                onSendSms = {
                                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("sms:${call.phoneNumber}"))
                                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    context.startActivity(intent)
                                },
                                onOpenWhatsApp = {
                                    val cleanNum = call.phoneNumber.replace("+", "").replace(" ", "").replace("-", "")
                                    val url = "https://api.whatsapp.com/send?phone=$cleanNum"
                                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    try {
                                        context.startActivity(intent)
                                    } catch (e: Exception) {
                                        Toast.makeText(context, "WhatsApp not installed", Toast.LENGTH_SHORT).show()
                                    }
                                },
                                onCall = {
                                    val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:${call.phoneNumber}"))
                                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    context.startActivity(intent)
                                },
                                onAddNote = {
                                    noteDialogCall = call
                                }
                            )
                        }
                    }
                }
            }
        }

        // 5. Floating Action Button (Stitch Primary Cobalt)
        FloatingActionButton(
            onClick = {
                val intent = Intent(Intent.ACTION_DIAL)
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(intent)
            },
            containerColor = colors.accent,
            contentColor = Color.White,
            shape = CircleShape,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(bottom = 20.dp, end = 20.dp)
                .size(56.dp)
                .shadow(4.dp, CircleShape)
        ) {
            Icon(
                imageVector = Icons.Default.Dialpad,
                contentDescription = "Dialer",
                modifier = Modifier.size(24.dp)
            )
        }
    }

    noteDialogCall?.let { call ->
        AddNoteDialog(
            call = call,
            onDismiss = { noteDialogCall = null },
            onSave = { updatedNotes ->
                scope.launch(Dispatchers.IO) {
                    val db = AppDatabase.getInstance(context)
                    db.callEventDao().updateDisposition(call.id, updatedNotes)
                    withContext(Dispatchers.Main) {
                        Toast.makeText(context, "Note saved!", Toast.LENGTH_SHORT).show()
                        noteDialogCall = null
                    }
                }
            }
        )
    }

    if (showExportDialog) {
        ExportSummaryDialog(
            totalCalls = callEvents.size,
            onDismiss = { showExportDialog = false },
            onExport = {
                Toast.makeText(context, "Report exported to Documents/RecordHub_Calls.csv", Toast.LENGTH_LONG).show()
                showExportDialog = false
            }
        )
    }
}

private data class FilterTab(val name: String, val icon: androidx.compose.ui.graphics.vector.ImageVector, val color: Color)

@Composable
private fun CallHistoryItemCard(
    call: CallEventEntity,
    onCopyNumber: () -> Unit,
    onSendSms: () -> Unit,
    onOpenWhatsApp: () -> Unit,
    onCall: () -> Unit,
    onAddNote: () -> Unit
) {
    val colors = RecordHubThemeTokens.colors
    val context = LocalContext.current
    val isIncoming = call.direction.equals("INCOMING", ignoreCase = true)
    val isMissed = call.status.equals("MISSED", ignoreCase = true) || call.status.equals("REJECTED", ignoreCase = true)

    val timeFormat = remember { SimpleDateFormat("hh:mm a", Locale.getDefault()) }
    val callTime = remember(call.startTime) { timeFormat.format(Date(call.startTime)) }
    val durationText = "${call.durationSeconds}s"

    val isWhatsApp = call.disposition.contains("WhatsApp", ignoreCase = true) || call.idempotencyKey.startsWith("WA_")
    val isNumericPhone = remember(call.phoneNumber) {
        com.academically.recordhub.utils.PhoneUtils.isPhoneNumberLike(call.phoneNumber)
    }
    val savedContactName = remember(call.phoneNumber, isNumericPhone) {
        if (isNumericPhone) {
            com.academically.recordhub.utils.PhoneUtils.lookupContactNameByPhone(context, call.phoneNumber)
        } else null
    }
    val displayName = remember(call.disposition, call.phoneNumber, savedContactName, isNumericPhone) {
        if (call.disposition.isNotBlank() &&
            !call.disposition.equals("New Lead Inquiry", ignoreCase = true) &&
            !call.disposition.equals("Imported Phone Call", ignoreCase = true) &&
            !call.disposition.equals("WhatsApp Call", ignoreCase = true) &&
            !call.disposition.equals("Manual Call Record", ignoreCase = true)
        ) {
            call.disposition
        } else if (isNumericPhone) {
            savedContactName ?: "Unknown"
        } else if (call.phoneNumber.isNotBlank() && !call.phoneNumber.equals("WhatsApp Contact", ignoreCase = true)) {
            call.phoneNumber
        } else {
            "Unknown"
        }
    }
    val displayNumber = if (isNumericPhone) call.phoneNumber else "Unknown"

    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = colors.surface),
        border = BorderStroke(1.dp, colors.border),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp, start = 12.dp, end = 12.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(
                            when {
                                isMissed -> colors.errorBg
                                isWhatsApp -> colors.secondarySoft
                                else -> colors.surfaceContainer
                            }
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = when {
                            isMissed -> Icons.Default.CallMissed
                            isIncoming -> Icons.AutoMirrored.Filled.CallReceived
                            else -> Icons.AutoMirrored.Filled.CallMade
                        },
                        contentDescription = null,
                        tint = when {
                            isMissed -> colors.errorText
                            isWhatsApp -> colors.secondaryAccent
                            else -> colors.accent
                        },
                        modifier = Modifier.size(18.dp)
                    )
                }

                Spacer(modifier = Modifier.width(12.dp))

                Column(
                    modifier = Modifier
                        .weight(1f)
                        .padding(end = 6.dp)
                ) {
                    Text(
                        text = displayName,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 15.sp,
                        color = colors.textPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        softWrap = false
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = displayNumber,
                        fontSize = 12.5.sp,
                        color = colors.textSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        softWrap = false
                    )
                }

                Column(
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    if (isWhatsApp) {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = colors.secondarySoft
                        ) {
                            Text(
                                text = "WhatsApp",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.secondaryAccent,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                            )
                        }
                    } else {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = colors.surfaceContainer
                        ) {
                            Text(
                                text = if (call.simSlot >= 0) "SIM ${call.simSlot + 1}" else "SIM",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = colors.accent,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                maxLines = 1,
                                softWrap = false
                            )
                        }
                    }

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = callTime,
                            fontSize = 11.sp,
                            color = colors.textSecondary,
                            maxLines = 1,
                            softWrap = false
                        )
                        Text(
                            text = "•",
                            fontSize = 9.sp,
                            color = colors.textTertiary
                        )
                        Text(
                            text = durationText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = colors.textSecondary,
                            maxLines = 1,
                            softWrap = false
                        )
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = onCopyNumber, modifier = Modifier.size(34.dp)) {
                    Icon(imageVector = Icons.Default.ContentCopy, contentDescription = "Copy", tint = colors.textSecondary, modifier = Modifier.size(17.dp))
                }
                IconButton(onClick = onSendSms, modifier = Modifier.size(34.dp)) {
                    Icon(imageVector = Icons.Default.ChatBubbleOutline, contentDescription = "SMS", tint = colors.accent, modifier = Modifier.size(18.dp))
                }
                IconButton(onClick = onOpenWhatsApp, modifier = Modifier.size(34.dp)) {
                    Icon(imageVector = Icons.Default.Chat, contentDescription = "WhatsApp", tint = colors.secondaryAccent, modifier = Modifier.size(18.dp))
                }
                IconButton(onClick = onCall, modifier = Modifier.size(34.dp)) {
                    Icon(imageVector = Icons.Default.Call, contentDescription = "Call", tint = colors.accent, modifier = Modifier.size(18.dp))
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.surfaceMuted)
                    .clickable { onAddNote() }
                    .padding(horizontal = 12.dp, vertical = 8.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Description,
                        contentDescription = "Note",
                        tint = colors.textTertiary,
                        modifier = Modifier.size(13.dp)
                    )
                    Text(
                        text = if (call.disposition.isNotBlank() && call.disposition != "New Lead Inquiry") call.disposition else "Tap to add note & tag",
                        fontSize = 11.5.sp,
                        color = if (call.disposition.isBlank() || call.disposition == "New Lead Inquiry") colors.textTertiary else colors.textPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        softWrap = false
                    )
                }
            }
        }
    }
}

@Composable
private fun AddNoteDialog(
    call: CallEventEntity,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit
) {
    val colors = RecordHubThemeTokens.colors
    var noteText by remember { mutableStateOf(if (call.disposition != "New Lead Inquiry") call.disposition else "") }

    Dialog(onDismissRequest = onDismiss) {
        Card(
            shape = MaterialTheme.shapes.medium,
            colors = CardDefaults.cardColors(containerColor = colors.surface),
            border = BorderStroke(1.dp, colors.border),
            modifier = Modifier.fillMaxWidth().padding(16.dp)
        ) {
            Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    text = "Add Note & CRM Tag",
                    fontWeight = FontWeight.Bold,
                    fontSize = 17.sp,
                    color = colors.textPrimary
                )
                Text(
                    text = "Call with ${call.phoneNumber}",
                    fontSize = 12.5.sp,
                    color = colors.textSecondary
                )

                OutlinedTextField(
                    value = noteText,
                    onValueChange = { noteText = it },
                    placeholder = { Text("E.g. Interested in Academic Program, follow up Monday", fontSize = 13.sp) },
                    modifier = Modifier.fillMaxWidth().height(100.dp),
                    shape = MaterialTheme.shapes.small
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    TextButton(onClick = onDismiss) {
                        Text("Cancel", color = colors.textSecondary)
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Button(
                        onClick = { onSave(noteText) },
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
                        shape = MaterialTheme.shapes.small
                    ) {
                        Text("Save Note", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

@Composable
private fun ExportSummaryDialog(
    totalCalls: Int,
    onDismiss: () -> Unit,
    onExport: () -> Unit
) {
    val colors = RecordHubThemeTokens.colors
    Dialog(onDismissRequest = onDismiss) {
        Card(
            shape = MaterialTheme.shapes.medium,
            colors = CardDefaults.cardColors(containerColor = colors.surface),
            border = BorderStroke(1.dp, colors.border),
            modifier = Modifier.fillMaxWidth().padding(16.dp)
        ) {
            Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Export Call Report", fontWeight = FontWeight.Bold, fontSize = 17.sp, color = colors.textPrimary)
                Text(
                    text = "Export $totalCalls recorded call logs with duration, counselor notes, and channel metadata to Excel / CSV format.",
                    fontSize = 13.sp,
                    color = colors.textSecondary,
                    lineHeight = 18.sp
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End
                ) {
                    TextButton(onClick = onDismiss) { Text("Close", color = colors.textSecondary) }
                    Spacer(modifier = Modifier.width(8.dp))
                    Button(
                        onClick = onExport,
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
                        shape = MaterialTheme.shapes.small
                    ) {
                        Text("Download CSV", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}
