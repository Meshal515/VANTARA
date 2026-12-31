/**
 * مجموعة كتالوجات (المالك، 31 ديسمبر 2026): اسم في الرئيسية، تحته صور يضعها، وكل صورة مجلد يفتح صفحة فيها كتالوجات إضافاته
 * صفوفًا أو تبويبات. تُحفظ مع ترتيبه (home-layout.js) فتتبع حسابه.
 *
 * الخادم يقبل للترتيب كله 32KB، ومفتاح الإضافة رابطها كاملًا: يُكتب مرة في `addons` وكتالوجاتها تشير إلى رقمه.
 *   { addons: [مفتاح], folders: [{ id, title, art, view: rows|tabs, all, parts: [{ on, type, id, world, title } | { spec, title }] }] }
 */
import { catalogKey } from './addon-rows.js';

export const MAX_FOLDERS = 12;
export const MAX_PARTS = 24;
export const VIEWS = Object.freeze({ rows: 'صفوف', tabs: 'تبويبات' });

const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '');
const whole = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/** `cleanSpec` و`cleanArt` من home-catalogs.js: القوائم والتصنيفات تصلح داخل المجلد كما تصلح وحدها. */
export function cleanSet(s, { cleanSpec, cleanArt }) {
  if (!Array.isArray(s?.folders)) return null;
  const addons = [], folders = [], ids = new Set();
  const seat = (key) => { const i = addons.indexOf(key); return i < 0 ? addons.push(key) - 1 : i; };
  for (const f of s.folders) {
    if (!f || typeof f !== 'object' || !/^[\w-]{1,40}$/.test(f.id ?? '') || ids.has(f.id)) continue;
    const parts = [], seen = new Set();
    for (const p of Array.isArray(f.parts) ? f.parts : []) {
      let part = null;
      if (p && Number.isInteger(p.on)) {
        const key = whole(s.addons?.[p.on], 2000), type = whole(p.type, 60), id = whole(p.id, 300);
        if (key && type && id) part = { on: seat(key), type, id, world: p.world === 'anime' ? 'anime' : 'cinema', title: text(p.title, 80) };
      } else if (p?.spec && !p.spec.folders) { const spec = cleanSpec(p.spec); if (spec) part = { spec, title: text(p.title, 80) }; }
      const mark = part && JSON.stringify(part.spec ?? [part.on, part.type, part.id]);
      if (!part || seen.has(mark)) continue;
      seen.add(mark);
      parts.push(part);
      if (parts.length === MAX_PARTS) break;
    }
    if (!parts.length) continue;
    ids.add(f.id);
    const art = cleanArt(f.art);
    folders.push({ id: f.id, title: text(f.title, 60), ...(art && { art }), view: f.view === 'tabs' ? 'tabs' : 'rows', all: f.all !== false, parts });
    if (folders.length === MAX_FOLDERS) break;
  }
  return folders.length ? { addons, folders } : null;
}

const KIND = Object.freeze({ movie: 'أفلام', series: 'مسلسلات', anime: 'أنمي' });
/** المجلد كما يُعرض: كل جزء بمفتاح كتالوجه الكامل، أو بوصف قائمته. اسمان متشابهان (Action أفلامًا ومسلسلات) يفرّقهما النوع. */
export function partsOf(set, folder) {
  const same = (p) => !p.spec && folder.parts.some((x) => x !== p && x.title === p.title);
  return folder.parts.map((p) => (p.spec ? { ...p } : {
    addonKey: set.addons[p.on], type: p.type, id: p.id, key: catalogKey(set.addons[p.on], p.type, p.id), world: p.world, name: p.title, title: same(p) && KIND[p.type] ? `${p.title} · ${KIND[p.type]}` : p.title,
  }));
}
/** عكسها: من اختيار المحرر إلى المحفوظ. */
export function packSet(folders) {
  const addons = [];
  const seat = (key) => { const i = addons.indexOf(key); return i < 0 ? addons.push(key) - 1 : i; };
  const out = folders.map(({ parts, ...f }) => ({ ...f, parts: parts.map((p) => (p.spec ? { spec: p.spec, title: p.title } : { on: seat(p.addonKey), type: p.type, id: p.id, world: p.world, title: p.name ?? p.title })) }));
  return { addons, folders: out };
}

const nameOf = (addonKey) => String(addonKey).split('|').at(-1);
/**
 * كتالوج الجزء بين كتالوجات الإضافات المثبتة. إضافة أُعيد ضبطها يتغير رابطها فيتغير مفتاحها: تُعرف بمعرّفها، فلا تموت
 * المجموعة لأن صاحبها غيّر إعدادًا في إضافته.
 */
export const findChoice = (choices, part) => choices.find((c) => c.addonKey === part.addonKey && c.type === part.type && c.id === part.id)
  ?? choices.find((c) => nameOf(c.addonKey) === nameOf(part.addonKey) && c.type === part.type && c.id === part.id) ?? null;

/**
 * «الكل»: صفحة من كل كتالوج بالتناوب. إضافة بطيئة لا تؤخر السريعة: ما لم يصل خلال لحظة من أول رد يُسلَّم مع التالية، وما
 * تعذّر يُترك وحده. `pull(part, page)` ← { items, hasNext }.
 */
export function gather(parts, pull, weave, { patience = 700 } = {}) {
  const at = parts.map(() => ({ page: 0, done: false, wait: null }));
  return async () => {
    const ready = new Map();
    const asks = [];
    at.forEach((s, i) => {
      if (s.done) return;
      s.wait ??= pull(parts[i], s.page + 1).then((r) => ({ items: r.items, more: Boolean(r.hasNext) }), (error) => ({ items: [], more: false, error }));
      asks.push(s.wait.then((out) => ready.set(i, out)));
    });
    if (!asks.length) return { items: [], hasNext: false };
    await new Promise((go) => {
      let timer = null;
      for (const ask of asks) void ask.then(() => {
        if (ready.size === asks.length) { clearTimeout(timer); go(); } else if (timer === null && [...ready.values()].some((o) => o.items.length)) timer = setTimeout(go, patience);
      });
    });
    const now = new Map(ready), errors = [];
    for (const [i, out] of now) { at[i].wait = null; at[i].page += 1; at[i].done = !out.more; if (out.error) errors.push(out.error); }
    const items = weave(...parts.map((_, i) => now.get(i)?.items ?? []));
    if (!items.length && errors.length === parts.length) throw errors[0];
    return { items, hasNext: at.some((s) => !s.done) };
  };
}
