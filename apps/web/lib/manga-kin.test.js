import { expect, it, vi } from 'vitest';
import { fetchMangaVolumes, kinBanner, matchMangaArt } from './manga-meta.js';

const edge = (relationType, type, bannerImage) => ({ relationType, node: { type, bannerImage } });
const work = (extra) => ({ id: 1, title: { romaji: 'Lookism' }, synonyms: [], genres: [], coverImage: { large: 'c' }, bannerImage: null, ...extra });
it('بنر المانجا أولًا، ثم أنميها، ثم جزؤها، وظهور شخصية في عمل آخر ليس قرابة', () => {
  const kin = { edges: [edge('CHARACTER', 'MANGA', 'crossover'), edge('SEQUEL', 'MANGA', 'sequel'), edge('ADAPTATION', 'ANIME', 'anime')] };
  expect(matchMangaArt('Lookism', [work({ bannerImage: 'own', relations: kin })]).banner).toBe('own');
  expect(matchMangaArt('Lookism', [work({ relations: kin })]).banner).toBe('anime');
  expect(kinBanner({ relations: { edges: kin.edges.slice(0, 2) } })).toBe('sequel');
  expect(kinBanner({ relations: { edges: kin.edges.slice(0, 1) } })).toBeNull();
  expect(kinBanner({})).toBeNull();
});
const ID = '32d76d19-8a05-4db0-9fc2-e0b0648fe9d0';
const dex = (id, al, title, tags = []) => ({ id, attributes: { title: { en: title }, altTitles: [], links: al ? { al: String(al) } : {}, tags: tags.map((t) => ({ attributes: { name: { en: t } } })) } });
const server = (manga, covers) => vi.fn(async (url) => ({ ok: true, json: async () => ({ data: String(url).includes('/cover') ? covers : manga }) }));
it('أغلفة المجلدات للعمل نفسه برقمه، غلاف لكل مجلد بترتيبها، ولا اسم ملف غريب يصير رابطًا', async () => {
  const covers = [['1', 'a.jpg'], ['1', 'a2.jpg'], ['2', 'b.png'], ['3', '../../x.jpg'], ['4', 'd.jpg']].map(([volume, fileName]) => ({ attributes: { volume, fileName } }));
  const got = await fetchMangaVolumes('Berserk', { officialId: 30002, fetchImpl: server([dex('00000000-0000-0000-0000-000000000000', 5, 'Berserk'), dex(ID, 30002, 'Berserk (2016)')], covers) });
  expect(got).toEqual(['a.jpg', 'b.png', 'd.jpg'].map((f) => `https://uploads.mangadex.org/covers/${ID}/${f}.512.jpg`));
});
it('اسم يحمله عملان بلا رقم، أو عمل للكبار، أو شبكة مقطوعة: لا شيء', async () => {
  const cover = [{ attributes: { volume: '1', fileName: 'a.jpg' } }];
  expect(await fetchMangaVolumes('Solo', { fetchImpl: server([dex(ID, null, 'Solo'), dex(ID, null, 'Solo')], cover) })).toEqual([]);
  expect(await fetchMangaVolumes('Solo', { officialId: 9, fetchImpl: server([dex(ID, 9, 'Solo', ['Hentai'])], cover) })).toEqual([]);
  expect(await fetchMangaVolumes('Solo', { fetchImpl: async () => { throw new Error('offline'); } })).toEqual([]);
});

it('الاسم الرسمي يسبق الاسم البديل: عمل آخر يحمل الاسم بديلًا لا يأخذ مكان صاحبه', () => {
  const other = work({ id: 7, title: { romaji: 'Lookism Gaiden' }, synonyms: ['Lookism'], bannerImage: 'other' }), mine = work({ id: 8, bannerImage: 'mine' });
  expect(matchMangaArt('Lookism', [other, mine]).banner).toBe('mine');
});
it('على الجوال تُطلب MangaDex بطريق التطبيق لا بـfetch المتصفح الذي ترفضه', async () => {
  const { dexFetch } = await import('./dex-fetch.js');
  const request = vi.fn(async () => ({ body: '{"data":[1]}', text: '{"data":[1]}' })), web = vi.fn();
  vi.stubGlobal('fetch', web);
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true, Plugins: { AddonEngine: { request, cancel: async () => {} } } });
  try {
    const r = await dexFetch('https://api.mangadex.org/manga?limit=1');
    expect([request.mock.calls.length, web.mock.calls.length, r.ok, (await r.json())?.data]).toEqual([1, 0, true, [1]]);
  } finally { vi.unstubAllGlobals(); }
});

it('وعلى ويندوز بجسره، ورد غير ناجح يبقى غير ناجح', async () => {
  const { dexFetch } = await import('./dex-fetch.js');
  const requestResource = vi.fn(async ({ url }) => (url.includes('busy') ? { status: 503, text: '' } : { status: 200, text: '{"data":[2]}' }));
  vi.stubGlobal('VantaraDesktop', { requestResource });
  try {
    expect((await (await dexFetch('https://api.mangadex.org/manga')).json()).data).toEqual([2]);
    expect(await dexFetch('https://api.mangadex.org/busy')).toMatchObject({ ok: false, status: 503 });
  } finally { vi.unstubAllGlobals(); }
});
