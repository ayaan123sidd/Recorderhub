package com.academically.recordhub.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.academically.recordhub.data.local.CallEventEntity
import com.academically.recordhub.ui.theme.RecordHubThemeTokens

@Composable
fun MainContainerScreen(
    trackedCalls: List<CallEventEntity>,
    onSelectSafFolder: () -> Unit,
    onScanCallLogs: () -> Unit,
    onLogout: () -> Unit
) {
    val colors = RecordHubThemeTokens.colors
    val context = androidx.compose.ui.platform.LocalContext.current
    val stateHolder = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    var selectedTab by remember { mutableIntStateOf(0) }
    var showLogsModal by remember { mutableStateOf(false) }

    LaunchedEffect(selectedTab) {
        val (tabName, tabPath) = when (selectedTab) {
            0 -> "Call History" to "/mobile/calls"
            1 -> "Analytics" to "/mobile/analytics"
            2 -> "AWS S3 Recordings" to "/mobile/uploads"
            3 -> "Contacts" to "/mobile/contacts"
            else -> "Settings & Profile" to "/mobile/settings"
        }
        com.academically.recordhub.utils.ActivityTracker.log(
            context = context,
            action = "MOBILE_OPEN_TAB",
            actionCategory = "DASHBOARD",
            description = "Opened $tabName on Android",
            path = tabPath
        )
    }

    val pendingUploadsCount = remember(trackedCalls) {
        trackedCalls.count { it.recordingStatus == "PENDING_UPLOAD" }
    }

    Scaffold(
        containerColor = colors.background,
        bottomBar = {
            Column {
                HorizontalDivider(thickness = 1.dp, color = colors.border)
                NavigationBar(
                    containerColor = colors.surface,
                    contentColor = colors.textSecondary,
                    tonalElevation = 0.dp,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    val navItemColors = NavigationBarItemDefaults.colors(
                        selectedIconColor = colors.accent,
                        selectedTextColor = colors.accent,
                        indicatorColor = colors.accentSoft,
                        unselectedIconColor = colors.textSecondary,
                        unselectedTextColor = colors.textSecondary
                    )

                    NavigationBarItem(
                        selected = selectedTab == 0,
                        onClick = { selectedTab = 0 },
                        icon = {
                            Icon(
                                imageVector = Icons.Outlined.Call,
                                contentDescription = "Calls",
                                modifier = Modifier.size(22.dp)
                            )
                        },
                        label = {
                            Text(
                                text = "Calls",
                                fontSize = 11.sp,
                                fontWeight = if (selectedTab == 0) FontWeight.SemiBold else FontWeight.Normal
                            )
                        },
                        colors = navItemColors
                    )

                    NavigationBarItem(
                        selected = selectedTab == 1,
                        onClick = { selectedTab = 1 },
                        icon = {
                            Icon(
                                imageVector = Icons.Outlined.BarChart,
                                contentDescription = "Analytics",
                                modifier = Modifier.size(22.dp)
                            )
                        },
                        label = {
                            Text(
                                text = "Analytics",
                                fontSize = 11.sp,
                                fontWeight = if (selectedTab == 1) FontWeight.SemiBold else FontWeight.Normal
                            )
                        },
                        colors = navItemColors
                    )

                    NavigationBarItem(
                        selected = selectedTab == 2,
                        onClick = { selectedTab = 2 },
                        icon = {
                            BadgedBox(
                                badge = {
                                    if (pendingUploadsCount > 0) {
                                        Badge(containerColor = colors.errorText) {
                                            Text(
                                                text = "$pendingUploadsCount",
                                                color = Color.White,
                                                fontSize = 9.sp,
                                                fontWeight = FontWeight.SemiBold
                                            )
                                        }
                                    }
                                }
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.CloudUpload,
                                    contentDescription = "Uploads",
                                    modifier = Modifier.size(22.dp)
                                )
                            }
                        },
                        label = {
                            Text(
                                text = "Uploads",
                                fontSize = 11.sp,
                                fontWeight = if (selectedTab == 2) FontWeight.SemiBold else FontWeight.Normal
                            )
                        },
                        colors = navItemColors
                    )

                    NavigationBarItem(
                        selected = selectedTab == 3,
                        onClick = { selectedTab = 3 },
                        icon = {
                            Icon(
                                imageVector = Icons.Outlined.Person,
                                contentDescription = "Contacts",
                                modifier = Modifier.size(22.dp)
                            )
                        },
                        label = {
                            Text(
                                text = "Contacts",
                                fontSize = 11.sp,
                                fontWeight = if (selectedTab == 3) FontWeight.SemiBold else FontWeight.Normal
                            )
                        },
                        colors = navItemColors
                    )

                    NavigationBarItem(
                        selected = selectedTab == 4,
                        onClick = { selectedTab = 4 },
                        icon = {
                            Icon(
                                imageVector = Icons.Outlined.Settings,
                                contentDescription = "Settings",
                                modifier = Modifier.size(22.dp)
                            )
                        },
                        label = {
                            Text(
                                text = "Settings",
                                fontSize = 11.sp,
                                fontWeight = if (selectedTab == 4) FontWeight.SemiBold else FontWeight.Normal
                            )
                        },
                        colors = navItemColors
                    )
                }
            }
        }
    ) { paddingValues ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
        ) {
            AnimatedContent(
                targetState = selectedTab,
                transitionSpec = {
                    val forward = targetState > initialState
                    val smoothEasing = androidx.compose.animation.core.CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
                    (fadeIn(tween(240, easing = smoothEasing)) +
                        slideInHorizontally(tween(260, easing = smoothEasing)) { width ->
                            if (forward) width / 18 else -width / 18
                        }) togetherWith
                    (fadeOut(tween(150, easing = FastOutSlowInEasing)) +
                        slideOutHorizontally(tween(180, easing = FastOutSlowInEasing)) { width ->
                            if (forward) -width / 18 else width / 18
                        })
                },
                label = "mainTabTransition"
            ) { tab ->
                stateHolder.SaveableStateProvider(key = tab) {
                    when (tab) {
                    0 -> TrackedCallsScreen(
                        callEvents = trackedCalls,
                        onScanCallLogs = {
                            com.academically.recordhub.utils.ActivityTracker.log(
                                context = context,
                                action = "MOBILE_SCAN",
                                actionCategory = "CALLS",
                                description = "Triggered manual call log scan & sync on Android",
                                path = "/mobile/calls"
                            )
                            onScanCallLogs()
                        }
                    )
                    1 -> AnalyticsScreen(
                        callEvents = trackedCalls
                    )
                    2 -> RecordingUploadScreen(
                        recordings = trackedCalls,
                        onSelectSafFolder = {
                            com.academically.recordhub.utils.ActivityTracker.log(
                                context = context,
                                action = "MOBILE_SETTING",
                                actionCategory = "SETTINGS",
                                description = "Opened SAF recording folder picker on Android",
                                path = "/mobile/uploads"
                            )
                            onSelectSafFolder()
                        },
                        onSyncNow = {
                            com.academically.recordhub.utils.ActivityTracker.log(
                                context = context,
                                action = "MOBILE_UPLOAD",
                                actionCategory = "RECORDINGS",
                                description = "Triggered S3 recording upload & sync on Android",
                                path = "/mobile/uploads"
                            )
                            onScanCallLogs()
                        }
                    )
                    3 -> ContactsScreen(
                        callEvents = trackedCalls
                    )
                    4 -> SettingsScreen(
                        onLogout = {
                            com.academically.recordhub.utils.ActivityTracker.log(
                                context = context,
                                action = "LOGOUT",
                                actionCategory = "AUTH",
                                description = "Logged out from Android app",
                                path = "/mobile/settings"
                            )
                            onLogout()
                        },
                        onSelectSafFolder = {
                            com.academically.recordhub.utils.ActivityTracker.log(
                                context = context,
                                action = "MOBILE_SETTING",
                                actionCategory = "SETTINGS",
                                description = "Opened SAF recording folder picker on Android",
                                path = "/mobile/settings"
                            )
                            onSelectSafFolder()
                        },
                        onOpenLogs = { showLogsModal = true }
                    )
                    }
                }
            }

            AnimatedVisibility(
                visible = showLogsModal,
                enter = fadeIn(tween(200, easing = FastOutSlowInEasing)) +
                    slideInVertically(tween(240, easing = FastOutSlowInEasing)) { it / 8 },
                exit = fadeOut(tween(150, easing = FastOutSlowInEasing)) +
                    slideOutVertically(tween(180, easing = FastOutSlowInEasing)) { it / 8 }
            ) {
                AppLogsScreen(
                    onScanLogsTrigger = onScanCallLogs,
                    onClose = { showLogsModal = false }
                )
            }
        }
    }
}
