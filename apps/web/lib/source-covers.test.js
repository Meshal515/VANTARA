// «أهم شيء نظافة الأعمال ثم الأغلفة، وخل الأغلفة تجي من مصادرك» (المالك، 2 يناير 2027)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createArtStore } from './art.js';
import { fromAnilist, withSources } from './discover-feed.js';
import { mangaContentVerdict } from './manga-meta.js';
import { _resetReach, probe, unreachable } from './reach.js';
import { coverRank } from './manga-cover.js';
import { betterCovers, coverCandidates, coverSources } from '../v35/covers.js';

const AL = 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx64053-a.jpg', WIDE = 'https://s4.anilist.co/file/anilistcdn/media/manga/banner/64053-b.jpg', SPARK = 'https://spark.example/umineko.jpg';
const umineko = { id: 'ext:umineko', coverImage: { extraLarge: AL, large: AL }, _work: { editions: [{ sourceId: 'ar.spark', manga: { thumbnailUrl: SPARK } }] } };
const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const size = { [AL]: [460, 650], [SPARK]: [300, 430], [WIDE]: [1900, 400] };
const saved = () => new Promise((r) => setTimeout(r, 340)); // الحفظ يُجمع في 300ms
const store = (skip = [], storage = memory()) => createArtStore({ storage, probe: vi.fn(async (url) => (size[url] && !skip.includes(url) ? { url, width: size[url][0], height: size[url][1] } : null)) });

describe('الغلاف من مصدرك', () => {
  it('عمل جاء من قائمة AniList وله نسخة عندك: غلاف المصدر أولًا ولو كان غلاف الخادم أو المعروف رسميًا', () => {
    expect(coverSources(umineko, { canonical: AL, known: AL }).map((c) => c.url)).toEqual([SPARK, AL]);
    expect(coverCandidates(umineko)[0]).toEqual({ url: SPARK, sourceId: 'ar.spark' });
  });

  it('غلاف AniList محفوظ من قبل: غلاف المصدر يحل محله من الفتحة التالية ولو كان أصغر، ويبقى البنر العريض', async () => {
    const disk = memory(), art = store([], disk);
    await art.decide('ext:umineko', { official: async () => ({ cover: AL, banner: WIDE }), sources: [] });
    await vi.waitFor(() => expect(art.get('ext:umineko')).toMatchObject({ cover: AL, banner: WIDE, wide: true }));
    expect(betterCovers(umineko, art.get('ext:umineko'))).toEqual([{ url: SPARK, sourceId: 'ar.spark' }]);
    await art.decide('ext:umineko', { sources: [{ url: SPARK, sid: 'ar.spark' }], later: true });
    expect(art.get('ext:umineko').cover).toBe(AL); // المعروض لا يتبدل والتطبيق مفتوح
    await saved();
    expect(store([], disk).get('ext:umineko')).toMatchObject({ cover: SPARK, banner: WIDE, wide: true });
  });

  it('الأجمل لا يفتح: يبقى المحسوم، ولا يُعاد السؤال إلا بعد أسبوع', async () => {
    const art = store([SPARK]);
    await art.decide('ext:umineko', { official: async () => ({ cover: AL }) });
    await art.decide('ext:umineko', { sources: [{ url: SPARK, sid: 'ar.spark' }], later: true });
    await vi.waitFor(() => expect(betterCovers(umineko, art.get('ext:umineko'))).toEqual([]));
    expect(art.get('ext:umineko').cover).toBe(AL);
    expect(betterCovers(umineko, art.get('ext:umineko'), Date.now() + 8 * 86_400_000)).toHaveLength(1);
  });

  it('نتيجة البحث: البطاقة الرسمية تلبس غلاف مصدرك، والرسمي احتياطها', () => {
    const [x] = withSources([{ kind: 'manga', ref: 'ext:umineko', title: 'Umineko', names: { english: 'Umineko' }, synonyms: [], cover: AL, small: AL }], [{ kind: 'manga', ref: 'ext:umineko', title: 'Umineko', cover: SPARK, small: SPARK, work: umineko }]);
    expect([x.cover, x.small, x.official]).toEqual([SPARK, SPARK, AL]);
  });
});

// «أغلبية الأغلفة أسطورية فيها، Asura الإنجليزي وتيم إكس… والفرق أجزاء من الثانية، لكنها تعوضك بجودة» (المالك، 2 يناير 2027)
describe('الأجمل لا الأسرع', () => {
  const P = 'eu.kanade.tachiyomi.extension', ASURA = `${P}.en.asurascans#1`, SWAT = `${P}.ar.mangaswat#2`, X = `${P}.ar.teamx#3`, LEK = `${P}.ar.mangalek#4`;
  const url = (n) => `https://${n}.example/c.jpg`, cand = (sid, n) => ({ url: url(n), sid, rank: coverRank(sid) });
  const timed = (times, storage = memory()) => createArtStore({ storage, probe: (u) => new Promise((r) => { const n = new URL(u).hostname.split('.')[0], t = times[n]; setTimeout(() => r(t?.fail ? null : { url: u, width: t?.w ?? 800, height: (t?.w ?? 800) * 1.45 }), t?.ms ?? 0); }) });
  const ask = async (art, list, opts) => { vi.useFakeTimers(); try { const at = Date.now(), p = art.decide('w', { sources: list, ...opts }).then((d) => ({ cover: d?.cover ?? null, ms: Date.now() - at })); await vi.advanceTimersByTimeAsync(13_000); return await p; } finally { vi.useRealTimers(); } };

  it('الترتيب: Asura ثم سوات ثم تيم إكس ثم البقية، والرسمي آخرها، أيًّا كان ترتيب النسخ', () => {
    const work = { id: 'ext:w', coverImage: { large: AL }, _work: { editions: [[LEK, 'lek'], [X, 'x'], [ASURA, 'asura'], [SWAT, 'swat']].map(([sourceId, n]) => ({ sourceId, manga: { thumbnailUrl: url(n) } })) } };
    expect(coverSources(work, { limit: 5 }).map((c) => c.url)).toEqual([url('asura'), url('swat'), url('x'), url('lek'), AL]);
  });

  it('Asura أبطأ بأجزاء من الثانية: يُنتظر ويفوز؛ ومن تأخر عن المهلة لا يعلّق الشاشة', async () => {
    expect(await ask(timed({ lek: { ms: 100 }, asura: { ms: 700 } }), [cand(LEK, 'lek'), cand(ASURA, 'asura')])).toEqual({ cover: url('asura'), ms: 700 });
    expect(await ask(timed({ lek: { ms: 100 }, asura: { ms: 4000 } }), [cand(LEK, 'lek'), cand(ASURA, 'asura')])).toEqual({ cover: url('lek'), ms: 1000 });
  });

  it('الأعلى فشل أو ليس فوقه أحد: لا انتظار بلا سبب', async () => {
    expect(await ask(timed({ x: { ms: 120 }, asura: { ms: 200, fail: true } }), [cand(X, 'x'), cand(ASURA, 'asura')])).toEqual({ cover: url('x'), ms: 200 });
    expect(await ask(timed({ asura: { ms: 150 }, lek: { ms: 5000 } }), [cand(LEK, 'lek'), cand(ASURA, 'asura')])).toEqual({ cover: url('asura'), ms: 150 });
  });

  it('محسوم من تيم إكس ثم عُرف عند Asura: يبقى ما دام التطبيق مفتوحًا، ويُلبس من الفتحة التالية، ثم يثبت', async () => {
    const disk = memory(), times = { x: { w: 2000 }, asura: { w: 800, ms: 3000 }, lek: {} }, art = timed(times, disk);
    const work = (...eds) => ({ id: 'w', _work: { editions: eds.map(([sourceId, n]) => ({ sourceId, manga: { thumbnailUrl: url(n) } })) } });
    await ask(art, [cand(X, 'x')]);
    const all = work([X, 'x'], [ASURA, 'asura'], [LEK, 'lek']);
    expect(betterCovers(all, art.get('w')).map((c) => c.url)).toEqual([url('asura')]);
    await ask(art, [cand(ASURA, 'asura')], { later: true });
    expect([art.get('w').cover, betterCovers(all, art.get('w'))]).toEqual([url('x'), []]);
    await saved();
    const next = timed(times, disk);
    expect([next.get('w').cover, betterCovers(all, next.get('w'))]).toEqual([url('asura'), []]);
  });

  it('غلاف صغير عند الأعلى لا يحل محل غلاف كبير محسوم', async () => {
    const disk = memory(), art = timed({ x: { w: 1200 }, asura: { w: 260 } }, disk);
    await ask(art, [cand(X, 'x')]); await ask(art, [cand(ASURA, 'asura')], { later: true }); await saved();
    expect(timed({}, disk).get('w').cover).toBe(url('x'));
  });

  it('حُذف Asura قبل الفتحة التالية: لا يُلبس غلافه', async () => {
    const disk = memory(), art = timed({}, disk);
    await ask(art, [cand(X, 'x')]); await ask(art, [cand(ASURA, 'asura')], { later: true });
    art.forgetSources(new Set([X])); await saved();
    expect(timed({}, disk).get('w').cover).toBe(url('x'));
  });
});

describe('قوائم «اكتشف»: السؤال في الخلفية يعود بالغلاف', () => {
  beforeEach(() => { globalThis.localStorage = memory(); _resetReach(); });
  const works = [{ ref: 'ext:a', work: { id: 'ext:a' } }, { ref: 'ext:b', work: { id: 'ext:b' } }];
  const ask = vi.fn(async (w) => (w.id === 'ext:a' ? { found: true, sure: true, editions: [{ sourceId: 's' }] } : { found: false, sure: true }));
  it('ما وُجد يُحسم غلافه من نسخته مرة، وما لم يوجد يُترك، ولا يُسأل عن أحدهما ثانية', async () => {
    const onFound = vi.fn();
    await probe(works, { ask, onFound });
    await probe(works, { ask, onFound });
    expect(onFound.mock.calls).toEqual([[works[0].work, [{ sourceId: 's' }]]]);
    expect([ask.mock.calls.length, unreachable('ext:a'), unreachable('ext:b')]).toEqual([2, false, true]);
  });
  it('«موجود» محفوظ من قبل التحديث بلا غلاف: يُسأل مرة أخرى ليأتي غلافه', async () => {
    globalThis.localStorage.setItem('vantara.reach.v1', JSON.stringify({ 'ext:a': { v: 'yes', at: Date.now() }, 'ext:b': { v: 'no', at: Date.now() } }));
    ask.mockClear();
    const onFound = vi.fn();
    await probe(works, { ask, onFound });
    expect([ask.mock.calls.length, onFound.mock.calls.length]).toEqual([1, 1]);
  });
});

it('عمل فُحص ولا وسم يكشفه: لا في القوائم ولا في البحث ولا عند مصدر', () => {
  const m = { id: 217515, type: 'MANGA', title: { english: 'My Girlfriend Returned as a Dragon' }, genres: ['Romance'], tags: [], coverImage: { large: AL } };
  expect([fromAnilist(m), fromAnilist(m, { search: true }), mangaContentVerdict(m.title.english, [m])]).toEqual([null, null, 'ecchi']);
});
