// غلاف عمل فُتح من صفحة مصدر خلف التحقق: المتصفح يُرفض، والمحرك الأصلي حفظ الصورة بجلسة المصدر. تُعرض هي بدل مربع فارغ.
import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('./covers.js', () => ({ cachedCover: (url) => (url === 'https://site.test/cover.jpg' ? '/_capacitor_file_/c.jpg' : null) }));
import { cachedCover } from './covers.js';
import { createCinemaBits } from './cinema/bits.js';

class FakeImage {
  dataset = {}; style = {}; names = new Set(); tried = [];
  classList = { add: (c) => this.names.add(c) };
  set src(v) { this.tried.push(v); this.now = new URL(v, 'https://localhost/').href; }
  get src() { return this.now; }
}
const animeImage = () => {
  const text = readFileSync(new URL('./anime.js', import.meta.url), 'utf8');
  const at = text.indexOf('  function image(src');
  return new Function('Image', 'cachedCover', 'healImage', `${text.slice(at, text.indexOf('\n  }\n', at) + 5)}\nreturn image;`)(FakeImage, cachedCover, () => false);
};

it.each([
  ['الأنمي', animeImage],
  ['السينما', () => { vi.stubGlobal('Image', FakeImage); vi.stubGlobal('location', { href: 'https://localhost/' }); vi.stubGlobal('innerWidth', 390); vi.stubGlobal('matchMedia', () => ({ matches: false })); return createCinemaBits({}).image; }],
])('%s: بعد فشل كل الروابط تُعرض النسخة المحفوظة مرة واحدة، ومن لا نسخة له يُعلَّم فاشلًا', (_name, make) => {
  vi.useFakeTimers();
  const image = make();
  const run = (img) => { for (let i = 0; i < 6 && !img.names.has('failed'); i += 1) { img.onerror(); vi.runAllTimers(); } };
  const img = image('https://site.test/cover.jpg', 'x', { fallback: 'https://site.test/other.jpg' });
  run(img);
  expect(img.tried.filter((x) => x === '/_capacitor_file_/c.jpg')).toHaveLength(1);
  expect(img.tried.indexOf('/_capacitor_file_/c.jpg')).toBeGreaterThan(img.tried.indexOf('https://site.test/other.jpg'));
  const none = image('https://site.test/none.jpg');
  run(none);
  expect(none.names.has('failed')).toBe(true);
  expect(none.tried.every((x) => x.startsWith('https://site.test/'))).toBe(true);
  vi.useRealTimers();
});
