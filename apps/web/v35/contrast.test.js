import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { NEUTRAL } from './appearance.js';

// المالك (30 ديسمبر 2026): «أهم شيء عندي التباين عندنا ضعيف… من أقوى الأشياء اللي لازم تكون في الخطوط الثانوية».
// كان أبهت نص 2.5 إلى 1 على أفتح سطح. كل درجات النص تُقرأ الآن على أفتح سطح في التطبيق (4.5 حد WCAG AA).
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const LIGHTEST = '#222222';

it('كل درجات النص الثانوي مقروءة على أفتح سطح، وبينها تدرّج واضح', () => {
  const found = [];
  for (const file of ['core.css', 'anime.css', 'cinema.css', '../pwa/player/player.css', 'appearance.js']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const [, level, hex] of text.matchAll(/--text-([234])['"]?:\s*['"]?(#[0-9a-fA-F]{6})/g)) found.push([file, Number(level), hex]);
  }
  expect(found.length).toBeGreaterThan(25);
  for (const [file, level, hex] of found) expect(ratio(hex, LIGHTEST), `${file} --text-${level} ${hex}`).toBeGreaterThanOrEqual({ 2: 9, 3: 6, 4: 4.5 }[level]);
  expect(ratio(NEUTRAL['--text-3'], LIGHTEST) - ratio(NEUTRAL['--text-4'], LIGHTEST)).toBeGreaterThan(1);
});
