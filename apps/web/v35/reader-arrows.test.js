import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { glyph } from './icons.js';

// «السابق» في يمين الشريط و«التالي» في يساره: كل سهم يتجه إلى الخارج، لا إلى عكس فعله
it('reader chapter arrows point the way they travel in a right-to-left strip', () => {
  const source = readFileSync(new URL('./reader.js', import.meta.url), 'utf8');
  const used = (act) => source.match(new RegExp(`iconButton\\('(skip\\w+)'[^\\n]*act: '${act}'`))[1];
  expect(used('prevChapter')).toBe('skipNext'); // المصمتة ▶| تتجه يمينًا
  expect(used('nextChapter')).toBe('skipPrev'); // المصمتة |◀ تتجه يسارًا
  // العمود (أضيق أجزاء الرمز) في الجهة التي يتجه إليها السهم: يُقرأ من الرسم نفسه، لا من نصه
  const bar = (name) => {
    // المسار فروق متتابعة (M ثم l): مدى كل جزء أفقيًا، وأضيقها هو العمود
    const rings = [...glyph(name).matchAll(/M([-\d.]+) [-\d.]+l([^z]*)z/g)].map(([, x0, body]) => { const d = body.match(/-?\d*\.?\d+/g).map(Number); let x = Number(x0); const xs = [x]; for (let i = 0; i < d.length; i += 2) xs.push(x += d[i]); return [Math.min(...xs), Math.max(...xs)]; });
    const [a, b] = rings.sort((p, q) => (p[1] - p[0]) - (q[1] - q[0]))[0]; return (a + b) / 2;
  };
  expect(bar('skipNext')).toBeGreaterThan(14);
  expect(bar('skipPrev')).toBeLessThan(10);
});
