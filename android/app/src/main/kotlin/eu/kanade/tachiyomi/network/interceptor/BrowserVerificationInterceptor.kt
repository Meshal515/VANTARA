package eu.kanade.tachiyomi.network.interceptor

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import com.vantara.verification.ProfileIsolationException
import com.vantara.verification.ScopeSnapshot
import com.vantara.verification.VantaraProfiles
import okhttp3.Call
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.ReentrantLock

class BrowserVerificationException(message: String) : IOException(message)

internal enum class BrowserVerifyState {
    SOLVED,
    CHALLENGE_PERSISTED,
    TRANSIENT_ERROR,
    ISOLATION_FAILED,
}

/**
 * Pure outcome classifier for hidden WebView browser verification.
 *
 * Rules:
 * 1. Renderer crash, network error, main-frame HTTP >= 400, call cancellation, or account switch
 *    ALWAYS yields [BrowserVerifyState.TRANSIENT_ERROR] — even if a verification shell was previously seen.
 * 2. [BrowserVerifyState.SOLVED] requires live proof of a real non-error document (`"ok"`),
 *    never merely the absence of verification phrases on a blank or Chrome error page.
 * 3. [BrowserVerifyState.CHALLENGE_PERSISTED] requires live confirmation that the verification shell
 *    (`"wait"`) is still active at completion with zero transient/error flags.
 */
internal fun classifyBrowserVerificationOutcome(
    lastDomState: String,
    rendererGone: Boolean,
    networkError: Boolean,
    httpError: Boolean,
    cancelled: Boolean,
    scopeChanged: Boolean,
    isolationFailed: Boolean = false,
): BrowserVerifyState = when {
    isolationFailed -> BrowserVerifyState.ISOLATION_FAILED
    rendererGone || networkError || httpError || cancelled || scopeChanged -> BrowserVerifyState.TRANSIENT_ERROR
    lastDomState == "ok" -> BrowserVerifyState.SOLVED
    lastDomState == "wait" -> BrowserVerifyState.CHALLENGE_PERSISTED
    else -> BrowserVerifyState.TRANSIENT_ERROR
}

fun looksLikeBrowserVerification(contentType: String?, html: String): Boolean {
    if (contentType?.contains("text/html", ignoreCase = true) != true) return false
    val text = html.lowercase()
    return (
        "<title>one moment, please...</title>" in text &&
            "please wait while your request is being verified" in text
        ) || (
        "checking your browser" in text && "javascript" in text
        )
}

/**
 * Solves HTTP-200 JavaScript verification shells for compatible sources.
 */
class BrowserVerificationInterceptor(
    private val context: Context,
    private val defaultUserAgentProvider: () -> String,
) : Interceptor {

    private val handler: Handler by lazy { Handler(Looper.getMainLooper()) }

    init {
        ensureScopeListenerRegistered()
    }

    private fun proceedScoped(chain: Interceptor.Chain, request: Request, scopeSnapshot: ScopeSnapshot): Response {
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            throw IOException("Account scope changed before browser verification request for ${request.url.host}")
        }
        val response = eu.kanade.tachiyomi.network.AndroidCookieJar.withRequestScope(scopeSnapshot) {
            chain.proceed(request)
        }
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            response.close()
            throw IOException("Account scope changed during browser verification request for ${request.url.host}")
        }
        return response
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val scopeSnapshot = VantaraProfiles.currentScopeSnapshot()
        val response = proceedScoped(chain, request, scopeSnapshot)
        if (!response.isVerificationShell(request)) return response
        response.close()

        val host = request.url.host.lowercase()
        val handle = hostLocks.acquireHandle(host)
        val deadlineMs = System.currentTimeMillis() + OP_DEADLINE_MS
        try {
            val hostLock = handle.lock
            if (!lockCancellable(hostLock, chain.call(), scopeSnapshot, deadlineMs)) {
                throw IOException("browser verification wait cancelled or timed out for ${request.url.host}")
            }
            try {
                if (chain.call().isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    throw IOException("browser verification aborted before solve for ${request.url.host}")
                }
                val now = System.currentTimeMillis()
                val lastAt = solvedAtByHost[host] ?: 0L
                val recentlySolved = lastAt > 0L && now - lastAt < RECENT_SOLVE_MS

                if (!recentlySolved) {
                    when (solveInWebView(request, scopeSnapshot, chain.call(), deadlineMs)) {
                        BrowserVerifyState.SOLVED -> {
                            if (VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                                solvedAtByHost[host] = System.currentTimeMillis()
                            }
                        }
                        BrowserVerifyState.ISOLATION_FAILED ->
                            throw ProfileIsolationException("browser verification isolation failed for ${request.url.host}")
                        BrowserVerifyState.TRANSIENT_ERROR ->
                            throw IOException("browser verification timed out or failed transiently for ${request.url.host}")
                        BrowserVerifyState.CHALLENGE_PERSISTED ->
                            throw verificationRequired(request, scopeSnapshot, "browser verification did not clear for ${request.url.host}")
                    }
                }

                if (chain.call().isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    throw IOException("browser verification aborted before retry for ${request.url.host}")
                }

                val retry = proceedScoped(chain, request, scopeSnapshot)
                if (!retry.isVerificationShell(request)) return retry
                retry.close()

                // A stale/host-specific cookie may have survived the first attempt.
                // Give one fresh browser solve within the remaining deadline before declaring unsolved.
                solvedAtByHost.remove(host)
                val secondState = solveInWebView(request, scopeSnapshot, chain.call(), deadlineMs)
                when (secondState) {
                    BrowserVerifyState.SOLVED -> {
                        if (VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                            solvedAtByHost[host] = System.currentTimeMillis()
                        }
                        val finalRetry = proceedScoped(chain, request, scopeSnapshot)
                        if (!finalRetry.isVerificationShell(request)) return finalRetry
                        finalRetry.close()
                        // WebView reported real doc yet OkHttp still got the shell -> likely cookie/UA mismatch or human gate
                        throw verificationRequired(request, scopeSnapshot, "browser verification page persisted after retry for ${request.url.host}")
                    }
                    BrowserVerifyState.ISOLATION_FAILED ->
                        throw ProfileIsolationException("browser verification retry isolation failed for ${request.url.host}")
                    BrowserVerifyState.TRANSIENT_ERROR ->
                        throw IOException("browser verification retry timed out or failed transiently for ${request.url.host}")
                    BrowserVerifyState.CHALLENGE_PERSISTED ->
                        throw verificationRequired(request, scopeSnapshot, "browser verification page persisted for ${request.url.host}")
                }
            } finally {
                hostLock.unlock()
            }
        } finally {
            hostLocks.releaseHandle(handle)
        }
    }

    private fun lockCancellable(
        lock: ReentrantLock,
        call: Call,
        scopeSnapshot: ScopeSnapshot,
        deadlineMs: Long,
    ): Boolean {
        while (true) {
            if (call.isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) return false
            val remaining = deadlineMs - System.currentTimeMillis()
            if (remaining <= 0L) return false
            try {
                if (lock.tryLock(minOf(remaining, LOCK_POLL_MS), TimeUnit.MILLISECONDS)) return true
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return false
            }
        }
    }

    private fun verificationRequired(request: Request, scopeSnapshot: ScopeSnapshot, message: String): BrowserVerificationException {
        if (VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            runCatching {
                SourceVerificationRequests.require(request.url, request.header("User-Agent") ?: defaultUserAgentProvider())
            }
        }
        return BrowserVerificationException(message)
    }

    private fun Response.isVerificationShell(request: Request): Boolean {
        if (!isSuccessful) return false
        if (request.method != "GET" && request.method != "HEAD") return false
        val contentType = header("Content-Type")
        if (contentType?.contains("text/html", ignoreCase = true) != true) return false
        return looksLikeBrowserVerification(
            contentType,
            peekBody(MAX_SAMPLE_BYTES).string(),
        )
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun solveInWebView(
        request: Request,
        scopeSnapshot: ScopeSnapshot,
        call: Call,
        deadlineMs: Long,
    ): BrowserVerifyState {
        if (call.isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            return BrowserVerifyState.TRANSIENT_ERROR
        }
        // مواقع كثيرة تطلب التحقق معًا (بحث في كل المصادر): متصفحان على الأكثر، والباقي ينتظر دوره
        if (!acquireSlot(call, scopeSnapshot, deadlineMs)) return BrowserVerifyState.TRANSIENT_ERROR
        try {
            return solveWithSlot(request, scopeSnapshot, call, deadlineMs)
        } finally {
            webViewSlots.release()
        }
    }

    private fun acquireSlot(call: Call, scopeSnapshot: ScopeSnapshot, deadlineMs: Long): Boolean {
        while (!call.isCanceled() && VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            val left = deadlineMs - System.currentTimeMillis()
            if (left <= 0) return false
            if (webViewSlots.tryAcquire(minOf(left, LOCK_POLL_MS), java.util.concurrent.TimeUnit.MILLISECONDS)) return true
        }
        return false
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun solveWithSlot(
        request: Request,
        scopeSnapshot: ScopeSnapshot,
        call: Call,
        deadlineMs: Long,
    ): BrowserVerifyState {
        val latch = CountDownLatch(1)
        val lastDomState = AtomicReference("")
        val rendererGone = AtomicBoolean(false)
        val networkError = AtomicBoolean(false)
        val httpError = AtomicBoolean(false)
        val isolationFailed = AtomicBoolean(false)
        val active = AtomicBoolean(true)
        val webView = AtomicReference<WebView?>(null)
        val userAgent = request.header("User-Agent") ?: defaultUserAgentProvider()

        try {
            handler.post {
                if (!active.get() || call.isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    latch.countDown()
                    return@post
                }
                val activity = WebViewActivityHolder.get()
                if (activity == null) {
                    latch.countDown()
                    return@post
                }
                val view = try {
                    WebView(activity)
                } catch (_: RuntimeException) {
                    latch.countDown()
                    return@post
                }
                val cookieStore = try {
                    val expectedProfile = VantaraProfiles.tachiyomiProfileName(scopeSnapshot.scope)
                    val targetProfile = VantaraProfiles.tachiyomiProfileName()
                    if (targetProfile != expectedProfile || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                        throw ProfileIsolationException("Account scope changed during BrowserVerification setup")
                    }
                    if (VantaraProfiles.multiProfileSupported()) {
                        // Fail-closed: NEVER swallow WebViewCompat.setProfile failures!
                        WebViewCompat.setProfile(view, targetProfile)
                        VantaraProfiles.verifyWebViewProfile(view, targetProfile, scopeSnapshot.scope)
                    } else {
                        VantaraProfiles.tachiyomiCookieManager(scopeSnapshot.scope)
                    }
                } catch (_: ProfileIsolationException) {
                    runCatching { view.destroy() }
                    isolationFailed.set(true)
                    latch.countDown()
                    return@post
                } catch (_: Throwable) {
                    runCatching { view.destroy() }
                    isolationFailed.set(true)
                    latch.countDown()
                    return@post
                }

                com.vantara.web.SourcePages.calm(view)
                webView.set(view)
                if (!active.get() || call.isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    destroyOnMain(webView.getAndSet(null))
                    latch.countDown()
                    return@post
                }
                @Suppress("DEPRECATION")
                view.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    databaseEnabled = true
                    allowFileAccess = false
                    allowContentAccess = false
                    userAgentString = userAgent
                    VantaraProfiles.alignUserAgentMetadata(this, userAgent)
                }
                cookieStore.apply {
                    setAcceptCookie(true)
                    setAcceptThirdPartyCookies(view, true)
                }
                (activity.window?.decorView as? ViewGroup)?.let { decor ->
                    view.layoutParams = ViewGroup.LayoutParams(1, 1)
                    view.alpha = 0f
                    decor.addView(view)
                }

                view.webViewClient = object : WebViewClient() {
                    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                        if (!active.get()) return
                        // Fresh navigation resets transient error flags for this load.
                        networkError.set(false)
                        httpError.set(false)
                    }

                    override fun onReceivedError(
                        view: WebView,
                        req: WebResourceRequest,
                        error: WebResourceError,
                    ) {
                        if (!req.isForMainFrame || !active.get()) return
                        networkError.set(true)
                        lastDomState.set("error")
                        latch.countDown()
                    }

                    override fun onReceivedHttpError(
                        view: WebView,
                        req: WebResourceRequest,
                        errorResponse: WebResourceResponse,
                    ) {
                        if (!req.isForMainFrame || !active.get()) return
                        if (errorResponse.statusCode >= 400) {
                            httpError.set(true)
                            lastDomState.set("error")
                            latch.countDown()
                        }
                    }

                    override fun onPageFinished(view: WebView, url: String) {
                        if (!active.get()) return
                        if (networkError.get() || httpError.get() || rendererGone.get()) return
                        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                            latch.countDown()
                            return
                        }
                        view.evaluateJavascript(VERIFY_STATE_JS) { raw ->
                            if (!active.get()) return@evaluateJavascript
                            if (networkError.get() || httpError.get() || rendererGone.get()) return@evaluateJavascript
                            when (raw) {
                                "\"ok\"" -> {
                                    if (VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                                        try {
                                            VantaraProfiles.tachiyomiCookieManager().flush()
                                            lastDomState.set("ok")
                                        } catch (_: ProfileIsolationException) {
                                            isolationFailed.set(true)
                                        } catch (_: RuntimeException) {
                                            lastDomState.set("error")
                                        }
                                    }
                                    latch.countDown()
                                }
                                "\"wait\"" -> lastDomState.set("wait")
                                else -> lastDomState.set("empty")
                            }
                        }
                    }

                    override fun onRenderProcessGone(
                        view: WebView,
                        detail: RenderProcessGoneDetail,
                    ): Boolean {
                        rendererGone.set(true)
                        lastDomState.set("error")
                        webView.compareAndSet(view, null)
                        latch.countDown()
                        destroyOnMain(view)
                        return true
                    }
                }
                view.loadUrl(request.url.toString(), mapOf("User-Agent" to userAgent))
            }

            val solveEnd = minOf(deadlineMs, System.currentTimeMillis() + SOLVE_TIMEOUT_SEC * 1000L)
            while (latch.count > 0) {
                if (call.isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) break
                val rem = solveEnd - System.currentTimeMillis()
                if (rem <= 0L) break
                try {
                    if (latch.await(minOf(rem, LOCK_POLL_MS), TimeUnit.MILLISECONDS)) break
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
        } finally {
            active.set(false)
            destroyOnMain(webView.getAndSet(null))
        }

        return classifyBrowserVerificationOutcome(
            lastDomState = lastDomState.get(),
            rendererGone = rendererGone.get(),
            networkError = networkError.get(),
            httpError = httpError.get(),
            cancelled = call.isCanceled(),
            scopeChanged = !VantaraProfiles.isScopeCurrent(scopeSnapshot),
            isolationFailed = isolationFailed.get(),
        )
    }

    private fun destroyOnMain(view: WebView?) {
        handler.post {
            view?.let {
                (it.parent as? ViewGroup)?.removeView(it)
                runCatching { it.stopLoading() }
                runCatching { it.webViewClient = WebViewClient() }
                runCatching { it.destroy() }
            }
        }
    }

    private class BoundedHostMap<V>(private val maxEntries: Int) {
        private val map = object : LinkedHashMap<String, V>(32, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, V>?): Boolean =
                size > maxEntries
        }

        operator fun get(key: String): V? = synchronized(map) { map[key] }
        operator fun set(key: String, value: V) { synchronized(map) { map[key] = value } }
        fun remove(key: String) { synchronized(map) { map.remove(key) } }
        fun clear() { synchronized(map) { map.clear() } }
        fun removeMatching(predicate: (String) -> Boolean) {
            synchronized(map) {
                val it = map.keys.iterator()
                while (it.hasNext()) {
                    if (predicate(it.next())) it.remove()
                }
            }
        }
    }

    companion object {
        private const val MAX_SAMPLE_BYTES = 64L * 1024L
        private const val SOLVE_TIMEOUT_SEC = 25L
        private const val OP_DEADLINE_MS = 35_000L
        private const val LOCK_POLL_MS = 150L
        private const val RECENT_SOLVE_MS = 60_000L
        private const val MAX_HOST_ENTRIES = 128
        private val webViewSlots = java.util.concurrent.Semaphore(2, true)

        private val scopeListenerRegistered = AtomicBoolean(false)
        private val solvedAtByHost = BoundedHostMap<Long>(MAX_HOST_ENTRIES)
        private val hostLocks = RefCountedHostLocks(MAX_HOST_ENTRIES)

        private fun ensureScopeListenerRegistered() {
            if (scopeListenerRegistered.compareAndSet(false, true)) {
                VantaraProfiles.onScopeChanged { _, _ -> solvedAtByHost.clear() }
            }
        }

        fun clearHost(host: String) {
            val h = host.trim().lowercase()
            if (h.isEmpty()) return
            solvedAtByHost.removeMatching { k -> k == h || k.endsWith(".$h") || h.endsWith(".$k") }
        }

        // Requires real http/https document with non-trivial body/DOM before returning "ok";
        // Chrome error pages, blank documents, and empty shells return "empty" instead of false "ok".
        private const val VERIFY_STATE_JS =
            "(function(){" +
                "var href=(location&&location.href)||'';" +
                "if(href.indexOf('http://')!==0&&href.indexOf('https://')!==0)return 'empty';" +
                "var t=(document.title||'').toLowerCase();" +
                "var b=((document.body&&document.body.innerText)||'').toLowerCase();" +
                "var wait=t.indexOf('one moment, please')>=0||" +
                "b.indexOf('please wait while your request is being verified')>=0||" +
                "(b.indexOf('checking your browser')>=0&&b.indexOf('javascript')>=0);" +
                "if(wait)return 'wait';" +
                "var hasContent=b.trim().length>=20||(document.body&&document.body.children&&document.body.children.length>=3);" +
                "return hasContent?'ok':'empty';" +
            "})()"
    }
}
