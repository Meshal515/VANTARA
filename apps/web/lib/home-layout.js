import { ADDON_SECTIONS, MAX_ADDON_ROWS, addonRowsKey, readAddonRows, writeAddonRows } from './addon-rows.js';
import { MAX_OWN, cleanArt, cleanOwn, ownId, sameSpec } from './home-catalogs.js';

/**
 * «رئيسيتي»: ترتيب صفوف الرئيسية وإخفاؤها وأسماؤها وأشكالها، ومصدر البنر، لكل قسم ولكل حساب على الجهاز.
 *
 * يُحفظ ما خالف الأساس وحده، فالرئيسية بلا اختيار هي كما صُمّمت، وصف جديد في إصدار قادم يدخل في مكانه الطبيعي. اختيار
 * كتالوجات الإضافات نفسه يبقى في مفتاحه القديم (`addon-rows.js`): من اختار سابقًا يجد صفوفه وترتيبها هنا كما هي.
 */
const KEY = 'vantara.homeLayout.v1';
const VERSION = 1;
export const layoutKey = (account) => `${KEY}:${account || 'local'}`;

/** `tile`: بلاطة بصورة يختارها، والضغط عليها يفتح صفحة القائمة. إصدار لا يعرفها يعرض الصف بشكله الأساسي. */
const LISTS = ['covers', 'wide', 'ranked', 'tile'];
export const SHAPE_NAMES = Object.freeze({ covers: 'أغلفة', wide: 'عريض', ranked: 'مرقّم', tile: 'بلاطة' });

/**
 * صفوف كل قسم بترتيبها المصمّم. `shape` شكلها الأساسي، وبلاه شكل الصف ثابت (جدول، تصنيفات، أكمل). `hero`: يصلح مصدرًا
 * للبنر (قائمة أعمال بصور عريضة).
 */
export const HOME_ROWS = Object.freeze({
  manga: [
    { id: 'browse', title: 'تصفّح', note: 'أربعة أبواب للأعمال', phone: true },
    { id: 'history', title: 'تابع القراءة', note: 'من حيث وقفت' },
    { id: 'libraryReading', title: 'أعمال تتابعها', note: 'من مكتبتك', shape: 'covers' },
    { id: 'friends', title: 'يقرأها أصدقاؤك', note: 'من سجلّهم', shape: 'covers' },
    { id: 'pick', title: 'مكتمل، اقرأه دفعة واحدة', note: 'عمل واحد يُختار لك' },
    { id: 'trending', title: 'الأكثر قراءة', note: 'الرائج الآن', shape: 'ranked', hero: true },
    { id: 'recent', title: 'آخر التحديثات', note: 'خمسة أعمال نزلت فصولها', hero: true },
    { id: 'english', title: 'إنجليزي فقط', note: 'أعمال لم تصل للعربية في مصادرك', shape: 'covers' },
    { id: 'mangaSources', title: 'مصادرك', note: 'جديد كل مصدر أضفته' },
  ],
  anime: [
    { id: 'now', title: 'رائج الآن', note: 'حين لا يصل جدول الأسبوع', quiet: true },
    { id: 'continue', title: 'تابع المشاهدة', note: 'من حيث وقفت' },
    { id: 'schedule', title: 'جدول البث', note: 'حلقات الأسبوع بأوقاتها' },
    { id: 'latest', title: 'حلقات جديدة', note: 'حين لا يصل جدول الأسبوع', quiet: true },
    { id: 'season', title: 'الأفضل هذا الموسم', note: 'أعلى أعمال الموسم', shape: 'ranked', hero: true },
    { id: 'genres', title: 'التصنيفات', note: 'أبواب الأنواع' },
    { id: 'trending', title: 'رائج هذا الأسبوع', note: 'ما يشاهده الجميع', shape: 'covers', hero: true },
    { id: 'daily', title: 'اختيار اليوم من الأعلى تقييمًا', note: 'عمل واحد يتغير كل يوم' },
    { id: 'popular', title: 'الأشهر على الإطلاق', note: 'كل الأوقات', shape: 'covers', hero: true },
    { id: 'top', title: 'الأعلى تقييمًا', note: 'كل الأوقات', shape: 'covers', hero: true },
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
  /** الرئيسية الموحدة (توحيد المحتوى): صفوفها هي، ومعها كتالوجات الإضافات التي اختيرت في السينما والأنمي. */
  unified: [
    { id: 'browse', title: 'تصفّح', note: 'أربعة أبواب للأنواع الثلاثة' },
    { id: 'recent', title: 'آخر المشاهدات', note: 'من حيث وقفت في كل الأقسام' },
    { id: 'schedule', title: 'جدول البث', note: 'حلقات الأسبوع بأوقاتها' },
    { id: 'updates', title: 'آخر التحديثات', note: 'فصول وحلقات وأفلام نزلت' },
    { id: 'anime', title: 'الأنمي الرائج', note: 'الأشهر الآن', shape: 'covers', hero: true },
    { id: 'manga', title: 'المانجا الرائجة', note: 'الأكثر قراءة', shape: 'covers', hero: true },
    { id: 'english', title: 'إنجليزي فقط', note: 'أعمال لم تصل للعربية في مصادرك', shape: 'covers' },
    { id: 'series', title: 'مسلسلات', note: 'الأشهر اليوم', shape: 'covers', hero: true },
    { id: 'movie', title: 'أفلام', note: 'الأشهر اليوم', shape: 'covers', hero: true },
  ],
});
/** من أين البنر حين لا يختار المستخدم صفًا. */
export const HERO_BASE = Object.freeze({ manga: 'ما يقرؤه أصدقاؤك', anime: 'حلقات اليوم', cinema: 'الأشهر اليوم', unified: 'الرائج من الأقسام الثلاثة' });
export const LAYOUT_SECTIONS = Object.freeze(Object.keys(HOME_ROWS));

const blank = () => ({ order: [], hidden: [], names: {}, shapes: {}, hero: null, own: [], arts: {} });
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
    own: cleanOwn(v.own), arts: Object.fromEntries(Object.entries(record(v.arts, (x) => cleanArt(x))).map(([k, x]) => [k, cleanArt(x)])),
  };
}

/** يحفظ تعديل قسم فوق ما في الجهاز (حقول من إصدار أحدث تبقى). يعيد false إن رفض الجهاز الحفظ. */
export function patchHomeLayout(section, account, change, storage = globalThis.localStorage) {
  const all = readAll(account, storage);
  const now = readHomeLayout(section, account, storage);
  const next = { ...all, v: VERSION, sections: { ...all.sections, [section]: { ...all.sections?.[section], ...now, ...change(now) } } };
  try { storage.setItem(layoutKey(account), JSON.stringify(next)); return true; } catch { return false; }
}

/** يرجع قسمًا لشكله المصمّم. الكتالوجات التي أضافها تبقى، ومعها صورها: هي إضافة المستخدم لا تنسيقه. */
export function resetHomeLayout(section, account, storage = globalThis.localStorage) {
  return patchHomeLayout(section, account, ({ own, arts }) => ({ ...blank(), own, arts }), storage);
}
/** تنسيق غيّره: ما يرجعه «الترتيب الأصلي». */
export const layoutChanged = (l) => Boolean(l.order.length || l.hidden.length || l.hero || Object.keys(l.names).length || Object.keys(l.shapes).length);

/**
 * ترتيب جديد لما يراه هذا الجهاز، وما لا يراه (مخفي، أو للجوال وحده) يبقى بعد جاره الذي كان قبله. كان يُرمى في آخر القائمة، فترتيب
 * من الكمبيوتر ينقل «تصفّح» إلى آخر رئيسية الجوال.
 */
export function mergeOrder(ids, before) {
  const out = [...ids];
  before.forEach((id, i) => {
    if (out.includes(id)) return;
    const near = before.slice(0, i).reverse().find((x) => out.includes(x));
    out.splice(near ? out.indexOf(near) + 1 : 0, 0, id);
  });
  return out;
}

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
 * رئيسية السينما والأنمي والموحدة، والمختار منها بترتيب اختياره بعد الصفوف المدمجة ما لم يُرتَّب.
 */
export function homeRows(section, account, { choices = [], storage = globalThis.localStorage } = {}) {
  const layout = readHomeLayout(section, account, storage);
  const takes = ADDON_SECTIONS.includes(section);
  const chosen = takes ? readAddonRows(account, storage, section) : [];
  const known = new Map(choices.map((c) => [c.key, c]));
  const addon = takes ? [...chosen.filter((k) => known.has(k)), ...choices.map((c) => c.key).filter((k) => !chosen.includes(k))] : [];
  const rows = new Map([
    ...HOME_ROWS[section].map((r) => [r.id, { ...r, hidden: layout.hidden.includes(r.id) }]),
    ...layout.own.map((c) => [c.id, c.spec.folders ? { id: c.id, title: c.title, note: 'مجموعة', own: c.spec, set: true, hidden: false } : { id: c.id, title: c.title, note: 'أضفته أنت', own: c.spec, shape: 'covers', hidden: false }]),
    ...addon.map((k) => { const c = known.get(k); return [k, { id: k, title: c.title, note: c.addonName, kind: c.type, addon: true, shape: 'covers', hero: true, hidden: !chosen.includes(k) }]; }),
  ]);
  return orderIds([...rows.keys()], layout.order).map((id) => {
    const r = rows.get(id);
    return { ...r, name: layout.names[id]?.trim() || r.title, renamed: Boolean(layout.names[id]?.trim()), shape: r.shape ? layout.shapes[id] ?? r.shape : null, base: r.shape ?? null, art: layout.arts[id] ?? null, tiles: Boolean(r.own || r.addon || r.hero), isHero: layout.hero === id };
  });
}

/** يُظهر صفًا أو يخفيه: المدمج في الترتيب، وكتالوج الإضافة في اختياره القديم. */
export function setRowVisible(section, account, id, visible, storage = globalThis.localStorage) {
  if (!HOME_ROWS[section].some((r) => r.id === id)) {
    const now = readAddonRows(account, storage, section);
    return writeAddonRows(account, visible ? [...now, id] : now.filter((k) => k !== id), storage, section);
  }
  return patchHomeLayout(section, account, (l) => ({ hidden: visible ? l.hidden.filter((x) => x !== id) : [...l.hidden, id] }), storage);
}

/** يضع كتالوجًا جديدًا في آخر الرئيسية، أو يحذف ما أضافه. يعيد معرّفه، أو null إن امتلأت أو رفض الجهاز الحفظ. */
export function addOwnCatalog(section, account, { title, spec }, storage = globalThis.localStorage) {
  const { own } = readHomeLayout(section, account, storage), had = own.find((c) => sameSpec(c.spec, spec));
  if (had) return had.id;
  const next = { id: ownId(), title, spec };
  if (own.length >= MAX_OWN || !cleanOwn([next]).length) return null;
  return patchHomeLayout(section, account, (l) => ({ own: [...l.own, next], ...(l.order.length && { order: [...l.order, next.id] }) }), storage) ? next.id : null;
}
/** يبدّل محتوى مجموعة واسمها، ومكانها كما هو. */
export function editOwnCatalog(section, account, id, { title, spec }, storage = globalThis.localStorage) {
  const next = { id, title, spec };
  if (!cleanOwn([next]).length) return false;
  return patchHomeLayout(section, account, (l) => ({ own: l.own.map((c) => (c.id === id ? next : c)), names: Object.fromEntries(Object.entries(l.names).filter(([k]) => k !== id)) }), storage);
}
/** كم يأخذ الترتيب كله من حد الخادم (32KB لكل ضبط): مجموعة تتجاوزه لا تصل لبقية الأجهزة، فتُمنع قبل أن تُحفظ. */
export const LAYOUT_LIMIT = 30_000;
export const layoutSize = (account, storage = globalThis.localStorage) => new TextEncoder().encode(JSON.stringify(layoutPayload(account, storage))).length;
export function removeOwnCatalog(section, account, id, storage = globalThis.localStorage) {
  return patchHomeLayout(section, account, (l) => {
    const drop = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== id));
    return { own: l.own.filter((c) => c.id !== id), order: l.order.filter((x) => x !== id), names: drop(l.names), shapes: drop(l.shapes), arts: drop(l.arts) };
  }, storage);
}

/** ما تسأله الرئيسية وهي تُبنى: شكل الصف واسمه وموضعه. قراءة واحدة لكل رسم. */
export function homePlan(section, account, storage = globalThis.localStorage) {
  const layout = readHomeLayout(section, account, storage);
  const base = new Map(HOME_ROWS[section].map((r) => [r.id, r]));
  return {
    hero: layout.hero, ordered: layout.order.length > 0,
    // ما أضافه من كتالوجات، وصور بلاطاته. `split`: صفوف الإضافات تُوضع واحدًا واحدًا بينها
    own: layout.own, art: (id) => layout.arts[id] ?? null, split: layout.order.length > 0 || layout.own.length > 0 || Object.values(layout.shapes).includes('tile'),
    stamp: JSON.stringify([layout.own, layout.arts, layout.shapes, layout.names]),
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

// ───── كل أجهزتي أو هذا الجهاز ─────
const SCOPE = 'vantara.homeLayout.scope.v1';
const JOINED = 'vantara.homeLayout.joined.v1';
/** `account` (الأساس، قرار المالك 30 ديسمبر 2026): ترتيبك يتبع حسابك. `device`: لهذا الجهاز ترتيبه وحده. */
export function layoutScope(account, storage = globalThis.localStorage) {
  try { return storage?.getItem(`${SCOPE}:${account || 'local'}`) === 'device' ? 'device' : 'account'; } catch { return 'account'; }
}
export function setLayoutScope(account, scope, storage = globalThis.localStorage) {
  try { storage.setItem(`${SCOPE}:${account || 'local'}`, scope === 'device' ? 'device' : 'account'); return true; } catch { return false; }
}
const savedRows = (account, storage) => Object.fromEntries(ADDON_SECTIONS.filter((s) => { try { return storage?.getItem(addonRowsKey(account, s)) != null; } catch { return false; } }).map((s) => [s, readAddonRows(account, storage, s)]));
/** ما يُرسل مع الحساب: الترتيب واختيار كتالوجات الإضافات معًا، فالصف ومكانه لا يفترقان. */
export const layoutPayload = (account, storage = globalThis.localStorage) => ({ v: VERSION, sections: readAll(account, storage).sections ?? {}, rows: savedRows(account, storage) });
/** هل على هذا الجهاز اختيار يستحق أن يُرسل؟ جهاز لم يُخصَّص لا يرسل فراغًا يمسح ترتيب غيره. */
export const layoutTouched = (account, storage = globalThis.localStorage) => LAYOUT_SECTIONS.some((s) => { const l = readHomeLayout(s, account, storage); return layoutChanged(l) || l.own.length > 0; }) || Object.values(savedRows(account, storage)).some((r) => r.length);
/**
 * يأخذ ترتيب الحساب من المزامنة، إلا على جهاز اختار «هذا الجهاز». أول لقاء بين جهاز فيه كتالوجات اختيرت قبل هذا التحديث
 * وترتيب الحساب يجمعهما: لا يضيع اختيار سابق. كتالوج إضافته غير مثبّتة هنا يُحفظ ولا يُطلب.
 * @returns {{ changed: boolean, push: boolean }} تغيّر شيء هنا؟ وهل يُرسل الناتج لبقية الأجهزة؟
 */
export function adoptLayout(account, remote, storage = globalThis.localStorage) {
  const none = { changed: false, push: false };
  if (layoutScope(account, storage) !== 'account' || !remote?.sections || typeof remote.sections !== 'object') return none;
  const mark = `${JOINED}:${account || 'local'}`;
  let first = false;
  try { first = storage?.getItem(mark) == null; } catch { return none; }
  const mine = savedRows(account, storage);
  const theirs = Object.fromEntries(ADDON_SECTIONS.filter((s) => Array.isArray(remote.rows?.[s])).map((s) => [s, strings(remote.rows[s])]));
  const rows = first ? Object.fromEntries([...new Set([...Object.keys(theirs), ...Object.keys(mine)])].map((s) => [s, [...new Set([...(theirs[s] ?? []), ...(mine[s] ?? [])])].slice(0, MAX_ADDON_ROWS)])) : theirs;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const fit = (r) => ADDON_SECTIONS.map((s) => r[s] ?? null);
  const changed = !same(readAll(account, storage).sections ?? {}, remote.sections) || !same(fit(mine), fit(rows));
  try {
    if (changed) storage.setItem(layoutKey(account), JSON.stringify({ ...readAll(account, storage), v: VERSION, sections: remote.sections }));
    if (first) storage.setItem(mark, '1');
  } catch { return none; }
  if (changed) for (const [s, keys] of Object.entries(rows)) writeAddonRows(account, keys, storage, s);
  return { changed, push: first && !same(fit(theirs), fit(rows)) };
}
/** أرسل هذا الجهاز ترتيبه للحساب: ما يأتي بعده منه تبديل، لا لقاء أول. */
export function markJoined(account, storage = globalThis.localStorage) { try { storage?.setItem(`${JOINED}:${account || 'local'}`, '1'); } catch { /* يُجمع مرة أخرى لا أكثر */ } }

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
