/**
 * تفاصيل العمل تعثرت فنعيد وحدنا: الصفحة التي أمامه تبقى هي نفسها. كانت كل إعادة تبنيها من الصفر، فتغلق القائمة التي فتحها وترجعه
 * إلى أولها وتومض، أربع مرات على شبكة ضعيفة (رحلة «خريطة الرجوع» على المحاكي، 31 ديسمبر 2026).
 */
import { parseHTML } from 'linkedom';
import { afterEach, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({ asked: 0, detail: null }));
vi.mock('./motion.js', () => ({ pop() {}, pageIn() {}, revealIn() {}, stripIn() {} }));
vi.mock('../lib/anime-engine.js', async (original) => ({ ...await original(), available: () => false, sources: async () => [], on: () => () => {}, onNeedsHuman() {} }));
vi.mock('../lib/anime-meta.js', async (original) => ({ ...await original(), fetchAnimeDetail: async () => { net.asked += 1; if (!net.detail) throw new Error('timeout'); return net.detail; } }));
const { createAnime } = await import('./anime.js');

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); net.asked = 0; net.detail = null; });

it('الإعادة التلقائية تملأ الصفحة المفتوحة ولا تبنيها من جديد: القائمة تبقى مفتوحة وموضعه يبقى', async () => {
  vi.useFakeTimers();
  const { window, document } = parseHTML('<html><body><main><section id="anime"></section><section id="animeLibrary"></section></main></body></html>');
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', document);
  vi.stubGlobal('Image', function Image() { return document.createElement('img'); });
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
  window.scrollTo = vi.fn();
  const root = document.querySelector('main');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const showPage = vi.fn();
  const anime = createAnime({
    root, q: (id) => root.querySelector(`#${id}`), el, toast: vi.fn(), genreAr: (s) => s, openSheet: vi.fn(), closeSheet: vi.fn(), showPage, currentPage: () => 'anime',
    sync: { user: null, rows: () => [], enqueue: vi.fn() }, addonRuntime: { getSources: () => [] },
  });
  void anime.openAnime({ id: 7, title: 'عمل', poster: 'https://img/c.jpg' });
  await vi.advanceTimersByTimeAsync(100);
  expect(net.asked).toBeGreaterThan(0);
  const page = root.querySelector('.aw'), menu = root.querySelector('.aw-menu');
  root.querySelector('.aw-tools [aria-haspopup]').click();
  expect(menu.classList.contains('open')).toBe(true);
  const opened = showPage.mock.calls.length, scrolled = window.scrollTo.mock.calls.length, asked = net.asked;

  net.detail = { id: 7, title: 'عمل', poster: 'https://img/c.jpg', aired: 3, episodes: 3, duration: 24, genres: [], description: 'قصة' };
  await vi.advanceTimersByTimeAsync(4000);
  expect(net.asked).toBeGreaterThan(asked);
  expect(root.querySelector('.aw')).toBe(page);
  expect(menu.classList.contains('open')).toBe(true);
  expect(showPage.mock.calls.length).toBe(opened);
  expect(window.scrollTo.mock.calls.length).toBe(scrolled);
  // وامتلأت: الحلقات والقصة وصلتا في مكانهما، وراحت جملة الانتظار
  expect(root.querySelectorAll('.an-er').length).toBe(3);
  expect(root.textContent).not.toContain('التفاصيل تأخرت');
  anime.leaveDetail();
});
