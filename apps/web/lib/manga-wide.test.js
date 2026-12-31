/** «آلاف الأعمال لها بانر بس ما تيجي هنا» (المالك، 31 ديسمبر 2026): البنر يُسأل عنه بكل أسماء العمل، ولو فاز غلاف المصدر. */
import { describe, expect, it, vi } from 'vitest';
import { bandOf } from './cover-band.js';
import { createArtStore } from './art.js';
import { namesOf, wideOf } from './manga-wide.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const none = { ids: new Map(), shared: new Map() };
const media = (bannerImage, relations = null) => vi.fn(async () => ({ ok: true, json: async () => ({ data: { Media: { id: 7, isAdult: false, bannerImage, relations } } }) }));

describe('البنر الرسمي', () => {
  const work = { id: 'ext:x', _work: { title: 'Omniscient Reader', editions: [{ manga: { title: 'وجهة نظر القارئ' } }, { manga: { title: "Omniscient Reader's Viewpoint" } }] } };
  it('اسم المصدر لا يعرفه أحد، واسم مصدر آخر للعمل نفسه يعرفه: البنر يصل', async () => {
    const matches = vi.fn(async (names) => new Map(names.map((n) => [n, { art: n.endsWith('Viewpoint') ? { id: 1, banner: 'https://s4.anilist.co/b.jpg' } : null }])));
    expect(await wideOf(work, { matches, ...none })).toBe('https://s4.anilist.co/b.jpg');
    expect(matches).toHaveBeenCalledTimes(1);
    expect(matches.mock.calls[0][0]).toEqual(['Omniscient Reader', "Omniscient Reader's Viewpoint"]);
  });
  it('رقمه الرسمي معروف: طلب واحد به، وبنر أنميه يكفي', async () => {
    const fetchImpl = media(null, { edges: [{ relationType: 'ADAPTATION', node: { type: 'ANIME', bannerImage: 'https://s4.anilist.co/anime.jpg' } }] }), matches = vi.fn();
    expect(await wideOf(work, { fetchImpl, matches, ids: new Map([['omniscient reader', 7]]), shared: new Map() })).toBe('https://s4.anilist.co/anime.jpg');
    expect(matches).not.toHaveBeenCalled();
  });
  it('عمل باسم عربي وحده: MangaDex يعرف رقمه', async () => {
    const dex = vi.fn(async () => ({ id: 7, names: [] }));
    expect(await wideOf({ id: 'ext:y', _work: { title: 'سيد الزيرغ' } }, { fetchImpl: media('https://s4.anilist.co/z.jpg'), dex, ...none })).toBe('https://s4.anilist.co/z.jpg');
  });
  it('بلا شبكة يرمي (يُسأل من جديد)، وبلا بنر يرجع null', async () => {
    await expect(wideOf(work, { matches: async () => { throw new Error('offline'); }, ...none })).rejects.toThrow('offline');
    expect(await wideOf(work, { matches: async (names) => new Map(names.map((n) => [n, { art: { id: 1, banner: null } }])), ...none })).toBeNull();
  });
  it('الأسماء بلا تكرار، والفارغ لا يُسأل عنه', () => expect(namesOf({ title: { english: 'A', romaji: 'A' }, _work: { title: ' ', editions: [{ manga: { title: 'B' } }] } })).toEqual(['A', 'B']));
});

it('غلاف المصدر فاز أولًا: القرار كان يُحفظ بلا بنر إلى الأبد. الآن يُسأل عنه مرة، ويُكمَّل ولا يتبدل الغلاف', async () => {
  const art = createArtStore({ storage: memory(), probe: async (url) => ({ url, width: 700, height: 1000 }) });
  await art.decide('ext:x', { sources: ['https://src.example/c.jpg'], official: () => { throw new Error('لا يُنادى'); } });
  expect(art.get('ext:x')).toMatchObject({ cover: 'https://src.example/c.jpg', wide: false });
  expect(art.lacksWide('ext:x')).toBe(true);
  art.widen('ext:x', null, 1000);
  expect([art.lacksWide('ext:x', 2000), art.lacksWide('ext:x', 1000 + 15 * 86_400_000)]).toEqual([false, true]);
  expect(art.widen('ext:x', { url: 'https://s4.anilist.co/b.jpg', width: 1900, height: 400 })).toBe(true);
  expect(art.get('ext:x')).toMatchObject({ cover: 'https://src.example/c.jpg', banner: 'https://s4.anilist.co/b.jpg', wide: true });
  expect(art.lacksWide('ext:x')).toBe(false);
});

describe('الغلاف بنرًا', () => {
  /** غلاف رمادي 64×92 برأس (بشرة وتفاصيل) في صفوف، وكتابة بعرضه في صفوف. */
  const cover = ({ head, title = null, base = 60 }) => {
    const w = 64, h = 92, px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4; let c = [base, base, base];
      if (y >= head && y < head + 18 && x > 20 && x < 44) c = (x + y) % 4 ? [235, 190, 160] : [90, 50, 40];
      if (title != null && y >= title && y < title + 14) c = (x >> 1) % 2 ? [255, 255, 255] : [0, 0, 0];
      px.set([...c, 255], i);
    }
    return bandOf(px, w, h, 1.62);
  };
  const window = (y) => { const n = Math.round(64 / 1.62), top = y * (92 - n); return [top, top + n]; };
  it('الرأس كله داخل النافذة أينما كان، بلا قطع', () => {
    for (const head of [4, 12, 22, 30]) { const [from, to] = window(cover({ head }).y); expect(from, `رأس عند ${head}`).toBeLessThanOrEqual(head); expect(to).toBeGreaterThanOrEqual(head + 18); }
  });
  it('الاسم المكتوب لا يأخذ النافذة، ولا تنزل إلى الأرجل', () => {
    const [from] = window(cover({ head: 24, title: 0 }).y);
    expect(from).toBeGreaterThan(8);
    expect(cover({ head: 74 }).y).toBeLessThanOrEqual(0.47);
  });
  it('الساطع يُعتّم بقدره، والداكن يبقى كما هو', () => { expect(cover({ head: 20, base: 235 }).dim).toBeGreaterThan(0.2); expect(cover({ head: 20 }).dim).toBe(0); });
});
