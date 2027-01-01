/**
 * نص لاتيني مقصوص يبقى داخل حافته، مرة للتطبيق كله.
 *
 * محرك المتصفح يضع «…» بعد آخر حرف دون أن يعيد محاذاة السطر: نص إنجليزي محاذى يمينًا (كل أسمائنا في صفحة عربية) كانت نقاطه
 * تخرج من حافة الغلاف، فيبرز آخر سطر عن الذي فوقه ويلمس البطاقة المجاورة (المالك، 31 ديسمبر 2026: «تشوف المحاذاة؟»). لا حل
 * له بالتنسيق وحده. هنا يُقص النص نفسه على مقاسه وتصير نقاطه حرفًا منه، فتُحاذى معه. العربي سليم أصلًا ولا يُمس، وكذلك ما لم يفض.
 *
 * القياس بمستطيلات الحروف (قراءة بلا كتابة) لما اقترب من الشاشة وحده، والكتابة بعدها مرة للجميع.
 */
export const CLIPPED = [
  '.an-card-title', '.cn-poster-title', '.work-title', '.dl-title', '.up-title', '.dw-t', '.ul-title', '.uv-t1', '.uv-2l', '.an-hc-title', '.cn-ep-title', '.cn-ep-over',
  '.an-er-title', '.ah-cover-name', '.hs-name', '.hc-name', '.cn-person-name', '.aw-person-name', '.rv-title', '.pf-card-title', '.mt-work-title', '.tg-card-name', '.ss-title',
  '.wl .tx > p', '.wl .tx > b', '.wl .er p', '.wl-now-over', '.wl-now h1', '.wl-now p', '.wl-card .sp > b', '.wl-card .sp p', '.wl-grid4 .ch > b', '.mw-title', '.uv-htitle', '.ah-row-tx > b',
].join(', ');

const LATIN = /^[^\p{Script=Arabic}\p{Script=Hebrew}]*?\p{Script=Latin}/u;
const whole = new WeakMap(); // العنصر ← { node, text, width }
const lastText = (el) => { const walk = el.ownerDocument.createTreeWalker(el, 4); let t = null; while (walk.nextNode()) if (walk.currentNode.nodeValue.trim()) t = walk.currentNode; return t; };

/** نص العنصر كاملًا إن كان مقصوصًا الآن، وإلا null. من يقرأ نصًا من الشاشة يقرؤه من هنا، فلا يصير المقصوص هو الاسم. */
export const uncut = (el) => { const was = whole.get(el); return was && was.node.isConnected && was.node.nodeValue === was.cut ? was.text : null; };
/** كلام عنصر وما بداخله بنصوصه الكاملة: بطاقة أُعيد رسمها تُعرف بأنها هي، مقصوصًا كان اسمها أو كاملًا. */
export function spoken(el) {
  let text = el.textContent;
  if (!text.includes('…')) return text;
  for (const n of [el, ...el.querySelectorAll('[title]')]) { const full = uncut(n); if (full) text = text.replace(whole.get(n).cut, () => full); }
  return text;
}

/** أطول بداية تبقى مع «…» داخل الصندوق. `fits(n)`: هل أول n حرفًا ومعها النقاط داخله؟ */
export function longestFit(length, fits) {
  let lo = 0, hi = length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(mid)) lo = mid; else hi = mid - 1; }
  return lo;
}

let pen = null;
const dots = (cs, doc) => { pen ??= doc.createElement('canvas').getContext?.('2d') ?? { measureText: () => ({ width: 12 }) }; pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return pen.measureText('…').width; };

/** قراءة فقط. ترجع النص المقصوص، أو null إن كان سليمًا كما هو. */
function measure(el) {
  const node = lastText(el);
  if (!node || !LATIN.test(el.textContent)) return null;
  const cs = getComputedStyle(el);
  // نص في وسط مكانه أو من يساره تأتي نقاطه في مكانها
  if (!/^(right|start|-webkit-right)$/.test(cs.textAlign) || (cs.textAlign === 'start' && cs.direction === 'ltr' && cs.unicodeBidi !== 'plaintext')) return null;
  if (cs.webkitLineClamp === 'none' || el.scrollHeight <= el.clientHeight + 2) return null;
  const box = el.getBoundingClientRect(), pad = parseFloat(cs.paddingRight) + parseFloat(cs.paddingLeft), room = box.width - pad, floor = box.top + el.clientHeight + 1, more = dots(cs, el.ownerDocument);
  const range = el.ownerDocument.createRange(), text = node.nodeValue;
  const fits = (n) => {
    if (!n) return true;
    range.setStart(node, 0); range.setEnd(node, n);
    const rects = [...range.getClientRects()], last = rects.at(-1);
    if (!last || last.bottom > floor) return false;
    // عرض السطر الأخير حتى هذا الحرف، ومعه النقاط
    const line = rects.filter((r) => Math.abs(r.top - last.top) < 3);
    return Math.max(...line.map((r) => r.right)) - Math.min(...line.map((r) => r.left)) + more <= room + 0.5;
  };
  const at = longestFit(text.length, fits);
  return { node, text, width: Math.round(box.width), cut: `${text.slice(0, at).replace(/[\s.,:;·-]+$/, '')}…` };
}

/** يقص مجموعة معًا: كل القراءات ثم كل الكتابات. */
export function clipAll(list) {
  const pending = [], restore = [];
  for (const el of list) {
    const was = whole.get(el);
    if (was && was.node.isConnected && was.node.nodeValue === was.cut) {
      if (was.width === Math.round(el.getBoundingClientRect().width)) continue;
      restore.push(was);
    }
    pending.push(el);
  }
  // استرجاع النصوص على دفعة قبل أي قياس جديد، وإلا فرض كل عنوان تخطيطًا منفصلًا.
  for (const was of restore) was.node.nodeValue = was.text;
  const jobs = pending.map(measure);
  let count = 0;
  pending.forEach((el, i) => {
    const job = jobs[i];
    if (job) { whole.set(el, job); job.node.nodeValue = job.cut; el.title = job.text; count++; }
    else {
      const was = whole.get(el);
      if (was && el.title === was.text) el.removeAttribute('title');
      whole.delete(el);
    }
  });
  return count;
}

/** يركّبه على جذر التطبيق: ما يُضاف ويقترب من الشاشة، ومع تغيّر العرض ووصول الخط. */
export function installClip(root) {
  if (!globalThis.MutationObserver || !globalThis.IntersectionObserver) return () => {};
  let queue = new Set(), frame = 0;
  // صف نائم (content-visibility) لا تُقاس حروفه: يُعاد إليه بعد قليل، حين يستيقظ
  const asleep = new Set();
  let nap = 0;
  const flush = () => {
    frame = 0;
    const now = [...queue].filter((n) => n.isConnected);
    queue = new Set();
    const awake = now.filter((n) => n.checkVisibility?.({ contentVisibilityAuto: true }) !== false || (asleep.add(n), false));
    clipAll(awake);
    if (asleep.size) nap ||= setTimeout(() => { nap = 0; for (const n of asleep) if (n.isConnected) near.observe(n); asleep.clear(); }, 500);
  };
  const soon = (el) => { queue.add(el); frame ||= requestAnimationFrame(flush); };
  const near = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) { near.unobserve(e.target); soon(e.target); } }, { rootMargin: '500px 700px', scrollMargin: '0px 700px' });
  const add = (n) => { if (n.nodeType !== 1) return; if (n.matches(CLIPPED)) near.observe(n); for (const x of n.querySelectorAll(CLIPPED)) near.observe(x); };
  // نص كُتب من جديد في مكانه (ترجمة وصلت) يُضاف عقدة نص، فصاحبها هو الذي يُقاس
  const watch = new MutationObserver((all) => { for (const m of all) for (const n of m.addedNodes) if (n.nodeType === 3) { const own = m.target.closest?.(CLIPPED); if (own) near.observe(own); } else add(n); });
  watch.observe(root, { childList: true, subtree: true });
  add(root);
  const again = () => { for (const n of root.querySelectorAll(CLIPPED)) near.observe(n); };
  let width = globalThis.innerWidth;
  const sized = () => { if (globalThis.innerWidth !== width) { width = globalThis.innerWidth; again(); } };
  globalThis.addEventListener?.('resize', sized, { passive: true });
  void root.ownerDocument.fonts?.ready?.then?.(again);
  return () => { watch.disconnect(); near.disconnect(); if (frame) cancelAnimationFrame(frame); clearTimeout(nap); globalThis.removeEventListener?.('resize', sized); };
}
