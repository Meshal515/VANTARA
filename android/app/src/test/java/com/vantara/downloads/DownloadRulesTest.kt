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
}
