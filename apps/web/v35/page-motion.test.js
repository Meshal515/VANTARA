import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { MOTION, WORK_READY_MS, bindTabMotion, dockIn, dockOut, finishPageMotion, handoffSurface, layerIn, layerOut, motionUnits, pageIn, pageMotionState, pageOut, pressPage, readyGate, settleIn, veil } from './page-motion.js';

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
    ownerDocument: { createElement: () => page({ top: 0, left: 0, width: 0, height: 0 }) },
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
const doc = (motion) => ({ documentElement: { dataset: motion ? { motion } : {} } });

// قرار المالك (31 ديسمبر 2026): «فيد إن فيد أوت، مع اندفاع للداخل واندفاع للخارج. هذه معتمدة». وكانت الصفحتان تتلاشيان معًا فوق
// بعضهما فيُقرأ نصهما مختلطًا، وكل كتلة من المحتوى تندفع طبقةً وحدها. هذه الاختبارات بُدّلت مع السلوك عن قصد.
describe('one page transition: the old page never moves, a solid veil covers it, the new page fades in as it pushes in', () => {
  it('open: nothing on the old page animates; the veil fills before the new page is half visible; one duration, one curve', () => {
    const a = page(); const b = page();
    pageOut(a, { doc: doc() }); pageIn(b, { doc: doc() });
    expect(a.anims).toEqual([]);
    const [shade] = a.veils;
    expect(track(shade.anims[0], 'opacity')).toEqual([[null, 0], [0.4, 1], [null, 1]]);
    expect(track(of(b, 'opacity'), 'opacity')).toEqual([[null, 0], [0.3, 0], [null, 1]]);
    expect(of(b, 'scale').frames.map((f) => f.scale)).toEqual([String(MOTION.push), String(MOTION.push), '1']);
    for (const x of [...shade.anims, ...b.anims]) expect(x.opts).toMatchObject({ duration: MOTION.ms, easing: MOTION.enter });
    expect([a.classes.has('page-out'), a.classes.has('page-over'), b.classes.has('page-in')]).toEqual([true, false, true]);
  });
  // مقطع الرجوع من تصنيف طويل (31 ديسمبر 2026): الصفحة تُقص إلى طول الشاشة لحظة الرجوع، والمركز كان يُحسب على طولها كله، فتنزلق للأعلى
  it('back from a long, scrolled page pushes out in place: the drift does not grow with the height of the page', () => {
    vi.stubGlobal('innerHeight', 800);
    const drift = (height, top) => { const p = page({ top, bottom: top + height, left: 0, width: 390, height }); pageOut(p, { back: true, doc: doc() }); return of(p, 'scale').frames.at(-1).translate; };
    expect([drift(800, 0), drift(3000, 0), drift(12000, -5000)]).toEqual(Array(3).fill('0.00px -6.40px'));
  });
  it('back is the same transition reversed: the page fades out as it pushes out, then the veil lifts off a page that does not move', () => {
    const a = page(); const b = page();
    pageOut(a, { back: true, doc: doc() }); pageIn(b, { back: true, doc: doc() });
    expect(b.anims).toEqual([]);
    expect(b.classes.has('page-under')).toBe(true);
    expect(a.classes.has('page-over')).toBe(true);
    expect(track(of(a, 'opacity'), 'opacity')).toEqual([[null, 1], [0.7, 0], [null, 0]]);
    expect(of(a, 'scale').frames.map((f) => f.scale)).toEqual(['1', String(MOTION.push), String(MOTION.push)]);
    expect(track(a.veils[0].anims[0], 'opacity')).toEqual([[null, 1], [0.6, 1], [null, 0]]);
    finishPageMotion();
    expect([a.classes.size, b.classes.size, a.veils[0].isConnected]).toEqual([0, 0, false]);
  });
  // مقطع المالك (31 ديسمبر 2026، 1:21 ظهرًا): العمل الجديد ظهر كاملًا والقديمة باقية تحته 0.4 ث ثم اختفت. المحرك لا يسرّع حركة
  // تبدأ والأولى جارية على الخاصية نفسها (compositeFailed 64، قيس)، فيقف الستار ما دام المعالج يبني الصفحة
  it('the veil never carries two running fades: the press fade is cancelled as the cover takes over from where it stood', async () => {
    vi.stubGlobal('getComputedStyle', () => ({ opacity: '0.3' }));
    const a = page(), gate = readyGate(5000);
    pageOut(a, { gate: gate.promise, doc: doc() });
    const shade = a.veils[0], [dim] = shade.anims;
    expect([shade.anims.length, dim.cancel.mock.calls.length]).toEqual([1, 0]);
    gate.ready();
    await gate.promise;
    await Promise.resolve();
    expect(shade.anims).toHaveLength(2);
    expect(dim.cancel).toHaveBeenCalledOnce();
    expect(track(shade.anims[1], 'opacity')).toEqual([[null, 0.3], [0.4, 1], [null, 1]]);
  });
  it('a press is answered before anything is built: the dim starts at once, and the page that opens takes over the same veil', async () => {
    vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
    vi.stubGlobal('getComputedStyle', () => ({ opacity: '0.2' }));
    const a = page(), painted = pressPage(a, doc());
    expect([a.veils.length, track(a.veils[0].anims[0], 'opacity')]).toEqual([1, [[null, 0], [null, 0.5]]]);
    await painted;
    const gate = readyGate(5000);
    pageOut(a, { gate: gate.promise, doc: doc() });
    gate.ready();
    await gate.promise;
    await Promise.resolve();
    expect(a.veils).toHaveLength(1);
    expect(a.veils[0].anims[0].cancel).toHaveBeenCalledOnce();
    expect(track(a.veils[0].anims[1], 'opacity')[0]).toEqual([null, 0.2]);
  });
  it('a press that opens nothing lifts its dim by itself; without motion nothing waits', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
    vi.stubGlobal('getComputedStyle', () => ({ opacity: '0.5' }));
    const a = page();
    void pressPage(a, doc());
    vi.advanceTimersByTime(1000);
    const up = a.veils[0].anims[1];
    expect(track(up, 'opacity')).toEqual([[null, 0.5], [null, 0]]);
    up.onfinish();
    expect(a.veils[0].isConnected).toBe(false);
    expect(pressPage(page(), doc('off'))).toBeNull();
    vi.useRealTimers();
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
    for (const u of [a.hero, a.body]) expect(u.anims[0].frames.map((f) => f.scale)).toEqual(['1', String(MOTION.push), String(MOTION.push)]);
    for (const u of [b.hero, b.body]) expect(u.anims[0].frames.map((f) => f.scale)).toEqual([String(MOTION.push), String(MOTION.push), '1']);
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
      vi.advanceTimersByTime(601);
      expect(a.classes.has('page-in')).toBe(false);
      for(let i=0;i<50;i++){pageIn(a,{depth:true,doc:doc()});finishPageMotion();}
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });
});

describe('الموحد يتبع العقد نفسه: الطبقة الفرعية تخرج وتدخل كأي صفحة', () => {
  it('فتح طبقة وإغلاقها: ستار ثم ظهور مع اندفاع للداخل، والعكس في الإغلاق', () => {
    const layer = page({ top: 0, left: 0, width: 390, height: 844 }), done = vi.fn();
    const arrived = vi.fn();
    layerIn(layer, { doc: doc(), onComplete: arrived });
    expect(arrived).not.toHaveBeenCalled();
    expect(track(of(layer, 'opacity'), 'opacity')).toEqual([[null, 0], [0.3, 0], [null, 1]]);
    expect(of(layer, 'scale').frames.at(-1).scale).toBe('1');
    expect(track(layer.veils[0].anims[0], 'opacity')).toEqual([[null, 0], [0.4, 1], [null, 1]]);
    layerOut(layer, done, { doc: doc() });
    expect(arrived).toHaveBeenCalledOnce();
    const out = layer.anims.filter((x) => 'opacity' in x.frames[0]).at(-1);
    expect(track(out, 'opacity')).toEqual([[null, 1], [0.7, 0], [null, 0]]);
    expect(out.opts).toMatchObject({ duration: MOTION.ms, easing: MOTION.exit });
    expect(done).not.toHaveBeenCalled();
    finishPageMotion();
    expect(done).toHaveBeenCalledOnce();
    expect(layer.veils.some((v) => v.isConnected)).toBe(false);
  });
  it('عمل من الطبقة: الطبقة هي القديمة فلا تندفع، تذهب إلى لون الخلفية قبل أن تظهر الصفحة، وتُقاطَع نظيفًا', () => {
    const modal = page(), onComplete = vi.fn();
    handoffSurface(modal, { doc: doc(), onComplete });
    expect(track(modal.anims[0], 'opacity')).toEqual([[null, 1], [0.4, 0], [null, 0]]);
    expect(JSON.stringify(modal.anims[0].frames)).not.toMatch(/scale/);
    handoffSurface(modal, { enter: true, doc: doc() });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(modal.anims[0].cancel).toHaveBeenCalledOnce();
    expect(track(modal.anims[1], 'opacity')).toEqual([[null, 0], [0.6, 0], [null, 1]]);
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
  it('الضغطة تُجاب فورًا بتعتيم القديمة وهي مرئية، والداخلة متوقفة على إطارها الأول؛ وحين تجهز يكتمل الستار وتظهر', async () => {
    const g = readyGate(10_000);
    const a = playable(), b = playable();
    pageOut(a, { gate: g.promise, doc: doc() }); pageIn(b, { gate: g.promise, doc: doc() });
    const [shade] = a.veils;
    expect(shade.anims).toHaveLength(1);
    expect(shade.anims[0].frames.at(-1).opacity).toBeLessThan(0.6);
    expect(b.anims[0].pause).toHaveBeenCalled();
    expect(b.anims[0].play).not.toHaveBeenCalled();
    vi.stubGlobal('getComputedStyle', () => ({ opacity: '0.5', scale: 'none' }));
    g.ready();
    await g.promise;
    await Promise.resolve();
    expect(shade.anims[1].frames.map((f) => f.opacity)).toEqual([0.5, 1, 1]);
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
  it('300ms both ways with one curve: entry no faster than exit (400 until the owner asked for speed, 31 Dec 2026)', () => {
    expect(MOTION).toMatchObject({ ms: 300, push: 0.96 });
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
  it('comes back with the page it belongs to, as the veil lifts: same duration and curve', () => {
    const nav = page();
    dockIn(nav, { doc: doc() });
    expect(nav.anims[0].frames).toEqual([{ opacity: 0, scale: String(MOTION.push) }, { opacity: 0, scale: String(MOTION.push), offset: 0.6 }, { opacity: 1, scale: '1' }]);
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
