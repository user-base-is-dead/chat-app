package com.civenth.app.ui.main

import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.widget.Toast
import android.webkit.*
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.foundation.background
import com.civenth.app.ui.theme.Canvas
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.viewinterop.AndroidView
import com.civenth.app.CiventhApp
import com.civenth.app.ui.theme.Appearance
import com.civenth.app.ui.theme.ThemeChoice
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.atomic.AtomicReference

private const val host = "appassets.androidplatform.net"
private val walletRoute = Regex("""/(wallets(?:/keyring|/order|/[0-9]+(?:/(?:addresses|balances|fee|gasless|marks|phrase|quote|restore|summary|swap/[a-z]+|tokens|transfers))?)?|prices/tokens|prices/[A-Za-z0-9~:_%-]+/[A-Za-z0-9]+|tokens(?:/logo)?|swaps/networks)""")

private val explorers = setOf("mempool.space", "litecoinspace.org", "dogechain.info", "xrpscan.com", "testnet.xrpl.org", "tronscan.org", "nile.tronscan.org", "solscan.io", "tonviewer.com", "testnet.tonviewer.com")

@Composable
internal fun WalletOverview(active: Boolean, topInset: Float, visible: Boolean, savedView: String, onViewChange: (String) -> Unit, onReady: () -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext as CiventhApp
    val api = app.api
    val scope = rememberCoroutineScope()
    val dark = Appearance.dark
    val themeChoice = Appearance.theme.name.lowercase()
    var current by remember { mutableStateOf<WebView?>(null) }
    LaunchedEffect(app) {
        app.walletOrderUpdates.collect {
            current?.evaluateJavascript("window.dispatchEvent(new Event('wallet-order-changed'))", null)
        }
    }
    val rememberView by rememberUpdatedState(onViewChange)
    val reportReady by rememberUpdatedState(onReady)
    val canvas = Canvas.toArgb()
    val isActive by rememberUpdatedState(active)
    val isVisible by rememberUpdatedState(visible)
    val density = LocalDensity.current
    val bottomInset = WindowInsets.navigationBars.getBottom(density) / context.resources.displayMetrics.density
    val currentBottom by rememberUpdatedState(bottomInset)
    val topPage = topInset * density.density / context.resources.displayMetrics.density
    val currentTop by rememberUpdatedState(topPage)

    val pendingPdf = remember { AtomicReference<String?>(null) }
    val savePdf = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri ->
        val encoded = pendingPdf.getAndSet(null)
        if (uri != null && encoded != null) scope.launch {
            val saved = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = Base64.decode(encoded, Base64.DEFAULT)
                    checkNotNull(context.contentResolver.openOutputStream(uri)).use { it.write(bytes) }
                }.isSuccess
            }
            Toast.makeText(context, if (saved) "PDF saved" else "Could not save PDF", Toast.LENGTH_SHORT).show()
        }
    }

    BackHandler(enabled = active) {
        val view = current
        if (view != null && view.canGoBack()) view.goBack() else onClose()
    }
    Box(Modifier.fillMaxSize().background(Canvas)) {

        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = {
                WebView(it).apply {
                    val view = this
                    setBackgroundColor(canvas)
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.blockNetworkLoads = true
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest) = true
                        override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse {
                            val uri = request.url
                            val path = uri.path.orEmpty()
                            if (uri.scheme == "https" && uri.host == host && (path == "/android-wallet.html" || path.matches(Regex("/assets/[A-Za-z0-9_.-]+")))) {
                                val mime = when (path.substringAfterLast('.')) {
                                    "js" -> "application/javascript"
                                    "css" -> "text/css"
                                    "html" -> "text/html"
                                    "svg" -> "image/svg+xml"
                                    "woff2" -> "font/woff2"
                                    "wasm" -> "application/wasm"
                                    else -> "application/octet-stream"
                                }
                                try { return WebResourceResponse(mime, null, context.assets.open("wallet$path")) }
                                catch (_: java.io.IOException) {}
                            }
                            return WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(byteArrayOf()))
                        }
                    }
                    addJavascriptInterface(object {
                        @JavascriptInterface fun view() = savedView
                        @JavascriptInterface fun ready() { scope.launch { reportReady() } }
                        @JavascriptInterface fun active() = isActive
                        @JavascriptInterface fun visible() = isVisible
                        @JavascriptInterface fun saveView(value: String) {
                            if (value.length <= 16384) scope.launch { rememberView(value) }
                        }
                        @JavascriptInterface fun dark() = Appearance.dark
                        @JavascriptInterface fun bottomInset() = currentBottom
                        @JavascriptInterface fun topInset() = currentTop
                        @JavascriptInterface fun close() { scope.launch { onClose() } }
                        @JavascriptInterface fun themeChoice() = Appearance.theme.name.lowercase()
                        @JavascriptInterface fun chooseTheme(value: String) {
                            val choice = ThemeChoice.entries.firstOrNull { it.name.equals(value, ignoreCase = true) } ?: return
                            scope.launch { Appearance.chooseTheme(context, choice) }
                        }
                        @JavascriptInterface fun explorer(url: String) {
                            val uri = Uri.parse(url)
                            if (uri.scheme == "https" && (uri.path.orEmpty().matches(Regex("/tx/0x[0-9a-fA-F]{64}")) || uri.host in explorers)) {
                                scope.launch { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) } }
                            }
                        }
                        @JavascriptInterface fun saveHistoryPdf(filename: String, data: String): Boolean {
                            if (!data.startsWith("JVBERi0") || !pendingPdf.compareAndSet(null, data)) return false
                            val safeName = filename.takeIf { it.length <= 160 && it.endsWith(".pdf") && '/' !in it && '\\' !in it }
                                ?: "civenth-wallet-history.pdf"
                            scope.launch {
                                if (!isActive || !isVisible) {
                                    pendingPdf.set(null)
                                    return@launch
                                }
                                try { savePdf.launch(safeName) }
                                catch (_: IllegalStateException) {
                                    pendingPdf.set(null)
                                    Toast.makeText(context, "Could not open the file picker", Toast.LENGTH_SHORT).show()
                                }
                                catch (_: android.content.ActivityNotFoundException) {
                                    pendingPdf.set(null)
                                    Toast.makeText(context, "Could not open the file picker", Toast.LENGTH_SHORT).show()
                                }
                            }
                            return true
                        }
                        @JavascriptInterface fun request(id: Int, path: String, method: String, body: String) {
                            scope.launch(Dispatchers.Default) {
                                var result: JSONObject? = null
                                var message: String? = null
                                var code = "request_failed"
                                var status = -1
                                try {
                                    require(walletRoute.matches(path.substringBefore('?')) && method in setOf("GET", "POST", "PUT", "PATCH", "DELETE"))
                                    result = api.authorizedWallet(path, method, if (body == "null") null else JSONObject(body))
                                } catch (e: CancellationException) { throw e }
                                catch (e: Exception) {
                                    message = e.message ?: "Wallet request failed"
                                    if (e is com.civenth.app.data.ApiError) {
                                        code = e.code
                                        status = e.status
                                    }
                                }
                                val payload = JSONObject().put("result", result ?: JSONObject.NULL).put("error", message ?: JSONObject.NULL).put("code", code).put("status", status)
                                val script = "(()=>{const r=JSON.parse(" + JSONObject.quote(payload.toString()) + ");window.walletReply?.($id,r.result,r.error,r.code,r.status)})()"
                                withContext(Dispatchers.Main) { view.evaluateJavascript(script, null) }
                            }
                        }
                    }, "WalletHost")
                    current = this
                    loadUrl("https://$host/android-wallet.html")
                }
            },
            onRelease = { it.removeJavascriptInterface("WalletHost"); it.destroy() },
            update = { view ->
                val state = listOf(active, visible, dark, themeChoice, bottomInset, topPage)
                view.setBackgroundColor(canvas)
                if (view.tag != state) {
                    val previous = view.tag as? List<*>
                    val visibilityChanged = previous?.getOrNull(0) != active || previous?.getOrNull(1) != visible
                    view.tag = state
                    if (visibilityChanged) {
                        if (active) view.onResume() else view.onPause()
                        if (!active) view.clearFocus()
                    }
                    val visibilityEvent = if (visibilityChanged) "window.dispatchEvent(new Event('wallet-visibility'))" else ""
                    val theme = if (dark) "dark" else "light"
                    view.evaluateJavascript("window.walletTheme?.('$themeChoice','$theme');document.documentElement.style.setProperty('--app-bottom','${bottomInset}px');document.documentElement.style.setProperty('--app-top','${topPage}px');${visibilityEvent}", null)
                }
            },
        )
    }
}
