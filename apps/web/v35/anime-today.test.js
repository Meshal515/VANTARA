import { describe, expect, it, vi } from 'vitest';
import { airingStatus, defaultPick, initialPick, lineupOrder, readTodayMemory, whenSaid, writeTodayMemory } from './anime-today.js';

describe('today banner memory (ready from the first frame)', () => {
  const store = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  };
  it('round-trips the resolved banner and ignores corrupt storage', () => {
    const s = store();
    expect(readTodayMemory(s)).toBeNull();
    writeTodayMemory({ for: 7, id: 9, src: 'https://a/b.jpg', logo: 'https://a/l.png', at: 1 }, s);
    expect(readTodayMemory(s)).toEqual({ for: 7, id: 9, src: 'https://a/b.jpg', logo: 'https://a/l.png', at: 1 });
    s.setItem('vantara.anime.todayHero.v1', '{bad');
    expect(readTodayMemory(s)).toBeNull();
    expect(readTodayMemory({ getItem: () => { throw new Error('blocked'); } })).toBeNull();
  });
  it('starts with the remembered pick only for the same default and only if it airs today', () => {
    const order = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(initialPick(order, order[1], { for: 2, id: 3, src: 'x' })).toEqual({ m: order[2], memory: { for: 2, id: 3, src: 'x' } });
    expect(initialPick(order, order[0], { for: 2, id: 3, src: 'x' })).toEqual({ m: order[0], memory: null });
    expect(initialPick(order, order[1], { for: 2, id: 99, src: 'x' })).toEqual({ m: order[1], memory: null });
    expect(initialPick(order, order[1], null)).toEqual({ m: order[1], memory: null });
  });
});

const H = 3600_000;
const now = Date.UTC(2026, 10, 7, 14, 27); // 5:27 م بتوقيت مكة
const at = (h, m = 0) => Date.UTC(2026, 10, 7, h - 3, m);

describe('today banner (owner spec)', () => {
  it('orders the lineup farthest-upcoming first, then the nearest, then aired newest first', () => {
    const items = [at(16), at(17), at(17, 30), at(18), at(19, 30)].map((airingAt, i) => ({ id: i, airingAt }));
    expect(lineupOrder(items, now).map((m) => m.airingAt)).toEqual([at(19, 30), at(18), at(17, 30), at(17), at(16)]);
  });
  it('labels each episode by distance: later, soon, now (≤5 min), aired', () => {
    expect(airingStatus(now - 60_000, now)).toMatchObject({ kind: 'aired', text: 'نزلت' });
    expect(airingStatus(now + 3 * 60_000, now)).toMatchObject({ kind: 'now', text: 'ينزل الآن' });
    expect(airingStatus(now + 33 * 60_000, now)).toMatchObject({ kind: 'soon', text: 'بعد 33 دقيقة' });
    expect(airingStatus(now + 2 * H, now)).toMatchObject({ kind: 'later', text: 'بعد ساعتين', short: 'بعد ساعتين' });
    expect(airingStatus(now + 10 * H + 15 * 60_000, now).short).toBe('بعد 10 س');
    expect(airingStatus(now + 19 * H + 19 * 60_000, now).text).toBe('بعد 19 ساعة و19 د');
  });
  it('defaults to the nearest upcoming episode, or the latest aired when nothing is left today', () => {
    const items = [at(16), at(17), at(17, 30), at(18)].map((airingAt, i) => ({ id: i, airingAt }));
    expect(defaultPick(lineupOrder(items, now), now).airingAt).toBe(at(17, 30));
    const late = Date.UTC(2026, 10, 7, 20, 0);
    expect(defaultPick(lineupOrder(items, late), late).airingAt).toBe(at(18));
  });
});

// #323 O-3: «الكل» في رأس جدول البث مثل كل رف (كان المدخل الوحيد لآخر حلقات الأنمي واختفى مع إعادة التصميم)
describe('schedule header has «الكل» like every rail', () => {
  it('shows the button only when a destination is given, and opens it', async () => {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML('<html><body></body></html>');
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const { createAnimeToday } = await import('./anime-today.js');
    const day = (t) => new Date(t).toISOString().slice(0, 10);
    const kit = createAnimeToday({
      el, glyph: () => '<svg></svg>', image: () => el('img'), unitLabel: () => '', isMovie: () => false, openAnime: () => {},
      loadAnimeArt: async () => null, episodeStill: () => ({ src: null, still: false, fallbacks: [] }), clock12: () => '9:00', meccaDay: day, dayLabel: (k) => k,
      minutesLeft: () => 0, moreButton: () => el('button'), openContinueMenu: () => {}, genreAr: (g) => g, centerInStrip: () => {},
    });
    const now = Date.UTC(2026, 10, 13, 12);
    const week = [1, 2].map((i) => ({ id: i, title: `A${i}`, episode: i, airingAt: now + i * 3600_000, cover: null, banner: null }));
    let opened = 0;
    const withAll = kit.schedule(week, now, { more: () => opened++ });
    const btn = withAll.querySelector('.an-rail-head .an-more');
    expect(btn?.textContent).toContain('الكل');
    btn.onclick();
    expect(opened).toBe(1);
    expect(kit.schedule(week, now).querySelector('.an-rail-head .an-more')).toBeNull();
    vi.unstubAllGlobals();
  });
});

it('يوم بلا حلقات: الصف المكمَّل يبدأ بأقرب ما سينزل، ويوم فيه حلقات يبقى بترتيبه وما بعده في آخره', async () => {
  const { todayRow } = await import('./anime-today.js');
  const week = [at(16), at(18), at(19, 30), at(24 + 5), at(48 + 3), at(72 + 1)].map((airingAt, i) => ({ id: i, airingAt }));
  expect(todayRow(week.slice(3), [], now).map((m) => m.id)).toEqual([3, 4, 5]);
  expect(todayRow(week, week.slice(0, 3), now).map((m) => m.id)).toEqual([2, 1, 0, 3, 4, 5]);
});

describe('سطر موعد البنر', () => {
  const tools = { clock12: () => '3:00 م', meccaDay: (t) => Math.floor((t + 3 * H) / (24 * H)) };
  const said = (t) => whenSaid(t, airingStatus(t, now), now, tools);
  it('«التالية اليوم» لما موعده اليوم وحده، وما بعده باسم يومه', () => {
    expect(said(now + 2 * H)).toBe('التالية اليوم · بعد ساعتين');
    expect(said(now + 30 * H)).toMatch(/^الأحد /);
    expect(said(now + 30 * H)).not.toContain('اليوم');
    expect(said(now - H)).toBe('نزلت اليوم 3:00 م');
  });
});

// Demons' Crest: أكبر غلاف له عند كل المصادر 230×325، وكان يُمدّ خمس مرات على شاشة الجوال (المالك، 31 ديسمبر 2026: «ليش جودتها كذا؟»)
describe('بنر السينمائي على الجوال', () => {
  const heroOf = async (coverWidth, still) => {
    const widths = { 'https://s4.anilist.co/cover.jpg': coverWidth, 'https://img.example/still.jpg': 1280 }, now = Date.UTC(2026, 11, 31, 12);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal('Image', class { set src(v) { this._src = v; queueMicrotask(() => { this.naturalWidth = widths[v] ?? 0; (widths[v] ? this.onload : this.onerror)?.(); }); } get src() { return this._src; } });
    const { createAnimeToday } = await import('./anime-today.js');
    const kit = createAnimeToday({ loadAnimeArt: async () => ({ episodes: {} }), episodeStill: () => ({ src: still, still: Boolean(still), fallbacks: [] }), meccaDay: (t) => new Date(t).toISOString().slice(0, 10) });
    const got = await kit.prewarm([{ id: 1, title: 'A', episode: 10, airingAt: now + 3600_000, poster: 'https://s4.anilist.co/cover.jpg', banner: null }], now);
    vi.unstubAllGlobals();
    return got?.src ?? null;
  };
  it('غلاف يكفي الشاشة يملؤها، والصغير لا يُمدّ: لقطته العريضة مكانه', async () => {
    expect(await heroOf(460, 'https://img.example/still.jpg')).toBe('https://s4.anilist.co/cover.jpg');
    expect(await heroOf(230, 'https://img.example/still.jpg')).toBe('https://img.example/still.jpg');
  });
  it('صغير ولا صورة عريضة له: لا يُحفظ غلافه بنرًا ممدودًا', async () => expect(await heroOf(230, null)).toBeNull());
});
