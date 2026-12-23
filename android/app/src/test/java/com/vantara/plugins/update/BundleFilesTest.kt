package com.vantara.plugins.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class BundleFilesTest {
    @get:Rule val tmp = TemporaryFolder()
    private fun bundle(name: String, text: String) = File(tmp.root, name).apply { mkdirs(); File(this, "index.html").writeText(text) }

    @Test fun newBundleReplacesTheOldAndLeavesNothingBehind() {
        val target = bundle("0.0.9", "old"); val staging = bundle("0.0.9.partial", "new")
        assertTrue(BundleFiles.place(staging, target))
        assertEquals("new", File(target, "index.html").readText())
        assertEquals(listOf("0.0.9"), tmp.root.list()!!.toList())
    }

    @Test fun failedMoveKeepsTheWorkingBundle() {
        val target = bundle("0.0.9", "old"); val staging = bundle("0.0.9.partial", "new")
        assertFalse(BundleFiles.place(staging, target) { from, to -> from != staging && from.renameTo(to) })
        assertEquals("old", File(target, "index.html").readText())
    }
}
