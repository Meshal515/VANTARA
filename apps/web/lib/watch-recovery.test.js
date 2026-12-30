// الواجهة ماتت خلف المشغّل الأصلي وقامت من جديد: ما شوهد يُسترجع من سجل الجهاز بوحدتي الأنمي والسينما الحقيقيتين.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { collectWatched, recoverWatched } from './watch-recovery.js';
import { createAnime, readWatch, recordWatch } from '../v35/anime.js';
import { createCinema } from '../v35/cinema.js';

const NOW = Date.UTC(2026, 11, 30, 12);
const HOUR = 3_600_000;
let store, full, native, journal, ops, sync, sections, emit;

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const item = (o = {}) => { const x = { section: 'anime', animeId: '21', title: 'One', poster: 'p.jpg', episode: 5, position: 600_000, duration: 1_440_000, watchedRatio: 0.4, at: NOW - HOUR, ...o }; return { ...x, id: `${x.section}|${x.animeId}|${x.episode}|${x.at}` }; };
const sent = (kind) => ops.filter((o) => o.kind === kind).map((o) => o.payload);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  const { window, document } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('window', window); vi.stubGlobal('document', document);
  store = new Map(); full = false; journal = []; ops = [];
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('quota'); store.set(k, String(v)); }, removeItem: (k) => store.delete(k) });
  native = { watched: vi.fn(async ({ userId }) => ({ items: journal.filter((x) => (x.userId ?? 'u1') === userId) })), watchedDone: vi.fn(async ({ ids }) => { journal = journal.filter((x) => !ids.includes(x.id)); }) };
  vi.stubGlobal('Capacitor', { Plugins: { FollowTime: native } });
  const listeners = new Set(); emit = (t) => { for (const fn of listeners) fn(t); };
  sync = { user: { userId: 'u1' }, ready: Promise.resolve(), rows: () => [], row: () => null, supports: () => true, enqueue: (kind, payload) => { ops.push({ kind, payload }); }, onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
  const deps = { sync, root: document.body, q: () => null, el, toast() {}, genreAr: (g) => g, openSheet() {}, closeSheet() {}, currentPage: () => 'home', showPage() {} };
  sections = { anime: createAnime(deps).watchRecovery, cinema: createCinema(deps).watchRecovery };
  ops = [];
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const cinemaLog = () => JSON.parse(store.get('vantara.cinema.watch.v1.user.u1') ?? '{}');

describe('استرجاع المشاهدة', () => {
  it('أنمي: الموضع يعود بوقته الأصلي، ويُرفع للحساب، ويُقرّ مرة واحدة', async () => {
    journal = [item()];
    expect(await recoverWatched(sync, sections)).toBe(1);
    expect(readWatch('u1')[21]).toMatchObject({ title: 'One', episode: 5, at: NOW - HOUR, episodes: { 5: { position: 600_000, done: false, at: NOW - HOUR } } });
    expect(sent('position.set')).toEqual([{ mediaKey: 'anime:21#ep:5', seriesRef: 'anime:21', positionMs: 600_000, durationMs: 1_440_000, at: NOW - HOUR }]);
    expect(sent('view.add')).toEqual([expect.objectContaining({ seriesRef: 'anime:21', at: NOW - HOUR })]);
    expect(journal).toEqual([]);
    expect(await recoverWatched(sync, sections)).toBe(0);
    expect(sent('position.set')).toHaveLength(1);
  });

  it('سينما: الموسم من مفتاح المشغّل، وفيلم معرّفه يحمل نقطتين يبقى فيلمًا', async () => {
    journal = [item({ section: 'cinema', animeId: 'tt1:2', title: 'Show · الموسم 2', episode: 3 }), item({ section: 'cinema', animeId: 'addon-x:7', title: 'Film', episode: 1 })];
    expect(await recoverWatched(sync, sections)).toBe(2);
    expect(cinemaLog()['tt1']).toMatchObject({ type: 'series', title: 'Show', season: 2, episode: 3, episodes: { '2:3': { position: 600_000 } } });
    expect(cinemaLog()['addon-x:7']).toMatchObject({ type: 'movie', title: 'Film', episodes: { '0:1': { position: 600_000 } } });
    expect(sent('position.set').map((p) => p.mediaKey)).toEqual(['cinema:tt1#s:2#e:3', 'cinema:addon-x:7#s:0#e:1']);
  });

  it('ما حفظته الواجهة وهي حيّة لا يُكتب ثانية: إقرار فقط', async () => {
    recordWatch({ id: 21, title: 'One' }, 5, 601_000, 1_440_000, 'u1', 0.4, NOW - HOUR - 2_000);
    journal = [item()];
    expect(await recoverWatched(sync, sections)).toBe(0);
    expect(readWatch('u1')[21].episodes[5].position).toBe(601_000);
    expect([ops, journal]).toEqual([[], []]);
  });

  it('حلقة أقدم من آخر ما شوهد لا تصير «آخر حلقة»، ولا تُنقص بيانات العمل المحفوظة', async () => {
    recordWatch({ id: 21, title: 'One Piece', banner: 'b.jpg', episodes: 1100 }, 6, 90_000, 1_440_000, 'u1', 0.05, NOW - 1000);
    journal = [item()];
    await recoverWatched(sync, sections);
    expect(readWatch('u1')[21]).toMatchObject({ title: 'One Piece', banner: 'b.jpg', total: 1100, episode: 6, at: NOW - 1000, episodes: { 5: { position: 600_000 }, 6: { position: 90_000 } } });
  });

  it('حلقة اكتملت تُعلَّم شوهدت مرة، ولا تُعلن ثانية إن كانت مكتملة', async () => {
    journal = [item({ watchedRatio: 0.92, position: 1_400_000 }), item({ section: 'cinema', animeId: 'tt9', title: 'Film', episode: 1, watchedRatio: 0.95, position: 1_400_000 })];
    await recoverWatched(sync, sections);
    expect(readWatch('u1')[21].episodes[5].done).toBe(true);
    expect(sent('episode.complete').map((p) => p.seriesRef)).toEqual(['anime:21', 'cinema:tt9']);
    ops = []; journal = [item({ watchedRatio: 0.95, position: 1_410_000, at: NOW - 60_000 })];
    await recoverWatched(sync, sections);
    expect(sent('episode.complete')).toEqual([]);
  });

  it('تخزين ممتلئ: لا إقرار، فيبقى عند أندرويد ويُسترجع لاحقًا', async () => {
    journal = [item()]; full = true;
    expect(await recoverWatched(sync, sections)).toBe(0);
    expect([native.watchedDone.mock.calls.length, journal.length, sent('position.set').length]).toEqual([0, 1, 0]);
    full = false;
    expect(await recoverWatched(sync, sections)).toBe(1);
    expect(journal).toEqual([]);
  });

  it('فتح وإغلاق بلا مشاهدة لا يرفع موضعًا قد يمحو أحدث منه على جهاز آخر', async () => {
    recordWatch({ id: 21, title: 'One' }, 5, 590_000, 1_440_000, 'u1', 0.4, NOW - 5 * HOUR);
    journal = [item()];
    expect(await recoverWatched(sync, sections)).toBe(1);
    expect(sent('position.set')).toEqual([]);
  });

  it('حساب آخر دخل: لا يأخذ موضع من سبقه', async () => {
    journal = [{ ...item(), userId: 'u2' }];
    expect(await recoverWatched(sync, sections)).toBe(0);
    expect([readWatch('u1'), journal.length]).toEqual([{}, 1]);
    native.watched.mockImplementationOnce(async () => { sync.user = { userId: 'u2' }; return { items: [item()] }; });
    await recoverWatched(sync, sections);
    expect([readWatch('u1'), readWatch('u2')]).toEqual([{}, {}]);
  });

  it('جسر أقدم بلا الدالتين أو بلا إضافة: لا شيء ولا خطأ', async () => {
    vi.stubGlobal('Capacitor', { Plugins: { FollowTime: { pending: async () => ({ items: [] }) } } });
    expect(await recoverWatched(sync, sections)).toBe(0);
    vi.stubGlobal('Capacitor', undefined);
    expect(await recoverWatched(sync, sections)).toBe(0);
    expect(() => collectWatched(sync, sections)()).not.toThrow();
  });

  it('يعمل عند الإقلاع والرجوع وتغيّر الجلسة، ويتوقف مع القشرة', async () => {
    const stop = collectWatched(sync, sections);
    await vi.advanceTimersByTimeAsync(1);
    expect(native.watched).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new window.Event('visibilitychange')); await vi.advanceTimersByTimeAsync(1);
    emit(['session']); await vi.advanceTimersByTimeAsync(1);
    emit(['library']); await vi.advanceTimersByTimeAsync(1);
    expect(native.watched).toHaveBeenCalledTimes(3);
    stop();
    document.dispatchEvent(new window.Event('visibilitychange')); emit(['session']); await vi.advanceTimersByTimeAsync(1);
    expect(native.watched).toHaveBeenCalledTimes(3);
  });
});
