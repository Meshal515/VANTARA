/**
 * لمسة القارئ: متى تكون «ضغطة» فعلًا، لا جزءًا من تمرير.
 *
 * على قواعد Android نفسها (`GestureDetector`، وعليها قارئ Mihon المفتوح المصدر):
 *   - الإصبع لم يتحرك أكثر من مسافة اللمس (touch slop ≈ 8dp) ورُفع بسرعة.
 *   - الضغطة المفردة لا تُعتمد إلا بعد مهلة الضغطة المزدوجة
 *     (`onSingleTapConfirmed`)، ولا تُعتمد إن بدأ تمريرٌ خلالها.
 *   - إصبع ثانٍ (تكبير) أو إلغاءٌ من المتصفح يُسقط اللمسة.
 * وفوقها ما يخص صفحة ويب تتمرر:
 *   - لمسةٌ توقف تمريرًا مندفعًا ليست ضغطة (كان هذا أكثر ما يُظهر الشريط).
 *   - إن تحرّك المحتوى نفسه بين النزول والرفع فهي تمرير، مهما قلّت حركة الإصبع.
 *
 * منطقٌ صرف بلا DOM: الوقت والتمرير يُمرَّران إليه، فيُختبر بلا متصفح.
 */

export const TAP = Object.freeze({
  SLOP: 10, // بكسل CSS (≈ dp)
  MAX_PRESS: 300, // أطول ضغطة؛ أطول منها ضغطٌ مطوّل لا ضغطة
  HOLD: Object.freeze([['look', 400], ['show', 1000], ['done', 1500]]), // إصبع ثابت: يُبحث عما تحته، ثم يُحدَّد، ثم ضغطة مطوّلة (المالك: ثانية ونصف)
  CONFIRM: 280, // مهلة الضغطة المزدوجة قبل اعتماد المفردة
  FLING_GUARD: 350, // لمسةٌ بعد تمرير بأقل من هذا توقفه ولا تُحسب
  DOUBLE_REACH: 90, // الضغطة الثانية قريبة من الأولى
  SCROLL_EPS: 2, // المحتوى تحرك أكثر من هذا = تمرير
});

/**
 * @param {{ onTap: (p: {x:number,y:number,target:any}) => void,
 *   onDoubleTap?: (p: {x:number,y:number,target:any}) => void,
 *   onHold?: (step: 'look'|'show'|'done'|'drop', p: {x:number,y:number,target:any}|null) => void,
 *   scrollPos: () => number, doubleTap?: () => boolean,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout }} opts
 */
export function createTapRecognizer(opts) {
  const setTimer = opts.setTimer ?? setTimeout;
  const clearTimer = opts.clearTimer ?? clearTimeout;
  const pointers = new Set();
  let press = null;
  let lastScrollAt = -Infinity;
  let pending = null; // ضغطة مفردة تنتظر التأكيد
  let lastUp = null; // لضغطةٍ مزدوجة
  let holding = null; // إصبع ثابت ينتظر أن يصير ضغطة مطوّلة: { timer, begun }

  function dropHold() {
    const was = holding;
    holding = null;
    if (!was) return;
    clearTimer(was.timer);
    if (was.begun) opts.onHold('drop', null);
  }

  function dropPending() {
    if (pending) clearTimer(pending.timer);
    pending = null;
  }

  return {
    /** كل حدث تمرير (المحتوى تحرك). */
    scrolled(t) {
      lastScrollAt = t;
      dropHold();
      // تمريرٌ بدأ بعد الضغطة وقبل اعتمادها: كانت بداية سحب لا ضغطة
      if (pending && t >= pending.t) dropPending();
    },
    down({ id, x, y, t, target }) {
      pointers.add(id);
      if (pointers.size > 1) {
        // إصبعان = تكبير أو سحب، لا ضغطة
        press = null;
        dropPending();
        dropHold();
        return;
      }
      press = { id, x, y, t, target, scroll: opts.scrollPos(), dead: t - lastScrollAt < TAP.FLING_GUARD };
      if (!opts.onHold || press.dead) return;
      const held = press;
      const point = { x, y, target };
      const wait = (n, from) => {
        const [step, at] = TAP.HOLD[n];
        holding = { begun: n > 0, timer: setTimer(() => {
          // المحتوى تحرك تحت الإصبع: تمرير، لا ضغطة على هذا المكان
          if (press !== held || held.dead || Math.abs(opts.scrollPos() - held.scroll) > TAP.SCROLL_EPS) return dropHold();
          if (step === 'done') { holding = null; press = null; dropPending(); } // رفع الإصبع بعدها ليس لمسة
          else wait(n + 1, at);
          opts.onHold(step, point);
        }, at - from) };
      };
      wait(0, 0);
    },
    move({ id, x, y }) {
      if (!press || press.id !== id) return;
      if (Math.abs(x - press.x) > TAP.SLOP || Math.abs(y - press.y) > TAP.SLOP) { press.dead = true; dropHold(); }
    },
    cancel({ id }) {
      pointers.delete(id);
      dropHold();
      if (press?.id === id) press = null;
    },
    up({ id, x, y, t }) {
      pointers.delete(id);
      dropHold();
      const p = press;
      press = null;
      if (!p || p.id !== id || p.dead) return false;
      if (t - p.t > TAP.MAX_PRESS) return false;
      if (Math.abs(x - p.x) > TAP.SLOP || Math.abs(y - p.y) > TAP.SLOP) return false;
      if (Math.abs(opts.scrollPos() - p.scroll) > TAP.SCROLL_EPS) return false;
      const point = { x, y, target: p.target };
      // ضغطة ثانية قريبة وسريعة = مزدوجة
      if (opts.onDoubleTap && opts.doubleTap?.() && lastUp && t - lastUp.t < TAP.CONFIRM && Math.hypot(x - lastUp.x, y - lastUp.y) < TAP.DOUBLE_REACH) {
        dropPending();
        lastUp = null;
        opts.onDoubleTap(point);
        return true;
      }
      lastUp = { x, y, t };
      dropPending();
      pending = {
        t,
        timer: setTimer(() => {
          const ok = pending;
          pending = null;
          if (ok) opts.onTap(point);
        }, TAP.CONFIRM),
      };
      return true;
    },
    reset() {
      pointers.clear();
      press = null;
      dropPending();
      dropHold();
    },
  };
}

/** صمت تمرير أطول من هذا ينهي تمرير المستخدم (الزخم بعد رفع الإصبع يرسل أحداثًا متتابعة قبله). */
const USER_SCROLL_GAP_MS = 300;

/**
 * هل التمرير الجاري من المستخدم؟ القارئ يمرّر بنفسه أيضًا (تثبيت الموضع، متابعة المضيف، صفحات تصل فوق)، وكان ذلك
 * يُعدّ تمريرًا منه: تختفي الأدوات وحدها، وتسقط كل لمسة تحاول إعادتها. لا يعتمد على `scrollend`: ‏WebView أقدم من
 * كروم 114 لا يعرفه، فكان العطل يبقى فيه (رحلة المحاكي كشفته).
 */
export function createScrollIntent(el) {
  let until = 0;
  const mark = () => { until = Date.now() + USER_SCROLL_GAP_MS; };
  const live = () => Date.now() < until;
  for (const type of ['touchmove', 'wheel', 'keydown']) el.addEventListener(type, mark, { passive: true });
  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.target === el) mark(); }); // سحب شريط التمرير
  el.addEventListener('scroll', () => { if (live()) mark(); }, { passive: true });
  el.addEventListener('scrollend', () => { until = 0; });
  return { mark, get user() { return live(); } };
}
