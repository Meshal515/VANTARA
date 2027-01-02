// «أهم شيء نظافة الأعمال ثم الأغلفة، وخل الأغلفة تجي من مصادرك» (المالك، 2 يناير 2027)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createArtStore } from './art.js';
import { fromAnilist, withSources } from './discover-feed.js';
import { mangaContentVerdict } from './manga-meta.js';
import { _resetReach, probe, unreachable } from './reach.js';
import { coverCandidates, coverSources } from '../v35/covers.js';

const AL = 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx64053-a.jpg', WIDE = 'https://s4.anilist.co/file/anilistcdn/media/manga/banner/64053-b.jpg', SPARK = 'https://spark.example/umineko.jpg';
const umineko = { id: 'ext:umineko', coverImage: { extraLarge: AL, large: AL }, _work: { editions: [{ sourceId: 'ar.spark', manga: { thumbnailUrl: SPARK } }] } };
const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const size = { [AL]: [460, 650], [SPARK]: [300, 430], [WIDE]: [1900, 400] };
const store = (skip = []) => createArtStore({ storage: memory(), probe: vi.fn(async (url) => (size[url] && !skip.includes(url) ? { url, width: size[url][0], height: size[url][1] } : null)) });

describe('الغلاف من مصدرك', () => {
  it('عمل جاء من قائمة AniList وله نسخة عندك: غلاف المصدر أولًا ولو كان غلاف الخادم أو المعروف رسميًا', () => {
    expect(coverSources(umineko, { canonical: AL, known: AL }).map((c) => c.url)).toEqual([SPARK, AL]);
    expect(coverCandidates(umineko)[0]).toEqual({ url: SPARK, sourceId: 'ar.spark' });
  });

  it('غلاف AniList محفوظ من قبل: غلاف المصدر يحل محله ولو كان أصغر، ويبقى البنر العريض', async () => {
    const art = store();
    await art.decide('ext:umineko', { official: async () => ({ cover: AL, banner: WIDE }), sources: [] });
    await vi.waitFor(() => expect(art.get('ext:umineko')).toMatchObject({ cover: AL, banner: WIDE, wide: true }));
    await art.decide('ext:umineko', { sources: [{ url: SPARK, sid: 'ar.spark' }], refresh: true });
    expect(art.get('ext:umineko')).toMatchObject({ cover: SPARK, banner: WIDE, wide: true });
  });

  it('غلاف المصدر لا يفتح: يبقى الرسمي ويُعلَّم، فلا يُعاد السؤال في كل رسم', async () => {
    const art = store([SPARK]);
    await art.decide('ext:umineko', { official: async () => ({ cover: AL }), sources: [{ url: SPARK, sid: 'ar.spark' }] });
    expect(art.get('ext:umineko')).toMatchObject({ cover: AL, tried: 1 });
  });

  it('نتيجة البحث: البطاقة الرسمية تلبس غلاف مصدرك، والرسمي احتياطها', () => {
    const [x] = withSources([{ kind: 'manga', ref: 'ext:umineko', title: 'Umineko', names: { english: 'Umineko' }, synonyms: [], cover: AL, small: AL }], [{ kind: 'manga', ref: 'ext:umineko', title: 'Umineko', cover: SPARK, small: SPARK, work: umineko }]);
    expect([x.cover, x.small, x.official]).toEqual([SPARK, SPARK, AL]);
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
