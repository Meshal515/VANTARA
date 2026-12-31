package com.vantara.anime

import android.content.Context
import com.vantara.anime.adapters.AnimeAdapter
import com.vantara.anime.adapters.ExtensionAdapter
import com.vantara.anime.adapters.Listing
import com.vantara.anime.adapters.SourceAnime
import com.vantara.anime.adapters.SourcePage
import com.vantara.anime.hosts.EmbedResolver
import com.vantara.anime.hosts.WebViewSniffer
import com.vantara.anime.catalog.CatalogCrawler
import com.vantara.anime.catalog.CatalogCursor
import com.vantara.anime.catalog.CatalogStore
import com.vantara.anime.episodes.EpisodeAlign
import com.vantara.anime.episodes.EpisodeResolver
import com.vantara.anime.health.HealthStore
import com.vantara.anime.loader.AnimeExtensionLoader
import com.vantara.anime.matching.WorkMatcher
import com.vantara.anime.matching.WorkSignals
import com.vantara.anime.net.AnimeDns
import com.vantara.anime.net.AnimeHostRouter
import com.vantara.anime.registry.Manifest
import com.vantara.anime.registry.ManifestParser
import com.vantara.anime.registry.SourceEntry
import com.vantara.anime.stream.Candidate
import com.vantara.anime.stream.PlaybackSession
import com.vantara.anime.stream.Preferences
import eu.kanade.tachiyomi.network.NetworkHelper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

/**
 * منسّق محرك الأنمي. لا منطق مصدر هنا: يربط الطبقات فقط.
 *
 *   البيان ← [AnimeHostRouter] (دومينات/صحة لكل مصدر)
 *   المصدر يُحمَّل عند أول حاجة ← [ExtensionAdapter]
 *   البحث الموحّد ← كل المصادر بالتوازي ← دمج النسخ ([WorkMatcher])
 *   الحلقة ← [EpisodeResolver] ← [PlaybackSession] (تبديل تلقائي)
 *   الكتالوج ← [CatalogCrawler] (حلب كامل بنقطة استئناف)
 */
class AnimeEngine(context: Context) {

    private val appContext = context.applicationContext
    private val network: NetworkHelper by lazy { Injekt.get<NetworkHelper>() }
    val health = HealthStore(File(appContext.filesDir, "anime-health.json"))
    private val loader by lazy { AnimeExtensionLoader(appContext, network.client) }
    private val catalogStore = CatalogStore(File(appContext.filesDir, "anime-catalog"))
    private val crawler = CatalogCrawler(catalogStore)

    @Volatile private var manifest = Manifest()
    /** البيان كما أرسلته الواجهة، قبل دمج إضافات المستخدم. */
    @Volatile private var shipped = Manifest()
    /** إضافات Aniyomi التي ثبّتها المستخدم من مستودعاته (UserAnime.kt). */
    @Volatile private var userSources: List<com.vantara.anime.registry.SourceEntry> = emptyList()
    private val adapters = ConcurrentHashMap<String, AnimeAdapter>()
    private val publications = AnimeSourcePublication(this)
    @Volatile private var runtimeSources: Map<String, RuntimeSourceBinding> = emptyMap()
    private val loadErrors = ConcurrentHashMap<String, String>()
    private val loadDiagnostics = ConcurrentHashMap<String, String>()
    private val locks = ConcurrentHashMap<String, Mutex>()
    private val sessions = ConcurrentHashMap<String, PlaybackSession>()

    val resolver = EpisodeResolver(::adapter, health, priorityOf = { id -> entry(id)?.priority ?: 0 })

    /** عمل خلفي لا يخص طلبًا (تحميل الإضافات مسبقًا). */
    private val background = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val dns = AnimeDns(AnimeHostRouter::prefersDoh)

    init {
        AnimeHostRouter.health = health
        // نقطة الربط العامة في جذر الشبكة: المحرك يسجّل نفسه، والشبكة لا تعرفه
        eu.kanade.tachiyomi.network.HostRouting.delegate = AnimeHostRouter
        eu.kanade.tachiyomi.network.HostRouting.hiddenOnly = AnimeHostRouter::isHiddenOnly
        eu.kanade.tachiyomi.network.HostRouting.dns = dns
        // نفس عميل الشبكة إلا مصنع المقبس؛ تُستخدم فقط عند مصافحة TLS تنقطع فجأة
        AnimeHostRouter.fragmentClient = network.client.newBuilder()
            .socketFactory(com.vantara.anime.net.SniFragmentingSocketFactory())
            .build()
    }

    /** يُنادى من الواجهة عند الإقلاع وكلما وصل بيان أحدث. */
    @Synchronized fun configure(text: String): List<String> {
        val parsed = ManifestParser.parse(text)
        val errors = ManifestParser.validate(parsed)
        if (errors.isNotEmpty()) return errors
        shipped = parsed
        apply()
        return emptyList()
    }

    /** المشحون + ما ثبّته المستخدم؛ يُنادى بعد كل تثبيت أو إزالة دون انتظار الواجهة. */
    @Synchronized fun setUserSources(list: List<com.vantara.anime.registry.SourceEntry>) {
        userSources = list
        apply()
    }

    /** محرك CloudStream يمدّ المحوّلات الحقيقية في Debug وStable (CS1)؛ بلا المحرك تبقى الخريطة فارغة. */
    @Synchronized fun setRuntimeSources(list: List<RuntimeSourceBinding>) {
        require(list.size <= 128 && list.all { it.entry.id.startsWith("addon|cs3|") && it.adapter.id == it.entry.id })
        require(list.map { it.entry.id }.distinct().size == list.size)
        runtimeSources = list.associateBy { it.entry.id }
        resolver.revokeRuntimeEpisodes()
        apply()
    }
    fun runtimeSource(id: String): RuntimeSourceBinding? = runtimeSources[id]

    /** هل الحزمة جزء من البيان المشحون (فلا تُثبَّت مرة ثانية من مستودع)؟ */
    fun shipsPackage(pkg: String): Boolean = shipped.sources.any { it.extension?.pkg == pkg }

    @Synchronized private fun apply() {
        val parsed = com.vantara.anime.registry.mergeUserSources(shipped, userSources + runtimeSources.values.map { it.entry })
        val previous = manifest.sources.associateBy { it.id }
        val next = parsed.sources.associateBy { it.id }
        publications.invalidate((previous.keys + next.keys).filter { previous[it] != next[it] })
        // A verified APK update under the same source ID must invalidate its old adapter.
        adapters.keys.removeAll { id -> previous[id] != next[id] }
        loadErrors.keys.removeAll { id -> previous[id] != next[id] }
        loadDiagnostics.keys.removeAll { id -> previous[id] != next[id] }
        manifest = parsed
        for (s in parsed.sources) {
            if (runtimeSources.containsKey(s.id)) continue // Runtime owns its scoped network policy.
            AnimeHostRouter.register(s.id, s.domains.plan(null))
            // حجب «تحويل غريب» حُكم بقواعد الدومين القديمة: البيان الجديد قد يقبله
            // (بصمة أو مرآة)، فيُجرَّب المصدر من جديد بدل أن ينتظر تبريده
            val key = HealthStore.sourceKey(s.id)
            if (health.get(key)?.blocked?.startsWith("foreign_redirect") == true) health.unblock(key)
        }
        // مصدر تغيّر ملفه أو دومينه يُعاد تحميله عند أول طلب
        adapters.keys.retainAll(parsed.sources.filter { it.enabled }.map { it.id }.toSet())
        preload()
    }

    /**
     * تنزيل الإضافات وتحميلها الآن في الخلفية، لا أثناء أول بحث: أول تنزيل على
     * شبكة بطيئة كان يأكل مهلة البحث كلها فيُلغى الطلب («Canceled»).
     */
    private fun preload() {
        for (s in manifest.sources) {
            if (!s.enabled || s.disabledReason != null || (s.extension == null && s.adapter == null)) continue
            background.launch { adapter(s.id) }
        }
    }

    fun sources(): List<SourceEntry> = manifest.sources

    private fun entry(id: String): SourceEntry? = manifest.sources.firstOrNull { it.id == id }

    /** اسم المصدر كما يعرفه المستخدم (CloudStream أو Aniyomi). */
    private fun sourceTitle(id: String): String = runtimeSources[id]?.entry?.name ?: entry(id)?.name ?: "المصدر"


    /** إعدادات الإضافة نفسها ومعرّف ملفها. null: لا شاشة لها، أو ليست إضافة Aniyomi. */
    suspend fun configurable(id: String): Pair<String, eu.kanade.tachiyomi.animesource.ConfigurableAnimeSource>? {
        val source = loader.obtain(entry(id)?.extension ?: return null)
        return (source as? eu.kanade.tachiyomi.animesource.ConfigurableAnimeSource)?.let { source.id.toString() to it }
    }

    /** بعد تغيير إعدادات الإضافة: نسختها المحمّلة قرأت القديم، فيُحمَّل المصدر من جديد عند أول طلب. */
    fun reload(id: String) = synchronized(this) { adapters.remove(id); loadErrors.remove(id) }

    /** المصدر جاهزًا للعمل، أو null مع سبب في [loadErrors]. */
    suspend fun adapter(id: String): AnimeAdapter? {
        runtimeSources[id]?.let { return it.adapter.takeIf { _ -> it.entry.enabled && it.entry.disabledReason == null } }
        synchronized(this) { adapters[id]?.let { return it } }
        return locks.getOrPut(id) { Mutex() }.withLock {
            val (e, generation) = synchronized(this) {
                adapters[id]?.let { return@withLock it }
                val current = entry(id)?.takeIf { it.enabled && it.disabledReason == null } ?: return@withLock null
                current to publications.generation(id)
            }
            e.adapter?.let { kind -> return@withLock publications.publish(id, generation) {
                native(e, kind).also { adapters[id] = it }
            } }
            val ext = e.extension ?: return@withLock null
            try {
                val source = loader.obtain(ext)
                publications.publish(id, generation) {
                    ExtensionAdapter(id, source, pageEmbeds = { entry(id)?.embeds },
                        resolver = embeds, pageEpisodes = { entry(id)?.episodes }).also { a ->
                        // DM1: الدومين المعتمد سابقًا (المحفوظ في الصحة) يبقى بعد إعادة التشغيل
                        AnimeHostRouter.register(id, e.domains.plan(a.extensionBaseUrl).adopt(AnimeHostRouter.health?.get(com.vantara.anime.health.HealthStore.sourceKey(id))?.domain))
                        adapters[id] = a
                        loadErrors.remove(id)
                        loadDiagnostics.remove(id)
                    }
                }
            } catch (cancel: CancellationException) { throw cancel }
            catch (error: Throwable) {
                publications.publish(id, generation) {
                    if (com.vantara.app.BuildConfig.DEBUG) loadDiagnostics[id] = DiscoveryFailure.describe(error)
                    loadErrors[id] = error.message ?: error.javaClass.simpleName
                    health.fail(HealthStore.sourceKey(id), "تحميل الإضافة: ${error.message}")
                }
                null
            }
        }
    }

    private val sourceClient by lazy {
        network.client.newBuilder()
            .fastFallback(true)
            .eventListenerFactory { com.vantara.anime.net.AnimeNetworkEvents() }
            .build()
    }

    /** سيرفرات الفيديو المضمّنة، والمتصفح المخفي لما لا نستخرجه مباشرة. */
    internal val embeds by lazy { // ويستعمله محرك CloudStream لسيرفرات بلا مستخرج (RuntimeHost)
        EmbedResolver(
            sourceClient,
            WebViewSniffer(appContext, network::defaultUserAgentProvider),
            userAgent = network::defaultUserAgentProvider,
        )
    }

    /** محوّل VANTARA أصلي: لا تنزيل ولا تحميل كود، فيُبنى فورًا. */
    // محوّلات المواقع المدمجة حُذفت بقرار المالك (30 أكتوبر 2026): البيان لا يشحن مصادر أنمي/سينما
    @Suppress("UNUSED_PARAMETER")
    private fun native(e: SourceEntry, kind: String): AnimeAdapter = error("محوّل غير معروف: $kind")

    fun loadError(id: String): String? = loadErrors[id]

    // ── البحث الموحّد ──

    @Serializable
    data class Work(
        val key: String,
        val title: String,
        val thumbnail: String?,
        val copies: List<SourceAnime>,
    )

    /**
     * بحث في كل المصادر بالتوازي. المهلتان منفصلتان: تحميل الإضافة (تنزيل APK
     * مرة واحدة) له مهلته، والبحث نفسه له مهلته. انتهاء مهلة البحث يُسجَّل على
     * المصدر بسببه («لم يرد خلال …») لا كـ«Canceled».
     */
    suspend fun search(
        query: String,
        content: String = "anime",
        timeoutMs: Long = SEARCH_TIMEOUT_MS,
        loadTimeoutMs: Long = LOAD_TIMEOUT_MS,
    ): List<Work> {
        val ids = manifest.sources.filter { it.enabled && it.disabledReason == null && it.content == content }.map { it.id }
        val results = coroutineScope {
            ids.map { id ->
                async {
                    val a = withTimeoutOrNull(loadTimeoutMs) { adapter(id) } ?: return@async emptyList()
                    val items = mutableListOf<SourceAnime>()
                    guarded(id, timeoutMs) { SearchPages.walk(a, query, maxPages = SearchPages.GENERAL_SEARCH_PAGES, enough = { page -> page.any { SearchPages.covers(query, it.title) } }) { items.addAll(it.items) } }
                    items
                }
            }.awaitAll().flatten()
        }
        return merge(results)
    }

    /** رد مصدر واحد في البحث المتدفق ([searchEach]). */
    data class SourceHit(
        val sourceId: String,
        val items: List<SourceAnime>,
        /** من بدء دوره حتى ردّه (يشمل تحميل الإضافة إن لم تكن محمّلة). */
        val ms: Long,
        val error: String? = null,
        /** في التبريد: فشل متكرر أو تحقق يحتاج إنسانًا؛ لم يُسأل هذه المرة. */
        val skipped: Boolean = false,
        /** Cloudflare يطلب إنسانًا لهذا المصدر: الواجهة تعرض «تحقّق» لحظات. */
        val needsHuman: Boolean = false,
        val page: Int = 0,
        val hasNext: Boolean = false,
        val stop: String? = null,
        val diagnostic: String? = null,
    )

    private fun needsHuman(id: String): Boolean = health.get(HealthStore.sourceKey(id))?.blocked == AnimeHostRouter.NEEDS_HUMAN

    /** أكمل المستخدم تحقق مصدر CloudStream: يعود للبحث الآن لا بعد مدة التبريد. */
    fun sourceVerified(id: String) {
        val key = HealthStore.sourceKey(id)
        if (health.get(key)?.blocked == AnimeHostRouter.NEEDS_HUMAN) health.unblock(key)
    }

    /** المصدر ينتظر المستخدم، لا عطل فيه: يصل الورقة زرًا. كان طلب CloudStream يُسجّل «خطأ في قراءة الصفحة» بلا زر. */
    internal fun noteFailure(id: String, e: Throwable): Boolean {
        if (com.vantara.plugins.ExtensionFailure.classify(e).code != "VERIFICATION_REQUIRED") return false
        waitsForUser(id, e)
        return true
    }

    /** هوية طلبات إضافة Aniyomi محمّلة: غلاف موقعها يُطلب بها، فالجلسة مربوطة بها. */
    internal fun userAgentOf(id: String): String? = (adapters[id] as? ExtensionAdapter)?.userAgent

    /** المصدر ينتظر المستخدم في صفحة موقعه: يُسجَّل بزر «تحقق» في مكانه، ولا يُسأل في البحث حتى يكمله. يرجع المضيف. */
    internal fun waitsForUser(id: String, failure: Throwable): String? {
        health.fail(HealthStore.sourceKey(id), "ينتظر خطوة في صفحة الموقع", blocked = AnimeHostRouter.NEEDS_HUMAN)
        if (runtimeSources.containsKey(id)) return null // طلب CloudStream يسجّله محركه بجلسة المصدر وحده
        return com.vantara.plugins.SitePageRequests.report(failure, id, sourceTitle(id), AnimeHostRouter.activeBase(id) ?: entry(id)?.domains?.current,
            (adapters[id] as? ExtensionAdapter)?.userAgent ?: network.defaultUserAgentProvider())
    }

    /**
     * «تحقّق» بطلب الشخص: يُظهر تحدّي Cloudflare لهذا المصدر وحده (لا لغيره) ثم
     * يبحث فيه مرة. ما يُحلّ يحفظ كوكي التحقق فتعود طلباته المخفية تعمل.
     */
    suspend fun verify(id: String, query: String = "naruto"): Pair<Boolean, String?> {
        val key = HealthStore.sourceKey(id)
        health.unblock(key)
        AnimeHostRouter.allowVisible(id, VERIFY_WINDOW_MS)
        return try {
            val a = withTimeoutOrNull(STREAM_LOAD_TIMEOUT_MS) { adapter(id) } ?: return false to (loadErrors[id] ?: "الإضافة لم تُحمَّل")
            val page = withTimeoutOrNull(VERIFY_WINDOW_MS) { a.page(Listing.SEARCH, 1, query) }
            when {
                page == null -> false to "انتهت مهلة التحقق"
                else -> true.also { health.ok(key, 0) } to null
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            false to AnimeHostRouter.describe(e)
        } finally {
            AnimeHostRouter.endVisible(id)
            health.flush()
        }
    }

    /**
     * مصدر نتجاوزه في المسار السريع: قاطع الصحة مفتوح (فشل متتالٍ)، أو محجوب
     * بسبب لا يحلّه الانتظار القصير (Cloudflare يطلب إنسانًا). المحجوب يُجرَّب
     * من جديد كل [BLOCKED_RETRY_MS] فلا يُدفن للأبد.
     */
    fun coolingDown(id: String, now: Long = System.currentTimeMillis()): Boolean {
        val r = health.get(HealthStore.sourceKey(id)) ?: return false
        if (r.blocked != null) return now - r.lastFailAt < BLOCKED_RETRY_MS
        return com.vantara.anime.health.HealthPolicy.open(r, now)
    }

    /**
     * بحث متدفق: كل مصدر يُبلَّغ لحظة يرد ([onHit])، فأسرع مصدر يظهر فورًا ولا
     * ينتظر أحدٌ أبطأهم. المصادر بالتوازي بحدّ [concurrency]، مرتّبة بالصحة
     * (الأسرع والأنجح أولًا)، والمتجاوَز في التبريد يُبلَّغ «متخطّى» بلا طلب.
     * [search] القديم يبقى كما هو للأنمي.
     */
    suspend fun searchEach(
        query: String,
        content: String,
        concurrency: Int = 6,
        timeoutMs: Long = STREAM_SEARCH_TIMEOUT_MS,
        loadTimeoutMs: Long = STREAM_LOAD_TIMEOUT_MS,
        maxPages: Int = SearchPages.GENERAL_SEARCH_PAGES,
        /** Sources that already hold this work: a later name of the same work does not ask them again. */
        exclude: Set<String> = emptySet(),
        onHit: (SourceHit) -> Unit,
    ) {
        val now = System.currentTimeMillis()
        val all = manifest.sources.filter { it.enabled && it.disabledReason == null && it.content == content && it.id !in exclude }
        val ordered = health.rank(all, { it.priority }) { HealthStore.sourceKey(it.id) }
        // التبريد بعد فشل متتالٍ (مهلة، خطأ شبكة) لا يُسقط المصدر من بحث فتحه المستخدم بنفسه: يُسأل بعد
        // السليمة فلا يؤخرها. مصادر CloudStream أكثر ما يتعثر هنا (عامل معزول يُشغَّل لكل طلب)، فكانت تغيب عن
        // ورقة السيرفرات العامة حتى ساعة وهي تعمل من صفحتها. الذي يُتخطّى فقط: موقع حجبنا صراحةً (blocked).
        val (cold, live) = searchOrder(ordered, { coolingDown(it.id, now) }) { health.get(HealthStore.sourceKey(it.id))?.blocked != null }
        for (s in cold) {
            onHit(SourceHit(s.id, emptyList(), 0, health.get(HealthStore.sourceKey(s.id))?.lastError ?: "في التبريد", skipped = true, needsHuman = needsHuman(s.id)))
        }
        val gate = Semaphore(concurrency.coerceAtLeast(1))
        coroutineScope {
            for (s in live) launch {
                // A source holds one of the parallel slots for the normal budget only. Past it, it keeps searching
                // outside the gate up to its ceiling and its pages still reach the sheet as they answer: the source
                // page searches the same source with no cap, and cancelling it here at 12 s made sources that work
                // there vanish from the general card (diagnostic: WIT ANIME, AnimeLek «لم يرد خلال 12 ثانية»).
                SearchSlots.hold(gate, timeoutMs) {
                    val t0 = System.nanoTime()
                    val elapsed = { (System.nanoTime() - t0) / 1_000_000 }
                    // A completed null lookup is different from a timed-out load.
                    val loading = withTimeoutOrNull(loadTimeoutMs) { adapter(s.id) to true }
                    val a = loading?.first
                    if (a == null) {
                        val reason = if (loading == null) "الإضافة لم تُحمَّل خلال ${loadTimeoutMs / 1000} ثانية" else loadErrors[s.id] ?: "لا يوجد محوّل متاح للمصدر في حالته الحالية"
                        onHit(SourceHit(s.id, emptyList(), elapsed(), reason, stop = "load_failed", diagnostic = if (com.vantara.app.BuildConfig.DEBUG) loadDiagnostics[s.id] ?: if (loading == null) "LOAD_TIMEOUT" else "SOURCE_ADAPTER_UNAVAILABLE" else null))
                        return@hold
                    }
                    val key = HealthStore.sourceKey(s.id)
                    var pageNumber = 0
                    // A CloudStream source starts an isolated worker per request before the site is even asked;
                    // 12s cut it off (and recorded the timeout against the source) on a cold or busy device.
                    // Its hits still reach the sheet the moment each page answers.
                    val budget = if (s.id.startsWith(RUNTIME_SOURCE_PREFIX)) maxOf(timeoutMs, RUNTIME_SEARCH_TIMEOUT_MS) else maxOf(timeoutMs, SLOW_SOURCE_SEARCH_MS)
                    val hit: SourceHit? = try {
                        withTimeout(budget) {
                            // Stop at the page that already names the work; the cap is deliberate, not a failure.
                            SearchPages.walk(a, query, maxPages = maxPages.coerceIn(1, 20), enough = { items -> items.any { SearchPages.covers(query, it.title) } }) { page ->
                                pageNumber = page.number
                                onHit(SourceHit(s.id, page.items, elapsed(),
                                    error = if (page.hasNext && page.stop == "repeated_page") "توقف البحث قبل تأكيد نهاية نتائج المصدر" else null,
                                    page = page.number, hasNext = page.hasNext, stop = page.stop))
                            }
                        }
                        null
                    } catch (e: TimeoutCancellationException) {
                        health.fail(key, "لم يرد خلال ${budget / 1000} ثانية")
                        SourceHit(s.id, emptyList(), elapsed(), "لم يرد خلال ${budget / 1000} ثانية", page = pageNumber + 1, stop = "search_timeout", diagnostic = if (com.vantara.app.BuildConfig.DEBUG) DiscoveryFailure.describe(e) else null)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: IOException) {
                        noteFailure(s.id, e)
                        SourceHit(s.id, emptyList(), elapsed(), AnimeHostRouter.describe(e), page = pageNumber + 1, stop = "search_failed", diagnostic = if (com.vantara.app.BuildConfig.DEBUG) DiscoveryFailure.describe(e) else null)
                    } catch (e: Throwable) {
                        if (!noteFailure(s.id, e)) health.fail(key, "خطأ في قراءة الصفحة: ${AnimeHostRouter.describe(e)}")
                        SourceHit(s.id, emptyList(), elapsed(), AnimeHostRouter.describe(e), page = pageNumber + 1, stop = "search_failed", diagnostic = if (com.vantara.app.BuildConfig.DEBUG) DiscoveryFailure.describe(e) else null)
                    }
                    if (hit != null) onHit(if (hit.error != null && needsHuman(s.id)) hit.copy(needsHuman = true) else hit)
                }
            }
        }
        health.flush()
    }

    /**
     * ينفّذ طلبًا لمصدر بمهلة، ويسجّل ما لا يراه موجّه الشبكة: المهلة نفسها،
     * وأعطال القراءة (محلّل تغيّر موقعه). أعطال الشبكة سجّلها الموجّه أصلًا.
     */
    private suspend fun <T> guarded(id: String, timeoutMs: Long, block: suspend () -> T): T? {
        val key = HealthStore.sourceKey(id)
        return try {
            withTimeout(timeoutMs) { block() }
        } catch (e: TimeoutCancellationException) {
            health.fail(key, "لم يرد خلال ${timeoutMs / 1000} ثانية")
            null
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            null
        } catch (e: Throwable) {
            health.fail(key, "خطأ في قراءة الصفحة: ${AnimeHostRouter.describe(e)}")
            null
        }
    }

    /**
     * دمج نسخ نفس الأنمي: تجميع سريع بالمفتاح ثم مقارنة دقيقة داخل المجموعة.
     * ترتيب النسخ داخل العمل بصحة مصادرها.
     */
    fun merge(items: List<SourceAnime>): List<Work> {
        val works = mutableListOf<MutableList<SourceAnime>>()
        for (item in items) {
            val signals = WorkSignals(listOf(item.title))
            val home = works.firstOrNull { group -> WorkMatcher.compare(WorkSignals(listOf(group.first().title)), signals) == WorkMatcher.Match.SAME }
            if (home != null) home += item else works += mutableListOf(item)
        }
        return works.map { group ->
            val ranked = health.rank(group, { entry(it.sourceId)?.priority ?: 0 }) { HealthStore.sourceKey(it.sourceId) }
            val lead = ranked.first()
            Work(
                key = WorkMatcher.bucket(lead.title),
                title = lead.title,
                thumbnail = ranked.firstNotNullOfOrNull { it.thumbnail },
                copies = ranked,
            )
        }
    }

    // ── التشغيل ──

    /** يبني جلسة تشغيل للحلقة من كل النسخ؛ المشغّل يطلب «التالي» عند العطل. */
    suspend fun openSession(sessionId: String, copies: List<SourceAnime>, number: Float, prefs: Preferences): List<Candidate> {
        // جلسة قديمة بلا تجهيز يملك تذاكر التورنت: روابط magnet لا تدخلها (كما كانت قبل دعمها في التجهيز)
        val list = resolver.candidates(copies.map { EpisodeResolver.Copy(it.sourceId, it) }, number, prefs)
            .filterNot { com.vantara.anime.stream.MagnetLinks.isMagnet(it.url) }
        sessions[sessionId] = PlaybackSession(list, health)
        sessionRequests[sessionId] = SessionRequest(copies, number, prefs)
        return list
    }

    private data class SessionRequest(val copies: List<SourceAnime>, val number: Float, val prefs: Preferences, val addonProviders: List<com.vantara.addons.NativeStremioProvider> = emptyList())
    private val sessionRequests = ConcurrentHashMap<String, SessionRequest>()

    /**
     * جلسة نفدت سيرفراتها: كل المصادر وكل السيرفرات هذه المرة (بدأنا بأسرع
     * طريقين فقط). المشغّل يضيفها للجلسة ويكمل من نفس الثانية.
     */
    suspend fun more(sessionId: String): List<Candidate> {
        val req = sessionRequests[sessionId] ?: return emptyList()
        return resolver.candidates(
            req.copies.map { EpisodeResolver.Copy(it.sourceId, it) }, req.number, req.prefs,
            exhaustive = true,
        ).filterNot { com.vantara.anime.stream.MagnetLinks.isMagnet(it.url) }
    }

    private val prepared = ConcurrentHashMap<String, com.vantara.anime.stream.PreparedEpisode>()

    /**
     * يبدأ تجهيز حلقة ويرجع فورًا: كل السيرفرات من كل المصادر، وكل سيرفر يُبلَّغ
     * لحظة يتغيّر ([com.vantara.anime.stream.PreparedEpisode.listen]). الجلسة
     * تمتلئ وهي تعمل، فالمشغّل يبدأ بأول ما يجهز ويجد الاحتياط خلفه.
     */
    fun prepare(
        sessionId: String, copies: List<SourceAnime>, number: Float, prefs: Preferences,
        /** تجهيز الحلقة التالية: المصدر الذي اشتغل الآن فقط، والبقية عند العطل. */
        warmSourceId: String? = null,
        /** سيرفر مؤكد من تشغيل سابق؛ نفك رابط هذه الحلقة له أولًا. */
        preferredSourceId: String? = null,
        preferredServer: String? = null,
        /** افحص كل سيرفر جاهز بطلب قصير (السينما). */
        probe: Boolean = false,
        addonSources: List<String> = emptyList(),
        addonProviders: List<com.vantara.addons.NativeStremioProvider> = emptyList(),
        requestAddons: Boolean = false,
        addonGeneration: String = java.util.UUID.randomUUID().toString(),
    ): com.vantara.anime.stream.PreparedEpisode {
        prepared.remove(sessionId)?.let(::releasePrepared)
        val session = PlaybackSession(emptyList(), health)
        val prep = com.vantara.anime.stream.PreparedEpisode(sessionId, copies, number, prefs, session, health, limitedSourceId = warmSourceId, probe = probe, addonGeneration = addonGeneration)
        sessions[sessionId] = session
        sessionRequests[sessionId] = SessionRequest(copies, number, prefs, addonProviders.filter { it.valid() }.take(128))
        prepared[sessionId] = prep
        // Own both warm-up and later expansion so closing the session cancels both.
        prep.job = SupervisorJob(background.coroutineContext[kotlinx.coroutines.Job])
        prep.reserveAddonBatches(addonSources)
        watchdog(prep)
        if (requestAddons) {
            val providers = addonProviders.filter { it.valid() && (warmSourceId == null || it.sourceId == warmSourceId) && it.endpoint(number) != null }.distinctBy { it.sourceId }.take(128)
            prep.reserveAddonBatches(providers.map { it.sourceId })
            providers.forEach { launchAddonRequest(prep, it) }
        }
        launchPreparation(prep, copies.filter { warmSourceId == null || it.sourceId == warmSourceId }, preferredSourceId ?: warmSourceId, preferredServer)
        return prep
    }

    /**
     * نسخ وصلت بعد بدء التجهيز (مصدر ردّ متأخرًا): تُضاف للجلسة نفسها وتُجهَّز
     * سيرفراتها، وما يعمل لا يتوقف. يرجع عدد النسخ الجديدة فعلًا.
     */
    fun extendPreparation(id: String, more: List<SourceAnime>, generation: String? = null): Int {
        var added = 0
        // Replacing/closing this key cannot interleave generation validation and
        // reservation, so a late bridge call never extends a reused session ID.
        prepared.computeIfPresent(id) { _, prep ->
            val req = sessionRequests[id] ?: return@computeIfPresent prep
            val known = req.copies.map { it.sourceId to it.url }.toSet()
            val fresh = more.filter { (it.sourceId to it.url) !in known }.distinctBy { it.sourceId to it.url }
            if (fresh.isEmpty() || !prep.beginBatch(generation)) return@computeIfPresent prep
            sessionRequests.computeIfPresent(id) { _, current -> current.copy(copies = (current.copies + fresh).distinctBy { it.sourceId to it.url }) }
            launchPreparation(prep, fresh)
            added = fresh.size
            prep
        }
        return added
    }

    fun extendAddonSources(id: String, sourceIds: List<String>, generation: String?): Int =
        prepared[id]?.let { if (generation == null) 0 else it.reserveAddonBatches(sourceIds, generation) } ?: 0

    fun finishAddonBatch(id: String, sourceId: String, generation: String?): Boolean =
        if (generation == null) false else prepared[id]?.settleFailedAddon(sourceId, generation) ?: false

    fun addonProviders(id: String): List<com.vantara.addons.NativeStremioProvider> = sessionRequests[id]?.addonProviders.orEmpty()

    private fun launchAddonRequest(prep: com.vantara.anime.stream.PreparedEpisode, provider: com.vantara.addons.NativeStremioProvider) {
        // جلسة التورنت وDHT تبدأ مع طلب الإضافات، لا عند الضغط على التشغيل (لا تنزيل هنا)
        runCatching { com.vantara.addons.torrent.TorrentEngine.get(appContext).warmUp() }
        CoroutineScope(Dispatchers.IO + requireNotNull(prep.job)).launch {
            val raw = try {
                withTimeout(46_000) { kotlinx.coroutines.runInterruptible { provider.streams(com.vantara.addons.nativeAddonClient(appContext), prep.number, "stream-${prep.id}-${provider.sourceId.hashCode()}") } }
            } catch (_: TimeoutCancellationException) { kotlinx.serialization.json.JsonArray(emptyList()) }
            catch (error: CancellationException) { throw error }
            catch (_: Exception) { kotlinx.serialization.json.JsonArray(emptyList()) }
            if (prepared[prep.id] === prep) appendAddonStreams(prep.id, provider.sourceId, provider.name, raw, provider, prep.addonGeneration)
        }
    }

    /** External HTTP protocol requests run in the addon adapter; playback stays Native. */
    fun appendAddonStreams(id: String, sourceId: String, name: String, raw: kotlinx.serialization.json.JsonElement, provider: com.vantara.addons.NativeStremioProvider? = null, generation: String? = null): Int {
        val prep = prepared[id] ?: return 0
        if (generation == null || !prep.claimAddonBatch(sourceId, generation)) return 0
        try {
        if (provider?.sourceId == sourceId && provider.valid()) sessionRequests.computeIfPresent(id) { _, req ->
            req.copy(addonProviders = (req.addonProviders.filter { it.sourceId != sourceId } + provider).take(128))
        }
        val list = com.vantara.addons.NativeAddonCandidates.parse(id, sourceId, name, raw, System.currentTimeMillis()) { stream ->
            val torrentEngine = com.vantara.addons.torrent.TorrentEngine.get(appContext)
            val uri = torrentEngine.register(com.vantara.addons.NativeAddonCandidates.torrentRequest(stream, prep.wholeEpisode()))
            if (prep.ownTorrentTicket(uri.toString())) uri.toString() else { torrentEngine.release(uri); null }
        }
        CoroutineScope(Dispatchers.IO + requireNotNull(prep.job)).launch {
            try {
                if (prepared[id] !== prep || prep.job?.isActive != true) return@launch
                for (c in list) {
                    if (prepared[id] !== prep || prep.job?.isActive != true) break
                    val report = com.vantara.anime.stream.RouteReport(sourceId, c.id, c.server, c.quality, c.variant,
                        com.vantara.anime.stream.RouteState.READY, listOf(c))
                    if (c.url.startsWith("vantara-torrent:")) prep.allowRuntimeCandidate(c.id)
                    prep.report(report)
                }
                // تجهيز مسبق محدود لأفضل خيارَي تورنت بترتيب المشغّل: بيانات التورنت (وطرفا الملف
                // للأول) قبل الضغط، فالتشغيل لا ينتظر إلا القطع. تجهيز الحلقة التالية: بيانات فقط.
                val torrents = list.filter { it.url.startsWith("vantara-torrent:") }
                // جلسة تنزيل («dl-»): لا تسخين؛ كان يسخّن أعلى إصدارين (غير الذي اختاره المستخدم) فينافسانه على المشاركين
                if (torrents.isNotEmpty() && !id.startsWith(DOWNLOAD_SESSION_PREFIX) && prepared[id] === prep && prep.job?.isActive == true) runCatching {
                    val engine = com.vantara.addons.torrent.TorrentEngine.get(appContext)
                    engine.warmUp()
                    val picks = com.vantara.addons.torrent.TorrentPrefetch.pick(prep.rank(torrents).map { it.url to it.label }, background = id.startsWith("warm-"))
                    for ((url, edges) in picks) engine.prefetch(android.net.Uri.parse(url), edges)
                }
                // All provider choices are visible immediately; bounded probes run independently.
                if (prep.probe) coroutineScope {
                    for (c in list.filterNot { it.url.startsWith("vantara-torrent:") }) launch {
                        probeRoute(prep, com.vantara.anime.stream.RouteReport(sourceId, c.id, c.server, c.quality, c.variant,
                            com.vantara.anime.stream.RouteState.READY, listOf(c)))
                    }
                }
            } finally { prep.finish() }
        }
        return list.size
        } catch (error: Throwable) {
            // claimAddonBatch already reserved this source; a parsing/launch error
            // must settle it even if the reporting coroutine was never created.
            prep.finish()
            throw error
        }
    }

    /** عميل الفحص: مهل قصيرة؛ رابط لا يرد خلال ثوانٍ لا يُعدّ «يعمل الآن». */
    private val probeClient by lazy {
        network.client.newBuilder()
            .connectTimeout(4, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(4, java.util.concurrent.TimeUnit.SECONDS)
            .callTimeout(PROBE_TIMEOUT_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
            .build()
    }

    /** فحوص قصيرة (أول بايتات) مشتركة بين الجلسات: كانت 4 فتصطف سيرفرات جاهزة خلف بعضها قبل «صالح». */
    private val probeSlots = Semaphore(8)

    private suspend fun probeRoute(prep: com.vantara.anime.stream.PreparedEpisode, r: com.vantara.anime.stream.RouteReport) {
        coroutineScope {
            for (c in prep.rank(r.candidates)) if (prep.claimProbe(c.id)) launch {
                probeSlots.withPermit {
                    val t0 = System.nanoTime()
                    // Up to three bounded calls for HLS: playlist, first variant, first segment (StreamProbe).
                    val ok = withTimeoutOrNull(PROBE_TIMEOUT_MS * 3 + 1_000) {
                        try {
                            val client = if (c.sourceId.startsWith("addon|")) com.vantara.addons.nativeAddonMediaClient(probeClient, c.url, c.headers, plainMedia = c.sourceId.startsWith(RUNTIME_SOURCE_PREFIX), sourceId = c.sourceId) else probeClient
                            com.vantara.anime.stream.StreamProbe.checkCancellable(client, c)
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (_: Exception) {
                            false
                        }
                    } ?: false
                    val ms = (System.nanoTime() - t0) / 1_000_000
                    if (ok) health.ok(HealthStore.hostKey(c.host), ms)
                    prep.routeOf(c.id)?.let { prep.markProbe(it.id, ok, ms, c.id) }
                }
            }
        }
    }

    /** Keep the warmed source's work; request the remaining copies without refetching it. */
    /** لا تجهيز بلا نهاية: 90 ثانية لكل جولة (التسخين، ثم التوسيع). */
    private fun watchdog(prep: com.vantara.anime.stream.PreparedEpisode) {
        val round = prep.round
        CoroutineScope(Dispatchers.IO + requireNotNull(prep.job)).launch {
            kotlinx.coroutines.delay(90_000)
            if (prepared[prep.id] === prep && prep.round == round) prep.forceComplete()
        }
    }

    fun completePreparation(id: String): Boolean {
        val prep = prepared[id] ?: return false
        val req = sessionRequests[id] ?: return false
        if (prep.job?.isActive != true || !prep.beginFullPreparation()) return false
        watchdog(prep)
        val providers = req.addonProviders.filter { it.sourceId != prep.limitedSourceId && it.endpoint(prep.number) != null }
        prep.reserveAddonBatches(providers.map { it.sourceId })
        providers.forEach { launchAddonRequest(prep, it) }
        launchPreparation(prep, req.copies.filter { it.sourceId != prep.limitedSourceId })
        return true
    }

    private fun launchPreparation(
        prep: com.vantara.anime.stream.PreparedEpisode,
        copies: List<SourceAnime>,
        preferredSourceId: String? = null,
        preferredServer: String? = null,
    ) {
        CoroutineScope(Dispatchers.IO + requireNotNull(prep.job)).launch {
            try {
                val ordered = health.rank(copies, { entry(it.sourceId)?.priority ?: 0 }) { HealthStore.sourceKey(it.sourceId) }
                coroutineScope {
                    for (copy in ordered) launch {
                        // تتبع منظم لكل مصدر في التجهيز (معرّف الجلسة = Trace ID): أين يقف وكم أخذ ولماذا
                        val t0 = System.nanoTime()
                        fun trace(stage: String, detail: Any? = null) { android.util.Log.i("VantaraPrepare",
                            "trace=${prep.id} source=${copy.sourceId.take(80)} stage=$stage ms=${(System.nanoTime() - t0) / 1_000_000}${detail?.let { " $it" } ?: ""}") }
                        trace("start", "episode=${prep.number}")
                        // مصدر بلا أي سيرفر يقول لماذا (جهاز المالك 15 نوفمبر: «نسخ بلا أي سيرفر: WitAnime» بلا سبب).
                        // صف واحد «غير متاح» باسمه وسببه في الورقة والتشخيص، لا إسقاط صامت
                        var spoke = false
                        fun silent(reason: String) {
                            if (spoke) return
                            spoke = true
                            prep.report(com.vantara.anime.stream.RouteReport(copy.sourceId, "source", sourceTitle(copy.sourceId), null,
                                com.vantara.anime.stream.Variant.SUB, com.vantara.anime.stream.RouteState.UNAVAILABLE, emptyList(), reason))
                        }
                        runCatching {
                            withTimeout(PREPARE_TIMEOUT_MS) {
                                val c = EpisodeResolver.Copy(copy.sourceId, copy)
                                val list = resolver.episodes(c)
                                trace("episodes", "count=${list.size} numbers=${list.take(5).map { it.number }}")
                                val byNumber = resolver.pick(list, prep.number) ?: return@withTimeout run {
                                    trace("no-episode", "wanted=${prep.number}")
                                    silent(if (list.isEmpty()) "لم يُرجع المصدر حلقات لهذا العمل"
                                        else if (prep.number < 0f) "صفحة المصدر فيها ${list.size} حلقات: ليست هذا الفيلم"
                                        else "لم يجد المصدر الحلقة ${prep.number.let { if (it % 1f == 0f) it.toInt().toString() else it.toString() }} (عنده ${list.size} حلقة)")
                                }
                                // نفس الحلقة في كل المصادر: مصدر يرتّب حلقات العمل بشكل مختلف (قصص منفصلة مثل Tatsuki
                                // Fujimoto 17-26) تُؤخذ منه الحلقة التي تحمل اسم حلقة أول مصدر، أو لا تُخلط سيرفراته
                                fun aligned() = if (prep.number < 0f) EpisodeAlign.Result.Use(byNumber, false)
                                    else EpisodeAlign.align(prep.episodeAnchor.get(), byNumber, list, copy.title)
                                var decision = aligned()
                                if (decision is EpisodeAlign.Result.Use && prep.number >= 0f && EpisodeAlign.identifies(decision.episode.name, copy.title) &&
                                    !prep.episodeAnchor.compareAndSet(null, decision.episode.name) && prep.episodeAnchor.get() != decision.episode.name) decision = aligned()
                                val ep = when (decision) {
                                    is EpisodeAlign.Result.Use -> {
                                        val d = decision as EpisodeAlign.Result.Use
                                        if (d.realigned) trace("realigned", "wanted=${prep.number} took=${d.episode.number} name=${d.episode.name.take(60)}")
                                        d.episode
                                    }
                                    else -> return@withTimeout run {
                                        trace("other-episode", "wanted=${prep.number} name=${byNumber.name.take(60)}")
                                        silent("الحلقة ${prep.number.toInt()} في هذا المصدر حلقة أخرى (ترتيبه مختلف)")
                                    }
                                }
                                val a = adapter(copy.sourceId) ?: return@withTimeout run { trace("no-adapter"); silent("المصدر غير جاهز الآن") }
                                val scope = this
                                val tickets = TorrentTickets(prep)
                                val trace = com.vantara.anime.adapters.ResolveTrace { raw ->
                                    spoke = true
                                    val r = tickets.report(raw)
                                    for (c in r.candidates) if (c.url.startsWith(com.vantara.anime.stream.MagnetLinks.TICKET_SCHEME)) prep.allowRuntimeCandidate(c.id)
                                    prep.report(r)
                                    // أول رابط جاهز يُفحص فورًا بالتوازي، والسيرفرات الباقية تكمل. تذكرة التورنت لا تُفحص بطلب HTTP
                                    val http = r.candidates.filterNot { it.url.startsWith(com.vantara.anime.stream.MagnetLinks.TICKET_SCHEME) }
                                    if (prep.probe && r.state == com.vantara.anime.stream.RouteState.READY && http.isNotEmpty()) {
                                        scope.launch { probeRoute(prep, r.copy(candidates = http)) }
                                    }
                                }
                                val links = if (copy.sourceId == preferredSourceId && preferredServer != null)
                                    a.preferredCandidates(ep, preferredServer, trace = trace)
                                else a.candidates(ep, trace = trace, enough = Int.MAX_VALUE)
                                trace("links", "count=${links.size}")
                                if (links.isEmpty()) silent("لم يُرجع المصدر روابط لهذه الحلقة")
                                prep.adopt(copy.sourceId, links.mapNotNull(tickets::candidate).onEach {
                                    if (it.url.startsWith(com.vantara.anime.stream.MagnetLinks.TICKET_SCHEME)) prep.allowRuntimeCandidate(it.id)
                                })
                            }
                        }.onFailure {
                            trace(if (it is TimeoutCancellationException) "timeout" else "error", "${it.javaClass.simpleName}: ${it.message?.take(160)}")
                            if (it is CancellationException && it !is TimeoutCancellationException) throw it
                            silent(silentSourceReason(it))
                        }
                    }
                }
            } finally {
                prep.finish()
                health.flush()
            }
        }
    }

    /**
     * روابط magnet من محوّل (إضافة Aniyomi) تصير تذاكر يملكها التجهيز، مرة واحدة لكل رابط، بواجهة محرك التورنت
     * العامة كما تُسجَّل تورنتات Stremio. رابط لا يُفهم يُسقط ويُذكر سببه بدل «غير قابل للتشغيل».
     */
    private inner class TorrentTickets(private val prep: com.vantara.anime.stream.PreparedEpisode) {
        private val done = java.util.concurrent.ConcurrentHashMap<String, java.util.Optional<Candidate>>()
        fun candidate(c: Candidate): Candidate? {
            if (!com.vantara.anime.stream.MagnetLinks.isMagnet(c.url)) return c
            return done.computeIfAbsent(c.id) { java.util.Optional.ofNullable(register(c)) }.orElse(null)
        }
        private fun register(c: Candidate): Candidate? {
            val request = com.vantara.anime.stream.MagnetLinks.request(c.url, prep.wholeEpisode()) ?: return null
            val engine = com.vantara.addons.torrent.TorrentEngine.get(appContext)
            val uri = runCatching { engine.register(request) }.getOrNull() ?: return null
            if (!prep.ownTorrentTicket(uri.toString())) { engine.release(uri); return null }
            return c.copy(url = uri.toString(), host = "torrent", headers = emptyMap(), torrent = "${request.infoHash}:${request.fileIdx ?: ""}")
        }
        fun report(r: com.vantara.anime.stream.RouteReport): com.vantara.anime.stream.RouteReport {
            if (r.candidates.none { com.vantara.anime.stream.MagnetLinks.isMagnet(it.url) }) return r
            val kept = r.candidates.mapNotNull(::candidate)
            return if (kept.isEmpty() && r.state == com.vantara.anime.stream.RouteState.READY)
                r.copy(state = com.vantara.anime.stream.RouteState.UNAVAILABLE, candidates = emptyList(), reason = "رابط تورنت غير صالح")
            else r.copy(candidates = kept)
        }
    }

    fun prepared(id: String): com.vantara.anime.stream.PreparedEpisode? = prepared[id]

    fun session(id: String): PlaybackSession? = sessions[id]

    /**
     * جلسة ملف محفوظ على الجهاز (التنزيلات): مرشّح محلي واحد، بلا تجهيز ولا مصادر ولا شبكة.
     * المشغّل نفسه يشغّلها؛ لا إعادة استخراج للسيرفر ولا اتصال بالمصدر.
     */
    fun openLocal(sessionId: String, candidate: Candidate) {
        prepared.remove(sessionId)?.let(::releasePrepared)
        sessionRequests.remove(sessionId)
        sessions[sessionId] = PlaybackSession(listOf(candidate), health)
    }

    fun sessionCandidate(session: PlaybackSession, id: String): Candidate? = session.find(id)

    private fun releasePrepared(prep: com.vantara.anime.stream.PreparedEpisode) {
        prep.job?.cancel()
        for (uri in prep.takeTorrentTickets()) com.vantara.addons.torrent.TorrentEngine.get(appContext).release(android.net.Uri.parse(uri))
        com.vantara.anime.player.PlaybackEvents.emit("sessionClosed", org.json.JSONObject().put("session", prep.id).put("addonGeneration", prep.addonGeneration))
    }

    fun closeSession(id: String) {
        sessions.remove(id)
        sessionRequests.remove(id)
        prepared.remove(id)?.let(::releasePrepared)
        health.flush()
    }

    // ── الكتالوج ──

    suspend fun crawl(id: String, onPage: (CatalogCursor) -> Unit = {}): CatalogCursor {
        val e = entry(id) ?: error("مصدر غير معروف: $id")
        val a = adapter(id) ?: error(loadErrors[id] ?: "المصدر غير متاح")
        val hint = e.catalog
        val template = hint.urlTemplate.takeIf { a is ExtensionAdapter }
        val fetcher = CatalogCrawler.PageFetcher { page ->
            if (template != null && a is ExtensionAdapter) {
                val base = AnimeHostRouter.activeBase(id) ?: e.domains.current
                val path = template.replace("{page}", page.toString())
                val url = if (path.startsWith("http")) path else base.trimEnd('/') + path
                hint.cards?.let { a.pageFromCards(url, it) } ?: a.pageFromUrl(url, hint.parseWith)
            } else {
                a.page(listingOf(hint.listing), page)
            }
        }
        val minInterval = (1000.0 / hint.ratePerSecond.coerceIn(0.2, 10.0)).toLong()
        return crawler.run(id, fetcher, hint.maxPages, minInterval, trustHasNext = template == null, onPage = onPage).also { health.flush() }
    }

    fun catalogCursor(id: String): CatalogCursor? = catalogStore.cursor(id)

    fun catalogItems(id: String): List<SourceAnime> = catalogStore.items(id)

    suspend fun page(id: String, listing: String, page: Int, query: String = ""): SourcePage? =
        adapter(id)?.let { a ->
            if (listing.startsWith("section:")) a.section(listing.removePrefix("section:").toIntOrNull()?.takeIf { it >= 0 } ?: error("SECTION_INVALID"), page)
            else a.page(listingOf(listing), page, query)
        }

    /** أقسام المصدر كما يعلنها (بلا طلب شبكة)، أو null إن لم يتوفر المصدر. */
    suspend fun sections(id: String): List<com.vantara.anime.adapters.SourceSection>? = adapter(id)?.sections()

    private fun listingOf(s: String) = when (s) {
        "latest" -> Listing.LATEST
        "search" -> Listing.SEARCH
        else -> Listing.POPULAR
    }

    // ── التشخيص ──

    @Serializable
    data class Step(val label: String, val state: String, val detail: String)

    /**
     * فحص مصدر خطوة خطوة، ليعرف المستخدم (ونعرف نحن) أين ينكسر بالضبط:
     * الـDNS، الاتصال، Cloudflare، الدومين، الإضافة، البحث.
     */
    suspend fun diagnose(id: String, query: String = "naruto"): List<Step> {
        val e = entry(id) ?: error("مصدر غير معروف: $id")
        val diagnosticStarted = System.currentTimeMillis()
        val steps = mutableListOf<Step>()
        fun add(label: String, state: String, detail: String) { steps += Step(label, state, detail) }
        val base = AnimeHostRouter.activeBase(id) ?: e.domains.current
        val host = base.substringAfter("://").substringBefore('/')

        val (sys, doh) = dns.compare(host)
        val sysText = sys.fold({ it.joinToString { a -> a.hostAddress.orEmpty() } }, { AnimeHostRouter.describe(it) })
        val sysBad = sys.isFailure || AnimeDns.isSinkhole(sys.getOrNull().orEmpty())
        add("DNS الجوال", if (sysBad) "fail" else "ok", "$host ← $sysText")
        add(
            "DNS عبر HTTPS",
            if (doh.isSuccess) "ok" else "fail",
            doh.fold({ it.joinToString { a -> a.hostAddress.orEmpty() } }, { AnimeHostRouter.describe(it) }) +
                if (sysBad && doh.isSuccess) " — الشبكة تحجب الاسم، والمحرك يتجاوزه" else "",
        )

        add("سياسة الاتصال", "ok", "OkHttp 5 fastFallback: IPv6/IPv4 race, 250ms stagger; direct-IP probe alone does not prove hostname HTTPS failure")
        add("IPv6 في الجوال", "ok", if (AnimeDns.deviceHasIpv6()) "موجود" else "غير موجود — نستخدم IPv4 فقط")
        val v4 = (doh.getOrNull().orEmpty() + sys.getOrNull().orEmpty()).firstOrNull { it is java.net.Inet4Address }
        if (v4 != null) {
            probeTls(host, v4, java.net.Socket(), "مصافحة TLS", showConnect = true, add = ::add)
            // فشلت المصافحة العادية؟ جرّب بتجزئة ClientHello (نمط حجب SNI الشائع)
            if (steps.lastOrNull { it.label == "مصافحة TLS" }?.state == "fail") {
                probeTls(host, v4, com.vantara.anime.net.FragmentingSocket(), "تجزئة SNI", showConnect = false, add = ::add)
            }
        }

        val started = System.nanoTime()
        runCatching {
            sourceClient.newCall(Request.Builder().url(base).build()).execute().use { r ->
                val ms = (System.nanoTime() - started) / 1_000_000
                val body = runCatching { r.peekBody(400_000).string() }.getOrDefault("")
                val title = Regex("<title[^>]*>([^<]{0,120})", RegexOption.IGNORE_CASE).find(body)?.groupValues?.get(1)?.trim().orEmpty()
                val cf = r.header("cf-mitigated") != null || (r.code in setOf(403, 503) && body.contains("challenge-platform"))
                val finalHost = r.request.url.host
                add(
                    "فتح الموقع",
                    if (r.isSuccessful) "ok" else "fail",
                    "HTTP ${r.code} · ${ms}ms · $finalHost" + (if (title.isNotEmpty()) " · «$title»" else ""),
                )
                if (cf) add("Cloudflare", "fail", "تحقق يحتاج متصفحًا؛ الحل المخفي لم يكفِ")
                e.domains.fingerprint?.let { fp ->
                    val match = Regex(fp, RegexOption.IGNORE_CASE).containsMatchIn(body)
                    add("بصمة المصدر", if (match) "ok" else "warn", if (match) "الصفحة هي الموقع الحقيقي" else "الصفحة لا تشبه ${e.name} (دومين تغيّر أو صفحة حجب)")
                }
            }
        }.onFailure { add("فتح الموقع", "fail", AnimeHostRouter.describe(it)) }

        val a = withTimeoutOrNull(LOAD_TIMEOUT_MS) { adapter(id) }
        if (a == null) {
            add("الإضافة", "fail", loadErrors[id] ?: "لم تُحمَّل خلال ${LOAD_TIMEOUT_MS / 1000} ثانية")
            return steps
        }
        if (e.adapter != null) add("المحوّل", "ok", "محوّل VANTARA أصلي (${e.adapter})")
        else add("الإضافة", "ok", "محمّلة (${e.extension?.version ?: "?"})")

        val t0 = System.nanoTime()
        val found = runCatching { withTimeout(SEARCH_TIMEOUT_MS) { a.page(Listing.SEARCH, 1, query) } }
        val ms = (System.nanoTime() - t0) / 1_000_000
        found.fold(
            { p -> add("بحث «$query»", if (p.items.isNotEmpty()) "ok" else "warn", "${p.items.size} نتيجة · ${ms}ms") },
            { t ->
                val why = if (t is TimeoutCancellationException) "لم يرد خلال ${SEARCH_TIMEOUT_MS / 1000} ثانية" else AnimeHostRouter.describe(t)
                add("بحث «$query»", "fail", why)
            },
        )

        // السلسلة كاملة على أول نتيجة، مرحلة مرحلة: الحلقات ثم روابط أول حلقة
        found.getOrNull()?.items?.firstOrNull()?.let { first ->
            val why = { t: Throwable, limit: Long ->
                if (t is TimeoutCancellationException) "لم يكتمل خلال ${limit / 1000} ثانية" else AnimeHostRouter.describe(t)
            }
            val t1 = System.nanoTime()
            val eps = runCatching { withTimeout(SEARCH_TIMEOUT_MS) { a.episodes(first) } }
            val epsMs = (System.nanoTime() - t1) / 1_000_000
            val list = eps.getOrElse { t ->
                add("حلقات «${first.title}»", "fail", why(t, SEARCH_TIMEOUT_MS))
                return@let
            }
            val ep = list.firstOrNull()
            if (ep == null) {
                add("حلقات «${first.title}»", "fail", "لا حلقات · ${epsMs}ms")
                return@let
            }
            add("حلقات «${first.title}»", "ok", "${list.size} حلقة · ${epsMs}ms")

            val t2 = System.nanoTime()
            val routes = java.util.concurrent.ConcurrentHashMap<String, com.vantara.anime.stream.RouteReport>()
            val latency = java.util.concurrent.ConcurrentHashMap<String, Long>()
            val firstReady = java.util.concurrent.atomic.AtomicLong(-1)
            val trace = com.vantara.anime.adapters.ResolveTrace { route ->
                val key = "${route.sourceId}|${route.key}"
                routes[key] = route
                val took = (System.nanoTime() - t2) / 1_000_000
                if (route.state != com.vantara.anime.stream.RouteState.RESOLVING) latency.putIfAbsent(key, took)
                if (route.state == com.vantara.anime.stream.RouteState.READY && route.candidates.isNotEmpty()) firstReady.compareAndSet(-1, took)
            }
            val resolved = runCatching { withTimeout(PLAY_PROBE_TIMEOUT_MS) { a.candidates(ep, trace = trace, enough = Int.MAX_VALUE) } }
            val took = (System.nanoTime() - t2) / 1_000_000
            for ((key, route) in routes.entries.sortedBy { it.key }) {
                val cs = route.candidates
                add("سيرفر ${route.server}", if (cs.isNotEmpty()) "ok" else "fail",
                    "${if (cs.isEmpty()) route.reason ?: "RESOLVER_EMPTY" else "RESOLVED (device playback verification required)"} · ${latency[key] ?: took}ms · ${cs.size} رابط" +
                        cs.joinToString(separator = " | ", prefix = if (cs.isEmpty()) "" else " · ") { c ->
                            "resolver=${route.server} · host=${c.host} · quality=${c.quality ?: "auto"} · ${com.vantara.anime.net.AnimeNetworkEvents.of(c.host) ?: "IP family unknown (extractor did not connect to media host)"}"
                        })
            }
            val count = resolved.getOrNull()?.size ?: routes.values.sumOf { it.candidates.size }
            add("تشغيل ${ep.name}", if (count > 0) "ok" else "fail", "$count رابط · ${took}ms" + (resolved.exceptionOrNull()?.let { " · ${why(it, PLAY_PROBE_TIMEOUT_MS)}" } ?: ""))
            add("أول سيرفر Ready", if (firstReady.get() >= 0) "ok" else "fail", "${firstReady.get().takeIf { it >= 0 } ?: "unavailable"}ms (resolved stream, player validation separate)")
            add("اكتمال السيرفرات", if (resolved.isSuccess) "ok" else "warn", "${took}ms · NO autoplay · اختيار السيرفر والجودة بيد المستخدم")

        }
        for ((networkHost, detail) in com.vantara.anime.net.AnimeNetworkEvents.since(diagnosticStarted)) {
            add("شبكة $networkHost", if (detail.contains("failed stage=")) "warn" else "ok", detail)
        }
        health.flush()
        return steps
    }

    /**
     * اتصال خام بعنوان IPv4 ثم مصافحة TLS باسم الموقع، عبر [socket] (عادي أو
     * مجزِّئ ClientHello): يفرّق بين «العنوان محجوب» (فشل TCP) و«الاسم محجوب
     * داخل TLS» (TCP ينجح والمصافحة تنقطع = حجب SNI). [showConnect] يمنع تكرار
     * سطر «اتصال مباشر» عند إعادة المحاولة بالتجزئة على نفس الاتصال الناجح.
     */
    private fun probeTls(
        host: String,
        ip: java.net.InetAddress,
        socket: java.net.Socket,
        label: String,
        showConnect: Boolean,
        add: (String, String, String) -> Unit,
    ) {
        val t0 = System.nanoTime()
        try {
            socket.connect(java.net.InetSocketAddress(ip, 443), 8_000)
            if (showConnect) add("اتصال مباشر", "ok", "${ip.hostAddress}:443 · ${(System.nanoTime() - t0) / 1_000_000}ms")
        } catch (e: Exception) {
            if (showConnect) add("اتصال مباشر", "fail", "${ip.hostAddress}:443 — ${AnimeHostRouter.describe(e)}")
            runCatching { socket.close() }
            return
        }
        try {
            socket.soTimeout = 8_000
            val factory = javax.net.ssl.SSLSocketFactory.getDefault() as javax.net.ssl.SSLSocketFactory
            (factory.createSocket(socket, host, 443, true) as javax.net.ssl.SSLSocket).use { tls ->
                val t1 = System.nanoTime()
                tls.startHandshake()
                add(label, "ok", "${tls.session.protocol} · ${(System.nanoTime() - t1) / 1_000_000}ms")
            }
        } catch (e: Exception) {
            val hint = if (showConnect) " — غالبًا الشبكة تحجب اسم الموقع داخل الاتصال (SNI)" else " — لا تكفي؛ الحاجب يعيد تجميع التدفق"
            add(label, "fail", AnimeHostRouter.describe(e) + hint)
        } finally {
            runCatching { socket.close() }
        }
    }

    companion object {
        /** مهل تناسب الشبكات البطيئة (ping 600–1000ms شائع على الجوال). */
        const val SEARCH_TIMEOUT_MS = 30_000L
        const val LOAD_TIMEOUT_MS = 90_000L
        const val PLAY_PROBE_TIMEOUT_MS = 75_000L
        /** سقف تجهيز مصدر واحد (سيرفراته بالتوازي، والمتصفح المخفي آخرها). */
        const val PREPARE_TIMEOUT_MS = 90_000L
        /** البحث المتدفق: لا ينتظر أحدٌ هذه المهل، فهي سقف للمصدر وحده لا للشاشة. */
        const val STREAM_SEARCH_TIMEOUT_MS = 12_000L
        /**
         * CloudStream sources: the whole path, not the operation alone: a cold isolated-worker start, the provider
         * load (≤30 s) and the search operation (≤30 s). 30 s matched only the operation and cut a cold, slow
         * device off mid-load, recording the timeout against the source (code review, 6 Nov). Search streams, so
         * no screen waits on this ceiling.
         */
        const val RUNTIME_SEARCH_TIMEOUT_MS = 60_000L
        /**
         * Ceiling for a slow Aniyomi source in the general search. It no longer holds a parallel slot past
         * [STREAM_SEARCH_TIMEOUT_MS] (so it delays nobody) and the search streams, so this only decides how late a
         * slow source may still join the sheet; beyond it the source is reported and counted as a timeout.
         */
        const val SLOW_SOURCE_SEARCH_MS = 45_000L
        const val RUNTIME_SOURCE_PREFIX = "addon|cs3|"
        /** جلسات تجهيز التنزيلات: تُرى من معرّفها فلا تسخّن تورنتات لم يخترها المستخدم. */
        const val DOWNLOAD_SESSION_PREFIX = "dl-"

        /**
         * ترتيب البحث العام: (المتخطّى، المسؤول). السليمة أولًا ثم المبرَّدة بعد فشل متتالٍ؛ المتخطّى فقط ما حجبه
         * موقعه صراحةً. الترتيب داخل كل مجموعة كما أعطته الصحة.
         */
        fun <T> searchOrder(ordered: List<T>, cooling: (T) -> Boolean, blocked: (T) -> Boolean): Pair<List<T>, List<T>> {
            val (cool, healthy) = ordered.partition(cooling)
            val (skip, retry) = cool.partition(blocked)
            return skip to healthy + retry
        }
        const val STREAM_LOAD_TIMEOUT_MS = 25_000L
        /** محجوب بتحقق بشري: يُعاد اختباره بعد هذه المدة. */
        const val BLOCKED_RETRY_MS = 30 * 60_000L
        /** نافذة «تحقّق»: يظهر التحدّي ويُنتظر حلّه حتى دقيقتين. */
        const val VERIFY_WINDOW_MS = 120_000L
        /** فحص رابط فيديو جاهز: هل يرد فعلًا بفيديو أو قائمة HLS؟ */
        const val PROBE_TIMEOUT_MS = 6_000L

        @Volatile private var instance: AnimeEngine? = null
        fun get(context: Context): AnimeEngine =
            instance ?: synchronized(this) { instance ?: AnimeEngine(context).also { instance = it } }
    }
}

/** The engine's monitor covers both generation validation and publication, including ABA reinstalls. */
internal class AnimeSourcePublication(private val monitor: Any) {
    private val revisions = mutableMapOf<String, Long>()
    fun generation(id: String): Long = synchronized(monitor) { revisions[id] ?: 0 }
    fun invalidate(ids: Collection<String>) = synchronized(monitor) {
        ids.forEach { revisions[it] = (revisions[it] ?: 0) + 1 }
    }
    fun <T> publish(id: String, expected: Long, block: () -> T): T? = synchronized(monitor) {
        if ((revisions[id] ?: 0) != expected) null else block()
    }
}

/** سبب مقروء لمصدر انتهى بلا سيرفر: رمز الخطأ لا نصه الخام (لا رابط ولا محتوى). */
internal fun silentSourceReason(t: Throwable): String {
    val text = generateSequence(t) { it.cause }.take(4).joinToString(" ") { "${it.javaClass.simpleName} ${it.message.orEmpty()}" }
    return when {
        t is TimeoutCancellationException -> "انتهت المهلة قبل أن يرد المصدر"
        "VERIFICATION_REQUIRED" in text || "Cloudflare" in text -> "يحتاج تحقق Cloudflare (من صفحة الإضافات)"
        "NO_VIDEO_LINKS" in text -> "لم يُرجع المصدر روابط لهذه الحلقة"
        "SEASON_SELECTION_REQUIRED" in text -> "العمل مقسّم مواسم: افتحه من صفحة المصدر"
        "UnknownHost" in text -> "اسم موقع المصدر لا يُحل (نطاق ميت أو محجوب)"
        "OPERATION_TIMEOUT" in text || "SocketTimeout" in text -> "الموقع لم يرد في الوقت"
        "ABI_MISMATCH" in text -> "الإضافة غير متوافقة مع هذا الإصدار"
        else -> "تعذّر جلب السيرفرات (${Regex("[A-Z][A-Z_]{3,40}").find(text)?.value ?: t.javaClass.simpleName})"
    }
}
