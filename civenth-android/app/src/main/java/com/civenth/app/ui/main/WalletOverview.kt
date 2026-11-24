package com.civenth.app.ui.main

import android.content.Intent
import android.net.Uri
import android.webkit.*
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.foundation.background
import com.civenth.app.ui.chats.SectionHeader
import com.civenth.app.ui.theme.Canvas
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.civenth.app.CiventhApp
import com.civenth.app.ui.theme.Appearance
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.ByteArrayInputStream

private const val host = "appassets.androidplatform.net"
private val walletRoute = Regex("""/(wallets(?:/keyring|/[0-9]+(?:/(?:addresses|balances|fee|gasless|marks|phrase|quote|restore|summary|swap/[a-z]+|tokens|transfers))?)?|prices/tokens|prices/[A-Za-z0-9~:_%-]+/[A-Za-z0-9]+|tokens(?:/logo)?|contacts(?:/[0-9]+)?|swaps/networks)""")

private val explorers = setOf("mempool.space", "litecoinspace.org", "dogechain.info", "xrpscan.com", "testnet.xrpl.org", "tronscan.org", "nile.tronscan.org", "solscan.io", "tonviewer.com", "testnet.tonviewer.com")

@Composable
internal fun WalletOverview(onClose: () -> Unit) {
    val context = LocalContext.current
    val api = (context.applicationContext as CiventhApp).api
    val scope = rememberCoroutineScope()
    val dark = Appearance.dark
    var origin by remember { mutableStateOf(Offset.Zero) }
    var current by remember { mutableStateOf<WebView?>(null) }

    BackHandler {
        val view = current
        if (view != null && view.canGoBack()) view.goBack() else onClose()
    }
    Column(Modifier.fillMaxSize().background(Canvas).safeDrawingPadding()) {
        SectionHeader("Crypto Wallet")
        AndroidView(
            modifier = Modifier.fillMaxSize().onGloballyPositioned { origin = it.boundsInRoot().topLeft },
            factory = {
                WebView(it).apply {
                    val view = this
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
                        @JavascriptInterface fun dark() = Appearance.dark
                        @JavascriptInterface fun chooseDark(enabled: Boolean) {
                            scope.launch {
                                Appearance.chooseTheme(context, if (enabled) com.civenth.app.ui.theme.ThemeChoice.Dark else com.civenth.app.ui.theme.ThemeChoice.Light)
                            }
                        }
                        @JavascriptInterface fun menu(x: Double, y: Double) {
                            scope.launch { SideMenu.show(origin + Offset((view.width * x).toFloat(), (view.height * y).toFloat())) }
                        }
                        @JavascriptInterface fun explorer(url: String) {
                            val uri = Uri.parse(url)
                            if (uri.scheme == "https" && (uri.path.orEmpty().matches(Regex("/tx/0x[0-9a-fA-F]{64}")) || uri.host in explorers)) {
                                scope.launch { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) } }
                            }
                        }
                        @JavascriptInterface fun request(id: Int, path: String, method: String, body: String) {
                            scope.launch {
                                var result: JSONObject? = null
                                var message: String? = null
                                var code = "request_failed"
                                var status = -1
                                try {
                                    require(walletRoute.matches(path.substringBefore('?')) && method in setOf("GET", "POST", "PATCH", "DELETE"))
                                    result = api.authorized(path, method, if (body == "null") null else JSONObject(body))
                                } catch (e: CancellationException) { throw e }
                                catch (e: Exception) {
                                    message = e.message ?: "Wallet request failed"
                                    if (e is com.civenth.app.data.ApiError) {
                                        code = e.code
                                        status = e.status
                                    }
                                }
                                val payload = JSONObject().put("result", result ?: JSONObject.NULL).put("error", message ?: JSONObject.NULL).put("code", code).put("status", status)
                                view.evaluateJavascript("(()=>{const r=JSON.parse(" + JSONObject.quote(payload.toString()) + ");window.walletReply?.($id,r.result,r.error,r.code,r.status)})()", null)
                            }
                        }
                    }, "WalletHost")
                    current = this
                    loadUrl("https://$host/android-wallet.html")
                }
            },
            onRelease = { it.removeJavascriptInterface("WalletHost"); it.destroy() },
            update = { view ->
                val theme = if (dark) "dark" else "light"
                view.evaluateJavascript("document.documentElement.dataset.theme='$theme'", null)
            },
        )
    }
}
