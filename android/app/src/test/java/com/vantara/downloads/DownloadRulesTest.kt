package com.vantara.downloads

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DownloadRulesTest {
    private val job = DownloadJob(id = "dl_ab12", sourceKey = "s", url = "https://x.test/v.mp4", kind = "FILE", state = "downloading")

    @Test fun runningDownloadYieldsOnlyOnAMeteredNetwork() {
        assertTrue(DownloadRules.mustYield(wifiOnly = true, connected = true, metered = true))
        assertFalse(DownloadRules.mustYield(wifiOnly = true, connected = true, metered = false))
        // لحظة التبديل بين شبكتين: الحالة «محدودة» افتراضيًا ولا شبكة بعد
        assertFalse(DownloadRules.mustYield(wifiOnly = true, connected = false, metered = true))
        assertFalse(DownloadRules.mustYield(wifiOnly = false, connected = true, metered = true))
    }

    @Test fun onlyTheUserPausesADownload() {
        assertEquals("paused", DownloadRules.stoppedState(job, "pause"))
        assertEquals("queued", DownloadRules.stoppedState(job, DownloadRules.REQUEUE))
        val done = job.copy(state = "ready", verified = true, resourcesComplete = false)
        assertEquals("ready", DownloadRules.stoppedState(done, "pause"))
        assertEquals("ready", DownloadRules.stoppedState(done, DownloadRules.REQUEUE))
    }

    @Test fun anotherAccountsSessionIsNeverUsed() {
        assertTrue(DownloadRules.mayUseSession("cloud:a", "cloud:a"))
        assertFalse(DownloadRules.mayUseSession("cloud:a", "cloud:b"))
        assertTrue(DownloadRules.mayUseSession("", "cloud:b"))
    }

    @Test fun aNetworkCutIsRetriedOnTheDeviceWithGrowingDelays() {
        val retries = DownloadRetries()
        assertEquals(listOf(5_000L, 20_000L, 60_000L, 180_000L, 300_000L, null), List(6) { retries.next("dl_a", "NETWORK", 100) })
        // بعد إعلان الفشل: محاولة المستخدم تبدأ من أول المهلات
        assertEquals(5_000L, retries.next("dl_a", "NETWORK", 100))
    }

    @Test fun realProgressRestoresTheFullBudgetAndAFixedFaultDoesNot() {
        val retries = DownloadRetries()
        repeat(3) { retries.next("dl_a", "NETWORK", 1_000) }
        assertEquals("nothing new arrived since the cut", 180_000L, retries.next("dl_a", "NETWORK", 1_000))
        assertEquals("the transfer moved on", 5_000L, retries.next("dl_a", "NETWORK", 9_000))
        assertEquals("another download keeps its own count", 5_000L, retries.next("dl_b", "NETWORK", 0))
    }

    @Test fun waitingDoesNotFixAnExpiredLinkOrAFullDisk() {
        for (code in listOf("EXPIRED", "NO_SPACE", "SOURCE", "VERIFY", "DRM", "STORAGE", "UNKNOWN"))
            assertEquals(code, null, DownloadRetries().next("dl_a", code, 0))
    }
}
