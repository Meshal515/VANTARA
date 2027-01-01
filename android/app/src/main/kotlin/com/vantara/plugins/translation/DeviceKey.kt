package com.vantara.plugins.translation

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * مفتاح OpenAI «هذا الجهاز فقط» (العقد 4). يدخل من الشاشة مرة ولا يخرج من هذه الطبقة: لا دالة في الجسر ترجعه،
 * ولا يمر على أي خادم VANTARA. على القرص نص مشفّر بـAES-GCM ومفتاحه في Keystore الجهاز (غير قابل للتصدير)، فنسخة
 * الملف وحدها لا تُفتح على جهاز آخر. يسكن `noBackupFilesDir`.
 */
internal class DeviceKey(private val file: File, private val sealer: Sealer) {
    constructor(context: Context) : this(File(context.noBackupFilesDir, "translation-key"), KeystoreSealer)

    interface Sealer {
        fun seal(plain: ByteArray): ByteArray
        fun open(sealed: ByteArray): ByteArray
        fun forget()
    }

    class Status(val set: Boolean, val last4: String? = null, val savedAt: Long? = null)

    @Synchronized
    fun save(key: String, now: Long = System.currentTimeMillis()): Status {
        val sealed = sealer.seal(key.toByteArray(Charsets.UTF_8))
        val json = JSONObject().put("v", 1).put("last4", key.takeLast(4)).put("savedAt", now).put("sealed", Base64.getEncoder().encodeToString(sealed))
        file.parentFile?.mkdirs()
        val tmp = File(file.parentFile, file.name + ".part")
        tmp.writeText(json.toString())
        if (!tmp.renameTo(file)) { file.delete(); if (!tmp.renameTo(file)) { tmp.delete(); error("key_store_failed") } }
        return Status(true, key.takeLast(4), now)
    }

    @Synchronized
    fun status(): Status {
        val j = read() ?: return Status(false)
        return Status(true, j.optString("last4"), j.optLong("savedAt"))
    }

    /** للطبقة الأصلية وحدها. مفتاح Keystore ضاع (إعادة ضبط قفل الجهاز): الملف بلا فائدة فيُحذف وتعود الحالة «بلا مفتاح». */
    @Synchronized
    fun reveal(): String? {
        val j = read() ?: return null
        return try { String(sealer.open(Base64.getDecoder().decode(j.getString("sealed"))), Charsets.UTF_8) } catch (_: Exception) { file.delete(); null }
    }

    @Synchronized
    fun remove() {
        file.delete()
        File(file.parentFile, file.name + ".part").delete()
        runCatching { sealer.forget() }
    }

    private fun read(): JSONObject? = file.takeIf { it.isFile }?.let { f -> runCatching { JSONObject(f.readText()) }.getOrNull()?.takeIf { it.optString("sealed").isNotEmpty() } }

    companion object {
        /** شكل المفتاح فقط؛ صلاحيته يقولها OpenAI. يمنع لصق نص آخر أو أسطر تدخل الترويسة. */
        fun clean(raw: String?): String? = raw?.trim()?.takeIf { Regex("sk-[A-Za-z0-9_-]{16,400}").matches(it) }

        /** رد OpenAI على مفتاح مرفوض يعيد جزءًا منه («sk-ab***yz»): لا يعبر إلى JS ولا إلى سجل. */
        fun scrub(text: String): String = text.replace(Regex("sk-[A-Za-z0-9_*.\\-]+"), "sk-…")
    }
}

/** AES-256-GCM داخل Keystore. IV يولّده Keystore لكل حفظ ويُكتب قبل النص المشفّر. */
internal object KeystoreSealer : DeviceKey.Sealer {
    private val ALIAS get() = com.vantara.visitor.VisitorMode.key("vantara.translation.key")
    private const val STORE = "AndroidKeyStore"
    private const val IV = 12
    private val aad = "vantara:translation-key:v1".toByteArray()

    private fun key(create: Boolean): SecretKey {
        val ks = KeyStore.getInstance(STORE).apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        check(create) { "no key" }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).setRandomizedEncryptionRequired(true).build(),
            )
        }.generateKey()
    }

    override fun seal(plain: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key(true))
        c.updateAAD(aad)
        check(c.iv.size == IV) { "unexpected iv" }
        return c.iv + c.doFinal(plain)
    }

    override fun open(sealed: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, sealed, 0, IV))
        c.updateAAD(aad)
        return c.doFinal(sealed, IV, sealed.size - IV)
    }

    override fun forget() { KeyStore.getInstance(STORE).apply { load(null) }.deleteEntry(ALIAS) }
}
