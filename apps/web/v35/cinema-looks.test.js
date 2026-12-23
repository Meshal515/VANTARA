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

it('«الموسم أولًا»: لكل موسم بطاقة بصورته ورقمه وتقدّمه، والاختيار يبدّل الحلقات ولا يعيد بناء البطاقات', async () => {
  const eps = (s, count) => Array.from({ length: count }, (_, i) => ({ n: i + 1, title: `S${s}E${i + 1}`, released: 1, thumb: `s${s}e${i + 1}.jpg` }));
  fetched = { ...series, id: 'tt0000002', seasons: [{ n: 1, episodes: eps(1, 2) }, { n: 2, episodes: eps(2, 11) }] };
  const page = await open('series', fetched);
  const host = page.querySelector('#cinemaEpisodes');
  const cards = [...host.querySelectorAll('.cn-sf-season')];
  expect(cards.map((c) => c.querySelector('.cn-sf-no').textContent)).toEqual(['1', '2']);
  expect(cards.map((c) => c.querySelector('img').getAttribute('src'))).toEqual(['s1e1.jpg', 's2e1.jpg']);
  expect(cards.map((c) => c.querySelector('.cn-sf-sub').textContent)).toEqual(['حلقتان', '11 حلقة']);
  expect(host.querySelectorAll('.cn-sf-ticks i')).toHaveLength(2);
  // الحلقات قبل القصة، وزر واحد باسم الموسم
  const kids = [...page.querySelector('#cinemaBody').children];
  expect(kids.indexOf(host)).toBeLessThan(kids.indexOf(page.querySelector('.cn-about')));
  expect(host.querySelectorAll('.cn-season-btn')).toHaveLength(1);

  host.querySelectorAll('.cn-ep-seen')[0].onclick();
  expect(host.querySelector('.cn-sf-sub').textContent).toBe('1 من 2');
  expect(host.querySelectorAll('.cn-sf-ticks i.seen')).toHaveLength(1);

  cards[1].onclick();
  expect([...host.querySelectorAll('.cn-sf-season')]).toEqual(cards);
  expect(cards.map((c) => c.classList.contains('active'))).toEqual([false, true]);
  expect(host.querySelector('.cn-season-btn').textContent).toContain('الموسم 2');
  expect(host.querySelectorAll('.cn-ep')).toHaveLength(11);
  // موسم غير موسم الزر الكبير: له زر يشغّله هو
  expect(host.querySelector('.cn-sf-play').textContent).toBe('ابدأ الموسم');
});

it('«الموسم أولًا» بموسم واحد وبلا صور: لا شريط لبطاقة وحيدة، والحلقات ظاهرة', async () => {
  fetched = { ...series, id: 'tt0000003', background: null, poster: null, seasons: [{ n: 1, episodes: [{ n: 1, title: 'A', released: 1 }] }] };
  const page = await open('series', fetched);
  expect(page.querySelector('.cn-sf-rail')).toBeNull();
  expect(page.querySelector('.cn-season-btn').disabled).toBe(true);
  expect(page.querySelectorAll('.cn-ep')).toHaveLength(1);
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
