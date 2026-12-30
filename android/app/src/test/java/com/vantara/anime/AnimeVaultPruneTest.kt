package com.vantara.anime

import com.vantara.anime.loader.AnimeExtensionLoader
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** تحديث إضافة أنمي لا يترك نسخها القديمة تتراكم على الجهاز، ولا يمس الحالية ولا حزمة أخرى ولا تثبيتًا جاريًا. */
class AnimeVaultPruneTest {
    @get:Rule val folder = TemporaryFolder()
    private val now = 1_800_000_000_000L
    private fun sha(c: Char) = c.toString().repeat(64)
    private fun apk(pkg: String, c: Char, ageMinutes: Long) = File(folder.root, "vault/$pkg/${sha(c)}.apk").apply {
        parentFile!!.mkdirs(); writeText("$c"); setWritable(false, false); setLastModified(now - ageMinutes * 60_000)
    }
    @Test fun onlySupersededVersionsOfTheSamePackageGo() {
        val pkg = "eu.kanade.tachiyomi.animeextension.ar.one"
        val current = apk(pkg, 'a', 60); val previous = apk(pkg, 'b', 600)
        val old = apk(pkg, 'c', 9000); val installing = apk(pkg, 'd', 1); val other = apk("$pkg.other", 'c', 9000)
        AnimeExtensionLoader.pruneVault(folder.root, pkg, setOf(sha('A'), sha('b')), now)
        assertEquals(listOf(true, true, false, true, true), listOf(current, previous, old, installing, other).map { it.exists() })
    }
}
