package com.civenth.app.ui.main

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.border
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.rotate
import com.civenth.app.ui.theme.BubbleBorder
import com.civenth.app.ui.theme.Card
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.Transition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.updateTransition
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.civenth.app.R
import com.civenth.app.ui.theme.Canvas
import com.civenth.app.ui.theme.Dock
import com.civenth.app.ui.theme.Ink
import com.civenth.app.ui.theme.InkMuted
import com.civenth.app.ui.theme.Panel
import com.civenth.app.ui.theme.Surface
import com.civenth.app.ui.theme.pressClickable
import com.civenth.app.update.AppAlerts
import kotlinx.coroutines.flow.first
import android.os.Build
import android.os.SystemClock
import android.webkit.WebSettings
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

private val sectionIds = listOf("chat", "wallet", "market")

@Composable
private fun SectionLayer(id: String, transition: Transition<String>, keepPlaced: Boolean = false, prime: Boolean = false, content: @Composable () -> Unit) {
    val alpha = transition.animateFloat(transitionSpec = { tween(if (targetState == id) 280 else 180) }, label = "$id opacity") { if (it == id) 1f else 0f }
    val offset = transition.animateFloat(transitionSpec = { tween(280) }, label = "$id offset") {
        when {
            it == id -> 0f
            sectionIds.indexOf(it) > sectionIds.indexOf(id) -> -0.25f
            else -> 0.25f
        }
    }
    val active = transition.targetState == id
    Box(Modifier.fillMaxSize().zIndex(if (active) 1f else 0f).graphicsLayer {
        this.alpha = if (prime) maxOf(alpha.value, 0.01f) else alpha.value
        translationX = offset.value * size.width
    }.layout { measurable, constraints ->
        val placed = measurable.measure(constraints)
        layout(placed.width, placed.height) {
            if (alpha.value > 0f || keepPlaced || prime) placed.placeRelative(0, 0)
        }
    }.then(if (active) Modifier else Modifier.clearAndSetSemantics {}.pointerInput(Unit) {
        awaitPointerEventScope {
            while (true) awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() }
        }
    })) { content() }
}

@Composable
fun MenuScreen(userId: String, content: @Composable () -> Unit) {
    var section by remember(userId) { mutableStateOf("chat") }
    var walletCreated by remember(userId) { mutableStateOf(false) }
    var walletView by remember(userId) { mutableStateOf("") }
    var walletReady by remember(userId) { mutableStateOf(false) }
    var walletPrimed by remember(userId) { mutableStateOf(false) }
    val lastTouch = remember { longArrayOf(0L) }
    val appContext = LocalContext.current.applicationContext
    val sections = listOf("chat" to "Chat", "wallet" to "Crypto Wallet", "market" to "Buy & Sell")
    val sectionTransition = updateTransition(section, label = "applicationSection")
    fun choose(next: String) {
        if (section == next) return
        section = next
    }
    LaunchedEffect(section) {
        if (section == "wallet" && !walletCreated) {
            snapshotFlow { sectionTransition.currentState == "wallet" && !sectionTransition.isRunning }.first { it }
            walletCreated = true
        }
    }
    suspend fun awaitIdle() {
        while (true) {
            val wait = 1200L - (SystemClock.uptimeMillis() - lastTouch[0])
            if (wait <= 0 && !sectionTransition.isRunning) return
            delay(maxOf(wait, 200L))
        }
    }
    LaunchedEffect(userId) {
        delay(1500)
        awaitIdle()
        withContext(Dispatchers.Default) { runCatching { WebSettings.getDefaultUserAgent(appContext) } }
        awaitIdle()
        walletCreated = true
    }
    LaunchedEffect(walletReady) {
        if (walletReady) {
            repeat(3) { withFrameNanos {} }
            walletPrimed = true
        }
    }
    val incomingChat = com.civenth.app.alerts.AlertRoute.chatId
    LaunchedEffect(incomingChat) { if (incomingChat != null) choose("chat") }
    val parent = LocalLifecycleOwner.current
    val chatOwner = remember(parent) { object : LifecycleOwner {
        val registry = LifecycleRegistry(this)
        override val lifecycle: Lifecycle get() = registry
    } }
    DisposableEffect(parent, section) {
        fun sync() {
            chatOwner.registry.currentState = if (section == "chat") parent.lifecycle.currentState else minOf(parent.lifecycle.currentState, Lifecycle.State.STARTED)
        }
        val observer = LifecycleEventObserver { _, _ -> sync() }
        parent.lifecycle.addObserver(observer)
        sync()
        onDispose { parent.lifecycle.removeObserver(observer) }
    }
    DisposableEffect(chatOwner) { onDispose { chatOwner.registry.currentState = Lifecycle.State.DESTROYED } }
    val density = androidx.compose.ui.platform.LocalDensity.current
    var headerHeight by remember { mutableStateOf(0.dp) }
    Box(Modifier.fillMaxSize().background(Canvas).pointerInput(Unit) {
        awaitPointerEventScope {
            while (true) {
                awaitPointerEvent(PointerEventPass.Initial)
                lastTouch[0] = SystemClock.uptimeMillis()
            }
        }
    }) {
        Box(Modifier.fillMaxSize().clipToBounds()) {
            SectionLayer("chat", sectionTransition) {
                Box(Modifier.fillMaxSize().padding(top = headerHeight)) {
                    CompositionLocalProvider(LocalLifecycleOwner provides chatOwner) { content() }
                }
            }
            SectionLayer("wallet", sectionTransition, keepPlaced = walletCreated, prime = walletCreated && !walletPrimed) {
                val walletShown = sectionTransition.currentState == "wallet" || sectionTransition.targetState == "wallet"
                val loaderAlpha by animateFloatAsState(if (walletReady) 0f else 1f, tween(220), label = "walletLoader")
                Box(Modifier.fillMaxSize().background(Canvas)) {
                    if (walletCreated) key(userId) {
                        WalletOverview(active = section == "wallet", topInset = headerHeight.value, visible = walletShown, savedView = walletView, onViewChange = { walletView = it }, onReady = { walletReady = true }) { choose("chat") }
                    }
                    if (loaderAlpha > 0f) Box(Modifier.fillMaxSize().graphicsLayer { alpha = loaderAlpha }.background(Canvas), contentAlignment = Alignment.Center) {
                        if (walletShown) CircularProgressIndicator(Modifier.size(24.dp), color = InkMuted, strokeWidth = 2.dp)
                    }
                }
            }
            SectionLayer("market", sectionTransition) {
                Box(Modifier.fillMaxSize().background(Canvas).padding(top = headerHeight), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Buy & Sell", color = Ink, fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
                        Text("Coming soon", color = InkMuted, fontSize = 16.sp)
                    }
                    Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().windowInsetsBottomHeight(WindowInsets.navigationBars).background(Dock.copy(alpha = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) 0.62f else 0.94f)))
                }
            }
        }
        Column(Modifier.fillMaxWidth().onSizeChanged { headerHeight = with(density) { it.height.toDp() } }.statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                MoreButton()
                AppAlerts()
            }
            BoxWithConstraints(Modifier.widthIn(max = 320.dp).fillMaxWidth().align(Alignment.CenterHorizontally).height(30.dp).clip(RoundedCornerShape(6.dp)).background(Surface).padding(2.dp)) {
                val tabWidth = maxWidth / sections.size
                val indicatorX by animateDpAsState(tabWidth * sections.indexOfFirst { it.first == section }, spring(dampingRatio = 0.85f, stiffness = 520f), label = "sectionTab")
                Box(Modifier.offset(x = indicatorX).width(tabWidth).fillMaxHeight().clip(RoundedCornerShape(4.dp)).background(Panel))
                Row(Modifier.fillMaxSize()) {
                    sections.forEach { (id, label) ->
                        Box(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(4.dp)).clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { choose(id) }, contentAlignment = Alignment.Center) {
                            Text(label, color = if (section == id) Ink else InkMuted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                        }
                    }
                }
            }
        }
    }
    BackHandler(enabled = section == "market") { choose("chat") }
}

@Composable
private fun MoreButton() {
    var open by remember { mutableStateOf(false) }
    Box {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(Card)
                .border(1.dp, BubbleBorder, CircleShape)
                .pressClickable { open = true },
        ) {
            Icon(painterResource(R.drawable.ic_more), "More", tint = Ink, modifier = Modifier.size(22.dp).rotate(90f))
        }
        DropdownMenu(
            expanded = open,
            onDismissRequest = { open = false },
            shape = RoundedCornerShape(18.dp),
            containerColor = Panel,
        ) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("More options", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("Coming soon", color = InkMuted, fontSize = 13.sp)
            }
        }
    }
}
