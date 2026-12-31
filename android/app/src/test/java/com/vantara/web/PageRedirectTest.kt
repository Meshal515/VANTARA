package com.vantara.web

import com.android.tools.smali.dexlib2.AccessFlags
import com.android.tools.smali.dexlib2.Opcode
import com.android.tools.smali.dexlib2.Opcodes
import com.android.tools.smali.dexlib2.dexbacked.DexBackedDexFile
import com.android.tools.smali.dexlib2.iface.ClassDef
import com.android.tools.smali.dexlib2.iface.instruction.Instruction
import com.android.tools.smali.dexlib2.iface.instruction.ReferenceInstruction
import com.android.tools.smali.dexlib2.immutable.ImmutableClassDef
import com.android.tools.smali.dexlib2.immutable.ImmutableDexFile
import com.android.tools.smali.dexlib2.immutable.ImmutableMethod
import com.android.tools.smali.dexlib2.immutable.ImmutableMethodImplementation
import com.android.tools.smali.dexlib2.immutable.instruction.ImmutableInstruction11x
import com.android.tools.smali.dexlib2.immutable.instruction.ImmutableInstruction21c
import com.android.tools.smali.dexlib2.immutable.instruction.ImmutableInstruction35c
import com.android.tools.smali.dexlib2.immutable.reference.ImmutableMethodReference
import com.android.tools.smali.dexlib2.immutable.reference.ImmutableStringReference
import com.android.tools.smali.dexlib2.immutable.reference.ImmutableTypeReference
import com.android.tools.smali.dexlib2.writer.io.MemoryDataStore
import com.android.tools.smali.dexlib2.writer.pool.DexPool
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/** إضافة تفتح متصفحًا من كودها كانت تعمل على خيط واجهة التطبيق (مقطع المالك، 31 ديسمبر 2026). */
class PageRedirectTest {
    @get:Rule val folder = TemporaryFolder()
    private val byMode = { f: File -> java.nio.file.Files.getPosixFilePermissions(f.toPath()).any { it.name.endsWith("WRITE") } }
    @org.junit.Before fun modes() { IsolatedApk.writable = byMode }
    @org.junit.After fun restore() { IsolatedApk.writable = File::canWrite }
    private val web = "Landroid/webkit/WebView;"
    private val jar = "Landroid/webkit/CookieManager;"
    private val context = "Landroid/content/Context;"

    private fun method(owner: String, name: String, registers: Int, returns: String, vararg code: Instruction) =
        ImmutableMethod(owner, name, null, returns, AccessFlags.PUBLIC.value or AccessFlags.STATIC.value, null, null, ImmutableMethodImplementation(registers, code.toList(), null, null))

    private fun init(owner: String) = ImmutableMethodReference(owner, "<init>", listOf(context), "V")
    private fun opens(owner: String, page: String = web) = method(
        owner, "open", 2, web,
        ImmutableInstruction21c(Opcode.NEW_INSTANCE, 0, ImmutableTypeReference(page)),
        ImmutableInstruction21c(Opcode.CONST_STRING, 1, ImmutableStringReference("يبقى كما هو")),
        ImmutableInstruction35c(Opcode.INVOKE_DIRECT, 2, 0, 1, 0, 0, 0, init(page)),
        ImmutableInstruction11x(Opcode.RETURN_OBJECT, 0),
    )
    private fun cookies(owner: String) = method(
        owner, "cookies", 1, jar,
        ImmutableInstruction35c(Opcode.INVOKE_STATIC, 0, 0, 0, 0, 0, 0, ImmutableMethodReference(jar, "getInstance", emptyList<String>(), jar)),
        ImmutableInstruction11x(Opcode.MOVE_RESULT_OBJECT, 0),
        ImmutableInstruction11x(Opcode.RETURN_OBJECT, 0),
    )
    private fun type(name: String, parent: String, vararg methods: ImmutableMethod) =
        ImmutableClassDef(name, AccessFlags.PUBLIC.value, parent, null, null, null, null, methods.toList())
    private fun dex(vararg types: ClassDef) = MemoryDataStore().also { DexPool.writeTo(it, ImmutableDexFile(Opcodes.getDefault(), types.toList())) }.data
    private fun read(bytes: ByteArray) = DexBackedDexFile(null, bytes).classes.associateBy { it.type }
    private fun code(type: ClassDef, name: String) = type.methods.first { it.name == name }.implementation!!.instructions
        .map { step -> step.opcode.name + ((step as? ReferenceInstruction)?.let { " ${it.reference}" } ?: "") }

    @Test fun aPageTheExtensionOpensBecomesOurIsolatedOne() {
        val made = read(PageRedirect.dex(dex(type("Lext/Source;", "Ljava/lang/Object;", opens("Lext/Source;"), cookies("Lext/Source;"))))!!)
        assertEquals(
            listOf("new-instance Lcom/vantara/web/SourcePage;", "const-string يبقى كما هو", "invoke-direct Lcom/vantara/web/SourcePage;-><init>($context)V", "return-object"),
            code(made.getValue("Lext/Source;"), "open"),
        )
        assertEquals("invoke-static Lcom/vantara/web/SourcePages;->cookies()$jar", code(made.getValue("Lext/Source;"), "cookies").first())
    }

    @Test fun aPageClassOfTheExtensionItselfIsIsolatedToo() {
        val own = type("Lext/Page;", web, method("Lext/Page;", "<init>", 2, "V", ImmutableInstruction35c(Opcode.INVOKE_DIRECT, 2, 0, 1, 0, 0, 0, init(web))))
        val made = read(PageRedirect.dex(dex(own, type("Lext/User;", "Ljava/lang/Object;", opens("Lext/User;", "Lext/Page;"))))!!)
        assertEquals("Lcom/vantara/web/SourcePage;", made.getValue("Lext/Page;").superclass)
        assertEquals("invoke-direct Lcom/vantara/web/SourcePage;-><init>($context)V", code(made.getValue("Lext/Page;"), "<init>").single())
        // من ينشئ صنفها هي لا يُمس: صنفها صار معزولًا
        assertEquals("new-instance Lext/Page;", code(made.getValue("Lext/User;"), "open").first())
    }

    @Test fun codeThatOpensNoBrowserIsLeftExactlyAsItCame() {
        assertNull(PageRedirect.dex(dex(type("Lext/Plain;", "Ljava/lang/Object;", method("Lext/Plain;", "name", 1, "V", ImmutableInstruction21c(Opcode.CONST_STRING, 0, ImmutableStringReference("نص")))))))
        // يذكر WebView في توقيعه ولا ينشئها (مستمع): لا شيء يُبدّل
        val listener = ImmutableMethod("Lext/Client;", "seen", listOf(com.android.tools.smali.dexlib2.immutable.ImmutableMethodParameter(web, null, null)), "V", AccessFlags.PUBLIC.value, null, null, null)
        assertNull(PageRedirect.dex(dex(type("Lext/Client;", "Ljava/lang/Object;", listener))))
    }

    private fun apk(vararg files: Pair<String, ByteArray>): ByteArray = ByteArrayOutputStream().also { out ->
        ZipOutputStream(out).use { zip -> for ((name, body) in files) { zip.putNextEntry(ZipEntry(name)); zip.write(body); zip.closeEntry() } }
    }.toByteArray()
    private fun unzip(bytes: ByteArray) = buildMap { ZipInputStream(ByteArrayInputStream(bytes)).use { zip -> while (true) { val e = zip.nextEntry ?: break; put(e.name, zip.readBytes()) } } }

    @Test fun theLoadedCopyIsMadeOnceKeepsEverythingElseAndIsNeverWritable() {
        val words = "messages".toByteArray()
        val opener = dex(type("Lext/Source;", "Ljava/lang/Object;", opens("Lext/Source;")))
        val original = File(folder.root, "${"a".repeat(64)}.apk").apply { writeBytes(apk("AndroidManifest.xml" to byteArrayOf(1, 2), "classes.dex" to opener, "assets/i18n/messages_ar.properties" to words)) }
        val before = original.readBytes()
        val made = IsolatedApk.of(original, "a".repeat(64))
        assertTrue(made.name.startsWith("${"a".repeat(64)}.p${PageRedirect.VERSION}-"))
        assertFalse(byMode(made))
        // الثانية تجدها كما هي، ومن عبث بها تُصنع من جديد
        val stamp = made.lastModified()
        assertEquals(made, IsolatedApk.of(original, "a".repeat(64)))
        assertEquals(stamp, made.lastModified())
        made.setWritable(true, true); made.appendBytes(byteArrayOf(9)); made.setWritable(false, false)
        assertEquals(made, IsolatedApk.of(original, "a".repeat(64)))
        assertEquals(1, folder.root.listFiles { f -> f.name.contains(".p") }!!.size)
        assertArrayEquals(before, original.readBytes())
        val inside = unzip(made.readBytes())
        assertArrayEquals(words, inside["assets/i18n/messages_ar.properties"])
        assertTrue(code(read(inside.getValue("classes.dex")).getValue("Lext/Source;"), "open").first().endsWith("SourcePage;"))
        // نسختها تبقى حين يُنظَّف مخزن الحزمة ويبقى أصلها، وتذهب معه
        assertFalse(dev.vantara.spike.FileExtensionLoader.prunable(made.name, 0, setOf("a".repeat(64)), Long.MAX_VALUE))
        assertTrue(dev.vantara.spike.FileExtensionLoader.prunable(made.name, 0, setOf("b".repeat(64)), Long.MAX_VALUE))
    }

    @Test fun aBrokenOrPlainApkIsLoadedAsItIs() {
        val plain = File(folder.root, "p.apk").apply { writeBytes(apk("classes.dex" to dex(type("Lext/Plain;", "Ljava/lang/Object;")))) }
        assertEquals(plain, IsolatedApk.of(plain, "c".repeat(64)))
        val broken = File(folder.root, "x.apk").apply { writeBytes(apk("classes.dex" to "$web مو ملف كود".toByteArray())) }
        assertEquals(broken, IsolatedApk.of(broken, "d".repeat(64)))
        assertNotNull(folder.root.listFiles())
    }
}
