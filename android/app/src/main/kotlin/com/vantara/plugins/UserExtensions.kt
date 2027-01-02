package com.vantara.plugins

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import dev.vantara.spike.ContentWarning
import dev.vantara.spike.SourceSpec
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.io.File
import java.net.URI
import java.security.MessageDigest

/**
 * مستودعات إضافات المانجا التي يضيفها المستخدم (صيغة Mihon/Keiyoushi):
 *
 *   <base>/repo.json        { meta: { name, signingKeyFingerprint }, index_v2?: رابط index.pb }
 *   index.pb (v2، Keiyoushi اليوم): protobuf مضغوط gzip فيه الإضافات ورابط APK كل منها
 *   <base>/index.min.json   (v1) [{ name, pkg, apk, lang, version, nsfw, sources: [{ id, name, lang }] }]
 *   <base>/apk/<apk>        (v1)
 *
 * الإضافة كود يعمل داخل التطبيق، فالثقة بالمستودع لا بالملف: كل APK يجب أن يكون
 * موقَّعًا بالمفتاح الذي أعلنه المستودع (كما في Mihon)، وبصمته SHA-256 تُثبَّت عند
 * التثبيت فلا يُحمَّل بعدها ملف تغيّر. إضافات الأنمي (Aniyomi) لها واجهة أخرى.
 */
object RepoIndex {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val SHA256 = Regex("^[0-9a-f]{64}$")

    /** `extensionListUrl` (الحقل 102): قائمة الإضافات في ملف مستقل؛ تُتبع مرة واحدة لا أكثر. */
    data class Meta(val name: String, val fingerprint: String, val iconUrl: String? = null, val extensionListUrl: String? = null)
    /** اسم حزمة Android: مقاطع تبدأ بحرف، فلا «..» ولا فواصل مسار تصل لمسار ملف. */
    val PKG = Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$")
    data class Source(val id: String, val name: String, val lang: String, val baseUrl: String = "")
    data class Extension(
        val name: String, val pkg: String, val apkUrl: String, val lang: String, val version: String,
        val lib: Double, val nsfw: Boolean, val sources: List<Source>, val iconUrl: String? = null,
        /** رقم الإصدار كما يعلنه الفهرس (منع الرجوع لإصدار أقدم)؛ 0 = غير معلن فلا مقارنة. */
        val versionCode: Long = 0,
        /** محتوى مختلط (الحقل 7 == 2 في index.pb مثل Mangakakalot وMangaDex وMangaFire): للإثراء فقط. */
        val mixed: Boolean = nsfw,
        /** محتوى مخصص للكبار صراحةً في index.pb (الحقل 7 == 3): يُحجب نهائيًا عند التثبيت والعرض. */
        val adultOnly: Boolean = false,
    ) {
        val anime: Boolean get() = pkg.contains(".animeextension.")
    }

    /** Canonicalize public GitHub raw aliases and accept either supported index format. */
    fun base(input: String): String {
        val raw = input.trim().removeSuffix("/")
        val uri = runCatching { URI(raw) }.getOrNull() ?: error("رابط المستودع غير صالح")
        require(uri.scheme.equals("https", ignoreCase = true) && uri.host != null && uri.rawUserInfo == null && uri.port == -1) { "المستودع يحتاج رابط HTTPS عاديًا" }
        require(uri.rawQuery == null && uri.rawFragment == null) { "رابط المستودع لا يحمل استعلامًا" }
        val path = uri.rawPath.orEmpty()
        val github = if (uri.host.equals("github.com", ignoreCase = true))
            Regex("^/([^/]+)/([^/]+)/raw/(?:refs/heads/)?(.+)$").matchEntire(path) else null
        val canonical = if (github != null)
            "https://raw.githubusercontent.com/${github.groupValues[1]}/${github.groupValues[2]}/${github.groupValues[3]}" else raw
        return canonical.replace(Regex("/(index\\.min\\.json|index\\.json|index\\.pb|repo\\.json)$", RegexOption.IGNORE_CASE), "")
    }

    /** رابط index.pb إن أعلنه repo.json (HTTPS فقط)، وإلا null فيُقرأ index.min.json. */
    fun indexV2(repoJson: String): String? {
        val url = (json.parseToJsonElement(repoJson).jsonObject["index_v2"])?.jsonPrimitive?.contentOrNull ?: return null
        val uri = runCatching { URI(url) }.getOrNull() ?: return null
        return url.takeIf { uri.scheme.equals("https", ignoreCase = true) && uri.host != null && uri.rawUserInfo == null }
    }

    fun parseMeta(text: String, base: String? = null): Meta {
        val meta = json.parseToJsonElement(text).jsonObject["meta"]?.jsonObject ?: error("repo.json بلا meta")
        val name = meta["name"]?.jsonPrimitive?.contentOrNull?.take(80)?.ifBlank { null } ?: error("المستودع بلا اسم")
        val fingerprint = meta["signingKeyFingerprint"]?.jsonPrimitive?.contentOrNull?.lowercase()?.replace(":", "")
        require(fingerprint != null && SHA256.matches(fingerprint)) { "المستودع لا يعلن مفتاح توقيع؛ لا نشغّل كودًا بلا توقيع معروف" }
        return Meta(name, fingerprint, declaredIcon(meta, base))
    }

    /** Public image metadata only: relative references resolve against the repository root. */
    fun iconUrl(raw: String?, base: String? = null): String? = runCatching {
        require(!raw.isNullOrBlank() && raw.length <= 2048)
        val reference = URI(raw.trim())
        val uri = if (reference.isAbsolute) reference else {
            require(base != null)
            URI("${this.base(base)}/").resolve(reference)
        }.normalize()
        require(uri.scheme.equals("https", true) && uri.host != null && uri.rawUserInfo == null && uri.port == -1)
        require(uri.rawFragment == null)
        val path = uri.rawPath.orEmpty()
        val github = if (uri.host.equals("github.com", true))
            Regex("^/([^/]+)/([^/]+)/raw/(?:refs/heads/)?(.+)$").matchEntire(path) else null
        val rawGithub = if (uri.host.equals("raw.githubusercontent.com", true))
            Regex("^/([^/]+)/([^/]+)/refs/heads/(.+)$").matchEntire(path) else null
        val match = github ?: rawGithub
        if (match != null) {
            "https://raw.githubusercontent.com/${match.groupValues[1]}/${match.groupValues[2]}/${match.groupValues[3]}" +
                (uri.rawQuery?.let { "?$it" } ?: "")
        } else uri.toASCIIString()
    }.getOrNull()

    /** Mihon's legacy index protocol publishes one package image at this path. No APK download. */
    fun legacyIconUrl(base: String, pkg: String): String? =
        if (PKG.matches(pkg)) runCatching { iconUrl("icon/$pkg.png", this.base(base)) }.getOrNull() else null

    private fun declaredIcon(value: JsonObject, base: String? = null): String? = sequenceOf("iconUrl", "logo", "icon")
        .mapNotNull { key -> (value[key] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull }
        .mapNotNull { iconUrl(it, base) }.firstOrNull()

    fun parseIndex(text: String, base: String): List<Extension> {
        val list = json.parseToJsonElement(text) as? JsonArray ?: error("index.min.json ليس قائمة")
        require(list.size <= 5000) { "المستودع أكبر من الحد" }
        return list.mapNotNull { element ->
            val o = element as? JsonObject ?: return@mapNotNull null
            val pkg = o["pkg"]?.jsonPrimitive?.contentOrNull?.takeIf { PKG.matches(it) } ?: return@mapNotNull null
            val apk = o["apk"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            if (!Regex("^[A-Za-z0-9._-]+\\.apk$").matches(apk) || !Regex("^[A-Za-z0-9_.]+$").matches(pkg)) return@mapNotNull null
            val version = o["version"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val lib = version.split('.').take(2).joinToString(".").toDoubleOrNull() ?: return@mapNotNull null
            val sources = (o["sources"] as? JsonArray).orEmpty().mapNotNull { s ->
                val so = s as? JsonObject ?: return@mapNotNull null
                val id = so["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                Source(id, so["name"]?.jsonPrimitive?.contentOrNull ?: pkg, so["lang"]?.jsonPrimitive?.contentOrNull ?: "", so["baseUrl"]?.jsonPrimitive?.contentOrNull ?: "")
            }
            Extension(
                name = (o["name"]?.jsonPrimitive?.contentOrNull ?: pkg).removePrefix("Tachiyomi: ").removePrefix("Aniyomi: "),
                pkg = pkg, apkUrl = "$base/apk/$apk", lang = o["lang"]?.jsonPrimitive?.contentOrNull ?: "",
                version = version, lib = lib, nsfw = (o["nsfw"]?.jsonPrimitive?.intOrNull ?: 0) == 1, sources = sources, iconUrl = declaredIcon(o, base) ?: legacyIconUrl(base, pkg),
                versionCode = o["code"]?.jsonPrimitive?.longOrNull?.takeIf { it > 0 } ?: 0,
            )
        }
    }

    /**
     * index.pb (v2): Index { 1 name, 3 signingKeyFingerprint, 101 { 1 Extension... } }
     * Extension { 1 name, 2 pkg, 3 { 1 apkUrl, 2 iconUrl }, 4 lib, 6 versionName, 7 contentWarning (1 آمن، 2 مختلط، 3 للكبار),
     *             8 Source (Mihon) / 9 Source (Aniyomi) { 1 id, 2 name, 3 lang } }
     * يُفك يدويًا (حقول قليلة ثابتة) بلا مخطط مولَّد.
     */
    fun parseIndexV2(raw: ByteArray, base: String? = null): Pair<Meta, List<Extension>> {
        val top = Pb(unpack(raw)).fields()
        val name = top.text(1)?.take(80)?.ifBlank { null } ?: error("فهرس المستودع بلا اسم")
        val fingerprint = top.text(3)?.lowercase()?.replace(":", "")
        require(fingerprint != null && SHA256.matches(fingerprint)) { "المستودع لا يعلن مفتاح توقيع؛ لا نشغّل كودًا بلا توقيع معروف" }
        val listUrl = top.text(102)?.takeIf { it.startsWith("https://") }
        return Meta(name, fingerprint, extensionListUrl = listUrl) to entries(top.all(101).flatMap { Pb(it).fields().all(1) }, base)
    }

    /** ملف `extensionListUrl`: ExtensionList { 1 Extension... } بلا اسم ولا مفتاح (يُحكم بمفتاح المستودع). */
    fun parseExtensionList(raw: ByteArray, base: String? = null): List<Extension> = entries(Pb(unpack(raw)).fields().all(1), base)

    private fun unpack(raw: ByteArray) = if (raw.size > 2 && raw[0] == 0x1f.toByte() && raw[1] == 0x8b.toByte()) gunzip(raw, 32 * 1024 * 1024) else raw

    private fun entries(list: List<ByteArray>, base: String?): List<Extension> {
        require(list.size <= 5000) { "المستودع أكبر من الحد" }
        return list.mapNotNull { entry ->
            val e = Pb(entry).fields()
            val pkg = e.text(2)?.takeIf { PKG.matches(it) } ?: return@mapNotNull null
            val assets = e.bytes(3)?.let { Pb(it).fields() } ?: return@mapNotNull null
            val apkUrl = assets.text(1)?.takeIf { it.startsWith("https://") } ?: return@mapNotNull null
            val version = e.text(6) ?: return@mapNotNull null
            val lib = e.text(4)?.toDoubleOrNull() ?: version.split('.').take(2).joinToString(".").toDoubleOrNull() ?: return@mapNotNull null
            // Aniyomi's schema reserves field 8 for torrent metadata and publishes anime
            // sources in field 9. Older anime publishers used Mihon's field 8; only use that
            // schema when field 9 is absent, never concatenate two incompatible field sets.
            val sourceField = if (pkg.contains(".animeextension.") && e.has(9)) 9 else 8
            val declaredSources = e.all(sourceField)
            val parsedSources = declaredSources.mapNotNull { bytes ->
                val so = Pb(bytes).fields()
                val id = so.varint(1)?.takeIf { it != 0L }?.toString() ?: return@mapNotNull null
                val name = so.text(2)?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                val lang = so.text(3)?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                Source(id, name, lang, so.text(4) ?: "")
            }
            val sources = parsedSources.takeIf {
                it.size == declaredSources.size && it.map { source -> source.id }.distinct().size == it.size
            }.orEmpty()
            val langs = sources.map { it.lang }.distinct()
            val warningCode = e.varint(7) ?: 0L
            Extension(
                name = e.text(1) ?: pkg, pkg = pkg, apkUrl = apkUrl, lang = langs.singleOrNull() ?: "all",
                version = version, lib = lib, nsfw = warningCode == 3L, sources = sources,
                iconUrl = iconUrl(assets.text(2), base),
                versionCode = e.varint(5)?.takeIf { it > 0 } ?: 0,
                mixed = warningCode >= 2L,
                adultOnly = warningCode == 3L,
            )
        }
    }

    private fun gunzip(raw: ByteArray, limit: Int): ByteArray =
        java.util.zip.GZIPInputStream(raw.inputStream()).use { input ->
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
                require(out.size() <= limit) { "فهرس المستودع أكبر من الحد" }
            }
            out.toByteArray()
        }

    /** قارئ protobuf صغير: حقول varint ونصوص/رسائل فقط (ما يحتاجه الفهرس). */
    private class Pb(private val b: ByteArray) {
        class Fields(private val map: Map<Int, List<Any>>) {
            fun has(f: Int): Boolean = map.containsKey(f)
            fun all(f: Int): List<ByteArray> = map[f].orEmpty().filterIsInstance<ByteArray>()
            fun bytes(f: Int): ByteArray? = all(f).firstOrNull()
            fun text(f: Int): String? = bytes(f)?.toString(Charsets.UTF_8)
            fun varint(f: Int): Long? = map[f].orEmpty().filterIsInstance<Long>().firstOrNull()
        }
        private var i = 0
        private fun varint(): Long {
            var r = 0L; var shift = 0
            while (true) {
                require(i < b.size && shift < 64) { "فهرس تالف" }
                val c = b[i++].toInt() and 0xff
                r = r or ((c and 0x7f).toLong() shl shift)
                if (c < 0x80) return r
                shift += 7
            }
        }
        fun fields(): Fields {
            val map = HashMap<Int, MutableList<Any>>()
            while (i < b.size) {
                val key = varint()
                val field = (key ushr 3).toInt()
                when ((key and 7).toInt()) {
                    0 -> map.getOrPut(field) { mutableListOf() }.add(varint())
                    2 -> {
                        val len = varint().toInt()
                        require(len >= 0 && i + len <= b.size) { "فهرس تالف" }
                        map.getOrPut(field) { mutableListOf() }.add(b.copyOfRange(i, i + len)); i += len
                    }
                    1 -> i += 8
                    5 -> i += 4
                    else -> error("فهرس تالف")
                }
            }
            return Fields(map)
        }
    }

    /**
     * Some real Aniyomi publishers currently include complete source identities in their legacy
     * index.min.json while the same package's v2 protobuf entry has no source metadata.
     * Supplement *metadata only*; never replace the v2 APK URL, version, warning, package or
     * repository signing key. A mismatch must be left untouched rather than guess identities.
     */
    fun fillMissingSourcesFromLegacy(v2: List<Extension>, legacy: List<Extension>): List<Extension> {
        val byPackage = legacy.groupBy { it.pkg }
        return v2.map { current ->
            if (current.sources.isNotEmpty()) return@map current
            val old = byPackage[current.pkg]?.singleOrNull()
                ?.takeIf { it.version == current.version }
                ?.takeIf { it.versionCode == 0L || current.versionCode == 0L || it.versionCode == current.versionCode }
                ?.takeIf { it.sources.isNotEmpty() }
                ?: return@map current
            val ids = old.sources.map { it.id }
            if (ids.distinct().size != ids.size ||
                ids.any { it.toLongOrNull() == null } ||
                old.sources.any { it.name.isBlank() || it.lang.isBlank() }) return@map current
            current.copy(sources = old.sources)
        }
    }

    /**
     * المصادر التي تظهر في التطبيق: العربية إن وُجدت، وإلا مصادر لغة الإضافة. حزمة متعددة اللغات بلا عربي (`all`): كان
     * يُؤخذ أول مصدر بترتيب الفهرس (عشوائي بين الإصدارات)، والآن اختيار ثابت معلن (UE1): الإنجليزية، وإلا أصغر رمز لغة.
     */
    fun visibleSources(ext: Extension): List<Source> =
        ext.sources.filter { it.lang.equals("ar", ignoreCase = true) }.ifEmpty {
            ext.sources.filter { it.lang.equals(ext.lang, ignoreCase = true) }.ifEmpty {
                ext.sources.filter { it.lang.equals("en", ignoreCase = true) }.ifEmpty {
                    ext.sources.minByOrNull { "${it.lang.lowercase()}|${it.id}" }?.let(::listOf).orEmpty()
                }
            }
        }
}

/**
 * بوابة الحجب الإلزامية الأصلية على مستوى المحرك (Android):
 * تمنع تثبيت أو تحميل أي إضافة متخصصة في الإباحية أو NSFW أو BL/GL حتى لو تجاوز الاستدعاء طبقة الواجهة.
 * المصادر العامة الموسومة MIXED (مثل MangaDex) تبقى قابلة للتثبيت كـMIXED للإثراء فقط وتُفلتر أعمالها.
 */
object NativeSourcePolicy {
    private val BLOCKED_PATTERN = Regex(
        """(?:^|[^a-z0-9])(?:hentai|nhentai|porn|pornhwa|xxx|nsfw|smut|erotic|erotica|doujin|doujinshi|goon|gooner|yaoi|yuri|boys[\s._-]?love|girls[\s._-]?love|bl[\s._-]?(?:manhwa|manga|scans?)|gl[\s._-]?(?:manhwa|manga|scans?)|r[\s._-]?18|18\s?\+|\+\s?18|manhwa[\s._-]?18|manga[\s._-]?18|bato[\s._-]?18|hitomi|pururin|luscious|tsumino|8muses|myreadingmanga|manytoon|multporn|hiperdex|toonily|mangahentai|imhentai|koharu|anchira|manhwaclan|mangadistrict|omega[\s._-]?scans?|vyvymanga|هنتاي|للكبار|إباحي|اباحي)(?:$|[^a-z0-9])|(?:hentai|nhentai|pornhwa|multporn|hiperdex|toonily|manytoon|imhentai|manhwa18|manga18|myreadingmanga|luscious|tsumino|pururin)""",
        RegexOption.IGNORE_CASE,
    )

    /** متخصص في BL أو GL يُحذف أيًا كان تصنيفه المعلن. النمط نفسه في adult-filter.js (LOVE_SOURCE) بشرحه. */
    private val LOVE_PATTERN = Regex(
        """yaoi|yuri|fujoshi|danmei|baihe|(?:boys?|girls?)[\s._-]?love|shou?nen[\s._-]?ai|shou?jo[\s._-]?ai|lgbt|(?:^|[^a-z0-9@./])[bg]l(?:$|[^a-z0-9])|[a-z0-9]{3}[bg]l\.(?:com|net|org|xyz|fun|me|io|site|online|co)(?:$|[^a-z0-9])|dynasty[\s._-]?scans|lily[\s._-]?manga|platinum[\s._-]?lily|rose[\s._-]?squad|slash[\s._-]?lib|ariverse|lavibitwindroom|بويز لاف|جيرلز لاف|ياوي|يوري""",
        RegexOption.IGNORE_CASE,
    )

    /** مجمّعات غير مفلترة تُصنَّف MIXED (للإثراء فقط كما في Stable: لا رئيسية ولا آخر تحديثات ولا تصفح مباشر). */
    private val MIXED_AGGREGATOR_PATTERN = Regex(
        """(?:^|[^a-z0-9])(?:mangakakalot|manganato|natomanga|nelomanga|manganelo|mangabat|mangairo|weebcentral|weeb[\s._-]?central|mangafire|mangahere|mangadex|bato|batoto|xbato|zbato|mangatoto|mangapark|mangabuddy|mangareader|mangahub|mangago|harimanga|zinmanga|manhwatop|kunmanga|manhuafast|1stkiss|1stkissmanga|kissmanga|coffeemanga|kaliscan|mangaclash|mangaowl|mangakomi)(?:$|[^a-z0-9])""",
        RegexOption.IGNORE_CASE,
    )

    fun isBlockedText(value: String?): Boolean = !value.isNullOrBlank() && (BLOCKED_PATTERN.containsMatchIn(value) || LOVE_PATTERN.containsMatchIn(value))

    fun isMixedText(value: String?): Boolean = !value.isNullOrBlank() && MIXED_AGGREGATOR_PATTERN.containsMatchIn(value)

    fun isBlockedExtension(
        pkg: String?,
        name: String?,
        sources: List<RepoIndex.Source> = emptyList(),
        baseUrls: List<String?> = emptyList(),
        adultOnly: Boolean = false,
    ): Boolean {
        if (adultOnly) return true
        if (isBlockedText(pkg) || isBlockedText(name)) return true
        if (sources.any { isBlockedText(it.name) || isBlockedText(it.baseUrl) }) return true
        if (baseUrls.any { isBlockedText(it) }) return true
        return false
    }

    fun isMixedExtension(
        pkg: String?,
        name: String?,
        sources: List<RepoIndex.Source> = emptyList(),
        baseUrls: List<String?> = emptyList(),
    ): Boolean {
        if (pkg != null && packageSpec(pkg)?.warning == ContentWarning.MIXED) return true
        if (isMixedText(pkg) || isMixedText(name)) return true
        if (sources.any { isMixedText(it.name) || isMixedText(it.baseUrl) }) return true
        if (baseUrls.any { isMixedText(it) }) return true
        return false
    }
}

@Serializable
data class UserRepo(val url: String, val name: String, val fingerprint: String, val iconUrl: String? = null)

@Serializable
data class UserSource(
    val id: String,
    val name: String,
    val lang: String,
    val baseUrl: String = "",
    val supportsLatest: Boolean = true,
)

/** إصدار سابق محفوظ في مخزن الجهاز (Last Known Good): يُرجع إليه إن تعطّل الحالي. */
@Serializable
data class UserVersion(val apkUrl: String, val sha256: String, val versionName: String, val lib: Double, val sources: List<UserSource>)

@Serializable
data class UserExtension(
    val repoUrl: String, val name: String, val pkg: String, val apkUrl: String, val sha256: String,
    val versionName: String, val lib: Double, val lang: String, val nsfw: Boolean, val sources: List<UserSource>,
    val previous: UserVersion? = null,
    /**
     * رقم الإصدار المثبت كما أعلنه الفهرس؛ 0 في سجلات قبل حفظه فلا مقارنة. لا يُستنتج من versionName:
     * Keiyoushi غيّرت مخططه (1.6.0 رقمه 106000، و1.4.6 كان 6).
     */
    val versionCode: Long = 0,
    /**
     * معرّفات مصادر قديمة ← الحالية. المكتبة والتقدّم محفوظة بالمعرّف الذي أُضيف به المصدر
     * (`pkg#id`)، فإن غيّرت الإضافة معرّف مصدرها في تحديث بقيت مكتبتك تصل إليه (PERSISTENT_PLUGINS §3.2).
     */
    val aliases: Map<String, String> = emptyMap(),
    /** Repository image metadata retained independently of runtime source preparation. */
    val iconUrl: String? = null,
    val enabled: Boolean = true,
    val mixed: Boolean = false,
) {
    fun isMixedContent(extraUrls: List<String?> = emptyList()): Boolean =
        nsfw || mixed || NativeSourcePolicy.isMixedExtension(
            pkg = pkg,
            name = name,
            baseUrls = sources.map { it.baseUrl } + extraUrls,
        )

    fun spec(): SourceSpec = SourceSpec(
        label = name, pkg = pkg, expectedLib = lib, apkUrl = apkUrl, sha256 = sha256, versionName = versionName,
        warning = if (isMixedContent()) ContentWarning.MIXED else ContentWarning.SAFE,
        arabicSourceIds = sources.map { it.id }.toSet(), arabicSourceNames = sources.map { it.name },
    )

    fun previousSpec(): SourceSpec? = previous?.let { p ->
        spec().copy(apkUrl = p.apkUrl, sha256 = p.sha256, versionName = p.versionName, expectedLib = p.lib,
            arabicSourceIds = p.sources.map { it.id }.toSet(), arabicSourceNames = p.sources.map { it.name })
    }

    fun asVersion() = UserVersion(apkUrl, sha256, versionName, lib, sources)


    /** معرّف المصدر الحالي لمعرّف محفوظ، باتباع سلسلة الترحيل (بحد، فلا حلقة تعلّق التحميل). */
    fun resolve(id: String): String {
        var at = id
        repeat(8) { if (sources.any { it.id == at }) return at; at = aliases[at] ?: return at }
        return at
    }

    /** يصير الإصدار [next] هو الحالي، ويبقى هذا آخر سليم قبله، وتُرحَّل معرّفات المصادر التي تغيّرت. */
    fun upgradedTo(next: UserExtension): UserExtension {
        val keepPrev = if (next.sha256.equals(sha256, ignoreCase = true)) previous else asVersion()
        return next.copy(previous = keepPrev, aliases = aliases + sourceAliases(sources, next.sources), iconUrl = next.iconUrl ?: iconUrl, enabled = enabled)
    }

    /** الرجوع لآخر سليم: يصير هو الحالي بمصادره، ومعرّفات الإصدار المتعطّل تُرحَّل إليه. */
    fun rolledBack(): UserExtension? = previous?.let { p ->
        copy(apkUrl = p.apkUrl, sha256 = p.sha256, versionName = p.versionName, lib = p.lib, sources = p.sources,
            previous = null, versionCode = 0, aliases = aliases + sourceAliases(sources, p.sources))
    }
}

/**
 * ترحيل معرّفات المصادر بين إصدارين: معرّف اختفى يُربط بمصدر جديد له الاسم واللغة نفسهما فقط إن كان
 * المطابق الوحيد. التطابق الغامض لا يُرحَّل تلقائيًا (Keiyoushi غيّرت معرّفات 53 حزمة، منها ar.mangahub).
 */
fun sourceAliases(from: List<UserSource>, to: List<UserSource>): Map<String, String> {
    val ids = to.map { it.id }.toSet()
    fun key(s: UserSource) = s.name.trim().lowercase() + "\u0000" + s.lang.trim().lowercase()
    val byKey = to.groupBy(::key)
    return from.filter { it.id !in ids }.mapNotNull { old ->
        byKey[key(old)]?.singleOrNull()?.let { old.id to it.id }
    }.toMap()
}

@Serializable
data class UserExtensionState(
    val repos: List<UserRepo> = emptyList(),
    val extensions: List<UserExtension> = emptyList(),
    /** Hides only the old optional catalogue; installed packages and account choices are retained. */
    val readyCatalogDismissed: Boolean = false,
    /**
     * حزم كانت مدمجة ورُحّلت (BuiltinMigration) أو ثُبّتت/حُذفت كإضافة: لها حالة واحدة بعدها، مثبّتة أو لا، ومسار
     * المدمجة لها مغلق فلا تعود وحدها بعد حذفها.
     */
    val formerBuiltins: List<String> = emptyList(),
) {
    /**
     * تصنيف المثبّت كما يعلنه مستودعه الآن. كان «مختلط» يلتصق بالمصدر للأبد ولو صار آمنًا في المستودع: MangaCloud آمن فيه، وصفحته عند المالك
     * «مختلط» مقفلة (2 يناير 2027). يرجع الحالة نفسها إن لم يتغيّر شيء. أنماط المجمّعات (NativeSourcePolicy) تُحسب فوقه عند كل قراءة.
     */
    fun relabelled(repoUrl: String, listed: List<RepoIndex.Extension>): UserExtensionState {
        val now = listed.associateBy { it.pkg }
        val next = extensions.map { mine -> now[mine.pkg]?.takeIf { mine.repoUrl == repoUrl }?.let { mine.copy(nsfw = it.nsfw, mixed = it.mixed) } ?: mine }
        return if (next == extensions) this else copy(extensions = next)
    }
}

/** الحالة في ملف خاص بالتطبيق؛ الكتابة ذرّية فلا يفسدها إغلاق مفاجئ. */
class UserExtensionStore(private val file: File) {
    private val shared = open(file)

    val state: UserExtensionState get() = shared.state
    /** ES1: نسخة الحالة التالفة التي نُقلت جانبًا عند الإقلاع، أو null. */
    val quarantined: File? get() = shared.quarantined

    class InstallToken internal constructor(
        internal val owner: UserExtensionStore,
        val pkg: String,
        val repository: UserRepo,
        val previous: UserExtension?,
        internal val packageRevision: Long,
        internal val repositoryRevision: Long,
    )

    fun update(change: (UserExtensionState) -> UserExtensionState): UserExtensionState = synchronized(shared) {
        // An older bridge must transform the current durable state, never its original snapshot.
        shared.refresh()
        val next = change(state)
        shared.storage.write(shared.json.encodeToString(UserExtensionState.serializer(), next))
        shared.accept(next)
        next
    }

    fun registerRepository(repo: UserRepo): UserExtensionState = synchronized(shared) {
        shared.refresh()
        val pinned = state.repos.singleOrNull { it.url == repo.url }
        check(pinned == null || pinned.fingerprint.equals(repo.fingerprint, ignoreCase = true)) {
            "MANGA_REPOSITORY_KEY_CHANGED"
        }
        update { it.copy(repos = it.repos.filterNot { old -> old.url == repo.url } + repo) }
    }

    /** Capture intent before downloading or loading third-party code. No network under this monitor. */
    fun beginInstall(pkg: String, repoUrl: String): InstallToken = synchronized(shared) {
        require(RepoIndex.PKG.matches(pkg)) { "معرّف الإضافة غير صالح" }
        shared.refresh()
        val repo = state.repos.singleOrNull { it.url == repoUrl } ?: error("MANGA_REPOSITORY_CHANGED")
        InstallToken(this, pkg, repo, state.extensions.singleOrNull { it.pkg == pkg },
            shared.packageRevisions[pkg] ?: 0, shared.repositoryRevisions[repoUrl] ?: 0)
    }

    /** Lock order is store -> publication. Validation must not mutate registry state. */
    fun commitInstall(token: InstallToken, user: UserExtension, publicationLock: Any,
        validate: () -> Unit = {}, publish: (UserExtensionState) -> Unit): UserExtensionState = synchronized(shared) {
        shared.refresh()
        check(token.owner === this && user.pkg == token.pkg && user.repoUrl == token.repository.url) { "MANGA_PACKAGE_CHANGED" }
        check((shared.packageRevisions[token.pkg] ?: 0) == token.packageRevision &&
            state.extensions.singleOrNull { it.pkg == token.pkg } == token.previous) { "MANGA_PACKAGE_CHANGED" }
        check((shared.repositoryRevisions[token.repository.url] ?: 0) == token.repositoryRevision &&
            state.repos.singleOrNull { it.url == token.repository.url } == token.repository) { "MANGA_REPOSITORY_CHANGED" }
        synchronized(publicationLock) {
            validate()
            val next = update { it.copy(extensions = it.extensions.filterNot { old -> old.pkg == user.pkg } + user) }
            // An explicit same-version reinstall is still a newer intent than another staged request.
            shared.packageRevisions[user.pkg] = (shared.packageRevisions[user.pkg] ?: 0) + 1
            publish(next)
            next
        }
    }

    fun uninstall(pkg: String, publicationLock: Any, publish: (UserExtensionState) -> Unit,
        erase: () -> Unit): UserExtensionState = synchronized(shared) {
        require(RepoIndex.PKG.matches(pkg)) { "معرّف الإضافة غير صالح" }
        synchronized(publicationLock) {
            val next = update { it.copy(extensions = it.extensions.filterNot { old -> old.pkg == pkg }) }
            // Revoke even a first install that was still downloading and had no installed record.
            shared.packageRevisions[pkg] = (shared.packageRevisions[pkg] ?: 0) + 1
            publish(next)
            erase()
            next
        }
    }

    /** تبديل الإصدار (رجوع للسابق) إن كان [from] ما زال المثبّت: تحديث أو حذف سبقه لا يُكتب فوقه. */
    fun replaceVersion(from: UserExtension, to: UserExtension): Boolean = synchronized(shared) {
        shared.refresh()
        val current = state.extensions.singleOrNull { it.pkg == from.pkg }
        if (current == null || current.sha256 != from.sha256) return@synchronized false
        update { st -> st.copy(extensions = st.extensions.map { if (it.pkg == from.pkg) to.copy(enabled = current.enabled) else it }) }
        shared.packageRevisions[from.pkg] = (shared.packageRevisions[from.pkg] ?: 0) + 1
        true
    }

    fun extension(pkg: String): UserExtension? = state.extensions.firstOrNull { it.pkg == pkg }

    fun unlinkRepository(url: String) = update { it.copy(repos = it.repos.filterNot { repo -> repo.url == url }) }

    fun dismissReadyCatalogue() = update { it.copy(readyCatalogDismissed = true) }

    /** One publication lock and current state for all bridge generations owning the same file. */
    private class Shared(file: File) {
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
        val storage = ExtensionStateFile(file)
        val packageRevisions = mutableMapOf<String, Long>()
        val repositoryRevisions = mutableMapOf<String, Long>()
        /** ES1: مسار نسخة الحالة التالفة إن نُقلت جانبًا عند الإقلاع (لإعلام المستخدم مرة)، وإلا null. */
        @Volatile var quarantined: File? = null
        @Volatile var state = try {
            storage.read(UserExtensionState()) { json.decodeFromString<UserExtensionState>(it) }
        } catch (unreadable: IllegalStateException) {
            quarantined = storage.quarantine()
            UserExtensionState()
        }

        /**
         * قراءة صارمة: ملف تالف أثناء العمل يرمي ولا يُكتب فوقه بنسخة الذاكرة القديمة (لا يُستبدل ما لا يُقرأ بلقطة
         * قديمة، UserRepositoryRemovalTest). الإقلاع وحده يتسامح (ES1، في init أعلاه)، ونداءات الواجهة تلتقط الخطأ.
         */
        fun refresh() {
            accept(storage.read(state) { json.decodeFromString<UserExtensionState>(it) })
        }

        fun accept(next: UserExtensionState) {
            val beforePackages = state.extensions.associateBy { it.pkg }
            val afterPackages = next.extensions.associateBy { it.pkg }
            for (pkg in beforePackages.keys + afterPackages.keys)
                if (beforePackages[pkg] != afterPackages[pkg]) packageRevisions[pkg] = (packageRevisions[pkg] ?: 0) + 1
            val beforeRepos = state.repos.associateBy { it.url }
            val afterRepos = next.repos.associateBy { it.url }
            for (url in beforeRepos.keys + afterRepos.keys)
                if (beforeRepos[url] != afterRepos[url]) repositoryRevisions[url] = (repositoryRevisions[url] ?: 0) + 1
            state = next
        }
    }

    companion object {
        private val files = mutableMapOf<String, java.lang.ref.WeakReference<Shared>>()

        private fun open(file: File): Shared {
            val canonical = file.canonicalFile
            val shared = synchronized(files) {
                files.entries.removeAll { it.value.get() == null }
                files[canonical.path]?.get() ?: Shared(canonical).also {
                    files[canonical.path] = java.lang.ref.WeakReference(it)
                }
            }
            // Never hold the registry monitor while acquiring an existing file's publication lock.
            synchronized(shared) { shared.refresh() }
            return shared
        }
    }
}

fun sha256Hex(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

/** بصمات SHA-256 لشهادات توقيع APK كما يعلنها Mihon (signingKeyFingerprint). */
@Suppress("DEPRECATION")
fun apkSignerFingerprints(context: Context, apk: File): Set<String> {
    val pm = context.packageManager
    val certs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val info = pm.getPackageArchiveInfo(apk.absolutePath, PackageManager.GET_SIGNING_CERTIFICATES) ?: return emptySet()
        val signing = info.signingInfo ?: return emptySet()
        if (signing.hasMultipleSigners()) signing.apkContentsSigners else signing.signingCertificateHistory
    } else {
        pm.getPackageArchiveInfo(apk.absolutePath, PackageManager.GET_SIGNATURES)?.signatures
    } ?: return emptySet()
    return certs.map { sha256Hex(it.toByteArray()) }.toSet()
}

/**
 * قراءة المستودع وتنزيل إضافاته والتحقق من توقيعها: مشترك بين المانجا والأنمي.
 * إضافة لا يطابق توقيعها مفتاح المستودع لا تُرجع بايتاتها أبدًا.
 */
/** Bounds the decoded stream too: absent, compressed or dishonest Content-Length cannot grow unbounded. */
internal fun readRepositoryBody(input: java.io.InputStream, declaredLength: Long, limit: Int): ByteArray {
    require(limit > 0 && declaredLength <= limit) { "الملف أكبر من الحد" }
    val output = java.io.ByteArrayOutputStream(minOf(limit, 16 * 1024))
    val buffer = ByteArray(minOf(limit, 8192))
    while (true) {
        val remaining = limit - output.size()
        val count = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining.toLong() + 1).toInt())
        if (count == -1) return output.toByteArray()
        require(count <= remaining) { "الملف أكبر من الحد" }
        output.write(buffer, 0, count)
    }
}

/** رد المستودع بحالة خطأ؛ 404 وحده يعني أن الملف غير منشور، لا أن الشبكة تعثرت. */
class RepositoryHttpException(val status: Int) : IllegalArgumentException("تعذر الوصول (HTTP $status)")

class RepoClient(private val context: Context, private val client: okhttp3.OkHttpClient) {
    fun fetchBytes(url: String, limit: Int): ByteArray =
        client.newCall(okhttp3.Request.Builder().url(url).build()).execute().use { res ->
            if (!res.isSuccessful) throw RepositoryHttpException(res.code)
            res.body.byteStream().use { readRepositoryBody(it, res.body.contentLength(), limit) }
        }

    fun fetchText(url: String): String = String(fetchBytes(url, 8 * 1024 * 1024), Charsets.UTF_8)

    /**
     * repo.json ثم فهرسه: index.pb (v2) إن أعلنه، وإلا index.min.json (v1). مستودع حذف repo.json (Keiyoushi، ديسمبر 2026)
     * ينشر index.pb وحده، وفيه الاسم ومفتاح التوقيع نفسه؛ المفتاح المحفوظ يُقارن بعدها كما كان.
     */
    fun read(base: String): Pair<RepoIndex.Meta, List<RepoIndex.Extension>> {
        val repoJson = try { fetchText("$base/repo.json") } catch (missing: RepositoryHttpException) {
            if (missing.status != 404) throw missing
            val (meta, list) = RepoIndex.parseIndexV2(try { fetchBytes("$base/index.pb", 16 * 1024 * 1024) } catch (_: RepositoryHttpException) { throw missing }, base)
            return meta to (if (list.isEmpty() && meta.extensionListUrl != null) RepoIndex.parseExtensionList(fetchBytes(meta.extensionListUrl, 16 * 1024 * 1024), base) else list)
        }
        val declared = RepoIndex.parseMeta(repoJson, base)
        val v2 = RepoIndex.indexV2(repoJson)
        if (v2 != null) {
            val (meta, list) = RepoIndex.parseIndexV2(fetchBytes(v2, 16 * 1024 * 1024), base)
            require(declared.fingerprint == meta.fingerprint) { "مفتاح التوقيع في repo.json لا يطابق الفهرس" }
            // القائمة قد تكون في ملف مستقل (الحقل 102): تُتبع مرة واحدة فقط، فلا حلقة إعادة توجيه
            // بلا حد كما في Mihon، وبحد حجم. بدون هذا كان نقل Keiyoushi القائمة إليه يُظهر صفر إضافات
            val all = if (list.isEmpty() && meta.extensionListUrl != null) RepoIndex.parseExtensionList(fetchBytes(meta.extensionListUrl, 16 * 1024 * 1024), base) else list
            // v2 can omit source factories for published Aniyomi packages even when the
            // matching publisher's legacy index lists them. Keep v2 package/signature authority.
            val supplemented = if (all.any { it.anime && it.sources.isEmpty() }) {
                val legacy = runCatching { RepoIndex.parseIndex(fetchText("$base/index.min.json"), base) }.getOrNull()
                if (legacy != null) RepoIndex.fillMissingSourcesFromLegacy(all, legacy) else all
            } else all
            return declared to supplemented
        }
        return declared to RepoIndex.parseIndex(fetchText("$base/index.min.json"), base)
    }

    /** يقرأ المستودع ويتأكد أن مفتاحه لم يتغيّر منذ أضافه المستخدم. */
    fun readTrusted(repo: UserRepo): List<RepoIndex.Extension> {
        val (meta, list) = read(repo.url)
        require(meta.fingerprint == repo.fingerprint) { "مفتاح توقيع المستودع تغيّر منذ أضفته؛ أزله وأضفه من جديد إن كنت تثق به" }
        return list
    }

    /** يُنزّل APK ويرجع بايتاته فقط إن وقّعه مفتاح المستودع. */
    fun downloadSigned(url: String, fingerprint: String): ByteArray {
        val bytes = fetchBytes(url, 40 * 1024 * 1024)
        val probe = File(context.cacheDir, "ext-verify-${System.nanoTime()}.apk")
        try {
            probe.writeBytes(bytes)
            require(fingerprint in apkSignerFingerprints(context, probe)) { "توقيع الإضافة لا يطابق مفتاح المستودع؛ لم تُثبَّت" }
        } finally { probe.delete() }
        return bytes
    }
}
