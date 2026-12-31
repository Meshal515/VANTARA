import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
/** ما يصل بعد الدخول: الظاهر يبقى بعقده، والمجهول له مكانه من أول رسم (بلاغ 31 ديسمبر 2026: الشعار والقصة يغيبان ثم يعودان). */
const film = { id: 'tt0903747', type: 'movie', title: 'Work', logo: 'https://img.test/logo.png' };
let release;
const later = (value) => new Promise((done) => { release = () => done(value); });
vi.mock('./motion.js', () => ({ pop() {}, progressFill() {}, reduced: () => true, pageIn() {}, revealIn() {}, stripIn() {} }));
vi.mock('../lib/cinema-meta.js', async (original) => ({ ...await original(), resolveWork: async () => later({ certain: true, work: { ...film, description: 'قصة', background: 'https://img.test/bg.jpg' } }), search: async () => [], castPhotos: async () => new Map() }));
vi.mock('../lib/anime-engine.js', async (original) => ({ ...await original(), available: () => false, sources: async () => [], on: () => () => {}, onNeedsHuman() {} }));
vi.mock('../lib/anime-art.js', async (original) => ({ ...await original(), loadAnimeArt: async () => null }));
vi.mock('../lib/anime-meta.js', async (original) => ({ ...await original(), fetchAnimeDetail: async () => later({ id: 7, title: 'Thin', format: 'TV', episodes: 12, aired: 12, genres: [], relations: [], characters: [], color: '#5b3a8f', poster: 'https://img.test/p.jpg', description: 'قصة' }) }));
const { createCinema } = await import('./cinema.js');
const { createAnime } = await import('./anime.js');
let document;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const host = (id, extra = {}) => ({ q: (x) => document.getElementById(x), el, toast() {}, showPage() {}, currentPage: () => id, workShown: () => true, motionActive: () => false, settleIn: vi.fn(), openSheet() {}, closeSheet() {}, ...extra });
beforeEach(() => {
  vi.useFakeTimers();
  const dom = parseHTML('<html><body><main id="root"><section id="cinema" class="page active"></section><section id="anime" class="page active"></section></main></body></html>');
  ({ document } = dom);
  vi.stubGlobal('window', dom.window); vi.stubGlobal('document', document);
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('Image', function () { const i = document.createElement('img'); i.decode = async () => {}; return i; });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('السينما: وصلت التفاصيل والصفحة ظاهرة؛ الصفحة والشعار والخلفية عقدها نفسها، والقصة دخلت', async () => {
  const deps = host('cinema');
  const cinema = createCinema(deps);
  const opened = cinema.openWork(film); await vi.advanceTimersByTimeAsync(1);
  const page = document.getElementById('cinema'), seen = ['.cn-detail', '.cn-detail-mark', '.cn-detail-art', '#cinemaBody'].map((s) => page.querySelector(s));
  expect(seen.every(Boolean)).toBe(true);
  release(); await vi.advanceTimersByTimeAsync(50); await opened;
  expect(page.textContent).toContain('قصة');
  expect(seen.map((n) => page.contains(n))).toEqual([true, true, true, true]); // كان الشعار الظاهر يُبنى من جديد فيغيب ثم يعود
  expect(deps.settleIn).not.toHaveBeenCalled(); // ولا يُعاد ظهور الجسم كله
});

it('الأنمي: عمل لا يُعرف منه إلا اسمه يحجز غلافه وأرضيته محايدة، ولا يتبدل لونها وهو ظاهر', async () => {
  const root = document.getElementById('root'), deps = host('anime', { root, genreAr: (s) => s, sync: { user: null, rows: () => [], row: () => null, on: () => () => {} } });
  const anime = createAnime(deps);
  const opened = anime.openAnime({ id: 7, title: 'Thin' }); await vi.advanceTimersByTimeAsync(1);
  const page = document.getElementById('anime'), wrap = page.querySelector('.aw'), mark = page.querySelector('.an-mark');
  expect(wrap.classList.contains('no-cover')).toBe(false); // كان الغلاف يدخل بعد الوصول فينزل الاسم وكل ما تحته
  const ground = page.style.getPropertyValue('--art');
  expect(ground).toBe('var(--surface-2)'); // كان لون التمييز الفاتح: يضيء الهيكل ثم يعتم
  release(); await vi.advanceTimersByTimeAsync(50); await opened;
  expect(page.querySelector('.aw-cover img')?.getAttribute('src')).toBe('https://img.test/p.jpg');
  expect(page.style.getPropertyValue('--art')).toBe(ground);
  expect(page.contains(wrap) && page.contains(mark)).toBe(true);
  expect(deps.settleIn).not.toHaveBeenCalled(); // ما هو ظاهر لا يُعاد ظهوره
  anime.destroy();
});
