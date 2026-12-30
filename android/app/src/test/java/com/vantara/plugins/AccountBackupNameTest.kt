package com.vantara.plugins

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** مفاتيح الحسابات كما يرسلها apps/web/lib/sync.js (storeKeyFor) فعلًا. */
class AccountBackupNameTest {
    private val account = "07588797-a471-44d1-99ce-7fb4f188c196"

    @Test fun everyAccountKeyTheAppSendsHasItsOwnFile() {
        val keys = listOf("srv:ngm-main:$account", "srv:srv-1a2b3c4d5e6f:$account", "local:$account", "srv:${"x".repeat(64)}:$account")
        val names = keys.map(AccountBackupPlugin::fileNameFor)
        assertEquals(keys.size, names.toSet().size)
        assertTrue(names.all { it.matches(Regex("[A-Za-z0-9._-]{1,120}")) })
    }

    @Test fun anAccountSavedByAnOlderBuildKeepsItsFile() = assertEquals(account, AccountBackupPlugin.fileNameFor(account))

    @Test fun aServerNamedLikeAPathStaysInsideTheFolder() {
        val name = AccountBackupPlugin.fileNameFor("srv:../../x:$account")
        assertTrue('/' !in name && ".." !in name)
        assertNotEquals(name, AccountBackupPlugin.fileNameFor("srv:x:$account"))
    }
}
