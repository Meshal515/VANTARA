import { describe, expect, it, vi } from 'vitest';
import { DUR, EASE, SHIFT, installSizeSwap, installTabMotion, reveal, run } from './motion-system.js';

// الإطار التالي يأتي بعد معالج الشاشة (كما في المتصفح)، لا داخل الضغطة
const frames = [];
const click = (document, el) => { el.dispatchEvent(new document.defaultView.Event('click', { bubbles: true })); frames.splice(0).forEach((fn) => fn()); };
async function page(html) {
  const { parseHTML } = await import('linkedom');
  const { document } = parseHTML(html);
  const calls = [];
  for (const n of document.querySelectorAll('*')) n.animate = (frames, opts) => { const a = { frames, opts, cancel: vi.fn() }; calls.push({ id: n.id || n.className, ...a }); return a; };
  vi.stubGlobal('requestAnimationFrame', (fn) => frames.push(fn));
  installTabMotion(document.getElementById('r'), { isReduced: () => false });
  return { document, calls };
}

describe('M02 one tab motion for every kind of tab in VANTARA', () => {
  it('a class-only tab bar (My Library) moves its content in from the side of the chosen tab, title and bar stay still', async () => {
    const { document, calls } = await page('<div id="r"><div class="page-body"><h1 id="h">مكتبتي</h1><div class="library-tabs"><button class="library-tab active" id="a">أ</button><button class="library-tab" id="b">ب</button></div><div id="c"></div></div></div>');
    click(document, document.getElementById('b'));
    expect(calls.map((c) => c.id)).toEqual(['c']);
    expect(calls[0].frames[0].transform).toBe(`translate3d(${-SHIFT.swap}px, 0, 0)`);
    expect(calls[0].opts).toMatchObject({ duration: DUR.enter, easing: EASE.enter });
  });
  it('going back to an earlier tab enters from the other side', async () => {
    const { document, calls } = await page('<div id="r"><div class="page-body"><div class="library-tabs"><button class="library-tab" id="a">أ</button><button class="library-tab active" id="b">ب</button></div><div id="c"></div></div></div>');
    click(document, document.getElementById('a'));
    expect(calls[0].frames[0].transform).toBe(`translate3d(${SHIFT.swap}px, 0, 0)`);
  });
  it('a bar the handler rebuilt: the newly chosen tab settles with the spring, content still enters', async () => {
    const { document, calls } = await page('<div id="r"><div class="page-body"><div class="ac-tabs" id="bar"><button class="ac-tab active">أ</button><button class="ac-tab" id="b">ب</button></div><div id="c"></div></div></div>');
    const bar = document.getElementById('bar');
    // معالج الشاشة (تفويض على الجذر كما في التطبيق) يعيد بناء الشريط
    document.getElementById('r').addEventListener('click', () => {
      const fresh = document.createElement('div');
      fresh.className = 'ac-tabs';
      fresh.innerHTML = '<button class="ac-tab" id="a2">أ</button><button class="ac-tab active" id="b2">ب</button>';
      for (const n of [fresh, ...fresh.querySelectorAll('*')]) n.animate = (frames, opts) => { const a = { frames, opts, cancel: vi.fn() }; calls.push({ id: n.id, ...a }); return a; };
      bar.replaceWith(fresh);
    });
    click(document, document.getElementById('b'));
    const b2 = calls.find((c) => c.id === 'b2');
    expect(b2?.opts.easing).toBe(EASE.spring);
    expect(calls.some((c) => c.id === 'c')).toBe(true);
  });
  it('the main navigation and screens that move their own content are left alone; the same tab again does nothing', async () => {
    const { document, calls } = await page('<div id="r"><nav class="dock"><button role="tab" id="d">أنمي</button></nav><div class="page-body"><div role="tablist" data-tab-motion="self"><button role="tab" id="s">أ</button></div><div id="c"></div><div class="x"><button class="library-tab active" id="same">أ</button></div></div></div>');
    click(document, document.getElementById('d'));
    click(document, document.getElementById('s'));
    click(document, document.getElementById('same'));
    expect(calls).toEqual([]);
  });
});

describe('one owner per element', () => {
  it('a new motion on the same element cancels the running one instead of stacking', () => {
    const anims = [];
    const el = { animate: () => { const a = { cancel: vi.fn() }; anims.push(a); return a; } };
    run(el, [{ opacity: 0 }, { opacity: 1 }]);
    run(el, [{ opacity: 1 }, { opacity: 0 }]);
    expect(anims[0].cancel).toHaveBeenCalled();
    expect(anims[1].cancel).not.toHaveBeenCalled();
  });
});

describe('M05 a choice that changes size moves by transform only (FLIP), never by animating the size', () => {
  async function drawer() {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML('<div id="r"><aside class="drawer"><div class="drawer-sections"><button class="drawer-section" aria-checked="true" id="m"><svg></svg><b>مانجا</b></button><button class="drawer-section" aria-checked="false" id="a"><svg></svg><b>أنمي</b></button></div></aside></div>');
    // الحجم بحسب الاختيار كما في CSS: المختار خط 18 وأيقونة 24، وغيره 15 و20، والثاني يقع يسار الأول
    const size = (part) => { const on = part.parentElement.getAttribute('aria-checked') === 'true'; return part.tagName === 'SVG' || part.tagName === 'svg' ? (on ? 24 : 20) : (on ? 18 : 15); };
    const calls = [];
    for (const n of document.querySelectorAll('svg, b')) {
      n.getBoundingClientRect = () => { const h = size(n); const x = n.parentElement.id === 'm' ? 300 : 100; return { left: x, top: 10, width: h * 2, height: h, right: x + h * 2, bottom: 10 + h }; };
      n.animate = (frames, opts) => { const a = { frames, opts, cancel: () => {} }; calls.push({ part: `${n.parentElement.id}:${n.tagName.toLowerCase()}`, ...a }); return a; };
    }
    const frames = [];
    vi.stubGlobal('requestAnimationFrame', (fn) => frames.push(fn));
    installSizeSwap(document.getElementById('r'), { isReduced: () => false });
    // معالج الشاشة: يبدّل الاختيار (كما في drawer-nav.js)
    document.getElementById('r').addEventListener('click', (e) => {
      const b = e.target.closest('.drawer-section');
      for (const o of b.parentElement.children) o.setAttribute('aria-checked', String(o === b));
    });
    return { document, calls, flush: () => frames.splice(0).forEach((f) => f()) };
  }
  it('the newly chosen section grows from its old size with the spring, the old one settles; only transform moves', async () => {
    const { document, calls, flush } = await drawer();
    document.getElementById('a').dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
    flush();
    const of = (k) => calls.find((c) => c.part === k);
    // كان المختار الجديد خطه 15 وصار 18: يبدأ بمقياس 15/18 ويصل إلى حجمه
    expect(of('a:b').frames[0].transform).toContain(`scale(${15 / 18})`);
    expect(of('a:b').frames[1].transform).toBe('none');
    expect(of('a:b').opts.easing).toBe(EASE.spring);
    expect(of('a:svg').frames[0].transform).toContain(`scale(${20 / 24})`);
    // القديم يصغر من 18 إلى 15 بمنحنى الدخول
    expect(of('m:b').frames[0].transform).toContain(`scale(${18 / 15})`);
    expect(of('m:b').opts.easing).toBe(EASE.enter);
    for (const c of calls) for (const f of c.frames) expect(Object.keys(f)).toEqual(['transform']);
  });
  it('the CSS never animates the size of these choices (font-size, width, height)', async () => {
    const { readFileSync } = await import('node:fs');
    const strip = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...(strip('./core.css') + strip('./experience.css')).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, sel]) => /drawer-section|library-tab/.test(sel));
    expect(rules.length).toBeGreaterThan(0);
    for (const [, sel, body] of rules) expect(body.match(/transition\s*:([^;]*)/)?.[1] ?? '', sel.trim()).not.toMatch(/font-size|width|height/);
  });
});

describe('M07 ready content is never held invisible by its own entrance', () => {
  it('the entrance counts from now, so a late first frame finds it over instead of at opacity 0', async () => {
    const { document, calls } = await page('<div id="r"><section id="a"></section><section id="b"></section></div>');
    const made = [];
    for (const id of ['a', 'b']) { const n = document.getElementById(id); const animate = n.animate; n.animate = (...args) => { const a = animate(...args); made.push(a); return a; }; }
    vi.stubGlobal('document', { ...globalThis.document, timeline: { currentTime: 1200 } });
    reveal([document.getElementById('a'), document.getElementById('b')]);
    vi.unstubAllGlobals();
    expect(calls).toHaveLength(2);
    expect(made.map((a) => a.startTime)).toEqual([1200, 1200]);
  });
});
