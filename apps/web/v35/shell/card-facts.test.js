import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({ anime: [], art: [], cinema: [] }));
vi.mock('../../lib/anime-meta.js', async (real) => ({ ...await real(), fetchAnimeDetail: vi.fn(async (id) => { net.anime.push(id); return { score: 8.6, year: 1999, genres: ['Action'], format: 'TV', episodes: 12 }; }) }));
vi.mock('../../lib/anime-art.js', async (real) => ({ ...await real(), loadAnimeArt: vi.fn(async (id) => { net.art.push(id); return null; }) }));
vi.mock('../../lib/cinema-meta.js', async (real) => ({ ...await real(), resolveWork: vi.fn(async (id) => { net.cinema.push(id); return { work: { title: 'x', type: 'movie', year: 2014, genres: ['Animation'], rating: 8 } }; }) }));
vi.mock('../card-window.js', () => ({ createCardWindow: () => ({}), sceneReady: vi.fn(async () => null), logoReady: vi.fn(async () => null) }));

const { budget, createCardFacts } = await import('./card-facts.js');
const { cardWork } = await import('../card-life.js');
const { document } = parseHTML('<body></body>');

let tables, sent, plays, facts;
const card = (work, html = '<span class="an-poster"><img src="https://c/x.jpg"></span><b class="an-card-title">اسم</b>') => { const n = document.createElement('button'); n.innerHTML = html; n.click = vi.fn(); return cardWork(n, work); };
beforeEach(() => {
  for (const k of Object.keys(net)) net[k].length = 0;
  tables = { library: [], completions: [], work_views: [] }; sent = []; plays = [];
  const watch = { anime: {}, cinema: {} };
  facts = createCardFacts({
    sync: { rows: (t, pick) => tables[t].filter(pick), enqueue: (op, p) => { sent.push([op, p]); if (op === 'library.add') tables.library.push({ user_id: 'me', series_ref: p.seriesRef }); else tables.library = []; } },
    me: () => 'me', toast() {}, genreAr: (g) => ({ Action: 'أكشن' }[g] ?? g), titleOf: (w) => w.title.english, descriptorOf: (w) => ({ seriesRef: String(w.id) }),
    workFromRef: (ref, title) => ({ id: ref, title: { english: title }, genres: [], _work: { title } }),
    anime: { sourcesAvailable: () => true, watchOf: (id) => watch.anime[id] ?? null }, cinema: { watchOf: (id) => watch.cinema[id] ?? null },
    playAnime: (...a) => plays.push(['anime', ...a]), playCinema: (...a) => plays.push(['cinema', ...a]), openWork: (...a) => plays.push(['manga', ...a]),
    ratingFor: async () => ({ score: 8.4 }), artFor: async () => ({ genres: ['Action'] }), count: (ref) => (ref === 'anime:9' ? 2 : 0), glyph: () => '', el: (t, c) => { const n = document.createElement(t); n.className = c; return n; },
  });
  facts.watch = watch;
});

describe('ما تقوله النافذة', () => {
  it('الوصف من الجهاز وحده: خمسون بطاقة توصف بلا طلب واحد', () => {
    for (let i = 1; i <= 50; i += 1) expect(facts.describe(card({ ref: `anime:${i}`, work: { title: 'One Piece', score: 8.6, year: 1999, genres: ['Action'], format: 'TV' } })).title).toBe('One Piece');
    expect(net).toEqual({ anime: [], art: [], cinema: [] });
  });
  it('أنمي توقفت فيه: أين وكم بقي، والزر يكمل حلقته', () => {
    facts.watch.anime[5] = { episode: 4, format: 'TV', episodes: { 4: { position: 360_000, duration: 1_440_000 } } };
    const d = facts.describe(card({ ref: 'anime:5', work: { title: 'Bleach' } }));
    expect(d.where).toEqual({ label: 'الحلقة 4 · بقي 18 دقيقة', ratio: 0.25 });
    expect(d.primary.label).toBe('أكمل الحلقة 4');
    d.primary.run();
    expect(plays[0].slice(0, 2)).toEqual(['anime', 'anime:5']);
    expect(plays[0][2]).toMatchObject({ play: true, chapter: { number: 4 } });
  });
  it('أنهيت الحلقة: الزر يقول التالية', () => {
    facts.watch.anime[5] = { episode: 4, format: 'TV', episodes: { 4: { position: 1, duration: 10, done: true } } };
    expect(facts.describe(card({ ref: 'anime:5', work: { title: 'Bleach' } })).primary.label).toBe('شاهد الحلقة 5');
  });
  it('فيلم بلا نوع في سجله ليس «الحلقة 0»', () => {
    facts.watch.cinema.tt1 = { episode: 0, season: 0, episodes: { '0:0': { position: 60_000, duration: 1_080_000 } } };
    const d = facts.describe(card({ ref: 'cinema:tt1', work: { title: 'Interstellar' } }));
    expect(d.where.label).toBe('بدأته · بقي 17 دقيقة');
    expect(d.primary.label).toBe('أكمل الفيلم');
  });
  it('مانجا: وصلت إلى فصل، والزر يفتحه؛ وبلا سجل يفتح العمل', () => {
    const w = { id: 'ext:one piece', title: { english: 'One Piece' }, genres: ['Action'], _work: { title: 'One Piece' } };
    expect(facts.describe(card({ ref: w.id, work: w })).primary.label).toBe('اقرأ');
    tables.work_views.push({ user_id: 'me', series_ref: 'ext:one piece', chapter_number: 40, chapter_label: 'الفصل 40', viewed_at: 1 });
    const d = facts.describe(card({ ref: w.id, work: w }));
    expect(d.where.label).toBe('وصلت إلى الفصل 40');
    d.primary.run();
    expect(plays[0]).toEqual(['manga', w, { readNumber: 40 }]);
  });
  it('مكتبتي: إضافة ثم إزالة، وحالة الزر من الجدول', () => {
    const c = card({ ref: 'anime:7', work: { title: 'x' } }), d = facts.describe(c);
    expect(d.saved).toBe(false);
    expect(d.toggle()).toBe(true);
    expect(sent[0]).toEqual(['library.add', { seriesRef: 'anime:7', seriesTitle: 'x', coverUrl: 'https://c/x.jpg', sourceId: null }]);
    expect(facts.describe(c).saved).toBe(true);
    expect(d.toggle()).toBe(false);
  });
  it('الحالات: أكملته، ومحمّل، وجديد؛ ورمزها على الغلاف واحد', () => {
    tables.completions.push({ user_id: 'me', series_ref: 'anime:3', member: 1 });
    expect(facts.describe(card({ ref: 'anime:3', work: { title: 'x' } })).done).toBe('أكملت مشاهدته');
    expect(facts.describe(card({ ref: 'anime:9', work: { title: 'x' }, fresh: 3 }))).toMatchObject({ device: true, fresh: '3 حلقات جديدة' });
    expect(facts.mark('anime:3').getAttribute('aria-label')).toBe('شاهدته');
    expect(facts.mark('anime:9').getAttribute('aria-label')).toBe('محمّل على جهازك');
    expect(facts.mark('anime:1')).toBeNull();
  });
  it('ليست بطاقة عمل: لا نافذة', () => {
    expect(facts.describe(document.createElement('div'))).toBeNull();
    expect(facts.describe(card({ ref: 'ext:', work: { title: 'x' } }))).toBeNull();
  });
  it('الشبكة: بطاقة تعرف عملها لا تسأل عنه، وغيرها مرة واحدة ولو وقفت عليها مرارًا', async () => {
    await facts.describe(card({ ref: 'anime:1', work: { title: 'x', genres: ['Action'] } })).rest();
    expect(net.anime).toEqual([]);
    const c = card({ ref: 'anime:2', work: { title: 'x' } });
    expect(await facts.describe(c).rest()).toMatchObject({ score: 8.6, genres: 'أكشن', count: '12 حلقة' });
    await facts.describe(c).rest(); await facts.describe(c).more(); await facts.describe(c).more();
    expect(net.anime).toEqual(['2']);
    expect(net.art).toEqual([2]);
  });
  it('من يمر على ستين عملًا مجهولًا لا يتجاوز حصته من AniList', async () => {
    for (let i = 900_100; i < 900_160; i += 1) await facts.describe(card({ ref: `anime:${i}`, work: { title: 'x' } })).rest();
    expect(net.anime.length).toBe(12);
    let t = 0; const ok = budget(2, 1000, () => t);
    expect([ok(), ok(), ok()]).toEqual([true, true, false]);
    t = 1001; expect(ok()).toBe(true);
  });
  it('تصنيف السينما بالعربية: «رسوم متحركة» لا «Animation»', async () => {
    expect((await facts.describe(card({ ref: 'cinema:tt9', work: { title: 'x' } })).rest()).genres).not.toMatch(/[A-Za-z]/);
  });
});
