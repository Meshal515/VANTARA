import { describe, it, expect, beforeEach } from 'vitest';
import { searchScore, rankSearchWorks } from '../v35/works.js';
import { createAnilistGate, AnilistBusyError } from './anilist.js';
import { createKeyboardDockController } from '../v35/shell.js';
import { startLatestRunner } from './latest-runner.js';
import { mergeTimelineEvents } from '../v35/updates-view.js';
import { noteSourceTiers, _resetSourceTiers } from './source-policy.js';

function memoryStore() {
  const snapshots = new Map();
  const marks = new Map();
  const sourceMarks = new Map();
  const events = new Map();
  const meta = new Map();
  return {
    async getSnapshot(id) { return snapshots.get(id) ?? null; },
    async putSnapshots(list) { for (const s of list) snapshots.set(s.sourceId, s); },
    async getMarks(works) { return works.map((w) => marks.get(w) ?? null); },
    async putMarks(list) { for (const m of list) marks.set(m.work, m); },
    async getSourceMarks(work) { return [...(sourceMarks.get(work)?.values() ?? [])]; },
    async putSourceMarks(list) {
      for (const m of list) {
        if (!sourceMarks.has(m.work)) sourceMarks.set(m.work, new Map());
        sourceMarks.get(m.work).set(m.sourceId, m);
      }
    },
    async getEvent(id) { return events.get(id) ?? null; },
    async putEvents(list) {
      let inserted = 0;
      let updated = 0;
      for (const e of list) {
        if (events.has(e.id)) updated++; else inserted++;
        events.set(e.id, e);
      }
      return { inserted, updated, rejected: 0 };
    },
    async timeline(section, { limit = 40 } = {}) {
      const list = [...events.values()]
        .filter((e) => !section || e.section === section)
        .sort((a, b) => b.at - a.at || String(b.id).localeCompare(String(a.id)))
        .slice(0, limit);
      return { events: list, nextBefore: null };
    },
    async getMeta(k) { return meta.get(k) ?? null; },
    async setMeta(k, v) { meta.set(k, v); },
    _events: events,
  };
}

describe('Section 01: Manga Search — behavioral relevance, progressive typing, stop-words & noise exclusion', () => {
  const workOf = (title, altNames = []) => ({
    title,
    editions: [{ sourceId: 'teamx', manga: { title, altNames } }],
  });

  it('progressive typing L -> Lo -> Loo -> Look -> Lookism ranks Lookism first and excludes Boruto/Naruto discovery noise', () => {
    const lookism = workOf('Lookism', ['لوكيسم']);
    const boruto = workOf('Boruto: Naruto Next Generations');
    const naruto = workOf('Naruto');
    const solo = workOf('Solo Leveling');
    const brokenSourceDump = [boruto, naruto, solo, lookism];

    // Step 1: 'L' -> matches Lookism and Solo Leveling ONLY; Boruto & Naruto are excluded!
    const atL = rankSearchWorks(brokenSourceDump, { query: 'L' }).map((w) => w.title);
    expect(atL).toContain('Lookism');
    expect(atL).toContain('Solo Leveling');
    expect(atL).not.toContain('Boruto: Naruto Next Generations');
    expect(atL).not.toContain('Naruto');

    // Step 2..5: 'Lo' -> 'Loo' -> 'Look' -> 'Lookism' -> ONLY Lookism remains!
    for (const q of ['Lo', 'Loo', 'Look', 'Lookism']) {
      const ranked = rankSearchWorks(brokenSourceDump, { query: q }).map((w) => w.title);
      expect(ranked, `Query "${q}"`).toEqual(['Lookism']);
    }
  });

  it('excludes stop-word-only matches and Arabic-alias unrelated noise', () => {
    const dressUp = workOf('My Dress-Up Darling', ['Sono Bisque Doll wa Koi wo Suru']);
    const mha = workOf('My Hero Academia');
    const magicEmp = workOf('Magic Emperor', ['Demonic Emperor']);
    const boruto = workOf('Boruto');

    expect(rankSearchWorks([mha, boruto, dressUp], { query: 'My dress up dar' }).map((w) => w.title)).toEqual(['My Dress-Up Darling']);
    expect(rankSearchWorks([mha, boruto, dressUp], { query: 'My dress up darling' }).map((w) => w.title)).toEqual(['My Dress-Up Darling']);
    expect(rankSearchWorks([mha, boruto, magicEmp], { query: 'Magic emp' }).map((w) => w.title)).toEqual(['Magic Emperor']);
    expect(searchScore(mha, 'My dress up darling')).toBe(0);

    // Arabic query with resolved English alias (`also: ['Lookism']`) must NOT show unrelated homepage items!
    expect(rankSearchWorks([boruto, mha], { query: 'لوكيسم', also: ['Lookism'] })).toEqual([]);
  });
});

describe('Section 02: Anime Search — deterministic fast-fail on long 429', () => {
  it('anilist gate rejects user requests immediately when pausedUntil exceeds USER_RETRY_MAX_MS', async () => {
    let clock = 1_000_000;
    const scheduled = [];
    const gate = createAnilistGate({
      now: () => clock,
      timer: (fn, ms) => {
        const id = { fn, ms };
        scheduled.push(id);
        return id;
      },
      fetchImpl: async () => new Response('{}', {
        status: 429,
        headers: { 'retry-after': '55' },
      }),
    });

    await expect(gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":1}' }, { priority: 'user' }))
      .rejects.toBeInstanceOf(AnilistBusyError);

    // Second user call while paused 55s must reject IMMEDIATELY (0 pending queue items, not scheduled!)
    let settled = false;
    const p2 = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":2}' }, { priority: 'user' })
      .then(() => { settled = true; return 'ok'; }, (e) => { settled = true; return e; });
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(true);
    expect(gate.state().queued).toBe(0);
    expect(await p2).toBeInstanceOf(AnilistBusyError);
  });
});

describe('Section 03: Navigation Bar — behavioral keyboard open/focusout/IME dismiss/settle state machine', () => {
  function fakeEventTarget() {
    const map = new Map();
    return {
      addEventListener(ev, fn) {
        if (!map.has(ev)) map.set(ev, new Set());
        map.get(ev).add(fn);
      },
      removeEventListener(ev, fn) { map.get(ev)?.delete(fn); },
      emit(ev) { for (const fn of [...(map.get(ev) ?? [])]) fn(); },
      listenerCount(ev) { return map.get(ev)?.size ?? 0; },
    };
  }

  it('hides dock immediately on input focus, keeps hidden through focusout while IME/viewport shrinks, reveals only after full restore + settle, and cleans up on destroy', async () => {
    const nav = { dataset: {} };
    const root = fakeEventTarget();
    const vv = Object.assign(fakeEventTarget(), { height: 840 });
    const win = Object.assign(fakeEventTarget(), {
      innerWidth: 390,
      innerHeight: 840,
      visualViewport: vv,
      matchMedia: () => ({ matches: true }),
      Capacitor: { getPlatform: () => 'android' },
    });
    const input = { matches: (sel) => sel.includes('input') };
    const doc = Object.assign(fakeEventTarget(), { activeElement: null, hidden: false });

    const ctrl = createKeyboardDockController({ getNav: () => nav, root, win, doc, revealDelayMs: 40 });
    ctrl.sync();
    expect(nav.dataset.kbHidden).toBeUndefined();

    // 1. User taps search input -> hidden immediately (0ms)
    doc.activeElement = input;
    root.emit('focusin');
    expect(nav.dataset.kbHidden).toBe('true');

    // 2. Native IME reports open & viewport shrinks to 520px
    win.__vantaraIme(true, 320);
    win.innerHeight = 520;
    vv.height = 520;
    win.emit('resize');
    expect(nav.dataset.kbHidden).toBe('true');

    // 3. User presses Back: focusout fires BEFORE IME finishes animating down (viewport still 520px!)
    doc.activeElement = null;
    root.emit('focusout');
    await new Promise((r) => setTimeout(r, 90));
    // MUST STAY HIDDEN (zero flash above keyboard!)
    expect(nav.dataset.kbHidden).toBe('true');

    // 4. Native IME closes AND viewport restores to 840px -> STILL hidden during settle grace, then revealed cleanly
    win.__vantaraIme(false, 0);
    win.innerHeight = 840;
    vv.height = 840;
    win.emit('resize');
    expect(nav.dataset.kbHidden).toBe('true');
    await new Promise((r) => setTimeout(r, 70));
    expect(nav.dataset.kbHidden).toBeUndefined();

    // 5. Destroy cleans up all listeners & global hook
    ctrl.destroy();
    expect(win.__vantaraIme).toBeUndefined();
    expect(win.listenerCount('resize')).toBe(0);
    expect(root.listenerCount('focusin')).toBe(0);
    expect(doc.listenerCount('visibilitychange')).toBe(0);
  });

  function rig() {
    const nav = { dataset: {} };
    const root = fakeEventTarget();
    const vv = Object.assign(fakeEventTarget(), { height: 844 });
    const win = Object.assign(fakeEventTarget(), { innerWidth: 390, innerHeight: 844, visualViewport: vv, matchMedia: () => ({ matches: true }) });
    const doc = Object.assign(fakeEventTarget(), { activeElement: null, hidden: false });
    const input = { matches: (sel) => sel.includes('input') };
    const ctrl = createKeyboardDockController({ getNav: () => nav, root, win, doc, revealDelayMs: 20 });
    const resize = (h) => { win.innerHeight = h; vv.height = h; win.emit('resize'); };
    const settle = () => new Promise((r) => setTimeout(r, 60));
    ctrl.sync();
    return { nav, root, win, doc, input, ctrl, resize, settle };
  }

  it('keeps the bar after an immersive screen: system bars returning shorten the page without any keyboard', async () => {
    const r = rig();
    r.resize(936); // القارئ أخفى أشرطة النظام
    r.resize(844); // خرج منه
    await r.settle();
    expect(r.nav.dataset.kbHidden).toBeUndefined();
    // وكيبورد يُفتح بعدها ويُغلق يعيد الشريط أيضًا
    r.doc.activeElement = r.input; r.root.emit('focusin');
    r.resize(520);
    r.doc.activeElement = null; r.root.emit('focusout');
    r.resize(844);
    await r.settle();
    expect(r.nav.dataset.kbHidden).toBeUndefined();
    r.ctrl.destroy();
  });

  it('gives the bar back when Android Back closes the keyboard and the field keeps focus', async () => {
    const r = rig();
    r.doc.activeElement = r.input; r.root.emit('focusin');
    r.win.__vantaraIme(true, 320); r.resize(520);
    expect(r.nav.dataset.kbHidden).toBe('true');
    r.win.__vantaraIme(false, 0);
    await r.settle();
    expect(r.nav.dataset.kbHidden).toBe('true'); // الشاشة لم تعد بعد
    r.resize(844);
    await r.settle();
    expect(r.nav.dataset.kbHidden).toBeUndefined();
    r.win.__vantaraIme(true, 320); // لمس الحقل نفسه من جديد
    expect(r.nav.dataset.kbHidden).toBe('true');
    r.ctrl.destroy();
  });
});

describe('Section 04: Latest Threads — bidirectional Mishal <-> Dahmi sub-second delivery & server isolation', () => {
  beforeEach(() => { _resetSourceTiers(); });

  function mockServer() {
    const signals = [];
    let nextId = 1;
    const backups = new Map();
    const makeSend = (userId, deviceId) => async (path, opts = {}) => {
      if (path === '/v1/latest/signals' && opts.method === 'POST') {
        for (const s of opts.body?.signals ?? []) {
          signals.push({ id: nextId++, senderId: userId, senderDevice: deviceId, ...s });
        }
        return { status: 200, body: { accepted: opts.body?.signals?.length ?? 0 } };
      }
      if (path.startsWith('/v1/latest/signals')) {
        const u = new URL(`https://srv.test${path}`);
        const after = Number(u.searchParams.get('after') || 0);
        const rows = signals.filter((s) => s.id > after && !(s.senderId === userId && s.senderDevice === deviceId));
        return {
          status: 200,
          body: {
            signals: rows.map(({ id, senderId, senderDevice, ...rest }) => rest),
            next: rows.length ? rows[rows.length - 1].id : after,
          },
        };
      }
      if (path === '/v1/latest/backup/events' && opts.method === 'POST') {
        const list = backups.get(userId) ?? [];
        list.push(...(opts.body?.events ?? []));
        backups.set(userId, list);
        return { status: 200, body: { ok: true } };
      }
      if (path.startsWith('/v1/latest/backup')) {
        return { status: 200, body: { payload: { v: 2, events: backups.get(userId) ?? [] }, next: null } };
      }
      return { status: 404, body: {} };
    };
    return { makeSend, signals };
  }

  it('delivers Mishal -> Dahmi AND Dahmi -> Mishal immediately with live UI acceptance, friendFresh skip, and strict server isolation', async () => {
    noteSourceTiers([{ id: 'teamx', lang: 'ar', warning: 'SAFE' }]);
    const server1 = mockServer();
    const server2 = mockServer();

    const mishalStore = memoryStore();
    const dahmiStore = memoryStore();
    const outsiderStore = memoryStore();

    const nowTs = Date.now();
    await mishalStore.putMarks([{ work: 'ext:lookism', section: 'manga', season: null, number: 50, baselineAt: nowTs - 7200_000, updatedAt: nowTs - 7200_000 }]);
    await mishalStore.putSnapshots([{ sourceId: 'latest:teamx', payload: { items: [{ url: 'https://t/old', title: 'Old' }] }, fetchedAt: nowTs - 3600_000 }]);

    const mishalProvider = {
      key: 'teamx',
      section: 'manga',
      host: 'teamx.example',
      async latest() { return { items: [{ ref: { u: 'https://t/lookism' }, title: 'Lookism', url: 'https://t/lookism', cover: null }], hasNext: false }; },
      async units() { return [{ number: 51, season: null, publishedAt: nowTs - 10_000 }]; },
    };

    const mishalNotified = [];
    const mishalRunner = startLatestRunner({
      store: mishalStore,
      send: server1.makeSend('mishal', 'dev-m'),
      firstDelayMs: 60_000,
      providers: async () => [mishalProvider],
    });
    mishalRunner.onEvents((evs) => mishalNotified.push(...evs));
    await mishalRunner.manualRefresh(['teamx']);
    mishalRunner.flush();
    await new Promise((r) => setTimeout(r, 30));
    expect(server1.signals.length).toBeGreaterThanOrEqual(1);

    let dahmiUnitsCalled = 0;
    const dahmiProvider = {
      key: 'teamx',
      section: 'manga',
      host: 'teamx.example',
      async latest() { return { items: [{ ref: { u: 'https://t/lookism' }, title: 'Lookism', url: 'https://t/lookism', cover: null }], hasNext: false }; },
      async units() { dahmiUnitsCalled++; return [{ number: 51, season: null, publishedAt: nowTs - 10_000 }]; },
    };
    const dahmiNotified = [];
    const dahmiRunner = startLatestRunner({
      store: dahmiStore,
      send: server1.makeSend('dahmi', 'dev-d'),
      firstDelayMs: 60_000,
      providers: async () => [dahmiProvider],
    });
    dahmiRunner.onEvents((evs) => dahmiNotified.push(...evs));

    await dahmiRunner.pullNow?.();
    const dahmiTimeline = await dahmiStore.timeline('manga', { limit: 20 });
    expect(dahmiTimeline.events.some((e) => e.work === 'ext:lookism' && e.number === 51)).toBe(true);
    expect(dahmiNotified.some((e) => e.work === 'ext:lookism' && e.number === 51)).toBe(true);

    const merged = mergeTimelineEvents([], dahmiNotified, { enteredAt: nowTs - 60_000, now: nowTs, refresh: false });
    expect(merged.some((e) => e.work === 'ext:lookism' && e.number === 51)).toBe(true);

    await dahmiStore.putSnapshots([{ sourceId: 'latest:teamx', payload: { items: [{ url: 'https://t/old', title: 'Old' }] }, fetchedAt: nowTs - 3600_000 }]);
    await dahmiRunner.manualRefresh(['teamx']);
    expect(dahmiUnitsCalled).toBe(0);

    // Reverse direction: Dahmi discovers Magic Emperor ch 600 -> Mishal receives immediately!
    await dahmiStore.putMarks([{ work: 'ext:magic emperor', section: 'manga', season: null, number: 599, baselineAt: nowTs - 7200_000, updatedAt: nowTs - 7200_000 }]);
    await dahmiStore.putSnapshots([{ sourceId: 'latest:teamx', payload: { items: [{ url: 'https://t/old2', title: 'Old2' }] }, fetchedAt: nowTs - 3600_000 }]);
    const dahmiRevProvider = {
      key: 'teamx',
      section: 'manga',
      host: 'teamx.example',
      async latest() { return { items: [{ ref: { u: 'https://t/magic' }, title: 'Magic Emperor', url: 'https://t/magic', cover: null }], hasNext: false }; },
      async units() { return [{ number: 600, season: null, publishedAt: nowTs - 5_000 }]; },
    };
    const dahmiRevRunner = startLatestRunner({
      store: dahmiStore,
      send: server1.makeSend('dahmi', 'dev-d2'),
      firstDelayMs: 60_000,
      providers: async () => [dahmiRevProvider],
    });
    await dahmiRevRunner.manualRefresh(['teamx']);
    dahmiRevRunner.flush();
    await new Promise((r) => setTimeout(r, 30));

    await mishalRunner.pullNow?.();
    const mishalTimeline = await mishalStore.timeline('manga', { limit: 20 });
    expect(mishalTimeline.events.some((e) => e.work === 'ext:magic emperor' && e.number === 600)).toBe(true);
    expect(mishalNotified.some((e) => e.work === 'ext:magic emperor' && e.number === 600)).toBe(true);

    // Server 2 outsider sees ZERO events from Server 1
    const outsiderRunner = startLatestRunner({
      store: outsiderStore,
      send: server2.makeSend('outsider', 'dev-o'),
      firstDelayMs: 60_000,
      providers: async () => [],
    });
    await outsiderRunner.pullNow?.();
    expect((await outsiderStore.timeline('manga', { limit: 20 })).events).toHaveLength(0);

    mishalRunner.stop();
    dahmiRunner.stop();
    dahmiRevRunner.stop();
    outsiderRunner.stop();
  });
});
