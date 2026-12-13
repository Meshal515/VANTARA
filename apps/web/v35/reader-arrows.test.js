import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { glyph } from './icons.js';

// «السابق» في يمين الشريط و«التالي» في يساره: كل سهم يتجه إلى الخارج، لا إلى عكس فعله
it('reader chapter arrows point the way they travel in a right-to-left strip', () => {
  const source = readFileSync(new URL('./reader.js', import.meta.url), 'utf8');
  const used = (act) => source.match(new RegExp(`iconButton\\('(skip\\w+)'[^\\n]*act: '${act}'`))[1];
  expect(used('prevChapter')).toBe('skipNext'); // المصمتة ▶| تتجه يمينًا
  expect(used('nextChapter')).toBe('skipPrev'); // المصمتة |◀ تتجه يسارًا
  expect(glyph('skipNext')).toContain('d="M17.20 18.10'); // عمودها في اليمين
  expect(glyph('skipPrev')).toContain('d="M20.40 16.48'); // رأس مثلثها في اليسار
});
