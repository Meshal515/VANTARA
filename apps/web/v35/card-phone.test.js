/**
 * عنصر أُضيف للشاشة العريضة وحدها وإخفاؤه مكتوب داخل شرطها: يظهر على الجوال. اسم العمل في «تشكيلة اليوم» خرج هكذا سبعة أسطر
 * فوق موعده (31 ديسمبر 2026). كل صنف تخفيه card-life.css داخل `min-width` يجب أن يكون مخفيًا خارجه أيضًا.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** نص الورقة خارج كل قاعدة شرطية، ونص ما بداخل `min-width`. */
function split(source) {
  let outside = '', wide = '', i = 0;
  while (i < source.length) {
    const at = source.indexOf('@', i);
    if (at < 0) { outside += source.slice(i); break; }
    outside += source.slice(i, at);
    const open = source.indexOf('{', at), semi = source.indexOf(';', at);
    if (open < 0 || (semi >= 0 && semi < open)) { i = semi + 1; continue; }
    let depth = 1, end = open + 1;
    for (; end < source.length && depth; end += 1) depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0;
    if (/^@media[^{]*min-width/.test(source.slice(at, open))) wide += source.slice(open + 1, end - 1);
    i = end;
  }
  return { outside, wide };
}
const HIDDEN = /(?:^|\})\s*\.v35 \.([\w-]+)\s*\{\s*display:\s*none;?\s*\}/g;

it('ما تخفيه بطاقات الشاشة العريضة مخفي على الجوال', () => {
  const life = split(css('./card-life.css'));
  const everywhere = ['./card-life.css', './anime.css', './core.css'].map((f) => split(css(f)).outside).join('\n');
  const wideOnly = [...life.wide.matchAll(HIDDEN)].map((m) => m[1]);
  const base = new Set([...everywhere.matchAll(HIDDEN)].map((m) => m[1]));
  expect(wideOnly.filter((name) => !base.has(name))).toEqual([]);
  expect(base.has('ah-cover-name')).toBe(true);
});
