package com.vantara.plugins

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URI
import java.util.concurrent.TimeUnit

/**
 * جسر HTTP آمن ومحصور حصريًا بـ Cloudflare REST API (`https://api.cloudflare.com/client/v4/...`)
 * لتمكين معالج إنشاء وتحديث الخادم الشخصي على أندرويد دون قيود CORS في WebView.
 *
 * لا يُسمح بأي مضيف آخر، ولا يُحفظ التوكن في أي مكان؛ يُمرر لحظيًا للطلب فقط.
 */
@CapacitorPlugin(name = "CloudflareApi")
class CloudflareApiPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    override fun handleOnDestroy() {
        scope.cancel()
    }

    @PluginMethod
    fun request(call: PluginCall) {
        val rawPath = call.getString("path")?.trim() ?: ""
        val method = (call.getString("method") ?: "GET").uppercase()
        val token = call.getString("token")?.trim() ?: ""
        if (token.isEmpty() || token.length > 512 || token.any { it.code < 33 || it.code == 127 }) {
            call.reject("invalid_token")
            return
        }
        if (method !in ALLOWED_METHODS) {
            call.reject("invalid_method")
            return
        }
        val normalizedPath = if (rawPath.startsWith("/")) rawPath else "/$rawPath"
        val fullUrl = "https://api.cloudflare.com/client/v4$normalizedPath"
        val parsed = runCatching { URI(fullUrl) }.getOrNull()
        if (parsed == null || parsed.scheme != "https" || parsed.host != "api.cloudflare.com" ||
            !parsed.path.startsWith("/client/v4/") || parsed.userInfo != null || ".." in parsed.path
        ) {
            call.reject("invalid_cloudflare_path")
            return
        }

        val multipartParts = call.getArray("multipart")
        val textBody = call.getString("body")
        val contentType = call.getString("contentType") ?: "application/json"

        scope.launch {
            try {
                val reqBuilder = Request.Builder()
                    .url(fullUrl)
                    .header("Authorization", "Bearer $token")
                    .header("Accept", "application/json")

                val requestBody = when {
                    method == "GET" || method == "HEAD" -> null
                    multipartParts != null && multipartParts.length() > 0 -> {
                        val mp = MultipartBody.Builder().setType(MultipartBody.FORM)
                        for (i in 0 until multipartParts.length()) {
                            val part = multipartParts.optJSONObject(i) ?: continue
                            val name = part.optString("name", "").trim()
                            if (name.isEmpty()) continue
                            val filename = part.optString("filename", "").takeIf { it.isNotEmpty() }
                            val partType = part.optString("contentType", "application/octet-stream")
                            val value = part.optString("value", "")
                            val rb = value.toByteArray(Charsets.UTF_8).toRequestBody(partType.toMediaTypeOrNull())
                            if (filename != null) {
                                mp.addFormDataPart(name, filename, rb)
                            } else {
                                mp.addFormDataPart(name, null, rb)
                            }
                        }
                        mp.build()
                    }
                    textBody != null -> textBody.toByteArray(Charsets.UTF_8).toRequestBody(contentType.toMediaTypeOrNull())
                    else -> ByteArray(0).toRequestBody(contentType.toMediaTypeOrNull())
                }

                reqBuilder.method(method, requestBody)
                client.newCall(reqBuilder.build()).execute().use { resp ->
                    val bodyStream = resp.body?.byteStream()
                    val respText = if (bodyStream != null) {
                        val buf = ByteArray(8192)
                        val outBytes = java.io.ByteArrayOutputStream()
                        var total = 0
                        val limit = 8 * 1024 * 1024
                        while (true) {
                            val n = bodyStream.read(buf)
                            if (n <= 0) break
                            total += n
                            if (total > limit) throw IllegalStateException("response_too_large")
                            outBytes.write(buf, 0, n)
                        }
                        outBytes.toString(Charsets.UTF_8.name())
                    } else ""
                    val out = JSObject()
                        .put("status", resp.code)
                        .put("ok", resp.isSuccessful)
                        .put("text", respText)
                    call.resolve(out)
                }
            } catch (e: Exception) {
                call.reject("cloudflare_network_error")
            }
        }
    }

    companion object {
        private val ALLOWED_METHODS = setOf("GET", "POST", "PUT", "PATCH", "DELETE")
    }
}
