import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { MOTION, WORK_READY_MS, afterMotion, bindTabMotion, dockIn, dockOut, dropLead, finishPageMotion, handoffSurface, layerIn, layerOut, motionUnits, pageIn, pageMotionState, pageOut, paintable, pressPage, readyGate, settleIn, stageIn, swapStage, veil } from './page-motion.js';
import { bezier } from './dock.js';

afterEach(() => { finishPageMotion(); vi.unstubAllGlobals(); });

function page(rect = { top: -900, left: 0, width: 390, height: 3000 }) {
  const anims = [];
  const classes = new Set();
  return {
    isConnected: true,
    style: {},
    classList: { add: (c) => classes.add(c), remove: (...names) => names.forEach(c => classes.delete(c)), contains: (c) => classes.has(c) },
    getBoundingClientRect: () => rect,
    animate: vi.fn((frames, opts) => { const a = { frames, opts, cancel: vi.fn(), finished: new Promise(() => {}) }; anims.push(a); return a; }),
    anims,
    classes,
    veils: [],
    before(n) { this.veils.push(n); n.isConnected = true; n.remove = () => { n.isConnected = false; }; },
    setAttribute() {},
    ownerDocument: { createElement: () => { const n = page({ top: 0, left: 0, width: 0, height: 0 }), base = n.animate; n.animate = vi.fn((...x) => Object.assign(base(...x), { pause: vi.fn(), play: vi.fn() })); return n; } },
  };
}
/** قيم خاصية في إطارات حركة، مع مواضعها الزمنية. */
const track = (a, key) => a.frames.map((f) => [f.offset ?? null, Number(f[key])]);
const of = (n, key) => n.anims.find((a) => key in a.frames[0]);
/** صفحة عمل بمحتوى وشريط ثابت معلَن: الاندفاع على المحتوى، والشريط والصفحة نفسها لا تُحوَّل. */
function work(rect = { top: 0, left: 0, width: 390, height: 2400 }) {
  const p = page(rect);
  const node = (fixed = false) => { const n = page({ top: 100, left: 0, width: 390, height: 300 }); n.fixed = fixed; n.children = []; return n; };
  const bar = node(true), hero = node(), body = node();
  p.children = [bar, hero, body];
  p.querySelectorAll = (sel) => (sel === '[data-motion-fixed]' ? [bar] : []);
  p.querySelector = () => null;
  for (const c of p.children) c.parentElement = p;
  return { p, bar, hero, body };
}
/** أقل من درجة لون واحدة من 255: لا تُرى، ويرسمها المتصفح (الصفر لا يُرسم، فكان أول رسم للصفحة يقع في وسط حركتها). */
const UNSEEN = 0.004;
const doc = (motion) => ({ documentElement: { dataset: motion ? { motion } : {} } });

// قرار المالك (31 ديسمبر 2026): «فيد إن فيد أوت، مع اندفاع للداخل واندفاع للخارج. هذه معتمدة». وكانت الصفحتان تتلاشيان معًا فوق
// بعضهما فيُقرأ نصهما مختلطًا، وكل كتلة من المحتوى تندفع طبقةً وحدها. هذه الاختبارات بُدّلت مع السلوك عن قصد.
// وبُدّلت ثانية عن قصد (المالك، 1 يناير 2027، بمقطع لنا ومقطع لـNuvio: «تلاشي حقنا مب سلس… شف Nuvio»): كانت القديمة تسودّ أولًا ثم تظهر
// الجديدة من السواد. والآن تتبدلان معًا، والقديمة تخفت مرتين (الستار، وما فوقها) فلا يُقرأ النصان معًا.
describe('one page transition: the old page never moves and fades under a veil while the new page fades in as it pushes in', () => {
  /** إضاءة الشاشة في كل لحظة (صفحتان بالإضاءة نفسها)، وأكبر تغيّر لها بين إطارين على 120Hz. */
  const light = (top, shade) => {
    const val = (a, t) => { const f = a.frames.map((k, i, all) => [k.offset ?? i / (all.length - 1), Number(k.opacity)]), i = Math.max(1, f.findIndex(([o]) => o >= t)), [[o0, v0], [o1, v1]] = [f[i - 1], f[i]]; return v0 + (v1 - v0) * (t - o0) / (o1 - o0); };
    const ease = bezier(0.4, 0, 0.2, 1), frames = Math.round(MOTION.ms / (1000 / 120)), at = Array.from({ length: frames + 1 }, (_, n) => { const e = ease(n / frames); return { top: val(top, e), old: (1 - val(shade, e)) * (1 - val(top, e)) }; });
    return { darkest: Math.min(...at.map((x) => x.top + x.old)), jump: Math.max(...at.slice(1).map((x, n) => Math.max(Math.abs(x.top - at[n].top), Math.abs(x.old - at[n].old)))) };
  };
  it('the screen never goes dark between two pages, and no frame changes more than 6% of it, opening and going back', () => {
    const a = page(), b = page();
    pageOut(a, { doc: doc() }); pageIn(b, { doc: doc() });
    const open = light(of(b, 'opacity'), a.veils[0].anims[0]);
    const c = page(); pageOut(c, { back: true, doc: doc() });
    const back = light(of(c, 'opacity'), c.veils[0].anims[0]);
    for (const x of [open, back]) { expect(x.darkest).toBeGreaterThan(0.74); expect(x.jump).toBeLessThan(0.06); } // كان الأدنى 0.03، وأكبر قفزة 0.19
  });
  it('open: nothing on the old page animates; the veil and the new page share the whole motion; one duration, one curve', () => {
    const a = page(); const b = page();
    pageOut(a, { doc: doc() }); pageIn(b, { doc: doc() });
    expect(a.anims).toEqual([]);
    const [shade] = a.veils;
    expect(track(shade.anims[0], 'opacity')).toEqual([[null, 0], [null, 1]]);
    expect(track(of(b, 'opacity'), 'opacity')).toEqual([[null, UNSEEN], [null, 1]]);
    expect(of(b, 'scale').frames.map((f) => f.scale)).toEqual([String(MOTION.push), '1']);
    for (const x of [...shade.anims, ...b.anims]) expect(x.opts).toMatchObject({ duration: MOTION.ms, easing: MOTION.enter });
    expect([a.classes.has('page-out'), a.classes.has('page-over'), b.classes.has('page-in')]).toEqual([true, false, true]);
  });
  // مقطع الرجوع من تصنيف طويل (31 ديسمبر 2026): الصفحة تُقص إلى طول الشاشة لحظة الرجوع، والمركز كان يُحسب على طولها كله، فتنزلق للأعلى
  it('back from a long, scrolled page pushes out in place: the drift does not grow with the height of the page', () => {
    vi.stubGlobal('innerHeight', 800);
    const drift = (height, top) => { const p = page({ top, bottom: top + height, left: 0, width: 390, height }); pageOut(p, { back: true, doc: doc() }); return of(p, 'scale').frames.at(-1).translate; };
    expect([drift(800, 0), drift(3000, 0), drift(12000, -5000)]).toEqual(Array(3).fill('0.00px -6.40px'));
  });
  it('back is the same transition reversed: the page fades out as it pushes out while the veil lifts off a page that does not move', () => {
    const a = page(); const b = page();
    pageOut(a, { back: true, doc: doc() }); pageIn(b, { back: true, doc: doc() });
    expect(b.anims).toEqual([]);
    expect(b.classes.has('page-under')).toBe(true);
    expect(a.classes.has('page-over')).toBe(true);
    expect(track(of(a, 'opacity'), 'opacity')).toEqual([[null, 1], [null, UNSEEN]]);
    expect(of(a, 'scale').frames.map((f) => f.scale)).toEqual(['1', String(MOTION.push)]);
    expect(track(a.veils[0].anims[0], 'opacity')).toEqual([[null, 1], [null, 0]]);
    finishPageMotion();
    expect([a.classes.size, b.classes.size, a.veils[0].isConnected]).toEqual([0, 0, false]);
  });
  // مقطع المالك من جواله (31 ديسمبر 2026، المساء: «يدرّق»): نصف تعتيم الضغطة بقي معلقًا 0.8 ثانية، ثم تجمّد الدخول 225+200ms والفصول
  // تُرسم فيه. فبُدّل العقد عن قصد: لا شيء يتغير على الشاشة حتى تُبنى الجديدة وتُرسم، ثم حركة واحدة لا يُكتب فيها شيء
  const frame = () => { const q = []; vi.stubGlobal('requestAnimationFrame', (fn) => q.push(fn)); return async (now) => { const all = q.splice(0); for (const fn of all) fn(now); for (let i = 0; i < 6; i++) await Promise.resolve(); }; };
  const paused = () => { const p = page(); p.animate = vi.fn((frames, opts) => { const a = { frames, opts, cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }; p.anims.push(a); return a; }); return p; };
  // بُدّل عن قصد (31 ديسمبر 2026، مقطع المالك من جواله: «في شيء يضغط على الدخول السلس»): كان كل شيء ينتظر البناء ثم يبدأ معًا، فيقع
  // البناء كله بين الإصبع وأول إطار (300 إلى 540ms). الستار يبدأ الآن مع اللمسة، والجديدة وحدها تنتظر أن تُبنى وتُرسم.
  // وبُدّل ثانية (1 يناير 2027): يقف عند خُمس العتمة حتى تحضر الجديدة، فلا تدخل من شاشة سوداء مهما تأخر بناؤها
  it('يفتح بعد إطارين متتاليين في وقتهما ولا يترك مؤقت انتظار عند الرجوع السريع', async () => {
    vi.useFakeTimers();
    try {
      const tick = frame(), p = paused();
      pageIn(p, { doc: doc() });
      await tick(1); await tick(10); await tick(19);
      expect(p.anims[0].play).toHaveBeenCalledOnce();
      finishPageMotion();
      pageIn(paused(), { doc: doc() });
      await tick(30);
      finishPageMotion();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('المغادرة من أعلى الصفحة لا تفرض تخطيطًا بكتابة موضع التمرير نفسه', () => {
    const p = page({ top: 0, left: 0, width: 390, height: 2000 }), writes = [];
    Object.defineProperty(p, 'scrollTop', { get: () => 0, set: (y) => writes.push(y) });
    pageOut(p, { doc: doc() });
    finishPageMotion();
    expect(writes).toEqual([]);
  });

  it('while the new page is being built the old one only dims by a fifth, and never moves; the new page starts once the screen is quiet, and the veil completes in that same frame', async () => {
    const tick = frame(), a = paused(), b = paused(), gate = readyGate(5000);
    pageOut(a, { gate: gate.promise, doc: doc() }); pageIn(b, { gate: gate.promise, doc: doc() });
    const veil = () => a.veils[0], started = () => b.anims.map((x) => x.play.mock.calls.length);
    expect([track(veil().anims[0], 'opacity'), veil().anims[0].pause.mock.calls.length, a.anims.length]).toEqual([[[null, 0], [null, 0.2]], 0, 0]);
    await tick(0); await tick(8);
    expect(started().every((n) => n === 0)).toBe(true);
    gate.ready(); await gate.promise; for (let i = 0; i < 6; i++) await Promise.resolve();
    expect([b.anims.length, started().every((n) => n === 0)]).toEqual([2, true]); // الاندفاع جُهّز وهو متوقف
    await tick(100); await tick(340); // إطار تأخر 240ms: الجديدة تُرسم أول مرة
    expect(started().every((n) => n === 0)).toBe(true);
    expect(veil().anims).toHaveLength(1);
    await tick(348);
    expect([started(), veil().anims.length, track(veil().anims[1], 'opacity').at(-1)]).toEqual([[1, 1], 2, [null, 1]]);
    expect(veil().anims[0].cancel).toHaveBeenCalledOnce(); // لا حركتان معًا على الستار (رحلة المحاكي: most 2)
    // الستار لا يسبق الصفحة: لو زال قبلها، أو بقي بعدها، لاسودّت الشاشة لحظة
    expect(veil().anims[1].opts.duration).toBe(b.anims[0].opts.duration);
    expect(track(b.anims[0], 'opacity')).toEqual([[null, UNSEEN], [null, 1]]); // لا انتظار ثانٍ لستار بدأ قبلها
  });
  it('nothing is painted into a page from the first frame of its motion to the last', async () => {
    const tick = frame(), b = paused(), drawn = [];
    pageIn(b, { doc: doc() });
    expect(paintable(b)).toBe(true); // قبل أن تبدأ: هذا وقت البناء
    await tick(-8); await tick(0); await tick(8); await tick(16);
    expect([b.anims[0].play.mock.calls.length, paintable(b)]).toEqual([1, false]);
    afterMotion(b, () => drawn.push('الفصول'));
    expect(drawn).toEqual([]);
    finishPageMotion(); await Promise.resolve(); await Promise.resolve();
    expect([drawn, paintable(b)]).toEqual([['الفصول'], true]);
  });
  it('a screen that never calms down still moves: the wait has a limit', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const b = paused(); pageIn(b, { doc: doc() });
      await vi.advanceTimersByTimeAsync(230);
      expect(b.anims[0].play).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
  it('Back waits for the page underneath to be drawn too: its first half used to be lost', async () => {
    const tick = frame(), a = paused(), b = paused();
    pageOut(a, { back: true, doc: doc() }); pageIn(b, { back: true, doc: doc() });
    await tick(-8); await tick(0); await tick(160);
    expect(a.anims.every((x) => x.play.mock.calls.length === 0)).toBe(true);
    await tick(168);
    expect(a.anims.every((x) => x.play.mock.calls.length === 1)).toBe(true);
  });
  // صورة المالك (31 ديسمبر 2026، 5:59): «ادخل مع أصحابك» و«على هذا الجهاز» تركا الفن وحده بلا كلام لحظة. القديمة كانت تُزال في إطار واحد
  it('two entry screens over one picture: the old one stays whole until the new one is drawn, then both turn in one frame, no curtain over the picture', async () => {
    const tick = frame(), old = paused(), next = paused(), done = vi.fn();
    swapStage(old, next, { doc: doc(), done });
    await tick(-8); await tick(0); await tick(120);
    expect([done.mock.calls.length, old.veils.length, ...old.anims.map((x) => x.play.mock.calls.length)]).toEqual([0, 0, 0]);
    await tick(128);
    expect([...old.anims, ...next.anims].map((x) => x.play.mock.calls.length)).toEqual([1, 1, 1]);
    expect([track(of(old, 'opacity'), 'opacity'), track(of(next, 'opacity'), 'opacity')]).toEqual([[[null, 1], [0.4, 0], [null, 0]], [[null, UNSEEN], [0.3, UNSEEN], [null, 1]]]);
    old.anims[0].onfinish();
    expect(done).toHaveBeenCalledOnce();
  });
  it('a writing page covers what is under it with its first frame, not before; interrupted before it starts it is still shown', async () => {
    const tick = frame(), sheet = paused(), begin = vi.fn();
    stageIn(sheet, { doc: doc(), begin });
    await tick(-8); await tick(0); await tick(120);
    expect(begin).not.toHaveBeenCalled();
    await tick(128);
    expect(begin).toHaveBeenCalledOnce();
    const quick = paused(), shown = vi.fn();
    stageIn(quick, { doc: doc(), begin: shown });
    finishPageMotion();
    expect(shown).toHaveBeenCalledOnce();
  });
  it('the veil starts with the touch itself, the page under it untouched; the leaving page takes that same veil over, it is not restarted', async () => {
    vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
    const a = page();
    await pressPage(a, doc());
    expect([a.anims, a.veils.length, track(a.veils[0].anims[0], 'opacity')]).toEqual([[], 1, [[null, 0], [null, 0.2]]]);
    pageOut(a, { doc: doc() });
    expect([a.veils.length, a.veils[0].isConnected, a.veils[0].anims.length]).toEqual([1, true, 1]);
    finishPageMotion();
    expect(a.veils[0].isConnected).toBe(false);
    expect(pressPage(page(), doc('off'))).toBeNull();
  });
  it('a touch that leads nowhere does not leave the screen covered', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const a = page(), b = page();
      void pressPage(a, doc()); await vi.advanceTimersByTimeAsync(1500);
      expect(a.veils[0].isConnected).toBe(false);
      void pressPage(b, doc()); dropLead(); // القسم بُدّل أو الدرج أُغلق: لا صفحة تغادر
      expect(b.veils[0].isConnected).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it('two moving layers at most: the page and its veil', () => {
    const a = page(); const b = page();
    b.children = [page(), page(), page()];
    pageOut(a, { doc: doc() }); pageIn(b, { doc: doc() });
    expect([a.veils[0], b, ...b.children, a].filter((n) => n.anims.length)).toEqual([a.veils[0], b]);
  });
  it('a quick Back continues from what is on screen, never flashes opaque', () => {
    vi.stubGlobal('getComputedStyle', (n) => ({ opacity: String(n.at ?? 1), scale: '0.98' }));
    const home = page(), work = page();
    pageOut(home, { doc: doc() }); pageIn(work, { doc: doc() });
    work.at = 0.4; home.veils[0].at = 0.9;
    const now = pageMotionState(work);
    expect(now).toMatchObject({ opacity: 0.4, scale: 0.98, veil: 0.9 });
    expect(now.cover).toBeCloseTo(0.6);
    finishPageMotion();
    pageOut(work, { back: true, visual: now, doc: doc() });
    expect(work.anims.filter((x) => 'opacity' in x.frames[0]).at(-1).frames[0].opacity).toBe(0.4);
    expect(work.anims.filter((x) => 'scale' in x.frames[0]).at(-1).frames[0].scale).toBe('0.98');
    expect(work.veils[0].anims[0].frames[0].opacity).toBe(0.9);
  });
  it('the leaving page stays where it was on screen (scroll and side rail), then is restored', () => {
    const a = page({ top: -924, left: 260, width: 1180, height: 3000 });
    pageOut(a, { doc: doc() });
    expect(a.classes.has('page-out')).toBe(true);
    expect(a.style).toMatchObject({ top: '0px', left: '260px', width: '1180px' });
    expect(a.scrollTop).toBe(924);
    finishPageMotion();
    expect(a.classes.has('page-out')).toBe(false);
    expect(a.style).toMatchObject({ top: '', left: '', width: '' });
    expect(a.veils[0].isConnected).toBe(false);
  });
  it('reduced motion: nothing animates', () => {
    const a = page(); const b = page();
    pageOut(a, { doc: doc('off') }); pageIn(b, { doc: doc('off') });
    expect(a.animate).not.toHaveBeenCalled();
    expect(b.animate).not.toHaveBeenCalled();
  });
});

describe('tabs inside a page (one rule for all of VANTARA)', () => {
  it('fades in what follows the tab bar after the handler re-renders it; the bar itself stays still', async () => {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML('<div id="r"><section><nav role="tablist"><button role="tab" id="t">أ</button></nav><div id="c"></div></section></div>');
    const root = document.getElementById('r');
    const animated = [];
    for (const n of root.querySelectorAll('*')) n.animate = () => { animated.push(n.id || n.tagName); return {}; };
    vi.stubGlobal('requestAnimationFrame', (fn) => fn());
    bindTabMotion(root, { doc: doc() });
    document.getElementById('t').dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
    expect(animated).toEqual(['c']);
  });
  it('a screen that moves its own content (insights) opts out: nothing under its tabs is faded out and back', async () => {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML('<div id="r"><section><nav role="tablist" data-tab-motion="self"><button role="tab" id="t">أ</button></nav><div id="c"></div></section></div>');
    const root = document.getElementById('r');
    const animated = [];
    for (const n of root.querySelectorAll('*')) n.animate = () => { animated.push(n.id || n.tagName); return {}; };
    vi.stubGlobal('requestAnimationFrame', (fn) => fn());
    bindTabMotion(root, { doc: doc() });
    document.getElementById('t').dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
    expect(animated).toEqual([]);
  });
});


describe('entry never pins the page (#323: the pin caused a 60px marquee jump when released)', () => {
  it('no spacer, no fixed viewport, no transform on a page that owns a fixed bar, for any work page', () => {
    for (const id of ['cinema', 'anime', 'detail']) {
      const { p, hero } = work(); p.id = id;
      p.before = vi.fn();
      pageIn(p, { doc: doc() });
      expect(p.before).not.toHaveBeenCalled();
      expect(p.style.position).toBeUndefined();
      expect(JSON.stringify(p.anims.map((x) => x.frames))).not.toMatch(/transform|scale/);
      expect(hero.anims[0].frames[0].scale).toBe(String(MOTION.push));
      finishPageMotion();
    }
  });
});

// الأشرطة الثابتة (الرجوع، الزر العائم) قفزت عند نهاية الحركة: transform على الصفحة يجعلها مرجع position:fixed
describe('work detail depth transition: the content pushes, the page and its fixed bars never transform', () => {
  it('a page with a declared fixed bar: what is around the bar pushes in and out, never the bar nor the page', () => {
    const a = work(), b = work();
    pageOut(a.p, { back: true, doc: doc() }); pageIn(b.p, { doc: doc() });
    expect(JSON.stringify([a.p.anims, b.p.anims].flat().map((x) => x.frames))).not.toMatch(/transform|scale/);
    for (const u of [a.hero, a.body]) expect(u.anims[0].frames.map((f) => f.scale)).toEqual(['1', String(MOTION.push)]);
    for (const u of [b.hero, b.body]) expect(u.anims[0].frames.map((f) => f.scale)).toEqual([String(MOTION.push), '1']);
    expect(a.bar.animate).not.toHaveBeenCalled();
    expect(b.bar.animate).not.toHaveBeenCalled();
    for (const x of [...a.p.anims, ...b.p.anims, ...a.hero.anims, ...b.hero.anims]) expect(x.opts.duration).toBe(MOTION.ms);
    finishPageMotion();
    expect(a.hero.anims[0].cancel).toHaveBeenCalled();
  });
  it('what is off the screen is not promoted', () => {
    vi.stubGlobal('innerHeight', 844);
    const { p, hero, body } = work();
    body.getBoundingClientRect = () => ({ top: 900, bottom: 4000, left: 0, width: 390, height: 3100 });
    hero.getBoundingClientRect = () => ({ top: 0, bottom: 500, left: 0, width: 390, height: 500 });
    pageIn(p, { doc: doc() });
    expect([hero.anims.length, body.anims.length]).toEqual([1, 0]);
  });
  it('motionUnits: siblings of every ancestor of a fixed bar, not the ancestors nor the bars', () => {
    const { p, bar, hero, body } = work();
    expect(motionUnits(p)).toEqual([hero, body]);
    const inner = work(); const wrap = inner.p; // صفحة > غلاف > (شريط، محتوى)
    const outer = page(); outer.children = [wrap]; wrap.parentElement = outer;
    outer.querySelectorAll = () => [inner.bar];
    inner.bar.parentElement = wrap;
    expect(motionUnits(outer)).toEqual([inner.hero, inner.body]);
    expect(motionUnits(outer)).not.toContain(bar);
  });
  it('clips the outgoing document to the visible viewport while preserving the reader position', () => {
    vi.stubGlobal('innerHeight',844);
    const a=page({top:-924,left:260,width:1180,height:14000});
    a.scrollTop=0;
    pageOut(a,{depth:true,doc:doc()});
    expect(a.style).toMatchObject({position:'fixed',top:'0px',left:'260px',width:'1180px',height:'844px',overflow:'hidden'});
    expect(a.scrollTop).toBe(924);
    finishPageMotion();expect(a.scrollTop).toBe(0);expect(a.style.height).toBe('');
  });
  it('has a bounded fallback and clears its timers when navigation is interrupted repeatedly', () => {
    vi.useFakeTimers();
    try {
      const a=page();pageIn(a,{depth:true,doc:doc()});
      expect(a.classes.has('page-in')).toBe(true);
      vi.advanceTimersByTime(MOTION.ms + 151); // مهلة الحارس بعد مدتها
      expect(a.classes.has('page-in')).toBe(false);
      for(let i=0;i<50;i++){pageIn(a,{depth:true,doc:doc()});finishPageMotion();}
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });
});

describe('الموحد يتبع العقد نفسه: الطبقة الفرعية تخرج وتدخل كأي صفحة', () => {
  it('فتح طبقة وإغلاقها: ستار مع ظهور واندفاع للداخل، والعكس في الإغلاق', () => {
    const layer = page({ top: 0, left: 0, width: 390, height: 844 }), done = vi.fn();
    const arrived = vi.fn();
    layerIn(layer, { doc: doc(), onComplete: arrived });
    expect(arrived).not.toHaveBeenCalled();
    expect(track(of(layer, 'opacity'), 'opacity')).toEqual([[null, UNSEEN], [null, 1]]);
    expect(of(layer, 'scale').frames.at(-1).scale).toBe('1');
    expect(track(layer.veils[0].anims[0], 'opacity')).toEqual([[null, 0], [null, 1]]);
    layerOut(layer, done, { doc: doc() });
    expect(arrived).toHaveBeenCalledOnce();
    const out = layer.anims.filter((x) => 'opacity' in x.frames[0]).at(-1);
    expect(track(out, 'opacity')).toEqual([[null, 1], [null, UNSEEN]]);
    expect(out.opts).toMatchObject({ duration: MOTION.ms, easing: MOTION.exit });
    expect(done).not.toHaveBeenCalled();
    finishPageMotion();
    expect(done).toHaveBeenCalledOnce();
    expect(layer.veils.some((v) => v.isConnected)).toBe(false);
  });
  it('عمل من الطبقة: الطبقة هي القديمة فلا تندفع، تخفت والصفحة تظهر معها، وتُقاطَع نظيفًا', () => {
    const modal = page(), onComplete = vi.fn();
    handoffSurface(modal, { doc: doc(), onComplete });
    expect(track(modal.anims[0], 'opacity')).toEqual([[null, 1], [null, 0]]);
    expect(JSON.stringify(modal.anims[0].frames)).not.toMatch(/scale/);
    handoffSurface(modal, { enter: true, doc: doc() });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(modal.anims[0].cancel).toHaveBeenCalledOnce();
    expect(track(modal.anims[1], 'opacity')).toEqual([[null, 0], [null, 1]]);
  });
  it('الرئيسية تحت الطبقة العائدة محجوبة طوال دخولها (لا صفحة ثالثة ظاهرة)', () => {
    const home = page();
    veil(home, { doc: doc() });
    expect(home.anims[0].frames).toEqual([{ opacity: 0 }, { opacity: 0 }]);
    expect(home.anims[0].opts.duration).toBe(MOTION.ms);
  });
});

// بوابة الجاهزية: الانتقال كله ينتظر أساس صفحة العمل أو المهلة، ثم يبدأ دفعة واحدة من إطاره الأول
describe('بوابة جاهزية صفحة العمل', () => {
  const playable = () => { const p = page(); p.animate = vi.fn((frames, opts) => { const a = { frames, opts, cancel: vi.fn(), pause: vi.fn(), play: vi.fn(), finished: new Promise(() => {}) }; p.anims.push(a); return a; }); return p; };
  it('الداخلة متوقفة على إطارها الأول والقديمة كما هي حتى يجهز القسم', async () => {
    const g = readyGate(10_000), a = playable(), b = playable();
    pageOut(a, { gate: g.promise, doc: doc() }); pageIn(b, { gate: g.promise, doc: doc() });
    const [shade] = a.veils;
    expect(shade.anims[0].frames[0].opacity).toBe(0);
    expect(b.anims[0].pause).toHaveBeenCalled();
    expect(b.anims[0].play).not.toHaveBeenCalled();
    g.ready();
    await g.promise;
    await Promise.resolve();
    expect(shade.anims).toHaveLength(1);
    expect(b.anims[0].play).toHaveBeenCalled();
  });
  it('المهلة تفتح البوابة إن تأخر القسم', async () => {
    vi.useFakeTimers();
    try {
      const g = readyGate(WORK_READY_MS);
      vi.advanceTimersByTime(WORK_READY_MS);
      expect(await g.promise).toBe('deadline');
      expect(g.opened).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('المحتوى المتأخر يظهر بتلاشٍ في مكانه لا دفعة ولا حركة موضع', () => {
    const n = page();
    settleIn(n, { doc: doc() });
    expect(n.anims[0].frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(JSON.stringify(n.anims[0].frames)).not.toMatch(/transform|translate|scale/);
  });
});

// #323: الرجوع من صفحة عمل كان يخفي الشريط السفلي طوال تلاشيها (visibility:hidden على .dock ما دامت
// الصفحة page-out) ثم يُظهره دفعة واحدة بعد ~470ms. ولا يظهر دفعة واحدة فوق المغادرة: يدخل بعقد الحركة (أدناه).
describe('Back keeps the bottom bar on screen (no hide-then-pop)', () => {
  const css = ['core.css', 'manga.css', 'anime.css', 'cinema.css', 'unified-view.css']
    .map((f) => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')).join('\n');
  it('no rule hides or fades the dock while a page leaves', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}');
    const offenders = rules.filter((r) => /page-out|uv-page/.test(r.split('{')[0] || '') && /\.dock\b/.test(r.split('{')[0] || '')
      && /(visibility\s*:\s*hidden|opacity\s*:\s*0|display\s*:\s*none)/.test(r.split('{')[1] || ''));
    expect(offenders.map((r) => r.trim().slice(0, 120))).toEqual([]);
  });
});

// عقد حركة واحد (#323، قرار المالك): لا قسم مستثنى بالاسم؛ السينما تندفع كالبقية
describe('one motion contract for every section', () => {
  // 300 كان ثلثها تسويدًا؛ والتبديل معًا يبدأ من أول إطار (المالك، 1 يناير 2027، بمقطع Nuvio)
  it('560ms both ways with one curve: entry no faster than exit', () => {
    expect(MOTION).toMatchObject({ ms: 560, push: 0.96 });
    expect(MOTION.enter).toBe(MOTION.exit);
  });
  it('cinema gets the same push in and out as any work page', () => {
    const a = work(); a.p.id = 'cinema';
    pageOut(a.p, { back: true, doc: doc() });
    expect(a.hero.anims[0].frames.at(-1).scale).toBe(String(MOTION.push));
    const b = work(); b.p.id = 'cinema';
    pageIn(b.p, { doc: doc() });
    expect(b.hero.anims[0].frames[0].scale).toBe(String(MOTION.push));
    expect(b.hero.anims[0].opts.easing).toBe(MOTION.enter);
  });
});

// ملاحظة المالك (#323): الشريط ظهر كاملًا فوق صفحة العمل وهي تغادر. يدخل ويخرج مع الصفحة بالعقد نفسه
describe('the bottom bar follows the page motion contract', () => {
  it('comes back with the page it belongs to, over the whole motion: same duration and curve', () => {
    const nav = page();
    dockIn(nav, { doc: doc() });
    expect(nav.anims[0].frames).toEqual([{ opacity: 0, scale: String(MOTION.push) }, { opacity: 1, scale: '1' }]);
    expect(nav.anims[0].opts).toMatchObject({ duration: MOTION.ms, easing: MOTION.enter });
    expect(JSON.stringify(nav.anims[0].frames)).not.toMatch(/transform|translate/); // translate محجوز للوحة المفاتيح
  });
  it('leaves with the page, untouchable meanwhile, and is hidden only at the end', () => {
    const nav = page(); const done = vi.fn();
    dockOut(nav, { doc: doc(), onComplete: done });
    expect(nav.anims[0].frames.at(-1)).toEqual({ opacity: 0, scale: String(MOTION.push) });
    expect(nav.anims[0].opts).toMatchObject({ duration: MOTION.ms, easing: MOTION.exit });
    expect(nav.inert).toBe(true);
    expect(done).not.toHaveBeenCalled();
    finishPageMotion(); // تنقل جديد يقاطع: ينتهي فورًا ولا يبقى الشريط معطّلًا
    expect(done).toHaveBeenCalledOnce();
    expect(nav.inert).toBe(false);
  });
  it('reduced motion: no animation, hidden at once', () => {
    const nav = page(); const done = vi.fn();
    dockIn(nav, { doc: doc('off') }); dockOut(nav, { doc: doc('off'), onComplete: done });
    expect(nav.anims).toEqual([]);
    expect(done).toHaveBeenCalledOnce();
  });
});

// #323 (13 نوفمبر): أسباب القفزات المثبتة بالإطارات، كل واحد باختبار
describe('exit freezes scroll-linked depth layers as drawn (no snap before the exit)', () => {
  it('bakes every scroll-linked layer, finished or running, then restores it', () => {
    const layer = { style: {}, isConnected: true };
    const scrollTimeline = { constructor: { name: 'ScrollTimeline' } };
    const a = page({ top: -500, left: 0, width: 390, height: 3000 });
    const finished = { effect: { target: layer }, timeline: scrollTimeline, playState: 'finished', pause: vi.fn() };
    a.getAnimations = () => [finished];
    vi.stubGlobal('getComputedStyle', (n) => (n === layer ? { transform: 'matrix(0.84, 0, 0, 0.66, 0, -40)', opacity: '0.3' } : { opacity: '1' }));
    pageOut(a, { doc: doc() });
    expect(layer.style).toMatchObject({ animation: 'none', transform: 'matrix(0.84, 0, 0, 0.66, 0, -40)', opacity: '0.3' });
    expect(finished.pause).not.toHaveBeenCalled();
    finishPageMotion();
    expect(layer.style).toMatchObject({ animation: '', transform: '', opacity: '' });
  });
});

describe('waiting animations on the leaving page', () => {
  it('resume only if still paused: one that CSS cancelled meanwhile is never revived on a page about to be removed', () => {
    const make = () => { const x = { effect: { target: { isConnected: true } }, playState: 'running', currentTime: 5, pause: vi.fn(() => { x.playState = 'paused'; }), play: vi.fn() }; return x; };
    const kept = make(), cancelled = make();
    const a = page();
    a.getAnimations = () => [kept, cancelled];
    pageOut(a, { doc: doc() });
    cancelled.playState = 'idle'; // انتهى انتظار الهيكل فأزال CSS نبضه أثناء المغادرة
    finishPageMotion();
    expect(kept.play).toHaveBeenCalledTimes(1);
    expect(cancelled.play).not.toHaveBeenCalled();
  });
});

describe('the push is measured when the motion really starts (after the gate), not when it is requested', () => {
  it('a page built while the gate waits is pushed from its final layout', async () => {
    const { p, hero } = work();
    let open;
    const gate = new Promise((r) => { open = r; });
    pageIn(p, { gate, doc: doc() });
    expect(hero.animate).not.toHaveBeenCalled();
    open();
    await gate; await Promise.resolve();
    expect(hero.animate).toHaveBeenCalledTimes(1);
    finishPageMotion();
  });
});

describe('no page is rebuilt while it moves (afterMotion)', () => {
  it('runs at once when still, waits while playing or leaving, and runs after', async () => {
    const { afterMotion, motionActive } = await import('./page-motion.js');
    const { p } = work();
    const ran = [];
    afterMotion(p, () => ran.push('still'));
    expect(ran).toEqual(['still']);
    pageIn(p, { doc: doc() });
    expect(motionActive(p)).toBe(true);
    afterMotion(p, () => ran.push('later'));
    expect(ran).toEqual(['still']);
    finishPageMotion();
    await Promise.resolve();
    expect(ran).toEqual(['still', 'later']);
    const leaving = page();
    pageOut(leaving, { doc: doc(), gate: new Promise(() => {}) });
    expect(motionActive(leaving)).toBe(true);
    finishPageMotion();
  });
});

it('تُقرأ حالة حركات الصفحة المغادرة دفعة واحدة قبل استئنافها وإخفائها', () => {
  const p = page(), events = [];
  p.getAnimations = () => [1, 2].map((id) => {
    let paused = false;
    return {
      effect: { target: { isConnected: true } },
      get playState() {
        if (paused) events.push(p.classes.has('page-out') ? 'read' : 'hidden');
        return paused ? 'paused' : 'running';
      },
      pause() { paused = true; },
      // بعد الإخفاء يكون CSS قد ألغاها، وplay() يحييها على صفحة تُحذف
      play() { events.push(p.classes.has('page-out') ? id : 'revived'); },
    };
  });
  pageOut(p, { doc: doc() });
  finishPageMotion();
  expect(events).toEqual(['read', 'read', 1, 2]);
});

it('لا تزاحم بيانات العمل آخر إطار للدخول وتبقى المقاطعة فورية', async () => {
  vi.useFakeTimers();
  try {
    for (const interrupt of [false, true]) {
      const p = page(), paint = vi.fn();
      pageIn(p, { doc: doc() });
      afterMotion(p, paint);
      p.anims[0].onfinish({ type: 'finish' });
      await Promise.resolve();
      expect(paint).not.toHaveBeenCalled();
      if (interrupt) {
        finishPageMotion();
        await Promise.resolve();
        expect(paint).toHaveBeenCalledOnce();
      }
      await vi.runAllTimersAsync();
      expect(paint).toHaveBeenCalledOnce();
      expect(p.classes.has('page-in')).toBe(false);
    }
  } finally { vi.useRealTimers(); }
});
