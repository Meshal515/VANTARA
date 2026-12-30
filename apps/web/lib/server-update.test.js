import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { appliedPrefix, applyMissingMigrations, personalServerTarget, serverTarget, updatableLink, splitBundleMigrations, sqlStatements, updateOwnServer } from './server-update.js';

const files = splitBundleMigrations(readFileSync(new URL('../server-bundle/migrations.sql', import.meta.url), 'utf8'));
const MIGRATIONS = readFileSync(new URL('../server-bundle/version.json', import.meta.url), 'utf8');

/** قاعدة خادم أُنشئ بنسخة قديمة: أول `n` هجرة طُبّقت كما يطبّقها المعالج، بلا سجل. */
function serverAt(n) {
  const db = new DatabaseSync(':memory:');
  for (const f of files.slice(0, n)) for (const stmt of sqlStatements(f.sql)) {
    try { db.exec(stmt); } catch (e) { if (!/duplicate column|already exists|unique constraint|no such column/i.test(e.message)) throw e; }
  }
  const query = async (sql) => (/^\s*(select|pragma)/i.test(sql) ? db.prepare(sql).all() : (db.exec(sql), []));
  return { db, query };
}
const schemaOf = (db) => db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name != 'vantara_migrations' ORDER BY type, name").all()
  .map((r) => `${r.type}:${r.name}:${String(r.sql ?? '').replace(/\s+/g, ' ')}`);

describe('updating a personal server applies only what its database is missing', () => {
  it('the bundle lists the same migrations as its SQL', () => {
    expect(files.map((f) => f.name)).toEqual(JSON.parse(MIGRATIONS).migrations);
  });

  it('every bundled migration splits into statements that run on a fresh database', () => {
    const { db } = serverAt(files.length);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get().n).toBeGreaterThan(30);
  });

  for (const n of [57, 61, files.length - 3, files.length - 1]) {
    it(`a server created with ${n} migrations: its prefix is found, the rest applied once, data and later data changes kept`, async () => {
      const old = serverAt(n);
      expect(appliedPrefix(files, new Set())).toBe(0);
      // بيانات حقيقية على الخادم القديم، ومنها ما تمسّه هجرة قديمة لو أُعيدت (0003 يصفّر owner_synced)
      old.db.exec("INSERT OR IGNORE INTO accounts (user_id, username, created_at, rev) VALUES ('u-keep', 'keep_me', 1, 0)");
      old.db.exec("INSERT INTO progress (user_id, chapter_key, series_ref, updated_at, rev, owner_synced) VALUES ('u-keep', 'c1', 's1', 1, 1, 1)");
      const applied = await applyMissingMigrations(files, old.query);
      expect(applied).toEqual(files.slice(n).map((f) => f.name));
      expect(schemaOf(old.db)).toEqual(schemaOf(serverAt(files.length).db));
      expect(old.db.prepare("SELECT username FROM accounts WHERE user_id = 'u-keep'").get()?.username).toBe('keep_me');
      expect(old.db.prepare("SELECT owner_synced FROM progress WHERE user_id = 'u-keep'").get()?.owner_synced).toBe(1);
      // تحديث ثانٍ: لا شيء
      expect(await applyMissingMigrations(files, old.query)).toEqual([]);
    });
  }

  it('an up-to-date server records everything and applies nothing', async () => {
    const full = serverAt(files.length);
    expect(await applyMissingMigrations(files, full.query)).toEqual([]);
    expect(full.db.prepare('SELECT COUNT(*) AS n FROM vantara_migrations').get().n).toBe(files.length);
  });

  it('finds the worker and its database from the server link, only on the owner’s Cloudflare account', () => {
    expect(personalServerTarget('https://vantara-sync-9fa6a1be.hat-309.workers.dev', 'hat-309')).toEqual({ workerSlug: 'vantara-sync-9fa6a1be', d1Name: 'vantara-9fa6a1be' });
    expect(personalServerTarget('https://vantara-sync-9fa6a1be.hat-309.workers.dev', 'someone-else')).toBeNull();
    expect(personalServerTarget('https://vantara-sync.ngm-309.workers.dev', 'ngm-309')).toBeNull();
  });
});

describe('the owner updates a personal server from the app', () => {
  async function world({ at = 61 } = {}) {
    const { default: worker } = await import('../../../services/sync-worker/src/secure-index.ts');
    const { sqliteEnv } = await import('../../../services/sync-worker/src/test-d1.ts');
    const t = sqliteEnv({ VANTARA_SESSION_SECRET: 's'.repeat(40), VANTARA_IDENTITY_SECRET: 'i'.repeat(40), VANTARA_DEVICE_PEPPER: 'p'.repeat(40) });
    const db = serverAt(at); // قاعدة الخادم القديم (التي يكلّمها Cloudflare D1 API)
    const url = 'https://vantara-sync-ab12cd34.hat-309.workers.dev';
    const bundle = JSON.parse(MIGRATIONS).version;
    const sqlText = readFileSync(new URL('../server-bundle/migrations.sql', import.meta.url), 'utf8');
    const fetchImpl = async (u, init) => {
      if (String(u) === '/server-bundle/version.json') return new Response(MIGRATIONS);
      if (String(u) === '/server-bundle/migrations.sql') return new Response(sqlText);
      return worker.fetch(new Request(String(u), init), t.env, { waitUntil: () => {} });
    };
    const uploads = [];
    const cfClient = {
      resolveAccount: async (token) => { if (token !== 'cf-token-of-the-owner-1') throw Object.assign(new Error('bad'), { code: 'cloudflare_api_error', status: 403 }); return { accountId: 'acc', subdomain: 'hat-309' }; },
      findD1: async (_t, _a, name) => (name === 'vantara-ab12cd34' ? { id: 'd1-x' } : null),
      d1Query: async (_t, _a, id, sql) => { expect(id).toBe('d1-x'); return db.query(sql); },
      updateWorker: async (_t, args) => { uploads.push(args); t.env.VANTARA_BUNDLE_VERSION = args.version; },
    };
    return { t, db, url, bundle, fetchImpl, cfClient, uploads, server: { id: 'srv-ab12cd34', url, name: 'ديوانية Ĥ' } };
  }

  it('an old server is seen as outdated, updated without losing data, and then reports the new version', async () => {
    const w = await world();
    const { serverUpdateStatus } = await import('../screens/server-update.js');
    w.db.db.exec("INSERT OR IGNORE INTO accounts (user_id, username, created_at, rev) VALUES ('u-1', 'sara', 1, 0)");
    expect((await serverUpdateStatus(w.server, { fetchImpl: w.fetchImpl })).state).toBe('outdated');
    const out = await updateOwnServer({ apiToken: 'cf-token-of-the-owner-1', server: w.server, cfClient: w.cfClient, fetchImpl: w.fetchImpl, retryDelay: async () => {} });
    expect(out.version).toBe(w.bundle);
    expect(out.migrated).toEqual(files.slice(61).map((f) => f.name));
    expect(w.uploads).toEqual([{ accountId: 'acc', workerSlug: 'vantara-sync-ab12cd34', d1Id: 'd1-x', version: w.bundle }]);
    expect((await serverUpdateStatus(w.server, { fetchImpl: w.fetchImpl })).state).toBe('current');
    expect(w.db.db.prepare("SELECT username FROM accounts WHERE user_id = 'u-1'").get()?.username).toBe('sara');
  });

  it('a server a newer app updated is never taken back by an older app, automatically or by hand', async () => {
    // Stable وDebug على جوال واحد، والمفتاح محفوظ: الأقدم كان يرى «مختلف» = «قديم» ويرفع كوده فوق الأحدث
    const w = await world();
    w.t.env.VANTARA_BUNDLE_VERSION = 'f00dfeedf00dfeed';
    const store = new Map([[`vantara.server.update-token:${w.server.id}`, 'cf-token-of-the-owner-1']]);
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const { autoUpdateServer } = await import('../screens/server-update.js');
    expect((await autoUpdateServer(w.server, { cfClient: w.cfClient, fetchImpl: w.fetchImpl, now: 1_000_000 })).state).toBe('newer');
    await expect(updateOwnServer({ apiToken: 'cf-token-of-the-owner-1', server: w.server, cfClient: w.cfClient, fetchImpl: w.fetchImpl, retryDelay: async () => {} }))
      .rejects.toMatchObject({ code: 'newer_server' });
    expect(w.uploads).toEqual([]);
    expect(store.has(`vantara.server.update-token:${w.server.id}`)).toBe(true);
    // نسخة نعرف أنها سبقتنا تُحدَّث كالمعتاد
    const known = JSON.parse(MIGRATIONS).previous.at(-1);
    expect(known).toMatch(/^[0-9a-f]{16}$/);
    w.t.env.VANTARA_BUNDLE_VERSION = known;
    expect((await autoUpdateServer(w.server, { cfClient: w.cfClient, fetchImpl: w.fetchImpl, now: 1_000_000 + 7 * 3_600_000 })).state).toBe('updated');
    delete globalThis.localStorage;
  });

  it('another Cloudflare account cannot update it, and nothing is touched', async () => {
    const w = await world();
    w.cfClient.resolveAccount = async () => ({ accountId: 'other', subdomain: 'someone-else' });
    await expect(updateOwnServer({ apiToken: 'cf-token-of-the-owner-1', server: w.server, cfClient: w.cfClient, fetchImpl: w.fetchImpl, retryDelay: async () => {} }))
      .rejects.toMatchObject({ code: 'not_your_server' });
    expect(w.uploads).toEqual([]);
  });

  it('with the key remembered it updates by itself, at most every 6 hours; without it nothing happens', async () => {
    const w = await world();
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const { autoUpdateServer } = await import('../screens/server-update.js');
    expect((await autoUpdateServer(w.server, { cfClient: w.cfClient, fetchImpl: w.fetchImpl })).state).toBe('manual');
    store.set(`vantara.server.update-token:${w.server.id}`, 'cf-token-of-the-owner-1');
    const first = await autoUpdateServer(w.server, { cfClient: w.cfClient, fetchImpl: w.fetchImpl, now: 1_000_000 });
    expect(first.state).toBe('updated');
    expect((await autoUpdateServer(w.server, { cfClient: w.cfClient, fetchImpl: w.fetchImpl, now: 1_000_000 + 60_000 })).state).toBe('recent');
    expect((await autoUpdateServer(w.server, { cfClient: w.cfClient, fetchImpl: w.fetchImpl, now: 1_000_000 + 7 * 3_600_000 })).state).toBe('current');
    // مفتاح سُحب من Cloudflare: يُنسى بدل فشل صامت متكرر
    store.set(`vantara.server.update-token:${w.server.id}`, 'revoked-token-of-owner-1');
    delete w.t.env.VANTARA_BUNDLE_VERSION;
    expect((await autoUpdateServer(w.server, { cfClient: w.cfClient, fetchImpl: w.fetchImpl, now: 1_000_000 + 14 * 3_600_000 })).state).toBe('failed');
    expect(store.has(`vantara.server.update-token:${w.server.id}`)).toBe(false);
    delete globalThis.localStorage;
  });

  // خادم المالك الأساسي ينشره GitHub بأداة Cloudflare (wrangler): سجل هجراته في d1_migrations، واسم قاعدته ليس من رابطه
  async function mainWorld({ at = 61, isVantara = true, bookmark = 'bookmark-0000000001' } = {}) {
    const w = await world({ at });
    const url = 'https://vantara-sync.ngm-309.workers.dev';
    if (!isVantara) for (const t of ['majlis_messages', 'trusted_devices']) w.db.db.exec(`ALTER TABLE ${t} RENAME TO other_${t}`);
    w.db.db.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)');
    for (const f of files.slice(0, at)) w.db.db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(f.name);
    const order = [];
    const cfClient = {
      ...w.cfClient,
      resolveAccount: async () => ({ accountId: 'acc', subdomain: 'ngm-309' }),
      findD1: async () => { throw new Error('its database is not named after its link'); },
      workerDatabase: async (_t, _a, slug) => (slug === 'vantara-sync' ? { id: 'd1-x' } : null),
      d1Bookmark: async () => { order.push('bookmark'); return bookmark ? { bookmark, at: 1 } : null; },
      d1Query: async (t, a, id, sql) => { if (/^\s*(alter|create (?!table if not exists vantara_migrations))/i.test(sql)) order.push('migrate'); return w.cfClient.d1Query(t, a, id, sql); },
    };
    return { ...w, url, cfClient, order, server: { id: 'ngm-main', url, name: 'خادم VANTARA' } };
  }
  const run = (w) => updateOwnServer({ apiToken: 'cf-token-of-the-owner-1', server: w.server, cfClient: w.cfClient, fetchImpl: w.fetchImpl, retryDelay: async () => {} });

  it('the server GitHub deploys is updated from the app too: a restore point first, only what is missing, and both ledgers agree', async () => {
    const w = await mainWorld();
    w.db.db.exec("INSERT OR IGNORE INTO accounts (user_id, username, created_at, rev) VALUES ('u-1', 'sara', 1, 0)");
    const out = await run(w);
    expect(out.migrated).toEqual(files.slice(61).map((f) => f.name));
    expect(out.restorePoint.bookmark).toBe('bookmark-0000000001');
    expect(w.order[0]).toBe('bookmark');
    expect(w.uploads).toEqual([{ accountId: 'acc', workerSlug: 'vantara-sync', d1Id: 'd1-x', version: w.bundle }]);
    // نشر GitHub القادم يقرأ سجله: لا يعيد هجرة طبّقها التطبيق
    expect(w.db.db.prepare('SELECT name FROM d1_migrations ORDER BY name').all().map((r) => r.name)).toEqual(files.map((f) => f.name));
    expect(w.db.db.prepare("SELECT username FROM accounts WHERE user_id = 'u-1'").get()?.username).toBe('sara');
    expect((await run(w)).migrated).toEqual([]);
  });

  it('migrations GitHub applied after the app are not repeated by the app', async () => {
    const w = await mainWorld({ at: files.length - 2 });
    await applyMissingMigrations(files.slice(0, files.length - 2), w.db.query);
    for (const f of files.slice(-2)) { for (const stmt of sqlStatements(f.sql)) try { w.db.db.exec(stmt); } catch { /* حميد */ } w.db.db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(f.name); }
    expect((await run(w)).migrated).toEqual([]);
  });

  it('without a restore point, or on a worker that is not VANTARA, nothing is written', async () => {
    const none = await mainWorld({ bookmark: null });
    await expect(run(none)).rejects.toMatchObject({ code: 'no_restore_point' });
    const other = await mainWorld({ isVantara: false });
    await expect(run(other)).rejects.toMatchObject({ code: 'not_vantara' });
    for (const w of [none, other]) { expect(w.order).not.toContain('migrate'); expect(w.uploads).toEqual([]); }
  });

  it('the link decides what can be updated: any workers.dev server of this account, never another account or a custom domain', () => {
    expect(serverTarget('https://vantara-sync.ngm-309.workers.dev', 'ngm-309')).toEqual({ workerSlug: 'vantara-sync', d1Name: null });
    expect(serverTarget('https://vantara-sync-9fa6a1be.hat-309.workers.dev', 'hat-309')).toEqual({ workerSlug: 'vantara-sync-9fa6a1be', d1Name: 'vantara-9fa6a1be' });
    for (const url of ['https://vantara-sync.ngm-309.workers.dev', 'https://sync.example.com', 'https://a.b.other.workers.dev', 'nonsense']) expect(serverTarget(url, 'other')).toBe(null);
    expect(['https://vantara-sync.ngm-309.workers.dev', 'https://sync.example.com', 'https://a.b.c.workers.dev', ''].map(updatableLink)).toEqual([true, false, false, false]);
  });
});
