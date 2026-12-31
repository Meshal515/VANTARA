package com.vantara.web

import com.android.tools.smali.dexlib2.Opcode
import com.android.tools.smali.dexlib2.builder.BuilderInstruction
import com.android.tools.smali.dexlib2.builder.MutableMethodImplementation
import com.android.tools.smali.dexlib2.builder.instruction.BuilderInstruction21c
import com.android.tools.smali.dexlib2.builder.instruction.BuilderInstruction35c
import com.android.tools.smali.dexlib2.builder.instruction.BuilderInstruction3rc
import com.android.tools.smali.dexlib2.dexbacked.DexBackedDexFile
import com.android.tools.smali.dexlib2.iface.ClassDef
import com.android.tools.smali.dexlib2.iface.Method
import com.android.tools.smali.dexlib2.iface.instruction.Instruction
import com.android.tools.smali.dexlib2.iface.instruction.ReferenceInstruction
import com.android.tools.smali.dexlib2.iface.instruction.formats.Instruction21c
import com.android.tools.smali.dexlib2.iface.instruction.formats.Instruction35c
import com.android.tools.smali.dexlib2.iface.instruction.formats.Instruction3rc
import com.android.tools.smali.dexlib2.iface.reference.MethodReference
import com.android.tools.smali.dexlib2.iface.reference.TypeReference
import com.android.tools.smali.dexlib2.immutable.ImmutableClassDef
import com.android.tools.smali.dexlib2.immutable.ImmutableMethod
import com.android.tools.smali.dexlib2.immutable.reference.ImmutableMethodReference
import com.android.tools.smali.dexlib2.immutable.reference.ImmutableTypeReference
import com.android.tools.smali.dexlib2.writer.io.MemoryDataStore
import com.android.tools.smali.dexlib2.writer.pool.DexPool
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/**
 * يبدّل في كود الإضافة ثلاثة أشياء لا غير: إنشاء `WebView` ووراثتها يصيران [SourcePage]، و`CookieManager.getInstance()` يصير
 * [SourcePages.cookies]. لا يضيف كودًا ولا يحذفه، ولا يمس ما سواها. الأصل بتوقيعه وبصمته يبقى في المخزن كما نزل، وهذا نسخة تُصنع منه على الجهاز.
 */
internal object PageRedirect {
    /** يتغيّر حين تتغيّر القاعدة: النسخ القديمة تُصنع من جديد. */
    const val VERSION = 1
    private const val WEB = "Landroid/webkit/WebView;"
    private const val PAGE = "Lcom/vantara/web/SourcePage;"
    private const val COOKIES = "Landroid/webkit/CookieManager;"
    private const val HOME = "Lcom/vantara/web/SourcePages;"

    /** نسخة الـAPK بعد التبديل، أو null حين لا شيء فيه يُبدّل. */
    fun apk(bytes: ByteArray): ByteArray? {
        var changed = false
        val out = ByteArrayOutputStream(bytes.size + 4096)
        ZipOutputStream(out).use { zip ->
            ZipInputStream(ByteArrayInputStream(bytes)).use { input ->
                while (true) {
                    val entry = input.nextEntry ?: break
                    val body = input.readBytes()
                    val made = if (entry.name.matches(DEX)) dex(body) else null
                    changed = changed || made != null
                    zip.putNextEntry(ZipEntry(entry.name))
                    zip.write(made ?: body)
                    zip.closeEntry()
                }
            }
        }
        return if (changed) out.toByteArray() else null
    }

    fun dex(bytes: ByteArray): ByteArray? {
        // أكثر الإضافات لا تفتح متصفحًا: بحث واحد في الأسماء بدل قراءة كودها كله
        if (!bytes.has(WEB) && !bytes.has(COOKIES)) return null
        val file = DexBackedDexFile(null, bytes)
        var changed = false
        val classes = file.classes.map { type -> type(type).also { changed = changed || it !== type } }
        if (!changed) return null
        val pool = DexPool(file.opcodes)
        classes.forEach(pool::internClass)
        return MemoryDataStore(bytes.size).also(pool::writeTo).data
    }

    private fun type(type: ClassDef): ClassDef {
        val inherits = type.superclass == WEB
        var changed = inherits
        val methods = type.methods.map { method -> method(method).also { changed = changed || it !== method } }
        if (!changed) return type
        return ImmutableClassDef(
            type.type, type.accessFlags, if (inherits) PAGE else type.superclass, type.interfaces, type.sourceFile, type.annotations, type.fields, methods,
        )
    }

    private fun method(method: Method): Method {
        val code = method.implementation ?: return method
        val swaps = code.instructions.mapIndexedNotNull { at, step -> swap(step)?.let { at to it } }
        if (swaps.isEmpty()) return method
        val made = MutableMethodImplementation(code)
        for ((at, step) in swaps) made.replaceInstruction(at, step)
        return ImmutableMethod(
            method.definingClass, method.name, method.parameters, method.returnType, method.accessFlags, method.annotations, method.hiddenApiRestrictions, made,
        )
    }

    private fun swap(step: Instruction): BuilderInstruction? = when {
        step.opcode == Opcode.NEW_INSTANCE && ((step as ReferenceInstruction).reference as TypeReference).type == WEB ->
            BuilderInstruction21c(Opcode.NEW_INSTANCE, (step as Instruction21c).registerA, ImmutableTypeReference(PAGE))
        step.opcode == Opcode.INVOKE_DIRECT || step.opcode == Opcode.INVOKE_DIRECT_RANGE ->
            called(step, WEB, "<init>")?.let { call(step, ImmutableMethodReference(PAGE, it.name, it.parameterTypes, it.returnType)) }
        step.opcode == Opcode.INVOKE_STATIC || step.opcode == Opcode.INVOKE_STATIC_RANGE ->
            called(step, COOKIES, "getInstance")?.let { call(step, ImmutableMethodReference(HOME, "cookies", it.parameterTypes, it.returnType)) }
        else -> null
    }

    private fun called(step: Instruction, owner: String, name: String) =
        ((step as ReferenceInstruction).reference as? MethodReference)?.takeIf { it.definingClass == owner && it.name == name }

    private fun call(step: Instruction, to: MethodReference): BuilderInstruction? = when (step) {
        is Instruction35c -> BuilderInstruction35c(step.opcode, step.registerCount, step.registerC, step.registerD, step.registerE, step.registerF, step.registerG, to)
        is Instruction3rc -> BuilderInstruction3rc(step.opcode, step.startRegister, step.registerCount, to)
        else -> null
    }

    private fun ByteArray.has(name: String): Boolean {
        val want = name.toByteArray(Charsets.US_ASCII)
        outer@ for (i in 0..size - want.size) {
            for (j in want.indices) if (this[i + j] != want[j]) continue@outer
            return true
        }
        return false
    }

    private val DEX = Regex("classes\\d*\\.dex")
}
