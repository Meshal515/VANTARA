/**
 * شعار كل عمل: يُعرف مرة ويُحفظ، ومن طلبه ولم يصل بعد يُبلَّغ حين يصل.
 *
 * بلاغ المالك (31 ديسمبر 2026): «يجي كلام في البنر، ويوم أدخل العمل يبدي الشعار… هذا يوم غيرت البنر الجديد من القديم».
 * البنر كان يحفظ أول نتيجة: شعار تأخر ثانية يبقى اسمًا طوال الجلسة، ثم يُحفظ «بلا شعار» لليوم التالي. وكل بنر كان يطلبه
 * بطريقته ويستسلم بطريقته. هنا ذاكرة واحدة ومحاولة واحدة للجميع:
 *   - `savedLogo(ref)`  الرابط المحفوظ الآن، بلا انتظار (‏`anime:21`، ‏`cinema:tt0388629`).
 *   - `logoImage(src)`  هل يُعرض فعلًا؟ انقطاع عابر يُعاد، والفشل لا يُحفظ حكمًا نهائيًا.
 *   - `watchLogo(…)`    يستدعي `on` مرة حين يصير الشعار جاهزًا للعرض، الآن أو بعد دقيقة أو مع عودة الشبكة.
 */
import { storageFor } from './roomy-storage.js';

export const LOGOS_KEY = 'vantara.logos.v1';
const MAX = 1500;
/** متى يُسأل ثانية عن شعار لم يُعرف، ومتى تُعاد صورة تعذّرت. */
const ASK_AGAIN = [4000, 15_000, 45_000], LOAD_AGAIN = [1200, 5000];
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

let known = null;
function memory() {
  if (known) return known;
  known = new Map();
  try { for (const [k, v] of Object.entries(JSON.parse(storageFor(LOGOS_KEY)?.getItem(LOGOS_KEY) ?? '{}'))) if (/^https:\/\//.test(v)) known.set(k, v); } catch { /* تالف: يُبنى من جديد */ }
  return known;
}
export const savedLogo = (ref) => (ref ? memory().get(String(ref)) ?? null : null);
export function keepLogo(ref, src) {
  const all = memory(), key = String(ref ?? '');
  if (!key || !/^https:\/\//.test(src ?? '') || all.get(key) === src) return;
  all.delete(key);
  all.set(key, src);
  while (all.size > MAX) all.delete(all.keys().next().value);
  try { storageFor(LOGOS_KEY)?.setItem(LOGOS_KEY, JSON.stringify(Object.fromEntries(all))); } catch { /* يبقى في الذاكرة */ }
}

const pictures = new Map(); // الرابط ← { ok, job }
const load = (src) => new Promise((ok) => {
  if (typeof Image !== 'function') return void ok(false); // بلا واجهة
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => (img.decode?.() ?? Promise.resolve()).then(() => ok(true), () => ok(true));
  img.onerror = () => ok(false);
  img.src = src;
});
/** الشعار محمّل ومفكوك من قبل: يُعرض في الإطار نفسه. */
export const logoReady = (src) => pictures.get(src)?.ok === true;
export function logoImage(src) {
  if (!src) return Promise.resolve(false);
  const had = pictures.get(src);
  if (had) return had.job;
  const entry = { ok: null, job: null };
  entry.job = (async () => {
    for (let i = 0; ; i += 1) {
      if (await load(src)) { entry.ok = true; return true; }
      if (i >= LOAD_AGAIN.length) break;
      await pause(LOAD_AGAIN[i]);
    }
    pictures.delete(src); // من يطلبه بعد قليل يحاول من جديد
    return false;
  })();
  pictures.set(src, entry);
  if (pictures.size > 200) pictures.delete(pictures.keys().next().value);
  return entry.job;
}

const waits = new Set();
/** الواجهة هُدمت (تبديل حساب): ما ينتظر شعارًا لها يتوقف. كان يمسكها كلها حتى دقيقة بعد الخروج. */
export function dropLogoWaits() { for (const stop of [...waits]) stop(); }
/**
 * @param {{ ref?: string|null, logo?: string|null, ask?: (() => Promise<string|null|undefined>)|null, on: (src: string) => void }} o
 *   `ask` يرجع الرابط، أو `null` إن لم يكن للعمل شعار (ينتهي السؤال)، أو `undefined` إن لم يُعرف بعد (يُعاد).
 * @returns {() => void} يوقف الانتظار
 */
export function watchLogo({ ref = null, logo = null, ask = null, on }) {
  let live = true, wake = null;
  const online = () => wake?.();
  globalThis.addEventListener?.('online', online);
  const stop = () => { live = false; waits.delete(stop); globalThis.removeEventListener?.('online', online); wake?.(); };
  waits.add(stop);
  void (async () => {
    for (let i = 0; live; i += 1) {
      const src = logo ?? savedLogo(ref) ?? (ask ? await Promise.resolve().then(ask).catch(() => undefined) : null);
      if (!live) return;
      if (src && await logoImage(src)) { if (live) { keepLogo(ref, src); stop(); on(src); } return; }
      if (src === null || i >= ASK_AGAIN.length) break;
      await Promise.race([pause(ASK_AGAIN[i]), new Promise((ok) => { wake = ok; })]);
    }
    stop();
  })();
  return stop;
}
/** للاختبارات: جلسة جديدة على المحفوظ نفسه. */
export function forgetLogoSession() { known = null; pictures.clear(); }
