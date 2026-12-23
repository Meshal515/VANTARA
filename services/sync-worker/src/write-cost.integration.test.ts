import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { commitAtNextRevision } from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';
import type { Env } from './types.ts';

const USER = '00000000-0000-4000-8000-000000000001';

function setup() {
  const { env, db } = sqliteEnv();
  db.prepare("INSERT INTO accounts (user_id, username, created_at, rev, lifecycle) VALUES (?, 'one', 1, 0, 'ACTIVE')").run(USER);
  const save = (opId: string, title: string, on: Env = env) =>
    commitAtNextRevision(on, 10, [opId], (rev) => [
      on.DB.prepare('INSERT INTO works (series_ref, title, cover_url, source_id, updated_at, rev) VALUES (?, ?, NULL, NULL, 10, ?)').bind(`w:${title}`, title, rev),
      on.DB.prepare('INSERT INTO applied_ops (op_id, user_id, kind, rev, applied_at) VALUES (?, ?, ?, ?, ?)').bind(opId, USER, 'test', rev, 10),
    ]);
  /** قبل تنفيذ أول دفعة مباشرة، يكتب طلب آخر: النافذة بين قراءة الرقم والمعاملة. */
  const raced = (first: () => Promise<unknown>): Env => {
    let done = false;
    return { ...env, DB: { ...env.DB, prepare: env.DB.prepare, async batch(list: never[]) { if (!done) { done = true; await first(); } return env.DB.batch(list); } } } as unknown as Env;
  };
  const rev = () => Number((db.prepare('SELECT rev FROM sync_state WHERE id = 1').get() as { rev: number }).rev);
  const count = (table: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
  const changes = () => Number((db.prepare('SELECT total_changes() AS n').get() as { n: number }).n);
  return { env, db, save, raced, rev, count, changes };
}

describe('كلفة الحفظ وحمايته', () => {
  it('الحفظة تكتب بياناتها وسجل العملية والعدّاد فقط، بلا صفوف حراسة', async () => {
    const t = setup();
    const before = t.changes();
    await t.save('op-1', 'A');
    expect(t.changes() - before).toBe(3);
    expect(t.count('op_claims')).toBe(0);
    expect(t.count('sync_tx_guard')).toBe(0);
  });

  it('كاتب سبقنا بين القراءة والمعاملة: نعيد على رقم أحدث ولا يضيع أحدهما', async () => {
    const t = setup();
    const start = t.rev();
    const rev = await t.save('op-late', 'late', t.raced(() => t.save('op-first', 'first')));
    expect(rev).toBe(start + 2);
    expect(t.rev()).toBe(start + 2);
    expect(t.db.prepare('SELECT series_ref, rev FROM works ORDER BY rev').all().map((r) => ({ ...r }))).toEqual([
      { series_ref: 'w:first', rev: start + 1 },
      { series_ref: 'w:late', rev: start + 2 },
    ]);
  });

  it('العملية نفسها وصلت مرتين معًا: أثر واحد، والثانية تُعرف كمكررة لا كخطأ', async () => {
    const t = setup();
    const start = t.rev();
    const again = t.save('op-same', 'second', t.raced(() => t.save('op-same', 'first')));
    await expect(again).rejects.toThrow('duplicate_op_conflict');
    expect(t.rev()).toBe(start + 1);
    expect(t.count('works')).toBe(1);
    expect(t.count('applied_ops')).toBe(1);
  });

  it('مكررة أثرها نفسه يصطدم بقيد آخر: تُعرف كمكررة قبل تنفيذ الأثر', async () => {
    const t = setup();
    await expect(t.save('op-same', 'x', t.raced(() => t.save('op-same', 'x')))).rejects.toThrow('duplicate_op_conflict');
    expect(t.count('works')).toBe(1);
  });

  it('أثر يفشل لا يترك رقمًا متقدمًا ولا سجلًا', async () => {
    const t = setup();
    await t.save('op-1', 'A');
    const at = t.rev();
    await expect(t.save('op-2', 'A')).rejects.toThrow(/UNIQUE/);
    expect(t.rev()).toBe(at);
    expect(t.count('applied_ops')).toBe(1);
    await t.save('op-3', 'B');
    expect(t.rev()).toBe(at + 1);
  });
});

describe('كلفة نبضة الحضور', () => {
  const SECRET = 'write-cost-secret-that-is-at-least-32-characters', FRIEND = '00000000-0000-4000-8000-000000000002';
  const START = 1_800_000_000_000;
  let clock = START;
  afterEach(() => vi.restoreAllMocks());

  async function room() {
    clock = START;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET, VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars', VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x' });
    for (const [id, name] of [[USER, 'one'], [FRIEND, 'two']]) db.prepare('INSERT INTO accounts (user_id, username, created_at, rev) VALUES (?, ?, 1, 1)').run(id!, name!);
    const call = async (as: string, init: RequestInit = {}) => {
      const res = await worker.fetch(new Request('https://sync.test/v1/presence', { ...init, headers: { authorization: `Bearer ${await mintToken(as, SECRET)}`, 'content-type': 'application/json' } }), env, { waitUntil: () => {} });
      expect(res.status).toBe(200);
      return (await res.json()) as { rev?: number; content?: Array<Record<string, unknown>> };
    };
    const beat = (body: Record<string, unknown>) => call(USER, { method: 'POST', body: JSON.stringify(body) });
    const seen = async () => (await call(FRIEND)).content!.find((p) => p['userId'] === USER)!;
    const stored = () => ({ ...(db.prepare('SELECT status, screen, chapter_label, beat_at FROM presence WHERE user_id = ?').get(USER) as Record<string, unknown>) });
    return { beat, seen, stored };
  }

  it('ساعة على نفس الشاشة: نصف النبضات يُكتب، والصديق يراه متصلًا طوالها', async () => {
    const t = await room();
    const written = new Set<unknown>();
    for (let i = 0; i < 144; i++) {
      const out = await t.beat({ status: 'ONLINE', screen: 'HOME' });
      expect(Number.isFinite(out.rev)).toBe(true);
      written.add(t.stored()['beat_at']);
      clock += 24_900; // قبل النبضة التالية مباشرة: أقدم ما يكون المخزون
      expect((await t.seen())['status']).toBe('ONLINE');
      clock += 100;
    }
    expect(written.size).toBe(72);
  });

  it('أي تغيير يُكتب فورًا: بدأ يقرأ، فصل جديد، ثم خرج', async () => {
    const t = await room();
    await t.beat({ status: 'ONLINE', screen: 'HOME' });
    clock += 3_000;
    await t.beat({ status: 'READING', screen: 'READER', seriesRef: 'ext:x', seriesTitle: 'X', chapterLabel: 'الفصل 1', chapterNumber: 1 });
    expect(await t.seen()).toMatchObject({ status: 'READING', chapterLabel: 'الفصل 1' });
    clock += 3_000;
    await t.beat({ status: 'READING', screen: 'READER', seriesRef: 'ext:x', seriesTitle: 'X', chapterLabel: 'الفصل 2', chapterNumber: 2 });
    expect(await t.seen()).toMatchObject({ status: 'READING', chapterLabel: 'الفصل 2' });
    clock += 3_000;
    await t.beat({ status: 'ONLINE', screen: 'HOME' });
    expect(t.stored()).toEqual({ status: 'ONLINE', screen: 'HOME', chapter_label: null, beat_at: clock });
  });

  it('من أغلق التطبيق يصير غير متصل، ومن رجع يُكتب من أول نبضة', async () => {
    const t = await room();
    await t.beat({ status: 'ONLINE', screen: 'HOME' });
    clock += 90_000;
    expect((await t.seen())['status']).toBe('OFFLINE');
    await t.beat({ status: 'ONLINE', screen: 'HOME' });
    expect((await t.seen())['status']).toBe('ONLINE');
  });
});
