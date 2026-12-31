// لقطة المالك (31 ديسمبر 2026): AniList رفض (حدّه في الدقيقة) فقيل «تعذّر البحث» والاتصال سليم.
import { describe, expect, it, vi } from 'vitest';
import { searchAll } from './discover-feed.js';
import { distance, nearNames } from './near-names.js';
import { fromKitsu, searchSecond } from './second-index.js';

const work = (id, type, title, al, o = {}) => ({ id: String(id), type, attributes: { canonicalTitle: title, titles: { en_jp: title }, abbreviatedTitles: [], subtype: type === 'anime' ? 'TV' : 'manga', averageRating: '82.1', startDate: '2016-04-07', status: 'finished', posterImage: { large: `https://media.kitsu.app/${id}.jpg` }, ...o }, relationships: { mappings: { data: al ? [{ type: 'mappings', id: `m${id}` }] : [] } } });
const body = (type, list) => ({ data: list.map(([d]) => d), included: list.filter(([, al]) => al).map(([d, al]) => ({ id: `m${d.id}`, type: 'mappings', attributes: { externalSite: `anilist/${type}`, externalId: String(al) } })) });
const reply = (x) => ({ ok: true, json: async () => x });
const kitsu = async (url) => reply(url.includes('/anime?') ? body('anime', [[work(1, 'anime', 'Berserk', 33), 33], [work(2, 'anime', 'Berserk of Gluttony'), 0], [work(3, 'anime', 'Something Else', 9), 9]]) : body('manga', [[work(4, 'manga', 'Berserk', 30002), 30002], [work(5, 'manga', 'Berserk Hentai', 7, { nsfw: true }), 7]]));

describe('حين يرفض AniList', () => {
  it('فهرس ثانٍ يرد مكانه بالبطاقات نفسها وأرقامها، بلا ما لا صلة له ولا ما للكبار', async () => {
    const got = {};
    await searchAll('berserk', { fetchImpl: async () => { throw new Error('anilist_busy'); }, second: (q, o) => searchSecond(q, { ...o, fetchImpl: kitsu }), cinema: async () => [], onWorld: (w, l) => { got[w] = l; } });
    expect(got.anime.map((x) => [x.ref, x.title])).toEqual([['anime:33', 'Berserk']]);
    expect(got.manga.map((x) => [x.kind, x.title, x.year])).toEqual([['manga', 'Berserk', 2016]]);
  });
  it('الاثنان لا يردان: «تعذّر»، لا «لا نتائج»؛ وحين يرد AniList لا يُسأل الثاني', async () => {
    const got = {}, second = vi.fn(async () => { throw new Error('offline'); });
    await searchAll('x', { fetchImpl: async () => { throw new Error('offline'); }, second, cinema: async () => [], onWorld: (w, l) => { got[w] = l; } });
    expect([got.anime, got.manga, second.mock.calls.length]).toEqual([null, null, 1]);
    await searchAll('x', { fetchImpl: async () => reply({ data: { a: { media: [] }, m: { media: [] } } }), second, cinema: async () => [], onWorld: (w, l) => { got[w] = l; } });
    expect([got.anime, second.mock.calls.length]).toEqual([[], 1]);
    expect(fromKitsu(null, 'x')).toEqual([]);
  });
});

describe('«هل تقصد»', () => {
  const NAMES = ['Awakening', 'Infinite Awakening', 'Solo Leveling', 'One Piece', 'أمير التنس', 'Berserk', 'Monster'];
  it('حرف أو حرفان ناقصان أو مقلوبان، بالعربي وبالإنجليزي، والأقرب أولًا', () => {
    expect(nearNames('Awaking', NAMES)).toEqual(['Awakening', 'Infinite Awakening']);
    expect(nearNames('solo levling', NAMES)).toEqual(['Solo Leveling']);
    expect(nearNames('Bersrek', NAMES)).toEqual(['Berserk']);
    expect(nearNames('امير النتس', NAMES)).toEqual(['أمير التنس']);
  });
  it('كلمة قصيرة، أو بعيدة، أو صحيحة أصلًا: لا اقتراح', () => {
    expect([nearNames('one', NAMES), nearNames('Naruto', NAMES), nearNames('Berserk', NAMES)]).toEqual([[], [], []]);
    expect([distance('abc', 'abc', 2), distance('ab', 'ba', 2), distance('abcd', 'wxyz', 2)]).toEqual([0, 1, 3]);
  });
});
