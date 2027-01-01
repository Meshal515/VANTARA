package com.vantara.verification

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.webkit.WebViewCompat
import eu.kanade.tachiyomi.network.interceptor.looksLikeBrowserVerification
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Runs in single-process MULTI_PROFILE isolated profile; never touches Capacitor's "Default" profile. */
class VerificationActivity : Activity() {
    override fun attachBaseContext(base: android.content.Context) = super.attachBaseContext(com.vantara.visitor.VisitorMode.wrap(base))

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private var browser: WebView? = null
    private var endpoint: VerificationPolicy.Endpoint? = null
    private var targetUrl = ""
    private var resolvedUserAgent = ""
    private var token = ""
    private var initialClearance: String? = null
    private var runtimeProfile: String? = null
    private var scopeSnapshot: ScopeSnapshot? = null
    private var selectedCookies: CookieManager? = null
    private var completed = false
    private val network by lazy { VerificationNetwork(applicationContext) }
    /** وصلت الصفحة الموقع نفسه مرة: فشل بعدها ليس حجبًا. */
    private var landed = false
    private var rerouting = false
    /** The user decides when the site has what it asked for; nothing on the page is read as proof. */
    private var siteSession = false
    private var resumed = false
    private var navigations = 0
    private var deadline = 0L
    @Volatile private var landedSameSiteAt = 0L
    @Volatile private var lastEngineConfirmAt = 0L
    private val engineConfirming = AtomicBoolean(false)
    private val timeout = Runnable { complete("failed", "timeout") }
    private val poll = object : Runnable {
        override fun run() {
            if (completed || !resumed) return
            val snap = scopeSnapshot
            if (snap != null && !VantaraProfiles.isScopeCurrent(snap)) {
                complete("cancelled", "account_switched")
                return
            }
            if (siteSession) { main.postDelayed(this, 500); return }
            val current = endpoint ?: return
            val clearance = VerificationPolicy.clearance(selectedCookies?.getCookie(current.origin + "/"))
            if (clearance != null && clearance != initialClearance) {
                try { selectedCookies?.flush() } catch (_: RuntimeException) { complete("failed", "cookie_store_unavailable"); return }
                complete("verified", null, clearance, engineVerified = false)
                return
            }
            val now = SystemClock.elapsedRealtime()
            if (now >= deadline) {
                complete("failed", "timeout")
                return
            }
            // للحمايات غير القائمة على cf_clearance (مثل DDoS-Guard أو Sucuri أو كوكي جلسة الموقع):
            // لا نكتفي أبداً باختفاء التحدي من DOM؛ نثبت نجاح الطلب الأصلي فعليًا عبر OkHttp بنفس ملف الكوكيز وUser-Agent.
            if (landedSameSiteAt > 0L && now - lastEngineConfirmAt >= ENGINE_CONFIRM_INTERVAL_MS && engineConfirming.compareAndSet(false, true)) {
                lastEngineConfirmAt = now
                val cookies = selectedCookies
                val ua = resolvedUserAgent
                val url = targetUrl
                worker.execute {
                    val ok = try {
                        if (snap != null && !VantaraProfiles.isScopeCurrent(snap)) {
                            false
                        } else if (cookies != null) {
                            confirmEngineRequest(current, url, ua, cookies)
                        } else {
                            false
                        }
                    } catch (_: Throwable) {
                        false
                    } finally {
                        engineConfirming.set(false)
                    }
                    if (ok && !completed) {
                        main.post {
                            if (completed) return@post
                            if (snap != null && !VantaraProfiles.isScopeCurrent(snap)) {
                                complete("cancelled", "account_switched")
                                return@post
                            }
                            try { selectedCookies?.flush() } catch (_: RuntimeException) { complete("failed", "cookie_store_unavailable"); return@post }
                            val latestClearance = VerificationPolicy.clearance(selectedCookies?.getCookie(current.origin + "/"))
                            complete("verified", null, latestClearance, engineVerified = true)
                        }
                    }
                }
            }
            main.postDelayed(this, 500)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        VantaraProfiles.hydrate(this)
        val liveSnapshot = VantaraProfiles.currentScopeSnapshot()
        val requestedEpoch = intent.getLongExtra("scopeEpoch", -1L)
        val requestedScope = intent.getStringExtra("accountScope")
        if (requestedEpoch >= 0L && (!requestedScope.isNullOrBlank()) &&
            (liveSnapshot.epoch != requestedEpoch || liveSnapshot.scope != requestedScope)) {
            complete("cancelled", "account_switched"); return
        }
        scopeSnapshot = liveSnapshot
        targetUrl = intent.getStringExtra("url").orEmpty()
        endpoint = VerificationPolicy.endpoint(targetUrl)
        token = intent.getStringExtra("token").orEmpty()
        runtimeProfile = intent.getStringExtra("runtimeProfile")
        siteSession = intent.getStringExtra("kind") == VerificationLedger.SITE_SESSION
        if (runtimeProfile?.matches(Regex("runtime_[0-9a-f]{64}")) == false) {
            complete("failed", "invalid_endpoint"); return
        }
        val current = endpoint
        if (current == null || current.host != intent.getStringExtra("host") || current.origin != intent.getStringExtra("origin") || token.length !in 1..100) {
            complete("failed", "invalid_endpoint"); return
        }
        // Require Chromium MULTI_PROFILE so verification is strictly isolated from Capacitor's "Default" profile.
        if (!VantaraProfiles.multiProfileSupported()) {
            complete("failed", "unsupported_profile"); return
        }
        // Recreating the Activity cannot restart a cancelled/rotated challenge.
        if (savedInstanceState != null) { complete("cancelled", "interrupted"); return }
        deadline = SystemClock.elapsedRealtime() + SESSION_MS
        // «الموقع يطلب خطوة»: يكتب بريده وينتظر رمزًا، وهو من يقول «تم». كانت تُغلق في وجهه بعد ثلاث دقائق
        if (!siteSession) main.postDelayed(timeout, SESSION_MS)
        showHeader(current)
        worker.execute {
            val safe = VerificationPolicy.publicDns(current.host)
            main.post {
                if (!completed && !isFinishing && !isDestroyed) {
                    if (safe) createBrowser() else reroute("unsafe_endpoint")
                }
            }
        }
    }

    /** الصفحة لم تصل الموقع على هذه الشبكة: مرة واحدة عبر مسار المحرك، وإلا فالسبب الحقيقي (VerificationNetwork). */
    private fun reroute(reason: String) {
        val current = endpoint ?: return
        if (completed || rerouting) return
        rerouting = true
        val reached = landed
        worker.execute {
            val next = network.next(current.host, reached)
            main.post {
                if (completed || isFinishing || isDestroyed) { network.close(); return@post }
                if (next == VerificationRoute.ENGINE_ROUTE) {
                    releaseBrowser()
                    val applied = network.apply(mainExecutor) {
                        rerouting = false
                        if (!completed && !isFinishing && !isDestroyed) createBrowser()
                    }
                    if (!applied) complete("failed", "network_blocked")
                } else complete("failed", if (next == VerificationRoute.BLOCKED) "network_blocked" else reason)
            }
        }
    }

    private fun showHeader(current: VerificationPolicy.Endpoint) {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
        }
        val header = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(dp(12), dp(8), dp(12), dp(8)) }
        header.addView(Button(this).apply { text = "رجوع / إلغاء"; setOnClickListener { complete("cancelled", "user_cancelled") } })
        header.addView(TextView(this).apply {
            text = "تحقق المصدر: ${intent.getStringExtra("sourceName").orEmpty().take(100)}\n${current.host}"
            setTextColor(Color.BLACK); textSize = 15f; setPadding(dp(12), 0, 0, 0)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (siteSession) header.addView(Button(this).apply { text = "تم"; setOnClickListener { sessionDone() } })
        container.addView(header)
        container.addView(TextView(this).apply {
            text = if (siteSession) "أكمل ما يطلبه الموقع في صفحته، ثم اضغط «تم»." else "أكمل التحقق في صفحة المصدر. ستعود تلقائيًا عند نجاحه."
            setTextColor(Color.DKGRAY); setPadding(dp(16), dp(4), dp(16), dp(8))
        })
        setContentView(container)
    }

    private fun sessionDone() {
        try { selectedCookies?.flush() } catch (_: RuntimeException) { complete("failed", "cookie_store_unavailable"); return }
        if (browser != null) complete("verified", null, engineVerified = true)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createBrowser() {
        val current = endpoint ?: return
        val snap = scopeSnapshot
        if (snap != null && !VantaraProfiles.isScopeCurrent(snap)) {
            complete("cancelled", "account_switched"); return
        }
        try {
            val view = WebView(this)
            browser = view
            // Every verification WebView runs inside an account-scoped isolated Chromium profile
            // (never "Default"), shared directly with OkHttp/HttpBroker with zero manual cookie copying.
            val expectedProfile = runtimeProfile ?: VantaraProfiles.tachiyomiProfileName(snap?.scope ?: VantaraProfiles.activeAccountScope())
            val targetProfile = runtimeProfile ?: VantaraProfiles.tachiyomiProfileName()
            if (targetProfile != expectedProfile || (snap != null && !VantaraProfiles.isScopeCurrent(snap))) {
                complete("cancelled", "account_switched")
                return
            }
            WebViewCompat.setProfile(view, targetProfile)
            VantaraProfiles.verifyWebViewProfile(view, targetProfile, snap?.scope ?: VantaraProfiles.activeAccountScope())
            val cookies = WebViewCompat.getProfile(view).cookieManager
            selectedCookies = cookies

            // Only clear stale cf_clearance when Cloudflare already rejected the previous clearance;
            // leave all site login/session cookies untouched.
            val originUrl = current.origin + "/"
            val kind = intent.getStringExtra("kind").orEmpty()
            if (kind != "browser_verify" && !siteSession) {
                val registrable = VerificationPolicy.registrableOf(current.host)
                cookies.setCookie(originUrl, "cf_clearance=; Path=/; Max-Age=0")
                if (registrable != null) {
                    cookies.setCookie(originUrl, "cf_clearance=; Domain=.$registrable; Path=/; Max-Age=0")
                }
                cookies.flush()
            }

            initialClearance = VerificationPolicy.clearance(cookies.getCookie(originUrl))
            val resolvedUa = intent.getStringExtra("userAgent")
                ?.takeIf { it.isNotBlank() && it.length <= 1024 }
                ?: VantaraProfiles.cleanChromeUserAgent(this)
            resolvedUserAgent = resolvedUa
            view.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false)
                userAgentString = resolvedUa
                VantaraProfiles.alignUserAgentMetadata(this, resolvedUa)
            }
            // Third-party cookies are required by Cloudflare Turnstile widgets inside the isolated profile.
            cookies.apply { setAcceptCookie(true); setAcceptThirdPartyCookies(view, true) }
            view.webViewClient = object : WebViewClient() {
                private var pageFailed = false
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (!request.isForMainFrame) return false
                    val target = VerificationPolicy.endpoint(request.url.toString())
                    // On the site's own page a link out of it is only refused: it must not end what the user is doing
                    if (siteSession && landed) return !VerificationPolicy.isAllowedVerificationNavigation(current, target)
                    val blocked = !VerificationPolicy.isAllowedVerificationNavigation(current, target) || ++navigations > 30
                    if (blocked) { if (landed) complete("failed", "navigation_blocked") else reroute("navigation_blocked") }
                    return blocked
                }
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    val target = VerificationPolicy.endpoint(request.url.toString())
                    if (target == null || (if (network.viaEngine) !network.reaches(target.host) else !VerificationPolicy.publicDns(target.host))) {
                        if (request.isForMainFrame) main.post { complete("failed", "unsafe_endpoint") }
                        return WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                    }
                    return null
                }
                override fun onPageStarted(view: WebView, url: String?, icon: android.graphics.Bitmap?) {
                    landedSameSiteAt = 0L
                    val target = VerificationPolicy.endpoint(url.orEmpty())
                    if (!VerificationPolicy.isAllowedVerificationNavigation(current, target)) {
                        // قبل أن يظهر الموقع مرة: صفحة حجب من المزوّد على نطاق آخر، لا انتقال من الموقع
                        if (!landed) reroute("navigation_blocked")
                        else if (siteSession) view.stopLoading() else complete("failed", "navigation_blocked")
                    }
                }
                override fun onPageFinished(view: WebView, url: String?) {
                    if (completed) return
                    val target = VerificationPolicy.endpoint(url.orEmpty())
                    if (target != null && VerificationPolicy.sameSite(current, target)) {
                        landedSameSiteAt = SystemClock.elapsedRealtime()
                        if (!pageFailed) landed = true
                    }
                }
                override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                    // شهادة غير صالحة قبل ظهور الموقع: صفحة حجب من المزوّد غالبًا. لا تُقبل أبدًا، ومسار المحرك يفحصها بالشدة نفسها
                    if (!landed) { handler.cancel(); reroute("tls_error"); return }
                    // إعلان أو متتبّع داخل الصفحة بشهادة تالفة: يُمنع هو وحده. كان يُسقط التحقق كله بعد أن ظهر الموقع
                    val broken = VerificationPolicy.endpoint(error.url.orEmpty())
                    if (broken != null && !VerificationPolicy.sameSite(current, broken)) { handler.cancel(); return }
                    handler.cancel(); complete("failed", "tls_error")
                }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (!request.isForMainFrame) return
                    pageFailed = true
                    if (landed) complete("failed", "network_error") else reroute("network_error")
                }
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    // Claim and destroy only this isolated WebView; do not reload or kill any process.
                    complete("failed", "renderer_gone")
                    return true
                }
            }
            val root = (findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as LinearLayout)
            root.addView(view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
            view.loadUrl(targetUrl)
            if (resumed) main.post(poll)
        } catch (_: ProfileIsolationException) { complete("failed", "isolation_failed") }
        catch (_: RuntimeException) { complete("failed", "webview_unavailable") }
    }

    /**
     * يثبت نجاح الطلب الأصلي عبر محرك HTTP نفسه (OkHttp + نفس CookieManager المعزول للحساب + نفس User-Agent)
     * قبل إعلان التحقق مكتملًا لأي حماية لا تصدر cf_clearance.
     */
    private fun confirmEngineRequest(
        current: VerificationPolicy.Endpoint,
        url: String,
        userAgent: String,
        cookies: CookieManager,
    ): Boolean {
        runCatching { cookies.flush() }
        val profileJar = object : CookieJar {
            override fun saveFromResponse(url: HttpUrl, cookiesList: List<Cookie>) {
                val urlStr = url.toString()
                cookiesList.forEach { cookies.setCookie(urlStr, it.toString()) }
                runCatching { cookies.flush() }
            }
            override fun loadForRequest(url: HttpUrl): List<Cookie> {
                val raw = cookies.getCookie(url.toString()) ?: return emptyList()
                return raw.split("; ").mapNotNull { Cookie.parse(url, it) }
            }
        }
        val client = network.client(OkHttpClient.Builder())
            .cookieJar(profileJar)
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .build()

        var nextUrl = url
        for (hop in 0..4) {
            val ep = VerificationPolicy.endpoint(nextUrl) ?: return false
            if (!VerificationPolicy.sameSite(current, ep) || !network.reaches(ep.host)) return false
            val req = Request.Builder()
                .url(nextUrl)
                .header("User-Agent", userAgent)
                .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                .build()
            client.newCall(req).execute().use { res ->
                if (res.code in 300..399) {
                    val loc = res.header("Location") ?: return false
                    val resolved = res.request.url.resolve(loc)?.toString() ?: return false
                    nextUrl = resolved
                    return@use
                }
                if (!res.isSuccessful) return false
                if (res.header("cf-mitigated")?.equals("challenge", ignoreCase = true) == true) return false
                val contentType = res.header("Content-Type")
                val sample = runCatching { res.peekBody(32 * 1024L).string() }.getOrDefault("")
                if (looksLikeBrowserVerification(contentType, sample)) return false
                return true
            }
        }
        return false
    }

    private fun complete(state: String, reason: String?, clearance: String? = null, engineVerified: Boolean = false) {
        if (completed) return
        completed = true
        main.removeCallbacks(timeout); main.removeCallbacks(poll)
        val result = Intent().putExtra("host", endpoint?.host).putExtra("token", token).putExtra("state", state)
        if (reason != null) result.putExtra("reason", reason)
        if (state == "verified") {
            if (clearance != null) {
                result.putExtra("clearance", clearance)
                if (runtimeProfile != null) result.putExtra("cookieOrigin", endpoint?.origin)
            }
            if (engineVerified) {
                result.putExtra("engineVerified", true)
            }
        }
        setResult(if (state == "verified") RESULT_OK else RESULT_CANCELED, result)
        releaseBrowser()
        network.close()
        finish()
    }

    private fun releaseBrowser() {
        val view = browser ?: return
        browser = null
        (view.parent as? ViewGroup)?.removeView(view)
        // A dead renderer can throw from stopLoading; destruction must still run.
        runCatching { view.stopLoading() }
        runCatching { view.webViewClient = WebViewClient() }
        runCatching { view.destroy() }
    }
    override fun onResume() { super.onResume(); resumed = true; browser?.onResume(); if (browser != null && !completed) main.post(poll) }
    override fun onPause() { resumed = false; main.removeCallbacks(poll); browser?.onPause(); super.onPause() }
    @Deprecated("Activity back navigation")
    override fun onBackPressed() { complete("cancelled", "user_cancelled") }
    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        releaseBrowser()
        network.close()
        worker.shutdownNow()
        super.onDestroy()
    }
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
    companion object {
        private const val SESSION_MS = 180_000L
        private const val ENGINE_CONFIRM_INTERVAL_MS = 2_500L
    }
}
