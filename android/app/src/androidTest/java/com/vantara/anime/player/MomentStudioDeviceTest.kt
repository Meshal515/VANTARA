package com.vantara.anime.player

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.TextView
import androidx.media3.ui.PlayerView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import com.vantara.anime.AnimeEngine
import com.vantara.anime.stream.Candidate
import com.vantara.plugins.ensureEngineInjekt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * «اللحظة» داخل المشغّل الحقيقي: الفيديو يصغر إلى إطاره ويبقى يعمل، والمقطع والفريم والحلقة، ثم الإرسال إلى الصندوق الصادر
 * بالحقول التي تقرؤها الواجهة (anime/playback.js: deliverMoment)، ثم نهاية المقطع عند المستلم. لقطة لكل حالة.
 * اختياري مع بقية لقطات المشغّل (-e playerShots 1).
 */
@RunWith(AndroidJUnit4::class)
class MomentStudioDeviceTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    @Test fun studioFromInsideThePlayerToTheOutboxAndTheEndOfTheClip() {
        assumeTrue("player screenshots are opt-in", InstrumentationRegistry.getArguments().getString("playerShots") == "1")
        val context = instrumentation.targetContext
        val out = File(context.filesDir, "player-shots").apply { mkdirs() }
        val video = File(context.filesDir, "moment-shot.mp4")
        instrumentation.context.assets.open("addon-torrent-proof.mp4").use { input -> video.outputStream().use { input.copyTo(it) } }
        ensureEngineInjekt(context.applicationContext as Application)
        val engine = AnimeEngine.get(context)
        val now = System.currentTimeMillis()
        val candidate = Candidate(id = "m1", sourceId = "WitAnime", sourceName = "WitAnime", server = "Local", host = "local.fixture", url = Uri.fromFile(video).toString(), quality = 1080, resolvedAt = now, expiresAt = now + 3_600_000)
        instrumentation.uiAutomation.executeShellCommand("settings put secure immersive_mode_confirmations confirmed").close()
        fun shot(name: String) { Thread.sleep(700); instrumentation.uiAutomation.takeScreenshot()?.let { b -> File(out, "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) } } }

        engine.openLocal("moment", candidate)
        Outbox.drain(context, "me")
        val friends = """[{"userId":"server","displayName":"المجلس","kind":"group"},{"userId":"u2","displayName":"نواف"},{"userId":"u3","displayName":"ريم"},{"userId":"u4","displayName":"Abdulrahman"}]"""
        val launch = PlayerActivity.Launch(session = "moment", title = "Frieren: Beyond Journey's End", animeId = "154587", episode = 12f, total = 28, candidate = "m1", positionMs = 3_000, friends = friends, presenceUserId = "me", usageUserId = "me")
        instrumentation.startActivitySync(PlayerActivity.intent(context, launch).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val activity = waitFor { resumed() as? PlayerActivity }
        Thread.sleep(3_000)
        fun field(name: String) = PlayerActivity::class.java.getDeclaredField(name).apply { isAccessible = true }
        val videoView = field("video").get(activity) as PlayerView
        val studioField = field("clip")

        tap(activity, "أرسل هذه اللحظة", byDescription = true)
        val studio = waitFor { studioField.get(activity) }
        assertNotNull(studio)
        shot("20-moment-clip")
        instrumentation.runOnMainSync {
            assertTrue("الفيديو صغر إلى إطاره", videoView.scaleX in 0.2f..0.8f)
            assertTrue("الأدوات تختفي تحت اللحظة", (field("controls").get(activity) as View).visibility != View.VISIBLE)
            assertTrue("بلا وجهة لا إرسال", find(activity) { it is TextView && it.text.toString() == "اختر لمن" }?.isEnabled == false)
        }
        tap(activity, "فريم"); shot("21-moment-frame")
        tap(activity, "الحلقة"); shot("22-moment-whole")
        tap(activity, "مقطع")
        instrumentation.runOnMainSync { find(activity) { it.contentDescription == "4 من 5" }?.performClick(); (find(activity) { it is EditText } as EditText).setText("شف هذا المشهد") }
        tap(activity, "نواف", byDescription = true)
        shot("23-moment-ready")
        tap(activity, "رشّحه لنواف")
        waitFor { if (studioField.get(activity) == null) true else null }
        Thread.sleep(700)
        instrumentation.runOnMainSync { assertEquals("الفيديو رجع كاملًا", 1f, videoView.scaleX, 0.001f) }
        shot("24-moment-sent")
        val sent = Outbox.drain(context, "me")
        assertEquals(1, sent.length())
        val item = sent.getJSONObject(0)
        assertEquals("moment", item.getString("type")); assertEquals("clip", item.getString("kind")); assertEquals("anime", item.getString("section"))
        assertEquals("154587", item.getString("animeId")); assertEquals(12.0, item.getDouble("episode"), 0.0)
        assertEquals(4, item.getInt("stars")); assertEquals("شف هذا المشهد", item.getString("note"))
        assertEquals("u2", item.getJSONArray("toIds").getString(0)); assertTrue(item.isNull("conv"))
        assertTrue("مدى المقطع", item.getLong("endMs") - item.getLong("startMs") in 2_000L..20_000L)
        // الصورة التي رآها المرسل سافرت مع اللحظة: تُفك، وبنسبة الفيديو، وفيها تفاصيل (لا سواد واحد)
        val still = item.optString("still"); assertTrue("مع اللحظة صورتها", still.startsWith("data:image/webp;base64,"))
        val bytes = android.util.Base64.decode(still.substringAfter(','), android.util.Base64.DEFAULT)
        val picture = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        assertEquals(item.getInt("stillWidth"), picture.width); assertEquals(item.getInt("stillHeight"), picture.height)
        assertTrue("حجمها ${bytes.size}", picture.width in 320..1280 && bytes.size < 700_000)
        val tones = (0 until 400).map { picture.getPixel((it % 20) * (picture.width - 1) / 19, (it / 20) * (picture.height - 1) / 19) }.toSet()
        assertTrue("إطار حقيقي لا لون واحد: ${tones.size}", tones.size > 8)
        instrumentation.runOnMainSync { activity.finish() }
        Thread.sleep(800)

        // عند المستلم: المقطع يقف عند نهايته وعليه فعلاه
        engine.openLocal("moment-end", candidate)
        instrumentation.startActivitySync(PlayerActivity.intent(context, launch.copy(session = "moment-end", positionMs = 2_000, clipStartMs = 2_000, clipEndMs = 5_000)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val second = waitFor { (resumed() as? PlayerActivity)?.takeIf { it !== activity } }
        waitFor { found(second, "أكمل الحلقة") }
        assertNotNull(found(second, "أعد المقطع"))
        shot("25-moment-ended")
        instrumentation.runOnMainSync { second.finish() }
    }

    private fun find(root: View, test: (View) -> Boolean): View? {
        if (root.visibility != View.VISIBLE) return null
        if (test(root)) return root
        if (root is ViewGroup) for (i in 0 until root.childCount) find(root.getChildAt(i), test)?.let { return it }
        return null
    }
    private fun find(activity: Activity, test: (View) -> Boolean) = find(activity.window.decorView, test)
    private fun found(activity: Activity, text: String): View? {
        var v: View? = null
        instrumentation.runOnMainSync { v = find(activity) { it is TextView && it.text.toString() == text } }
        return v
    }
    private fun tap(activity: Activity, text: String, byDescription: Boolean = false) {
        val v = waitFor { var hit: View? = null; instrumentation.runOnMainSync { hit = find(activity) { if (byDescription) it.contentDescription == text else it is TextView && it.text.toString() == text } }; hit }
        instrumentation.runOnMainSync { assertTrue("«$text» لا يُضغط", v.isEnabled && v.performClick()) }
        Thread.sleep(500)
    }
    private fun resumed(): Activity? {
        var a: Activity? = null
        instrumentation.runOnMainSync { a = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).firstOrNull() }
        return a
    }
    private fun <T> waitFor(block: () -> T?): T {
        val end = System.currentTimeMillis() + 20_000
        while (System.currentTimeMillis() < end) { block()?.let { return it }; Thread.sleep(150) }
        error("انتهت المهلة")
    }
}
