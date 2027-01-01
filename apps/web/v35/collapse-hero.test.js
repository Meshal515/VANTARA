import { describe, expect, it } from 'vitest';
import { collapseProgress, heroFrame } from './collapse-hero.js';

describe('البطل وهو ينطوي', () => {
  it('النسبة من 0 إلى 1 حتى يبلغ البطل الترويسة', () => {
    expect(collapseProgress(0, 460, 60)).toBe(0);
    expect(collapseProgress(200, 460, 60)).toBe(0.5);
    expect(collapseProgress(900, 460, 60)).toBe(1);
    expect(collapseProgress(-40, 460, 60)).toBe(0);
  });
  it('طبقتان بسرعتين: الخلفية أبطأ من الصفحة، والشعار يسبقها ويخفت، والترويسة تُطوى قرب النهاية', () => {
    const a = heroFrame(100, 0.2);
    expect(a.bg).toContain('translate3d(0, 50.0px, 0)');
    expect(a.head).toContain('translate3d(0, -18.0px, 0)');
    expect(a.headOpacity).toBe(1);
    expect(a.collapsed).toBe(false);
    const b = heroFrame(400, 1);
    // العمق: الخلفية تغوص (تكبر) والشعار ينحني للخلف بمنظور
    expect(b.bg).toContain('scale(1.1200)');
    expect(b.head).toContain('perspective(800px)');
    expect(b.head).toContain('rotateX(14.00deg)');
    expect(b.headOpacity).toBe(0);
    expect(b.collapsed).toBe(true);
  });
  it('تقليل الحركة: الطيّ وحده بلا انزلاق', () => {
    const f = heroFrame(400, 1, { still: true });
    expect(f.bg).toBeNull();
    expect(f.head).toBeNull();
    expect(f.collapsed).toBe(true);
  });
});

describe('العمق المربوط بالتمرير في CSS', () => {
  it('لا يكتب transform على عنصر يحرّكه CSS (كانت الكتابة المتأخرة إطارًا سبب اهتزاز البنر)، ويبقى طيّ الترويسة', async () => {
    const { bindCollapsingHero } = await import('./collapse-hero.js');
    const g = globalThis;
    const saved = { window: g.window, getComputedStyle: g.getComputedStyle, requestAnimationFrame: g.requestAnimationFrame };
    const node = (anim) => ({ style: {}, isConnected: true, offsetHeight: 460, classList: { toggle() {} }, anim });
    const bg = node('aw-bg-depth'), head = node('aw-head-depth'), hero = node('none'), bar = node('none');
    const toggled = [];
    bar.offsetHeight = 60; bar.classList = { toggle: (c, on) => toggled.push([c, on]) };
    g.window = { scrollY: 400, addEventListener() {}, removeEventListener() {} };
    g.getComputedStyle = (n) => ({ animationName: n.anim });
    g.requestAnimationFrame = (f) => f();
    try {
      bindCollapsingHero({ hero, bar, bg, head, active: () => true });
      expect(bg.style.transform).toBeUndefined();
      expect(head.style.transform).toBeUndefined();
      expect(toggled.at(-1)).toEqual(['collapsed', true]);
      // محرك بلا خط زمني للتمرير: يبقى المسار القديم
      const bg2 = node('none');
      bindCollapsingHero({ hero, bar, bg: bg2, head: null, active: () => true });
      expect(bg2.style.transform).toContain('translate3d(0, 200.0px, 0)');
    } finally { Object.assign(g, saved); }
  });
});

/** شاشة بلا متصفح: تمرير وإطارات باليد، وكل كتابة على عنصر تُعدّ. */
const stage = () => {
  const g = globalThis;
  const saved = { window: g.window, getComputedStyle: g.getComputedStyle, requestAnimationFrame: g.requestAnimationFrame, innerHeight: g.innerHeight, IntersectionObserver: g.IntersectionObserver };
  const on = {}, frames = [], eyes = [];
  const node = (anim = 'none', h = 460) => {
    const own = { setProperty() {} }; let writes = 0;
    return { style: new Proxy(own, { set: (t, k, v) => { writes += 1; t[k] = v; return true; } }), get writes() { return writes; }, isConnected: true, offsetHeight: h, classList: { toggle() {} }, anim };
  };
  g.window = { scrollY: 0, addEventListener: (k, f) => (on[k] = f), removeEventListener: (k) => delete on[k] };
  g.innerHeight = 1000;
  g.getComputedStyle = (n) => ({ animationName: n.anim });
  g.requestAnimationFrame = (f) => { frames.push(f); return frames.length; };
  g.IntersectionObserver = class { constructor(f) { eyes.push(f); } observe() {} disconnect() {} };
  const flush = () => { while (frames.length) frames.shift()(); };
  return { on, node, eyes, flush, to: (y) => { g.window.scrollY = y; on.scroll(); flush(); }, end: () => Object.assign(g, saved) };
};
const WV = (major) => `Mozilla/5.0 (Linux; Android 16; SM-S938B Build/BP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${major}.0.8000.10 Mobile Safari/537.36`;

describe('حركة مربوطة بالتمرير تحبس تمرير الصفحة في WebView 153–156 (crbug 572898003)', () => {
  it('النسخ المعطوبة وحدها: لا ما قبلها، ولا ما أُصلح (157.0.8103.24)، ولا Chrome، ولا ويندوز', async () => {
    const { scrollTimelineStalls } = await import('./collapse-hero.js');
    const android = { isNativePlatform: () => true, getPlatform: () => 'android' }, windows = { isNativePlatform: () => true, getPlatform: () => 'electron' };
    expect([113, 124, 152, 153, 154, 155, 156, 157, 160].filter((n) => scrollTimelineStalls(WV(n), null))).toEqual([153, 154, 155, 156]);
    expect(scrollTimelineStalls(WV(155).replace('; wv', ''), null)).toBe(false);
    expect(scrollTimelineStalls(WV(155).replace('; wv', ''), android)).toBe(true);
    expect(scrollTimelineStalls('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/155.0', windows)).toBe(false);
  });
  it('حيث يحرّكها CSS: لا مستمع لمس، ولا كتابة واحدة على الطبقة مهما سُحبت الشاشة ورُفع الإصبع', async () => {
    const { bindCollapsingHero } = await import('./collapse-hero.js');
    const s = stage();
    try {
      const cover = s.node('mw-webtoon-0');
      bindCollapsingHero({ hero: s.node(), layers: [{ node: cover, range: () => [0, 500], at: (t) => ({ transform: `t=${t}`, opacity: 1 }) }], active: () => true });
      s.flush();
      expect(Object.keys(s.on).sort()).toEqual(['resize', 'scroll']);
      for (const y of [120, 300, 80, 900, 0]) s.to(y);
      expect(cover.writes).toBe(0);
    } finally { s.end(); }
  });
  it('حيث لا حركة مربوطة: تُكتب بمعادلتها مرة في الإطار، ولا كتابة والبنر خارج مداه', async () => {
    const { bindCollapsingHero } = await import('./collapse-hero.js');
    const s = stage();
    try {
      const cover = s.node(), hero = s.node();
      const off = bindCollapsingHero({ hero, layers: [{ node: cover, range: (_, vh) => [0, vh / 2], at: (t) => ({ transform: `t=${t}`, opacity: 1 - t }) }], active: () => true });
      s.to(250);
      expect(cover.style.transform).toBe('t=0.5');
      expect(cover.style.opacity).toBe('0.5');
      s.to(600);
      expect(cover.style.transform).toBe('t=1');
      const there = cover.writes;
      for (let y = 700; y < 9000; y += 90) s.to(y);
      expect(cover.writes).toBe(there);
      s.to(100);
      expect(cover.style.transform).toBe('t=0.2');
      off();
      expect(Object.keys(s.on)).toEqual([]);
    } finally { s.end(); }
  });
  it('الصفحة المخفية لا تُقاس عند تغيّر الحجم ولا يُطلب لها إطار لكل تمرير', async () => {
    const { bindCollapsingHero } = await import('./collapse-hero.js');
    const s = stage();
    try {
      let active = true, reads = 0, requests = 0;
      const hero = s.node(), raf = globalThis.requestAnimationFrame;
      Object.defineProperty(hero, 'offsetHeight', { get() { reads += 1; return 450; } });
      globalThis.requestAnimationFrame = (fn) => { requests += 1; return raf(fn); };
      const off = bindCollapsingHero({ hero, bar: s.node('none', 50), active: () => active });
      active = false;
      const start = reads;
      s.on.resize(); s.on.scroll(); s.flush();
      expect([reads, requests]).toEqual([start, 0]);
      active = true;
      s.to(40);
      expect(reads).toBeGreaterThan(start);
      off();
    } finally { s.end(); }
  });
  it('قسم يدخل بموضعه هو: بنره بحاله من أول إطار، والقسم المغادر يبقى كما هو', async () => {
    const { bindCollapsingHero } = await import('./collapse-hero.js');
    const s = stage();
    try {
      let here = true;
      const cover = s.node(), hero = s.node();
      const off = bindCollapsingHero({ hero, layers: [{ node: cover, range: () => [0, 500], at: (t) => ({ transform: `t=${t}`, opacity: 1 }) }], active: () => here });
      s.to(250);
      here = false; s.to(0);
      expect(cover.style.transform).toBe('t=0.5');
      off.pose(100);
      expect(cover.style.transform).toBe('t=0.2');
    } finally { s.end(); }
  });
});
