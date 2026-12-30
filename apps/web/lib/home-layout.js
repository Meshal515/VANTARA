import { addonRowsKey, readAddonRows, writeAddonRows } from './addon-rows.js';

/**
 * «رئيسيتي»: ترتيب صفوف الرئيسية وإخفاؤها وأسماؤها وأشكالها، ومصدر البنر، لكل قسم ولكل حساب على الجهاز.
 *
 * يُحفظ ما خالف الأساس وحده، فالرئيسية بلا اختيار هي كما صُمّمت، وصف جديد في إصدار قادم يدخل في مكانه الطبيعي. اختيار
 * كتالوجات الإضافات نفسه يبقى في مفتاحه القديم (`addon-rows.js`): من اختار سابقًا يجد صفوفه وترتيبها هنا كما هي.
 */
const KEY = 'vantara.homeLayout.v1';
const VERSION = 1;
export const layoutKey = (account) => `${KEY}:${account || 'local'}`;

const LISTS = ['covers', 'wide', 'ranked'];
export const SHAPE_NAMES = Object.freeze({ covers: 'أغلفة', wide: 'عريض', ranked: 'مرقّم' });

/**
 * صفوف كل قسم بترتيبها المصمّم. `shape` شكلها الأساسي، وبلاه شكل الصف ثابت (جدول، تصنيفات، أكمل). `hero`: يصلح مصدرًا
 * للبنر (قائمة أعمال بصور عريضة).
 */
export const HOME_ROWS = Object.freeze({
  manga: [
    { id: 'browse', title: 'تصفّح', note: 'أربعة أبواب للأعمال' },
    { id: 'history', title: 'تابع القراءة', note: 'من حيث وقفت' },
    { id: 'libraryReading', title: 'أعمال تتابعها', note: 'من مكتبتك', shape: 'covers' },
    { id: 'friends', title: 'يقرأها أصدقاؤك', note: 'من سجلّهم', shape: 'covers' },
    { id: 'pick', title: 'مكتمل، اقرأه دفعة واحدة', note: 'عمل واحد يُختار لك' },
    { id: 'trending', title: 'الأكثر قراءة', note: 'الرائج الآن', shape: 'ranked', hero: true },
    { id: 'recent', title: 'آخر التحديثات', note: 'خمسة أعمال نزلت فصولها', hero: true },
    { id: 'mangaSources', title: 'مصادرك', note: 'جديد كل مصدر أضفته' },
  ],
  anime: [
    { id: 'now', title: 'رائج الآن', note: 'حين لا يصل جدول الأسبوع', quiet: true },
    { id: 'continue', title: 'تابع المشاهدة', note: 'من حيث وقفت' },
    { id: 'schedule', title: 'جدول البث', note: 'حلقات الأسبوع بأوقاتها' },
    { id: 'latest', title: 'حلقات جديدة', note: 'حين لا يصل جدول الأسبوع', quiet: true },
    { id: 'season', title: 'الأفضل هذا الموسم', note: 'أعلى أعمال الموسم', shape: 'ranked' },
    { id: 'genres', title: 'التصنيفات', note: 'أبواب الأنواع' },
    { id: 'trending', title: 'رائج هذا الأسبوع', note: 'ما يشاهده الجميع', shape: 'covers' },
    { id: 'daily', title: 'اختيار اليوم من الأعلى تقييمًا', note: 'عمل واحد يتغير كل يوم' },
    { id: 'popular', title: 'الأشهر على الإطلاق', note: 'كل الأوقات', shape: 'covers' },
    { id: 'top', title: 'الأعلى تقييمًا', note: 'كل الأوقات', shape: 'covers' },
  ],
  cinema: [
    { id: 'continue', title: 'أكمل المشاهدة', note: 'من حيث وقفت' },
    { id: 'later', title: 'أتابعها', note: 'من قائمتك', shape: 'covers' },
    { id: 'updates', title: 'آخر التحديثات', note: 'حلقات وأفلام نزلت' },
    { id: 'movies', title: 'أفلام رائجة الآن', note: 'الأشهر اليوم', shape: 'covers', hero: true },
    { id: 'daily', title: 'اختيار اليوم من الأعلى تقييمًا', note: 'عمل واحد يتغير كل يوم' },
    { id: 'series', title: 'مسلسلات يتابعها الجميع', note: 'الأشهر اليوم', shape: 'covers', hero: true },
    { id: 'topMovies', title: 'أعلى الأفلام تقييمًا', note: 'قائمة IMDb', shape: 'ranked', hero: true },
    { id: 'fresh', title: `جديد ${new Date().getFullYear()}`, note: 'صدرت هذه السنة', shape: 'covers', hero: true },
    { id: 'topSeries', title: 'أعلى المسلسلات تقييمًا', note: 'قائمة IMDb', shape: 'ranked', hero: true },
    { id: 'genres', title: 'التصنيفات', note: 'أبواب الأنواع' },
  ],
});
export const LAYOUT_SECTIONS = Object.freeze(Object.keys(HOME_ROWS));

const blank = () => ({ order: [], hidden: [], names: {}, shapes: {}, hero: null });
const strings = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : []);
const record = (v, ok) => Object.fromEntries(Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}).filter(([, x]) => ok(x)));

const parsed = new Map(); // آخر نص قُرئ لكل حساب: الرئيسية تسأل عن كل صف، والنص واحد
function readAll(account, storage) {
  let raw = null;
  try { raw = storage?.getItem(layoutKey(account)) ?? null; } catch { return {}; }
  const hit = parsed.get(layoutKey(account));
  if (hit && hit.raw === raw) return hit.value;
  let value = {};
  try { const v = JSON.parse(raw ?? '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) value = v; } catch { value = {}; }
  parsed.set(layoutKey(account), { raw, value });
  return value;
}

/** اختيار الحساب لقسم، بشكل سليم دائمًا مهما كان المحفوظ. */
export function readHomeLayout(section, account, storage = globalThis.localStorage) {
  const v = readAll(account, storage).sections?.[section];
  if (!v || typeof v !== 'object') return blank();
  return {
    order: strings(v.order), hidden: strings(v.hidden),
    names: record(v.names, (x) => typeof x === 'string' && x.trim()), shapes: record(v.shapes, (x) => LISTS.includes(x)),
    hero: typeof v.hero === 'string' ? v.hero : null,
  };
}

/** يحفظ تعديل قسم فوق ما في الجهاز (حقول من إصدار أحدث تبقى). يعيد false إن رفض الجهاز الحفظ. */
export function patchHomeLayout(section, account, change, storage = globalThis.localStorage) {
  const all = readAll(account, storage);
  const now = readHomeLayout(section, account, storage);
  const next = { ...all, v: VERSION, sections: { ...all.sections, [section]: { ...all.sections?.[section], ...now, ...change(now) } } };
  try { storage.setItem(layoutKey(account), JSON.stringify(next)); return true; } catch { return false; }
}

/** يرجع قسمًا لشكله المصمّم. كتالوجات الإضافات المختارة تبقى مختارة: هي إضافة المستخدم لا تنسيقه. */
export function resetHomeLayout(section, account, storage = globalThis.localStorage) {
  return patchHomeLayout(section, account, blank, storage);
}
export const layoutChanged = (l) => Boolean(l.order.length || l.hidden.length || l.hero || Object.keys(l.names).length || Object.keys(l.shapes).length);

/** يرتّب معرّفات بالمحفوظ: ما لا يعرفه المحفوظ (صف جديد) يدخل بعد جاره الذي قبله في الترتيب المصمّم. */
export function orderIds(ids, saved) {
  const out = saved.filter((id) => ids.includes(id));
  if (!out.length) return [...ids];
  ids.forEach((id, i) => {
    if (out.includes(id)) return;
    const before = ids.slice(0, i).reverse().find((x) => out.includes(x));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  });
  return out;
}

/**
 * كل صفوف قسم كما يعرضها «رئيسيتي»: بترتيب المستخدم وأسمائه وأشكاله. `choices` كتالوجات إضافاته (catalogChoices)؛ مكانها
 * رئيسية السينما، والمختار منها بترتيب اختياره بعد الصفوف المدمجة ما لم يُرتَّب.
 */
export function homeRows(section, account, { choices = [], storage = globalThis.localStorage } = {}) {
  const layout = readHomeLayout(section, account, storage);
  const chosen = section === 'cinema' ? readAddonRows(account, storage) : [];
  const known = new Map(choices.map((c) => [c.key, c]));
  const addon = section === 'cinema' ? [...chosen.filter((k) => known.has(k)), ...choices.map((c) => c.key).filter((k) => !chosen.includes(k))] : [];
  const rows = new Map([
    ...HOME_ROWS[section].map((r) => [r.id, { ...r, hidden: layout.hidden.includes(r.id) }]),
    ...addon.map((k) => { const c = known.get(k); return [k, { id: k, title: c.title, note: c.addonName, kind: c.type, addon: true, shape: 'covers', hero: true, hidden: !chosen.includes(k) }]; }),
  ]);
  return orderIds([...rows.keys()], layout.order).map((id) => {
    const r = rows.get(id);
    return { ...r, name: layout.names[id]?.trim() || r.title, renamed: Boolean(layout.names[id]?.trim()), shape: r.shape ? layout.shapes[id] ?? r.shape : null, base: r.shape ?? null, isHero: layout.hero === id };
  });
}

/** يُظهر صفًا أو يخفيه: المدمج في الترتيب، وكتالوج الإضافة في اختياره القديم. */
export function setRowVisible(section, account, id, visible, storage = globalThis.localStorage) {
  if (!HOME_ROWS[section].some((r) => r.id === id)) {
    const now = readAddonRows(account, storage);
    return writeAddonRows(account, visible ? [...now, id] : now.filter((k) => k !== id), storage);
  }
  return patchHomeLayout(section, account, (l) => ({ hidden: visible ? l.hidden.filter((x) => x !== id) : [...l.hidden, id] }), storage);
}

/** ما تسأله الرئيسية وهي تُبنى: شكل الصف واسمه وموضعه. قراءة واحدة لكل رسم. */
export function homePlan(section, account, storage = globalThis.localStorage) {
  const layout = readHomeLayout(section, account, storage);
  const base = new Map(HOME_ROWS[section].map((r) => [r.id, r]));
  return {
    hero: layout.hero, ordered: layout.order.length > 0,
    shows: (id) => !layout.hidden.includes(id),
    title: (id, title) => layout.names[id]?.trim() || title,
    shape: (id) => layout.shapes[id] ?? base.get(id)?.shape ?? 'covers',
    /** @param {Array<[string, HTMLElement|null|undefined]>} built بالترتيب المصمّم */
    arrange: (built) => {
      const nodes = new Map(built.filter(([id, node]) => node && !layout.hidden.includes(id)));
      return orderIds([...nodes.keys()], layout.order).map((id) => { const node = nodes.get(id); node.dataset.row = id; return node; });
    },
  };
}

// ───── هذا الجهاز أو كل أجهزتي ─────
const SCOPE = 'vantara.homeLayout.scope.v1';
/** `device`: ترتيبك هنا وحده (الأساس). `account`: يتبع حسابك لكل جهاز اختار المثل. */
export function layoutScope(account, storage = globalThis.localStorage) {
  try { return storage?.getItem(`${SCOPE}:${account || 'local'}`) === 'account' ? 'account' : 'device'; } catch { return 'device'; }
}
export function setLayoutScope(account, scope, storage = globalThis.localStorage) {
  const key = `${SCOPE}:${account || 'local'}`;
  try { if (scope === 'account') storage.setItem(key, 'account'); else storage.removeItem(key); return true; } catch { return false; }
}
/** ما يُرسل مع الحساب: الترتيب واختيار كتالوجات الإضافات معًا، فالصف ومكانه لا يفترقان. */
export const layoutPayload = (account, storage = globalThis.localStorage) => ({ v: VERSION, sections: readAll(account, storage).sections ?? {}, addonRows: readAddonRows(account, storage) });
/**
 * يأخذ ترتيب الحساب من المزامنة على جهاز اختار «كل أجهزتي». كتالوج إضافته غير مثبّتة هنا يُحفظ ولا يُطلب.
 * @returns {boolean} هل تغيّر شيء
 */
export function adoptLayout(account, remote, storage = globalThis.localStorage) {
  if (layoutScope(account, storage) !== 'account' || !remote?.sections || typeof remote.sections !== 'object') return false;
  const rows = Array.isArray(remote.addonRows) ? remote.addonRows : [];
  const now = layoutPayload(account, storage);
  if (JSON.stringify([now.sections, now.addonRows]) === JSON.stringify([remote.sections, rows])) return false;
  try { storage.setItem(layoutKey(account), JSON.stringify({ ...readAll(account, storage), v: VERSION, sections: remote.sections })); } catch { return false; }
  writeAddonRows(account, rows, storage);
  return true;
}

const SEEN = 'vantara.homeLayout.seenAddons.v1';
/**
 * إضافات فيها كتالوجات لم تُعرض على هذا الحساب بعد: تُعرض للاختيار مرة. أول مرة يعمل فيها هذا، الموجود يُعدّ معروضًا فلا
 * يقفز على من ثبّت إضافاته من قبل.
 */
export function newAddonCatalogs(account, choices, storage = globalThis.localStorage) {
  const key = `${SEEN}:${account || 'local'}`;
  let seen = null;
  try { seen = JSON.parse(storage?.getItem(key) ?? 'null'); } catch { seen = null; }
  const keys = [...new Set(choices.map((c) => c.addonKey))];
  try { storage?.setItem(key, JSON.stringify([...new Set([...(Array.isArray(seen) ? seen : []), ...keys])])); } catch { /* بلا حفظ: تُعرض مرة أخرى لا أكثر */ }
  if (!Array.isArray(seen)) return [];
  return choices.filter((c) => !seen.includes(c.addonKey));
}
export { addonRowsKey };
