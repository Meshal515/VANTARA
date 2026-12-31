/**
 * مستمع على شيء يعيش أطول من القشرة (window، document، matchMedia) بلا إلغاء يمسكها كلها بعد تبديل الحساب: عشر تبديلات ضاعفت عقد
 * الصفحة أربع مرات على المحاكي (31 ديسمبر 2026). أقسام القشرة تسجّل عبر `ctx.listen` الذي تلغيه القشرة، أو تلغي بنفسها.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const DIR = new URL('./', import.meta.url);
const GLOBAL = /(?:\b(?:window|document|globalThis|navigator|visualViewport)|\b\w*(?:mq|media|roomy)\w*)\??\.addEventListener\??\.?\(\s*'([\w:-]+)'/gi;

it('كل مستمع عام في أقسام القشرة له إلغاء باسمه', () => {
  const loose = [];
  const root = readFileSync(new URL('../shell.js', DIR), 'utf8');
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'))) {
    const source = readFileSync(new URL(file, DIR), 'utf8');
    for (const [, type] of source.matchAll(GLOBAL)) {
      const removed = new RegExp(`removeEventListener\\??\\.?\\(\\s*'${type}'`).test(source);
      const once = new RegExp(`'${type}'[^\\n]*once: true`).test(source);
      // قائمة «المزيد»: معالجها يُسلَّم للقشرة وهي تلغيه (closeDetailMenu)
      const handed = /ctx\.detailMenuAway = away/.test(source) && new RegExp(`document\\.removeEventListener\\('${type}', detailMenuAway`).test(root);
      if (!removed && !once && !handed) loose.push(`${file}: ${type}`);
    }
  }
  expect(loose).toEqual([]);
});
