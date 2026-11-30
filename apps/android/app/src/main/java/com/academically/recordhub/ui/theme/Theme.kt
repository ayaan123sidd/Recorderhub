package com.academically.recordhub.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

@Immutable
data class RecordHubExtendedColors(
    val background: Color,
    val surface: Color,
    val surfaceMuted: Color,
    val border: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textTertiary: Color,
    val accent: Color,
    val accentSoft: Color,
    val accentBorder: Color,
    val secondaryAccent: Color,
    val secondarySoft: Color,
    val surfaceContainer: Color,
    val successText: Color,
    val successBg: Color,
    val successBorder: Color,
    val warningText: Color,
    val warningBg: Color,
    val warningBorder: Color,
    val errorText: Color,
    val errorBg: Color,
    val errorBorder: Color
)

private val LightExtendedColors = RecordHubExtendedColors(
    background = WarmOffWhite,
    surface = PureWhite,
    surfaceMuted = SurfaceMutedLight,
    border = HairlineBorderLight,
    textPrimary = InkPrimaryLight,
    textSecondary = InkSecondaryLight,
    textTertiary = InkTertiaryLight,
    accent = AccentCobalt,
    accentSoft = AccentCobaltSoftLight,
    accentBorder = AccentCobaltBorderLight,
    secondaryAccent = AccentTeal,
    secondarySoft = AccentTealSoftLight,
    surfaceContainer = SurfaceContainerLight,
    successText = SuccessTextLight,
    successBg = SuccessBgLight,
    successBorder = SuccessBorderLight,
    warningText = WarningTextLight,
    warningBg = WarningBgLight,
    warningBorder = WarningBorderLight,
    errorText = ErrorTextLight,
    errorBg = ErrorBgLight,
    errorBorder = ErrorBorderLight
)

private val DarkExtendedColors = RecordHubExtendedColors(
    background = WarmCharcoal,
    surface = SurfaceDark,
    surfaceMuted = SurfaceMutedDark,
    border = HairlineBorderDark,
    textPrimary = InkPrimaryDark,
    textSecondary = InkSecondaryDark,
    textTertiary = InkTertiaryDark,
    accent = AccentCobaltDark,
    accentSoft = AccentCobaltSoftDark,
    accentBorder = AccentCobaltBorderDark,
    secondaryAccent = AccentTealDark,
    secondarySoft = AccentTealSoftDark,
    surfaceContainer = SurfaceMutedDark,
    successText = SuccessTextDark,
    successBg = SuccessBgDark,
    successBorder = SuccessBorderDark,
    warningText = WarningTextDark,
    warningBg = WarningBgDark,
    warningBorder = WarningBorderDark,
    errorText = ErrorTextDark,
    errorBg = ErrorBgDark,
    errorBorder = ErrorBorderDark
)

val LocalRecordHubColors = staticCompositionLocalOf { LightExtendedColors }

private val LightColorScheme = lightColorScheme(
    primary = AccentCobalt,
    onPrimary = PureWhite,
    primaryContainer = SurfaceContainerLight,
    onPrimaryContainer = AccentCobalt,
    secondary = AccentTeal,
    onSecondary = PureWhite,
    secondaryContainer = AccentTealSoftLight,
    onSecondaryContainer = AccentTealHover,
    background = WarmOffWhite,
    onBackground = InkPrimaryLight,
    surface = PureWhite,
    onSurface = InkPrimaryLight,
    surfaceVariant = SurfaceMutedLight,
    onSurfaceVariant = InkSecondaryLight,
    outline = HairlineBorderLight,
    error = ErrorTextLight,
    onError = PureWhite,
    errorContainer = ErrorBgLight,
    onErrorContainer = ErrorTextLight
)

private val DarkColorScheme = darkColorScheme(
    primary = AccentCobaltDark,
    onPrimary = WarmCharcoal,
    primaryContainer = AccentCobaltSoftDark,
    onPrimaryContainer = AccentCobaltBorderDark,
    secondary = AccentTealDark,
    onSecondary = WarmCharcoal,
    secondaryContainer = AccentTealBorderDark,
    onSecondaryContainer = AccentTealSoftDark,
    background = WarmCharcoal,
    onBackground = InkPrimaryDark,
    surface = SurfaceDark,
    onSurface = InkPrimaryDark,
    surfaceVariant = SurfaceMutedDark,
    onSurfaceVariant = InkSecondaryDark,
    outline = HairlineBorderDark,
    error = ErrorTextDark,
    onError = WarmCharcoal,
    errorContainer = ErrorBgDark,
    onErrorContainer = ErrorTextDark
)

object RecordHubThemeTokens {
    val colors: RecordHubExtendedColors
        @Composable
        get() = LocalRecordHubColors.current
}

@Composable
fun RecordHubTheme(
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    val extendedColors = if (darkTheme) DarkExtendedColors else LightExtendedColors
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme

    CompositionLocalProvider(LocalRecordHubColors provides extendedColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = RecordHubTypography,
            shapes = RecordHubShapes,
            content = content
        )
    }
}
