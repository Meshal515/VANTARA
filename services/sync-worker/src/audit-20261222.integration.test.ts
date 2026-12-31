/**
 * تدقيق 22 ديسمبر 2026: ما ثبت من تقارير 6 ديسمبر على السيرفر، بقاعدة SQLite بكل الهجرات.
 * كل حالة تصف ما يجب أن يراه صاحب الحساب، وتفشل على الكود قبل إصلاحها.
 */
import { describe, expect, it, vi } from 'vitest';
import { mintIdentityToken } from '@vantara/domain';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import { checkPin, updatePin } from './accounts.ts';
import { completeSecurityEvents } from './security-events.ts';
import { pendingNotifications } from './notify-device.ts';
import { handleBackupEventsPost, handleSignalsPost } from './latest-threads.ts';
import { handleCinemaOverviews, type CinemaEnv } from './cinema.ts';
import { collectTimelines, teamxCards } from './collectors.ts';
import { setCollectorPolicy } from './collector-policy.ts';
import { PersistThrottle, TogetherRoom, type DOState } from './together.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const IDENTITY = 'identity-secret-for-tests-only-32-chars';
const USER = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const mine = { deviceId: 'old-device-000001', deviceCredential: 'old-credential-0000000000000001' };
const thief = { deviceId: 'new-device-000002', deviceCredential: 'new-credential-0000000000000002' };
const DAY = 86_400_000;

async function setup() {
  const t = sqliteEnv({ VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters', VANTARA_IDENTITY_SECRET: IDENTITY, VANTARA_DEVICE_PEPPER: PEPPER });
  const now = Date.now();
  for (const [device, at] of [[mine, now - 60 * DAY], [thief, now - 1000]] as const) {
    t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)')
      .run(device.deviceId, USER, await hashDeviceSecret(device.deviceCredential, PEPPER), at, at);
  }
  const call = async (path: string, body: unknown, device?: typeof mine) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (device) headers.authorization = `Bearer ${await mintIdentityToken({ userId: USER, deviceId: device.deviceId }, IDENTITY, Date.now())}`;
    const res = await worker.fetch(new Request(`https://sync.test${path}`, { method: 'POST', body: JSON.stringify(body), headers }), t.env, { waitUntil: () => {} });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  const events = async () => (await call('/v1/security/events', { userId: USER, ...mine })).body.events as Array<{ id: string; kind: string }>;
  const undo = (eventId: string) => call('/v1/security/undo', { userId: USER, ...mine, eventId });
  const enter = (extra: object = {}) => call('/v1/session', { userId: USER, ...mine, ...extra });
  return { ...t, call, events, undo, enter };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('«لست أنا» يعيد الحساب لصاحبه', () => {
  it('الدخيل وضع رمزًا ثم غيّره: إلغاء آخر تغيير يزيل رمزيه، لا يعيد رمزه الأول', async () => {
    const s = await setup();
    expect((await s.call('/v1/pin', { action: 'set', pin: '1111' }, thief)).status).toBe(200);
    await tick();
    expect((await s.call('/v1/pin', { action: 'set', pin: '2222', currentPin: '1111' }, thief)).status).toBe(200);
    const [latest] = await s.events();
    expect((await s.undo(latest!.id)).status).toBe(200);
    expect((await s.enter()).status).toBe(200);
  });

  it('إلغاء «جهاز جديد» يزيل الرمز الذي وضعه ذلك الجهاز أيضًا', async () => {
    const s = await setup();
    s.db.prepare("INSERT INTO security_events (id, user_id, kind, actor_device_id, actor_added_at, prior, pending_revocations, created_at, undo_until, status) VALUES ('added', ?, 'device_added', ?, ?, NULL, '[]', ?, ?, 'OPEN')")
      .run(USER, thief.deviceId, Date.now() - 1000, Date.now() - 1000, Date.now() + DAY);
    expect((await s.call('/v1/pin', { action: 'set', pin: '1111' }, thief)).status).toBe(200);
    expect((await s.undo('added')).status).toBe(200);
    expect((await s.enter()).status).toBe(200);
  });

  it('كلمة مرور وضعها صاحب الحساب بعد الدخيل تبقى بعد الإلغاء', async () => {
    const s = await setup();
    expect((await s.call('/v1/pin', { action: 'set', pin: '1111' }, thief)).status).toBe(200);
    const [event] = await s.events();
    await tick();
    expect((await s.call('/v1/account/password', { action: 'set', password: 'my-own-secret', pin: '1111' }, mine)).status).toBe(200);
    // تغيير كلمة المرور أخرج الجهاز الآخر، والإلغاء يبقى متاحًا
    expect((await s.undo(event!.id)).status).toBe(200);
    expect((s.db.prepare('SELECT COUNT(*) AS n FROM account_passwords WHERE user_id = ?').get(USER) as { n: number }).n).toBe(1);
    expect((s.db.prepare('SELECT COUNT(*) AS n FROM account_pins WHERE user_id = ?').get(USER) as { n: number }).n).toBe(0);
  });

  it('بصمات كلمة المرور والرمز القديمة لا تبقى بعد انتهاء المهلة أو الإلغاء', async () => {
    const s = await setup();
    await s.call('/v1/pin', { action: 'set', pin: '1111' }, thief);
    await completeSecurityEvents(s.env, Date.now() + 4 * DAY);
    expect(s.db.prepare('SELECT status, prior FROM security_events').get()).toEqual({ status: 'DONE', prior: null });
  });
});

// بلاغ المالك (30 ديسمبر 2026): «انفتح حسابك من جهاز جديد» يرجع كل دخول وقد أكّد ثلاث مرات
describe('«هذا أنا» يُجاب عنه مرة للحساب كله', () => {
  const added = (s: Awaited<ReturnType<typeof setup>>, id = 'added', pending = '[]') => s.db.prepare(
    "INSERT INTO security_events (id, user_id, kind, actor_device_id, actor_added_at, prior, pending_revocations, created_at, undo_until, status) VALUES (?, ?, 'device_added', ?, ?, NULL, ?, ?, ?, 'OPEN')",
  ).run(id, USER, thief.deviceId, Date.now() - 1000, pending, Date.now() - 1000, Date.now() + DAY);
  const confirm = (s: Awaited<ReturnType<typeof setup>>, eventId: string, device = mine) => s.call('/v1/security/confirm', { userId: USER, ...device, eventId });

  it('بعد التأكيد من جهاز لا يُسأل أي جهاز آخر، ولا يُلغى بعدها', async () => {
    const s = await setup();
    added(s);
    expect((await s.events()).map((e) => e.id)).toEqual(['added']);
    expect((await confirm(s, 'added')).status).toBe(200);
    expect(await s.events()).toEqual([]);
    expect((await s.undo('added')).status).toBe(409);
  });

  it('الجهاز الجديد لا يؤكد نفسه، ولا جهاز بلا برهان، ولا تأكيد يستعجل إخراج جهاز مؤجل', async () => {
    const s = await setup();
    added(s); added(s, 'kicks', JSON.stringify([mine.deviceId]));
    expect((await confirm(s, 'added', thief)).status).toBe(409);
    expect((await confirm(s, 'added', { ...mine, deviceCredential: 'wrong-credential-000000000000009' })).status).toBe(401);
    expect((await confirm(s, 'kicks')).status).toBe(409);
    expect((await s.events()).map((e) => e.id).sort()).toEqual(['added', 'kicks']);
  });
});

/** يشغّل `during` مرة قبل أول عبارة تطابق `match`: طلب آخر وصل بين القراءة والكتابة. */
function interleave(env: any, match: RegExp, during: () => Promise<unknown>) {
  let armed = true;
  const fire = async () => { if (armed) { armed = false; await during(); } };
  const wrap = (st: any): any => new Proxy(st, { get: (o, k) => {
    if (k === 'bind') return (...v: unknown[]) => { o.bind(...v); return wrap(o); };
    if ((k === 'run' || k === 'first') && match.test(o.sql)) return async () => { await fire(); return o[k](); };
    return o[k];
  } });
  return { ...env, DB: { ...env.DB,
    prepare: (sql: string) => wrap(env.DB.prepare(sql)),
    batch: async (list: any[]) => { if (list.some((s) => match.test(s.sql))) await fire(); return env.DB.batch(list); },
  } };
}

describe('الرمز لا يتغير تحت طلب متزامن', () => {
  it('طلبان يغيّران الرمز من القديم نفسه: الثاني لا يكتب فوق الأول', async () => {
    const s = await setup();
    const now = Date.now();
    await updatePin(s.env, now, USER, mine.deviceId, { action: 'set', pin: '1111' });
    const racing = interleave(s.env, /INSERT INTO account_pins/, () => updatePin(s.env, now, USER, mine.deviceId, { action: 'set', pin: '2222', currentPin: '1111' }));
    const late = await updatePin(racing, now, USER, mine.deviceId, { action: 'set', pin: '3333', currentPin: '1111' });
    expect(late.ok).toBe(false);
    expect(await checkPin(s.env, USER, '2222', now)).toEqual({ ok: true });
  });

  it('مفتاح الاستعادة لا يُحرق إذا فشلت إزالة الرمز', async () => {
    const s = await setup();
    s.db.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = 'bedcf897-a6f0-4730-b757-402b14891ca5'").run();
    await updatePin(s.env, Date.now(), USER, mine.deviceId, { action: 'set', pin: '1111' });
    const { consumeResetKey, adminRoute } = await import('./admin.ts');
    const res = await adminRoute('/v1/admin/pin-key', new Request('https://x/', { method: 'POST', body: JSON.stringify({ userId: USER }) }), s.env, Date.now(), 'bedcf897-a6f0-4730-b757-402b14891ca5');
    const { key } = (await res!.json()) as { key: string };
    const broken = { ...s.env, DB: { ...s.env.DB, batch: async () => { throw new Error('D1 down'); } } } as typeof s.env;
    await expect(consumeResetKey(broken, USER, key, Date.now())).rejects.toThrow();
    expect(await consumeResetKey(s.env, USER, key, Date.now())).toBe(true);
    expect(await checkPin(s.env, USER, 'none', Date.now())).toEqual({ ok: true });
  });
});

describe('إشعارات الجوال', () => {
  it('عشرون إشعارًا من نوع مطفأ لا تحجب إشعارًا مسموحًا أقدم منها', async () => {
    const s = await setup();
    const now = Date.now();
    s.db.prepare('INSERT INTO settings (user_id, data, field_revs, rev) VALUES (?, ?, \'{}\', 1) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data').run(USER, JSON.stringify({ notifications: { kinds: { noisy: false } } }));
    const add = s.db.prepare('INSERT INTO notifications (id, user_id, kind, created_at, rev) VALUES (?, ?, ?, ?, 1)');
    add.run('wanted', USER, 'chapter', now - 5000);
    for (let i = 0; i < 20; i++) add.run(`n${i}`, USER, 'noisy', now - i);
    const { items } = (await (await pendingNotifications(s.env, USER, now)).json()) as { items: Array<{ id: string }> };
    expect(items.map((i) => i.id)).toEqual(['wanted']);
  });

  it('إعدادات محفوظة بقيمة null لا تُسقط الإشعارات', async () => {
    const s = await setup();
    s.db.prepare("INSERT INTO settings (user_id, data, field_revs, rev) VALUES (?, 'null', '{}', 1) ON CONFLICT(user_id) DO UPDATE SET data = 'null'").run(USER);
    expect((await pendingNotifications(s.env, USER, Date.now())).status).toBe(200);
  });
});

describe('مدخلات تالفة لا تُسقط الطلب ولا تضيع بصمت', () => {
  const post = (body: unknown) => new Request('https://x/', { method: 'POST', body: JSON.stringify(body) });
  it('إشارة null بين إشارات سليمة', async () => {
    const s = await setup();
    const ok = { eventId: 'e1', work: 'w', section: 'manga', kind: 'chapter', number: 1, title: 'عمل', sourceId: 'src', at: 1 };
    expect(await (await handleSignalsPost(post({ signals: [null, ok] }), s.env, USER, Date.now())).json()).toEqual({ accepted: 1 });
  });
  it('حدث بمعرّف أطول من الحد أو وقت سالب يُرفض برقمه', async () => {
    const s = await setup();
    const long = 'x'.repeat(300);
    const res = await handleBackupEventsPost(post({ events: [{ id: `${long}A`, at: 1 }, { id: `${long}B`, at: 2 }, { id: 'neg', at: -5 }, { id: 'ok', at: 3 }] }), s.env, USER, Date.now());
    expect(await res.json()).toMatchObject({ events: 1, rejected: [0, 1, 2] });
  });
  it('عنصر null في قصص السينما', async () => {
    const s = await setup();
    expect((await handleCinemaOverviews(post({ items: [null] }), s.env as CinemaEnv, USER, Date.now())).status).toBe(200);
    expect((await handleCinemaOverviews(post(null), s.env as CinemaEnv, USER, Date.now())).status).toBe(200);
  });
  it('رابط مشوّه في بطاقة واحدة لا يُسقط صفحة Team-X كلها', () => {
    const card = (href: string, src = '/a.jpg') => `<div class="box"><a href="${href}"><img src="${src}"></a><h3>عمل</h3></div>`;
    expect(teamxCards(`class="last-chapter"${card('https://[bad/series/x')}${card('/series/good', 'https://[bad')}${card('/series/fine')}`).map((c) => c.url))
      .toEqual(['https://olympustaff.com/series/good', 'https://olympustaff.com/series/fine']);
  });
});

describe('الجامعات لا تكذب عن حالها', () => {
  const NOW = Date.UTC(2026, 9, 1, 22);
  const H = 3_600_000;
  const quiet = async (run: () => Promise<unknown>) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { await run(); } finally { log.mockRestore(); }
  };
  const hybrid = async () => { const s = await setup(); await setCollectorPolicy(s.env, 'hybrid', 0); return s; };
  const state = (s: Awaited<ReturnType<typeof setup>>, source: string) =>
    s.db.prepare('SELECT lease_until, last_success_at, last_error, cursor FROM collector_state WHERE source = ?').get(source) as { lease_until: number; last_success_at: number; last_error: string | null; cursor: number };
  it('دورة انتهى حجزها لا تكتب فوق دورة استلمت بعدها', async () => {
    const s = await hybrid();
    const later = NOW + 95_000 + 90_000;
    await quiet(() => collectTimelines(s.env, {
      now: NOW,
      fetchImpl: (async (input: RequestInfo | URL) => {
        // أثناء عمل الدورة الأولى: انتهى حجزها واستلمت الثانية
        if (String(input).includes('anilist')) s.db.prepare("UPDATE collector_state SET lease_until = ?, cursor = 77 WHERE lease_until = ?").run(later, NOW + 90_000);
        return Response.json({ data: { Page: { airingSchedules: [] } } });
      }) as typeof fetch,
    }));
    const held = s.db.prepare('SELECT source FROM collector_state WHERE lease_until = ? AND cursor = 77').all(later);
    expect(held.length).toBeGreaterThan(0);
    expect(state(s, (held[0] as { source: string }).source).last_success_at).toBe(0);
  });

  it('عطل تخزيننا بعد رد AniList سليم لا يستدعي المصدر البديل', async () => {
    const s = await hybrid();
    s.db.exec("CREATE TRIGGER broken BEFORE INSERT ON update_events WHEN NEW.section = 'anime' BEGIN SELECT RAISE(ABORT, 'storage down'); END");
    const asked: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      if (url.includes('anilist')) return Response.json({ data: { Page: { airingSchedules: [{ episode: 1, airingAt: (NOW - H) / 1000, media: { id: 21, title: { english: 'One Piece' } } }] } } });
      return new Response('down', { status: 503 });
    }) as typeof fetch;
    await quiet(() => collectTimelines(s.env, { now: NOW, fetchImpl }));
    const failed = s.db.prepare("SELECT last_error FROM collector_state WHERE last_error LIKE '%storage down%'").all();
    expect(asked.some((u) => u.includes('anilist'))).toBe(true);
    expect(failed).toHaveLength(1);
  });
});

describe('عضو جديد', () => {
  it('عطل أثناء إنشاء الحساب لا يترك حسابًا بلا جهاز ولا يأكل حصته', async () => {
    const s = await setup();
    const who = { deviceId: 'joiner-device-0001', deviceCredential: 'joiner-credential-000000000001' };
    const OWNER = '07588797-a471-44d1-99ce-7fb4f188c196';
    s.db.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = ?").run(OWNER);
    s.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at) VALUES (?, ?, ?, 0, 0)').run('owner-device-0001', OWNER, await hashDeviceSecret('owner-credential-0000000000001', PEPPER));
    const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
      worker.fetch(new Request(`https://sync.test${path}`, { method, body: body === undefined ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }), s.env, { waitUntil: () => {} });
    const owner = { authorization: `Bearer ${await mintIdentityToken({ userId: OWNER, deviceId: 'owner-device-0001' }, IDENTITY, Date.now())}` };
    const req = (await (await send('POST', '/v1/membership/request', { ...who, displayName: 'Sara', bio: 'b', message: 'm' })).json()) as { requestId: string; requestSecret: string };
    expect((await send('POST', '/v1/membership/decide', { requestId: req.requestId, decision: 'approve' }, owner)).status).toBe(200);
    const st = (await (await send('GET', `/v1/membership/status?requestId=${req.requestId}`, undefined, { 'x-vantara-request-secret': req.requestSecret })).json()) as { memberToken: string };
    const create = () => send('POST', '/v1/membership/account', { deviceCredential: who.deviceCredential, displayName: 'Sara' }, { 'x-vantara-server-member': `${who.deviceId}:${st.memberToken}` });
    const accounts = () => (s.db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }).n;
    const before = accounts();
    s.db.exec("CREATE TRIGGER broken BEFORE INSERT ON trusted_devices BEGIN SELECT RAISE(ABORT, 'storage down'); END");
    expect((await create().catch(() => new Response(null, { status: 500 }))).status).toBeGreaterThanOrEqual(500);
    expect(accounts()).toBe(before);
    s.db.exec('DROP TRIGGER broken');
    expect((await create()).status).toBe(200);
    expect(accounts()).toBe(before + 1);
  });
});

describe('غرفة المشاهدة معًا', () => {
  type Socket = { attachment: unknown; closed: number[]; send(): void; close(code: number): void; serializeAttachment(v: unknown): void; deserializeAttachment(): unknown };
  const socket = (joinedAt: number): Socket => {
    const ws: Socket = {
      attachment: { conn: 'c1', userId: 'u1', deviceId: 'd1', name: 'أ', avatarKey: null, joinedAt }, closed: [],
      send() {}, close(code) { ws.closed.push(code); }, serializeAttachment(v) { ws.attachment = v; }, deserializeAttachment: () => ws.attachment,
    };
    return ws;
  };
  async function openRoom(joinedAgo: number, db: unknown) {
    const data = new Map<string, unknown>();
    const disk = { fail: false, writes: 0 };
    const ws = socket(Date.now() - joinedAgo);
    const live: Socket[] = [];
    const state = {
      storage: {
        async get(key: string) { return data.get(key); },
        async put(key: string, value: unknown) { if (disk.fail) throw new Error('disk'); disk.writes++; data.set(key, structuredClone(value)); },
        async deleteAll() { data.clear(); }, async setAlarm() {}, async deleteAlarm() {},
      },
      acceptWebSocket() {}, getWebSockets: () => live, async blockConcurrencyWhile<T>(fn: () => Promise<T>) { return fn(); },
    } as unknown as DOState;
    const first = new TogetherRoom(state, { DB: db });
    await first.fetch(new Request('https://room/init', { method: 'POST', body: JSON.stringify({ code: 'ABCDEF', hostUserId: 'u1', input: { media: { key: 'anime:x:e1', kind: 'anime', label: 'x' } }, allowed: '*' }) }));
    live.push(ws); // نسخة تستيقظ وفيها الاتصال المفتوح
    const room = new TogetherRoom(state, { DB: db });
    await tick();
    const say = (m: unknown) => room.webSocketMessage(ws as never, JSON.stringify(m));
    return { ws, disk, say };
  }
  const down = { prepare: () => ({ bind: () => ({ first: async () => { throw new Error('D1 down'); } }) }) };
  const play = { t: 'cmd', op: 'play', pos: 1000 };

  it('القاعدة لا تجيب: يبقى الاتصال دقائق، ثم يُغلق ليعيد المحاولة ولا يبقى مفتوحًا بلا نهاية', async () => {
    const recent = await openRoom(10 * 60_000, down);
    await recent.say(play);
    expect(recent.ws.closed).toEqual([]);
    const old = await openRoom(31 * 60_000, down);
    await old.say(play);
    expect(old.ws.closed).toEqual([1013]);
  });

  it('كتابة فشلت لا تُنسى: الرسالة التالية تحفظها', async () => {
    const r = await openRoom(0, null);
    r.disk.fail = true;
    await r.say(play).catch(() => {});
    r.disk.fail = false;
    const before = r.disk.writes;
    await r.say({ t: 'لا شيء' });
    expect(r.disk.writes).toBeGreaterThan(before);
  });

  it('كتابة مؤجلة تفشل لا تُسقط الخادم برفض غير ملتقط', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      let n = 0;
      const t = new PersistThrottle(async () => { if (++n > 1) throw new Error('disk'); }, () => Date.now(), 10);
      await t.request(true);
      await t.request(true);
      await new Promise((r) => setTimeout(r, 40));
      expect(n).toBe(2);
      expect(unhandled).not.toHaveBeenCalled();
    } finally { process.off('unhandledRejection', unhandled); log.mockRestore(); }
  });
});
