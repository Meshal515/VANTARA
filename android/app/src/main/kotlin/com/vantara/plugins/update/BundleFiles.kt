package com.vantara.plugins.update

import java.io.File

/** وضع حزمة الواجهة مكانها: النسخة القائمة تُزاح ولا تُحذف حتى تستقر الجديدة. */
internal object BundleFiles {
    fun place(staging: File, target: File, rename: (File, File) -> Boolean = { from, to -> from.renameTo(to) }): Boolean {
        val aside = File(target.parentFile, "${target.name}.old")
        aside.deleteRecursively()
        val had = target.exists()
        if (had && !rename(target, aside)) return false
        if (!rename(staging, target)) {
            if (had) rename(aside, target)
            return false
        }
        aside.deleteRecursively()
        return true
    }
}
