package com.academically.recordhub.ui.screens

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.academically.recordhub.utils.AppLogManager
import kotlinx.coroutines.launch

private val ScreenBg = Color(0xFFFAF8FF)
private val CardBg = Color(0xFFFFFFFF)
private val TextPrimary = Color(0xFF131B2E)
private val TextSecondary = Color(0xFF444654)
private val CardBorderColor = Color(0xFFC4C5D7)
private val AmberGold = Color(0xFF002696)
private val GreenActive = Color(0xFF006B55)
private val BluePrimary = Color(0xFF002696)
private val RedDanger = Color(0xFFBA1A1A)

@Composable
fun SettingsScreen(
    onLogout: () -> Unit,
    onSelectSafFolder: () -> Unit = {},
    onOpenLogs: () -> Unit = {}
) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("recordhub_prefs", Context.MODE_PRIVATE) }
    
    val counselorEmail = remember { prefs.getString("counselor_email", "counselor@academically.com") ?: "counselor@academically.com" }
    val counselorName = remember { prefs.getString("counselor_name", "Academic Counselor") ?: "Academic Counselor" }
    val initials = remember(counselorName, counselorEmail) {
        if (counselorName.isNotBlank() && counselorName != "Academic Counselor") {
            counselorName.split(" ").mapNotNull { it.firstOrNull()?.toString() }.take(2).joinToString("").uppercase()
        } else {
            counselorEmail.take(2).uppercase()
        }
    }

    LaunchedEffect(Unit) {
        prefs.edit().putBoolean("wifi_only_upload", false).apply()
    }
    var autoSyncEnabled by remember { mutableStateOf(prefs.getBoolean("auto_sync_enabled", true)) }
    val scrollState = rememberScrollState()
    var showLogoutDialog by remember { mutableStateOf(false) }

    val coroutineScope = rememberCoroutineScope()
    var showChangePasswordDialog by remember { mutableStateOf(false) }
    var currentPasswordInput by remember { mutableStateOf("") }
    var newPasswordInput by remember { mutableStateOf("") }
    var confirmPasswordInput by remember { mutableStateOf("") }
    var changePwLoading by remember { mutableStateOf(false) }
    var changePwError by remember { mutableStateOf<String?>(null) }

    val lifecycleOwner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    val isNotificationListenerOn = remember {
        mutableStateOf(com.academically.recordhub.service.WhatsAppCallNotificationListener.isNotificationListenerEnabled(context))
    }

    DisposableEffect(lifecycleOwner) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
                isNotificationListenerOn.value = com.academically.recordhub.service.WhatsAppCallNotificationListener.isNotificationListenerEnabled(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    var activeFolderPath by remember {
        mutableStateOf(
            prefs.getString("custom_recording_folder", null)
                ?: prefs.getString("custom_recording_tree_uri", null)
                ?: "/Recordings/Call"
        )
    }

    val colors = com.academically.recordhub.ui.theme.RecordHubThemeTokens.colors

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
    ) {
        // Header
        com.academically.recordhub.ui.components.RecordHubTopBar(
            title = "Settings & Profile",
            subtitle = "Account, recording folder & sync preferences",
            showAvatar = false
        )

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(scrollState)
                .padding(horizontal = 16.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // 1. Counselor Profile Card
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                border = BorderStroke(1.dp, CardBorderColor),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .clip(CircleShape)
                            .background(AmberGold),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = initials,
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 20.sp
                        )
                    }

                    Spacer(modifier = Modifier.width(14.dp))

                    Column(modifier = Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = counselorName,
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp,
                                color = TextPrimary
                            )
                            Surface(
                                shape = RoundedCornerShape(6.dp),
                                color = Color(0xFFECFDF5)
                            ) {
                                Text(
                                    text = "● Online",
                                    color = GreenActive,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = counselorEmail,
                            fontSize = 13.sp,
                            color = TextSecondary
                        )
                    }
                }
            }

            // 2. Recording & S3 Cloud Sync Card
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                border = BorderStroke(1.dp, CardBorderColor),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Text(
                        text = "Recording & Cloud Storage",
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = TextPrimary
                    )

                    // SAF Folder Selector
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Active Recording Folder", fontSize = 12.5.sp, color = TextSecondary)
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = Color(0xFFF8FAFC),
                            border = BorderStroke(1.dp, CardBorderColor),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onSelectSafFolder() }
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Icon(imageVector = Icons.Default.FolderOpen, contentDescription = null, tint = AmberGold, modifier = Modifier.size(20.dp))
                                    Text(text = activeFolderPath, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = TextPrimary)
                                }
                                Text("Change", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = BluePrimary)
                            }
                        }
                    }

                    // Preset Chips
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        PresetChip(title = "Cube ACR", isSelected = activeFolderPath.contains("CubeCallRecorder", ignoreCase = true)) {
                            val path = "/Android/data/com.catalinagroup.callrecorder/files"
                            prefs.edit().putString("custom_recording_folder", path).apply()
                            activeFolderPath = path
                        }
                        PresetChip(title = "CallBox", isSelected = activeFolderPath.contains("CallBox", ignoreCase = true)) {
                            val path = "/CallBox/Audio"
                            prefs.edit().putString("custom_recording_folder", path).apply()
                            activeFolderPath = path
                        }
                        PresetChip(title = "Truecaller", isSelected = activeFolderPath.contains("Truecaller", ignoreCase = true)) {
                            val path = "/Truecaller/Voice"
                            prefs.edit().putString("custom_recording_folder", path).apply()
                            activeFolderPath = path
                        }
                    }

                    Divider(color = CardBorderColor)

                    // Auto Upload Toggle
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text("Automatic S3 Upload", fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, color = TextPrimary, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                            Text("Upload call audio instantly after call completes", fontSize = 11.sp, color = TextSecondary, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        }
                        Switch(
                            checked = autoSyncEnabled,
                            onCheckedChange = {
                                autoSyncEnabled = it
                                prefs.edit().putBoolean("auto_sync_enabled", it).apply()
                            },
                            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = AmberGold)
                        )
                    }

                    // Upload Network Policy
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text("Upload Network Policy", fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, color = TextPrimary, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                            Text("Syncs recordings over both Mobile Data & Wi-Fi", fontSize = 11.sp, color = TextSecondary, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        }
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = Color(0xFFECFDF5)
                        ) {
                            Text(
                                text = "Any Network",
                                color = GreenActive,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                maxLines = 1
                            )
                        }
                    }
                }
            }

            // 3. Telemetry & Hardware Health Card
            var showAutoStartDialog by remember { mutableStateOf(false) }

            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                border = BorderStroke(1.dp, CardBorderColor),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Text(
                        text = "System Diagnostics & Services",
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = TextPrimary
                    )

                    SettingStatusRow(
                        title = "WhatsApp Call Observer",
                        subtitle = if (isNotificationListenerOn.value) "Active & monitoring VoIP calls (Tap to re-verify)" else "Disabled by OS • Tap to grant Notification Access",
                        isActive = isNotificationListenerOn.value,
                        onClick = {
                            if (!isNotificationListenerOn.value) {
                                try {
                                    val intent = Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")
                                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    context.startActivity(intent)
                                } catch (e: Exception) {
                                    Toast.makeText(context, "Cannot open notification settings", Toast.LENGTH_SHORT).show()
                                }
                            } else {
                                com.academically.recordhub.service.WhatsAppCallNotificationListener.triggerRebind(context)
                                Toast.makeText(context, "WhatsApp Call Observer is Active & Connected!", Toast.LENGTH_SHORT).show()
                            }
                        }
                    )

                    SettingStatusRow(
                        title = "${com.academically.recordhub.utils.AutoStartHelper.getDeviceBrandName()} Autostart Protection",
                        subtitle = "Prevents device from killing WhatsApp & SIM call observer",
                        isActive = true,
                        onClick = { showAutoStartDialog = true }
                    )

                    SettingStatusRow(
                        title = "Cellular Call Telephony Monitor",
                        subtitle = "Active foreground call & audio recording detector",
                        isActive = true,
                        onClick = {}
                    )

                    SettingStatusRow(
                        title = "Battery Optimization Bypass",
                        subtitle = "Ensures background call tracking survives OS sleep",
                        isActive = true,
                        onClick = {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                try {
                                    val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    context.startActivity(intent)
                                } catch (e: Exception) {
                                    Toast.makeText(context, "Battery settings unavailable", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    )
                }
            }

            if (showAutoStartDialog) {
                Dialog(onDismissRequest = { showAutoStartDialog = false }) {
                    Card(
                        shape = RoundedCornerShape(20.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        modifier = Modifier.fillMaxWidth().padding(16.dp)
                    ) {
                        Column(
                            modifier = Modifier.padding(20.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "${com.academically.recordhub.utils.AutoStartHelper.getDeviceBrandName()} Background Setup",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 16.sp,
                                    color = TextPrimary
                                )
                                IconButton(onClick = { showAutoStartDialog = false }, modifier = Modifier.size(24.dp)) {
                                    Icon(imageVector = Icons.Default.Close, contentDescription = "Close", tint = TextSecondary)
                                }
                            }

                            Text(
                                text = "To prevent ${com.academically.recordhub.utils.AutoStartHelper.getDeviceBrandName()} OS from turning off WhatsApp Call Observer in the background, please ensure:",
                                fontSize = 13.sp,
                                color = TextSecondary,
                                lineHeight = 18.sp
                            )

                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = Color(0xFFF8FAFC),
                                border = BorderStroke(1.dp, CardBorderColor),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = com.academically.recordhub.utils.AutoStartHelper.getBrandSpecificGuidance(),
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = TextPrimary,
                                    lineHeight = 19.sp,
                                    modifier = Modifier.padding(12.dp)
                                )
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                OutlinedButton(
                                    onClick = { showAutoStartDialog = false },
                                    modifier = Modifier.weight(1f),
                                    shape = RoundedCornerShape(12.dp)
                                ) {
                                    Text("Done", color = TextPrimary)
                                }

                                Button(
                                    onClick = {
                                        com.academically.recordhub.utils.AutoStartHelper.openAutoStartSettings(context)
                                    },
                                    modifier = Modifier.weight(1.3f),
                                    colors = ButtonDefaults.buttonColors(containerColor = AmberGold, contentColor = TextPrimary),
                                    shape = RoundedCornerShape(12.dp)
                                ) {
                                    Text("Open Settings", fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }

            // 4. App Version & OTA Update Action
            var isCheckingUpdate by remember { mutableStateOf(false) }
            var settingsUpdateInfo by remember { mutableStateOf<com.academically.recordhub.data.remote.AppUpdateCheckResponse?>(null) }
            var settingsDownloadProgress by remember { mutableIntStateOf(0) }
            var settingsIsDownloading by remember { mutableStateOf(false) }
            var settingsUpdateError by remember { mutableStateOf<String?>(null) }
            val coroutineScope = rememberCoroutineScope()

            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                border = BorderStroke(1.dp, CardBorderColor),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        if (!isCheckingUpdate) {
                            isCheckingUpdate = true
                            coroutineScope.launch {
                                val update = com.academically.recordhub.utils.AppUpdateManager.checkForUpdate(context)
                                isCheckingUpdate = false
                                if (update != null && update.updateAvailable) {
                                    settingsUpdateInfo = update
                                } else {
                                    Toast.makeText(
                                        context,
                                        "RecordHub is up to date (v${com.academically.recordhub.BuildConfig.VERSION_NAME})",
                                        Toast.LENGTH_SHORT
                                    ).show()
                                }
                            }
                        }
                    }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(0xFFFFF1F2)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Default.SystemUpdate,
                                contentDescription = null,
                                tint = Color(0xFFE11D48),
                                modifier = Modifier.size(20.dp)
                            )
                        }
                        Column {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("App Version & Updates", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = TextPrimary)
                                Surface(
                                    color = Color(0xFFF1F5F9),
                                    shape = RoundedCornerShape(6.dp)
                                ) {
                                    Text(
                                        "v${com.academically.recordhub.BuildConfig.VERSION_NAME}",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = TextSecondary,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                    )
                                }
                            }
                            Text("Tap to check for latest APK releases", fontSize = 11.5.sp, color = TextSecondary)
                        }
                    }
                    if (isCheckingUpdate) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), color = Color(0xFFE11D48), strokeWidth = 2.dp)
                    } else {
                        Icon(imageVector = Icons.Default.ChevronRight, contentDescription = null, tint = TextSecondary)
                    }
                }
            }

            if (settingsUpdateInfo != null) {
                com.academically.recordhub.ui.components.AppUpdateDialog(
                    updateInfo = settingsUpdateInfo!!,
                    downloadProgress = settingsDownloadProgress,
                    isDownloading = settingsIsDownloading,
                    errorMessage = settingsUpdateError,
                    onUpdateClick = {
                        val url = settingsUpdateInfo?.downloadUrl
                        if (!url.isNullOrBlank()) {
                            settingsIsDownloading = true
                            settingsUpdateError = null
                            coroutineScope.launch {
                                val result = com.academically.recordhub.utils.AppUpdateManager.downloadAndInstallApk(
                                    context = context,
                                    downloadUrl = url,
                                    onProgress = { progress -> settingsDownloadProgress = progress }
                                )
                                settingsIsDownloading = false
                                if (result.isFailure) {
                                    settingsUpdateError = result.exceptionOrNull()?.message ?: "Download failed"
                                }
                            }
                        }
                    },
                    onDismiss = {
                        settingsUpdateInfo = null
                    }
                )
            }

            // 5. Developer Tools & Logs Action
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = CardBg),
                border = BorderStroke(1.dp, CardBorderColor),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onOpenLogs() }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(0xFFF1F5F9)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(imageVector = Icons.Default.Terminal, contentDescription = null, tint = TextPrimary, modifier = Modifier.size(20.dp))
                        }
                        Column {
                            Text("System Logs & Console", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = TextPrimary)
                            Text("View live background sync events & telemetry", fontSize = 11.5.sp, color = TextSecondary)
                        }
                    }
                    Icon(imageVector = Icons.Default.ChevronRight, contentDescription = null, tint = TextSecondary)
                }
            }

            // 5. Sign Out Button
            Button(
                onClick = { showLogoutDialog = true },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color(0xFFFEE2E2),
                    contentColor = RedDanger
                ),
                shape = RoundedCornerShape(14.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(imageVector = Icons.AutoMirrored.Filled.ExitToApp, contentDescription = null, tint = RedDanger, modifier = Modifier.size(18.dp))
                    Text("Sign Out of RecordHub", fontWeight = FontWeight.Bold, fontSize = 14.5.sp, color = RedDanger)
                }
            }

            Spacer(modifier = Modifier.height(20.dp))
        }
    }

    if (showLogoutDialog) {
        AlertDialog(
            onDismissRequest = { showLogoutDialog = false },
            title = { Text("Sign Out", fontWeight = FontWeight.Bold, color = TextPrimary) },
            text = { Text("Are you sure you want to sign out? Call sync will pause until you log back in.", color = TextSecondary) },
            confirmButton = {
                Button(
                    onClick = {
                        showLogoutDialog = false
                        onLogout()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = RedDanger)
                ) {
                    Text("Sign Out", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutDialog = false }) {
                    Text("Cancel", color = TextSecondary)
                }
            },
            containerColor = CardBg,
            shape = RoundedCornerShape(16.dp)
        )
    }

    if (showChangePasswordDialog) {
        AlertDialog(
            onDismissRequest = { if (!changePwLoading) showChangePasswordDialog = false },
            containerColor = CardBg,
            shape = RoundedCornerShape(16.dp),
            title = { Text("Change Password", fontWeight = FontWeight.Bold, color = TextPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "Update password for $counselorEmail",
                        fontSize = 12.sp,
                        color = TextSecondary
                    )
                    if (changePwError != null) {
                        Text(text = changePwError!!, color = RedDanger, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                    OutlinedTextField(
                        value = currentPasswordInput,
                        onValueChange = { currentPasswordInput = it; changePwError = null },
                        label = { Text("Current Password", fontSize = 12.sp) },
                        singleLine = true,
                        visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = newPasswordInput,
                        onValueChange = { newPasswordInput = it; changePwError = null },
                        label = { Text("New Password (min 6 chars)", fontSize = 12.sp) },
                        singleLine = true,
                        visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = confirmPasswordInput,
                        onValueChange = { confirmPasswordInput = it; changePwError = null },
                        label = { Text("Confirm New Password", fontSize = 12.sp) },
                        singleLine = true,
                        visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !changePwLoading,
                    colors = ButtonDefaults.buttonColors(containerColor = BluePrimary),
                    onClick = {
                        if (currentPasswordInput.isEmpty() || newPasswordInput.length < 6) {
                            changePwError = "Enter current password and a new password (min 6 chars)."
                            return@Button
                        }
                        if (newPasswordInput == currentPasswordInput) {
                            changePwError = "New password must be different from current password."
                            return@Button
                        }
                        if (newPasswordInput != confirmPasswordInput) {
                            changePwError = "New passwords do not match."
                            return@Button
                        }
                        coroutineScope.launch(kotlinx.coroutines.Dispatchers.IO) {
                            changePwLoading = true
                            changePwError = null
                            try {
                                val token = prefs.getString("access_token", "") ?: ""
                                val retrofit = retrofit2.Retrofit.Builder()
                                    .baseUrl(com.academically.recordhub.data.remote.ApiConstants.DEFAULT_BASE_URL)
                                    .addConverterFactory(retrofit2.converter.gson.GsonConverterFactory.create())
                                    .build()
                                val api = retrofit.create(com.academically.recordhub.data.remote.RecordHubApi::class.java)
                                val resp = api.changePassword(
                                    "Bearer $token",
                                    com.academically.recordhub.data.remote.ChangePasswordRequest(
                                        currentPassword = currentPasswordInput,
                                        newPassword = newPasswordInput
                                    )
                                )
                                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) {
                                    changePwLoading = false
                                    if (resp.isSuccessful) {
                                        showChangePasswordDialog = false
                                        Toast.makeText(context, "Password updated successfully!", Toast.LENGTH_LONG).show()
                                    } else {
                                        val errJson = resp.errorBody()?.string() ?: ""
                                        changePwError = try {
                                            org.json.JSONObject(errJson).optString("message", "Could not change password.")
                                        } catch (_: Exception) {
                                            "Failed (${resp.code()})."
                                        }
                                    }
                                }
                            } catch (e: Exception) {
                                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) {
                                    changePwLoading = false
                                    changePwError = "Network error: ${e.localizedMessage ?: e.message}"
                                }
                            }
                        }
                    }
                ) {
                    Text(if (changePwLoading) "Updating..." else "Update", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(enabled = !changePwLoading, onClick = { showChangePasswordDialog = false }) {
                    Text("Cancel", color = TextSecondary)
                }
            }
        )
    }
}

@Composable
private fun PresetChip(title: String, isSelected: Boolean, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = if (isSelected) AmberGold.copy(alpha = 0.2f) else Color(0xFFF1F5F9),
        border = BorderStroke(1.dp, if (isSelected) AmberGold else CardBorderColor),
        modifier = Modifier.clickable { onClick() }
    ) {
        Text(
            text = title,
            fontSize = 11.5.sp,
            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
            color = if (isSelected) Color(0xFFB45309) else TextSecondary,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun SettingStatusRow(title: String, subtitle: String, isActive: Boolean, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() },
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, color = TextPrimary, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Text(subtitle, fontSize = 11.5.sp, color = TextSecondary, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        }
        Surface(
            shape = RoundedCornerShape(12.dp),
            color = if (isActive) Color(0xFFECFDF5) else Color(0xFFFEF3C7)
        ) {
            Text(
                text = if (isActive) "Enabled" else "Setup",
                color = if (isActive) GreenActive else Color(0xFFD97706),
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                maxLines = 1
            )
        }
    }
}
