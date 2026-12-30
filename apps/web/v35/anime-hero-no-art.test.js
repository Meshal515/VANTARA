import { parseHTML } from 'linkedom';
import { afterEach, expect, it, vi } from 'vitest';
vi.mock('./motion.js', () => ({ pop() {}, pageIn() {}, revealIn() {}, stripIn() {} }));
vi.mock('../lib/anime-engine.js', async (original) => ({ ...await original(), available: () => false, sources: async () => [], on: () => () => {}, onNeedsHuman() {} }));
// جواب الفن الإضافي (ani.zip): «لا شيء»، بعد أن حضرت التفاصيل المحفوظة
vi.mock('../lib/anime-art.js', async (original) => ({ ...await original(), loadAnimeArt: async () => { await new Promise((r) => setTimeout(r, 60)); return null; } }));
const { createAnime } = await import('./anime.js');
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('a work without extra art shows its hero when that answer arrives, not after the full 2.5s deadline', async () => {
  vi.useFakeTimers();
  const { document, window } = parseHTML('<html><body><main><section id="anime"></section></main></body></html>');
  vi.stubGlobal('document', document); vi.stubGlobal('window', window);
  vi.stubGlobal('Image', function () { const i = document.createElement('img'); Object.defineProperty(i, 'src', { set(v) { i.setAttribute('src', v); setTimeout(() => i.onload?.(), 5); } }); i.decode = async () => {}; return i; });
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
  const root = document.querySelector('main');
  const el = (t, c, s) => { const n = document.createElement(t); if (c) n.className = c; if (s != null) n.textContent = s; return n; };
  const anime = createAnime({ root, q: (id) => root.querySelector(`#${id}`), el, toast() {}, genreAr: (s) => s, openSheet() {}, closeSheet() {}, showPage() {}, currentPage: () => 'anime', sync: { user: null, rows: () => [], enqueue() {} } });
  await anime.openAnime({ id: 5, title: 'Fixture', format: 'TV', episodes: 12, aired: 12, genres: [], relations: [], characters: [], banner: 'https://img.test/banner.jpg', _sourceCopy: { sourceId: 's', url: '/a' } });
  const hero = () => root.querySelector('.aw-hero');
  await vi.advanceTimersByTimeAsync(40);
  expect(hero().classList.contains('aw-wait')).toBe(true);
  for (let i = 0; i < 5; i += 1) await vi.advanceTimersByTimeAsync(50);
  expect(hero().classList.contains('aw-wait')).toBe(false);
  expect(root.querySelector('.aw-bg-img')?.getAttribute('src')).toBe('https://img.test/banner.jpg');
  anime.destroy();
});
