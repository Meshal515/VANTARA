/** «أعمال الإيتشي كلها… عدا موشوكو تينسي»، و«في أعمال تستحق تبقى» (المالك، 31 ديسمبر 2026). الأرقام من AniList في ذلك اليوم. */
import { describe, expect, it } from 'vitest';
import { ecchiAnime } from './adult-filter.js';
import { cleanHome, discoverAnime, normalize, parseHome, searchAnime } from './anime-meta.js';
import { fromAnilist } from './discover-feed.js';

const media = (romaji, averageScore, o = {}) => ({ id: romaji.length * 1000 + (averageScore ?? 0), type: 'ANIME', title: { romaji, english: null, native: null }, genres: ['Comedy', 'Ecchi'], averageScore, popularity: 200_000, coverImage: { extraLarge: 'https://s4.anilist.co/c.jpg' }, bannerImage: 'https://s4.anilist.co/b.jpg', ...o });
const DIRTY = [['High School DxD', 69], ['Highschool of the Dead', 66], ['To LOVE-Ru', 65], ['Shinmai Maou no Testament', 62], ['Monster Musume no Iru Nichijou', 65], ['Sin: Nanatsu no Taizai', 51], ['Sono Bisque Doll wa Koi wo Suru', 80], ['Panty & Stocking with Garterbelt', 76], ['Onii-chan wa Oshimai!', 75], ['Yeni Ecchi', null]];
const STAYS = [['Mushoku Tensei: Isekai Ittara Honki Dasu', 81], ['Mushoku Tensei III: Isekai Ittara Honki Dasu Part 2', null], ['Kono Subarashii Sekai ni Shukufuku wo!', 79], ['Shokugeki no Souma: Gou no Sara', 71], ['Nanatsu no Taizai', 72], ['Kizumonogatari III: Reiketsu-hen', 87], ['Crayon Shin-chan', 74]];

describe('الإيتشي في الأنمي', () => {
  it('الوسخ يذهب ولو اشتهر وعلا تقييمه، والقوي يبقى بأجزائه كلها ولو ضعف جزء', () => {
    expect(DIRTY.filter(([t, s]) => !ecchiAnime(media(t, s))).map(([t]) => t)).toEqual([]);
    expect(STAYS.filter(([t, s]) => ecchiAnime(media(t, s))).map(([t]) => t)).toEqual([]);
  });
  it('عمل بلا وسم إيتشي لا يُمسّ، والحكم واحد بشكل AniList وبشكل الواجهة', () => {
    expect(ecchiAnime(media('Frieren', 60, { genres: ['Drama'] }))).toBe(false);
    for (const [t, s] of [...DIRTY, ...STAYS]) expect(ecchiAnime(normalize(media(t, s))), t).toBe(ecchiAnime(media(t, s)));
  });
  const page = { media: [media('High School DxD', 69), media('Mushoku Tensei: Isekai Ittara Honki Dasu', 81), media('Frieren', 90, { genres: ['Drama'] })] };
  const titles = (items) => items.map((m) => m.title);
  const KEPT = ['Mushoku Tensei: Isekai Ittara Honki Dasu', 'Frieren'];
  it('لا في البنر ولا الرائج ولا الموسم ولا جدول الأسبوع، ولا في رئيسية حُفظت قبل القاعدة', () => {
    const at = Math.floor(Date.now() / 1000), airing = (d) => ({ airingSchedules: page.media.map((m, i) => ({ episode: 3, airingAt: at + d * 3600 + i, media: m })) });
    const home = parseHome({ trending: page, season: page, popular: page, top: page, schedule: airing(-30), upcoming: airing(30) });
    for (const k of ['hero', 'trending', 'season', 'popular', 'top', 'latest', 'week']) expect([k, titles(home[k]).includes('High School DxD'), titles(home[k]).includes(KEPT[0])]).toEqual([k, false, true]);
    expect(titles(cleanHome({ trending: page.media.map(normalize), fetchedAt: 5 }).trending)).toEqual(KEPT);
    expect(cleanHome(null)).toBeNull();
  });
  it('التصفّح بلا كلمة بحث بلا إيتشي، ومن بحث عنه باسمه يجده', async () => {
    const opts = { fetchImpl: async () => ({ ok: true, json: async () => ({ data: { Page: { pageInfo: { hasNextPage: false }, ...page } } }) }) };
    expect(titles((await discoverAnime({}, opts)).items)).toEqual(KEPT);
    expect(titles((await searchAnime({ genre: 'Comedy' }, opts)).items)).toEqual(KEPT);
    expect(titles((await searchAnime({ search: 'dxd' }, opts)).items)).toContain('High School DxD');
    expect(titles((await discoverAnime({ search: 'dxd' }, opts)).items)).toContain('High School DxD');
  });
  it('«اكتشف» يقبل ما يستحق من الأنمي، والمانجا بقاعدتها كما كانت', () => {
    expect(fromAnilist(media('Mushoku Tensei: Isekai Ittara Honki Dasu', 81))?.title).toBeTruthy();
    expect(fromAnilist(media('High School DxD', 69))).toBeNull();
    expect(fromAnilist(media('Mushoku Tensei: Isekai Ittara Honki Dasu', 81, { type: 'MANGA' }))).toBeNull();
  });
});
