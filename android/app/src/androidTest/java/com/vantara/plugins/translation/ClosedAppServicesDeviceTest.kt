package com.vantara.plugins.translation

import android.app.ActivityManager
import android.content.Context
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.vantara.app.MainActivity
import com.vantara.downloads.DownloadService
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** ترجمة فصول وتنزيل مانجا يعملان من الواجهة، ثم يُغلق التطبيق: لا خدمة ولا إشعار ولا قفل معالج يبقى بلا صاحب. */
@RunWith(AndroidJUnit4::class)
class ClosedAppServicesDeviceTest {
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext

    @Suppress("DEPRECATION")
    private fun running(service: Class<*>) = context.getSystemService(ActivityManager::class.java)
        .getRunningServices(100).any { it.service.className == service.name && it.service.packageName == context.packageName }

    private fun waitFor(what: String, ready: () -> Boolean) {
        val until = System.currentTimeMillis() + 15_000
        while (!ready()) { assertTrue(what, System.currentTimeMillis() < until); Thread.sleep(100) }
    }

    @Test fun closingTheAppEndsWorkThatOnlyTheInterfaceWasDoing() {
        val scenario = ActivityScenario.launch(MainActivity::class.java)
        scenario.onActivity { activity ->
            assertTrue(TranslationJobService.update(activity, "ترجمة الفصول", "3 من 20", 3, 20))
            DownloadService.hold(activity, "manga", "عمل — الفصل 7 · 4/30")
        }
        waitFor("translation service started") { running(TranslationJobService::class.java) }
        waitFor("download service started") { running(DownloadService::class.java) }
        scenario.close()
        waitFor("translation service stops with the app") { !running(TranslationJobService::class.java) }
        assertFalse("nobody holds the download service", DownloadService.held())
    }
}
