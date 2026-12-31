import { describe, expect, it, vi } from 'vitest';
import { HANDOFF, platesAt, settles } from './join.js';

it('اللوحان ملتصقان بحافة واحدة طوال السحب، في الاتجاهين', () => {
  const x = (t) => Number(/translate3d\(([-\d.]+)px/.exec(t)[1]);
  for (const p of [0.1, 0.5, 0.9]) { const at = platesAt(p, 400); expect(x(at.current.transform) - x(at.other.transform)).toBeCloseTo(400); }
  for (const p of [-0.1, -0.5, -0.9]) { const at = platesAt(p, 400); expect(x(at.other.transform) - x(at.current.transform)).toBeCloseTo(400); }
  // عند التمام الجار في مكان الأول بلا ميل
  expect(platesAt(1, 400).other.transform).toBe('translate3d(0.0px, 0px, 0px) rotateY(0.00deg)');
});

it('لقطة ترجع إلى مكانها: الصورة ظاهرة كاملة في كل لحظة من التسليم، والأصل لا يُرى قبل أن تصل فوقه', () => {
  const at = (keys, p) => { const list = keys.map((k, i) => [k.offset ?? (i ? 1 : 0), k.opacity]), n = list.findIndex(([o]) => o >= p); if (n <= 0) return list[0][1]; const [a, b] = [list[n - 1], list[n]]; return a[1] + (b[1] - a[1]) * ((p - a[0]) / (b[0] - a[0] || 1)); };
  for (let p = 0; p <= 1; p += 0.005) {
    const seen = 1 - (1 - at(HANDOFF.under, p)) * (1 - at(HANDOFF.over, p));
    expect(seen).toBeGreaterThan(0.99);
    if (p < 0.9) expect(at(HANDOFF.under, p)).toBe(0);
  }
});

it('سحبة قصيرة ترجع، والطويلة أو المرمية في اتجاهها تكتمل، والرمية عكسها ترجع', () => {
  expect(settles(0.1, 0)).toBe(false);
  expect(settles(0.4, 0)).toBe(true);
  expect(settles(0.1, 0.9)).toBe(true);
  expect(settles(0.1, -0.9)).toBe(false);
  expect(settles(-0.1, -0.9)).toBe(true);
});

describe('نافذة تكبر (دخول الموسم): بلاغ المالك «فيه وميض»', async () => {
  const { joinThrough, windowFrames } = await import('./join.js');
  const phone = [{ left: 12, top: 520, width: 92, height: 104 }, { left: 0, top: 0, width: 390, height: 460 }];
  const pc = [{ left: 700, top: 520, width: 130, height: 150 }, { left: 0, top: 0, width: 990, height: 500 }];
  it('الصورة في النافذة وخلفها واحدة في كل مفتاح، تبدأ بمقاس الرقم وتنتهي مشهدًا في مكانه', () => {
    for (const [a, hero] of [phone, pc]) {
      const { maps, win, pic } = windowFrames(a, hero);
      for (const { A, P, I } of maps) for (const q of [{ x: 0, y: 0 }, { x: 200, y: 300 }]) {
        // نقطة من الصورة داخل النافذة: تحويلها ثم تحويل النافذة = تحويل الصورة التي خلفها
        expect(P.s * (I.s * q.x + I.x) + P.x).toBeCloseTo(A.s * q.x + A.x, 6);
        expect(P.s * (I.s * q.y + I.y) + P.y).toBeCloseTo(A.s * q.y + A.y, 6);
      }
      expect(maps.at(-1).A.s).toBeCloseTo(1, 9);
      expect(maps.at(-1).A.x).toBeCloseTo(0, 6);
      expect(maps.at(-1).A.y).toBeCloseTo(0, 6);
      // المفتاح الأول: الرقم في مكانه وبمقاسه، فلا قفزة عند اللمس
      expect(maps[0].P.s).toBeCloseTo(0.25, 6);
      expect([win[0].opacity, win.at(-1).opacity]).toEqual([1, 0]);
      expect(pic).toHaveLength(25);
    }
  });
  it('الصورة تغطي الرقم كله حتى تملأ الشاشة ما حوله: لا طرف فارغ', () => {
    for (const [a, hero] of [phone, pc]) {
      for (const { A, P } of windowFrames(a, hero).maps.slice(0, 14)) {
        expect(P.s * a.width * 4).toBeLessThanOrEqual(A.s * hero.width + 0.01);
        expect(P.s * a.height * 4).toBeLessThanOrEqual(A.s * hero.height + 0.01);
      }
    }
  });
  it('تعذر الوصل (تقليل الحركة أو بلا مكان): يرجع false ولا يبدّل شيئًا، فيبدّل من ناداه', () => {
    const swap = vi.fn();
    const root = { querySelector: () => null };
    expect(joinThrough({ root, from: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) }, image: 'x', hero: { left: 0, width: 390, height: 400 }, swap })).toBe(false);
    expect(swap).not.toHaveBeenCalled();
  });
});
