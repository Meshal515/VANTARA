package dev.vantara.spike

import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** ما يرميه كود الإضافة أثناء إنشائها يعود فشلًا يفهمه المحرك، فيرجع لآخر إصدار سليم بدل أن يتخطاه. */
class ExtensionInstantiationTest {
    class ThrowingFactory : SourceFactory { override fun createSources(): List<Source> = throw IllegalStateException("broken release") }
    class UnlinkedFactory : SourceFactory { override fun createSources(): List<Source> = throw NoClassDefFoundError("kotlin/New") }
    class EmptyFactory : SourceFactory { override fun createSources(): List<Source> = emptyList() }
    class NotASource

    private fun build(name: String) = FileExtensionLoader.instantiateSources("dev.vantara.spike", name) { Class.forName(it) }

    @Test fun aFactoryThatThrowsIsAFailureNotAnEscapingException() {
        for (type in listOf(ThrowingFactory::class.java, UnlinkedFactory::class.java)) {
            val failure = build(type.name).second
            assertEquals("instantiate", failure?.stage)
            assertTrue(failure?.cause is IllegalStateException || failure?.cause is LinkageError)
        }
    }
    @Test fun missingAndForeignClassesFailTheSameWay() {
        assertEquals("instantiate", build(".DoesNotExist").second?.stage)
        assertEquals("instantiate", build(NotASource::class.java.name).second?.stage)
        assertNull(build(EmptyFactory::class.java.name).second)
    }
}
