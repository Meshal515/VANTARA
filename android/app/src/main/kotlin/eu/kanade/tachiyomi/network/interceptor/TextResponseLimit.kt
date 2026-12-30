package eu.kanade.tachiyomi.network.interceptor

import dev.vantara.spike.PayloadTooLargeException
import okhttp3.Interceptor
import okhttp3.MediaType
import okhttp3.Response
import okhttp3.ResponseBody
import okio.Buffer
import okio.BufferedSource
import okio.ForwardingSource
import okio.buffer

/**
 * سقف لصفحات المصادر: الإضافات تقرأ الصفحة أو الـJSON كاملًا في الذاكرة (`string()`، Jsoup)، فموقع معطوب يرد بنص بلا نهاية
 * كان يستهلك ذاكرة التطبيق كله لا ذاكرة مصدره. ما تجاوز [limit] يفشل لهذا الطلب وحده.
 *
 * النص يُعرف من أول بايت (`<` أو `{` أو `[`) لا من الترويسة: مضيفات فيديو وصور تعلن `text/html` لملف سليم، والمشغّل
 * والتنزيل يستعملان العميل نفسه ولا يجوز أن يُقطعا. يقف قبل قراءة أي شيء إضافي: البايتات تمر كما هي.
 */
class TextResponseLimit(private val limit: Long = MAX_TEXT_BYTES) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val response = chain.proceed(chain.request())
        return response.newBuilder().body(Limited(response.body, limit)).build()
    }

    private class Limited(private val body: ResponseBody, private val limit: Long) : ResponseBody() {
        private val limited: BufferedSource by lazy(LazyThreadSafetyMode.NONE) {
            object : ForwardingSource(body.source()) {
                private var seen = 0L
                private var text: Boolean? = null
                override fun read(sink: Buffer, byteCount: Long): Long {
                    val before = sink.size
                    val count = super.read(sink, byteCount)
                    if (count <= 0) return count
                    seen += count
                    if (text == null) for (i in before until sink.size) {
                        val b = sink[i].toInt()
                        // مسافات وعلامة ترتيب البايتات (BOM) قبل أول حرف
                        if (b == 0x20 || b in 0x09..0x0D || b == 0xEF.toByte().toInt() || b == 0xBB.toByte().toInt() || b == 0xBF.toByte().toInt()) continue
                        text = b == '<'.code || b == '{'.code || b == '['.code
                        break
                    }
                    if (text == true && seen > limit) throw PayloadTooLargeException("text response exceeded $limit bytes")
                    return count
                }
            }.buffer()
        }
        override fun contentType(): MediaType? = body.contentType()
        override fun contentLength(): Long = body.contentLength()
        override fun source(): BufferedSource = limited
    }

    companion object {
        /** أكبر من أي صفحة أو فهرس حقيقي بكثير (أكبر فهرس مستودع معروف نحو ميغابايت). */
        const val MAX_TEXT_BYTES = 32L * 1024 * 1024
    }
}
