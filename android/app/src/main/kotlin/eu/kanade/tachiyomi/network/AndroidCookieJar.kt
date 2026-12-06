/*
 * Vendored Tachiyomi network API. Must stay under `eu.kanade.tachiyomi.network`
 * for extension runtime compatibility. Mirrors Mihon's AndroidCookieJar
 * (Apache 2.0 — see NOTICE).
 *
 * Backs OkHttp's cookie store with the system WebView CookieManager so cookies
 * obtained during a Cloudflare WebView challenge (e.g. cf_clearance) are visible
 * to subsequent OkHttp requests, and vice-versa.
 */
package eu.kanade.tachiyomi.network

import android.webkit.CookieManager
import com.vantara.verification.ProfileIsolationException
import com.vantara.verification.ScopeSnapshot
import com.vantara.verification.VantaraProfiles
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl

class AndroidCookieJar : CookieJar {

    private fun managerFor(snapshot: ScopeSnapshot?): CookieManager? {
        return if (snapshot != null) {
            VantaraProfiles.tachiyomiCookieManagerForSnapshot(snapshot)
        } else {
            VantaraProfiles.tachiyomiCookieManager()
        }
    }

    @Throws(ProfileIsolationException::class)
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        if (cookies.isEmpty()) return
        val effective = boundRequestScope.get() ?: VantaraProfiles.currentScopeSnapshot()
        if (!VantaraProfiles.isScopeCurrent(effective)) {
            // Account switched while this response was in flight: drop stale Set-Cookie headers.
            return
        }
        val mgr = managerFor(effective) ?: return
        if (!VantaraProfiles.isScopeCurrent(effective)) return
        val urlString = url.toString()
        cookies.forEach { mgr.setCookie(urlString, it.toString()) }
        runCatching { mgr.flush() }
    }

    @Throws(ProfileIsolationException::class)
    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val bound = boundRequestScope.get()
        return if (bound != null) get(url, bound) else get(url)
    }

    @Throws(ProfileIsolationException::class)
    fun get(url: HttpUrl): List<Cookie> {
        val effective = boundRequestScope.get() ?: VantaraProfiles.currentScopeSnapshot()
        return get(url, effective)
    }

    @Throws(ProfileIsolationException::class)
    fun get(url: HttpUrl, snapshot: ScopeSnapshot): List<Cookie> {
        if (!VantaraProfiles.isScopeCurrent(snapshot)) return emptyList()
        val mgr = VantaraProfiles.tachiyomiCookieManagerForSnapshot(snapshot) ?: return emptyList()
        val cookies = mgr.getCookie(url.toString())
        return if (!cookies.isNullOrEmpty()) {
            cookies.split("; ").mapNotNull { Cookie.parse(url, it) }
        } else {
            emptyList()
        }
    }

    @Throws(ProfileIsolationException::class)
    fun remove(url: HttpUrl, cookieNames: List<String>? = null, maxAge: Int = -1): Int {
        val effective = boundRequestScope.get() ?: VantaraProfiles.currentScopeSnapshot()
        val mgr = managerFor(effective) ?: return 0
        val urlString = url.toString()
        val cookies = mgr.getCookie(urlString) ?: return 0
        if (!VantaraProfiles.isScopeCurrent(effective)) return 0

        fun List<String>.filterNames(): List<String> =
            if (cookieNames != null) filter { it in cookieNames } else this

        val count = cookies.split(";")
            .map { it.substringBefore('=').trim() }
            .filterNames()
            .onEach { mgr.setCookie(urlString, "$it=;Max-Age=$maxAge") }
            .count()
        if (count > 0) runCatching { mgr.flush() }
        return count
    }

    @Throws(ProfileIsolationException::class)
    fun removeAll() {
        val effective = boundRequestScope.get() ?: VantaraProfiles.currentScopeSnapshot()
        val mgr = managerFor(effective) ?: return
        if (!VantaraProfiles.isScopeCurrent(effective)) return
        mgr.removeAllCookies(null)
        runCatching { mgr.flush() }
    }

    companion object {
        private val boundRequestScope = ThreadLocal<ScopeSnapshot?>()

        internal fun currentRequestScope(): ScopeSnapshot? = boundRequestScope.get()

        /**
         * Binds OkHttp's per-thread CookieJar calls (`loadForRequest` / `saveFromResponse`)
         * to [snapshot] for the duration of [block], restoring any outer binding on exit.
         */
        fun <T> withRequestScope(snapshot: ScopeSnapshot, block: () -> T): T {
            val previous = boundRequestScope.get()
            boundRequestScope.set(snapshot)
            return try {
                block()
            } finally {
                if (previous != null) {
                    boundRequestScope.set(previous)
                } else {
                    boundRequestScope.remove()
                }
            }
        }
    }
}
