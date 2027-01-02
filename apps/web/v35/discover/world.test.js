import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewsPage, sharpCover } from './news.js';
import { createSearchPage } from './search.js';
import { createDiscoverWorld, oncePerShow } from './world.js';
import { createEnglishPage } from './english.js';
import { reelFrames, reelPose } from './pick.js';
import { CLEAN_RULES } from '../../lib/adult-filter.js';

vi.mock('../../lib/anime-art.js', () => ({ loadAnimeArt: async () => null, askAnimeLogo: async () => null }));
vi.mock('../depth.js', () => ({ mountDepth: () => () => {} }));
const net = vi.hoisted(() => ({ search: null, related: async () => null, browse: async () => ({ items: [], hasNext: false }) }));
vi.mock('../../lib/discover-feed.js', async (orig) => ({ ...await orig(), loadFeed: async () => JSON.parse(localStorage.getItem('vantara.discover.feed.v1')), searchAll: (...a) => net.search(...a), related: (...a) => net.related(...a), browse: (...a) => net.browse(...a) }));

const mem = new Map();
const { document, Event } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  document, Event, localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), clear: () => mem.clear() },
  getComputedStyle: () => ({ opacity: '1', transform: 'none', objectPosition: '50% 50%', fontSize: '16px', borderTopLeftRadius: '0px' }),
  Image: class { set src(v) { this._s = v; this.naturalWidth = 200; this.naturalHeight = 300; queueMicrotask(() => this.onload?.()); } get src() { return this._s; } },
  scrollTo: () => {}, scrollBy: () => {}, scrollY: 0, innerHeight: 800, innerWidth: 1280, requestAnimationFrame: (f) => setTimeout(f, 0),
});
// linkedom بلا تخطيط: المستطيلات صفر، فالوصل يختصر نفسه ويبقى السلوك
if (!Object.getPrototypeOf(document.createElement('div')).getBoundingClientRect) Object.getPrototypeOf(Object.getPrototypeOf(document.createElement('div'))).getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });

const item = (kind, n, o = {}) => ({ kind, ref: kind === 'manga' ? `ext:m${n}` : `${kind}:${n}`, n, title: `${kind} ${n}`, names: {}, synonyms: [], cover: 'data:,', small: 'data:,', wide: 'data:,', logo: null, genres: ['Action'], score: 8, year: 2020, form: 'مسلسل', count: null, status: null, popularity: 10, text: '', ...o });
const many = (kind, from, n) => Array.from({ length: n }, (_, i) => item(kind, from + i));
const el = (tag, cls, t) => { const n = document.createElement(tag); if (cls) n.className = cls; if (t !== undefined) n.textContent = t; return n; };

function setup() {
  document.body.innerHTML = '<div id="discover"><div id="worldDiscover"></div></div><div id="search"><div id="worldSearch"></div></div><section id="discoverList"></section><section id="discoverPick"></section><section id="discoverNews"></section>';
  let page = 'discover';
  const recent = [];
  const ctx = {
    el, root: document.body, glyph: () => '<svg></svg>', q: (id) => document.getElementById(id), sync: {}, genreAr: (g) => g, showPage: (id) => { page = id; }, currentPage: () => page, goBack: vi.fn(),
    openSheet: vi.fn(), closeSheet: vi.fn(), haptic: () => {}, openItem: vi.fn(), inList: () => false, toggleList: vi.fn(), openUpdates: vi.fn(), account: () => 'u', addonRuntime: async () => { throw new Error('none'); },
    recent: { list: () => recent, remember: (t) => recent.push(t), clear: () => { recent.length = 0; } }, owned: () => new Set(['anime:1']), seeds: () => [], updates: () => [], random: () => 0.3,
  };
  return { ctx, world: createDiscoverWorld(ctx), page: () => page, root: document.getElementById('worldDiscover') };
}
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('vantara.discover.feed.v1', JSON.stringify({ v: 1, rules: CLEAN_RULES, at: Date.now(), aTrend: many('anime', 1, 8), aTop: many('anime', 20, 8), aired: many('anime', 40, 4).map((x) => ({ ...x, unit: 3, at: Date.now() })), mTrend: many('manga', 1, 8), mTop: many('manga', 20, 8), movies: many('cinema', 1, 6), series: [], topMovies: many('cinema', 20, 6), topSeries: [], faces: {} }));
});

describe('«إنجليزي فقط» (المالك، 2 يناير 2027)', () => {
  const work = (n, o = {}) => ({ id: `ext:w${n}`, title: { english: `Work ${n}` }, coverImage: { extraLarge: 'data:,', large: 'data:,' }, countryOfOrigin: n % 2 ? 'KR' : 'JP', genres: ['Action'], chapters: n * 10, status: 'RELEASING', popularity: 100 - n, _work: { key: `w${n}` }, ...o });
  function page(list, state = { sources: true, busy: false, done: true }) {
    document.body.innerHTML = '<section id="discoverEnglish"></section>';
    const wants = [], ctx = { el, glyph: () => '<svg></svg>', q: (id) => document.getElementById(id), genreAr: (g) => g, currentPage: () => 'discoverEnglish', showPage() {}, goBack() {}, openItem: vi.fn(), read: vi.fn(), inList: () => false, toggleList: vi.fn(), addSource: vi.fn(), works: () => list, want: (n) => wants.push(n), state: () => state };
    return { ctx, wants, ui: createEnglishPage(ctx), root: document.getElementById('discoverEnglish') };
  }
  it('بابه في «اكتشف» داخل المانجا و«الكل» وحدهما، بين آخر التحديثات والتصنيفات', async () => {
    const { world, root, ctx } = setup();
    ctx.englishCard = null;
    world.destroy();
    for (const [w, shown] of [['all', true], ['manga', true], ['anime', false], ['cinema', false]]) {
      localStorage.setItem('vantara.discover.world.v1', w);
      const s = setup(); s.ctx.englishCard = () => el('section', 'dw-sec dw-eng-sec');
      const again = createDiscoverWorld(s.ctx); again.show();
      const kinds = [...s.root.querySelectorAll('.dw-body > .dw-sec')].map((n) => n.className);
      const at = kinds.findIndex((c) => c.includes('dw-eng-sec'));
      expect(at >= 0).toBe(shown);
      if (shown) expect(at).toBeLessThan(kinds.findIndex((c) => c.includes('dw-genres')));
      again.destroy(); s.world.destroy();
    }
    expect(root).toBeTruthy();
  });
  // كان الباب يختفي حتى يكتمل أربعة أعمال: «حدثت ومالقيت انجليزي فقط» (المالك، 2 يناير 2027)
  it('الباب ظاهر من أول يوم، ولو لم يكتمل فحص عمل واحد', () => {
    for (const list of [[], [work(1)], [work(1), work(2), work(3), work(4)]]) expect(page(list).ui.card().textContent).toContain('إنجليزي فقط');
  });
  it('صفحته تقول ما يجري: كم فُحص، أو أن مصادرك العربية لا ترد، أو أن لا عمل يناسبه', () => {
    const state = { sources: true, busy: true, done: false, checked: 0, unsure: 0 }, { ui, root } = page([], state);
    ui.open(); const said = () => root.querySelector('.dw-eng-foot').textContent;
    expect(said()).toContain('نراجع الأعمال الآن'); expect(said()).not.toContain('حتى الآن');
    state.checked = 12; ui.paint(); expect(said()).toContain('حتى الآن');
    state.unsure = 9; ui.paint(); expect(said()).toContain('مصادرك العربية لا ترد');
    Object.assign(state, { unsure: 0, busy: false, done: true }); ui.paint(); expect(said()).toContain('لا عمل يناسب');
  });
  it('البطل أولًا ثم البقية بالأكثر قراءة، والنوع يرشّح، و«اقرأ» يبدأ القراءة', () => {
    const { ui, root, ctx } = page([work(3), work(1), work(2), work(4)]);
    ui.open();
    expect(root.querySelector('.dw-eng-hero-t').textContent).toBe('Work 1');
    expect([...root.querySelectorAll('.dw-grid .dw-t')].map((n) => n.textContent)).toEqual(['Work 2', 'Work 3', 'Work 4']);
    root.querySelector('.dw-btn--go').click();
    expect(ctx.read.mock.calls[0][0].id).toBe('ext:w1');
    [...root.querySelectorAll('.dw-eng-kind')].find((n) => n.textContent === 'مانجا').click();
    expect([root.querySelector('.dw-eng-hero-t').textContent, ...[...root.querySelectorAll('.dw-grid .dw-t')].map((n) => n.textContent)]).toEqual(['Work 2', 'Work 4']);
    expect([...root.querySelectorAll('.dw-eng-kind')].filter((n) => !n.hidden).map((n) => n.textContent)).toEqual(['الكل', 'مانهوا', 'مانجا']);
  });
  it('ما يكتمل فحصه وأنت في الصفحة يدخل في آخرها، فلا يتحرك ما تحت إصبعك', () => {
    const list = [work(5), work(6), work(7), work(8)], { ui, root } = page(list);
    ui.open();
    const before = [...root.querySelectorAll('.dw-grid .dw-po')];
    list.push(work(1));
    ui.paint();
    const now = [...root.querySelectorAll('.dw-grid .dw-po')];
    expect(now.slice(0, before.length)).toEqual(before);
    expect(now.at(-1).textContent).toContain('Work 1');
  });
  it('بلا مصدر إنجليزي: يقول ذلك ومعه بابه، ولا «نراجع» بلا نهاية', () => {
    const { ui, root, ctx } = page([], { sources: false, busy: false, done: false });
    ui.open();
    expect(root.querySelector('.dw-note strong').textContent).toBe('لا مصدر إنجليزي عندك');
    root.querySelector('.dw-note .dw-btn').click();
    expect(ctx.addSource).toHaveBeenCalled();
  });
});

describe('«اكتشف» الواحد', () => {
  it('شريط الصور للكمبيوتر فقط حتى بعد تدوير الجوال، ويزول مستمعه مع الصفحة', async () => {
    const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', () => mq);
    try {
      const { world, root } = setup();
      world.show();
      const film = () => root.querySelectorAll('.dw-film img').length;
      await vi.waitFor(() => expect(root.querySelector('.dw-text')).toBeTruthy());
      expect(film()).toBe(0);
      const change = mq.addEventListener.mock.calls.find(([name]) => name === 'change')[1];
      mq.matches = true; change();
      expect(film()).toBeGreaterThan(0);
      mq.matches = false; change();
      expect(film()).toBe(0);
      world.destroy();
      expect(mq.removeEventListener).toHaveBeenCalledWith('change', change);
    } finally { vi.unstubAllGlobals(); }
  });

  it('المحفوظ يرسم الصفحة فورًا، وتبديل العالم يبدّل المشهد والمقاطع في الصفحة نفسها', async () => {
    const { world, root, page } = setup();
    world.show();
    expect(root.querySelectorAll('.dw-door').length).toBe(10);
    root.querySelector('.dw-worlds [data-v=manga]').click();
    expect(page()).toBe('discover');
    expect(root.dataset.world).toBe('manga');
    await vi.waitFor(() => expect(root.querySelector('.dw-scene').dataset.kind).toBe('manga'));
    expect(localStorage.getItem('vantara.discover.world.v1')).toBe('manga');
  });
  // شبكة بطيئة: كان المشهد هيكلًا بلا كلمة حتى تنزل صورته الكبيرة كاملة
  it('الاسم والأزرار قبل الصورة: صورة لا تصل لا تؤخر الكلام', async () => {
    const Loads = globalThis.Image;
    globalThis.Image = class { set src(v) { this._s = v; } get src() { return this._s; } };
    try {
      const feed = JSON.parse(localStorage.getItem('vantara.discover.feed.v1'));
      const slow = (x) => ({ ...x, cover: `https://slow/${x.ref}/c.jpg`, wide: `https://slow/${x.ref}/w.jpg`, small: `https://slow/${x.ref}/s.jpg` });
      for (const k of Object.keys(feed)) if (Array.isArray(feed[k])) feed[k] = feed[k].map(slow);
      localStorage.setItem('vantara.discover.feed.v1', JSON.stringify(feed));
      const { world, root } = setup();
      world.show();
      await vi.waitFor(() => expect(root.querySelector('.dw-scene .dw-text')).not.toBe(null), { timeout: 2500 });
      expect(root.querySelector('.dw-scene .is-boot')).toBe(null);
      expect(root.querySelector('.dw-scene button')).not.toBe(null);
    } finally {
      globalThis.Image = Loads;
    }
  });
  it('صورة مشهد فشلت لا تبقى سوداء تحت الاسم: يُجرَّب غلافه', async () => {
    const feed = JSON.parse(localStorage.getItem('vantara.discover.feed.v1'));
    for (const k of Object.keys(feed)) if (Array.isArray(feed[k])) feed[k] = feed[k].map((x) => ({ ...x, wide: null, cover: `https://dead/${x.ref}.jpg`, small: `https://ok/${x.ref}.jpg` }));
    localStorage.setItem('vantara.discover.feed.v1', JSON.stringify(feed));
    const { world, root } = setup();
    world.show();
    await vi.waitFor(() => expect(root.querySelector('.dw-scene .dw-full, .dw-scene .dw-book')).not.toBe(null), { timeout: 2500 });
    const pic = root.querySelector('.dw-scene .dw-full, .dw-scene .dw-book');
    expect(pic.src).toContain('https://dead/');
    pic.dispatchEvent(new Event('error'));
    expect(pic.src).toContain('https://ok/');
  });
  it('زيارة ثانية بلا بيانات جديدة لا تعيد بناء الصفحة', () => {
    const { world, root } = setup();
    world.show();
    const first = root.querySelector('.dw-genres');
    world.show();
    expect(root.querySelector('.dw-genres')).toBe(first);
  });
  // تغيّر مقصود (المالك، 31 ديسمبر 2026): كان البحث يفتح على «الكل» دائمًا، وصار يفتح على القسم الذي أنت فيه، ولا صفحة فارغة
  it('البحث صفحة وحده يفتح على القسم الذي أنت فيه، وقبل الكتابة عشرة بترتيبها وأبواب التصنيف', () => {
    const { ctx, world, root, page } = setup();
    ctx.browse = vi.fn();
    const search = createSearchPage(ctx);
    ctx.openSearch = () => search.open({ focus: false, world: world.state().world });
    world.show();
    expect(root.querySelector('input')).toBeNull();
    root.querySelector('.dw-worlds [data-v=anime]').click();
    root.querySelector('.dw-find-open').click();
    expect(page()).toBe('search');
    expect(search.state().world).toBe('anime');
    const ten = () => [...document.querySelectorAll('#worldSearch .dw-ten-b')];
    expect(ten().length).toBeGreaterThanOrEqual(8);
    expect(ten().every((n) => n.dataset.kind === 'anime')).toBe(true);
    for (const w of ['manga', 'cinema', 'all']) {
      document.querySelector(`#worldSearch .dw-worlds [data-v=${w}]`).click();
      expect(ten().length, w).toBeGreaterThanOrEqual(8);
      expect(new Set(ten().map((n) => n.dataset.kind)).size, w).toBe(w === 'all' ? 3 : 1);
    }
    document.querySelector('#worldSearch .dw-worlds [data-v=manga]').click();
    document.querySelector('#worldSearch .dw-ask-b').click();
    expect(ctx.browse.mock.calls[0][0].world).toBe('manga');
  });
  // رحلة المحاكي (31 ديسمبر 2026): كل إعادة صامتة فشلت مثل ما قبلها كانت تستبدل الرسالة وزرها تحت الإصبع فتضيع لمسته
  it('إعادة صامتة تفشل مثل التي قبلها: «تعذّر البحث» وزرها يبقيان العنصر نفسه', async () => {
    vi.useFakeTimers();
    try {
      const { ctx } = setup();
      let asked = 0;
      net.search = async (_q, o) => { asked += 1; for (const w of ['anime', 'manga', 'cinema']) o.onWorld(w, null); };
      const search = createSearchPage(ctx);
      search.open({ focus: false, world: 'manga', query: 'solo leveling' });
      await vi.advanceTimersByTimeAsync(1500);
      const button = document.querySelector('#worldSearch .dw-note button'), before = asked;
      expect(button?.textContent).toContain('أعد المحاولة');
      ctx.showPage('search');
      await vi.advanceTimersByTimeAsync(9000);
      expect(asked).toBeGreaterThan(before);
      expect(document.querySelector('#worldSearch .dw-note button')).toBe(button);
    } finally { vi.useRealTimers(); }
  });
  it('العمل في قسم آخر: النتائج تقول أين هو ولمسة تنقلك إليه', async () => {
    const { ctx } = setup();
    ctx.browse = vi.fn();
    net.search = async (q, { onWorld }) => { onWorld('anime', [item('anime', 77)]); onWorld('manga', []); onWorld('cinema', []); };
    const search = createSearchPage(ctx);
    search.open({ focus: false, world: 'manga' });
    const input = document.querySelector('#worldSearch input');
    input.value = 'anime 77';
    input.dispatchEvent(new Event('input'));
    const door = () => [...document.querySelectorAll('#worldSearch .dw-ask-b')].find((b) => /أنمي/.test(b.textContent));
    await vi.waitFor(() => expect(document.querySelector('#worldSearch .dw-note') && door()).toBeTruthy());
    door().click();
    expect(search.state().world).toBe('anime');
    expect(document.querySelector('#worldSearch').textContent).toContain('anime 77');
  });
  it('تخزين الجهاز ممتلئ: «اختر لي» يدور ويهبط، والزر لا يبقى مقفلًا', async () => {
    document.documentElement.dataset.motion = 'off';
    const { world } = setup();
    world.show();
    const write = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
      world.pick('anime');
      const page = document.getElementById('discoverPick');
      await vi.waitFor(() => expect(page.dataset.state).toBe('landed'));
      const first = page.querySelector('.dw-name').textContent;
      page.querySelector('.dw-pick-copy .dw-side:last-child').click();
      await vi.waitFor(() => { expect(page.dataset.state).toBe('landed'); expect(page.querySelector('.dw-name').textContent).not.toBe(first); });
    } finally { localStorage.setItem = write; delete document.documentElement.dataset.motion; }
  });
  it('نتيجة استعلام قديم لا تكتب فوق الجديد، وأقرب نتيجة أول ما يُرى', async () => {
    vi.useFakeTimers();
    const { ctx } = setup();
    const search = createSearchPage(ctx);
    search.open({ focus: false });
    const calls = [];
    net.search = (q, o) => { calls.push([q, o]); return new Promise(() => {}); };
    const root = document.getElementById('worldSearch');
    const input = root.querySelector('.dw-input');
    const type = async (t) => { input.value = t; input.dispatchEvent(new Event('input')); await vi.advanceTimersByTimeAsync(400); };
    await type('one'); await type('two');
    expect(calls.map(([q]) => q)).toEqual(['one', 'two']);
    calls[0][1].onWorld('anime', [item('anime', 900, { title: 'STALE' })]);
    for (const w of ['anime', 'manga', 'cinema']) calls[1][1].onWorld(w, w === 'anime' ? [item('anime', 901, { title: 'two', popularity: 90000 })] : []);
    expect(root.querySelector('.dw-results').firstElementChild.textContent).toContain('two');
    expect(root.textContent).not.toContain('STALE');
    vi.useRealTimers();
  });
  it('عمل من مصدرك يطابق اسم البحث: يأتي بترتيبه، لا يختفي خلف «الكل» في آخر القائمة', async () => {
    const { ctx } = setup();
    ctx.sourceManga = async () => [item('manga', 950, { title: 'Hidden Work', work: { title: { english: 'Hidden Work' } }, names: undefined, synonyms: undefined, score: null, popularity: undefined })];
    const search = createSearchPage(ctx);
    search.open({ focus: false });
    net.search = async (_q, o) => { o.onWorld('anime', []); o.onWorld('manga', many('manga', 900, 9)); o.onWorld('cinema', []); };
    const root = document.getElementById('worldSearch'), input = root.querySelector('.dw-input');
    input.value = 'hidden work'; input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(root.querySelector('.dw-results').textContent).toContain('Hidden Work'), { timeout: 2000 });
    search.destroy();
  });
  it('نتائج مصادرك تظهر مع أول مصدر يرد، لا بعد أبطئها، وAniList لم يرد أصلًا', async () => {
    const { ctx } = setup();
    ctx.sourceManga = (_q, _alive, onPart) => { onPart([item('manga', 950, { title: 'Hidden Work', work: { title: { english: 'Hidden Work' } } })]); return new Promise(() => {}); }; // مصدر ثانٍ معلّق
    ctx.currentPage = () => 'search';
    const search = createSearchPage(ctx);
    search.open({ world: 'manga', focus: false });
    net.search = () => new Promise(() => {});
    const root = document.getElementById('worldSearch'), input = root.querySelector('.dw-input');
    input.value = 'hidden work'; input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(root.querySelector('.dw-results').textContent).toContain('Hidden Work'), { timeout: 2000 });
    search.destroy();
  });
  // «أعمال مصادرك وحدها» (المالك، 2 يناير 2027): بطاقات AniList كانت تظهر في البحث وتُفتح على «لا فصول»
  it('عمل يعرفه AniList ولا تعرفه مصادرك لا يظهر، ولا لحظة قبل أن ترد', async () => {
    const { ctx } = setup();
    let finish;
    ctx.sourceManga = () => new Promise((r) => { finish = r; });
    ctx.currentPage = () => 'search';
    const search = createSearchPage(ctx);
    search.open({ world: 'manga', focus: false });
    net.search = async (_q, o) => { o.onWorld('anime', []); o.onWorld('manga', [item('manga', 950, { title: 'Hidden Work' }), item('manga', 960, { title: 'Hidden Elsewhere' })]); o.onWorld('cinema', []); };
    const root = document.getElementById('worldSearch'), input = root.querySelector('.dw-input'), said = () => root.querySelector('.dw-results').textContent;
    input.value = 'hidden'; input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 30));
    expect(said()).not.toContain('Hidden');
    finish([item('manga', 950, { title: 'Hidden Work', work: { title: { english: 'Hidden Work' } } })]);
    await vi.waitFor(() => expect(said()).toContain('Hidden Work'), { timeout: 2000 });
    expect(said()).not.toContain('Hidden Elsewhere');
    search.destroy();
  });
  // «نبحث ويجي بكل بساطة. هل في وسوم؟» (المالك، 2 يناير 2027): الوسم كان في بطاقات المانجا وضاع في صفحة البحث الواحدة
  it('عمل لا نسخة عربية له يقول «إنجليزي» بعد أن ترد مصادرك كلها، والعربي بلا وسم', async () => {
    const { ctx } = setup();
    let finish;
    const found = (n, title, foreignLang) => item('manga', n, { title, names: undefined, synonyms: undefined, score: null, work: { title: { english: title }, foreignLang } });
    ctx.sourceManga = (_q, _alive, onPart) => { onPart([found(950, 'Hidden Work', 'إنجليزي'), found(951, 'Hidden Work Two', 'إنجليزي')]); return new Promise((r) => { finish = r; }); };
    ctx.currentPage = () => 'search';
    const search = createSearchPage(ctx);
    search.open({ world: 'manga', focus: false });
    net.search = async (_q, o) => { for (const w of ['anime', 'manga', 'cinema']) o.onWorld(w, []); };
    const root = document.getElementById('worldSearch'), input = root.querySelector('.dw-input');
    const langs = () => Object.fromEntries([...root.querySelectorAll('.dw-results .dw-best-b, .dw-results .dw-po')].map((n) => [n.querySelector('.dw-best-t, .dw-t').textContent, n.querySelector('.dw-lang')?.textContent ?? null]));
    input.value = 'hidden work'; input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(Object.keys(langs())).toHaveLength(2), { timeout: 2000 });
    expect(langs()).toEqual({ 'Hidden Work': null, 'Hidden Work Two': null }); // مصدر عربي لم يرد بعد
    finish([found(950, 'Hidden Work', 'إنجليزي'), found(951, 'Hidden Work Two', null)]);
    await vi.waitFor(() => expect(langs()).toEqual({ 'Hidden Work': 'إنجليزي', 'Hidden Work Two': null }), { timeout: 2000 });
    search.destroy();
  });
  // لقطة المالك (31 ديسمبر 2026): Awaking بدل Awakening، والاتصال سليم، وقيل له «تعذّر البحث، تحقّق من الاتصال»
  it('مصادرك سُئلت ولا شيء بهذا الاسم وAniList رفض: «لم نجد» لا «تعذّر»، ومعها أقرب اسم يعرفه الجهاز، ولمسته تبحث به', async () => {
    const { ctx } = setup(), asked = [];
    ctx.sourceManga = async () => [];
    ctx.knownNames = () => ['Solo Leveling', 'Awakening', 'Infinite Awakening', 'One Piece'];
    ctx.currentPage = () => 'search';
    const search = createSearchPage(ctx);
    search.open({ world: 'manga', focus: false });
    net.search = async (q, o) => { asked.push(q); o.onWorld('anime', null); o.onWorld('manga', q === 'Awakening' ? [item('manga', 950, { title: 'Awakening' })] : null); o.onWorld('cinema', []); };
    const root = document.getElementById('worldSearch'), input = root.querySelector('.dw-input'), out = () => root.querySelector('.dw-results');
    input.value = 'Awaking'; input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(out().textContent).toContain('هل تقصد'), { timeout: 2000 });
    expect([out().textContent.includes('تعذّر'), out().textContent.includes('لم نجد «Awaking»')]).toEqual([false, true]);
    const guess = [...out().querySelectorAll('.dw-ask-b')].filter((b) => /Awakening/.test(b.textContent));
    expect(guess.map((b) => b.textContent)).toEqual(['Awakening', 'Infinite Awakening']);
    guess[0].click();
    await vi.waitFor(() => expect(asked.at(-1)).toBe('Awakening'), { timeout: 2000 });
    expect(input.value).toBe('Awakening');
    search.destroy();
  });
  // رحلة المحاكي (31 ديسمبر 2026): AniList رفض، فبقي هيكل فارغ حتى 20 ثانية، ومصادره لم تُسأل
  it('AniList لا يرد: ما عند مصادرك يظهر فورًا، وبعد 8 ثوانٍ يُقال «تعذّر» بزره، وإن وصل متأخرًا ظهر وحده', async () => {
    vi.useFakeTimers();
    const { ctx } = setup();
    ctx.currentPage = () => 'search';
    ctx.sourceManga = async () => [item('manga', 950, { title: 'Hidden Work', work: { title: { english: 'Hidden Work' } }, names: undefined, synonyms: undefined, score: null, popularity: undefined })];
    const search = createSearchPage(ctx);
    search.open({ focus: false });
    let answer;
    net.search = (_q, o) => { answer = o.onWorld; o.onWorld('cinema', []); return new Promise(() => {}); };
    const root = document.getElementById('worldSearch'), input = root.querySelector('.dw-input'), said = () => root.querySelector('.dw-results').textContent;
    input.value = 'hidden work'; input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(700);
    expect([said().includes('Hidden Work'), said().includes('تعذّر')]).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(8000);
    expect([said().includes('Hidden Work'), said().includes('تعذّر البحث هنا الآن')]).toEqual([true, true]);
    answer('anime', [item('anime', 901, { title: 'Hidden Anime' })]);
    expect([said().includes('Hidden Work'), said().includes('Hidden Anime'), said().includes('تعذّر')]).toEqual([true, true, false]);
    search.destroy();
    vi.useRealTimers();
  });
  it('بحث باسم معروف من خارج الصفحة («اقرأ المانجا»): الحقل مكتوب والنتائج تُطلب، لا صفحة فارغة', async () => {
    const { ctx } = setup(), asked = [];
    net.search = async (q, o) => { asked.push(q); for (const w of ['anime', 'manga', 'cinema']) o.onWorld(w, w === 'manga' ? [item('manga', 77, { title: 'Berserk' })] : []); };
    const search = createSearchPage(ctx);
    search.open({ query: 'Berserk', world: 'manga', focus: false });
    const root = document.getElementById('worldSearch');
    await vi.waitFor(() => expect(root.querySelector('.dw-results').textContent).toContain('Berserk'), { timeout: 2000 });
    expect([asked, root.querySelector('.dw-input').value, search.state().world]).toEqual([['Berserk'], 'Berserk', 'manga']);
    search.destroy();
  });
  it('التصنيف يفتح صفحته، والعالم يتبدّل داخلها بلا مغادرة', async () => {
    const asked = [];
    net.browse = async (spec) => { asked.push(spec.world); return { items: many(spec.world === 'all' ? 'anime' : spec.world, 1, 5), hasNext: false }; };
    const { world, root, page } = setup();
    world.show();
    root.querySelector('.dw-door').click();
    expect(page()).toBe('discoverList');
    document.querySelector('#discoverList .dw-names [data-v=cinema]').click();
    await new Promise((r) => setTimeout(r));
    expect(asked).toEqual(['all', 'cinema']);
    expect([...document.querySelectorAll('#discoverList [data-ref]')].every((n) => n.dataset.kind === 'cinema')).toBe(true);
    expect(page()).toBe('discoverList');
  });
  it('«اختر لي» يهبط على عمل ليس في مكتبتك، ولا يعيده في المرة التالية', async () => {
    document.documentElement.dataset.motion = 'off';
    const { world, page } = setup();
    world.show();
    world.pick('anime');
    expect(page()).toBe('discoverPick');
    const landed = async () => { await vi.waitFor(() => expect(document.getElementById('discoverPick').dataset.state).toBe('landed')); return document.querySelector('#discoverPick .dw-name').textContent; };
    const a = await landed();
    expect(a).not.toBe('anime 1');
    document.querySelector('.dw-pick-copy .dw-side:last-child').click();
    const b = await landed();
    expect(b).not.toBe(a);
    delete document.documentElement.dataset.motion;
  });
  it('لا نتائج: يقولها، ويعطي «ابحث في الكل» والرائج، لا صفحة فارغة. وبلا شبكة يقول غير ذلك', async () => {
    const { ctx } = setup();
    const search = createSearchPage(ctx);
    search.open({ focus: false });
    const root = document.getElementById('worldSearch');
    const ask = async (reply) => { net.search = async (_q, o) => { for (const w of ['anime', 'manga', 'cinema']) o.onWorld(w, reply); }; const i = root.querySelector('.dw-input'); i.value = `q${Math.random()}`; i.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 340)); };
    await ask([]);
    expect(root.textContent).toContain('لم نجد');
    root.querySelector('.dw-worlds [data-v=cinema]').click();
    expect(root.querySelector('.dw-note').textContent).toContain('ابحث في الكل');
    expect(root.querySelectorAll('.dw-hot-b').length).toBeGreaterThan(3);
    await ask(null);
    expect(root.textContent).toContain('تعذّر البحث');
    expect(root.textContent).not.toContain('لم نجد');
  });
  it('«آخر التحديثات»: صفحة واحدة تبدّل القسم في مكانها، ولا يبقى خط القسم السابق يعمل', () => {
    const { ctx, page } = setup();
    const asked = [];
    ctx.wakeLatest = () => {};
    ctx.timelineOptions = (section, visible) => { asked.push([section, visible]); return { section, el, visible, empty: () => el('div'), open: () => {} }; };
    const news = createNewsPage(ctx);
    news.open('cinema');
    expect(page()).toBe('discoverNews');
    document.querySelector('#discoverNews [data-v=anime]').click();
    expect(asked.map(([s]) => s)).toEqual(['cinema', 'anime']);
    expect(asked[0][1]()).toBe(false);
    expect(asked[1][1]()).toBe(true);
    expect(document.querySelectorAll('.dw-newsline').length).toBe(1);
    news.destroy();
    expect(sharpCover('https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx1.png')).toContain('/cover/large/');
    expect(sharpCover('https://x.test/a.jpg')).toBe('https://x.test/a.jpg');
  });
  it('العجلة: الأوسط مواجه وكامل، والبعيد مخفي، وكل غلاف ينتهي في مكانه', () => {
    expect(reelPose(0)).toMatchObject({ opacity: 1 });
    expect(reelPose(0).transform).toContain('rotateY(0.0deg)');
    expect(reelPose(3).opacity).toBe(0);
    expect(reelFrames(18, 18).at(-1)).toEqual(reelPose(0));
    expect(reelFrames(0, 18)[0]).toEqual(reelPose(0));
  });
});

// مقطع المالك (31 ديسمبر 2026): Black Clover 2017 و2026 متتاليان في البنر بالصورة نفسها
it('البنر: عمل واحد لكل سلسلة ولكل صورة، والأعمال المختلفة تبقى', () => {
  const x = (title, wide, kind = 'anime') => ({ title, wide, kind });
  const list = [x('Black Clover', 'a'), x('Black Clover Season 2', 'b'), x('Attack on Titan: The Final Season', 'c'), x('Attack on Titan', 'd'), x('Re:ZERO', 'e'), x('Rent-a-Girlfriend', 'f'), x('Other', 'a'), x('Black Clover', null, 'manga'), x('86', 'g'), x('91 Days', 'h')];
  expect(oncePerShow(list).map((w) => `${w.kind}:${w.title}`)).toEqual(['anime:Black Clover', 'anime:Attack on Titan: The Final Season', 'anime:Re:ZERO', 'anime:Rent-a-Girlfriend', 'manga:Black Clover', 'anime:86', 'anime:91 Days']);
});

it('نتائج تتبدل: ما بقي في مكانه لا يُمس، وما نزل أو دخل يظهر حيث هو ولا يمشي', async () => {
  const { createParts } = await import('./parts.js');
  const { document } = parseHTML('<body><div id="r"></div></body>'), root = document.getElementById('r'), ran = [];
  const at = (key, top) => { const n = document.createElement('p'); n.dataset.join = key; n.getBoundingClientRect = () => ({ left: 0, top, width: 100, bottom: top + 40 }); n.animate = (frames) => { ran.push([key, frames]); return { cancel() {}, addEventListener() {} }; }; return n; };
  vi.stubGlobal('innerHeight', 800); vi.stubGlobal('document', document); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const parts = createParts({ el: (t) => document.createElement(t), glyph: () => '', genreAr: (g) => g });
  root.append(at('head:a', 100), at('head:b', 200));
  parts.join(root, () => root.replaceChildren(at('head:a', 100), at('best', 200), at('head:b', 500), at('far', 2000)));
  expect(ran.map(([k]) => k)).toEqual(['best', 'head:b']);
  expect(JSON.stringify(ran)).not.toMatch(/transform|translate|scale/);
  vi.unstubAllGlobals();
});

describe('مجلد من مجموعة كتالوجات', () => {
  const catalogs = [['action', 'Action'], ['detective', 'Detective']].map(([id, name]) => ({ type: 'series', id, name, extra: [{ name: 'skip' }] }));
  const metas = (id, from, n) => Array.from({ length: n }, (_, i) => ({ id: `tt${id === 'action' ? 1 : 2}00${String(from + i).padStart(4, '0')}`, type: 'series', name: `${id} ${from + i}`, poster: 'https://p.example/a.jpg' }));
  const open = async (over = {}, installed = catalogs) => {
    const s = setup(), asked = [];
    s.ctx.addonRuntime = async () => ({ ready: Promise.resolve(), registry: { list: () => [{ key: 'https://c.example|anime', name: 'Catalogs', protocol: 'stremio', enabled: true, catalogs: installed }] }, adapter: () => ({ catalog: async ({ id, extra }) => { asked.push(`${id}:${extra.skip ?? 0}`); return metas(id, Number(extra.skip ?? 0), extra.skip ? 3 : 20); } }) });
    const parts = catalogs.map((c) => ({ addonKey: 'https://c.example|anime', type: c.type, id: c.id, world: 'cinema', title: c.name }));
    s.world.catalog({ world: 'cinema', title: 'anime', note: 'نجم', art: { src: 'blob:mine' }, set: { id: 'a', view: 'rows', all: true, parts, ...over } });
    const page = document.getElementById('discoverList'), wait = () => new Promise((r) => setTimeout(r, 20));
    await wait();
    return { ...s, asked, page, wait, tabs: () => [...page.querySelectorAll('.dw-set-names .dw-n')], titles: () => [...page.querySelectorAll('.dw-grid [data-ref]')].map((n) => /(?:action|detective) \d+/.exec(n.textContent)?.[0]) };
  };
  it('صفوفًا: كل كتالوج باسمه وأعماله تحت صورته، و«الكل» يفتح قائمته كاملة بصفحاتها، والرجوع إلى الصفوف لا يطلبها ثانية', async () => {
    const m = await open();
    expect([m.page.querySelector('h1').textContent, m.page.querySelector('.dw-why').textContent, m.tabs().map((b) => b.textContent)]).toEqual(['anime', 'نجم', ['الكل', 'Action', 'Detective']]);
    const shelves = () => [...m.page.querySelectorAll('.dw-shelf')];
    expect(shelves().map((s) => [s.querySelector('h2').textContent, s.querySelectorAll('.dw-po:not(.dw-sk)').length])).toEqual([['Action', 20], ['Detective', 20]]);
    expect(m.asked).toEqual(['action:0', 'detective:0']);
    shelves()[1].querySelector('.dw-more').onclick();
    await m.wait();
    expect(m.tabs()[2].classList.contains('on')).toBe(true);
    // الصفحة الثانية تُطلب بعدد ما أرسلته الإضافة
    expect(m.asked.slice(2)).toEqual(['detective:0', 'detective:20']);
    expect(new Set(m.titles()).size).toBe(23);
    const before = m.asked.length;
    m.tabs()[0].onclick();
    await m.wait();
    expect([shelves().length, m.asked.length]).toEqual([2, before]);
    m.world.destroy();
  });
  it('تبويبات: «الكل» قائمة واحدة من الكتالوجين بالتناوب، وبلا «الكل» يبدأ من أول كتالوج', async () => {
    const m = await open({ view: 'tabs' });
    expect(m.titles().slice(0, 4).map((t) => t.split(' ')[0])).toEqual(['action', 'detective', 'action', 'detective']);
    m.world.destroy();
    const one = await open({ view: 'tabs', all: false });
    expect(one.tabs().map((b) => [b.textContent, b.classList.contains('on')])).toEqual([['Action', true], ['Detective', false]]);
    expect(one.titles().every((t) => t.startsWith('action'))).toBe(true);
    one.world.destroy();
  });
  it('إضافة حُذف منها كتالوج: صفه يقول ذلك، وجاره كما هو', async () => {
    const m = await open({}, catalogs.slice(0, 1));
    const [first, second] = m.page.querySelectorAll('.dw-shelf');
    expect([first.querySelectorAll('.dw-po:not(.dw-sk)').length, second.textContent]).toEqual([20, expect.stringContaining('إضافته غير مثبّتة أو موقوفة')]);
    m.world.destroy();
  });
});

it('قائمة تعذّرت صفحتها الأولى: الإعادة تطلب الأولى نفسها، لا الثانية فتضيع عشرون عملًا', async () => {
  const s = setup(), asked = [];
  net.browse = async (spec, page) => { asked.push(page); if (asked.length === 1) throw new Error('offline'); return { items: many('anime', 900, 6), hasNext: false }; };
  try {
    s.world.catalog({ world: 'anime', genre: 'Horror', title: 'رعب' });
    const page = document.getElementById('discoverList');
    await vi.waitFor(() => expect(page.textContent).toContain('المصدر مزدحم الآن'));
    [...page.querySelectorAll('.dw-note button')].find((b) => b.textContent === 'أعد الآن').onclick();
    await vi.waitFor(() => expect(page.querySelectorAll('.dw-grid [data-ref]').length).toBeGreaterThan(3));
    expect(asked).toEqual([1, 1]);
  } finally { net.browse = async () => ({ items: [], hasNext: false }); s.world.destroy(); }
});

it('أول عمل في كل عالم آخر صورته مطلوبة قبل أن يُضغط عالمه، على الجوال كذلك', async () => {
  const asked = new Set(), Real = globalThis.Image;
  globalThis.Image = class extends Real { set src(v) { asked.add(v); super.src = v; } get src() { return super.src; } };
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  // روابط لم يطلبها اختبار قبله: المطلوب مرة لا يُطلب ثانية
  const feed = JSON.parse(localStorage.getItem('vantara.discover.feed.v1'));
  for (const items of Object.values(feed)) if (Array.isArray(items)) for (const x of items) { if (x.wide) x.wide = `https://img.test/w/${x.ref}`; x.cover = `https://img.test/c/${x.ref}`; }
  localStorage.setItem('vantara.discover.feed.v1', JSON.stringify(feed));
  try {
    localStorage.setItem('vantara.discover.world.v1', 'manga'); // عالم وحده: «الكل» يخلط الأنواع فيحمّلها أصلًا
    const { world, root } = setup();
    world.show();
    await vi.waitFor(() => expect(root.querySelector('.dw-text')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 60));
    const before = new Set(asked);
    for (const k of ['cinema', 'anime']) {
      root.querySelector(`.dw-worlds [data-v=${k}]`).click();
      const scene = root.querySelector('.dw-scene');
      await vi.waitFor(() => expect(scene.dataset.kind).toBe(k));
      const ref = [...scene.querySelectorAll('.dw-text')].find((n) => !n.inert)?.dataset.ref;
      const srcs = [...scene.querySelectorAll('.dw-shot img')].map((n) => n.getAttribute('src'));
      expect(ref, k).toBeTruthy();
      expect(srcs.some((src) => before.has(src)), `${k}: ${srcs.join()}`).toBe(true);
    }
    world.destroy();
  } finally { globalThis.Image = Real; vi.unstubAllGlobals(); }
});

it('صورة لم تصل بعد: طبقتها منتظرة لا سوداء، وتزول العلامة حين تصل', async () => {
  const { world, root } = setup();
  world.show();
  const scene = root.querySelector('.dw-scene');
  await vi.waitFor(() => expect(scene.querySelectorAll('.dw-shot').length).toBeGreaterThan(0));
  const shot = scene.querySelector('.dw-shot'), pic = shot.querySelector('.dw-full, .dw-book');
  expect(shot.classList.contains('is-waiting')).toBe(true);
  Object.defineProperty(pic, 'naturalWidth', { value: 320 });
  pic.dispatchEvent(new Event('load'));
  await vi.waitFor(() => expect(shot.classList.contains('is-waiting')).toBe(false));
  world.destroy();
});

it('لا يُسلّم أزرار اكتشف للعمل التالي قبل فك صورته ولا تبقى طبقة زائدة بعد تبديل العالم', async () => {
  const feed = JSON.parse(localStorage.getItem('vantara.discover.feed.v1'));
  for (const items of [feed.aTrend, feed.mTrend, feed.movies]) for (const x of items) x.wide = 'data:,' + x.kind;
  localStorage.setItem('vantara.discover.feed.v1', JSON.stringify(feed));
  const { world, root } = setup();
  world.show();
  const scene = root.querySelector('.dw-scene');
  await vi.waitFor(() => expect(scene.querySelectorAll('.dw-shot')).toHaveLength(3));
  const before = scene.dataset.kind;
  const pics = [...scene.querySelectorAll('.dw-shot img.dw-book, .dw-shot img.dw-full')];
  const key = new Event('keydown');
  key.key = 'ArrowLeft';
  scene.dispatchEvent(key);
  await Promise.resolve();
  expect(scene.dataset.kind).toBe(before);
  for (const pic of pics) {
    Object.defineProperty(pic, 'naturalWidth', { value: 320 });
    pic.dispatchEvent(new Event('load'));
  }
  await vi.waitFor(() => expect(scene.dataset.kind).not.toBe(before));
  root.querySelector('.dw-worlds [data-v=manga]').click();
  await vi.waitFor(() => expect(scene.dataset.kind).toBe('manga'));
  expect(scene.querySelector('.dw-btn--go').getAttribute('aria-label')).toBe('اقرأ');
  expect(scene.querySelectorAll('.dw-shot').length).toBeLessThanOrEqual(3);
  world.destroy();
});
