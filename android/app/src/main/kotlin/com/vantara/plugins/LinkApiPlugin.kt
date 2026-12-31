package com.vantara.plugins

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.vantara.app.BuildConfig
import java.net.URI
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** ما يُسمح به لخدمات القوائم (lib/link/services.js): مضيفاتها وحدها، ولا طلب إزالة مهما طلبت الصفحة. المقابل: link-api.cjs. */
object LinkRules {
    const val MAX_BODY = 2 * 1024 * 1024
    const val MAX_REPLY = 24L * 1024 * 1024
    private val HEADERS = setOf("accept", "authorization", "trakt-api-version", "trakt-api-key")
    private val ROUTES = listOf(
        Triple("graphql.anilist.co", setOf("POST"), Regex("^/?$")),
        Triple("myanimelist.net", setOf("POST"), Regex("^/v1/oauth2/token$")),
        Triple("api.myanimelist.net", setOf("GET"), Regex("^/v2/users/@me(?:/(?:anime|manga)list)?$")),
        Triple("api.myanimelist.net", setOf("PUT"), Regex("^/v2/(?:anime|manga)/\\d+/my_list_status$")),
        Triple("auth.trakt.tv", setOf("POST"), Regex("^/oauth/(?:device/code|device/token|token)$")),
        Triple("api.trakt.tv", setOf("GET"), Regex("^/(?:users/settings|sync/(?:watched|watchlist|ratings)/(?:movies|shows))$")),
        Triple("api.trakt.tv", setOf("POST"), Regex("^/sync/(?:history|watchlist|ratings)$")),
    )
    fun allowed(method: String, url: String, body: String?): Boolean {
        val u = runCatching { URI(url) }.getOrNull() ?: return false
        if (u.scheme != "https" || u.userInfo != null || u.port != -1 || u.fragment != null) return false
        if (body != null && (body.length > MAX_BODY || "DeleteMediaListEntry" in body)) return false
        return ROUTES.any { (host, methods, path) -> u.host == host && method in methods && path.matches(u.path ?: "") }
    }
    fun header(name: String, value: String) = name.lowercase() in HEADERS && value.length <= 4096 && value.none { it.code < 32 || it.code == 127 }
}

/** طلبات الحسابات المرتبطة بلا قيود CORS. الرمز يمر مع الطلب ولا يُحفظ هنا ولا يُكتب في سجل. */
@CapacitorPlugin(name = "LinkApi")
class LinkApiPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client by lazy {
        OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(40, TimeUnit.SECONDS).callTimeout(60, TimeUnit.SECONDS)
            .followRedirects(false).followSslRedirects(false).build()
    }
    override fun handleOnDestroy() { scope.cancel() }

    @PluginMethod
    fun request(call: PluginCall) {
        val url = call.getString("url") ?: ""
        val method = (call.getString("method") ?: "GET").uppercase()
        val body = call.getString("body")
        if (!LinkRules.allowed(method, url, body)) return call.reject("link_not_allowed")
        val asked = call.getObject("headers") ?: JSObject()
        val request = Request.Builder().url(url).header("User-Agent", "VANTARA/${BuildConfig.VERSION_NAME}")
        for (name in asked.keys()) { val value = asked.getString(name) ?: continue; if (LinkRules.header(name, value)) request.header(name, value) }
        val type = if (call.getString("contentType") == "application/x-www-form-urlencoded") "application/x-www-form-urlencoded" else "application/json"
        // toByteArray: نص OkHttp يضيف charset إلى النوع، وTrakt يطلب application/json كما هو
        request.method(method, if (method == "GET") null else (body ?: "").toByteArray().toRequestBody(type.toMediaTypeOrNull()))
        scope.launch {
            try {
                client.newCall(request.build()).execute().use { reply ->
                    val source = reply.body?.source()
                    source?.request(LinkRules.MAX_REPLY + 1)
                    if ((source?.buffer?.size ?: 0L) > LinkRules.MAX_REPLY) return@use call.reject("link_too_large")
                    call.resolve(JSObject().put("status", reply.code).put("text", source?.buffer?.readUtf8() ?: "")
                        .put("retryAfter", reply.header("Retry-After") ?: "").put("pages", reply.header("X-Pagination-Page-Count") ?: ""))
                }
            } catch (error: Exception) { call.reject("link_offline") }
        }
    }
}
