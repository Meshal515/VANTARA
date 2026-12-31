package com.vantara.addons.torrent

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TorrentTuneTest {
    @Test fun `nothing chosen is exactly what it was`() {
        val t = TorrentTune.from(null)
        assertEquals(TorrentTune(), t)
        assertEquals(listOf(0, 0, 400), listOf(t.down, t.up, t.peers)); assertEquals(64L * 1024 * 1024, t.idleBytes)
        assertTrue(t.allowed(unmetered = false)); assertTrue(t.warms(unmetered = false))
    }
    @Test fun `off and wifi only are obeyed on each network`() {
        assertFalse(TorrentTune(on = false).allowed(true))
        val wifi = TorrentTune(wifiOnly = true)
        assertTrue(wifi.allowed(true)); assertFalse(wifi.allowed(false)); assertFalse(wifi.warms(false))
        assertFalse(TorrentTune(warm = "never").warms(true)); assertTrue(TorrentTune(warm = "never").allowed(true))
    }
    @Test fun `values outside the safe range are clamped and unknown ones fall back`() {
        val t = TorrentTune.from(JSONObject("""{"down":1,"up":-5,"peers":90000,"warm":"x","idleBytes":-1}"""))
        assertEquals(listOf(256 * 1024, 0, 400), listOf(t.down, t.up, t.peers)); assertEquals("wifi", t.warm); assertEquals(0L, t.idleBytes)
        assertEquals(40, TorrentTune.from(JSONObject("""{"peers":1}""")).peers)
        assertEquals(t, TorrentTune.from(JSONObject(t.json().toString())))
    }
    @Test fun `the old player switch stays on until something is chosen here`() {
        assertEquals("always", TorrentTune.first(null, true).warm); assertEquals("wifi", TorrentTune.first(null, false).warm)
        assertEquals("never", TorrentTune.first(JSONObject("""{"warm":"never"}"""), true).warm)
    }
}
