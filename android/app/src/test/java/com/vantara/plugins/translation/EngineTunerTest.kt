package com.vantara.plugins.translation

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class EngineTunerTest {
    @get:Rule val tmp = TemporaryFolder()
    private val file get() = File(tmp.root, "engine")
    private fun learn(t: EngineTuner, ms: Map<Int, Long>): Int { var n = 0; while (!t.settled && n++ < 100) { val c = t.next(); t.record(c, ms.getValue(c) * 1_000_000) }; assertTrue(t.settled); return t.next() }

    @Test fun `the faster setting on this phone wins and survives a restart`() {
        assertEquals(4, learn(EngineTuner(file, listOf(2, 3, 4)), mapOf(2 to 300, 3 to 240, 4 to 180)))
        val again = EngineTuner(file, listOf(2, 3, 4)); assertTrue(again.settled); assertEquals(4, again.next())
    }

    @Test fun `noise does not replace the current setting`() =
        assertEquals(2, learn(EngineTuner(file, listOf(2, 3, 4)), mapOf(2 to 300, 3 to 285, 4 to 290)))

    @Test fun `more threads that are slower are dropped`() =
        assertEquals(2, learn(EngineTuner(file, listOf(2, 3, 4)), mapOf(2 to 300, 3 to 500, 4 to 900)))

    @Test fun `a damaged choice is learned again, and the first slow call after opening is not counted`() {
        file.writeText("garbage")
        val t = EngineTuner(file, listOf(2, 4)); assertFalse(t.settled)
        val seen = HashMap<Int, Int>()
        while (!t.settled) { val c = t.next(); val first = seen.merge(c, 1, Int::plus) == 1; t.record(c, if (first) 9_000_000_000 else if (c == 4) 100_000_000 else 300_000_000) }
        assertEquals(4, t.next())
    }
}
