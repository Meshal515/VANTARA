package com.vantara.verification

import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response

/**
 * ما أخذه المستخدم من صفحة تحقق موقع، لطلبات المصدر نفسه خارج محركه: الأغلفة والفيديو والترجمة والتنزيل.
 *
 * الكوكي cf_clearance وحده، للمضيف الذي طلب التحقق نفسه وبالهوية التي أخذته: لا كوكي دخول، ولا مضيف آخر (CDN) ولو أعاد
 * الموقع التوجيه إليه. لا يصل الواجهة ولا السجل.
 */
object SourceSessions {
    class Grant(val userAgent: String, val clearance: String) {
        override fun toString() = "Grant(…)"
    }

    /** جلسات CloudStream عند محركه المعزول (RuntimeHost)؛ كل مصدر يعطي جلسته هو. */
    @Volatile var runtime: ((sourceId: String, url: HttpUrl) -> Grant?)? = null

    fun grant(sourceId: String, url: HttpUrl): Grant? = when {
        !url.isHttps -> null
        sourceId.startsWith(com.vantara.anime.AnimeEngine.RUNTIME_SOURCE_PREFIX) -> runtime?.invoke(sourceId, url)
        sourceId.startsWith("addon|") -> runCatching {
            eu.kanade.tachiyomi.network.AndroidCookieJar().get(url).firstOrNull { it.name == "cf_clearance" }?.value
        }.getOrNull()?.let { Grant(com.vantara.addons.RemoteAddonClient.USER_AGENT, it) }
        else -> null
    }

    /**
     * Requests go out as they always did. Only a host that answers «challenge», and only when the user has passed its
     * check, is asked once more with that session; its later requests in this client carry it from the start.
     */
    fun attach(client: OkHttpClient, grant: (HttpUrl) -> Grant?): OkHttpClient {
        val passed = ConcurrentHashMap<String, Grant>()
        return client.newBuilder()
            // Per hop, after redirects: the host is the one really contacted.
            .addNetworkInterceptor { chain ->
                val request = chain.request()
                val session = passed[request.url.host]?.takeIf { request.url.isHttps } ?: return@addNetworkInterceptor chain.proceed(request)
                val others = request.header("Cookie")?.split(';')?.map(String::trim)?.filterNot { it.isEmpty() || it.startsWith("cf_clearance=") }.orEmpty()
                chain.proceed(request.newBuilder().header("User-Agent", session.userAgent)
                    .header("Cookie", (others + "cf_clearance=${session.clearance}").joinToString("; ")).build())
            }
            .apply { interceptors().add(0, Interceptor { chain -> retryPassed(chain, passed, grant) }) }
            .build()
    }

    private fun retryPassed(chain: Interceptor.Chain, passed: ConcurrentHashMap<String, Grant>, grant: (HttpUrl) -> Grant?): Response {
        var response = chain.proceed(chain.request())
        // Two hosts at most: the link's own and the one it redirects to.
        repeat(2) {
            if (!response.header("cf-mitigated")?.trim().equals("challenge", ignoreCase = true)) return response
            val url = response.request.url
            val session = grant(url) ?: return response
            val before = passed.put(url.host, session)
            if (before?.clearance == session.clearance) return response
            response.close()
            if (chain.call().isCanceled()) throw IOException("Canceled")
            response = chain.proceed(chain.request())
        }
        return response
    }
}
