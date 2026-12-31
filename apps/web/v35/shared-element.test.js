import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { bezier, boxTransform, coverSize, createFlight, createJoint, flipKeyed, flipPath, foldPath, plateTransform, pose, track, uprightTransform } from './shared-element.js';
import { DUR, EASE } from './motion-system.js';

/** يطبّق transform النافذة ثم اللوح على نقاط الصورة، بلا ميل: أين تقع حواف الصورة على الشاشة فعلًا. */
const num = (s, name) => (new RegExp(`${name}\\(([^)]*)\\)`).exec(s)[1].match(/-?[\d.]+/g)).map(Number);
function imageOnScreen(q, F, img) {
  const box = boxTransform(q, F), [tx, ty] = num(box, 'translate3d'), [sx, sy] = num(box.slice(box.lastIndexOf('scale')), 'scale');
  const pl = plateTransform(q, F, img), [ox, oy] = num(pl, 'translate'), [kx, ky] = num(pl, 'scale');
  const base = coverSize(F.w, F.h, img.a), cx = F.x + F.w / 2 + tx, cy = F.y + F.h / 2 + ty;
  const X = (l) => cx + (l - F.w / 2) * sx, Y = (l) => cy + (l - F.h / 2) * sy;
  return { l: X(ox), t: Y(oy), w: base.w * kx * sx, h: base.h * ky * sy, box: { l: X(0), t: Y(0), w: F.w * sx, h: F.h * sy } };
}
const book = { x: 700, y: 100, w: 260, h: 390 }, scene = { x: 0, y: 0, w: 1150, h: 790 };

describe('الوصل: الهندسة', () => {
  it('في كل لحظة من الطيّ: الصورة بنسبتها، وتغطي النافذة، ومقصوصة كـobject-fit: cover', () => {
    const path = foldPath(pose({ ...scene, bleed: 40 }), pose(book), {});
    for (const a of [1.78, 0.67, 4.7]) for (let i = 0; i <= 10; i++) {
      const q = path(i / 10), r = imageOnScreen(q, book, { a, x: 0.5, y: 0.3 });
      expect(r.w / r.h).toBeCloseTo(a, 1);
      const fit = coverSize(q.w + 2 * q.over, q.h + 2 * q.over, a);
      expect(Math.abs(r.w - fit.w)).toBeLessThan(1.5);
      expect(r.l).toBeLessThanOrEqual(q.x + 1);
      expect(r.t).toBeLessThanOrEqual(q.y + 1);
      expect(r.box.w).toBeCloseTo(q.w + 2 * q.bleed, 0);
    }
  });
  it('هامش النافذة لا يُرى فارغًا وهي في الطريق: الصورة تغطيه كله، وتعود لمقاسها عند الوصول', () => {
    for (const [from, to] of [[pose({ ...book, ry: 16 }), pose({ ...scene, bleed: 40 })], [pose({ ...scene, bleed: 40 }), pose({ ...scene, bleed: 40 })], [pose({ ...scene, bleed: 40 }), pose({ ...book, ry: 16 })]]) {
      const path = foldPath(from, to, { turn: 30, lift: 90, dip: 0.2 }), F = to.w > from.w ? to : from;
      for (const a of [1.78, 2.6, 0.67]) for (let i = 0; i <= 20; i++) {
        const t = i / 20, r = imageOnScreen(path(t), F, { a, x: 0.5, y: 0.3 });
        if (t < 0.1 || t > 0.9) continue;
        expect(r.l).toBeLessThanOrEqual(r.box.l + 0.5);
        expect(r.t).toBeLessThanOrEqual(r.box.t + 0.5);
        expect(r.l + r.w).toBeGreaterThanOrEqual(r.box.l + r.box.w - 0.5);
        expect(r.t + r.h).toBeGreaterThanOrEqual(r.box.t + r.box.h - 0.5);
      }
      // الطرفان: الصورة على مقاس الراحة تمامًا، فلا قفزة حين تُحرَّر الحركة
      for (const [t, q] of [[0, from], [1, to]]) expect(imageOnScreen(path(t), F, { a: 1.78, x: 0.5, y: 0.3 }).w).toBeCloseTo(coverSize(q.w, q.h, 1.78).w, 0);
    }
  });
  it('آخر إطار هو أسلوب الراحة: لا إزاحة ولا تكبير، فإلغاء الحركة بلا قفزة', () => {
    const end = foldPath(pose(scene), pose(book), { turn: 40, lift: 90, dip: 0.2 })(1);
    expect(boxTransform(end, book)).toContain('translate3d(0.00px, 0.00px, 0px)');
    expect(boxTransform(end, book)).toContain('scale(1.00000, 1.00000)');
    expect(boxTransform(end, book)).toContain('rotateY(0.00deg)');
  });
  it('الكتاب المقلوب: الوجهان لا يُريان معًا، والورقة على حدّها بينهما', () => {
    const p = flipPath(pose({ ...book, ry: 16 }), pose({ ...book, ry: 16 }), { turn: 1 });
    expect(p(0).ry).toBe(16);
    expect(p(0.5, false).ry).toBe(90);
    expect(p(0.5, true).ry).toBe(-90);
    expect(p(1).ry).toBe(16);
  });
  it('النص داخل نافذة تتغير يبقى بمقاسه', () => {
    const q = pose({ x: 0, y: 0, w: 300, h: 100 }), F = { x: 0, y: 0, w: 600, h: 400 };
    const [kx, ky] = num(uprightTransform(q, F, { right: 20, bottom: 10 }), 'scale');
    expect(kx * (300 / 600)).toBeCloseTo(1, 4);
    expect(ky * (100 / 400)).toBeCloseTo(1, 4);
  });
  it('منحنى الإصبع ومعكوسه متطابقان: الإطلاق يبدأ من موضع الإصبع تمامًا', () => {
    const c = bezier(EASE.move);
    for (const v of [0.05, 0.3, 0.5, 0.82, 0.97]) expect(c.ease(c.invert(v))).toBeCloseTo(v, 3);
  });
});

describe('الوصل: الحياة', () => {
  const { document } = parseHTML('<!doctype html><html><body><div id="h"></div></body></html>');
  globalThis.matchMedia ??= () => ({ matches: false });
  /** محرّك حركة بديل يسجّل ويُنهى باليد. */
  function fake(node) {
    const list = [];
    node.animate = (frames, timing) => {
      const a = {
        frames, timing, currentTime: 0, playbackRate: 1, state: 'running',
        effect: { updateTiming(t) { Object.assign(a.timing, t); }, getComputedTiming: () => ({ progress: a.currentTime / timing.duration }) },
        pause() { a.state = 'paused'; },
        // مواصفة Web Animations: play() المعكوسة وزمنها ≤ 0 تقفز إلى النهاية، والأمامية وقد بلغت النهاية تعود إلى الصفر
        play() { if (a.playbackRate < 0 && a.currentTime <= 0) a.currentTime = timing.duration; else if (a.playbackRate > 0 && a.currentTime >= timing.duration) a.currentTime = 0; a.state = 'running'; },
        cancel() { a.state = 'idle'; },
      };
      list.push(a);
      return a;
    };
    return list;
  }
  it('السحب يمسك الحركة، والإفلات يكملها أو يعيدها، والنهاية مرة واحدة ثم تُحرَّر', () => {
    const n = document.createElement('i'), list = fake(n), ends = [];
    const t = track([[n, []]], { held: true, onEnd: (on) => ends.push(on) });
    t.seek(0.4);
    expect(list[0].currentTime).toBeCloseTo(DUR.join * 0.4, 1);
    expect(t.progress()).toBe(0.4);
    t.release(false);
    expect(list[0].playbackRate).toBe(-1);
    expect(list[0].timing.easing).toBe(EASE.move);
    list[0].onfinish(); list[0].onfinish?.();
    expect(ends).toEqual([false]);
    expect(list[0].state).toBe('idle');
  });
  it('إصبع رجع إلى حيث بدأ ثم أفلت: تنتهي في مكانها، ولا تقفز إلى العمل التالي ثم ترجع منه', () => {
    const n = document.createElement('i'), list = fake(n), ends = [];
    const t = track([[n, []]], { held: true, onEnd: (on) => ends.push(on) });
    t.seek(0.5);
    t.seek(0);
    t.release(false);
    t.resume();
    expect(list[0].currentTime).toBe(0);
    expect(ends).toEqual([false]);
    expect(t.over).toBe(true);
  });
  it('المقاطعة تُسقط ما قبلها بلا أن تعلن نهايته', () => {
    const n = document.createElement('i'), list = fake(n), ends = [];
    const t = track([[n, []]], { onEnd: () => ends.push(1) });
    t.drop();
    expect(ends).toEqual([]);
    expect(list[0].state).toBe('idle');
    expect(t.over).toBe(true);
  });
  it('نافذة بلا محرّك حركة (جهاز قديم): تنتقل فورًا وتبقى بصورة واحدة', () => {
    const j = createJoint(document.getElementById('h'));
    const spec = (id) => ({ id, image: { src: `${id}.jpg`, a: 1.5, x: 0.5, y: 0.5 }, place: (n) => { n.className = `jt ${id}`; }, rest: {} });
    j.show(spec('a'));
    let done = 0;
    j.go(spec('b'), { onEnd: () => { done += 1; } });
    expect(done).toBe(1);
    expect(j.node.className).toBe('jt b');
    expect([...j.node.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['b.jpg']);
    j.destroy();
    expect(document.getElementById('h').childElementCount).toBe(0);
  });
  it('طيران بين صفحتين: `melt` يُظهر الوجهة تحت الطائر ويذيبه فيها، ثم لا يبقى منه شيء', () => {
    const root = document.createElement('div'), hero = document.createElement('div');
    document.body.append(root);
    const heroAnims = fake(hero), proto = Object.getPrototypeOf(Object.getPrototypeOf(hero));
    const all = [];
    proto.animate = function animate(frames, timing) { const a = { frames, timing, currentTime: 0, playbackRate: 1, effect: { updateTiming() {}, getComputedTiming: () => ({ progress: 0 }) }, pause() {}, play() {}, cancel() {} }; all.push(a); return a; };
    try {
      const flight = createFlight(root);
      flight.join({ x: 0, y: 0, w: 100, h: 150 }, { x: 0, y: 0, w: 400, h: 225 }, { images: [{ src: 'a.jpg', a: 0.67, x: 0.5, y: 0.5 }], melt: hero });
      expect(flight.busy).toBe(true);
      expect(heroAnims[0].frames.map((f) => f.opacity)).toEqual([0, 0, 1, 1]);
      for (const a of [...heroAnims, ...all]) a.onfinish?.();
      expect(flight.busy).toBe(false);
      expect(root.childElementCount).toBe(0);
    } finally { delete proto.animate; }
  });
  it('قائمة تتبدل: المشترك يُعرف بمفتاحه ولا يدخل كجديد، وتقليل الحركة لا يترك مغادرًا', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const item = (k) => { const n = document.createElement('b'); n.setAttribute('data-join', k); n.getBoundingClientRect = () => ({ left: 0, top: 0, right: 90, bottom: 90, width: 90, height: 90 }); n.animate = undefined; return n; };
    root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 90, bottom: 90, width: 90, height: 90 });
    root.append(item('x'), item('y'));
    const view = document.defaultView;
    view.innerHeight = 800;
    const x2 = item('x'), z = item('z');
    const { fresh } = flipKeyed(root, () => root.replaceChildren(x2, z));
    expect(fresh).toEqual([z]);
    expect([...root.children].filter((n) => !n.classList.contains('jt-gone'))).toEqual([x2, z]);
    expect(root.querySelectorAll('.jt-gone').length).toBe(0);
  });
});
