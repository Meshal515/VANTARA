package com.vantara.addons.torrent

import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class LatestSampleTest {
    private var clock = 0L

    @Test fun `asking never waits for a busy engine`() {
        val pool = Executors.newSingleThreadExecutor()
        val release = CountDownLatch(1)
        val loaded = CountDownLatch(1)
        val sample = LatestSample<String, Int>(pool, 200, { clock }) { release.await(); loaded.countDown(); 7 }
        val started = System.nanoTime()
        repeat(50) { clock += 200; assertNull(sample.get("a")) }
        assertTrue("50 asks while the engine is stuck", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started) < 1_000)
        release.countDown()
        assertTrue(loaded.await(2, TimeUnit.SECONDS))
        pool.shutdown(); pool.awaitTermination(2, TimeUnit.SECONDS)
        assertEquals(7, sample.get("a"))
    }

    @Test fun `one load at a time and at most one per interval`() {
        val queued = ArrayList<Runnable>()
        var loads = 0
        val sample = LatestSample<String, Int>({ queued += it }, 200, { clock }) { ++loads }
        sample.get("a"); clock = 1_000; sample.get("a")
        assertEquals("second ask while the first is loading", 1, queued.size)
        queued.removeAt(0).run()
        assertEquals(1, sample.get("a"))
        assertEquals(1, queued.size)
        queued.removeAt(0).run()
        clock += 100
        assertEquals(2, sample.get("a"))
        assertTrue("fresh enough", queued.isEmpty())
    }

    @Test fun `another torrent never shows the previous one's numbers`() {
        val queued = ArrayList<Runnable>()
        val sample = LatestSample<String, String>({ queued += it }, 200, { clock }) { "stats of $it" }
        sample.get("a")
        assertNull(sample.get("b"))
        queued.forEach { it.run() }
        assertEquals("stats of b", sample.get("b"))
    }

    @Test fun `a closed engine or a failing load is no answer, not a crash`() {
        val rejecting = LatestSample<String, Int>({ throw java.util.concurrent.RejectedExecutionException() }, 200, { clock }) { 1 }
        assertNull(rejecting.get("a"))
        var fail = true
        val sample = LatestSample<String, Int>(Runnable::run, 200, { clock }) { if (fail) error("native") else 5 }
        assertNull(sample.get("a"))
        fail = false; clock += 200
        sample.get("a")
        assertEquals(5, sample.get("a"))
    }
}
