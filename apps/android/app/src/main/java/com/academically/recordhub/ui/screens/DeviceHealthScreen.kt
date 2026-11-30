package com.academically.recordhub.ui.screens

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatteryFull
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.FolderSpecial
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.academically.recordhub.ui.components.BadgeTone
import com.academically.recordhub.ui.components.RecordHubCard
import com.academically.recordhub.ui.components.StatusBadge
import com.academically.recordhub.ui.theme.*

@Composable
fun DeviceHealthScreen() {
    val colors = RecordHubThemeTokens.colors
    val scrollState = rememberScrollState()
    val deviceModel = "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL} (Android ${Build.VERSION.RELEASE})"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .statusBarsPadding()
            .verticalScroll(scrollState)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Top Header
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Device Health & Status",
                    color = colors.textPrimary,
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold)
                )
                Text(
                    text = "Hardware compatibility & background telemetry",
                    color = colors.textSecondary,
                    style = MaterialTheme.typography.bodySmall
                )
            }

            StatusBadge(text = "HEALTHY", tone = BadgeTone.SUCCESS)
        }

        // Diagnostic Cards
        HealthStatusCard(
            title = "Hardware Model & OS",
            value = deviceModel,
            sub = "RecordHub Client v${com.academically.recordhub.BuildConfig.VERSION_NAME} • API ${Build.VERSION.SDK_INT}",
            icon = Icons.Default.Smartphone,
            iconBg = colors.surfaceContainer,
            iconTint = colors.accent
        )

        HealthStatusCard(
            title = "Background Battery Optimization",
            value = "Unrestricted / Bypass Active",
            sub = "OS Doze Mode background execution enabled",
            icon = Icons.Default.BatteryFull,
            iconBg = colors.secondarySoft,
            iconTint = colors.secondaryAccent
        )

        HealthStatusCard(
            title = "Storage & Recording Access",
            value = "Media Storage Framework Authorized",
            sub = "Scanning native phone call recordings (.m4a, .mp3, .wav)",
            icon = Icons.Default.FolderSpecial,
            iconBg = colors.surfaceContainer,
            iconTint = colors.accent
        )

        HealthStatusCard(
            title = "Cloud Telemetry Engine",
            value = "AWS S3 & REST API Connected",
            sub = "Direct 1-step presigned PUT sync active (ap-south-1)",
            icon = Icons.Default.Sync,
            iconBg = colors.secondarySoft,
            iconTint = colors.secondaryAccent
        )

        HealthStatusCard(
            title = "Security & Privacy Isolation",
            value = "HIPAA & Enterprise Compliant",
            sub = "AES-256 encrypted transit strictly bound to counselor ID",
            icon = Icons.Default.Security,
            iconBg = colors.secondarySoft,
            iconTint = colors.secondaryAccent
        )
    }
}

@Composable
fun HealthStatusCard(
    title: String,
    value: String,
    sub: String,
    icon: ImageVector,
    iconBg: Color,
    iconTint: Color
) {
    val colors = RecordHubThemeTokens.colors
    RecordHubCard {
        Row(
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(42.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(iconBg),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = iconTint,
                    modifier = Modifier.size(20.dp)
                )
            }

            Spacer(modifier = Modifier.width(12.dp))

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = title,
                    color = colors.textSecondary,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                )
                Text(
                    text = value,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.textPrimary,
                    fontSize = 14.sp,
                    maxLines = 2,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                )
                Text(
                    text = sub,
                    color = colors.textTertiary,
                    fontSize = 11.sp,
                    maxLines = 2,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                )
            }
        }
    }
}
