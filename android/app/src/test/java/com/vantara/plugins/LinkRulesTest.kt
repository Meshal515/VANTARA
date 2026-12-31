package com.vantara.plugins

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LinkRulesTest {
    @Test fun `every request the app makes is allowed`() {
        for ((method, url) in listOf(
            "POST" to "https://graphql.anilist.co", "POST" to "https://myanimelist.net/v1/oauth2/token", "GET" to "https://api.myanimelist.net/v2/users/@me",
            "GET" to "https://api.myanimelist.net/v2/users/@me/animelist?fields=list_status&limit=1000&offset=0&nsfw=true", "PUT" to "https://api.myanimelist.net/v2/manga/12/my_list_status",
            "POST" to "https://auth.trakt.tv/oauth/device/code", "POST" to "https://auth.trakt.tv/oauth/token", "GET" to "https://api.trakt.tv/sync/watched/shows?page=1&limit=250",
            "GET" to "https://api.trakt.tv/users/settings", "POST" to "https://api.trakt.tv/sync/history",
        )) assertTrue("$method $url", LinkRules.allowed(method, url, null))
    }
    @Test fun `other hosts and every removal are refused`() {
        for ((method, url) in listOf(
            "GET" to "https://evil.test/v2/users/@me", "GET" to "http://api.trakt.tv/users/settings", "GET" to "https://a@api.trakt.tv/users/settings", "GET" to "https://api.trakt.tv:444/users/settings",
            "DELETE" to "https://api.myanimelist.net/v2/anime/1/my_list_status", "POST" to "https://api.trakt.tv/sync/history/remove", "POST" to "https://api.trakt.tv/sync/watchlist/remove", "GET" to "https://graphql.anilist.co.evil.test/",
        )) assertFalse("$method $url", LinkRules.allowed(method, url, null))
        assertFalse(LinkRules.allowed("POST", "https://graphql.anilist.co", "mutation { DeleteMediaListEntry(id: 1) { deleted } }"))
    }
    @Test fun `only known headers pass`() {
        assertEquals(listOf(true, false, false), listOf("Authorization" to "Bearer x", "Cookie" to "a", "Accept" to "a\nb").map { LinkRules.header(it.first, it.second) })
    }
}
