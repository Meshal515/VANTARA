package com.vantara.anime.player

import com.vantara.app.BuildConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class Batch5EngineeringLoopTest {

    @Test
    fun `B5-1 presenceRequest attaches x-vantara version headers required by version-gate`() {
        val req = PlayerActivity.presenceRequest(
            "https://sync.example/",
            "Bearer tok-123",
            JSONObject().put("status", "READING").put("screen", "ANIME"),
        )
        assertEquals("https://sync.example/v1/presence", req.url.toString())
        assertEquals("Bearer tok-123", req.header("Authorization"))
        assertEquals(BuildConfig.VERSION_NAME, req.header("x-vantara-version"))
        assertEquals(if (BuildConfig.DEBUG) "debug" else "stable", req.header("x-vantara-channel"))
        assertEquals("android", req.header("x-vantara-platform"))
    }

    @Test
    fun `B5-2 sessionRefreshRequest attaches x-vantara version headers`() {
        val req = PlayerActivity.sessionRefreshRequest(
            "https://sync.example/",
            "user-1",
            "dev-1",
            "cred-1",
        )
        assertEquals("https://sync.example/v1/session", req.url.toString())
        assertEquals(BuildConfig.VERSION_NAME, req.header("x-vantara-version"))
        assertEquals(if (BuildConfig.DEBUG) "debug" else "stable", req.header("x-vantara-channel"))
        assertEquals("android", req.header("x-vantara-platform"))
    }

    @Test
    fun `B5-3 readBoundedUtf8 accepts normal metadata and rejects oversized payloads`() {
        val small = "{\"episodes\":{}}".toResponseBody("application/json".toMediaType())
        assertEquals("{\"episodes\":{}}", PlayerActivity.readBoundedUtf8(small, 64))

        val large = ByteArray(128) { 'a'.code.toByte() }.toResponseBody("application/json".toMediaType())
        assertThrows(IllegalArgumentException::class.java) {
            PlayerActivity.readBoundedUtf8(large, 64)
        }
        assertTrue(PlayerActivity.MAX_META_BYTES == 2L * 1024 * 1024)
    }
}
