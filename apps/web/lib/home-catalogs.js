/**
 * كتالوجات يضعها الشخص على رئيسيته غير كتالوجات إضافاته: تصنيف، أو قائمة جاهزة، أو قائمة من اختياره. ومعها صورة أي
 * كتالوج حين يُعرض بلاطة. تُحفظ مع ترتيبه (home-layout.js) فتتبع حسابه، ووصف القائمة يُحسب وقت فتحها فلا يشيخ («أنمي هذا الموسم»).
 */
import { cleanSet, partsOf } from './catalog-sets.js';
import { GENRES, catalogSpecs } from './discover-feed.js';

export const MAX_OWN = 24;
export const MAX_LIST = 40;
const WORLD = Object.freeze({ manga: ['manga'], anime: ['anime'], cinema: ['cinema'], unified: ['anime', 'cinema', 'manga'] });
export const worldsOf = (section) => WORLD[section] ?? [];
/** قوائمه في مكتبته نفسها: تتغير معه. */
export const SHELVES = Object.freeze({ favorite: 'المفضلة', later: 'لاحقًا', following: 'مكتبتي' });
const REF = /^(?:anime:\d+|cinema:tt\d+|ext:\S{1,300})$/;

const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
function cleanSpec(s) {
  if (!s || typeof s !== 'object') return null;
  if (s.folders) return cleanSet(s, { cleanSpec, cleanArt });
  if (s.genre) return WORLD.unified.includes(s.world) && GENRES[s.world].includes(s.genre) ? { world: s.world, genre: s.genre } : null;
  if (s.list) return catalogSpecs().some((c) => c.key === s.list) ? { list: s.list } : null;
  if (s.shelf) return SHELVES[s.shelf] ? { shelf: s.shelf } : null;
  if (Array.isArray(s.refs)) { const refs = [...new Map(s.refs.filter((r) => REF.test(r?.ref ?? '')).map((r) => [r.ref, { ref: r.ref, title: text(r.title, 120) ?? '' }])).values()].slice(0, MAX_LIST); return refs.length ? { refs } : null; }
  return null;
}
/** ما يصل من المزامنة أو من إصدار أحدث: ما لا نعرفه يُترك هنا ولا يُعرض. */
export function cleanOwn(list) {
  const seen = new Set(), out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const spec = cleanSpec(c?.spec);
    if (!spec || !/^own:[\w-]{1,40}$/.test(c.id ?? '') || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push({ id: c.id, title: text(c.title, 60) ?? '', spec });
    if (out.length === MAX_OWN) break;
  }
  return out;
}
/** صورة بلاطة: رابط https، أو ملف على هذا الجهاز (`local:`) ومعه بديل من أعمال الكتالوج لأجهزته الأخرى. */
export function cleanArt(a) {
  if (!a || typeof a !== 'object') return null;
  const https = (v) => (typeof v === 'string' && v.length < 1500 && /^https:\/\/[^\s"'<>]+$/.test(v) ? v : null);
  const src = https(a.src) ?? (/^local:[0-9a-f]{16,64}$/.test(a.src ?? '') ? a.src : null);
  const alt = https(a.alt);
  if (!src && !alt && !a.name) return null;
  return { ...(src && { src }), ...(alt && { alt }), ...(['image', 'gif', 'svg'].includes(a.kind) && { kind: a.kind }), ...(['device', 'link', 'work'].includes(a.from) && { from: a.from }), ...(text(a.name, 60) && { name: text(a.name, 60) }) };
}

export const sameSpec = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const ownId = () => `own:${(globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^\w-]/g, '').slice(0, 36)}`;

/** كل ما يُضاف في قسم، بلا ما وضعه. `genreAr` اسم التصنيف. */
export function ownChoices(section, { genreAr = (g) => g, taken = [], shelves = {} } = {}) {
  const worlds = worldsOf(section), many = worlds.length > 1;
  const NAME = { anime: 'أنمي', manga: 'مانجا', cinema: 'سينما' };
  const free = (c) => !taken.some((t) => sameSpec(t.spec, c.spec));
  return {
    lists: catalogSpecs().filter((c) => worlds.includes(c.world)).map((c) => ({ title: c.title, note: c.note, group: c.group ?? null, face: c.face ?? null, spec: { list: c.key } })).filter(free),
    shelves: Object.entries(SHELVES).filter(([id]) => shelves[id] > 0).map(([id, title]) => ({ title, note: `${shelves[id]} في مكتبتك`, spec: { shelf: id } })).filter(free),
    genres: worlds.flatMap((world) => GENRES[world].map((genre) => ({ title: many ? `${genreAr(genre)} · ${NAME[world]}` : genreAr(genre), note: NAME[world], spec: { world, genre } }))).filter(free),
  };
}

/** ما تطلبه صفحة الكتالوج (discover/browse.js) من هذا الوصف الآن. `works(refs|shelf)` أعمال مكتبته. */
export function browseSpec(entry, { section, works = () => [] } = {}) {
  if (entry.folder) {
    const { set, folder } = entry;
    const parts = partsOf(set, folder).map((p) => (p.spec ? browseSpec({ title: p.title, spec: p.spec }, { section, works }) : p)).filter(Boolean);
    return { world: parts[0]?.world ?? section, title: folder.title, set: { id: folder.id, view: folder.view, all: folder.all, parts } };
  }
  const { spec } = entry, title = entry.name || entry.title;
  if (spec.genre) return { world: spec.world, genre: spec.genre, title };
  if (spec.list) { const { key, note, group, face, ...c } = catalogSpecs().find((x) => x.key === spec.list) ?? {}; return c.world ? { ...c, title, note, fixedSort: Boolean(c.sort) } : null; }
  return { world: section === 'unified' ? 'all' : section, title, list: works(spec) };
}
