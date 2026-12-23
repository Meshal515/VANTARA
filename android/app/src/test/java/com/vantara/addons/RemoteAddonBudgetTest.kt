package com.vantara.addons

import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** مهلة الإضافة وحجمها للطلب كله: لا تتضاعف بالتحويلات ولا يتجاوزها ملف مضغوط متخطّى. */
class RemoteAddonBudgetTest {
    private fun zip(vararg entries: Pair<String, ByteArray>): ByteArray = ByteArrayOutputStream().also { out ->
        ZipOutputStream(out).use { z -> for ((name, data) in entries) { z.putNextEntry(ZipEntry(name)); z.write(data); z.closeEntry() } }
    }.toByteArray()

    private fun serving(body: ByteArray) = RemoteAddonClient(OkHttpClient.Builder().addInterceptor { chain ->
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(body.toResponseBody()).build()
    }.build())

    @Test fun `redirects share one deadline`() {
        var calls = 0
        val client = RemoteAddonClient(OkHttpClient.Builder().addInterceptor { chain ->
            calls++
            Thread.sleep(600)
            val b = Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).message("x").body("{}".toResponseBody())
            if (calls <= 3) b.code(302).header("Location", "https://addon.test/hop$calls").build() else b.code(200).build()
        }.build())
        assertTrue(runCatching { client.request("https://addon.test/a", "slow", timeoutMs = 1000) }.isFailure)
        assertTrue("hops=$calls", calls <= 2)
    }

    @Test fun `skipped zip entry cannot inflate without limit`() {
        val bomb = zip("readme.nfo" to "x".toByteArray(), "junk.bin" to ByteArray(40 * 1024 * 1024), "ar.srt" to "1".toByteArray())
        assertTrue(bomb.size < 2 * 1024 * 1024)
        assertTrue(runCatching { serving(bomb).request("https://subs.test/a.zip", "bomb") }.isFailure)
    }

    @Test fun `ordinary zip with a poster beside the subtitle still opens`() {
        val archive = zip("readme.nfo" to "x".toByteArray(), "poster.jpg" to ByteArray(3 * 1024 * 1024), "ar.srt" to "subtitle".toByteArray())
        assertEquals("subtitle", serving(archive).request("https://subs.test/a.zip", "ok"))
    }

    @Test fun `subtitle ids share one budget`() {
        var calls = 0
        val client = RemoteAddonClient(OkHttpClient.Builder().addInterceptor { chain ->
            calls++
            Thread.sleep(800)
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK").body("{\"subtitles\":[]}".toResponseBody()).build()
        }.build())
        val provider = AddonSubtitleProvider("k", "Sub", "https://addon.test/manifest.json")
        val identity = """{"kind":"anime","externalIds":{"kitsu":"12","imdb":"tt0388629"},"imdbEpisodes":{"62":[5,2,62]}}"""
        assertTrue(SubtitleProviders.discover(client, provider, identity, 62f, "r", budgetMs = 1500).isEmpty())
        assertEquals(1, calls)
    }
}
