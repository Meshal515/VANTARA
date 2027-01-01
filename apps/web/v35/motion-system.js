/**
 * VANTARA Motion System — المرجع الوحيد للحركة في التطبيق (docs/brand/motion/SYSTEM.ar.md).
 *
 * كل نوع حركة له تنفيذ واحد هنا، والشاشات تستعمله بمفتاح لا بكتابة حركة: شاشة جديدة لا تكتب مدة ولا منحنى.
 *  - المدد والمنحنيات: DUR وEASE (ونفسها متغيّرات CSS في motion-tokens.css).
 *  - مالك واحد لكل عنصر: run() يلغي الحركة السابقة على العنصر نفسه ويكمل من حالته الظاهرة.
 *  - M02/M05 التنقل الفرعي: installTabMotion() — أي ضغطة تبويب (TAB_SELECTOR أو role=tab) تنقل التحديد حتى لو
 *    أُعيد رسم الشريط، وتُدخل ما تحته بحركة واحدة من جهة الاتجاه العربي.
 *  - M07 ظهور المحتوى: reveal() مرة واحدة لكل عنصر (لا يعيد تحريك ما ظهر عند الرجوع أو إعادة الرسم).
 *  - M10 الضغط: press().
 * الحركة على transform وopacity فقط. «تقليل الحركة» (النظام أو إعداد التطبيق) يجعلها فورية.
 */

/** المدد (ms): الخروج أقصر من الدخول دائمًا. */
import { spoken, uncut } from './clip-text.js';
export const DUR = Object.freeze({ tap: 120, small: 200, exit: 240, enter: 360, page: 300, big: 420, expand: 560, join: 780 });
/** المنحنيات: دخول ناعم، خروج حاسم، انتقال متناظر، ونابض للضغط والاختيار فقط. */
export const EASE = Object.freeze({
  enter: 'cubic-bezier(0.16, 1, 0.3, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
  move: 'cubic-bezier(0.4, 0, 0.2, 1)', // منحنى الصفحات نفسه (قرار المالك، 13 نوفمبر: page-motion MOTION)
  spring: 'cubic-bezier(0.3, 1.5, 0.5, 1)',
  linear: 'linear',
});
/** المسافات: إزاحة الدخول وتتابع القوائم. */
export const SHIFT = Object.freeze({ reveal: 8, swap: 14, stagger: 30, staggerMax: 8 });

export const reduced = () =>
  globalThis.document?.documentElement?.dataset?.motion === 'off' ||
  (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

/**
 * قدرة الجهاز: جهاز ضعيف (ذاكرة 2GB فأقل أو 4 أنوية فأقل) يأخذ الحركة نفسها بحمل أخف: لا تتابع في القوائم (تظهر
 * معًا) وعدد أقل من العناصر يتحرك في اللحظة نفسها. الإحساس واحد، والعمل على الخيط الرئيسي أقل.
 */
export const tier = (nav = globalThis.navigator) => {
  const mem = Number(nav?.deviceMemory) || 0;
  const cores = Number(nav?.hardwareConcurrency) || 0;
  return (mem && mem <= 2) || (cores && cores <= 4) ? 'lite' : 'full';
};
const LITE = Object.freeze({ reveal: 4, swap: 2 });

// ───── مالك واحد لكل عنصر ─────
const owners = new WeakMap();

/**
 * حركة على عنصر بمالك واحد: تلغي ما قبلها على العنصر نفسه (لا تراكم ولا تنافس) وتبدأ من الحالة الظاهرة.
 * @returns {Animation|null}
 */
export function run(el, frames, { duration = DUR.enter, easing = EASE.enter, delay = 0, fill = 'both', onDone } = {}) {
  if (!el?.animate) { onDone?.(); return null; }
  const prev = owners.get(el);
  if (prev) { try { prev.cancel(); } catch { /* انتهت */ } }
  if (reduced()) { owners.delete(el); onDone?.(); return null; }
  // بلا تعبئة للخلف يعرض المتصفح الوضع النهائي إطارًا واحدًا حين يتأخر بدء الحركة عن الإطار (قيس في WebView على المحاكي،
  // 31 ديسمبر 2026: زر الشريط قفز إلى نهايته ثم رجع): وميض في أول الحركة. «none» هنا تعني لا تثبيت بعد النهاية فقط
  const a = el.animate(frames, { duration, easing, delay, fill: fill === 'none' ? 'backwards' : fill });
  if (!a) { onDone?.(); return null; }
  owners.set(el, a);
  a.onfinish = () => {
    if (owners.get(el) === a) {
      owners.delete(el);
      // fill:both يُبقي آخر إطار مثبتًا: يُحرَّر فيرجع العنصر لأسلوبه (لا أثر دائم على الطبقات)
      try { a.cancel(); } catch { /* */ }
    }
    onDone?.();
  };
  a.oncancel = () => { if (owners.get(el) === a) owners.delete(el); };
  return a;
}

/**
 * صورة ثابتة مما في الصفحة الآن فوقها: نسخة من `root` بتمريرها وصورها ولوحاتها، لا تتحرك ولا تُلمس. تُبنى مخفية وتظهر حين تُفكّ صورها:
 * صورة منسوخة تتأخر إطارًا أو اثنين ولو كانت في الذاكرة. ترجع وهي على الشاشة.
 */
async function stillOf(root) {
  const doc = root.ownerDocument, view = doc.defaultView, still = doc.createElement('div'), copy = root.cloneNode(true);
  still.className = 'motion-still';
  still.inert = true;
  still.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:hidden;contain:strict;visibility:hidden;background:var(--bg,#000)';
  copy.style.position = 'absolute';
  copy.style.insetInline = '0';
  copy.style.top = `${-view.scrollY}px`;
  for (const img of copy.querySelectorAll('img')) { img.decoding = 'sync'; img.loading = 'eager'; }
  const from = root.querySelectorAll('*'), to = copy.querySelectorAll('*'), moved = [];
  from.forEach((n, k) => {
    if (n.scrollLeft || n.scrollTop) moved.push([to[k], n.scrollLeft, n.scrollTop]);
    if (n.localName === 'canvas' && n.width && n.height) to[k].getContext('2d')?.drawImage(n, 0, 0);
  });
  still.append(copy);
  doc.body.append(still);
  for (const [n, x, y] of moved) { n.scrollLeft = x; n.scrollTop = y; }
  const frame = () => new Promise((r) => view.requestAnimationFrame(r)), onScreen = (n) => { const r = n.getBoundingClientRect(); return r.width > 4 && r.bottom > 0 && r.top < view.innerHeight && r.right > 0 && r.left < view.innerWidth; };
  const drawn = [...copy.querySelectorAll('img')].filter((n) => n.getAttribute('src') && onScreen(n)).map((n) => n.decode?.().catch(() => {}));
  await Promise.race([Promise.all(drawn), new Promise((r) => setTimeout(r, DUR.exit))]);
  still.style.visibility = '';
  await frame(); await frame();
  return still;
}

/**
 * شكل مكان شكل: السابق يبقى ثابتًا أمام العين حتى يُرسم الجديد خلفه كاملًا (`calm`)، ثم يذوب عنه. كان يُطفأ إلى السواد ثم يُضاء مع كل
 * اختيار (بلاغ المالك، 1 يناير 2027: «أختار بنر ثاني يومض ويصير أسود جزءًا من الثانية»). نسخة من الصفحة لا View Transitions: تلك تُسوّد
 * إطار المعاينة نفسه في WebView 113 (محاكي أندرويد، في اليوم نفسه).
 */
export function createSwap() {
  let held = null;
  return async (root, paint, calm) => {
    // اختيار ثانٍ والسابق ما زال معروضًا: يُبنى خلفه نفسه
    if (held) { held.again = true; if (held.up) paint(); return; }
    const me = (held = { again: false, up: false }), still = await stillOf(root);
    me.up = true;
    try { paint(); do { me.again = false; await calm(); } while (me.again); } finally {
      held = null;
      run(still, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.page, easing: EASE.move, onDone: () => still.remove() });
    }
  };
}

/** أوقف حركة العنصر حيث هي (تبديل سريع، أو مغادرة الشاشة). */
export function cancel(el) {
  const a = el && owners.get(el);
  if (a) { try { a.cancel(); } catch { /* */ } owners.delete(el); }
}

/**
 * قشرة تُفك (تبديل حساب): كل حركة داخلها تُلغى، من هذا النظام أو من غيره. حركة لم تكتمل وعليها مستمع يُبقيها المتصفح حية،
 * فتمسك عنصرها والقشرة كلها: شريط بانر موقوف، أو ظهور بطاقات في قسم نائم. وكذلك صورة ما زالت تُحمَّل: تمسك صفحتها حتى
 * تنتهي وتنزّل لمن لن يراها. تُنادى والجذر ما زال في الصفحة.
 */
export function releaseMotion(root) {
  for (const a of root?.getAnimations?.({ subtree: true }) ?? []) {
    a.onfinish = null;
    a.oncancel = null;
    try { a.cancel(); } catch { /* انتهت */ }
  }
  for (const img of root?.querySelectorAll?.('img') ?? []) {
    if (img.complete) continue;
    img.onload = null;
    img.onerror = null;
    img.removeAttribute('srcset');
    img.removeAttribute('src');
  }
}

/** ينادي [fn] مرة حين تنتهي الحركة أو تُلغى. بديل `finished`: WebView 113 وأقدم لا يحرر بعده حركة أُلغيت، ومعها شجرتها كلها. */
export function whenDone(animation, fn) {
  if (!animation) return void fn();
  const done = () => { animation.onfinish = null; animation.oncancel = null; fn(); };
  animation.onfinish = done;
  animation.oncancel = done;
}

// ───── M07 ظهور المحتوى: مرة لكل عنصر ─────
const revealed = new WeakSet();
const reveals = new WeakSet(); // حركات ظهور جارية: محتوى يدخل موصولًا (hold) يُلغي ظهوره الخاص، فلا يدخل مرتين
/** يدخل مع صفحته: عُدّ ظاهرًا، فلا يظهر وحده بعدها. */
export const revealedWithPage = (nodes) => { for (const n of nodes ?? []) if (n && typeof n === 'object') revealed.add(n); };
export function reveal(nodes, { stagger = SHIFT.stagger, delay = 0 } = {}) {
  const list = [...(nodes ?? [])].filter((n) => n && typeof n === 'object' && !revealed.has(n) && n.isConnected !== false);
  for (const n of list) revealed.add(n);
  if (!list.length || reduced()) return;
  // صفحته أو قسمه يدخل الآن: يدخل معه، لا بعده بظهور ثانٍ
  if (list[0].closest?.('.page-in, .layering > .home-view')) return;
  const lite = tier() === 'lite';
  // من الآن لا من أول إطار: تطبيق يفتح ويقلع معًا يتأخر إطاره، فكانت الحركة تنتظره عند شفافية صفر والمحتوى الجاهز مخفي
  // حتى ثانية. بزمن بدء صريح يأتي الإطار المتأخر وقد مضت الحركة، فيظهر المحتوى كاملًا؛ والإطارات السريعة تراها كما هي
  const now = globalThis.document?.timeline?.currentTime;
  (lite ? list.slice(0, LITE.reveal) : list).forEach((n, i) => {
    const a = run(n, [
      { opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` },
      { opacity: 1, transform: 'none' },
    ], { duration: DUR.enter, easing: EASE.enter, delay: delay + (lite ? 0 : Math.min(i, SHIFT.staggerMax) * stagger), fill: 'backwards' });
    if (a) reveals.add(a);
    if (a && typeof now === 'number') a.startTime = now;
  });
}

// ───── M10 الضغط ─────
export function press(el) {
  run(el, [{ transform: 'scale(0.92)' }, { transform: 'none' }], { duration: DUR.enter, easing: EASE.spring });
}

/** شريط يمتلئ خلال مدة (تقدّم البانر): scaleX على الـcompositor. يرجع أداة إيقاف واستئناف. */
export function fill(bar, ms, onDone) {
  if (!bar?.animate) {
    const t = setTimeout(() => onDone?.(), ms);
    return { kill: () => clearTimeout(t), pause() {}, resume() {} };
  }
  const prev = owners.get(bar);
  if (prev) { try { prev.cancel(); } catch { /* */ } }
  const a = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: ms, easing: EASE.linear, fill: 'forwards' });
  owners.set(bar, a);
  a.onfinish = () => onDone?.();
  return { kill: () => { a.onfinish = null; a.cancel(); }, pause: () => a.pause(), resume: () => a.play() };
}

// ───── M12 الوصل: محتوى يتغيّر في مكانه ─────
/**
 * القديم والجديد معًا بتقدّم واحد (المالك، 30 ديسمبر 2026: «ما في شيء يعيد الرسم، شيء يكون في غير موضعه»): ما خرج يخفت من
 * موضعه، وما دخل يظهر معه، والمشترك بينهما (البطاقة نفسها، العنوان نفسه) يمشي من مكانه القديم ولا يخفت، وما أزاحه القادم
 * ينزلق إلى مكانه. كان القديم يُحذف في إطار والجديد يبدأ من الصفر، فتخلو الشاشة لحظة ويقفز ما تحتها.
 *
 *   const release = hold(host); …غيّر المحتوى…; release();   أو   weave(host, () => host.replaceChildren(…))
 *
 * القياس مرتان (قبل وبعد) لما على الشاشة وحولها وحده، والحركة opacity وtranslate. العقد الخارجة نفسها هي التي تخفت (لا نسخ
 * منها)، فصورها مفكوكة. `roots`: عنصر، أو دالة ترجع جذور المحتوى. و`dir`: تبويب، فالمحتوى كله يتبدّل من جهة الاختيار.
 */
const GHOSTS = 'motion-ghosts';
let joining = 0;
let claimed = null; // تبويب ضُغط ومعالجه لم ينتهِ: وصل محتواه له وحده، فلا يُوصل مرتين
const LIMIT = Object.freeze({ seen: 320, ghosts: 24, moved: 40, unit: 60 });
/** ما على الشاشة وحولها، من الأعلى إلى الأدنى: العنصر ← مستطيله وأبوه. */
function sight(roots) {
  const out = new Map(), h = globalThis.innerHeight || 0;
  const visit = (n, parent) => {
    if (out.size >= LIMIT.seen || n.nodeType !== 1 || n.inert || n.classList?.contains(GHOSTS)) return; // inert: قسم نائم أو شبح
    const r = n.getBoundingClientRect?.();
    if (!r || r.bottom < -0.6 * h || r.top > 1.6 * h) return;
    // بلا مقاس: مخفي، أو غلاف display: contents لا صندوق له وما بداخله ظاهر
    if (!(r.width || r.height) && globalThis.getComputedStyle?.(n).display !== 'contents') return;
    out.set(n, { r, parent });
    for (const c of n.children) visit(c, n);
  };
  for (const n of roots) visit(n, null);
  return out;
}
/** كلام العنصر نفسه لا ما بداخله: يُكتب في مكانه (رقم، حالة، قصة وصلت) بلا عقدة تدخل أو تخرج. */
const wordsOf = (n) => { let s = uncut(n); if (s !== null) return s.trim(); s = ''; for (const c of n.childNodes) if (c.nodeType === 3) s += c.data; return s.trim(); };
// ارتفاع الشاشة يُقرأ مرة لكل وصل: قراءته بعد كتابة تحسب الصفحة كلها من جديد، وكان يُقرأ لكل عنصر ظاهر (ثلث كلفة وصول الفصول)
let tall = 0;
const visible = (r) => r.bottom > 0 && r.top < tall;
/** شفافية العنصر من أسلوبه: بند قائمة مغلقة أو صورة لم تصل مخفيان، والوصل لا يُظهر ما أخفاه أسلوبه. */
const ownOpacity = (n) => { const v = parseFloat(globalThis.getComputedStyle?.(n)?.opacity); return Number.isFinite(v) ? v : 1; };
const artOf = (n) => [...(n.matches('img') ? [n] : n.querySelectorAll('img'))];
/** بصمة ما يراه المستخدم: كلامه وصوره وأيقوناته. فارغة لحاوية كبيرة: يُبحث عن المشترك داخلها. */
function signature(n) {
  if (n.querySelectorAll('*').length > LIMIT.unit) return '';
  const text = spoken(n).trim().replace(/\s+/g, ' '), art = artOf(n).map((i) => i.currentSrc || i.getAttribute('src')).join(), icons = [...(n.matches('svg') ? [n] : n.querySelectorAll('svg'))].map((i) => i.innerHTML).join();
  return (text || art || icons) && text.length < 240 ? `${n.localName}|${text}|${art}|${icons}` : '';
}
export function hold(roots, { dir = 0 } = {}) {
  const list = typeof roots === 'function' ? roots : () => [...roots.children].filter((n) => !n.classList.contains(GHOSTS));
  const first = list();
  if (reduced() || !first[0]?.getBoundingClientRect || first[0].closest?.('.page-in, .page-out, .layering > .home-view')) return () => {};
  tall = globalThis.innerHeight || 0;
  const host = first[0].parentElement, before = sight(first), had = new WeakSet(), faded = new Map(), words = new Map(), buttons = new Map();
  for (const n of before.keys()) { words.set(n, wordsOf(n)); if (n.localName === 'button') buttons.set(n, [n.disabled, n.disabled ? Number(getComputedStyle(n).opacity) : 1]); }
  for (const n of first) { had.add(n); for (const c of n.querySelectorAll('*')) had.add(c); }
  // عند وصل بطاقة نحتاج حركاتها وحدها. استعلام المستند يحدّث أسلوب الأقسام الأخرى أيضًا.
  const scope = typeof roots === 'function' ? null : roots;
  const anims = scope?.getAnimations?.({ subtree: true }) ?? globalThis.document?.getAnimations?.() ?? [];
  for (const a of anims) { const n = a.effect?.target; if (before.has(n) && !a.effect.pseudoElement) faded.set(n, Number(getComputedStyle(n).opacity)); }

  return function release() {
    if (!host.isConnected) return;
    tall = globalThis.innerHeight || 0;
    const roots2 = list(), after = sight(roots2);
    const time = { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' }, shift = dir ? `translate3d(${SHIFT.swap * -dir}px, 0, 0)` : 'none';
    const fresh = [...after.keys()].filter((n) => !had.has(n)), gone = [...before.keys()].filter((n) => !n.isConnected);
    for (const n of fresh) if (reveals.has(owners.get(n))) cancel(n);

    // المشترك: عنصر جديد يشبه خارجًا في كلامه وصوره ومقاسه هو نفسه عند العين
    const pool = new Map(), same = new Map(), split = new Set(), taken = new Set();
    const under = (map, n, set) => { for (let p = n; p; p = map.get(p)?.parent) if (set.has(p)) return true; return false; };
    if (fresh.length) for (const n of gone) { const key = signature(n); if (key) pool.set(key, [...(pool.get(key) ?? []), n]); }
    if (pool.size) for (const n of fresh) {
      if (under(after, n, same)) continue;
      const a = after.get(n).r, was = pool.get(signature(n))?.find((o) => { const b = before.get(o).r; return !under(before, o, taken) && Math.abs(a.width - b.width) < 3 && Math.abs(a.height - b.height) < 3; });
      if (!was) continue;
      same.set(n, was); taken.add(was);
      for (let p = after.get(n).parent; p; p = after.get(p)?.parent) split.add(p);
      for (let p = before.get(was).parent; p; p = before.get(p)?.parent) split.add(p);
      // صورته كانت ظاهرة: لا تغيب حتى تُحمَّل من جديد (تبقى القديمة المفكوكة)، ولا تعيد ظهورها الأول وهي جاهزة
      const old = artOf(was);
      artOf(n).forEach((img, i) => {
        if (!old[i]?.naturalWidth) return;
        if (!img.complete || !img.naturalWidth) return void img.replaceWith(old[i]);
        img.className = old[i].className;
        for (const a of img.getAnimations?.() ?? []) a.finish();
      });
    }
    // كلام تبدّل في عنصر باقٍ: القديم نسخة تخفت من موضعه، والعنصر يظهر بالجديد. ما فيه عناصر غير الكلام لا يخفت بها
    const told = new Set([...after.keys()].filter((n) => words.has(n) && !n.childElementCount && visible(after.get(n).r) && wordsOf(n) !== words.get(n)));
    for (const n of told) {
      if (!words.get(n)) continue;
      const old = n.cloneNode(false);
      old.textContent = words.get(n);
      before.set(old, before.get(n));
      gone.push(old);
    }
    /** أعلى العناصر التي ينطبق عليها الشرط ولا مشترك تحتها. */
    const tops = (map, nodes, skip) => { const out = new Set(); for (const n of nodes) if (!split.has(n) && !skip.has(n) && !under(map, n, out) && !under(map, n, skip) && visible(map.get(n).r)) out.add(n); return [...out]; };

    // ما خرج: يبقى في موضعه ويخفت، داخل نسخ فارغة من آبائه فيبقى أسلوبه
    const ghosts = tops(before, gone, taken).slice(0, LIMIT.ghosts);
    if (ghosts.length) {
      const box = Object.assign(document.createElement('div'), { className: GHOSTS, inert: true });
      box.setAttribute('aria-hidden', 'true');
      const styles = ghosts.map((n) => n.getAttribute('style'));
      for (const n of ghosts) {
        const { r, parent } = before.get(n);
        n.style.cssText += `;position:absolute;inset:0 auto auto 0;margin:0;box-sizing:border-box;width:${r.width}px;height:${r.height}px;transition:none`;
        let node = n;
        for (let p = parent; p && p !== host; p = p.parentElement) { const c = p.cloneNode(false); c.className += ' motion-ghost-frame'; c.removeAttribute('style'); c.append(node); node = c; }
        box.append(node);
      }
      host.append(box);
      const at = ghosts.map((n) => n.getBoundingClientRect()), own = ghosts.map(ownOpacity);
      ghosts.forEach((n, i) => {
        const { r } = before.get(n);
        n.style.translate = `${r.left - at[i].left}px ${r.top - at[i].top}px`;
        const a = n.animate([{ opacity: faded.get(n) ?? own[i], transform: 'none' }, { opacity: 0, transform: dir ? `translate3d(${SHIFT.swap * dir}px, 0, 0)` : 'none' }], { ...time, fill: 'both' });
        // العقدة ترجع كما كانت: شاشة قد تحتفظ بها وتعيدها
        whenDone(a, () => { a.cancel(); if (styles[i] === null) n.removeAttribute('style'); else n.setAttribute('style', styles[i]); if (!i) box.remove(); });
      });
    }
    // ما دخل: معه بالتقدّم نفسه. والتبويب يُدخل المحتوى كله من جهته
    // صورة حلّت محل صورة: الجديدة كاملة تحت القديمة وهي تذوب، فلا تُرى الخلفية من بينهما
    const covers = (n) => n.matches('img') && ghosts.some((g) => { const a = after.get(n).r, b = before.get(g).r; return g.matches('img') && Math.abs(a.top - b.top) < 2 && Math.abs(a.left - b.left) < 2 && Math.abs(a.width - b.width) < 2; });
    // مخفي بأسلوبه (بند قائمة مغلقة): حركة ظهوره كانت تغلب إخفاءه، فيطفو «الترجمة التلقائية» فوق عدد الفصول
    const plays = []; // تُقرأ كل الأماكن والأساليب ثم تبدأ كل الحركات معًا: حركة بين قراءتين تعيد حساب الأسلوب كله لكل عنصر
    const enter = (n) => { const to = ownOpacity(n); if (!covers(n) && to >= 0.05) plays.push([n, [{ opacity: 0, transform: shift }, { opacity: to, transform: 'none' }]]); };
    const swapped = dir ? roots2.filter((n) => !split.has(n) && !same.has(n) && !(had.has(n) && [...n.children].some((c) => had.has(c)))).slice(0, tier() === 'lite' ? LITE.swap : 4) : [];
    swapped.forEach(enter);
    const inside = new Set(swapped);
    // عنصر باقٍ لم يكن له مكان (فارغ أو مخفي) وصار يُرى: دخل مثل الجديد، لا يقفز كاملًا في إطار
    const born = [...after.keys()].filter((n) => had.has(n) && !before.has(n));
    for (const n of tops(after, [...fresh, ...born], new Set(same.keys()))) if (!under(after, n, inside)) enter(n);
    // ما بقي وأُزيح: ينزلق من مكانه، كلٌّ بما زاد على إزاحة أبيه. وحاوية شريط ثابت لا تأخذ إزاحة: تصير مرجعه بدل الشاشة
    const moved = new Map();
    let count = 0;
    for (const [n, { r, parent }] of after) {
      if (under(after, n, inside)) continue;
      const up = moved.get(parent) ?? [0, 0], old = same.get(n) ?? n, was = before.get(old)?.r, turned = buttons.has(n) && buttons.get(n)[0] !== n.disabled, seen = told.has(n) ? 0 : faded.get(old) ?? (turned ? buttons.get(n)[1] : 1);
      moved.set(n, up);
      if (!was || (!visible(r) && !visible(was))) continue;
      const d = [was.right - r.right, was.top - r.top], own = [d[0] - up[0], d[1] - up[1]];
      const slides = (Math.abs(own[0]) >= 1 || Math.abs(own[1]) >= 1) && count < LIMIT.moved && !n.matches('[data-motion-fixed]') && !n.querySelector('[data-motion-fixed]') && getComputedStyle(n).display !== 'inline';
      // أُعيد رسمه أو أُزيح وهو ما زال يظهر: يكمل ظهوره من حيث وصل
      const resume = turned || (seen < 0.98 && (slides || old !== n || told.has(n))); // turned: زر تعطّل أو صار جاهزًا، يصير خافتًا أو كاملًا لا يقفز إليه
      if (!slides && !resume) continue;
      if (slides) { count += 1; moved.set(n, d); }
      plays.push([n, [{ ...(slides && { translate: `${own[0]}px ${own[1]}px` }), ...(resume && { opacity: seen }) }, slides ? { translate: '0px 0px' } : {}]]);
    }
    for (const [n, frames] of plays) run(n, frames, time);
  };
}
/** غيّر محتوى `host` موصولًا بما كان فيه. */
export function weave(host, change, options) {
  const release = claimed && (claimed.contains(host) || host.contains(claimed)) ? null : hold(host, options);
  joining += 1;
  try { change(); } finally { joining -= 1; }
  release?.();
}
/**
 * ما يُحذف من شريط أو قائمة: يخفت في مكانه، ثم `change` (يحذفه من بياناته ويرسم) فينزلق ما بعده إلى مكانه. طريق واحد لكل الأقسام:
 * كان الأنمي يبني رئيسيته كلها من جديد فتنزل الصفحة، والمانجا تنتظر زر «أعمال جديدة» (المالك، 1 يناير 2027).
 */
export function leave(nodes, change) {
  const seen = [...nodes].filter((n) => n.isConnected && n.getBoundingClientRect?.().width);
  if (!seen.length || reduced()) return void change();
  let waiting = true;
  const go = () => { if (waiting) { waiting = false; change(); } };
  for (const n of seen) { n.inert = true; n.style.opacity = '0'; run(n, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.94)' }], { duration: DUR.small, easing: EASE.move, onDone: go }); }
  // شاشة أُخفيت في منتصفها تُوقف حركتها: الحذف يتم على كل حال
  setTimeout(go, DUR.small + 120);
}
/** صف تغيّر ما فيه: يبقى في مكانه وبموضع سحبه، وبطاقاته الباقية عقدها نفسها، ولا يُلمس شيء حوله. يعيد الصف الظاهر، أو null إن فرغ. */
export function swapRow(row, next) {
  if (!next) { weave(row.parentElement, () => row.remove()); return null; }
  const at = [...row.querySelectorAll('[data-shelf]')].map((s) => s.scrollLeft);
  weave(row, () => redraw(row, () => { row.className = next.className; row.replaceChildren(...next.childNodes); }));
  row.querySelectorAll('[data-shelf]').forEach((s, i) => { if (at[i]) s.scrollLeft = at[i]; });
  return row;
}
/** هل يُكتب المحتوى الآن داخل وصل؟ الوصل يُظهر الجديد بنفسه، فظهور ثانٍ من صاحبه حركتان على العنصر نفسه. */
export const woven = () => joining > 0;
const said = new WeakMap();
/**
 * ارسم `host` إن تغيّر ما يقوله (`says`) وحده، موصولًا بما كان. بلا تغيّر لا تُمس عقدة ولا تُطلب صورة: الرجوع إلى شاشة كما
 * تركتها يجدها كما هي. يعيد هل رُسم.
 */
export function repaint(host, says, change, options) {
  const now = JSON.stringify(says);
  if (said.get(host) === now && host.childElementCount) return false;
  said.set(host, now);
  weave(host, change, options);
  return true;
}
/** ما يُبقى أو يُبدّل كله ولا يُنزل إلى داخله: صف أو زر أو خانة، ومعالجها يخصها كلها. */
const WHOLE = 'button, a, label, input, select, textarea, svg, img, [role="button"], [role="switch"]';
/**
 * أعد رسم قائمة (`host` ← كتل ← صفوف) وأبقِ كل عقدة رُسمت كما كانت: الرجوع إلى شاشة لا يبني إلا ما تغيّر فيها، فلا
 * يضيع تركيز ولا تُطلب صورة. لمن لا يحمل صفه بيانات قديمة: معالجات العقدة الباقية هي معالجاتها الأولى.
 */
export function redraw(host, draw) {
  // حال الخانة والمفتاح لا يُكتب في HTML: مفتاح تغيّر من جهاز آخر لا يبقى على حاله القديم
  const full = (n) => { let html = n.outerHTML; for (const x of [n, ...n.querySelectorAll('[title]')]) { const text = uncut(x); if (text) html = html.replace(` title="${text}"`, '').replace(x.textContent, () => text); } return html; };
  const look = (n) => full(n) + [...(n.matches('input, select, textarea') ? [n] : n.querySelectorAll('input, select, textarea'))].map((i) => `|${Boolean(i.checked)}|${i.value ?? ''}|${Boolean(i.disabled)}`).join('');
  // المستويان الأولان يُقرآن قبل الرسم (قد يأخذ الرسم عقدة قديمة إلى مكان جديد)، وما تحتهما لا يُقرأ إلا حين يُنزل إليه: فصول عمل طويل
  // تُقارن صفًا صفًا ولا يُقرأ داخلها. وعقدة أُخذت من مكانها تختلف عما كانت فلا تُطابَق
  const note = (n, deep = 0) => { let told = deep < 2 ? look(n) : null, kids = null; const at = { n, get look() { return (told ??= look(n)); }, get kids() { return (kids ??= n.matches(WHOLE) ? [] : [...n.children].map((c) => note(c, deep + 1))); } }; if (deep < 1) void at.kids; return at; };
  const before = [...host.children].map((n) => note(n));
  draw();
  // الوعاء الذي تغيّر شيء فيه يُنزل إليه حتى الصف: كان النزول مستويين والصفوف في الرابع، فتبدّل صورة الحساب يعيد بناء كل صفوف الإعدادات
  const keep = (box, olds) => {
    const free = [...olds], take = (test) => { const k = free.findIndex(test); return k < 0 ? null : free.splice(k, 1)[0]; }, changed = [];
    for (const n of [...box.children]) { const mine = look(n), same = take((o) => o.look === mine); if (!same) changed.push(n); else if (same.n !== n) n.replaceWith(same.n); }
    for (const n of changed) { const like = n.matches(WHOLE) ? null : take((o) => o.n.tagName === n.tagName && o.n.className === n.className); if (like?.kids.length) keep(n, like.kids); }
  };
  keep(host, before);
}
/** صورة في ذاكرة المتصفح جاهزة لحظة بنائها: بلا ظهور أول، فلا تخفت كلما بُنيت بطاقتها من جديد. تُنادى بعد `src`. */
export const settled = (img) => { if (img.complete && img.naturalWidth) img.classList.add('loaded'); return img; };
/** بدّل صورة ظاهرة بأخرى مفكوكة في مكانها: القديمة تذوب فوقها. */
export const swapImage = (old, next) => { if (old.parentElement) weave(old.parentElement, () => old.replaceWith(next)); };

// ───── M08 السحب: بنر يمشي مع الإصبع ثم يقلب أو يرجع ─────
/** السحبة تقلب إن طالت، أو قصرت وكانت نفضة سريعة (px/ms). */
export const SWIPE = Object.freeze({ distance: 40, flick: 0.35, slop: 8 });
/**
 * سحب أفقي على بنر. move(dx) مرة في الإطار على الأكثر، وend(step) بخطوة القراءة العربية: سحب يمينًا = التالي (+1)،
 * يسارًا = السابق (-1)، وإلا 0 (رجوع، أو أخذ التمرير الرأسي الإصبع). الضغطة بلا سحب تبقى ضغطة، والسحبة لا تفتح ما تحتها.
 * start عند النزول وrest عند كل رفع (ضغطةً كان أو سحبًا): لإيقاف التقليب التلقائي ما دام الإصبع على البنر.
 * وend(step, dx): المسافة لمن يقلب أكثر من واحد في السحبة.
 */
export function drag(stage, { start, move, end, rest, rtl = () => true } = {}) {
  let x0 = null, x = 0, t = 0, speed = 0, frame = 0, moved = false, lifted = 0;
  // سحب الصورة الافتراضي بالفأرة يقطع السحبة: البنر هو الذي يُسحب
  stage.addEventListener('dragstart', (e) => e.preventDefault());
  stage.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    x0 = x = e.clientX; t = e.timeStamp; speed = 0; moved = false;
    start?.();
  }, { passive: true });
  stage.addEventListener('pointermove', (e) => {
    if (x0 === null) return;
    speed = (e.clientX - x) / Math.max(1, e.timeStamp - t);
    x = e.clientX; t = e.timeStamp;
    if (!moved && Math.abs(x - x0) < SWIPE.slop) return;
    moved = true;
    if (reduced() || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; if (x0 !== null) move?.(x - x0); });
  }, { passive: true });
  const release = (e) => {
    if (x0 === null) return;
    const dx = (e.type === 'pointerup' ? e.clientX : x) - x0;
    // توقّف الإصبع قبل الرفع: ليست نفضة
    const fast = e.timeStamp - t < 80 && Math.abs(speed) > SWIPE.flick && Math.abs(dx) > SWIPE.slop;
    // جهاز متعثّر يسلّم النزول والرفع بلا حركة بينهما: المسافة وحدها تكفي ليكون سحبًا، وإلا عُدّ ضغطة تفتح ما تحته
    if (e.type !== 'pointercancel' && Math.abs(dx) >= SWIPE.slop) moved = true;
    x0 = null;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    const turn = e.type !== 'pointercancel' && (Math.abs(dx) > SWIPE.distance || fast);
    lifted = e.timeStamp;
    if (moved) end?.(turn ? (dx > 0) === rtl() ? 1 : -1 : 0, dx);
    rest?.();
  };
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) stage.addEventListener(type, release);
  // الضغطة التي تلي السحب تُبتلع مرة، بوقت اللمسة نفسها لا بوقت معالجتها: كان مؤقتًا بـ300ms، فخيط مشغول أكثر منها يوصلها بعده،
  // فتقلب السحبة الغلاف وتفتح العمل معًا (المحاكي، 31 ديسمبر 2026). واللمسة التالية تصفّرها بنزولها، ولوحة المفاتيح بوقتها
  stage.addEventListener('click', (e) => {
    const same = moved && e.timeStamp - lifted < 300;
    moved = false;
    if (same) { e.stopPropagation(); e.preventDefault(); }
  }, true);
}

// ───── M02/M05 التنقل الفرعي: مفتاح واحد لكل أنواع التبويب ─────
/** كل أنواع التبويب في التطبيق. نوع جديد يُضاف هنا مرة (أو يحمل role="tab") فيأخذ الحركة كاملة. */
export const TAB_SELECTOR = [
  '[role="tab"]', '.library-tab', '.ac-tab', '.look-section', '.ins-tabs button', '.mw-tabs button', '.ss-tab', '.ud-seg button',
  '.us-seg button', '.uv-tabs button', '.cn-kind', '.an-day', '.ah-day',
  '.aw-episode-controls .an-season', '.aw-episode-controls .aw-range', '.social-tab', '.sx-tab',
].join(', ');
/** أشرطة لها حركتها الخاصة: التنقل الرئيسي (M01/M06)، أو شاشة تحرّك محتواها في مكانها (data-tab-motion="self"). */
// قسم الإضافات (#utility) بحركاته هو كما صممها المالك: لا يلمسه المفتاح المشترك
const OWN_MOTION = '.dock, .bottom-nav, .rail, .drawer, #utility, .y-root, [data-tab-motion="self"]';
const ACTIVE = '.active, .on, .is-on, [aria-selected="true"], [aria-pressed="true"]';

const tabsIn = (bar) => (bar ? [...bar.children].filter((c) => c.matches?.(TAB_SELECTOR)) : []);
/** صاحب المحتوى المتبدّل: أقرب حاوية صفحة أو قسم فوق الشريط، وإلا أبوه المباشر. */
const hostOf = (bar) => bar.closest?.('[data-motion-host], .page-body, .settings-wide-content, .look-picker') ?? bar.parentElement;
/** ابن الصاحب الذي يحوي الشريط: ما بعده هو المحتوى المتبدّل، وما قبله (العنوان) ثابت. */
const anchorIn = (host, bar) => [...host.children].find((c) => c === bar || c.contains(bar)) ?? null;

/**
 * يركّب مفتاح التبويب على جذر التطبيق: ضغطة تبويب ← بعد إعادة الرسم (إطار واحد) ينتقل التحديد من القديم
 * للجديد، ويتبدّل ما تحت الشريط من جهة الاتجاه موصولًا بما كان. لا شيء يُكتب في الشاشات.
 */
const installed = new WeakSet();
export function installTabMotion(root, { isReduced = reduced } = {}) {
  if (!root?.addEventListener || installed.has(root)) return;
  installed.add(root);
  root.addEventListener('click', (e) => {
    const tab = e.target?.closest?.(TAB_SELECTOR);
    if (!tab || tab.closest(OWN_MOTION) || isReduced()) return;
    const bar = tab.closest('[role="tablist"]') ?? tab.parentElement;
    const host = bar && hostOf(bar);
    if (!host) return;
    const tabs = tabsIn(bar);
    const from = tabs.findIndex((t) => t.matches(ACTIVE));
    const to = tabs.indexOf(tab);
    if (from === to && from >= 0) return;
    const index = [...host.children].indexOf(anchorIn(host, bar));
    const count = tabs.length;
    // ما بعد الشريط يتبدّل من جهة الاتجاه (التالي من اليسار في واجهة عربية)، والقديم معه (M12). ما فيه شريط آخر لا يُمس
    const content = () => [...host.children].slice(index + 1).filter((n) => !n.classList.contains(GHOSTS) && !n.matches?.('[role="tablist"]') && !n.querySelector?.('[role="tablist"]'));
    const release = hold(content, { dir: to >= from ? 1 : -1 });
    claimed = host;
    requestAnimationFrame(() => {
      claimed = null;
      if (!host.isConnected) return;
      // المعالج قد يعيد بناء الشريط: بديله في الموضع نفسه من الصاحب وبعدد التبويبات نفسه
      const anchor = host.children[index] ?? null;
      const nowBar = bar.isConnected ? bar
        : [...(anchor ? [anchor] : []), ...(anchor?.querySelectorAll?.('*') ?? [])].find((n) => tabsIn(n).length === count) ?? null;
      if (!bar.isConnected && nowBar) {
        // لا انتقال CSS لشريط جديد: المختار يكبر من حجم غيره بنابض، والسابق يهدأ إلى حجمه
        const now = tabsIn(nowBar);
        if (now[to] && !now[to].matches(SIZE_SWAP)) run(now[to], [{ scale: '0.88', opacity: 0.7 }, { scale: '1', opacity: 1 }], { duration: DUR.enter, easing: EASE.spring });
        if (from >= 0 && now[from] && !now[from].matches(SIZE_SWAP)) run(now[from], [{ scale: '1.06' }, { scale: '1' }], { duration: DUR.small, easing: EASE.enter });
      }
      release();
    });
  }, true);
}

// ───── M05 اختيار يغيّر الحجم: FLIP واحد لكل مجموعات الاختيار ─────
/**
 * مجموعات يكبر فيها المختار (خط أكبر وأيقونة أكبر): الحجم والموضع يتغيّران مرة واحدة فورًا، والعين ترى كل جزء
 * (الأيقونة، النص) ينتقل بـtransform من موضعه وحجمه القديمين إلى الجديدين، والجيران ينزلقون لأماكنهم. كانت هذه
 * الانتقالات على font-size وwidth وheight: إعادة تخطيط كل إطار.
 */
export const SIZE_SWAP = '.drawer .drawer-section, .library-tab';
const PARTS = ':scope > svg, :scope > b, :scope > .icon';
// عنصر فيه نص مباشر (لسان «مكتبتي»: الاسم نص والعدد <b>) يُكبَّر كله؛ وإلا فأجزاؤه (الأيقونة والاسم) كلٌّ وحده
const ownText = (item) => [...item.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
const partsOf = (item) => { if (ownText(item)) return [item]; const p = [...item.querySelectorAll(PARTS)]; return p.length ? p : [item]; };
const boxOf = (n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };
const sizeHosts = new WeakSet();
export function installSizeSwap(root, { isReduced = reduced } = {}) {
  if (!root?.addEventListener || sizeHosts.has(root)) return;
  sizeHosts.add(root);
  root.addEventListener('click', (e) => {
    const item = e.target?.closest?.(SIZE_SWAP);
    if (!item || isReduced()) return;
    const group = item.parentElement;
    const host = group?.closest('[data-motion-host], .page-body, .drawer, .page') ?? group;
    const items = [...group.children].filter((c) => c.matches(SIZE_SWAP));
    const index = items.indexOf(item);
    const before = items.map((it) => partsOf(it).map(boxOf));
    requestAnimationFrame(() => {
      // المجموعة نفسها أو بديلها المعاد رسمه داخل الصاحب بالعدد نفسه
      const now = group.isConnected ? [...group.children].filter((c) => c.matches(SIZE_SWAP))
        : [...(host?.querySelectorAll(SIZE_SWAP) ?? [])].filter((c, _, all) => all.length === items.length);
      if (now.length !== items.length) return;
      now.forEach((it, i) => {
        const parts = partsOf(it);
        parts.forEach((part, j) => {
          const a = before[i]?.[j]; if (!a) return;
          const b = boxOf(part); if (!b.w || !b.h) return;
          const s = a.h / b.h;
          const dx = a.x - b.x, dy = a.y - b.y;
          if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(s - 1) < 0.01) return;
          run(part, [{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }],
            { duration: DUR.enter, easing: i === index ? EASE.spring : EASE.enter });
        });
      });
    });
  }, true);
}
