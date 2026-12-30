import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ملف عميل بلا أنواع
import { createLiveCloudflareClient, runCloudflareWizard } from '../../../apps/web/screens/cloudflare-wizard.js';
// @ts-expect-error ملف عميل بلا أنواع
import { appliedPrefix, applyMissingMigrations, splitBundleMigrations, sqlStatements } from '../../../apps/web/lib/server-update.js';
import { sqliteEnv } from './test-d1.ts';

/**
 * تحديث خادم شخصي مستعمل يُقاطع في أي جملة: انقطع الجوال قبل أن تصل، أو وصلت ونُفّذت وضاع الرد.
 * المحاولة التالية تكمل إلى المخطط نفسه، وبيانات الناس كما هي.
 */
type File = { name: string; sql: string };
const DIR = join(import.meta.dirname, '../migrations');
const files: File[] = splitBundleMigrations(readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()
  .map((f) => `-- === ${f} ===\n${readFileSync(join(DIR, f), 'utf8').trim()}\n`).join('\n'));

function oldServer(applied: number) {
  const db = new DatabaseSync(':memory:');
  for (const f of files.slice(0, applied)) for (const stmt of sqlStatements(f.sql)) db.exec(stmt);
  db.exec(`
    DELETE FROM accounts;
    INSERT INTO accounts (user_id, username, created_at, rev) VALUES ('u1', 'sara', 1, 5), ('u2', 'noura', 1, 5);
    INSERT INTO progress (user_id, chapter_key, series_ref, page, ratio, updated_at, rev, owner_synced) VALUES ('u1', 'c1', 's1', 7, 0.7, 1, 5, 1);
    INSERT INTO collections (user_id, kind, series_ref, position, updated_at, rev) VALUES ('u1', 'top', 's1', 2, 1, 5);
    INSERT INTO notifications (id, user_id, kind, read, seen, created_at, rev) VALUES ('n1', 'u1', 'FRAME', 1, 0, 1, 5);
    INSERT INTO majlis_meta (id, name, updated_at, rev) VALUES ('main', 'ديوانيتنا', 1, 5);
    INSERT INTO latest_backup_events (user_id, event_id, payload, at, updated_at) VALUES ('u1', 'e1', '{}', 1, 1), ('u1', 'e2', '{}', 2, 2);
    INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at) VALUES ('device-1', 'u1', 'h', 1, 1);
    UPDATE sync_state SET rev = 5 WHERE id = 1;`);
  return db;
}

const run = (db: DatabaseSync, sql: string) => (/^\s*(select|pragma)/i.test(sql) ? db.prepare(sql).all() : (db.exec(sql), []));

/** كل ما يهم بعد التحديث: المخطط، وصفوف كل جدول. */
function stateOf(db: DatabaseSync) {
  const objects = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all() as Array<{ type: string; name: string; sql: string | null }>;
  const rows = Object.fromEntries(objects.filter((o) => o.type === 'table').map((o) => [o.name, db.prepare(`SELECT ${o.name === 'vantara_migrations' ? 'name' : o.name === 'collector_policy' ? 'id, mode' : '*'} FROM ${o.name}`).all().map((r) => JSON.stringify(r)).sort()]));
  return JSON.stringify({ schema: objects.map((o) => [o.type, o.name, String(o.sql ?? '').replace(/\s+/g, ' ')]), rows });
}

describe('تحديث الخادم الشخصي يُقاطع ثم يكمل', () => {
  const dir = mkdtempSync(join(tmpdir(), 'server-upgrade-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // 55 = قبل هجرات الخوادم الشخصية كلها (0056 فيها تحويل بيانات ومشغلات)
  for (const applied of [55, 60, 66]) {
    it(`من ${applied} هجرة إلى الأخيرة، والمقاطعة عند كل جملة`, async () => {
      const base = join(dir, `${applied}.db`), copy = join(dir, `${applied}-try.db`);
      const whole = oldServer(applied);
      whole.exec(`VACUUM INTO '${base}'`);
      // المقاطعة عند قراءة تساوي المقاطعة عند الكتابة التي قبلها
      const writes: number[] = [];
      let asked = 0;
      await applyMissingMigrations(files, async (sql: string) => { asked += 1; if (!/^\s*select/i.test(sql)) writes.push(asked); return run(whole, sql); });
      const expected = stateOf(whole);
      expect(writes.length).toBeGreaterThan(files.length - applied);

      for (const stop of writes) {
        for (const arrived of [false, true]) {
          copyFileSync(base, copy);
          const db = new DatabaseSync(copy);
          db.exec('PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY');
          let n = 0;
          const cut = async (sql: string) => {
            n += 1;
            if (n < stop) return run(db, sql);
            if (n === stop && arrived) run(db, sql);
            throw new Error('network lost');
          };
          await expect(applyMissingMigrations(files, cut)).rejects.toThrow();
          await applyMissingMigrations(files, async (sql: string) => run(db, sql));
          expect([stop, arrived, stateOf(db) === expected]).toEqual([stop, arrived, true]);
          db.close();
        }
      }
      whole.close();
    }, 120_000);
  }

  it('المخطط بعد التحديث هو مخطط خادم جديد', async () => {
    const db = oldServer(55);
    await applyMissingMigrations(files, async (sql: string) => run(db, sql));
    const columns = (d: DatabaseSync) => (d.prepare("SELECT m.name || '.' || c.name || ':' || c.type AS x FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND m.name NOT IN ('vantara_migrations', 'sqlite_sequence') ORDER BY 1").all() as Array<{ x: string }>).map((r) => r.x);
    expect(columns(db)).toEqual(columns(sqliteEnv().db));
  });

  for (const applied of [57, 62, 66, 69]) {
    it(`سجل توقف عند 40 اسمًا وقاعدته عند ${applied}: يكتمل السجل، ولا تُعاد تحويلات البيانات، واختيار المالك باقٍ`, async () => {
      const db = oldServer(applied);
      db.exec('CREATE TABLE vantara_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
      for (const f of files.slice(0, 40)) db.prepare('INSERT INTO vantara_migrations VALUES (?, 1)').run(f.name);
      db.exec("UPDATE collector_policy SET mode = 'hybrid'");
      const redone = await applyMissingMigrations(files, async (sql: string) => run(db, sql));
      expect(redone).not.toContain('0056_d1_zero_read_optimization.sql');
      expect(db.prepare('SELECT mode FROM collector_policy').get()!['mode']).toBe('hybrid');
      expect(db.prepare('SELECT COUNT(*) AS n FROM vantara_migrations').get()!['n']).toBe(files.length);
      const fresh = oldServer(files.length);
      const names = (d: DatabaseSync) => (d.prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name != 'vantara_migrations' ORDER BY 1").all() as Array<{ name: string }>).map((r) => r.name);
      expect(names(db)).toEqual(names(fresh));
      expect(db.prepare("SELECT owner_synced FROM progress WHERE user_id = 'u1'").get()!['owner_synced']).toBe(1);
    });
  }

  it('الاستدلال بالجداول والفهارس لا يدّعي أبدًا هجرة لم تُطبَّق', () => {
    const db = new DatabaseSync(':memory:');
    files.forEach((f, i) => {
      const statements = sqlStatements(f.sql);
      statements.forEach((stmt: string, k: number) => {
        db.exec(stmt);
        const seen = new Set((db.prepare('SELECT type, name FROM sqlite_master').all() as Array<{ type: string; name: string }>).map((r) => `${r.type === 'table' ? 'table' : 'object'}:${r.name.toLowerCase()}`));
        // ما يُكمل في السجل هو ما قبل المستدل عليها، فكل ما قبل التي تُنفَّذ الآن فقط
        expect([f.name, k, appliedPrefix(files, seen) - 1 <= i]).toEqual([f.name, k, true]);
      });
    });
  });
});

describe('إنشاء خادم جديد يُقاطع ثم يُستأنف', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('المقاطعة عند كل طلب إلى قاعدة البيانات: المخطط كامل والسجل كامل', async () => {
    const bundle = files.map((f) => `-- === ${f.name} ===\n${f.sql.trim()}\n`).join('\n');
    const expected = stateOf(await create(() => false));
    const requests = seen;
    expect(requests).toBeGreaterThan(10);
    for (let stop = 1; stop <= requests; stop += 1) for (const arrived of [false, true]) {
      expect([stop, arrived, stateOf(await create((n) => n >= stop, { arrivedAt: arrived ? stop : 0 })) === expected]).toEqual([stop, arrived, true]);
    }

    /** ينشئ حتى تنقطع الشبكة، ثم يعيد من المسودة نفسها إلى أن يصل إلى رفع الخادم. */
    async function create(offline: (n: number) => boolean, { arrivedAt = 0 } = {}) {
      const db = new DatabaseSync(':memory:');
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
      seen = 0;
      let healed = false;
      const fetchImpl = async (url: string, init: { body?: string } = {}) => {
        if (String(url) === '/server-bundle/migrations.sql') return new Response(bundle);
        if (!String(url).endsWith('/query')) throw new Error('reached deploy');
        seen += 1;
        const gone = !healed && offline(seen);
        if (gone && seen !== arrivedAt) throw new Error('network lost');
        const { sql } = JSON.parse(init.body!) as { sql: string };
        try {
          db.exec('BEGIN');
          for (const stmt of sqlStatements(sql)) db.exec(stmt);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          return Response.json({ success: false, errors: [{ message: String((error as Error).message) }] }, { status: 400 });
        }
        if (gone) throw new Error('network lost');
        return Response.json({ success: true, result: [{ results: [] }] });
      };
      const cfClient = {
        ...createLiveCloudflareClient({ fetchImpl: fetchImpl as unknown as typeof fetch }),
        resolveAccount: async () => ({ accountId: 'acc', subdomain: 'me' }),
        ensureD1: async () => ({ id: 'd1' }),
        deployWorker: async () => { throw new Error('reached deploy'); },
      };
      const attempt = () => runCloudflareWizard({ apiToken: 'cf-token-at-least-16-chars', serverName: 'ديوانيتنا', username: 'sara_1', displayName: 'سارة', deviceProof: { deviceId: 'device-1', deviceCredential: 'c'.repeat(32) }, cfClient, fetchImpl: fetchImpl as unknown as typeof fetch } as never);
      await attempt().catch(() => {});
      healed = true;
      await expect(attempt()).rejects.toThrow('reached deploy');
      db.exec('UPDATE accounts SET created_at = 1'); // ساعة الإنشاء تختلف بين محاولة وأخرى
      return db;
    }
  }, 120_000);
});
let seen = 0;
