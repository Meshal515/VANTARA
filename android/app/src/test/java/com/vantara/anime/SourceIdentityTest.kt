package com.vantara.anime

import com.vantara.anime.registry.SourceIdentity
import com.vantara.anime.registry.SourceIdentity.Published
import com.vantara.anime.registry.UserAnimeExtension
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SourceIdentityTest {
    private fun old(id: String? = null, name: String? = "Site", lang: String = "ar") = UserAnimeExtension(
        repoUrl = "https://r.test", name = "Site", pkg = "p.site", apkUrl = "https://r.test/a.apk", sha256 = "x", version = "1",
        content = "anime", sourceName = name, baseUrl = "https://site.test", sourceLang = lang, primarySourceId = id)

    @Test fun savedIdWins() =
        assertEquals("2", SourceIdentity.match(old(id = "2"), listOf(Published("1", "Site", "ar", "https://site.test"), Published("2", "New", "en", "https://new.test")))?.id)

    @Test fun sameNameInTwoLanguagesPicksTheSavedLanguageNotTheFirst() =
        assertEquals("ar", SourceIdentity.match(old(), listOf(Published("en", "Site", "en", "https://site.test"), Published("ar", "Site", "ar", "https://site.test")))?.id)

    @Test fun ambiguousTwinsAreNotGuessed() =
        assertNull(SourceIdentity.match(old(), listOf(Published("1", "Site", "ar", "https://site.test"), Published("2", "Site", "ar", "https://site.test"))))

    @Test fun onlySourceMayMoveDomainButNotBecomeAnotherSite() {
        assertEquals("1", SourceIdentity.match(old(), listOf(Published("1", "Site", "ar", "https://site2.test")))?.id)
        assertNull(SourceIdentity.match(old(), listOf(Published("1", "Other", "ar", "https://other.test"))))
    }
}
