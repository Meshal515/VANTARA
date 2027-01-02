/**
 * «Hogamdoro Skill Boksa!… لا فصول متاحة، زمان كانت متاحة، كان فيها عربي» (المالك، 2 يناير 2027): بطاقة الكتالوج اسمها نطق كوري بحروف
 * لاتينية، وكل موقع يسمّي العمل باسم. المحرك والشبكة مُحاكيان بعناوين حقيقية من المواقع وAniList وMangaDex، وما بعدهما كود التطبيق.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../lib/extension-engine.js', () => ({ default: { sources: vi.fn(), popular: vi.fn(), catalogue: vi.fn(), chapters: vi.fn(), search: vi.fn(), series: vi.fn(), isAvailable: () => true } }));
import engine from '../lib/extension-engine.js';
import { _reset } from '../lib/manga-evidence.js';
import { _reset as resetAliases } from '../lib/manga-alias-store.js';
import { almostSame, fromAnilist, mangaWork, withSources } from '../lib/discover-feed.js';
import { _resetQueryNames, confirmSameWork, loadWork, resetSources, toV35Work } from './works.js';

const P = 'eu.kanade.tachiyomi.extension', AR = `${P}.ar.teamx`, AR2 = `${P}.ar.olympus`, EN = `${P}.en.asura`;
const SKILL = { id: 217660, format: 'MANGA', title: { romaji: 'Hogamdoro Skill Boksa!', english: null, native: '호감도로 스킬 복사!' }, synonyms: ['Copying Skills with Affinity!', 'Copy Skills With Affection'], isAdult: false, genres: ['Action'] };
const BOOK = { id: 217943, format: 'MANGA', title: { romaji: 'Madoseoreul Jupda Mabeopsaga Doeda', english: null, native: '마도서를 줍다 마법사가 되다' }, synonyms: ['Pick Up a Grimoire, Become a Mage'], isAdult: false, genres: ['Fantasy'] };
const DEX = [{ id: 'b', attributes: { title: { 'ko-ro': 'Madoseo reul Jupda Mabeopsa ga Doeda' }, altTitles: [{ ko: '마도서를 줍다 마법사가 되다' }, { en: 'Picking up a Grimoire and Becoming a Wizard' }, { en: 'Pick up a Grimoire and Become a Wizard' }, { en: 'A Grimoire Changed My Fate' }], links: {}, tags: [] } }];
let shelf, details, anilist, asked;
beforeEach(() => {
  _reset(); resetAliases(); resetSources(); _resetQueryNames(); anilist = 'ok'; shelf = {}; details = {}; asked = [];
  engine.sources.mockResolvedValue([{ id: AR, label: 'تيم إكس', lang: 'ar', warning: 'SAFE' }, { id: AR2, label: 'أولمبوس', lang: 'ar', warning: 'SAFE' }, { id: EN, label: 'Asura', lang: 'en', warning: 'SAFE' }]);
  // موقع يطابق النص كما كُتب: أقسى البحث، وهو الشائع
  engine.search.mockImplementation(async (id, q) => { asked.push(`${id.split('.').pop()}:${q}`); return { mangas: (shelf[id] ?? []).filter((m) => m.find ? m.find.test(q) : m.title.toLowerCase().includes(String(q).toLowerCase())).map(({ find, ...m }) => ({ ...m })), hasNextPage: false }; });
  engine.chapters.mockImplementation(async () => [1, 2, 3].map((n) => ({ name: `الفصل ${n}`, number: n, url: `/c/${n}` })));
  engine.series.mockImplementation(async (id, m) => ({ manga: { ...m, ...(details[m.url] ?? {}) }, chapters: [1, 2, 3].map((n) => ({ name: `الفصل ${n}`, number: n, url: `/c/${n}` })) }));
  const kept = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k) });
  vi.stubGlobal('fetch', async (url, init) => {
    if (String(url).startsWith('https://api.mangadex.org/')) return { ok: true, status: 200, json: async () => ({ data: /Jupda/.test(decodeURIComponent(url)) ? DEX : [] }) };
    if (!String(url).includes('graphql.anilist.co') || anilist !== 'ok') return { ok: false, status: 429, headers: { get: () => '60' }, json: async () => ({}) };
    const { variables } = JSON.parse(init.body), data = {}, plain = (v) => String(v).toLowerCase().replace(/\W/g, '');
    for (const [k, v] of Object.entries(variables)) data[`p${k.slice(1)}`] = { media: [SKILL, BOOK].filter((m) => [m.title.romaji, ...m.synonyms].some((n) => plain(n) === plain(v))) };
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data }) };
  });
});
afterEach(() => vi.unstubAllGlobals());
const card = (m) => mangaWork({ n: m.id, title: m.title.romaji, names: m.title, synonyms: m.synonyms, cover: 'c', small: 'c' });
const open = async (w) => { const full = await loadWork(w, { fresh: true }); return { full, from: (full._work.editions ?? []).map((e) => e.sourceId.split('.').pop()).sort(), chapters: full._chapters?.length ?? 0 }; };

it.each(['ok', 'busy'])('اسم البطاقة كوري والمصادر تكتب اسمه الإنجليزي: تُفتح بفصول العربي والإنجليزي، وAniList %s', async (state) => {
  anilist = state;
  shelf = { [AR]: [{ title: 'Copying Skills With Affinity', url: '/series/copying-skills' }, { title: 'Skill Copy Master', url: '/series/other' }], [EN]: [{ title: 'Copying Skills With Affinity!', url: '/comics/copying-skills' }] };
  const out = await open(card(SKILL));
  expect(out.from).toEqual(['asura', 'teamx']); expect(out.chapters).toBe(3);
});

it('كل موقع باسم، وMangaDex يعرفها كلها: الأبعد عما سُئل يُسأل به أولًا', async () => {
  shelf = { [AR]: [{ title: 'A Grimoire Changed My Fate', url: '/series/grimoire' }], [EN]: [{ title: 'Pick up a Grimoire, Become a Mage', url: '/comics/grimoire' }] };
  const out = await open(card(BOOK));
  expect(out.from).toEqual(['asura', 'teamx']);
  expect(Math.max(...[AR, AR2, EN].map((s) => asked.filter((q) => q.startsWith(s.split('.').pop())).length))).toBeLessThanOrEqual(7); // سقف ما يُسأل به مصدر واحد
});

it('اسم قريب لا يطابق: تُفتح صفحته، فإن قالت اسمه الأصلي قُبل، وإلا رُفض', async () => {
  const near = { title: 'Copying Skills via Favorability', url: '/series/near', find: /cop(y|ying) skills/i };
  shelf = { [AR]: [near], [AR2]: [{ ...near, url: '/series/other-work' }] };
  details = { '/series/near': { altNames: ['호감도로 스킬 복사!'] }, '/series/other-work': { altNames: ['스킬 복사 마스터'] } };
  expect((await open(card(SKILL))).from).toEqual(['teamx']);
});

it('عنوان وحده من مكتبتك على جهاز آخر: أسماؤه من AniList ثم مصادره', async () => {
  shelf = { [AR]: [{ title: 'Copying Skills With Affinity', url: '/series/copying-skills' }] };
  expect((await open({ id: 'ext:hogamdoro skill boksa', title: { english: 'Hogamdoro Skill Boksa!' }, _work: { key: 'hogamdoro skill boksa', title: 'Hogamdoro Skill Boksa!', editions: [] } })).from).toEqual(['teamx']);
});

it('ليس عند أحد: يُقال كم مصدرًا ردّ، ولا يُحفظ جوابًا، فالفتحة التالية تجده حين يصل', async () => {
  const none = await open(card(SKILL));
  expect(none.full._replies).toEqual({ answered: 3, unanswered: 0 }); expect(none.chapters).toBe(0);
  shelf = { [AR]: [{ title: 'Copying Skills With Affinity', url: '/series/copying-skills' }] };
  expect((await open(card(SKILL))).from).toEqual(['teamx']);
});

it('البحث: بطاقتان لعمل واحد تصيران واحدة حين تؤكد صفحة المصدر الاسم، وعمل آخر اسمه قريب يبقى وحده', async () => {
  const official = fromAnilist({ ...SKILL, type: 'MANGA', countryOfOrigin: 'KR', coverImage: { large: 'c', extraLarge: 'C' } }, { search: true });
  const source = (title, url) => { const work = toV35Work({ key: title.toLowerCase(), title, editions: [{ sourceId: AR, label: 'تيم إكس', manga: { title, url } }] }); return { kind: 'manga', ref: work.id, title, cover: 's', work }; };
  const mine = source('Copying Skills via Affinity', '/series/near'), other = source('Copying Skills of Demons', '/series/other-work');
  details = { '/series/near': { altNames: ['호감도로 스킬 복사!'] }, '/series/other-work': { altNames: ['스킬 복사 마스터'] } };
  const before = withSources([official], [mine, other]);
  expect(before).toHaveLength(3);
  for (const [x, s] of almostSame(before)) await confirmSameWork(mangaWork(x), s.work);
  const after = withSources([official], [mine, other]);
  expect(after.map((x) => x.title)).toEqual(['Hogamdoro Skill Boksa!', 'Copying Skills of Demons']);
  expect(after[0].work.id).toBe(mine.ref); // ويُفتح بفصول مصدره
});

// خطة الإثراء (المالك، 22 نوفمبر، وثبّتها في 2 يناير 2027: «نعتمدها، مستحيل نغيرها»): المختلط يثري ولا يفتح عملًا وحده
const FIRE = `${P}.en.mangafire`;
const withFire = async () => engine.sources.mockResolvedValue([...await engine.sources(), { id: FIRE, pkg: FIRE, label: 'MangaFire', name: 'MangaFire', lang: 'en', warning: 'MIXED', user: true }]);
const fireHas = () => { shelf = { [FIRE]: [{ title: 'Copying Skills with Affinity!', url: '/comic/skills' }] }; details = { '/comic/skills': { altNames: ['호감도로 스킬 복사!', 'Hogamdoro Skill Boksa!'] } }; };

it('عمل لا يملكه إلا مصدر مختلط لا يُفتح بفصوله، ويُقال إن مصادرك رُدّت ولم تجده', async () => {
  await withFire(); fireHas();
  const { full, from, chapters } = await open(card(SKILL));
  expect(from).toEqual([]); expect(chapters ?? 0).toBe(0); expect(full._sources ?? []).toEqual([]);
  expect(full._replies.answered).toBeGreaterThan(0);
  expect(asked.some((q) => q.startsWith('mangafire:'))).toBe(true); // سُئل ووجده: المنع من القاعدة لا من صمته
});

it('المختلط يكمل عملًا له مصدر آمن، عربيًا كان أو إنجليزيًا', async () => {
  for (const safe of [AR, EN]) {
    resetSources(); _reset(); resetAliases(); await withFire(); fireHas();
    shelf[safe] = [{ title: 'Copying Skills With Affinity!', url: '/series/a' }];
    expect((await open(card(SKILL))).from).toEqual(['mangafire', safe.split('.').pop()].sort());
  }
});

it('نسخة مختلطة فُتحت من قبل وحُفظت لا تُعرض وحدها، وتعود حين يُعرف للعمل مصدر عربي', async () => {
  await withFire(); fireHas(); const work = card(SKILL);
  await loadWork(work, { fresh: true }); const seen = [];
  await loadWork(work, { fresh: true, onUpdate: (f) => seen.push(f._chapters?.length ?? 0) }); expect(Math.max(0, ...seen)).toBe(0);
  shelf[AR] = [{ title: 'Copying Skills With Affinity', url: '/series/a' }];
  expect((await open(work)).from).toEqual(['mangafire', 'teamx']);
});
