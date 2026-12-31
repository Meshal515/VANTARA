import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

// بنود v35 المتوسطة بعد إثباتها من الكود (23 ديسمبر 2026)
const works = vi.hoisted(() => ({ browse: null, live: null }));
vi.mock('./works.js', () => ({ available: () => true, sourcesVersion: () => 0, browse: (a) => works.browse(a), browseLive: (a, b, c) => (a.query ? works.live(a, b, c) : works.browse(a)), isAdult: (w) => Boolean(w.adult), canonicalEventWorks: () => null, mergeWorkPages: (x) => x, rankSearchWorks: () => [] }));
vi.mock('./motion.js', () => ({ stripIn() {}, pop() {}, progressFill: () => ({ kill() {} }), reduced: () => true, revealIn() {} }));
vi.mock('../lib/update-engine.js', () => ({ timeline: vi.fn() }));
vi.mock('../lib/manga-alias-store.js', async (original) => ({ ...await original(), loadAliases: async () => {} }));
import { timeline } from '../lib/update-engine.js';
import { createUpdates } from './shell/updates.js';
import { mountMangaSourceSections, orderUserSources, resolveSourceState } from './latest-hub.js';
import { mountTimeline } from './updates-view.js';
import { createCinemaHero } from './cinema/hero.js';
import { createCinemaHome } from './cinema/home.js';
import { createReaderChapter } from './reader/chapter.js';

let document; let window;
const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const later = () => { let done; let fail; const promise = new Promise((a, b) => { done = a; fail = b; }); return { promise, done, fail }; };
beforeEach(() => {
  ({ document, window } = parseHTML('<html><body><div id="root"><section id="discover"><button class="search-clear"></button><div id="discoverGrid"></div><button id="discoverMore"></button></section><section id="search"><button class="search-clear"></button><div id="searchIdle"></div><div id="searchGrid"></div><p id="searchCount"></p></section></div><div id="host"></div><div id="cinemaHome"></div></body></html>'));
  vi.stubGlobal('document', document); vi.stubGlobal('window', window);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('IntersectionObserver', undefined);
  timeline.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('الاستكشاف والبحث', () => {
  const setup = () => {
    const state = { catalog: [], catalogPage: 0, catalogHasNext: true, discoverQuery: '', home: {}, searches: [] };
    const ctx = { GENRES: [], el, emptyState: (host, o) => host.replaceChildren(el('p', 'empty', o.title)), renderGrid: (g, items) => g.replaceChildren(...items.map((w) => el('b', 'work', w.id))), showAddMangaSource: async () => false, showPage() {}, skeletonCards: (n) => Array.from({ length: n }, () => el('i', 'skeleton')), toast() {}, uniqueById: (x) => x, titleOf: (w) => w.id, genreAr: (g) => g, writeJson() {}, currentPage: () => 'discover', q: (id) => document.getElementById(id), root: document.getElementById('root'), searches: [], searchTerm: '', state };
    return { state, ctx, view: createUpdates(ctx), grid: document.getElementById('discoverGrid'), other: document.getElementById('searchGrid') };
  };

  it('SHU-02: الدخول والخروج السريع يطلب الصفحة مرة واحدة', async () => {
    const { view } = setup();
    const wait = later(); let asked = 0;
    works.browse = () => { asked += 1; return wait.promise; };
    const all = [view.loadMoreDiscover(), view.loadMoreDiscover(), view.loadMoreDiscover()];
    wait.done({ page: 1, hasNextPage: true, items: [{ id: 'a' }] });
    await Promise.all(all);
    expect(asked).toBe(1);
    works.browse = async () => { asked += 1; return { page: 2, hasNextPage: false, items: [{ id: 'b' }] }; };
    await view.loadMoreDiscover();
    expect(asked).toBe(2);
  });

  it('SHU-04: فشل الكتالوج وأنت تبحث لا يمسح نتائجك', async () => {
    const { view, state, grid } = setup();
    const wait = later(); works.browse = () => wait.promise;
    const run = view.loadMoreDiscover();
    state.discoverQuery = 'naruto'; grid.replaceChildren(el('b', 'work', 'naruto'));
    wait.fail(new Error('offline')); await run;
    expect(grid.textContent).toBe('naruto');
  });

  it('SHU-05: بحث صفحة البحث لا يترك شبكة الاستكشاف هياكل', async () => {
    const { view, grid, other } = setup();
    const answers = {}; works.live = ({ query }) => (answers[query] = later()).promise;
    view.discoverSearch('one'); await tick(420);
    view.debouncedSearch('two', { now: true }); await tick(20);
    answers.two.done({ items: [{ id: 'two!' }] }); answers.one.done({ items: [{ id: 'one!' }] }); await tick(20);
    expect(other.textContent).toBe('two!');
    expect(grid.textContent).toBe('one!');
  });

  it('SHU-06: كل النتائج محجوبة = «لا نتائج» بلا عدّاد، لا شبكة فارغة صامتة', async () => {
    const { view, other } = setup();
    works.live = async () => ({ items: [{ id: 'x', _work: { adult: true } }] });
    view.debouncedSearch('q', { now: true }); await tick(30);
    expect(other.textContent).toContain('لا نتائج');
    expect(document.getElementById('searchCount').hidden).toBe(true);
  });
});

describe('أقسام المصادر', () => {
  it('HUB-01: مصدر فشل تحديثه وعنده أعمال محفوظة يُعرض محفوظًا لا جديدًا', () => {
    expect(resolveSourceState({ status: 'error', items: [{}] }, { hydrated: true })).toBe('cached_stale');
    expect(resolveSourceState({ status: 'success', items: [{}] }, { hydrated: true })).toBe('success');
  });

  it('HUB-09: تفضيل محفوظ بشكل تالف لا يُسقط الأقسام', () => {
    const storage = { getItem: () => JSON.stringify({ pins: { mihon: 5 }, order: { mihon: { a: 1 } } }) };
    expect(orderUserSources([{ id: 'a', name: 'A' }], { storage, filterSafe: false })).toHaveLength(1);
  });

  const sections = (runner, getSources) => {
    const host = document.getElementById('host');
    return { host, api: mountMangaSourceSections(host, { el, open() {}, runner, getSources, visible: () => true }) };
  };
  const src = (id) => ({ id, name: id, lang: 'ar' });

  it('HUB-10: دورة رُفضت لا تترك المصدر ينبض للأبد', async () => {
    const { host, api } = sections({ running: false, getCachedSourceFeeds: async () => new Map(), manualRefresh: async () => { throw new Error('busy'); } }, async () => [src('a')]);
    await tick(20);
    expect(host.textContent).toContain('تعذّر جلب تحديثات هذا المصدر');
    api.destroy();
  });

  it('HUB-05: نداء ترتيب أقدم يصل متأخرًا لا يعيد الترتيب القديم', async () => {
    const first = later(); let n = 0;
    const { api } = sections({ running: true, getCachedSourceFeeds: async () => new Map() }, () => (n++ === 0 ? first.promise : Promise.resolve([src('new'), src('old')])));
    await api.syncSources();
    first.done([src('old'), src('new')]); await tick(10);
    expect(api.getSources().map((s) => s.id)).toEqual(['new', 'old']);
    api.destroy();
  });
});

describe('آخر التحديثات', () => {
  const event = (id) => ({ id, work: id, section: 'manga', title: id, kind: 'chapter', number: 1, at: Date.now(), publishedAt: Date.now(), cover: '/c.jpg', sources: [{ s: '3asq' }] });
  const page = (events, next = null) => ({ events, next, snapshotAt: Date.now() });

  it('TL-04: ما يبثّه المحرك أثناء التحديث اليدوي يُجلب بعده', async () => {
    const host = document.getElementById('host'); let push; const slow = later();
    timeline.mockResolvedValueOnce(page([event('1')])).mockImplementationOnce(() => slow.promise).mockResolvedValue(page([event('2'), event('1')]));
    const api = mountTimeline(host, { section: 'manga', el, open() {}, empty: () => el('p'), image: () => el('img'), subscribe: (fn) => { push = fn; return () => {}; } });
    await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
    const run = api.refresh(); await tick(5);
    push(); slow.done(page([event('1')])); await run; await tick(10);
    expect(timeline).toHaveBeenCalledTimes(3);
    api.dispose();
  });

  it('TL-09: لمسة قطعها إشعار، أو إصبعان، لا تطلق تحديثًا', async () => {
    const host = document.getElementById('host'); const onRefresh = vi.fn(async () => {});
    vi.stubGlobal('navigator', { maxTouchPoints: 5 }); window.ontouchstart = null; window.matchMedia = () => ({ matches: true });
    timeline.mockResolvedValue(page([event('1')]));
    const api = mountTimeline(host, { section: 'manga', el, open() {}, empty: () => el('p'), image: () => el('img'), onRefresh });
    await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
    const touch = (type, ...ys) => { const e = document.createEvent('Event'); e.initEvent(type, true, true); Object.defineProperty(e, 'touches', { value: ys.map((clientY) => ({ clientY })) }); host.dispatchEvent(e); };
    touch('touchstart', 0); touch('touchmove', 400); touch('touchcancel');
    touch('touchstart', 0); touch('touchmove', 400); touch('touchmove', 400, 80); touch('touchend');
    await tick(5);
    expect(onRefresh).not.toHaveBeenCalled();
    touch('touchstart', 0); touch('touchmove', 400); touch('touchend'); await tick(5);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    api.dispose();
  });
});

describe('السينما', () => {
  it('I6-39: خلفية تعذّرت وبديلها قادم لا تمحو الشريحة الظاهرة: السابقة تبقى تحتها حتى تصل', async () => {
    const made = [];
    const hero = createCinemaHero({ HERO_FULL_BLEED: false, HERO_SECONDS: 8, deps: { currentPage: () => 'home' }, el, facts: () => el('i'), titleMark: () => el('i'), openWork() {}, opener: (n) => n, inList: () => false, toast() {}, toggleList() {}, state: {}, button: (c) => el('button', c), genreAr: (g) => g, q: () => ({ hidden: false, classList: { contains: () => false } }), image: (_s, c) => { const n = el('img', c); made.push(n); return n; } });
    const box = hero.billboard([{ id: 'a', background: 'a' }, { id: 'b', background: 'b' }]); document.body.append(box);
    const fire = (n, type, more = {}) => { const e = document.createEvent('Event'); e.initEvent(type, true, true); for (const [k, value] of Object.entries(more)) Object.defineProperty(e, k, { value }); n.dispatchEvent(e); };
    const of = (src) => made[src === 'a' ? 0 : 1].parentElement;
    fire(made[0], 'load'); await tick(5);
    const stage = box.querySelector('.cn-bill-stage');
    fire(stage, 'pointerdown', { clientX: 100, timeStamp: 1000 }); fire(stage, 'pointermove', { clientX: 260, timeStamp: 1400 }); fire(stage, 'pointerup', { clientX: 260, timeStamp: 1900 });
    // تعذّرت صورة «ب» وبديلها في الطريق: «أ» ما زالت تُرى تحتها
    fire(made[1], 'error'); await tick(20);
    expect(of('b').classList.contains('flow-off')).toBe(false);
    expect(of('a').classList.contains('flow-off')).toBe(false);
    fire(made[1], 'load'); await tick(460);
    expect(of('a').classList.contains('flow-off')).toBe(true);
  });

  it('I6-44: قائمة تحديثات فارغة صحيحة تُفرغ الصف، والفشل يبقيه', async () => {
    const state = { updates: [{ work: 'cinema:tt1' }] };
    const home = createCinemaHome({ el, deps: { currentPage: () => 'home' }, state, q: (id) => document.getElementById(id) });
    timeline.mockResolvedValueOnce(null); await home.loadUpdates();
    expect(state.updates).toHaveLength(1);
    timeline.mockResolvedValueOnce(page0()); await home.loadUpdates();
    expect(state.updates).toEqual([]);
  });
  const page0 = () => ({ events: [], next: null });
});

describe('القارئ', () => {
  const reader = ({ request, alternates = () => [], pagesOf = async () => [] }) => {
    vi.stubGlobal('Image', class { constructor() { const img = document.createElement('img'); img.naturalWidth = 8; img.naturalHeight = 9; img.decode = async () => {}; return img; } });
    const state = { token: 1 };
    const inner = { tl: { onImage() {} }, nativeAnchoring: true, scroll: document.body, autoAlternates: alternates };
    const base = { ...inner, scheduler: { request, bump() {}, forget() {} }, imageKey: (row, i) => `${row.sourceId}#${i}`, readerTogetherSection: () => ({ state }), settings: {}, ctx: {}, tickActive() {}, reportScroll() {}, el, sharedPages: { get: () => null }, engine: {} };
    return createReaderChapter(new Proxy(base, { get: (t, k) => t[k] }));
  };
  const seg = (attached = true) => { const frame = el('div'); if (attached) document.body.append(frame); return { row: { sourceId: 's' }, pages: [{}], slots: [{ page: {}, frame, loaded: false }] }; };

  it('RD-09: صفحة تصل وفصلها خارج الشاشة تُوضع فعلًا، لا تُعدّ محمّلة وهي فارغة', async () => {
    const s = seg(false);
    await reader({ request: async () => 'img:x' }).loadSlot(s, 0, 0);
    expect(s.slots[0].loaded).toBe(true);
    expect(s.slots[0].frame.querySelectorAll('img')).toHaveLength(1);
  });

  it('RD-12: إعادة صفحة بعيدة تبقى بأولويتها، فلا تزاحم الصفحة التي تقرؤها', async () => {
    vi.useFakeTimers();
    try {
      const asked = []; let first = true;
      const r = reader({ request: async (_k, _p, priority) => { asked.push(priority); if (first) { first = false; throw new Error('blip'); } return 'img:x'; } });
      const run = r.loadSlot(seg(), 0, 3);
      await vi.advanceTimersByTimeAsync(1000); await run;
      expect(asked).toEqual([3, 3]);
    } finally { vi.useRealTimers(); }
  });
});
