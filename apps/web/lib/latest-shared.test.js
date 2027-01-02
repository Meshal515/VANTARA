/**
 * «آخر التحديثات» بين أعضاء خادم واحد، كما يعيشها الناس: حسابات وأجهزة منفصلة، العميل الحقيقي (createSync والمحرك
 * والمخزن والخط الزمني) على الخادم الحقيقي. عضو يكشف، وعضو آخر يفتح ومحركه بلا مصادر: كل ما يراه وصله من الخادم.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { device, json, offline, realServer, settle } from '../test-support/real-sync.js';

/** أرقام أعمال وهمية فوق أرقام AniList الحقيقية: رقم صغير عشوائي قد يكون عملًا في سجل العري (nudity-gate.js) فلا يظهر. */
const FAKE = 900_000;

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
  const work = { manga: `ext:work ${n}`, anime: `anime:${FAKE + n}`, cinema: `cinema:tt${n}` }[section];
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

  it('2ج: جسر أندرويد البطيء: أحدث ما نزل يظهر قبل أن تُكتب الصفحة كلها، وانقطاع الكتابة بعده لا يضيّع بقيتها', async () => {
    const server = await realServer();
    const who = await member(server, 'reader');
    const before = await who.open();
    await before.runner.pullNow();
    const mark = await before.store.getMeta('signals.shared');
    before.close();
    const finder = await (await member(server, 'finder')).open({ start: false });
    const list = Array.from({ length: 700 }, (_, i) => release('manga', i + 1, Date.now() - (700 - i) * 60_000));
    await discover(finder, list);
    who.dev.eventMs = 3; // صفحة الـ500 وحدها 1.5 ثانية
    const { latestStore } = who.dev.bridge;
    let writes = 0;
    who.dev.bridge.latestStore = (request) => (request.method === 'putEvents' && ++writes > 1 ? Promise.reject(new Error('أُغلق التطبيق')) : latestStore(request));
    const reader = await who.open();
    expect(await until(async () => (await reader.groups('manga'))?.[0]?.id === list.at(-1).id)).toBeLessThan(700);
    await reader.runner.pullNow().catch(() => {});
    expect((await reader.store.stats()).events).toBeLessThan(500);
    expect(await reader.store.getMeta('signals.shared')).toEqual(mark); // المؤشر لا يسبق المحفوظ
    reader.close();
    who.dev.bridge.latestStore = latestStore;
    who.dev.eventMs = 0;
    const again = await who.open();
    await again.runner.pullNow();
    expect((await again.store.stats()).events).toBe(700);
    again.close(); finder.close();
  });

  it('2د: خيط الواجهة في أندرويد مشغول، فكل نداء للجسر يأخذ نصف ثانية: الجديد يُرسم مع وصوله من الشبكة لا بعد كتابته وقراءته', async () => {
    const server = await realServer();
    const who = await member(server, 'reader');
    const reader = await who.open();
    await reader.runner.pullNow();
    expect(await reader.groups('manga')).toEqual([]);
    const finder = await (await member(server, 'finder')).open({ start: false });
    const list = Array.from({ length: 30 }, (_, i) => release('manga', i + 1, Date.now() - (30 - i) * 60_000));
    await discover(finder, list);
    const { latestStore } = who.dev.bridge;
    let saved = false;
    who.dev.bridge.latestStore = async (request) => {
      await new Promise((r) => setTimeout(r, 500));
      const out = await latestStore(request);
      if (request.method === 'putEvents') saved = true;
      return out;
    };
    const pulling = reader.runner.pullNow();
    expect(await until(async () => (await reader.groups('manga'))?.[0]?.id === list.at(-1).id)).toBeLessThan(5000);
    expect(saved).toBe(false);
    await pulling;
    who.dev.bridge.latestStore = latestStore;
    expect((await reader.store.stats()).events).toBe(30);
    reader.close(); finder.close();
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
    await Promise.all(apps.map((app, i) => discover(app, SECTIONS.flatMap((s) => [1, 2, 3].map((n) => release(s, n, at, { sources: s === 'manga' ? [i % 2 ? SWAT : TEAMX] : undefined }))))));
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

  it('6ب: مصدر بلا تاريخ رصده عضوان في وقتين: وقت من وصل كشفه أولًا يثبت للجميع، والثاني لا يكرر الصف ولا يغيّره', async () => {
    const server = await realServer();
    const [finder, second] = [await (await member(server, 'finder')).open({ start: false }), await (await member(server, 'second')).open({ start: false })];
    const seen = Date.now() - HOUR;
    await discover(finder, [release('manga', 1, seen, { dated: false })]);
    await discover(second, [release('manga', 1, seen - 2 * HOUR, { dated: false })]);
    expect(server.all('SELECT at FROM latest_signals')).toEqual([{ at: seen }]);
    const reader = await (await member(server, 'reader')).open();
    await reader.runner.pullNow();
    expect((await all(reader, 'manga')).map((g) => g.at)).toEqual([seen]);
    for (const app of [reader, finder, second]) app.close();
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
    // تغيّر عن قصد (المالك، 2 يناير 2027): المصدر إنجليزي، فيظهر جديده لمن في مكتبته هذا العمل
    expect((await all(later, 'manga')).map((g) => g.title)).toEqual(['work 2']);
    later.follow((ref) => ref === 'ext:work 1');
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
    let refused = 0;
    server.fault = (path, init, next) => { if (!path.startsWith('/v1/latest')) return next(); refused += 1; return offline(); };
    const reader = await who.open();
    await until(() => refused >= 2); // السجل المشترك ونسخة الحساب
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
    for (const s of SECTIONS) expect([s, (await Promise.race([reader.groups(s), settle(2000)]))?.length]).toEqual([s, 3]); // 2000 سقف لا انتظار
    reader.close(); finder.close();
  });

  it('حساب محلي: ما يكشفه يبقى في خطه الزمني ولا يتراكم في قوائم رفع لا يرفعها أحد، وما راكمه إصدار سابق يُفرَّغ', async () => {
    const dev = await device(await realServer(), 'android:00000000000000ab', []);
    const app = await dev.launch({ localMode: true });
    await app.sync.enterLocalAccount({ userId: 'local:me', username: 'me', displayName: 'أنا' });
    const seeded = await app.latest({ start: false });
    await seeded.store.setMeta('backup.events', [release('manga', 1, 1)]);
    await seeded.store.setMeta('signals.outbox', [{ eventId: 'x', sourceId: 'y' }]);
    const local = await app.latest({ firstDelayMs: 1e9 });
    await local.runner.observe({ work: 'ext:solo', title: 'solo', source: { s: TEAMX }, units: [{ number: 1 }] });
    await local.runner.observe({ work: 'ext:solo', title: 'solo', source: { s: TEAMX }, units: [{ number: 2, publishedAt: Date.now() - HOUR }] });
    expect((await all(local, 'manga')).map((g) => g.title)).toEqual(['solo']);
    const waiting = async () => JSON.stringify(await Promise.all(['backup.events', 'backup.pending', 'backup.queue.v2', 'signals.outbox'].map((k) => local.store.getMeta(k))));
    expect(await until(async () => /^\[(\[\]|null)(,(\[\]|null))*\]$/.test(await waiting()))).toBeLessThan(1000);
    local.stop(); app.kill();
  });

  it('خادم مهجور أو حصة ممتلئة: الكشف رقم عشرة آلاف يكتب دفعة صغيرة، وحين يعود الخادم يصل الكل مرة واحدة', async () => {
    const server = await realServer();
    const finder = await (await member(server, 'finder')).open({ start: false });
    server.fault = (path, init, next) => (init.method === 'POST' && path.startsWith('/v1/latest') ? offline() : next());
    for (let i = 0; i < 3000; i += 100) await finder.threads.recordLocalEvents(finder.store, Array.from({ length: 100 }, (_, n) => release('manga', i + n, Date.now() - i - n)));
    const written = [];
    const { setMeta } = finder.store;
    finder.store.setMeta = (key, value) => { written.push(JSON.stringify(value ?? null).length); return setMeta(key, value); };
    await finder.threads.recordLocalEvents(finder.store, [release('manga', 9999, Date.now())]);
    expect(Math.max(...written)).toBeLessThan(400_000);
    server.fault = null;
    await finder.threads.pushThreads(finder.store, finder.send);
    expect(server.one('SELECT COUNT(*) AS n FROM latest_signals').n).toBe(3001);
    expect(server.one('SELECT COUNT(*) AS n FROM latest_backup_events').n).toBe(3001);
    expect((await finder.threads.pushThreads(finder.store, finder.send))).toMatchObject({ events: 0, signals: 0, backup: true });
    finder.close();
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

describe('الأنمي والسينما على خادم لا يجمعهما', () => {
  /** AniList وCinemeta كما يردان، ومعهما عدّ الطلبات. */
  function officialFeeds() {
    const calls = { anilist: 0, catalogs: 0, series: 0 };
    const now = Date.now();
    const media = (id, at) => ({ episode: 4, airingAt: Math.floor(at / 1000), media: { id, title: { english: `anime ${id}` }, isAdult: false, genres: [], coverImage: { large: 'https://img.example/a.jpg' } } });
    const state = { schedules: [media(1, now - HOUR), media(2, now - 30 * HOUR)] };
    const answer = (url) => {
      const u = String(url);
      if (u.includes('graphql.anilist.co')) { calls.anilist += 1; return Response.json({ data: { Page: { airingSchedules: state.schedules } } }); }
      if (u.includes('/catalog/movie/')) { calls.catalogs += 1; return Response.json({ metas: [{ id: 'tt900', name: 'movie', released: new Date(now - 2 * DAY).toISOString() }] }); }
      if (u.includes('/catalog/series/')) { calls.catalogs += 1; return Response.json({ metas: [{ id: 'tt100', name: 'series' }] }); }
      if (u.includes('/meta/series/')) { calls.series += 1; return Response.json({ meta: { videos: [{ season: 2, episode: 3, released: new Date(now - 5 * HOUR).toISOString() }] } }); }
      return null;
    };
    return { calls, state, media, answer };
  }
  async function openWithFeeds(who, server, feeds) {
    server.elsewhere = feeds.answer;
    return who.open({ providers: null, firstDelayMs: 0 });
  }

  it('الجهاز يكتشفهما بنفسه بأوقاتهما، ويشاركهما، والعضو الثاني يراهما بلا أن يكتب شيئًا في الخادم', async () => {
    const server = await realServer();
    const feeds = officialFeeds();
    const first = await openWithFeeds(await member(server, 'finder'), server, feeds);
    expect(await until(async () => (await all(first, 'anime')).length === 2 && (await all(first, 'cinema')).length === 2)).toBeLessThan(4000);
    expect((await all(first, 'anime')).map((g) => Date.now() - g.at)).toEqual([HOUR, 30 * HOUR]);
    expect(await until(async () => server.one('SELECT COUNT(*) AS n FROM latest_signals').n === 4)).toBeLessThan(4000);
    first.close();
    const who = await member(server, 'reader');
    const idle = await who.open();
    await idle.runner.pullNow();
    expect([(await all(idle, 'anime')).length, (await all(idle, 'cinema')).length]).toEqual([2, 2]);
    idle.close();
    feeds.calls.series = 0;
    server.calls.length = 0;
    const second = await openWithFeeds(who, server, feeds);
    await until(async () => second.runner.lastTrace());
    await second.threads.pushThreads(second.store, second.send); // لو كان عنده ما يرفعه لرُفع الآن
    expect(server.calls.filter((p) => p === '/v1/latest/backup/events')).toEqual([]);
    expect(server.one('SELECT COUNT(*) AS n FROM latest_signals').n).toBe(4);
    expect([(await all(second, 'anime')).length, (await all(second, 'cinema')).length]).toEqual([2, 2]);
    second.close();
  });

  it('حلقة تبث لاحقًا لعمل لم يره الجهاز من قبل تظهر من أول فحص', async () => {
    const server = await realServer();
    const feeds = officialFeeds();
    const app = await openWithFeeds(await member(server, 'finder'), server, feeds);
    await until(async () => (await all(app, 'anime')).length === 2);
    await until(async () => !app.runner.running);
    feeds.state.schedules = [feeds.media(77, Date.now() - 60_000), ...feeds.state.schedules];
    await app.runner.refreshSource('anilist');
    expect((await app.groups('anime'))[0]).toMatchObject({ work: 'anime:77', at: Math.floor((Date.now() - 60_000) / 1000) * 1000 });
    app.close();
  });

  it.each(['حديث', 'لم يُحدَّث'])('خادم %s مجمّعاته تعمل: الجهاز لا يطلب القواعد الرسمية ولا يتكرر حدث', async (kind) => {
    const server = await realServer();
    const now = Date.now();
    for (const [section, work] of [['anime', 'anime:1'], ['cinema', 'cinema:tt100']]) {
      server.db.prepare(`INSERT INTO update_events (id, work, section, kind, season, number, title, cover, at, published_at, first_seen_at, updated_at, observed_advance, sources, timeline_visible)
        VALUES (?, ?, ?, 'episode', NULL, 4, 'x', NULL, ?, ?, ?, 1, 1, '[]', 1)`).run(`${work}|e:4`, work, section, now - HOUR, now - HOUR, now - HOUR);
    }
    for (const source of ['anilist', 'cinemeta-series']) server.db.prepare('INSERT INTO collector_state (source, last_success_at) VALUES (?, ?)').run(source, now - 60_000);
    if (kind === 'لم يُحدَّث') server.fault = async (path, init, next) => (path === '/v1/latest/collector-policy' ? json({ mode: 'manga-local', updatedAt: 1 }) : next());
    const feeds = officialFeeds();
    const app = await openWithFeeds(await member(server, 'finder'), server, feeds);
    await until(async () => app.runner.lastTrace());
    expect(feeds.calls).toEqual({ anilist: 0, catalogs: 0, series: 0 });
    expect(await until(async () => (await all(app, 'anime')).length === 1)).toBeLessThan(2000);
    app.close();
  });
});

describe('التطبيق يُقتل بعد كل كتابة بعينها', () => {
  /** المخزن نفسه، ويموت بعد الكتابة رقم `limit`: كل نداء بعدها يفشل كما لو أُغلق التطبيق. */
  function dying(store, limit) {
    let writes = 0;
    const out = { ...store, get writes() { return writes; } };
    for (const name of Object.keys(store)) {
      if (typeof store[name] !== 'function') continue;
      out[name] = async (...args) => {
        if (writes >= limit) throw new Error('أُغلق التطبيق');
        const value = await store[name](...args);
        if (/^(put|set)/.test(name)) writes += 1;
        return value;
      };
    }
    return out;
  }
  const official = (server, n, at) => server.db.prepare(`INSERT INTO update_events (id, work, section, kind, season, number, title, cover, at, published_at, first_seen_at, updated_at, observed_advance, sources, timeline_visible)
    VALUES (?, ?, 'anime', 'episode', NULL, 1, ?, NULL, ?, ?, ?, 1, 1, '[{"s":"anilist"}]', 1)`).run(`anime:${FAKE + n}|e:1`, `anime:${FAKE + n}`, `work ${n}`, at, at, at);

  /** لكل نقطة موت: جهاز جديد، سحب يُقتل، ثم سحوبات سليمة حتى يستقر. الناتج عدد ما عنده، ويجب أن يساوي الكل. */
  async function everyCut(who, total, run, { before = null } = {}) {
    const lost = [];
    for (let cut = 0; ; cut += 1) {
      who.dev.wipe();
      const app = await who.open({ start: false });
      await before?.(app);
      const store = dying(app.store, cut);
      const finished = await run(app, store).then((r) => r?.ok !== false, () => false);
      for (let i = 0; i < 6; i += 1) await run(app, { ...app.store });
      const { events } = await app.store.stats();
      if (events !== total) lost.push({ cut, events });
      app.close();
      if (finished && store.writes < cut) return { cuts: cut, lost };
    }
  }

  it('السجل المشترك ونسخة الحساب: لا يضيع حدث', async () => {
    const server = await realServer();
    const who = await member(server, 'finder');
    const finder = await who.open({ start: false });
    await discover(finder, Array.from({ length: 1100 }, (_, i) => release('manga', i + 1, Date.now() - i * 60_000)));
    finder.close();
    const shared = await everyCut(await member(server, 'reader'), 1100, (app, store) => app.threads.pullSignals(store, app.send));
    expect(shared.lost).toEqual([]);
    expect(shared.cuts).toBeGreaterThan(10);
    const restored = await everyCut(who, 1100, (app, store) => app.threads.restoreBackup(store, app.send));
    expect(restored.lost).toEqual([]);
    const synced = await everyCut(who, 1100, (app, store) => app.threads.syncBackup(store, app.send));
    expect(synced.lost).toEqual([]);
  }, 120_000);

  it('مرآة الأنمي والهجرة: لا يضيع حدث، ولو عرف الجهاز بعض الجديد من كشفه هو', async () => {
    const server = await realServer();
    const now = Date.now(), { mirrorServer, migrateLatest } = await import('./latest-migrate.js');
    for (let n = 1; n <= 350; n += 1) official(server, n, now - n * 60_000);
    const who = await member(server, 'reader');
    const own = { id: `anime:${FAKE + 3}|e:1`, work: `anime:${FAKE + 3}`, section: 'anime', kind: 'episode', season: null, number: 1, title: 'work 3', cover: null, at: now - 3 * 60_000, publishedAt: now - 3 * 60_000, firstSeenAt: now, observedAdvance: true, sources: [{ s: 'anilist' }] };
    const mirrored = await everyCut(who, 350, (app, store) => mirrorServer({ store, send: app.send, section: 'anime' }), { before: (app) => app.store.putEvents([own], { origin: 'local' }) });
    expect(mirrored.lost).toEqual([]);
    expect(mirrored.cuts).toBeGreaterThan(5);
    const migrated = await everyCut(who, 350, (app, store) => migrateLatest({ store, send: app.send }));
    expect(migrated.lost).toEqual([]);
  }, 120_000);

  it('غيابان طويلان متتاليان: فجوة الأول لا تُنسى حين تُفتح فجوة الثاني', async () => {
    const server = await realServer();
    const now = Date.now(), { mirrorServer } = await import('./latest-migrate.js');
    const app = await (await member(server, 'reader')).open({ start: false });
    const visit = () => mirrorServer({ store: app.store, send: app.send, section: 'anime', maxPages: 1 });
    official(server, 1, now - 30 * DAY);
    await visit();
    for (let n = 2; n <= 301; n += 1) official(server, n, now - 20 * DAY + n * 60_000);
    await visit();
    for (let n = 302; n <= 601; n += 1) official(server, n, now - 10 * DAY + n * 60_000);
    for (let i = 0; i < 3; i += 1) await visit();
    for (let i = 0; i < 3; i += 1) await mirrorServer({ store: app.store, send: app.send, section: 'anime' });
    expect((await app.store.stats()).events).toBe(601);
    app.close();
  });
});

describe('الأنمي والسينما من القواعد الرسمية (update_events)', () => {
  it('غياب أطول من خمس صفحات: ما بين الجديد والمعروف يُكمل في المرة التالية ولا يبقى فجوة للأبد', async () => {
    const server = await realServer();
    const add = (n, at) => server.db.prepare(`INSERT INTO update_events (id, work, section, kind, season, number, title, cover, at, published_at, first_seen_at, updated_at, observed_advance, sources, timeline_visible)
      VALUES (?, ?, 'anime', 'episode', NULL, ?, ?, NULL, ?, ?, ?, 1, 1, '[{"s":"anilist"}]', 1)`).run(`anime:${FAKE + n}|e:1`, `anime:${FAKE + n}`, 1, `work ${n}`, at, at, at);
    const now = Date.now();
    add(1, now - 30 * DAY);
    const who = await member(server, 'reader');
    const first = await who.open();
    await until(async () => (await all(first, 'anime')).length === 1);
    first.close();
    for (let n = 2; n <= 801; n += 1) add(n, now - 20 * DAY + n * 60_000);
    for (let round = 0; round < 3; round += 1) {
      const app = await who.open();
      await app.mirror('anime');
      app.close();
      pass(HOUR);
    }
    const last = await who.open();
    expect((await last.store.stats()).events).toBe(801);
    last.close();
  });
});
