package com.vantara.anime.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Outline
import android.graphics.SurfaceTexture
import android.graphics.drawable.GradientDrawable
import android.media.MediaMetadataRetriever
import android.os.Handler
import android.os.SystemClock
import android.view.Gravity
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.source.MediaSource
import java.util.TreeMap
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.max

/**
 * معاينة شريط التقدم (طلب المالك 15 نوفمبر، مثل CloudStream): مربع فوق المقبض يتبع الإصبع ويعرض إطار الموضع ووقته،
 * وحدك أو في غرفة، ولما قدّامك لا لما مررت عليه فقط.
 *
 * مصادر الإطار، كلها في ذاكرة واحدة مرتبة بالوقت:
 *  1. «لوحة القصة»: مشغّل معاينة صامت (فيديو فقط، أقل جودة، أقرب إطار مفتاحي) يجهّز في الخلفية ~24 إطارًا للحلقة
 *     من المتباعد إلى المتقارب (التورنت: كل دقيقتين على الأكثر). لا يعمل إلا والمشاهدة مستقرة ومخزونها كافٍ.
 *     التورنت عبر قارئ معاينة لا يحرّك نافذة المشاهدة (TorrentEngine.previewDataSourceFactory).
 *  2. أثناء السحب: نفس المشغّل يقفز لموضع الإصبع، وكل إطار يصل يُحفظ.
 *  3. ما شاهدته: إطار من المشغّل نفسه كل ~12 ث (PixelCopy).
 *  4. ما حُفظ من قبل للحلقة نفسها (PreviewShelf): يحضر قبل أن يُسأل السيرفر عن شيء، فالحلقة المعادة أو سيرفر آخر لها فوري.
 * المشغّل يرسم في سطح مخفي خلف الفيديو (`probe`)، والمربع يعرض صورًا ثابتة فقط: لا سطح فيديو ثانٍ يظهر ويختفي.
 * لا مربع أسود أبدًا: إن لم يتوفر إطار قريب يُعرض أقرب إطار موجود (أو خلفية العمل) باهتًا مع دوّارة حتى يصل.
 */
class SeekPreview(private val ctx: Context, private val main: Handler) {
    private fun dp(v: Number) = ctx.dp(v)

    private val boxW = dp(176)
    private var boxH = dp(99)
    private val frameW = 256
    private var frameH = 144

    private val still = ImageView(ctx).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
    private val ring = View(ctx).apply {
        background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setStroke(dp(1.5f), 0x66FFFFFF) }
    }
    private val wait = android.widget.ProgressBar(ctx).apply {
        isIndeterminate = true
        indeterminateTintList = android.content.res.ColorStateList.valueOf(Color.WHITE)
        visibility = View.GONE
    }
    /** خلفية العمل: آخر احتياط قبل أول إطار، فلا يبقى المربع أسود. */
    var fallbackArt: Bitmap? = null
    private val time = TextView(ctx).apply {
        setTextColor(Color.WHITE); textSize = 13f; typeface = android.graphics.Typeface.DEFAULT_BOLD
        background = GradientDrawable().apply { cornerRadius = dp(8).toFloat(); setColor(0xB3000000.toInt()) }
        setPadding(dp(8), dp(2), dp(8), dp(3))
    }
    /** المربع (يُضاف إلى جذر المشغّل فوق كل الطبقات). */
    val view: FrameLayout = FrameLayout(ctx).apply {
        background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(0xFF0B0E16.toInt()) }
        outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) = outline.setRoundRect(0, 0, view.width, view.height, dp(12).toFloat())
        }
        clipToOutline = true
        elevation = dp(10).toFloat()
        addView(still, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        addView(ring, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        addView(wait, FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER))
        addView(time, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = dp(6) })
        visibility = View.GONE
    }

    /**
     * سطح مشغّل المعاينة: يُضاف أول ابن في جذر المشغّل (خلف الفيديو، فلا يُرى) ليبقى يُرسم وتُقرأ صوره بـgetBitmap.
     * سطح مخفي (GONE/INVISIBLE) لا يُنشأ أصلًا، ولهذا هو تحت الفيديو لا مخفيًا.
     */
    val probe = TextureView(ctx).apply {
        surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {}
            override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {}
            override fun onSurfaceTextureDestroyed(surface: SurfaceTexture) = true
            override fun onSurfaceTextureUpdated(surface: SurfaceTexture) = frameArrived()
        }
    }
    // في المنتصف: الفيديو يغطي المنتصف دائمًا (الحواف السوداء الجانبية قد لا تُرسم فوقها)
    val probeSize get() = FrameLayout.LayoutParams(frameW, frameH, Gravity.CENTER)

    // ───── الإطارات ─────
    private val frames = TreeMap<Long, Bitmap>()
    private var watchBucketMs = 12_000L
    private var lastCaptureAt = -1L
    private var copying = false
    private var durationMs = 0L

    // ───── مشغّل المعاينة ─────
    private var source: (() -> MediaSource)? = null
    private var torrent = false
    private var localFile: String? = null
    private val localDecoder = Executors.newSingleThreadExecutor()
    private val shelf = PreviewShelf(java.io.File(ctx.cacheDir, "seek-preview"))
    private val disk = Executors.newSingleThreadExecutor()
    /** هوية الحلقة بلا مدتها؛ والمفتاح بعد أن تُعرف المدة. */
    private var identity: ((Long) -> String?)? = null
    private var shelfKey: String? = null
    private var localBusy = false
    @Volatile private var generation = 0L
    private var released = false
    private var preview: ExoPlayer? = null
    private var seekingTo = -1L
    private var seekStartedAt = 0L
    private var wantedMs = -1L
    private var dragging = false
    private var storyboard = ArrayList<PreviewPlan.Slot>()
    private val attempts = HashMap<Long, Int>()
    private var restUntil = 0L
    private val giveUp = Runnable { if (seekingTo >= 0) { failed(seekingTo); seekingTo = -1; pump() } }
    // الإصبع واقف على موضع جديد وقفزة قديمة ما زالت معلّقة: يُعاد الفحص بعد المهلة
    private val recheck = Runnable { pump() }

    /** سيرفر جديد: إطارات ولوحة قصة جديدة. `torrent`: القفزات أبطأ (قطع تُنزَّل)، فالمهلة أطول والراحة بينها أطول. */
    fun bind(source: (() -> MediaSource)?, torrent: Boolean, localFile: String? = null, identity: ((Long) -> String?)? = null) {
        generation++
        this.identity = identity
        shelfKey = null
        wantedMs = -1L
        restUntil = 0L
        this.localFile = localFile
        releasePlayer()
        still.setImageDrawable(null)
        frames.values.forEach { it.recycle() }
        frames.clear()
        lastCaptureAt = -1L
        storyboard.clear(); attempts.clear(); durationMs = 0L
        this.source = source
        this.torrent = torrent
    }

    fun aspect(width: Int, height: Int) {
        if (width <= 0 || height <= 0) return
        boxH = (boxW * height.toFloat() / width).toInt().coerceIn(dp(72), dp(132))
        val h = (frameW * height.toFloat() / width).toInt().coerceIn(96, 192)
        if (h != frameH) { frameH = h; probe.layoutParams = probe.layoutParams?.apply { this.height = h } }
    }

    /**
     * كل 500ms من المشغّل: يلتقط ما تشاهده، ويُكمل لوحة القصة إن كانت المشاهدة مستقرة (`healthy`: تعمل، وقدّامها مخزون).
     */
    fun tick(surface: View?, positionMs: Long, duration: Long, playing: Boolean, healthy: Boolean) {
        if (duration > 0 && duration != durationMs) {
            durationMs = duration
            watchBucketMs = max(12_000L, duration / 120)
            storyboard = ArrayList(PreviewPlan.slots(duration, torrent))
            recall(duration)
        }
        if (playing) capture(surface, positionMs)
        if (localFile == null && healthy && !dragging && seekingTo < 0 && SystemClock.uptimeMillis() >= restUntil) nextStory(positionMs)
    }

    /** ما حُفظ لهذه الحلقة من قبل يدخل الذاكرة من القرص، ولوحة القصة تكمل الناقص وحده. */
    private fun recall(duration: Long) {
        val key = identity?.invoke(duration)?.takeIf { it != shelfKey } ?: return
        shelfKey = key
        val mine = generation
        disk.execute {
            for (at in shelf.times(key)) {
                if (mine != generation) return@execute
                val bmp = shelf.read(key, at)?.let { android.graphics.BitmapFactory.decodeByteArray(it, 0, it.size) } ?: continue
                main.post {
                    if (mine != generation || released || frames.containsKey(at) || frames.size >= 120) { bmp.recycle(); return@post }
                    frames[at] = bmp
                    onStored?.invoke()
                    if (dragging) showStill(shownMs)
                }
            }
            shelf.trim(key)
        }
    }

    /** نسخة مضغوطة إلى القرص. الضغط خارج الخيط الرئيسي، ومن نسخة مستقلة: الأصل قد يُعاد تدويره. */
    private fun remember(at: Long, bmp: Bitmap) {
        val key = shelfKey ?: return
        if (released) return
        val copy = runCatching { bmp.copy(Bitmap.Config.RGB_565, false) }.getOrNull() ?: return
        disk.execute {
            val out = java.io.ByteArrayOutputStream(16_384)
            if (copy.compress(Bitmap.CompressFormat.JPEG, 72, out)) shelf.put(key, at, out.toByteArray())
            copy.recycle()
        }
    }

    private fun nextStory(positionMs: Long) {
        if (source == null || storyboard.isEmpty()) return
        // ما له إطار قريب (من المشاهدة أو السحب) لا يُكرَّر
        val near = if (torrent) max(15_000L, watchBucketMs) else PreviewPlan.step(durationMs, false) / 2
        storyboard.removeAll { frameNear(it.atMs, near) || (attempts[it.atMs] ?: 0) >= 3 }
        val next = PreviewPlan.next(storyboard, positionMs) ?: return
        wantedMs = next.atMs
        pump()
    }

    private fun frameNear(ms: Long, within: Long): Boolean {
        val lo = frames.floorKey(ms); val hi = frames.ceilingKey(ms)
        return (lo != null && ms - lo <= within) || (hi != null && hi - ms <= within)
    }

    private fun capture(surface: View?, positionMs: Long) {
        val sv = surface as? SurfaceView ?: return
        if (copying || durationMs <= 0 || !sv.holder.surface.isValid) return
        val bucket = positionMs / watchBucketMs * watchBucketMs
        if (bucket == lastCaptureAt || frames.containsKey(bucket)) return
        val bmp = Bitmap.createBitmap(frameW, frameH, Bitmap.Config.ARGB_8888)
        copying = true
        lastCaptureAt = bucket
        val captureGeneration = generation
        runCatching {
            PixelCopy.request(sv, bmp, { result ->
                copying = false
                if (captureGeneration == generation && result == PixelCopy.SUCCESS && !blank(bmp)) store(bucket, bmp) else bmp.recycle()
            }, main)
        }.onFailure { copying = false; bmp.recycle() }
    }

    // ───── شريط «اللحظة» (MomentStudio): الإطارات نفسها والمشغّل نفسه، لا مشغّل ثالث ─────
    var onStored: (() -> Unit)? = null
    fun nearest(ms: Long, within: Long): Bitmap? = listOfNotNull(frames.floorEntry(ms), frames.ceilingEntry(ms))
        .minByOrNull { abs(it.key - ms) }?.takeIf { abs(it.key - ms) <= within }?.value
    /** يطلب إطارًا واحدًا بعد ما هو جارٍ. ما فشل ثلاثًا لا يُعاد. */
    fun want(ms: Long): Boolean {
        if (seekingTo >= 0 || localBusy || (attempts[ms] ?: 0) >= 3) return false
        wantedMs = ms
        pump()
        return true
    }

    private fun store(at: Long, bmp: Bitmap) {
        remember(at, bmp)
        onStored?.let { main.post(it) }
        frames.put(at, bmp)?.let { old -> if (old !== bmp) { if (isShowing(old)) still.setImageBitmap(bmp); old.recycle() } }
        if (frames.size > 120) {
            val oldest = frames.entries.firstOrNull { it.key != at && !isShowing(it.value) }
            oldest?.let { frames.remove(it.key)?.recycle() }
        }
    }
    private fun isShowing(b: Bitmap) = (still.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap === b

    /** إطار أسود تمامًا (قبل أول إطار أو محتوى محمي) لا يُحفظ. */
    private fun blank(b: Bitmap): Boolean {
        val xs = intArrayOf(b.width / 4, b.width / 2, b.width * 3 / 4)
        val ys = intArrayOf(b.height / 4, b.height / 2, b.height * 3 / 4)
        return xs.all { x -> ys.all { y -> (b.getPixel(x, y) and 0xFFFFFF) == 0 } }
    }

    /** بداية السحب أو حركته: `centerX` مركز المقبض و`top` أعلى صف الوقت، كلاهما بإحداثيات جذر المشغّل. */
    fun show(ms: Long, centerX: Float, top: Float, parentWidth: Int) {
        dragging = true
        if (view.visibility != View.VISIBLE) {
            view.layoutParams = (view.layoutParams as? FrameLayout.LayoutParams ?: FrameLayout.LayoutParams(boxW, boxH)).apply {
                width = boxW; height = boxH; gravity = Gravity.TOP or Gravity.LEFT
            }
            view.visibility = View.VISIBLE
            emerge()
        } else if (hiding) emerge()
        val margin = dp(12).toFloat()
        view.translationX = (centerX - boxW / 2f).coerceIn(margin, max(margin, parentWidth - boxW - margin))
        view.translationY = top - boxH - dp(6)
        time.text = ClipMath.clock(ms)
        shownMs = ms
        showStill(ms)
        // إطار دقيق للموضع إن لم يكن هناك إطار خلال ثانيتين منه
        if (!frameNear(ms, 2_000L)) { wantedMs = ms; pump() }
    }

    /** المشغّل في الخلفية: لا إطارات تُجهَّز لأحد، ومفكّك الفيديو الثاني وقارئه يُتركان. يُبنيان عند أول طلب بعد العودة. */
    fun background() {
        hide()
        releasePlayer()
    }

    fun hide() {
        dragging = false
        wantedMs = -1L
        main.removeCallbacks(recheck)
        if (view.visibility != View.VISIBLE || hiding) return
        // يرجع إلى المقبض الذي خرج منه: ينكمش ويتلاشى، ثم يُخفى
        hiding = true
        view.animate().cancel()
        view.animate().scaleX(0.72f).scaleY(0.72f).alpha(0f).translationYBy(dp(6).toFloat())
            .setDuration(170).setInterpolator(android.view.animation.PathInterpolator(0.4f, 0f, 1f, 1f))
            .withEndAction { hiding = false; view.visibility = View.GONE }
            .start()
    }

    private var hiding = false

    /**
     * دخول المعاينة (طلب المالك، 4 ديسمبر: «الصورة تطلع بسلاسة وتكبر»): تنمو من نقطة المقبض أسفلها، من 0.55 إلى حجمها
     * بنابض خفيف يتجاوز قليلًا ثم يستقر، مع ظهور سريع. تقليل الحركة في النظام يجعلها فورية.
     */
    private fun emerge() {
        hiding = false
        view.animate().cancel()
        view.pivotX = boxW / 2f
        view.pivotY = boxH.toFloat()
        val still = android.provider.Settings.Global.getFloat(ctx.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        if (still) { view.scaleX = 1f; view.scaleY = 1f; view.alpha = 1f; return }
        if (view.alpha >= 1f && view.scaleX >= 1f) { view.scaleX = 0.55f; view.scaleY = 0.55f; view.alpha = 0f }
        view.animate().scaleX(1f).scaleY(1f).alpha(1f)
            .setDuration(320).setInterpolator(android.view.animation.OvershootInterpolator(1.1f))
            .withEndAction(null)
            .start()
    }

    /** أقرب إطار مهما بَعُد (لا مربع أسود)؛ البعيد والبديل يبهتان وتدور الدوّارة. */
    private fun showStill(ms: Long) {
        val lo = frames.floorEntry(ms); val hi = frames.ceilingEntry(ms)
        val best = listOfNotNull(lo, hi).minByOrNull { abs(it.key - ms) }
        val exact = best != null && abs(best.key - ms) <= PreviewPlan.tolerance(durationMs, torrent)
        val image = best?.value ?: fallbackArt
        if (image == null) still.setImageDrawable(null) else if (!isShowing(image)) still.setImageBitmap(image)
        still.alpha = if (exact) 1f else 0.45f
        wait.visibility = if (exact) View.GONE else View.VISIBLE
    }

    private fun player(): ExoPlayer? {
        preview?.let { return it }
        val make = source ?: return null
        return runCatching {
            ExoPlayer.Builder(ctx).setLoadControl(PlaybackBuffering.preview()).build().apply {
                trackSelectionParameters = trackSelectionParameters.buildUpon()
                    .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                    .setMaxVideoSize(854, 480)
                    .setForceLowestBitrate(true)
                    .build()
                setSeekParameters(SeekParameters.CLOSEST_SYNC)
                volume = 0f
                setVideoTextureView(probe)
                addListener(object : Player.Listener {
                    override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                        // قارئ المعاينة فشل (قطعة لم تصل، رابط انتهى): يُعاد بناؤه عند الطلب التالي
                        if (seekingTo >= 0) failed(seekingTo)
                        main.post { releasePlayer(); restUntil = SystemClock.uptimeMillis() + 10_000L }
                    }
                })
                setMediaSource(make())
                playWhenReady = false
                prepare()
            }
        }.getOrNull()?.also { preview = it }
    }

    /** قفزة واحدة في الطريق دائمًا: لا طابور خلف الإصبع، والسحب يسبق لوحة القصة. */
    private fun pump() {
        if (released || localBusy || wantedMs < 0) return
        if (seekingTo >= 0) {
            // التورنت ولوحة القصة ينتظران القفزة الجارية كما كان
            if (!dragging || torrent) return
            val inFlight = SystemClock.uptimeMillis() - seekStartedAt
            if (!PreviewPlan.redirect(inFlight, seekingTo, wantedMs, torrent)) {
                main.removeCallbacks(recheck)
                main.postDelayed(recheck, (PreviewPlan.REDIRECT_AFTER_MS - inFlight).coerceAtLeast(200L))
                return
            }
        }
        val path = localFile
        if (path != null) {
            decodeLocal(path)
            return
        }
        val p = player() ?: return
        val target = wantedMs
        wantedMs = -1L
        seekingTo = target
        seekStartedAt = SystemClock.uptimeMillis()
        p.seekTo(target)
        main.removeCallbacks(giveUp)
        main.postDelayed(giveUp, if (torrent) 30_000L else 8_000L)
    }

    /** ملف MP4/MKV ونحوه: استخراج إطار عند الطلب من القرص، من دون سطح أو جلسة شبكة. */
    private fun decodeLocal(path: String) {
        val requestGeneration = generation
        val at = wantedMs
        val height = frameH
        wantedMs = -1L
        localBusy = true
        localDecoder.execute {
            val bitmap = runCatching {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(path)
                    retriever.getScaledFrameAtTime(at * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, frameW, height)
                } finally {
                    retriever.release()
                }
            }.getOrNull()
            main.post {
                localBusy = false
                if (requestGeneration != generation) {
                    bitmap?.recycle()
                } else if (bitmap != null) {
                    store(at, bitmap)
                    if (dragging) showStill(shownMs)
                } else {
                    // حاوية يشغّلها Media3 ولا يستخرج إطارها نظام Android.
                    localFile = null
                    if (dragging && wantedMs < 0) wantedMs = at
                }
                pump()
            }
        }
    }

    /** إطار جديد في سطح المعاينة: يُحفظ عند موضعه ويُعرض إن كان الإصبع قريبًا منه. */
    private fun frameArrived() {
        val at = seekingTo
        if (at < 0 || SystemClock.uptimeMillis() - seekStartedAt < 40) return
        main.removeCallbacks(giveUp)
        seekingTo = -1
        val bmp = runCatching { probe.getBitmap(Bitmap.createBitmap(frameW, frameH, Bitmap.Config.ARGB_8888)) }.getOrNull()
        if (bmp != null && !blank(bmp)) {
            store(at, bmp)
            storyboard.removeAll { it.atMs == at }
            if (dragging) showStill(shownMs)
        } else bmp?.recycle()
        // راحة بين إطارات لوحة القصة: لا تزاحم المشاهدة (التورنت أطول)
        if (!dragging) restUntil = SystemClock.uptimeMillis() + if (torrent) 4_000L else 400L
        pump()
    }

    private var shownMs = 0L

    private fun failed(at: Long) { attempts[at] = (attempts[at] ?: 0) + 1 }

    private fun releasePlayer() {
        main.removeCallbacks(giveUp)
        main.removeCallbacks(recheck)
        preview?.release()
        preview = null
        seekingTo = -1L
    }

    fun release() {
        released = true
        generation++
        localDecoder.shutdown()
        disk.shutdown()
        hide()
        releasePlayer()
        still.setImageDrawable(null)
        frames.values.forEach { it.recycle() }
        frames.clear()
    }
}
