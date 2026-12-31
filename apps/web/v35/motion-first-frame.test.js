/**
 * أول إطار من أي حركة هو أول مفاتيحها. بلا تعبئة للخلف يعرض المتصفح الوضع **النهائي** إطارًا واحدًا حين يتأخر بدء الحركة عن
 * الإطار (قيس في WebView الحقيقي، 31 ديسمبر 2026): صورة تظهر كاملة ثم تخفت من الصفر، وزر يقفز إلى نهايته ثم يرجع.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

it('run: «none» لا تثبّت النهاية، لكن البداية تبدأ من أول مفتاح', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const { run } = await import('./motion-system.js');
  const asked = [], node = { animate: (frames, o) => { asked.push(o.fill); return { cancel() {} }; } };
  run(node, [{ opacity: 0 }, { opacity: 1 }], { fill: 'none' });
  run(node, [{ opacity: 0 }, { opacity: 1 }]);
  expect(asked).toEqual(['backwards', 'both']);
  vi.unstubAllGlobals();
});

it('لا حركة تُكتب بمدتها في الشاشات بلا تعبئة', () => {
  const root = new URL('.', import.meta.url).pathname, bare = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name));
      else if (e.name.endsWith('.js') && !e.name.endsWith('.test.js')) {
        for (const [i, line] of readFileSync(join(dir, e.name), 'utf8').split('\n').entries()) {
          if (line.includes('.animate(') && /\{ duration[^{}]*\}\)/.test(line) && !line.includes('fill')) bare.push(`${e.name}:${i + 1}`);
        }
      }
    }
  };
  walk(root);
  expect(bare).toEqual([]);
});
