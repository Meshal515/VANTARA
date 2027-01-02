package com.vantara.anime.player

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.view.Gravity
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.PathInterpolator
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.core.graphics.PathParser
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.ui.PlayerView
import com.vantara.anime.stream.Candidate
import okhttp3.OkHttpClient

/** عرض صورة الفريم المرسلة: حادة على أي جوال، ونحو 100 كيلوبايت. */
private const val PICTURE_WIDTH = 1280

/**
 * «اللحظة» داخل المشغّل: الفيديو نفسه يصغر إلى إطاره ويبقى يعمل، وتحته شريط صوره، وبجانبه النجوم والكلمة ولمن.
 *
 * - لا مشغّل ثانٍ للمعاينة: المشغّل يدور داخل المقطع، والصور من [SeekPreview] نفسها.
 * - الإرسال مكان وزمن لا ملف (قرار المالك): صديقك يشغّله من مصدره. و«حفظ» و«مشاركة» يصنعان ملفًا على هذا الجهاز وحده.
 * - الإغلاق يعيد الفيديو إلى الشاشة من إطاره، وإلى لحظته الأصلية ([onClosed]).
 */
@OptIn(UnstableApi::class)
@SuppressLint("ViewConstructor")
class MomentStudio(
    private val activity: PlayerActivity,
    private val root: FrameLayout,
    private val video: PlayerView,
    private val player: ExoPlayer,
    private val candidate: Candidate,
    private val momentMs: Long,
    private val durationMs: Long,
    client: OkHttpClient,
    private val unit: String,
    private val title: String,
    private val cinema: Boolean,
    private val targets: List<Target>,
    private val preview: SeekPreview,
    private val keyframeAt: (Long) -> Long?,
    private val avatar: (Target, (Bitmap?) -> Unit) -> Unit,
    /** معها الإطار الظاهر لحظة الإرسال: صديقك يرى ما رأيته أنت، لا إطار مصدره الذي يبدأ قبله أو بعده. null: تعذّر التقاطه. */
    private val onSend: (Moment, Bitmap?) -> Unit,
    start: Kind = Kind.CLIP,
    private val onClosed: () -> Unit,
) {
    /** لمن: شخص، أو مجموعة ([group]، ومعرّفها null = مجموعة الخادم). */
    data class Target(val id: String?, val name: String, val group: Boolean, val image: String? = null)
    /** WHOLE: الحلقة كلها ترشيحًا بنجومها، بلا زمن. */
    enum class Kind { CLIP, FRAME, WHOLE }
    data class Moment(val kind: Kind, val range: ClipRange, val stars: Int, val note: String, val to: List<Target>)

    private val ctx = activity
    private val main = Handler(Looper.getMainLooper())
    private val exporter = ClipExporter(ctx, client)
    private val ease = PathInterpolator(.16f, 1f, .3f, 1f)
    private val corner = ctx.dp(if (cinema) 6 else 18).toFloat()
    private var range = MomentMath.initial(momentMs, durationMs)
    private var frameMs = momentMs
    private var kind = Kind.CLIP
    private val clip get() = kind == Kind.CLIP
    private var stars = 0
    private val picked = LinkedHashSet<Target>()
    private var closed = false
    private var dragging = false
    private var lastScrub = 0L
    private var grown = 0f

    private val layer = FrameLayout(ctx).apply { layoutDirection = View.LAYOUT_DIRECTION_LTR; swallowTouches() }
    private val strip: MomentStrip
    private val clock = ctx.label("", 13f, 0xFFD0D0D0.toInt(), bold = true).apply { textDirection = View.TEXT_DIRECTION_LTR }
    private val length = ctx.label("", 13f, Color.WHITE, bold = true)
    private val send = action("", primary = true) { deliver() }
    private val starViews = ArrayList<ImageView>()
    private val note: EditText
    private val panel: LinearLayout
    private val people: LinearLayout
    private val kinds = ArrayList<TextView>()
    private val quiet: LinearLayout
    private val top: LinearLayout

    private val tick = object : Runnable {
        override fun run() {
            if (closed) return
            if (clip && !dragging) {
                val pos = player.currentPosition
                strip.headMs = pos
                if (pos >= range.endMs || pos < range.startMs - 400) player.seekTo(range.startMs)
            }
            main.postDelayed(this, 40)
        }
    }
    private val fetch = object : Runnable { override fun run() { if (!closed) { nextThumb(); main.postDelayed(this, 700) } } }

    init {
        val (lo, hi) = MomentMath.window(momentMs, durationMs)
        strip = MomentStrip(ctx, lo, hi) { ms -> preview.nearest(ms, ((hi - lo) / 10).coerceAtLeast(2_500)) }.apply {
            onMove = { grab, to -> move(grab, to, lo, hi) }
            onDone = { dragging = false; if (kind != Kind.WHOLE) settle() }
        }
        preview.onStored = { strip.invalidate(); nextThumb() }

        // الرأس: إغلاق، والعنوان، وحفظ ومشاركة هادئان
        top = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        top.addView(ctx.iconButton(Glyph.Kind.CLOSE, iconDp = 22, boxDp = 48, desc = "ارجع إلى الفيديو") { close() })
        top.addView(LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            addView(ctx.label("اللحظة", 18f, Color.WHITE, bold = true))
            addView(ctx.label("$title · $unit", 12.5f, 0xFFB8B8B8.toInt(), bold = true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = ctx.dp(6); marginEnd = ctx.dp(12) })
        quiet = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(ctx.iconButton(Glyph.Kind.SAVE, iconDp = 22, boxDp = 48, desc = "احفظه في جهازك") { export(save = true) })
            addView(ctx.iconButton(Glyph.Kind.SHARE, iconDp = 22, boxDp = 48, desc = "شاركه خارج فانتارا") { export(save = false) })
        }
        top.addView(quiet)

        // اللوحة: النوع، والنجوم، والكلمة، ولمن
        panel = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        val tabs = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; background = rounded(0xFF1C1C1C.toInt(), ctx.dp(22).toFloat()) }
        for ((label, which) in listOf("مقطع" to Kind.CLIP, "فريم" to Kind.FRAME, (if (cinema && !unit.contains("الحلقة")) "الفيلم" else "الحلقة") to Kind.WHOLE)) {
            val b = ctx.label(label, 15f, Color.WHITE, bold = true).apply {
                gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; minHeight = ctx.dp(44)
                tag = which
                setOnClickListener { setKind(which) }
            }
            kinds += b
            tabs.addView(b, LinearLayout.LayoutParams(0, ctx.dp(44), 1f))
        }
        panel.addView(tabs, row(0))
        val rate = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        for (i in 1..5) {
            val s = ImageView(ctx).apply {
                setImageDrawable(StarDrawable()); scaleType = ImageView.ScaleType.CENTER; contentDescription = "$i من 5"
                setOnClickListener { stars = if (stars == i) 0 else i; paintStars(); pop(this) }
            }
            starViews += s
            rate.addView(s, LinearLayout.LayoutParams(ctx.dp(46), ctx.dp(46)))
        }
        panel.addView(rate, row(4))
        note = EditText(ctx).apply {
            hint = "أضف كلمة"; setHintTextColor(0xFFA0A0A0.toInt()); setTextColor(Color.WHITE); textSize = 15f; typeface = Typeface.DEFAULT_BOLD
            background = rounded(0xFF1C1C1C.toInt(), ctx.dp(22).toFloat())
            setPadding(ctx.dp(18), 0, ctx.dp(18), 0); isSingleLine = true; textDirection = View.TEXT_DIRECTION_FIRST_STRONG_RTL
            // 500 حد الخادم، والنجوم تأخذ أول ستة
            filters = arrayOf(InputFilter.LengthFilter(490))
            // الشاشة بالعرض: لوحة المفاتيح لا تأخذ الشاشة كلها فيغيب الفيديو
            imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_FLAG_NO_FULLSCREEN
        }
        panel.addView(note, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ctx.dp(46)).apply { topMargin = ctx.dp(6) })
        people = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        for (t in targets) people.addView(person(t), LinearLayout.LayoutParams(ctx.dp(66), ViewGroup.LayoutParams.WRAP_CONTENT))
        val scroller = HorizontalScrollView(ctx).apply { isHorizontalScrollBarEnabled = false; layoutDirection = View.LAYOUT_DIRECTION_RTL; addView(people) }
        panel.addView(scroller, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f).apply { topMargin = ctx.dp(10) })
        if (targets.isEmpty()) people.addView(ctx.label("أصدقاؤك يظهرون هنا أول ما يدخلون خادمك", 13f, 0xFFB8B8B8.toInt(), bold = true))
        panel.addView(send, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ctx.dp(48)).apply { topMargin = ctx.dp(6) })

        root.addView(layer, match())
        layer.addView(top); layer.addView(panel); layer.addView(strip); layer.addView(clock); layer.addView(length)
        layer.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob -> if (r - l != or - ol || b - t != ob - ot) layer.post { arrange() } }
        setKind(start); paintStars(); paintSend(); paintTime()
        video.clipToOutline = true
        video.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(v: View, o: Outline) = o.setRoundRect(0, 0, v.width, v.height, if (grown <= 0f) 0f else corner / v.scaleX * grown)
        }
        layer.post { arrange(); shrink(true) }
        player.setSeekParameters(SeekParameters.EXACT)
        player.playWhenReady = true
        main.post(tick); main.postDelayed(fetch, 400)
    }

    private fun match() = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    private fun row(top: Int) = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = ctx.dp(top) }

    // ───── التوزيع: الفيديو يسار، واللوحة يمين، والشريط بعرض الشاشة تحتهما ─────

    private var frameX = 0f; private var frameY = 0f; private var frameScale = 1f
    private fun arrange() {
        val w = layer.width; val h = layer.height
        if (w <= 0 || h <= 0 || closed) return
        val side = maxOf(ctx.dp(20), root.rootWindowInsets?.let { androidx.core.view.WindowInsetsCompat.toWindowInsetsCompat(it).getInsets(androidx.core.view.WindowInsetsCompat.Type.displayCutout()).let { c -> maxOf(c.left, c.right) } } ?: 0)
        val head = ctx.dp(52); val stripH = ctx.dp(if (h > ctx.dp(500)) 76 else 56); val gap = ctx.dp(12)
        val panelW = (w * 0.38f).toInt().coerceIn(ctx.dp(280), ctx.dp(420))
        val stripTop = h - stripH - ctx.dp(16)
        val timeH = ctx.dp(22)
        val roomW = w - side * 2 - panelW - ctx.dp(24); val roomH = stripTop - timeH - head - gap
        val scale = minOf(roomW.toFloat() / w, roomH.toFloat() / h)
        frameScale = scale
        frameX = side + (roomW - w * scale) / 2; frameY = head + (roomH - h * scale) / 2
        top.layoutParams = FrameLayout.LayoutParams(w - side * 2, head, Gravity.TOP or Gravity.LEFT).apply { leftMargin = side }
        panel.layoutParams = FrameLayout.LayoutParams(panelW, stripTop - head - ctx.dp(4) - ctx.dp(6), Gravity.TOP or Gravity.LEFT).apply { leftMargin = w - side - panelW; topMargin = head + ctx.dp(4) }
        strip.layoutParams = FrameLayout.LayoutParams(w - side * 2 + ctx.dp(40), stripH, Gravity.TOP or Gravity.LEFT).apply { leftMargin = side - ctx.dp(20); topMargin = stripTop }
        clock.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, timeH, Gravity.TOP or Gravity.LEFT).apply { leftMargin = frameX.toInt(); topMargin = stripTop - timeH - ctx.dp(2) }
        length.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, timeH, Gravity.TOP or Gravity.LEFT).apply { leftMargin = (frameX + w * scale).toInt() - ctx.dp(46); topMargin = stripTop - timeH - ctx.dp(2) }
        if (grown >= 1f) pose(1f)
    }

    /** موضع الفيديو بين الشاشة (0) وإطاره (1): transform وحده، والسطح نفسه يستمر يرسم. */
    private fun pose(t: Float) {
        grown = t
        video.pivotX = 0f; video.pivotY = 0f
        val s = 1 + (frameScale - 1) * t
        video.scaleX = s; video.scaleY = s
        video.translationX = frameX * t; video.translationY = frameY * t
        video.invalidateOutline()
    }

    private fun shrink(into: Boolean, end: () -> Unit = {}) {
        val parts = listOf<View>(top, panel, strip, clock, length)
        if (!ValueAnimator.areAnimatorsEnabled()) { pose(if (into) 1f else 0f); parts.forEach { it.alpha = if (into) 1f else 0f }; return end() }
        ValueAnimator.ofFloat(if (into) 0f else 1f, if (into) 1f else 0f).apply {
            duration = if (into) 420 else 360
            interpolator = PathInterpolator(.4f, 0f, .2f, 1f)
            addUpdateListener { pose(it.animatedValue as Float); if (it.animatedFraction >= 1f) end() }
        }.start()
        parts.forEachIndexed { i, v ->
            if (into) { v.alpha = 0f; v.translationY = ctx.dp(18).toFloat(); v.animate().alpha(1f).translationY(0f).setDuration(360).setStartDelay(200L + i * 30L).setInterpolator(ease).start() }
            else v.animate().alpha(0f).setStartDelay(0).setDuration(200).start()
        }
    }

    // ───── المقطع والفريم ─────

    private fun setKind(next: Kind) {
        kind = next
        kinds.forEach { b -> val on = b.tag == next; b.background = if (on) rounded(0xFFF2F2F2.toInt(), ctx.dp(22).toFloat()) else null; b.setTextColor(if (on) 0xFF0A0A0A.toInt() else 0xFFD0D0D0.toInt()); b.isSelected = on }
        strip.single = next == Kind.FRAME
        strip.isEnabled = next != Kind.WHOLE
        strip.animate().alpha(if (next == Kind.WHOLE) .25f else 1f).setDuration(200).start()
        if (next == Kind.WHOLE) { strip.headMs = null; player.playWhenReady = true }
        else if (clip) { strip.range = range; settle() } else {
            frameMs = player.currentPosition.coerceIn(0, durationMs)
            player.playWhenReady = false
            player.setSeekParameters(SeekParameters.EXACT); player.seekTo(frameMs)
            strip.range = ClipRange(frameMs, frameMs, frameMs)
        }
        // الملف للمقطع وحده؛ الفريم صورة لا يصنعها محرّك القص
        quiet.visibility = if (clip) View.VISIBLE else View.INVISIBLE
        paintTime(); paintSend()
    }

    private fun move(grab: MomentStrip.Grab, to: Long, lo: Long, hi: Long) {
        if (kind == Kind.WHOLE) return
        dragging = true
        player.playWhenReady = false
        val show: Long
        if (!clip) { frameMs = to.coerceIn(lo, hi); strip.range = ClipRange(frameMs, frameMs, frameMs); show = frameMs } else {
            range = when (grab) {
                MomentStrip.Grab.START -> MomentMath.moveEdge(range, true, to.coerceIn(lo, hi), durationMs)
                MomentStrip.Grab.END -> MomentMath.moveEdge(range, false, to.coerceIn(lo, hi), durationMs)
                MomentStrip.Grab.BODY -> MomentMath.shift(range, to, lo, hi)
            }
            strip.range = range; strip.headMs = null
            show = if (grab == MomentStrip.Grab.END) range.endMs else range.startMs
        }
        paintTime()
        // إطار الموضع في الفيديو نفسه أثناء السحب: أقرب إطار مفتاحي، ثم الدقيق حين ترفع إصبعك
        val now = System.currentTimeMillis()
        if (now - lastScrub > 120) { lastScrub = now; player.setSeekParameters(SeekParameters.CLOSEST_SYNC); player.seekTo(show) }
    }
    private fun settle() {
        player.setSeekParameters(SeekParameters.EXACT)
        if (clip) { player.seekTo(range.startMs); player.playWhenReady = true } else player.seekTo(frameMs)
        nextThumb()
    }
    private fun nextThumb() {
        val slots = strip.slots(); if (slots.size < 2) return
        val near = (slots[1] - slots[0]) / 2
        val missing = slots.filter { preview.nearest(it, near) == null }.sortedBy { kotlin.math.abs(it - range.startMs) }
        for (at in missing) if (preview.want(at)) return
    }
    private fun paintTime() {
        clock.text = when (kind) { Kind.CLIP -> "${ClipMath.clock(range.startMs)} – ${ClipMath.clock(range.endMs)}"; Kind.FRAME -> ClipMath.clock(frameMs); Kind.WHOLE -> "" }
        length.text = if (clip) ClipMath.length(range.durationMs) else ""
    }

    // ───── النجوم والأصدقاء والإرسال ─────

    private fun paintStars() = starViews.forEachIndexed { i, v -> (v.drawable as StarDrawable).on = i < stars; v.isSelected = i < stars }
    private fun pop(v: View) { v.scaleX = .8f; v.scaleY = .8f; v.animate().scaleX(1f).scaleY(1f).setDuration(200).setInterpolator(PathInterpolator(.3f, 1.5f, .5f, 1f)).start() }

    private fun person(t: Target): View {
        val face = FrameLayout(ctx)
        val letter = ctx.label(if (t.group) "" else t.name.take(1), 18f, Color.WHITE, bold = true).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0xFF2A2A2A.toInt()) } }
        val img = ImageView(ctx).apply { scaleType = ImageView.ScaleType.CENTER_CROP; clipToOutline = true; outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) = o.setOval(0, 0, v.width, v.height) } }
        val inner = FrameLayout.LayoutParams(ctx.dp(48), ctx.dp(48), Gravity.CENTER)
        face.addView(letter, inner)
        if (t.group) face.addView(ImageView(ctx).apply { setImageDrawable(PeopleDrawable()); scaleType = ImageView.ScaleType.CENTER_INSIDE }, FrameLayout.LayoutParams(ctx.dp(24), ctx.dp(24), Gravity.CENTER))
        face.addView(img, FrameLayout.LayoutParams(ctx.dp(48), ctx.dp(48), Gravity.CENTER))
        if (t.image != null) avatar(t) { b -> if (b != null) img.setImageBitmap(b) }
        val check = ImageView(ctx).apply { setImageDrawable(Glyph(Glyph.Kind.CHECK, 0xFF0A0A0A.toInt())); background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0xFFF2F2F2.toInt()); setStroke(ctx.dp(2), Color.BLACK) }; setPadding(ctx.dp(5), ctx.dp(5), ctx.dp(5), ctx.dp(5)); visibility = View.GONE }
        face.addView(check, FrameLayout.LayoutParams(ctx.dp(24), ctx.dp(24), Gravity.BOTTOM or Gravity.LEFT))
        return LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; contentDescription = t.name; tag = t
            addView(face, LinearLayout.LayoutParams(ctx.dp(56), ctx.dp(54)))
            addView(ctx.label(t.name, 12f, 0xFFD0D0D0.toInt(), bold = true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; textAlignment = View.TEXT_ALIGNMENT_CENTER; gravity = Gravity.CENTER })
            setOnClickListener {
                // لأشخاص (رسالة لكل واحد) أو لمجموعة واحدة: لا يختلطان، كما في ورقة «رشّح»
                if (t in picked) picked -= t else { if (t.group) picked.clear() else picked.removeAll { p -> p.group }; picked += t }
                for (i in 0 until people.childCount) { val v = people.getChildAt(i); val on = v.tag in picked; v.isSelected = on; ((v as LinearLayout).getChildAt(0) as FrameLayout).getChildAt((v.getChildAt(0) as FrameLayout).childCount - 1).visibility = if (on) View.VISIBLE else View.GONE; (v.getChildAt(1) as TextView).setTextColor(if (on) Color.WHITE else 0xFFD0D0D0.toInt()) }
                pop(face); paintSend()
            }
        }
    }

    private fun paintSend() {
        val names = picked.map { it.name }
        send.text = when {
            picked.isEmpty() -> "اختر لمن"
            picked.first().group -> "رشّحه في ${names.first()}"
            names.size > 2 -> "رشّحه لـ${names.size} أشخاص"
            else -> "رشّحه ${li(names.joinToString(" و"))}"
        }
        send.isEnabled = picked.isNotEmpty(); send.background = rounded(if (send.isEnabled) 0xFFF2F2F2.toInt() else 0xFF2A2A2A.toInt(), ctx.dp(if (cinema) 6 else 24).toFloat())
        send.setTextColor(if (send.isEnabled) 0xFF0A0A0A.toInt() else 0xFFB8B8B8.toInt())
    }
    private fun deliver() {
        if (picked.isEmpty() || closed) return
        val moment = Moment(kind, if (clip) range else ClipRange(frameMs, frameMs, frameMs), stars, note.text.toString().trim(), picked.toList())
        if (kind == Kind.WHOLE) onSend(moment, null) else picture { onSend(moment, it) }
        fly { close() }
    }

    /** الإطار الظاهر من سطح الفيديو نفسه، بعرض [PICTURE_WIDTH] على الأكثر. يرد مرة واحدة دائمًا، ولو أُغلق المشغّل قبل أن يجهز. */
    private fun picture(done: (Bitmap?) -> Unit) {
        var told = false
        val once = { b: Bitmap? -> if (!told) { told = true; done(b) } }
        val surface = video.videoSurfaceView as? SurfaceView
        if (surface == null || !surface.holder.surface.isValid || surface.width < 2 || surface.height < 2) return once(null)
        val k = minOf(1f, PICTURE_WIDTH.toFloat() / maxOf(surface.width, surface.height))
        runCatching {
            val shot = Bitmap.createBitmap((surface.width * k).toInt().coerceAtLeast(2), (surface.height * k).toInt().coerceAtLeast(2), Bitmap.Config.ARGB_8888)
            PixelCopy.request(surface, shot, { r -> once(if (r == PixelCopy.SUCCESS) shot else null) }, main)
            main.postDelayed({ once(null) }, 1_500)
        }.onFailure { once(null) }
    }

    /** الإطار نفسه يطير من المشهد إلى وجه من أرسلته له: تعرف بالعين أين ذهب. */
    private fun fly(end: () -> Unit) {
        val face = (0 until people.childCount).map(people::getChildAt).firstOrNull { it.tag in picked } ?: return end()
        val surface = video.videoSurfaceView as? SurfaceView
        if (surface == null || !surface.holder.surface.isValid || !ValueAnimator.areAnimatorsEnabled()) return end()
        val w = (layer.width * frameScale).toInt().coerceAtLeast(2); val h = (layer.height * frameScale).toInt().coerceAtLeast(2)
        val shot = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        runCatching {
            PixelCopy.request(surface, shot, { r ->
                if (r != PixelCopy.SUCCESS || closed) return@request end()
                val at = IntArray(2).also(face::getLocationInWindow); val o = IntArray(2).also(layer::getLocationInWindow)
                val copy = ImageView(ctx).apply { setImageBitmap(shot); x = frameX; y = frameY; clipToOutline = true; outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, out: Outline) = out.setRoundRect(0, 0, v.width, v.height, corner) } }
                layer.addView(copy, FrameLayout.LayoutParams(w, h))
                val s = ctx.dp(44).toFloat() / w
                copy.pivotX = 0f; copy.pivotY = 0f
                copy.animate().x(at[0] - o[0] + ctx.dp(10).toFloat()).y(at[1] - o[1] + ctx.dp(12).toFloat()).scaleX(s).scaleY(s).alpha(.2f).setDuration(420).setInterpolator(PathInterpolator(.4f, 0f, .2f, 1f)).withEndAction { layer.removeView(copy); pop(face); end() }.start()
            }, main)
        }.onFailure { end() }
    }

    private fun action(text: String, primary: Boolean, onClick: () -> Unit) = ctx.label(text, 15.5f, if (primary) 0xFF0A0A0A.toInt() else Color.WHITE, bold = true).apply {
        gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END
        setPadding(ctx.dp(16), 0, ctx.dp(16), 0); setOnClickListener { onClick() }
    }

    // ───── ملف على الجهاز: حفظ ومشاركة (كما كانا) ─────

    private fun export(save: Boolean) {
        if (exporter.busy) return
        activity.message("نجهّز المقطع: ${ClipMath.length(range.durationMs)}، بلا إعادة ترميز")
        exporter.export(candidate, range, keyframeAt(range.startMs), onProgress = { p -> length.text = "$p٪" }, onResult = { r ->
            if (closed) return@export
            paintTime()
            when (r) {
                is ClipExporter.Result.Done -> if (save) {
                    val uri = exporter.saveToGallery(r.file, activity.clipName(range))
                    exporter.purge()
                    activity.message(if (uri != null) "حُفظ المقطع في المعرض (Movies/VANTARA)" else "تعذّر الحفظ في المعرض")
                } else activity.shareClip(r.file, range)
                is ClipExporter.Result.Failed -> { if (r.unsupported) quiet.alpha = .4f; activity.message(if (r.unsupported) "هذا السيرفر لا يسمح بحفظ المقطع. ترشيحه لصديقك يعمل" else r.message, long = true) }
            }
        })
    }

    fun close() {
        if (closed) return
        closed = true
        main.removeCallbacksAndMessages(null)
        preview.onStored = null
        exporter.cancel(); exporter.purge()
        (ctx.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager)?.hideSoftInputFromWindow(note.windowToken, 0)
        // الموضع الأصلي يعود والإطار يكبر معه: الحركتان واحدة
        onClosed()
        shrink(false) { video.clipToOutline = false; video.outlineProvider = ViewOutlineProvider.BACKGROUND; layer.post { root.removeView(layer) } }
    }

    fun release() {
        closed = true
        preview.onStored = null
        main.removeCallbacksAndMessages(null)
        exporter.cancel(); exporter.purge()
    }
}

/** اللام على الاسم كما تُكتب: «لنواف وريم»، «للمجلس»، «لـAbdulrahman» (bits.js: li). */
internal fun li(name: String) = when {
    name.firstOrNull()?.let { it in '\u0600'..'\u06FF' } != true -> "لـ$name"
    name.startsWith("ال") -> "لل${name.drop(2)}"
    else -> "ل$name"
}

/** نجمة الترشيح: نفس رسم الواجهة (v35/moment/stars.js). */
internal class StarDrawable : android.graphics.drawable.Drawable() {
    var on = false; set(v) { field = v; invalidateSelf() }
    private val path = PathParser.createPathFromPathData("M12 2.6l2.86 5.95 6.54.87-4.78 4.54 1.18 6.49L12 17.3l-5.8 3.15 1.18-6.49L2.6 9.42l6.54-.87L12 2.6Z")
    private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { strokeJoin = android.graphics.Paint.Join.ROUND; strokeWidth = 1.2f; style = android.graphics.Paint.Style.FILL_AND_STROKE }
    override fun draw(c: android.graphics.Canvas) {
        val s = minOf(bounds.width(), bounds.height()) * .6f / 24f
        c.save(); c.translate(bounds.exactCenterX() - 12 * s, bounds.exactCenterY() - 12 * s); c.scale(s, s)
        paint.color = if (on) 0xFFF2F2F2.toInt() else 0xFF3A3A3A.toInt()
        c.drawPath(path, paint); c.restore()
    }
    override fun getIntrinsicWidth() = 120
    override fun getIntrinsicHeight() = 120
    override fun setAlpha(alpha: Int) = Unit
    override fun setColorFilter(f: android.graphics.ColorFilter?) = Unit
    @Deprecated("Deprecated in Java") override fun getOpacity() = android.graphics.PixelFormat.TRANSLUCENT
}

/** وجهان: مجموعة بلا صورة. */
internal class PeopleDrawable : android.graphics.drawable.Drawable() {
    private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
    override fun draw(c: android.graphics.Canvas) {
        val s = bounds.width() / 24f
        c.save(); c.scale(s, s)
        c.drawCircle(9f, 8f, 3.6f, paint); c.drawRoundRect(2.5f, 13f, 15.5f, 20f, 5f, 5f, paint)
        c.drawCircle(17f, 9f, 2.8f, paint); c.drawRoundRect(17f, 13.4f, 22f, 19f, 3f, 3f, paint)
        c.restore()
    }
    override fun setAlpha(alpha: Int) = Unit
    override fun setColorFilter(f: android.graphics.ColorFilter?) = Unit
    @Deprecated("Deprecated in Java") override fun getOpacity() = android.graphics.PixelFormat.TRANSLUCENT
}
