/**
 * إعدادات الترجمة — على هذا الجهاز.
 *
 *   enabled  : مغلقة افتراضيًا. مغلقة = لا زرّ ولا أيقونة ترجمة في أي مكان.
 *   mode     : 'auto'   = كل فصل إنجليزي يُترجم حين تدخله.
 *              'manual' = تضغط «ترجم» في القارئ، ويستمر للعمل حتى تخرج من بطاقته.
 *   speed    : 'smart' (افتراضي) = Luna بتفكير: أدق. 'fast' = Luna بلا تفكير: أسرع وأحيانًا تغلط.
 *              القارئ يسألك عند «ترجم»، وهذا ما يكون مختارًا مسبقًا وما يستعمله «تلقائي».
 *   review   : مفعّلة افتراضيًا. حين يفرغ الجوال تُراجع الصفحة التي تقف عندها، ويُترجم ما فاتها. مطفأة = لا نداء ولا عمل.
 *
 * الترجمات المكتملة تُحفظ على الجهاز (`lib/translate.js`) فلا تُعاد، والنماذج
 * تُنزَّل مرة (`translation-native.js`). الدوال خالصة قدر الإمكان لتُختبر.
 */

import { packFor, packId, packs } from './lettering.js';
import { basePack, customized, voicedPack } from './tune/lettering.js';

const KEY = 'vantara.translate.settings';
const DEFAULTS = Object.freeze({ enabled: false, mode: 'auto', speed: 'smart', review: true });
const listeners = new Set();

const LOCK_KEY = 'vantara.translate.locked';

/** الترجمة مقفلة لهذا الحساب (قيد التطوير): الخادم يقرر، والجهاز يتذكر آخر ما قاله. */
export function translationLocked(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(LOCK_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTranslationLocked(locked, storage = globalThis.localStorage) {
  if (translationLocked(storage) === locked) return;
  try {
    if (locked) storage?.setItem(LOCK_KEY, '1');
    else storage?.removeItem(LOCK_KEY);
  } catch {
    // الخادم يرفض على كل حال
  }
  const next = readTranslateSettings(storage);
  for (const fn of listeners) fn(next);
}

/** مقفلة = مغلقة في كل مكان (لا زرّ ولا ترجمة مقدّمة)، مهما كان اختيار الجهاز. */
export function readTranslateSettings(storage = globalThis.localStorage) {
  let settings;
  try {
    const raw = storage?.getItem(KEY);
    settings = normalize(raw ? JSON.parse(raw) : null);
  } catch {
    settings = { ...DEFAULTS };
  }
  return translationLocked(storage) ? { ...settings, enabled: false } : settings;
}

export function normalize(value) {
  const v = value && typeof value === 'object' ? value : {};
  return { enabled: v.enabled === true, mode: v.mode === 'manual' ? 'manual' : 'auto', speed: v.speed === 'fast' ? 'fast' : 'smart', review: v.review !== false };
}

export function writeTranslateSettings(patch, storage = globalThis.localStorage) {
  const next = normalize({ ...readTranslateSettings(storage), ...patch });
  try {
    storage?.setItem(KEY, JSON.stringify(next));
  } catch {
    // تفضيل لا حقيقة
  }
  for (const fn of listeners) fn(next);
  return next;
}

export function onTranslateSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const translateEnabled = () => readTranslateSettings().enabled;
export const translateMode = () => readTranslateSettings().mode;
export const translateSpeed = () => readTranslateSettings().speed;

/**
 * خط العمل: ما اخترته له أنت، وإلا ما اختاره له المترجم (`face`)، وإلا ما يناسب طابعه ولم تأخذه أعمالك القريبة. يُثبّت أول ما
 * يُعرف فلا يتبدل فصلًا بعد فصل (`{ [ref]: { pack?, genre?, quiet?, face?, auto? } }`).
 * اختيارك يعيد رسم صفحاته بخطه بلا ترجمة جديدة؛ والطابع وحده لا يغيّر صفحة رُسمت.
 */
const LOOK_KEY = 'vantara.translate.looks';
const MAX_LOOKS = 400;
const readLooks = (storage) => { try { const v = JSON.parse(storage?.getItem(LOOK_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
function writeLook(ref, change, storage) {
  if (!ref) return;
  const { [ref]: old, ...rest } = readLooks(storage);
  const entries = [...Object.entries(rest), [ref, { ...old, ...change }]].slice(-MAX_LOOKS);
  try { storage?.setItem(LOOK_KEY, JSON.stringify(Object.fromEntries(entries))); } catch { /* تفضيل لا حقيقة */ }
}
export function chosenPack(ref, storage = globalThis.localStorage) { const id = readLooks(storage)[ref]?.pack; return packs.some((p) => p.id === id) ? id : null; }
export const choosePack = (ref, pack, storage = globalThis.localStorage) => writeLook(ref, { pack }, storage);
export function packOf(ref, storage = globalThis.localStorage) {
  const look = readLooks(storage)[ref];
  return voicedPack(chosenPack(ref, storage) ?? basePack() ?? packFor(look?.genre, { quiet: look?.quiet === true, face: look?.face ?? look?.auto }));
}
/** الحزمة حين تغلب ما رُسم سابقًا: اختارها للعمل، أو غيّر خطًا أو صوتًا في الإعدادات. ما حُفظ بغيرها يُرسم من جديد بلا ترجمة. */
export const forcedPack = (ref, storage = globalThis.localStorage) => (chosenPack(ref, storage) || customized() ? packOf(ref, storage) : null);
/** أعمال تجاور هذا في قراءتك: لا يأخذ عملان منها خطًا واحدًا ما دام غيره يناسب. */
const NEIGHBOURS = 6;
/** طابع العمل كما وصل مع صفحة (`body.work`): عالمه، وهل هو واقعي هادئ، وخطه. رد بلا أحدها لا يمحو ما عُرف. */
export function rememberWork(ref, work, storage = globalThis.localStorage) {
  const looks = readLooks(storage);
  const known = looks[ref];
  const change = { ...(work?.genre ? { genre: work.genre } : {}), ...(typeof work?.quiet === 'boolean' ? { quiet: work.quiet } : {}), ...(work?.face ? { face: work.face } : {}) };
  const now = { ...known, ...change };
  if (!now.face && now.genre && (!known?.auto || Boolean(known.quiet) !== Boolean(now.quiet))) {
    const taken = Object.keys(looks).filter((k) => k !== ref).slice(-NEIGHBOURS).map((k) => packId(packOf(k, storage)));
    change.auto = packId(packFor(now.genre, { quiet: now.quiet === true, taken }));
  }
  if (Object.entries(change).some(([k, v]) => known?.[k] !== v)) writeLook(ref, change, storage);
}
