package com.vantara.anime.player

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.os.SystemClock
import com.vantara.usage.ForegroundTime
import com.vantara.usage.UsageOwner
import com.vantara.usage.UsageStore
import com.vantara.usage.WatchedRanges
import com.vantara.usage.WatchedRange
import kotlinx.serialization.encodeToString
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import com.vantara.addons.*
import androidx.media3.exoplayer.hls.HlsManifest
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.vantara.anime.AnimeEngine
import com.vantara.app.BuildConfig
import com.vantara.anime.adapters.SourceAnime
import com.vantara.anime.stream.Candidate
import com.vantara.anime.stream.PlaybackSession
import com.vantara.anime.stream.Preferences
import com.vantara.anime.stream.PreparedEpisode
import com.vantara.anime.stream.Route
import com.vantara.anime.stream.RouteState
import com.vantara.anime.stream.Variant
import eu.kanade.tachiyomi.network.NetworkHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import org.json.JSONArray
import org.json.JSONObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get
import java.util.concurrent.TimeUnit
import java.io.File
import kotlin.math.abs
import kotlin.math.floor

/**
 * مشغّل VANTARA — Media3 أصلي بواجهة خاصة.
 *
 * لا يعرف مصدرًا ولا سيرفرًا: يأخذ حلقة تتجهّز ([PreparedEpisode]) ويشغّل
 * أفضل ما جهز. عند أي عطل (خطأ، لم يبدأ خلال [STARTUP_TIMEOUT_MS]، علق
 * التحميل) يبلّغ الجلسة ويكمل بالتالي **من نفس الثانية** وفي ملء الشاشة،
 * ولا يرى المستخدم إلا «تم التبديل إلى سيرفر آخر». وإن فرغت القائمة والتجهيز
 * ما زال يعمل ينتظر أول سيرفر يجهز بدل أن يستسلم.
 *
 * الترويسات (Referer/User-Agent) من المرشّح نفسه، والكوكيز (cf_clearance)
 * من عميل OkHttp المشترك، فما يعمل في المحرك يعمل في المشغّل وفي قصّ المقاطع.
 */
@OptIn(UnstableApi::class)
class PlayerActivity : Activity() {
    override fun attachBaseContext(base: android.content.Context) = super.attachBaseContext(com.vantara.visitor.VisitorMode.wrap(base))


    @Serializable
    data class Launch(
        val session: String,
        val title: String,
        val animeId: String = "",
        /** القسم الذي يُحتسب له الوقت ومرجع العمل: `anime` (الافتراضي) أو `cinema`. */
        val section: String = "anime",
        /** لون القسم الذي اختاره المستخدم (#RRGGBB)، أو null = لون القسم المصمّم. */
        val accent: String? = null,
        /** «glass» حين فعّل المستخدم التأثير الزجاجي في المظهر، وإلا المظهر الحالي كما هو. */
        val material: String? = null,
        val usageUserId: String? = null,
        val malId: Int? = null,
        val episode: Float = 1f,
        /** آخر حلقة متاحة (لقائمة الحلقات و«التالية»). */
        val total: Int = 0,
        /** Known metadata format, independent of section or episode count. */
        val format: String? = null,
        val positionMs: Long = 0,
        /** السيرفر الذي اختاره المستخدم من الورقة؛ وإلا الأفضل. */
        val candidate: String? = null,
        /** رمز السيرفر المفضّل لهذا الأنمي: ترجيح لا قفل. */
        val preferCode: String? = null,
        val poster: String? = null,
        /** شاشة التحميل كما في Stremio: خلفية العمل العريضة وشعاره (metahub/ani.zip). */
        val backdrop: String? = null,
        val logo: String? = null,
        /** أصدقاء المستخدم (JSON: [{userId, displayName}]) لـ«أرسل لصديق». */
        val friends: String? = null,
        /** نسخ الأنمي من المصادر (JSON) لتبديل الحلقة من داخل المشغّل. */
        val copies: String? = null,
        val quality: Int = 1080,
        val variant: String = "SUB",
        /** مواضع الحلقات غير المكتملة (JSON: {"12": 61000}). */
        val resume: String? = null,
        val subtitleIdentity: String? = null,
        val addonSubtitleProviders: String? = null,
        val presenceEndpoint: String? = null,
        val presenceAuthorization: String? = null,
        val presenceUserId: String? = null,
        val presenceDeviceId: String? = null,
        val presenceDeviceCredential: String? = null,
        /** «شاهد اللقطة»: يشغّل المدى وحده ثم يعرض إعادة/أكمل/من البداية. -1 = حلقة كاملة. */
        val clipStartMs: Long = -1,
        val clipEndMs: Long = -1,
        /** «اللحظة» العاملة في بطاقتها كبرت إلى هنا: معرّفها، ومشغّلها نفسه يُتسلَّم ([MomentPlayer.take]). */
        val fromMoment: String? = null,
        /** VANTARA Together (JSON: TogetherLaunch): المشغّل داخل غرفة مع الأصدقاء. */
        val together: String? = null,
        /** ما ضبطه الشخص في الإعدادات ولهذا العمل (JSON: [PlayerTune]). */
        val tune: String? = null,
        /** تقرير الذهب: ضغطة السيرفر الحقيقية ورجوع pick ونداء play من الواجهة (elapsedRealtime؛ 0 = لم تُقس). */
        val tappedAt: Long = 0L,
        val pickedAt: Long = 0L,
        val uiOpenAt: Long = 0L,
    ) {
        /** مرجع العمل في المرآة: `anime:<AniList>` أو `cinema:<IMDb>`. */
        fun ref() = "$section:$animeId"
    }

    private lateinit var launch: Launch
    private var together: com.vantara.anime.player.together.TogetherPlayer? = null
    /** هذا المشغّل سلّم الغرفة لمشغّل موسم آخر يُفتح فوقه، ويُغلق حين يظهر. */
    @Volatile private var handingOff = false
    private var previewArt: android.graphics.Bitmap? = null
    private lateinit var topBar: LinearLayout
    private lateinit var player: ExoPlayer
    private lateinit var languages: PlayerLanguages
    private lateinit var video: PlayerView
    private lateinit var root: FrameLayout
    private lateinit var controls: FrameLayout
    private lateinit var sheet: VSheet
    private lateinit var titleView: TextView
    private lateinit var episodeView: TextView
    private lateinit var timeNow: TextView
    private lateinit var timeTotal: TextView
    private lateinit var bar: TimeBar
    private lateinit var seekPreview: SeekPreview
    private lateinit var playButton: ImageView
    private val playMorph = PlayPauseMorph(Color.WHITE)
    private lateinit var fitButton: ImageView
    private lateinit var nextButton: View
    private lateinit var centerRow: View
    private lateinit var bottomCol: View
    private lateinit var qualityLabel: TextView
    private lateinit var spinner: ProgressBar
    private lateinit var stage: LoadingStage
    private val stageImages by lazy { com.vantara.anime.player.together.TogetherImages(this, presenceClient) }
    private var firstFrameShown = false
    private var stageShownAt = 0L
    private lateinit var pill: TextView
    private lateinit var level: LinearLayout
    private lateinit var levelText: TextView
    private lateinit var levelIcon: ImageView
    private lateinit var seekLeft: TextView
    private lateinit var seekRight: TextView
    private lateinit var unlockButton: View
    private lateinit var skipButton: SkipPill
    private var errorCard: View? = null
    private var countdownCard: View? = null
    private var clip: MomentStudio? = null
    private var momentHandoff: MomentPlayer.Handoff? = null
    /** آخر إطار من البطاقة فوق الفيديو حتى يرسم سطح المشغّل أول إطار له. */
    private var momentCover: ImageView? = null
    private var leavingToCard = false

    // ───── الترجمة: نعرضها بأنفسنا (تأخير/تقديم، حجم، موضع) ─────
    private lateinit var subsView: SubtitleView
    /** ترجمة ملف (إضافة): كل الأسطر عندنا فالإزاحة بالاتجاهين. null = ترجمة الفيديو عبر Media3. */
    private var ownCues: List<TimedCue>? = null
    private var subtitleDelayMs = 0L
    private var shownSub = ""
    private var subtitleTab = 0
    private val embeddedCues = Any()
    private val subsTick = object : Runnable {
        override fun run() {
            val cues = ownCues ?: return
            showSub(SubtitleText.at(cues, SubtitleText.fileTime(position(), subtitleDelayMs)))
            main.postDelayed(this, 80)
        }
    }

    // ───── الشبكة ─────
    @OptIn(UnstableApi::class) private val net = NetStats()
    /** نسخة الاختبار فقط: ما طلبه المشغّل فعلًا ومتى (طلبات القراءة، القفزات، خط البدء). */
    @OptIn(UnstableApi::class) private val diag = PlaybackDiagnostics()
    private var videoDecoder: String? = null
    private var netChip: TextView? = null
    private val netTick = object : Runnable {
        override fun run() {
            if (openSheet == SheetKind.NETWORK) sheet.refresh()
            netChip?.let { chip -> if (chip.visibility == View.VISIBLE) chip.text = netSummary() }
            if (openSheet == SheetKind.NETWORK || netChip?.visibility == View.VISIBLE) main.postDelayed(this, 1000)
        }
    }

    // ───── «شاهد اللقطة» ─────
    private var clipWatch: LongRange? = null
    private var clipEndCard: View? = null
    private var clipLast = -1L
    private val clipTick = object : Runnable {
        override fun run() {
            val range = clipWatch ?: return
            val now = position()
            if (clipEndCard == null && player.isPlaying && clipLast in range.first until range.last && now >= range.last) {
                player.pause(); showClipEnd()
            }
            clipLast = now
            main.postDelayed(this, 200)
        }
    }

    private val engine by lazy { AnimeEngine.get(this) }
    private val network: NetworkHelper by lazy { Injekt.get<NetworkHelper>() }
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val presenceClient = OkHttpClient.Builder().callTimeout(8, TimeUnit.SECONDS).build()
    private var presenceJob: Job? = null
    @Volatile private var presenceAuthorization: String? = null
    private var presenceActive = false
    private val presenceTick = object : Runnable {
        override fun run() {
            sendPresence()
            if (presenceActive) main.postDelayed(this, 25_000)
        }
    }

    private fun sendPresence() {
        val endpoint = launch.presenceEndpoint?.trimEnd('/')?.takeIf { it.startsWith("https://") } ?: return
        val authorization = presenceAuthorization?.takeIf { it.startsWith("Bearer ") } ?: return
        if (presenceJob?.isActive == true) return
        val watching = ::player.isInitialized && current != null && player.playbackState != Player.STATE_ENDED
        val body = JSONObject().put("status", if (watching) "READING" else "ONLINE")
            .put("screen", "ANIME")
        if (watching) body.put("seriesId", launch.ref())
            .put("seriesTitle", launch.title)
            .put("chapterLabel", episodeLabel())
            .put("chapterNumber", episode.toDouble())
        presenceJob = scope.launch {
            withContext(Dispatchers.IO) {
                runCatching {
                    val request = presenceRequest(endpoint, authorization, body)
                    val expired = presenceClient.newCall(request).execute().use { it.code == 401 }
                    if (expired) refreshPresenceToken(endpoint)?.let { fresh ->
                        presenceAuthorization = "Bearer $fresh"
                        presenceClient.newCall(request.newBuilder().header("Authorization", "Bearer $fresh").build())
                            .execute().use { /* best effort retry */ }
                    }
                }
            }
        }
    }

    private fun refreshPresenceToken(endpoint: String): String? {
        val user = launch.presenceUserId ?: return null
        val device = launch.presenceDeviceId ?: return null
        val credential = launch.presenceDeviceCredential ?: return null
        val request = sessionRefreshRequest(endpoint, user, device, credential)
        return presenceClient.newCall(request).execute().use { response ->
            if (response.isSuccessful) response.body?.let { readBoundedUtf8(it, MAX_META_BYTES) }?.let { JSONObject(it).optString("token").takeIf(String::isNotBlank) }
            else null
        }
    }

    private var sessionId = ""
    private var episode = 1f
    private var session: PlaybackSession? = null
    private var prep: PreparedEpisode? = null
    private var unlisten: (() -> Unit)? = null
    private var current: Candidate? = null
    private val addonSubtitles = SubtitleSession()
    private val addonClient by lazy { nativeAddonClient(this) }
    private var subtitleJobs: Job? = null
    private val subtitleFiles = mutableListOf<File>()
    private var selectedAddonSubtitle: String? = null
    /** اختار المستخدم ترجمة (أو أطفأها) بنفسه: لا اختيار تلقائي بعدها في هذا المشغل. */
    private var subtitleUserChoice = false
    private val textTrackHold = TextTrackHold()
    private val subtitlePick = SubtitlePick()
    private val autoSubtitleTried = mutableSetOf<String>()
    private var autoSubtitleBusy = false
    private var loadingAddonSubtitleId: String? = null
    private var subtitleLoadJob: Job? = null

    private fun clearAddonSubtitles(): Int {
        subtitleJobs?.cancel()
        subtitleLoadJob?.cancel()
        subtitleLoadJob = null
        loadingAddonSubtitleId = null
        addonClient.cancelPrefix("subtitle-")
        subtitleFiles.forEach { it.delete() }; subtitleFiles.clear()
        selectedAddonSubtitle = null
        autoSubtitleTried.clear(); autoSubtitleBusy = false
        stopOwnSubtitles()
        return addonSubtitles.begin()
    }

    private fun discoverAddonSubtitles(c: Candidate, generation: Int) {
        val providers = SubtitleProviders.providers(launch.addonSubtitleProviders)
        if (providers.isEmpty() || SubtitleProviders.videoId(launch.subtitleIdentity, episode) == null) return
        subtitleJobs = scope.launch {
            // لا ينتظر الفيديو أو بقية المزوّدين؛ كل نتيجة تصل إلى الورقة وحدها.
            val gate = kotlinx.coroutines.sync.Semaphore(6)
            for (provider in providers) launch {
                gate.acquire()
                try {
                val tracks = withContext(Dispatchers.IO) {
                    runCatching { SubtitleProviders.discover(addonClient, provider, launch.subtitleIdentity, episode, "subtitle-$generation-${provider.key}", c) }.getOrDefault(emptyList())
                }
                if (current?.id == c.id && addonSubtitles.accept(generation, tracks)) {
                    if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
                    autoSubtitle()
                }
                } finally { gate.release() }
            }
        }
    }

    /**
     * الترجمة بلغات الشخص وترتيبها: من الفيديو نفسه، ثم من الإضافات. ما لم يختر بنفسه في هذه الجلسة، فأول لغة في قائمته
     * تجهز تظهر، وتحل محلها لغة أعلى متى وصلت. ملف الإضافة الفاشل يُتجاوز بصمت (حتى 3 محاولات).
     */
    private fun autoSubtitle() {
        if (subtitleUserChoice || autoSubtitleBusy || ownSidecar != null) return
        if (player.playbackState == Player.STATE_IDLE || player.currentTracks.isEmpty) return
        val wanted = languages.wanted()
        languages.allowText(wanted.isNotEmpty())
        if (wanted.isEmpty()) return
        val text = languages.text()
        fun rankOf(t: AddonSubtitle) = languages.rank(wanted, TrackChoice.Track(t.lang))
        // ما يظهر الآن ورتبته في قائمته: لا يُبدَّل إلا بأعلى منه
        val now = if (ownCues != null) addonSubtitles.tracks.firstOrNull { it.id == selectedAddonSubtitle }?.let(::rankOf) ?: 0
            else text.firstOrNull { it.selected }?.let { languages.rank(wanted, it.track) } ?: Int.MAX_VALUE
        for (rank in wanted.indices) {
            if (rank >= now) return
            text.firstOrNull { languages.rank(wanted, it.track) == rank }?.let { return languages.select(it, C.TRACK_TYPE_TEXT) }
            val next = addonSubtitles.tracks.firstOrNull { rankOf(it) == rank && it.url !in autoSubtitleTried } ?: continue
            if (autoSubtitleTried.size >= 3) return
            autoSubtitleTried += next.url
            return selectAddonSubtitle(next, auto = true)
        }
        // لا شيء بلغاته، وفي الفيديو ترجمة لا تقول لغتها وجعلها صانعه الأولى
        if (now == Int.MAX_VALUE && text.none { it.selected }) text.firstOrNull { it.track.isDefault && TrackChoice.known(it.track.lang) == null }?.let { languages.select(it, C.TRACK_TYPE_TEXT) }
    }

    private fun selectAddonSubtitle(track: AddonSubtitle, auto: Boolean = false) {
        val c = current ?: return
        if (!auto) subtitleUserChoice = true
        subtitlePick.changed()
        val generation = addonSubtitles.generation
        val selection = addonSubtitles.select()
        // إلغاء أي تحميل ترجمة سابق فورًا لمنع تراكم الطلبات عند الضغط المتكرر
        subtitleLoadJob?.cancel()
        addonClient.cancelPrefix("subtitle-$generation-file-")
        loadingAddonSubtitleId = track.id
        if (auto) autoSubtitleBusy = true
        if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
        subtitleLoadJob = scope.launch {
            // الملف كله عندنا: نعرضه بأنفسنا، فلا يُعاد تحضير الفيديو (كان يعيد تحميله، والتورنت يعيد الاتصال)
            val result = try {
                withContext(Dispatchers.IO) {
                    runCatching {
                        val raw = addonClient.request(
                            track.url,
                            "subtitle-$generation-file-$selection",
                            fallbackCharset = if (track.lang == "ar") "windows-1256" else null,
                        )
                        SubtitleText.parse(raw)
                    }
                }
            } finally {
                if (auto) autoSubtitleBusy = false
                if (loadingAddonSubtitleId == track.id) loadingAddonSubtitleId = null
            }
            if (!addonSubtitles.current(generation, selection) || current?.id != c.id) {
                if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
                return@launch
            }
            val cues = result.getOrNull()
            if (cues.isNullOrEmpty()) {
                if (auto) {
                    autoSubtitle()
                } else {
                    val err = result.exceptionOrNull()?.message?.take(60)
                    val why = if (!err.isNullOrBlank()) " ($err)" else " (ملف فارغ أو غير مدعوم)"
                    message("تعذّر تحميل الترجمة$why؛ الفيديو مستمر")
                    if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
                }
                return@launch
            }
            if (auto && subtitleUserChoice) return@launch
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
            textTrackHold.hold()
            main.removeCallbacksAndMessages(embeddedCues)
            selectedAddonSubtitle = track.id
            ownSidecar = null
            ownCues = cues
            main.removeCallbacks(subsTick); main.post(subsTick)
            if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
        }
    }

    /** الملف الجانبي المرفق بالمصدر الذي نعرضه بأنفسنا الآن (بعد طلب «أبكر»)، أو null. */
    private var ownSidecar: com.vantara.anime.stream.TrackRef? = null
    private var sidecarLoading = false
    private val sidecarClient by lazy { network.client.newBuilder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build() }

    /** مسار Media3 المختار إن كان ملفًا جانبيًا مرفقًا بالمصدر (له رابط)، لا ترجمة مدمجة في الفيديو. */
    private fun selectedSidecar(): com.vantara.anime.stream.TrackRef? {
        val c = current ?: return null
        if (ownCues != null || player.trackSelectionParameters.disabledTrackTypes.contains(C.TRACK_TYPE_TEXT)) return null
        for (g in player.currentTracks.groups) if (g.type == C.TRACK_TYPE_TEXT) for (i in 0 until g.length) {
            if (!g.isTrackSelected(i)) continue
            val f = g.getTrackFormat(i)
            return SidecarSubtitle.of(c.subtitles, c.sourceName, f.label, f.language)
        }
        return null
    }

    /**
     * «أبكر» على ترجمة مرفقة بالمصدر: يُحمَّل ملفها بترويسات المصدر ويُعرض بأنفسنا، فتتحرك بالاتجاهين. الفيديو لا
     * يُعاد تحضيره. فشل التحميل يُقال ويبقى المسار كما كان (بموعده).
     */
    private fun takeOverSidecar() {
        if (ownCues != null || sidecarLoading || subtitleDelayMs >= 0) return
        val c = current ?: return
        val track = selectedSidecar() ?: return
        val pick = subtitlePick.ticket()
        sidecarLoading = true
        if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
        scope.launch {
            val cues = try {
                withContext(Dispatchers.IO) {
                    runCatching {
                        // تنزيل (فيلم محمّل مع ترجمته من SubSource وغيره): الترجمة ملف في مجلد التطبيق نفسه
                        if (track.url.startsWith("file:")) {
                            val file = File(checkNotNull(android.net.Uri.parse(track.url).path)).canonicalFile
                            val own = listOfNotNull(filesDir, cacheDir, getExternalFilesDir(null)).map { it.canonicalPath }
                            check(own.any { file.path.startsWith(it + File.separator) }) { "ملف ترجمة خارج مجلد التطبيق" }
                            check(file.length() <= 4L * 1024 * 1024)
                            return@runCatching SubtitleText.parse(SidecarSubtitle.decode(file.readBytes(), null, SidecarSubtitle.isArabic(track.lang)))
                        }
                        val request = okhttp3.Request.Builder().url(track.url).get().apply { c.headers.forEach { (k, v) -> header(k, v) } }.build()
                        mediaClient(c, sidecarClient).newCall(request).execute().use { response ->
                            check(response.isSuccessful) { "HTTP ${response.code}" }
                            val body = checkNotNull(response.body)
                            check(body.contentLength() <= 4L * 1024 * 1024)
                            val bytes = body.source().let { src -> src.request(4L * 1024 * 1024 + 1); check(src.buffer.size <= 4L * 1024 * 1024); src.readByteArray() }
                            SubtitleText.parse(SidecarSubtitle.decode(bytes, body.contentType()?.charset(null), SidecarSubtitle.isArabic(track.lang)))
                        }
                    }.getOrNull()
                }
            } finally {
                sidecarLoading = false
            }
            if (current?.id != c.id || ownCues != null || !subtitlePick.current(pick)) return@launch
            if (cues.isNullOrEmpty()) {
                message("تعذّر تقديم هذه الترجمة؛ تبقى بموعدها")
                if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
                return@launch
            }
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
            textTrackHold.hold()
            main.removeCallbacksAndMessages(embeddedCues)
            ownSidecar = track
            ownCues = cues
            main.removeCallbacks(subsTick); main.post(subsTick)
            if (openSheet == SheetKind.SUBTITLES) sheet.refresh()
        }
    }

    private fun stopOwnSubtitles() {
        // كنا نعرض ملفًا مرفقًا بدل مسار Media3 (عطّلناه): يعود المسار مفعّلًا، فالحلقة التالية لا تفقد ترجمتها
        if (textTrackHold.release()) player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).build()
        ownSidecar = null
        ownCues = null
        main.removeCallbacks(subsTick)
        if (::subsView.isInitialized) showSub("")
    }

    private fun showSub(text: String) {
        if (text == shownSub || !::subsView.isInitialized) return
        shownSub = text
        subsView.text = text
        subsView.visibility = if (text.isEmpty()) View.GONE else View.VISIBLE
    }

    /** ما ضبطه الشخص في «المشغّل»: هنا وفي الإعدادات قيمة واحدة. */
    private val play get() = languages.tune.player
    private fun setPlay(id: String, value: Any, change: (PlayerTune.Play) -> PlayerTune.Play) {
        languages.tune = languages.tune.let { it.copy(player = change(it.player)) }
        PlaybackEvents.emit("tune", JSONObject().put("kind", "set").put("id", id).put("value", value))
    }
    private fun setSubs(id: String, value: Any, change: (PlayerTune.SubStyle) -> PlayerTune.SubStyle) {
        setPlay("subs.$id", value) { it.copy(subs = change(it.subs)) }
        applySubtitleStyle(); sheet.refresh()
    }
    private fun applySubtitleStyle() {
        if (::subsView.isInitialized) subsView.style(play.subs, resources.displayMetrics.let { minOf(it.widthPixels, it.heightPixels) })
    }

    private var preferCode: String? = null
    private var startedAt = 0L
    /** تسلسل البدء (elapsedRealtime): فتح → أول قطعة → أول بايت للمشغّل → READY → أول إطار. */
    private var openAt = 0L
    private var readyAt = 0L
    private var frameAt = 0L
    private var reportedStart = false
    private var expanded = false
    private var waiting: Job? = null
    private var warmedSessionId: String? = null
    private var warmedEpisode = -1
    private val skipState = SkipLoadState { SystemClock.elapsedRealtime() }
    private val skipRepository by lazy {
        // Public timing APIs do not need source cookies or browser verification.
        val client = OkHttpClient.Builder().dns(com.vantara.anime.net.AnimeDns(preferDoh = { true })).build()
        SkipRepository(client, File(cacheDir, "anime-skip-times"))
    }
    private var skipRequest: Job? = null
    private var locked = false
    private var fill = false
    private var copies: List<SourceAnime> = emptyList()
    private var resume: MutableMap<Int, Long> = mutableMapOf()
    private val settings by lazy { getSharedPreferences("vantara.player", MODE_PRIVATE) }

    private val startup = PlaybackStartup(SystemClock::elapsedRealtime)
    private var mediaAttempt = 0L
    private var activeMediaId = ""
    private var externalAudioUrls: Set<String> = emptySet()
    private var retriedWithoutAudio = false
    private val startupWatchdog = object : Runnable {
        override fun run() {
            if (current == null || reportedStart) return
            startup.active(usageForeground && player.playWhenReady)
            startup.timeout()?.let { reason ->
                val detail = "engine watchdog: ${reason.name}; READY=$readyAt frame=$frameAt"
                if (BuildConfig.DEBUG) diag.error(detail)
                val retry = ExternalAudioFallbackPolicy.decision(externalAudioUrls, retriedWithoutAudio, reportedStart,
                    isSourceError = false, isStartupTimeout = true)
                val c = current
                if (retry != null && c != null) {
                    start(c, position(), withoutExternalAudio = true)
                    if (BuildConfig.DEBUG) diag.error("engine recovery: ${retry.name}; optional audio omitted once; original: $detail")
                    return
                }
                fail(reason.name)
                return
            }
            main.postDelayed(this, 250)
        }
    }
    private val seekBudget = PlaybackSeekBudget()
    private val seekRecovery = SeekRecovery()

    /** بدأ ثم علق التحميل: ExoPlayer لا يعدّه خطأ، فالمراقبة هنا. */
    private val stallWatchdog = Runnable {
        if (usageForeground && player.playWhenReady && player.playbackState == Player.STATE_BUFFERING) fail("BUFFERING_STALL_TIMEOUT")
    }
    private fun watchStall() {
        main.removeCallbacks(stallWatchdog)
        if (reportedStart && usageForeground && player.playWhenReady && player.playbackState == Player.STATE_BUFFERING) {
            main.postDelayed(stallWatchdog, seekBudget.stalledMs(current?.url, SystemClock.elapsedRealtime()))
        }
    }
    private val hideControls = Runnable { setControls(false) }
    private val usageClock = ForegroundTime(SystemClock::elapsedRealtime)
    private var usageForeground = false
    private var usageStarted = false
    private var usageUnsaved = 0L
    private var coverageEpisode: Float? = null
    private var coverage = WatchedRanges()
    private fun coverageKey() = PlayerRules.coverageKey(launch.usageUserId.orEmpty(), launch.section, launch.animeId.toString(), episode)
    private fun loadCoverage() {
        if (coverageEpisode == episode) return
        coverageEpisode = episode
        val saved = settings.getString(coverageKey(), null)
        coverage = WatchedRanges(saved?.let { runCatching { Json.decodeFromString<List<WatchedRange>>(it) }.getOrNull() }.orEmpty())
    }
    private var lastSavedCoverageKey: String? = null
    private var lastSavedCoverageJson: String? = null
    private fun persistCoverage() {
        val user = launch.usageUserId
        if (user.isNullOrBlank()) return
        val key = coverageKey()
        val encoded = Json.encodeToString(coverage.snapshot())
        if (key == lastSavedCoverageKey && encoded == lastSavedCoverageJson) return
        lastSavedCoverageKey = key
        lastSavedCoverageJson = encoded
        val editor = settings.edit().putString(key, encoded)
        val covKeys = settings.all.keys.filter { it.startsWith("coverage:") }
        if (covKeys.size > 200) {
            for (drop in covKeys.filter { it != key }.take(covKeys.size - 199)) editor.remove(drop)
        }
        editor.apply()
    }
    private fun sampleUsage() {
        if (!::player.isInitialized || !::launch.isInitialized) return
        val active = countsAsWatching(usageForeground && !isInPictureInPictureMode, usageStarted, player.playWhenReady,
            player.playbackState in listOf(Player.STATE_READY, Player.STATE_BUFFERING))
        usageUnsaved += usageClock.sample(active)
        val user = launch.usageUserId
        if (!user.isNullOrBlank() && usageUnsaved > 0) {
            // الكتابة (fsync) على خيط السجل لا الرئيسي؛ ما فشل يبقى في طابوره لصاحبه (UsageWriter)
            UsageStore.writer(this).write(UsageOwner(user, launch.section, launch.ref(), launch.title, launch.poster), usageUnsaved, System.currentTimeMillis())
            usageUnsaved = 0
        }
        loadCoverage()
        coverage.sample(position(), player.isPlaying && usageForeground)
        persistCoverage()
    }
    private val usageTick = object : Runnable {
        override fun run() {
            sampleUsage()
            torrentWindow()
            main.postDelayed(this, 5_000)
        }
    }
    private val progressTick = object : Runnable {
        override fun run() {
            report(final = false)
            maybePrepareNext()
            main.postDelayed(this, PROGRESS_EVERY_MS)
        }
    }
    private val clockTick = object : Runnable {
        override fun run() {
            updateTime()
            maybeLoadSkips()
            if (::skipButton.isInitialized) {
                val segment = IntroSkip.active(skipState.result?.timings ?: IntroSkip.Timings(), position())
                val here = segment != null && current != null && reportedStart && clip == null
                val act = if (here) autoSkip.act(segment!!, play).let { if (it == AutoSkip.Act.SKIP && together != null) AutoSkip.Act.ASK else it } else AutoSkip.Act.NONE
                if (act == AutoSkip.Act.SKIP) { skipSegment(segment!!); message(if (segment.opening) "تخطينا المقدمة" else "تخطينا النهاية") }
                val visible = act == AutoSkip.Act.ASK && !locked && openSheet == null
                if (visible) {
                    val opening = segment!!.opening
                    skipButton.text = if (opening) "تخطَّ المقدمة" else "تخطَّ النهاية"
                    skipButton.contentDescription = if (opening) "تخطي المقدمة" else "تخطي النهاية"
                    val span = (segment.interval.endMs - segment.interval.startMs).coerceAtLeast(1)
                    skipButton.progress((position() - segment.interval.startMs).toFloat() / span)
                }
                skipButton.appear(visible)
            }
            if (sleepTimer.due()) { setPlayingQuietly(false); setControls(true); message("انتهى مؤقت النوم") }
            main.postDelayed(this, 500)
        }
    }
    private val autoSkip = AutoSkip()
    private val sleepTimer = SleepTimer(SystemClock::elapsedRealtime)
    private fun skipSegment(seg: IntroSkip.Segment) {
        loadCoverage()
        coverage.creditOfficialSkip(seg.interval.startMs, seg.interval.endMs)
        persistCoverage()
        player.seekTo(seg.interval.endMs)
    }

    /** المؤقتات الدورية بدأت (المشغّل جاهز): تقف في الخلفية وتعود معه، فلا توقظ الجهاز نصف ثانية بنصف ثانية بلا شاشة. */
    private var ticking = false
    private fun stopTicks() { for (tick in listOf(usageTick, progressTick, clockTick)) main.removeCallbacks(tick) }
    private fun startTicks() {
        if (!ticking) return
        stopTicks()
        main.post(usageTick)
        main.postDelayed(progressTick, PROGRESS_EVERY_MS)
        main.post(clockTick)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        diag.launchedAt = intent?.getLongExtra(EXTRA_LAUNCHED_AT, 0L) ?: 0L
        // مشغّل الموسم الجديد ظهر: القديم (تحته بشاشة الغرفة) يُغلق الآن، فلا تظهر صفحة بينهما
        handoffFrom?.get()?.takeIf { it !== this && it.handingOff && !it.isFinishing }?.finish()
        handoffFrom = null
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        screenAwake(true)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        immersive()

        launch = runCatching { json.decodeFromString(Launch.serializer(), intent.getStringExtra(EXTRA_LAUNCH).orEmpty()) }
            .getOrElse { Launch(session = intent.getStringExtra(EXTRA_SESSION).orEmpty(), title = "") }
        // ما قبل نية المشغّل (الضغطة وpick ونداء play): لا تُقبل علامة بعد النية أو بترتيب معكوس
        diag.launchedAt.takeIf { it > 0 }?.let { at ->
            diag.tappedAt = launch.tappedAt.takeIf { it in 1..at } ?: 0L
            diag.pickedAt = launch.pickedAt.takeIf { diag.tappedAt > 0 && it in diag.tappedAt..at } ?: 0L
            diag.uiOpenAt = launch.uiOpenAt.takeIf { diag.tappedAt > 0 && it in maxOf(diag.tappedAt, diag.pickedAt)..at } ?: 0L
        }
        Tone.use(launch.accent)
        Glass.use(launch.material)
        sessionId = launch.session
        presenceAuthorization = launch.presenceAuthorization
        episode = launch.episode
        preferCode = launch.preferCode
        copies = launch.copies?.let { runCatching { json.decodeFromString(ListSerializer(SourceAnime.serializer()), it) }.getOrNull() }.orEmpty()
        resume = launch.resume?.let { r ->
            runCatching { JSONObject(r).let { o -> o.keys().asSequence().associate { it.toFloat().toInt() to o.getLong(it) } } }.getOrNull()
        }.orEmpty().toMutableMap()

        MediaCache.acquire(this)
        // لحظة كبرت من بطاقتها: مشغّلها نفسه يكمل هنا بمخزنه وموضعه، فلا تحميل ثانٍ ولا سواد
        val grown = launch.fromMoment?.let { MomentPlayer.take(it, launch.candidate) }
        momentHandoff = grown
        player = (grown?.player ?: ExoPlayer.Builder(this)
            // الهدف 50–120 ثانية أمامك، مع ميزانية ذاكرة حسب الجهاز.
            // الرجوع والمقاطع يستفيدان أيضًا من كاش القرص، ولا يزاحمان الأمام بـ40ث RAM ثابتة.
            .setAudioAttributes(
                androidx.media3.common.AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                    .build(),
                true,
            )
            .setHandleAudioBecomingNoisy(true)
            .setLoadControl(PlaybackBuffering.create(Runtime.getRuntime().maxMemory()))
            .setSeekBackIncrementMs(PlayerTune.parse(launch.tune).player.skip * 1000L)
            .setSeekForwardIncrementMs(PlayerTune.parse(launch.tune).player.skip * 1000L)
            .build()).let { inner -> SeekGuardPlayer(inner) { to -> noteSeek(inner, to); seekNeedsCues(to) } }
        languages = PlayerLanguages(player, PlayerTune.parse(launch.tune)).apply { prefer() }
        fill = play.fill
        sleepTimer.set(play.sleep)
        // في الغرفة السرعة واحدة للجميع
        if (launch.together == null && play.speed in 0.5f..2f) player.playbackParameters = PlaybackParameters(play.speed)
        player.addListener(listener)
        runCatching { com.vantara.addons.torrent.TorrentEngine.get(this).addTurboListener(turboFailed) }
        player.addAnalyticsListener(object : androidx.media3.exoplayer.analytics.AnalyticsListener {
            private fun current(event: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime): Boolean {
                if (event.timeline.isEmpty || current == null) return false
                val id = event.timeline.getWindow(event.windowIndex, androidx.media3.common.Timeline.Window()).mediaItem.mediaId
                return id == activeMediaId
            }
            override fun onVideoDecoderInitialized(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) {
                if (BuildConfig.DEBUG && current(eventTime)) { videoDecoder = decoderName; diag.decoderInitialized(decoderName, initializationDurationMs) }
            }
            override fun onRenderedFirstFrame(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, output: Any, renderTimeMs: Long) {
                if (!current(eventTime)) return
                if (BuildConfig.DEBUG) diag.firstFrame()
                val first = !firstFrameShown
                firstFrameShown = true
                momentCover?.let { cover -> momentCover = null; cover.post { root.removeView(cover) } }
                startup.frame(activeMediaId)
                if (frameAt == 0L) { frameAt = SystemClock.elapsedRealtime(); android.util.Log.i("VantaraStartup", startupLine()) }
                if (StartupReveal.hideOnFirstFrame(first, player.playbackState == Player.STATE_READY)) loading(false)
                recordStartupOutput()
                // P0 (المالك، 27 نوفمبر): بدأ بلا فهرس، فأول قفزة كانت تنتظر Cues من آخر الملف (11 ث، والمدة --:--). أول صورة
                // ظهرت: الفهرس يُجلب الآن في الخلفية فتكون إعادة التجهيز عند القفزة من كتل مكتوبة
                if (first && cuesDeferred) current?.url?.takeIf { it.startsWith("vantara-torrent:") }?.let { url ->
                    runCatching { com.vantara.addons.torrent.TorrentEngine.get(this@PlayerActivity).fetchCuesSoon(android.net.Uri.parse(url)) }
                }
            }
            override fun onAudioPositionAdvancing(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, playoutStartSystemTimeMs: Long) {
                if (!current(eventTime)) return
                startup.audio(activeMediaId)
                recordStartupOutput()
            }
        })
        buildUi()
        attach(sessionId)

        val prep = prep
        val s = session
        if (s == null) {
            showError("انتهت جلسة الحلقة — افتحها من جديد")
            return
        }
        if (launch.clipStartMs >= 0 && launch.clipEndMs > launch.clipStartMs) {
            clipWatch = launch.clipStartMs..launch.clipEndMs
            main.post(clipTick)
        }
        val startAt = clipWatch?.first ?: launch.positionMs
        val picked = launch.candidate?.let { s.take(it) }
        // الغرفة أولًا (قرار المالك): دخل الغرفة بلا سيرفر، فلا يُختار له شيء؛ الغرفة تعرض «اختر سيرفر» والورقة من زرها
        val roomPick = picked == null && launch.together?.let { raw ->
            runCatching { json.decodeFromString(com.vantara.anime.player.together.TogetherLaunch.serializer(), raw).pick }.getOrNull()
        } == true
        if (picked != null) {
            start(picked, startAt, adopt = momentHandoff)
        } else if (roomPick) {
            loading(false)
        } else if (prep != null) {
            loading(true)
            message("نجهّز أفضل سيرفر…", long = true)
            waiting = scope.launch {
                val best = prep.awaitBest(preferCode, BEST_WAIT_MS)?.let { s.take(it.id) } ?: s.next()
                if (best != null) start(best, startAt) else { attemptEnd("error", "no_server_ready"); showError("لم يجهز أي سيرفر لهذه الحلقة") }
            }
        } else {
            s.next()?.let { start(it, startAt) } ?: run { attemptEnd("error", "no_servers"); showError("لا توجد سيرفرات متاحة لهذه الحلقة") }
        }
        ticking = true
        startTicks()
        startTogether()
    }

    /** الخروج من الغرفة لا يغلق المشغّل: الفيديو يكمل عندك من نفس اللحظة، بلا غرفة (قرار المالك، 19 نوفمبر). */
    private fun leaveTogether() {
        val t = together ?: return
        if (openSheet == SheetKind.TOGETHER || openSheet == SheetKind.LEAVE) sheet.close()
        together = null
        t.leave()
        message("طلعت من الغرفة · تكمل لحالك")
        if (current == null) showServers()
    }

    /** زر الرجوع وأنت في غرفة: سؤال واحد بدل خروج صامت من الغرفة (TG16). */
    private fun confirmExitRoom() {
        open(SheetKind.LEAVE, "أتخرج من الغرفة؟", "أصدقاؤك يكملون المشاهدة بدونك") { body ->
            body.addView(pillButton("كمّل الفيديو بدون الغرفة", primary = true) { leaveTogether() },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) })
            body.addView(pillButton("اطلع من المشغّل", primary = false) { sheet.close(); finish() },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
    }

    /** غرفة Together: الاتصال والأفاتارات في الشريط العلوي، والمزامنة تعمل مع المشغّل. */
    private fun startTogether() {
        val raw = launch.together ?: return
        val cfg = runCatching { json.decodeFromString(com.vantara.anime.player.together.TogetherLaunch.serializer(), raw) }.getOrNull() ?: return
        val t = com.vantara.anime.player.together.TogetherPlayer(this, network.client, cfg, object : com.vantara.anime.player.together.TogetherPlayer.Hooks {
            override val player get() = this@PlayerActivity.player
            override fun message(text: String) = this@PlayerActivity.message(text)
            override fun episode() = episodeInt()
            override fun sourceName() = current?.let { codeOf(it) ?: it.server }
            // هوية السيرفر بصيغة الويب وويندوز («معرّف المصدر|رمز السيرفر» بحروف صغيرة): لاقتراح سيرفر المضيف
            override fun serverKey() = current?.let { c -> prep?.routeOf(c.id)?.let { "${it.sourceId}|${it.code.lowercase()}" } ?: "${c.sourceId}|${c.server.lowercase()}" }
            override fun readyServers() = prep?.routes().orEmpty().filter { it.state == RouteState.READY }.map { Triple("${it.sourceId}|${it.code.lowercase()}", it.id, it.code) }
            override fun useServer(candidateId: String) { prep?.routes()?.firstOrNull { it.id == candidateId }?.let { switchTo(it) } }
            // حلقة أخرى في الغرفة: تُجهّز سيرفراتها ولا يبدأ شيء حتى يختار كل واحد سيرفره
            override fun switchToEpisode(n: Int) = switchEpisode(n, roomPick = true)
            override fun hasNextEpisode() = hasNext()
            override fun openPanel(title: String, build: (LinearLayout) -> Unit) = open(SheetKind.TOGETHER, title, build = build)
            override fun refreshPanel() { if (openSheet == SheetKind.TOGETHER) sheet.refresh() }
            override fun overlayHost() = root
            override fun freshToken() = launch.presenceEndpoint?.trimEnd('/')?.let { runCatching { refreshPresenceToken(it) }.getOrNull() }
            override fun leaveRoom() = leaveTogether()
            override fun openServers() = showServers()
            override fun openEpisodes() = showEpisodes()
            override fun hasEpisodes() = !isMovie() && launch.total > 1 && copies.isNotEmpty()
            // موسم آخر اختاره المضيف: الواجهة تفتح غرفة الموسم الجديد (الكل يختار سيرفره من جديد)
            // كان المشغّل يُغلق فورًا فتظهر صفحة الأنمي ثوانيَ ثم يعود للغرفة. الآن يبقى ظاهرًا بشاشة الغرفة، والواجهة
            // تفتح مشغّل الموسم الجديد فوقه، فيُغلق هذا حين يظهر الجديد (أو بعد مهلة إن تعذّر)
            override fun switchWork(key: String, label: String?) {
                waiting?.cancel()
                player.stop()
                current = null
                loading(false)
                together?.handOff(label)
                handingOff = true
                handoffFrom = java.lang.ref.WeakReference(this@PlayerActivity)
                main.postDelayed({ if (!isFinishing) finish() }, HANDOFF_TIMEOUT_MS)
                PlaybackEvents.emit("togetherWork", JSONObject().put("code", cfg.code).put("mode", cfg.mode).put("key", key).put("label", label ?: ""))
            }
            // مراحل حقيقية: فتح المصدر، بيانات التورنت، أول قطعة، تخزين أمامي، ثم أول إطار (=1)
            override fun loadProgress(): Float {
                if (current == null) return 0f
                if (firstFrameShown) return 1f
                val ahead = player.bufferedPosition - player.currentPosition
                val torrent = current?.url?.startsWith("vantara-torrent:") == true
                val t = torrentStats()
                return when {
                    ahead > 1500 || (t != null && t.warmedAt > 0) -> 0.7f
                    t != null && t.firstPieceAt > 0 -> 0.4f
                    !torrent && player.playbackState == Player.STATE_BUFFERING -> 0.4f
                    t != null && t.metadataAt > 0 -> 0.16f
                    else -> 0.06f
                }
            }
            override fun serverLabel() = current?.let { c ->
                val q = (player.videoFormat?.height?.takeIf { it > 0 } ?: c.quality?.takeIf { it > 0 })?.let { "${it}p" }
                listOfNotNull(codeOf(c) ?: c.server, q).joinToString(" · ")
            }
        })
        together = t
        t.mountStrip(topBar)
        t.start()
    }

    /** يربط المشغّل بحلقة: الجلسة والتجهيز، وتحديث ورقة السيرفرات لحظة يتغيّر شيء. */
    private fun attach(id: String) {
        unlisten?.invoke()
        sessionId = id
        session = engine.session(id)
        prep = engine.prepared(id)
        unlisten = prep?.listen { main.post { if (openSheet == SheetKind.SERVERS) sheet.refreshSoon() } }
        expanded = false
        titleView.text = launch.title
        episodeView.text = episodeLabel()
        nextButton.visibility = if (hasNext()) View.VISIBLE else View.GONE
    }

    /** «الحلقة 12»، والفيلم في السينما «فيلم». */
    private fun isMovie() = PlaybackWork.isMovie(launch.section, launch.format, launch.total)
    private fun episodeLabel() = if (isMovie()) "الفيلم" else "الحلقة ${fmtEpisode(episode)}"

    // ───────────── التشغيل والتبديل ─────────────

    private val listener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            // A seek inside buffered media can stay READY without a state-change callback.
            if (player.playbackState == Player.STATE_READY) seekBudget.reset()
            if (BuildConfig.DEBUG) diag.duration(player.duration)
        }

        override fun onPlaybackStateChanged(state: Int) {
            if (BuildConfig.DEBUG) diag.state(state, player.currentPosition, player.totalBufferedDuration)
            sampleUsage()
            if (state == Player.STATE_BUFFERING) together?.onBuffering()
            if (state == Player.STATE_READY) together?.onReady()
            if (state == Player.STATE_BUFFERING) {
                loading(true)
                watchStall()
            } else {
                main.removeCallbacks(stallWatchdog)
            }
            if (state == Player.STATE_READY) {
                seekBudget.reset()
                if (current != null && player.currentMediaItem?.mediaId == activeMediaId) {
                    if (readyAt == 0L) readyAt = SystemClock.elapsedRealtime()
                    startup.ready(activeMediaId)
                    startup.tracks(activeMediaId, player.currentTracks.containsType(C.TRACK_TYPE_VIDEO), player.currentTracks.containsType(C.TRACK_TYPE_AUDIO))
                }
                // A selected audio-only stream still needs advancing audio output, not just READY.
                recordStartupOutput()
                if (StartupReveal.hideOnReady(firstFrameShown, startup.output == PlaybackStartup.Output.AUDIO_ONLY)) loading(false)
                if (presenceActive) sendPresence()
            }
            if (state == Player.STATE_ENDED) {
                report(final = false)
                // في الغرفة: المضيف ينقل الجميع للتالية، والبقية ينتظرونه
                if (together?.onEnded() != true) onEnded()
            }
            bar.durationMs = player.duration.takeIf { it > 0 } ?: 0
        }


        override fun onCues(cueGroup: CueGroup) {
            if (ownCues != null) return
            val text = cueGroup.cues.mapNotNull { it.text?.toString()?.trim() }.filter { it.isNotEmpty() }.joinToString("\n")
            // ترجمة الفيديو تصل لحظة موعدها: التأخير ممكن (نؤجّلها)، التقديم لا
            val delay = subtitleDelayMs.coerceAtLeast(0)
            if (delay == 0L) showSub(text) else main.postAtTime({ showSub(text) }, embeddedCues, SystemClock.uptimeMillis() + delay)
        }

        override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
            main.removeCallbacksAndMessages(embeddedCues)
            if (BuildConfig.DEBUG && reason == Player.DISCONTINUITY_REASON_SEEK) diag.seekApplied(player.playbackState == Player.STATE_READY)
            if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                // رجع ليعيد المشهد الأخير: العدّ إلى الحلقة التالية يتوقف، وإلا نقله وهو يشاهد. تنتهي الحلقة فيبدأ من جديد
                cancelCountdown()
                seekRecovery.seeked(SystemClock.elapsedRealtime())
                seekBudget.seek(current?.url, SystemClock.elapsedRealtime())
                watchStall()
            }
            loadCoverage()
            if (reason == Player.DISCONTINUITY_REASON_SEEK) together?.onUserSeek(newPosition.positionMs)
            if (reason == Player.DISCONTINUITY_REASON_SEEK || reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT) {
                coverage.seek(oldPosition.positionMs, newPosition.positionMs, player.isPlaying && usageForeground)
            } else {
                coverage.sample(oldPosition.positionMs, false)
                coverage.seek(oldPosition.positionMs, newPosition.positionMs, player.isPlaying && usageForeground)
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            sampleUsage()
            screenAwake(wantsScreen())
            // متوقف: تُخفى الأدوات أيضًا لكن بعد مهلة أطول (قرار المالك: ترى اللقطة صافية؛ لمسة ترجعها)
            scheduleHide()
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            // ExoPlayer يبلّغ كل setPlayWhenReady بسبب USER_REQUEST، حتى ما يضبطه الكود: الغرفة تسمع ضغطات المستخدم وحدها
            if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST && !programmaticPlay) together?.onUserPlayPause(playWhenReady)
            startup.active(usageForeground && playWhenReady)
            screenAwake(wantsScreen())
            watchStall()
            // تحوّل سلس بين التشغيل والإيقاف بدل تبديل الأيقونة (PlayPauseMorph)
            playMorph.show(playWhenReady)
            playButton.contentDescription = if (playWhenReady) "إيقاف مؤقت" else "تشغيل"
        }

        override fun onPlayerError(error: PlaybackException) {
            val causes = generateSequence<Throwable>(error) { it.cause }.take(12).toList()
            val failureDetail = causes.asReversed().joinToString(" ← ") { "${it.javaClass.simpleName}: ${it.message.orEmpty()}" }
            if (BuildConfig.DEBUG) diag.error(failureDetail)
            val fallback = ExternalAudioFallbackPolicy.decision(externalAudioUrls, retriedWithoutAudio, reportedStart,
                (error as? androidx.media3.exoplayer.ExoPlaybackException)?.type == androidx.media3.exoplayer.ExoPlaybackException.TYPE_SOURCE,
                causes.filterIsInstance<androidx.media3.datasource.HttpDataSource.HttpDataSourceException>().map { it.dataSpec.uri.toString() }.toSet(),
                causes.any { it is androidx.media3.exoplayer.source.MergingMediaSource.IllegalMergeException || it.message == "EXTERNAL_AUDIO_NO_AUDIO_TRACKS" },
                isAudioRendererFailure = (error as? androidx.media3.exoplayer.ExoPlaybackException)?.let {
                    it.type == androidx.media3.exoplayer.ExoPlaybackException.TYPE_RENDERER &&
                        it.rendererFormat?.sampleMimeType?.startsWith("audio/") == true &&
                        it.rendererFormat?.id?.startsWith("external-audio|") == true
                } == true)
            if (fallback != null) {
                val c = current ?: return
                if (BuildConfig.DEBUG) diag.error("engine recovery: ${fallback.name}; retry same candidate without optional audio")
                start(c, position(), withoutExternalAudio = true)
                if (BuildConfig.DEBUG) diag.error("engine recovery: ${fallback.name}; original root cause: $failureDetail")
                return
            }
            fail(error.errorCodeName)
        }

        override fun onTracksChanged(tracks: Tracks) {
            if (player.currentMediaItem?.mediaId == activeMediaId) {
                if (BuildConfig.DEBUG && !tracks.isEmpty) diag.tracks()
                startup.tracks(activeMediaId, tracks.containsType(C.TRACK_TYPE_VIDEO), tracks.containsType(C.TRACK_TYPE_AUDIO))
                recordStartupOutput()
            }
            updateQualityLabel()
            if (player.currentMediaItem?.mediaId == activeMediaId && languages.chooseAudio(activeMediaId) == TrackChoice.Why.OUTSIDE) askAudio()
            autoSubtitle()
            // التقديم المضبوط يبقى: مسار مرفق جديد (حلقة تالية أو تبديل مسار) يُعرض بأنفسنا كذلك
            if (subtitleDelayMs < 0) takeOverSidecar()
            val selected = selectedAddonSubtitle ?: return
            if (player.trackSelectionParameters.disabledTrackTypes.contains(C.TRACK_TYPE_TEXT)) return
            for (g in tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }) for (i in 0 until g.length) {
                if (g.getTrackFormat(i).id == "addon|$selected" && !g.isTrackSelected(i)) {
                    player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
                    return
                }
            }
        }
    }

    /** Only renderer evidence reaches success metrics, health and preferred-server learning. */
    private fun recordStartupOutput() {
        val output = startup.output ?: return
        if (reportedStart || current == null) return
        reportedStart = true
        main.removeCallbacks(startupWatchdog)
        val c = current ?: return
        val ms = SystemClock.elapsedRealtime() - openAt
        if (output == PlaybackStartup.Output.VIDEO) {
            attemptEnd("ok")
            playStat("server", codeOf(c) ?: c.server, "ok", ms = ms)
            session?.started(c, ms)
            codeOf(c)?.let { code ->
                preferCode = code
                PlaybackEvents.emit("server", JSONObject().put("animeId", launch.animeId).put("code", code)
                    .put("sourceId", c.sourceId).put("server", c.server).put("quality", c.quality))
            }
        } else {
            // Audio is playable, but must not inflate visual success or teach video startup speed.
            attemptDone = true
            playStat("audio_play", "episode", "ok", ms = SystemClock.elapsedRealtime() - attemptAt)
            playStat("audio_server", codeOf(c) ?: c.server, "ok", ms = ms)
            if (BuildConfig.DEBUG) diag.audioOnly()
        }
        loading(false)
        usageStarted = true
        sampleUsage()
        updateQualityLabel()
        watchStall()
    }

    /** تشخيص القفز (نسخة الاختبار): كل قفزة لحظة طلبها، بطريقتها والمدة قبلها (PlaybackDiagnostics.seekRequested). */
    private fun noteSeek(inner: androidx.media3.exoplayer.ExoPlayer, to: Long) {
        if (!BuildConfig.DEBUG) return
        val method = if (cuesDeferred && !inner.isCurrentMediaItemSeekable) "إعادة تجهيز بالفهرس" else "عادية"
        diag.seekRequested(inner.currentPosition, to, method, inner.duration.takeIf { it > 0 } ?: 0L, inner.isCurrentMediaItemSeekable)
    }

    /** المصدر الحالي بدأ بلا فهرس الحاوية (CandidateMediaSources.deferCues) ولم يُعد تجهيزه بعد. */
    private var cuesDeferred = false
    /**
     * قفزة على مصدر بدأ بلا فهرس: Media3 يرجعه إلى البداية لأنه غير قابل للقفز، فنعيد تجهيزه بالفهرس عند الموضع
     * المطلوب. إن صار قابلًا للقفز (الفهرس قبل أول Cluster) تمر القفزة عادية.
     */
    private fun seekNeedsCues(positionMs: Long): Boolean {
        if (!cuesDeferred || !::player.isInitialized) return false
        val c = current ?: return false
        cuesDeferred = false
        if (player.isCurrentMediaItemSeekable) return false
        reprepare(c, positionMs)
        return true
    }

    /** الخيار B (TurboRead): فشل تحقق قطعة قُرئ منها قبل التحقق. المحرك صار موثقًا فقط لهذا التورنت. */
    private val turboFailed: (String) -> Unit = { hash -> main.post { recoverVerified(hash) } }
    private fun recoverVerified(hash: String) {
        if (isDestroyed || !::player.isInitialized) return
        val c = current ?: return
        if (!c.url.startsWith("vantara-torrent:")) return
        if (runCatching { com.vantara.addons.torrent.TorrentEngine.get(this).requestOf(android.net.Uri.parse(c.url))?.infoHash }.getOrNull() != hash) return
        if (BuildConfig.DEBUG) diag.error("turbo: a piece read before verification failed its hash; restarted from verified data")
        cuesDeferred = false
        reprepare(c, player.currentPosition)
    }

    /**
     * المصدر نفسه بفهرس الحاوية عند [positionMs]، لا بدء جديد: [start] يمسح ترجمات الإضافات المختارة ويعيد شاشة
     * التحميل وتشخيص البدء، وهذا قفزة لا تشغيل. المعرّف ([activeMediaId]) والصوت الخارجي كما بدأ.
     * تُعامل كقفزة لمراقب التوقف (setMediaSource لا يطلق DISCONTINUITY_REASON_SEEK).
     * يُستعمل لأول قفزة على مصدر بلا فهرس، وللرجوع إلى البيانات الموثقة حين يفشل تحقق قطعة قُرئت مبكرًا.
     */
    private fun reprepare(c: Candidate, positionMs: Long) {
        runCatching { com.vantara.addons.torrent.TorrentEngine.get(this).deferTail(android.net.Uri.parse(c.url), false) }
        val media = CandidateMediaSources.create(c, playbackDataSourceFactory(c), !retriedWithoutAudio, activeMediaId)
        externalAudioUrls = media.externalAudioUrls
        player.setMediaSource(media.mediaSource, positionMs.coerceAtLeast(0))
        player.prepare()
        seekRecovery.seeked(SystemClock.elapsedRealtime())
        seekBudget.seek(c.url, SystemClock.elapsedRealtime())
        watchStall()
    }

    private fun start(c: Candidate, positionMs: Long, withoutExternalAudio: Boolean = false, adopt: MomentPlayer.Handoff? = null) {
        seekBudget.reset()
        main.removeCallbacks(stallWatchdog)
        waiting?.cancel()
        hideError()
        clearSkipTimings()
        val subtitleGeneration = clearAddonSubtitles()
        // ما اختاره في هذه الجلسة صار في [PlayerLanguages.tune]، فالحلقة التالية والسيرفر الآخر يتبعانه
        subtitleUserChoice = false
        languages.prefer()
        current = c
        retriedWithoutAudio = withoutExternalAudio
        reportedStart = false
        usageStarted = false
        activeMediaId = adopt?.mediaId ?: "${c.id}|attempt|${++mediaAttempt}"
        startup.begin(activeMediaId, PlaybackBudgets.startupMs(c.url), PlaybackBudgets.firstOutputMs(c.url))
        firstFrameShown = false
        // سيرفر جديد: الشعار يبدأ من الصفر لا من نسبة السيرفر السابق
        if (::stage.isInitialized) stage.restart()
        startedAt = System.currentTimeMillis()
        openAt = SystemClock.elapsedRealtime(); readyAt = 0L; frameAt = 0L
        net.markStart()
        if (BuildConfig.DEBUG) { diag.start(c.preparationMs, c.firstCandidateMs); videoDecoder = null }
        together?.onPreparing()
        if (adopt == null) loading(true)
        val mediaFactory = playbackDataSourceFactory(c)
        // تورنت من أول الحلقة: أول صورة من الرأس بلا انتظار الفهرس، والذيل ينزل بعده. الاستئناف والغرفة والمقطع
        // يحتاجون القفز من البداية فيبقون بالفهرس
        val torrent = c.url.startsWith("vantara-torrent:")
        val begin = if (torrent) PlaybackStart.torrent(positionMs, shared = together != null || clip != null) else positionMs
        val deferCues = torrent && begin == 0L && together == null && clip == null
        cuesDeferred = deferCues
        if (c.url.startsWith("vantara-torrent:")) runCatching {
            com.vantara.addons.torrent.TorrentEngine.get(this).deferTail(android.net.Uri.parse(c.url), deferCues)
        }
        val media = CandidateMediaSources.create(c, mediaFactory, !withoutExternalAudio, activeMediaId, deferCues = deferCues)
        // HLS المحلي يبقى على Media3. الملف المباشر يُقرأ من القرص لاستخراج إطار عند الطلب.
        if (::seekPreview.isInitialized) {
            val file = android.net.Uri.parse(c.url).takeIf { android.os.Build.VERSION.SDK_INT >= 27 && it.scheme == "file" }?.path
                ?.takeUnless { it.endsWith(".m3u8", ignoreCase = true) }
            seekPreview.bind(
                source = { CandidateMediaSources.create(c, playbackDataSourceFactory(c, measured = false, preview = true), false, "${c.id}|preview").mediaSource },
                torrent = c.url.startsWith("vantara-torrent:"),
                localFile = file,
                identity = { duration -> if (clip != null) null else PreviewShelf.key(launch.section, launch.ref(), null, "$episode|${launch.subtitleIdentity.orEmpty()}", duration) },
            )
        }
        externalAudioUrls = media.externalAudioUrls
        if (BuildConfig.DEBUG) {
            if (withoutExternalAudio) diag.error("engine recovery: optional external audio disabled for this retry")
            media.rejectedAudio.forEach { diag.error("external audio omitted: ${it.reason}") }
        }
        // جودة اختارها المستخدم تخص السيرفر السابق؛ السيرفر الجديد يبدأ تلقائيًا
        val metered = runCatching { getSystemService(android.net.ConnectivityManager::class.java).isActiveNetworkMetered }.getOrDefault(false)
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO)
            .apply { videoCap(play, metered)?.let { setMaxVideoSize(Int.MAX_VALUE, it) } ?: clearVideoSizeConstraints() }.build()
        if (adopt == null) {
            player.setMediaSource(media.mediaSource, begin.coerceAtLeast(0))
            player.prepare()
        }
        // في غرفة لم تبدأ: لا تشغيل تلقائي (كان يُحسب ضغطة «تشغيل» من المضيف فيبدأ الغرفة قبل «ابدأ»)
        val wanted = clip == null && together?.mayAutoplay() != false
        startOnReturn = wanted && !usageForeground && !isInPictureInPictureMode
        setPlayingQuietly(wanted && !startOnReturn)
        main.removeCallbacks(startupWatchdog)
        startup.active(usageForeground && player.playWhenReady)
        main.post(startupWatchdog)
        updateQualityLabel()
        // حالته سبقت المستمعين: تُقال لهم مرة، فيبدأ العدّ والأدوات كما لو جهز الآن
        if (adopt != null) { listener.onTracksChanged(player.currentTracks); listener.onPlaybackStateChanged(player.playbackState) }
        if (openSheet == SheetKind.SERVERS) sheet.refreshSoon()
        discoverAddonSubtitles(c, subtitleGeneration)
    }

    private fun mediaClient(c: Candidate, base: okhttp3.OkHttpClient) = MediaTransport.client(c, base)

    /** Shared by playback and external subtitle selection, including local downloaded subtitle files. */
    private fun playbackDataSourceFactory(c: Candidate, measured: Boolean = true, preview: Boolean = false): androidx.media3.datasource.DataSource.Factory {
        val base = MediaTransport.factory(this, c, network.client, preview)
        // كل طلب فيديو يمرّ على قياس الشبكة (زمن الاستجابة والسرعة الفعلية)
        if (!measured) return base
        return androidx.media3.datasource.DataSource.Factory { base.createDataSource().also { it.addTransferListener(net); if (BuildConfig.DEBUG) it.addTransferListener(diag) } }
    }

    private fun position(): Long = player.currentPosition.coerceAtLeast(0)

    /** تشغيل/إيقاف يقرّره الكود لا المستخدم: لا يصل الغرفة أمرًا (onPlayWhenReadyChanged يُستدعى متزامنًا). */
    private var programmaticPlay = false
    /** جهز السيرفر والتطبيق في الخلفية: يبدأ حين يعود، لا صوتًا وحده والشاشة على غيره. */
    private var startOnReturn = false

    /** الشاشة تبقى مضاءة ما دام شيء يعمل أو يُجهَّز. متوقف أو انتهى (مؤقت النوم): لنظام الجوال أن يطفئها. */
    private fun wantsScreen() = !::player.isInitialized || current == null || (player.playWhenReady && player.playbackState != Player.STATE_ENDED)
    private fun screenAwake(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
    private fun setPlayingQuietly(on: Boolean) {
        programmaticPlay = true
        try { player.playWhenReady = on } finally { programmaticPlay = false }
    }

    // ───────────── قياس «تعذّر» الحقيقي ─────────────
    // محاولة = فتح حلقة للمشاهدة. نجاحها = أول إطار جاهز (بعد أي تبديل سيرفر تلقائي).
    // فشلها = لا سيرفر اشتغل، أو انتظر المستخدم 8 ث فأكثر ثم خرج. تُرسل عدّادات بلا
    // عمل ولا مستخدم (/v1/diag/sources) فيُعرف معدّل التعذّر الفعلي على الهواتف ولكل سيرفر.
    private var attemptAt = SystemClock.elapsedRealtime()
    private var attemptDone = false
    private fun statId(raw: String?) = raw.orEmpty().lowercase().replace(Regex("[^a-z0-9._@-]"), "_").take(60).ifEmpty { "unknown" }
    private fun playStat(stage: String, sourceId: String, outcome: String, reason: String = "", ms: Long = 0) =
        PlaybackEvents.emit("playstat", JSONObject().put("section", launch.section).put("sourceId", statId(sourceId))
            .put("stage", stage).put("outcome", outcome).put("reason", reason).put("ms", ms))
    private fun attemptBegin() { attemptAt = SystemClock.elapsedRealtime(); attemptDone = false }
    private fun attemptEnd(outcome: String, reason: String = "") {
        if (attemptDone) return
        attemptDone = true
        playStat("play", "episode", outcome, reason, SystemClock.elapsedRealtime() - attemptAt)
    }
    private fun attemptAbandon() {
        if (!attemptDone && SystemClock.elapsedRealtime() - attemptAt >= 8_000) attemptEnd("timeout", "left_waiting")
        attemptDone = true
    }

    /** عطل السيرفر الحالي ← التالي من نفس الموضع، أو انتظار ما يجهز. */
    private fun fail(reason: String) {
        // TS1: عطل بعد تشغيل ناجح وبعد قفزة قريبة = الموضع الجديد لم يجهز بعد، لا سيرفر ميت. يُعاد فتح المصدر نفسه عند
        // الموضع (مرتين على الأكثر)، ولا يُعلَّم فاشلًا ولا يُبدَّل بمصدر يبدأ من الصفر عند الدقيقة 20
        val retry = current?.takeIf { seekRecovery.shouldRetry(it.id, reportedStart, SystemClock.elapsedRealtime()) }
        if (retry != null) {
            main.removeCallbacks(stallWatchdog)
            main.removeCallbacks(startupWatchdog)
            if (BuildConfig.DEBUG) diag.error("seek recovery: reopen same candidate at the new position after $reason")
            message("نجهّز هذا الموضع…")
            start(retry, position())
            return
        }
        clearSkipTimings()
        startup.cancel()
        usageStarted = false
        reportedStart = false
        main.removeCallbacks(startupWatchdog)
        main.removeCallbacks(stallWatchdog)
        val c = current ?: return
        // «تعذّر تشغيل السيرفر عند فلان» يصل الغرفة فورًا، والتبديل لسيرفر آخر لا يوقف أحدًا
        together?.onFailed(codeOf(c) ?: c.server)
        playStat("server", codeOf(c) ?: c.server, if (reason.contains("timeout", true) || reason.contains("stall", true)) "timeout" else "error", reason.take(60), System.currentTimeMillis() - startedAt)
        current = null
        val at = position()
        val next = session?.failed(c, reason)
        if (openSheet == SheetKind.SERVERS) sheet.refreshSoon()
        if (next != null) {
            message("تم التبديل إلى سيرفر آخر")
            start(next, at)
            return
        }
        player.stop()
        loading(true)
        val p = prep
        waiting = scope.launch {
            val again = when {
                p != null && engine.completePreparation(sessionId) -> {
                    message("نجهّز بقية السيرفرات…", long = true)
                    p.awaitNext(WAIT_NEXT_MS)
                }
                p != null && !p.done -> {
                    message("نجهّز سيرفرًا آخر…", long = true)
                    p.awaitNext(WAIT_NEXT_MS)
                }
                p == null && !expanded -> {
                    // جلسة من المسار القديم: كل السيرفرات من كل المصادر هذه المرة
                    expanded = true
                    val more = runCatching { withContext(Dispatchers.IO) { engine.more(sessionId) } }.getOrDefault(emptyList())
                    session?.append(more)
                    session?.next()
                }
                else -> session?.next()
            }
            if (again != null) {
                message("تم التبديل إلى سيرفر آخر")
                start(again, at)
            } else {
                loading(false)
                report(final = false)
                attemptEnd("error", "all_servers_failed")
                showError("تعذّر التشغيل من كل السيرفرات المتاحة")
            }
        }
    }

    /** اختيار من ورقة السيرفرات: هذا السيرفر الآن، من نفس الثانية. */
    private fun switchTo(route: Route) {
        val p = prep ?: return
        val s = session ?: return
        val c = p.rank(p.candidatesOf(route.id)).firstOrNull()?.let { s.take(it.id, manual = true) }
        if (c == null) {
            message("هذا السيرفر لم يعد متاحًا")
            return
        }
        preferCode = route.code
        PlaybackEvents.emit("server", JSONObject().put("animeId", launch.animeId).put("code", route.code).put("picked", true))
        val at = position()
        report(final = false)
        sheet.close()
        message("تم التبديل إلى سيرفر آخر")
        start(c, at)
    }

    private fun playBest() {
        val p = prep ?: return
        val s = session ?: return
        val cur = current
        val best = p.best(preferCode)
        if (best == null) {
            message(if (p.done) "لا يوجد سيرفر جاهز آخر" else "ما زالت السيرفرات تتجهّز…")
            return
        }
        if (cur != null && (best.id == cur.id || p.routeOf(best.id)?.id == p.routeOf(cur.id)?.id) && reportedStart) {
            sheet.close()
            message("أنت على أفضل سيرفر الآن")
            return
        }
        val c = s.take(best.id) ?: return
        sheet.close()
        message("تم التبديل إلى سيرفر آخر")
        start(c, position())
    }

    private fun codeOf(c: Candidate): String? = prep?.routeOf(c.id)?.code

    // ───────────── الحلقات ─────────────

    private fun episodeInt() = floor(episode).toInt()

    private fun hasNext() = !isMovie() && (copies.isNotEmpty() || engine.addonProviders(sessionId).isNotEmpty()) && launch.total > 0 && episodeInt() + 1 <= launch.total

    /** روابط الفيديو تعيش عشر دقائق فقط: جهّز التالية قرب النهاية، وبمصدر نجح فعلًا. */
    private fun maybePrepareNext() {
        if (!reportedStart || !hasNext() || warmedSessionId != null || player.playbackState != Player.STATE_READY) return
        if (!NextEpisodeWarmup.shouldPrepare(player.duration, position(), if (together != null) NextEpisodeWarmup.ROOM_WINDOW_MS else 4 * 60_000L)) return
        val source = current?.sourceId ?: return
        val next = episodeInt() + 1
        val id = "warm-${System.nanoTime()}"
        warmedSessionId = id
        warmedEpisode = next
        engine.prepare(
            id, copies, next.toFloat(),
            Preferences(launch.quality, runCatching { Variant.valueOf(launch.variant) }.getOrDefault(Variant.SUB)),
            warmSourceId = source,
            probe = prep?.probe == true,
            preferredServer = current?.server,
            addonProviders = engine.addonProviders(sessionId),
            requestAddons = true,
        )
    }

    private fun discardWarmup() {
        warmedSessionId?.let(engine::closeSession)
        warmedSessionId = null
        warmedEpisode = -1
    }

    /**
     * [roomPick]: الغرفة نفسها نقلتنا (المضيف اختار الحلقة). غير ذلك (زر «التالي»، بطاقة نهاية
     * الحلقة، القائمة) يمر على الغرفة أولًا: في المتزامنة المضيف ينقل الجميع والضيف لا يبدّل وحده.
     * كان «التالي» يبدّل محليًا فتبقى الغرفة على الحلقة السابقة، وأول ما يجهز سيرفر يشغّل
     * الحلقة الجديدة على وقت القديمة.
     */
    private fun switchEpisode(n: Int, roomPick: Boolean = false) {
        val addonProviders = engine.addonProviders(sessionId)
        if (copies.isEmpty() && addonProviders.isEmpty()) return message("افتح الحلقة من صفحة الأنمي")
        if (!roomPick && together?.requestEpisode(n) == true) { cancelCountdown(); sheet.close(); return }
        attemptAbandon()
        attemptBegin()
        cancelCountdown()
        sheet.close()
        // ليست نهاية المشاهدة: «final» للواجهة يعني أن المشغّل أُغلق
        report(final = false)
        current?.let { resume[episodeInt()] = position() }
        waiting?.cancel()
        main.removeCallbacks(startupWatchdog)
        main.removeCallbacks(stallWatchdog)
        sampleUsage()
        usageStarted = false
        startup.cancel()
        activeMediaId = ""
        player.stop()
        current = null
        val warmed = warmedSessionId?.takeIf { warmedEpisode == n && engine.prepared(it)?.best() != null }
        if (warmed == null) discardWarmup()
        else { warmedSessionId = null; warmedEpisode = -1 }
        engine.closeSession(sessionId)
        val id = warmed ?: "s-${System.nanoTime()}"
        val prefs = Preferences(
            quality = launch.quality,
            variant = runCatching { Variant.valueOf(launch.variant) }.getOrDefault(Variant.SUB),
        )
        if (warmed == null) engine.prepare(id, copies, n.toFloat(), prefs, probe = prep?.probe == true, addonProviders = addonProviders, requestAddons = true)
        episode = n.toFloat()
        if (presenceActive) sendPresence()
        clearSkipTimings()
        attach(id)
        if (warmed != null) engine.completePreparation(id)
        hideError()
        loading(true)
        if (warmed == null && !roomPick) message("نجهّز الحلقة $n…", long = true)
        PlaybackEvents.emit("episode", JSONObject().put("animeId", launch.animeId).put("episode", n).put("session", id))
        // الغرفة نقلتنا لحلقة أخرى من العمل نفسه (قرار المالك، 19 نوفمبر): تكمل بسيرفرك المفضل وجودتك بلا «اختر سيرفر»
        // ولا جاهزية دخول؛ جُهّزت مسبقًا قبل النهاية، وإن فشل التجهيز المسبق تُجهَّز الآن بالطريق العادي نفسه.
        // (كان كل عضو يُعاد لاختيار السيرفر عند كل حلقة. تغيير الموسم مسار آخر: switchWork، ويبقى فيه الاختيار.)
        val p = prep ?: return
        val s = session ?: return
        val from = resume[n] ?: 0L
        waiting = scope.launch {
            val best = p.awaitBest(preferCode, BEST_WAIT_MS)?.let { s.take(it.id) } ?: s.next()
            if (best != null) start(best, from) else { attemptEnd("error", "no_server_ready"); showError("لم يجهز أي سيرفر للحلقة $n") }
        }
    }

    private fun onEnded() {
        val seconds = play.next
        setControls(true)
        // مؤقت النوم على نهاية الحلقة: ينتهي هنا، ولا تبدأ التالية وحدها
        if (sleepTimer.atEnd) { sleepTimer.set("0"); message("انتهى مؤقت النوم"); return }
        if (!hasNext() || seconds <= 0) return
        // بطاقة الحلقة التالية (قرار المالك، 4 ديسمبر): يمين الشاشة، النص و«شغّل الآن» يمينها وصورة الحلقة يسارها
        val next = episodeInt() + 1
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            gravity = Gravity.CENTER_VERTICAL
            background = rounded(Tone.alpha(Tone.SURFACE, 0xF0), dp(18).toFloat())
            setPadding(dp(12), dp(12), dp(12), dp(12))
            swallowTouches()
        }
        val text = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        val count = label("", 12.5f, Tone.TEXT_3)
        val title = episodeArt?.get(next)?.second
        text.addView(count)
        text.addView(label(if (title != null) "الحلقة $next · $title" else "الحلقة $next", 15f, Tone.TEXT, bold = true).apply {
            maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(0, dp(2), 0, dp(10))
        })
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        row.addView(pillButton("شغّل الآن", primary = true) { switchEpisode(next) }.apply { setTextColor(0xFF0A0A0A.toInt()); background = pressable(0xFFF2F2F2.toInt(), dp(10).toFloat()) })
        row.addView(View(this), LinearLayout.LayoutParams(dp(8), 1))
        row.addView(pillButton("إلغاء", primary = false) { cancelCountdown() })
        text.addView(row)
        card.addView(text, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val thumb = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            background = rounded(Tone.SURFACE_3, dp(10).toFloat())
            clipToOutline = true
        }
        card.addView(thumb, LinearLayout.LayoutParams(dp(150), dp(84)).apply { marginStart = dp(14) })
        episodeArt?.get(next)?.first?.let { url -> stageImages.load(url, dp(300)) { bmp -> if (bmp != null) thumb.setImageBitmap(bmp) } } ?: fetchEpisodeArt()
        root.addView(card, FrameLayout.LayoutParams(dp(400), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.RIGHT).apply {
            setMargins(dp(28), 0, dp(28), dp(130))
        })
        // دخول ناعم: يصعد قليلًا ويظهر، بلا قفز
        card.alpha = 0f; card.translationY = dp(14).toFloat()
        card.animate().alpha(1f).translationY(0f).setDuration(380).setInterpolator(android.view.animation.PathInterpolator(0.22f, 1f, 0.36f, 1f)).start()
        countdownCard = card
        val countdown = NextCountdown(seconds)
        val tick = object : Runnable {
            override fun run() {
                if (countdownCard !== card) return
                val left = countdown.left
                if (countdown.tick(usageForeground || isInPictureInPictureMode)) return switchEpisode(next)
                count.text = "الحلقة التالية خلال $left"
                main.postDelayed(this, 1000)
            }
        }
        tick.run()
    }

    private fun cancelCountdown() {
        countdownCard?.let(root::removeView)
        countdownCard = null
    }

    // ───────────── الواجهة ─────────────

    private enum class SheetKind { SERVERS, EPISODES, QUALITY, SUBTITLES, AUDIO, SPEED, MORE, FRIENDS, SKIPS, NEXT, SLEEP, NETWORK, TOGETHER, LEAVE }

    private var openSheet: SheetKind? = null

    /**
     * التحميل: شعار العمل يمتلئ لونًا بقدر ما وصل فعلًا (بايتات التورنت منذ بدء الانتظار، أو ما
     * خُزّن قدّام الموضع)، مع زحف زمني خفيف لا يتجاوز الثلث حتى لا تبدو الشاشة متجمّدة.
     */
    private fun loading(on: Boolean) {
        spinner.visibility = View.GONE
        main.removeCallbacks(stageTick)
        main.removeCallbacks(stageShow)
        if (!::stage.isInitialized) return
        if (!on) { stage.finish(); return }
        // قبل أول إطار تظهر فورًا؛ أثناء المشاهدة بعد مهلة قصيرة فلا يومض الشعار مع كل توقف لحظي
        if (firstFrameShown && stage.visibility != View.VISIBLE) main.postDelayed(stageShow, 450) else stageShow.run()
    }

    private val stageShow = Runnable {
        stage.show(beforeFirstFrame = !firstFrameShown)
        stageShownAt = System.currentTimeMillis()
        stageFloor = 0f; stageFloorAt = stageShownAt
        main.post(stageTick)
    }

    private var stageFloor = 0f
    private var stageFloorAt = 0L

    /**
     * نسبة البدء من مراحل المشغّل الحقيقية لا من بايتات التورنت: كانت «كل 8MB = 100%» فتقف عند
     * سقف 97% ثوانيَ والمشغّل ما زال ينتظر قطعته. 100% = أول صورة على الشاشة (finish).
     * بيانات التورنت 15% · أول قطعة 35% · المسارات معروفة 60% · ثم ما خُزّن نحو حد البدء (1.5 ث) حتى 95%.
     * بين مرحلتين زحف بطيء لا يبلغ المرحلة التالية، فلا تتجمد الشاشة ولا تَعِد بما لم يحدث.
     */
    private fun startupMilestone(): Pair<Float, Float> {
        val torrent = current?.url?.startsWith("vantara-torrent:") == true
        val t = if (torrent) torrentStats() else null
        val tracks = ::player.isInitialized && (player.videoFormat != null || !player.currentTracks.isEmpty)
        if (tracks) {
            val buffered = if (::player.isInitialized) player.totalBufferedDuration.coerceAtLeast(0) else 0L
            return 0.60f + 0.35f * (buffered / 1500f).coerceAtMost(1f) to 0.97f
        }
        if (!torrent) return 0.15f to 0.57f
        if ((t?.firstPieceAt ?: 0L) > 0) return 0.35f to 0.57f
        if (t?.metadata == true) return 0.15f to 0.32f
        return 0.04f to 0.12f
    }

    private val stageTick = object : Runnable {
        override fun run() {
            if (!::stage.isInitialized || stage.visibility != View.VISIBLE) return
            if (!firstFrameShown) {
                val (floor, ceiling) = startupMilestone()
                val now = System.currentTimeMillis()
                if (floor > stageFloor) { stageFloor = floor; stageFloorAt = now }
                val creep = (ceiling - stageFloor) * (1f - kotlin.math.exp(-(now - stageFloorAt) / 6000f))
                stage.advance(maxOf(floor, stageFloor + creep))
            } else {
                val elapsed = System.currentTimeMillis() - stageShownAt
                val time = (elapsed / 12000f).coerceAtMost(1f) * 0.33f
                val ahead = if (::player.isInitialized && player.bufferedPosition > player.currentPosition) (player.bufferedPosition - player.currentPosition) / 2500f else 0f
                stage.advance(maxOf(time, ahead))
            }
            main.postDelayed(this, 200)
        }
    }

    private fun buildUi() {
        root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            layoutDirection = View.LAYOUT_DIRECTION_LTR
        }
        video = PlayerView(this).apply {
            player = this@PlayerActivity.player
            useController = false
            setShutterBackgroundColor(Color.BLACK)
            resizeMode = if (fill) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT
        }
        root.addView(video, match())
        video.subtitleView?.visibility = View.GONE
        subsView = SubtitleView(this).apply { maxWidth = (resources.displayMetrics.widthPixels * 0.86f).toInt() }
        root.addView(subsView, SubtitleView.params())
        applySubtitleStyle()

        val gestures = View(this)
        gestures.setOnTouchListener(Gestures())
        root.addView(gestures, match())

        seekLeft = seekBadge()
        seekRight = seekBadge()
        root.addView(seekLeft, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL or Gravity.LEFT).apply { leftMargin = dp(90) })
        root.addView(seekRight, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL or Gravity.RIGHT).apply { rightMargin = dp(90) })

        levelIcon = ImageView(this)
        levelText = label("", 18f, Color.WHITE, bold = true).apply { setShadowLayer(10f, 0f, 1f, Color.BLACK) }
        level = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            visibility = View.GONE
            addView(levelIcon, LinearLayout.LayoutParams(dp(28), dp(28)))
            addView(levelText, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(10) })
        }
        root.addView(level, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL or Gravity.LEFT).apply { leftMargin = dp(120) })

        spinner = ProgressBar(this).apply {
            isIndeterminate = true
            indeterminateTintList = android.content.res.ColorStateList.valueOf(Tone.ACCENT)
            visibility = View.GONE
        }
        root.addView(spinner, FrameLayout.LayoutParams(dp(46), dp(46), Gravity.CENTER))
        stage = LoadingStage(this, launch.title)
        root.addView(stage, match())
        val wide = resources.displayMetrics.widthPixels.coerceAtLeast(resources.displayMetrics.heightPixels)
        // الخلفية العريضة نفسها التي تعرضها صفحة العمل؛ الغلاف الطولي مكبّرًا لا يُستعمل بديلًا
        stageImages.load(launch.backdrop, wide) { bmp -> if (bmp != null) { stage.setBackdrop(bmp); if (::seekPreview.isInitialized) seekPreview.fallbackArt = bmp else previewArt = bmp } }
        stageImages.load(launch.logo, dp(520)) { bmp -> if (bmp != null) stage.setLogo(bmp) }

        momentHandoff?.still?.let { still ->
            momentCover = ImageView(this).apply { setImageBitmap(still); scaleType = ImageView.ScaleType.FIT_CENTER; setBackgroundColor(Color.BLACK) }
            root.addView(momentCover, match())
        }
        controls = FrameLayout(this)
        buildTop()
        buildBottom()
        root.addView(controls, match())
        seekPreview = SeekPreview(this, main)
        seekPreview.fallbackArt = previewArt
        // سطح مشغّل المعاينة خلف الفيديو (لا يُرى، لكنه يُرسم فتُقرأ صوره)
        root.addView(seekPreview.probe, 0, seekPreview.probeSize)
        root.addView(seekPreview.view, FrameLayout.LayoutParams(dp(176), dp(99), Gravity.TOP or Gravity.LEFT))

        skipButton = SkipPill(this).apply {
            text = "تخطَّ المقدمة"
            contentDescription = "تخطي المقدمة"
            visibility = View.GONE
            setOnClickListener {
                IntroSkip.active(skipState.result?.timings ?: IntroSkip.Timings(), position())?.let(::skipSegment)
                visibility = View.GONE
            }
        }
        root.addView(skipButton, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44), Gravity.RIGHT or Gravity.BOTTOM).apply {
            rightMargin = dp(22)
            bottomMargin = dp(112)
        })

        pill = label("", 13.5f, Color.WHITE, bold = true).apply {
            setPadding(dp(16), dp(9), dp(16), dp(9))
            background = rounded(Tone.alpha(Tone.SURFACE, 0xD9), dp(20).toFloat(), dp(1), Tone.LINE)
            textDirection = View.TEXT_DIRECTION_RTL
            alpha = 0f
            visibility = View.GONE
        }
        root.addView(pill, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(84) })

        unlockButton = lockOverlay { setLocked(false) }.apply { visibility = View.GONE }
        root.addView(unlockButton, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))

        netChip = label("", 11.5f, Color.WHITE, bold = true).apply {
            setPadding(dp(10), dp(5), dp(10), dp(5))
            background = rounded(Tone.alpha(Tone.SURFACE, 0xC0), dp(12).toFloat())
            visibility = View.GONE
        }
        root.addView(netChip, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.LEFT).apply { topMargin = dp(18); leftMargin = dp(22) })
        // قرار المالك (14 نوفمبر): قياس الشبكة جزء طبيعي من المشغل، لا يتبع «إظهار التشخيص»؛ مفتاحه في لوحة الشبكة
        if (play.net) { netChip?.visibility = View.VISIBLE; main.post(netTick) }

        sheet = VSheet(root)
        sheet.onClose = {
            if (openSheet == SheetKind.TOGETHER) together?.panelClosed()
            // سُئل عن الصوت فاختار أو أغلق الورقة: الفيديو يكمل
            if (askingAudio && openSheet == SheetKind.AUDIO) { askingAudio = false; setPlayingQuietly(true) }
            openSheet = null
            if (player.isPlaying) scheduleHide()
        }
        setContentView(root)
        setControls(true)
    }

    private fun buildTop() {
        val shade = View(this).apply {
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xB3000000.toInt(), 0x00000000))
        }
        controls.addView(shade, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(120), Gravity.TOP))
        // الشريط العلوي بالعربية: الرجوع والعنوان يمينًا، الأدوات يسارًا
        val top = LinearLayout(this).also { topBar = it }.apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setPadding(dp(20), dp(14), dp(20), 0)
        }
        top.addView(iconButton(Glyph.Kind.BACK, desc = "رجوع") { if (together != null) confirmExitRoom() else finish() }.apply { glassCircle() })
        titleView = label("", 18f, Color.WHITE, bold = true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; textDirection = View.TEXT_DIRECTION_ANY_RTL }
        episodeView = label("", 13.5f, 0xFFD6D6D6.toInt(), bold = true).apply { setPadding(0, dp(2), 0, 0) }
        top.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(8), 0, dp(8), 0)
            addView(titleView)
            addView(episodeView)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        // أدوات الترويسة في مجموعة واحدة: في Glass كبسولة زجاجية، وفي المظهر الحالي التخطيط نفسه بلا خلفية
        val tools = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        tools.addView(iconButton(Glyph.Kind.CAMERA, desc = "أرسل هذه اللحظة") { openClip() })
        fitButton = iconButton(if (fill) Glyph.Kind.FIT else Glyph.Kind.FILL, desc = "ملء الشاشة / ملاءمة") { toggleFit() }
        tools.addView(fitButton)
        tools.addView(iconButton(Glyph.Kind.MORE, desc = "المزيد") { showMore() })
        tools.glassGroup()
        top.addView(tools)
        controls.addView(top, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP))
    }

    private fun buildBottom() {
        val shade = View(this).apply {
            background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(0xCC000000.toInt(), 0x00000000))
        }
        controls.addView(shade, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(170), Gravity.BOTTOM))
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), 0, dp(22), dp(10))
        }
        bottomCol = col
        // شريط الوقت من اليسار لليمين: المنقضي يسارًا والمتبقي (سالبًا) يمينًا
        val times = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        fun clockLabel() = label("0:00", 13f, 0xFFE6E6E6.toInt(), bold = true).apply {
            gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; textDirection = View.TEXT_DIRECTION_LTR; minWidth = dp(48)
        }
        timeNow = clockLabel()
        timeTotal = clockLabel()
        bar = TimeBar(this).apply {
            // أثناء السحب لا تختفي الأدوات أبدًا (كان مؤقت آخر يخفيها فيبقى مربع المعاينة وحده وسط الشاشة)
            onDragState = { dragging ->
                scrubbing = dragging
                // أزرار المنتصف تختفي أثناء السحب فتظهر المعاينة والصورة وحدهما
                centerRow.animate().alpha(if (dragging) 0f else 1f).setDuration(120).start()
                if (dragging) main.removeCallbacks(hideControls) else { seekPreview.hide(); scheduleHide() }
            }
            onScrub = { ms -> timeNow.text = ClipMath.clock(ms); showSeekPreview(ms) }
            onSeek = { ms -> player.seekTo(ms) }
        }
        times.addView(timeNow)
        times.addView(bar, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        times.addView(timeTotal)
        col.addView(times, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // ±10 والتشغيل في منتصف الشاشة (قرار المالك، 14 نوفمبر)، بلا دوائر: الأيقونة بحدّ داكن يقرأها على أي مشهد
        val center = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        centerRow = center
        fun seekButton(dir: Int): ImageView {
            var button: ImageView? = null
            return iconButton(if (dir < 0) Glyph.Kind.REWIND10 else Glyph.Kind.FORWARD10, iconDp = 44, boxDp = 64, desc = if (dir < 0) "رجوع ${play.skip} ثانية" else "تقديم ${play.skip} ثانية") {
                seekBy(dir)
                flashSeek(dir, play.skip)
                button?.let { b -> b.animate().rotation(dir * 90f).setDuration(140).withEndAction { b.animate().rotation(0f).setDuration(220).start() }.start() }
            }.apply { setImageDrawable(Glyph(if (dir < 0) Glyph.Kind.REWIND10 else Glyph.Kind.FORWARD10, seconds = play.skip)); glassCircle(ring = true) }.also { button = it }
        }
        center.addView(seekButton(-1))
        playButton = iconButton(Glyph.Kind.PAUSE, iconDp = 56, boxDp = 80, desc = "إيقاف مؤقت") { togglePlay() }.apply {
            setImageDrawable(playMorph)
            glassCircle(ring = true)
        }
        center.addView(playButton, LinearLayout.LayoutParams(dp(80), dp(80)).apply { leftMargin = dp(44); rightMargin = dp(44) })
        center.addView(seekButton(1))
        controls.addView(center, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))

        // الصف السفلي بأسماء: أدوات الصورة يمينًا، والحلقات والسيرفرات يسارًا
        val row = FrameLayout(this)
        val names = resources.displayMetrics.let { maxOf(it.widthPixels, it.heightPixels) / it.density } >= 700
        val right = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; layoutDirection = View.LAYOUT_DIRECTION_RTL; gravity = Gravity.CENTER_VERTICAL }
        qualityLabel = label("HD", 11f, 0xFF0A0A0A.toInt(), bold = true).apply {
            background = rounded(0xFFF2F2F2.toInt(), dp(6).toFloat())
            textDirection = View.TEXT_DIRECTION_LTR
            setPadding(dp(6), dp(2), dp(6), dp(2))
        }
        right.addView(actionItem(null, "الجودة", names, badge = qualityLabel) { showQuality() })
        right.addView(actionItem(Glyph.Kind.SUBTITLES, "الترجمة", names) { showSubtitles() })
        right.addView(actionItem(Glyph.Kind.AUDIO, "الصوت", names) { showAudio() })
        right.addView(actionItem(Glyph.Kind.SPEED, "السرعة", names) { showSpeed() })
        right.addView(actionItem(Glyph.Kind.LOCK, "القفل", names) { setLocked(true) })
        right.glassGroup()
        val left = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; layoutDirection = View.LAYOUT_DIRECTION_RTL; gravity = Gravity.CENTER_VERTICAL }
        left.addView(actionItem(Glyph.Kind.SERVERS, "السيرفرات", names) { showServers() })
        left.addView(actionItem(Glyph.Kind.EPISODES, "الحلقات", names) { showEpisodes() })
        nextButton = actionItem(Glyph.Kind.NEXT, "التالية", names) { switchEpisode(episodeInt() + 1) }.apply { contentDescription = "الحلقة التالية" }
        left.addView(nextButton)
        left.glassGroup()
        row.addView(left, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.LEFT or Gravity.CENTER_VERTICAL))
        row.addView(right, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.RIGHT or Gravity.CENTER_VERTICAL))
        col.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)))
        controls.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
    }

    /** «+10 ث» بجانب الحافة التي قفزت إليها، وتتلاشى. */
    private fun flashSeek(side: Int, seconds: Int) {
        val badge = if (side > 0) seekRight else seekLeft
        (if (side > 0) seekLeft else seekRight).visibility = View.GONE
        badge.text = if (side > 0) "+$seconds ث" else "−$seconds ث"
        badge.animate().cancel()
        badge.visibility = View.VISIBLE
        badge.alpha = 1f
        badge.animate().alpha(0f).setStartDelay(STREAK_MS).setDuration(200).withEndAction { badge.visibility = View.GONE }.start()
    }

    private fun match() = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

    private fun seekBadge() = label("", 15f, Color.WHITE, bold = true).apply {
        gravity = Gravity.CENTER
        textAlignment = View.TEXT_ALIGNMENT_CENTER
        setPadding(dp(18), dp(12), dp(18), dp(12))
        background = rounded(Tone.alpha(Tone.SURFACE, 0x80), dp(30).toFloat())
        visibility = View.GONE
    }

    fun pillButton(text: String, primary: Boolean, onClick: () -> Unit): TextView = label(text, 13.5f, if (primary) Tone.ON_ACCENT else Color.WHITE, bold = true).apply {
        gravity = Gravity.CENTER
        textAlignment = View.TEXT_ALIGNMENT_CENTER
        minHeight = dp(40)
        setPadding(dp(16), 0, dp(16), 0)
        background = pressable(if (primary) Tone.ACCENT else Tone.SURFACE_3, dp(20).toFloat())
        setOnClickListener { onClick() }
    }

    private fun updateTime() {
        if (!::bar.isInitialized) return
        val d = player.duration.takeIf { it > 0 } ?: 0
        bar.durationMs = d
        bar.positionMs = position()
        bar.bufferedMs = player.bufferedPosition
        timeNow.text = ClipMath.clock(position())
        timeTotal.text = if (d > 0) "-" + ClipMath.clock((d - position()).coerceAtLeast(0)) else "--:--"
        val cuts = skipState.result?.timings
        bar.marks = listOfNotNull(cuts?.opening?.startMs, cuts?.opening?.endMs, cuts?.ending?.startMs, cuts?.ending?.endMs)
        if (::seekPreview.isInitialized) {
            val playing = player.isPlaying && firstFrameShown
            if (playing) seekPreview.aspect(player.videoSize.width, player.videoSize.height)
            // لوحة القصة فقط والمشاهدة مستقرة: تعمل، وقدّامها 8 ث مخزنة على الأقل، وليست قصاصة
            val healthy = playing && clip == null && player.bufferedPosition - player.currentPosition >= 8_000L
            seekPreview.tick(video.videoSurfaceView, position(), d, playing, healthy)
        }
    }

    /** مربع المعاينة فوق مقبض الشريط (إحداثيات الجذر). */
    private fun showSeekPreview(ms: Long) {
        if (!::seekPreview.isInitialized || bar.durationMs <= 0) return
        val at = IntArray(2); val base = IntArray(2)
        bar.getLocationInWindow(at); root.getLocationInWindow(base)
        val pad = dp(10).toFloat()
        val x = at[0] - base[0] + pad + (bar.width - pad * 2) * (ms.toFloat() / bar.durationMs).coerceIn(0f, 1f)
        // فوق صف الوقت لا فوق الشريط مباشرة: المربع لا يغطي «الوقت الحالي» ولا «المدة»
        val clock = IntArray(2); timeNow.getLocationInWindow(clock)
        seekPreview.show(ms, x, minOf(at[1], clock[1]).toFloat() - base[1], root.width)
    }

    private fun updateQualityLabel() {
        val h = player.videoFormat?.height?.takeIf { it > 0 } ?: current?.quality?.takeIf { it > 0 }
        qualityLabel.text = h?.let { "${it}p" } ?: "HD"
    }

    private var scrubbing = false

    private fun setControls(show: Boolean) {
        if (!show && scrubbing) return
        if (!show && ::seekPreview.isInitialized) seekPreview.hide()
        if (locked || clip != null) {
            controls.visibility = View.GONE
            return
        }
        main.removeCallbacks(hideControls)
        // الترجمة ترتفع فوق شريط التحكم حين يظهر فلا يغطيها
        if (::subsView.isInitialized) subsView.animate().translationY(if (show) -dp(78).toFloat() else 0f).setDuration(180).start()
        // الأدوات تظهر 200ms، والأعلى والأسفل ينزلقان 8dp من حافتيهما (MOTION.ar.md)
        val slide = dp(8).toFloat()
        if (show) {
            if (!controlsShown()) { topBar.translationY = -slide; bottomCol.translationY = slide }
            controls.visibility = View.VISIBLE
            controls.animate().alpha(1f).setDuration(200).start()
            topBar.animate().translationY(0f).setDuration(200).start()
            bottomCol.animate().translationY(0f).setDuration(200).start()
            updateTime()
            scheduleHide()
        } else {
            controls.animate().alpha(0f).setDuration(200).withEndAction { if (controls.alpha == 0f) controls.visibility = View.GONE }.start()
            topBar.animate().translationY(-slide).setDuration(200).start()
            bottomCol.animate().translationY(slide).setDuration(200).start()
        }
    }

    private fun scheduleHide() {
        main.removeCallbacks(hideControls)
        if (openSheet != null || scrubbing) return
        if (player.isPlaying) main.postDelayed(hideControls, HIDE_AFTER_MS)
        // إيقاف مقصود (لا تحميل ولا نهاية): الأدوات تختفي بعد 5 ث بلا لمس
        else if (!player.playWhenReady && player.playbackState == Player.STATE_READY) main.postDelayed(hideControls, PAUSED_HIDE_AFTER_MS)
    }

    private fun controlsShown() = controls.visibility == View.VISIBLE && controls.alpha > 0.5f

    private fun clearSkipTimings() {
        skipRequest?.cancel()
        skipRequest = null
        skipState.clear()
        autoSkip.reset()
        if (::skipButton.isInitialized) skipButton.visibility = View.GONE
    }

    /** Independent of playback startup; stale timings never follow a server/episode switch. */
    private fun maybeLoadSkips(force: Boolean = false) {
        val duration = player.duration.takeIf { it > 0 } ?: return
        val candidate = current ?: return
        if (!reportedStart) return
        val key = "$sessionId|${launch.animeId}|${launch.malId}|$episode|${candidate.id}"
        val token = skipState.begin(key, duration, force) ?: return
        skipRequest?.cancel()
        skipRequest = scope.launch {
            val found = skipRepository.load(launch.animeId.toIntOrNull(), launch.malId, episode, duration, force)
            if (skipState.complete(token, found) && openSheet == SheetKind.SKIPS) sheet.refresh()
        }
    }

    private fun skipStatusText(): String {
        if (skipState.pending) return "جارٍ جلب توقيت الحلقة…"
        if (skipState.cooldownLeftMs > 0) return "خدمة التوقيت تطلب الانتظار قليلًا قبل إعادة الجلب"
        val result = skipState.result ?: return "يبدأ الجلب مع تشغيل الفيديو"
        return when (result.status) {
            SkipRepository.Status.READY -> listOfNotNull(
                result.timings.opening?.let { "المقدمة ${ClipMath.clock(it.startMs)}–${ClipMath.clock(it.endMs)}" },
                result.timings.ending?.let { "النهاية ${ClipMath.clock(it.startMs)}–${ClipMath.clock(it.endMs)}" },
            ).joinToString(" · ")
            SkipRepository.Status.NOT_FOUND -> "لم يُسجّل توقيت لهذه الحلقة بعد"
            SkipRepository.Status.UNMATCHED -> "التوقيت الموجود لا يطابق نسخة الفيديو"
            SkipRepository.Status.MISSING_ID -> "تعذّر مطابقة معرّف الأنمي"
            SkipRepository.Status.FAILED -> "تعذّر الاتصال بخدمة التوقيت. يمكنك إعادة المحاولة"
            SkipRepository.Status.SPECIAL -> "هذه الحلقة الخاصة تحتاج توقيتًا مستقلًا"
        }
    }

    private fun showSkips() {
        open(SheetKind.SKIPS, "تخطي المقدمة والنهاية") { body ->
            body.addView(sectionLabel("المقدمة"))
            body.addView(segments(skipChoices.map { it.second }, skipChoices.indexOfFirst { it.first == play.intro }) { pick -> setPlay("play.intro", skipChoices[pick].first) { it.copy(intro = skipChoices[pick].first) }; sheet.refresh() })
            body.addView(sectionLabel("النهاية"))
            body.addView(segments(skipChoices.map { it.second }, skipChoices.indexOfFirst { it.first == play.outro }) { pick -> setPlay("play.outro", skipChoices[pick].first) { it.copy(outro = skipChoices[pick].first) }; sheet.refresh() })
            body.addView(sheetRow("توقيت هذه الحلقة", skipStatusText()))
            body.addView(sheetRow("إعادة جلب التوقيت", if (skipState.pending) "جارٍ الجلب…" else "جرّب مجددًا بعد عودة الاتصال") {
                maybeLoadSkips(force = true)
                sheet.refresh()
            }.apply { isEnabled = !skipState.pending })
        }
    }

    private fun togglePlay() {
        // يعيد هذه الحلقة: العدّاد لا ينقله إلى التالية وهو يشاهد
        // وبعد النهاية يبقى playWhenReady مرفوعًا، فقلبه كان يرجع للبداية ثم يقف
        if (player.playbackState == Player.STATE_ENDED) { cancelCountdown(); player.seekTo(0); player.playWhenReady = true }
        else player.playWhenReady = !player.playWhenReady
        setControls(true)
    }

    private fun seekBy(dir: Int) {
        val d = player.duration.takeIf { it > 0 } ?: Long.MAX_VALUE
        player.seekTo((position() + dir * play.skip * 1000L).coerceIn(0, d))
        updateTime()
        if (controlsShown()) scheduleHide()
    }

    private fun toggleFit() {
        fill = !fill
        setPlay("play.fill", fill) { it.copy(fill = fill) }
        video.resizeMode = if (fill) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT
        fitButton.setImageDrawable(Glyph(if (fill) Glyph.Kind.FIT else Glyph.Kind.FILL, Color.WHITE))
        message(if (fill) "ملء الشاشة" else "ملاءمة الشاشة")
        scheduleHide()
    }

    private fun setLocked(on: Boolean) {
        locked = on
        if (on) {
            sheet.close(animated = false)
            controls.visibility = View.GONE
            flashUnlock()
        } else {
            unlockButton.visibility = View.GONE
            setControls(true)
        }
    }

    private val hideUnlock = Runnable { unlockButton.visibility = View.GONE }

    private fun flashUnlock() {
        unlockButton.visibility = View.VISIBLE
        main.removeCallbacks(hideUnlock)
        main.postDelayed(hideUnlock, 2500)
    }

    /** رسالة عابرة أعلى الشاشة؛ لا نص تقني دائم. */
    fun message(text: String, long: Boolean = false) {
        pill.text = text
        // فوق كل الطبقات: غرفة المشاهدة معًا طبقة معتمة تُضاف بعد الرسالة، فكانت رسائلها تُرسم تحتها ولا تُرى
        pill.bringToFront()
        pill.visibility = View.VISIBLE
        pill.animate().cancel()
        pill.animate().alpha(1f).setDuration(150).start()
        main.removeCallbacks(hidePill)
        main.postDelayed(hidePill, if (long) 6000 else 2200)
    }

    private val hidePill = Runnable {
        pill.animate().alpha(0f).setDuration(250).withEndAction { pill.visibility = View.GONE }.start()
    }

    private fun showError(text: String) {
        hideError()
        loading(false)
        if (::stage.isInitialized) stage.hideNow()
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            background = rounded(Tone.alpha(Tone.SURFACE, 0xF2), dp(22).toFloat(), dp(1), Tone.LINE)
            setPadding(dp(24), dp(22), dp(24), dp(20))
            swallowTouches()
        }
        card.addView(label(text, 16f, Tone.TEXT, bold = true).apply { gravity = Gravity.CENTER })
        card.addView(label("جرّب سيرفرًا آخر أو أعد المحاولة بعد قليل", 13f, Tone.TEXT_3).apply { gravity = Gravity.CENTER; setPadding(0, dp(8), 0, dp(16)) })
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
        if (prep != null) row.addView(pillButton("السيرفرات", primary = true) { showServers() })
        row.addView(View(this), LinearLayout.LayoutParams(dp(8), 1))
        if (copies.isNotEmpty() || engine.addonProviders(sessionId).isNotEmpty()) row.addView(pillButton("إعادة المحاولة", primary = false) { switchEpisode(episodeInt()) })
        row.addView(View(this), LinearLayout.LayoutParams(dp(8), 1))
        row.addView(pillButton("رجوع", primary = false) { finish() })
        card.addView(row)
        root.addView(card, root.indexOfChild(controls), FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        errorCard = card
        setControls(true)
    }

    private fun hideError() {
        errorCard?.let(root::removeView)
        errorCard = null
    }

    // ───────────── الأوراق ─────────────

    private fun open(kind: SheetKind, title: String, subtitle: String? = null, split: Boolean = false, build: (LinearLayout) -> Unit) {
        main.removeCallbacks(hideControls)
        openSheet = kind
        // اللوحة من جهة زرها: أزرار اليمين (الجودة والترجمة والمسارات والسرعة) يمين، وأزرار اليسار يسار
        val left = kind == SheetKind.SERVERS || kind == SheetKind.EPISODES || kind == SheetKind.MORE || kind == SheetKind.SKIPS || kind == SheetKind.NEXT || kind == SheetKind.SLEEP || kind == SheetKind.NETWORK || kind == SheetKind.FRIENDS
        val fit = kind == SheetKind.QUALITY || kind == SheetKind.AUDIO || kind == SheetKind.SPEED
        sheet.open(title, subtitle, left = left, fit = fit, split = split, build = build)
        openSheet = kind
    }

    /** نفس نموذج ورقة الواجهة: رموز لا أسماء، مجمّعة بالجودة، بحالتها الآن. */
    // ورقة السيرفرات: «الجودة» و«المصدر» شرائح في سطر لكلٍّ (طلب المالك 15 نوفمبر: التصفيتان)، وبطاقة لكل سيرفر
    // (طلب المالك 13 ديسمبر: تصميم عصري بلا لقلقة). ترتيب الصفوف يثبت ما دامت الورقة مفتوحة: ما يصل يُضاف في الآخر،
    // وما تتغيّر حالته يتغيّر في مكانه. الاختيار يبقى مع كل تحديث.
    private var serverQuality: Int? = null
    private var serverSource: String? = null
    private val serverOrder = LinkedHashMap<String, Int>()
    private val chipScroll = HashMap<String, Int>()
    private fun sourceOf(r: Route) = r.sourceName?.takeIf { it.isNotBlank() } ?: r.server.ifBlank { r.code }

    /** سطر شرائح يُمرَّر أفقيًا: المختارة بيضاء. موضع تمريره يبقى مع التحديث. */
    private fun chips(key: String, caption: String, names: List<String>, selected: Int, onPick: (Int) -> Unit): View {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        names.forEachIndexed { i, name ->
            val on = i == selected
            row.addView(label("\u2068$name\u2069", 12.5f, if (on) 0xFF0A0A0A.toInt() else 0xFFCFCFCF.toInt(), bold = true).apply {
                maxLines = 1
                minHeight = dp(30)
                gravity = Gravity.CENTER
                setPadding(dp(12), 0, dp(12), 0)
                isSelected = on
                contentDescription = "$caption: $name"
                background = pressable(if (on) 0xFFF2F2F2.toInt() else 0xFF1A1A1A.toInt(), dp(15).toFloat())
                setOnClickListener { onPick(i) }
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(6) })
        }
        return android.widget.HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            addView(row)
            val x = chipScroll[key] ?: 0
            if (x != 0) post { scrollTo(x, 0) }
            setOnScrollChangeListener { _, sx, _, _, _ -> chipScroll[key] = sx }
        }
    }

    private fun serverFilters(body: LinearLayout, routes: List<Route>): List<Route> {
        val live = routes.filter { it.state != RouteState.UNAVAILABLE }
        val qualities = live.mapNotNull { RouteGroups.bucket(it.quality) }.distinct().sortedDescending()
        val sources = live.map { sourceOf(it) }.distinct()
        if (serverQuality != null && serverQuality !in qualities) serverQuality = null
        if (serverSource != null && serverSource !in sources) serverSource = null
        fun line(view: View) = body.addView(view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(6) })
        // اختيار تصفية يعيد الترتيب (فعل المستخدم)، ووصول السيرفرات لا يعيده
        if (qualities.size > 1) line(chips("q", "الجودة", listOf("كل الجودات") + qualities.map { "${it}p" }, serverQuality?.let { qualities.indexOf(it) + 1 } ?: 0) { i ->
            serverQuality = qualities.getOrNull(i - 1); serverOrder.clear(); sheet.refresh()
        })
        if (sources.size > 1) line(chips("s", "المصدر", listOf("كل المصادر") + sources, serverSource?.let { sources.indexOf(it) + 1 } ?: 0) { i ->
            serverSource = sources.getOrNull(i - 1); serverOrder.clear(); sheet.refresh()
        })
        return routes.filter { r -> (serverQuality == null || RouteGroups.bucket(r.quality) == serverQuality) && (serverSource == null || sourceOf(r) == serverSource) }
    }

    private fun showServers() {
        val p = prep ?: return message("السيرفرات غير متاحة لهذه الجلسة")
        engine.completePreparation(sessionId)
        serverOrder.clear()
        chipScroll.clear()
        open(SheetKind.SERVERS, "السيرفرات", episodeLabel()) { body ->
            val filters = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            val routes = serverFilters(filters, p.routes())
            val currentRoute = current?.let { p.routeOf(it.id)?.id }
            val ready = routes.count { it.state == RouteState.READY }
            val status = when {
                !p.done -> "يتجهّز… $ready جاهز حتى الآن"
                ready == 0 -> "لم يجهز أي سيرفر لهذه الحلقة"
                else -> "$ready سيرفر جاهز"
            }
            val torrentIds = routes.filter { r -> r.candidates.any { id -> p.candidate(id)?.url?.startsWith("vantara-torrent:") == true } }.map { it.id }.toSet()
            // «مقترح» على صف ما سيشغّله «شغّل الأفضل» (نفس علامة الكمبيوتر)
            val best = p.best(preferCode)
            val suggested = best?.let { p.routeOf(it.id)?.id }
            // «شغّل الأفضل» أولًا (تصميم المشغّل) ومعه ما سيشغّله فعلًا (الجودة والمصدر والحجم)
            val go = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(48)
                setPadding(dp(10), dp(6), dp(10), dp(6))
                background = pressable(0xFFF2F2F2.toInt(), dp(14).toFloat())
                contentDescription = "شغّل الأفضل"
                addView(label("▶", 14f, Color.WHITE, bold = true).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; background = rounded(0xFF0A0A0A.toInt(), dp(18).toFloat()) }, LinearLayout.LayoutParams(dp(32), dp(32)))
                val texts = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(12), 0, dp(4), 0) }
                texts.addView(label("شغّل الأفضل", 15.5f, 0xFF0A0A0A.toInt(), bold = true))
                best?.let { c ->
                    val bits = listOfNotNull(c.quality?.takeIf { it > 0 }?.let { "${it}p" }, c.sourceName.takeIf { it.isNotBlank() }, c.videoSize?.takeIf { it > 0 }?.let { "${it / 1_048_576} MB" })
                    if (bits.isNotEmpty()) texts.addView(label("\u2068${bits.joinToString(" · ")}\u2069", 12f, 0xB30A0A0A.toInt(), bold = true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
                }
                addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                setOnClickListener { playBest() }
            }
            body.addView(go, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(2) })
            body.addView(filters, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
            // سطر الحالة حين يقول شيئًا: ما زال يتجهّز أو لا شيء جاهز
            if (!p.done || ready == 0) body.addView(label(status, 12f, Tone.TEXT_3).apply { setPadding(dp(4), 0, dp(4), dp(6)) })
            fun rank(r: Route) = when { r.id == currentRoute -> -1; r.state == RouteState.READY -> 0; r.state == RouteState.RESOLVING -> 1; else -> 2 }
            routes.filter { it.id !in serverOrder }
                .sortedWith(compareBy<Route> { rank(it) }.thenByDescending { it.quality ?: 0 })
                .forEach { serverOrder[it.id] = serverOrder.size }
            val (dead, live) = routes.sortedBy { serverOrder[it.id] }.partition { it.state == RouteState.UNAVAILABLE && it.id != currentRoute }
            fun add(r: Route) = body.addView(
                routeRow(r, r.id == currentRoute, suggested = r.id == suggested, torrent = r.id in torrentIds).apply { tag = "route:${r.id}" },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(5) },
            )
            live.forEach(::add)
            if (dead.isNotEmpty()) {
                body.addView(label("غير متاح الآن  ${dead.size}", 13f, 0xFF8A8A8A.toInt(), bold = true).apply { setPadding(dp(4), dp(10), dp(4), dp(8)) })
                dead.forEach(::add)
            }
        }
    }

    /** بطاقة سيرفر: الجودة في مربعها، ثم الاسم وما يميّزه، ثم حالته. */
    private fun routeRow(r: Route, isCurrent: Boolean, suggested: Boolean = false, torrent: Boolean = false): View {
        val (text, color, pulse) = when {
            isCurrent -> Triple(if (reportedStart) "يعمل الآن" else "يبدأ…", Tone.OK, !reportedStart)
            r.state == RouteState.RESOLVING -> Triple("يتجهّز…", Tone.WARN, true)
            r.state == RouteState.READY -> Triple("جاهز", Tone.OK, false)
            r.state == RouteState.FAILED -> Triple("فشل التشغيل", Tone.BAD, false)
            else -> Triple("غير متاح", Tone.TEXT_4, false)
        }
        val playable = !isCurrent && r.state == RouteState.READY
        val dim = r.state == RouteState.UNAVAILABLE || r.state == RouteState.RESOLVING
        val title = r.sourceName?.takeIf { it.isNotBlank() } ?: r.server.ifBlank { r.code }
        // ما يميّز هذا السيرفر عن جاره: وصف المصدر (الحجم والترميز والبذور للتورنت)، وإلا اسم الخادم ورمزه
        // التورنت: عدد المشاركين في مؤشر السرب يسار الصف (مثل الكمبيوتر) لا في سطر الوصف
        val seeds = if (torrent) SeedMeter.seeders(r.label) else null
        val detail = (r.label?.takeIf { it.isNotBlank() && it != title }?.let { if (seeds != null) it.replace(Regex("\\s*·?\\s*👤\\s*[0-9][0-9.,]*\\s*[kK]?"), "").trim() else it }
            ?: listOf(r.server.takeIf { it.isNotBlank() && it != title }, r.code.takeIf { it != title }).filterNotNull().joinToString(" · "))
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(56)
            setPadding(dp(8), dp(7), dp(12), dp(7))
            val fill = if (isCurrent) 0xFF1F1F1F.toInt() else 0xFF151515.toInt()
            val stroke = if (isCurrent) dp(1.5f) else 0
            background = if (playable) pressable(fill, dp(16).toFloat()) else rounded(fill, dp(16).toFloat(), stroke, 0xFFF2F2F2.toInt())
            alpha = if (dim) 0.6f else 1f
            val quality = r.quality?.takeIf { it > 0 }
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                background = rounded(if (isCurrent) 0xFFF2F2F2.toInt() else 0xFF232323.toInt(), dp(11).toFloat())
                val ink = if (isCurrent) 0xFF0A0A0A.toInt() else Color.WHITE
                addView(label(quality?.toString() ?: "—", 14f, ink, bold = true).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; textDirection = View.TEXT_DIRECTION_LTR })
                if (quality != null) addView(label(if (quality >= 2160) "4K" else if (quality >= 1080) "FHD" else if (quality >= 720) "HD" else "SD", 9.5f, if (isCurrent) 0x990A0A0A.toInt() else 0xFF8A8A8A.toInt(), bold = true).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER })
            }, LinearLayout.LayoutParams(dp(44), dp(42)))
            val texts = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
            val top = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            top.addView(label("\u2068$title\u2069", 15f, Color.WHITE, bold = true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val mark = when { r.variant == Variant.DUB -> "مدبلج"; isCurrent -> null; r.code == preferCode -> "آخر اختيار"; suggested -> "مقترح"; else -> null }
            if (mark != null) top.addView(chip(mark, Color.WHITE, 0xFF2A2A2A.toInt()), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(6) })
            texts.addView(top)
            // السطر الثاني: الحالة حين تحتاج كلامًا (ملوّنة) ثم الوصف؛ «جاهز» تكفيه النقطة. كل البطاقات سطران
            val said = if (isCurrent || r.state != RouteState.READY) text else null
            val line = listOfNotNull(said, if (torrent) "تورنت" else "مباشر", detail.takeIf { it.isNotBlank() }).joinToString(" · ")
            val spanned = android.text.SpannableString(line)
            if (said != null) spanned.setSpan(android.text.style.ForegroundColorSpan(if (isCurrent) Tone.OK else color), 0, said.length, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            texts.addView(label(line, 12f, 0xFF8F8F8F.toInt()).apply { setText(spanned); maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(0, dp(2), 0, 0) })
            addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(12) })
            if (seeds != null && !isCurrent && r.state == RouteState.READY) {
                val state = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(10), 0, 0, 0) }
                state.addView(SeedMeter(context, SeedMeter.bars(seeds), SeedMeter.color(seeds)))
                state.addView(label(if (seeds >= 1000) "${"%.1f".format(seeds / 1000.0).removeSuffix(".0")}k" else "$seeds", 13f, Tone.TEXT, bold = true).apply { textDirection = View.TEXT_DIRECTION_LTR }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(7) })
                addView(state)
            } else {
                addView(StatusDot(context, color, pulse), LinearLayout.LayoutParams(dp(10), dp(10)).apply { marginStart = dp(10) })
            }
            contentDescription = "$title، $detail، $text"
            if (playable) setOnClickListener { switchTo(r) }
        }
    }

    /** صور الحلقات وعناوينها من ani.zip (نفس مصدر فن الغرفة في الويب)، تُجلب مرة للجلسة. */
    private var episodeArt: Map<Int, Pair<String?, String?>>? = null
    private var episodeArtLoading = false
    private fun fetchEpisodeArt() {
        if (episodeArt != null || episodeArtLoading) return
        val id = launch.animeId.toIntOrNull()?.takeIf { launch.section == "anime" && it > 0 } ?: return
        episodeArtLoading = true
        scope.launch {
            val map = try {
                withContext(Dispatchers.IO) {
                    runCatching {
                        network.client.newCall(Request.Builder().url("https://api.ani.zip/mappings?anilist_id=$id").build()).execute().use { res ->
                            if (!res.isSuccessful) return@use null
                            val eps = JSONObject(readBoundedUtf8(res.body, MAX_META_BYTES)).optJSONObject("episodes") ?: return@use null
                            val out = HashMap<Int, Pair<String?, String?>>()
                            for (k in eps.keys()) {
                                val n = k.toIntOrNull() ?: continue
                                val e = eps.optJSONObject(k) ?: continue
                                val t = e.optJSONObject("title")
                                val title = t?.optString("ar")?.takeIf { it.isNotBlank() } ?: t?.optString("en")?.takeIf { it.isNotBlank() }
                                out[n] = e.optString("image").takeIf { it.startsWith("https://") } to title
                            }
                            out
                        }
                    }.getOrNull()
                }
            } finally {
                episodeArtLoading = false
            }
            episodeArt = map ?: emptyMap()
            if (openSheet == SheetKind.EPISODES) sheet.refresh()
        }
    }

    /**
     * مواسم العمل في الغرفة (طلب المالك 15 نوفمبر): كل موسم في AniList عمل مستقل، فالسلسلة تُبنى بالمشي عبر
     * PREQUEL ثم SEQUEL (مسلسلات TV/ONA فقط، حتى 30 في كل اتجاه)، مرة للجلسة. نفس قاعدة `fetchSeasonChain` في الويب.
     */
    private data class SeasonEntry(val id: Int, val title: String, val episodes: Int?)
    private var seasons: List<SeasonEntry>? = null
    private var seasonsLoading = false
    private var seasonMenu = false
    private fun fetchSeasons() {
        if (seasons != null || seasonsLoading) return
        val id = launch.animeId.toIntOrNull()?.takeIf { launch.section == "anime" && it > 0 } ?: return
        seasonsLoading = true
        scope.launch {
            val list = try {
                withContext(Dispatchers.IO) { runCatching { seasonChain(id) }.getOrNull() }
            } finally {
                seasonsLoading = false
            }
            seasons = list ?: emptyList()
            if (openSheet == SheetKind.EPISODES) sheet.refresh()
        }
    }

    private fun aniMedia(id: Int): JSONObject? {
        val q = "query(\$id:Int){Media(id:\$id,type:ANIME){id format episodes title{romaji english} relations{edges{relationType node{id type format}}}}}"
        val body = JSONObject().put("query", q).put("variables", JSONObject().put("id", id)).toString().toRequestBody("application/json".toMediaType())
        return network.client.newCall(Request.Builder().url("https://graphql.anilist.co").header("Accept", "application/json").post(body).build()).execute().use { res ->
            if (!res.isSuccessful) null else JSONObject(readBoundedUtf8(res.body, MAX_META_BYTES)).optJSONObject("data")?.optJSONObject("Media")
        }
    }

    private fun seasonChain(id: Int): List<SeasonEntry> {
        val series = setOf("TV", "TV_SHORT", "ONA")
        fun entry(m: JSONObject): SeasonEntry {
            val t = m.optJSONObject("title")
            val name = listOf(t?.optString("english"), t?.optString("romaji")).firstOrNull { !it.isNullOrBlank() && it != "null" }.orEmpty()
            return SeasonEntry(m.optInt("id"), name, m.optInt("episodes").takeIf { it > 0 })
        }
        val start = aniMedia(id) ?: return emptyList()
        val seen = mutableSetOf(id)
        fun walk(relation: String): List<SeasonEntry> {
            val out = mutableListOf<SeasonEntry>()
            var cur: JSONObject = start
            for (step in 0 until 30) {
                val edges = cur.optJSONObject("relations")?.optJSONArray("edges") ?: break
                var next = 0
                for (i in 0 until edges.length()) {
                    val e = edges.optJSONObject(i) ?: continue
                    val n = e.optJSONObject("node") ?: continue
                    if (e.optString("relationType") == relation && n.optString("type") == "ANIME" && n.optString("format") in series && n.optInt("id") !in seen) { next = n.optInt("id"); break }
                }
                if (next <= 0) break
                seen += next
                cur = aniMedia(next) ?: break
                out += entry(cur)
            }
            return out
        }
        return walk("PREQUEL").reversed() + entry(start) + walk("SEQUEL")
    }

    /** زر «الموسم» المنسدل أعلى ورقة الحلقات (نفس نمط فلاتر السيرفرات)، وقائمته تفتح في مكانها: 24 موسمًا تظهر كلها. */
    private fun seasonPicker(body: LinearLayout, list: List<SeasonEntry>) {
        val curId = launch.animeId.toIntOrNull()
        val index = list.indexOfFirst { it.id == curId }
        val value = if (index >= 0) "الموسم ${index + 1}" else "الموسم"
        fun go(i: Int, season: SeasonEntry) {
            seasonMenu = false
            when {
                season.id == curId -> sheet.refresh()
                // المضيف ينقل الغرفة كلها لأول حلقة في الموسم؛ الصديق يُبلَّغ أن المضيف يختار
                together?.requestWork("anime:${season.id}", "${season.title.ifBlank { "الموسم ${i + 1}" }} — الحلقة 1") == true -> sheet.close()
                else -> { message("الغرفة تتصل… جرّب بعد لحظة"); sheet.refresh() }
            }
        }
        if (list.size <= 4) {
            body.addView(segments(list.indices.map { "الموسم ${it + 1}" }, index, big = true) { go(it, list[it]) })
            return
        }
        val open = seasonMenu
        body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(7), dp(14), dp(8))
            background = pressable(if (open) 0xFF222222.toInt() else 0xFF171717.toInt(), dp(12).toFloat(), dp(1), if (open) Tone.TEXT_3 else 0x1FFFFFFF)
            contentDescription = "الموسم: $value من ${list.size}"
            addView(label("الموسم · ${list.size} مواسم", 11.5f, Tone.TEXT_3, bold = true))
            addView(label("$value  ${if (open) "▴" else "▾"}", 14f, Tone.TEXT, bold = true))
            // فتح القائمة يعيد الورقة لأعلاها: زر «الموسم» والمواسم ظاهرة لا مخفية فوق الحلقة الحالية
            setOnClickListener { seasonMenu = !seasonMenu; sheet.refresh(); if (seasonMenu) main.post { sheet.scrollTo(0) } }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) })
        if (!open) return
        val menu = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(6), dp(6), dp(6), dp(6))
            background = rounded(0xFF171717.toInt(), dp(12).toFloat(), dp(1), 0x1FFFFFFF)
        }
        for ((i, season) in list.withIndex()) {
            val on = season.id == curId
            menu.addView(LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(48)
                setPadding(dp(12), dp(6), dp(12), dp(6))
                background = pressable(Color.TRANSPARENT, dp(10).toFloat())
                contentDescription = "الموسم ${i + 1}"
                addView(label(if (on) "✓  الموسم ${i + 1}" else "الموسم ${i + 1}", 14f, if (on) Tone.ACCENT_TEXT else Tone.TEXT, bold = true))
                val sub = listOfNotNull(season.title.takeIf { it.isNotBlank() }?.let { "\u2068$it\u2069" }, season.episodes?.let { "$it حلقة" }).joinToString(" · ")
                if (sub.isNotEmpty()) addView(label(sub, 12f, Tone.TEXT_3).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
                setOnClickListener { go(i, season) }
            })
        }
        body.addView(menu, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) })
    }

    private fun showEpisodes() {
        val total = launch.total
        if (total <= 0 || (copies.isEmpty() && launch.subtitleIdentity == null)) return message("قائمة الحلقات من صفحة الأنمي")
        fetchEpisodeArt()
        // المواسم داخل الغرفة فقط: هناك تنقل الغرفة كلها (وحدك تُختار من صفحة الأنمي)
        if (together != null) fetchSeasons()
        seasonMenu = false
        chipScroll.clear()
        // الأعمال الطويلة على دفعات من مئة: ألف صف دفعة واحدة كان يعلّق الفتح وكل تحديث
        val parts = EpisodeRanges.of(total)
        var part = EpisodeRanges.indexOf(parts, episodeInt())
        open(SheetKind.EPISODES, "الحلقات") { body ->
            seasons?.takeIf { together != null && it.size > 1 }?.let { seasonPicker(body, it) }
            val cur = episodeInt()
            if (parts.size > 1) body.addView(
                chips("eps", "الحلقات", parts.map { "${it.first}–${it.last}" }, part) { part = it; sheet.refresh() },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) },
            )
            val shown = parts[part]
            for (n in shown) {
                val on = n == cur
                val art = episodeArt?.get(n)
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    tag = "ep:$n"
                    setPadding(dp(6), dp(6), dp(6), dp(6))
                    background = pressable(if (on) 0xFF171717.toInt() else Color.TRANSPARENT, dp(14).toFloat())
                    contentDescription = "الحلقة $n"
                    // داخل غرفة متزامنة: المضيف ينقل الغرفة كلها (أمر load)، والصديق يُبلَّغ أن المضيف يختار
                    setOnClickListener { if (n == cur) sheet.close() else if (together?.requestEpisode(n) == true) sheet.close() else switchEpisode(n) }
                }
                val thumb = ImageView(this).apply {
                    scaleType = ImageView.ScaleType.CENTER_CROP
                    background = rounded(0xFF1F1F1F.toInt(), dp(9).toFloat())
                    clipToOutline = true
                }
                // الصور حول الحلقة الحالية (أو أول الدفعة المفتوحة) فقط: لا عشرات الطلبات دفعة واحدة
                if (kotlin.math.abs(n - cur) <= 30 || (cur !in shown && n - shown.first < 30)) art?.first?.let { url -> stageImages.load(url, dp(240)) { bmp -> if (bmp != null) thumb.setImageBitmap(bmp) } }
                // صورة الحلقة 16:9، وللحالية شريط ما شوهد منها أسفلها
                val still = FrameLayout(this).apply { background = rounded(0xFF1F1F1F.toInt(), dp(10).toFloat()); clipToOutline = true }
                still.addView(thumb, match())
                if (on && player.duration > 0) {
                    val seen = (position().toFloat() / player.duration).coerceIn(0f, 1f)
                    still.addView(View(this).apply { setBackgroundColor(0x80000000.toInt()) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.BOTTOM))
                    still.addView(View(this).apply { setBackgroundColor(0xFFF2F2F2.toInt()) }, FrameLayout.LayoutParams((dp(128) * seen).toInt(), dp(3), Gravity.BOTTOM or Gravity.LEFT))
                }
                row.addView(still, LinearLayout.LayoutParams(dp(128), dp(72)))
                val texts = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(12), 0, dp(4), 0) }
                texts.addView(label("الحلقة $n", 13f, 0xFF8A8A8A.toInt(), bold = true))
                art?.second?.let { texts.addView(label("\u2068$it\u2069", 15f, Color.WHITE, bold = true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }) }
                if (!on && resume.containsKey(n)) texts.addView(label("شاهدت جزءًا منها", 12.5f, 0xFF8A8A8A.toInt()))
                if (on) texts.addView(label("يعمل الآن", 12f, Color.WHITE, bold = true))
                row.addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                body.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(4) })
            }
        }
        // تُفتح على الحلقة الحالية مباشرة (وفوقها سابقتها) بلا انزلاق بعد الفتح
        sheet.reveal("ep:${episodeInt()}", above = dp(88))
    }

    private fun showQuality() {
        open(SheetKind.QUALITY, "الجودة") { body ->
            val video = player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }
            val options = video.flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it) }.map { Triple(g, it, g.getTrackFormat(it).height) } }
                .filter { it.third > 0 }
                .distinctBy { it.third }
                .sortedByDescending { it.third }
            val overrides = player.trackSelectionParameters.overrides.values.filter { it.type == C.TRACK_TYPE_VIDEO }
            val playingH = player.videoFormat?.height?.takeIf { it > 0 } ?: current?.quality?.takeIf { it > 0 }
            if (options.size > 1) {
                // «تلقائي» فقط حين توجد جودات فعلًا يختار بينها
                val auto = overrides.isEmpty()
                body.addView(sheetRow("تلقائي", playingH?.let { "الآن ${it}p حسب سرعة اتصالك" }, trailing = if (auto) check() else null, selected = auto) {
                    player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO).build()
                    sheet.close()
                })
                for ((g, i, h) in options) {
                    val on = overrides.any { it.mediaTrackGroup == g.mediaTrackGroup && i in it.trackIndices }
                    body.addView(sheetRow("${h}p", null, trailing = if (on) check() else null, selected = on) {
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                            .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i))
                            .build()
                        sheet.close()
                        message("${h}p")
                    })
                }
            } else {
                val h = options.singleOrNull()?.third ?: playingH
                body.addView(sheetRow(h?.let { "${it}p" } ?: "جودة السيرفر", "الجودة الوحيدة في هذا السيرفر", trailing = check(), selected = true))
            }
            // جودات أخرى تعني سيرفرًا آخر: تُعرض بالجودة والرمز، والتبديل من نفس الثانية
            val p = prep
            val cur = current?.let { p?.routeOf(it.id)?.id }
            val others = p?.routes().orEmpty()
                .filter { it.state == RouteState.READY && it.id != cur && it.quality != null && it.quality > 0 && it.quality != playingH }
                .sortedByDescending { it.quality }
                .distinctBy { it.quality }
            if (others.isNotEmpty()) {
                body.addView(sectionLabel("من سيرفر آخر"))
                for (r in others) body.addView(sheetRow("${r.quality}p", r.code) { switchTo(r) })
            }
        }
    }

    /** «لهذا العمل» (0) أو «دائمًا» (1): أين يُحفظ ما يُختار من قائمتي الصوت والترجمة. القيمة نفسها التي في الإعدادات. */
    private var tuneScope = 0
    private fun scopeBar(body: LinearLayout) {
        if (languages.tune.work == null) return
        body.addView(segments(listOf("لهذا العمل", "دائمًا"), tuneScope) { tuneScope = it; sheet.refresh() })
    }
    private fun keepTune(kind: String, wish: PlayerTune.Wish?, last: Boolean = false) {
        val tune = languages.tune
        languages.tune = when {
            kind == "audio" && wish != null -> tune.audioFirst(wish, last)
            kind == "subs" && wish != null -> tune.subsFirst(wish)
            kind == "subs" -> tune.withoutSubs()
            else -> return
        }
        if (tune.work == null) return
        PlaybackEvents.emit("tune", JSONObject().put("kind", kind).put("lang", wish?.id ?: JSONObject.NULL).put("off", wish == null).put("last", last)
            .put("scope", if (tuneScope == 1 && !last) "always" else "work").put("work", tune.work).put("section", tune.section).put("title", launch.title))
    }

    /** ليس في الملف صوت من قائمته: يقف الفيديو وتُعرض أصواته. في الغرفة لا يوقف أحد الجميع. */
    private var askingAudio = false
    private fun askAudio() {
        if (!languages.tune.audio.ask || together != null || clipWatch != null || clip != null) return
        askingAudio = true
        setPlayingQuietly(false)
        showAudio()
    }

    private fun languageLabel(tag: String?) = tag?.takeIf { TrackChoice.known(it) != null }?.let { java.util.Locale(it).getDisplayLanguage(java.util.Locale("ar")) }

    /** أصوات الملف (دبلجات، والأصل، وتعليق المخرج). */
    private fun showAudio() {
        val asking = askingAudio
        open(SheetKind.AUDIO, if (asking) "لا صوت من قائمتك هنا" else "الصوت", if (asking) "اختر ما يعمل لهذا العمل، أو جرّب سيرفرًا آخر" else null) { body ->
            val tracks = languages.audio()
            if (tracks.isEmpty()) {
                body.addView(sheetRow("لا توجد أصوات بعد", "تظهر بعد أن يبدأ الفيديو"))
                return@open
            }
            if (!asking && tracks.size > 1) scopeBar(body)
            for ((index, item) in tracks.withIndex()) {
                val f = item.format
                val lang = languageLabel(f.language)
                val name = listOfNotNull(lang, f.label?.takeIf { it.isNotBlank() }).distinct().joinToString(" · ").ifEmpty { "صوت ${index + 1}" }
                val channels = when (f.channelCount) { 1 -> "أحادي"; 2 -> "ستيريو"; 6 -> "5.1"; 8 -> "7.1"; else -> null }
                val codec = f.sampleMimeType?.substringAfter('/')?.uppercase()?.replace("MP4A-LATM", "AAC")
                body.addView(sheetRow(name, listOfNotNull(channels, codec).joinToString(" · ").ifEmpty { null }, trailing = if (item.selected) check() else null, selected = item.selected) {
                    languages.select(item, C.TRACK_TYPE_AUDIO)
                    val wish = PlayerLanguages.wishOf(f.language)
                    if (wish != null) keepTune("audio", wish, last = asking)
                    val always = tuneScope == 1 && !asking
                    message(when {
                        wish == null -> "$name · لهذه الحلقة"
                        languages.tune.work == null -> name
                        always -> "$lang أولًا في كل ${if (languages.tune.section == "cinema") "السينما" else "الأنمي"}"
                        else -> "$lang لهذا العمل"
                    })
                    sheet.close()
                })
            }
            if (asking) body.addView(sheetRow("سيرفر آخر", "قد يكون فيه صوتك") { sheet.close(); showServers() })
        }
    }

    /** لغة عمود «اختيار الترجمة» المعروضة؛ فارغة = لغة المختارة الآن. */
    private var subtitleLang: String? = null

    // تمرير كل جزء يبقى له مع التحديث: اللغات وترجماتها وصفحة الضبط
    private var subtitleLangScroll: ScrollView? = null
    private var subtitleListScroll: ScrollView? = null
    private var subtitleSettingsScroll: ScrollView? = null

    /** يعيد استعمال منطقة التمرير نفسها بمحتوى جديد، فلا يقفز موضعها. */
    private fun column(kept: ScrollView?, content: View): ScrollView {
        val scroll = kept ?: ScrollView(this).apply {
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        (scroll.parent as? ViewGroup)?.removeView(scroll)
        scroll.removeAllViews()
        scroll.addView(content)
        return scroll
    }

    private fun showSubtitles() {
        subtitleLang = null
        subtitleLangScroll = null
        subtitleListScroll = null
        subtitleSettingsScroll = null
        open(SheetKind.SUBTITLES, "الترجمة", split = true) { body ->
            body.addView(segments(listOf("اختيار الترجمة", "الضبط"), subtitleTab, big = true) { subtitleTab = it; sheet.refresh() })
            if (subtitleTab == 1) {
                val page = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                subtitleSettings(page)
                val scroll = column(subtitleSettingsScroll, page).also { subtitleSettingsScroll = it }
                body.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
            } else { scopeBar(body); subtitleTracks(body) }
        }
    }

    private class SubtitleChoice(val lang: String?, val name: String, val source: String, val on: Boolean, val busy: Boolean, val pick: () -> Unit)

    /** كل ترجمات الفيديو والإضافية بقائمة واحدة، لكلٍّ لغتها ومصدرها وفعلها. */
    private fun subtitleChoices(): List<SubtitleChoice> {
        val out = mutableListOf<SubtitleChoice>()
        val text = player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_TEXT && (0 until it.length).any { i -> it.getTrackFormat(i).id?.startsWith("addon|") != true } }
        for (g in text) for (i in 0 until g.length) {
            val f = g.getTrackFormat(i)
            if (f.id?.startsWith("addon|") == true) continue
            val shownByUs = ownSidecar != null && ownSidecar == current?.let { SidecarSubtitle.of(it.subtitles, it.sourceName, f.label, f.language) }
            val on = shownByUs || (ownCues == null && !player.trackSelectionParameters.disabledTrackTypes.contains(C.TRACK_TYPE_TEXT) && g.isTrackSelected(i))
            val name = f.label ?: f.language?.let { java.util.Locale(it).getDisplayLanguage(java.util.Locale("ar")) } ?: "ترجمة ${i + 1}"
            out += SubtitleChoice(f.language, name, "من الفيديو", on, false) {
                subtitleUserChoice = true; subtitlePick.changed()
                addonSubtitles.select(); selectedAddonSubtitle = null; stopOwnSubtitles()
                languages.select(PlayerLanguages.Item(g, i), C.TRACK_TYPE_TEXT)
                PlayerLanguages.wishOf(f.language)?.let { keepTune("subs", it) }
                sheet.refresh()
            }
        }
        for (track in addonSubtitles.tracks) {
            val on = ownCues != null && selectedAddonSubtitle == track.id
            val busy = loadingAddonSubtitleId == track.id
            val source = if (busy) "إضافية · ${track.provider} · جارٍ التحميل…" else "إضافية · ${track.provider}"
            out += SubtitleChoice(track.lang, java.util.Locale(track.lang).getDisplayLanguage(java.util.Locale("ar")), source, on, busy) { selectAddonSubtitle(track); PlayerLanguages.wishOf(track.lang)?.let { keepTune("subs", it) } }
        }
        return out
    }

    private fun languageName(key: String) = if (key == "und") "أخرى" else java.util.Locale(key).getDisplayLanguage(java.util.Locale("ar"))

    private fun subtitleTracks(body: LinearLayout) {
        // عمودان دائمًا (طلب المالك): اللغة، وبجنبها ترجماتها، حتى حين لا ترجمة
        val choices = subtitleChoices()
        val disabled = ownCues == null && player.trackSelectionParameters.disabledTrackTypes.contains(C.TRACK_TYPE_TEXT)
        val languages = SubtitleLanguages.ordered(choices.map { it.lang })
        val shown = subtitleLang?.takeIf { want -> languages.any { it.first == want } }
            ?: choices.firstOrNull { it.on }?.let { SubtitleLanguages.key(it.lang) }
            ?: languages.firstOrNull()?.first
        val columns = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val names = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        names.addView(sectionLabel("اللغة"))
        fun entry(name: String, count: Int?, on: Boolean, onClick: () -> Unit) = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(44)
            setPadding(dp(4), 0, dp(4), 0)
            background = pressable(Color.TRANSPARENT, dp(8).toFloat())
            isSelected = on
            contentDescription = if (count != null) "$name، $count" else name
            addView(label(name, if (on) 17f else 15f, if (on) Color.WHITE else 0xFF6A6A6A.toInt(), bold = true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            if (count != null) addView(label("$count", 12f, if (on) 0xFF9A9A9A.toInt() else 0xFF4A4A4A.toInt(), bold = true))
            setOnClickListener { onClick() }
        }
        for ((key, count) in languages) names.addView(entry(languageName(key), count, !disabled && key == shown) { subtitleLang = key; subtitleListScroll?.scrollTo(0, 0); sheet.refresh() })
        if (languages.isNotEmpty()) names.addView(View(this).apply { setBackgroundColor(0xFF1C1C1C.toInt()) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)).apply { topMargin = dp(6); bottomMargin = dp(6) })
        names.addView(entry("إيقاف", null, disabled || choices.isEmpty()) {
            subtitleUserChoice = true; subtitlePick.changed()
            addonSubtitles.select(); selectedAddonSubtitle = null; stopOwnSubtitles()
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
            keepTune("subs", null)
            sheet.refresh()
        })
        val langs = column(subtitleLangScroll, names).also { subtitleLangScroll = it }
        columns.addView(langs, LinearLayout.LayoutParams(dp(104), ViewGroup.LayoutParams.MATCH_PARENT))
        columns.addView(View(this).apply { setBackgroundColor(0xFF1C1C1C.toInt()) }, LinearLayout.LayoutParams(dp(1), ViewGroup.LayoutParams.MATCH_PARENT).apply { marginStart = dp(8); marginEnd = dp(8) })
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        list.addView(sectionLabel("الترجمة"))
        if (choices.isEmpty()) list.addView(label("لا توجد ترجمة لهذا الفيديو", 14f, Tone.TEXT_3).apply { setPadding(dp(4), dp(10), dp(4), dp(10)) })
        for (c in choices.filter { SubtitleLanguages.key(it.lang) == shown }) {
            list.addView(sheetRow(c.name, c.source, trailing = if (c.on) check() else null, selected = c.on || c.busy) { c.pick() })
        }
        val tracks = column(subtitleListScroll, list).also { subtitleListScroll = it }
        columns.addView(tracks, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        body.addView(columns, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    }

    /** التوقيت والحجم والموضع والخلفية: كل ضغطة تظهر على الفيديو مباشرة واللوحة جانبية. */
    private fun subtitleSettings(body: LinearLayout) {
        fun word(text: String, color: Int, sp: Float, onClick: () -> Unit) = label(text, sp, color, bold = true).apply {
            gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; minHeight = dp(44)
            background = pressable(Color.TRANSPARENT, dp(8).toFloat())
            setOnClickListener { onClick() }
        }
        body.addView(sectionLabel("التوقيت"))
        val shift = { d: Long ->
            subtitleDelayMs = (subtitleDelayMs + d).coerceIn(-30_000, 30_000)
            main.removeCallbacksAndMessages(embeddedCues)
            // ترجمة مرفقة بالمصدر: «أبكر» يحمّل ملفها ويعرضها بأنفسنا فتتقدّم فعلًا
            if (subtitleDelayMs < 0) takeOverSidecar()
            sheet.refresh()
        }
        val stepper = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        fun add(v: View) = stepper.addView(v, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        add(word("أبكر 0.5", 0xFFBDBDBD.toInt(), 13.5f) { shift(-500L) })
        add(word("أبكر 0.1", 0xFFBDBDBD.toInt(), 13.5f) { shift(-100L) })
        stepper.addView(label(SubtitleText.delayLabel(subtitleDelayMs), 18f, Color.WHITE, bold = true).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; minWidth = dp(64) })
        add(word("أتأخر 0.1", 0xFFBDBDBD.toInt(), 13.5f) { shift(100L) })
        add(word("أتأخر 0.5", 0xFFBDBDBD.toInt(), 13.5f) { shift(500L) })
        body.addView(stepper, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        body.addView(label("الترجمة تظهر بعد الكلام ← «أبكر». تسبقه ← «أتأخر».", 12f, Tone.TEXT_3).apply { setPadding(0, dp(4), 0, 0) })
        if (ownCues == null && subtitleDelayMs < 0) {
            val note = if (sidecarLoading) "نجهّز الترجمة لتقديمها…" else "ترجمة الفيديو المدمجة لا تُقدَّم قبل موعدها؛ التقديم يعمل مع الترجمات الإضافية."
            body.addView(label(note, 12f, if (sidecarLoading) Tone.TEXT_3 else Tone.WARN).apply { setPadding(0, dp(6), 0, 0) })
        }
        if (subtitleDelayMs != 0L) body.addView(word("تصفير التوقيت", 0xFF9A9A9A.toInt(), 13.5f) { subtitleDelayMs = 0; main.removeCallbacksAndMessages(embeddedCues); sheet.refresh() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // الشكل نفسه الذي في الإعدادات › المشغّل: كل ضغطة تظهر على الفيديو، وتبقى
        val look = play.subs
        // الحجم والارتفاع جنبًا إلى جنب كمشغّل الكمبيوتر: كانا سطرين كاملين، فتختفي الخطوط والألوان تحت الورقة على جوال أفقي
        val pair = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        fun step(name: String, value: String, minus: () -> Unit, plus: () -> Unit) {
            val half = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            half.addView(sectionLabel(name))
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            row.addView(word("−", Color.WHITE, 24f, minus).apply { contentDescription = "$name: أقل" }, LinearLayout.LayoutParams(dp(44), dp(48)))
            row.addView(label(value, 18f, Color.WHITE, bold = true).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; maxLines = 1 }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            row.addView(word("+", Color.WHITE, 24f, plus).apply { contentDescription = "$name: أكثر" }, LinearLayout.LayoutParams(dp(44), dp(48)))
            half.addView(row)
            pair.addView(half, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { if (pair.childCount > 0) marginStart = dp(16) })
        }
        fun size(by: Int) { val v = (look.size + by).coerceIn(60, 200); setSubs("size", v) { it.copy(size = v) } }
        fun rise(by: Int) { val v = (look.pos + by).coerceIn(1, 61); setSubs("pos", v) { it.copy(pos = v) } }
        step("الحجم", "${look.size}%", { size(-10) }, { size(10) })
        step("الارتفاع", "${look.pos}%", { rise(-4) }, { rise(4) })
        body.addView(pair, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        // كل خط باسمه مكتوبًا به، وكل لون بنقطته، كمشغّل الكمبيوتر: تعرفه قبل أن تختاره
        fun dress(id: String, view: TextView, value: String) {
            if (id == "font") SubtitleView.face(this, value)?.let { view.typeface = it }
            if (id == "color") runCatching { Color.parseColor("#$value") }.getOrNull()?.let { color ->
                val dot = android.graphics.drawable.GradientDrawable().apply { shape = android.graphics.drawable.GradientDrawable.OVAL; setColor(color); setBounds(0, 0, dp(12), dp(12)) }
                view.setCompoundDrawablesRelative(dot, null, null, null)
                view.compoundDrawablePadding = dp(6)
            }
        }
        fun pick(name: String, id: String, on: String, options: List<Pair<String, String>>, change: (PlayerTune.SubStyle, String) -> PlayerTune.SubStyle) {
            body.addView(sectionLabel(name))
            body.addView(segments(options.map { it.second }, options.indexOfFirst { it.first == on }, look = { view, i -> dress(id, view, options[i].first) }) { i -> setSubs(id, options[i].first) { change(it, options[i].first) } })
        }
        pick("الخط", "font", look.font, listOf("device" to "الجهاز", "plex" to "واضح", "rubik" to "ناعم", "alexandria" to "هندسي", "zain" to "خفيف", "markazi" to "نسخ", "scheherazade" to "نسخ عريق", "lalezar" to "عريض")) { l, v -> l.copy(font = v) }
        pick("اللون", "color", look.color, listOf("ffffff" to "أبيض", "ffe45c" to "أصفر", "f3e9d2" to "قشدي", "c9ccd1" to "رمادي", "8fe3ff" to "سماوي", "a8f0b0" to "أخضر")) { l, v -> l.copy(color = v) }
        pick("الحد", "edge", look.edge, listOf("shadow" to "ظل", "outline" to "حد أسود", "none" to "بلا")) { l, v -> l.copy(edge = v) }
        pick("الخلفية", "box", look.box, listOf("none" to "بلا", "soft" to "خفيفة", "dark" to "داكنة", "solid" to "سوداء")) { l, v -> l.copy(box = v) }
    }

    // ───────────── الشبكة ─────────────

    /** تورنت: موضع المشاهدة للمحرّك فيفرّغ ما خلف آخر 50 ثانية وينزّل قدّام حسب المساحة. */
    private fun torrentWindow() {
        val url = current?.url?.takeIf { it.startsWith("vantara-torrent:") } ?: return
        val duration = player.duration.takeIf { it > 0 && it != androidx.media3.common.C.TIME_UNSET } ?: return
        runCatching { com.vantara.addons.torrent.TorrentEngine.get(this).playback(android.net.Uri.parse(url), player.currentPosition, duration, player.bufferedPosition) }
    }

    private fun torrentStats() = current?.url?.takeIf { it.startsWith("vantara-torrent:") }?.let {
        runCatching { com.vantara.addons.torrent.TorrentEngine.get(this).latestStats(android.net.Uri.parse(it)) }.getOrNull()
    }

    /** «قطعة +2.1 · بايت +2.2 · جاهز +3.0 · إطار +3.1 ث» من لحظة فتح المصدر؛ «—» لما لم يحدث بعد. */
    private fun startupLine(): String {
        fun at(t: Long) = if (t >= openAt && openAt > 0) String.format(java.util.Locale.US, "+%.1f", (t - openAt) / 1000.0) else "—"
        val piece = torrentStats()?.firstPieceAt ?: 0L
        val preparation = current?.preparationMs?.let { String.format(java.util.Locale.US, "%.1f", it / 1000.0) } ?: "—"
        val parts = listOfNotNull("استخراج وتجهيز $preparation", if (current?.url?.startsWith("vantara-torrent:") == true) "قطعة ${at(piece)}" else null,
            "بايت ${at(net.firstByteAt)}", "جاهز ${at(readyAt)}", "إطار ${at(frameAt)}")
        return parts.joinToString(" · ") + " ث"
    }

    private fun netSummary(): String {
        val ms = net.latencyMs()?.let { "$it ms" } ?: "— ms"
        val speed = String.format(java.util.Locale.US, "%.1f Mbps", NetStats.mbps(net.bytesPerSecond()))
        val ahead = "${player.totalBufferedDuration / 1000} ث"
        val t = torrentStats()?.let { " · ${it.peers} مشارك" } ?: ""
        return "$ms · $speed · $ahead$t"
    }

    private fun showNetwork() {
        open(SheetKind.NETWORK, "الشبكة", "قياس حي من طلبات هذا الفيديو نفسها") { body ->
            val latency = net.latencyMs()
            val bps = net.bytesPerSecond()
            val estimate = runCatching { DefaultBandwidthMeter.getSingletonInstance(this).bitrateEstimate }.getOrDefault(0L)
            val need = player.videoFormat?.bitrate?.takeIf { it > 0 }?.toLong()
            val buffered = player.totalBufferedDuration
            val t = torrentStats()
            // في التورنت هو انتظار تجهيزه (بيانات الملف من المشاركين وفتح القارئ)، لا زمن استجابة سيرفر
            val torrent = current?.url?.startsWith("vantara-torrent:") == true
            body.addView(metricRow(if (torrent) "تجهيز التورنت" else "زمن الاستجابة", latency?.let { "$it ms" } ?: "لم يُقس بعد", when { latency == null -> Tone.TEXT_3; latency < 300 -> Tone.OK; latency < 800 -> Tone.WARN; else -> Tone.BAD }))
            body.addView(metricRow("السرعة الآن", String.format(java.util.Locale.US, "%.1f Mbps", NetStats.mbps(bps)), Tone.TEXT))
            if (estimate > 0) body.addView(metricRow("تقدير المشغّل", String.format(java.util.Locale.US, "%.1f Mbps", estimate / 1_000_000.0), Tone.TEXT_2))
            body.addView(metricRow("جاهز أمامك", "${buffered / 1000} ثانية", if (buffered >= 15_000) Tone.OK else if (buffered >= 5_000) Tone.WARN else Tone.BAD))
            player.videoFormat?.let { f ->
                val rate = need?.let { String.format(java.util.Locale.US, " · %.1f Mbps", it / 1_000_000.0) } ?: ""
                body.addView(metricRow("الفيديو", "${f.height.takeIf { it > 0 }?.let { "${it}p" } ?: "—"}$rate", Tone.TEXT_2))
            }
            if (t != null) {
                body.addView(metricRow("مشاركون متصلون", "${t.peers} (زارعون ${t.seeds})", if (t.peers > 0) Tone.OK else Tone.BAD))
                // ما يحتاجه الفيديو (حجم الملف ÷ مدته): تحميل أقل منه = «جاهز أمامك» ينفد مهما فعل المشغّل
                val duration = player.duration.takeIf { it > 0 && it != C.TIME_UNSET }
                val needBps = if (duration != null && t.fileBytes > 0) t.fileBytes * 1000 / duration else 0L
                val tone = if (needBps == 0L) Tone.TEXT else if (t.downloadBytesPerSecond >= needBps * 12 / 10) Tone.OK else if (t.downloadBytesPerSecond >= needBps) Tone.WARN else Tone.BAD
                body.addView(metricRow("تحميل التورنت", String.format(java.util.Locale.US, "%.1f Mbps", NetStats.mbps(t.downloadBytesPerSecond)), tone))
                if (needBps > 0) body.addView(metricRow("يحتاج الفيديو", String.format(java.util.Locale.US, "%.1f Mbps", NetStats.mbps(needBps)), Tone.TEXT_2))
            }
            body.addView(metricRow("تسلسل البدء", startupLine(), Tone.TEXT_2))
            net.host?.let { body.addView(metricRow("السيرفر", it, Tone.TEXT_3)) }
            body.addView(label(NetStats.verdict(latency, bps, need, buffered, t?.peers, torrent), 14f, Tone.TEXT, bold = true).apply { setPadding(0, dp(12), 0, dp(4)) })
            if (com.vantara.plugins.DiagnosticVisibility.visible(this)) diagnosticsSection(body, t)
            val chipOn = netChip?.visibility == View.VISIBLE
            body.addView(sheetRow("إظهار القياس فوق الفيديو", "زمن الاستجابة · السرعة · الجاهز", trailing = if (chipOn) check() else null, selected = chipOn) {
                val on = netChip?.visibility != View.VISIBLE
                setPlay("play.net", on) { it.copy(net = on) }
                netChip?.visibility = if (on) View.VISIBLE else View.GONE
                main.removeCallbacks(netTick); main.post(netTick)
                sheet.refresh()
            })

        }
        main.removeCallbacks(netTick); main.post(netTick)
    }

    /** نسخة الاختبار: الحكم من الأرقام، والتقرير الكامل، وزر نسخه للصقه في المحادثة. */
    @OptIn(UnstableApi::class)
    private fun diagnosticsSection(body: LinearLayout, t: com.vantara.addons.torrent.TorrentStats?) {
        val url = current?.url
        val facts = t?.let {
            val blocks = if (it.waitingPiece >= 0 && url != null) runCatching { com.vantara.addons.torrent.TorrentEngine.get(this).pieceBlocks(android.net.Uri.parse(url), it.waitingPiece) }.getOrNull() else null
            PlaybackDiagnostics.TorrentFacts(it.peers, it.seeds, it.downloadBytesPerSecond, it.fileBytes, it.pieceBytes, it.metadataAt, it.firstPieceAt, it.waitingPiece, it.waitingSince, blocks, it.mkvHead, it.mkvSkipped, it.warmedAt, it.warmedPieces, it.swaps, it.firstPeerAt, it.firstPayloadAt,
                turbo = it.turbo, earlyBytes = it.earlyBytes, earlyFailures = it.earlyFailures,
                hintsSent = it.hintsSent, hintsFailed = it.hintsFailed, waits = it.waits,
                addedAt = it.addedAt, metadataCached = it.metadataCached, firstKnownAt = it.firstKnownAt,
                warmReadyAt = it.warmReadyAt, warmTargets = it.warmTargets, mkvClusterAt = it.mkvClusterAt, mkvCuesAt = it.mkvCuesAt)
        }
        val f = player.videoFormat
        val groups = player.currentTracks.groups
        val p = PlaybackDiagnostics.PlayerFacts(
            player.playbackState, player.currentPosition, player.totalBufferedDuration, player.duration.takeIf { it > 0 && it != C.TIME_UNSET } ?: 0L,
            f?.containerMimeType, f?.let { listOfNotNull(it.sampleMimeType ?: it.codecs, if (it.width > 0) "${it.width}x${it.height}" else null).joinToString(" ") },
            videoDecoder, groups.count { it.type == C.TRACK_TYPE_TEXT }, groups.count { it.type == C.TRACK_TYPE_AUDIO },
            playWhenReady = player.playWhenReady,
        )
        val report = diag.report(facts, p, build = "${BuildConfig.VERSION_NAME} · ${if (BuildConfig.DEBUG) "Debug" else "Stable"} · ${BuildConfig.VERSION_CODE} · native ${BuildConfig.VANTARA_NATIVE.take(12)}")
        body.addView(label("تشخيص (نسخة الاختبار)", 13.5f, Tone.ACCENT_TEXT, bold = true).apply { setPadding(0, dp(14), 0, dp(4)) })
        body.addView(label(diag.verdict(facts, p), 14f, Tone.TEXT, bold = true).apply { setPadding(0, 0, 0, dp(6)) })
        body.addView(label(report.lines().drop(1).dropLast(1).joinToString("\n"), 11.5f, Tone.TEXT_2).apply {
            textDirection = View.TEXT_DIRECTION_RTL; setTextIsSelectable(true); setPadding(0, 0, 0, dp(8))
        })
        body.addView(sheetRow("نسخ التشخيص", "الصقه في المحادثة كما هو") {
            val clip = getSystemService(android.content.ClipboardManager::class.java)
            clip?.setPrimaryClip(android.content.ClipData.newPlainText("VANTARA diagnostics", report))
            android.widget.Toast.makeText(this, "نُسخ التشخيص", android.widget.Toast.LENGTH_SHORT).show()
        })
    }

    private fun metricRow(name: String, value: String, color: Int): View = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(0, dp(9), 0, dp(9))
        addView(label(name, 13.5f, Tone.TEXT_2), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        addView(label(value, 14.5f, color, bold = true).apply { textDirection = View.TEXT_DIRECTION_LTR })
    }

    // ───────────── «شاهد اللقطة» ─────────────

    private fun showClipEnd() {
        val range = clipWatch ?: return
        clipEndCard?.let(root::removeView)
        // آخر إطار يبقى ويهدأ، والفعلان عليه: لا صندوق فوق الفيديو
        val white = rounded(0xFFF2F2F2.toInt(), dp(if (launch.section == "cinema") 6 else 26).toFloat())
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setBackgroundColor(0x8C000000.toInt())
            isClickable = true
            alpha = 0f
        }
        val close = { clipEndCard?.let(root::removeView); clipEndCard = null }
        fun big(text: String, main: Boolean, run: () -> Unit) = label(text, 17f, if (main) 0xFF0A0A0A.toInt() else Color.WHITE, bold = true).apply {
            gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; minHeight = dp(52); minWidth = dp(168); setPadding(dp(26), 0, dp(26), 0)
            background = if (main) white else rounded(0xE6262626.toInt(), dp(if (launch.section == "cinema") 6 else 26).toFloat())
            setOnClickListener { run() }
        }
        val buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        buttons.addView(big(if (isMovie()) "أكمل الفيلم" else "أكمل الحلقة", true) { close(); endClipMode(); player.play() })
        buttons.addView(big("أعد المقطع", false) { close(); player.seekTo(range.first); clipLast = range.first; player.play() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(12) })
        card.addView(buttons, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        card.addView(label(if (isMovie()) "الفيلم من البداية" else "الحلقة من البداية", 14f, 0xFFD0D0D0.toInt(), bold = true).apply {
            gravity = Gravity.CENTER; minHeight = dp(48); setPadding(dp(18), 0, dp(18), 0)
            setOnClickListener { close(); endClipMode(); player.seekTo(0); player.play() }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6) })
        root.addView(card, match())
        card.animate().alpha(1f).setDuration(240).start()
        clipEndCard = card
        setControls(false)
    }

    private fun endClipMode() {
        clipWatch = null
        main.removeCallbacks(clipTick)
        message(if (isMovie()) "الفيلم كاملًا" else "الحلقة كاملة")
    }

    private fun showSpeed() {
        open(SheetKind.SPEED, "السرعة") { body ->
            body.addView(SpeedWheel(this, player.playbackParameters.speed) { s ->
                if (abs(player.playbackParameters.speed - s) < 0.01f) return@SpeedWheel
                player.playbackParameters = PlaybackParameters(s)
                if (s != 1f) message("السرعة ${SpeedSteps.label(s)}x")
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            body.addView(label("اسحب للأعلى أو للأسفل", 12.5f, 0xFF6A6A6A.toInt()).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4) })
        }
    }

    // كل سطر في «المزيد» يفتح خياراته وحدها، والاختيار يرجع إليه وقيمته عليه. ما يخص الحلقة القادمة هو ضبط الإعدادات نفسه
    private val naps get() = listOf("0" to "بلا", "end" to if (isMovie()) "نهاية الفيلم" else "نهاية الحلقة", "30" to "بعد 30 دقيقة", "60" to "بعد ساعة", "90" to "بعد ساعة ونصف")
    private fun napName(id: String) = naps.firstOrNull { it.first == id }?.second ?: "بلا"
    private fun nextText(n: Int) = if (n == 0) "لا تعمل وحدها" else "تعمل بعد $n ${if (n > 10) "ثانية" else "ثوانٍ"}"
    private val skipChoices = listOf("ask" to "زر", "auto" to "وحدها", "off" to "لا")
    private fun skipWish(): String = if (play.intro == "ask" && play.outro == "ask") skipStatusText()
        else listOf("المقدمة" to play.intro, "النهاية" to play.outro).joinToString(" · ") { (name, v) -> "$name: ${skipChoices.firstOrNull { it.first == v }?.second ?: "زر"}" }

    private fun showNextDelay() {
        open(SheetKind.NEXT, "الحلقة التالية") { body ->
            for (n in listOf(0, 3, 5, 10, 15, 30)) body.addView(sheetRow(nextText(n), null, selected = play.next == n) { setPlay("play.next", "$n") { it.copy(next = n) }; showMore() })
        }
    }

    /** لهذه المرة وحدها: ما يبدأ به كل تشغيل من الإعدادات. */
    private fun showSleep() {
        open(SheetKind.SLEEP, "مؤقت النوم", "لهذه المرة") { body ->
            for ((id, name) in naps) body.addView(sheetRow(name, null, selected = sleepTimer.choice == id) { sleepTimer.set(id); showMore() })
        }
    }

    private fun showMore() {
        open(SheetKind.MORE, "المزيد") { body ->
            body.addView(sheetRow("تخطي المقدمة والنهاية", skipWish(), leading = glyphView(Glyph.Kind.NEXT)) { showSkips() })
            if (!isMovie()) body.addView(sheetRow("الحلقة التالية", nextText(play.next), leading = glyphView(Glyph.Kind.EPISODES)) { showNextDelay() })
            if (together == null) body.addView(sheetRow("مؤقت النوم", sleepTimer.leftMinutes?.let { "بقي $it دقيقة" } ?: napName(sleepTimer.choice), leading = glyphView(Glyph.Kind.SLEEP)) { showSleep() })
            body.addView(sheetRow("قفل الشاشة", "يمنع اللمس العارض أثناء المشاهدة", leading = glyphView(Glyph.Kind.LOCK)) { sheet.close(); setLocked(true) })
            if (BuildConfig.DEBUG) {
                // الخيار B: مفتاح Debug للرجوع إلى الوضع الموثق؛ Stable مفعّل مع التعافي عند فشل التحقق
                val turboOn = settings.getBoolean(com.vantara.addons.torrent.TurboRead.PREF, true)
                body.addView(sheetRow("أول صورة قبل اكتمال التحقق (تجريبي)", "تورنت: أول قطعة من كتلها المكتوبة قبل التحقق منها، وفشل التحقق يعيد التشغيل من بيانات موثقة", leading = glyphView(Glyph.Kind.SPARK), trailing = if (turboOn) check() else null, selected = turboOn) {
                    settings.edit().putBoolean(com.vantara.addons.torrent.TurboRead.PREF, !turboOn).apply()
                    sheet.refresh()
                })
            }
            body.addView(sheetRow("الشبكة", netSummary(), leading = glyphView(Glyph.Kind.SERVERS)) { showNetwork() })
            if (targets().isNotEmpty() && together == null) {
                body.addView(sheetRow(if (isMovie()) "رشّح الفيلم لصديق" else "رشّح الحلقة لصديق", "تصله في المجلس ويفتحها من عندك", leading = glyphView(Glyph.Kind.SEND)) {
                    openClip(MomentStudio.Kind.WHOLE)
                })
            }
        }
    }

    private fun glyphView(kind: Glyph.Kind) = ImageView(this).apply {
        setImageDrawable(Glyph(kind, Tone.TEXT_2, dp(22)))
        layoutParams = LinearLayout.LayoutParams(dp(22), dp(22))
    }

    private fun check() = ImageView(this).apply {
        setImageDrawable(Glyph(Glyph.Kind.CHECK, Color.WHITE, dp(20)))
        layoutParams = LinearLayout.LayoutParams(dp(20), dp(20))
    }

    // ───────────── الأصدقاء واللحظات ─────────────

    /** مجموعة الخادم أولًا، ثم الأصدقاء. ما أرسلته الواجهة بـ`kind: group` مجموعة أخرى. */
    private fun targets(): List<MomentStudio.Target> {
        if (launch.presenceUserId.isNullOrBlank()) return emptyList()
        val sent = runCatching {
            val arr = JSONArray(launch.friends ?: "[]")
            (0 until arr.length()).map { arr.getJSONObject(it) }.mapNotNull { o ->
                val id = o.optString("userId").ifEmpty { return@mapNotNull null }
                MomentStudio.Target(id, o.optString("displayName"), o.optString("kind") == "group", o.optString("avatar").ifEmpty { null })
            }
        }.getOrDefault(emptyList())
        return if (sent.isEmpty()) sent else (if (sent.any { it.group }) emptyList() else listOf(MomentStudio.Target(null, "المجلس", true))) + sent
    }

    private fun avatar(letter: String) = label(letter, 15f, Color.WHITE, bold = true).apply {
        gravity = Gravity.CENTER
        textAlignment = View.TEXT_ALIGNMENT_CENTER
        background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Tone.SURFACE_3) }
        layoutParams = LinearLayout.LayoutParams(dp(36), dp(36))
    }

    /**
     * اللحظة ترشيح بمكانه وزمنه ونجومه، لا ملف: صديقك يشغّلها من مصدره. الواجهة تسحبها ([Outbox]) وتكتبها بالعقد نفسه
     * (lib/moment.js). السينما برقمها وموسمها في animeId («tt0903747:2»).
     */
    private fun queueMoment(m: MomentStudio.Moment, still: Bitmap?) {
        val item = JSONObject()
            .put("type", if (m.kind == MomentStudio.Kind.WHOLE) "episode" else "moment").put("kind", m.kind.name.lowercase()).put("section", launch.section)
            .put("animeId", launch.animeId).put("title", launch.title).put("poster", launch.poster)
            .put("episode", episode.toDouble()).put("movie", isMovie())
            .put("startMs", m.range.startMs).put("endMs", m.range.endMs)
            .put("stars", m.stars).put("note", m.note)
            .put("toIds", JSONArray(m.to.filter { !it.group }.map { it.id })).put("conv", m.to.firstOrNull { it.group }?.let { it.id ?: "server" } ?: JSONObject.NULL)
            .put("userId", launch.presenceUserId ?: "")
        // الضغط خارج خيط الواجهة، وبعده يُحفظ الصادر وصورته معًا
        val app = applicationContext
        if (still == null) Outbox.push(app, item) else Thread { Outbox.push(app, item, still) }.start()
        val names = m.to.map { it.name }
        message(when { m.to.first().group -> "أُرسلت إلى ${names.first()}"; names.size > 2 -> "أُرسلت لـ${names.size} أشخاص"; else -> "أُرسلت ${li(names.joinToString(" و"))}" })
    }

    // ───────────── اللحظة ─────────────

    private fun openClip(kind: MomentStudio.Kind = MomentStudio.Kind.CLIP) {
        val c = current
        val d = player.duration
        if (c == null || !reportedStart || d <= 0) return message("انتظر حتى يبدأ التشغيل")
        if (together != null) return message("اللحظة بعد الغرفة: داخلها يتحرك الفيديو عند الجميع")
        sheet.close(animated = false)
        cancelCountdown()
        val moment = position()
        val wasPlaying = player.playWhenReady
        controls.visibility = View.GONE
        subsView.alpha = 0f
        // مقطع صديق كان يُشاهد: نهايته لا تقطع اللحظة التي تختارها أنت
        clipWatch = null; main.removeCallbacks(clipTick)
        clip = MomentStudio(
            this, root, video, player, c, moment, d, network.client, unit = episodeLabel(), title = launch.title, cinema = launch.section == "cinema",
            targets = targets(), preview = seekPreview, keyframeAt = ::segmentStartAt,
            avatar = { t, done -> stageImages.load(t.image, dp(96), done) }, onSend = ::queueMoment, start = kind,
        ) {
            clip = null
            subsView.alpha = 1f
            // اللحظة الأصلية لا تضيع: نعود إليها كما كنا (من الذاكرة، بلا إعادة تحميل)
            player.setSeekParameters(SeekParameters.EXACT)
            player.seekTo(moment)
            setPlayingQuietly(wasPlaying)
            setControls(true)
        }
    }

    /** بداية مقطع HLS الذي يحوي [ms] (يبدأ بإطار مفتاحي)؛ null لغير HLS. */
    private fun segmentStartAt(ms: Long): Long? {
        val m = player.currentManifest as? HlsManifest ?: return null
        return ClipMath.snapDown(m.mediaPlaylist.segments.map { it.relativeStartTimeUs / 1000 }, ms)
    }

    fun shareClip(file: java.io.File, range: ClipRange) {
        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "video/mp4"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TEXT, "${launch.title} — ${episodeLabel()} (${ClipMath.clock(range.startMs)}–${ClipMath.clock(range.endMs)})")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(send, "شارك المقطع"))
    }

    fun clipName(range: ClipRange) = "${launch.title} - ${episodeLabel()} - ${ClipMath.clock(range.momentMs).replace(':', '.')}"

    // ───────────── الإيماءات ─────────────

    /**
     * نقرة: إظهار/إخفاء. نقرتان يمينًا +10 ث ويسارًا −10 ث (والنقرات المتتالية
     * تتراكم: +20، +30…). سحب عمودي يمينًا للصوت ويسارًا للسطوع.
     */
    private inner class Gestures : View.OnTouchListener {
        private var streakSide = 0
        private var streakAt = 0L
        private var streakTotal = 0
        private var consumed = false
        private var mode = 0 // 0 لم يُحدَّد، 1 صوت، 2 سطوع، -1 تجاهل
        private var volume = -1f
        private var brightness = -1f
        private var heldFrom: Float? = null
        private val audio by lazy { getSystemService(AUDIO_SERVICE) as AudioManager }

        private val detector = GestureDetector(this@PlayerActivity, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent) = true

            override fun onSingleTapUp(e: MotionEvent): Boolean {
                val side = sideOf(e.x)
                if (!locked && play.doubleTap && side != 0 && side == streakSide && System.currentTimeMillis() - streakAt < STREAK_MS) {
                    consumed = true
                    doubleSeek(side)
                    return true
                }
                return false
            }

            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                if (consumed) {
                    consumed = false
                    return true
                }
                if (clip != null) return true
                if (locked) flashUnlock() else setControls(!controlsShown())
                return true
            }

            override fun onDoubleTap(e: MotionEvent): Boolean {
                if (locked) { setLocked(false); return true }
                if (clip != null) return true
                val side = sideOf(e.x)
                if (side == 0 || !play.doubleTap) togglePlay() else doubleSeek(side)
                return true
            }

            // الضغط المطوّل يسرّع ما دام الإصبع على الشاشة، ثم ترجع سرعته. في الغرفة السرعة واحدة للجميع
            override fun onLongPress(e: MotionEvent) {
                if (locked || clip != null || together != null || play.hold <= 0f || !player.isPlaying) return
                heldFrom = player.playbackParameters.speed
                player.playbackParameters = PlaybackParameters(play.hold)
                setControls(false)
                message("${SpeedSteps.label(play.hold)}×", long = true)
            }

            override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
                if (locked || clip != null || e1 == null || !play.swipe || heldFrom != null) return false
                val h = root.height.toFloat()
                if (mode == 0) {
                    // حواف الشاشة لإيماءات النظام
                    if (e1.y < h * 0.1f || e1.y > h * 0.9f) { mode = -1; return false }
                    val tx = e2.x - e1.x
                    val ty = e2.y - e1.y
                    if (abs(ty) < dp(14)) return false
                    mode = if (abs(ty) > abs(tx) * 1.3f) (if (e1.x > root.width / 2f) 1 else 2) else -1
                    if (mode == 1) volume = audio.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat()
                    if (mode == 2) brightness = currentBrightness()
                }
                val delta = dy / (h * 0.7f)
                when (mode) {
                    1 -> {
                        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                        volume = (volume + delta * max).coerceIn(0f, max.toFloat())
                        audio.setStreamVolume(AudioManager.STREAM_MUSIC, volume.toInt(), 0)
                        showLevel(Glyph.Kind.VOLUME, volume / max, right = true)
                    }
                    2 -> {
                        brightness = (brightness + delta).coerceIn(0.01f, 1f)
                        window.attributes = window.attributes.apply { screenBrightness = brightness }
                        showLevel(Glyph.Kind.BRIGHTNESS, brightness, right = false)
                    }
                }
                return mode > 0
            }
        })

        private fun sideOf(x: Float): Int {
            val w = root.width.toFloat()
            return when {
                x < w * 0.4f -> -1
                x > w * 0.6f -> 1
                else -> 0
            }
        }

        private fun doubleSeek(side: Int) {
            val now = System.currentTimeMillis()
            streakTotal = if (side == streakSide && now - streakAt < STREAK_MS) streakTotal + play.skip else play.skip
            streakSide = side
            streakAt = now
            seekBy(side)
            flashSeek(side, streakTotal)
        }

        override fun onTouch(v: View, e: MotionEvent): Boolean {
            detector.onTouchEvent(e)
            if (e.actionMasked == MotionEvent.ACTION_UP || e.actionMasked == MotionEvent.ACTION_CANCEL) {
                if (mode > 0) main.postDelayed(hideLevel, 700)
                mode = 0
                heldFrom?.let { speed -> player.playbackParameters = PlaybackParameters(speed); heldFrom = null; main.removeCallbacks(hidePill); hidePill.run() }
            }
            return true
        }
    }

    private fun currentBrightness(): Float {
        val w = window.attributes.screenBrightness
        if (w >= 0) return w
        return runCatching { Settings.System.getInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f }.getOrDefault(0.5f)
    }

    private val hideLevel = Runnable { level.visibility = View.GONE }

    private fun showLevel(kind: Glyph.Kind, value: Float, right: Boolean) {
        main.removeCallbacks(hideLevel)
        levelIcon.setImageDrawable(Glyph(kind, Color.WHITE))
        levelText.text = "${(value * 100).toInt()}%"
        level.layoutParams = (level.layoutParams as FrameLayout.LayoutParams).apply {
            gravity = Gravity.CENTER_VERTICAL or if (right) Gravity.RIGHT else Gravity.LEFT
            leftMargin = if (right) 0 else dp(120)
            rightMargin = if (right) dp(120) else 0
        }
        level.visibility = View.VISIBLE
    }

    // ───────────── دورة الحياة ─────────────

    /** التقدّم للواجهة (سجل المشاهدة) — كل ١٠ ثوانٍ وعند كل تبديل وخروج. */
    private fun report(final: Boolean, leaving: Boolean = false) {
        sampleUsage()
        val c = current
        if (c == null || !reportedStart) {
            // لم يبدأ شيء: لا تقدّم يُسجَّل، لكن الواجهة تعرف أن المشغّل أُغلق
            if (final) PlaybackEvents.emit(PlaybackEvents.Progress(sessionId, "", "", launch.animeId, episode, 0, 0, true, null))
            return
        }
        val d = player.duration.takeIf { it > 0 } ?: 0
        val at = position()
        if (d > 0 && !coverage.isCompleted(d)) resume[episodeInt()] = at else resume.remove(episodeInt())
        // الواجهة قد تكون ماتت خلف المشغّل: الموضع على القرص حتى تقرّه (WatchJournal). اللقطة المشارَكة ليست مشاهدة
        launch.usageUserId?.takeIf { it.isNotBlank() && clipWatch == null }?.let { user ->
            val point = com.vantara.usage.WatchPoint(user, launch.section, launch.animeId, launch.title, launch.poster, episode, at, d, coverage.ratio(d), System.currentTimeMillis())
            val app = applicationContext
            UsageStore.io.execute { runCatching { UsageStore.watch(app).put(point) } }
        }
        PlaybackEvents.emit(
            PlaybackEvents.Progress(
                session = sessionId,
                candidateId = c.id,
                sourceId = c.sourceId,
                animeId = launch.animeId,
                episode = episode,
                positionMs = at,
                durationMs = d,
                final = final,
                code = codeOf(c),
                watchedRatio = coverage.ratio(d),
                leaving = leaving,
            ),
        )
    }

    private fun immersive() {
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) immersive()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            clip != null -> clip?.close()
            sheet.isOpen -> sheet.close()
            locked -> flashUnlock()
            together != null -> confirmExitRoom()
            else -> @Suppress("DEPRECATION") super.onBackPressed()
        }
    }

    override fun onPause() {
        super.onPause()
        usageForeground = false
        sampleUsage()
        presenceActive = false
        main.removeCallbacks(presenceTick)
        // الخروج للخلفية يوقف فيديوك وحدك، لا الغرفة كلها، والغرفة لا تعيد تشغيله في الخلفية (TG15)
        together?.onBackground()
        if (::player.isInitialized) setPlayingQuietly(false)
        if (::seekPreview.isInitialized) seekPreview.background()
        startup.active(false)
        main.removeCallbacks(stallWatchdog)
        report(final = false, leaving = true)
        // قد تُقتل العملية في الخلفية: الوقت على القرص قبل المغادرة
        UsageStore.writer(this).drain(1_000)
        // نافذة مصغّرة: الفيديو ظاهر، فالمؤقتات تبقى
        if (!isInPictureInPictureMode) stopTicks()
    }

    override fun onResume() {
        super.onResume()
        usageForeground = true
        together?.onForeground()
        if (startOnReturn && ::player.isInitialized) { startOnReturn = false; setPlayingQuietly(true) }
        if (::player.isInitialized) startup.active(player.playWhenReady)
        watchStall()
        sampleUsage()
        presenceActive = true
        main.removeCallbacks(presenceTick)
        main.post(presenceTick)
        startTicks()
    }

    /** كبر من بطاقة «اللحظة»: يرجع إليها بآخر إطار، لا بحركة نظام. */
    override fun finish() {
        if (!::launch.isInitialized || launch.fromMoment == null || leavingToCard || !::player.isInitialized) return super.finish()
        leavingToCard = true
        player.pause()
        val done = { last: android.graphics.Bitmap? ->
            if (!isDestroyed) { MomentPlayer.returned(last); super.finish(); @Suppress("DEPRECATION") overridePendingTransition(0, 0) }
        }
        val surface = video.videoSurfaceView as? android.view.SurfaceView
        if (surface == null || !surface.holder.surface.isValid || surface.width <= 0) return done(momentHandoff?.still)
        val bmp = android.graphics.Bitmap.createBitmap(1280, 720, android.graphics.Bitmap.Config.ARGB_8888)
        var answered = false
        val once = { b: android.graphics.Bitmap? -> if (!answered) { answered = true; done(b) } }
        runCatching { android.view.PixelCopy.request(surface, bmp, { r -> once(if (r == android.view.PixelCopy.SUCCESS) bmp else momentHandoff?.still) }, main) }.onFailure { once(momentHandoff?.still) }
        main.postDelayed({ once(momentHandoff?.still) }, 160)
    }

    override fun onDestroy() {
        if (handoffFrom?.get() === this) handoffFrom = null
        startup.cancel()
        usageForeground = false
        sampleUsage()
        presenceActive = false
        clip?.release()
        attemptAbandon()
        together?.destroy()
        unlisten?.invoke()
        runCatching { com.vantara.addons.torrent.TorrentEngine.get(this).removeTurboListener(turboFailed) }
        clearAddonSubtitles()
        scope.cancel()
        main.removeCallbacksAndMessages(null)
        report(final = true)
        if (::seekPreview.isInitialized) seekPreview.release()
        if (::player.isInitialized) player.release()
        engine.closeSession(sessionId)
        discardWarmup()
        // لا أثر على مساحة الجهاز: المقاطع المؤقتة وكاش البث يُحذفان مع المشغّل
        MediaCache.purgeClips(this)
        MediaCache.release(this)
        super.onDestroy()
    }

    private fun subtitleMime(url: String): String = when {
        url.contains(".vtt", true) -> MimeTypes.TEXT_VTT
        url.contains(".srt", true) -> MimeTypes.APPLICATION_SUBRIP
        url.contains(".ass", true) || url.contains(".ssa", true) -> MimeTypes.TEXT_SSA
        else -> MimeTypes.TEXT_VTT
    }

    private fun fmtEpisode(e: Float) = if (e == floor(e)) e.toInt().toString() else e.toString()

    companion object {
        const val EXTRA_LAUNCH = "launch"
        const val EXTRA_SESSION = "session"
        const val STARTUP_TIMEOUT_MS = 15_000L
        const val STALL_TIMEOUT_MS = 20_000L
        const val PROGRESS_EVERY_MS = 10_000L
        const val HIDE_AFTER_MS = 3_500L
        const val PAUSED_HIDE_AFTER_MS = 5_000L
        const val STREAK_MS = 800L
        const val BEST_WAIT_MS = 45_000L
        const val WAIT_NEXT_MS = 60_000L
        /** مهلة تسليم الغرفة لمشغّل الموسم الجديد: إن لم يظهر يُغلق القديم فتظهر الواجهة بسببها. */
        const val HANDOFF_TIMEOUT_MS = 45_000L
        internal const val MAX_META_BYTES = 2L * 1024 * 1024
        @Volatile private var handoffFrom: java.lang.ref.WeakReference<PlayerActivity>? = null

        private val json = Json { encodeDefaults = true }

        internal fun presenceRequest(endpoint: String, authorization: String, body: JSONObject): Request =
            Request.Builder()
                .url("${endpoint.trimEnd('/')}/v1/presence")
                .header("Authorization", authorization)
                .header("x-vantara-version", BuildConfig.VERSION_NAME)
                .header("x-vantara-channel", if (BuildConfig.DEBUG) "debug" else "stable")
                .header("x-vantara-platform", "android")
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()

        internal fun sessionRefreshRequest(endpoint: String, user: String, device: String, credential: String): Request {
            val body = JSONObject().put("userId", user).put("deviceId", device)
                .put("deviceCredential", credential).toString()
            return Request.Builder()
                .url("${endpoint.trimEnd('/')}/v1/session")
                .header("x-vantara-version", BuildConfig.VERSION_NAME)
                .header("x-vantara-channel", if (BuildConfig.DEBUG) "debug" else "stable")
                .header("x-vantara-platform", "android")
                .post(body.toRequestBody("application/json".toMediaType()))
                .build()
        }

        internal fun readBoundedUtf8(body: okhttp3.ResponseBody, maxBytes: Long): String {
            require(body.contentLength() <= maxBytes) { "metadata too large" }
            val buf = okio.Buffer()
            val src = body.source()
            while (src.read(buf, minOf(8192L, maxBytes + 1L - buf.size)) != -1L) {
                require(buf.size <= maxBytes) { "metadata exceeded size limit" }
            }
            return buf.readUtf8()
        }

        fun intent(context: Context, launch: Launch): Intent =
            Intent(context, PlayerActivity::class.java)
                .putExtra(EXTRA_LAUNCH, json.encodeToString(Launch.serializer(), launch))
                .putExtra(EXTRA_SESSION, launch.session)
                .putExtra(EXTRA_LAUNCHED_AT, android.os.SystemClock.elapsedRealtime())
        /** لحظة الضغط على التشغيل، لخط البدء في التشخيص (من الضغط حتى أول صورة). */
        const val EXTRA_LAUNCHED_AT = "vantara.launchedAt"
    }
}
