// لقطة المالك (31 ديسمبر 2026): «كل الأعمال من المصادر تقعد 20 ثانية». مصدر واحد ميت (مهلته 20 ثانية) كان يترك الصفحة هياكل فارغة.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const kv = new Map();
vi.mock('../lib/chapter-store.js', async (original) => ({ ...(await original()), readKv: async (k) => (kv.has(k) ? { value: kv.get(k) } : null), writeKv: async (k, v) => { kv.set(k, v); } }));
const { keepListing, listingKey, loadListingPage, PATIENCE_MS, storedListing } = await import('./live-listing.js');

const work = (id, extra = {}) => ({ id, title: { romaji: id }, ...extra });
const merge = (items) => [...new Map(items.map((w) => [w.id, w])).keys()].map((id) => items.find((w) => w.id === id));
/** ثلاثة مصادر: سريع، ومتوسط، وميت يرد بعد 20 ثانية (مهلته). */
const sources = (spec, onUpdate, { shouldContinue }) => new Promise((done) => {
  setTimeout(() => shouldContinue() && onUpdate({ items: [work('أ'), work('ب')], hasNextPage: true }), 400);
  setTimeout(() => shouldContinue() && onUpdate({ items: [work('ج'), work('أ'), work('ب')], hasNextPage: true }), 1200);
  setTimeout(() => done({ items: [work('د'), work('ج'), work('أ'), work('ب')], hasNextPage: true, okSources: 2, failedSources: 1 }), 20_000);
});
const any = { allow: () => true };
const open = (list, over = {}) => { const painted = [], t0 = Date.now(); return { painted, page: loadListingPage(list, { kind: 'catalogue', page: 1 }, { live: sources, merge, key: 'catalogue', paint: ({ first }) => painted.push([Date.now() - t0, first, list.items.map((w) => w.id).join('')]), ...over }) }; };

beforeEach(() => { vi.useFakeTimers(); kv.clear(); });
afterEach(() => vi.useRealTimers());

describe('a list from the sources never waits for the slowest one', () => {
  it('cards are on screen with the first source to answer; later ones join at the end and nothing already shown moves', async () => {
    const list = { items: [] }, { painted, page } = open(list);
    await vi.advanceTimersByTimeAsync(400);
    expect(painted).toEqual([[400, true, 'أب']]);
    await vi.advanceTimersByTimeAsync(800);
    expect(painted[1]).toEqual([1200, false, 'أبج']);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    expect(await page).toEqual({ page: 1, hasNextPage: true }); // زر «المزيد» يعمل والمصدر الميت ما زال معلّقًا
    await vi.advanceTimersByTimeAsync(20_000);
    expect(list.items.map((w) => w.id).join('')).toBe('أبجد');
  });
  it('what was on screen last time is there before any source answers, by the order the sources gave it', async () => {
    const { page } = open({ items: [] });
    await vi.advanceTimersByTimeAsync(21_000); await page;
    expect((await storedListing('catalogue', any)).map((w) => w.id).join('')).toBe('دجأب');
    expect(await storedListing('catalogue')).toEqual([]); // البوابة نفسها: عمل بلا مصدر عربي مركَّب الآن لا يظهر من الحفظ
    expect(await storedListing('catalogue', { allow: (w) => w.id !== 'ج' })).toHaveLength(3); // ما حُجب بعد الحفظ لا يظهر
    keepListing('catalogue', []); // رد فارغ لا يمحو المحفوظ
    expect(await storedListing('catalogue', any)).toHaveLength(4);
  });
  it('left the list: nothing more is written into it; no source at all: it says so', async () => {
    let here = true; const list = { items: [] }, { painted } = open(list, { current: () => here });
    here = false; await vi.advanceTimersByTimeAsync(21_000);
    expect([painted, list.items]).toEqual([[], []]);
    await expect(loadListingPage({ items: [] }, { page: 1 }, { live: async () => ({ items: [], okSources: 0, failedSources: 3 }), merge, paint() {} })).rejects.toThrow('لم يرد أي مصدر');
  });
  it('the catalogue and every genre are kept apart; what has its own store is not kept twice', () => {
    expect([listingKey({ kind: 'catalogue' }), listingKey({ kind: 'genre', genre: { en: 'Action', ar: 'أكشن' } }), listingKey({ kind: 'globalPopular' })]).toEqual(['catalogue', 'genre:Action', null]);
  });
});
