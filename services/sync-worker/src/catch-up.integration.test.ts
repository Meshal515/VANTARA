import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'catch-up-secret-that-is-at-least-32-characters';
const ME = '00000000-0000-4000-8000-000000000001', FRIEND = '00000000-0000-4000-8000-000000000002';

/** خادم مستعمل: جداول كثافتها مختلفة على الأرقام نفسها، وصفوف مزروعة برقم صفر، وفراغ طويل بلا صفوف. */
function usedServer() {
  const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
  db.exec('DELETE FROM accounts');
  for (const [id, name, badge] of [[ME, 'me', 'owner'], [FRIEND, 'friend', null]] as const) db.prepare('INSERT INTO accounts (user_id, username, created_at, rev, badge) VALUES (?, ?, 1, 0, ?)').run(id, name, badge);
  db.exec('BEGIN');
  const mark = db.prepare('INSERT INTO chapter_marks (user_id, chapter_key, series_ref, read, updated_at, rev) VALUES (?, ?, ?, 1, 1, ?)');
  const work = db.prepare("INSERT INTO works (series_ref, title, updated_at, rev) VALUES (?, 'T', 1, ?)");
  const message = db.prepare("INSERT INTO majlis_messages (id, sender_id, kind, body, created_at, rev) VALUES (?, ?, 'text', 'x', 1, ?)");
  const receipt = db.prepare('INSERT INTO majlis_message_receipts (message_id, user_id, seen_at, rev) VALUES (?, ?, 1, ?)');
  for (let i = 0; i < 6000; i++) mark.run(ME, `c${i}`, 's', 1 + i);
  for (let i = 0; i < 3000; i++) work.run(`w${i}`, i < 700 ? 0 : 1 + i * 2);
  for (let i = 0; i < 2000; i++) { message.run(`m${i}`, FRIEND, 40_000 + i); receipt.run(`m${i}`, ME, 42_000 + Math.floor(i / 200)); }
  db.exec('COMMIT');
  db.prepare('INSERT OR REPLACE INTO view_projection_meta (id, migrated) VALUES (1, 1)').run();
  db.prepare('UPDATE sync_state SET rev = 60000 WHERE id = 1').run();
  return { env, db };
}

async function pullAll(env: ReturnType<typeof usedServer>['env'], from = 0) {
  const headers = { authorization: `Bearer ${await mintToken(ME, SECRET)}` };
  const times = new Map<string, number>();
  let cursor = from, afterZero = false, requests = 0, biggest = 0;
  for (;;) {
    const res = await worker.fetch(new Request(`https://sync.test/v1/sync?since=${cursor}${afterZero ? '&afterZero=1' : ''}`, { headers }), env, { waitUntil: () => {} });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { cursor: number; more: boolean; changes: Record<string, Array<Record<string, unknown>>> };
    requests += 1;
    let rows = 0;
    for (const [table, list] of Object.entries(body.changes)) for (const row of list) { rows += 1; const key = `${table}:${JSON.stringify(row)}`; times.set(key, (times.get(key) ?? 0) + 1); }
    biggest = Math.max(biggest, rows);
    if (!body.more) return { times, requests, biggest, cursor: body.cursor };
    expect(body.cursor > cursor || (cursor === 0 && !afterZero)).toBe(true);
    afterZero = body.cursor === 0;
    cursor = body.cursor;
    expect(requests).toBeLessThan(200);
  }
}

describe('جهاز جديد أو غاب طويلًا يسحب الخادم كاملًا', () => {
  it('كل صف يصل مرة واحدة، ولا يضيع صف، وبطلبات قليلة', async () => {
    const { env, db } = usedServer();
    const all = await pullAll(env);
    const of = (table: string) => [...all.times.keys()].filter((k) => k.startsWith(`${table}:`)).length;
    for (const table of ['chapter_marks', 'works', 'majlis_messages', 'majlis_message_receipts', 'accounts']) {
      expect([table, of(table)]).toEqual([table, Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!['n'])]);
    }
    expect([...all.times.values()].filter((n) => n > 1)).toHaveLength(0);
    expect(all.cursor).toBe(60_000);
    // 13 ألف صف: كان كل طلب ما بعد موضع القطع
    expect(all.requests).toBeLessThanOrEqual(5);
    expect(all.biggest).toBeLessThan(8_000);
  });

  it('الفراغ الطويل بلا صفوف يُتخطى، ولا يكلف طلبًا لكل نافذة', async () => {
    const { env } = usedServer();
    const late = await pullAll(env, 6_100);
    expect(late.requests).toBeLessThanOrEqual(3);
    expect([...late.times.keys()].filter((k) => k.startsWith('majlis_messages:'))).toHaveLength(2000);
  });

  it('السحب المعتاد القريب من آخر رقم يبقى دفعة قاعدة واحدة', async () => {
    const { env } = usedServer();
    let batches = 0;
    const counted = { ...env, DB: { ...env.DB, prepare: env.DB.prepare, batch: (list: never[]) => { batches += 1; return env.DB.batch(list); } } } as unknown as typeof env;
    const near = await pullAll(counted, 59_900);
    expect([near.requests, batches]).toEqual([1, 1]);
  });
});
