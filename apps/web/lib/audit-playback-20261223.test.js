/** فحص مسار المشاهدة، 23 ديسمبر 2026: كل حالة تسقط على الكود قبلها. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { firstAvailableCopies, SEARCH_SILENCE_MS, searchStream } from './anime-engine.js';
import { judgeCopy } from './cinema-match.js';
import { _resetForceUpdateForTests, showForceUpdate } from './force-update.js';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete globalThis.Capacitor; });

describe('فتح السيرفرات', () => {
  it('بحث المصادر فشل والإضافات عندها العمل: تُفتح سيرفراتها، وبلا الطريقين يظهر السبب', async () => {
    const broken = Promise.reject(new Error('المصدر لا يرد'));
    expect(await firstAvailableCopies(broken, Promise.resolve([{ sourceId: 'addon|t' }]))).toEqual({ copies: [{ sourceId: 'addon|t' }] });
    await expect(firstAvailableCopies(Promise.reject(new Error('المصدر لا يرد')), Promise.resolve([]))).rejects.toThrow('المصدر لا يرد');
  });
  it('جسر سقط أثناء البحث: ينتهي البحث بما وصل، ولا ينتهي ما دامت الردود تصل', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const on = {};
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({}) }));
    globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { AnimeEngine: { configure: async () => ({ ok: true }), addListener: async (name, fn) => { on[name] = fn; return { remove() {} }; }, searchStream: async ({ searchId }) => { on.id = searchId; } } } };
    let ended = 'pending';
    const hits = [];
    searchStream('x', 'anime', (e) => hits.push(e.sourceId)).done.then((v) => { ended = v; });
    for (let i = 0; i < 200 && !on.id; i++) await new Promise((r) => setImmediate(r));
    expect(on.id).toBeTruthy();
    await vi.advanceTimersByTimeAsync(SEARCH_SILENCE_MS - 5_000);
    on.searchHit({ searchId: on.id, sourceId: 'slow', items: [] });
    await vi.advanceTimersByTimeAsync(SEARCH_SILENCE_MS - 5_000);
    expect(ended).toBe('pending');
    await vi.advanceTimersByTimeAsync(10_000);
    expect([ended, hits]).toEqual([null, ['slow']]);
  });
});

describe('الفيلم المطلوب لا فيلم يشبه اسمه', () => {
  const movie = (title, year) => ({ title, year, type: 'movie' });
  const ok = (source, wanted) => judgeCopy({ title: source }, wanted).ok;
  it('الرقم في الاسم جزء منه', () => {
    expect(ok('فيلم Blade Runner مترجم', movie('Blade Runner 2049', 2017))).toBe(false);
    expect(ok('فيلم Blade Runner 2049 مترجم', movie('Blade Runner', 1982))).toBe(false);
    expect(ok('فيلم Wonder Woman مترجم', movie('Wonder Woman 1984', 2020))).toBe(false);
    expect(ok('فيلم Blade Runner 2049 2017 مترجم', movie('Blade Runner 2049', 2017))).toBe(true);
    expect(ok('فيلم Wonder Woman 1984 2020 مترجم', movie('Wonder Woman 1984', 2020))).toBe(true);
    expect(ok('فيلم Wonder Woman 2020 مترجم', movie('Wonder Woman 1984', 2020))).toBe(true);
    expect(ok('فيلم 1917 2019 مترجم', movie('1917', 2019))).toBe(true);
    expect(ok('فيلم Dune 2021 مترجم', movie('Dune', 2021))).toBe(true);
  });
});

describe('شاشة التحديث الإلزامي', () => {
  it('فُتحت بلا هدف ثم وصل التحديث الفعلي: الزر ينزّله', async () => {
    const doc = parseHTML('<!doctype html><html><body></body></html>').document;
    const downloadUpdate = vi.fn(async () => ({ ready: false }));
    vi.stubGlobal('VantaraDesktop', { requestResource() {}, downloadUpdate, openUpdatePage: async () => {}, onEvent: () => () => {} });
    const overlay = showForceUpdate({ doc });
    showForceUpdate({ doc, version: '9.9.9', desktop: { version: '9.9.9', url: 'https://github.com/x.exe' } });
    overlay.querySelector('.vfu__btn').click();
    await new Promise((r) => setTimeout(r, 20));
    expect(downloadUpdate).toHaveBeenCalledWith(expect.objectContaining({ version: '9.9.9' }));
    _resetForceUpdateForTests();
  });
});
