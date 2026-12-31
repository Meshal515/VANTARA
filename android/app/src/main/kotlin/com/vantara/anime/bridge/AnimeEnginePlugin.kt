package com.vantara.anime.bridge

import android.app.Application
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.vantara.anime.AnimeEngine
import com.vantara.anime.adapters.SourceAnime
import com.vantara.anime.health.HealthStore
import com.vantara.anime.stream.Preferences
import com.vantara.anime.stream.Variant
import com.vantara.plugins.ensureEngineInjekt
import com.vantara.plugins.NativeExtensionIcons
import eu.kanade.tachiyomi.network.interceptor.WebViewActivityHolder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import uy.kohesive.injekt.api.get

/**
 * جسر الواجهة إلى محرك الأنمي. رقيق عمدًا: كل منطق في [AnimeEngine] وطبقاته.
 *
 * الأنواع تعبر كـJSON (kotlinx) لا كحقول يدوية: نفس الشكل الذي تُحفظ به في
 * المحرك، فلا ينحرف حقل بين الطرفين.
 */
@CapacitorPlugin(name = "AnimeEngine")
class AnimeEnginePlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val crawls = ConcurrentHashMap<String, Job>()
    private lateinit var engine: AnimeEngine
    /** مستودعات Aniyomi وإضافاتها التي ثبّتها المستخدم. */
    private val userStoreResult by lazy { runCatching {
        com.vantara.anime.registry.UserAnimeStore(java.io.File(context.filesDir, "anime-extensions/user-repos.json"))
    } }
    private val userStore get() = userStoreResult.getOrThrow()
    private val http by lazy { uy.kohesive.injekt.Injekt.get<eu.kanade.tachiyomi.network.NetworkHelper>().client }
    private val repoClient by lazy { com.vantara.plugins.RepoClient(context, http) }

    private var playbackListener: ((com.vantara.anime.player.PlaybackEvents.Progress) -> Unit)? = null
    private var playbackEvents: ((String, org.json.JSONObject) -> Unit)? = null

    override fun load() {
        WebViewActivityHolder.set(activity)
        ensureEngineInjekt(context.applicationContext as Application)
        engine = AnimeEngine.get(context)
        initializeAnimeUserSources(userStoreResult) { engine.setUserSources(it.extensions.flatMap { item -> item.entries() }) }
            ?.let { android.util.Log.w("AnimeEngine", "Installed extension state unavailable; bytes retained", it) }
        // تقدّم المشاهدة من المشغّل الأصلي إلى الواجهة (سجل المشاهدة/الاستئناف)
        val listener: (com.vantara.anime.player.PlaybackEvents.Progress) -> Unit = { p ->
            notifyListeners(
                "playback",
                JSObject()
                    .put("session", p.session).put("candidate", p.candidateId).put("sourceId", p.sourceId)
                    .put("position", p.positionMs).put("duration", p.durationMs).put("final", p.final)
                    .put("animeId", p.animeId).put("episode", p.episode.toDouble()).put("code", p.code)
                    .put("watchedRatio", p.watchedRatio)
                    .put("leaving", p.leaving),
            )
        }
        playbackListener = listener
        com.vantara.anime.player.PlaybackEvents.listener = listener
        // تفضيل السيرفر، تبديل الحلقة، وصندوق اللحظات الصادر
        val events: (String, org.json.JSONObject) -> Unit = { name, data -> notifyListeners(name, JSObject(data.toString())) }
        playbackEvents = events
        com.vantara.anime.player.PlaybackEvents.events = events
    }

    /**
     * بنر العمل وشعاره إلى كاش القرص من صفحة العمل (لحظة تجهيز السيرفرات)، فتفتح شاشة تحميل
     * المشغّل بهما فورًا بدل سواد ثم بنر ثم شعار. `{ urls: [backdrop, logo] }`.
     */
    @PluginMethod
    fun warmArt(call: PluginCall) {
        val list = call.getArray("urls")
        val urls = (0 until (list?.length() ?: 0)).mapNotNull { list?.optString(it)?.takeIf { s -> s.isNotBlank() } }
        com.vantara.anime.player.StageArt.warm(context, http, urls)
        call.resolve()
    }

    /** ما أرسله المشغّل ولم يصل للمجلس بعد (لحظات وترشيحات). يُفرَّغ بالسحب. */
    @PluginMethod
    fun outbox(call: PluginCall) = offBridge(call) {
        val userId = call.getString("userId")?.takeIf { it.isNotBlank() }
            ?: return@offBridge call.reject("userId مطلوب")
        call.resolve(JSObject().put("items", JSArray(com.vantara.anime.player.Outbox.drain(context, userId).toString())))
    }

    /**
     * يفتح المشغّل الأصلي لجلسة فتحتها [prepare] (أو [streams]). `candidate`:
     * السيرفر الذي اختاره المستخدم من الورقة (وإلا الأفضل في الجلسة).
     */
    @PluginMethod
    fun play(call: PluginCall) {
        val session = call.getString("session") ?: return call.reject("session مطلوب")
        if (engine.session(session) == null) return call.reject("الجلسة انتهت، افتحها من جديد")
        // علامات الضغطة من الواجهة (Date.now) إلى ساعة المشغّل (elapsedRealtime) هنا، حيث الساعتان معًا. للتشخيص وحده
        val nowEpoch = System.currentTimeMillis()
        val nowRealtime = android.os.SystemClock.elapsedRealtime()
        fun realtime(key: String): Long = call.getDouble(key)?.toLong()?.takeIf { it in (nowEpoch - 600_000)..nowEpoch }?.let { nowRealtime - (nowEpoch - it) } ?: 0L
        val intent = com.vantara.anime.player.PlayerActivity.intent(
            context,
            com.vantara.anime.player.PlayerActivity.Launch(
                session = session,
                title = call.getString("title").orEmpty(),
                animeId = call.getString("animeId").orEmpty(),
                section = call.getString("section")?.takeIf { it == "cinema" } ?: "anime",
                accent = call.getString("accent")?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) },
                material = call.getString("material")?.takeIf { it == "glass" },
                usageUserId = call.getString("usageUserId"),
                malId = call.getInt("malId"),
                episode = (call.getDouble("episode") ?: 1.0).toFloat(),
                total = call.getInt("total") ?: 0,
                format = call.getString("format"),
                positionMs = (call.getDouble("position") ?: 0.0).toLong(),
                candidate = call.getString("candidate"),
                preferCode = call.getString("prefer"),
                poster = call.getString("poster"),
                backdrop = call.getString("backdrop"),
                logo = call.getString("logo"),
                friends = call.getArray("friends")?.toString(),
                copies = call.getArray("copies")?.toString(),
                quality = call.getInt("quality") ?: 1080,
                variant = call.getString("variant") ?: "SUB",
                resume = call.getObject("resume")?.toString(),
                subtitleIdentity = call.getObject("subtitleIdentity")?.toString(),
                addonSubtitleProviders = call.getArray("addonSubtitleProviders")?.toString(),
                presenceEndpoint = call.getString("presenceEndpoint"),
                presenceAuthorization = call.getString("presenceAuthorization"),
                presenceUserId = call.getString("presenceUserId"),
                presenceDeviceId = call.getString("presenceDeviceId"),
                presenceDeviceCredential = call.getString("presenceDeviceCredential"),
                clipStartMs = (call.getDouble("clipStart") ?: -1.0).toLong(),
                clipEndMs = (call.getDouble("clipEnd") ?: -1.0).toLong(),
                fromMoment = call.getString("fromMoment"),
                together = call.getObject("together")?.toString(),
                tune = call.getObject("tune")?.toString(),
                tappedAt = realtime("tapAt"),
                pickedAt = realtime("pickedAt"),
                uiOpenAt = realtime("uiOpenAt"),
            ),
        )
        val act = activity ?: return call.reject("التطبيق في الخلفية")
        val moment = call.getString("fromMoment")
        if (moment != null) return act.runOnUiThread {
            // البطاقة نفسها تكبر، ثم يُفتح المشغّل على إطارها بلا حركة نظام بينهما
            val open = { act.startActivity(intent); @Suppress("DEPRECATION") act.overridePendingTransition(0, 0) }
            if (momentPlayer?.grow(moment, open) != true) open()
            call.resolve()
        }
        act.startActivity(intent)
        call.resolve()
    }

    /**
     * يبدأ تجهيز الحلقة ويرجع فورًا بما جهز حتى الآن. كل تغيّر في سيرفر يصل
     * بحدث `route` ({session, route})، ونهاية التجهيز بحدث `prepared`.
     */
    @PluginMethod
    fun prepare(call: PluginCall) = run(call) {
        val copiesJson = call.getArray("copies") ?: error("copies مطلوب")
        val copies = (0 until copiesJson.length()).map { animeFrom(copiesJson.getJSONObject(it)) }
        val number = (call.getDouble("episode") ?: error("episode مطلوب")).toFloat()
        val prefs = Preferences(
            quality = call.getInt("quality") ?: 1080,
            variant = runCatching { Variant.valueOf(call.getString("variant") ?: "SUB") }.getOrDefault(Variant.SUB),
        )
        val session = call.getString("session") ?: "s-${System.nanoTime()}"
        val prep = engine.prepare(
            session, copies, number, prefs,
            preferredSourceId = call.getString("preferredSourceId"),
            preferredServer = call.getString("preferredServer"),
            probe = call.getBoolean("probe") ?: false,
            addonGeneration = call.getString("addonGeneration") ?: java.util.UUID.randomUUID().toString(),
            addonProviders = call.getArray("addonProviders")?.let { raw -> runCatching { json.decodeFromString<List<com.vantara.addons.NativeStremioProvider>>(raw.toString()) }.getOrDefault(emptyList()) }.orEmpty(),
            addonSources = call.getArray("addonSources")?.let { ids -> (0 until ids.length()).mapNotNull { ids.optString(it).takeIf { it.startsWith("addon|") } } }.orEmpty(),
        )
        prep.listen { route ->
            val event = JSObject().put("session", session).put("addonGeneration", prep.addonGeneration).put("retryAt", retryAt(prep))
            if (route == null) notifyListeners("prepared", event)
            else notifyListeners("route", event.put("route", route, com.vantara.anime.stream.Route.serializer()))
        }
        JSObject().put("session", session).put("addonGeneration", prep.addonGeneration)
            .put("routes", prep.routes(), ListSerializer(com.vantara.anime.stream.Route.serializer()))
            .put("done", prep.done).put("retryAt", retryAt(prep))
    }

    @PluginMethod
    fun capabilities(call: PluginCall) {
        call.resolve(JSObject().put("addonStreams", true)
            .put("torrentSupported", com.vantara.addons.torrent.TorrentEngine.nativeAvailable())
            // «تسخين كامل على باقة الجوال» في المشغّل: «اللحظة» تتبع الاختيار نفسه
            .put("warmOnMetered", context.getSharedPreferences("vantara.player", android.content.Context.MODE_PRIVATE).getBoolean(com.vantara.addons.torrent.TorrentPrefetch.WARM_ON_METERED, false))
            .put("oldPlayer", oldPlayer()))
    }

    /** ضبط المشغّل قبل صفحته في الإعدادات (إصدارات أقدم): تنقله الواجهة مرة. الملف نفسه يبقى، فالرجوع لإصدار أقدم لا يخسر شيئًا. */
    private fun oldPlayer(): JSObject {
        val saved = context.getSharedPreferences("vantara.player", android.content.Context.MODE_PRIVATE).all
        return JSObject().apply { for (key in listOf("fill", "netChip", "subBox", "subSize", "subPos", "autoNext")) saved[key]?.let { put(key, it) } }
    }

    // ───────────── «اللحظة»: فيديو يعمل في مكان بطاقته (MomentPlayer) ─────────────

    private var momentPlayer: com.vantara.anime.player.MomentPlayer? = null
    private fun onMoment(call: PluginCall, block: (com.vantara.anime.player.MomentPlayer) -> Unit) {
        val act = activity ?: return call.reject("التطبيق في الخلفية")
        act.runOnUiThread {
            try {
                val m = momentPlayer ?: com.vantara.anime.player.MomentPlayer(act, { uy.kohesive.injekt.Injekt.get<eu.kanade.tachiyomi.network.NetworkHelper>().client }) { e -> notifyListeners("moment", JSObject(e.toString())) }.also { momentPlayer = it }
                block(m); call.resolve()
            } catch (t: Throwable) { call.reject(t.message ?: t.javaClass.simpleName) }
        }
    }

    @PluginMethod
    fun momentLoad(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id مطلوب")
        val candidate = engine.session(call.getString("session") ?: "")?.take(call.getString("candidate") ?: "") ?: return call.reject("السيرفر لم يعد متاحًا")
        onMoment(call) { it.load(id, candidate, (call.getDouble("start") ?: 0.0).toLong(), (call.getDouble("end") ?: 0.0).toLong(), com.vantara.anime.player.PlayerTune.parse(call.getObject("tune")?.toString())) }
    }
    @PluginMethod
    fun momentPlace(call: PluginCall) = onMoment(call) {
        it.place(call.getString("id").orEmpty(), call.getDouble("x") ?: 0.0, call.getDouble("y") ?: 0.0, call.getDouble("width") ?: 0.0, call.getDouble("height") ?: 0.0,
            call.getDouble("radius") ?: 0.0, call.getDouble("clipTop") ?: 0.0, call.getDouble("clipBottom") ?: 0.0, call.getBoolean("hidden", false) == true)
    }
    @PluginMethod
    fun momentPlay(call: PluginCall) = onMoment(call) { it.play(call.getString("id").orEmpty(), call.getDouble("from")?.toLong()) }
    @PluginMethod
    fun momentPause(call: PluginCall) = onMoment(call) { it.pause(call.getString("id").orEmpty()) }
    @PluginMethod
    fun momentStop(call: PluginCall) = onMoment(call) { it.stop(call.getString("id").orEmpty()) }

    @PluginMethod
    fun extendAddonSources(call: PluginCall) {
        val session = call.getString("session") ?: return call.reject("session مطلوب")
        val ids = call.getArray("sourceIds") ?: return call.reject("sourceIds مطلوب")
        call.resolve(JSObject().put("added", engine.extendAddonSources(session, (0 until ids.length()).map { ids.optString(it) }, call.getString("addonGeneration"))))
    }

    @PluginMethod
    fun finishAddonBatch(call: PluginCall) {
        val session = call.getString("session") ?: return call.reject("session مطلوب")
        val sourceId = call.getString("sourceId") ?: return call.reject("sourceId مطلوب")
        val finished = engine.finishAddonBatch(session, sourceId, call.getString("addonGeneration"))
        call.resolve(JSObject().put("finished", finished))
    }

    @PluginMethod
    fun appendAddonStreams(call: PluginCall) = run(call) {
        val session = call.getString("session") ?: error("session مطلوب")
        val sourceId = call.getString("sourceId") ?: error("sourceId مطلوب")
        val entries = call.getArray("streams") ?: JSArray()
        JSObject().put("added", engine.appendAddonStreams(session, sourceId, call.getString("name") ?: "إضافة", json.parseToJsonElement(entries.toString()),
            call.getObject("provider")?.let { runCatching { json.decodeFromString<com.vantara.addons.NativeStremioProvider>(it.toString()) }.getOrNull() }, call.getString("addonGeneration")))
    }

    private fun retryAt(prep: com.vantara.anime.stream.PreparedEpisode): Long =
        prep.copies.maxOfOrNull { com.vantara.anime.net.AnimeHostRouter.retryAt(it.sourceId) } ?: 0L

    /** نسخ وصلت بعد بدء التجهيز تُضاف للجلسة نفسها (`added`: الجديد فعلًا). */
    @PluginMethod
    fun extend(call: PluginCall) {
        val session = call.getString("session") ?: return call.reject("session مطلوب")
        val copiesJson = call.getArray("copies") ?: return call.reject("copies مطلوب")
        val copies = runCatching { (0 until copiesJson.length()).map { animeFrom(copiesJson.getJSONObject(it)) } }
            .getOrElse { return call.reject(it.message ?: "copies غير صالحة") }
        call.resolve(JSObject().put("added", engine.extendPreparation(session, copies, call.getString("addonGeneration"))))
    }

    @PluginMethod
    fun routes(call: PluginCall) {
        val prep = engine.prepared(call.getString("session") ?: "") ?: return call.resolve(JSObject().put("routes", JSArray()).put("done", true))
        call.resolve(
            JSObject().put("routes", prep.routes(), ListSerializer(com.vantara.anime.stream.Route.serializer())).put("done", prep.done).put("retryAt", retryAt(prep)),
        )
    }

    /** «شغّل الأفضل»: أفضل سيرفر جاهز، منتظرًا أول واحد يجهز إن لم يجهز شيء. */
    @PluginMethod
    fun best(call: PluginCall) = run(call) {
        val prep = engine.prepared(call.getString("session") ?: "") ?: error("الجلسة انتهت")
        val c = prep.awaitBest(call.getString("prefer"), (call.getInt("waitMs") ?: 45_000).toLong())
        JSObject().apply {
            put("candidate", c?.id)
            put("route", c?.let { prep.routeOf(it.id)?.id })
            put("code", c?.let { prep.routeOf(it.id)?.code })
        }
    }

    /**
     * «المقترح» في ورقة السيرفرات صار تورنت: يُسخَّن الآن (بيانات + أول قطعة + الفهرس، حسب الباقة) قبل غيره، لأن
     * الترتيب الأصلي (Streams.rank) يختلف عن ترتيب الورقة فكان يسخّن خيارًا آخر. لا شيء لجلسة التنزيل.
     */
    /**
     * محرك التورنت خارج خيط Capacitor: الجسر ينفّذ طرق كل الإضافات على خيط واحد (CapacitorPlugins)، وهذه الطرق تنادي
     * libtorrent متزامنة (manager.find وstatus، وcool() ينتظر قفل الحالة الذي يمسكه خيط التسخين وهو في libtorrent).
     * فكان pick (اختيار سيرفر من الورقة) ينتظر في الطابور خلفها: «يبدأ…» يدور حتى يهدأ التسخين وتجهز السيرفرات.
     */
    private fun offBridge(call: PluginCall, block: () -> Unit) {
        scope.launch { try { block() } catch (t: Throwable) { call.reject(t.message ?: t.javaClass.simpleName) } }
    }

    @PluginMethod
    fun warm(call: PluginCall) = offBridge(call) {
        val session = call.getString("session") ?: ""
        val prep = engine.prepared(session)
        val route = call.getString("route")
        if (prep == null || route == null || session.startsWith(com.vantara.anime.AnimeEngine.DOWNLOAD_SESSION_PREFIX)) return@offBridge call.resolve(JSObject().put("warming", false))
        val url = prep.rank(prep.notRejected(prep.candidatesOf(route))).firstOrNull { it.url.startsWith("vantara-torrent:") }?.url
        if (url != null) runCatching { com.vantara.addons.torrent.TorrentEngine.get(context).prefetch(android.net.Uri.parse(url), fetchEdges = true, priority = true) }
        call.resolve(JSObject().put("warming", url != null))
    }

    /**
     * الصفوف الظاهرة غير «المقترح» بترتيب الورقة (السرب 16، حجم القطعة 12، العربي 2): تسخين خلفي محدود.
     * قائمة فارغة أو `stop` تهدّئ الخلفي كله (إغلاق الورقة). لا شيء لجلسة التنزيل.
     */
    @PluginMethod
    fun warmBackground(call: PluginCall) = offBridge(call) {
        val session = call.getString("session") ?: ""
        val torrent = com.vantara.addons.torrent.TorrentEngine.get(context)
        val prep = engine.prepared(session)
        val list = call.getArray("routes")
        val routes = (0 until (list?.length() ?: 0)).mapNotNull { list?.optString(it)?.takeIf { s -> s.isNotBlank() } }
        if (prep == null || call.getBoolean("stop", false) == true || routes.isEmpty() || session.startsWith(com.vantara.anime.AnimeEngine.DOWNLOAD_SESSION_PREFIX)) {
            runCatching { torrent.coolBackground() }
            return@offBridge call.resolve(JSObject().put("warming", 0))
        }
        val uris = routes.take(16).mapNotNull { route ->
            prep.rank(prep.notRejected(prep.candidatesOf(route))).firstOrNull { it.url.startsWith("vantara-torrent:") }?.url?.let(android.net.Uri::parse)
        }
        runCatching { torrent.prefetchBackground(uris) }
        call.resolve(JSObject().put("warming", minOf(uris.size, com.vantara.addons.torrent.TorrentPrefetch.BACKGROUND_MAX)))
    }

    /**
     * حقائق تورنتات الجلسة التي في المحرك الآن (المُسخَّنة): `{ facts: { routeId: { pieceLength, seeds, peers, ready } } }`،
     * و`ready` إشارة المحرك أن بيانات أول إطار على القرص (TorrentEngine.State.warmReady): برق التسخين في الورقة.
     * الورقة تستعملها في درجة «المقترح» وحدها (لا ترتيب الصفوف). لا اتصال جديد: قراءة حالة فقط.
     */
    @PluginMethod
    fun torrentFacts(call: PluginCall) = offBridge(call) {
        val out = JSObject()
        val prep = engine.prepared(call.getString("session") ?: "")
        if (prep != null) runCatching {
            val torrent = com.vantara.addons.torrent.TorrentEngine.get(context)
            for (route in prep.routes()) {
                val url = prep.candidatesOf(route.id).firstOrNull { it.url.startsWith("vantara-torrent:") }?.url ?: continue
                val f = torrent.facts(android.net.Uri.parse(url)) ?: continue
                out.put(route.id, JSObject().put("pieceLength", f.pieceLength).put("seeds", f.swarmSeeds).put("peers", f.peers).put("ready", f.ready))
            }
        }
        call.resolve(JSObject().put("facts", out))
    }

    /** أفضل مرشّح داخل سيرفر اختاره المستخدم من الورقة. */
    @PluginMethod
    fun pick(call: PluginCall) {
        val prep = engine.prepared(call.getString("session") ?: "") ?: return call.reject("الجلسة انتهت")
        val route = call.getString("route") ?: ""
        val all = prep.candidatesOf(route)
        // المفحوص الصالح أولًا، ثم ما لم يُرفض فحصه بعد (الفحص ما زال يجري)
        val chosen = prep.rank(prep.playable(all)).firstOrNull() ?: prep.rank(prep.notRejected(all)).firstOrNull()
        call.resolve(JSObject().put("candidate", chosen?.id).put("reason", if (chosen == null) prep.pickFailure(route) else null))
    }

    override fun handleOnResume() { momentPlayer?.resumed() }

    override fun handleOnPause() {
        momentPlayer?.background()
        engine.health.flush()
    }

    override fun handleOnDestroy() {
        if (com.vantara.anime.player.PlaybackEvents.listener === playbackListener) {
            com.vantara.anime.player.PlaybackEvents.listener = null
        }
        if (com.vantara.anime.player.PlaybackEvents.events === playbackEvents) {
            com.vantara.anime.player.PlaybackEvents.events = null
        }
        playbackListener = null
        playbackEvents = null
        momentPlayer?.destroy()
        momentPlayer = null
        WebViewActivityHolder.clear(activity)
        scope.cancel()
        engine.health.flush()
    }

    private fun run(call: PluginCall, block: suspend () -> JSObject) {
        scope.launch {
            try {
                call.resolve(block())
            } catch (t: Throwable) {
                val diagnostic = if (com.vantara.app.BuildConfig.DEBUG) JSObject().put("diagnostic", com.vantara.anime.DiscoveryFailure.describe(t)) else JSObject()
                call.reject(t.message ?: t.javaClass.simpleName, t.javaClass.simpleName, diagnostic)
            }
        }
    }

    private inline fun <reified T> JSObject.put(key: String, value: T, serializer: kotlinx.serialization.KSerializer<T>): JSObject {
        val text = json.encodeToString(serializer, value)
        put(key, if (text.startsWith("[")) JSONArray(text) else JSONObject(text))
        return this
    }

    private fun animeFrom(obj: JSONObject?): SourceAnime =
        json.decodeFromString(SourceAnime.serializer(), obj?.toString() ?: error("anime مطلوب"))

    /** البيان من الواجهة (حزمة الويب أو خادم المزامنة). */
    @PluginMethod
    fun configure(call: PluginCall) {
        val manifest = call.getObject("manifest") ?: return call.reject("manifest مطلوب")
        val errors = engine.configure(manifest.toString())
        call.resolve(JSObject().put("ok", errors.isEmpty()).put("errors", JSArray(errors)).put("debug", com.vantara.app.BuildConfig.DEBUG))
    }

    @PluginMethod
    fun sources(call: PluginCall) {
        scope.launch(Dispatchers.IO) {
            try {
                // A damaged Aniyomi registry must not hide independently registered CloudStream sources.
                // This is optional presentation metadata, never a replacement written to the store.
                val st = userStoreResult.getOrNull()?.state
                val list = JSArray()
                for (s in engine.sources()) {
                    val runtime = engine.runtimeSource(s.id)
                    val rec = engine.health.get(HealthStore.sourceKey(s.id))
                    val installed = s.extension?.let { ref -> st?.extensions?.firstOrNull { it.pkg == ref.pkg } }
                    val icon = s.extension?.let { ref -> NativeExtensionIcons.iconUrl(context, "anime-extensions", ref.pkg, ref.sha256) }
                        ?: installed?.let { ext -> com.vantara.plugins.RepoIndex.iconUrl(ext.iconUrl, ext.repoUrl)
                            ?: com.vantara.plugins.RepoIndex.legacyIconUrl(ext.repoUrl, ext.pkg)
                            ?: st?.repos?.firstOrNull { it.url == ext.repoUrl }?.iconUrl }
                    list.put(
                        JSObject()
                            .put("id", s.id).put("name", s.name).put("content", s.content)
                            .put("pkg", s.extension?.pkg ?: runtime?.packageId)
                            .put("lang", s.lang)
                            .put("version", s.extension?.version ?: runtime?.version)
                            .put("user", installed != null || runtime != null)
                            .put("repo", installed?.let { ext -> st?.repos?.firstOrNull { it.url == ext.repoUrl }?.name } ?: runtime?.repository)
                            .put("repoUrl", installed?.repoUrl ?: runtime?.repositoryUrl)
                            .put("enabled", s.enabled && s.disabledReason == null)
                            .put("disabledReason", s.disabledReason)
                            .put("advisory", s.advisory)
                            .put("loadError", engine.loadError(s.id))
                            .put("domain", rec?.domain ?: s.domains.current)
                            .put("catalog", engine.catalogCursor(s.id)?.let { JSONObject(json.encodeToString(com.vantara.anime.catalog.CatalogCursor.serializer(), it)) })
                            .withIcon(icon ?: runtime?.iconUrl),
                    )
                }
                call.resolve(JSObject().put("sources", list).apply {
                    userStoreResult.exceptionOrNull()?.let { put("installationStateError", "EXTENSION_STATE_CORRUPTED") }
                })
            } catch (t: Throwable) { call.reject(t.message ?: "تعذّر قراءة المصادر") }
        }
    }

    // ───────────────────── مستودعات إضافات الأنمي (Aniyomi) ─────────────────────

    private fun JSObject.withIcon(iconUrl: String?) = apply { iconUrl?.let { put("iconUrl", it) } }
    private fun repoJson(repo: com.vantara.plugins.UserRepo) = JSObject().put("url", repo.url).put("name", repo.name).withIcon(repo.iconUrl)
    /** سبب عربي ورمز ثابت ومالك العطل (VANTARA، الإضافة، الموقع، غير مدعوم)؛ لا رمز خام مثل PROVIDER_FAILED. */
    private fun failure(call: PluginCall, t: Throwable) {
        val challenge = generateSequence(t) { it.cause }.take(6)
            .filterIsInstance<eu.kanade.tachiyomi.network.interceptor.CloudflareBypassException>()
            .firstOrNull()
        if (challenge != null) {
            if (!challenge.interactive) return com.vantara.plugins.ExtensionFailure.classify(challenge).let { call.reject(it.message, it.code, challenge) }
            val host = challenge.host ?: com.vantara.verification.VerificationCoordinator.challengeHost(challenge.message)
            val id = call.getString("sourceId") ?: call.getObject("anime")?.optString("sourceId").orEmpty()
            val name = engine.sources().firstOrNull { it.id == id }?.name ?: id
            host?.takeIf { id.isNotBlank() }?.let {
                com.vantara.verification.VerificationCoordinator.annotate(it, id, name)
            }
            return call.reject("الموقع يطلب تحققًا قبل الجلب", "VERIFICATION_REQUIRED", challenge,
                JSObject().put("needsHuman", true).put("verificationHost", host))
        }
        val localCode = generateSequence(t) { it.cause }.take(6).mapNotNull { it.message }.firstOrNull {
            it.startsWith("EXTENSION_STATE_") || it in setOf("ANIYOMI_PACKAGE_CHANGED", "ANIYOMI_REPOSITORY_CHANGED", "ANIYOMI_REPOSITORY_KEY_CHANGED", "ANIYOMI_APK_VERSION_MISMATCH", "ANIYOMI_DOWNGRADE_REJECTED")
        }
        if (localCode != null) {
            val message = when (localCode) {
                "ANIYOMI_APK_VERSION_MISMATCH" -> "إصدار APK لا يطابق فهرس المستودع؛ لم يُفعّل التحديث وبقيت الإضافة المثبتة"
                "ANIYOMI_DOWNGRADE_REJECTED" -> "المستودع يعرض إصدارًا أقدم؛ بقي الإصدار المثبت دون تغيير"
                "ANIYOMI_REPOSITORY_KEY_CHANGED" -> "المستودع يعلن مفتاح توقيع مختلفًا؛ بقي المفتاح المثبت والإضافات دون تغيير. تحقق من الناشر قبل إعادة إضافته"
                "ANIYOMI_PACKAGE_CHANGED" -> "تغيّرت الإضافة أثناء فحص التحديث؛ لم يُفعّل هذا التحديث"
                "ANIYOMI_REPOSITORY_CHANGED" -> "تغيّر المستودع أثناء فحص التحديث؛ لم يُفعّل هذا التحديث"
                else -> "تعذّر قراءة أو حفظ سجل الإضافات؛ بقيت البيانات المحفوظة دون مسح"
            }
            return call.reject(message, localCode, t as? Exception, JSObject().put("owner", if (localCode in setOf("ANIYOMI_REPOSITORY_KEY_CHANGED", "ANIYOMI_APK_VERSION_MISMATCH", "ANIYOMI_DOWNGRADE_REJECTED")) "extension" else "vantara"))
        }
        val verdict = com.vantara.plugins.ExtensionFailure.classify(t)
        val data = JSObject().put("owner", verdict.owner.name.lowercase())
        if (verdict.code == "VERIFICATION_REQUIRED")
            data.put("needsHuman", true).put("verificationHost", engine.waitsForUser(call.getString("sourceId") ?: call.getObject("anime")?.optString("sourceId").orEmpty(), t))
        call.reject(verdict.message, verdict.code, t as? Exception, data)
    }

    @PluginMethod
    fun repos(call: PluginCall) {
        scope.launch {
            try {
                val st = userStore.state
                call.resolve(
                    JSObject()
                        .put("repos", JSArray(st.repos.map { repoJson(it) }))
                        .put("installed", JSArray(st.extensions.map {
                            JSObject().put("pkg", it.pkg).put("name", it.name).put("version", it.version).put("content", it.content).put("repo", it.repoUrl).put("enabled", it.enabled)
                                .put("homepage", it.baseUrl).put("lang", it.sourceLang)
                                .put("sourceIds", JSArray(it.entries().map { entry -> entry.id }))
                                .withIcon(NativeExtensionIcons.iconUrl(context, "anime-extensions", it.pkg, it.sha256)
                                    ?: com.vantara.plugins.RepoIndex.iconUrl(it.iconUrl, it.repoUrl)
                                    ?: com.vantara.plugins.RepoIndex.legacyIconUrl(it.repoUrl, it.pkg)
                                    ?: st.repos.firstOrNull { repo -> repo.url == it.repoUrl }?.iconUrl)
                        })),
                )
            } catch (t: Throwable) { failure(call, t) }
        }
    }

    @PluginMethod
    fun addRepo(call: PluginCall) {
        scope.launch {
            try {
                val base = com.vantara.plugins.RepoIndex.base(call.getString("url") ?: error("رابط المستودع مطلوب"))
                val (meta, list) = repoClient.read(base)
                require(list.any { it.anime }) { "هذا مستودع مانجا؛ أضفه من قسم المانجا" }
                val repo = com.vantara.plugins.UserRepo(base, meta.name, meta.fingerprint, meta.iconUrl)
                userStore.registerRepository(repo)
                call.resolve(JSObject().put("repo", repoJson(repo)).put("count", list.count { it.anime }))
            } catch (t: Throwable) { failure(call, t) }
        }
    }

    @PluginMethod
    fun removeRepo(call: PluginCall) {
        scope.launch {
            try {
                val base = com.vantara.plugins.RepoIndex.base(call.getString("url") ?: error("رابط المستودع مطلوب"))
                // Removing a repository is not the same action as uninstalling its
                // already-pinned extensions. Keep the code and account/library links.
                // Repository metadata does not change installed sources. Republishing a snapshot
                // outside the store monitor could race a newer install/uninstall publication.
                userStore.update { st -> st.copy(repos = st.repos.filter { it.url != base }) }
                call.resolve()
            } catch (t: Throwable) { failure(call, t) }
        }
    }

    /** إضافات المستودع مع حالتها: مثبتة، تحديث، مشحونة مع التطبيق، أو ليست أنمي. */
    @PluginMethod
    fun repoIndex(call: PluginCall) {
        scope.launch {
            try {
                val base = com.vantara.plugins.RepoIndex.base(call.getString("url") ?: error("رابط المستودع مطلوب"))
                val state = userStore.state
                val repo = state.repos.firstOrNull { it.url == base }
                // New repository preview reads metadata only; saved repositories still enforce the pinned signing key.
                val entries = if (repo != null) repoClient.readTrusted(repo) else {
                    require(call.getBoolean("preview") == true) { "أضف المستودع أولًا" }
                    repoClient.read(base).second
                }
                val installed = state.extensions.associateBy { it.pkg }
                val loaded = engine.sources().mapNotNull { it.extension }.associateBy { it.pkg }
                val list = JSArray()
                for (ext in entries) {
                    val mine = installed[ext.pkg]
                    list.put(
                        JSObject()
                            .put("pkg", ext.pkg).put("name", ext.name.removePrefix("Aniyomi: ")).put("version", ext.version).put("lang", ext.lang)
                            .put("nsfw", ext.nsfw).put("anime", ext.anime)
                            .put("arabic", ext.sources.any { it.lang.equals("ar", ignoreCase = true) })
                            .put("builtin", engine.shipsPackage(ext.pkg))
                            .put("installed", mine?.version).put("content", mine?.content)
                            .put("update", mine != null && if(mine.versionCode>0 && ext.versionCode>0) ext.versionCode>mine.versionCode else mine.version != ext.version)
                            .put("sources", JSArray(ext.sources.map { it.name }))
                            .withIcon(mine?.let { NativeExtensionIcons.iconUrl(context, "anime-extensions", it.pkg, it.sha256) }
                                ?: loaded[ext.pkg]?.let {
                                    NativeExtensionIcons.iconUrl(context, "anime-extensions", it.pkg, it.sha256)
                                }
                                ?: ext.iconUrl ?: repo?.iconUrl),
                    )
                }
                call.resolve(JSObject().put("extensions", list))
            } catch (t: Throwable) { failure(call, t) }
        }
    }

    /**
     * تنزيل ← توقيع المستودع ← تحميل تجريبي بنفس محمّل المحرك ← تثبيت البصمة في البيان.
     * `content`: anime أو cinema (القسم الذي تظهر فيه).
     */
    @PluginMethod
    fun installExtension(call: PluginCall) {
        scope.launch {
            try {
                val base = com.vantara.plugins.RepoIndex.base(call.getString("repo") ?: error("المستودع مطلوب"))
                val pkg = call.getString("pkg") ?: error("الإضافة مطلوبة")
                val content = call.getString("content")?.takeIf { it == "anime" || it == "cinema" } ?: "anime"
                val token = userStore.beginInstall(pkg, base)
                val repo = token.repository
                require(!engine.shipsPackage(pkg)) { "هذه الإضافة مدمجة في التطبيق أصلًا" }
                val ext = repoClient.readTrusted(repo).firstOrNull { it.pkg == pkg } ?: error("الإضافة لم تعد في المستودع")
                require(ext.anime) { "هذه إضافة مانجا؛ ثبّتها من قسم المانجا" }
                require(!com.vantara.plugins.NativeSourcePolicy.isBlockedExtension(ext.pkg, ext.name, ext.sources, adultOnly = ext.adultOnly)) {
                    "هذه الإضافة محجوبة بسياسة المحتوى"
                }
                token.previous?.let { old -> com.vantara.anime.loader.AnimeVersionPolicy.update(
                    old.version,old.versionCode,ext.version,ext.versionCode) }
                val bytes = repoClient.downloadSigned(ext.apkUrl, repo.fingerprint)
                // The signed APK/factory, not a possibly incomplete index, defines
                // the complete set of available sources and their actual identities.
                val inspector = com.vantara.anime.loader.AnimeExtensionLoader(context, http)
                val actual = inspector.inspect(
                    com.vantara.anime.registry.ExtensionRef(pkg, ext.apkUrl,
                        com.vantara.plugins.sha256Hex(bytes), version = ext.version), bytes, expectedVersionCode = ext.versionCode)
                val declared = ext.sources.associateBy { it.id }
                require(ext.sources.all { item -> actual.any { it.id.toString() == item.id } }) {
                    "SOURCE_MISSING_IN_APK: المستودع يعلن مصادر غير موجودة داخل APK"
                }
                val publisherSources = actual.map { found ->
                    val meta = declared[found.id.toString()]
                    com.vantara.plugins.RepoIndex.Source(
                        id = found.id.toString(), name = found.name, lang = found.lang,
                        baseUrl = (found as? eu.kanade.tachiyomi.animesource.online.AnimeHttpSource)
                            ?.baseUrl?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
                            ?: meta?.baseUrl.orEmpty(),
                    )
                }
                require(publisherSources.isNotEmpty()) { "الحزمة لا تحمل مصادر أنمي" }
                val runtimeUrls = publisherSources.mapNotNull { it.baseUrl.takeIf(String::isNotBlank) }
                require(!com.vantara.plugins.NativeSourcePolicy.isBlockedExtension(ext.pkg, ext.name, publisherSources, runtimeUrls, adultOnly = ext.adultOnly)) {
                    "هذه الإضافة محجوبة بسياسة المحتوى"
                }
                require(publisherSources.distinctBy { it.id }.size == publisherSources.size) {
                    "DUPLICATE_SOURCE_ID: المستودع يعلن مصادر مكررة"
                }
                val previous = token.previous
                // A legacy primary with no raw source ID must be matched unambiguously:
                // never silently reassign a library's old ID to a different website.
                val matched = previous?.let { old ->
                    com.vantara.anime.registry.SourceIdentity.match(old, publisherSources.map {
                        com.vantara.anime.registry.SourceIdentity.Published(it.id, it.name, it.lang, it.baseUrl)
                    })
                }?.let { hit -> publisherSources.first { it.id == hit.id } }
                require(previous == null || matched != null) {
                    "SOURCE_IDENTITY_UNRESOLVED: لا يمكن ترحيل المصدر الأساسي بأمان"
                }
                val primary = matched ?: publisherSources.firstOrNull { it.lang.equals("ar", ignoreCase = true) }
                    ?: publisherSources.first()
                require(previous == null || previous.primarySourceId == null ||
                    primary.id == previous.primarySourceId) {
                    "SOURCE_REMOVED: تحديث الحزمة يزيل المصدر الأساسي المحفوظ؛ لم يُحذف الإصدار العامل"
                }
                val previousAdditional = previous?.additionalSources.orEmpty().associateBy { it.sourceId }
                val additional = publisherSources.filter { it.id != primary.id }.map { source ->
                    com.vantara.anime.registry.InstalledAnimeSource(
                        sourceId = source.id,
                        id = previousAdditional[source.id]?.id ?: "user-$pkg#${source.id}",
                        name = source.name,
                        lang = source.lang,
                        baseUrl = source.baseUrl.ifBlank { "https://${pkg.substringAfterLast('.')}.invalid" },
                    )
                }
                val user = com.vantara.anime.registry.UserAnimeExtension(
                    repoUrl = base, name = ext.name.removePrefix("Aniyomi: "), pkg = pkg, apkUrl = ext.apkUrl,
                    sha256 = com.vantara.plugins.sha256Hex(bytes), version = ext.version, content = content,
                    sourceName = primary.name, baseUrl = primary.baseUrl.ifBlank { "https://${pkg.substringAfterLast('.')}.invalid" },
                    stableId = previous?.id ?: "user-$pkg", sourceLang = primary.lang,
                    primarySourceId = primary.id, additionalSources = additional, versionCode = ext.versionCode,
                    iconUrl = ext.iconUrl, enabled = previous?.enabled != false,
                )
                val entries = user.entries()
                val ids = entries.map { it.id }
                require(ids.toSet().size == ids.size && userStore.state.extensions.filter { it.pkg != pkg }
                    .flatMap { it.entries() }.none { it.id in ids }) {
                    "SOURCE_ID_COLLISION: معرّفات مصادر Aniyomi متعارضة"
                }
                // Verify the signed APK's actual factory sources, not just the repo's claims.
                // This is one DexClassLoader inspection; no partially persisted update.
                require(previous?.additionalSources.orEmpty().all { saved ->
                    publisherSources.any { it.id == saved.sourceId }
                }) { "SOURCE_REMOVED: تحديث الحزمة يزيل مصادر محفوظة؛ الإصدار القديم باقٍ" }
                // Updates are never promoted solely because the APK and its factory load.
                // Probe each actual candidate source while the old metadata and APK pointer
                // still refer to the working revision. No user library rows are changed here.
                // مهلة لكل مصدر (60 ث داخل الفحص) لا للحزمة كلها (AU1): حزمة بعدة مصادر لا تُرفض لأنها كبيرة
                kotlinx.coroutines.withTimeout(publisherSources.size.coerceAtLeast(1) * 70_000L) {
                    AniyomiUpdateGate.verify(previous?.sha256, com.vantara.plugins.sha256Hex(bytes),
                        publisherSources.map { it.id }) { sourceId ->
                        val candidateSource = actual.single { it.id.toString() == sourceId }
                        kotlinx.coroutines.withTimeout(60_000L) {
                            val adapter = com.vantara.anime.adapters.ExtensionAdapter("candidate-" + sourceId, candidateSource)
                            AniyomiUpdateGate.verifyJourney(adapter) { candidates ->
                                verifyAniyomiCandidateMedia(
                                    (candidateSource as? eu.kanade.tachiyomi.animesource.online.AnimeHttpSource)?.client ?: http,
                                    candidates,
                                )
                            }
                            true
                        }
                    }
                }
                userStore.commitInstall(token, user) { next ->
                    engine.setUserSources(next.extensions.flatMap { it.entries() })
                }
                // تنظيف اختياري بعد التفعيل: فشله لا يقلب تثبيتًا نجح
                runCatching { inspector.prune(pkg, setOfNotNull(user.sha256, previous?.sha256)) }
                call.resolve(JSObject().put("id", user.id).put("ids", JSArray(entries.map { it.id }))
                    .put("sourceCount", entries.size))
            } catch (t: Throwable) { failure(call, t) }
        }
    }

    @PluginMethod
    fun enableExtension(call: PluginCall) {
        val pkg = call.getString("pkg") ?: return call.reject("الإضافة مطلوبة")
        val enabled = call.getBoolean("enabled") ?: return call.reject("حالة التفعيل مطلوبة")
        scope.launch {
            try {
                userStore.setEnabled(pkg, enabled) { state -> engine.setUserSources(state.extensions.flatMap { it.entries() }) }
                call.resolve(JSObject().put("ok", true))
            } catch (error: Throwable) { failure(call, error) }
        }
    }

    @PluginMethod
    fun uninstallExtension(call: PluginCall) {
        val pkg = call.getString("pkg") ?: return call.reject("الإضافة مطلوبة")
        scope.launch {
            try {
                if (userStore.state.extensions.none { it.pkg == pkg }) error("ليست إضافة مثبتة من مستودع")
                userStore.uninstall(pkg, { next -> engine.setUserSources(next.extensions.flatMap { it.entries() }) }) {
                    // Explicit uninstall only; never the user's library, progress or sessions.
                    if (pkg.matches(Regex("^[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z_][A-Za-z0-9_]*)+$"))) {
                        java.io.File(context.filesDir, "anime-extensions/vault/$pkg").deleteRecursively()
                        java.io.File(context.filesDir, "anime-extensions/$pkg.apk").let {
                            if (it.exists()) { it.setWritable(true, true); it.delete() }
                        }
                    }
                }
                call.resolve()
            } catch (error: Throwable) { failure(call, error) }
        }
    }

    /** صحة كل مصدر وسيرفر: النجاح، آخر نجاح/فشل، الزمن، الدومين الحالي. */
    /** ضبط التورنت من الإعدادات: يُحفظ ليعمل من أول جلسة، ويصل المحرك إن كان يعمل. يرجع ما طُبّق بعد القص. */
    @PluginMethod
    fun tuneTorrents(call: PluginCall) {
        val next = com.vantara.addons.torrent.TorrentTune.save(context, call.data)
        runCatching { com.vantara.addons.torrent.TorrentEngine.get(context).tuned(next) }
        call.resolve(JSObject(next.json().toString()))
    }

    /** إعدادات الإضافة نفسها (ConfigurableAnimeSource): قائمة فارغة حين لا شاشة لها. */
    @PluginMethod
    fun sourcePreferences(call: PluginCall) = preferences(call) { id, source -> com.vantara.plugins.SourcePreferences.read(themed(), id, source::setupPreferenceScreen) }

    @PluginMethod
    fun setSourcePreference(call: PluginCall) = preferences(call) { id, source ->
        val ok = com.vantara.plugins.SourcePreferences.write(themed(), id, call.getString("key").orEmpty(), call.data.opt("value"), source::setupPreferenceScreen)
        require(ok) { "SOURCE_PREFERENCE_REFUSED" }
        engine.reload(call.getString("sourceId").orEmpty())
        com.vantara.plugins.SourcePreferences.read(themed(), id, source::setupPreferenceScreen)
    }

    private fun themed() = android.view.ContextThemeWrapper(activity ?: context, com.vantara.app.R.style.AppTheme)
    private fun preferences(call: PluginCall, run: (String, eu.kanade.tachiyomi.animesource.ConfigurableAnimeSource) -> org.json.JSONArray) {
        val id = call.getString("sourceId") ?: return call.reject("sourceId مطلوب")
        scope.launch {
            try {
                val list = engine.configurable(id)?.let { (key, source) -> kotlinx.coroutines.withContext(Dispatchers.Main) { run(key, source) } } ?: org.json.JSONArray()
                call.resolve(JSObject().put("items", list))
            } catch (t: Throwable) { failure(call, t) }
        }
    }

    @PluginMethod
    fun health(call: PluginCall) {
        call.resolve(JSObject().put("records", engine.health.all(), ListSerializer(com.vantara.anime.health.Record.serializer())))
    }

    @PluginMethod
    fun unblock(call: PluginCall) {
        val key = call.getString("key") ?: return call.reject("key مطلوب")
        engine.health.unblock(key)
        call.resolve()
    }

    /** «تحقّق»: يُظهر تحدّي Cloudflare لمصدر واحد بطلب الشخص، ثم يبحث فيه مرة. */
    @PluginMethod
    fun verify(call: PluginCall) = run(call) {
        val id = call.getString("sourceId") ?: error("sourceId مطلوب")
        val (ok, why) = engine.verify(id)
        JSObject().put("ok", ok).put("error", why)
    }

    /** فحص مصدر خطوة خطوة (DNS، الاتصال، Cloudflare، البصمة، الإضافة، البحث). */
    @PluginMethod
    fun diagnose(call: PluginCall) = run(call) {
        val id = call.getString("sourceId") ?: error("sourceId مطلوب")
        val steps = engine.diagnose(id, call.getString("query") ?: "naruto")
        JSObject().put("steps", steps, ListSerializer(AnimeEngine.Step.serializer()))
    }

    private val searches = StreamSearches()

    /**
     * بحث متدفق: يرجع فورًا، وكل مصدر يصل بحدث `searchHit` لحظة يرد
     * ({searchId, sourceId, ms, items, error, skipped})، والنهاية بـ`searchDone`.
     * أسرع مصدر يظهر بلا انتظار أبطئهم.
     */
    @PluginMethod
    fun searchStream(call: PluginCall) {
        val id = call.getString("searchId") ?: "q-${System.nanoTime()}"
        val query = call.getString("query").orEmpty()
        val content = call.getString("content") ?: "anime"
        val timeout = (call.getInt("timeoutMs") ?: AnimeEngine.STREAM_SEARCH_TIMEOUT_MS.toInt()).toLong()
        val loadTimeout = (call.getInt("loadTimeoutMs") ?: AnimeEngine.STREAM_LOAD_TIMEOUT_MS.toInt()).toLong()
        val maxPages = call.getInt("maxPages") ?: com.vantara.anime.SearchPages.GENERAL_SEARCH_PAGES
        val exclude = call.getArray("exclude")?.let { arr -> (0 until arr.length()).mapNotNull { arr.optString(it).takeIf(String::isNotBlank) }.toSet() } ?: emptySet()
        val job = scope.launch(start = kotlinx.coroutines.CoroutineStart.LAZY) {
            var failure: Throwable? = null
            val me = coroutineContext[Job]
            try {
                engine.searchEach(query, content, timeoutMs = timeout, loadTimeoutMs = loadTimeout, maxPages = maxPages, exclude = exclude) { hit ->
                    if (searches.owns(id, me)) notifyListeners(
                        "searchHit",
                        JSObject().put("searchId", id).put("sourceId", hit.sourceId).put("ms", hit.ms)
                            .put("error", hit.error).put("skipped", hit.skipped).put("needsHuman", hit.needsHuman)
                            .put("page", hit.page).put("hasNext", hit.hasNext).put("stop", hit.stop)
                            .apply { if (com.vantara.app.BuildConfig.DEBUG) put("diagnostic", hit.diagnostic) }
                            .put("items", hit.items, ListSerializer(SourceAnime.serializer())),
                    )
                }
            } catch (t: Throwable) {
                if (t is kotlinx.coroutines.CancellationException) throw t
                failure = t
            } finally {
                if (searches.finish(id, me)) notifyListeners("searchDone", JSObject().put("searchId", id).apply {
                    failure?.let { error ->
                        put("error", error.javaClass.simpleName)
                        if (com.vantara.app.BuildConfig.DEBUG) put("diagnostic", com.vantara.anime.DiscoveryFailure.describe(error))
                    }
                })
            }
        }
        searches.begin(id, job)
        job.start()
        call.resolve(JSObject().put("searchId", id))
    }

    @PluginMethod
    fun cancelSearch(call: PluginCall) {
        searches.cancel(call.getString("searchId") ?: "")
        call.resolve()
    }

    /** بحث موحّد في كل المصادر، والنتيجة أعمال مدموجة كل منها بنسخه. */
    @PluginMethod
    fun search(call: PluginCall) = run(call) {
        val works = engine.search(call.getString("query").orEmpty(), call.getString("content") ?: "anime")
        JSObject().put("works", works, ListSerializer(AnimeEngine.Work.serializer()))
    }

    @PluginMethod
    fun page(call: PluginCall) = run(call) {
        val id = call.getString("sourceId") ?: error("sourceId مطلوب")
        val page = engine.page(id, call.getString("listing") ?: "popular", call.getInt("page") ?: 1, call.getString("query").orEmpty())
            ?: error(engine.loadError(id) ?: "المصدر غير متاح")
        JSObject().put("page", page, com.vantara.anime.adapters.SourcePage.serializer())
    }

    /** أقسام المصدر بترتيبه (لا طلب شبكة): صفحة المصدر تبني ألسنتها منها. */
    @PluginMethod
    fun sections(call: PluginCall) = run(call) {
        val id = call.getString("sourceId") ?: error("sourceId مطلوب")
        val list = engine.sections(id) ?: error(engine.loadError(id) ?: "المصدر غير متاح")
        JSObject().put("sections", list, ListSerializer(com.vantara.anime.adapters.SourceSection.serializer()))
    }

    @PluginMethod
    fun details(call: PluginCall) = run(call) {
        val anime = animeFrom(call.getObject("anime"))
        val a = engine.adapter(anime.sourceId) ?: error(engine.loadError(anime.sourceId) ?: "المصدر غير متاح")
        JSObject().put("anime", a.details(anime), SourceAnime.serializer())
    }

    @PluginMethod
    fun episodes(call: PluginCall) = run(call) {
        val anime = animeFrom(call.getObject("anime"))
        val list = engine.resolver.episodes(com.vantara.anime.episodes.EpisodeResolver.Copy(anime.sourceId, anime))
        JSObject().put("episodes", list, ListSerializer(com.vantara.anime.adapters.SourceEpisode.serializer()))
    }

    /**
     * يفتح جلسة تشغيل لحلقة: كل النسخ ← كل السيرفرات ← قائمة مرتّبة.
     * المشغّل يبلّغ بعدها بـ[played]/[failed] فيأخذ المرشّح التالي.
     */
    @PluginMethod
    fun streams(call: PluginCall) = run(call) {
        val copiesJson = call.getArray("copies") ?: error("copies مطلوب")
        val copies = (0 until copiesJson.length()).map { animeFrom(copiesJson.getJSONObject(it)) }
        val number = (call.getDouble("episode") ?: error("episode مطلوب")).toFloat()
        val prefs = Preferences(
            quality = call.getInt("quality") ?: 1080,
            variant = runCatching { Variant.valueOf(call.getString("variant") ?: "SUB") }.getOrDefault(Variant.SUB),
        )
        val session = call.getString("session") ?: "s-${System.nanoTime()}"
        val list = engine.openSession(session, copies, number, prefs)
        JSObject().put("session", session).put("candidates", list, ListSerializer(com.vantara.anime.stream.Candidate.serializer()))
    }

    @PluginMethod
    fun played(call: PluginCall) {
        val s = engine.session(call.getString("session") ?: "") ?: return call.resolve()
        val id = call.getString("candidate") ?: return call.resolve()
        val startup = (call.getInt("startupMs") ?: 0).toLong()
        engine.sessionCandidate(s, id)?.let { s.started(it, startup) }
        call.resolve()
    }

    @PluginMethod
    fun failed(call: PluginCall) {
        val s = engine.session(call.getString("session") ?: "") ?: return call.resolve(JSObject().put("next", null))
        val c = engine.sessionCandidate(s, call.getString("candidate") ?: "")
        val next = c?.let { s.failed(it, call.getString("error") ?: "playback error") }
        call.resolve(JSObject().apply {
            if (next != null) put("next", next, com.vantara.anime.stream.Candidate.serializer()) else put("next", null)
        })
    }

    /** إطلاق التورنت وحفظ الصحة على القرص خارج خيط Capacitor المشترك: لا يؤخر `pick`/`play` خلفه. */
    @PluginMethod
    fun closeSession(call: PluginCall) = offBridge(call) {
        engine.closeSession(call.getString("session") ?: "")
        call.resolve()
    }

    /** حلب الكتالوج كاملًا في الخلفية؛ التقدّم يصل بحدث `catalog`. */
    @PluginMethod
    fun crawl(call: PluginCall) {
        val id = call.getString("sourceId") ?: return call.reject("sourceId مطلوب")
        if (crawls[id]?.isActive == true) return call.resolve(JSObject().put("running", true))
        crawls[id] = scope.launch {
            runCatching {
                engine.crawl(id) { cursor ->
                    notifyListeners("catalog", JSObject().put("cursor", cursor, com.vantara.anime.catalog.CatalogCursor.serializer()))
                }
            }.onFailure { notifyListeners("catalog", JSObject().put("sourceId", id).put("error", it.message)) }
        }
        call.resolve(JSObject().put("running", true))
    }

    @PluginMethod
    fun stopCrawl(call: PluginCall) {
        crawls.remove(call.getString("sourceId") ?: "")?.cancel()
        call.resolve()
    }

    @PluginMethod
    fun catalog(call: PluginCall) = run(call) {
        val id = call.getString("sourceId") ?: error("sourceId مطلوب")
        JSObject().put("items", engine.catalogItems(id), ListSerializer(SourceAnime.serializer()))
    }
}

/** Startup failure is isolated from plugin registration; the strict store remains untouched. */
internal fun initializeAnimeUserSources(
    result: Result<com.vantara.anime.registry.UserAnimeStore>,
    publish: (com.vantara.anime.registry.UserAnimeState) -> Unit,
): Throwable? = result.fold(
    onSuccess = { store -> runCatching { publish(store.state) }.exceptionOrNull() },
    onFailure = { it },
)
