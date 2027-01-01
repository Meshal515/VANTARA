package com.vantara.anime.hosts

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import com.vantara.verification.ProfileIsolationException
import com.vantara.verification.ScopeSnapshot
import com.vantara.verification.VantaraProfiles
import eu.kanade.tachiyomi.network.interceptor.WebViewActivityHolder
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive

/**
 * متصفح مخفي يفتح صفحة سيرفر كما يفتحها متصفح، آخر حل بعد [Generic]. يلتقط
 * الرابط من ثلاث جهات، أيها أسبق:
 *  1. طلبات الشبكة ([WebViewClient.shouldInterceptRequest]).
 *  2. الصفحة نفسها كل ثانية: `performance` (يرى طلبات hls.js وعناصر الفيديو
 *     التي لا تمر أحيانًا باعتراض الطلبات)، `<video>`، قائمة jwplayer.
 *  3. HTML الصفحة بعد تنفيذ سكربتاتها، عبر [Generic].
 *
 * بحجم الشاشة خلف واجهة التطبيق وبشفافية كاملة: مشغّلات كثيرة لا تعمل في
 * نافذة 1×1. الكوكيز التي يضعها المشغّل تصل Media3 تلقائيًا: جرّة كوكيز OkHttp
 * هي [android.webkit.CookieManager] نفسه.
 */
class WebViewSniffer(
    private val context: Context,
    private val userAgent: () -> String,
    private val timeoutMs: Long = 25_000,
) : Sniffer {

    private val main = Handler(Looper.getMainLooper())
    private val json = Json { ignoreUnknownKeys = true }
    private val background = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** حلقة بستة سيرفرات لا تفتح ستة متصفحات معًا على جوال. */
    private val slots = Semaphore(2)

    override suspend fun sniff(url: String, referer: String?): Stream? = slots.withPermit { sniffNow(url, referer) }

    private suspend fun sniffNow(url: String, referer: String?): Stream? {
        if (!isAllowedUrl(url)) return null
        val scope = VantaraProfiles.currentScopeSnapshot()
        // `null` = المتصفح لم يُفتح أو سقط: السيرفر بلا نتيجة، لا إلغاء لبحث الحلقة كلها
        val found = CompletableDeferred<Stream?>()
        var view: WebView? = null
        var pollRef: Runnable? = null
        main.post {
            if (!found.isCompleted) {
                try {
                    val (v, p) = open(url, referer, found, scope)
                    view = v
                    pollRef = p
                } catch (_: Throwable) {
                    found.complete(null)
                }
            }
        }
        return try {
            withTimeoutOrNull(timeoutMs) { found.await() }
        } finally {
            found.cancel()
            main.post {
                pollRef?.let { main.removeCallbacks(it) }
                view?.let { v ->
                    (v.parent as? ViewGroup)?.removeView(v)
                    v.stopLoading()
                    v.destroy()
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(url: String, referer: String?, found: CompletableDeferred<Stream?>, scope: ScopeSnapshot): Pair<WebView, Runnable> {
        require(isAllowedUrl(url)) { "unsupported sniffer url scheme" }
        val activity = WebViewActivityHolder.get()
        val ua = userAgent()
        val view = WebView(activity ?: context)
        try {
            bindProfile(view, scope)
        } catch (t: Throwable) {
            runCatching { view.destroy() }
            throw t
        }
        com.vantara.web.SourcePages.calm(view)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            userAgentString = ua
        }
        // آخر صفحة رئيسية فتحها المشغّل (يُحدَّث على خيط الواجهة؛ `view.url` لا يُقرأ من خيط الشبكة)
        val mainUrl = java.util.concurrent.atomic.AtomicReference<String?>(url)
        fun take(u: String, pageUrl: String?) {
            if (found.isCompleted || !isMedia(u)) return
            val origin = pageUrl?.let { runCatching { java.net.URI(it) }.getOrNull() }?.let { "${it.scheme}://${it.host}" }
            val headers = buildMap {
                put("User-Agent", ua)
                origin?.let { put("Referer", pageUrl!!); put("Origin", it) }
            }
            found.complete(Stream(u, headers, null, "sniffed", page = mainUrl.get() ?: pageUrl))
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean =
                !isAllowedUrl(request.url?.toString())

            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? {
                val u = request.url.toString()
                if (!found.isCompleted && isMedia(u)) {
                    val ref = request.requestHeaders.orEmpty().entries.firstOrNull { it.key.equals("Referer", true) }?.value
                    take(u, ref ?: url)
                }
                return null
            }

            override fun onRenderProcessGone(v: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                found.complete(null)
                (v.parent as? ViewGroup)?.removeView(v)
                runCatching { v.destroy() }
                return true
            }

            override fun onPageStarted(v: WebView, u: String, favicon: android.graphics.Bitmap?) {
                mainUrl.set(u)
            }

            override fun onPageFinished(v: WebView, u: String) {
                mainUrl.set(u)
                if (found.isCompleted) return
                v.evaluateJavascript(PLAY_JS, null)
                v.evaluateJavascript("document.documentElement.outerHTML") { raw ->
                    // الرد يصل على خيط الواجهة، والصفحة قد تبلغ ميغابايت: فكّها وتحليلها خارجه، فلا يقف اللمس والتمرير لأجلها
                    background.launch {
                        if (found.isCompleted) return@launch
                        val html = runCatching { json.parseToJsonElement(raw).jsonPrimitive.content }.getOrNull() ?: return@launch
                        runCatching { Generic.streams(html, u).firstOrNull() }.getOrNull()?.let { take(it, u) }
                    }
                }
            }
        }
        // كل ثانية: ما تعرفه الصفحة عن فيديوهاتها، ثم محاولة تشغيل
        val poll = object : Runnable {
            var ticks = 0
            override fun run() {
                if (found.isCompleted || ticks++ > (timeoutMs / 1000).toInt()) return
                view.evaluateJavascript(SCAN_JS) { raw ->
                    val list = runCatching { json.parseToJsonElement(json.parseToJsonElement(raw).jsonPrimitive.content).jsonArray.map { it.jsonPrimitive.content } }.getOrNull()
                    list?.firstOrNull(::isMedia)?.let { take(it, view.url) }
                }
                if (ticks % 3 == 0) view.evaluateJavascript(PLAY_JS, null)
                main.postDelayed(this, 1000)
            }
        }
        (activity?.window?.decorView as? ViewGroup)?.let { decor ->
            view.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            view.alpha = 0f
            // خلف محتوى التطبيق: لا يراه المستخدم ولا يلتقط لمساته
            decor.addView(view, 0)
        }
        view.loadUrl(url, referer?.let { mapOf("Referer" to it) }.orEmpty())
        main.postDelayed(poll, 1500)
        return view to poll
    }

    /**
     * ملف الحساب الذي طلب التشغيل، لا ملف واجهة التطبيق: كوكيز صفحات السيرفرات تبقى معه، ومنه يقرؤها المشغّل
     * (AndroidCookieJar). يفشل مغلقًا كبقية المتصفحات المخفية (CloudflareInterceptor).
     */
    private fun bindProfile(view: WebView, scope: ScopeSnapshot) {
        val profile = VantaraProfiles.tachiyomiProfileName(scope.scope)
        if (!VantaraProfiles.isScopeCurrent(scope)) throw ProfileIsolationException("Account scope changed before sniffing")
        if (VantaraProfiles.multiProfileSupported()) {
            WebViewCompat.setProfile(view, profile)
            VantaraProfiles.verifyWebViewProfile(view, profile, scope.scope)
        } else {
            VantaraProfiles.tachiyomiCookieManager(scope.scope)
        }
    }

    companion object {
        private val MEDIA = Regex("""\.(m3u8|mp4|mpd)(\?|$)|/master\.m3u8|mime=video|/videoplayback\?""", RegexOption.IGNORE_CASE)
        private val NOISE = Regex("""\.(ts|m4s|jpg|png|gif|webp|css|js|woff2?)(\?|$)|/(ads?|vast|pixel|preroll)/|^blob:|^data:""", RegexOption.IGNORE_CASE)

        internal fun isAllowedUrl(url: String?): Boolean {
            if (url.isNullOrBlank()) return false
            val lower = url.trim().lowercase(java.util.Locale.ROOT)
            return lower.startsWith("http://") || lower.startsWith("https://")
        }

        internal fun isMedia(url: String): Boolean = isAllowedUrl(url) && MEDIA.containsMatchIn(url) && !NOISE.containsMatchIn(url)

        private const val PLAY_JS = """(function(){
  try { if (window.jwplayer) jwplayer().play(); } catch(e) {}
  document.querySelectorAll('video').forEach(function(v){ v.muted = true; try { v.play(); } catch(e) {} });
  var b = document.querySelector('.jw-display-icon-container, .vjs-big-play-button, .plyr__control--overlaid, button[aria-label*="Play" i], .play-button, #play, .play');
  if (b) b.click();
})();"""

        private const val SCAN_JS = """(function(){
  var u = [];
  try { performance.getEntriesByType('resource').forEach(function(e){ u.push(e.name); }); } catch(e) {}
  document.querySelectorAll('video, source').forEach(function(v){ if (v.currentSrc) u.push(v.currentSrc); if (v.src) u.push(v.src); });
  try { if (window.jwplayer) { var p = jwplayer().getPlaylistItem(); if (p) { if (p.file) u.push(p.file); (p.sources || []).forEach(function(s){ if (s.file) u.push(s.file); }); } } } catch(e) {}
  return JSON.stringify(u.slice(-80));
})()"""
    }
}
