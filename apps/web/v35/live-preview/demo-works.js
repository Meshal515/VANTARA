/**
 * أعمال المعاينة في «المظهر» وحدها: 24 عملًا: «Knuckle Weather» و«A Geometry of Sleep» و«Room Without Noon» بفن المالك وشعاراته، والبقية بأسماء وقصص من عندنا ورسوم مفتوحة الرخصة (CC BY) في
 * `/v35/demo/`. مصدر كل رسمة ورسامها ورخصتها في `tools/preview-art/sources.json`، ونسبتها في «المساعدة» (lib/credits.js).
 * البيانات بالشكل الذي ترسله المصادر، فترسمها وحدات التطبيق نفسها بلا شبكة. «رئيسيتي» تضع أعمال المستخدم مكانها (useWorks).
 */
const ART = '/v35/demo';
const cover = (k) => `${ART}/${k}-cover.webp`;
const wide = (k) => `${ART}/${k}-wide.webp`;

export const STARS = Object.freeze({
  manga: { key: 'knuckle', title: 'Knuckle Weather' },
  anime: { key: 'geometry', title: 'A Geometry of Sleep' },
  cinema: { key: 'room', title: 'Room Without Noon' },
});

const STORY = {
  knuckle: 'حلبة على رصيف الميناء، بلا جمهور إلا الرافعات. كل من نزل فيها خسر أمام الريح قبل خصمه. الليلة يصعد رجل اعتزل قبل عشر سنين، لأن أحدًا كتب اسمه على الحبال.',
  geometry: 'كلما نامت، وجدت نفسها في المبنى نفسه: درج لا يصل، وجدار بلون واحد، وباب أسود تام الاستدارة يكبر كل ليلة. الليلة تمد يدها إليه.',
  room: 'في عمارة لا تصلها شمس الظهر، تبقى نافذة واحدة مضاءة طوال الليل. الغرفة خلفها بلا رقم، ولا أحد من السكان يذكر أن فيها بابًا.',
};
const NAMES = {
  manga: ['نقش الغراب', 'يد العملاق', 'رماد', 'درب السنابل', 'وجهان لساحرة', 'العتبة الأخيرة', 'حارسة المد'],
  anime: ['آخر الأجنحة', 'سمر مع تنين', 'سيف بلا حرب', 'معبد الشفق', 'الطلب الأخير', 'حديقة هيبيكي', 'مطر أيلول'],
  cinema: ['برج الغروب', 'ركام', 'قلب الكويكب', 'صدى الغابة', 'فوق الغيم', 'منار', 'ليلة الفطر'],
};
const GENRES = [['Action', 'Fantasy'], ['Drama', 'Mystery'], ['Adventure', 'Fantasy'], ['Sci-Fi', 'Drama'], ['Mystery', 'Thriller'], ['Adventure', 'Drama'], ['Fantasy', 'Mystery'], ['Drama', 'Romance']];
const SCORES = [91, 86, 84, 88, 82, 79, 85, 81];
const BASE = { manga: 9_810_000, anime: 9_820_000, cinema: 9_830_000 };

const list = (section) => [STARS[section], ...NAMES[section].map((title, i) => ({ key: `${section}${i + 1}`, title }))].map((w, i) => ({
  ...w, section, n: i, id: BASE[section] + i, imdb: `tt${BASE[section] + i}`, cover: cover(w.key), wide: wide(w.key),
  logo: i === 0 ? `${ART}/${w.key}-logo.webp` : null, genres: GENRES[i], score: SCORES[i], year: 2026 - (i % 4),
  story: STORY[w.key] ?? 'قصة تجريبية كتبتها فانتارا لتملأ هذه الصفحة، حتى ترى الشكل قبل أن تختاره.',
}));
export const WORKS = Object.freeze({ manga: list('manga'), anime: list('anime'), cinema: list('cinema') });
/**
 * «رئيسيتي» ترتّب رئيسية المستخدم، فتعرض أعماله هو: ما في رئيسيته الآن يحل مكان الأعمال التجريبية في هذا الإطار وحده.
 * قسم لم تُحمَّل رئيسيته بعد يبقى بمواضعه بلا صور، ولا تظهر فيه رسوم «المظهر».
 */
export function useWorks(own, mine = null) {
  for (const [section, all] of Object.entries(WORKS)) {
    let from = (own?.[section] ?? []).filter((o) => o?.title && (o.cover || o.wide));
    // آخر الثمانية مكتمل: هو ما يملأ صف «مكتمل، اقرأه دفعة واحدة»
    if (section === 'manga' && mine?.finished) from = [...from.filter((o) => o.title !== mine.finished.title).slice(0, all.length - 1), mine.finished];
    all.forEach((w, i) => {
      const o = from.length ? from[i % from.length] : null;
      Object.assign(w, { title: o?.title ?? 'عمل', cover: o ? o.cover ?? o.wide : null, wide: o ? o.wide ?? o.cover : null, logo: null, story: o?.story ?? '', genres: o?.genres?.length ? o.genres : w.genres });
    });
  }
}
const byImdb = new Map(Object.values(WORKS).flat().map((w) => [w.imdb, w]));
const stillsOf = (section) => WORKS[section].map((w) => w.wide);

const EPISODES = ['الصوت الأول', 'باب في الغيم', 'ما تركه القطار', 'ليلة بلا مطر', 'الوشاح', 'ميناء لا يُرسم', 'نصف خريطة', 'المدى', 'العائدون', 'حافة الضوء', 'قبل الفجر', 'الاسم'];
const CHAPTERS = ['شمس لا تغيب', 'سيف بلا غمد', 'أول الطريق', 'أثر على الحبر', 'ثلاثة غرباء', 'القرية', 'ما قاله الغراب', 'رماد'];

// ───── أشكال المصادر ─────
const anilist = (w, manga = false) => ({
  id: w.id, idMal: null, type: manga ? 'MANGA' : 'ANIME', format: manga ? 'MANGA' : 'TV', status: w.n % 3 === 2 || w.n === 7 ? 'FINISHED' : 'RELEASING',
  episodes: 12, duration: 24, season: 'FALL', seasonYear: w.year, averageScore: w.score, meanScore: w.score, popularity: 90_000 - w.n * 900, favourites: 4000,
  isAdult: false, countryOfOrigin: 'JP', source: 'ORIGINAL', title: { romaji: w.title, english: w.title, native: null }, synonyms: [],
  coverImage: { large: w.cover, extraLarge: w.cover, medium: w.cover, color: null }, bannerImage: w.wide, description: w.story, genres: w.genres, tags: [],
  chapters: manga ? 48 + w.n * 9 : null, startDate: { year: w.year, month: 10, day: 4 }, endDate: { year: null, month: null, day: null },
  studios: { nodes: [{ name: 'فانتارا', isAnimationStudio: true }], edges: [] }, nextAiringEpisode: null, trailer: null, externalLinks: [],
  streamingEpisodes: manga ? [] : EPISODES.map((t, i) => ({ title: `Episode ${i + 1} - ${t}`, thumbnail: stillsOf('anime')[(i + w.n) % 8] })),
  relations: { edges: [] }, characters: { edges: [], nodes: [] }, recommendations: { nodes: [] }, staff: { edges: [] }, rankings: [], airingSchedule: { nodes: [] },
});

function anilistReply(body, now) {
  let q = '';
  let vars = {};
  try { const j = JSON.parse(body ?? '{}'); q = j.query ?? ''; vars = j.variables ?? {}; } catch { /* استعلام غير مفهوم: رد فارغ */ }
  const manga = /type:\s*MANGA/.test(q);
  const works = WORKS[manga ? 'manga' : 'anime'];
  const page = (order) => ({ pageInfo: { hasNextPage: false, currentPage: 1, total: works.length }, media: order.map((i) => anilist(works[i], manga)), airingSchedules: [], mediaTrends: [] });
  const orders = { trending: [0, 3, 1, 4, 2, 5, 7, 6], season: [3, 0, 5, 1, 6, 4, 2, 7], popular: [4, 6, 0, 2, 1, 7, 3, 5], top: [0, 1, 3, 6, 2, 7, 5, 4] };
  const data = {};
  for (const m of q.matchAll(/(\w+)\s*:\s*Page\s*\(/g)) {
    const alias = m[1];
    data[alias] = page(orders[alias] ?? orders.trending);
    if (/^(schedule|upcoming)1$/.test(alias)) {
      const up = alias.startsWith('up');
      // جدول الأسبوع: حلقة قبل ساعة لعمل البنر، والباقي على الأيام حول اليوم
      data[alias].airingSchedules = works.map((w, i) => ({ episode: 8 - (i % 4), airingAt: Math.floor(now / 1000) + (up ? 1 : -1) * ([1, 2, 26, 50, 5, 74, 98, 28][up ? 7 - i : i] * 3600), media: anilist(w) }));
    }
  }
  if (/(^|[\s{)])Page\s*\(/.test(q) && !Object.keys(data).length) data.Page = page(orders.trending);
  if (/\bMedia\s*\(/.test(q)) data.Media = anilist(works.find((w) => w.id === Number(vars.id)) ?? works[0], manga);
  return { data };
}

const cinemeta = (w, type) => ({
  id: w.imdb, imdb_id: w.imdb, type, slug: `${type}/${w.key}`, name: w.title, poster: w.cover, background: w.wide, logo: w.logo, description: w.story,
  runtime: type === 'series' ? '52 min' : '118 min', genres: w.genres, releaseInfo: type === 'series' ? `${w.year - 1}–` : String(w.year), year: String(w.year), imdbRating: (w.score / 10).toFixed(1),
  cast: ['سالم الراوي', 'ليان العبد', 'مازن درويش'], director: ['استوديو فانتارا'], writer: ['استوديو فانتارا'], country: '',
  videos: type === 'series' ? [1, 2, 3].flatMap((s) => EPISODES.slice(0, 8).map((t, i) => ({
    id: `${w.imdb}:${s}:${i + 1}`, season: s, episode: i + 1, number: i + 1, name: t, title: t, overview: 'حلقة تجريبية من عالم فانتارا.',
    released: new Date(Date.UTC(2023 + s, 1, 3 + i * 7)).toISOString(), firstAired: new Date(Date.UTC(2023 + s, 1, 3 + i * 7)).toISOString(), thumbnail: stillsOf('cinema')[(i + s) % 8],
  }))) : [],
});
/** في السينما: عمل البنر ونصف الأعمال مسلسلات، والباقي أفلام. */
const isSeries = (w) => w.n % 2 === 0;

function cinemetaReply(url) {
  const meta = /\/meta\/(movie|series)\/([^/.]+)\.json/.exec(url);
  if (meta) {
    const w = byImdb.get(meta[2]);
    if (!w) return { meta: null };
    const series = w.section !== 'cinema' || isSeries(w);
    return { meta: (meta[1] === 'series') === series ? cinemeta(w, meta[1]) : null };
  }
  const cat = /\/catalog\/(movie|series)\/([^/.]+)/.exec(url);
  if (!cat) return {};
  const kind = cat[1];
  const own = WORKS.cinema.filter((w) => isSeries(w) === (kind === 'series'));
  const rest = WORKS.cinema.filter((w) => !own.includes(w));
  const turn = /imdbRating/.test(url) ? 2 : /year/.test(url) ? 1 : 0;
  // عمل البنر أول القائمتين: هو وجه المعاينة، وترتيب ما بعده يختلف من قائمة لأخرى
  const star = WORKS.cinema[0];
  const all = [...(kind === 'movie' && !turn ? [star] : []), ...own.slice(turn), ...own.slice(0, turn), ...rest, ...WORKS.anime.slice(1 + turn)].filter((w, i, a) => a.indexOf(w) === i && (kind === 'movie' || turn || w !== star)).concat(kind === 'series' && !turn ? [star] : []);
  return { metas: all.map((w) => cinemeta(w, w === star ? 'series' : kind)) };
}

const aniZip = (id) => {
  const w = WORKS.anime.find((x) => x.id === id) ?? WORKS.anime[0];
  return {
    titles: { en: w.title }, mappings: { anilist_id: w.id, imdb_id: w.imdb }, episodeCount: 12, images: [{ coverType: 'Fanart', url: w.wide }],
    episodes: Object.fromEntries(EPISODES.map((t, i) => [String(i + 1), { episode: String(i + 1), episodeNumber: i + 1, seasonNumber: 1, title: { en: t }, image: stillsOf('anime')[(i + w.n) % 8], airDate: `2026-10-${String(4 + i).padStart(2, '0')}` }])),
  };
};

/** يرد على طلبات البيانات بدل الشبكة. رابط لا نعرفه يُرفض كأن الجهاز بلا اتصال. */
export function demoFetch({ now = Date.now, own = globalThis.fetch } = {}) {
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (url.includes('graphql.anilist.co')) return json(anilistReply(init.body, now()));
    if (url.includes('cinemeta') && url.includes('strem.io')) return json(cinemetaReply(url));
    if (url.includes('ani.zip')) return json(aniZip(Number(/anilist_id=(\d+)/.exec(url)?.[1])));
    if (url.startsWith('/') && !url.startsWith('//')) return own(input, init);
    throw new TypeError('Failed to fetch');
  };
}

/** صورة من مضيف خارجي (شعار أو خلفية metahub) لعمل تجريبي تُقرأ من رسومنا؛ وغيرها كما هو. */
export function demoImage(url) {
  const m = /images\.metahub\.space\/(logo|background|poster)\/[^/]+\/(tt\d+)\//.exec(String(url ?? ''));
  const w = m && byImdb.get(m[2]);
  if (!w) return url;
  return (m[1] === 'logo' ? w.logo : m[1] === 'poster' ? w.cover : w.wide) ?? 'data:,';
}

// ───── محرك مانجا تجريبي: يمر من المسار الحقيقي نفسه (works.js) ─────
export const DEMO_SOURCE = 'teamx';
const DAY = 86_400_000;
const mangaOf = (w) => ({ title: w.title, url: `/demo/${w.key}`, thumbnailUrl: w.cover, description: w.story, genre: w.genres.join(', '), status: 1, author: 'استوديو فانتارا', artist: 'استوديو فانتارا' });
export function demoExtensionEngine({ now = Date.now } = {}) {
  const chaptersOf = (manga) => {
    const w = WORKS.manga.find((x) => manga?.url === `/demo/${x.key}` || manga?.title === x.title) ?? WORKS.manga[0];
    const total = 48 + w.n * 9;
    return Array.from({ length: total }, (_, i) => { const n = total - i; return { name: `الفصل ${n}: ${CHAPTERS[n % CHAPTERS.length]}`, url: `/demo/${w.key}/${n}`, chapterNumber: n, dateUpload: now() - (i * 7 + 1) * DAY, scanlator: 'فانتارا' }; });
  };
  const page = async () => ({ mangas: WORKS.manga.map(mangaOf), hasNextPage: false, page: 1 });
  return {
    sources: async () => ({ sources: [{ id: DEMO_SOURCE, label: 'مصدر تجريبي', name: 'مصدر تجريبي', lang: 'ar', enabled: true, user: true, warning: 'SAFE', ready: true, supportsLatest: true }] }),
    prepare: async () => ({}), popular: page, latest: page, catalogue: page, genre: page,
    search: async ({ query }) => ({ mangas: WORKS.manga.filter((w) => w.title === query).map(mangaOf), hasNextPage: false, page: 1 }),
    series: async ({ manga }) => ({ manga: { ...mangaOf(WORKS.manga.find((w) => w.title === manga?.title) ?? WORKS.manga[0]), ...manga }, chapters: chaptersOf(manga) }),
    chapters: async ({ manga }) => ({ chapters: chaptersOf(manga) }),
    pages: async () => ({ pages: [] }), image: async () => ({ path: '' }), cover: async ({ url }) => ({ path: url }), clearImageCache: async () => ({}),
  };
}

/** بطاقة عمل مانجا كما ترسلها القوائم. */
export const mangaWork = (w = WORKS.manga[0]) => ({
  id: `ext:${w.title}`, title: { english: w.title }, coverImage: { large: w.cover, extraLarge: w.cover }, bannerImage: w.cover, wideBanner: w.wide, genres: w.genres, status: 'RELEASING',
  averageScore: w.score, startDate: { year: w.year }, staff: { edges: [] }, chapters: 48 + w.n * 9,
  _work: { key: w.title, title: w.title, thumbnailUrl: w.cover, editions: [{ sourceId: DEMO_SOURCE, label: 'مصدر تجريبي', manga: mangaOf(w) }] },
});

const HOUR = 3_600_000;
/** سجل مشاهدة ومكتبة لشخص تجريبي: «تابع» و«أتابعها» فيهما ما يُرى. */
/** @param {{ history?: object[], friends?: object[], finished?: object|null }|null} mine رئيسية المانجا عنده الآن («رئيسيتي»): تُعرض كما هي، والصف الذي ليس عنده لا يُختلق له */
export function demoRows(now = Date.now(), mine = null) {
  const view = (w, i, unit) => {
    const ref = w.section === 'manga' ? `ext:${w.title}` : w.section === 'anime' ? `anime:${w.id}` : `cinema:${w.imdb}`;
    return { user_id: 'demo', series_ref: ref, series_title: w.title, cover_url: w.cover, chapter_number: unit, chapter_label: w.section === 'manga' ? String(unit) : `الحلقة ${unit}`, viewed_at: now - (i + 1) * 3 * HOUR, removed: 0 };
  };
  const read = (o, i, user) => ({ user_id: user, series_ref: o.ref, series_title: o.title, cover_url: o.cover, chapter_number: null, chapter_label: o.label || 'الفصل 1', viewed_at: now - (i + 1) * HOUR, removed: 0 });
  // فصل بلا رقم يُقبل بلا دليل قراءة: كانت صفوف التجربة تسقط من «تابع القراءة» لأن لا علامة قراءة لها، فلا يظهر الصف ولا يتبع ترتيبه
  const own = mine?.history ? mine.history.map((o, i) => read(o, i, 'demo')) : WORKS.manga.slice(0, 4).map((w, i) => ({ ...view(w, i, null), chapter_label: `الفصل ${31 + i * 6}` }));
  const theirs = (mine?.friends ?? []).flatMap((o, i) => readersOf(o).map((name) => read(o, i, `friend${demoFriends(mine).findIndex((f) => f.displayName === name)}`)));
  return {
    accounts: [{ user_id: 'demo', display_name: 'أنت', created_at: 1 }],
    work_views: [...own, ...theirs, ...WORKS.anime.slice(1, 5).map((w, i) => view(w, i, 3 + i)), ...WORKS.cinema.slice(1, 4).map((w, i) => view(w, i, 2 + i))],
    library: [...WORKS.manga.slice(3, 7), ...WORKS.anime.slice(2, 6)].map((w, i) => ({ id: `l${i}`, user_id: 'demo', series_ref: w.section === 'manga' ? `ext:${w.title}` : `anime:${w.id}`, series_title: w.title, cover_url: w.cover, status: 'reading', added_at: now - i * DAY, removed: 0 })),
  };
}

const readersOf = (o) => (o.readers?.length ? o.readers : ['صديق']);
/** أصدقاء المعاينة: بأسماء من يقرؤون فعلًا، بلا صورهم (الإطار بلا شبكة ولا مفتاح). */
export const demoFriends = (mine = null) => [...new Set((mine?.friends ?? []).flatMap(readersOf))].map((displayName, k) => ({ userId: `friend${k}`, displayName, avatarKey: null }));

/** «آخر التحديثات» كما يرسلها الخادم. */
export function demoTimeline(section, now = Date.now()) {
  const works = WORKS[section] ?? [];
  return {
    next: null,
    events: works.map((w, i) => ({
      id: `e${section}${i}`, section, kind: section === 'manga' ? 'chapter' : section === 'cinema' && !isSeries(w) ? 'movie' : 'episode', work: section === 'manga' ? w.title : section === 'anime' ? `anime:${w.id}` : `cinema:${w.imdb}`,
      title: w.title, cover: w.cover, number: section === 'manga' ? 48 + w.n * 9 : 8 - (i % 4), season: section === 'cinema' ? 2 : null, at: now - (i + 1) * 1.6 * HOUR, publishedAt: now - (i + 1) * 1.6 * HOUR, sources: [{ s: DEMO_SOURCE }],
    })),
  };
}

/** مشغّل إضافات تجريبي: كتالوجات المستخدم بأسمائها، وأعمالها من عندنا. */
export function demoAddonRuntime(choices = []) {
  const addons = new Map();
  for (const c of choices) {
    if (!addons.has(c.addonKey)) addons.set(c.addonKey, { key: c.addonKey, name: c.addonName, protocol: 'stremio', enabled: true, idPrefixes: ['kitsu:'], catalogs: [] });
    addons.get(c.addonKey).catalogs.push({ type: c.type, id: c.id, name: c.title, extra: [] });
  }
  return { ready: Promise.resolve(), registry: { list: () => [...addons.values()] }, adapter: (key) => ({ catalog: async ({ type, id }) => {
    const shift = [...`${key}${id}`].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 8;
    return [...WORKS.cinema.slice(shift), ...WORKS.cinema.slice(0, shift)].map((w) => cinemeta(w, type));
  } }) };
}
