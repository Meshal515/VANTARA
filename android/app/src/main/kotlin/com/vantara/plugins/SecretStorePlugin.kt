package com.vantara.plugins

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * أسرار قليلة تخص هذا الجهاز (رمز Cloudflare للمالك). على القرص AES-GCM ومفتاحه في Keystore لا يُصدَّر، واسم السر جزء من
 * التحقق فلا يُفتح ملف مكان آخر. خارج النسخ الاحتياطي: نسخة على جهاز آخر لا تُفتح أصلًا.
 */
internal class SecretFiles(private val dir: File, private val box: Box) {
    interface Box {
        fun seal(plain: ByteArray, name: ByteArray): ByteArray
        fun open(sealed: ByteArray, name: ByteArray): ByteArray
    }

    private fun file(name: String): File {
        require(NAME.matches(name)) { "bad_name" }
        val hash = MessageDigest.getInstance("SHA-256").digest(name.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir, hash)
    }

    @Synchronized
    fun put(name: String, value: String) {
        require(value.length in 1..MAX) { "bad_value" }
        val target = file(name)
        dir.mkdirs()
        val next = File(dir, target.name + ".new")
        next.writeBytes(box.seal(value.toByteArray(), name.toByteArray()))
        check(next.renameTo(target)) { "not_saved" }
    }

    /** null: لا سر، أو مفتاح الجهاز ضاع. ما لا يُفتح يُحذف: لا يُعاد طلبه إلى الأبد. */
    @Synchronized
    fun get(name: String): String? {
        val f = file(name).takeIf { it.isFile } ?: return null
        return runCatching { String(box.open(f.readBytes(), name.toByteArray())) }.getOrElse { f.delete(); null }
    }

    @Synchronized
    fun remove(name: String) { file(name).delete() }

    companion object {
        val NAME = Regex("[A-Za-z0-9._:-]{1,160}")
        const val MAX = 4096
    }
}

internal object KeystoreBox : SecretFiles.Box {
    private val ALIAS get() = com.vantara.visitor.VisitorMode.key("vantara.device.secrets")
    private const val STORE = "AndroidKeyStore"
    private const val IV = 12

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

    override fun seal(plain: ByteArray, name: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key(true))
        c.updateAAD(name)
        check(c.iv.size == IV) { "unexpected iv" }
        return c.iv + c.doFinal(plain)
    }

    override fun open(sealed: ByteArray, name: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, sealed, 0, IV))
        c.updateAAD(name)
        return c.doFinal(sealed, IV, sealed.size - IV)
    }
}

@CapacitorPlugin(name = "SecretStore")
class SecretStorePlugin : Plugin() {
    private val files by lazy { SecretFiles(File(context.noBackupFilesDir, "secrets"), KeystoreBox) }

    @PluginMethod
    fun put(call: PluginCall) = answer(call) { name -> files.put(name, call.getString("value") ?: ""); JSObject().put("ok", true) }

    @PluginMethod
    fun get(call: PluginCall) = answer(call) { name -> JSObject().apply { files.get(name)?.let { put("value", it) } } }

    @PluginMethod
    fun remove(call: PluginCall) = answer(call) { name -> files.remove(name); JSObject().put("ok", true) }

    /** الخطأ باسم نوعه فقط: لا قيمة ولا اسم سر في سجل الجهاز. */
    private fun answer(call: PluginCall, run: (String) -> JSObject) {
        Thread {
            runCatching { run(call.getString("name") ?: "") }.fold({ call.resolve(it) }, { call.reject("secret_store_failed", it.javaClass.simpleName) })
        }.start()
    }
}
