package com.vantara.anime.player

import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.Gravity
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import com.vantara.anime.stream.Candidate
import okhttp3.OkHttpClient
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference
import java.util.concurrent.Executors

/**
 * «اللحظة» في مكان بطاقتها: طبقة فيديو فوق الواجهة على مستطيل البطاقة، تجهز موقوفة عند أول المقطع، وتعمل فورًا.
 *
 * - تنزّل المدى وحده ([RangeLoadControl])، واحدة في الوقت نفسه، ولا تبقى بعد مغادرة التطبيق.
 * - لا تأخذ لمسًا: الضغط يصل البطاقة تحتها.
 * - حين تكبر تتحرك الطبقة نفسها إلى الشاشة (وتلف إلى العرض)، ثم يتسلّم [PlayerActivity] مشغّلها نفسه ([take]) فيكمل من
 *   الإطار نفسه. وحين يُغلق المشغّل يرجع آخر إطار إلى البطاقة ([returned]).
 */
@OptIn(UnstableApi::class)
class MomentPlayer(private val activity: Activity, private val client: () -> OkHttpClient, private val emit: (JSONObject) -> Unit) {
    class Handoff internal constructor(internal val player: ExoPlayer, internal val candidate: String, internal val mediaId: String, internal val still: Bitmap?, internal val load: RangeLoadControl)

    private val main = Handler(Looper.getMainLooper())
    private val encoder = Executors.newSingleThreadExecutor()
    private val density = activity.resources.displayMetrics.density
    private var id: String? = null
    private var player: ExoPlayer? = null
    private var load: RangeLoadControl? = null
    private var candidate: Candidate? = null
    private var mediaId = ""
    private var startMs = 0L
    private var endMs = 0L
    private var state = ""
    private var cached = false
    private var radius = 0f
    private var home: Rect? = null
    /** كبرت إلى المشغّل ولم ترجع بعد: الطبقة وسوادها تحت المشغّل. */
    private var away = false
    private var returning = false

    private val texture = TextureView(activity)
    private val fit = FrameLayout(activity).apply { setBackgroundColor(Color.BLACK) }
    private val frame = ImageView(activity).apply { scaleType = ImageView.ScaleType.FIT_CENTER; visibility = View.GONE }
    private val box = FrameLayout(activity).apply {
        clipToOutline = true
        outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) = outline.setRoundRect(0, 0, view.width, view.height, radius)
        }
        alpha = 0f
        isClickable = false
        fit.addView(texture, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER))
        addView(fit, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        addView(frame, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }
    private val veil = View(activity).apply { setBackgroundColor(Color.BLACK); alpha = 0f; visibility = View.GONE }
    private val host: ViewGroup get() = activity.findViewById(android.R.id.content)

    private val tick = object : Runnable {
        override fun run() {
            val p = player ?: return
            val pos = p.currentPosition
            when (state) {
                "loading" -> tell("loading", JSONObject().put("buffered", ((p.bufferedPosition - startMs).coerceAtLeast(0)).toDouble() / (endMs - startMs).coerceAtLeast(1_000)))
                "playing" -> if (endMs > startMs && pos >= endMs) finishRange() else tell("playing")
            }
            main.postDelayed(this, if (state == "playing") 50 else 200)
        }
    }
    private val listener = object : Player.Listener {
        override fun onRenderedFirstFrame() {
            if (state != "loading") return
            tell("ready", JSONObject().put("buffered", 1))
            still()
        }
        override fun onPlayerError(error: PlaybackException) { android.util.Log.w("VantaraMoment", "failed", error); tell("failed"); stop() }
        override fun onVideoSizeChanged(size: VideoSize) = applySize(size)
        override fun onPlaybackStateChanged(s: Int) { if (s == Player.STATE_ENDED && state == "playing") finishRange() }
    }

    private fun tell(next: String, extra: JSONObject = JSONObject()) {
        state = next
        emit(extra.put("id", id).put("state", next).put("position", player?.currentPosition ?: startMs))
    }

    /** الفيديو كاملًا داخل المشهد: لا قص ولا مط لنسبة غير 16:9. */
    private fun applySize(size: VideoSize) {
        if (size.width <= 0 || size.height <= 0 || fit.width <= 0) return
        val ratio = size.width * size.pixelWidthHeightRatio / size.height
        val w = minOf(fit.width.toFloat(), fit.height * ratio)
        texture.layoutParams = FrameLayout.LayoutParams(w.toInt(), (w / ratio).toInt(), Gravity.CENTER)
    }

    fun load(id: String, c: Candidate, startMs: Long, endMs: Long, tune: PlayerTune = PlayerTune()) {
        stop()
        this.id = id; candidate = c; this.startMs = startMs; this.endMs = maxOf(startMs, endMs)
        MediaCache.acquire(activity); cached = true
        val control = PlaybackBuffering.moment(Runtime.getRuntime().maxMemory()).apply { limitUs = (this@MomentPlayer.endMs - startMs + EXTRA_MS) * 1000 }
        load = control
        mediaId = "${c.id}|moment|$id"
        val p = ExoPlayer.Builder(activity)
            .setAudioAttributes(androidx.media3.common.AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setLoadControl(control)
            .build()
        player = p
        val languages = PlayerLanguages(p, tune).apply { prefer() }
        p.addListener(object : Player.Listener { override fun onTracksChanged(tracks: androidx.media3.common.Tracks) { languages.chooseAudio(mediaId) } })
        p.addListener(listener)
        if (box.parent == null) { host.addView(veil, match()); host.addView(box, FrameLayout.LayoutParams((320 * density).toInt(), (180 * density).toInt(), Gravity.TOP or Gravity.LEFT)) }
        box.alpha = 0f; frame.visibility = View.GONE
        p.setVideoTextureView(texture)
        tell("loading", JSONObject().put("buffered", 0))
        p.setMediaSource(CandidateMediaSources.create(c, MediaTransport.factory(activity, c, client()), true, mediaId).mediaSource, startMs)
        p.playWhenReady = false
        p.prepare()
        main.post(tick)
    }

    /** مستطيل المشهد بوحدة CSS من WebView بعرض الجهاز: الكثافة وحدها تحوّله. */
    fun place(id: String, x: Double, y: Double, width: Double, height: Double, radius: Double, clipTop: Double, clipBottom: Double, hidden: Boolean) {
        if (id != this.id || player == null) return
        val origin = IntArray(2).also(host::getLocationInWindow)
        val web = activity.findViewById<View>(com.getcapacitor.android.R.id.webview)
        val at = IntArray(2).also { web?.getLocationInWindow(it) ?: run { it[0] = origin[0]; it[1] = origin[1] } }
        val left = (at[0] - origin[0] + x * density).toInt()
        val top = (at[1] - origin[1] + y * density).toInt()
        val w = (width * density).toInt().coerceAtLeast(1)
        val h = (height * density).toInt().coerceAtLeast(1)
        home = Rect(left, top, left + w, top + h)
        this.radius = (radius * density).toFloat()
        val lp = box.layoutParams as FrameLayout.LayoutParams
        if (lp.width != w || lp.height != h) { lp.width = w; lp.height = h; box.layoutParams = lp; box.post { player?.videoSize?.let(::applySize) } }
        box.translationX = left.toFloat(); box.translationY = top.toFloat()
        box.clipBounds = if (clipTop > 0 || clipBottom > 0) Rect(0, (clipTop * density).toInt(), w, h - (clipBottom * density).toInt()) else null
        box.invalidateOutline()
        box.alpha = if (hidden) 0f else 1f
    }

    fun play(id: String, from: Long?) {
        val p = player?.takeIf { id == this.id } ?: return
        if (from != null) p.seekTo(from) else if (state == "ended") p.seekTo(startMs)
        p.playWhenReady = true
        tell("playing")
    }

    fun pause(id: String) {
        val p = player?.takeIf { id == this.id } ?: return
        p.playWhenReady = false
        tell("paused"); still()
    }

    private fun finishRange() { player?.playWhenReady = false; tell("ended"); still() }

    /** الإطار الظاهر صورةً على البطاقة: بلا فيديو تحته لا يعود المشهد فارغًا. */
    private fun still() {
        val at = id
        val bmp = runCatching { texture.getBitmap(STILL_W, STILL_H) }.getOrNull() ?: return
        encoder.execute {
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, 82, out)
            val src = "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            main.post { if (at == id) emit(JSONObject().put("id", at).put("state", state).put("position", player?.currentPosition ?: startMs).put("still", src)) }
        }
    }

    /**
     * من البطاقة إلى المشغّل. الشاشة طولية والمشغّل بالعرض: الطبقة تكبر وتلف 90° معًا، فتكون الصورة في مكانها الفيزيائي
     * نفسه حين يفتح [PlayerActivity] بالعرض. [open] يفتحه بعد وصولها، والفيديو لا يقف.
     */
    fun grow(id: String, open: () -> Unit): Boolean {
        val p = player?.takeIf { id == this.id } ?: return false
        val from = home ?: Rect(0, 0, host.width, host.height)
        p.playWhenReady = true
        val w = host.width.toFloat(); val h = host.height.toFloat()
        val portrait = h > w
        val longW = if (portrait) h else w; val longH = if (portrait) w else h
        box.clipBounds = null; box.alpha = 1f
        veil.visibility = View.VISIBLE
        val lp = box.layoutParams as FrameLayout.LayoutParams
        lp.width = longW.toInt(); lp.height = longH.toInt(); box.layoutParams = lp
        box.pivotX = longW / 2; box.pivotY = longH / 2
        box.post { applySize(p.videoSize) }
        val sx = from.width() / longW; val sy = from.height() / longH
        val fromX = from.exactCenterX() - longW / 2; val fromY = from.exactCenterY() - longH / 2
        val toX = (w - longW) / 2; val toY = (h - longH) / 2
        val turn = if (portrait) 90f else 0f
        val r = radius
        animate(DUR_EXPAND) { t ->
            box.translationX = lerp(fromX, toX, t); box.translationY = lerp(fromY, toY, t)
            box.scaleX = lerp(sx, 1f, t); box.scaleY = lerp(sy, 1f, t)
            box.rotation = turn * t
            radius = lerp(r / sx, 0f, t); box.invalidateOutline()
            veil.alpha = (t * 1.6f).coerceAtMost(1f)
            if (t >= 1f) {
                // أُوقفت أو بُدّلت أثناء تكبيرها: لا مشغّل يُسلَّم. كان التطبيق يسقط
                val chosen = candidate; val loaded = load
                if (chosen == null || loaded == null) return@animate
                val shot = runCatching { texture.getBitmap(COVER_W, COVER_H) }.getOrNull()
                // الطبقة تبقى تحت المشغّل حتى يظهر، ثم تنتظر رجوعه
                frame.setImageBitmap(shot); frame.visibility = View.VISIBLE
                handoff = id to Handoff(p, chosen.id, mediaId, shot, loaded)
                away = true; returning = false
                // المشغّل لم يفتح: لا يبقى فيديو بلا صاحب
                main.postDelayed({ if (handoff?.first == id) { handoff?.second?.player?.release(); handoff = null } }, 10_000)
                current = WeakReference(this)
                main.removeCallbacks(tick)
                p.removeListener(listener)
                p.clearVideoTextureView(texture)
                player = null; state = ""
                open()
            }
        }
        return true
    }

    /** أُغلق المشغّل: آخر إطار يصغر من الشاشة إلى البطاقة نفسها. */
    fun returned(last: Bitmap?) {
        releaseCache()
        returning = true
        val to = home
        if (to == null || box.parent == null) return clear()
        last?.let(frame::setImageBitmap)
        frame.visibility = View.VISIBLE
        val longW = box.layoutParams.width.toFloat(); val longH = box.layoutParams.height.toFloat()
        val w = host.width.toFloat(); val h = host.height.toFloat()
        val turn = if (h > w) 90f else 0f
        val sx = to.width() / longW; val sy = to.height() / longH
        animate(DUR_BACK) { t ->
            box.translationX = lerp((w - longW) / 2, to.exactCenterX() - longW / 2, t); box.translationY = lerp((h - longH) / 2, to.exactCenterY() - longH / 2, t)
            box.scaleX = lerp(1f, sx, t); box.scaleY = lerp(1f, sy, t); box.rotation = turn * (1 - t)
            veil.alpha = 1 - t
            if (t >= 1f) clear()
        }
    }

    /** عاد التطبيق للواجهة. مشغّل أُغلق بلا أن يسلّم صورته (نظام أو خطأ): سواد الانتقال لا يبقى فوق الشاشة. */
    fun resumed() { if (away) main.postDelayed({ if (away && !returning) { releaseCache(); clear() } }, 600) }
    /** ذهب التطبيق للخلفية: لا صوت يبقى خلفه. الواجهة توقفها كلها بعده (moments.js: rest). */
    fun background() { player?.playWhenReady = false }

    private fun animate(ms: Long, step: (Float) -> Unit) {
        // «تقليل الحركة»: فورًا، كما في بقية التطبيق
        if (!ValueAnimator.areAnimatorsEnabled()) return step(1f)
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = ms
            // الشيء نفسه ينتقل من مكان إلى مكان: منحنى الانتقال (EASE.move)، لا الدخول الذي يقفز أوله
            interpolator = PathInterpolator(.4f, 0f, .2f, 1f)
            addUpdateListener { step(it.animatedValue as Float) }
        }.start()
    }
    private fun lerp(a: Float, b: Float, t: Float) = a + (b - a) * t
    private fun match() = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    private fun releaseCache() { if (cached) { cached = false; MediaCache.release(activity) } }

    private fun clear() {
        away = false; returning = false
        box.alpha = 0f; veil.visibility = View.GONE; veil.alpha = 0f
        frame.visibility = View.GONE; frame.setImageBitmap(null)
        box.rotation = 0f; box.scaleX = 1f; box.scaleY = 1f
        (box.parent as? ViewGroup)?.removeView(box); (veil.parent as? ViewGroup)?.removeView(veil)
    }

    fun stop(only: String? = null) {
        if (only != null && only != id) return
        main.removeCallbacks(tick)
        player?.let { it.removeListener(listener); it.release() }
        player = null; load = null; candidate = null; id = null; state = ""
        // مشغّل كبر من هنا يملك الكاش الآن بنفسه؛ حجز البطاقة يُفك عند رجوعه
        if (handoff == null) releaseCache()
        if (current?.get() !== this) clear()
    }

    fun destroy() { current = current?.takeIf { it.get() !== this }; stop(); clear(); encoder.shutdown() }

    companion object {
        private const val EXTRA_MS = 3_000L
        private const val STILL_W = 960
        private const val STILL_H = 540
        private const val COVER_W = 1280
        private const val COVER_H = 720
        /** نفس رموز الحركة: DUR.expand وDUR.page (motion-system.js). */
        private const val DUR_EXPAND = 560L
        private const val DUR_BACK = 400L
        private var handoff: Pair<String, Handoff>? = null
        private var current: WeakReference<MomentPlayer>? = null

        /** المشغّل الكامل يتسلّم اللحظة: مرة واحدة، وللمرشح نفسه وحده. حدّ التنزيل يُرفع هنا. */
        internal fun take(id: String, candidate: String?): Handoff? {
            val h = handoff ?: return null
            handoff = null
            if (h.first != id || h.second.candidate != candidate) { h.second.player.release(); return null }
            h.second.load.limitUs = null
            return h.second
        }
        /** المشغّل الذي كبر من بطاقة يُغلق: صورته الأخيرة ترجع إليها. */
        internal fun returned(last: Bitmap?) { val m = current?.get(); current = null; m?.returned(last) }
    }
}
