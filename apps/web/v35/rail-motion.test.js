import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync(new URL('./wide.css', import.meta.url), 'utf8');
const shell = readFileSync(new URL('./shell.js', import.meta.url), 'utf8');
const rule = (sel) => css.slice(css.indexOf(`${sel} {`)).split('}')[0];

// بلاغ المالك (30 ديسمبر 2026): «يوم أفتح السايد بار يتحرك يمين يسار بسرعة». الصفحة القديمة والجديدة كانتا تذوبان فوق
// بعضهما بعرض الشريط بينهما. إطاراتها قبل وبعد صُوّرت في Chromium؛ وهذا يحرس ما يمنع عودتها.
it('الصفحة الجديدة تنزلق من مكان القديمة ولا تذوب فوقها', () => {
  expect(rule('::view-transition-new(root)')).toMatch(/mix-blend-mode: normal;[^}]*animation: rail-content/);
  expect(rule('::view-transition-old(root),\n::view-transition-old(vantara-rail)')).toMatch(/animation: none/);
  expect(css).toMatch(/@keyframes rail-content \{ from \{ transform: translate3d\(var\(--rail-shift, 0px\), 0, 0\); \} \}/);
});

it('مسافة الانزلاق هي تغيّر عرض الشريط الفعلي، وتُزال بعد الحركة', () => {
  const body = shell.slice(shell.indexOf('  function toggleRail() {'), shell.indexOf('  /** الشعار: في الشريط المطويّ'));
  expect(body).toMatch(/swap\(\);[\s\S]*--rail-shift[\s\S]*getBoundingClientRect\(\)\.width - before/);
  expect(body).toMatch(/finished\.finally[\s\S]*delete html\.dataset\.rail[\s\S]*removeProperty\('--rail-shift'\)/);
});
