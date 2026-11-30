package com.academically.recordhub.ui.theme

import androidx.compose.ui.graphics.Color

// Stitch Material 3 Brand & Surface Palette (Light-First)
val BrandCobalt = Color(0xFF00288E)
val BrandTeal = Color(0xFF047857)

val WarmOffWhite = Color(0xFFF4F2FC)       // light-surface-container-low
val PureWhite = Color(0xFFFFFFFF)          // light-surface-container-lowest
val SurfaceMutedLight = Color(0xFFEEEDF7)  // light-surface-container
val SurfaceContainerLight = Color(0xFFDDE1FF) // light-secondary-container
val HairlineBorderLight = Color(0xFFC4C5D5) // light-outline-variant

val InkPrimaryLight = Color(0xFF1A1B22)    // light-on-surface / light-on-background
val InkSecondaryLight = Color(0xFF444653)  // light-on-surface-variant
val InkTertiaryLight = Color(0xFF757684)   // light-outline

// Primary Accent: Stitch Cobalt Blue
val AccentCobalt = Color(0xFF00288E)       // light-primary
val AccentCobaltHover = Color(0xFF1E40AF)  // light-primary-container
val AccentCobaltSoftLight = Color(0xFFEFEFFF) // primary-soft
val AccentCobaltBorderLight = Color(0xFF173BAB) // light-on-secondary-container

// Secondary Accent: Stitch Emerald/Success
val AccentTeal = Color(0xFF047857)         // success
val AccentTealHover = Color(0xFF064E3B)    // on-success-container
val AccentTealSoftLight = Color(0xFFD1FAE5) // success-container
val AccentTealBorderLight = Color(0xFF047857)

// Soft, Muted Status Tokens (Light)
val SuccessTextLight = Color(0xFF064E3B)   // on-success-container
val SuccessBgLight = Color(0xFFD1FAE5)     // success-container
val SuccessBorderLight = Color(0xFF047857)

val WarningTextLight = Color(0xFF681700)   // light-tertiary
val WarningBgLight = Color(0xFFFFF3EE)
val WarningBorderLight = Color(0xFFFFA68D)

val ErrorTextLight = Color(0xFFBA1A1A)     // light-error
val ErrorBgLight = Color(0xFFFFDAD6)       // light-error-container
val ErrorBorderLight = Color(0xFFFFB4AB)

// Dark Mode Tokens (Stitch Dark Palette)
val WarmCharcoal = Color(0xFF0B1326)       // dark-surface / dark-background
val SurfaceDark = Color(0xFF131B2E)        // dark-surface-container-low
val SurfaceMutedDark = Color(0xFF171F33)   // dark-surface-container
val HairlineBorderDark = Color(0xFF444654) // dark-outline-variant

val InkPrimaryDark = Color(0xFFDAE2FD)     // dark-on-surface
val InkSecondaryDark = Color(0xFFC4C5D7)   // dark-on-surface-variant
val InkTertiaryDark = Color(0xFF8E90A0)    // dark-outline

val AccentCobaltDark = Color(0xFFB9C3FF)   // dark-primary
val AccentCobaltSoftDark = Color(0xFF103AC5) // dark-primary-container
val AccentCobaltBorderDark = Color(0xFFACB8FF)

val AccentTealDark = Color(0xFF4EDDB7)     // dark-secondary
val AccentTealSoftDark = Color(0xFF003D2F) // dark-on-secondary-container
val AccentTealBorderDark = Color(0xFF00B38F) // dark-secondary-container

val SuccessTextDark = Color(0xFF4EDDB7)
val SuccessBgDark = Color(0xFF00382B)
val SuccessBorderDark = Color(0xFF00B38F)

val WarningTextDark = Color(0xFFFFB5A0)
val WarningBgDark = Color(0xFF601500)
val WarningBorderDark = Color(0xFF902400)

val ErrorTextDark = Color(0xFFFFB4AB)
val ErrorBgDark = Color(0xFF93000A)
val ErrorBorderDark = Color(0xFF690005)

// Temporary compatibility aliases for Batch 2/3 screens (removed after Batch 3 migration)
@Deprecated("Use RecordHubThemeTokens.colors") val Navy950 = WarmOffWhite
@Deprecated("Use RecordHubThemeTokens.colors") val Navy900 = PureWhite
@Deprecated("Use RecordHubThemeTokens.colors") val Navy850 = SurfaceMutedLight
@Deprecated("Use RecordHubThemeTokens.colors") val Navy800 = HairlineBorderLight
@Deprecated("Use RecordHubThemeTokens.colors") val Navy700 = HairlineBorderLight
@Deprecated("Use RecordHubThemeTokens.colors") val BrandTeal700 = AccentTealHover
@Deprecated("Use RecordHubThemeTokens.colors") val BrandTeal600 = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val BrandTeal500 = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val BrandTeal400 = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val MedicalTeal600 = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val MedicalTeal500 = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val MedicalTeal400 = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val Emerald500 = SuccessTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val Emerald400 = SuccessTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val Emerald300 = SuccessTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val WhatsAppGreen = SuccessTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val WhatsAppGreenDark = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val Amber400 = WarningTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val Amber500 = WarningTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val Red400 = ErrorTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val Red500 = ErrorTextLight
@Deprecated("Use RecordHubThemeTokens.colors") val Indigo400 = AccentTeal
@Deprecated("Use RecordHubThemeTokens.colors") val Slate50 = WarmOffWhite
@Deprecated("Use RecordHubThemeTokens.colors") val Slate100 = SurfaceMutedLight
@Deprecated("Use RecordHubThemeTokens.colors") val Slate200 = InkPrimaryLight
@Deprecated("Use RecordHubThemeTokens.colors") val Slate300 = InkSecondaryLight
@Deprecated("Use RecordHubThemeTokens.colors") val Slate400 = InkSecondaryLight
@Deprecated("Use RecordHubThemeTokens.colors") val Slate500 = InkSecondaryLight
@Deprecated("Use RecordHubThemeTokens.colors") val Slate600 = InkPrimaryLight
@Deprecated("Use RecordHubThemeTokens.colors") val PrimaryGradient = androidx.compose.ui.graphics.SolidColor(AccentTeal)
@Deprecated("Use RecordHubThemeTokens.colors") val CardGlowGradient = androidx.compose.ui.graphics.SolidColor(PureWhite)
@Deprecated("Use RecordHubThemeTokens.colors") val WhatsAppGradient = androidx.compose.ui.graphics.SolidColor(AccentTeal)
