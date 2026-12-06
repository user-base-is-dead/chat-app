package com.civenth.app.update

import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.os.storage.StorageManager
import android.provider.Settings
import android.widget.Toast
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.civenth.app.BuildConfig
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONException
import org.json.JSONObject

const val APP_PLATFORM = "android"
val APP_VERSION: String get() = BuildConfig.VERSION_CODE.toString()
private const val PLAY_STORE = "com.android.vending"
private const val UPDATE_PREFIX = "civenth-update"
private const val DOWNLOAD_TRIES = 3

data class Release(
    val code: Int,
    val name: String,
    val notes: String,
    val downloadUrl: String,
    val playUrl: String,
)

enum class DownloadState { Idle, Downloading, Installing, Ready, Failed }

enum class AlertKind { Update, Notice }

data class AppAlert(
    val id: String,
    val kind: AlertKind,
    val title: String,
    val body: String,
    val at: Long,
    val versionCode: Int = 0,
)

private const val ALERT_PREFS = "app_alerts"
private const val SEEN_AT = "seen_at"
private const val NOTICES = "notices"

object AppUpdate {
    var required by mutableStateOf(false)
    var latest by mutableStateOf<Release?>(null)
        private set
    var flags by mutableStateOf(JSONObject())
        private set
    var dismissed by mutableStateOf(false)
    var download by mutableStateOf(DownloadState.Idle)
        private set
    var progress by mutableFloatStateOf(0f)
        private set
    var problem by mutableStateOf("")
        private set

    private fun report(context: Context, text: String) {
        problem = text
        if (text.isNotEmpty()) Toast.makeText(context.applicationContext, text, Toast.LENGTH_LONG).show()
    }
    private var readyCode = 0
    var alerts by mutableStateOf(emptyList<AppAlert>())
        private set
    var seenAt by mutableStateOf(0L)
        private set
    var pageOpen by mutableStateOf(false)
    private var context: Context? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val unread: Int get() = alerts.count { isNew(it, seenAt) }

    fun isNew(alert: AppAlert, since: Long): Boolean =
        alert.at > since && (alert.kind == AlertKind.Notice || alert.versionCode > BuildConfig.VERSION_CODE)

    fun attach(app: Context) {
        context = app.applicationContext
        seenAt = prefs()?.getLong(SEEN_AT, 0L) ?: 0L
        scope.launch(Dispatchers.IO) {
            app.cacheDir.listFiles()?.forEach { file ->
                val code = file.name.removePrefix("$UPDATE_PREFIX-").removeSuffix(".apk").toIntOrNull()
                if (file.name.startsWith(UPDATE_PREFIX) && (code == null || code <= BuildConfig.VERSION_CODE)) file.delete()
            }
        }
    }

    private fun prefs() = context?.getSharedPreferences(ALERT_PREFS, Context.MODE_PRIVATE)

    fun markSeen() {
        seenAt = maxOf(System.currentTimeMillis(), alerts.maxOfOrNull { it.at } ?: 0L)
        prefs()?.edit()?.putLong(SEEN_AT, seenAt)?.apply()
    }

    private fun notices(current: String): List<Pair<String, Long>> {
        val store = prefs() ?: return emptyList()
        val saved = try {
            org.json.JSONArray(store.getString(NOTICES, "[]"))
        } catch (_: JSONException) {
            org.json.JSONArray()
        }
        val list = (0 until saved.length()).mapNotNull { index ->
            saved.optJSONObject(index)?.let { it.optString("text") to it.optLong("at") }
        }.toMutableList()
        if (current.isNotBlank() && list.none { it.first == current }) {
            list.add(current to System.currentTimeMillis())
            val out = org.json.JSONArray()
            list.takeLast(30).forEach { (text, at) -> out.put(JSONObject().put("text", text).put("at", at)) }
            store.edit().putString(NOTICES, out.toString()).apply()
        }
        return list.takeLast(30)
    }

    val available: Boolean get() = (latest?.code ?: 0) > BuildConfig.VERSION_CODE
    val notice: String get() = flags.optString("notice")

    fun enabled(feature: String): Boolean = flags.optBoolean(feature, true)

    suspend fun check(http: OkHttpClient) {
        val body = withContext(Dispatchers.IO) {
            try {
                val request = Request.Builder()
                    .url("${BuildConfig.API_URL}/v1/app/version?platform=$APP_PLATFORM")
                    .build()
                http.newCall(request).execute().use { if (it.isSuccessful) it.body?.string() else null }
            } catch (_: IOException) {
                null
            }
        } ?: return
        try {
            val json = JSONObject(body)
            val code = BuildConfig.VERSION_CODE
            val blocked = json.optJSONArray("blocked")
            val isBlocked = blocked != null && (0 until blocked.length()).any { blocked.optInt(it) == code }
            required = code < json.optInt("minVersion", 0) || isBlocked
            flags = json.optJSONObject("flags") ?: JSONObject()
            val releases = json.optJSONArray("releases")
            val updates = (0 until (releases?.length() ?: 0)).mapNotNull { index ->
                releases?.optJSONObject(index)?.let {
                    val name = it.optString("versionName")
                    AppAlert(
                        id = "release-${it.optInt("versionCode")}",
                        kind = AlertKind.Update,
                        title = "Civenth $name",
                        body = it.optString("notes").ifEmpty { "A new version of Civenth is ready." },
                        at = it.optLong("createdAt"),
                        versionCode = it.optInt("versionCode"),
                    )
                }
            }
            val notes = notices(flags.optString("notice")).map { (text, at) ->
                AppAlert(id = "notice-$at", kind = AlertKind.Notice, title = "Message from Civenth", body = text, at = at)
            }
            alerts = (updates + notes).sortedByDescending { it.at }
            if (download == DownloadState.Failed) download = DownloadState.Idle
            latest = json.optJSONObject("latest")?.let {
                Release(
                    code = it.optInt("versionCode"),
                    name = it.optString("versionName"),
                    notes = it.optString("notes"),
                    downloadUrl = it.optString("downloadUrl"),
                    playUrl = it.optString("playUrl"),
                )
            }
            if (download == DownloadState.Ready && latest?.code != readyCode) {
                readyCode = 0
                download = DownloadState.Idle
            }
        } catch (_: JSONException) {
        }
    }

    fun refresh(http: OkHttpClient) { scope.launch { check(http) } }

    fun fromPlayStore(context: Context): Boolean {
        val installer = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getInstallerPackageName(context.packageName)
            }
        } catch (_: Exception) {
            null
        }
        return installer == PLAY_STORE
    }

    fun openPlayStore(context: Context) {
        val release = latest
        val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(market)
        } catch (_: ActivityNotFoundException) {
            val web = release?.playUrl?.ifEmpty { null } ?: "https://play.google.com/store/apps/details?id=${context.packageName}"
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(web)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun updateFile(context: Context, code: Int) = File(context.cacheDir, "$UPDATE_PREFIX-$code.apk")

    private fun clearOldFiles(context: Context, keep: Int) {
        context.cacheDir.listFiles()?.forEach { file ->
            if (file.name.startsWith(UPDATE_PREFIX) && file.name != "$UPDATE_PREFIX-$keep.apk") file.delete()
        }
    }

    private fun signatures(info: PackageInfo?): Set<String>? {
        if (info == null) return null
        val list: Array<Signature>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.signingInfo?.apkContentsSigners
        } else {
            @Suppress("DEPRECATION")
            info.signatures
        }
        return list?.map { it.toCharsString() }?.toSet()?.ifEmpty { null }
    }

    private fun verified(context: Context, file: File, code: Int): Boolean {
        if (!file.isFile || file.length() == 0L) return false
        val manager = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            PackageManager.GET_SIGNING_CERTIFICATES
        } else {
            @Suppress("DEPRECATION")
            PackageManager.GET_SIGNATURES
        }
        val archive = manager.getPackageArchiveInfo(file.path, flags) ?: return false
        if (archive.packageName != context.packageName) return false
        val archiveCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) archive.longVersionCode else {
            @Suppress("DEPRECATION")
            archive.versionCode.toLong()
        }
        if (archiveCode != code.toLong() || archiveCode <= BuildConfig.VERSION_CODE) return false
        val installed = try {
            signatures(manager.getPackageInfo(context.packageName, flags))
        } catch (_: PackageManager.NameNotFoundException) {
            null
        }
        val incoming = signatures(archive)
        return installed == null || incoming == null || installed == incoming
    }

    private fun fetch(http: OkHttpClient, url: String, target: File): Boolean {
        val part = File(target.path + ".part")
        part.delete()
        return try {
            http.newCall(Request.Builder().url(url).header("Cache-Control", "no-cache").build()).execute().use { response ->
                val body = response.body
                if (!response.isSuccessful || body == null) return@use false
                val total = body.contentLength()
                part.outputStream().use { out ->
                    val input = body.byteStream()
                    val buffer = ByteArray(64 * 1024)
                    var done = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        out.write(buffer, 0, read)
                        done += read
                        if (total > 0) progress = done.toFloat() / total
                    }
                }
                if (total > 0 && part.length() != total) return@use false
                target.delete()
                part.renameTo(target)
            }
        } catch (_: IOException) {
            false
        } finally {
            part.delete()
        }
    }

    suspend fun start(context: Context, http: OkHttpClient) {
        val release = latest
        if (fromPlayStore(context) || release == null || release.downloadUrl.isEmpty()) {
            openPlayStore(context)
            return
        }
        val file = updateFile(context, release.code)
        if (download == DownloadState.Ready && readyCode == release.code) {
            if (withContext(Dispatchers.IO) { verified(context, file, release.code) }) {
                install(context)
                return
            }
            file.delete()
        }
        if (download == DownloadState.Downloading || download == DownloadState.Installing) return
        download = DownloadState.Downloading
        progress = 0f
        problem = ""
        val ok = withContext(Dispatchers.IO) {
            clearOldFiles(context, release.code)
            if (verified(context, file, release.code)) return@withContext true
            file.delete()
            repeat(DOWNLOAD_TRIES) { attempt ->
                val separator = if (release.downloadUrl.contains('?')) '&' else '?'
                val url = "${release.downloadUrl}${separator}try=${attempt + 1}-${System.currentTimeMillis()}"
                if (fetch(http, url, file) && verified(context, file, release.code)) return@withContext true
                file.delete()
            }
            false
        }
        readyCode = if (ok) release.code else 0
        download = if (ok) DownloadState.Ready else DownloadState.Failed
        if (!ok) report(context, "Download failed. Check your connection.")
        if (ok) install(context)
    }

    private fun freeBytes(context: Context): Long =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val storage = context.getSystemService(StorageManager::class.java)
            storage.getAllocatableBytes(storage.getUuidForPath(context.cacheDir))
        } else {
            context.cacheDir.usableSpace
        }

    private fun stage(context: Context, file: File): String? {
        val needed = file.length() * 2
        val free = try { freeBytes(context) } catch (_: IOException) { 0L }
        if (free < needed) {
            val missing = (needed - free + 1024 * 1024 - 1) / (1024 * 1024)
            return "Not enough storage. Free about ${maxOf(missing, 1)} MB on your phone and try again."
        }
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        params.setSize(file.length())
        val id = try { installer.createSession(params) } catch (_: IOException) { return "Could not start the install. Try again." }
        try {
            installer.openSession(id).use { session ->
                file.inputStream().use { input ->
                    session.openWrite("civenth.apk", 0, file.length()).use { output ->
                        input.copyTo(output, 64 * 1024)
                        session.fsync(output)
                    }
                }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                val result = PendingIntent.getBroadcast(context, id, Intent(context, UpdateResult::class.java), flags)
                session.commit(result.intentSender)
            }
        } catch (e: Exception) {
            installer.abandonSession(id)
            return if (e is IOException && freeBytes(context) < needed) "Not enough storage. Free some space on your phone and try again."
            else "Could not install the update. Try again."
        }
        return null
    }

    internal fun finished(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
            context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        }
        scope.launch {
            if (status == PackageInstaller.STATUS_SUCCESS) return@launch
            download = DownloadState.Ready
            report(context, when (status) {
                PackageInstaller.STATUS_FAILURE_ABORTED -> ""
                PackageInstaller.STATUS_FAILURE_STORAGE -> "Not enough storage. Free some space on your phone and try again."
                PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
                    "This update cannot replace the Civenth app on this phone."
                PackageInstaller.STATUS_FAILURE_BLOCKED -> "This phone blocked the install. Allow Civenth to install apps and try again."
                else -> "Could not install the update. Try again."
            })
        }
    }

    suspend fun install(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val settings = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(settings)
            return
        }
        val file = updateFile(context, readyCode)
        if (readyCode == 0 || !file.isFile) {
            download = DownloadState.Idle
            return
        }
        download = DownloadState.Installing
        problem = ""
        val failure = withContext(Dispatchers.IO) { stage(context, file) }
        download = DownloadState.Ready
        if (failure != null) report(context, failure)
    }
}

class UpdateResult : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        AppUpdate.finished(context, intent)
    }
}
