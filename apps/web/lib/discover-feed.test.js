import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fetchMangaMatches, mangaContentVerdict } from './manga-meta.js';
import { FACES, GENRES, aired, bestMatch, brief, browse, browseVars, catalogsOf, faceOf, fresh, fromAnilist, fromCinema, imdbScene, loadFeed, rankResults, related, savedFeed, searchAll, weave, worldOf } from './discover-feed.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const am = (id, o = {}) => ({ id, type: 'ANIME', format: 'TV', title: { english: `A${id}` }, coverImage: { large: `c${id}`, extraLarge: `C${id}` }, bannerImage: `b${id}`, genres: ['Action'], averageScore: 80, popularity: 9000, ...o });
const mm = (id, o = {}) => am(id, { type: 'MANGA', format: 'MANGA', title: { english: `M ${id}` }, ...o });
const cm = (id, o = {}) => ({ id: `tt${id}`, type: 'movie', title: `F${id}`, poster: 'p', background: 'bg', genres: ['Action'], rating: 7, year: '2020', ...o });
const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });

describe('«اكتشف»: بيانات العالم', () => {
  // بُدّل مع قرار المالك (31 ديسمبر 2026): الحكم في الأنمي العري لا الإيتشي، «أعمال إيتشي كثيرة ما فيها عري»
  it('عمل للكبار أو فيه عري لا يدخل العالم ولو بحثت عنه، وإيتشي بلا عري كغيره، والمانجا بقاعدتها', () => {
    expect(fromAnilist(am(1, { isAdult: true }))).toBeNull();
    expect([fromAnilist(am(11617)), fromAnilist(am(11617), { search: true })]).toEqual([null, null]); // High School DxD
    expect(fromAnilist(am(1, { genres: ['Ecchi'] }))?.title).toBe('A1');
    // «نبعد الوساخة في المانجا أبدًا» (المالك، 2 يناير 2027): ولا في البحث
    expect([fromAnilist(am(1, { type: 'MANGA', genres: ['Ecchi'] })), fromAnilist(am(1, { type: 'MANGA', genres: ['Ecchi'] }), { search: true })]).toEqual([null, null]);
  });
  // BL وGL في AniList وسوم لا تصنيفات: كانت تمر من القوائم والبحث و«مشابهة» (2 يناير 2027). والحد فوق 60: صداقة في العمل ليست موضوعه
  it('BL وGL لا يظهران في قائمة ولا بحث ولا حكم، وما فيه ظل منهما يبقى', () => {
    const tagged = (name, rank) => am(1, { type: 'MANGA', genres: ['Drama'], tags: [{ name, rank }] });
    for (const search of [false, true]) expect([["Boys' Love", 90], ['Yuri', 98], ['Yuri', 60], ["Boys' Love", 40]].map(([n, r]) => Boolean(fromAnilist(tagged(n, r), { search })))).toEqual([false, false, true, true]);
    const verdict = (name, rank) => mangaContentVerdict('Given', [{ format: 'MANGA', title: { english: 'Given' }, genres: ['Drama'], tags: [{ name, rank }] }]);
    expect([verdict("Boys' Love", 91), verdict('Yuri', 37)]).toEqual(['adult', 'clean']);
  });
  it('كل سؤال لـAniList عن مانجا يطلب ما يُحكم به عليها', () => {
    for (const f of ['manga-meta.js', 'discover-feed.js', '../v35/shell/work-gallery.js']) {
      const asks = readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').filter((l) => /isAdult/.test(l) && /genres/.test(l) && /coverImage|popularity averageScore/.test(l) && !/=>/.test(l.split('`')[0]));
      for (const l of asks) expect(l, f).toMatch(/tags ?\{ ?name rank ?\}/);
      expect(asks.length, f).toBeGreaterThan(0);
    }
  });
  // «My Favorite VTuber is Scary IRL… غلافه وسخ» (المالك، 2 يناير 2027): يسمّيه AniList كوميديا ورومانسية
  it('عمل غلافه مثير يُحجب كالإيتشي، وBleach بوسم أقوى منه يبقى', () => {
    const body = (rank, genres) => am(1, { type: 'MANGA', genres, tags: [{ name: 'Large Breasts', rank }] });
    const verdict = (m) => mangaContentVerdict('Work', [{ ...m, title: { english: 'Work' } }]);
    expect([body(53, ['Comedy', 'Romance']), body(71, ['Action', 'Adventure']), body(40, ['Comedy'])].map((m) => [Boolean(fromAnilist(m)), Boolean(fromAnilist(m, { search: true })), verdict(m)])).toEqual([[false, false, 'ecchi'], [true, true, 'clean'], [true, true, 'clean']]);
  });
  // حقل واحد زائد جعل AniList يرد 400 على كل دفعة أغلفة كاملة (2 يناير 2027). الحد 500، والعدّ كما يعدّه: كل حقل مرة لكل عنوان
  it('دفعة من 20 عنوانًا تبقى تحت حد كلفة AniList', async () => {
    let query = '';
    await fetchMangaMatches(Array.from({ length: 20 }, (_, i) => `Work ${i}`), { fetchImpl: async (_u, o) => { query = JSON.parse(o.body).query; return reply({}); } });
    const fields = (q) => q.slice(q.indexOf('{')).replace(/\([^)]*\)/g, '').replace(/\w+:\s*/g, '').match(/[A-Za-z_]\w*/g).length;
    expect(query).toContain('p19');
    expect(fields(query)).toBeLessThanOrEqual(500);
    expect(fields(query.replaceAll('{ extraLarge color }', '{ extraLarge large color }'))).toBe(520); // ما رفضه
  });
  it('الصور العريضة رسمية وحدها كبقية التطبيق (official-art.js): رسم الجمهور يُستبدل، وغير اللائق يسقط ويبقى الغلاف', async () => {
    const crowd = (id) => `https://images.metahub.space/background/medium/${id}/img`;
    const NIER = 'https://artworks.thetvdb.com/banners/v4/series/416998/backgrounds/63ab4138477ef.jpg';
    expect(imdbScene('tt18311412')).toBe(NIER);
    expect(fromCinema({ ...cm(18311412), background: crowd('tt18311412') }).wide).toBe(NIER);
    expect(fromCinema({ ...cm(18311412), background: null }).wide).toBe(NIER);
    expect(fromCinema({ ...cm(0), id: 'tt0309987', background: crowd('tt0309987') })).toMatchObject({ wide: null, cover: 'p' });
    const unfit = 'https://s4.anilist.co/file/anilistcdn/media/anime/banner/21093-C8tuv3TH9I5c.jpg';
    expect(fromAnilist(am(1, { bannerImage: unfit }))).toMatchObject({ wide: null, cover: 'C1' });
    const fetchImpl = async (_u, init) => (/aTrend/.test(init.body) ? reply({}) : reply({ f1: { media: [{ id: 1535, bannerImage: unfit }, { id: 101922, bannerImage: 'ok' }] } }));
    const feed = await loadFeed({ storage: store(), fetchImpl, cinema: async () => [] });
    expect(feed.faces).toEqual({ 101922: 'ok' });
    expect(faceOf(feed, 'cinema', 'Crime').src).toBe(crowd('tt2442560'));
  });
  it('كل تصنيف في «الكل» موجود في العوالم الثلاثة، ولكل تصنيف معروض مشهد مختار', () => {
    for (const g of GENRES.all) for (const w of ['anime', 'manga', 'cinema']) expect(GENRES[w], `${w} ${g}`).toContain(g);
    for (const [w, list] of Object.entries(GENRES)) for (const g of list.slice(0, 10)) expect(FACES[w][g], `${w} ${g}`).toBeTruthy();
  });
  it('الصفحة كلها طلبا AniList وست قوائم، ثم لا طلب ما دامت طازجة، وتعطل مصدر لا يُسقط غيره', async () => {
    const storage = store();
    const fetchImpl = vi.fn(async (_u, init) => (/aTrend/.test(init.body) ? reply({ aTrend: { media: [am(1), am(2)] }, mTrend: { media: [mm(3)] }, air: { airingSchedules: [] } }) : reply({ aGems: { media: [am(9)] }, f1: { media: [{ id: 1535, bannerImage: 'dn' }] } })));
    const cinema = vi.fn(async (type) => { if (type === 'series') throw new Error('down'); return [cm(1), cm(2, { rating: 9 })]; });
    const now = 1_000_000_000_000;
    const feed = await loadFeed({ storage, now, fetchImpl, cinema });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(cinema).toHaveBeenCalledTimes(6);
    expect(feed.aTrend.map((x) => x.ref)).toEqual(['anime:1', 'anime:2']);
    expect(feed.topMovies[0].score).toBe(9);
    // تغيّر مقصود (31 ديسمبر 2026): قائمة رفضها مصدرها تأتي من البذرة المشحونة، لا مكانًا فارغًا
    expect(feed.series.length).toBeGreaterThan(5);
    expect(feed.series.every((x) => x.kind === 'cinema' && x.cover)).toBe(true);
    // ناقص: يُعاد في الزيارة التالية ولا يُعدّ طازجًا ست ساعات
    expect(fresh(feed, now + 1)).toBe(false);
    cinema.mockImplementation(async () => [cm(5)]);
    await loadFeed({ storage, now, fetchImpl, cinema });
    const calls = fetchImpl.mock.calls.length;
    await loadFeed({ storage, now: now + 3600e3, fetchImpl, cinema });
    expect(fetchImpl.mock.calls.length).toBe(calls);
    expect(savedFeed(storage).series[0].ref).toBe('cinema:tt5');
  });
  it('«الكل» منسوج من العوالم بلا تكرار', () => {
    const feed = { aTrend: [fromAnilist(am(1))], mTrend: [fromAnilist(mm(2))], movies: [], series: [] };
    expect(worldOf(feed, 'all').hero.map((x) => x.kind)).toEqual(['anime', 'manga']);
    expect(weave([{ ref: 'a' }, { ref: 'b' }], [{ ref: 'a' }, { ref: 'c' }]).map((x) => x.ref)).toEqual(['a', 'b', 'c']);
    expect(catalogsOf(feed, 'anime')).toEqual([]); // كتالوج بلا أعمال لا يُعرض بابًا فارغًا
  });
  it('آخر الحلقات: ما صدر فعلًا، أحدث حلقة لكل عمل، والأحدث أولًا', () => {
    const at = (h) => Math.floor((Date.now() - h * 3600e3) / 1000);
    const got = aired({ airingSchedules: [{ episode: 5, airingAt: at(-3), media: am(1) }, { episode: 4, airingAt: at(2), media: am(1) }, { episode: 3, airingAt: at(90), media: am(1) }, { episode: 9, airingAt: at(1), media: am(2) }, { episode: 1, airingAt: at(1), media: am(3, { popularity: 50 }) }] });
    expect(got.map((x) => [x.ref, x.unit])).toEqual([['anime:2', 9], ['anime:1', 4]]);
  });
  it('وصف القائمة يصير طلبًا بلا قيم فارغة، ووسوم المانجا وسوم لا تصنيفات', () => {
    const v = browseVars({ world: 'manga', filters: { genres: ['Action', 'Isekai'], yearFrom: 2010, yearTo: 2019, minScore: 8 }, sort: 'score' });
    expect(v).toMatchObject({ type: 'MANGA', genres: ['Action'], tags: ['Isekai'], sort: ['SCORE_DESC'], after: 20100000, before: 20200000, minScore: 79, notNovel: 'NOVEL', popMin: 15000 });
    expect(Object.values(v).every((x) => x != null)).toBe(true);
  });
  it('قمة السينما مرتبة بتقييم IMDb، وتعطل عالم في «الكل» لا يمنع الباقي', async () => {
    const cinema = async (t, _id, { skip }) => (skip ? [] : t === 'movie' ? [cm(1, { rating: 6 }), cm(2, { rating: 9.1 })] : [cm(3, { type: 'series', rating: 8 })]);
    expect((await browse({ world: 'cinema', sort: 'score' }, 1, { cinema })).items.map((x) => x.score)).toEqual([9.1, 8, 6]);
    const all = await browse({ world: 'all', genre: 'Action' }, 1, { cinema, fetchImpl: async () => ({ ok: false, status: 500, json: async () => null }) });
    expect(all.items.map((x) => x.kind)).toEqual(['cinema', 'cinema', 'cinema']);
  });
  it('البحث: الاسم المشهور يسبق سميّه المجهول، وعالم متعطل يُعلن ولا يُفرغ غيره', async () => {
    const out = {};
    await searchAll('solo', { onWorld: (w, l) => { out[w] = l; }, fetchImpl: async () => reply({ a: { media: [am(1, { title: { english: 'Solo Leveling' }, popularity: 400000 })] }, m: { media: [] } }), cinema: async () => { throw new Error('x'); } });
    expect(out.cinema).toBeNull();
    expect(out.manga).toEqual([]);
    const unknown = { ref: 'cinema:tt1', title: 'Solo', wide: 'w', score: null, popularity: 0 };
    expect(bestMatch('solo', { cinema: [unknown], anime: out.anime }).title).toBe('Solo Leveling');
    expect(bestMatch('zzz', out)).toBeNull();
  });
  it('بلا إنترنت: السينما كذلك «ما وصلنا» لا «ما لقينا»؛ وطلب واحد يكفي ليُقال ما وُجد', async () => {
    const out = {};
    const run = async (fetch) => { vi.stubGlobal('fetch', fetch); try { await searchAll('solo', { onWorld: (w, l) => { out[w] = l; }, fetchImpl: fetch }); } finally { vi.unstubAllGlobals(); } };
    await run(async () => { throw new TypeError('Failed to fetch'); });
    expect(out).toEqual({ anime: null, manga: null, cinema: null });
    await run(async (u) => { if (/series/.test(u)) throw new TypeError('Failed to fetch'); return { ok: true, status: 200, json: async () => ({ metas: [] }) }; });
    expect(out.cinema).toEqual([]);
  });
  it('نتائج العالم: المقصود المشهور قبل سميّه القديم، لا ترتيب AniList الحرفي', () => {
    const x = (title, popularity) => ({ ref: title, title, popularity, wide: 'w' });
    expect(rankResults('attack', [x('Attack No.1', 3000), x('Attack on Skytree', 900), x('Attack on Titan', 900000)])[0].title).toBe('Attack on Titan');
  });
  it('«لأنك تتابع» يُطلب مرة في اليوم للعمل نفسه', async () => {
    const storage = store();
    const fetchImpl = vi.fn(async () => reply({ Media: { ...am(7), recommendations: { nodes: [1, 2, 3, 4, 7].map((i) => ({ mediaRecommendation: am(i) })) } } }));
    const r = await related({ kind: 'anime', ref: 'anime:7' }, { storage, fetchImpl });
    expect(r.items.map((x) => x.ref)).toEqual(['anime:1', 'anime:2', 'anime:3', 'anime:4']);
    await related({ kind: 'anime', ref: 'anime:7' }, { storage, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('الوصف ينتهي عند جملة، ولا يُقطع وسط كلمة', () => {
    expect(brief(`${'word '.repeat(16)}end. ${'more '.repeat(60)}`)).toMatch(/end\.$/);
    expect(brief('lorem '.repeat(80))).toMatch(/lorem…$/);
  });
});
