import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'insights-secret-with-at-least-thirty-two-chars';
const A = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const B = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const ctx = { waitUntil: () => {} };
async function call(env: ReturnType<typeof sqliteEnv>['env'], user: string, path: string, body?: unknown) {
  const token = await mintToken(user, SECRET);
  return worker.fetch(new Request(`https://sync.test${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env, ctx);
}
let seq = 0;
async function op(env: ReturnType<typeof sqliteEnv>['env'], user: string, kind: string, payload: Record<string, unknown>, id = `insight-${++seq}`) {
  const body = { ops: [{ opId: id, kind, payload, at: Date.now() }] };
  const res = await call(env, user, '/v1/ops', body);
  expect(res.status).toBe(200);
  return body;
}

describe('per-work insights privacy and attribution', () => {
  it('keeps time private by default, credits the actual work once, and separates time from progress permission', async () => {
    const { env } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
    const id = `insight-${++seq}`;
    const first = await op(env, A, 'usage.work', { seriesRef: 'anime:123', section: 'anime', seriesTitle: 'Private Anime', activeMs: 60000 }, id);
    await call(env, A, '/v1/ops', first); // same op id, no double count
    await op(env, A, 'chapter.mark', { seriesRef: 'anime:123', chapterKey: 'anime:123#ep:1', read: true });
    const mine = await (await call(env, A, `/v1/insights/${A}`)).json() as any;
    expect(mine.totalMs).toBe(60000);
    expect(mine.content[0]).toMatchObject({ seriesRef: 'anime:123', activeMs: 60000, completed: 1 });
    // مقفل: لا أعمال ولا عناوين، لكن مجموع الوقت ظاهر
    const locked = await (await call(env, B, `/v1/insights/${A}`)).json() as any;
    expect(locked).toMatchObject({ locked: true, totalMs: 60000, content: [] });
    // ساعاته لكل قسم ظاهرة (قرار المالك)، بلا عنوان ولا مرجع عمل
    expect(locked.sections).toEqual({ manga: 0, anime: 60000, cinema: 0 });
    expect(JSON.stringify(locked)).not.toContain('Private Anime');
    expect(JSON.stringify(locked)).not.toContain('anime:123');
    expect((await call(env, B, `/v1/stats/${A}`)).status).toBe(403);
    const oldSync = await (await call(env, B, '/v1/sync?since=0')).text();
    expect(oldSync).not.toContain('Private Anime');

    await op(env, A, 'settings.patch', { fields: { shareInsights: true, shareInsightTime: true, shareInsightProgress: false } });
    const timeOnly = await (await call(env, B, `/v1/insights/${A}?work=anime%3A123`)).json() as any;
    expect(timeOnly.content[0]).toMatchObject({ activeMs: 60000, completed: 0 });
    expect((await call(env, B, `/v1/stats/${A}`)).status).toBe(403);
    await op(env, A, 'settings.patch', { fields: { shareInsightTime: false, shareInsightProgress: true } });
    const progressOnly = await (await call(env, B, `/v1/insights/${A}?work=anime%3A123`)).json() as any;
    expect(progressOnly.content[0]).toMatchObject({ activeMs: 0, completed: 1, title: null });
    await op(env, A, 'settings.patch', { fields: { shareInsights: false } });
    expect(await (await call(env, B, `/v1/insights/${A}?work=anime%3A123`)).json()).toMatchObject({ locked: true, content: [] });
    expect((await call(env, A, `/v1/insights/${A}`)).status).toBe(200);
  });

  it('adds short visits in milliseconds without rounding them away or replaying an operation twice', async () => {
    const { env } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
    const first = await op(env, A, 'usage.work', { seriesRef: 'manga:short', section: 'manga', activeMs: 2300 });
    await call(env, A, '/v1/ops', first);
    await op(env, A, 'usage.work', { seriesRef: 'manga:short', section: 'manga', activeMs: 3700 });
    const mine = await (await call(env, A, `/v1/insights/${A}`)).json() as any;
    expect(mine.content[0].activeMs).toBe(6000);
  });

  it('keeps old daily usage and weekly time private in every server response', async () => {
    const { env } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
    await op(env, A, 'usage.add', { activeMs: 120000 });
    const otherMirror = await (await call(env, B, '/v1/sync?since=0')).json() as any;
    expect(JSON.stringify(otherMirror.changes?.usage_daily ?? [])).not.toContain(A);
    const ownMirror = await (await call(env, A, '/v1/sync?since=0')).json() as any;
    expect(JSON.stringify(ownMirror.changes?.usage_daily ?? [])).toContain(A);
    const weekly = await (await call(env, B, '/v1/week')).json() as any;
    expect(weekly.content.people.find((p: any) => p.userId === A)?.activeMs).toBe(0);
    await op(env, A, 'settings.patch', { fields: { shareInsights: true, shareInsightTime: true } });
    const shared = await (await call(env, B, '/v1/week')).json() as any;
    expect(shared.content.people.find((p: any) => p.userId === A)?.activeMs).toBe(120000);
  });

  it('hides a work from everyone (owner included) for good, while its time stays in the total', async () => {
    const { env } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
    await op(env, A, 'usage.work', { seriesRef: 'manga:keep', section: 'manga', seriesTitle: 'Keep', activeMs: 30000 });
    await op(env, A, 'usage.work', { seriesRef: 'manga:gone', section: 'manga', seriesTitle: 'Gone', activeMs: 20000 });
    await op(env, A, 'settings.patch', { fields: { shareInsights: true, shareInsightTime: true } });
    expect((await call(env, A, '/v1/insights/hide', { seriesRef: 'manga:gone' })).status).toBe(200);
    for (const viewer of [A, B]) {
      const r = await (await call(env, viewer, `/v1/insights/${A}`)).json() as any;
      expect(r.content.map((c: any) => c.seriesRef)).toEqual(['manga:keep']);
      expect(r.totalMs).toBe(50000);
    }
  });

  // «تقدر تخلي اللي تبيه» (المالك، 31 ديسمبر 2026): بالاسم، وفي كل طريق يعطي أرقامه
  it('shows numbers only to the friends chosen by name, on every route, and closing it closes them all', async () => {
    const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
    const C = (db.prepare('SELECT user_id FROM accounts WHERE user_id NOT IN (?, ?) LIMIT 1').get(A, B) as any).user_id as string;
    await op(env, A, 'usage.work', { seriesRef: 'anime:123', section: 'anime', seriesTitle: 'Private Anime', activeMs: 61234 });
    await op(env, A, 'usage.add', { activeMs: 98765 });
    const sees = async (viewer: string) => {
      const insights = await (await call(env, viewer, `/v1/insights/${A}`)).json() as any;
      const week = await (await call(env, viewer, '/v1/week')).json() as any;
      return { ms: insights.totalMs, works: insights.content.length, stats: (await call(env, viewer, `/v1/stats/${A}`)).status, week: week.content.people.find((p: any) => p.userId === A)?.activeMs };
    };
    // المقفل: ساعاته في دائرة الخادم، ولا عمل ولا يوم
    const shut = { ms: 61234, works: 0, stats: 403, week: 0 }, open = { ms: 61234, works: 1, stats: 200, week: 98765 }, gone = { ...shut, ms: 0 };
    expect([await sees(B), await sees(C)]).toEqual([shut, shut]);
    await op(env, A, 'settings.patch', { fields: { shareInsights: false, insightAudience: 'some', insightViewers: [B] } });
    expect([await sees(B), await sees(C), await sees(A)]).toEqual([open, shut, open]);
    // القائمة نفسها لا تصل لغير صاحبها: لا يعرف أحد من اختير ومن تُرك
    expect(await (await call(env, C, '/v1/sync?since=0')).text()).not.toContain('insightViewers');
    await op(env, A, 'settings.patch', { fields: { insightViewers: [C, 7, null, ''] } });
    expect([await sees(B), await sees(C)]).toEqual([shut, open]);
    await op(env, A, 'settings.patch', { fields: { shareInsights: true, insightAudience: 'all' } });
    expect([await sees(B), await sees(C)]).toEqual([open, open]);
    // عميل قديم أغلقها بإعداده القديم وحده: تُغلق
    await op(env, A, 'settings.patch', { fields: { shareInsights: false } });
    expect([await sees(B), await sees(C)]).toEqual([shut, shut]);
    // حتى مجموعه: يقفله وحده، فلا يصل منه رقم، وصاحبه يرى كل شيء
    await op(env, A, 'settings.patch', { fields: { insightTotal: false } });
    expect([await sees(B), await sees(A)]).toEqual([gone, open]);
    expect(await (await call(env, B, `/v1/insights/${A}`)).json()).toMatchObject({ locked: true, hidden: true, sections: { manga: 0, anime: 0, cinema: 0 } });
    // والوضع الخاص يغلب كل اختيار
    await op(env, A, 'settings.patch', { fields: { insightTotal: true, insightAudience: 'some', insightViewers: [B], privateAll: true } });
    expect(await sees(B)).toEqual(gone);
  });
});
