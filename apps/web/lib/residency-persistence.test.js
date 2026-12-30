import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SERVER_ID,
  MAX_LOCAL_ACCOUNTS,
  MAX_QUICK_SWITCH_ACCOUNTS,
  MAX_SAVED_SERVERS,
  RESIDENCY_MODES,
  addQuickAccount,
  createLocalAccount,
  deleteLocalAccount,
  updateLocalAccount,
  enterSafeExit,
  exitAccount,
  exitServer,
  getResidency,
  handlePersonalAccountDeleted,
  isValidUsername,
  listLocalAccounts,
  listQuickAccounts,
  listSavedServers,
  migrateLegacyResidency,
  normalizeUsername,
  removeQuickAccount,
  removeServerFromDevice,
  saveServer,
  setResidency,
} from './residency.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', createMemoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('السقوف الصارمة (5 خوادم / 5 حسابات سحابية / 10 حسابات محلية مستقلة) وقواعد Username', () => {
  it('يفرض حد 5 خوادم محفوظة كحد أقصى', () => {
    for (let i = 1; i <= MAX_SAVED_SERVERS; i += 1) {
      const res = saveServer({ url: `https://s${i}.workers.dev`, name: `خادم ${i}` });
      expect(res.ok).toBe(true);
    }
    const sixth = saveServer({ url: 'https://s6.workers.dev', name: 'خادم 6' });
    expect(sixth).toEqual({ ok: false, error: 'server_limit_reached', limit: 5 });
    expect(listSavedServers()).toHaveLength(5);
  });

  it('يفرض حد 5 حسابات سحابية للتبديل السريع إجمالًا، والإزالة لا تحذف الخادم ولا الحساب الحقيقي', () => {
    const s1 = saveServer({ url: 'https://s1.workers.dev', name: 'العيال', avatarKey: '/srv1.png' }).server;
    const s2 = saveServer({ url: 'https://s2.workers.dev', name: 'الربع', avatarKey: '/srv2.png' }).server;

    for (let i = 1; i <= MAX_QUICK_SWITCH_ACCOUNTS; i += 1) {
      const srv = i <= 3 ? s1 : s2;
      const added = addQuickAccount({ serverId: srv.id, userId: `u-${i}`, username: `user_${i}`, displayName: `عضو ${i}`, avatarKey: `/u${i}.png` });
      expect(added.ok).toBe(true);
    }
    const sixth = addQuickAccount({ serverId: s2.id, userId: 'u-6', username: 'user_6', displayName: 'عضو 6' });
    expect(sixth).toEqual({ ok: false, error: 'quick_account_limit_reached', limit: 5 });

    const list = listQuickAccounts();
    expect(list).toHaveLength(5);
    expect(list[0]).toMatchObject({
      displayName: 'عضو 1',
      avatarKey: '/u1.png',
      serverName: 'العيال',
      serverAvatarKey: '/srv1.png',
    });

    // Removing from Quick Switcher removes ONLY the shortcut, keeping servers intact
    expect(removeQuickAccount(s1.id, 'u-1')).toEqual({ ok: true, removed: true });
    expect(listQuickAccounts()).toHaveLength(4);
    expect(listSavedServers()).toHaveLength(2);
  });

  it('يسمح بـ 10 حسابات محلية مستقلة لا تُحتسب ضمن سقف الخوادم الـ5 ولا سقف التبديل السريع الـ5', () => {
    // Fill all 5 servers and all 5 quick cloud accounts first
    for (let i = 1; i <= 5; i += 1) {
      const srv = saveServer({ url: `https://s${i}.workers.dev`, name: `خادم ${i}` }).server;
      addQuickAccount({ serverId: srv.id, userId: `cloud-${i}`, username: `cloud_${i}`, displayName: `سحابي ${i}` });
    }
    expect(listSavedServers()).toHaveLength(5);
    expect(listQuickAccounts()).toHaveLength(5);

    // Independent local accounts still allow up to 10!
    for (let i = 1; i <= MAX_LOCAL_ACCOUNTS; i += 1) {
      const created = createLocalAccount({ displayName: `محلي ${i}` });
      expect(created.ok).toBe(true);
      expect(created.account.userId.startsWith('local:')).toBe(true);
    }
    const eleventh = createLocalAccount({ displayName: 'محلي 11' });
    expect(eleventh).toEqual({ ok: false, error: 'local_account_limit_reached', limit: 10 });
    expect(listLocalAccounts()).toHaveLength(10);
  });

  it('يطبق قواعد Username الإنجليزية الموحدة بصرامة', () => {
    expect(normalizeUsername('  Meshal_515.x  ')).toBe('meshal_515.x');
    expect(isValidUsername('ab')).toBe(false); // too short
    expect(isValidUsername('a'.repeat(21))).toBe(false); // too long
    expect(isValidUsername('مشعل')).toBe(false); // non-English
    expect(isValidUsername('bad name')).toBe(false); // space
    expect(isValidUsername('ngm')).toBe(true);
  });
});

describe('فصل عمليات الخروج والحذف الخمس والترحيل الصامت', () => {
  it('يرحّل المستخدم الحالي صامتًا إلى SERVER_ACCOUNT دون إظهار شاشة الترحيب', () => {
    const out = migrateLegacyResidency({
      defaultSyncUrl: 'https://vantara-sync.ngm-309.workers.dev',
      session: { user: { userId: 'u-ngm', username: 'ngm', displayName: 'Meshal' } },
      majlisMeta: { name: 'العيال', avatar_key: '/v1/media/group' },
    });
    expect(out.migrated).toBe(true);
    expect(out.residency).toMatchObject({
      mode: RESIDENCY_MODES.SERVER_ACCOUNT,
      serverId: DEFAULT_SERVER_ID,
      accountId: 'u-ngm',
    });
    expect(listSavedServers()[0]).toMatchObject({ id: DEFAULT_SERVER_ID, name: 'العيال', avatarKey: '/v1/media/group' });
    expect(listQuickAccounts()[0]).toMatchObject({ userId: 'u-ngm', serverId: DEFAULT_SERVER_ID, serverName: 'العيال' });
  });

  it('يفصل بدقة بين العمليات الخمس: خروج حساب، خروج خادم، حذف حساب، إزالة خادم، وطرد Safe Exit', () => {
    const srv = saveServer({ id: 'srv-a', url: 'https://a.workers.dev', name: 'خادم أ' }).server;
    addQuickAccount({ serverId: srv.id, userId: 'u-1', username: 'ali', displayName: 'Ali' });
    setResidency({ mode: RESIDENCY_MODES.SERVER_ACCOUNT, serverId: srv.id, accountId: 'u-1' });

    // 1. Sign out of account -> stays in SERVER_GATE of same server
    expect(exitAccount(srv.id)).toMatchObject({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: srv.id, accountId: null });
    expect(listSavedServers()).toHaveLength(1);

    // 2. Exit server -> UNSET (Welcome), server stays saved, no auto-re-migration
    expect(exitServer()).toMatchObject({ mode: RESIDENCY_MODES.UNSET, serverId: null, reason: 'explicit_server_exit' });
    expect(listSavedServers()).toHaveLength(1);
    const afterExitMigration = migrateLegacyResidency({
      defaultSyncUrl: 'https://a.workers.dev',
      session: { user: { userId: 'u-1', username: 'ali' } },
    });
    expect(afterExitMigration.migrated).toBe(false);

    // 3. Delete personal account -> removes quick shortcut, keeps server saved
    expect(handlePersonalAccountDeleted(srv.id, 'u-1')).toMatchObject({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: srv.id });
    expect(listSavedServers()).toHaveLength(1);
    expect(listQuickAccounts()).toHaveLength(0);

    // 5. Kicked by owner -> SAFE_EXIT & marks server ENDED until user removes it
    expect(enterSafeExit(srv.id, 'u-1')).toMatchObject({ mode: RESIDENCY_MODES.SAFE_EXIT, serverId: srv.id });
    expect(listSavedServers()[0].membershipStatus).toBe('ENDED');

    // 4. Remove server from device -> removes locally only
    expect(removeServerFromDevice(srv.id)).toEqual({ ok: true, remainingServers: 0 });
    expect(listSavedServers()).toHaveLength(0);
    expect(getResidency().mode).toBe(RESIDENCY_MODES.UNSET);
  });
});

describe('removing a server from the device', () => {
  // تغيّر مقصود (5 ديسمبر 2026): اعتماد الجهاز لهذا الخادم يبقى. محوه لم يسحب شيئًا من الخادم، بل حبس صاحبه خارج
  // عضويته وحساباته عند إعادة الإضافة («عضو بالفعل» + «غير معتمد»). server-ux-diagnosis.test.js يثبت الرجوع.
  it('drops that server’s session (keeping its device credential for a later return), and leaves other servers alone', () => {
    saveServer({ id: 's2', url: 'https://s2.example.test', name: 'S2' });
    saveServer({ id: 's3', url: 'https://s3.example.test', name: 'S3' });
    for (const id of ['s2', 's3']) {
      localStorage.setItem(`vantara.session.v1:${id}`, JSON.stringify({ token: 't', user: { userId: 'u' }, savedAt: 1 }));
      localStorage.setItem(`vantara.device.credential:${id}`, `cred-${id}`);
    }
    removeServerFromDevice('s2');
    // كل خادم يُترك له شاهد خروج (لا تُستعاد جلسة أقدم من نسخة احتياطية)، لا مفتاح محذوف
    expect(JSON.parse(localStorage.getItem('vantara.session.v1:s2'))).toMatchObject({ signedOut: true });
    expect(localStorage.getItem('vantara.device.credential:s2')).toBe('cred-s2');
    expect(localStorage.getItem('vantara.session.v1:s3')).not.toBeNull();
    expect(localStorage.getItem('vantara.device.credential:s3')).toBe('cred-s3');
  });

  it('the Cloudflare key remembered for that server goes with it; another server keeps its own', async () => {
    saveServer({ id: 'srv-a', url: 'https://vantara-sync-aaa.sub.workers.dev', name: 'أ' });
    saveServer({ id: 'srv-b', url: 'https://vantara-sync-bbb.sub.workers.dev', name: 'ب' });
    localStorage.setItem('vantara.server.update-token:srv-a', 'cloudflare-token-of-server-a');
    localStorage.setItem('vantara.server.update-token:srv-b', 'cloudflare-token-of-server-b');
    removeServerFromDevice('srv-a');
    expect(localStorage.getItem('vantara.server.update-token:srv-a')).toBeNull();
    expect(localStorage.getItem('vantara.server.update-token:srv-b')).toBe('cloudflare-token-of-server-b');
  });

  it('the default server is signed out, while its shared credential stays for servers that still inherit it', () => {
    saveServer({ id: DEFAULT_SERVER_ID, url: 'https://main.example.test', name: 'Main' });
    localStorage.setItem('vantara.session.v1', JSON.stringify({ token: 't', user: { userId: 'u' }, savedAt: 1 }));
    localStorage.setItem('vantara.device.credential', 'shared');
    removeServerFromDevice(DEFAULT_SERVER_ID);
    expect(JSON.parse(localStorage.getItem('vantara.session.v1'))).toMatchObject({ signedOut: true });
    expect(localStorage.getItem('vantara.device.credential')).toBe('shared');
  });
});

describe('local account photos', () => {
  it('editing or deleting a local account stores the photo reference itself, never the resolved display link', () => {
    const a = createLocalAccount({ displayName: 'A', avatarKey: 'idb-media:photo-a' }).account;
    const b = createLocalAccount({ displayName: 'B', avatarKey: 'idb-media:photo-b' }).account;
    updateLocalAccount(a.userId, { displayName: 'A2' });
    deleteLocalAccount('nobody');
    const stored = JSON.parse(localStorage.getItem('vantara.localAccounts.v1') ?? '[]');
    expect(stored.map((x) => [x.avatarKey, 'avatarRef' in x])).toEqual([['idb-media:photo-a', false], ['idb-media:photo-b', false]]);
    expect(b.userId).toBeTruthy();
  });
});
