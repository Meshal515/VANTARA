package com.vantara.plugins.translation

import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * نداء Luna من الجهاز بمفتاح صاحبه (العقد 4). المضيف والمسار والنموذج ثابتة هنا: JS يرسل جسم الطلب فقط، وما لا
 * يطابق شكل نداء الترجمة يُرفض **قبل** أن يُضاف المفتاح، فلا يحوّل حقن في JS مفتاح المستخدم إلى نداء آخر.
 */
internal class DeviceLuna(private val key: () -> String?, private val origin: HttpUrl = "https://api.openai.com".toHttpUrl(), client: OkHttpClient = OkHttpClient()) {
    class Rejected(val code: String) : Exception(code)
    class Outcome(val status: Int, val error: String? = null)

    // لا إعادة توجيه: الترويسة لا تتبع رابطًا إلى مضيف آخر. ولا معترضات: لا سجل يرى الطلب
    private val http = client.newBuilder().followRedirects(false).followSslRedirects(false)
        .apply { interceptors().clear(); networkInterceptors().clear() }.cache(null).cookieJar(okhttp3.CookieJar.NO_COOKIES)
        .connectTimeout(20, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).readTimeout(90, TimeUnit.SECONDS).build()
    private val calls = ConcurrentHashMap<String, Call>()

    private fun url(path: String) = origin.newBuilder().encodedPath(path).build()
    private fun Request.Builder.auth(k: String) = header("Authorization", "Bearer $k").header("User-Agent", "vantara-android")

    /** يفتح الاتصال قبل أول نص، بلا مفتاح ولا سؤال ولا كلفة: أول صفحة كانت تدفع ثمن فتحه. الاتصال يبقى في مجمعه خمس دقائق. */
    fun connect() { if (key() != null) http.newCall(Request.Builder().url(origin).header("User-Agent", "vantara-android").head().build()).execute().close() }

    /** يفحص المفتاح بنداء بلا كلفة. لا يحفظ شيئًا. يرمي [Rejected] بالسبب. */
    fun check(k: String) {
        val res = try { http.newCall(Request.Builder().url(url("/v1/models/$MODEL")).auth(k).build()).execute() } catch (_: IOException) { throw Rejected("key_check_failed") }
        res.use {
            when {
                it.code == 200 -> return
                it.code == 429 && it.peekBody(4096).string().contains("insufficient_quota") -> throw Rejected("key_no_credit")
                it.code == 401 || it.code == 403 || it.code == 404 -> throw Rejected("key_rejected")
                else -> throw Rejected("key_check_failed")
            }
        }
    }

    /**
     * يبثّ رد OpenAI كما وصل على دفعات كل [FLUSH_MS] (عبور الجسر لكل حرف أغلى من الحرف نفسه). حرف UTF-8 مقطوع بين
     * قطعتين يُكمل هنا. الحالة 0 = انقطع في وسطه أو أُلغي.
     */
    fun translate(streamId: String, body: JSONObject, emit: (String) -> Unit): Outcome {
        guard(body)
        val k = key() ?: throw Rejected("key_missing")
        val payload = body.toString().toByteArray(Charsets.UTF_8)
        if (payload.size > MAX_BODY) throw Rejected("request_not_allowed")
        val call = http.newCall(Request.Builder().url(url("/v1/responses")).auth(k).post(payload.toRequestBody("application/json".toMediaType())).build())
        if (calls.putIfAbsent(streamId, call) != null) throw Rejected("stream_exists")
        try {
            call.execute().use { res ->
                if (res.code != 200) return Outcome(res.code, DeviceKey.scrub(res.peekBody(64 * 1024).string()))
                val decoder = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPLACE).onUnmappableCharacter(CodingErrorAction.REPLACE)
                val source = res.body.source()
                val bytes = ByteBuffer.allocate(16 * 1024); val chars = CharBuffer.allocate(16 * 1024 + 8)
                val out = StringBuilder(); var last = 0L
                fun flush() { if (out.isNotEmpty()) { emit(out.toString()); out.setLength(0) }; last = System.nanoTime() }
                while (true) {
                    val n = source.read(bytes)
                    bytes.flip(); decoder.decode(bytes, chars, n < 0); bytes.compact()
                    if (n < 0) decoder.flush(chars)
                    chars.flip(); out.append(chars); chars.clear()
                    // ما بعده في المخزن: تُجمع؛ وإلا فالشبكة ساكنة فيُرسل ما عندنا فورًا إن مضت المهلة
                    if (n < 0 || System.nanoTime() - last >= FLUSH_MS * 1_000_000L) flush()
                    else if (source.buffer.size == 0L) { Thread.sleep(maxOf(1L, FLUSH_MS - (System.nanoTime() - last) / 1_000_000L)); flush() }
                    if (n < 0) return Outcome(200)
                }
            }
        } catch (_: IOException) {
            return Outcome(0)
        } finally { calls.remove(streamId, call) }
    }

    fun cancel(streamId: String) { calls[streamId]?.cancel() }
    fun cancelAll() = calls.values.forEach { it.cancel() }

    companion object {
        const val MODEL = "gpt-6-luna"
        const val MAX_BODY = 6 * 1024 * 1024
        const val MAX_TOKENS = 24_000
        private const val FLUSH_MS = 40L
        private val ALLOWED = setOf("model", "store", "stream", "instructions", "input", "text", "reasoning", "max_output_tokens", "service_tier", "prompt_cache_key", "prompt_cache_options", "prompt_cache_retention", "safety_identifier", "metadata", "truncation", "stream_options")

        private val TIERS = setOf<Any?>("auto", "default", "flex", "fast")

        /** قائمة سماح لا منع: حقل جديد في الواجهة لا يمر حتى يُضاف هنا عمدًا. */
        fun guard(b: JSONObject) {
            val ok = b.opt("model") == MODEL && b.opt("store") == false && b.opt("stream") == true &&
                (b.opt("max_output_tokens") as? Number)?.toLong() in 1L..MAX_TOKENS.toLong() && b.keys().asSequence().all { it in ALLOWED } &&
                (!b.has("service_tier") || b.opt("service_tier") in TIERS)
            if (!ok) throw Rejected("request_not_allowed")
        }
    }
}
