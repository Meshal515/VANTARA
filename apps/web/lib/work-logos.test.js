import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOGOS_KEY, dropLogoWaits, forgetLogoSession, keepLogo, logoImage, savedLogo, watchLogo } from './work-logos.js';
import { animeLogoOf } from './anime-art.js';
import { aniZipArt } from './together/art.js';

const A = 'https://images.metahub.space/logo/medium/tt1/img';
let store, broken;
beforeEach(() => {
  vi.useFakeTimers();
  store = new Map(); broken = 0;
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i], get length() { return store.size; } });
  vi.stubGlobal('Image', class { set src(v) { queueMicrotask(() => (broken-- > 0 ? this.onerror() : this.onload())); } });
  forgetLogoSession();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('الشعار يُعرف مرة ويُحفظ: فتحة جديدة تجده بلا طلب', () => {
  keepLogo('anime:1', A);
  expect(JSON.parse(store.get(LOGOS_KEY))).toEqual({ 'anime:1': A });
  forgetLogoSession();
  expect(savedLogo('anime:1')).toBe(A);
  expect(savedLogo('anime:2')).toBeNull();
});
it('انقطاع عابر في صورة الشعار يُعاد، والفشل لا يُحفظ حكمًا نهائيًا', async () => {
  broken = 2;
  const first = logoImage(A);
  await vi.advanceTimersByTimeAsync(7000);
  expect(await first).toBe(true);
  forgetLogoSession();
  broken = 3;
  const lost = logoImage(A);
  await vi.advanceTimersByTimeAsync(7000);
  expect(await lost).toBe(false);
  expect(await logoImage(A)).toBe(true);
});
it('من ينتظر يُبلَّغ مرة حين يُعرف، ومن لا شعار له لا يُسأل عنه ثانية', async () => {
  const on = vi.fn(), ask = vi.fn(async () => (ask.mock.calls.length < 3 ? undefined : A));
  watchLogo({ ref: 'anime:9', ask, on });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(on.mock.calls).toEqual([[A]]);
  expect(savedLogo('anime:9')).toBe(A);
  const none = vi.fn(async () => null);
  watchLogo({ ref: 'anime:10', ask: none, on });
  await vi.advanceTimersByTimeAsync(90_000);
  expect(none).toHaveBeenCalledTimes(1);
});
// فُحصت 30 عملًا رائجًا: 11 جديدة بلا IMDb، و5 منها لها شعار شفاف في TVDB. ومربعاته في ‎/icons/ صور لا شعارات
it('عمل جديد بلا IMDb: شعاره الشفاف من TVDB، لا أيقونته المربعة', async () => {
  const at = (url) => async (u) => (String(u).startsWith('https://api.ani.zip/') ? { ok: true, json: async () => ({ titles: {}, episodes: {}, images: [{ coverType: 'Clearlogo', url }], mappings: {} }) } : { ok: false, status: 404 });
  const logo = 'https://artworks.thetvdb.com/banners/v4/series/478752/clearlogo/6abcd20c65d7a.png';
  expect(animeLogoOf(await aniZipArt(990001, { fetchImpl: at(logo) }))).toBe(logo);
  expect(animeLogoOf(await aniZipArt(990002, { fetchImpl: at('https://artworks.thetvdb.com/banners/v4/series/463051/icons/680e1e4070eb5.png') }))).toBeNull();
});

it('هُدمت الواجهة وشعار ما زال يُنتظر: يتوقف السؤال فورًا ولا يبقى مستمع يمسكها', async () => {
  const held = new Set();
  vi.stubGlobal('addEventListener', (type, fn) => { if (type === 'online') held.add(fn); });
  vi.stubGlobal('removeEventListener', (type, fn) => { if (type === 'online') held.delete(fn); });
  const ask = vi.fn(async () => undefined), on = vi.fn();
  watchLogo({ ref: 'anime:77', ask, on });
  await vi.advanceTimersByTimeAsync(100);
  expect([ask.mock.calls.length, held.size]).toEqual([1, 1]);
  dropLogoWaits();
  expect(held.size).toBe(0);
  await vi.advanceTimersByTimeAsync(90_000);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(on).not.toHaveBeenCalled();
});
