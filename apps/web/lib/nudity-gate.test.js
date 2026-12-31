/**
 * «جمع كل الأعمال اللي فيها عري واضح… واحذفها كلها. سكول دي اكس دي حذفتها من قسم الأنمي، رحت عند السينما لقيتها موجودة. احذف من الكتالوج
 * نفسه، ومهما ضاف كتالوج، ومهما تغير اسمه» و«أعمال إيتشي كثيرة ما فيها عري» (المالك، 31 ديسمبر 2026). الأرقام أرقام الأعمال الحقيقية.
 */
import { describe, expect, it } from 'vitest';
import { normalizeAddonMeta } from './addon-anime.js';
import { cleanHome, discoverAnime, normalize as anime, parseHome, searchAnime } from './anime-meta.js';
import { normalize as cinema } from './cinema-meta.js';
import { fromAnilist } from './discover-feed.js';
import { isNudeKey, isNudeWork } from './nudity-gate.js';
import { NUDITY_LIST } from './nudity-list.js';
import { isRemovedAny } from './removed-works.js';

const media = (id, romaji, o = {}) => ({ id, type: 'ANIME', title: { romaji, english: null, native: null }, genres: ['Comedy', 'Ecchi'], coverImage: { extraLarge: 'https://x/a.jpg', large: 'https://x/a.jpg' }, format: 'TV', episodes: 12, status: 'FINISHED', popularity: 1000, ...o });
const DXD = media(11617, 'High School DxD'), MUSHOKU = media(108465, 'Mushoku Tensei: Isekai Ittara Honki Dasu'), DARLING = media(132405, 'Sono Bisque Doll wa Koi wo Suru');
const titles = (items) => items.map((m) => m.title);

describe('عمل فيه عري واضح غير موجود في التطبيق', () => {
  it('في كل قسم وكل كتالوج، بأي رقم يعرفه به ذلك الموقع', () => {
    expect(anime(DXD)).toBeNull();
    expect(cinema({ id: 'tt2230051', type: 'series', name: 'High School DxD', genres: ['Animation'] })).toBeNull(); // حيث وجده المالك
    expect(fromAnilist(DXD, { search: true })).toBeNull();
    for (const id of ['kitsu:6550', 'mal:11617', 'anilist:11617']) expect([id, normalizeAddonMeta({ id, name: 'x', type: 'series' })]).toEqual([id, null]);
    for (const key of ['anime:11617', 'anime:11617:3', 'cinema:tt2230051', 'tt2230051:1:4', 'tmdb:tv:45950']) expect([key, isRemovedAny([key])]).toEqual([key, true]); // بوابة كل كرت وكل فتح
    expect(isNudeWork({ id: 'tmdb:45950', type: 'series', name: 'x' })).toBe(true);
  });
  it('مهما تغيّر اسمه: مصدر بلا أرقام يُعرف باسمه بأي لغة وبأي زيادة عليه', () => {
    for (const title of ['High School DxD', 'ハイスクールD×D', 'High School D×D HERO (Uncensored)', 'High School DxD Season 2', 'أنمي High School DxD الموسم الثالث مترجم', 'HIGHSCHOOL OF THE DEAD', 'To LOVE-Ru Darkness'])
      expect([title, isNudeWork({ id: '/watch/9', title }, { animated: true })]).toEqual([title, true]);
    expect(isNudeWork({ url: '/9', title: 'أنمي High School DxD مترجم' })).toBe(true); // مصدر سينما فيه أنمي
  });
  it('لا يعود من رئيسية حُفظت قبل السجل، ولا من بحث باسمه', async () => {
    const card = { id: 11617, title: 'High School DxD', genres: ['Ecchi'] }, keep = { id: 108465, title: 'Mushoku Tensei', genres: ['Ecchi'] };
    expect(titles(cleanHome({ trending: [card, keep] }).trending)).toEqual(['Mushoku Tensei']);
    expect(cleanHome(null)).toBeNull();
    const page = { media: [DXD, MUSHOKU] }, opts = { fetchImpl: async () => ({ ok: true, json: async () => ({ data: { Page: { pageInfo: { hasNextPage: false }, ...page } } }) }) };
    expect(titles((await searchAnime({ search: 'dxd' }, opts)).items)).toEqual([MUSHOKU.title.romaji]);
    expect(titles((await discoverAnime({}, opts)).items)).toEqual([MUSHOKU.title.romaji]);
    expect(titles(parseHome({ trending: page, season: page, popular: page, top: page }).trending)).toEqual([MUSHOKU.title.romaji]);
  });
});

describe('وما ليس فيه عري يبقى', () => {
  it('الإيتشي بلا عري عمل كغيره، في الواجهات وفي البحث', () => {
    for (const m of [MUSHOKU, DARLING, media(15809, 'Hataraku Maou-sama!'), media(18679, 'Kill la Kill'), media(28171, 'Shokugeki no Souma'), media(21202, 'Kono Subarashii Sekai ni Shukufuku wo!')]) expect([m.title.romaji, anime(m)?.id, fromAnilist(m)?.n]).toEqual([m.title.romaji, m.id, m.id]);
  });
  it('مسلسل حي يحمل اسم أنمي محجوب لا يُمس، ورقم وحده بلا موقعه لا يُحكم به', () => {
    expect(isNudeWork({ id: 'x', title: 'Euphoria' }, { animated: true })).toBe(true);
    expect(cinema({ id: 'tt8772296', type: 'series', name: 'Euphoria', genres: ['Drama'] })?.title).toBe('Euphoria');
    expect([isNudeKey('11617'), isNudeKey('mal:manga:11617'), isNudeKey(''), isNudeWork(null)]).toEqual([false, false, false, false]);
  });
  it('السجل كامل: أكثر من ألفي عمل بأرقامها في المواقع الستة وبأسمائها', () => {
    expect(NUDITY_LIST.works).toBeGreaterThan(2200);
    for (const k of ['anilist', 'mal', 'kitsu', 'imdb', 'tv', 'movie', 'tvdb', 'names']) expect([k, NUDITY_LIST[k].length > 20]).toEqual([k, true]);
  });
});
