/**
 * «آخر التحديثات» بين أعضاء خادم واحد، كما يعيشها الناس: حسابات وأجهزة منفصلة، العميل الحقيقي (createSync والمحرك
 * والمخزن والخط الزمني) على الخادم الحقيقي. عضو يكشف، وعضو آخر يفتح ومحركه بلا مصادر: كل ما يراه وصله من الخادم.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { device, offline, realServer, settle } from '../test-support/real-sync.js';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const TEAMX = 'eu.kanade.tachiyomi.extension.ar.teamx';
const SWAT = 'eu.kanade.tachiyomi.extension.ar.mangaswat';
const ASURA = 'eu.kanade.tachiyomi.extension.en.asurascans#6247824327199706550';
const INSTALLED = [{ id: ASURA, lang: 'en', warning: 'SAFE', user: true }];
const SECTIONS = ['manga', 'anime', 'cinema'];

let androidId = 0;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 20, 12) }); });
afterEach(() => { vi.useRealTimers(); vi.doUnmock('../lib/config.js'); });
const pass = (ms) => vi.setSystemTime(Date.now() + ms);

/** عضو على جهازه. `open()` يفتح التطبيق بحسابه وآخر تحديثاته كما يفعل shell.js. */
async function member(server, name) {
  const userId = await server.account(name);
  const dev = await device(server, `android:${String(++androidId).padStart(16, '0')}`, [userId]);
  return {
    userId, dev,
    async open(options = {}) {
      const app = await dev.launch();
      if (app.sync.user?.userId !== userId) await app.sync.signIn(userId);
      const latest = await app.latest({ firstDelayMs: 1e9, ...options });
      return { ...app, ...latest, close() { latest.stop(); app.kill(); } };
    },
  };
}

function release(section, n, at, { sources, dated = true, title } = {}) {
  const work = { manga: `ext:work ${n}`, anime: `anime:${n}`, cinema: `cinema:tt${n}` }[section];
  const unit = section === 'manga' ? { kind: 'chapter', season: null, number: 7, id: `${work}|c:7` }
    : section === 'anime' ? { kind: 'episode', season: null, number: 7, id: `${work}|e:7` }
      : { kind: 'episode', season: 2, number: 7, id: `${work}|s2e:7` };
  return { ...unit, work, section, title: title ?? `work ${n}`, cover: null, at, publishedAt: dated ? at : null, firstSeenAt: at, observedAdvance: true, sources: (sources ?? [section === 'manga' ? TEAMX : `addon|${section}`]).map((s) => ({ s })) };
}
/** ما يفعله المحرك حين يكشف: يحفظ، ثم يبلّغ، ثم يُرفع. */
async function discover(app, events, { upload = true } = {}) {
  await app.store.putEvents(events, { origin: 'local' });
  await app.threads.recordLocalEvents(app.store, events);
  return upload ? app.threads.pushThreads(app.store, app.send) : null;
}
const all = (app, section) => app.groups(section, 5000);
const until = async (check, ms = 4000) => {
  const start = performance.now();
  for (;;) {
    const value = await check();
    if (value) return performance.now() - start;
    if (performance.now() - start > ms) return Infinity;
    await settle(10);
  }
};

describe('السجل المشترك', () => {
  it('1: عضو يكشف 100 تحديث في كل قسم، وعضو آخر يفتح لاحقًا ومحركه بلا مصادر: يراها كلها بأوقاتها', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open();
    const now = Date.now();
    for (const section of SECTIONS) await discover(finder, Array.from({ length: 100 }, (_, i) => release(section, i + 1, now - i * 60_000)));
    finder.close();
    pass(HOUR);
    const reader = await (await member(server, 'reader')).open();
    for (const section of SECTIONS) {
      expect(await until(async () => (await all(reader, section)).length === 100)).toBeLessThan(2000);
      const shown = await all(reader, section);
      expect(shown[0]).toMatchObject({ at: now, title: 'work 1' });
      expect(shown.at(-1).at).toBe(now - 99 * 60_000);
    }
    reader.close();
  });

  it('2: بعد غياب 5 أيام أول ما يراه هو أحدث ما نزل، خلال ثانيتين، والمتراكم كله يلحق بلا نقص وبلا انتظار محركه', async () => {
    const server = await realServer();
    const people = { finder: await member(server, 'finder'), second: await member(server, 'second'), reader: await member(server, 'reader') };
    const before = await people.reader.open();
    await before.runner.pullNow();
    before.close();
    const start = Date.now();
    const perSection = { manga: 1200, anime: 250, cinema: 100 };
    const released = SECTIONS.flatMap((section) => Array.from({ length: perSection[section] }, (_, i) => release(section, i + 1, start + Math.round(((i + 1) * (5 * DAY - 5 * 60_000)) / perSection[section]))))
      .sort((a, b) => a.at - b.at);
    pass(5 * DAY);
    const finder = await people.finder.open({ start: false });
    const second = await people.second.open({ start: false });
    for (let i = 0; i < released.length; i += 100) for (const [k, app] of [finder, second].entries()) await discover(app, released.slice(i, i + 100).filter((_, j) => j % 3 !== k));
    server.latencyMs = 150;
    const providers = vi.fn(async () => []);
    const reader = await people.reader.open({ providers });
    const newest = released.findLast((e) => e.section === 'manga');
    expect(await until(async () => (await reader.groups('manga'))?.[0]?.id === newest.id)).toBeLessThan(2000);
    expect(Date.now() - (await reader.groups('manga'))[0].at).toBe(5 * 60_000); // «قبل 5 دقائق» لا «قبل 5 أيام»
    expect(await until(async () => (await reader.store.stats()).events === released.length)).toBeLessThan(5000);
    for (const section of SECTIONS) expect((await reader.groups(section))[0].at).toBe(released.findLast((e) => e.section === section).at);
    expect(providers).not.toHaveBeenCalled();
    reader.close(); finder.close(); second.close();
  });

  it('2ب: الشاشة تُبلَّغ مع أول صفحة لا بعد آخرها، وإغلاق التطبيق في منتصف السحب يكمله التشغيل التالي', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    const list = Array.from({ length: 1700 }, (_, i) => release('manga', i + 1, Date.now() - (1700 - i) * 60_000));
    await discover(finder, list);
    const who = await member(server, 'reader');
    let asked = 0;
    server.fault = (path, init, next) => (path === '/v1/latest/signals' && ++asked > 2 ? offline() : next());
    const first = await who.open();
    const heard = [];
    first.runner.onEvents((events) => heard.push(events.length));
    await first.runner.pullNow();
    expect(heard.length).toBeGreaterThan(0);
    expect((await first.groups('manga'))[0].id).toBe(list.at(-1).id);
    expect((await first.store.stats()).events).toBeLessThan(1700);
    first.close();
    server.fault = null;
    const again = await who.open();
    await again.runner.pullNow();
    expect((await again.store.stats()).events).toBe(1700);
    again.close(); finder.close();
  });

  it('3: عضو جديد يصله السجل المشترك كله، القديم منه أيضًا', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    await discover(finder, SECTIONS.map((s) => release(s, 1, Date.now() - HOUR)));
    pass(60 * DAY);
    await discover(finder, SECTIONS.map((s) => release(s, 2, Date.now() - HOUR)));
    const guest = await (await member(server, 'guest')).open();
    await guest.runner.pullNow();
    for (const s of SECTIONS) expect((await all(guest, s)).map((g) => g.title)).toEqual(['work 2', 'work 1']);
    guest.close(); finder.close();
  });

  it('5: انقطاع في كل نقطة من الرفع ثم عودة: لا ينقص حدث ولا يتكرر', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    const list = Array.from({ length: 250 }, (_, i) => release('manga', i + 1, Date.now() - i * 60_000));
    let n = 0;
    // كل طلب ثالث يصل الخادم ويضيع رده، وكل طلب ثانٍ لا يصل
    server.fault = async (path, init, next) => { if (!path.startsWith('/v1/latest') || init.method !== 'POST') return next(); n += 1; if (n % 3 === 0) { await next(); return offline(); } return n % 2 === 0 ? offline() : next(); };
    await discover(finder, list).catch(() => {});
    for (let i = 0; i < 12; i += 1) await finder.threads.pushThreads(finder.store, finder.send).catch(() => {});
    server.fault = null;
    await finder.threads.pushThreads(finder.store, finder.send);
    expect(server.one('SELECT COUNT(*) AS n, COUNT(DISTINCT event_id) AS d FROM latest_signals')).toMatchObject({ n: 250, d: 250 });
    expect(server.one('SELECT COUNT(*) AS n FROM latest_backup_events').n).toBe(250);
    const reader = await (await member(server, 'reader')).open();
    await reader.runner.pullNow();
    expect((await reader.store.stats()).events).toBe(250);
    reader.close(); finder.close();
  });

  it('5ب: كشفان في اللحظة نفسها على الجهاز لا يمحو أحدهما ما ينتظر من الآخر', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    await Promise.all(Array.from({ length: 20 }, (_, i) => discover(finder, [release('manga', i + 1, Date.now() - i)], { upload: false })));
    await finder.threads.pushThreads(finder.store, finder.send);
    expect(server.one('SELECT COUNT(*) AS n FROM latest_signals').n).toBe(20);
    expect(server.one('SELECT COUNT(*) AS n FROM latest_backup_events').n).toBe(20);
    finder.close();
  });

  it('6: أربعة أعضاء يكشفون الشيء نفسه معًا ومن مصدرين: بطاقة واحدة بمصدريها، وصف واحد لكل مصدر في الخادم', async () => {
    const server = await realServer();
    const apps = [];
    for (const name of ['finder', 'second', 'third', 'fourth']) apps.push(await (await member(server, name)).open({ start: false }));
    const at = Date.now() - HOUR;
    await Promise.all(apps.map((app, i) => discover(app, SECTIONS.flatMap((s) => [1, 2, 3].map((n) => release(s, n, at + i * 1000, { sources: s === 'manga' ? [i % 2 ? SWAT : TEAMX] : undefined }))))));
    expect(server.one("SELECT COUNT(*) AS n FROM latest_signals WHERE section = 'manga'").n).toBe(6);
    expect(server.one("SELECT COUNT(*) AS n FROM latest_signals WHERE section != 'manga'").n).toBe(6);
    const reader = await (await member(server, 'reader')).open();
    await reader.runner.pullNow();
    const shown = await all(reader, 'manga');
    expect(shown).toHaveLength(3);
    for (const g of shown) { expect(g.events).toHaveLength(1); expect(g.sources.map((x) => x.s).sort()).toEqual([SWAT, TEAMX]); expect(g.at).toBe(at); }
    expect(await all(reader, 'anime')).toHaveLength(3);
    reader.close(); for (const app of apps) app.close();
  });

  it('8: القديم يبقى قديمًا: وقته الأصلي، وما لم يعرف مصدره تاريخه يُقال إنه «رُصد»، لا أنه نزل', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    const old = Date.now() - 9 * DAY;
    await discover(finder, [release('manga', 1, old), release('manga', 2, old + HOUR, { dated: false })]);
    const reader = await (await member(server, 'reader')).open();
    await reader.runner.pullNow();
    const [undated, dated] = await all(reader, 'manga');
    expect([dated.at, dated.publishedAt]).toEqual([old, old]);
    expect([undated.at, undated.publishedAt]).toEqual([old + HOUR, null]);
    reader.close(); finder.close();
  });

  it('9: غياب أطول من أي مدة، والأعضاء مستمرون: لا يُمحى من السجل شيء قبل أن يراه', async () => {
    const server = await realServer();
    const who = await member(server, 'reader');
    const first = await who.open();
    await first.runner.pullNow();
    first.close();
    const finder = await (await member(server, 'finder')).open({ start: false });
    for (let day = 0; day < 75; day += 5) {
      await discover(finder, [release('manga', day + 1, Date.now()), release('cinema', day + 1, Date.now())]);
      pass(5 * DAY);
    }
    const back = await who.open();
    await back.runner.pullNow();
    expect(await all(back, 'manga')).toHaveLength(15);
    expect(await all(back, 'cinema')).toHaveLength(15);
    back.close(); finder.close();
  });

  it('9ب: خادم استُعيد من نسخة أقدم (أرقامه رجعت): الجهاز يكمل ولا ينتظر أن تلحق الأرقام', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    await discover(finder, Array.from({ length: 20 }, (_, i) => release('manga', i + 1, Date.now() - i)));
    const reader = await (await member(server, 'reader')).open();
    await reader.runner.pullNow();
    server.db.exec("DELETE FROM latest_signals; UPDATE sqlite_sequence SET seq = 0 WHERE name = 'latest_signals'");
    await discover(finder, [release('manga', 500, Date.now())]);
    await reader.runner.pullNow();
    expect((await reader.groups('manga'))[0].title).toBe('work 500');
    reader.close(); finder.close();
  });

  it('مصدر لم يثبته العضو: الحدث يُحفظ ولا يُعرض، ويظهر بوقته لحظة تثبيت المصدر', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false, sources: INSTALLED });
    const at = Date.now() - HOUR;
    await discover(finder, [release('manga', 1, at, { sources: [ASURA] }), release('manga', 2, at - HOUR)]);
    const who = await member(server, 'reader');
    const reader = await who.open();
    await reader.runner.pullNow();
    expect((await all(reader, 'manga')).map((g) => g.title)).toEqual(['work 2']);
    reader.close();
    pass(40 * DAY);
    const later = await who.open({ sources: INSTALLED });
    expect((await all(later, 'manga')).map((g) => [g.title, g.at])).toEqual([['work 1', at], ['work 2', at - HOUR]]);
    later.close(); finder.close();
  });

  it('أحداث لا تُعرض هنا لا تُفرغ شريط الرئيسية، ولا تحجب الفصل العربي الذي يكشفه هذا الجهاز بنفسه', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false, sources: INSTALLED });
    const now = Date.now();
    await discover(finder, [
      ...Array.from({ length: 150 }, (_, i) => release('manga', 1000 + i, now - i * 1000, { sources: [ASURA] })),
      ...Array.from({ length: 20 }, (_, i) => release('manga', i + 1, now - DAY - i * 1000)),
      { ...release('manga', 5000, now - HOUR, { sources: [ASURA] }), number: 110, id: 'ext:work 5000|c:110' },
    ]);
    const reader = await (await member(server, 'reader')).open();
    await reader.store.putMarks([{ work: 'ext:work 5000', section: 'manga', season: null, number: 100, baselineAt: 1, updatedAt: 1 }]);
    await reader.runner.pullNow();
    expect(await reader.groups('manga')).toHaveLength(14);
    const found = await reader.runner.observe({ work: 'ext:work 5000', title: 'work 5000', source: { s: TEAMX }, units: [{ number: 101, publishedAt: now - 1000 }] });
    expect(found.map((e) => e.number)).toEqual([101]);
    reader.close(); finder.close();
  });

  it('محتوى الكبار لا يُحفظ أبدًا', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    const signal = { ...release('manga', 1, Date.now(), { title: 'Hentai Special' }), eventId: 'x|c:7', sourceId: TEAMX };
    await finder.send('/v1/latest/signals', { method: 'POST', body: { signals: [signal] } });
    const reader = await (await member(server, 'reader')).open();
    await reader.runner.pullNow();
    expect((await reader.store.stats()).events).toBe(0);
    reader.close(); finder.close();
  });

  it('الشبكة تصحو بعد التطبيق بثانيتين: يُعاد السحب وحده لا بعد خمس دقائق', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    await discover(finder, [release('manga', 1, Date.now())]);
    const who = await member(server, 'reader');
    (await who.open({ start: false })).close(); // دخل من قبل
    server.fault = (path, init, next) => (path.startsWith('/v1/latest') ? offline() : next());
    const reader = await who.open();
    await settle(100);
    server.fault = null;
    expect(await until(async () => (await all(reader, 'manga')).length === 1)).toBeLessThan(3500);
    reader.close(); finder.close();
  });

  it('عضو يغلق التطبيق بعد لحظة من الكشف: يصل الأعضاء دون أن يفتحه مرة أخرى', async () => {
    const server = await realServer();
    const doc = { visibilityState: 'visible', on: {}, addEventListener(name, fn) { this.on[name] = fn; }, removeEventListener() {} };
    const finder = await (await member(server, 'finder')).open({ doc });
    await discover(finder, [release('manga', 1, Date.now())], { upload: false });
    doc.visibilityState = 'hidden';
    doc.on.visibilitychange();
    expect(await until(async () => server.one('SELECT COUNT(*) AS n FROM latest_signals').n === 1, 1000)).toBeLessThan(1000);
    finder.close();
  });
});

describe('السجل الدائم', () => {
  it('4: حذف التطبيق وإعادة تثبيته: سجله الشخصي وسجل الخادم يرجعان فورًا، الأحدث أولًا', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    const who = await member(server, 'reader');
    const first = await who.open();
    const now = Date.now();
    for (const s of SECTIONS) {
      await discover(first, Array.from({ length: 400 }, (_, i) => release(s, i + 1, now - (i + 1) * HOUR)));
      await discover(finder, [release(s, 7000, now - 60_000)]);
    }
    // كشفٌ تأسيسي لا يُبث لأحد، فلا يحمله إلا سجله الشخصي
    await discover(first, [{ ...release('manga', 8000, now - 30_000), observedAdvance: false }]);
    first.close();
    who.dev.wipe();
    pass(DAY);
    server.latencyMs = 150;
    const again = await who.open();
    expect((await again.store.stats()).events).toBeLessThan(1203);
    expect(await until(async () => (await again.groups('manga'))?.[0]?.title === 'work 8000')).toBeLessThan(2000);
    expect(await until(async () => (await again.store.stats()).events === 1204)).toBeLessThan(4000);
    expect((await again.store.getEvent('ext:work 400|c:7')).at).toBe(now - 400 * HOUR);
    again.close(); finder.close();
  });

  it('4ب: الاستعادة لا تنزّل النسخة مرتين، وما كشفه جهاز ثانٍ للحساب بعدها يصل وحده', async () => {
    const server = await realServer();
    const who = await member(server, 'reader');
    const phone = await who.open({ start: false });
    await discover(phone, Array.from({ length: 900 }, (_, i) => ({ ...release('manga', i + 1, Date.now() - i * 1000), observedAdvance: false })));
    const pc = await device(server, 'windows:0000000000000077', [who.userId]);
    const app = await pc.launch();
    await app.sync.signIn(who.userId);
    const latest = await app.latest({ firstDelayMs: 1e9 });
    server.calls.length = 0;
    await latest.runner.pullNow();
    expect((await latest.store.stats()).events).toBe(900);
    expect(server.calls.filter((p) => p === '/v1/latest/backup').length).toBeLessThanOrEqual(3);
    await discover(phone, [{ ...release('manga', 5000, Date.now()), observedAdvance: false }]);
    await latest.runner.pullNow();
    expect((await latest.groups('manga'))[0].title).toBe('work 5000');
    latest.stop(); app.kill(); phone.close();
  });

  it('مصدر ثانٍ للحدث نفسه يُضاف لنسخة الحساب ولا يحل محل الأول، وما لم يتغير لا يُكتب في الخادم', async () => {
    const server = await realServer();
    const phone = await (await member(server, 'reader')).open({ start: false });
    const at = Date.now() - HOUR;
    await discover(phone, [release('manga', 1, at, { sources: [TEAMX] })]);
    await discover(phone, [release('manga', 1, at + 5000, { sources: [SWAT] })]);
    const row = () => server.one('SELECT payload, at, updated_at FROM latest_backup_events');
    expect(JSON.parse(row().payload).sources.map((x) => x.s).sort()).toEqual([SWAT, TEAMX]);
    expect(row().at).toBe(at);
    const written = row().updated_at;
    pass(HOUR);
    await discover(phone, [release('manga', 1, at, { sources: [TEAMX] })]);
    expect(row().updated_at).toBe(written);
    phone.close();
  });

  it.each(['بلا إنترنت', 'شبكة معلّقة لا ترد'])('7: إقلاع %s: آخر النتائج المحفوظة لكل قسم فورًا', async (kind) => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    await discover(finder, SECTIONS.flatMap((s) => [1, 2, 3].map((n) => release(s, n, Date.now() - n * HOUR))));
    const who = await member(server, 'reader');
    const first = await who.open();
    await first.runner.pullNow();
    first.close();
    pass(5 * DAY);
    server.fault = kind === 'بلا إنترنت' ? offline : () => new Promise(() => {});
    const reader = await who.open();
    for (const s of SECTIONS) expect([s, (await Promise.race([reader.groups(s), settle(300)]))?.length]).toEqual([s, 3]);
    reader.close(); finder.close();
  });

  it('10: الخوادم والحسابات والحساب المحلي على جهاز واحد: لا يرى أحدها ما في الآخر', async () => {
    const one = await realServer(), two = await realServer();
    const finder = await (await member(one, 'finder')).open({ start: false });
    await discover(finder, [release('manga', 1, Date.now())]);
    const outsider = await (await member(two, 'outsider')).open();
    await outsider.runner.pullNow();
    expect((await outsider.store.stats()).events).toBe(0);
    outsider.close();
    const a = await one.account('reader_a'), b = await one.account('reader_b');
    const phone = await device(one, 'android:00000000000000aa', [a, b]);
    const app = await phone.launch();
    await app.sync.signIn(a);
    const forA = await app.latest({ start: false });
    await discover(forA, [{ ...release('manga', 2, Date.now()), observedAdvance: false }]);
    await app.sync.signIn(b);
    const forB = await app.latest({ firstDelayMs: 1e9 });
    await forB.runner.pullNow();
    expect((await all(forB, 'manga')).map((g) => g.title)).toEqual(['work 1']); // المشترك، لا سجل A الشخصي
    forB.stop(); app.kill();
    const local = await phone.launch({ localMode: true });
    await local.sync.enterLocalAccount({ userId: 'local:me', username: 'me', displayName: 'أنا' });
    one.calls.length = 0;
    const forLocal = await local.latest({ firstDelayMs: 1e9 });
    await forLocal.runner.pullNow();
    expect((await forLocal.store.stats()).events).toBe(0);
    expect(one.calls).toEqual([]);
    forLocal.stop(); local.kill(); finder.close();
  });
});

describe('الأنمي والسينما من القواعد الرسمية (update_events)', () => {
  it('غياب أطول من خمس صفحات: ما بين الجديد والمعروف يُكمل في المرة التالية ولا يبقى فجوة للأبد', async () => {
    const server = await realServer();
    const add = (n, at) => server.db.prepare(`INSERT INTO update_events (id, work, section, kind, season, number, title, cover, at, published_at, first_seen_at, updated_at, observed_advance, sources, timeline_visible)
      VALUES (?, ?, 'anime', 'episode', NULL, ?, ?, NULL, ?, ?, ?, 1, 1, '[{"s":"anilist"}]', 1)`).run(`anime:${n}|e:1`, `anime:${n}`, 1, `work ${n}`, at, at, at);
    const now = Date.now();
    add(1, now - 30 * DAY);
    const who = await member(server, 'reader');
    const first = await who.open();
    await until(async () => (await all(first, 'anime')).length === 1);
    first.close();
    for (let n = 2; n <= 801; n += 1) add(n, now - 20 * DAY + n * 60_000);
    for (let round = 0; round < 3; round += 1) {
      const app = await who.open();
      await app.groups('anime');
      await settle(150);
      app.close();
      pass(HOUR);
    }
    const last = await who.open();
    expect((await last.store.stats()).events).toBe(801);
    last.close();
  });
});
