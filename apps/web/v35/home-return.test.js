// قراءة الكود سطرًا سطرًا (31 ديسمبر 2026): رئيسيتا الأنمي والسينما كانتا تبقيان على الحلقة القديمة بعد المشاهدة حتى يُقفل التطبيق
import { parseHTML } from 'linkedom';
import { afterEach, expect, it, vi } from 'vitest';
vi.mock('./motion.js', () => ({ pop() {}, pageIn() {}, progressFill() {}, reduced: () => true, revealIn() {}, stripIn() {} }));
vi.mock('../lib/anime-engine.js', async (original) => ({ ...await original(), available: () => false, sources: async () => [], on: () => () => {}, onNeedsHuman() {} }));
const { createCinema } = await import('./cinema.js');
const { createAnime, recordWatch } = await import('./anime.js');
afterEach(() => { vi.unstubAllGlobals(); });
const settle = async () => { for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0)); };

function setup(home, extra = {}) {
  const { window, document } = parseHTML('<html><body><main><section id="home"><div id="animeHome"></div><div id="cinemaHome"></div></section><section id="cinema"><div id="cinemaBody"></div></section></main></body></html>');
  vi.stubGlobal('window', window); vi.stubGlobal('document', document);
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  vi.stubGlobal('Image', function () { return document.createElement('img'); });
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('net'); }));
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
  const root = document.querySelector('main');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const deps = { root, q: (id) => root.querySelector(`#${id}`), el, toast: vi.fn(), genreAr: (s) => s, openSheet: vi.fn(), closeSheet: vi.fn(), showPage: vi.fn(), currentPage: () => 'home',
    sync: { user: { userId: 'u1' }, rows: () => [], enqueue: vi.fn() }, readKv: async () => ({ value: { ...home, fetchedAt: Date.now() } }), writeKv: async () => {}, openWorkMenu: vi.fn(), ...extra };
  return { root, store, deps };
}
const movie = (n, type = 'movie') => ({ id: `tt100${n}`, type, title: `W${n}`, poster: 'p.jpg', background: 'b.jpg' });
const watched = (episode) => JSON.stringify({ tt0903747: { id: 'tt0903747', type: 'series', title: 'Breaking Bad', poster: 'p.jpg', season: 2, episode, at: episode, position: 60_000, duration: 3_000_000, episodes: {} } });

it('السينما: شاهد حلقة ورجع إلى الرئيسية، فصف المتابعة على حلقته الجديدة، والبنر عنصره نفسه لم يُبنَ من جديد', async () => {
  const { root, store, deps } = setup({ movies: [movie(1), movie(2)], series: [movie(3, 'series')], topMovies: [], topSeries: [], fresh: [] });
  store.set('vantara.cinema.watch.v1.user.u1', watched(3));
  const cinema = createCinema(deps);
  cinema.show(); await settle();
  const home = root.querySelector('#cinemaHome'), hero = home.querySelector('.cn-bill');
  expect(home.textContent).toContain('الحلقة 3');
  cinema.back(); await settle(); expect(home.querySelector('.cn-bill')).toBe(hero);
  store.set('vantara.cinema.watch.v1.user.u1', watched(4));
  cinema.back(); await settle();
  expect([home.textContent.includes('الحلقة 4'), home.textContent.includes('الحلقة 3'), home.querySelector('.cn-bill') === hero]).toEqual([true, false, true]);
  cinema.destroy?.();
});
it('الأنمي: مثلها', async () => {
  const a = (id) => ({ id, title: `A${id}`, poster: 'p.jpg', posterSmall: 's.jpg', genres: [], episodes: 12, format: 'TV' });
  const { root, deps } = setup({ hero: [a(1)], season: [a(1), a(2)], trending: [a(3)], popular: [a(4)], top: [a(5)], latest: [], week: [], seasonName: 'خريف 2026' });
  const anime = createAnime(deps), show = { id: 77, title: 'Frieren', format: 'TV', episodes: 28 };
  recordWatch(show, 3, 300_000, 1_400_000, 'u1');
  anime.show(); await settle();
  const home = root.querySelector('#animeHome'), row = home.querySelector('.ah-cw-rail, .an-rail--history'), season = [...home.querySelectorAll('section')].find((n) => n.textContent.includes('الأفضل هذا الموسم'));
  expect(row.textContent).toContain('الحلقة 3');
  recordWatch(show, 4, 300_000, 1_400_000, 'u1');
  anime.back(); await settle();
  expect(home.querySelector('.ah-cw-rail, .an-rail--history').textContent).toContain('الحلقة 4');
  expect([...home.querySelectorAll('section')].includes(season)).toBe(true);
  anime.destroy?.();
});
