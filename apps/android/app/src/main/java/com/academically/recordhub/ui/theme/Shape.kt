package com.academically.recordhub.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.ui.unit.dp

val RecordHubShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),  // Stitch sm
    small = RoundedCornerShape(12.dp),      // Stitch md (buttons, inputs, controls)
    medium = RoundedCornerShape(16.dp),     // Stitch lg (cards)
    large = RoundedCornerShape(24.dp),      // Stitch xl (dialogs, sheets)
    extraLarge = RoundedCornerShape(28.dp)
)

object RecordHubSpacing {
    val xs = 4.dp
    val sm = 8.dp
    val md = 12.dp
    val lg = 16.dp
    val xl = 24.dp
}
