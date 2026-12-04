import { beforeEach, describe, expect, it } from 'vitest';
import {
  addQuickAccount,
  listQuickAccounts,
  listSavedServers,
  resolveServerMediaUrl,
  saveServer,
} from './residency.js';
import { SESSION_RECORD_KEY, createSessionStore, sessionRecordKeyFor, storedSession } from './session-store.js';
import { createServerSnapshotManager } from './server-snapshot.js';
import { splitSqlStatements } from '../screens/cloudflare-wizard.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

describe('Personal Servers 10/10 — Isolation, Pending->Active, Invites, Media URLs & SQL Splitter', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
  });

  it('isolates session storage per serverId, every server alike; the original server adopts its old record on first read', () => {
    expect(sessionRecordKeyFor(null)).toBe(`${SESSION_RECORD_KEY}:ngm-main`);
    expect(sessionRecordKeyFor('ngm-main')).toBe(`${SESSION_RECORD_KEY}:ngm-main`);
    expect(sessionRecordKeyFor('srv-friends')).toBe(`${SESSION_RECORD_KEY}:srv-friends`);
    localStorage.setItem(SESSION_RECORD_KEY, JSON.stringify({ token: 'tok-old', user: { userId: 'u0' }, savedAt: 50 }));
    expect(storedSession('ngm-main')?.token).toBe('tok-old');
    expect(localStorage.getItem(SESSION_RECORD_KEY)).not.toBeNull(); // نُسخ ولم يُحذف
    expect(storedSession('srv-friends')).toBeNull(); // لا تبنّي لغير خادمه
    localStorage.removeItem(`${SESSION_RECORD_KEY}:ngm-main`);
    const s1 = createSessionStore('ngm-main');
    const s2 = createSessionStore('srv-friends');
    expect(s1.storageKey).toBe(`${SESSION_RECORD_KEY}:ngm-main`);
    expect(s2.storageKey).toBe(`${SESSION_RECORD_KEY}:srv-friends`);

    localStorage.setItem(s1.storageKey, JSON.stringify({ token: 'tok-main', user: { userId: 'u1' }, savedAt: 100 }));
    localStorage.setItem(s2.storageKey, JSON.stringify({ token: 'tok-srv2', user: { userId: 'u2' }, savedAt: 200 }));

    expect(storedSession('ngm-main')?.token).toBe('tok-main');
    expect(storedSession('srv-friends')?.token).toBe('tok-srv2');
  });

  it('polls /v1/membership/status for PENDING servers and upgrades to ACTIVE with memberToken and migration URL', async () => {
    saveServer({
      id: 'srv-alpha',
      url: 'https://alpha.workers.dev',
      name: 'خادم ألفا',
      membershipStatus: 'PENDING',
      requestId: 'req-123',
      requestSecret: 'sec-xyz-999',
    });

    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, headers: init?.headers });
      if (url.includes('/v1/membership/status')) {
        return new Response(JSON.stringify({ status: 'APPROVED', memberToken: 'mem-tok-777' }), { status: 200 });
      }
      if (url.includes('/v1/server/snapshot')) {
        return new Response(
          JSON.stringify({
            name: 'مجلس ألفا المحدّث',
            avatarKey: '/v1/media/srv-av.webp',
            joinPolicy: 'invite_auto',
            migratedToUrl: 'https://alpha-v2.workers.dev',
            memberCount: 3,
            members: [{ userId: 'u1', displayName: 'مشعل', avatarKey: '/v1/media/u1.gif' }],
            membershipStatus: 'ACTIVE',
            infoRev: 4,
          }),
          { status: 200, headers: { etag: 'W/"4:ACTIVE"' } },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const mgr = createServerSnapshotManager({ fetchImpl, getDeviceId: () => 'dev-12345678' });
    const res = await mgr.refreshServers({ force: true });
    expect(res).toHaveLength(1);
    expect(res[0].status).toBe('updated');
    expect(calls[0].headers['x-vantara-request-secret']).toBe('sec-xyz-999');

    const srv = listSavedServers().find((s) => s.id === 'srv-alpha');
    expect(srv.membershipStatus).toBe('ACTIVE');
    expect(srv.memberToken).toBe('mem-tok-777');
    expect(srv.requestSecret).toBeNull();
    expect(srv.avatarKey).toBe('https://alpha.workers.dev/v1/media/srv-av.webp');
    expect(srv.migratedToUrl).toBe('https://alpha-v2.workers.dev');
    expect(srv.membersPreview[0].avatarKey).toBe('https://alpha.workers.dev/v1/media/u1.gif');
  });

  it('cancels a pending membership request cleanly', async () => {
    saveServer({
      id: 'srv-beta',
      url: 'https://beta.workers.dev',
      name: 'بيتا',
      membershipStatus: 'PENDING',
      requestId: 'req-456',
      requestSecret: 'sec-abc-111',
    });
    const fetchImpl = async (url, init) => {
      expect(url).toBe('https://beta.workers.dev/v1/membership/cancel');
      expect(JSON.parse(init.body)).toEqual({ requestId: 'req-456', requestSecret: 'sec-abc-111' });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const mgr = createServerSnapshotManager({ fetchImpl });
    const out = await mgr.cancelPending('srv-beta');
    expect(out.ok).toBe(true);
    expect(listSavedServers().find((s) => s.id === 'srv-beta').membershipStatus).toBe('ENDED');
  });

  it('resolves relative server and account avatar URLs in Quick Accounts', () => {
    saveServer({
      id: 'srv-gamma',
      url: 'https://gamma.workers.dev',
      name: 'خادم جاما',
      avatarKey: '/v1/media/server-icon.webp',
      membershipStatus: 'ACTIVE',
    });
    addQuickAccount({
      serverId: 'srv-gamma',
      userId: 'u-gamma',
      username: 'meshal',
      displayName: 'مشعل',
      avatarKey: '/v1/media/meshal.gif',
    });
    const list = listQuickAccounts();
    expect(list).toHaveLength(1);
    expect(list[0].serverAvatarKey).toBe('https://gamma.workers.dev/v1/media/server-icon.webp');
    expect(list[0].avatarKey).toBe('https://gamma.workers.dev/v1/media/meshal.gif');
    expect(resolveServerMediaUrl('/avatars/meshal.webp', 'https://gamma.workers.dev')).toBe('/avatars/meshal.webp');
  });

  it('splits SQL migrations cleanly while respecting comments and quoted semicolons', () => {
    const sql = `
      -- comment with ; semicolon
      CREATE TABLE IF NOT EXISTS a (id TEXT PRIMARY KEY, note TEXT DEFAULT 'hello;world');
      ALTER TABLE a ADD COLUMN x TEXT;
      INSERT OR IGNORE INTO a VALUES ('1', 'a''b;c');
    `;
    const stmts = splitSqlStatements(sql);
    expect(stmts).toHaveLength(3);
    expect(stmts[0]).toContain("DEFAULT 'hello;world'");
    expect(stmts[1]).toBe('ALTER TABLE a ADD COLUMN x TEXT');
    expect(stmts[2]).toContain("'a''b;c'");
  });

  it('stores raw animated GIF Blobs in IndexedDB vault and resolves idb-media:// across cold hydrate', async () => {
    await import('fake-indexeddb/auto');
    const {
      putLocalMedia,
      getCachedLocalMediaUrl,
      preloadLocalMedia,
      isLocalMediaRef,
    } = await import('./local-media.js');

    const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0x3b]);
    const blob = new Blob([gifBytes], { type: 'image/gif' });
    const { ref, url } = await putLocalMedia(blob);
    expect(isLocalMediaRef(ref)).toBe(true);
    expect(url).toBeTruthy();
    expect(getCachedLocalMediaUrl(ref)).toBeTruthy();

    // Hydrate via resolveServerMediaUrl returns the live object URL (or data URL)
    await preloadLocalMedia([ref]);
    const resolved = resolveServerMediaUrl(ref);
    expect(resolved).toBeTruthy();
    expect(resolved.startsWith('idb-media://')).toBe(false);
  });

  it('hashes local PINs with salted PBKDF2 and verifies accurately without plaintext fallback', async () => {
    const { hashLocalPin, verifyLocalPin } = await import('../screens/add-account.js');
    const h1 = await hashLocalPin('2580');
    const h2 = await hashLocalPin('2580');
    expect(h1.startsWith('pbkdf2$')).toBe(true);
    expect(h1).not.toBe(h2); // unique random salt per hash
    expect(await verifyLocalPin('2580', h1)).toBe(true);
    expect(await verifyLocalPin('9999', h1)).toBe(false);
    expect(await verifyLocalPin('2580', '2580')).toBe(false); // rejects raw plaintext
  });

  it('splitSqlStatements preserves CREATE TRIGGER BEGIN...END blocks so real migrations.sql executes cleanly', async () => {
    const triggerSql = `
      CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER);
      CREATE TRIGGER t_inc AFTER INSERT ON t
      BEGIN
        INSERT INTO t (id, n) VALUES (NEW.id, 1)
        ON CONFLICT(id) DO UPDATE SET n = n + 1;
      END;
      CREATE INDEX t_idx ON t (n);
    `;
    const parts = splitSqlStatements(triggerSql);
    expect(parts).toHaveLength(3);
    expect(parts[1]).toContain('CREATE TRIGGER t_inc');
    expect(parts[1]).toContain('END');
    expect(parts[2]).toBe('CREATE INDEX t_idx ON t (n)');
  });
});

// حادثة 4 ديسمبر: صورة الخادم محفوظة بمعرّفها وحده (من المجلس) فلم تظهر في شاشة الخوادم
describe('server avatar stored as a bare media hash', () => {
  it('resolves to the server media URL', () => {
    const hash = 'b3d50c3b82e15a3852e482377da6867baa3eb303bc61b9307823572d2032b33c';
    expect(resolveServerMediaUrl(hash, 'https://srv.workers.dev/')).toBe(`https://srv.workers.dev/v1/media/${hash}`);
    expect(resolveServerMediaUrl(hash, null)).toBe(hash);
  });
});

describe('التطبيق يأتي بلا خادم، والأجهزة القديمة تبقى على خادمها', () => {
  const memory = (entries = []) => {
    const map = new Map(entries);
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };
  const boot = async (storage) => {
    globalThis.localStorage = storage;
    const { runMigrations } = await import('./migrations.js');
    const { endpoints, syncConfigured } = await import('./config.js');
    runMigrations({ storage });
    return { sync: endpoints().sync, configured: syncConfigured() };
  };
  const ORIGINAL = 'https://vantara-sync.ngm-309.workers.dev';

  it('تثبيت جديد: لا خادم، فتظهر شاشة الترحيب لا خادم أحد', async () => {
    expect(await boot(memory())).toEqual({ sync: '', configured: false });
  });

  it('جوال استعمل الخادم الأصلي يوم كان افتراضيًا يبقى عليه بعد التحديث', async () => {
    const legacy = memory([['vantara.token', 't'], ['vantara.user', JSON.stringify({ userId: 'u1' })]]);
    expect(await boot(legacy)).toEqual({ sync: ORIGINAL, configured: true });
    const viaSavedList = memory([['vantara.servers.v1', JSON.stringify([{ id: 'ngm-main', url: ORIGINAL }])]]);
    expect((await boot(viaSavedList)).sync).toBe(ORIGINAL);
  });

  it('جهاز اختار خادمًا لا يُمس، والترحيل لا يتكرر', async () => {
    const chosen = memory([['vantara.token', 't'], ['vantara.endpoints', JSON.stringify({ sync: 'https://friends.example.test' })]]);
    expect((await boot(chosen)).sync).toBe('https://friends.example.test');
    const once = memory([['vantara.token', 't']]);
    await boot(once);
    once.setItem('vantara.endpoints', JSON.stringify({ sync: 'https://later.example.test' }));
    expect((await boot(once)).sync).toBe('https://later.example.test');
  });
});
