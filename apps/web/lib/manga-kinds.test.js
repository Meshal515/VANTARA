import { describe, expect, it, vi } from 'vitest';
import { browse, browseVars, catalogSpecs, catalogsOf, kindScenes } from './discover-feed.js';
import { browseSpec, cleanOwn, ownChoices } from './home-catalogs.js';
import { KIND_FACES, MANGA_GROUPS } from './manga-kinds.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
const spec = (id) => catalogSpecs().find((c) => c.key === `manga.${id}`);
const reply = (data) => vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data }) }));

describe('تصنيفنا للمانجا', () => {
  it('كل نوع له اسم ووجه ومفتاح لا يتكرر، ولا عبارة تحته', () => {
    const all = MANGA_GROUPS.flatMap(([, , list]) => list);
    expect(new Set(all.map((x) => x.id)).size).toBe(all.length);
    expect(new Set(all.map((x) => x.title)).size).toBe(all.length);
    expect(all.every((x) => Number.isInteger(x.face))).toBe(true);
    expect(catalogSpecs().filter((c) => c.group).every((c) => c.world === 'manga' && c.note === null)).toBe(true);
  });
  it('«موريم» يطلب وسومه كلها بقوة وكورية، والسنوات بحدّيها، والقوائم الأقدم كما كانت', () => {
    expect(browseVars(spec('murim'))).toMatchObject({ type: 'MANGA', tags: ['Martial Arts', 'Wuxia'], country: 'KR', rank: 60 });
    expect(browseVars(spec('murim')).noTags).toContain('Nudity');
    expect(browseVars(spec('y2010'))).toMatchObject({ after: 20_100_000, before: 20_200_000 });
    expect(browseVars(spec('classic')).after).toBeUndefined();
    for (const key of ['manga.korean', 'anime.gems']) expect(browseVars(catalogSpecs().find((c) => c.key === key))).not.toHaveProperty('rank');
  });
  it('يُضاف صفًا في رئيسية المانجا والموحدة وحدهما، ويبقى بعد المزامنة، ويفتح قائمته', () => {
    const of = (section) => ownChoices(section).lists.filter((c) => c.group).length;
    expect([of('manga') > 30, of('unified') > 30, of('anime'), of('cinema')]).toEqual([true, true, 0, 0]);
    const own = cleanOwn([{ id: 'own:1', title: 'موريم', spec: { list: 'manga.murim' } }]);
    expect(own).toHaveLength(1);
    expect(browseSpec(own[0], { section: 'manga' })).toMatchObject({ world: 'manga', title: 'موريم', filters: { country: 'KR' } });
  });
  it('قسم المانجا لا يعرض قائمة أنمي ولا سينما', () => {
    expect(ownChoices('manga').lists.every((c) => c.spec.list.startsWith('manga.'))).toBe(true);
  });
  it('صفحة «اكتشف» لا تعرضها أبواب كتالوجات بلا أعمال', () => {
    expect(catalogsOf({ mKr: [1, 2, 3] }, 'manga').map((c) => c.key)).toEqual(['manga.korean']);
  });
  it('وجوهها طلب واحد في الشهر، ومن تعذّر عليه يبقى بالمحفوظ', async () => {
    const storage = memory(), fetchImpl = reply({ Page: { media: [{ id: KIND_FACES[0], bannerImage: 'https://s4.anilist.co/file/anilistcdn/media/manga/banner/1.jpg' }] } });
    const a = await kindScenes({ storage, fetchImpl, now: 1 }), b = await kindScenes({ storage, fetchImpl, now: 2 });
    expect([fetchImpl.mock.calls.length, Boolean(a[KIND_FACES[0]]), b[KIND_FACES[0]] === a[KIND_FACES[0]]]).toEqual([1, true, true]);
    const later = await kindScenes({ storage, now: 40 * 86_400_000, fetchImpl: vi.fn(async () => { throw new Error('offline'); }) });
    expect(later[KIND_FACES[0]]).toBe(a[KIND_FACES[0]]);
  });
  it('الطلب يحمل شروط النوع فعلًا', async () => {
    const fetchImpl = reply({ Page: { pageInfo: { hasNextPage: false }, media: [] } });
    await browse(spec('zombies'), 1, { fetchImpl });
    const { query, variables } = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(query).toContain('minimumTagRank:$rank');
    expect(variables).toMatchObject({ tags: ['Zombie'], rank: 60 });
  });
});
