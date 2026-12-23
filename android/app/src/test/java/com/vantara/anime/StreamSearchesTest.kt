package com.vantara.anime

import com.vantara.anime.bridge.StreamSearches
import kotlinx.coroutines.Job
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamSearchesTest {
    @Test fun aReplacedSearchNeitherReportsNorEndsTheNewOne() {
        val searches = StreamSearches()
        val old = Job(); val new = Job()
        searches.begin("q", old)
        assertTrue(searches.owns("q", old))
        searches.begin("q", new)
        assertTrue(old.isCancelled)
        assertFalse(searches.owns("q", old))
        assertFalse(searches.finish("q", old))
        assertTrue(searches.owns("q", new))
        assertTrue(searches.finish("q", new))
        assertFalse(searches.finish("q", new))
    }

    @Test fun aCancelledSearchStaysSilent() {
        val searches = StreamSearches()
        val job = Job()
        searches.begin("q", job)
        searches.cancel("q")
        assertTrue(job.isCancelled)
        assertFalse(searches.finish("q", job))
    }
}
