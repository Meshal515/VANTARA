/**
 * صورة لم تصل تُطلب من جديد: بعد 4 ثم 15 ثم 45 ثانية، وفورًا حين تعود الشبكة. كانت كل شاشة تعالج الفشل وحدها وأغلبها «فشلت مرة
 * فاختفت»، فانقطاع ثانية في شبكة الجوال يترك مربعات سوداء حتى يُقفل التطبيق (المالك، 31 ديسمبر 2026: «في اثنين ما تحملوا»).
 *
 * تُنادى من `onerror` حين تنتهي البدائل. الصورة تبقى عنصرها نفسه مخفية حتى تصل. ثلاث محاولات لكل صورة، فالرابط الميت لا
 * يُطلب بلا نهاية، والعنصر الذي غادر الشاشة لا يُطلب له شيء.
 */
const DELAYS = [4_000, 15_000, 45_000];
const tries = new WeakMap();
const waiting = new Set();
let listening = false;

function listen() {
  if (listening || typeof globalThis.addEventListener !== 'function') return;
  listening = true;
  globalThis.addEventListener('online', () => { for (const job of [...waiting]) job(); });
}

/**
 * @param {HTMLImageElement} img
 * @param {Array<string|null|undefined>} sources روابطها بترتيب الأفضلية: المحاولات تتناوب عليها
 * @param {{ before?: () => void }} o `before`: يُنادى قبل كل محاولة (إزالة ما كُتب على الفاشلة)
 * @returns {boolean} false: انتهت محاولاتها أو لا رابط يُعاد
 */
export function healImage(img, sources, { before = null } = {}) {
  const list = [...new Set(sources)].filter((s) => /^https?:/i.test(s ?? ''));
  const n = tries.get(img) ?? 0;
  if (!list.length || n >= DELAYS.length) return false;
  tries.set(img, n + 1);
  // لا مرجع قويًا: صفحة أُغلقت لا تبقى في الذاكرة لأن صورة فيها تنتظر
  const ref = typeof WeakRef === 'function' ? new WeakRef(img) : { deref: () => img };
  let timer = 0;
  const again = () => {
    clearTimeout(timer);
    waiting.delete(again);
    const node = ref.deref();
    if (!node?.isConnected) return;
    before?.();
    node.src = list[n % list.length];
  };
  waiting.add(again);
  listen();
  // بلا شبكة: لا تُحرق المحاولات، تنتظر عودتها
  if (globalThis.navigator?.onLine !== false) timer = setTimeout(again, DELAYS[n]);
  return true;
}

// ───── حارس التطبيق كله: لا أيقونة صورة مكسورة في أي مكان ─────
const DEAD = 'img-dead';
const guarded = new WeakSet();
const lost = new Map(); // رابط جرّبه المحرّك ولم يصل: لا يُسأل عنه مع كل بطاقة
const LOST_MS = 10 * 60_000;
let rescue = null;
/** طريق ثانٍ لرابط رفضه وسم الصورة: محرّك المصادر يجلبه بترويسات مصدره. `(url) => Promise<string|null>` */
export const setImageRescue = (fn) => { rescue = fn; };

/**
 * كل شاشة كانت مسؤولة عن فشل صورها، ومن نسي ترك أيقونة المتصفح المكسورة (المالك، 31 ديسمبر 2026: «ما أبيها تطلع نهائيًا في أي
 * محل»). هنا مرة للتطبيق كله: الفاشلة تختفي في لحظتها وتظهر أرضية مكانها، ومن لا معالج لها تُجلب بمحرّك المصدر ثم تُعاد مع الشبكة.
 * شاشة لها بدائلها تعمل كما كانت: تبديل الرابط يرجعها حين يصل.
 */
export function guardImages(doc = globalThis.document) {
  if (!doc?.addEventListener || guarded.has(doc)) return;
  guarded.add(doc);
  doc.addEventListener('load', (e) => { if (e.target?.tagName === 'IMG') e.target.classList.remove(DEAD); }, true);
  doc.addEventListener('error', (e) => {
    const img = e.target;
    if (img?.tagName !== 'IMG') return;
    img.classList.add(DEAD);
    const url = img.currentSrc || img.src;
    // معالج الشاشة يعمل بعدنا: إن بدّل الرابط أو أزال الصورة أو تولّى إعادتها فالأمر له
    setTimeout(() => void second(img, url), 0);
  }, true);
}
async function second(img, url) {
  const mine = () => img.isConnected && !img.onerror && !tries.has(img) && (img.currentSrc || img.src) === url && img.classList.contains(DEAD);
  if (!mine() || !/^https?:/i.test(url)) return;
  if (rescue && !(Date.now() - (lost.get(url) ?? -Infinity) < LOST_MS)) {
    const local = await rescue(url).catch(() => null);
    if (!mine()) return;
    if (local && local !== url) { img.src = local; return; }
    if (lost.size > 400) lost.clear();
    lost.set(url, Date.now());
  }
  healImage(img, [url]);
}
