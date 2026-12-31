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
