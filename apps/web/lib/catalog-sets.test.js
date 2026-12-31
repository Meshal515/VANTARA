import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setChoices } from './addon-rows.js';
import { MAX_PARTS, findChoice, gather, packSet, partsOf } from './catalog-sets.js';
import { browseSpec } from './home-catalogs.js';
import { LAYOUT_LIMIT, addOwnCatalog, editOwnCatalog, homeRows, layoutSize, readHomeLayout } from './home-layout.js';

let store, storage;
beforeEach(() => { store = new Map(); storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) }; });
const KEY = 'https://catalogs.example/eyJjb25maWciOiJ4In0|com.example.anime';
const part = (id, type = 'series', over = {}) => ({ addonKey: KEY, type, id, world: 'anime', title: id, ...over });
const folder = (id, parts, over = {}) => ({ id, title: id, view: 'rows', all: true, parts, ...over });
const weave = (...lists) => lists.flat();

describe('مجموعة كتالوجات', () => {
  it('تُحفظ وتُقرأ كما هي: اسمها ومجلداتها وصورها، ورابط الإضافة مرة واحدة مهما كثرت كتالوجاتها', () => {
    const spec = packSet([folder('anime', [part('Movie Night', 'movie'), part('Action'), { spec: { world: 'anime', genre: 'Horror' }, title: 'رعب' }], { art: { src: 'local:0123456789abcdef', kind: 'image', from: 'device' } }), folder('سهرة', [part('Action')], { view: 'tabs', all: false, id: 'night' })]);
    const id = addOwnCatalog('anime', 'me', { title: 'نجم', spec }, storage);
    const [saved] = readHomeLayout('anime', 'me', storage).own;
    expect([saved.id, saved.title, saved.spec.addons]).toEqual([id, 'نجم', [KEY]]);
    expect(JSON.stringify(saved.spec).split(KEY)).toHaveLength(2);
    expect(saved.spec.folders.map((f) => [f.id, f.view, f.all, f.parts.length, f.art?.src ?? null])).toEqual([['anime', 'rows', true, 3, 'local:0123456789abcdef'], ['night', 'tabs', false, 1, null]]);
    expect(homeRows('anime', 'me', { storage }).find((r) => r.id === id)).toMatchObject({ name: 'نجم', set: true, shape: null });
  });
  it('صفحة المجلد: كتالوجاته بترتيب اختيارها، واسمان متشابهان يفرّقهما النوع', () => {
    const set = packSet([folder('anime', [part('b', 'series', { title: 'Action' }), part('a', 'movie', { title: 'Action', world: 'cinema' }), { spec: { world: 'anime', genre: 'Horror' }, title: 'رعب' }])]);
    const page = browseSpec({ set, folder: set.folders[0] }, { section: 'anime' });
    expect(page.set.parts.map((p) => [p.title, p.world, p.addonKey ?? p.genre])).toEqual([['Action · مسلسلات', 'anime', KEY], ['Action · أفلام', 'cinema', KEY], ['رعب', 'anime', 'Horror']]);
    // المحرر يعيد حفظ الاسم الأصلي لا المميّز
    expect(packSet([{ ...set.folders[0], parts: partsOf(set, set.folders[0]) }])).toEqual(set);
  });
  it('ما لا نعرفه يُترك: جزء بلا إضافة، ومجلد فارغ، ومعرّف غريب، ومجموعة داخل مجموعة', () => {
    const spec = { addons: [KEY], folders: [
      { id: 'ok', title: 'ok', parts: [{ on: 0, type: 'series', id: 'a' }, { on: 0, type: 'series', id: 'a' }, { on: 9, type: 'series', id: 'b' }, { spec: { folders: [] } }, { spec: { world: 'anime', genre: 'لا شيء' } }, null] },
      { id: 'empty', title: 'x', parts: [] }, { id: '../x', title: 'x', parts: [{ on: 0, type: 'series', id: 'a' }] }, { id: 'ok', title: 'مكرر', parts: [{ on: 0, type: 'series', id: 'a' }] },
    ] };
    addOwnCatalog('anime', 'me', { title: 'نجم', spec }, storage);
    expect(readHomeLayout('anime', 'me', storage).own[0].spec.folders.map((f) => [f.id, f.parts.length])).toEqual([['ok', 1]]);
    expect(addOwnCatalog('anime', 'me', { title: 'فارغة', spec: { addons: [], folders: [] } }, storage)).toBeNull();
  });
  it('تعديلها يبدّل محتواها ومكانها ومعرّفها كما هما', () => {
    const id = addOwnCatalog('anime', 'me', { title: 'نجم', spec: packSet([folder('a', [part('x')])]) }, storage);
    expect(editOwnCatalog('anime', 'me', id, { title: 'نجمي', spec: packSet([folder('a', [part('x'), part('y')])]) }, storage)).toBe(true);
    const { own } = readHomeLayout('anime', 'me', storage);
    expect([own.length, own[0].id, own[0].title, own[0].spec.folders[0].parts.length]).toEqual([1, id, 'نجمي', 2]);
    expect(editOwnCatalog('anime', 'me', id, { title: 'x', spec: { folders: [] } }, storage)).toBe(false);
  });
  it('ثلاثة مجلدات ملأى برابط إضافة طويل تبقى تحت حد الخادم', () => {
    const long = `https://aiometadata.example/${'x'.repeat(1200)}|aio`;
    const full = (n) => folder(`f${n}`, Array.from({ length: MAX_PARTS }, (_, i) => part(`catalog.${n}.${i}`, 'series', { addonKey: long, title: `Top Airing This Season ${i}` })));
    addOwnCatalog('anime', 'me', { title: 'نجم', spec: packSet([full(1), full(2), full(3)]) }, storage);
    expect(layoutSize('me', storage)).toBeLessThan(LAYOUT_LIMIT);
  });
});

describe('كتالوج الجزء بين المثبّت', () => {
  const addon = (key) => ({ key, name: 'Anime Catalogs', protocol: 'stremio', enabled: true, catalogs: [{ type: 'series', id: 'action', name: 'Action', extra: [{ name: 'skip' }] }, { type: 'movie', id: 'short', name: 'Short' }] });
  it('إضافة أُعيد ضبطها فتغيّر رابطها: تُعرف بمعرّفها، وإضافة أخرى بالكتالوج نفسه لا تُؤخذ مكانها', () => {
    const moved = setChoices([addon('https://other.example/new|com.example.anime')]);
    expect(findChoice(moved, part('action'))).toMatchObject({ title: 'Action', world: 'anime', pages: true });
    expect(findChoice(setChoices([addon('https://other.example|com.other')]), part('action'))).toBeNull();
    expect(findChoice(moved, part('gone'))).toBeNull();
  });
  it('كتالوج الأنمي يُقرأ أنمي وغيره سينما، ولا يتكرر', () => {
    const list = setChoices([addon('k|1'), { key: 'k|2', name: 'Cinema', protocol: 'stremio', enabled: true, catalogs: [{ type: 'movie', id: 'top', name: 'Top' }] }]);
    expect(list.map((c) => [c.id, c.world])).toEqual([['action', 'anime'], ['short', 'anime'], ['top', 'cinema']]);
  });
});

describe('«الكل»: كل الكتالوجات في قائمة واحدة', () => {
  it('البطيء لا يؤخر السريع: يصل مع التالية، وما تعذّر يُترك وحده', async () => {
    vi.useFakeTimers();
    let slow;
    const pull = vi.fn((p, page) => (p === 'fast' ? Promise.resolve({ items: [`fast${page}`], hasNext: page < 2 }) : p === 'slow' ? new Promise((r) => { slow = () => r({ items: ['slow1'], hasNext: false }); }) : Promise.reject(new Error('x'))));
    const next = gather(['fast', 'slow', 'broken'], pull, weave, { patience: 700 });
    const first = next();
    await vi.advanceTimersByTimeAsync(700);
    expect(await first).toEqual({ items: ['fast1'], hasNext: true });
    slow();
    expect(await next()).toEqual({ items: ['fast2', 'slow1'], hasNext: false });
    expect(await next()).toEqual({ items: [], hasNext: false });
    // البطيء والمعطوب سُئلا مرة واحدة
    expect(pull.mock.calls.map(([p, n]) => `${p}${n}`)).toEqual(['fast1', 'slow1', 'broken1', 'fast2']);
    vi.useRealTimers();
  });
  it('لم يردّ أحد: خطأ يُقال، لا قائمة فارغة', async () => {
    await expect(gather(['a', 'b'], () => Promise.reject(new Error('offline')), weave)()).rejects.toThrow('offline');
  });
});
