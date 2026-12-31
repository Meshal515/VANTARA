import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// المالك (30 ديسمبر 2026): «أهم شيء عندي التباين عندنا ضعيف… من أقوى الأشياء اللي لازم تكون في الخطوط الثانوية».
// كان أبهت نص 2.5 إلى 1 على أفتح سطح. كل درجات النص تُقرأ الآن على أفتح سطح في التطبيق (4.5 حد WCAG AA).
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

it('كل درجات النص الثانوي مقروءة على أفتح سطح، وبينها تدرّج واضح', () => {
  // المصدر صار ملفًا واحدًا (tokens.css)، والحد يُقاس على أفتح سطح في الحالين: «أسود صافٍ» مشغّلًا ومطفأ
  const css = readFileSync(new URL('tokens.css', import.meta.url), 'utf8');
  const full = (h) => (h.length === 4 ? `#${[...h.slice(1)].map((c) => c + c).join('')}` : h);
  const text = Object.fromEntries([...css.matchAll(/--text-([1234]):\s*(#[0-9a-fA-F]{3,6});/g)].map((m) => [m[1], full(m[2])]));
  const lightest = [...css.matchAll(/--surface-3:\s*(#[0-9a-fA-F]{3,6});/g)].map((m) => full(m[1]));
  expect(Object.keys(text)).toHaveLength(4); expect(lightest).toHaveLength(2);
  for (const bg of lightest) for (const [level, min] of [['1', 12], ['2', 9], ['3', 6], ['4', 4.5]]) expect(ratio(text[level], bg), `--text-${level} على ${bg}`).toBeGreaterThanOrEqual(min);
  for (const bg of lightest) expect(ratio(text[3], bg) - ratio(text[4], bg)).toBeGreaterThan(1);
});
