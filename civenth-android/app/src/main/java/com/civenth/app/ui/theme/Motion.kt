package com.civenth.app.ui.theme

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.snap
import androidx.compose.foundation.shape.CornerSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp

private const val STAGGER = 35L

fun <T> softSpring(visibility: T? = null) = spring(
    dampingRatio = 0.86f,
    stiffness = Spring.StiffnessMediumLow,
    visibilityThreshold = visibility,
)

fun <T> bouncySpring(visibility: T? = null) = spring(
    dampingRatio = 0.62f,
    stiffness = Spring.StiffnessMedium,
    visibilityThreshold = visibility,
)

fun Modifier.pressScale(source: MutableInteractionSource, pressed: Float = 0.97f): Modifier = composed {
    val down by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (down) pressed else 1f, bouncySpring(), label = "press")
    graphicsLayer {
        scaleX = scale
        scaleY = scale
    }
}

@Composable
fun motionEnabled(): Boolean =
    rememberCoroutineScope().coroutineContext[MotionDurationScale]?.scaleFactor != 0f

fun Modifier.messageEntrance(animate: Boolean, mine: Boolean): Modifier = composed {
    if (!animate || !motionEnabled()) return@composed this
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        progress.animateTo(1f, if (mine) softSpring() else bouncySpring())
    }
    graphicsLayer {
        val fraction = if (mine) progress.value.coerceIn(0f, 1f) else progress.value
        val startScale = if (mine) 0.92f else 0.90f
        alpha = ((if (mine) 0.4f else 0f) + (if (mine) 0.6f else 1f) * fraction).coerceIn(0f, 1f)
        scaleX = startScale + (1f - startScale) * fraction
        scaleY = scaleX
        translationY = (1f - fraction) * (if (mine) 48.dp else 18.dp).toPx()
        transformOrigin = TransformOrigin(if (mine) 1f else 0f, 1f)
    }
}

@Composable
fun movingCorner(radius: Dp, animate: Boolean): CornerSize {
    val value = animateDpAsState(radius, if (animate) softSpring() else snap(), label = "messageCorner")
    return remember(value) {
        object : CornerSize {
            override fun toPx(shapeSize: Size, density: Density): Float =
                with(density) { value.value.toPx().coerceAtLeast(0f) }
        }
    }
}

fun Modifier.failedStatusShake(failed: Boolean): Modifier = composed {
    val offset = remember { Animatable(0f) }
    var previous by remember { mutableStateOf(failed) }
    LaunchedEffect(failed) {
        val started = failed && !previous
        previous = failed
        if (started) {
            offset.animateTo(0f, keyframes {
                durationMillis = 200
                -3f at 40
                3f at 80
                -2f at 120
                1f at 160
            })
        } else {
            offset.snapTo(0f)
        }
    }
    graphicsLayer { translationX = offset.value.dp.toPx() }
}

fun Modifier.riseIn(order: Int?): Modifier = composed {
    val progress = remember { Animatable(if (order == null) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (order == null) return@LaunchedEffect
        delay(order * STAGGER)
        progress.animateTo(1f, softSpring())
    }
    graphicsLayer {
        alpha = progress.value.coerceIn(0f, 1f)
        translationY = (1f - progress.value) * 22.dp.toPx()
    }
}

fun Modifier.pressClickable(enabled: Boolean = true, onClick: () -> Unit): Modifier = composed {
    val source = remember { MutableInteractionSource() }
    pressScale(source, 0.98f).clickable(interactionSource = source, indication = LocalIndication.current, enabled = enabled, onClick = onClick)
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
fun Modifier.pressCombined(onClick: () -> Unit, onLongClick: (() -> Unit)? = null): Modifier = composed {
    val source = remember { MutableInteractionSource() }
    pressScale(source, 0.98f).combinedClickable(
        interactionSource = source,
        indication = LocalIndication.current,
        onClick = onClick,
        onLongClick = onLongClick,
    )
}
