import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// قسم الأنمي الحقيقي وورقته الحقيقية (server-sheet.js)، والمحرك وحده بديل
const engine = vi.hoisted(() => ({ listeners: new Map(), prepare: vi.fn(), routes: vi.fn(), close: vi.fn(), pick: vi.fn(), best: vi.fn(), open: vi.fn(), extend: vi.fn(), find: vi.fn(), addons: vi.fn(), detail: vi.fn(), warm: vi.fn() }));
vi.mock('../../lib/anime-meta.js', async (original) => ({ ...await original(), fetchAnimeDetail: engine.detail }));
vi.mock('../motion.js', () => ({ pop() {}, pageIn() {}, revealIn() {}, stripIn() {} }));
vi.mock('../../lib/anime-engine.js', async (original) => ({
  ...await original(), available: () => true, sources: async () => [], onNeedsHuman() {}, seasonAliases: async () => ({ titles: [], queries: [] }),
  on: (event, callback) => { const set = engine.listeners.get(event) ?? new Set(); set.add(callback); engine.listeners.set(event, set); return () => set.delete(callback); },
  prepare: engine.prepare, routes: engine.routes, closeSession: engine.close, pick: engine.pick, best: engine.best, open: engine.open, extend: engine.extend,
  findWorkStream: engine.find, withAddonCopies: engine.addons, warmOpen: () => {},
  topWarmer: () => ({ top: engine.warm, hover() {}, rows() {}, stop() {} }),
}));
const { createAnime } = await import('../anime.js');
const emit = (event, payload) => { for (const f of engine.listeners.get(event) ?? []) f(payload); };
const direct = { id: 'direct', sourceId: 'wit', server: 'Megamax', code: 'MMX', quality: 1080, state: 'READY', probed: true, candidates: ['video'], variant: 'SUB' };
const work = { id: 188, title: 'One Piece', cover: null };
const clip = { startMs: 600_000, endMs: 618_000 };

beforeEach(() => {
  vi.useFakeTimers();
  engine.listeners.clear();
  for (const value of Object.values(engine)) if (vi.isMockFunction(value)) value.mockReset();
  engine.detail.mockResolvedValue({ id: 188, title: 'One Piece', duration: 24, episodes: 1200 });
  engine.find.mockResolvedValue({ title: 'One Piece', copies: [{ sourceId: 'wit', url: '/one-piece' }] });
  engine.addons.mockResolvedValue([]);
  engine.prepare.mockResolvedValue({ session: 'quiet-session', done: false, routes: [] });
  engine.routes.mockResolvedValue({ done: false, routes: [] });
  engine.close.mockResolvedValue({}); engine.extend.mockResolvedValue(1); engine.open.mockResolvedValue(true);
  const { window, document } = parseHTML('<html><body><main></main></body></html>');
  vi.stubGlobal('window', window); vi.stubGlobal('document', document);
  vi.stubGlobal('Image', function () { return document.createElement('img'); });
  vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 0));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  const kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function screen() {
  const body = document.querySelector('main');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const deps = { root: body, q: () => null, el, toast: vi.fn(), genreAr: (s) => s, openSheet: vi.fn(), closeSheet: vi.fn(), showPage: vi.fn(), currentPage: () => 'majlis' };
  return { body, deps, anime: createAnime(deps) };
}

it('الورقة نفسها تختار بلا شاشة: لا ورقة ولا صفحة ولا رسالة تظهر للمستخدم', async () => {
  const s = screen();
  const seen = [];
  s.anime.prepareMoment(work, 5, clip, (x) => seen.push(x));
  await vi.advanceTimersByTimeAsync(5);
  expect(engine.prepare).toHaveBeenCalledTimes(1);
  expect(engine.prepare.mock.calls[0][0]).toMatchObject({ episode: 5, copies: [expect.objectContaining({ sourceId: 'wit' })] });
  emit('route', { session: 'quiet-session', route: direct });
  await vi.advanceTimersByTimeAsync(5);
  expect(seen.at(-1).top?.id).toBe('direct');
  expect(s.deps.openSheet).not.toHaveBeenCalled();
  expect(s.deps.showPage).not.toHaveBeenCalled();
  expect(s.deps.toast).not.toHaveBeenCalled();
  expect(s.body.childElementCount).toBe(0);
});

it('التورنت المقترح يُسخَّن بالمسخّن الموجود نفسه، لا بمحرك ثانٍ', async () => {
  const s = screen();
  s.anime.prepareMoment(work, 5, clip, () => {});
  await vi.advanceTimersByTimeAsync(5);
  emit('route', { session: 'quiet-session', route: { ...direct, id: 'torrent', sourceId: 'addon|torrentio', type: 'torrent', probed: undefined, runtimeReady: true, label: 'One Piece 1080p\n👤 120 💾 1.2 GB' } });
  await vi.advanceTimersByTimeAsync(500);
  expect(engine.warm).toHaveBeenCalledWith('quiet-session', 'torrent');
});

it('الإيقاف يغلق جلستها ويفك مستمعاتها، وما وصل بعده لا يُسلَّم', async () => {
  const s = screen();
  const seen = [];
  const stop = s.anime.prepareMoment(work, 5, clip, (x) => seen.push(x));
  await vi.advanceTimersByTimeAsync(5);
  const before = engine.listeners.get('route')?.size;
  stop();
  await vi.advanceTimersByTimeAsync(5);
  expect(engine.close).toHaveBeenCalledWith('quiet-session');
  expect(engine.listeners.get('route')?.size ?? 0).toBeLessThan(before);
  const count = seen.length;
  emit('route', { session: 'quiet-session', route: direct });
  await vi.advanceTimersByTimeAsync(5);
  expect(seen).toHaveLength(count);
});

it('تكبر إلى المشغّل بالجلسة والمرشح نفسيهما، ومعها معرّف اللحظة وموضعها ونهاية المقطع', async () => {
  const s = screen();
  let last;
  s.anime.prepareMoment(work, 5, clip, (x) => { last = x; });
  await vi.advanceTimersByTimeAsync(5);
  emit('route', { session: 'quiet-session', route: direct });
  await vi.advanceTimersByTimeAsync(5);
  await last.launch('video', 'MMX', { moment: { position: 605_000, fromMoment: 'rec:1' } });
  expect(engine.open).toHaveBeenCalledWith(expect.objectContaining({ session: 'quiet-session', candidate: 'video', animeId: '188', episode: 5, position: 605_000, fromMoment: 'rec:1', clipStart: 600_000, clipEnd: 618_000 }));
  expect(engine.close).not.toHaveBeenCalled(); // الجلسة صارت للمشغّل
  expect(s.deps.closeSheet).not.toHaveBeenCalled(); // ورقة أخرى مفتوحة لا تُغلق
});

it('تجهيز اللحظة لا يمس بحث صفحة العمل المفتوحة', async () => {
  const s = screen();
  let finish;
  engine.find.mockImplementationOnce(() => new Promise((r) => { finish = r; })); // بحث الصفحة ما زال جاريًا
  s.anime.play({ id: 7, title: 'Bleach', episodes: 366 }, 1);
  await vi.advanceTimersByTimeAsync(1);
  const signal = engine.find.mock.calls[0]?.[2]?.signal;
  s.anime.prepareMoment(work, 5, clip, () => {});
  await vi.advanceTimersByTimeAsync(5);
  expect(signal?.aborted ?? false).toBe(false);
  finish?.(null);
});
