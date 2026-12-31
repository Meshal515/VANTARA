/**
 * كل ضبط في فانتارا له تعريف واحد وقيمة واحدة (المالك، 30 ديسمبر 2026: «إعدادات شاملة»، «كل شخص يشكّل فانتارا على كيفه»).
 *
 * الشاشة التي تستعمل الضبط (المشغّل، القارئ) وصفحة الإعدادات تقرآن وتكتبان هنا، فلا قيمتان لشيء واحد. وصفحات الإعدادات
 * والبحث فيها تُرسم من التعريفات، فضبط جديد يُضاف سطرًا لا شاشة.
 *
 * الطبقات، والأقرب يغلب: هذا العمل، ثم الجهاز، ثم الحساب، ثم ما يقترحه الخادم، ثم الافتراضي. الخادم يقترح ولا يفرض. وما يأتي من خادم أو من
 * «شكل» شاركه أحد غير موثوق: لا يُقبل إلا ضبط معرّف هنا بقيمة من نوعه، ولا كود ولا أسرار (المفاتيح ليست ضبطًا).
 */
import { saveWithRelief } from './storage-relief.js';
const KEY = 'vantara.prefs.v1';
/** «لهذا العمل وحده»: لكل حساب جدوله على هذا الجهاز، وأقدمها يُنسى بعد السقف. */
const WORKS = 'vantara.prefs.works.v1';
const MAX_WORKS = 400;
const defs = new Map();
const heard = new Map();
let account = null, server = {};
let device = null, works = null;

const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const ids = (options) => (typeof options === 'function' ? options() : options ?? []).map((o) => (typeof o === 'object' ? o.id : o));

/** قيمة صالحة لهذا الضبط، أو undefined. */
export function clean(def, value) {
  switch (def?.type) {
    case 'toggle': return typeof value === 'boolean' ? value : undefined;
    case 'choice': return ids(def.options).includes(value) ? value : undefined;
    case 'range': return typeof value === 'number' && Number.isFinite(value) ? Math.min(def.max, Math.max(def.min, Math.round((value - def.min) / def.step) * def.step + def.min)) : undefined;
    // ترتيب مفضّل («ياباني ثم إنجليزي»): بلا تكرار ولا مجهول
    case 'order': return Array.isArray(value) ? [...new Set(value)].filter((v) => ids(def.options).includes(v)) : undefined;
    // جدول («الغضب» ← خط): مفاتيحه من `keys` وقيمه من `options`
    case 'map': return value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter(([k, v]) => ids(def.keys).includes(k) && ids(def.options).includes(v))) : undefined;
    default: return undefined;
  }
}

/**
 * @param {Array<{ id: string, type: 'toggle'|'choice'|'range'|'order'|'map', fallback: any, scope?: 'device'|'account', group?: string,
 *   title?: string, note?: string, words?: string, options?: any, keys?: any, min?: number, max?: number, step?: number, more?: boolean, when?: () => boolean }>} list
 *   group صفحة الضبط وقسمها («player.subtitles»)، وmore تحت «المزيد»، وwhen هل يعني هذا الجهاز أو الخادم
 */
export function definePrefs(list) {
  for (const def of list) {
    if (defs.has(def.id)) throw new Error(`prefs: «${def.id}» معرّف مرتين`);
    if (clean(def, def.fallback) === undefined) throw new Error(`prefs: افتراضي «${def.id}» ليس من نوعه`);
    defs.set(def.id, Object.freeze({ scope: 'device', ...def }));
  }
}
export const prefDefs = (group = null) => [...defs.values()].filter((d) => (!group || d.group === group || d.group?.startsWith(`${group}.`)) && (d.when?.() ?? true));

function deviceValues() {
  if (device) return device;
  try { device = { ...plain(JSON.parse(localStorage.getItem(KEY) ?? '{}')) }; } catch { device = {}; }
  return device;
}
const worksKey = () => `${WORKS}:${account?.id ?? 'local'}`;
function workValues() {
  if (works) return works;
  try { works = new Map(Object.entries(plain(JSON.parse(localStorage.getItem(worksKey()) ?? '{}')))); } catch { works = new Map(); }
  return works;
}
/** اختيار بيد الشخص: الذاكرات المؤقتة تُفسح له قبل أن يُقال «لم يُحفظ». */
const small = () => { try { return localStorage; } catch { return null; } };
function writeWork(work, id, value, title) {
  const all = workValues(), old = all.get(work), values = { ...plain(old?.values) };
  if (value === undefined) delete values[id]; else values[id] = value;
  all.delete(work);
  if (Object.keys(values).length) all.set(work, { title: title ?? old?.title ?? null, values });
  while (all.size > MAX_WORKS) all.delete(all.keys().next().value);
  return saveWithRelief(small(), worksKey(), JSON.stringify(Object.fromEntries(all)));
}
/** الأعمال التي لها قيمة خاصة لأحد هذه الضبوط، الأحدث أولًا: `[{ work, title, values }]`. */
export const workPrefs = (idList) => [...workValues()].map(([work, w]) => ({ work, title: w?.title ?? null, values: Object.fromEntries(Object.entries(plain(w?.values)).map(([id, v]) => [id, clean(defs.get(id), v)]).filter(([id, v]) => idList.includes(id) && v !== undefined)) }))
  .filter((w) => Object.keys(w.values).length).reverse();
const layerOf = (name) => (name === 'device' ? deviceValues() : name === 'account' ? plain(account?.read?.()) : server);

/** من أين جاءت القيمة: `{ value, from: 'work'|'device'|'account'|'server'|'fallback' }`. */
export function prefState(id, { work = null } = {}) {
  const def = defs.get(id);
  if (!def) throw new Error(`prefs: «${id}» غير معرّف`);
  const own = work ? clean(def, plain(workValues().get(work)?.values)[id]) : undefined;
  if (own !== undefined) return { value: own, from: 'work' };
  for (const from of ['device', 'account', 'server']) {
    const value = clean(def, layerOf(from)[id]);
    if (value !== undefined) return { value, from };
  }
  return { value: def.fallback, from: 'fallback' };
}
export const pref = (id, o) => prefState(id, o).value;

const tell = (id) => { for (const fn of [...(heard.get(id) ?? []), ...(heard.get('*') ?? [])]) fn(pref(id), id); };

/** @returns {boolean} حُفظت. false: الجهاز رفض الكتابة، فالقيمة لهذه الجلسة وعلى الواجهة أن تقولها */
function write(layer, patch) {
  if (layer === 'account' && account) { account.write(patch); return true; }
  const next = deviceValues();
  for (const [id, v] of Object.entries(patch)) if (v === undefined) delete next[id]; else next[id] = v;
  return saveWithRelief(small(), KEY, JSON.stringify(next));
}
/** @param {{ layer?: 'device'|'account', work?: string, title?: string }} [o] ‏«هذا الجهاز فقط» يكتب فوق ما يتبع الحساب، وwork لعمل واحد */
export function setPref(id, value, { layer = defs.get(id)?.scope, work = null, title = null } = {}) {
  const ok = clean(defs.get(id), value);
  if (ok === undefined) throw new Error(`prefs: قيمة «${id}» ليست من نوعها`);
  if (work) { const kept = writeWork(work, id, ok, title); tell(id); return kept; }
  // قيمة قديمة على الجهاز (من حساب محلي مثلًا) كانت تغلب ما يختاره الآن لحسابه، فيبدو أن الضغطة لم تعمل
  if (layer === 'account' && account && id in deviceValues()) write('device', { [id]: undefined });
  const saved = write(layer, { [id]: ok });
  tell(id);
  return saved;
}
/** يرجع لما قبله: طبقة أبعد أو الافتراضي. */
export function resetPref(id, { layer = null, work = null } = {}) {
  if (work) { writeWork(work, id, undefined); return tell(id); }
  for (const l of layer ? [layer] : ['device', 'account']) if (l !== 'account' || account) write(l, { [id]: undefined });
  tell(id);
}
/** `fn(value, id)` عند كل تغيير. '*' كلها. يرجع دالة الإيقاف. */
export function onPref(id, fn) {
  if (!heard.has(id)) heard.set(id, new Set());
  heard.get(id).add(fn);
  return () => heard.get(id).delete(fn);
}

/** ضبط الحساب الحالي `{ id, read(), write(patch) }` من المزامنة (undefined في patch = رجوع)، أو null لحساب محلي (كله على الجهاز). */
export function bindAccount(store) { account = store; works = null; for (const id of defs.keys()) tell(id); }
/** ما يقترحه الخادم لأعضائه: غير موثوق، ويُنظَّف عند كل قراءة. */
export function bindServer(values) { server = plain(values); for (const id of defs.keys()) tell(id); }

/** «شكل» يُشارَك: ما غيّرته أنت وحده، بلا حسابات ولا مفاتيح. */
export const exportPrefs = (group = null) => Object.fromEntries(prefDefs(group).map((d) => [d.id, prefState(d.id)]).filter(([, s]) => s.from === 'device' || s.from === 'account').map(([id, s]) => [id, s.value]));
/** ما يُقبل من شكل جاء من غيرك، ليُعرض قبل اعتماده. */
export const readShape = (shape) => Object.fromEntries(Object.entries(plain(shape)).map(([id, v]) => [id, clean(defs.get(id), v)]).filter(([, v]) => v !== undefined));

/** للاختبارات. */
export function _resetPrefs() { defs.clear(); heard.clear(); account = null; server = {}; device = null; works = null; }
