import { describe, expect, it, vi } from 'vitest';
import { DUR, EASE, SHIFT, installTabMotion, run } from './motion-system.js';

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
    const { document, calls } = await page('<div id="r"><div class="page-body"><div class="library-tabs" id="bar"><button class="library-tab active">أ</button><button class="library-tab" id="b">ب</button></div><div id="c"></div></div></div>');
    const bar = document.getElementById('bar');
    // معالج الشاشة (تفويض على الجذر كما في التطبيق) يعيد بناء الشريط
    document.getElementById('r').addEventListener('click', () => {
      const fresh = document.createElement('div');
      fresh.className = 'library-tabs';
      fresh.innerHTML = '<button class="library-tab" id="a2">أ</button><button class="library-tab active" id="b2">ب</button>';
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
