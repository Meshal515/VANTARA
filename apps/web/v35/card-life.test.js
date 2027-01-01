import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARDS, dwellOf, cardOf, artOf, cardWork, installCardLife, markCard, pointerAt, setCardMarks, springStep, takesPress, tiltPose, tiltTransform, workOf } from './card-life.js';
import { OVER_SCENE, sceneReady, windowPlace } from './card-window.js';
import { boxTransform, pose } from './shared-element.js';

const inside = (r, v) => r.x >= v.x && r.y >= v.y && r.x + r.w <= v.x + v.w && r.y + r.h <= v.y + v.h;

describe('الميل', () => {
  it('من المركز بلا ميل، وعند الحافة أقصاه، ولا يتجاوزه خارجها', () => {
    const r = { x: 100, y: 100, w: 200, h: 300 };
    expect(pointerAt(r, 200, 250)).toEqual([0, 0]);
    expect(pointerAt(r, 300, 100)).toEqual([1, -1]);
    expect(pointerAt(r, 900, -50)).toEqual([1, -1]);
  });
  it('النافذة تبدأ من ميل البطاقة نفسه حرفيًا: الصيغتان ترسمان الوضع نفسه، فلا قفزة لحظة الفتح', () => {
    const box = { x: 40, y: 60, w: 200, h: 300 }, q = tiltPose([0.7, -0.4, 1], box.w);
    const window = boxTransform(pose({ ...box, ...q }), box);
    const nums = (s) => (s.match(/-?[\d.]+/g) ?? []).map(Number);
    const card = nums(tiltTransform(q));
    // boxTransform: إزاحة (صفر)، ثم المنظور والتقدّم والميل، ثم rotateZ والمقياس (بلا أثر)
    expect(window.startsWith('translate3d(0.00px, 0.00px, 0px) perspective(900.00px)')).toBe(true);
    const at = window.slice(window.indexOf('perspective'));
    nums(at).slice(0, card.length).forEach((v, i) => expect(v).toBeCloseTo(card[i], 1));
    expect(at.endsWith('rotateZ(0.00deg) scale(1.00000, 1.00000)')).toBe(true);
  });
  it('الصغيرة جدًا لا تميل، والكبيرة تميل أقل', () => {
    expect(Math.abs(tiltPose([1, 0, 1], 52).ry)).toBe(0);
    expect(tiltPose([1, 0, 1], 900).ry).toBeLessThan(tiltPose([1, 0, 1], 200).ry / 2);
  });
  it('النابض يصل ولا يتجاوز، ويستقر في أقل من ثانية، ومقاطعته لا تقفز', () => {
    const v = [0, 0, 0], vel = [0, 0, 0];
    let max = 0, frames = 0;
    while (!springStep(v, vel, [1, 1, 1], 1 / 60) && frames < 200) { frames += 1; max = Math.max(max, v[0]); }
    expect(v).toEqual([1, 1, 1]);
    expect(max).toBeLessThan(1.01);
    expect(frames).toBeLessThan(60);
    const w = [0, 0, 0], wv = [0, 0, 0];
    for (let i = 0; i < 6; i++) springStep(w, wv, [1, 0, 1], 1 / 60);
    const before = w[0];
    springStep(w, wv, [-1, 0, 0], 1 / 60);
    expect(Math.abs(w[0] - before)).toBeLessThan(0.12);
    // إطار متأخر (جهاز مشغول) لا يفجّره
    for (let i = 0; i < 40; i++) springStep(w, wv, [1, 1, 1], 0.032);
    expect(Math.abs(w[0] - 1)).toBeLessThan(0.01);
  });
});

describe('مكان النافذة', () => {
  const screens = [[652, 768, 4], [908, 800, 5], [1052, 900, 5], [1532, 1080, 7], [2172, 1440, 10], [3052, 1440, 13], [764, 1180, 4], [808, 820, 4]];
  it('على كل شاشة، ولكل بطاقة في الصف من طرفه إلى طرفه: داخلها كاملة، وتغطي غلافها', () => {
    for (const [W, H, cols] of screens) {
      const view = { x: 0, y: 0, w: W + 80, h: H }, w = (W - (cols - 1) * 20) / cols, h = w * 1.5;
      for (let i = 0; i < cols; i++) for (const y of [20, H / 2 - h / 2, H - h - 14]) for (const shape of ['scene', 'page']) {
        const art = { x: 40 + i * (w + 20), y, w, h }, at = windowPlace(art, view, shape);
        expect(inside(at.box, view), `${W}×${H} ${shape} ${i}`).toBe(true);
        if (shape === 'scene') {
          expect(at.box.h).toBeGreaterThanOrEqual(Math.min(h, H - 24) - 1);
          expect(at.box.w).toBeGreaterThan(w * 1.5);
        } else {
          expect(at.cover.w + at.copy.w).toBe(at.box.w);
          expect(at.copy.w).toBeGreaterThanOrEqual(300);
          // الغلاف والصفحة متلاصقان: كتاب واحد
          expect(at.side === 'left' ? at.copy.x + at.copy.w : at.cover.x + at.cover.w).toBeCloseTo(at.side === 'left' ? at.cover.x : at.copy.x, 5);
        }
      }
    }
  });
  it('الكتاب يُفتح يسارًا كما يُفتح العربي، وعند الحافة اليسرى من الجهة الأخرى والغلاف مكانه', () => {
    const view = { x: 0, y: 0, w: 1148, h: 900 };
    expect(windowPlace({ x: 900, y: 300, w: 194, h: 291 }, view, 'page').side).toBe('left');
    const edge = windowPlace({ x: 48, y: 300, w: 194, h: 291 }, view, 'page');
    expect(edge.side).toBe('right');
    expect(Math.abs(edge.cover.x + edge.cover.w / 2 - 145)).toBeLessThan(2);
  });
  it('صورة صف القائمة الصغيرة تكبر حتى تُقرأ، لا نافذة بحجم الطابع', () => {
    const at = windowPlace({ x: 500, y: 300, w: 52, h: 78 }, { x: 0, y: 0, w: 1148, h: 900 }, 'page');
    expect(at.cover.w).toBeGreaterThan(160);
  });
});

describe('المشهد', () => {
  it('واحد بعد واحد: التالي يُطلب حين يفشل ما قبله أو لا يصلح، لا كلها معًا', async () => {
    const asked = [];
    const load = async (src) => { asked.push(src); return { a: null, b: 0.7, c: 1.78, d: 2 }[src]; };
    expect((await sceneReady(['a', 'b', 'c', 'd'], load)).src).toBe('c');
    expect(asked).toEqual(['a', 'b', 'c']);
    expect(await sceneReady([], load)).toBeNull();
  });
});

// ───── السلوك: جذر فيه ستون بطاقة، ومؤشر حقيقي الأحداث، وساعة نتحكم بها ─────
function stage({ width = 1440, height = 900, cards = 60, mode } = {}) {
  const { document, window } = parseHTML('<!doctype html><html><body><div class="v35"><div class="app"></div></div></body></html>');
  const root = document.querySelector('.v35'), app = root.firstElementChild;
  const frames = [];
  const heard = [];
  for (const [name, t] of [['root', root], ['doc', document]]) { const on = t.addEventListener.bind(t); t.addEventListener = (type, ...a) => { heard.push(`${name}:${type}`); on(type, ...a); }; }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const win = Object.assign(Object.create(null), {
    matchMedia: (q) => ({ matches: /min-width: 700/.test(q) ? width >= 700 : /min-height: 600/.test(q) ? height >= 600 : false }),
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; }, cancelAnimationFrame: () => { frames.length = 0; },
    performance: { now: () => Date.now() }, navigator: {}, addEventListener() {}, removeEventListener() {},
  });
  const list = Array.from({ length: cards }, (_, i) => {
    const c = el('button', 'an-card'), art = el('span', 'an-poster');
    c.append(art, el('span', 'an-card-title', `عمل ${i}`));
    const r = { left: (i % 10) * 200, top: Math.floor(i / 10) * 320, width: 180, height: 270 };
    c.getBoundingClientRect = () => r; art.getBoundingClientRect = () => r;
    app.append(c);
    return cardWork(c, { ref: `anime:${i + 1}`, work: { id: i + 1 } });
  });
  const asked = [];
  const life = installCardLife(root, { win, el, glyph: () => '', isReduced: () => false, bounds: () => ({ left: 0, right: width }), describe: (card) => { asked.push(workOf(card).ref); return null; }, ...(mode && { mode }) });
  let clock = 0;
  return {
    root, document, life, list, asked, heard, win,
    /** إطارات بعدد: ترجع كم بقي ينتظر. */
    run(n) { for (let i = 0; i < n && frames.length; i++) { clock += 1000 / 60; for (const f of frames.splice(0)) f(clock); } return frames.length; },
    move(node, x, y, type = 'mouse') { const e = new window.Event('pointermove', { bubbles: true }); Object.assign(e, { pointerType: type, clientX: x, clientY: y }); node.dispatchEvent(e); },
    fire(node, name, o = {}) { const e = new window.Event(name, { bubbles: true, cancelable: true }); Object.assign(e, o); node.dispatchEvent(e); return e; },
  };
}
describe('السلوك على الجذر', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ستون بطاقة أو ست: عدد المستمعين واحد، وبطاقة تُضاف لاحقًا تحيا مثلها', () => {
    const many = stage({ cards: 60 }), few = stage({ cards: 6 });
    expect(many.heard).toEqual(few.heard);
    const late = many.list[0].cloneNode(true), r = { left: 0, top: 0, width: 180, height: 270 };
    late.getBoundingClientRect = () => r; late.firstElementChild.getBoundingClientRect = () => r;
    many.root.firstElementChild.append(late);
    many.move(late, 20, 20); many.run(4);
    expect(late.classList.contains('cl-on')).toBe(true);
    expect(late.firstElementChild.style.transform).toContain('rotateY');
  });
  it('بعد المؤشر لا يبقى شيء: لا طبقة ولا أسلوب ولا إطار', () => {
    const s = stage();
    for (const c of s.list) { const r = c.getBoundingClientRect(); s.move(c, r.left + 40, r.top + 40); s.run(1); }
    expect(s.life.state().live).toBeLessThan(40);
    s.move(s.root, 5, 890);
    expect(s.run(400)).toBe(0);
    expect(s.life.state()).toMatchObject({ live: 0, running: false, windows: 0 });
    expect(s.root.querySelectorAll('.cl-on, .cl-glow, .cl-art')).toHaveLength(0);
    expect(s.list.every((c) => !c.firstElementChild.style.transform)).toBe(true);
  });
  it('والمؤشر ساكن على بطاقة: الحلقة تقف حين تستقر (الخمول صفر إطارات)', () => {
    const s = stage();
    s.move(s.list[3], 660, 80);
    expect(s.run(300)).toBe(0);
    expect(s.life.state()).toMatchObject({ live: 1, running: false });
  });
  it('المؤشر العابر لا يسأل عن عمل واحد، والواقف يسأل عن عمله وحده', () => {
    const s = stage();
    for (const c of s.list) { const r = c.getBoundingClientRect(); s.move(c, r.left + 60, r.top + 60); vi.advanceTimersByTime(60); }
    expect(s.asked).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(new Set(s.asked)).toEqual(new Set(['anime:60']));
  });
  // كان الجار ينفتح بعد 130ms من إغلاق النافذة قبله (المالك، 31 ديسمبر 2026)
  it('الوقفة كاملة كل مرة بما اختاره، للأول ولجاره بعده، والحركة تبدؤها من جديد', () => {
    for (const seconds of ['0.5', '1', '3']) {
      const s = stage({ mode: () => dwellOf('auto', seconds) }), ms = Number(seconds) * 1000, at = (i, dx = 60) => { s.asked.length = 0; s.move(s.list[i], i * 200 + dx, 60); };
      // البطاقة تُسأل عند 110ms تجهيزًا، ثم مرة لحظة الفتح
      const waits = () => { vi.advanceTimersByTime(ms - 5); expect(s.asked).toHaveLength(1); };
      at(0); waits(); vi.advanceTimersByTime(10); expect(s.asked).toEqual(['anime:1', 'anime:1']);
      at(1); waits(); at(1, 90); waits(); vi.advanceTimersByTime(10); expect(s.asked).toEqual(['anime:2', 'anime:2']);
      s.life.destroy();
    }
  });
  it('«بالزر الأيمن»: الوقوف لا يفتح ولا يسأل، والزر يفتح. و«مقفلة»: لا شيء، والزر يبقى لقائمة الشاشة. والتغيير يسري فورًا', () => {
    let how = 'press';
    const s = stage({ mode: () => dwellOf(how, '0.5') }), right = () => s.fire(s.list[0], 'contextmenu', { pointerType: 'mouse', clientX: 60, clientY: 60 });
    s.move(s.list[0], 60, 60); vi.advanceTimersByTime(6000);
    expect(s.asked).toEqual([]);
    expect(right().defaultPrevented).toBe(true);
    expect(s.asked).toEqual(['anime:1']);
    how = 'off'; s.asked.length = 0;
    s.move(s.list[1], 260, 60); vi.advanceTimersByTime(6000);
    expect([right().defaultPrevented, s.asked]).toEqual([false, []]);
    how = 'auto';
    s.move(s.list[2], 460, 60); vi.advanceTimersByTime(505);
    expect(s.asked).toEqual(['anime:3', 'anime:3']);
  });
  it('التمرير يلغي الوقفة: بطاقة جاءت تحت المؤشر وحدها لا تنفتح', () => {
    const s = stage();
    s.move(s.list[0], 60, 60); vi.advanceTimersByTime(50);
    s.fire(s.document, 'scroll');
    vi.advanceTimersByTime(3000);
    expect(s.asked).toEqual([]);
  });
  it('الجوال لا يصله شيء: لا ميل ولا ضغطة مطولة، ولو كان مائلًا', () => {
    for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const s = stage({ ...size, cards: 6 });
      expect(takesPress(s.list[0])).toBe(false);
      s.fire(s.list[0], 'pointerdown', { pointerType: 'touch', clientX: 20, clientY: 20 });
      vi.advanceTimersByTime(2000);
      expect(s.asked).toEqual([]);
    }
  });
  it('الآيباد: الضغطة المطولة تسأل عن العمل، والسحب يلغيها', () => {
    const s = stage({ width: 820, height: 1180, cards: 6 });
    s.fire(s.list[1], 'pointerdown', { pointerType: 'touch', clientX: 220, clientY: 20 });
    vi.advanceTimersByTime(500);
    expect(s.asked[0]).toBe('anime:2');
    s.asked.length = 0;
    s.fire(s.list[2], 'pointerdown', { pointerType: 'touch', clientX: 420, clientY: 20 });
    s.asked.length = 0;
    s.fire(s.list[2], 'pointermove', { pointerType: 'touch', clientX: 420, clientY: 60 });
    vi.advanceTimersByTime(1000);
    expect(s.asked).toEqual([]);
  });
  it('الفكّ يعيد كل شيء', () => {
    const s = stage();
    s.move(s.list[0], 60, 60); s.run(3);
    s.life.destroy();
    expect(s.root.querySelectorAll('.cl-on, .cl-glow')).toHaveLength(0);
    s.move(s.list[1], 260, 60);
    expect(s.run(5)).toBe(0);
    expect(takesPress(s.list[1])).toBe(false);
  });
});

describe('هوية البطاقة', () => {
  const { document } = parseHTML('<body></body>');
  const make = (html) => { const n = document.createElement('div'); n.innerHTML = html; return n.firstElementChild; };
  it('كل الأنواع لها إطار صورة، ونوع جديد يكفيه data-card', () => {
    const c = make('<button data-card="x"><i data-card-art><img></i><b>عمل</b></button>');
    expect(cardOf(c.querySelector('b'))).toBe(c);
    expect(artOf(c)).toBe(c.firstElementChild);
  });
  it('هيكل تحميل أو بطاقة محجوبة ليسا بطاقة', () => {
    expect(cardOf(make('<div class="work-card" aria-hidden="true"><div class="poster"></div></div>'))).toBeNull();
    expect(cardOf(make('<article class="work-card" data-blocked=""><div class="poster"></div></article>'))).toBeNull();
  });
  it('العالم من المرجع، ورمز الحالة على البطاقة لا على صورتها (محمّل الصور يبدّل ما في الإطار)', () => {
    setCardMarks((ref) => (ref === 'cinema:tt1' ? make('<span class="cl-mark"></span>') : null));
    const c = markCard(make('<button class="cn-poster"><span class="cn-poster-art"></span></button>'), 'cinema:tt1');
    expect(c.dataset.world).toBe('cinema');
    expect(c.lastElementChild.className).toBe('cl-mark');
    expect(markCard(make('<article></article>'), 'ext:one piece').dataset.world).toBe('manga');
    setCardMarks(null);
  });
});

describe('الشعار فوق المشهد', () => {
  it('الأحمر الغامق والكحلي لا يُقرآن على مشهد مظلّل، والأحمر الصريح والأبيض والأصفر يبقون بلونهم', () => {
    for (const ink of [[120, 20, 15], [150, 24, 20], [20, 30, 110], [60, 60, 60]]) expect(OVER_SCENE.bright(...ink), ink.join()).toBe(false);
    for (const ink of [[225, 30, 40], [255, 255, 255], [240, 190, 40], [40, 140, 220]]) expect(OVER_SCENE.bright(...ink), ink.join()).toBe(true);
  });
});

// المالك (1 يناير 2027): «البطاقة ثقيلة… هل في نظامين يتحاربون؟». انتقال CSS من ورقة القسم كان يعيد تنعيم كل إطار يكتبه النابض
describe('صاحب واحد لحركة البطاقة بالفأرة', () => {
  const names = [...new Set(CARDS.flat().filter((x) => x.startsWith('.')).map((x) => /^\.[\w-]+/.exec(x)[0]))];
  const rules = async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = new URL('.', import.meta.url);
    return readdirSync(dir).filter((f) => f.endsWith('.css')).flatMap((f) => [...readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ f, sel: m[1].trim(), body: m[2] })));
  };
  const last = (one) => one.trim().split(/[\s>+~]+(?![^()]*\))/).at(-1);
  const split = (sel) => sel.split(/,(?![^()]*\))/);

  it('لا ورقة ترفع بطاقة أو صورتها حين تقف عليها الفأرة: هذا لـcard-life.js وحده', async () => {
    const found = (await rules()).filter(({ sel, body }) => /:hover/.test(sel) && /(^|[;\s])(transform|translate|scale)\s*:/.test(body))
      .flatMap(({ f, sel }) => split(sel).filter((one) => !last(one).includes('::') && names.some((n) => new RegExp(`\\${n}(?![\\w-])`).test(last(one)))).map((one) => `${f}: ${one.trim()}`));
    expect(found).toEqual([]);
  });
  it('وكل نوع في CARDS بلا انتقال من ورقته بالفأرة: نوع جديد يُضاف إلى القاعدة نفسها', async () => {
    const owner = (await rules()).filter(({ f, sel, body }) => f === 'card-life.css' && sel.includes('#cl #cl') && /transition:\s*none/.test(body)).map((r) => r.sel).join(' ');
    expect(names.filter((n) => !new RegExp(`\\${n}(?![\\w-])`).test(owner))).toEqual([]);
  });
});
