import { describe, expect, it } from 'vitest';
import { askAniList, askMangaDex, judgeTitle, mediaStain, sourceStain } from './spotless.js';

const clean = (o = {}) => ({ id: 1, format: 'MANGA', isAdult: false, genres: ['Action', 'Fantasy'], tags: [{ name: 'Magic', category: 'Theme-Fantasy', isAdult: false }], title: { english: 'Ash of the Ninth', romaji: 'Kyuu no Hai' }, synonyms: [], description: 'A smith walks home.', popularity: 10, ...o });
const tag = (name, category = 'Cast-Traits', isAdult = false) => ({ name, category, isAdult });

describe('a work enters only when nothing about it is dirty', () => {
  it('a clean work passes', () => expect(mediaStain(clean())).toBe(null));
  // رومانسي في تصنيفه وعري في وسومه: كان فلتر القوائم يعدّه نظيفًا
  it.each([
    ['a nudity tag under harmless genres', { tags: [tag('Nudity')] }], ['anything from the sexual tags', { tags: [tag('Masochism', 'Sexual Content', true)] }], ['a harem', { tags: [tag('Female Harem', 'Theme-Romance')] }],
    ["boys' love", { tags: [tag("Boys' Love", 'Theme-Romance')] }], ['ecchi', { genres: ['Ecchi'] }], ['an adult flag', { isAdult: true }], ['an adult flag nobody answered', { isAdult: undefined }],
    ['nothing said about it at all', { genres: [], tags: [] }], ['a story that says so', { description: 'Sold to a <i>brothel</i>, she…' }], ['a second name that says so', { synonyms: ['Ash R-18'] }],
  ])('%s keeps it out', (_, o) => expect(mediaStain(clean(o))).toBeTruthy());

  it('two works share a name and one is dirty: neither enters', () => {
    expect(judgeTitle('Ash of the Ninth', [clean(), clean({ id: 2, genres: ['Ecchi'] })]).why).toBe('genre:ecchi');
    expect(judgeTitle('Ash of the Ninth', [clean(), clean({ id: 3, popularity: 90 })]).media.id).toBe(3);
  });
  it('a name AniList does not know is not a clean name', () => { expect(judgeTitle('Never Heard', [clean()])).toEqual({ why: 'unknown' }); expect(judgeTitle('Ash of the Ninth', [])).toEqual({ why: 'unknown' }); });
  it('silence is not a testimony: a refused request throws', async () => {
    await expect(askAniList(['A'], { fetchImpl: async () => ({ ok: false, status: 429 }) })).rejects.toMatchObject({ status: 429 });
    await expect(askMangaDex('A', 1, { fetchImpl: async () => ({ ok: false, status: 503 }) })).rejects.toMatchObject({ status: 503 });
  });
});

describe('the second witness', () => {
  const work = (o) => ({ attributes: { title: { en: 'Ash of the Ninth' }, altTitles: [], contentRating: 'safe', links: { al: '1' }, tags: [], availableTranslatedLanguages: ['en'], ...o } });
  const ask = (...data) => askMangaDex('Ash of the Ninth', 1, { fetchImpl: async () => ({ ok: true, json: async () => ({ data }) }) });
  it('safe is the only clean rating', async () => {
    expect((await ask(work({}))).why).toBe(null);
    for (const contentRating of ['suggestive', 'erotica', 'pornographic', undefined]) expect((await ask(work({ contentRating }))).why).toMatch(/^dex:/);
  });
  it('a tag its rating forgot still counts', async () => expect((await ask(work({ tags: [{ attributes: { name: { en: 'Girls\' Love' } } }] }))).why).toBe('dex:girls love'));
  it('another work of the same name with its own number does not condemn it, an unnumbered one does', async () => {
    expect((await ask(work({}), work({ links: { al: '77' }, contentRating: 'erotica' }))).why).toBe(null);
    expect((await ask(work({}), work({ links: null, contentRating: 'erotica' }))).why).toBe('dex:erotica');
  });
  it('says when it is already in Arabic, and when it does not know the work', async () => {
    expect((await ask(work({ availableTranslatedLanguages: ['en', 'ar'], altTitles: [{ ar: 'رماد' }] })))).toMatchObject({ arabic: true, names: ['رماد'] });
    expect(await ask(work({ title: { en: 'Else' }, links: { al: '5' } }))).toBe(null);
  });
});

it('the page of the work in its own source can still refuse it', () => {
  expect(sourceStain({ title: 'Ash', genre: 'Action, Fantasy', description: 'A smith.' })).toBe(null);
  expect(sourceStain({ title: 'Ash', genre: 'Action, Mature' })).toBe('source:mature');
  expect(sourceStain({ title: 'Ash', description: 'For mature audiences only' })).toBe('source:story');
  expect(sourceStain(null)).toBe('unread');
});
