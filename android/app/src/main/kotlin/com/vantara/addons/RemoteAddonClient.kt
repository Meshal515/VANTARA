package com.vantara.addons

import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/** ردّت خدمة الإضافة بحالة خطأ: الرقم يصل الواجهة، فتفرّق إضافة أُزيلت من موقعها (404) عن موقع مشغول أو شبكة منقطعة. */
class AddonHttpException(val status: Int, val retryAfter: String?) : IllegalStateException("الإضافة أعادت HTTP $status")

/** موقع الإضافة يطلب تحقق المستخدم في صفحته (cf-mitigated: challenge)، لا رفض نهائي ولا عطل. */
class AddonChallengeException(val url: HttpUrl) : IllegalStateException("موقع الإضافة يطلب تحققًا")

/**
 * GET محدود، بلا auth/cookies/redirect؛ يُحقن عميل مشتق من الشبكة الأصلية.
 * الاستثناء الوحيد [clearance]: كوكي cf_clearance الذي أخذه المستخدم لهذا المضيف نفسه، بالهوية [USER_AGENT] التي فُتحت بها
 * صفحة التحقق. لا كوكي جلسة ولا كوكي مضيف آخر.
 */
class RemoteAddonClient(
    base: OkHttpClient,
    /** يُسجَّل الطلب ليظهر زر «تحقق»؛ لا يُفتح شيء من هنا. */
    private val onChallenge: (HttpUrl) -> Unit = {},
    private val clearance: (HttpUrl) -> String? = { null },
) {
    private val client = base.newBuilder().cookieJar(CookieJar.NO_COOKIES)
        .dns(okhttp3.Dns { host -> publicAddresses(base.dns.lookup(host)) })
        .authenticator(Authenticator.NONE).proxyAuthenticator(Authenticator.NONE)
        .followRedirects(false).followSslRedirects(false).cache(null)
        .connectTimeout(10, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build()
    private val calls = ConcurrentHashMap<String, Call>()
    // Capacitor cancellation may arrive before the IO coroutine registers its Call.
    private val cancelled = LinkedHashMap<String, Boolean>()

    fun request(url: String, requestId: String, limit: Int = 2 * 1024 * 1024, timeoutMs: Long = 15000, fallbackCharset: String? = null): String {
        require(limit in 1..2 * 1024 * 1024)
        var target = publicUrl(url)
        val clampedTimeout = timeoutMs.coerceIn(1000, 45000)
        // المهلة للطلب كله لا لكل تحويل: أربع قفزات كانت تعطي أربعة أضعافها
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(clampedTimeout)
        var hops = 0
        while (true) {
            val call = client.newCall(
                Request.Builder()
                    .url(target)
                    .get()
                    .header("Accept", "application/json, application/vnd.api+json, text/plain, */*")
                    .header("User-Agent", agentFor(target.host))
                    .apply { clearance(target)?.let { header("Cookie", "cf_clearance=$it") } }
                    .build(),
            )
            val left = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
            if (left <= 0) throw java.io.InterruptedIOException("انتهت مهلة الإضافة")
            call.timeout().timeout(left, TimeUnit.MILLISECONDS)
            synchronized(cancelled) {
                require(calls.putIfAbsent(requestId, call) == null) { "طلب إضافة مكرر" }
                if (cancelled.remove(requestId) == true) call.cancel()
            }
            var nextUrl: HttpUrl? = null
            try {
                if (call.isCanceled()) throw java.io.IOException("ألغي طلب الإضافة")
                call.execute().use { response ->
                    if (response.code in setOf(301, 302, 303, 307, 308)) {
                        val location = response.header("Location")
                        check(!location.isNullOrBlank() && hops < 3) { "تحويل إضافة غير مسموح (${response.code})" }
                        val resolved = checkNotNull(target.resolve(location)) { "رابط تحويل غير صالح" }
                        nextUrl = publicUrl(resolved.toString())
                    } else {
                        if (response.header("cf-mitigated")?.trim().equals("challenge", ignoreCase = true)) {
                            onChallenge(target)
                            throw AddonChallengeException(target)
                        }
                        if (!response.isSuccessful) throw AddonHttpException(response.code, response.header("Retry-After"))
                        val body = checkNotNull(response.body) { "الإضافة لم تُرجع بيانات" }
                        check(body.contentLength() <= limit) { "حجم نتيجة الإضافة أكبر من الحد" }
                        val buffer = okio.Buffer()
                        val source = body.source()
                        while (source.read(buffer, minOf(8192L, limit + 1L - buffer.size)) != -1L) {
                            check(buffer.size <= limit) { "حجم نتيجة الإضافة أكبر من الحد" }
                        }
                        var bytes = buffer.readByteArray()
                        // فك ضغط GZIP أو ZIP محدود للترجمات والإضافات المضغوطة (مع حماية من zip bomb)
                        if (bytes.size >= 2 && bytes[0] == 0x1f.toByte() && bytes[1] == 0x8b.toByte()) {
                            bytes = gunzipBounded(bytes, limit)
                        } else if (bytes.size >= 4 && bytes[0] == 0x50.toByte() && bytes[1] == 0x4b.toByte() && bytes[2] == 0x03.toByte() && bytes[3] == 0x04.toByte()) {
                            bytes = unzipSubtitleBounded(bytes, limit)
                        }
                        val bom = when {
                            bytes.size >= 3 && bytes[0] == 0xef.toByte() && bytes[1] == 0xbb.toByte() && bytes[2] == 0xbf.toByte() -> Charsets.UTF_8 to 3
                            bytes.size >= 2 && bytes[0] == 0xff.toByte() && bytes[1] == 0xfe.toByte() -> Charsets.UTF_16LE to 2
                            bytes.size >= 2 && bytes[0] == 0xfe.toByte() && bytes[1] == 0xff.toByte() -> Charsets.UTF_16BE to 2
                            else -> null
                        }
                        if (bom != null) return String(bytes, bom.second, bytes.size - bom.second, bom.first)
                        body.contentType()?.charset(null)?.let { return String(bytes, it) }
                        if (fallbackCharset != null) {
                            return try {
                                Charsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                                    .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
                                    .decode(java.nio.ByteBuffer.wrap(bytes)).toString()
                            } catch (_: java.nio.charset.CharacterCodingException) {
                                String(bytes, java.nio.charset.Charset.forName(fallbackCharset))
                            }
                        }
                        return String(bytes, Charsets.UTF_8)
                    }
                }
            } finally {
                synchronized(cancelled) {
                    calls.remove(requestId, call)
                    if (nextUrl == null) cancelled.remove(requestId)
                }
            }
            target = nextUrl!!
            hops += 1
        }
    }

    private fun gunzipBounded(compressed: ByteArray, limit: Int): ByteArray {
        java.util.zip.GZIPInputStream(java.io.ByteArrayInputStream(compressed)).use { gz ->
            val out = java.io.ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            var total = 0
            while (true) {
                val n = gz.read(chunk)
                if (n <= 0) break
                total += n
                check(total <= limit) { "حجم نتيجة الإضافة أكبر من الحد" }
                out.write(chunk, 0, n)
            }
            return out.toByteArray()
        }
    }

    private fun unzipSubtitleBounded(archive: ByteArray, limit: Int): ByteArray {
        val exts = listOf(".srt", ".vtt", ".ass", ".ssa", ".sub")
        java.util.zip.ZipInputStream(java.io.ByteArrayInputStream(archive)).use { zis ->
            var fallback: ByteArray? = null
            var entries = 0
            var total = 0
            var skipped = 0L
            val chunk = ByteArray(8192)
            // المتخطّى يُفكّ أيضًا حين ننتقل لما بعده، فله سقفه: ملف صغير قد ينفخ جيجابايتات
            fun skip() {
                while (true) {
                    val n = zis.read(chunk)
                    if (n <= 0) break
                    skipped += n
                    check(skipped <= limit * 8L) { "حجم نتيجة الإضافة أكبر من الحد" }
                }
            }
            while (entries < 32) {
                val entry = zis.nextEntry ?: break
                entries += 1
                if (entry.isDirectory) { skip(); continue }
                val name = entry.name.lowercase(java.util.Locale.ROOT)
                val preferred = exts.any { name.endsWith(it) }
                if (!preferred && fallback != null) { skip(); continue }
                val out = java.io.ByteArrayOutputStream()
                while (true) {
                    val n = zis.read(chunk)
                    if (n <= 0) break
                    total += n
                    check(total <= limit) { "حجم نتيجة الإضافة أكبر من الحد" }
                    out.write(chunk, 0, n)
                }
                val data = out.toByteArray()
                if (preferred && data.isNotEmpty()) return data
                if (fallback == null && data.isNotEmpty()) fallback = data
            }
            return checkNotNull(fallback) { "ملف الترجمة المضغوط فارغ" }
        }
    }

    fun cancel(requestId: String) {
        synchronized(cancelled) {
            val call = calls[requestId]
            if (call != null) call.cancel() else {
                cancelled[requestId] = true
                while (cancelled.size > 1000) cancelled.remove(cancelled.keys.first())
            }
        }
    }
    fun cancelPrefix(prefix: String) { calls.filterKeys { it.startsWith(prefix) }.values.forEach { it.cancel() } }

    companion object {
        const val USER_AGENT = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
        /** MangaDex ترفض من يعرّف نفسه متصفحًا، وتقبل تطبيقًا يقول من هو: الهوية نفسها في نسخة ويندوز (apps/desktop/src/services.mjs). */
        const val APP_AGENT = "VANTARA/1.0 (+https://github.com/Meshal515/VANTARA)"
        private val APP_HOSTS = Regex("""^(?:api|uploads)\.mangadex\.org$|\.mangadex\.network$""")
        fun agentFor(host: String): String = if (APP_HOSTS.containsMatchIn(host)) APP_AGENT else USER_AGENT
        fun publicUrl(input: String): HttpUrl {
            val u = input.toHttpUrl()
            require(u.scheme == "https" && u.port == 443 && u.username.isEmpty() && u.password.isEmpty()) { "رابط إضافة غير مسموح" }
            require(Regex("([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+[a-z][a-z0-9-]*").matches(u.host) && !Regex("(?:^|\\.)(localhost|local|internal|lan|home)$").containsMatchIn(u.host)) { "مضيف إضافة غير مسموح" }
            return u
        }
        private fun isPrivateV4(b0: Int, b1: Int, b2: Int = 0): Boolean =
            b0 == 0 || b0 == 10 || b0 == 127 || b0 >= 240 ||
                (b0 == 169 && b1 == 254) ||
                (b0 == 172 && b1 in 16..31) ||
                (b0 == 192 && b1 == 168) ||
                (b0 == 192 && b1 == 0 && b2 == 0) ||
                (b0 == 198 && b1 in 18..19) ||
                (b0 == 100 && b1 in 64..127)

        fun publicAddresses(addresses: List<InetAddress>): List<InetAddress> {
            if (addresses.isEmpty() || addresses.any { ip ->
                    val b = ip.address
                    val isIpv4Mapped = b.size == 16 && (0..9).all { b[it] == 0.toByte() } && b[10] == 0xff.toByte() && b[11] == 0xff.toByte()
                    val isIpv4Compat = b.size == 16 && (0..11).all { b[it] == 0.toByte() }
                    val isNat64 = b.size == 16 && b[0] == 0x00.toByte() && b[1] == 0x64.toByte() && b[2] == 0xff.toByte() && b[3] == 0x9b.toByte() && (4..11).all { b[it] == 0.toByte() }
                    val isNat64Local = b.size == 16 && b[0] == 0x00.toByte() && b[1] == 0x64.toByte() && b[2] == 0xff.toByte() && b[3] == 0x9b.toByte() && b[4] == 0x00.toByte() && b[5] == 0x01.toByte()
                    ip.isAnyLocalAddress || ip.isLoopbackAddress || ip.isLinkLocalAddress || ip.isSiteLocalAddress || ip.isMulticastAddress ||
                        (b.size == 16 && (b[0].toInt() and 0xfe) == 0xfc) ||
                        isNat64Local ||
                        (b.size == 4 && isPrivateV4(b[0].toInt() and 255, b[1].toInt() and 255, b[2].toInt() and 255)) ||
                        ((isIpv4Mapped || isIpv4Compat || isNat64) && isPrivateV4(b[12].toInt() and 255, b[13].toInt() and 255, b[14].toInt() and 255))
                }) throw UnknownHostException("عنوان إضافة غير عام")
            return addresses
        }
    }
}
