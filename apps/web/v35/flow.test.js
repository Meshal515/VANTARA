import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { copyLayers, createFlow, frames, pictureLayers, steadyLayers } from './flow.js';

// بلاغ المالك (30 ديسمبر 2026، بمقطعه): «وميض، اهتزاز، يختفي ويرجع» وهو يقلّب البنر. الإثبات هنا أن ما تراه العين لا يقفز
// في أي لحظة: سحب، ورفع، ومسك في منتصف الحركة، ورجوع، وقلبتان متتاليتان.
const now = { t: 0 };
let live = [];
/** عنصر حركته زمنها بيد الاختبار، ووضعه الظاهر يُقرأ كما يرسمه المتصفح. */
function node(name) {
  const n = { name, style: {}, anim: null };
  n.animate = (set, { duration }) => {
    const a = { set, start: now.t, duration, done: false, cancel() { if (n.anim === a) n.anim = null; }, effect: { getComputedTiming: () => ({ progress: Math.min(1, (now.t - a.start) / duration) }) } };
    n.anim = a; live.push(a);
    return a;
  };
  n.seen = () => {
    const read = (s) => ({ x: Number(/translate3d\((-?[\d.]+)px/.exec(s.transform ?? '')?.[1] ?? 0), o: s.opacity === undefined || s.opacity === '' ? null : Number(s.opacity) });
    if (!n.anim) return read(n.style);
    const p = Math.min(1, (now.t - n.anim.start) / n.anim.duration) * (n.anim.set.length - 1), k = Math.min(n.anim.set.length - 2, Math.floor(p)), a = read(n.anim.set[k]), b = read(n.anim.set[k + 1]);
    return { x: a.x + (b.x - a.x) * (p - k), o: a.o + (b.o - a.o) * (p - k) };
  };
  return n;
}
const pass = (ms, each) => { for (let i = 0; i < ms; i += 8) { now.t += 8; for (const a of [...live]) if (!a.done && now.t - a.start >= a.duration) { a.done = true; a.onfinish?.(); } each(); } };

function banner(count = 5, onTurn = null) {
  const works = Array.from({ length: count }, (_, i) => ({ art: node(`art${i}`), copy: node(`copy${i}`), acts: node(`acts${i}`) }));
  const flow = createFlow({
    layers: (a, b, side) => (works.forEach((w, i) => { w.art.style.zIndex = i === a ? '-2' : i === b ? '-1' : '-3'; }), [
      ...pictureLayers(works[a].art, works[b]?.art, side, 390),
      ...copyLayers([works[a].copy], b === null ? [] : [works[b].copy], side, 390),
      ...steadyLayers([works[a].acts], b === null ? null : [works[b].acts]),
    ]),
    onTurn,
  });
  flow.set(0);
  /** كما تراه العين: ما ليس عليه أسلوب فهو ظاهر إن كان الحالي، ومخفي (flow-off) إن لم يكن. */
  const look = () => Object.fromEntries(works.flatMap((w, i) => ['art', 'copy', 'acts'].map((k) => { const s = w[k].seen(); return [w[k].name, { x: s.x, o: s.o ?? (flow.at === i ? 1 : 0) }]; })));
  return { flow, works, look };
}

describe('تقدّم واحد لعملين: لا قفزة في أي لحظة', () => {
  beforeEach(() => {
    now.t = 0; live = [];
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('document', { documentElement: { dataset: {} } });
  });
  afterEach(() => vi.unstubAllGlobals());

  /** أكبر فرق بين إطارين متتاليين على عنصر تراه العين. */
  const watcher = (look) => {
    let last = look();
    const worst = { x: 0, o: 0, who: '' };
    return { worst, tick: () => {
      const next = look();
      for (const k of Object.keys(next)) {
        const solid = Math.min(last[k].o, next[k].o);
        const dx = solid > 0.05 ? Math.abs(next[k].x - last[k].x) : 0, d = Math.abs(next[k].o - last[k].o);
        if (dx > worst.x) { worst.x = dx; worst.who = k; }
        // صورة معتمة تحت غيرها: زوالها لا يُرى
        if (!k.startsWith('art') && d > worst.o) { worst.o = d; worst.who = k; }
      }
      last = next;
    } };
  };
  const finger = (flow, tick, side, from, to, base) => { for (let i = 0; i <= 20; i += 1) { flow.pose((base + side + 5) % 5, side, from + (to - from) * (i / 20)); tick(); } };

  it('إلغاء WebView للحركة لا يترك عنوان العمل السابق ولا طبقات معلقة', () => {
    const { flow, works, look } = banner();
    flow.go(1, 1);
    works[0].art.anim.oncancel?.();
    expect(flow.moving).toBe(false);
    expect(flow.at).toBe(1);
    expect(look()).toMatchObject({ art0: { o: 0 }, copy0: { o: 0 }, art1: { o: 1 }, copy1: { o: 1 } });
    expect(works[1].art.anim).toBeNull();
  });

  it('اللمسة قبل أول إطار لا تقفز إلى نهاية الحركة', () => {
    const { flow, works, look } = banner();
    flow.go(1, 1);
    works[0].art.anim.effect.getComputedTiming = () => ({ progress: null });
    flow.take();
    expect(look().copy0.o).toBe(1);
    expect(look().art1.o).toBe(0);
  });
  it('السحب المستمر يحرّك الطبقات نفسها دون بناء خطة جديدة لكل عينة', () => {
    const n = node('title');
    const layers = vi.fn(() => [{ node: n, at: (t) => ({ x: t * 100 }) }]);
    const flow = createFlow({ layers });
    flow.set(0);
    for (let i = 1; i <= 30; i++) flow.pose(1, 1, i / 100);
    expect(n.seen().x).toBe(30);
    expect(layers).toHaveBeenCalledOnce();
    flow.pose(2, -1, 0.1);
    expect(layers).toHaveBeenCalledTimes(2);
  });

  it('سحب ثم رفع: القديم لا يرجع كاملًا لحظة الرفع، والكلام يكمل من مكانه', () => {
    const { flow, look } = banner(), w = watcher(look);
    finger(flow, w.tick, 1, 0, 0.45, 0);
    const old = look().copy0.o;
    flow.go(1, 1, { duration: 420 });
    w.tick();
    expect(look().copy0.o).toBeLessThanOrEqual(old + 0.001);
    const seen = [];
    pass(440, () => { w.tick(); seen.push(look().copy0.o); });
    expect(seen.every((o, i) => i === 0 || o <= seen[i - 1] + 0.001)).toBe(true);
    expect(flow.at).toBe(1);
    expect(look()).toMatchObject({ copy0: { o: 0 }, copy1: { o: 1, x: 0 }, acts1: { o: 1 }, art1: { o: 1, x: 0 } });
    expect(w.worst.o).toBeLessThan(0.06);
    expect(w.worst.x).toBeLessThan(14);
  });

  it('مسكه في منتصف الحركة ثم قلبه ثانية، وثالثة عكسها: لا قفزة، ولا بقايا', () => {
    const { flow, look } = banner(), w = watcher(look);
    for (const [side, wait] of [[1, 64], [1, 120], [-1, 40], [1, 200], [-1, 90], [-1, 24]]) {
      const at = flow.at ?? 0;
      flow.take();
      w.tick();
      const base = flow.at;
      expect(Math.abs(base - at)).toBeLessThanOrEqual(4);
      finger(flow, w.tick, side, 0, 0.4, base);
      flow.go((base + side + 5) % 5, side, { duration: 420 });
      pass(wait, w.tick);
    }
    pass(600, w.tick);
    expect(w.worst.o, w.worst.who).toBeLessThan(0.13);
    expect(w.worst.x, w.worst.who).toBeLessThan(26);
    const shown = Object.entries(look()).filter(([, v]) => v.o > 0).map(([k]) => k);
    expect(shown.sort()).toEqual([`acts${flow.at}`, `art${flow.at}`, `copy${flow.at}`].sort());
  });

  // مقطع المالك (1 يناير 2027، اكتشف): قلب البنر ورجع قبل أن يهدأ، فظهرت صورة السابق كاملة إطارًا ثم خفتت. الصور معتمة فوق بعض، فما
  // تراه العين من كل صورة = شفافيتها في ما تركه ما فوقها. الاختبارات السابقة كانت تستثني الصور فلم تره
  it('قلبة ورجوع قبل أن تهدأ: ما يُرى من كل صورة لا يقفز، في أي نقطة ولأي جار', () => {
    for (const wait of [8, 64, 120, 240, 380, 412]) for (const back of [-1, 1]) for (const release of [true, false]) {
      now.t = 0; live = [];
      const { flow, works } = banner();
      const shares = () => {
        const up = works.map((w, i) => ({ i, z: Number(w.art.style.zIndex || 0), o: w.art.seen().o ?? (flow.at === i ? 1 : 0) })).sort((p, q) => q.z - p.z);
        let clear = 1; const out = {};
        for (const { i, o } of up) { out[i] = clear * o; clear *= 1 - o; }
        return out;
      };
      let last = shares(), worst = 0;
      const tick = () => { const next = shares(); for (const k of Object.keys(next)) worst = Math.max(worst, Math.abs(next[k] - last[k])); last = next; };
      finger(flow, tick, 1, 0, 0.4, 0);
      if (release) flow.go(1, 1, { duration: 420 }); else flow.back({ duration: 420 });
      pass(wait, tick); flow.take(); tick();
      finger(flow, tick, back, 0, 0.5, flow.at);
      flow.go((flow.at + back + 5) % 5, back, { duration: 420 }); pass(600, tick);
      expect(worst, `بعد ${wait}ms، الجهة ${back}، ${release ? 'قُلب' : 'رجع'}`).toBeLessThan(0.13);
      expect(Object.values(last).reduce((m, v) => m + v, 0)).toBeCloseTo(1, 2);
    }
  });

  // مقطع المالك (31 ديسمبر 2026): قلب البنر ولمس «شاهد» قبل أن يهدأ، فذاب الزر تحت إصبعه ولم يفتح شيء، ثم رجع دفعة واحدة
  it('لمسة في آخر القلبة: أزرار العمل الجديد لا تخفت لحظة، وتُلمس من لحظة القلب', () => {
    const turned = [], { flow, look } = banner(5, (i) => turned.push(i));
    flow.go(1, 1, { duration: 420 });
    expect(turned).toEqual([1]);
    pass(300, () => {});
    flow.take();
    const held = look().acts1.o, seen = [];
    flow.back({ duration: 420 });
    pass(440, () => seen.push(look().acts1.o));
    expect(held).toBeGreaterThan(0.6);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(held - 0.001);
    expect(turned).toEqual([1, 1]);
  });

  it('سحبة رجعت: يعود من حيث تراه العين، والعمل نفسه يبقى', () => {
    const { flow, look } = banner(), w = watcher(look);
    finger(flow, w.tick, -1, 0, 0.5, 0);
    flow.back({ duration: 360 });
    pass(400, w.tick);
    expect(flow.at).toBe(0);
    expect(w.worst.o).toBeLessThan(0.06);
  });

  it('الأزرار لا تخفت: مجموع الطبقتين كامل في كل إطار، ولا تتحرك', () => {
    const { flow, look } = banner();
    const sum = () => { const l = look(); expect(l.acts0.o + l.acts1.o).toBeCloseTo(1, 2); expect(l.acts0.x).toBe(0); expect(l.acts1.x).toBe(0); };
    finger(flow, sum, 1, 0, 0.5, 0);
    flow.go(1, 1, { duration: 420 });
    pass(440, sum);
  });

  it('الصورة لا تكشف حافة: تكبيرها يغطي إزاحتها في كل لحظة', () => {
    for (const { at } of pictureLayers({}, {}, 1, 390)) for (let t = 0; t <= 1; t += 0.05) { const { x, s } = at(t); expect((390 * (s - 1)) / 2 + 0.001).toBeGreaterThanOrEqual(Math.abs(x)); }
  });

  it('المفاتيح تبدأ مما على الشاشة وتنتهي في مكانها', () => {
    const set = frames({ at: (t) => ({ x: 100 * t, o: 1 - t }) }, 0.2, 1, { x: 60, y: 0, s: 1, o: 0.3 });
    expect(set[0].x).toBeCloseTo(60, 6);
    expect(set[0].o).toBeCloseTo(0.3, 6);
    expect(set.at(-1)).toMatchObject({ x: 100, o: 0 });
  });
});
