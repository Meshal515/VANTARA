package com.vantara.anime.player

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.vantara.anime.AnimeEngine
import com.vantara.anime.adapters.SourceAnime
import com.vantara.anime.stream.Preferences
import com.vantara.anime.stream.PreparedEpisode
import com.vantara.anime.stream.TrackRef
import com.vantara.anime.stream.Variant
import com.vantara.anime.stream.Candidate
import com.vantara.anime.stream.PlaybackSession
import com.vantara.plugins.ensureEngineInjekt
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * لقطات حقيقية لمشغل الـAPK (المرجع الذي يُطابَق عليه مشغل ويندوز): أدوات التحكم وكل ورقة.
 * المشغل نفسه بلا تعديل؛ الجلسة فقط تُحقن بمرشحين يشيران إلى فيديو محلي مملوك.
 * اختياري (-e playerShots 1) لأنه أداة توثيق تصميم لا اختبار سلوك.
 */
@RunWith(AndroidJUnit4::class)
class PlayerScreensDeviceTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    @Test fun captureEveryPlayerScreen() {
        assumeTrue("player screenshots are opt-in", InstrumentationRegistry.getArguments().getString("playerShots") == "1")
        val context = instrumentation.targetContext
        val out = File(context.filesDir, "player-shots").apply { deleteRecursively(); mkdirs() }
        val video = File(context.filesDir, "player-shot.mp4")
        instrumentation.context.assets.open("addon-torrent-proof.mp4").use { input -> video.outputStream().use { input.copyTo(it) } }

        // المحرك يحتاج شبكة المحرك مسجّلة قبل أول استعمال (كما في AniyomiRealExtensionDeviceTest)
        ensureEngineInjekt(context.applicationContext as Application)
        val engine = AnimeEngine.get(context)
        val now = System.currentTimeMillis()
        // ترجمتان حقيقيتان بلغتين: ورقة الترجمة تُصوَّر بعموديها
        val vtt = File(context.filesDir, "player-shot.vtt").apply { writeText("WEBVTT\n\n00:00.000 --> 00:30.000\nسطر ترجمة للفحص\n") }
        val subtitles = listOf(TrackRef(Uri.fromFile(vtt).toString(), "ar", "عربي ١"), TrackRef(Uri.fromFile(vtt).toString(), "ar", "عربي ٢"), TrackRef(Uri.fromFile(vtt).toString(), "en", "English")) +
            // قائمة أطول من الورقة: لفحص أن النزول فيها لا يحرّك عمود اللغات
            (3..14).map { TrackRef(Uri.fromFile(vtt).toString(), "ar", "عربي $it") }
        fun candidate(id: String, source: String, server: String, quality: Int) = Candidate(
            subtitles = subtitles, id = id, sourceId = source, sourceName = source, server = server, host = "local.fixture",
            url = Uri.fromFile(video).toString(), quality = quality, resolvedAt = now, expiresAt = now + 3_600_000,
        )
        val sessionsField = AnimeEngine::class.java.getDeclaredField("sessions").apply { isAccessible = true }
        @Suppress("UNCHECKED_CAST")
        val sessions = sessionsField.get(engine) as MutableMap<String, PlaybackSession>
        sessions["shots"] = PlaybackSession(listOf(candidate("c1", "WitAnime", "Mp4upload", 1080), candidate("c2", "OkAnime", "Streamtape", 720)), engine.health)

        val launch = PlayerActivity.Launch(session = "shots", title = "Frieren: Beyond Journey's End", episode = 3f, total = 28, candidate = "c1")
        // شريط النظام «Viewing full screen» يغطي أعلى اللقطة
        instrumentation.uiAutomation.executeShellCommand("settings put secure immersive_mode_confirmations confirmed").close()
        instrumentation.startActivitySync(PlayerActivity.intent(context, launch).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val activity = waitFor { resumed() as? PlayerActivity }
        Thread.sleep(4000) // أول إطار

        // الجلسة المحقونة بلا تجهيز ولا نسخ: ورقتا السيرفرات والحلقات تحتاجانهما
        val prepared = PreparedEpisode("shots", emptyList(), 3f, Preferences(1080, Variant.SUB), PlaybackSession(emptyList(), engine.health), engine.health)
        prepared.adopt("WitAnime", listOf(candidate("c1", "WitAnime", "Mp4upload", 1080)))
        prepared.adopt("OkAnime", listOf(candidate("c2", "OkAnime", "Streamtape", 720)))
        fun field(name: String) = PlayerActivity::class.java.getDeclaredField(name).apply { isAccessible = true }
        instrumentation.runOnMainSync {
            field("prep").set(activity, prepared)
            field("copies").set(activity, listOf(SourceAnime("WitAnime", "/shots", "Frieren")))
        }
        val sheet = field("sheet").get(activity) as VSheet

        fun call(name: String) = instrumentation.runOnMainSync {
            PlayerActivity::class.java.getDeclaredMethod(name).apply { isAccessible = true }.invoke(activity)
        }
        fun controls(show: Boolean) = instrumentation.runOnMainSync {
            PlayerActivity::class.java.getDeclaredMethod("setControls", Boolean::class.javaPrimitiveType).apply { isAccessible = true }.invoke(activity, show)
        }
        fun shot(name: String) {
            Thread.sleep(700)
            val bitmap = instrumentation.uiAutomation.takeScreenshot() ?: return
            File(out, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        // تغلق الورقة المفتوحة فقط: «رجوع» بلا ورقة يقفل المشغل ويُسقط ما بعده
        fun back() {
            instrumentation.runOnMainSync {
                org.junit.Assert.assertTrue("الورقة لم تفتح", sheet.isOpen)
                sheet.close()
            }
            Thread.sleep(500)
        }

        instrumentation.runOnMainSync {
            val player = PlayerActivity::class.java.getDeclaredField("player").apply { isAccessible = true }.get(activity) as androidx.media3.exoplayer.ExoPlayer
            player.pause()
        }
        controls(true); shot("01-controls")
        for ((index, method) in listOf("showServers", "showEpisodes", "showQuality", "showSubtitles", "showSpeed", "showMore").withIndex()) {
            call(method); shot("%02d-%s".format(index + 2, method.removePrefix("show").lowercase())); back()
        }
        call("showAudio"); shot("08-audio"); back()

        // سلوك الأوراق (طلب المالك 13 ديسمبر). 1) النزول في الترجمات لا يحرّك اللغات
        call("showSubtitles")
        Thread.sleep(700)
        instrumentation.runOnMainSync {
            val list = field("subtitleListScroll").get(activity) as android.widget.ScrollView
            val langs = field("subtitleLangScroll").get(activity) as android.widget.ScrollView
            org.junit.Assert.assertTrue("قائمة الترجمات أطول من الورقة", list.canScrollVertically(1))
            list.scrollTo(0, 100_000)
            org.junit.Assert.assertTrue("الترجمات نزلت", list.scrollY > 0)
            org.junit.Assert.assertEquals("اللغات ثابتة", 0, langs.scrollY)
            val kept = list.scrollY
            VSheet::class.java.getDeclaredMethod("refresh").invoke(sheet)
            org.junit.Assert.assertSame("منطقة التمرير نفسها تبقى مع التحديث", list, field("subtitleListScroll").get(activity))
            org.junit.Assert.assertEquals("موضعها يبقى مع التحديث", kept, list.scrollY)
        }
        shot("08b-subtitles-scrolled"); back()

        // 2) سيرفر يصل والورقة مفتوحة: يُضاف ولا يزيح ما قبله
        call("showServers")
        Thread.sleep(700)
        fun rows(): List<String> {
            val tags = mutableListOf<String>()
            fun walk(v: android.view.View) {
                (v.tag as? String)?.takeIf { it.startsWith("route:") }?.let(tags::add)
                if (v is android.view.ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
            }
            instrumentation.runOnMainSync { walk(activity.window.decorView) }
            return tags
        }
        val before = rows()
        instrumentation.runOnMainSync {
            prepared.adopt("Late", listOf(candidate("late", "Late", "Late", 1080)))
            VSheet::class.java.getDeclaredMethod("refresh").invoke(sheet)
        }
        Thread.sleep(400)
        val after = rows()
        org.junit.Assert.assertEquals("السيرفر الجديد أُضيف", before.size + 1, after.size)
        org.junit.Assert.assertEquals("ترتيب ما كان ظاهرًا لم يتغيّر", before, after.take(before.size))
        shot("08c-servers-late"); back()
        // تبويب «الضبط» بضغطة حقيقية على اسمه
        call("showSubtitles")
        Thread.sleep(600)
        instrumentation.runOnMainSync {
            val found = ArrayList<android.view.View>()
            activity.window.decorView.findViewsWithText(found, "الضبط", android.view.View.FIND_VIEWS_WITH_TEXT)
            found.first { it.isClickable }.performClick()
        }
        shot("09-subtitle-settings"); back()
        // القفل: ضغطتان تفتحان (تصميم المشغّل)
        controls(true)
        instrumentation.runOnMainSync {
            PlayerActivity::class.java.getDeclaredMethod("setLocked", Boolean::class.javaPrimitiveType).apply { isAccessible = true }.invoke(activity, true)
        }
        shot("10-locked")
        val metrics = activity.resources.displayMetrics
        val x = metrics.widthPixels * 0.25f; val y = metrics.heightPixels * 0.3f
        repeat(2) {
            val down = android.os.SystemClock.uptimeMillis()
            for (action in listOf(android.view.MotionEvent.ACTION_DOWN, android.view.MotionEvent.ACTION_UP)) {
                val event = android.view.MotionEvent.obtain(down, android.os.SystemClock.uptimeMillis(), action, x, y, 0)
                event.source = android.view.InputDevice.SOURCE_TOUCHSCREEN
                // كإصبع حقيقي: اللمسة التالية لا تنتظر أن يفرغ التطبيق من سابقتها. كان محاكٍ بطيء يباعدهما عن مهلة الضغطتين (300ms)
                instrumentation.uiAutomation.injectInputEvent(event, false); event.recycle()
            }
            Thread.sleep(80)
        }
        Thread.sleep(500)
        var stillLocked = true
        instrumentation.runOnMainSync { stillLocked = PlayerActivity::class.java.getDeclaredField("locked").apply { isAccessible = true }.getBoolean(activity) }
        org.junit.Assert.assertFalse("ضغطتان تفتحان القفل", stillLocked)
        controls(false); shot("11-clean")
        instrumentation.runOnMainSync { activity.finish() }
    }

    private fun resumed(): Activity? {
        var found: Activity? = null
        instrumentation.runOnMainSync { found = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).firstOrNull() }
        return found
    }

    private fun <T> waitFor(block: () -> T?): T {
        val end = System.currentTimeMillis() + 20_000
        while (System.currentTimeMillis() < end) { block()?.let { return it }; Thread.sleep(200) }
        error("لم يفتح المشغل")
    }
}
