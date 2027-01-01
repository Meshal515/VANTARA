package com.vantara.plugins

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.vantara.app.BuildConfig
import com.vantara.plugins.update.ApkCheck
import com.vantara.plugins.update.BundleFiles
import com.vantara.plugins.update.WebBundleState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

/**
 * التحديث، بطريقين:
 *
 * 1. **الواجهة** — أغلب التحديثات، تلقائيًا بلا سؤال:
 *    تنزل في الخلفية ← بصمتها (sha256) ← فكّ آمن ← `vantara-bundle.json`
 *    يطابق الإصدار وبصمة الكود الأصلي ← staged. تُعرض في الإقلاع التالي،
 *    وتبقى «تجربة» حتى تنادي الواجهة `healthy`. لم تنادِ خلال المهلة أو خلال
 *    إقلاعين ← رجوع تلقائي لآخر حزمة سليمة، أو للمدمجة في الـAPK.
 *    المنطق كله في [WebBundleState].
 *
 * 2. **الكود الأصلي** — APK، بزر «تثبيت»:
 *    تنزيل ← sha256 ← [ApkCheck]: نفس الحزمة، مفتاح VANTARA الرسمي، نفس
 *    مفتاح المثبّت، رقم أحدث ← `PackageInstaller` (جلسة رسمية). أندرويد يعرض
 *    تأكيده دائمًا؛ لا تثبيت صامت. يثبت فوق التطبيق فتبقى بياناته.
 *
 * `BuildConfig.VANTARA_NATIVE` بصمة كل ما يُبنى في الـAPK (يحسبها CI من
 * `tools/native-fingerprint.mjs`). حزمة واجهة لبصمة أخرى لا تُعرض أبدًا.
 */
@CapacitorPlugin(name = "AppUpdate")
class AppUpdatePlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val main = Handler(Looper.getMainLooper())
    /** تنزيل حزمة وتنظيف المجلدات لا يجتمعان: كان التنظيف يحذف حزمة تُفك الآن، وإصداران يتزاحمان على «الجاهزة». */
    private val webWork = Mutex()
    private val inFlight = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private val http by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(false)
            .build()
    }
    private lateinit var state: WebBundleState
    private var lastBoot: WebBundleState.Boot = WebBundleState.Boot.Nothing

    private val webRoot get() = File(context.filesDir, "web")

    override fun load() {
        instance = this
        state = stateFor(context)
        // يُنادى قبل أن يقرأ Capacitor مسار الواجهة (Bridge: registerAllPlugins
        // ثم loadWebView)، فالرجوع أو الترقية يسريان على هذا الإقلاع نفسه
        lastBoot = state.onBoot()
        (lastBoot as? WebBundleState.Boot.Trial)?.let { watch(it.version) }
        scope.launch { webWork.withLock { prune() } }
    }

    override fun handleOnDestroy() {
        main.removeCallbacksAndMessages(null)
        if (instance === this) instance = null
        scope.cancel()
    }

    /** مراقب: واجهة تجريبية لم تؤكد نفسها في المهلة ← رجوع فوري لا في الإقلاع القادم. */
    private fun watch(version: String) {
        main.postDelayed({
            if (!state.inTrial(version)) return@postDelayed
            val path = state.rollback()
            if (path.isEmpty()) bridge.setServerAssetPath("public") else bridge.setServerBasePath(path)
        }, WATCHDOG_MS)
    }

    @PluginMethod
    fun info(call: PluginCall) {
        val pm = context.packageManager
        val pkg = pm.getPackageInfo(context.packageName, 0)
        call.resolve(
            JSObject()
                .put("versionCode", PackageInfoCompat.getLongVersionCode(pkg))
                .put("versionName", pkg.versionName)
                .put("native", BuildConfig.VANTARA_NATIVE)
                .put("channel", if (BuildConfig.DEBUG) "debug" else "stable")
                // للبيانات القديمة: نسخة 0.0.3 تقارن هذا الرقم
                .put("nativeApi", NATIVE_API)
                .put("official", signerDigests(installedInfo()) == setOf(ApkCheck.STABLE_CERT_SHA256))
                // تشخيص فشل التحديث: اسم الحزمة وأول 12 حرفًا من بصمة التوقيع المثبت (تظهر في الإعدادات)
                .put("package", context.packageName)
                .put("signer", signerDigests(installedInfo()).sorted().joinToString(",") { it.take(12) })
                .put("staged", state.stagedVersion())
                .put("good", state.goodVersion())
                .put("bad", org.json.JSONArray(state.bad().toList()))
                .put("canInstall", pm.canRequestPackageInstalls()),
        )
    }

    /** البيان من رابط ثابت. من هنا لا من WebView: بلا CORS. */
    @PluginMethod
    fun manifest(call: PluginCall) {
        val url = httpsUrl(call) ?: return
        scope.launch {
            try {
                val body = http.newCall(Request.Builder().url(url).header("Cache-Control", "no-cache").build()).execute().use { res ->
                    require(res.isSuccessful) { "manifest HTTP ${res.code}" }
                    readBoundedUtf8(res.body, MAX_MANIFEST_BYTES)
                }
                call.resolve(JSObject().put("json", body))
            } catch (t: Throwable) {
                call.reject(t.message ?: "manifest failed")
            }
        }
    }

    /**
     * الواجهة المعروضة تعمل. الواجهة تناديها بعد أول شاشة.
     * `confirmed`: هذه أول مرة تُعتمد فيها هذه النسخة (تحدّثت للتوّ).
     */
    @PluginMethod
    fun healthy(call: PluginCall) {
        val version = call.getString("version") ?: ""
        val confirmed = state.healthy(version)
        if (confirmed) scope.launch { webWork.withLock { prune() } }
        val rolledBack = (lastBoot as? WebBundleState.Boot.RolledBack)?.version
        call.resolve(JSObject().put("confirmed", confirmed).put("rolledBack", rolledBack))
    }

    /** حزمة الواجهة: تنزيل ← بصمة ← فكّ آمن ← تطابق ← staged. لا تُعرض الآن. */
    @PluginMethod
    fun downloadWeb(call: PluginCall) {
        val url = httpsUrl(call) ?: return
        val sha = call.getString("sha256")?.lowercase() ?: return call.reject("sha256 required")
        // الإصدار اسم مجلد تحت web/: صيغة صارمة بلا «..»، والمجلد الناتج يجب أن يبقى داخل web/ (كان «..» يحذف
        // مجلد بيانات التطبيق كله عند deleteRecursively)
        val version = UpdateSources.safeVersion(call.getString("version")) ?: return call.reject("version required")
        if (!UpdateSources.inside(webRoot, File(webRoot, version))) return call.reject("bad version")
        if (BuildConfig.VANTARA_NATIVE == DEV) return call.reject("dev build")
        if (version in state.bad()) return call.reject("bad version")
        val lockKey = "web:$version"
        if (!inFlight.add(lockKey)) return call.reject("download already in progress")
        scope.launch {
            val staging = File(webRoot, "$version.partial")
            try { webWork.withLock {
                val zip = File(context.cacheDir, "updates/web-$version.zip").apply { parentFile?.mkdirs() }
                download(url, zip, sha)
                staging.deleteRecursively()
                staging.mkdirs()
                unzip(zip, staging)
                zip.delete()
                require(File(staging, "index.html").isFile) { "bundle has no index.html" }
                val meta = JSONObject(File(staging, BUNDLE_META).readText())
                require(meta.optString("version") == version) { "bundle version mismatch" }
                require(meta.optString("native") == BuildConfig.VANTARA_NATIVE) { "bundle built for other native code" }
                val target = File(webRoot, version)
                require(BundleFiles.place(staging, target)) { "could not place bundle" }
                require(state.stage(target.absolutePath, version, meta.optString("native"), call.getBoolean("userInitiated", false) == true)) { "not staged" }
                prune()
                call.resolve(JSObject().put("staged", version))
            } } catch (t: Throwable) {
                staging.deleteRecursively()
                call.reject(t.message ?: "web update failed")
            } finally {
                inFlight.remove(lockKey)
            }
        }
    }

    /** يعرض الحزمة الجاهزة الآن (رجوع من الخلفية بعد مدة). يعيد تحميل الصفحة. */
    @PluginMethod
    fun activate(call: PluginCall) {
        val promoted = state.promoteNow() ?: return call.resolve(JSObject().put("activated", false))
        call.resolve(JSObject().put("activated", true))
        main.post {
            bridge.setServerBasePath(promoted.first)
            watch(promoted.second)
        }
    }

    /** يدويًا من «النظام»: الرجوع للواجهة المدمجة في الـAPK. */
    @PluginMethod
    fun reset(call: PluginCall) {
        state.reset()
        call.resolve()
        main.post { bridge.setServerAssetPath("public") }
        scope.launch { webWork.withLock { prune() } }
    }

    /**
     * الـAPK. بلا إذن «تثبيت تطبيقات غير معروفة» يفتح إعداده ويرجع
     * `needsPermission`؛ الواجهة تكمل وحدها بعد الرجوع. نتيجة التثبيت تصل
     * حدثًا `installResult`.
     */
    @PluginMethod
    fun installApk(call: PluginCall) {
        val url = httpsUrl(call) ?: return
        val sha = call.getString("sha256")?.lowercase() ?: return call.reject("sha256 required")
        val pm = context.packageManager
        if (!pm.canRequestPackageInstalls()) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            // جهاز بلا هذه الشاشة (نظام معدّل أو جوال عمل): كان الضغط على «تثبيت» يُسقط التطبيق
            if (runCatching { context.startActivity(intent) }.isFailure) return call.reject("افتح إعدادات الجوال، ثم «تثبيت التطبيقات غير المعروفة»، واسمح لفانتارا", "no_permission_screen")
            return call.resolve(JSObject().put("needsPermission", true))
        }
        val lockKey = "apk"
        if (!inFlight.add(lockKey)) return call.reject("apk update already in progress")
        scope.launch {
            val apk = File(context.cacheDir, "updates/VANTARA.apk").apply { parentFile?.mkdirs() }
            try {
                download(url, apk, sha, maxBytes = MAX_APK_BYTES)
                val verdict = ApkCheck.verify(candidateInfo(apk), describe(installedInfo()))
                if (verdict != ApkCheck.Verdict.OK) {
                    apk.delete()
                    return@launch call.reject(verdict.name, verdict.name)
                }
                commitSession(apk)
                call.resolve(JSObject().put("started", true))
            } catch (t: Throwable) {
                call.reject(t.message ?: "apk update failed")
            } finally {
                // بعد نسخ الـAPK إلى جلسة PackageInstaller أو عند الفشل، نحذف الملف المؤقت فورًا حتى لا يشغل 80MB+ دائمًا
                runCatching { apk.delete() }
                inFlight.remove(lockKey)
            }
        }
    }

    private fun commitSession(apk: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            // صراحةً: أندرويد يعرض تأكيده دائمًا، حتى حين يسمح بغير ذلك
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
            }
        }
        val id = installer.createSession(params)
        try { installer.openSession(id).use { session ->
            session.openWrite("base.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out, 256 * 1024) }
                session.fsync(out)
            }
            val result = Intent(context, InstallResultReceiver::class.java).setPackage(context.packageName)
            // MUTABLE لازم: النظام يكتب الحالة داخل هذا الـIntent
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
            session.commit(PendingIntent.getBroadcast(context, id, result, flags).intentSender)
        } } catch (t: Throwable) {
            // جلسة لم تُسلَّم تبقى في النظام بحجم الـAPK كله
            runCatching { installer.abandonSession(id) }
            throw t
        }
    }

    internal fun onInstallResult(status: Int, message: String?) {
        val kind = when (status) {
            PackageInstaller.STATUS_SUCCESS -> "success"
            PackageInstaller.STATUS_FAILURE_ABORTED -> "cancelled"
            PackageInstaller.STATUS_FAILURE_STORAGE -> "storage"
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "conflict"
            else -> "failed"
        }
        notifyListeners("installResult", JSObject().put("status", kind).put("message", message ?: ""))
    }

    private fun installedInfo(): PackageInfo = context.packageManager.getPackageInfo(context.packageName, SIGNING_FLAGS)

    private fun candidateInfo(apk: File): ApkCheck.Apk? =
        context.packageManager.getPackageArchiveInfo(apk.absolutePath, SIGNING_FLAGS)?.let(::describe)

    private fun describe(info: PackageInfo) =
        ApkCheck.Apk(info.packageName, PackageInfoCompat.getLongVersionCode(info), signerDigests(info))

    @Suppress("DEPRECATION")
    private fun signerDigests(info: PackageInfo): Set<String> {
        val signers = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
            info.signingInfo!!.apkContentsSigners
        } else {
            info.signatures
        } ?: return emptySet()
        return signers.map { sha256(it.toByteArray()) }.toSet()
    }

    private fun httpsUrl(call: PluginCall): String? {
        // التحديثات من إصدارات المستودع الرسمي وحدها: الواجهة لا تختار مصدر حزمة تُشغَّل بعدها داخل التطبيق
        val url = call.getString("url")?.takeIf { UpdateSources.trusted(it) }
        if (url == null) call.reject("trusted update url required")
        return url
    }

    /** ما لا يلزم: غير الحالية والسابقة والجاهزة، بالإضافة إلى بقايا ملفات التنزيل المؤقتة. */
    private fun prune() {
        val keep = state.keep()
        webRoot.listFiles()?.filter { it.isDirectory && it.absolutePath !in keep }?.forEach { it.deleteRecursively() }
        val cutoff = System.currentTimeMillis() - 60 * 60_000L
        File(context.cacheDir, "updates").listFiles()?.filter { it.isFile && it.lastModified() < cutoff }?.forEach {
            runCatching { it.delete() }
        }
    }

    private fun download(url: String, out: File, sha: String, maxBytes: Long = MAX_WEB_ZIP_BYTES) {
        val digest = MessageDigest.getInstance("SHA-256")
        http.newCall(Request.Builder().url(url).build()).execute().use { res ->
            require(res.isSuccessful) { "download HTTP ${res.code}" }
            val total = res.body.contentLength()
            require(total <= maxBytes) { "download too large" }
            var received = 0L
            var lastEmit = 0L
            out.outputStream().use { sink ->
                res.body.byteStream().use { input ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        received += n
                        if (received > maxBytes) {
                            runCatching { out.delete() }
                            error("download exceeded size limit")
                        }
                        sink.write(buf, 0, n)
                        digest.update(buf, 0, n)
                        val now = System.currentTimeMillis()
                        if (now - lastEmit > 250) {
                            lastEmit = now
                            notifyListeners("progress", JSObject().put("received", received).put("total", total))
                        }
                    }
                }
            }
        }
        val actual = digest.digest().joinToString("") { "%02x".format(it) }
        if (actual != sha) {
            out.delete()
            error("sha256 mismatch")
        }
    }

    /** فكٌّ بلا خروج من المجلد (zip-slip) وبسقف حجم وعدد ملفات ضد zip-bomb. */
    private fun unzip(zip: File, into: File) {
        val base = into.canonicalPath + File.separator
        var entries = 0
        var totalBytes = 0L
        val buf = ByteArray(32 * 1024)
        ZipInputStream(zip.inputStream().buffered()).use { zin ->
            while (true) {
                val entry = zin.nextEntry ?: break
                entries += 1
                require(entries <= MAX_ZIP_ENTRIES) { "too many zip entries" }
                val file = File(into, entry.name)
                require(file.canonicalPath.startsWith(base)) { "bad entry ${entry.name}" }
                if (entry.isDirectory) {
                    file.mkdirs()
                } else {
                    file.parentFile?.mkdirs()
                    file.outputStream().use { out ->
                        while (true) {
                            val n = zin.read(buf)
                            if (n < 0) break
                            totalBytes += n
                            require(totalBytes <= MAX_UNZIP_BYTES) { "unzip exceeded size limit" }
                            out.write(buf, 0, n)
                        }
                    }
                }
                zin.closeEntry()
            }
        }
    }

    companion object {
        private const val MAX_APK_BYTES = 250L * 1024 * 1024
        private const val MAX_WEB_ZIP_BYTES = 50L * 1024 * 1024
        private const val MAX_UNZIP_BYTES = 100L * 1024 * 1024
        private const val MAX_ZIP_ENTRIES = 2_000
        /**
         * للبيانات القديمة فقط: نسخة 0.0.3 تعرض الـAPK حين يختلف هذا الرقم.
         * القرار الآن ببصمة `BuildConfig.VANTARA_NATIVE`، فلا يُرفع باليد.
         */
        const val NATIVE_API = 2
        const val DEV = "dev"
        const val BUNDLE_META = "vantara-bundle.json"
        private const val WATCHDOG_MS = 20_000L
        private const val PREFS = "VantaraWebUpdate"
        private const val CAP_PREFS = "CapWebViewSettings"
        internal const val MAX_MANIFEST_BYTES = 2L * 1024 * 1024

        internal fun readBoundedUtf8(body: okhttp3.ResponseBody, maxBytes: Long): String {
            require(body.contentLength() <= maxBytes) { "manifest too large" }
            val buf = okio.Buffer()
            val src = body.source()
            while (src.read(buf, minOf(8192L, maxBytes + 1L - buf.size)) != -1L) {
                require(buf.size <= maxBytes) { "manifest exceeded size limit" }
            }
            return buf.readUtf8()
        }

        @Suppress("DEPRECATION")
        private val SIGNING_FLAGS =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

        @Volatile internal var instance: AppUpdatePlugin? = null

        fun sha256(bytes: ByteArray): String =
            MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

        private fun stateFor(context: Context): WebBundleState {
            fun prefs(name: String) = context.getSharedPreferences(name, Context.MODE_PRIVATE).let { p ->
                object : WebBundleState.KeyValue {
                    override fun get(key: String) = p.getString(key, null)
                    // commit لا apply: الإقلاع التالي قد يكون بعد انهيار
                    override fun put(key: String, value: String?) {
                        p.edit().apply { if (value == null) remove(key) else putString(key, value) }.commit()
                    }
                }
            }
            return WebBundleState(prefs(PREFS), prefs(CAP_PREFS), { File(it, "index.html").isFile }, BuildConfig.VANTARA_NATIVE, BuildConfig.VERSION_NAME)
        }
    }
}

/** مصدر التحديث واسم مجلد الحزمة: قاعدة واحدة يفحصها اختبار force-update.test.js نصًا. */
internal object UpdateSources {
    private val TRUSTED = Regex("^https://github\\.com/(?:vu1a|meshal515)/vantara/releases/(download|latest/download)/[^?#\\s]+$", RegexOption.IGNORE_CASE)
    private val VERSION = Regex("^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$")

    fun trusted(url: String?): Boolean = url != null && TRUSTED.matches(url) && !url.contains("..")

    fun safeVersion(raw: String?): String? = raw?.trim()?.takeIf { VERSION.matches(it) && !it.contains("..") }

    fun inside(root: File, child: File): Boolean {
        val base = root.canonicalFile
        val target = child.canonicalFile
        return target.parentFile == base
    }
}
