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
export const DUR = Object.freeze({ tap: 120, small: 200, exit: 240, enter: 360, page: 400, big: 420, expand: 560, join: 780 });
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
  const a = el.animate(frames, { duration, easing, delay, fill });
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
export function reveal(nodes, { stagger = SHIFT.stagger, delay = 0 } = {}) {
  const list = [...(nodes ?? [])].filter((n) => n && typeof n === 'object' && !revealed.has(n) && n.isConnected !== false);
  for (const n of list) revealed.add(n);
  if (!list.length || reduced()) return;
  const lite = tier() === 'lite';
  // من الآن لا من أول إطار: تطبيق يفتح ويقلع معًا يتأخر إطاره، فكانت الحركة تنتظره عند شفافية صفر والمحتوى الجاهز مخفي
  // حتى ثانية. بزمن بدء صريح يأتي الإطار المتأخر وقد مضت الحركة، فيظهر المحتوى كاملًا؛ والإطارات السريعة تراها كما هي
  const now = globalThis.document?.timeline?.currentTime;
  (lite ? list.slice(0, LITE.reveal) : list).forEach((n, i) => {
    const a = run(n, [
      { opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` },
      { opacity: 1, transform: 'none' },
    ], { duration: DUR.enter, easing: EASE.enter, delay: delay + (lite ? 0 : Math.min(i, SHIFT.staggerMax) * stagger), fill: 'backwards' });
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
  let x0 = null, x = 0, t = 0, speed = 0, frame = 0, moved = false;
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
    // الضغطة التي تلي السحب تُبتلع مرة. خيط مشغول يوصلها متأخرة؛ واللمسة التالية تصفّرها بنزولها فلا تُبتلع
    if (moved) setTimeout(() => { if (x0 === null) moved = false; }, 300);
    if (moved) end?.(turn ? (dx > 0) === rtl() ? 1 : -1 : 0, dx);
    rest?.();
  };
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) stage.addEventListener(type, release);
  stage.addEventListener('click', (e) => { if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); } }, true);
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
 * للجديد، ويدخل ما تحت الشريط من جهة الاتجاه. لا شيء يُكتب في الشاشات.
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
    const dir = to >= from ? 1 : -1;
    requestAnimationFrame(() => {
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
      // المحتوى: ما بعد الشريط يدخل من جهة الاتجاه (التالي من اليسار في واجهة عربية)
      const shift = SHIFT.swap * -dir;
      const kids = [...host.children].slice(index + 1).filter((n) => !n.matches?.('[role="tablist"]') && !n.querySelector?.('[role="tablist"]'));
      for (const k of kids.slice(0, tier() === 'lite' ? LITE.swap : 4)) {
        run(k, [{ opacity: 0, transform: `translate3d(${shift}px, 0, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
      }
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
