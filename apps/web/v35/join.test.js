import { describe, expect, it, vi } from 'vitest';
import { platesAt, settles } from './join.js';

it('اللوحان ملتصقان بحافة واحدة طوال السحب، في الاتجاهين', () => {
  const x = (t) => Number(/translate3d\(([-\d.]+)px/.exec(t)[1]);
  for (const p of [0.1, 0.5, 0.9]) { const at = platesAt(p, 400); expect(x(at.current.transform) - x(at.other.transform)).toBeCloseTo(400); }
  for (const p of [-0.1, -0.5, -0.9]) { const at = platesAt(p, 400); expect(x(at.other.transform) - x(at.current.transform)).toBeCloseTo(400); }
  // عند التمام الجار في مكان الأول بلا ميل
  expect(platesAt(1, 400).other.transform).toBe('translate3d(0.0px, 0px, 0px) rotateY(0.00deg)');
});

it('سحبة قصيرة ترجع، والطويلة أو المرمية في اتجاهها تكتمل، والرمية عكسها ترجع', () => {
  expect(settles(0.1, 0)).toBe(false);
  expect(settles(0.4, 0)).toBe(true);
  expect(settles(0.1, 0.9)).toBe(true);
  expect(settles(0.1, -0.9)).toBe(false);
  expect(settles(-0.1, -0.9)).toBe(true);
});
