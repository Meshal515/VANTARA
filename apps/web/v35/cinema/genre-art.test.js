import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
const { catalog } = vi.hoisted(() => ({ catalog: vi.fn(async (_type, _id, { genre }) => [{ id: `tt-${genre}`, background: `${genre}.jpg` }]) }));
vi.mock('../../lib/cinema-meta.js', async (original) => ({ ...await original(), catalog }));
const { createCinemaCards } = await import('./cards.js');

let store;
beforeEach(() => { vi.stubGlobal('document', parseHTML('<html><body></body></html>').document); store = {}; catalog.mockClear(); });
afterEach(() => vi.unstubAllGlobals());
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
// كل نداء = تشغيل جديد للتطبيق بالتخزين نفسه
const open = async (genres = ['War', 'Family']) => {
  const cards = createCinemaCards({ GENRES: genres, el, genreCovers: () => new Map(), genreAr: (g) => g, button: (cls) => el('button', cls), text: el,
    image: (src) => { const i = el('img'); i.src = src; return i; }, readJson: (k, d) => store[k] ?? d, writeJson: (k, v) => { store[k] = v; } });
  const grid = cards.genreGrid(() => {});
  await new Promise((r) => setTimeout(r, 0));
  return [...grid.querySelectorAll('img')].map((i) => i.getAttribute('src'));
};

it('a genre tile fetches its catalogue once, not on every app start', async () => {
  expect(await open()).toEqual(['War.jpg', 'Family.jpg']);
  expect(catalog).toHaveBeenCalledTimes(2);
  expect(await open()).toEqual(['War.jpg', 'Family.jpg']);
  expect(catalog).toHaveBeenCalledTimes(2);
  store['vantara.cinema.genreArt.v1'].War.at -= 8 * 86_400_000;
  await open();
  expect(catalog).toHaveBeenCalledTimes(3);
});
