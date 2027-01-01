import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { DIM, ORDER, SHIFT, T, adjacent, sampleAt, springPath, stretchOf, admit, createDock, createLayers, easeInOut, easeOut, easeSwap, fadeFrame, glideFrame, layerFrame, layerPlan, settledSection, targetCover } from './dock.js';

// ساعة يدوية لـ rAF والمؤقتات: كل إطار تقدّمه الاختبارات بنفسها
let clock, frames, timers;
const tick = (ms) => {
  const end = clock + ms;
  while (clock < end) {
    clock = Math.min(end, clock + 16);
    const due = frames.splice(0);
    for (const f of due) f(clock);
    for (const t of [...timers]) if (t.at <= clock) { timers.delete(t); t.fn(); }
  }
};
beforeEach(() => {
  clock = 0; frames = []; timers = new Set();
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  globalThis.performance = { now: () => clock };
  globalThis.setTimeout = (fn, ms) => { const t = { fn, at: clock + ms }; timers.add(t); return t; };
  globalThis.clearTimeout = (t) => timers.delete(t);
  globalThis.matchMedia = () => ({ matches: false });
  const { document, window } = parseHTML('<html dir="rtl"><body><section id="home"><div id="m"></div><div id="a" hidden></div><div id="c" hidden></div></section></body></html>');
  globalThis.document = document;
  globalThis.CustomEvent = window.CustomEvent;
});
afterEach(() => { delete globalThis.matchMedia; });

const views = () => ({ manga: document.getElementById('m'), anime: document.getElementById('a'), cinema: document.getElementById('c') });
const xOf = (el) => Number(/translate3d\((-?[\d.]+)%/.exec(el.style.transform)?.[1] ?? 0);

describe('layer model', () => {
  it('keeps the fixed order: cinema over anime over manga', () => {
    expect(ORDER).toEqual(['manga', 'anime', 'cinema']);
    expect(adjacent('manga', 1)).toBe('anime');
    expect(adjacent('cinema', 1)).toBeNull();
    expect(adjacent('manga', -1)).toBeNull();
  });

  it('every pair moves in its own direction with its own timing', () => {
    for (const [from, to, up] of [['manga', 'anime', true], ['anime', 'cinema', true], ['manga', 'cinema', true], ['anime', 'manga', false], ['cinema', 'anime', false], ['cinema', 'manga', false]]) {
      const plan = layerPlan(from, to);
      expect(plan.up, `${from}→${to}`).toBe(up);
      expect(plan.duration).toBe(up ? T.enter : T.exit);
      expect(plan.ease).toBe(easeSwap); // الذهاب والرجوع: المدة والمنحنى نفسهما
      expect(T.enter).toBe(T.exit);
      expect(plan.shown).toEqual([from, to]);
    }
  });

  // المالك، 1 يناير 2027: «ليش غيرتم الانتقال بين الأقسام؟». صار الضغط تلاشيًا يومًا واحدًا بلا طلبه، واختباره ثبّته. رجع الانزلاق، ويُثبَّت هنا:
  // الضغط والسحب صورة واحدة. من يبدّلها يبدّل قرار المالك
  it('a tap slides the new layer in over the old one, exactly as the finger drags it', () => {
    const at = (act) => { const v = views(); for (const id of ORDER) v[id].hidden = id !== 'manga'; const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' }); act(layers); const seen = [xOf(v.anime), xOf(v.manga), v.anime.style.opacity, v.manga.querySelector(':scope > .layer-dim').style.opacity]; layers.finish(); document.querySelectorAll('.layer-dim').forEach((n) => n.remove()); return seen; };
    const e = easeSwap(160 / T.enter), tap = at((l) => { l.go('anime'); tick(160); }), drag = at((l) => l.drag('anime', e));
    expect(tap[0]).toBeCloseTo(layerFrame({ manga: 1, anime: e }).anime.x, 1);
    tap.forEach((x, k) => expect(Number(x)).toBeCloseTo(Number(drag[k]), 1));
    expect(Number(tap[2])).toBe(1);
  });
  // المالك، 1 يناير 2027: «في البي سي قفزات حتى ممكن القياسات ما تجيبها». كل إطار في وقته، والمحتوى يقطع 150 بكسل بين إطارين
  it('on a wide screen nothing travels far between two frames, and the two homes change together: no dark moment', () => {
    const width = 1610, step = (frame) => { let most = 0; for (let t = 0; t < T.enter; t += 2) { const x = (ms) => frame({ manga: 1, anime: easeSwap(Math.min(1, ms / T.enter)) }).anime.x * width / 100; most = Math.max(most, Math.abs(x(t + 1000 / 60) - x(t))); } return most; };
    expect(step(layerFrame)).toBeGreaterThan(120);
    expect(step(glideFrame)).toBeLessThan(10);
    for (let c = 0; c <= 1.0001; c += 0.05) { const f = glideFrame({ manga: 1, anime: c }); expect(f.anime.opacity + (1 - f.anime.opacity) * (1 - f.manga.dim)).toBeGreaterThan(0.74); }
    expect(glideFrame({ manga: 1, anime: 0 })).toMatchObject({ manga: { dim: 0, x: 0 }, anime: { opacity: 0 } });
    expect(glideFrame({ manga: 1, anime: 1 })).toMatchObject({ manga: { dim: 1 }, anime: { opacity: 1, x: 0 } });
    const v = views(), layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga', wide: () => true });
    layers.go('anime'); tick(150);
    expect(Math.abs(xOf(v.anime))).toBeLessThan(5);
    expect(Number(v.anime.style.opacity)).toBeGreaterThan(0.1);
    layers.finish();
    layers.drag('cinema', 0.5); // لوح عريض بإصبع: الطبقة تتبعه
    expect(xOf(v.cinema)).toBeCloseTo(-50);
    layers.finish();
  });

  // «خل خيار التلاشي فيه… وأهم شيء بلا أي قفزة، في التلاشي وفي الدرج» (المالك، 1 يناير 2027)
  it('the fade is a choice: both homes change together in place, never through black; the finger still drags the layer', () => {
    for (let c = 0; c <= 1.0001; c += 0.05) { const f = fadeFrame({ manga: 1, anime: c }); expect([f.manga.x, f.anime.x]).toEqual([0, 0]); expect(f.anime.opacity + (1 - f.anime.opacity) * (1 - f.manga.dim)).toBeGreaterThan(0.74); }
    for (const wide of [false, true]) {
      const v = views(); for (const id of ORDER) v[id].hidden = id !== 'manga';
      const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga', wide: () => wide, style: () => 'fade' });
      layers.go('anime'); tick(200);
      const before = Number(v.anime.style.opacity);
      expect([xOf(v.anime), xOf(v.manga)]).toEqual([0, 0]);
      expect(before).toBeGreaterThan(0.1); expect(before).toBeLessThan(0.9);
      layers.go('manga'); tick(16); // غيّر رأيه في منتصفها: يكمل من حيث هو
      expect(Math.abs(Number(v.anime.style.opacity) - before)).toBeLessThan(0.06);
      tick(900);
      expect(layers.section).toBe('manga');
      layers.drag('anime', 0.5);
      expect(xOf(v.anime)).toBeCloseTo(-50);
      layers.finish();
      document.querySelectorAll('.layer-dim').forEach((n) => n.remove());
    }
  });

  it('dragging up: the new layer enters from the left, the current one shifts a little right and dims lightly', () => {
    const half = layerFrame({ manga: 1, anime: 0.5 });
    expect(half.anime.x).toBeCloseTo(-50);
    expect(half.manga.x).toBeCloseTo(SHIFT / 2);
    expect(half.manga.dim).toBeCloseTo(DIM / 2);
    expect(half.anime.edge).toBeUndefined(); // بلا ظل حافة: لا إحساس بطبقتين
    const done = layerFrame({ manga: 1, anime: 1 });
    expect(done.anime.x).toBe(0);
    expect(done.manga.x).toBeCloseTo(SHIFT);
    expect(done.manga.dim).toBeCloseTo(DIM);
    expect(SHIFT).toBeLessThanOrEqual(10);
    expect(DIM).toBeLessThanOrEqual(0.2);
    expect(done.anime.z).toBeGreaterThan(done.manga.z);
  });

  it('going down: the current layer withdraws left and reveals what is under it', () => {
    const start = admit({ cinema: 1 }, 'manga');
    expect(start).toEqual({ cinema: 1, manga: 1 });
    const goal = targetCover(start, 'manga');
    expect(goal).toEqual({ cinema: 0, manga: 1 });
    expect(settledSection(goal)).toBe('manga');
  });

  it('التبديل وأنت نازل: عمق البنر الخارج ثابت طوال الحركة، والداخل بعمقه الذي تركته، ثم يعودان لتمرير الصفحة', () => {
    const v = views();
    const art = document.createElement('div');
    v.manga.append(art);
    const saved = [globalThis.getComputedStyle, globalThis.scrollTo, globalThis.scrollY];
    globalThis.scrollY = 220;
    globalThis.scrollTo = ({ top }) => { globalThis.scrollY = top; };
    // العمق كما يحسبه المتصفح من تمرير الصفحة لحظة القراءة
    globalThis.getComputedStyle = () => ({ transform: `scale(${1 + globalThis.scrollY / 1000})`, opacity: String(1 - globalThis.scrollY / 500), position: 'relative' });
    v.manga.getAnimations = () => [{ timeline: { constructor: { name: 'ScrollTimeline' } }, effect: { target: art } }];
    try {
      const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
      const held = () => [art.style.animation, art.style.transform, art.style.opacity];
      layers.go('anime');
      expect(globalThis.scrollY).toBe(0);
      expect(held()).toEqual(['none', 'scale(1.22)', '0.56']);
      tick(2000);
      expect(art.style.animation || '').toBe('');
      layers.go('manga');
      expect(held()).toEqual(['none', 'scale(1.22)', '0.56']);
      tick(2000);
      expect(globalThis.scrollY).toBe(220);
      expect(art.style.animation || '').toBe('');
    } finally { [globalThis.getComputedStyle, globalThis.scrollTo, globalThis.scrollY] = saved; }
  });

  it('a manga↔cinema jump is one motion: anime is never part of it', () => {
    expect(Object.keys(targetCover(admit({ manga: 1 }, 'cinema'), 'cinema')).sort()).toEqual(['cinema', 'manga']);
    expect(Object.keys(targetCover(admit({ cinema: 1 }, 'manga'), 'manga')).sort()).toEqual(['cinema', 'manga']);
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
    layers.go('cinema');
    for (let i = 0; i < 30; i++) { tick(16); expect(v.anime.hidden).toBe(true); }
    expect(layers.section).toBe('cinema');
    expect(v.manga.hidden).toBe(true);
    expect(v.cinema.hidden).toBe(false);
    expect(v.cinema.style.transform).toBe('');
  });

  it('a new choice mid-motion continues from where the layer is: no jump, no stacking', () => {
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
    layers.go('anime');
    tick(80);
    const before = xOf(v.anime);
    expect(before).toBeLessThan(0);
    expect(before).toBeGreaterThan(-100);
    layers.go('manga');
    tick(16);
    const after = xOf(v.anime);
    expect(Math.abs(after - before)).toBeLessThan(12); // يكمل من موضعه
    expect(after).toBeLessThan(before); // ويرجع يسارًا
    tick(600);
    expect(layers.section).toBe('manga');
    expect(v.anime.hidden).toBe(true);
    expect(document.querySelectorAll('.layer-dim').length).toBe(0);
    expect(document.getElementById('home').classList.contains('layering')).toBe(false);
  });

  // صورة المالك (31 ديسمبر 2026، 6:39): الترويسة «MANGA» والرئيسية سوداء كلها خلف المبدّل
  it('the shown section is never prepared as an absent one, even when a section change was not reported to the layers', () => {
    const host = document.getElementById('home'), v = views();
    const layers = createLayers({ views: v, host, current: 'anime' }); // الظاهر المانجا، والنموذج يظنه الأنمي
    layers.prepare();
    expect(v.manga.classList.contains('layer-standby')).toBe(false);
    expect(v.anime.classList.contains('layer-standby')).toBe(true);
    layers.unprepare();
    layers.go('anime');
    tick(600);
    expect([layers.section, v.anime.hidden, v.manga.hidden]).toEqual(['anime', false, true]);
  });

  it('a prepared section is transparent, not hidden, so screen readers are told to skip it until it is shown', () => {
    const host = document.getElementById('home'), v = views();
    const layers = createLayers({ views: v, host, current: 'manga' });
    layers.prepare();
    expect(v.anime.getAttribute('aria-hidden')).toBe('true');
    expect(v.cinema.getAttribute('aria-hidden')).toBe('true');
    expect(v.manga.hasAttribute('aria-hidden')).toBe(false);
    layers.go('anime');
    expect(v.anime.hasAttribute('aria-hidden')).toBe(false);
    tick(600);
    expect(layers.section).toBe('anime');
    for (const id of ['manga', 'anime', 'cinema']) expect(v[id].hasAttribute('aria-hidden')).toBe(false);
    layers.prepare();
    layers.unprepare();
    for (const id of ['manga', 'anime', 'cinema']) expect(v[id].hasAttribute('aria-hidden')).toBe(false);
  });

  it.each(['fixed', 'sticky'])('%s cinema header does not leak a 440px page scroll into --layer-top', (position) => {
    const host = document.getElementById('home'), v = views();
    const header = document.createElement('header');
    header.className = 'header';
    host.prepend(header);
    host.getBoundingClientRect = () => ({ top: -440, bottom: 1080, height: 1520 });
    header.getBoundingClientRect = () => ({ top: 0, bottom: 64, height: 64 });
    const style = globalThis.getComputedStyle;
    const originalScrollTo = globalThis.scrollTo;
    const originalScrollY = globalThis.scrollY;
    const originalInnerHeight = globalThis.innerHeight;
    globalThis.getComputedStyle = el => ({ position: el === header ? position : 'static' });
    globalThis.scrollY = 440;
    globalThis.innerHeight = 844;
    globalThis.scrollTo = ({ top }) => { globalThis.scrollY = top; };
    v.cinema.hidden = false;
    v.manga.hidden = true;
    try {
      const layers = createLayers({ views: v, host, current: 'cinema' });
      layers.go('manga');
      expect(host.style.getPropertyValue('--layer-top')).toBe('64px');
      expect(v.cinema.scrollTop).toBe(440);
      tick(600);
      expect(layers.section).toBe('manga');
      expect(host.style.getPropertyValue('--layer-top')).toBe('');
    } finally {
      if (style === undefined) delete globalThis.getComputedStyle;
      else globalThis.getComputedStyle = style;
      if (originalScrollTo === undefined) delete globalThis.scrollTo;
      else globalThis.scrollTo = originalScrollTo;
      if (originalScrollY === undefined) delete globalThis.scrollY;
      else globalThis.scrollY = originalScrollY;
      if (originalInnerHeight === undefined) delete globalThis.innerHeight;
      else globalThis.innerHeight = originalInnerHeight;
    }
  });

  // بلاغ المالك (30 ديسمبر 2026): «تطلع كلمة فانتارا فوق جزء من الثانية وأنا نازل… أبي تبديل سلس مهما كان نازل قسم ومرتفع قسم»
  it('الترويسة مع صفحتها وحدها: ثابتة حين يكون القسمان في الأعلى، ولا تومض أبدًا وأنت نازل', () => {
    const host = document.getElementById('home'), v = views();
    const header = document.createElement('header'); header.className = 'header';
    host.prepend(header);
    const originalScrollTo = globalThis.scrollTo, originalScrollY = globalThis.scrollY;
    globalThis.scrollTo = ({ top }) => { globalThis.scrollY = top; };
    globalThis.scrollY = 0;
    /** ظهور الترويسة في كل إطار من التبديل. */
    const during = (id) => { layers.go(id); const seen = [header.style.opacity]; for (let i = 0; i < 30 && layers.moving; i++) { tick(16); seen.push(header.style.opacity); } tick(200); return seen.filter((x) => x !== '').map(Number); };
    let layers;
    try {
      layers = createLayers({ views: v, host, current: 'manga' });
      expect(Math.min(...during('anime'))).toBe(1); // أعلى إلى أعلى: لا تخفت لحظة
      globalThis.scrollY = 310;
      const enter = during('manga'); // نازل إلى أعلى: مخفية من أول إطار ثم تدخل مرة واحدة
      expect(enter[0]).toBe(0);
      expect(enter).toEqual([...enter].sort((a, b) => a - b));
      const leave = during('anime'); // أعلى إلى نازل: تخرج مرة واحدة ولا تعود
      expect(leave[0]).toBe(1);
      expect(leave).toEqual([...leave].sort((a, b) => b - a));
      expect(leave.at(-1)).toBe(0);
      expect(globalThis.scrollY).toBe(310);
      during('cinema'); globalThis.scrollY = 250;
      expect(Math.max(...during('anime'))).toBe(0); // نازل إلى نازل: لا تظهر في أي إطار
      expect(globalThis.scrollY).toBe(310);
      expect([header.style.opacity, header.style.transform]).toEqual(['', '']);
    } finally {
      if (originalScrollTo === undefined) delete globalThis.scrollTo; else globalThis.scrollTo = originalScrollTo;
      if (originalScrollY === undefined) delete globalThis.scrollY; else globalThis.scrollY = originalScrollY;
    }
  });

  it('preserves the old uninterrupted header across all six top-to-top section directions', () => {
    const host = document.getElementById('home'), v = views();
    const header = document.createElement('header');
    header.className = 'header';
    const brand = document.createElement('div');
    brand.className = 'brand-lockup';
    header.append(brand);
    host.prepend(header);
    const originalY = globalThis.scrollY;
    const originalScrollTo = globalThis.scrollTo;
    globalThis.scrollY = 0;
    globalThis.scrollTo = ({ top }) => { globalThis.scrollY = top; };
    try {
      for (const from of ORDER) for (const to of ORDER) {
        if (from === to) continue;
        for (const [id, view] of Object.entries(v)) view.hidden = id !== from;
        const layers = createLayers({ views: v, host, current: from });
        layers.go(to);
        expect(host.classList.contains('layering'), from + ' → ' + to).toBe(true);
        expect(host.classList.contains('header-scroll-fade'), from + ' → ' + to).toBe(false);
        tick(170);
        expect(brand.style.opacity, from + ' → ' + to).toBe('');
        tick(480);
        expect(layers.section, from + ' → ' + to).toBe(to);
        expect(host.classList.contains('header-scroll-fade')).toBe(false);
        expect(brand.style.opacity).toBe('');
      }
    } finally {
      if (originalY === undefined) delete globalThis.scrollY;
      else globalThis.scrollY = originalY;
      if (originalScrollTo === undefined) delete globalThis.scrollTo;
      else globalThis.scrollTo = originalScrollTo;
    }
  });

  it('each section keeps its own reading position across switches', () => {
    const v = views();
    let y = 0;
    globalThis.scrollTo = (o) => (y = o.top, globalThis.scrollY = o.top);
    try {
      const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
      globalThis.scrollY = 900;
      layers.go('anime');
      tick(800);
      expect(layers.section).toBe('anime');
      expect(y).toBe(0); // الأنمي لم يُقرأ بعد: من أعلاه
      globalThis.scrollY = 400;
      layers.go('manga');
      expect(v.manga.scrollTop).toBe(900); // يدخل بموضعه أثناء الحركة لا بعدها
      tick(800);
      expect(y).toBe(900);
      layers.go('anime');
      tick(800);
      expect(y).toBe(400);
    } finally { delete globalThis.scrollY; delete globalThis.scrollTo; }
  });

  it('returning to the same section restores the reader to where they were', () => {
    const v = views();
    let y = 1500;
    globalThis.scrollY = 1500;
    globalThis.scrollTo = (o) => (y = o.top);
    try {
      const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
      layers.drag('anime', 0.2);
      expect(y).toBe(0);
      layers.release(false);
      tick(800);
      expect(layers.section).toBe('manga');
      expect(y).toBe(1500);
    } finally { delete globalThis.scrollY; delete globalThis.scrollTo; }
  });

  it('finishes even if animation frames stop (WebView paused)', () => {
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
    globalThis.requestAnimationFrame = () => {};
    layers.go('anime');
    tick(T.enter + 200);
    expect(layers.section).toBe('anime');
    expect(v.manga.hidden).toBe(true);
  });

  it('reduced motion switches sections instantly: no fade, no waiting', () => {
    globalThis.matchMedia = () => ({ matches: true });
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
    layers.go('cinema'); // بلا أي tick
    expect(layers.section).toBe('cinema');
    expect(layers.moving).toBe(false);
    expect(v.cinema.hidden).toBe(false);
    expect(v.manga.hidden).toBe(true);
    expect(v.cinema.style.opacity).toBe('');
  });
  it('a released drag below the threshold snaps back to the section it started from', () => {
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'anime' });
    v.anime.hidden = false; v.manga.hidden = true;
    layers.drag('cinema', 0.2);
    expect(xOf(v.cinema)).toBeCloseTo(-80);
    layers.release(false);
    tick(600);
    expect(layers.section).toBe('anime');
    expect(v.cinema.hidden).toBe(true);
  });
});

describe('subpages are the current layer in the existing section transition', () => {
  for (const from of ORDER) for (const to of ORDER.filter(id => id !== from)) {
    it(`${from} subpage → ${to} has exactly the Home layer frames`, () => {
      const v = views(), host = document.getElementById('home');
      const leave = document.createElement('section');
      leave.className = 'page active'; leave.scrollTop = 16;
      document.body.append(leave);
      const controller = createLayers({ views: v, host, current: from });
      controller.go(to, { outgoing: leave, scrollY: 640 });
      expect(leave.classList.contains('page-leaving')).toBe(true);
      expect(leave.dataset.home).toBe(from);
      expect(leave.scrollTop).toBe(640);
      tick(160);
      const up = ORDER.indexOf(to) > ORDER.indexOf(from);
      const e = easeSwap(160 / T.enter);
      const expected = layerFrame({ [from]: 1 - (up ? 0 : e), [to]: up ? e : 1 });
      expect(xOf(leave)).toBeCloseTo(expected[from].x, 2);
      expect(xOf(host)).toBeCloseTo(expected[to].x, 2);
      expect(leave.style.zIndex).toBe(String(expected[from].z));
      expect(host.style.zIndex).toBe(String(expected[to].z));
      tick(800);
      expect(controller.section).toBe(to);
      expect(leave.classList.contains('page-leaving')).toBe(false);
      expect(leave.scrollTop).toBe(16);
      expect(leave.dataset.home).toBeUndefined();
      expect(host.style.transform).toBe('');
    });
  }
  it('coalesces rapid choices during the outgoing page without snapping it away', () => {
    const v = views(), host = document.getElementById('home');
    const leave = document.createElement('section'); document.body.append(leave);
    const controller = createLayers({views:v, host, current:'manga'});
    controller.go('cinema', {outgoing:leave}); tick(96);
    const before = xOf(leave);
    controller.go('anime'); controller.go('manga');
    expect(xOf(leave)).toBe(before);
    expect(leave.classList.contains('page-leaving')).toBe(true);
    tick(1600);
    expect(controller.section).toBe('manga');
    expect(document.querySelector('.page-leaving')).toBeNull();
  });
  it('a third-section drag during departure waits for release and never dereferences a missing layer', () => {
    const v=views(), host=document.getElementById('home'), leave=document.createElement('section');
    document.body.append(leave);
    const controller=createLayers({views:v,host,current:'manga'});
    controller.go('anime',{outgoing:leave}); tick(80);
    expect(()=>controller.drag('cinema',0.4)).not.toThrow();
    tick(800); // transition can finish while the finger is still down
    expect(controller.moving).toBe(true);
    controller.release(true);tick(800);
    expect(controller.section).toBe('cinema');
    expect(v.cinema.hidden).toBe(false);
    expect(document.querySelector('.page-leaving')).toBeNull();
  });
  it('canceling a drag or leaving the page discards deferred section choices', () => {
    const v=views(), host=document.getElementById('home'), leave=document.createElement('section');
    document.body.append(leave);
    const controller=createLayers({views:v,host,current:'manga'});
    controller.go('anime',{outgoing:leave}); tick(80);
    controller.drag('cinema',0.4);controller.release(false);
    controller.go('cinema');controller.finish();tick(1200);
    expect(controller.section).toBe('anime');expect(controller.moving).toBe(false);
  });
  it('reduced motion settles immediately and leaves no viewport or scroll overrides', () => {
    const v=views(), host=document.getElementById('home'), leave=document.createElement('section');
    document.body.append(leave);
    const controller=createLayers({views:v,host,current:'anime',reduced:()=>true});
    controller.go('cinema',{outgoing:leave,scrollY:600});
    expect(controller.section).toBe('cinema');
    expect(controller.moving).toBe(false);
    expect(leave.classList.contains('page-leaving')).toBe(false);
    expect(host.classList.contains('section-page-layer')).toBe(false);
  });
});

describe('smoothness: compositor-only motion', () => {
  const capture = (els) => {
    const calls = [];
    for (const el of els) el.animate = (keys, opts) => { calls.push({ el, keys, opts }); return { cancel() {}, set onfinish(f) { this.f = f; } }; };
    return calls;
  };
  it('section layers hand transform/opacity keyframes to the compositor, nothing that needs layout', () => {
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
    layers.prepare(); // ينشئ لا شيء متحركًا
    // عناصر التعتيم والظل تُنشأ عند التركيب: اعترض animate على النموذج كله
    const calls = [];
    const proto = Object.getPrototypeOf(v.manga);
    proto.animate = function (keys, opts) { calls.push({ el: this, keys, opts }); return { cancel() {}, set onfinish(f) {} }; };
    try {
      layers.go('anime');
      expect(calls.length).toBeGreaterThan(0);
      for (const c of calls) {
        for (const k of c.keys) for (const prop of Object.keys(k)) expect(['transform', 'opacity', 'offset']).toContain(prop);
        expect(c.opts.fill).toBe('both');
        expect(c.opts.easing).toMatch(/cubic-bezier/);
      }
      expect(calls.some((c) => c.el === v.anime)).toBe(true);
      expect(calls.some((c) => c.el === v.manga)).toBe(true);
      expect(calls.some((c) => c.el === v.cinema)).toBe(false); // القفز لا يلمس غير الطرفين
      tick(T.enter + 200); // المهلة الاحتياطية تنهي الحركة إن لم يصل onfinish
      expect(layers.section).toBe('anime');
    } finally { delete proto.animate; }
  });
  // رحلة المحاكي (23 ديسمبر): التحديد ابتعد 3.4px عن زره. جوال مشغول يبدأ الحركة متأخرة عن إنشائها، والمهلة كانت من الساعة
  const late = (proto, delay, frozenAt = Infinity) => {
    proto.animate = function () {
      const born = clock; let end;
      const a = { cancel() { a.dead = true; }, set onfinish(f) { end = f; }, get onfinish() { return end; },
        get currentTime() { return Math.min(frozenAt, Math.max(0, clock - born - delay)); } };
      return a;
    };
  };
  it('حركة بدأت متأخرة تكمل إلى آخرها: المهلة الاحتياطية لا تقطعها في منتصفها', () => {
    const v = views(), proto = Object.getPrototypeOf(v.manga);
    late(proto, 300);
    try {
      const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
      layers.go('anime');
      tick(T.enter + 200);
      expect(layers.moving).toBe(true); // بقي منها 100ms على الشاشة
      tick(300);
      expect(layers.moving).toBe(false);
      expect(layers.section).toBe('anime');
    } finally { delete proto.animate; }
  });
  it('مؤقت متوقف لا يترك حركة معلّقة', () => {
    const v = views(), proto = Object.getPrototypeOf(v.manga);
    late(proto, 0, 40);
    try {
      const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
      layers.go('anime');
      tick(2 * T.enter + 400);
      expect(layers.moving).toBe(false);
      expect(layers.section).toBe('anime');
    } finally { delete proto.animate; }
  });
  it('opening the switcher prepares the other sections laid out but invisible, and closing without a choice releases them', () => {
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
    layers.prepare();
    expect(v.anime.hidden).toBe(true); // بقية الكود تراها مخفية (البانر لا يدور خلفها)
    expect(v.anime.classList.contains('layer-standby')).toBe(true); // وCSS يخطّطها جاهزة
    expect(v.manga.classList.contains('layer-standby')).toBe(false);
    layers.unprepare();
    expect(v.anime.hidden).toBe(true);
    expect(v.anime.classList.contains('layer-standby')).toBe(false);
    expect(document.getElementById('home').classList.contains('layer-ready')).toBe(false);
  });
  it('a prepared section enters without leaving the others standing by', () => {
    const v = views();
    const layers = createLayers({ views: v, host: document.getElementById('home'), current: 'manga' });
    layers.prepare();
    layers.go('cinema');
    expect(v.anime.hidden).toBe(true);
    expect(v.cinema.classList.contains('layer-standby')).toBe(false);
    tick(600);
    expect(layers.section).toBe('cinema');
  });
});

describe('glass bead physics', () => {
  it('settles exactly on the target with only a small overshoot, in well under half a second', () => {
    const path = springPath(300, 0, 40);
    const end = path[path.length - 1];
    expect(end.x).toBe(40);
    expect(end.v).toBe(0);
    expect(end.t).toBeLessThan(560);
    const overshoot = Math.max(0, ...path.map((p) => 40 - p.x));
    expect(overshoot).toBeGreaterThan(0); // حيّة: تتجاوز قليلًا وترجع
    expect(overshoot).toBeLessThan(8); // بلا اهتزاز مبالغ فيه
  });
  it('a new tap mid-flight continues from the current position and speed (no jump, no stop)', () => {
    const first = springPath(300, 0, 40);
    const mid = sampleAt(first, 90);
    expect(mid.x).toBeLessThan(300);
    expect(mid.x).toBeGreaterThan(40);
    expect(mid.v).toBeLessThan(0); // متجهة يسارًا
    const second = springPath(mid.x, mid.v, 240);
    expect(second[0].x).toBe(mid.x);
    expect(second[0].v).toBe(mid.v); // السرعة نفسها: الانعطاف ناعم
    expect(second[second.length - 1].x).toBe(240);
  });
  it('a throw carries its release velocity', () => {
    const still = springPath(100, 0, 200);
    const thrown = springPath(100, 2, 200);
    expect(sampleAt(thrown, 40).x).toBeGreaterThan(sampleAt(still, 40).x);
  });
  it('stretches along its motion with its speed and keeps its volume', () => {
    expect(stretchOf(0)).toEqual({ sx: 1, sy: 1 });
    const fast = stretchOf(2);
    expect(fast.sx).toBeGreaterThan(1.2);
    expect(fast.sx).toBeLessThanOrEqual(1.42);
    expect(fast.sx * fast.sy * fast.sy).toBeCloseTo(1); // sx·sy² ثابت تقريبًا
    expect(stretchOf(-2)).toEqual(fast);
  });
});


describe('split floating navigation', () => {
  // ثلاث كبسولات بعرض 336: اليمنى 224–336 (الرئيسية واكتشف)، الوسطى، اليسرى 0–112
  const rect = (left, width, top = 700, height = 58) => () => ({ left, width, top, height, right: left + width, bottom: top + height, x: left, y: top });
  const mount = (current = 'anime') => {
    const navBtn = (page) => `<button class="nav" data-page="${page}"></button>`;
    const opt = (id) => `<button class="dock-opt" data-arg="${id}" tabindex="-1" inert aria-hidden="true"></button>`;
    document.body.innerHTML = `<div id="scrim" hidden></div><nav class="dock" id="bar">` +
      `<div class="dock-cap dock-cap--nav" id="capR"><div class="cap-body"><span class="cap-ind"></span>${navBtn('home')}${navBtn('discover')}</div>${opt('manga')}</div>` +
      `<div class="dock-cap dock-cap--switch"><button class="dock-switch" aria-expanded="false"><span class="dock-sq" data-arg="manga"></span><span class="dock-sq" data-arg="anime"></span><span class="dock-sq" data-arg="cinema"></span></button>${opt('anime')}</div>` +
      `<div class="dock-cap dock-cap--nav" id="capL"><div class="cap-body"><span class="cap-ind"></span>${navBtn('library')}${navBtn('majlis')}</div>${opt('cinema')}</div></nav>`;
    const $ = (s) => document.querySelector(s);
    $('#bar').getBoundingClientRect = rect(0, 336);
    $('#capR').getBoundingClientRect = rect(224, 112);
    $('#capL').getBoundingClientRect = rect(0, 112);
    $('[data-page="home"]').getBoundingClientRect = rect(280, 56);
    $('[data-page="discover"]').getBoundingClientRect = rect(224, 56);
    $('[data-page="library"]').getBoundingClientRect = rect(56, 56);
    $('[data-page="majlis"]').getBoundingClientRect = rect(0, 56);
    const calls = [];
    for (const ind of document.querySelectorAll('.cap-ind')) ind.animate = (keys, opts) => (calls.push({ ind, keys, opts }), { cancel() {} });
    const dock = createDock({ bar: $('#bar'), scrim: $('#scrim'), current });
    return { dock, calls, $, indR: $('#capR .cap-ind'), indL: $('#capL .cap-ind') };
  };
  const xOfInd = (el) => Number(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)?.[1]) + 20;

  it('inside one capsule the circle slides as one piece from the old button to the new one', () => {
    const { dock, calls, indR, indL } = mount();
    dock.activate('home');
    expect(xOfInd(indR)).toBeCloseTo(84);
    expect(indR.style.opacity).toBe('1');
    expect(indL.style.opacity).toBe('0');
    calls.length = 0;
    dock.activate('discover');
    expect(calls).toHaveLength(1); // حركة واحدة: انزلاق، لا اختفاء وظهور
    expect(calls[0].ind).toBe(indR);
    const xs = calls[0].keys.map((k) => Number(/translate3d\((-?[\d.]+)px/.exec(k.transform)[1]) + 20);
    expect(xs[0]).toBeCloseTo(84);
    expect(xs[xs.length - 1]).toBeCloseTo(28);
    expect(Math.min(...xs)).toBeGreaterThan(28 - 8); // لا يغادر كبسولته ولا يرتد كثيرًا
    expect(xOfInd(indR)).toBeCloseTo(28);
  });

  it('توحيد المحتوى: شريط واحد ومؤشر واحد ينزلق مباشرة من اكتشف إلى الأصدقاء، بلا اختفاء وظهور', () => {
    const { dock, calls } = mount();
    const bar = document.querySelector('#bar');
    const wrap = document.createElement('div');
    wrap.dataset.content = 'unified';
    document.body.append(wrap);
    wrap.append(bar);
    const ind = bar.querySelector(':scope > .dock-ind');
    expect(ind).toBeTruthy();
    const barCalls = [];
    ind.animate = (keys, opts) => (barCalls.push({ keys, opts }), { cancel() {} });
    dock.activate('discover');
    expect(xOfInd(ind)).toBeCloseTo(252); // مركز اكتشف على مستوى الشريط كله
    expect(ind.style.opacity).toBe('1');
    calls.length = 0;
    dock.activate('majlis');
    expect(calls).toHaveLength(0); // مؤشرات الكبسولات لا تتحرك
    expect(barCalls).toHaveLength(1);
    const xs = barCalls[0].keys.map((k) => Number(/translate3d\((-?[\d.]+)px/.exec(k.transform)[1]) + 20);
    expect(xs[0]).toBeCloseTo(252);
    expect(xs.at(-1)).toBeCloseTo(28);
    expect(barCalls[0].keys.every((k) => k.opacity == null)).toBe(true); // انزلاق لا تلاشٍ
    for (const c of document.querySelectorAll('.cap-ind')) expect(c.style.opacity).toBe('0');
    expect(xOfInd(ind)).toBeCloseTo(28);
  });

  it('between capsules the old circle shrinks in place and the new one grows in place, overlapping in time', () => {
    const { dock, calls, indR, indL } = mount();
    dock.activate('discover');
    calls.length = 0;
    dock.activate('majlis');
    const shrink = calls.find((c) => c.ind === indR);
    const grow = calls.find((c) => c.ind === indL);
    expect(shrink.keys.at(-1).opacity).toBe(0);
    expect(shrink.keys.at(-1).transform).toContain('scale(0.4');
    expect(grow.keys[0].opacity).toBe(0);
    expect(grow.keys.at(-1).opacity).toBe(1);
    // كل دائرة في مكانها: لا مسار بين الكبسولتين
    for (const k of shrink.keys) expect(Number(/translate3d\((-?[\d.]+)px/.exec(k.transform)[1]) + 20).toBeCloseTo(28);
    for (const k of grow.keys) expect(Number(/translate3d\((-?[\d.]+)px/.exec(k.transform)[1]) + 20).toBeCloseTo(28);
    // الكبر يبدأ قبل نهاية الانكماش: حركة واحدة منتقلة
    expect(grow.opts.delay).toBeLessThan(shrink.opts.duration);
    expect(indR.style.opacity).toBe('0');
    expect(indL.style.opacity).toBe('1');
  });

  it('opening the switcher turns the three capsules into sections, layers opening outward from the middle', () => {
    const { dock, $ } = mount();
    dock.open();
    tick(60); // منتصف الحركة (بلا Web Animations: بالمؤقت)
    const tx = (id) => Number(/translate3d\((-?[\d.]+)%/.exec($(`.dock-opt[data-arg="${id}"]`).style.transform)?.[1] ?? 0);
    expect(tx('manga')).toBeLessThan(0); // مانجا تأتي من اليسار نحو اليمين
    expect(tx('cinema')).toBeGreaterThan(0); // سينما من اليمين نحو اليسار
    expect($('.dock-opt[data-arg="anime"]').style.transform).toContain('scale'); // أنمي تحل محل المربعات
    tick(600);
    expect(tx('manga')).toBeCloseTo(0);
    expect($('.dock-switch').getAttribute('aria-expanded')).toBe('true');
    expect([...document.querySelectorAll('.cap-body')].every((b) => b.hasAttribute('inert'))).toBe(true);
    expect($('.dock-opt[data-arg="anime"]').hasAttribute('inert')).toBe(false);
    expect($('.dock-opt[data-arg="anime"]').classList.contains('current')).toBe(true);
    expect($('.dock-opt[data-arg="anime"]').getAttribute('tabindex')).toBe('0');
    dock.close();
    expect($('#scrim').style.pointerEvents).toBe('none'); // الإغلاق يوقف لمس الستار فورًا
    tick(600);
    expect($('#scrim').hidden).toBe(true);
    expect($('.cap-body').hasAttribute('inert')).toBe(false);
    expect($('.dock-opt[data-arg="manga"]').hasAttribute('inert')).toBe(true);
    expect($('.dock-opt[data-arg="manga"]').style.transform).toBe('');
    expect($('#bar').hasAttribute('inert')).toBe(false); // الشريط نفسه لا يتعطل بعد الإغلاق أبدًا
    expect($('.dock-switch').hasAttribute('inert')).toBe(false);
  });

  it('with animation off everything changes instantly: no motion, no waiting', () => {
    globalThis.matchMedia = () => ({ matches: true });
    const { dock, calls, $, indR, indL } = mount();
    dock.activate('home');
    dock.activate('discover');
    dock.activate('library');
    expect(calls).toHaveLength(0);
    expect(indR.style.opacity).toBe('0');
    expect(indL.style.opacity).toBe('1');
    expect(xOfInd(indL)).toBeCloseTo(84);
    dock.open(); // بلا أي tick
    expect(Number($('#scrim').style.opacity)).toBe(1);
    expect(Number($('.dock-opt[data-arg="manga"]').style.opacity)).toBe(1);
    dock.close();
    expect($('#scrim').hidden).toBe(true);
  });

  it('the app setting turns animation off as well as the system one', () => {
    document.documentElement.dataset.motion = 'off';
    try {
      const { dock, calls } = mount();
      dock.activate('home');
      dock.activate('discover');
      expect(calls).toHaveLength(0);
    } finally { delete document.documentElement.dataset.motion; }
  });

  it('rapid taps follow the last choice without stacking motions', () => {
    const { dock, indR, indL } = mount();
    dock.activate('home');
    for (const p of ['discover', 'majlis', 'library', 'home', 'majlis']) dock.activate(p);
    expect(indL.style.opacity).toBe('1');
    expect(indR.style.opacity).toBe('0');
    expect(xOfInd(indL)).toBeCloseTo(28);
  });

  // فتح عمل من صفحة نازلة: الصفحة تعود لأعلاها، فكان الشريط يتوسّع من جديد وهو يغيب (17 حركة معًا، 31 ديسمبر 2026)
  it('a bar that is leaving with its page keeps the shape it had, and comes back clear', () => {
    const { dock, $ } = mount();
    dock.activate('home');
    tick(900); // انتهت مهلة الاستقرار بعد التنقل
    for (const y of [40, 80, 120, 200]) dock.scrolled(y);
    expect($('#bar').classList.contains('d-compact')).toBe(true);
    $('#bar').inert = true; // dockOut
    dock.scrolled(0);
    expect($('#bar').classList.contains('d-compact')).toBe(true);
    $('#bar').inert = false; $('#bar').hidden = true; // غاب (shell.js: onComplete)
    dock.activate('detail');
    expect($('#bar').classList.contains('d-compact')).toBe(false);
  });

  it('a drag interrupted by the system neither navigates nor swallows the next tap', () => {
    const navigated = [];
    const m = mount();
    const bar = m.$('#bar');
    const dock2 = m.dock;
    dock2.activate('library');
    const E = m.$('#bar').ownerDocument.defaultView.Event;
    const ev = (type, x) => { const e = new E(type, { bubbles: true }); for (const [k, v] of Object.entries({ pointerId: 1, clientX: x, clientY: 720, button: 0 })) Object.defineProperty(e, k, { value: v }); return e; };
    m.$('#capL').dispatchEvent(ev('pointerdown', 84));
    bar.dispatchEvent(ev('pointermove', 60));
    bar.dispatchEvent(ev('pointercancel', 60));
    let swallowed = true;
    const probe = m.$('[data-page="majlis"]');
    probe.addEventListener('click', () => (swallowed = false));
    probe.dispatchEvent(new E('click', { bubbles: true, cancelable: true }));
    expect(swallowed).toBe(false);
    expect(navigated).toEqual([]);
  });

  it('a new section updates the marks without opening', () => {
    const { dock, $ } = mount();
    dock.setSection('cinema');
    expect($('.dock-opt[data-arg="cinema"]').classList.contains('current')).toBe(true);
    expect($('.dock-sq[data-arg="cinema"]').classList.contains('current')).toBe(true);
    expect($('.dock-switch').getAttribute('aria-label')).toContain('سينما');
    expect(dock.isOpen()).toBe(false);
  });
});

describe('approved navigation markup', () => {
  it('has the four real routes and three colored section glyphs, in reference order', async () => {
    const { SHELL_HTML } = await import('./markup.js');
    const { document: doc } = parseHTML(SHELL_HTML);
    const bar = doc.querySelector('#bottomNav');
    expect(bar.classList.contains('brand-dock')).toBe(true);
    expect([...bar.querySelectorAll('.nav')].map(n=>n.dataset.page)).toEqual(['home','search','library','settings']);
    expect([...bar.querySelectorAll('.dock-opt')].map(n=>n.dataset.arg)).toEqual(['manga','anime','cinema']);
    expect(bar.querySelectorAll('.dock-section-icon svg path').length).toBe(3);
    expect(doc.querySelector('#drawerFooter')).not.toBeNull();
  });
});

describe('destroy', () => {
  it('leaves nothing on the window or the document, so an old shell can be freed after an account switch', () => {
    const live = new Set();
    const track = (name, target) => {
      const { addEventListener: on, removeEventListener: off } = target;
      target.addEventListener = (type, fn) => { live.add(`${name} ${type}`); return on?.call(target, type, fn); };
      target.removeEventListener = (type, fn) => { live.delete(`${name} ${type}`); return off?.call(target, type, fn); };
      return () => { target.addEventListener = on; target.removeEventListener = off; };
    };
    document.body.innerHTML = '<div id="s"></div><nav id="b"><button class="nav" data-page="home"></button><button class="dock-switch"><span class="dock-sq" data-arg="manga"></span></button><button class="dock-opt" data-arg="manga"></button></nav>';
    let observed = 0;
    const before = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class { observe() { observed += 1; } disconnect() { observed -= 1; } };
    const restore = [track('window', globalThis), track('document', document)];
    try {
      const dock = createDock({ bar: document.getElementById('b'), scrim: document.getElementById('s'), current: 'manga' });
      expect(live.size).toBeGreaterThan(0);
      dock.destroy();
      expect([...live]).toEqual([]);
      expect(observed).toBe(0);
    } finally { for (const f of restore) f(); globalThis.ResizeObserver = before; }
  });
});

it('تبديل القسم من بطاقة عمل يحفظ ألوانها دفعة واحدة بلا قراءة تعيد التخطيط بعد كل لون', () => {
  const before = globalThis.getComputedStyle, leave = document.createElement('section');
  document.body.append(leave);
  const reads = [];
  const colors = ['--brand', '--ink', '--surface'];
  globalThis.getComputedStyle = () => Object.assign([...colors], {
    backgroundColor: 'black',
    getPropertyValue: () => { reads.push(leave.style.getPropertyValue('--brand')); return 'red'; },
  });
  try {
    const layers = createLayers({ views: views(), host: document.getElementById('home'), current: 'manga' });
    layers.go('anime', { outgoing: leave });
    expect(leave.style.getPropertyValue('--surface')).toBe('red');
    expect(reads.filter(Boolean)).toEqual([]);
    layers.finish();
  } finally { globalThis.getComputedStyle = before; }
});
