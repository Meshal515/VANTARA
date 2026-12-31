import { parseHTML } from 'linkedom';
import { featureSource } from '../test-support/feature-source.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// أنماط صفحة عمل السينما: الوظائف نفسها (التشغيل، المصادر، الحلقات، «شوهدت») والنمط يرتّب ويلبس فقط
const series = {
  id: 'tt0944947', type: 'series', title: 'Game of Thrones', year: 2011, rating: 9.2, description: 'Nine noble families.', poster: 'p.jpg', background: 'b.jpg', genres: ['Drama'],
  seasons: [1, 2, 3].map((n) => ({ n, episodes: [1, 2].map((e) => ({ n: e, title: `S${n}E${e}`, released: 1 })) })),
};
let fetched = series;
vi.mock('./motion.js', () => ({ pop() {}, progressFill() {}, reduced: () => true, revealIn() {}, stripIn() {} }));
vi.mock('../lib/cinema-meta.js', async (original) => ({ ...await original(), detail: async () => series, resolveWork: async () => ({ work: fetched, certain: true }), search: async () => [], castPhotos: async () => new Map(), catalog: async () => [] }));
vi.mock('../lib/anime-engine.js', async (original) => ({ ...await original(), available: () => false, sources: async () => [], onNeedsHuman() {}, on: () => () => {} }));
const { createCinema } = await import('./cinema.js');

let store;
beforeEach(() => {
  fetched = series;
  vi.useFakeTimers();
  const { window, document } = parseHTML('<html><body><main id="cinema"></main><div id="sheet"></div></body></html>');
  vi.stubGlobal('window', window); vi.stubGlobal('document', document);
  vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('Image', function () { return document.createElement('img'); });
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function open(style, work = series, extra = {}) {
  store.set('vantara.appearance.v1', JSON.stringify({ style: { cinema: style }, accent: {} }));
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const deps = { q: (id) => document.getElementById(id), el, toast: vi.fn(), showPage() {}, currentPage: () => 'cinema', openSheet() {}, closeSheet() {}, ...extra };
  const cinema = createCinema(deps);
  await cinema.openWork(work);
  await vi.advanceTimersByTimeAsync(1);
  return document.querySelector('.cn-detail');
}

it('الأساسي كما هو: زر المواسم وورقته، والحلقات بعد القصة', async () => {
  const page = await open('current');
  expect(page.dataset.style).toBe('current');
  expect(page.querySelector('.cn-season-btn')).not.toBeNull();
  expect(page.querySelector('.cn-seasons')).toBeNull();
  const kids = [...page.querySelector('#cinemaBody').children];
  expect(kids.indexOf(page.querySelector('.cn-about'))).toBeLessThan(kids.indexOf(page.querySelector('#cinemaEpisodes')));
});

it('الأنماط الثلاثة: زر واحد باسم الموسم يفتح قائمته (قاعدة التطبيق)، والحلقات بلقطاتها ثانيًا بعد التشغيل', async () => {
  for (const style of ['premiere', 'poster', 'marquee']) {
    const page = await open(style);
    expect(page.dataset.style).toBe(style);
    const eps = page.querySelector('#cinemaEpisodes');
    expect(eps.querySelector('.cn-seasons')).toBeNull();
    expect(eps.querySelector('.cn-season-btn').textContent).toContain('الموسم 1');
    const kids = [...page.querySelector('#cinemaBody').children];
    expect(kids.indexOf(eps)).toBeLessThan(kids.indexOf(page.querySelector('.cn-about')));
    expect(page.querySelector('#cinemaPlay')).not.toBeNull();
    // الحلقات بلقطاتها و«شوهدت» على كل حلقة في كل نمط
    expect(eps.querySelectorAll('.cn-ep-art img')).toHaveLength(2);
    expect(eps.querySelectorAll('.cn-ep-seen')).toHaveLength(2);
  }
  // العرض الأول: زر التشغيل لقطة بنصه الذي يحدّثه refreshMarks أولًا
  const still = (await open('premiere')).querySelector('#cinemaPlay.cn-look-still');
  expect(still.querySelector('span').textContent).toContain('الحلقة 1');
  expect(still.querySelector('.cn-still-art img')).not.toBeNull();
});

it('الملصق يضع ملصق العمل، والشريط العريض كريدت بما يُعرف فقط (الفيلم بمدته)', async () => {
  expect((await open('poster')).querySelector('.cn-look-poster img')).not.toBeNull();
  const credits = (await open('marquee')).querySelector('.cn-look-credits');
  expect([...credits.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['السنة', 'المواسم', 'IMDb']);
  const movie = { id: 'tt0816692', type: 'movie', title: 'Interstellar', year: 2014, runtime: '169 min', poster: 'p.jpg', _sourceCopy: { sourceId: 'x', url: '/i', title: 'Interstellar' } };
  const m = await open('marquee', movie);
  expect([...m.querySelectorAll('.cn-look-credits dt')].map((d) => d.textContent)).toEqual(['السنة', 'المدة']);
  expect(m.querySelector('.cn-seasons')).toBeNull();
});

it('قبل وصول العربي يُقرأ الأصل (قصة العمل وحلقاته) لا مربعات رمادية', async () => {
  fetched = { ...series, id: 'tt0000001', seasons: [{ n: 1, episodes: [{ n: 1, title: 'Winter', released: 1, overview: 'A lord rides north.' }] }] };
  // الخادم لم يردّ بعد
  const sync = { user: null, rows: () => [], row: () => null, enqueue() {}, translation: () => new Promise(() => {}) };
  const page = await open('current', fetched, { sync });
  const lines = [...page.querySelectorAll('[data-overview]')];
  expect(lines.map((line) => line.textContent)).toEqual(['Nine noble families.', 'A lord rides north.']);
});

it('«الموسم أولًا»: المواسم علب على رف، والمفتوحة بصورته وحقائقه، والاختيار يبدّل الفعل والحلقات ولا يعيد بناء الرف', async () => {
  const eps = (s, count) => Array.from({ length: count }, (_, i) => ({ n: i + 1, title: `S${s}E${i + 1}`, released: Date.UTC(2007 + s, 5, 1), thumb: `s${s}e${i + 1}.jpg` }));
  fetched = { ...series, id: 'tt0000002', seasons: [{ n: 1, episodes: eps(1, 2) }, { n: 2, episodes: eps(2, 11) }] };
  const page = await open('series', fetched);
  const host = page.querySelector('#cinemaEpisodes');
  const spines = [...page.querySelectorAll('.cn-sp')];
  const art = (i) => spines[i].querySelector('.cn-sp-pic').dataset.src, facts = (i) => spines[i].querySelector('.cn-sp-open small').textContent;
  const label = () => page.querySelector('#cinemaPlay span').textContent;
  expect(spines.map((c) => c.querySelector('.cn-sp-side').textContent)).toEqual(['الموسم الأول', 'الموسم الثاني']);
  expect(spines.map((c) => c.getAttribute('aria-label'))).toEqual(['الموسم الأول', 'الموسم الثاني']);
  expect(spines.map((c) => c.classList.contains('active'))).toEqual([true, false]);
  // كل علبة بصورة موسمها لا خلفية العمل، والاسم والفعل للمفتوحة
  expect([art(0), art(1)]).toEqual(['s1e1.jpg', 's2e1.jpg']);
  expect([facts(0), facts(1)]).toEqual(['حلقتان · 2008', '11 حلقة · 2009']);
  expect(label()).toBe('ابدأ الموسم');
  // الرف ثم الزر ثم الحلقات ثم القصة، والعلب وحدها تبدّل الموسم: لا قائمة منسدلة تكرر اسمه
  const kids = [...page.querySelector('#cinemaBody').children], at = (sel) => kids.indexOf(page.querySelector(sel));
  expect([at('.cn-sp-shelf'), at('#cinemaPlay'), at('#cinemaEpisodes'), at('.cn-about')]).toEqual([1, 2, 5, 6]);
  expect(page.querySelector('.cn-season-btn')).toBeNull();
  // آخر الموسم علبة الذي بعده
  expect(host.querySelector('.cn-sw-onward b').textContent).toBe('الموسم الثاني');

  host.querySelectorAll('.cn-ep-seen')[0].onclick();
  expect(facts(0)).toBe('شاهدت 1 من 2 · 2008');
  expect(label()).toBe('تابع الحلقة 2');
  // العلبة على حلقتك التالية، فصفها معلَّم لا مكبّر: لا صورة مرتين
  expect(art(0)).toBe('s1e2.jpg');
  expect(host.querySelector('.cn-ep.here').dataset.ep).toBe('2');

  spines[1].onclick();
  expect([...page.querySelectorAll('.cn-sp')]).toEqual(spines);
  expect(spines.map((c) => c.classList.contains('active'))).toEqual([false, true]);
  expect(host.querySelectorAll('.cn-ep')).toHaveLength(11);
  // الفعل للموسم الذي فتحته، لا للذي وقفت فيه
  expect(label()).toBe('ابدأ الموسم');
  expect(host.querySelector('.cn-sw-onward')).toBeNull();

  // من آخر الحلقات إلى الموسم التالي: يتبدل كما لو ضُغطت علبته
  spines[0].onclick();
  host.querySelector('.cn-sw-onward').onclick();
  expect(spines.map((c) => c.classList.contains('active'))).toEqual([false, true]);
});

it('«الموسم أولًا» بموسم واحد وبلا صور: علبة واحدة بلا «الموسم الأول»، والحلقة بلا لقطة رقمها مكانها', async () => {
  fetched = { ...series, id: 'tt0000003', background: null, poster: null, seasons: [{ n: 1, episodes: [{ n: 1, title: 'A', released: 1 }] }] };
  const page = await open('series', fetched);
  expect(page.querySelectorAll('.cn-sp')).toHaveLength(1);
  expect(page.querySelector('.cn-sp-open b').hidden).toBe(true);
  expect(page.querySelector('#cinemaPlay span').textContent).toBe('ابدأ المشاهدة');
  expect(page.querySelectorAll('.cn-ep.bare')).toHaveLength(1);
});

it('«الموسم أولًا»: القادم بتاريخه تحت الزر، والموسم الذي لم يُعرض منه شيء لا زر تشغيل يعمل فيه', async () => {
  const soon = Date.now() + 3 * 86_400_000;
  fetched = { ...series, id: 'tt0000004', seasons: [{ n: 1, episodes: [{ n: 1, title: 'A', released: 1, thumb: 'a.jpg' }, { n: 2, title: 'B', released: soon, thumb: 'b.jpg' }] }, { n: 2, episodes: [{ n: 1, title: 'C', released: soon, thumb: 'c.jpg' }] }] };
  const page = await open('series', fetched);
  expect(page.querySelector('.cn-sp-soon').textContent).toMatch(/^الحلقة 2 /);
  page.querySelectorAll('.cn-sp')[1].onclick();
  expect(page.querySelector('#cinemaPlay').disabled).toBe(true);
  expect(page.querySelector('#cinemaPlay span').textContent).toBe('لم يُعرض بعد');
});

it('«الموسم أولًا» لفيلم: مشهد واحد بلا مواسم، والقصة بعنوانها', async () => {
  const movie = { id: 'tt0816692', type: 'movie', title: 'Interstellar', year: 2014, runtime: '169 min', description: 'Space.', poster: 'p.jpg', background: 'b.jpg', _sourceCopy: { sourceId: 'x', url: '/i', title: 'Interstellar' } };
  const page = await open('series', movie);
  expect(page.querySelector('.cn-sf-rail')).toBeNull();
  expect(page.querySelector('.cn-sw-scene .cn-img')).not.toBeNull();
  expect(page.querySelector('.cn-about h2').textContent).toBe('القصة');
  expect(page.querySelector('#cinemaPlay span').textContent).toBe('شاهد الفيلم');
});

it('«النمط الموحد» يتقدّم على «الموسم أولًا» المحفوظ: لا أبواب مواسم في صفحته', async () => {
  fetched = { ...series, id: 'tt0000005' };
  const page = await open('series', fetched, { unifiedLook: () => true });
  expect(page.dataset.style).toBe('current');
  expect(page.querySelector('.cn-sf-rail')).toBeNull();
  expect(page.querySelector('.cn-season-btn')).not.toBeNull();
});

// بلاغ المالك (20 نوفمبر): صورة مكسورة أعلى صفحة فيلم محمّل حتى مع الإنترنت
import { readFileSync as readCinemaSource } from 'node:fs';
it('the remembered hero never keeps a temporary blob url, and a dead one falls back and is forgotten', () => {
  const src = featureSource(new URL('./cinema.js', import.meta.url));
  const pick = src.slice(src.indexOf('const heroPick = {'), src.indexOf('};', src.indexOf('const heroPick = {')));
  expect(pick).toContain('return isDurableArtUrl(src) ? src : null;');
  expect(pick).toContain('if (!id || !isDurableArtUrl(src)) return;');
  expect(src).toContain("if (remembered && !unified) backdrop.addEventListener('error', () => heroPick.drop(m.id), { once: true });");
  const anime = featureSource(new URL('./anime.js', import.meta.url));
  expect(anime).toContain('if (src && !isDurableArtUrl(src)) return;');
});
