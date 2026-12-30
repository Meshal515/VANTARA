import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { imdbBackdrop, officialArt, officialBackdrops } from './official-art.js';

const WEB = new URL('../', import.meta.url).pathname;
const SOURCE = readFileSync(join(WEB, 'lib/official-art.js'), 'utf8');
const metahub = (imdb, size = 'large') => `https://images.metahub.space/background/${size}/${imdb}/img`;
const TVDB = 'https://artworks.thetvdb.com/banners/';
const ONE_PIECE = 'tt0388629';
const NIER = { imdb: 'tt18311412', fanart: `${TVDB}v4/series/416998/backgrounds/63ab4138477ef.jpg` };
afterEach(() => { vi.unstubAllGlobals(); });

describe('البنر الرسمي أولًا', () => {
  it('NieR (بلاغ المالك): لا رسم الفان من metahub بأي مقاس، بل صورة العمل الرسمية', () => {
    expect(officialBackdrops(NIER)).toEqual([NIER.fanart]);
    for (const size of ['small', 'medium', 'large']) expect(imdbBackdrop(NIER.imdb, size)).toBe(NIER.fanart);
    // عمل محفوظ على الجهاز من قبل، أو جاء رابطه من كتالوج السينما
    expect(officialArt(metahub(NIER.imdb, 'medium'))).toBe(NIER.fanart);
  });
  it('الترتيب: TVDB، ثم metahub بمقاساته لما رُوجع، وأنمي لم يُراجَع لا يأخذ من الجمهور شيئًا', () => {
    const art = { imdb: ONE_PIECE, fanart: `${TVDB}fanart/original/1-1.jpg` };
    expect(officialBackdrops(art)).toEqual([art.fanart, metahub(ONE_PIECE), metahub(ONE_PIECE, 'medium')]);
    expect(officialBackdrops({ ...art, imdb: 'tt0000001' })).toEqual([art.fanart]);
    expect(officialBackdrops({ imdb: 'tt0000001', fanart: null })).toEqual([]);
    expect(officialBackdrops({ imdb: null, fanart: art.fanart })).toEqual([art.fanart]);
    expect(officialBackdrops(null)).toEqual([]);
  });
  it('كل عمل في القائمة: لا رابط metahub يخرج له، وبديله سليم لا يعود إلى القائمة', () => {
    const ids = [...SOURCE.matchAll(/^ {2}\['(tt\d+)',/gm)].map((m) => m[1]);
    expect(ids.length).toBe(new Set(ids).size);
    expect(ids.length).toBeGreaterThanOrEqual(61);
    for (const imdb of ids) {
      const out = officialBackdrops({ imdb, fanart: null });
      expect(out, imdb).toHaveLength(1);
      expect(out[0], imdb).toMatch(/^https:\/\/(artworks\.thetvdb\.com|media\.kitsu\.app|s4\.anilist\.co)\//);
      expect(officialArt(out[0]), imdb).toBe(out[0]);
    }
  });
  it('شعار بلا مشهد أو صورة غير لائقة من TVDB لا تُعرض، ويحل محلها ما بعدها', () => {
    const skipped = [...SOURCE.matchAll(/^ {2}'((?:v4|fanart|series)\/[^']+)',$/gm)].map((m) => TVDB + m[1]);
    expect(skipped.length).toBeGreaterThan(100);
    for (const fanart of skipped) {
      expect(officialArt(fanart)).toBeNull();
      expect(officialBackdrops({ imdb: ONE_PIECE, fanart })[0]).toBe(metahub(ONE_PIECE));
    }
  });
  it('بنر AniList غير لائق لا يخرج من بيانات العمل نفسها، والعمل يبقى بغلافه', async () => {
    const { normalize } = await import('./anime-meta.js');
    const raw = (bannerImage) => ({ id: 5, title: { romaji: 'W' }, coverImage: { extraLarge: 'https://s4.anilist.co/c.jpg' }, bannerImage, genres: ['Ecchi'] });
    const blocked = [...SOURCE.split('BANNERS = new Set([')[1].split(']);')[0].matchAll(/'([^']+)'/g)].map((m) => `https://s4.anilist.co/file/anilistcdn/media/anime/banner/${m[1]}`);
    expect(blocked.length).toBeGreaterThanOrEqual(14);
    for (const url of blocked) expect(normalize(raw(url))).toMatchObject({ id: 5, banner: null, poster: 'https://s4.anilist.co/c.jpg' });
    expect(normalize(raw('https://s4.anilist.co/file/anilistcdn/media/anime/banner/ok.jpg')).banner).toContain('ok.jpg');
  });
  it('أنمي لم يُراجَع لا تُعرض خلفيته من الجمهور ولو فُتح من السينما، وفيلم عادي يبقى بخلفيته', () => {
    const pack = SOURCE.split('UNSEEN = ids(`')[1].split('`')[0].trim().split(/\s+/);
    expect(pack.length).toBeGreaterThan(700);
    for (const v of pack) expect(imdbBackdrop(`tt${String(parseInt(v, 36)).padStart(7, '0')}`)).toBeNull();
    expect(imdbBackdrop('tt0111161')).toBe(metahub('tt0111161', 'medium'));
  });
  it('السينما: خلفية غير لائقة تُستبدل بالملصق في بطاقتها وصفحتها، والعمل يبقى', async () => {
    const { normalize } = await import('./cinema-meta.js');
    const pack = SOURCE.split('CINEMA = ids(`')[1].split('`')[0].trim().split(/\s+/).map((v) => `tt${String(parseInt(v, 36)).padStart(7, '0')}`);
    expect(pack).toContain('tt0309987');
    for (const imdb of pack) {
      expect(imdbBackdrop(imdb)).toBeNull();
      const card = normalize({ id: imdb, imdb_id: imdb, type: 'movie', name: 'W', poster: 'https://images.metahub.space/poster/small/x/img', background: metahub(imdb, 'medium') });
      expect(card).toMatchObject({ id: imdb, background: null });
      expect(card.poster).toBeTruthy();
    }
  });
  it('ما ليس في القائمة يمر كما هو', () => {
    for (const url of ['https://s4.anilist.co/x.jpg', metahub('tt0111161'), 'blob:https://localhost/1']) expect(officialArt(url)).toBe(url);
    expect([officialArt(null), officialArt(''), imdbBackdrop('kitsu:1'), imdbBackdrop(null)]).toEqual([null, null, null, null]);
  });
  it('صورة محفوظة على الجهاز قبل القائمة تُصحَّح عند قراءتها', async () => {
    const bad = SOURCE.match(/UNFIT = new Set\(\[\n {2}'([^']+)'/)[1];
    const store = new Map([['vantara.tgart.az4-77', JSON.stringify({ at: Date.now(), data: { imdb: 'tt0000001', fanart: TVDB + bad, episodes: {} } })]]);
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } });
    const { aniZipArt } = await import('./together/art.js');
    const art = await aniZipArt(77, { fetchImpl: async () => { throw new Error('offline'); } });
    expect(art).toMatchObject({ imdb: 'tt0000001', fanart: null });
  });
  it('لا ملف آخر يبني رابط خلفية metahub بيده فيتخطى القائمة', () => {
    const files = readdirSync(WEB, { recursive: true }).filter((f) => f.endsWith('.js') && !/test\.js$|server-bundle|node_modules/.test(f));
    const direct = files.filter((f) => { if (f === join('lib', 'official-art.js')) return false; const src = readFileSync(join(WEB, f), 'utf8'); return /metahub\.space\/(?:background|\$\{)/.test(src); });
    expect(direct).toEqual([]);
  });
});
