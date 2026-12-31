import { describe, expect, it } from 'vitest';
import { addOwnCatalog, homePlan, homeRows, layoutPayload, adoptLayout, patchHomeLayout, readHomeLayout, removeOwnCatalog, resetHomeLayout } from './home-layout.js';
import { browseSpec, cleanArt, cleanOwn, MAX_OWN, ownChoices } from './home-catalogs.js';

const disk = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const genre = { title: 'رعب', spec: { world: 'anime', genre: 'Horror' } };

describe('كتالوج يضعه الشخص على رئيسيته', () => {
  it('يدخل آخرها، ويُسمى ويُرتب ويصير بلاطة، ولا يتكرر، وحذفه يحذف اسمه وصورته معه', () => {
    const s = disk(), id = addOwnCatalog('anime', 'me', genre, s);
    expect(addOwnCatalog('anime', 'me', genre, s)).toBe(id);
    patchHomeLayout('anime', 'me', () => ({ names: { [id]: 'ليالي الرعب' }, shapes: { [id]: 'tile' }, arts: { [id]: { src: 'https://x.y/a.gif', kind: 'gif', from: 'link' } } }), s);
    const row = homeRows('anime', 'me', { storage: s }).at(-1);
    expect(row).toMatchObject({ id, name: 'ليالي الرعب', shape: 'tile', tiles: true, art: { src: 'https://x.y/a.gif' } });
    const plan = homePlan('anime', 'me', s);
    expect([plan.shape(id), plan.split, homePlan('cinema', 'me', s).own]).toEqual(['tile', true, []]);
    // «الترتيب الأصلي» يرجع التنسيق ولا يحذف ما أضافه ولا صورته
    resetHomeLayout('anime', 'me', s);
    expect(readHomeLayout('anime', 'me', s)).toMatchObject({ names: {}, shapes: {}, own: [{ id }], arts: { [id]: { kind: 'gif' } } });
    removeOwnCatalog('anime', 'me', id, s);
    expect(readHomeLayout('anime', 'me', s)).toMatchObject({ own: [], arts: {} });
  });
  it('من لم يضف شيئًا: رئيسيته كما كانت، والإضافات في مكانها القديم', () => {
    const plan = homePlan('anime', 'me', disk());
    expect([plan.split, plan.ordered, plan.own]).toEqual([false, false, []]);
  });
  it('يصل أجهزته الأخرى مع ترتيبه', () => {
    const a = disk(), b = disk();
    const id = addOwnCatalog('cinema', 'me', { title: 'مفضلتي', spec: { shelf: 'favorite' } }, a);
    expect(adoptLayout('me', JSON.parse(JSON.stringify(layoutPayload('me', a))), b).changed).toBe(true);
    expect(readHomeLayout('cinema', 'me', b).own).toEqual([{ id, title: 'مفضلتي', spec: { shelf: 'favorite' } }]);
  });
  it('الحد ثابت، وما يصل تالفًا أو غريبًا لا يُعرض', () => {
    const s = disk();
    const all = ownChoices('unified', {}), many = [...all.genres, ...all.lists];
    const ids = many.map((c) => addOwnCatalog('unified', 'me', c, s));
    expect([ids.filter(Boolean).length, readHomeLayout('unified', 'me', s).own.length]).toEqual([MAX_OWN, MAX_OWN]);
    expect(cleanOwn([{ id: 'own:1', title: 'x', spec: { world: 'anime', genre: 'Hentai' } }, { id: '__proto__', spec: { shelf: 'favorite' } }, { id: 'own:2', spec: { refs: [{ ref: 'javascript:alert(1)' }] } }, { id: 'own:3', spec: { list: 'nope' } }, null])).toEqual([]);
  });
});

describe('صورة البلاطة', () => {
  it('رابط https أو ملف هذا الجهاز، ولا شيء غيرهما', () => {
    expect(cleanArt({ src: 'https://a.b/c.svg', kind: 'svg', from: 'link', extra: 1 })).toEqual({ src: 'https://a.b/c.svg', kind: 'svg', from: 'link' });
    expect(cleanArt({ src: `local:${'a'.repeat(32)}`, alt: 'https://a.b/w.jpg', kind: 'gif', from: 'device' })).toMatchObject({ kind: 'gif', alt: 'https://a.b/w.jpg' });
    for (const src of ['http://a.b/c.png', 'javascript:alert(1)', 'data:image/svg+xml,<svg onload=x>', 'https://a.b/"onerror=x', 'local:../../x', 'file:///etc/passwd']) expect(cleanArt({ src }), src).toBeNull();
  });
});

describe('ما تفتحه صفحته', () => {
  it('التصنيف والقائمة والرف: كل واحد بوصفه الآن، والموسم موسم اليوم لا يوم أُضيف', () => {
    expect(browseSpec({ title: 'رعب', spec: genre.spec }, { section: 'anime' })).toEqual({ world: 'anime', genre: 'Horror', title: 'رعب' });
    const season = browseSpec({ title: 'أنمي خريف 2020', spec: { list: 'anime.season' } }, { section: 'anime' });
    expect(season.filters.year).toBe(new Date().getFullYear());
    expect(browseSpec({ title: 'مفضلتي', spec: { shelf: 'favorite' } }, { section: 'unified', works: () => [{ ref: 'anime:1' }] })).toEqual({ world: 'all', title: 'مفضلتي', list: [{ ref: 'anime:1' }] });
  });
  it('كل قسم يُعرض له ما يخصه، بلا ما وضعه من قبل', () => {
    const manga = ownChoices('manga', { taken: [{ spec: { world: 'manga', genre: 'Action' } }], shelves: { favorite: 3, later: 0 } });
    expect([manga.lists.every((c) => c.spec.list.startsWith('manga.')), manga.genres.some((c) => c.spec.genre === 'Action'), manga.shelves.map((c) => c.title)]).toEqual([true, false, ['المفضلة']]);
  });
});
