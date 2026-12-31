import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * فتح عمل أنمي أو سينما (المالك، 31 ديسمبر 2026): ما في الذاكرة تُبنى به الصفحة قبل أن تُظهر، وما يصل بعد أن تكتمل ينتظر وصولها.
 * و«أكمل» انتقال واحد إلى ما يُفتح فوق العمل.
 */
const series = { id: 'tt0944947', type: 'series', title: 'Game of Thrones', year: 2011, rating: 9.2, description: 'Nine noble families.', poster: 'p.jpg', background: 'b.jpg', genres: ['Drama'],
  seasons: [{ n: 1, episodes: Array.from({ length: 10 }, (_, i) => ({ n: i + 1, title: `E${i + 1}`, released: 1 })) }] };
const gate = vi.hoisted(() => ({ resolve: null, wait: false }));
vi.mock('./motion.js', () => ({ pop() {}, progressFill() {}, reduced: () => true, pageIn() {}, revealIn() {}, stripIn() {} }));
vi.mock('../lib/cinema-meta.js', async (original) => ({ ...await original(), detail: async () => series, resolveWork: async () => { if (gate.wait) await new Promise((r) => { gate.resolve = r; }); return { work: series, certain: true }; }, search: async () => [], castPhotos: async () => new Map(), catalog: async () => [] }));
vi.mock('../lib/anime-engine.js', async (original) => ({ ...await original(), available: () => true, sources: async () => [], onNeedsHuman() {}, on: () => () => {}, searchStream: () => ({ done: new Promise(() => {}), cancel() {} }), prepare: async () => ({ session: 's', routes: [], done: false }), routes: async () => ({ routes: [], done: false }) }));
const { createCinema } = await import('./cinema.js');
const { createAnime } = await import('./anime.js');

let document, page, log, held;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
beforeEach(() => {
  gate.wait = false; gate.resolve = null;
  const dom = parseHTML('<html><body><main><section id="home" class="page active"></section><section id="cinema" class="page"><p>عمل سابق</p></section><section id="anime" class="page"></section></main><div id="sheet"></div></body></html>');
  document = dom.document; page = 'home'; log = []; held = null;
  vi.stubGlobal('window', dom.window); vi.stubGlobal('document', document);
  vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('Image', function () { return document.createElement('img'); });
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** `held`: قائمة ما ينتظر وصول الصفحة. null: لا شيء في الطريق فيُكتب فورًا. */
const depsOf = (extra = {}) => {
  const root = document.querySelector('main');
  return { root, q: (id) => document.getElementById(id), el, toast: vi.fn(), genreAr: (s) => s, sync: { user: null, rows: () => [], enqueue: vi.fn() }, closeSheet() {},
    openSheet: () => log.push('ورقة'), currentPage: () => page, readKv: async () => null, writeKv: async () => null,
    answerTap: () => new Promise((r) => setTimeout(() => r(true), 0)),
    showPage: (id, o) => { log.push([id, o.built ? 'مبنية' : 'فارغة', document.getElementById(id).textContent.includes('عمل سابق') ? 'فيها السابق' : 'نظيفة', o.under ? 'تحت' : 'وحدها'].join(' ')); page = id; held = []; },
    expectArrival() {}, motionActive: () => false, afterMotion: (_p, fn) => fn(), workReady: () => log.push('جاهزة'), workShown: () => Boolean(held), settleIn() {}, arriving: () => Boolean(held),
    whenStill: (_p, fn) => (held ? held.push(fn) : fn()), whenArrived: (_p, fn) => (held ? held.push(fn) : fn()), ...extra };
};
const calm = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0)); };
const arrive = () => { const list = held; held = null; for (const fn of list) fn(); };

describe('السينما', () => {
  it('تفاصيل عُرفت من لمسة أو فتحة سابقة: الصفحة كاملة قبل أن تُظهر، وبلا بقايا العمل السابق', async () => {
    const cinema = createCinema(depsOf());
    await cinema.openWork({ id: series.id, type: 'series', title: series.title, poster: 'p.jpg' });
    await calm();
    expect(log[0]).toBe('cinema مبنية نظيفة وحدها');
    expect(document.querySelector('#cinemaPlay')).not.toBeNull(); // لا هيكل ثم صفحة
  });

  it('تفاصيل تصل والصفحة في طريقها: لا يُعاد بناؤها حتى تصل، والجاهزية لا تنتظر الشبكة', async () => {
    gate.wait = true;
    const cinema = createCinema(depsOf());
    void cinema.openWork({ id: series.id, type: 'series', title: series.title, poster: 'p.jpg' });
    await calm();
    expect(log).toContain('جاهزة'); // تدخل بما عُرف، لا بعد 280ms
    const before = document.querySelector('#cinema').innerHTML;
    gate.resolve(); await calm();
    expect(document.querySelector('#cinema').innerHTML).toBe(before);
    arrive(); await calm();
    expect(document.querySelector('#cinemaPlay')).not.toBeNull();
    expect(document.querySelectorAll('.cn-ep')).toHaveLength(10); // وكل الحلقات، لا أول ثلاث وحدها
  });

  it('«أكمل»: الصفحة تُجهَّز تحت، وفتح التشغيل يُسلَّم للقشرة لا يُركَّب على دخولها', async () => {
    const over = [];
    const cinema = createCinema(depsOf({ openOver: (id, run, o) => over.push([id, run, o.covers]) }));
    await cinema.openWork({ id: series.id, type: 'series', title: series.title }, { playAt: { season: 1, episode: 2 } });
    await calm();
    expect(log[0]).toBe('cinema مبنية نظيفة تحت');
    expect(log).not.toContain('ورقة');
    expect(over.map(([id, , covers]) => [id, covers])).toEqual([['cinema', true]]);
    over[0][1]();
    expect(log).toContain('ورقة');
  });
});

describe('الأنمي', () => {
  const m = { id: 161645, title: 'The Apothecary Diaries', poster: 'https://img/cover.jpg', aired: 12, episodes: 12, duration: 24, _sourceCopy: true };
  it('ما عُرف يُبنى قبل الإظهار، والحلقات كلها موجودة بعد الوصول', async () => {
    const anime = createAnime(depsOf());
    await anime.openAnime(m);
    await calm();
    expect(log[0]).toBe('anime مبنية نظيفة وحدها');
    if (held) arrive();
    await calm();
    expect(document.querySelectorAll('#anime .an-er')).toHaveLength(12);
    anime.leaveDetail();
  });

  it('حلقة تُفتح لتُشغَّل: انتقال واحد إليها، والعمل تحتها', async () => {
    const over = [];
    const anime = createAnime(depsOf({ openOver: (id, run, o) => over.push([id, run, o.covers]) }));
    await anime.openAnime(m, { episode: 3, play: true });
    await calm();
    expect(log[0]).toBe('anime مبنية نظيفة تحت');
    expect(log).not.toContain('ورقة');
    expect(over.map(([id, , covers]) => [id, covers])).toEqual([['anime', true]]);
    anime.leaveDetail();
  });
});

describe('القشرة: ما يُفتح فوق العمل', () => {
  const shell = readFileSync(new URL('./shell.js', import.meta.url), 'utf8');
  const a = shell.indexOf('\n  function openOver('), src = shell.slice(a, shell.indexOf('\n  }\n', a) + 5);
  const setup = (cls = '') => {
    const out = [], timers = [];
    const sheet = { classList: { contains: (c) => cls.split(' ').includes(c) } };
    const held = { id: 'cinema', gate: { ready: () => out.push('بوابة') } };
    const openOver = new Function('q', 'whenArrived', 'later', 'finishPageMotion', 'COVERED_MS', 'held$', `let underneath = held$; ${src}; return { openOver, state: () => underneath };`)(
      (id) => (id === 'sheet' ? sheet : id), (_p, fn) => out.push('بعد الوصول') && fn(), (fn, ms) => timers.push([fn, ms]), () => out.push('حلّت بلا حركة'), 380, held);
    return { out, timers, ...openOver };
  };
  it('شاشة كاملة: تدخل وحدها، والعمل يحل تحتها وهي تغطي الشاشة', () => {
    const t = setup('show sheet-backdrop--full');
    t.openOver('cinema', () => t.out.push('التشغيل'), { covers: true });
    expect(t.out).toEqual(['التشغيل']); // لا صفحة تتحرك معها
    t.timers[0][0]();
    expect(t.out).toEqual(['التشغيل', 'حلّت بلا حركة', 'بوابة']);
    expect(t.state()).toBeNull();
  });
  it('ما لا يغطي الشاشة ينتظر وصول الصفحة', () => {
    const t = setup('show');
    t.openOver('cinema', () => t.out.push('ورقة صغيرة'), { covers: false });
    expect(t.out).toEqual(['بوابة', 'بعد الوصول', 'ورقة صغيرة']);
  });
});
