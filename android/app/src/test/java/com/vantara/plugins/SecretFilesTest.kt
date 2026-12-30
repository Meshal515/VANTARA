package com.vantara.plugins

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** ما على القرص، وما يحدث حين يضيع مفتاح الجهاز أو يُنقل ملف إلى اسم آخر. الأسرار هنا وهمية. */
class SecretFilesTest {
    @get:Rule val tmp = TemporaryFolder()
    private val fake = "cf-fake-token-" + "z9".repeat(16)

    private class Xor : SecretFiles.Box {
        var lost = false
        override fun seal(plain: ByteArray, name: ByteArray) = name + ByteArray(plain.size) { (plain[it].toInt() xor 0x5a).toByte() }
        override fun open(sealed: ByteArray, name: ByteArray): ByteArray {
            check(!lost) { "keystore key lost" }
            check(sealed.copyOf(name.size).contentEquals(name)) { "another secret's file" }
            return ByteArray(sealed.size - name.size) { (sealed[it + name.size].toInt() xor 0x5a).toByte() }
        }
    }

    @Test fun `comes back whole, and the disk holds neither it nor its name`() {
        val files = SecretFiles(tmp.root, Xor())
        files.put("server:abc", fake)
        assertEquals(fake, files.get("server:abc"))
        val disk = tmp.root.listFiles()!!.single()
        assertFalse(disk.readText(Charsets.ISO_8859_1).contains(fake))
        assertFalse(disk.name.contains("abc"))
    }

    @Test fun `replaced and removed for good`() {
        val files = SecretFiles(tmp.root, Xor())
        files.put("a", fake); files.put("a", "second")
        assertEquals("second", files.get("a"))
        files.remove("a")
        assertNull(files.get("a"))
        assertTrue(tmp.root.listFiles()!!.isEmpty())
    }

    @Test fun `a lost device key is asked for again, not failed forever`() {
        val box = Xor()
        val files = SecretFiles(tmp.root, box)
        files.put("a", fake)
        box.lost = true
        assertNull(files.get("a"))
        assertTrue(tmp.root.listFiles()!!.isEmpty())
    }

    @Test fun `a file moved to another name does not open`() {
        val files = SecretFiles(tmp.root, Xor())
        files.put("a", fake)
        val from = tmp.root.listFiles()!!.single()
        files.put("b", "other")
        val to = tmp.root.listFiles()!!.first { it != from }
        from.copyTo(to, overwrite = true)
        assertNull(files.get("b"))
    }

    @Test fun `names and sizes from the page are checked`() {
        val files = SecretFiles(tmp.root, Xor())
        for (name in listOf("", "../x", "a b", "x".repeat(161))) assertThrows(IllegalArgumentException::class.java) { files.put(name, fake) }
        assertThrows(IllegalArgumentException::class.java) { files.put("a", "") }
        assertThrows(IllegalArgumentException::class.java) { files.put("a", "x".repeat(5000)) }
    }
}
