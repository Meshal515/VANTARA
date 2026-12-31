import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'routes-uncovered-secret-at-least-32-characters';
const ME = '00000000-0000-4000-8000-000000000001', FRIEND = '00000000-0000-4000-8000-000000000002';

describe('مسارات يقرؤها العميل ولم يكن لها اختبار', () => {
  async function server() {
    const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
    for (const [id, name] of [[ME, 'me'], [FRIEND, 'friend']]) db.prepare('INSERT INTO accounts (user_id, username, created_at, rev) VALUES (?, ?, 1, 1)').run(id!, name!);
    const call = async (as: string, path: string, body?: unknown) => {
      const res = await worker.fetch(new Request(`https://sync.test${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${await mintToken(as, SECRET)}` }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { waitUntil: () => {} });
      expect([path, res.status]).toEqual([path, 200]);
      return (await res.json()) as Record<string, unknown>;
    };
    let n = 0;
    const op = (as: string, kind: string, payload: unknown) => call(as, '/v1/ops', { ops: [{ opId: `op-${++n}`, kind, payload }] });
    return { call, op };
  }

  it('تقييم الخادم لعمل: متوسط من خمسة على كل أسمائه، وصفر بلا تقييم، والتقييم الملغى لا يُحسب', async () => {
    const { call, op } = await server();
    expect(await call(ME, '/v1/ratings/avg?refs=ext:a')).toEqual({ score: 0, count: 0 });
    await op(ME, 'rating.set', { seriesRef: 'ext:a', score: 9 });
    await op(FRIEND, 'rating.set', { seriesRef: 'ext:b', score: 6 });
    expect(await call(ME, '/v1/ratings/avg?refs=ext:a,ext:b')).toEqual({ score: 3.8, count: 2 });
    await op(FRIEND, 'rating.set', { seriesRef: 'ext:b', score: 0 });
    expect(await call(ME, '/v1/ratings/avg?refs=ext:a,ext:b')).toEqual({ score: 4.5, count: 1 });
  });

  it('صندوق التقدم الصادر لصاحبه وحده، ويفرغ بعد إقراره', async () => {
    const { call, op } = await server();
    await op(ME, 'progress.set', { chapterKey: 'c1', seriesRef: 's1', page: 7, ratio: 0.5 });
    expect((await call(ME, '/v1/progress/pending'))['content']).toMatchObject([{ chapterKey: 'c1', page: 7 }]);
    expect((await call(FRIEND, '/v1/progress/pending'))['content']).toEqual([]);
    await op(ME, 'progress.confirm', { chapterKey: 'c1', page: 7 });
    expect((await call(ME, '/v1/progress/pending'))['content']).toEqual([]);
  });

  // قرار المالك 30 ديسمبر 2026 («كل عضو بمفتاحه») نسخ «عامة للكل»: العضو على خادم بلا مفتاح يعرف أنها ليست مفتوحة له، بلا خطأ
  it('حصة الترجمة على خادم بلا مفتاح: للعضو مغلقة وغير مهيّأة، بلا خطأ', async () => {
    const { call } = await server();
    expect(await call(ME, '/v1/translate/usage')).toMatchObject({ allowed: false, configured: false });
  });
});
