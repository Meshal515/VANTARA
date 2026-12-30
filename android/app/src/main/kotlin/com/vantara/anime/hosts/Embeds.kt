package com.vantara.anime.hosts

import com.vantara.anime.net.AnimeHostRouter
import com.vantara.anime.stream.Container
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.await
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Headers
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.OkHttpClient
import okhttp3.Response
import org.jsoup.Jsoup
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * سيرفرات الفيديو المضمّنة: من رابط صفحة المشغّل (`ok.ru/videoembed/…`) إلى
 * رابط فيديو يشغّله Media3 مباشرة. محوّلاتنا الأصلية لا تعتمد على مستخرجات
 * الإضافات.
 */
data class Stream(
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val quality: Int? = null,
    val label: String = "",
    /** صيغة معروفة سلفًا حين لا يدل عليها الرابط (Google Drive: `/download?id=…`). */
    val container: Container? = null,
    /** الصفحة التي وُجد فيها الفيديو (المتصفح المخفي): تكشف مرآة يحوّل إليها مشغّلٌ بسكربت. */
    val page: String? = null,
)

/**
 * مشغّلات تحوّل بسكربت مبهم إلى مرآة بنفس المسار (StreamHG: `hgcloud.to/e/x` ←
 * `vibuxer.com/e/x`). صفحة المرآة فيها الرابط مباشرة، فبعد أن يعرفها المتصفح
 * المخفي مرة يصير السيرفر طلبًا عاديًا واحدًا مثل Mixdrop. المرآة المعروفة الآن
 * مزروعة؛ ومرآة لا تعطي فيديو تُنسى ويتعلّم المتصفح غيرها.
 */
object Mirrors {
    private val learned = java.util.concurrent.ConcurrentHashMap(mapOf("hgcloud.to" to "vibuxer.com"))

    fun of(host: String): String? = learned[host.removePrefix("www.")]

    fun learn(from: String, to: String) {
        val a = from.removePrefix("www.")
        val b = to.removePrefix("www.")
        if (a != b) learned[a] = b
    }

    fun forget(host: String) { learned.remove(host.removePrefix("www.")) }
}

/** يفتح صفحة المشغّل كمتصفح مخفي ويلتقط أول طلب فيديو (m3u8/mp4/mpd). */
fun interface Sniffer {
    suspend fun sniff(url: String, referer: String?): Stream?
}

/**
 * الترتيب لكل سيرفر:
 *  1. معالج خاص: ok.ru، Google Drive، megamax (بوابة لمرايا)، vk.
 *  2. الاستخراج العام من الصفحة ([Generic]): يكفي أغلب المضيفات بلا متصفح.
 *  3. المتصفح المخفي ([Sniffer]) آخر حل فقط: بطيء وثقيل على الجوال.
 * ترويسات الفيديو: Referer وOrigin صفحة المشغّل نفسها، وUser-Agent العميل.
 */
class EmbedResolver(
    private val client: OkHttpClient,
    private val sniffer: Sniffer? = null,
    private val userAgent: () -> String? = { null },
) {
    suspend fun resolve(embed: String, referer: String?, onStreams: ((List<Stream>) -> Unit)? = null): List<Stream> = resolve(embed, referer, depth = 0, onStreams = onStreams)

    private suspend fun resolve(embed: String, referer: String?, depth: Int, onStreams: ((List<Stream>) -> Unit)? = null): List<Stream> {
        val url = if (embed.startsWith("//")) "https:$embed" else embed
        val host = url.toHttpUrlOrNull()?.host?.lowercase() ?: return emptyList()
        // سيرفرات الفيديو قد يحجبها DNS المزوّد مثل مواقع المصادر؛ نفضّل لها
        // DoH، لكن هذا الوسم لا يغيّر سياسة Cloudflare ولا يمنع WebView.
        AnimeHostRouter.markVideoHost(host)
        return when {
            host.endsWith("ok.ru") || host.endsWith("odnoklassniki.ru") -> fallback(url, referer) { OkRu.parse(fetch(url, referer).body) }
            // الفيديو مشفّر ويُفك داخل صفحة MEGA نفسها: لا رابط يلتقطه أحد
            host.endsWith("mega.nz") || host.endsWith("mega.co.nz") -> emptyList()
            host.endsWith("drive.google.com") || host.endsWith("docs.google.com") ->
                listOfNotNull(GoogleDrive.stream(url, userAgent()))
            (host.endsWith("share4max.com") || host.endsWith("share4max.net") || host.contains("megamax") || host.contains("megatuktuk")) && depth == 0 -> fallback(url, referer) { megamax(url, referer, onStreams) }
            host.endsWith("videa.hu") -> fallback(url, referer) { videa(url, referer) }
            host.contains("yonaplay") && depth == 0 -> fallback(url, referer) { yonaplay(url, referer) }
            host.endsWith("vk.com") || host.endsWith("vkvideo.ru") || host.endsWith("vk.ru") ->
                fallback(url, referer) { fetch(url, referer).let { Vk.parse(it.body, headersFor(it.url)) } }
            else -> mirrored(url, referer) ?: generic(url, referer, depth)
        }
    }

    /** المرآة المعروفة لمشغّل يحوّل بسكربت: طلب عادي بنفس المسار، بلا متصفح. */
    private suspend fun mirrored(url: String, referer: String?): List<Stream>? {
        val u = url.toHttpUrlOrNull() ?: return null
        val mirror = Mirrors.of(u.host) ?: return null
        val target = u.newBuilder().host(mirror).build().toString()
        val page = try { fetch(target, url) } catch (e: CancellationException) { throw e } catch (e: UpstreamUnavailable) { if (e.terminal) throw e else null } catch (_: Exception) { null }
        val found = page?.takeIf { it.ok }?.let { Generic.streams(it.body, it.url) }.orEmpty()
        if (found.isEmpty()) {
            Mirrors.forget(u.host)
            return null
        }
        val headers = headersFor(page!!.url)
        return found.take(3).map { Stream(it, headers, null, host(page.url)) }
    }

    /** An extractor exception must still allow the browser path, but never after cancellation. */
    private suspend fun fallback(url: String, referer: String?, extract: suspend () -> List<Stream>): List<Stream> {
        var failure: Exception? = null
        val streams = try { extract() }
        catch (e: CancellationException) { throw e }
        catch (e: UpstreamUnavailable) { throw e }
        catch (e: Exception) { failure = e; emptyList() }
        if (streams.isNotEmpty()) return streams
        val captured = sniff(url, referer)
        if (captured.isEmpty()) failure?.let { throw it }
        return captured
    }

    private suspend fun generic(url: String, referer: String?, depth: Int = 0): List<Stream> {
        val page = try { fetch(url, referer) } catch (e: CancellationException) { throw e } catch (e: UpstreamUnavailable) { throw e } catch (_: Exception) { null }
        if (page != null && page.media) return listOf(Stream(page.url, headersFor(page.url), null, host(page.url), page.container))
        if (page != null && page.ok) {
            val found = Generic.streams(page.body, page.url)
            if (found.isNotEmpty()) {
                val headers = headersFor(page.url)
                return found.take(3).map { Stream(it, headers, null, host(page.url)) }
            }
            // غلاف يضمّ المشغّل الحقيقي في iframe: طبقة واحدة بطلب عادي قبل المتصفح المخفي البطيء
            if (depth == 0) {
                val inner = Generic.iframe(page.body, page.url)
                if (inner != null && inner != page.url) {
                    val nested = try { resolve(inner, page.url, depth + 1) } catch (e: CancellationException) { throw e } catch (e: UpstreamUnavailable) { throw e } catch (_: Exception) { emptyList() }
                    if (nested.isNotEmpty()) return nested
                }
            }
        }
        // تحدٍّ (403) أو مشغّل يبني الرابط بسكربت: المتصفح المخفي آخر حل
        return sniff(url, referer)
    }

    private suspend fun videa(url: String, referer: String?): List<Stream> {
        val page = fetch(url, referer)
        val token = Videa.token(page.body) ?: return emptyList()
        val seed = (1..8).map { "abcdefghijklmnopqrstuvwxyz0123456789".random() }.joinToString("")
        val q = page.url.toHttpUrlOrNull()?.queryParameter("v") ?: url.toHttpUrlOrNull()?.queryParameter("v") ?: return emptyList()
        val xmlUrl = "https://videa.hu/player/xml?v=$q&_s=$seed&_t=${token.take(16)}"
        val headers = Headers.Builder().add("Referer", page.url).apply { userAgent()?.let { add("User-Agent", it) } }.build()
        val xml = client.newCall(GET(xmlUrl, headers)).await().use { r ->
            val body = r.body.string()
            if (body.trimStart().startsWith("<?xml")) body
            else {
                val xs = r.header("x-videa-xs") ?: return emptyList()
                String(Videa.rc4(java.util.Base64.getMimeDecoder().decode(body.trim()), token.substring(16) + seed + xs), Charsets.UTF_8)
            }
        }
        return Videa.toStreams(Videa.sources(xml), page.url, userAgent())
    }

    /** yonaplay يغلّف سيرفرات أخرى: نفك قائمته ونحل كل سيرفر فيها (عدا Mega). */
    private suspend fun yonaplay(url: String, referer: String?): List<Stream> {
        val page = fetch(url, referer)
        val origin = page.url.toHttpUrlOrNull()?.let { "${it.scheme}://${it.host}" } ?: return emptyList()
        suspend fun post(path: String, body: String): String {
            val req = okhttp3.Request.Builder().url("$origin/api/$path")
                .post(body.toRequestBody("application/json".toMediaType()))
                .header("X-Requested-With", "XMLHttpRequest")
                .header("Accept", "application/json")
                .header("Referer", page.url)
                .header("Origin", origin)
                .apply { userAgent()?.let { header("User-Agent", it) } }
                .build()
            return client.newCall(req).await().use { it.body.string() }
        }
        val session = Yonaplay.session(post("init-session.php", "{}")) ?: return emptyList()
        val servers = Yonaplay.servers(post("sources.php", """{"code":${quote(session.code)}}"""))
        val out = mutableListOf<Stream>()
        for (s in servers) {
            if (s.name.contains("mega", ignoreCase = true)) continue
            val body = """{"code":${quote(session.code)},"token":${quote(s.token)},"key":${quote(session.key)}}"""
            val target = Yonaplay.payload(post("api.php", body))?.let { Yonaplay.decrypt(it, session.key) } ?: continue
            if (target.contains("mega.nz")) continue
            val got = try { resolve(target, page.url, depth = 1) } catch (e: CancellationException) { throw e } catch (_: Exception) { emptyList() }
            out += got.map { it.copy(quality = it.quality ?: s.quality, label = "yonaplay/${s.name.lowercase()}") }
            if (out.size >= 2) break
        }
        return out
    }

    private fun quote(s: String) = kotlinx.serialization.json.JsonPrimitive(s).toString()

    private suspend fun sniff(url: String, referer: String?): List<Stream> {
        val got = sniffer?.sniff(url, referer) ?: return emptyList()
        // المشغّل حوّل إلى مرآة بنفس المسار: المرة القادمة طلب عادي إليها
        val from = url.toHttpUrlOrNull()
        val to = got.page?.toHttpUrlOrNull()
        if (from != null && to != null && from.host != to.host && from.encodedPath == to.encodedPath) Mirrors.learn(from.host, to.host)
        return listOf(got)
    }

    /** نُبقي محاولتين فقط قيد العمل، ونرجع عند أول مرآة صالحة بدل انتظار البطيئة. */
    private suspend fun megamax(url: String, referer: String?, onStreams: ((List<Stream>) -> Unit)?): List<Stream> {
        val first = fetch(url, referer)
        val version = Megamax.version(first.body) ?: return emptyList()
        val headers = Headers.Builder().apply {
            add("X-Inertia", "true")
            add("X-Inertia-Version", version)
            add("X-Inertia-Partial-Component", "files/mirror/video")
            add("X-Inertia-Partial-Data", "streams")
            add("X-Requested-With", "XMLHttpRequest")
            add("Accept", "text/html, application/xhtml+xml")
            add("Referer", first.url)
        }.build()
        val body = client.newCall(GET(first.url, headers)).await().use { it.body.string() }
        val mirrors = Megamax.mirrors(body).take(if (onStreams == null) MEGAMAX_TRIES else 20)
        return coroutineScope {
            val results = Channel<List<Stream>>(Channel.UNLIMITED)
            val jobs = mutableListOf<kotlinx.coroutines.Job>()
            var next = 0
            var pending = 0
            val gathered = mutableListOf<Stream>()
            fun CoroutineScope.startNext() {
                if (next >= mirrors.size) return
                val mirror = mirrors[next++]
                pending++
                jobs += launch {
                    val streams = try {
                        resolve(mirror.link, first.url, depth = 1)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        emptyList()
                    }
                    results.send(streams.map { it.copy(quality = it.quality ?: mirror.quality, label = "megamax/${mirror.driver}") })
                }
            }
            startNext()
            startNext()
            while (pending > 0) {
                val streams = results.receive()
                pending--
                if (streams.isNotEmpty()) {
                    if (onStreams == null) {
                        jobs.forEach { it.cancel() }
                        return@coroutineScope streams
                    }
                    gathered += streams
                    onStreams(streams)
                }
                startNext()
            }
            gathered.distinctBy { it.url }
        }
    }

    private fun headersFor(pageUrl: String): Map<String, String> {
        val origin = pageUrl.toHttpUrlOrNull()?.let { "${it.scheme}://${it.host}" } ?: return emptyMap()
        return buildMap {
            put("Referer", pageUrl)
            put("Origin", origin)
            userAgent()?.let { put("User-Agent", it) }
        }
    }

    private class UpstreamUnavailable(message: String, val terminal: Boolean) : java.io.IOException(message)

    /** [media]: الرابط ملف فيديو نفسه لا صفحة مشغّل؛ لا يُقرأ منه إلا أوله. */
    private class Page(val url: String, val body: String, val ok: Boolean, val media: Boolean = false, val container: Container? = null)

    /** إضافات تسمّي ملف الفيديو نفسه «سيرفرًا»: قراءته كصفحة كانت تُنزل الفيلم كله في الذاكرة. */
    private fun media(r: Response): Page? {
        if (!r.isSuccessful) return null
        val type = r.header("Content-Type").orEmpty().substringBefore(';').trim().lowercase()
        val head = r.peekBody(16).bytes()
        val file = head.size >= 8 && String(head, 4, 4, Charsets.ISO_8859_1) == "ftyp"
        val playlist = String(head, Charsets.ISO_8859_1).startsWith("#EXTM3U")
        // ترويسة video/ على صفحة نصية ليست فيديو
        val text = String(head, Charsets.ISO_8859_1).trimStart().startsWith("<")
        if (!file && !playlist && (text || !type.startsWith("video/"))) return null
        return Page(r.request.url.toString(), "", ok = true, media = true, container = if (playlist) Container.HLS else if (file) Container.MP4 else null)
    }

    private suspend fun fetch(url: String, referer: String?): Page {
        val headers = Headers.Builder().apply {
            referer?.let { add("Referer", it) }
            userAgent()?.let { add("User-Agent", it) }
        }.build()
        return client.newCall(GET(url, headers)).await().use { r ->
            media(r)?.let { return@use it }
            val body = r.peekBody(MAX_PAGE_BYTES).string()
            val doc = Jsoup.parse(body)
            doc.select("script, style").remove()
            val visible = doc.text()
            val removed = Regex("""(?i)^File was deleted$|File is no longer available as it expired or has been deleted\.|We can't find the video you are looking for\.|Video not found""").containsMatchIn(visible)
            if (removed || r.code == 404 || r.code == 410) throw UpstreamUnavailable(
                "${if (removed) "UPSTREAM_REMOVED" else "UPSTREAM_HTTP_${r.code}"}: ${r.request.url.host}",
                terminal = removed || r.code == 410,
            )
            Page(r.request.url.toString(), body, r.isSuccessful)
        }
    }

    private fun host(url: String) = url.toHttpUrlOrNull()?.host?.removePrefix("www.").orEmpty()

    companion object {
        /** أسماء السيرفرات التي نعرف أنها لا تُشغَّل الآن (تُترك بلا محاولة). */
        val UNSUPPORTED = setOf("mega")
        private const val MEGAMAX_TRIES = 5
        /** أكبر من أي صفحة مشغّل بكثير. */
        private const val MAX_PAGE_BYTES = 8L * 1024 * 1024
    }
}

internal object OkRu {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    private val QUALITY = mapOf(
        "mobile" to 144, "lowest" to 240, "low" to 360, "sd" to 480,
        "hd" to 720, "full" to 1080, "quad" to 1440, "ultra" to 2160,
    )

    /** `data-options` ← `flashvars.metadata` (نص JSON داخل JSON) ← روابط كل جودة. */
    fun parse(html: String): List<Stream> {
        val options = Jsoup.parse(html).selectFirst("[data-options]")?.attr("data-options") ?: return emptyList()
        val flashvars = runCatching { json.parseToJsonElement(options).jsonObject["flashvars"]?.jsonObject }.getOrNull() ?: return emptyList()
        val raw = flashvars["metadata"] ?: return emptyList()
        val meta = runCatching {
            if (raw is JsonObject) raw else json.parseToJsonElement(raw.jsonPrimitive.content).jsonObject
        }.getOrNull() ?: return emptyList()
        val headers = mapOf("Referer" to "https://ok.ru/", "Origin" to "https://ok.ru")
        val files = meta["videos"]?.jsonArray.orEmpty().mapNotNull { v ->
            val o = v.jsonObject
            val url = o["url"]?.jsonPrimitive?.content?.takeIf { it.startsWith("http") } ?: return@mapNotNull null
            val name = o["name"]?.jsonPrimitive?.content.orEmpty()
            Stream(url, headers, QUALITY[name], "ok.ru $name", Container.MP4)
        }
        val hls = meta["hlsManifestUrl"]?.jsonPrimitive?.content?.takeIf { it.startsWith("http") }
            ?.let { Stream(it, headers, null, "ok.ru auto", Container.HLS) }
        return listOfNotNull(hls) + files.sortedByDescending { it.quality ?: 0 }
    }
}

internal object FourShared {
    fun parse(html: String): List<Stream> =
        Generic.streams(html, "https://www.4shared.com/")
            .map { Stream(it, mapOf("Referer" to "https://www.4shared.com/"), null, "4shared") }
}

/**
 * Google Drive: صفحة المعاينة لا تعطي رابطًا، لكن رابط التنزيل المؤكَّد يعيد
 * `video/mp4` بدعم المدى (التقديم والتأخير). جُرّب على ملف حلقة حقيقي من WitAnime.
 */
internal object GoogleDrive {
    private val ID = Regex("""/file/d/([A-Za-z0-9_-]{10,})|[?&]id=([A-Za-z0-9_-]{10,})""")

    fun stream(url: String, userAgent: String?): Stream? {
        val m = ID.find(url) ?: return null
        val id = m.groupValues[1].ifEmpty { m.groupValues[2] }
        return Stream(
            "https://drive.usercontent.google.com/download?id=$id&export=download&confirm=t",
            buildMap { userAgent?.let { put("User-Agent", it) } },
            null,
            "google drive",
            Container.MP4,
        )
    }
}

/** megamax (share4max): Inertia بجودات، ولكل جودة مرايا على مضيفات أخرى. */
internal object Megamax {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    /** ترتيب المرايا: الأسهل استخراجًا والأثبت أولًا. */
    private val PREFERENCE = listOf("mp4upload", "earnvids", "lulustream", "streamhg", "streamwish", "mixdrop", "krakenfiles", "fileupload", "voe")

    data class Mirror(val driver: String, val link: String, val quality: Int?)

    fun version(html: String): String? = runCatching {
        val data = Jsoup.parse(html).selectFirst("script[data-page]")?.data() ?: return null
        json.parseToJsonElement(data).jsonObject["version"]?.jsonPrimitive?.contentOrNull
    }.getOrNull()

    fun mirrors(body: String): List<Mirror> = runCatching {
        val data = json.parseToJsonElement(body).jsonObject["props"]?.jsonObject?.get("streams")?.jsonObject?.get("data")?.jsonArray
            ?: return emptyList()
        data.flatMap { q ->
            val o = q.jsonObject
            val quality = o["label"]?.jsonPrimitive?.contentOrNull?.let { Regex("""(\d{3,4})p""").find(it)?.groupValues?.get(1)?.toIntOrNull() }
            o["mirrors"]?.jsonArray.orEmpty().mapNotNull { m ->
                val mo = m.jsonObject
                val link = mo["link"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                Mirror(mo["driver"]?.jsonPrimitive?.contentOrNull.orEmpty(), link, quality)
            }
        }.sortedWith(
            compareByDescending<Mirror> { it.quality ?: 0 }
                .thenBy { PREFERENCE.indexOf(it.driver).let { i -> if (i < 0) PREFERENCE.size else i } },
        )
    }.getOrDefault(emptyList())
}

/** vk: صفحة video_ext.php تحمل `"url720":"…"` و`"hls":"…"` حين تُفتح من جوال. */
internal object Vk {
    private val FIELD = Regex(""""(url(\d{3,4})|hls)"\s*:\s*"([^"]+)"""")

    fun parse(html: String, headers: Map<String, String>): List<Stream> =
        FIELD.findAll(html).mapNotNull { m ->
            val url = m.groupValues[3].replace("\\/", "/").takeIf { it.startsWith("http") } ?: return@mapNotNull null
            val q = m.groupValues[2].toIntOrNull()
            Stream(url, headers, q, "vk ${m.groupValues[1]}", if (q == null) Container.HLS else Container.MP4)
        }.distinctBy { it.url }.sortedByDescending { if (it.quality == null) Int.MAX_VALUE else it.quality }.toList()
}
