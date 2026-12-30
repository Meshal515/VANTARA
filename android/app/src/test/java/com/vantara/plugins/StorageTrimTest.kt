package com.vantara.plugins

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files

class StorageTrimTest {
    private fun torrent(root: File, hash: String, at: Long, memory: Boolean = true) = File(root, hash).apply {
        File(this, "payload/Show").mkdirs()
        File(this, "payload/Show/e1.mkv").writeText("video")
        if (memory) for (name in listOf("metadata.torrent", "peers.txt", "resume.txt")) File(this, name).apply { writeText(name); setLastModified(at) }
    }

    @Test fun `an app start frees the video and keeps what makes the next open fast`() {
        val root = Files.createTempDirectory("streams").toFile()
        File(root, "dht.state").writeText("dht")
        val seen = torrent(root, "a".repeat(40), 1_700_000_000_000)
        val leftover = torrent(root, "b".repeat(40), 0, memory = false)
        StoragePlugin.trimStreams(root)
        assertFalse(File(seen, "payload").exists())
        assertEquals(listOf("metadata.torrent", "peers.txt", "resume.txt"), seen.list()!!.sorted())
        assertFalse("nothing worth keeping", leftover.exists())
        assertEquals("dht", File(root, "dht.state").readText())
        root.deleteRecursively()
    }

    @Test fun `only the most recent memories stay`() {
        val root = Files.createTempDirectory("streams").toFile()
        for (i in 1..5) torrent(root, "h$i", 1_700_000_000_000 + i * 1_000L)
        StoragePlugin.trimStreams(root, keep = 2)
        assertEquals(listOf("h4", "h5"), root.list()!!.sorted())
        root.deleteRecursively()
    }
}
