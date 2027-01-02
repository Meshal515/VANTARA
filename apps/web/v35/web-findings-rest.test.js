import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

// بقية بنود v35 بعد إثباتها من الكود (23 ديسمبر 2026)
const works = vi.hoisted(() => ({ browse: null, version: 0, catalog: null }));
vi.mock('./works.js', async (original) => ({ ...await original(), available: () => true, browse: (a) => works.browse(a), browseLive: (a) => works.browse(a), sourcesVersion: () => works.version, mergeWorkPages: (x) => x }));
vi.mock('../lib/update-engine.js', () => ({ timeline: vi.fn() }));
vi.mock('../lib/manga-alias-store.js', async (original) => ({ ...await original(), loadAliases: async () => {} }));
vi.mock('../lib/anime-meta.js', async (original) => ({ ...await original(), discoverAnime: vi.fn(), searchAnimeBatch: async (t) => t.map(() => []) }));
// وجوه الأنواع من AniList: طلب حقيقي من اختبار كان يرد بعد انتهائه ويُسقط المجموعة على جهاز متصل
vi.mock('../lib/anime-genre-art.js', async (original) => ({ ...await original(), loadGenreArt: async () => ({}) }));
vi.mock('../lib/cinema-meta.js', async (original) => ({ ...await original(), catalog: (...a) => works.catalog(...a), search: async (q) => (q === '1917' ? [{ id: 'tt8579674', type: 'movie', title: '1917', year: 2019, poster: 'p' }] : []) }));
import { timeline } from '../lib/update-engine.js';
import { discoverAnime } from '../lib/anime-meta.js';
import { createMangaBanner } from './shell/manga-banner.js';
import { createUpdates } from './shell/updates.js';
import { createWorkPage } from './shell/work-page.js';
import { createAnimeDiscover } from './anime-discover.js';
import { mountMangaSourceSections } from './latest-hub.js';
import { mountTimeline } from './updates-view.js';
import { createReaderChapter } from './reader/chapter.js';
import { usageLedgerOf } from './usage-ledger.js';
import { createCinemaDiscover } from './cinema/discover.js';
import { encodeAnimated } from './media-encode.js';
import { resolveSourceIdentity } from './source-identity.js';

let document; let window; let disk; let clock;
const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
beforeEach(() => {
  ({ document, window } = parseHTML('<html><body><div id="hero"><div id="heroAmb"></div><div id="heroTrack"></div><div id="heroCopy"></div></div><section id="discover"><div id="discoverGrid"></div><button id="discoverMore"></button></section><section id="detail"></section><section id="animeCollection"></section><div id="animeDiscover"></div><div id="host"></div></body></html>'));
  disk = new Map(); clock = 1000;
  vi.stubGlobal('document', document); vi.stubGlobal('window', Object.assign(window, { scrollTo() {} }));
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)), removeItem: (k) => disk.delete(k) });
  vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('Image', function () { return document.createElement('img'); });
  timeline.mockReset(); discoverAnime.mockReset();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
/** سياق وحدة: ما لا يعنيه الاختبار دالة فارغة. */
const ctxOf = (own) => new Proxy(own, { get: (t, k) => (k in t ? t[k] : () => undefined) });

describe('بنر المانجا على سحب نظام الحركة', () => {
  const make = () => {
    const openWork = vi.fn();
    const state = { heroItems: [1, 2, 3, 4, 5].map((id) => ({ id, genres: [], title: `W${id}` })), heroIndex: 0, heroTimer: null };
    const q = (id) => document.getElementById(id);
    const banner = createMangaBanner({ STATUS_AR: {}, el, genreAr: (g) => g, libraryEntry: () => null, mountImage: async () => null, openWork, titleOf: (w) => w.title, currentPage: () => 'home', q, root: { dataset: { section: 'manga' } }, state });
    q('heroTrack').append(...state.heroItems.map((w, i) => banner.heroCoverNode(w, i)));
    banner.bindHero(); banner.heroPosition(false);
    const fire = (type, x, wait) => { const e = document.createEvent('Event'); e.initEvent(type, true, true); Object.defineProperties(e, { clientX: { value: x }, timeStamp: { value: (clock += wait) } }); q('heroTrack').dispatchEvent(e); };
    return { state, fire, openWork, end: () => clearInterval(state.heroTimer) };
  };

  it('جوال متعثّر يسلّم النزول والرفع بلا حركة: السحبة تقلب', () => {
    const b = make();
    b.fire('pointerdown', 200, 0); b.fire('pointerup', 330, 350);
    expect(b.state.heroIndex).toBe(1);
    b.end();
  });

  // كانت المسافة تعدّ الأغلفة، فلفّة عادية تقفز غلافًا وتقف على الذي بعده (بلاغ المالك، 2 يناير 2027): سحبة واحدة غلاف واحد مهما طالت
  it('سحبة طويلة تقلب غلافًا واحدًا، والقصيرة البطيئة ترجع، والتمرير الرأسي (cancel) لا يقلب', () => {
    const b = make();
    b.fire('pointerdown', 50, 0); b.fire('pointermove', 180, 400); b.fire('pointerup', 306, 400);
    expect(b.state.heroIndex).toBe(1);
    b.fire('pointerdown', 200, 100); b.fire('pointermove', 180, 400); b.fire('pointerup', 175, 400);
    expect(b.state.heroIndex).toBe(1);
    b.fire('pointerdown', 200, 100); b.fire('pointermove', 280, 400); b.fire('pointercancel', 280, 10);
    expect(b.state.heroIndex).toBe(1);
    b.end();
  });

  it('لا يلف وحده بعد لمسة لم تقلبه: اللف بلمستك فقط (قرار المالك، 30 ديسمبر 2026)', () => {
    vi.useFakeTimers();
    const b = make();
    b.fire('pointerdown', 200, 0); b.fire('pointerup', 200, 100);
    vi.advanceTimersByTime(60_000);
    expect(b.state.heroIndex).toBe(0);
    b.end();
  });
});

it('الدفتر يتبع الحساب: زمن الأول لا يُرسل باسم الثاني، ويُرسل له حين يعود', () => {
  let who = 'a'; const sent = [];
  const ledger = usageLedgerOf({ sync: { serverId: 's', enqueue: (_op, p) => sent.push([who, p.seriesRef, p.activeMs]) }, account: () => who, scope: 'manga' });
  ledger().add('w1', 'usage.work', { seriesRef: 'w1' }, 60_000);
  who = 'b';
  ledger().add('w2', 'usage.work', { seriesRef: 'w2' }, 30_000); ledger().leave();
  expect(sent).toEqual([['b', 'w2', 30_000]]);
  who = 'a'; ledger();
  expect(sent.at(-1)).toEqual(['a', 'w1', 60_000]);
  ledger().add('w1', 'usage.work', { seriesRef: 'w1' }, 5000);
  who = 'b'; ledger.leave(); // أُغلق المشغّل بعد التبديل: دفتر الأول لا يُرسل
  expect(sent).toHaveLength(2);
});

it('WP-01: كلمة كُتبت في بحث عمل لا تفلتر فصول العمل الذي فُتح بعده', async () => {
  const state = { current: { id: 'a', _chapters: [] }, detailLook: 'webtoon' };
  disk.set('vantara.appearance.v1', JSON.stringify({ style: { manga: 'webtoon' }, accent: {} }));
  const q = (id) => document.getElementById(id);
  const page = createWorkPage(ctxOf({ el, q, state, root: document.body, unbindMangaDepth() {}, unifiedLook: () => false, currentPage: () => 'detail' }));
  page.mountDetail();
  const old = q('chapterSearch');
  expect(old).not.toBeNull();
  old.value = '120'; old.oninput();
  page.mountDetail(); // فُتح عمل آخر
  await tick(180);
  expect(state.chapterQuery).toBe('');
});

it('SHU-03: إضافة أُزيلت أثناء تحميل الكتالوج أو بعده: يُعاد من أوله بلا أعمالها', async () => {
  works.version = 0; const pages = [];
  const state = { catalog: [], catalogPage: 0, catalogHasNext: true, discoverQuery: '', home: {} };
  const view = createUpdates(ctxOf({ el, q: (id) => document.getElementById(id), root: document.body, state, skeletonCards: () => [], renderGrid: (g, items) => g.replaceChildren(...items.map((w) => el('b', '', w.id))), uniqueById: (x) => x }));
  works.browse = async ({ page }) => { pages.push(page); const was = works.version; if (pages.length === 1) works.version = 1; return { page, hasNextPage: true, items: [{ id: `v${was}p${page}` }] }; };
  await view.loadMoreDiscover(); await tick(10);
  expect(state.catalog.map((w) => w.id)).toEqual(['v1p1']);
  works.version = 2;
  await view.loadMoreDiscover();
  expect(state.catalog.map((w) => w.id)).toEqual(['v2p1']);
});

it('SHU-09: مصادر حساب بُدّل أثناء الانتظار لا تُرسل لمحرك الحساب الجديد', async () => {
  const asked = []; let give;
  const ctx = ctxOf({ el, q: (id) => document.getElementById(id), state: {}, root: document.body, latestRunnerRef: { manualRefresh: async () => asked.push('old') }, orderedSafeMangaSources: () => new Promise((r) => { give = r; }) });
  const run = createUpdates(ctx).timelineOptions('manga', () => true).onRefresh();
  ctx.latestRunnerRef = { manualRefresh: async () => asked.push('new') };
  give([{ id: 'x' }]); await run;
  expect(asked).toEqual([]);
});

describe('آخر التحديثات', () => {
  const event = (id, cover = '/a.jpg') => ({ id, work: 'w', section: 'manga', title: 'W', kind: 'chapter', number: Number(id), at: Date.now() + Number(id), publishedAt: Date.now(), cover, sources: [{ s: '3asq' }] });
  const page = (events, next = null) => ({ events, next, snapshotAt: Date.now() });
  const image = (src) => { const n = el('img'); n.setAttribute('src', src); return n; };

  it('TL-06: غلاف ميت يُستبدل حين يصل غيره، والسليم لا يُمس', async () => {
    const host = document.getElementById('host');
    timeline.mockResolvedValueOnce(page([event('1')])).mockResolvedValueOnce(page([event('2', '/b.jpg')])).mockResolvedValueOnce(page([event('3', '/c.jpg')]));
    const api = mountTimeline(host, { section: 'manga', el, open() {}, empty: () => el('p'), image });
    await vi.waitFor(() => expect(host.querySelector('.up-art img')).not.toBeNull());
    const set = (n, width) => Object.defineProperties(n, { complete: { value: true }, naturalWidth: { value: width } });
    set(host.querySelector('.up-art img'), 0);
    await api.refresh();
    expect([...host.querySelectorAll('.up-art img')].map((n) => n.getAttribute('src'))).toEqual(['/b.jpg']);
    set(host.querySelector('.up-art img'), 200);
    await api.refresh();
    expect([...host.querySelectorAll('.up-art img')].map((n) => n.getAttribute('src'))).toEqual(['/b.jpg']);
    api.dispose();
  });

  it('TL-10: قائمة لا تُرى لا تجلب صفحات أقدم', async () => {
    let cross; let shown = true;
    vi.stubGlobal('IntersectionObserver', class { constructor(cb) { cross = () => cb([{ isIntersecting: true }]); } observe() {} disconnect() {} });
    timeline.mockResolvedValue(page([event('1')], 'older'));
    const api = mountTimeline(document.getElementById('host'), { section: 'manga', el, open() {}, empty: () => el('p'), image, visible: () => shown });
    await tick(20);
    shown = false; const before = timeline.mock.calls.length;
    cross(); await tick(20);
    expect(timeline.mock.calls.length).toBe(before);
    api.dispose();
  });
});

describe('اكتشف الأنمي', () => {
  const make = () => {
    const ranks = [];
    const discover = createAnimeDiscover({ q: (id) => document.getElementById(id), el, button: (c, h, f) => { const b = el('button', c); b.innerHTML = h; b.onclick = f; return b; }, genreAr: (g) => g, genres: [['Action', 0]], image: () => el('img'), posterCard: (m, o) => { ranks.push(o.rankInline); return el('i', 'poster', String(m.id)); }, openSheet() {}, closeSheet() {}, showPage() {}, toast() {}, trending: () => [] });
    return { discover, ranks };
  };
  const ids = (sel) => [...document.querySelectorAll(`${sel} .poster`)].map((n) => n.textContent);

  it('AD-09: عمل تكرر بين صفحتين يظهر مرة', async () => {
    const pages = [[1, 2], [2, 3]];
    discoverAnime.mockImplementation(async ({ page }) => ({ items: pages[page - 1].map((id) => ({ id })), hasNext: page < 2 }));
    let more; vi.stubGlobal('IntersectionObserver', class { constructor(cb) { more = () => cb([{ isIntersecting: true }]); } observe() {} disconnect() {} });
    const { discover } = make();
    discover.openCollection({ kind: 'genre', genre: 'Action' }); await tick(10);
    more(); await tick(10);
    expect(ids('#animeCollection')).toEqual(['1', '2', '3']);
  });

  it('AD-08: عمر الرف من تحميله: التنقل ذهابًا وإيابًا لا يبقيه حيًا بلا نهاية', async () => {
    discoverAnime.mockResolvedValue({ items: [{ id: 1 }], hasNext: false });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T10:00:00Z') });
    const { discover } = make();
    const tab = (i) => document.querySelectorAll('#animeCollection .ac-tab')[i].click();
    discover.openCollection({ kind: 'genre', genre: 'Action' }); await tick(10);
    for (const min of [3, 6]) { vi.setSystemTime(new Date(Date.UTC(2026, 11, 10, 10, min))); tab(1); await tick(10); tab(0); await tick(10); }
    // «الكل» حُمّل، و«مسلسلات» حُمّل، ثم انتهى عمر «الكل» عند الدقيقة السادسة فأُعيد
    expect(discoverAnime.mock.calls.length).toBe(3);
  });

  it('AD-07: قائمة الموسم الماضي لا تُعرض باسم الموسم الجديد', async () => {
    discoverAnime.mockImplementation(async (f) => ({ items: [{ id: `${f.season}${f.year ?? f.seasonYear}` }], hasNext: false }));
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 23, 59) });
    const { discover } = make();
    discover.openCollection({ kind: 'season', title: 'هذا الموسم' }); await tick(10);
    const old = ids('#animeCollection');
    vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
    discover.openCollection({ kind: 'season', title: 'هذا الموسم' }); await tick(10);
    expect(ids('#animeCollection')).not.toEqual(old);
  });

  it('AD-05: شاشة أُعيد بناؤها تعرض البحث السابق، لا خمولًا', async () => {
    discoverAnime.mockResolvedValue({ items: [{ id: 7 }], hasNext: false });
    const { discover } = make();
    discover.open({ query: 'frieren' }); await tick(10);
    document.getElementById('animeDiscover').replaceChildren();
    discover.show(); await tick(10);
    expect(document.querySelector('#animeDiscover input').value).toBe('frieren');
    expect(ids('#animeDiscover')).toEqual(['7']);
  });
});

it('RD-04: صورة فُكّت بعد فتح فصل آخر لا تطلب ترجمته', async () => {
  let decoded; const translated = [];
  vi.stubGlobal('Image', class { constructor() { const img = document.createElement('img'); img.naturalWidth = 8; img.naturalHeight = 9; img.decode = () => new Promise((r) => { decoded = r; }); return img; } });
  const state = { token: 1 }; const inner = { tl: { onImage: (s) => translated.push(s) }, nativeAnchoring: true, scroll: document.body };
  const chapter = createReaderChapter(ctxOf({ ...inner, scheduler: { request: async () => 'img:x', bump() {}, forget() {} }, imageKey: () => 'k', readerTogetherSection: () => ({ state }), settings: {}, stallRecorder: null, sharedPages: { get: () => null } }));
  const frame = el('div'); document.body.append(frame);
  const run = chapter.loadSlot({ row: { sourceId: 's' }, pages: [{}], slots: [{ page: {}, frame, loaded: false }] }, 0, 0);
  await tick(5); state.token = 2; decoded(); await run;
  expect(translated).toEqual([]);
});

it('HUB-07: مصدر أُزيل تختفي بطاقته', async () => {
  let list = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const host = document.getElementById('host');
  const api = mountMangaSourceSections(host, { el, open() {}, runner: { running: true, getCachedSourceFeeds: async () => new Map() }, getSources: async () => list, visible: () => true });
  await tick(10);
  list = [{ id: 'b', name: 'B' }]; await api.syncSources();
  expect([...host.querySelectorAll('[data-source-id]')].map((n) => n.dataset.sourceId)).toEqual(['b']);
  api.destroy();
});

it('I6-26: فيلم عنوانه رقم («1917») يأخذ هويته، وعنوان عربي بسنة لا', async () => {
  const addon = { contentTypes: ['movie'] };
  expect((await resolveSourceIdentity({ title: '1917', type: 'movie', year: 2019 }, addon))?.id).toBe('tt8579674');
  expect(await resolveSourceIdentity({ title: 'فيلم الرعب 1917', type: 'movie' }, addon)).toBe(null);
});

it('I6-40: عمل مكرر داخل صفحة واحدة من كتالوج السينما يظهر مرة', async () => {
  works.catalog = async (_t, _id, { skip }) => (skip ? [] : [{ id: 'tt1' }, { id: 'tt1' }, { id: 'tt2' }]);
  const view = createCinemaDiscover(ctxOf({ el, button: (c, h, f) => { const b = el('button', c); b.onclick = f; return b; }, posterCard: (m) => el('i', 'poster', m.id), state: { discover: { token: 0, list: null } }, gridWatchers: new Set() }));
  const host = document.getElementById('host');
  vi.stubGlobal('innerHeight', 800);
  view.showList(host, { title: 'T', type: 'movie', id: 'top' });
  await vi.waitFor(() => expect(host.querySelectorAll('.poster').length).toBeGreaterThan(1));
  expect([...host.querySelectorAll('.poster')].map((n) => n.textContent)).toEqual(['tt1', 'tt2']);
});

it('I6-43: صورة متحركة تالفة تُحرَّر موارد فكها', async () => {
  const close = vi.fn();
  vi.stubGlobal('ImageDecoder', class { static isTypeSupported = async () => true; tracks = { ready: Promise.resolve() }; completed = Promise.reject(new Error('corrupt')); close = close; });
  await expect(encodeAnimated(new Blob(['x']), 'image/gif', { sw: 10, sh: 10 }, 'avatar')).rejects.toThrow('corrupt');
  expect(close).toHaveBeenCalledTimes(1);
});

it('RD-10: تخزين رفض الموضع مرة يُعاد بالمحاولة التالية، لا بعد نصف دقيقة', () => {
  const chapter = createReaderChapter(ctxOf({ POS_KEY: 'pos', keyOf: () => 'k', readerTogetherSection: () => ({ state: {} }), settings: {} }));
  const seg = { row: { sourceId: 's' }, pages: [1, 2], current: 1, furthest: 1 };
  const save = localStorage.setItem; localStorage.setItem = () => { throw new Error('full'); };
  chapter.writePosition(seg);
  localStorage.setItem = save;
  chapter.writePosition(seg);
  expect(JSON.parse(disk.get('pos') ?? '{}').k?.page).toBe(1);
});

it('WP-05: غلاف متأخر لعمل غادرته لا يفتح بوابة انتقال العمل الجديد', async () => {
  const images = []; let recovered; const ready = vi.fn();
  vi.stubGlobal('Image', function () { const n = document.createElement('img'); images.push(n); return n; });
  document.getElementById('detail').innerHTML = ['detailTitle', 'detailTopTitle', 'detailGenres', 'description', 'moreToggle', 'detailCover'].map((id) => `<div id="${id}"></div>`).join('');
  const state = { current: { id: 'a' } };
  const page = createWorkPage(ctxOf({ el, state, STATUS_AR: {}, q: (id) => document.getElementById(id), titleOf: () => 'T', clean: () => 'قصة', unique: (x) => x, genreAr: (g) => g, currentPage: () => 'detail', workShown: () => true, workReady: ready, artStore: { failed() {} }, art: new Map([['a', { cover: 'data:image/png,x' }]]), mountImage: () => new Promise((r) => { recovered = r; }) }));
  page.renderDetail({ id: 'a', description: 'x' });
  images[0].onerror();
  state.current = { id: 'b' }; recovered(null); await tick(5);
  expect(ready).not.toHaveBeenCalled();
});
