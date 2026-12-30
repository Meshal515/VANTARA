import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'restore-dates-secret-at-least-32-characters';
const ME = '00000000-0000-4000-8000-000000000001', FRIEND = '00000000-0000-4000-8000-000000000002';
const DAY = 86_400_000;

async function server() {
  const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
  for (const [id, name] of [[ME, 'me'], [FRIEND, 'friend']]) db.prepare('INSERT INTO accounts (user_id, username, created_at, rev) VALUES (?, ?, 1, 1)').run(id!, name!);
  let n = 0;
  const send = async (ops: Array<[string, Record<string, unknown>]>) => {
    const list = ops.map(([kind, payload]) => ({ opId: `op-${++n}`, kind, payload }));
    const res = await worker.fetch(new Request('https://sync.test/v1/ops', { method: 'POST', headers: { authorization: `Bearer ${await mintToken(ME, SECRET)}` }, body: JSON.stringify({ ops: list }) }), env, { waitUntil: () => {} });
    expect(((await res.json()) as { applied: string[] }).applied).toEqual(list.map((op) => op.opId));
  };
  const friendSees = async () => {
    const res = await worker.fetch(new Request('https://sync.test/v1/sync?since=0', { headers: { authorization: `Bearer ${await mintToken(FRIEND, SECRET)}` } }), env, { waitUntil: () => {} });
    return ((await res.json()) as { changes: { activity: Array<{ verb: string }> } }).changes.activity.map((a) => a.verb).sort();
  };
  const at = (table: string, where = '1') => Number(db.prepare(`SELECT updated_at AS at FROM ${table} WHERE ${where}`).get()!['at']);
  return { send, friendSees, at };
}

/** كل ما تعيده الاستعادة من قوائم وعلامات وتقييم، بالوقت `at` إن وُجد. */
const lists = (at?: number): Array<[string, Record<string, unknown>]> => {
  const when = at === undefined ? {} : { at };
  return [
    ['library.add', { seriesRef: 's1', seriesTitle: 'T', ...when }],
    ['favorite.set', { seriesRef: 's1', member: true, ...when }],
    ['readLater.set', { seriesRef: 's1', member: true, ...when }],
    ['top.set', { seriesRef: 's1', member: true, position: 0, ...when }],
    ['completed.set', { seriesRef: 's1', member: true, ...when }],
    ['rating.set', { seriesRef: 's1', score: 8, ...when }],
    ['chapter.mark', { chapterKey: 'c1', seriesRef: 's1', read: true, ...when }],
    ['chapter.markMany', { seriesRef: 's1', read: true, keys: ['c2', 'c3'], ...when }],
  ];
};
const ROWS = [['collections', "kind = 'favorite'"], ['collections', "kind = 'read_later'"], ['collections', "kind = 'top'"], ['completions'], ['ratings'], ['chapter_marks', "chapter_key = 'c1'"], ['chapter_marks', "chapter_key = 'c3'"]] as Array<[string, string?]>;

describe('استعادة نسخة', () => {
  it('ما حدث قبل شهر يعود بتاريخه، ولا يظهر للأصدقاء كأنه الآن', async () => {
    const { send, friendSees, at } = await server();
    const then = Date.now() - 30 * DAY;
    await send(lists(then));
    expect(ROWS.map(([table, where]) => at(table, where))).toEqual(ROWS.map(() => then));
    expect(await friendSees()).toEqual([]);
  });

  it('الفعل الجديد كما كان: وقته الآن، ويصل الأصدقاء', async () => {
    const { send, friendSees, at } = await server();
    const before = Date.now();
    await send(lists());
    for (const [table, where] of ROWS) expect(at(table, where)).toBeGreaterThanOrEqual(before);
    expect(await friendSees()).toEqual(['FAVORITED', 'LIBRARY_ADD', 'RATED_WORK']);
  });

  it('استعادة فوق صف أحدث لا تُرجع تاريخه', async () => {
    const { send, at } = await server();
    const before = Date.now();
    await send(lists());
    await send(lists(before - 30 * DAY));
    for (const [table, where] of ROWS) expect(at(table, where)).toBeGreaterThanOrEqual(before);
  });

  it('وقت من المستقبل يُقيَّد بوقت الخادم', async () => {
    const { send, at } = await server();
    await send(lists(Date.now() + 30 * DAY));
    for (const [table, where] of ROWS) expect(at(table, where)).toBeLessThanOrEqual(Date.now());
  });
});
