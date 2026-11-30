package com.academically.recordhub.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.academically.recordhub.ui.components.RecordHubCard
import com.academically.recordhub.ui.components.RecordHubPrimaryButton
import com.academically.recordhub.ui.theme.RecordHubThemeTokens

@Composable
fun PermissionsScreen(onPermissionsGranted: () -> Unit) {
    val colors = RecordHubThemeTokens.colors
    var currentStep by remember { mutableIntStateOf(0) }
    var showPrivacyDialog by remember { mutableStateOf(false) }

    val stepTitle = when (currentStep) {
        0 -> "Call log access"
        1 -> "Contacts access"
        else -> "Call recordings & audio"
    }

    val stepSubtitle = when (currentStep) {
        0 -> "Step 1 of 3 · Required for call history sync"
        1 -> "Step 2 of 3 · Required to match caller names"
        else -> "Step 3 of 3 · Required to upload audio recordings"
    }

    val stepIcon = when (currentStep) {
        0 -> Icons.Outlined.Phone
        1 -> Icons.Outlined.Contacts
        else -> Icons.Outlined.GraphicEq
    }

    val stepSummary = when (currentStep) {
        0 -> "RecordHub reads your call log to synchronize call timestamps, durations, and directions with your workspace."
        1 -> "Contacts access lets RecordHub display lead names alongside phone numbers in your call history."
        else -> "Audio access lets RecordHub locate recordings saved by your phone dialer and upload them securely."
    }

    val bullets = when (currentStep) {
        0 -> listOf(
            "Tracks incoming, outgoing, and missed work calls automatically.",
            "Separates SIM 1 and SIM 2 lines cleanly.",
            "Syncs call metadata in the background."
        )
        1 -> listOf(
            "Matches phone numbers to saved contact names.",
            "Keeps your call list readable without manual entry.",
            "Contacts are never modified or deleted."
        )
        else -> listOf(
            "Detects dialer recordings from your device storage.",
            "Uploads audio securely in the background.",
            "Links each recording directly to its call record."
        )
    }

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = colors.background
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            // Top Step Indicator
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                for (i in 0..2) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(6.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(if (i <= currentStep) colors.secondaryAccent else colors.border)
                            .clickable { currentStep = i }
                    )
                }
            }

            // Scrollable Content
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                AnimatedContent(
                    targetState = currentStep,
                    transitionSpec = {
                        fadeIn(animationSpec = tween(180)) togetherWith fadeOut(animationSpec = tween(150))
                    },
                    label = "permissionStep"
                ) { _ ->
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Box(
                            modifier = Modifier
                                .size(48.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.secondarySoft),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = stepIcon,
                                contentDescription = stepTitle,
                                tint = colors.secondaryAccent,
                                modifier = Modifier.size(24.dp)
                            )
                        }

                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = stepSubtitle,
                                style = MaterialTheme.typography.labelMedium,
                                color = colors.secondaryAccent
                            )
                            Text(
                                text = stepTitle,
                                style = MaterialTheme.typography.displaySmall,
                                color = colors.textPrimary
                            )
                            Text(
                                text = stepSummary,
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary
                            )
                        }

                        RecordHubCard {
                            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text(
                                    text = "How this is used",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = colors.textPrimary
                                )
                                bullets.forEach { text ->
                                    Row(
                                        verticalAlignment = Alignment.Top,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Outlined.CheckCircle,
                                            contentDescription = null,
                                            tint = colors.secondaryAccent,
                                            modifier = Modifier
                                                .padding(top = 2.dp)
                                                .size(16.dp)
                                        )
                                        Text(
                                            text = text,
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = colors.textSecondary
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Bottom Action Bar
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.surface)
                    .padding(horizontal = 20.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                horizontalAlignment = Alignment.Start
            ) {
                RecordHubPrimaryButton(
                    text = when (currentStep) {
                        0 -> "Allow call log access"
                        1 -> "Allow contacts access"
                        else -> "Grant & open RecordHub"
                    },
                    onClick = {
                        if (currentStep < 2) {
                            currentStep += 1
                            onPermissionsGranted()
                        } else {
                            onPermissionsGranted()
                        }
                    }
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.VerifiedUser,
                            contentDescription = "Encrypted sync",
                            tint = colors.secondaryAccent,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = "Encrypted enterprise sync",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary
                        )
                    }

                    Text(
                        text = "Privacy policy",
                        style = MaterialTheme.typography.bodySmall.copy(
                            fontWeight = FontWeight.Medium,
                            textDecoration = TextDecoration.Underline
                        ),
                        color = colors.accent,
                        modifier = Modifier
                            .clickable { showPrivacyDialog = true }
                            .padding(vertical = 8.dp, horizontal = 4.dp)
                    )
                }
            }
        }
    }

    if (showPrivacyDialog) {
        PrivacyPolicyDialog(onDismiss = { showPrivacyDialog = false })
    }
}

@Composable
private fun PrivacyPolicyDialog(onDismiss: () -> Unit) {
    val colors = RecordHubThemeTokens.colors
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        shape = MaterialTheme.shapes.large,
        title = {
            Text(
                text = "Privacy & data usage",
                style = MaterialTheme.typography.titleMedium,
                color = colors.textPrimary
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "RecordHub collects work call logs, contact matches, and dialer call recordings strictly for quality review and CRM synchronization.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary
                )
                Text(
                    text = "Data is transmitted over encrypted channels and stored within your organization's RecordHub workspace.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text("Close", color = colors.accent, fontWeight = FontWeight.SemiBold)
            }
        }
    )
}
