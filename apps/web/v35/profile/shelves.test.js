// أعمال الملف الشخصي (profile/shelves.js): كل قسم يُبنى مرة ويبقى بصوره، والتبديل لا يعيد رسم غلاف ولا يقفز بالصفحة.
// القياس بعين المستخدم على المتصفح: tools/ui-qa/transition-judge.mjs profile
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { PAGE, createShelves } from './shelves.js';

let idle, built, runs; // runs: قائمة الحركات حين يُطلب أن تجري (null: متصفح بلا حركة، فتستقر فورًا)
const el = (tag, cls, text) => { const n = document.createElement(tag); if (runs) n.animate = (frames) => { const x = { node: n, frames, effect: { getComputedTiming: () => ({ progress: 0.5 }) }, cancel() {} }; runs.push(x); return x; }; if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
beforeEach(() => {
  idle = []; built = []; runs = null;
  const { document } = parseHTML('<html dir="rtl"><body></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  vi.stubGlobal('requestIdleCallback', (fn) => idle.push(fn));
});
afterEach(() => vi.unstubAllGlobals());
const work = (id) => ({ id });
const make = (extra = {}) => createShelves({
  el, fmt: String, keyOf: (x) => x.id,
  card: (x, was) => { if (was) return was; const c = el('button', 'pf-card'), f = el('span', 'pf-card-frame'); f.append(el('img')); c.append(f, el('bdi', 'pf-card-title', x.id)); built.push(x.id); return c; },
  more: (id, n, open) => { const b = el('button', 'pf-log-more', String(n)); b.onclick = open; return b; },
  ...extra,
});
const shelf = (id, items) => ({ id, label: id, items: items.map(work) });
const panes = () => [...document.querySelectorAll('.pf-pane')];
const awake = () => panes().filter((p) => !p.classList.contains('pf-off'));
const settle = () => { while (idle.length) idle.shift()(); };

describe('أقسام الملف', () => {
  it('الظاهر وحده يُبنى أولًا، وجاره في وقت الفراغ، وما بعده حين يُجاور', () => {
    const s = make();
    document.body.append(s.node);
    s.set([shelf('recent', ['a', 'b']), shelf('list', ['b', 'c']), shelf('favorite', ['d'])], 'recent');
    expect(built).toEqual(['a', 'b']);
    settle();
    expect(built).toEqual(['a', 'b', 'b', 'c']);
    expect(awake()).toHaveLength(1);
  });
  it('الذهاب والرجوع لا يبني بطاقة ولا يستبدل صورة: القسم نائم لا محذوف', () => {
    const s = make(), shown = [];
    document.body.append(s.node);
    s.set([shelf('recent', ['a', 'b']), shelf('list', ['c'])], 'recent');
    settle();
    const cards = [...document.querySelectorAll('.pf-card')], images = [...document.querySelectorAll('img')], count = built.length;
    s.go('list'); shown.push(s.current);
    expect(awake()).toHaveLength(1);
    expect(awake()[0].textContent).toBe('c');
    s.go('recent'); shown.push(s.current); settle();
    expect(shown).toEqual(['list', 'recent']);
    expect(built).toHaveLength(count);
    expect([...document.querySelectorAll('.pf-card')]).toEqual(cards);
    expect([...document.querySelectorAll('img')]).toEqual(images);
  });
  it('وصل جديد: البطاقات الباقية هي نفسها، والجديدة وحدها تُبنى، والمحذوفة تخرج', () => {
    const s = make();
    document.body.append(s.node);
    s.set([shelf('recent', ['a', 'b', 'c'])], 'recent');
    const [a, , c] = document.querySelectorAll('.pf-card');
    built.length = 0;
    s.set([shelf('recent', ['new', 'c', 'a'])], 'recent');
    expect(built).toEqual(['new']);
    const now = [...document.querySelectorAll('.pf-pane:not(.pf-off) .pf-card')];
    expect(now.map((n) => n.textContent)).toEqual(['new', 'c', 'a']);
    expect(now[1]).toBe(c);
    expect(now[2]).toBe(a);
  });
  it('قسم خلا يخرج مع تبويبه، والمعروض ينتقل إلى أول الباقي', () => {
    const s = make();
    document.body.append(s.node);
    s.set([shelf('recent', ['a']), shelf('list', ['b'])], 'list');
    expect(s.current).toBe('list');
    s.set([shelf('recent', ['a'])], 'list');
    expect(s.current).toBe('recent');
    expect(document.querySelectorAll('.pf-tab')).toHaveLength(1);
    expect(awake()[0].textContent).toBe('a');
  });
  it('الكثير يُعرض منه أوله، والباقي يُضاف إلى ما هو ظاهر', () => {
    const s = make(), all = Array.from({ length: PAGE + 5 }, (_, i) => `w${i}`);
    document.body.append(s.node);
    s.set([shelf('recent', all)], 'recent');
    const first = document.querySelector('.pf-card');
    expect(document.querySelectorAll('.pf-card')).toHaveLength(PAGE);
    document.querySelector('.pf-log-more').onclick();
    expect(document.querySelectorAll('.pf-card')).toHaveLength(PAGE + 5);
    expect(document.querySelector('.pf-card')).toBe(first);
    expect(document.querySelector('.pf-log-more')).toBeNull();
  });
  it('القفل بجانب تبويبه لصاحب الملف، ولا أثر له عند الزائر', () => {
    const mine = make({ seal: (id) => el('button', 'pf-seal', id) });
    mine.set([shelf('recent', ['a'])], 'recent');
    expect(mine.node.querySelectorAll('.pf-tab-box > .pf-seal')).toHaveLength(1);
    const theirs = make();
    theirs.set([shelf('recent', ['a'])], 'recent');
    expect(theirs.node.querySelector('.pf-seal')).toBeNull();
  });
  /** شريط بعرض 300 من اليمين: التبويب 100، والمختار 140، وبينهما 22. التمرير سالب في العربية ويُقص إلى ما يسعه التخطيط. */
  function layout(s) {
    const bar = s.node.querySelector('.pf-tabs'), tabs = () => [...bar.children], WIDE = 300;
    const size = (box) => (box.querySelector('.pf-tab').classList.contains('is-on') ? 140 : 100);
    const total = () => tabs().reduce((n, b) => n + size(b) + 22, -22);
    let left = 0; const moves = [];
    Object.defineProperty(bar, 'scrollLeft', { get: () => left, set: (v) => { left = Math.min(0, Math.max(WIDE - total(), v)); } });
    bar.scrollBy = ({ left: by }) => { bar.scrollLeft += by; moves.push(by); };
    bar.getBoundingClientRect = () => ({ left: 0, right: WIDE, width: WIDE, top: 0, height: 48, bottom: 48 });
    for (const box of tabs()) {
      const rect = () => { let right = WIDE - left; for (const b of tabs()) { if (b === box) break; right -= size(b) + 22; } const width = size(box); return { left: right - width, right, width, top: 0, height: width / 5, bottom: width / 5 }; };
      box.getBoundingClientRect = rect;
      box.querySelector('.pf-tab-name').getBoundingClientRect = rect;
    }
    const centre = (id) => { const r = bar.querySelector(`[data-kind="${id}"]`).parentElement.getBoundingClientRect(); return r.left + r.width / 2; };
    return { bar, moves, centre };
  }
  it('شريط التبويبات يمشي بتقدّم الانتقال وحده: لا تمرير بجانبه، وآخر إطار هو موضع الاستقرار، ولو قُوطع', () => {
    runs = [];
    const s = make(), ids = ['recent', 'list', 'favorite', 'later'];
    document.body.append(s.node);
    s.set(ids.map((id) => shelf(id, [`${id}1`])), 'recent');
    settle();
    const { bar, moves, centre } = layout(s);
    const nameOf = (id) => bar.querySelector(`[data-kind="${id}"] .pf-tab-name`);
    const lastX = (id) => Number(/translate3d\((-?[\d.]+)px/.exec(runs.findLast((x) => x.node === nameOf(id)).frames.at(-1).transform)[1]);
    s.go('list'); s.go('favorite'); s.go('later');
    expect(moves).toEqual([]);
    expect(bar.scrollLeft).toBe(0);
    const ends = ids.map((id) => centre(id) + lastX(id));
    runs.findLast((x) => x.onfinish).onfinish();
    expect(bar.scrollLeft).toBeLessThan(0); // «لاحقًا» كان خارج الشريط وصار فيه
    ids.forEach((id, i) => expect(centre(id)).toBeCloseTo(ends[i], 1));
    // المختار في الوسط فيظهر جاراه: من «المفضلة» يُرى ما قبلها وما بعدها
    s.go('favorite');
    runs.findLast((x) => x.onfinish).onfinish();
    expect(centre('favorite')).toBeCloseTo(150, 1);
    for (const id of ['list', 'later']) { const x = centre(id); expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(300); }
  });
  it('لمسة تمسك الصفحة في منتصف الطريق: القسمان معًا حيث هما، ثم يكملان منه جنبًا إلى جنب، لا يذوب أحدهما في مكانه', () => {
    runs = [];
    const s = make();
    document.body.append(s.node);
    s.set([shelf('recent', ['a']), shelf('list', ['b'])], 'recent');
    settle();
    const stage = s.node.querySelector('.pf-panes'), [recent, list] = panes();
    Object.defineProperty(stage, 'clientWidth', { value: 384 });
    const touch = (type) => stage.dispatchEvent(Object.assign(new document.defaultView.Event(type), { clientX: 100, timeStamp: 0 }));
    const x = (transform) => Number(/translate3d\((-?[\d.]+)px/.exec(transform)[1]);
    s.go('list');
    touch('pointerdown');
    expect([x(recent.style.transform), x(list.style.transform)]).toEqual([200, -200]); // العرض 384 + فراغ 16، والحركة في نصفها
    runs.length = 0;
    touch('pointerup');
    const path = (node) => runs.findLast((r) => r.node === node).frames;
    expect([x(path(recent)[0].transform), x(path(list)[0].transform)]).toEqual([200, -200]);
    expect([x(path(recent).at(-1).transform), x(path(list).at(-1).transform)]).toEqual([400, 0]);
    expect([...path(recent), ...path(list)].every((f) => Number(f.opacity) === 1)).toBe(true);
    runs.findLast((r) => r.onfinish).onfinish();
    expect(s.current).toBe('list');
    expect(awake()).toEqual([list]);
  });
});
