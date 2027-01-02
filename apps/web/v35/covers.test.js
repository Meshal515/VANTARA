import { describe, expect, it, vi } from 'vitest';
import { coverPreview } from './covers.js';

describe('coverPreview', () => {
  it('pairs a heavy Team-X cover with its light thumbnail', () => {
    expect(coverPreview('https://olympustaff.com/images/manga/b27aa95a.webp')).toBe('https://olympustaff.com/images/manga/thumbnail_b27aa95a.webp');
    expect(coverPreview('https://olympustaff.com/images/manga/thumbnail_b27aa95a.webp')).toBeNull();
    expect(coverPreview('https://uploads.mangadex.org/covers/x/y.jpg.512.jpg')).toBeNull();
    expect(coverPreview(null)).toBeNull();
  });
});

describe('nativeCover (#311 D-004، D-020)', () => {
  // «المصادر أبيها تتحمل أغلفتها بسرعة جدًا» (المالك، 2 يناير 2027): أغلفة الصفحة المفتوحة كانت تنتظر خلف أغلفة شاشة تركها
  it('غلاف الصفحة المفتوحة يسبق ما ينتظر من شاشة قبلها، وبترتيبه', async () => {
    vi.resetModules();
    const order = [], open = [];
    vi.doMock('../lib/extension-engine.js', () => ({ default: { isAvailable: () => true, cover: (_s, url) => { order.push(url.split('/').pop()); return new Promise((r) => open.push(() => r(`file:///${url}`))); } } }));
    const { nativeCover } = await import('./covers.js');
    for (let i = 0; i < 20; i += 1) void nativeCover(`https://site/home${i}`, 'a');
    void nativeCover('https://site/now1', 'b', { urgent: true }); void nativeCover('https://site/now2', 'b', { urgent: true });
    expect(order).toHaveLength(10);
    for (const done of open.splice(0, 3)) done();
    await vi.waitFor(() => expect(order).toHaveLength(13));
    expect(order.slice(10)).toEqual(['now1', 'now2', 'home10']);
    vi.doUnmock('../lib/extension-engine.js');
  });
  it('طلب لكل (مصدر، رابط)، لا يبقى معلقًا بعد الاستقرار، والفشل لا يُحفظ والناجح من الفهرس', async () => {
    vi.resetModules();
    const cover = vi.fn(async (sourceId, url) => (sourceId === 'bad' ? Promise.reject(new Error('403')) : `file:///${sourceId}/${url.split('/').pop()}`));
    vi.doMock('../lib/extension-engine.js', () => ({ default: { isAvailable: () => true, cover } }));
    const { nativeCover, _inflightCovers } = await import('./covers.js');
    const url = 'https://site/x.jpg';
    const [a, b] = await Promise.all([nativeCover(url, 'bad'), nativeCover(url, 'good')]);
    expect(a).toBeNull();
    expect(b).toBe('file:///good/x.jpg');
    expect(cover).toHaveBeenCalledTimes(2); // مصدران لا يتشاركان نتيجة أحدهما
    expect(_inflightCovers()).toBe(0);
    await nativeCover(url, 'good');
    expect(cover).toHaveBeenCalledTimes(2); // الناجح من الفهرس
    const other = 'https://site/y.jpg';
    await nativeCover(other, 'bad'); await nativeCover(other, 'bad');
    expect(cover).toHaveBeenCalledTimes(4); // الفاشل يُعاد طلبه
    vi.doUnmock('../lib/extension-engine.js');
  });
});

describe('a cover that failed in the first batch gets one patient retry (owner: most manga extensions showed empty covers)', () => {
  it('the retry asks the engine for a longer budget, through a narrower queue, and a failure is counted with its reason', async () => {
    vi.resetModules();
    let calls = 0;
    let active = 0;
    let peak = 0;
    const cover = vi.fn(async (_sourceId, url, options) => {
      calls += 1;
      if (!options?.budgetMs) throw new Error('timeout');
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return url.includes('dead') ? Promise.reject(new Error('cover HTTP 403')) : `file:///${url.split('/').pop()}`;
    });
    vi.doMock('../lib/extension-engine.js', () => ({ default: { isAvailable: () => true, cover } }));
    const { nativeCover, PATIENT_BUDGET_MS } = await import('./covers.js');
    const { _pending } = await import('../lib/source-report.js');
    const src = 'eu.kanade.tachiyomi.extension.ar.hizomanga#77';
    const urls = Array.from({ length: 8 }, (_, i) => `https://hizo.example/c${i}.jpg`);
    const first = await Promise.all(urls.map((u) => nativeCover(u, src)));
    expect(first.every((x) => x === null)).toBe(true);
    const retried = await Promise.all(urls.map((u) => nativeCover(u, src, { patient: true })));
    expect(retried).toEqual(urls.map((u) => `file:///${u.split('/').pop()}`));
    expect(cover.mock.calls.filter((c) => c[2]?.budgetMs === PATIENT_BUDGET_MS)).toHaveLength(8);
    expect(peak).toBeLessThanOrEqual(2);
    // نجح بعد الإعادة: من الفهرس بلا طلب
    await nativeCover(urls[0], src);
    expect(calls).toBe(16);
    // والفاشل بعد الصبر سببه في التشخيص، بمعرّف يقبله الخادم
    expect(await nativeCover('https://hizo.example/dead.jpg', src, { patient: true })).toBeNull();
    expect(_pending()).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: 'eu.kanade.tachiyomi.extension.ar.hizomanga.77', stage: 'cover', outcome: 'timeout' }),
      expect.objectContaining({ sourceId: 'eu.kanade.tachiyomi.extension.ar.hizomanga.77', stage: 'cover_retry', outcome: 'error', reason: 'cover HTTP 403' }),
    ]));
    vi.doUnmock('../lib/extension-engine.js');
  });
});

describe('backfillEdition: restored server events carry no cover and no edition URL (owner: Stable on a server shows letters, opening a work waits 7s)', () => {
  it('finds the work by its exact title in the event source, remembers the cover once, and never takes a different work', async () => {
    vi.resetModules();
    const search = vi.fn(async (_sid, query) => ({
      mangas: [
        { url: 'https://s/other', title: 'The Crown Prince', thumbnailUrl: 'https://s/wrong.jpg' },
        { url: 'https://s/crown', title: query, thumbnailUrl: 'https://s/crown.jpg' },
      ],
    }));
    vi.doMock('../lib/extension-engine.js', () => ({ default: { isAvailable: () => true, search, cover: vi.fn() } }));
    const { backfillEdition, knownCover, pendingBackfill } = await import('./covers.js');
    const asked = { work: 'ext:crown', title: "The Crown Prince's Fiancée", sources: ['teamx'] };
    const [a, b] = await Promise.all([backfillEdition(asked), backfillEdition(asked)]);
    expect(a.manga).toMatchObject({ url: 'https://s/crown', thumbnailUrl: 'https://s/crown.jpg' });
    expect(b).toEqual(a);
    expect(search).toHaveBeenCalledTimes(1); // طلب واحد لعمل واحد
    expect(knownCover('ext:crown')).toBe('https://s/crown.jpg');
    expect(pendingBackfill('ext:crown')).toBeNull();
    // لا عنوان مطابق: لا غلاف مأخوذ من عمل آخر، ولا إعادة سؤال خلال عشر دقائق
    search.mockResolvedValue({ mangas: [{ url: 'https://s/x', title: 'Something Else', thumbnailUrl: 'https://s/x.jpg' }] });
    expect(await backfillEdition({ work: 'ext:none', title: 'Nothing Like It', sources: ['teamx'] })).toBeNull();
    expect(knownCover('ext:none')).toBeNull();
    await backfillEdition({ work: 'ext:none', title: 'Nothing Like It', sources: ['teamx'] });
    expect(search).toHaveBeenCalledTimes(2);
    vi.doUnmock('../lib/extension-engine.js');
  });
});
