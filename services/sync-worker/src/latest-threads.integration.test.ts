import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

// آخر التحديثات المحلي، المرحلة 7: الخيطان الرفيعان
const SECRET = 'latest-threads-secret-at-least-32-characters';
const A = '1e4b51d9-4ca0-4da2-9b1f-2205e67134e1';
const B = '2edcf897-a6f0-4730-b757-402b14891ca2';
const ctx = { waitUntil: () => {} };
const testEnv = () => sqliteEnv({ VANTARA_SESSION_SECRET: SECRET, VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars', VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x' });
type Env = ReturnType<typeof testEnv>['env'];
async function call(env: Env, as: string, path: string, method = 'GET', body?: unknown, device?: string) {
  const token = await mintToken(as, SECRET);
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  if (device) headers['x-vantara-internal-device'] = device; // تضعه البوابة من الجلسة الموثقة
  const res = await worker.fetch(new Request(`https://sync.test${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }), env, ctx);
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}
const sig = (n: number, src = 'pkg.ar.src') => ({ eventId: `ext:w|c:${n}`, work: 'ext:w', section: 'manga', kind: 'chapter', season: null, number: n, title: 'عمل', sourceId: src, at: 1000 + n });

describe('نسخة الحساب', () => {
  it('لصاحبها وحده، وتُستعاد كما حُفظت', async () => {
    const { env } = testEnv();
    expect((await call(env, A, '/v1/latest/backup')).body).toEqual({ payload: null, updatedAt: null, next: null });
    const events = [{ id: 'ext:w|c:5', work: 'ext:w', number: 5, at: 5 }];
    expect((await call(env, A, '/v1/latest/backup/events', 'POST', { events })).status).toBe(200);
    expect((await call(env, A, '/v1/latest/backup')).body.payload.events).toEqual(events);
    expect((await call(env, B, '/v1/latest/backup')).body.payload).toBeNull();
  });
  it('جهازان للحساب نفسه: يُدمجان بالمعرّف ولا يمحو أحدهما الآخر، والرفع القديم يُدمج لا يستبدل', async () => {
    const { env } = testEnv();
    await call(env, A, '/v1/latest/backup/events', 'POST', { events: [{ id: 'a1', at: 1 }, { id: 'a2', at: 2 }] });
    await call(env, A, '/v1/latest/backup/events', 'POST', { events: [{ id: 'b1', at: 3 }] });
    // جهاز بإصدار سابق يرفع نسخته كاملة: كانت تستبدل ما سبق
    await call(env, A, '/v1/latest/backup', 'POST', { payload: { v: 1, events: [{ id: 'old1', at: 4 }] } });
    const ids = (await call(env, A, '/v1/latest/backup')).body.payload.events.map((e: { id: string }) => e.id).sort();
    expect(ids).toEqual(['a1', 'a2', 'b1', 'old1']);
  });
  it('delta reads late uploads and edits by server write order, including a short final page', async () => {
    const { env } = testEnv();
    await call(env, A, '/v1/latest/backup/events', 'POST', { events: [{ id: 'z-new', at: 1000 }] });
    const first = await call(env, A, '/v1/latest/backup?delta=1');
    expect(first.body.next).toBeNull();
    expect(first.body.checkpoint).toEqual(expect.any(String));
    await call(env, A, '/v1/latest/backup/events', 'POST', { events: [{ id: 'a-late', at: 1 }, { id: 'z-new', at: 1000, title: 'edited' }] });
    const second = await call(env, A, '/v1/latest/backup?delta=1&after=' + encodeURIComponent(first.body.checkpoint));
    expect(second.body.payload.events).toEqual([{ id: 'a-late', at: 1 }, { id: 'z-new', at: 1000, title: 'edited' }]);
    expect(second.body.next).toBeNull();
    expect(second.body.checkpoint).not.toBe(first.body.checkpoint);
    const third = await call(env, A, '/v1/latest/backup?delta=1&after=' + encodeURIComponent(second.body.checkpoint));
    expect(third.body.payload).toBeNull();
    expect(third.body.checkpoint).toBe(second.body.checkpoint);
    expect((await call(env, B, '/v1/latest/backup?delta=1')).body.payload).toBeNull();
  });
  it('الاستعادة من الأحدث، ونقطة المزامنة منها تكمل بلا إعادة تنزيل', async () => {
    const { env } = testEnv();
    for (let i = 0; i < 6; i += 1) await call(env, A, '/v1/latest/backup/events', 'POST', { events: Array.from({ length: 100 }, (_, n) => ({ id: `e${i * 100 + n}`, at: i * 100 + n })) });
    const first = await call(env, A, '/v1/latest/backup?order=new');
    expect(first.body.payload.events[0]).toEqual({ id: 'e599', at: 599 });
    const rest = await call(env, A, `/v1/latest/backup?order=new&before=${encodeURIComponent(first.body.next)}`);
    expect(rest.body.next).toBeNull();
    expect(first.body.payload.events.length + rest.body.payload.events.length).toBe(600);
    await call(env, A, '/v1/latest/backup/events', 'POST', { events: [{ id: 'late', at: 1 }] });
    const delta = await call(env, A, `/v1/latest/backup?delta=1&after=${encodeURIComponent(first.body.checkpoint)}`);
    expect(delta.body.payload.events).toEqual([{ id: 'late', at: 1 }]);
  });
  it('يرفض الكبير والروابط ولا يكتب شيئًا', async () => {
    const { env } = testEnv();
    expect((await call(env, A, '/v1/latest/backup', 'POST', { payload: { blob: 'x'.repeat(300 * 1024) } })).status).toBe(413);
    expect((await call(env, A, '/v1/latest/backup', 'POST', { payload: { u: 'https://site/secret' } })).status).toBe(400);
    expect((await call(env, A, '/v1/latest/backup')).body.payload).toBeNull();
  });
});

describe('إشارات الأصحاب', () => {
  it('ما كشفه جهاز يصل بقية أجهزة الحساب نفسه، ولا يرجع إلى كاشفه', async () => {
    // Stable وDebug على حساب واحد: كان Stable لا يرى ما كشفه Debug إلا عند التثبيت (الإشارات تُستبعد للحساب كله)
    const { env } = testEnv();
    expect((await call(env, A, '/v1/latest/signals', 'POST', { signals: [sig(21)] }, 'device-debug-0001')).body.accepted).toBe(1);
    const otherDevice = await call(env, A, '/v1/latest/signals', 'GET', undefined, 'device-stable-0002');
    expect(otherDevice.body.signals.map((s: { number: number }) => s.number)).toEqual([21]);
    const sameDevice = await call(env, A, '/v1/latest/signals', 'GET', undefined, 'device-debug-0001');
    expect(sameDevice.body.signals).toEqual([]);
    expect((await call(env, B, '/v1/latest/signals')).body.signals).toHaveLength(1);
  });

  it('تصل للآخرين لا لمرسلها، بلا هوية المرسل، وبمؤشر يمنع التكرار', async () => {
    const { env } = testEnv();
    expect((await call(env, A, '/v1/latest/signals', 'POST', { signals: [sig(11), sig(11), sig(12, 'other.src')] })).body.accepted).toBe(2);
    const mine = await call(env, A, '/v1/latest/signals');
    expect(mine.body.signals).toEqual([]);
    const theirs = await call(env, B, '/v1/latest/signals');
    expect(theirs.body.signals).toHaveLength(2);
    expect(JSON.stringify(theirs.body)).not.toContain(A);
    expect(theirs.body.signals[0]).toEqual({ eventId: 'ext:w|c:11', work: 'ext:w', section: 'manga', kind: 'chapter', season: null, number: 11, title: 'عمل', sourceId: 'pkg.ar.src', at: 1011 });
    const again = await call(env, B, `/v1/latest/signals?after=${theirs.body.next}`);
    expect(again.body.signals).toEqual([]);
  });
  it('المؤشر يعبر ما كشفه الجهاز نفسه: لا يُعاد فحصه مع كل سؤال، وما بعده من غيره يصل', async () => {
    const { env, db } = testEnv();
    const insert = db.prepare(`INSERT INTO latest_signals (sender_id, event_id, work, section, kind, season, number, title, source_id, at, created_at, sender_device) VALUES (?, ?, 'ext:w', 'manga', 'chapter', NULL, ?, 'عمل', 'pkg.ar', 1, 1, 'device-a-000001')`);
    for (let n = 1; n <= 450; n += 1) insert.run(A, `ext:w|c:${n}`, n);
    const own = await call(env, A, '/v1/latest/signals?after=0', 'GET', undefined, 'device-a-000001');
    expect(own.body).toEqual({ signals: [], next: 450 });
    insert.run(B, 'ext:w|c:451', 451);
    const next = await call(env, A, '/v1/latest/signals?after=450', 'GET', undefined, 'device-a-000001');
    expect(next.body.signals.map((s: { number: number }) => s.number)).toEqual([451]);
  });
  it('السجل المشترك: الأحدث أولًا، حدث واحد بكل مصادره، وفجوة تُكمل بمؤشرها، ولا يُحذف القديم', async () => {
    const { env, db } = testEnv();
    for (let i = 0; i < 6; i += 1) await call(env, i % 2 ? A : B, '/v1/latest/signals', 'POST', { v: 2, signals: Array.from({ length: 100 }, (_, n) => ({ ...sig(i * 100 + n), dated: n > 0 })) }, i % 2 ? 'device-a-000001' : 'device-b-000001');
    await call(env, A, '/v1/latest/signals', 'POST', { v: 2, signals: [sig(599), sig(599, 'pkg.ar.second')] }, 'device-a-000001'); // 599 معروف من المصدر الأول
    db.prepare('UPDATE latest_signals SET created_at = 1').run();
    const C = '3f1f1b52-6c39-4c64-8a5e-6c4a31f7b9aa';
    db.prepare("INSERT INTO accounts (user_id, username, created_at, rev) VALUES (?, 'third_member', 1, 1)").run(C);
    const head = await call(env, C, '/v1/latest/signals?v=2&after=0', 'GET', undefined, 'device-c-000001');
    expect(head.body).toMatchObject({ v: 2, more: true });
    expect(head.body.events[0]).toMatchObject({ id: 'ext:w|c:599', sources: ['pkg.ar.second', 'pkg.ar.src'], at: 1599 });
    const tail = await call(env, C, `/v1/latest/signals?v=2&after=0&before=${head.body.oldest}`, 'GET', undefined, 'device-c-000001');
    expect(tail.body.more).toBe(false);
    expect(new Set([...head.body.events, ...tail.body.events].map((e: { id: string }) => e.id)).size).toBe(600);
    expect(tail.body.events.find((e: { id: string }) => e.id === 'ext:w|c:0').dated).toBe(false);
    expect(JSON.stringify(head.body)).not.toContain(A);
    await call(env, A, '/v1/latest/signals', 'POST', { signals: [sig(700)] });
    expect((db.prepare('SELECT COUNT(*) AS n FROM latest_signals').get() as { n: number }).n).toBe(602);
  });
  it('يرفض الناقص والروابط', async () => {
    const { env } = testEnv();
    const r = await call(env, A, '/v1/latest/signals', 'POST', { signals: [{ ...sig(1), work: '' }, { ...sig(2), title: 'https://x.test/y' }, { ...sig(3), section: 'other' }] });
    expect(r.body.accepted).toBe(0);
  });
  it('بلا جلسة: لا شيء', async () => {
    const { env } = testEnv();
    const res = await worker.fetch(new Request('https://sync.test/v1/latest/signals'), env, ctx);
    expect(res.status).toBe(401);
  });
  it('#22 يتجاوز صف JSON تالف دون 500 ولا يحسب تحديث أحداث موجودة كحصة جديدة', async () => {
    const { env, db } = testEnv();
    await call(env, A, '/v1/latest/backup/events', 'POST', { events: [{ id: 'ok-1', at: 1000, title: 'Valid' }] });
    db.prepare('INSERT INTO latest_backup_events (user_id, event_id, payload, at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(A, 'corrupt-row', '{not-valid-json', 1001, 1001);
    const get = await call(env, A, '/v1/latest/backup');
    expect(get.status).toBe(200);
    expect(get.body.payload.events.map((e: { id: string }) => e.id)).toEqual(['ok-1']);
    const upd = await call(env, A, '/v1/latest/backup/events', 'POST', { events: [{ id: 'ok-1', at: 1005, title: 'Updated' }] });
    expect(upd.status).toBe(200);
    expect(upd.body.events).toBe(1);
  });
});
