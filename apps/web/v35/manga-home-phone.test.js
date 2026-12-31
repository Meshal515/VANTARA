import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { declarations } from '../../../tools/agent/design-language.mjs';

// المالك (31 ديسمبر 2026): رئيسية المانجا على الجوال «لا تلمسها نهائيًا». مقاساتها في ملف واحد لا يصل إليه سلّم المقاسات.
const css = readFileSync(new URL('./manga-home-phone.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

it('القفل محصور بها وتحت 700، ويُحمَّل بعد كل ورقة فلا يغلبه شيء', () => {
  const all = declarations(css);
  expect(all.length).toBeGreaterThan(300);
  for (const d of all) { expect(d.at, d.sel).toMatch(/^@media \(max-width: 699px\)/); for (const s of d.sel.split(/,\s*(?![^()]*\))/)) expect(s).toContain('#mangaHome'); }
  const sheets = [...html.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  expect(sheets.at(-1)).toBe('/v35/manga-home-phone.css');
});

it('قيمه كما اعتمدها: تغييره بأمر المالك وحده', () => {
  expect(createHash('sha256').update(css).digest('hex').slice(0, 16)).toBe('d2a60395f4ac7450');
});
