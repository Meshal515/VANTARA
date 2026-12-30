import { readFileSync, readdirSync, statSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { sameFrame, sharpFrame, sharpNow } from './same-frame.js';

// بلاغ المالك (30 ديسمبر 2026) بصورتين من فيديو: رقم الموسم 5 يفتح على صحراء ثم تصير مطعمًا. metahub يحيل المقاسين إلى
// صورتين مختلفتين في TMDB (قيس يوم الإصلاح: tUQRcTWPJKMkQRMkFspcwuYDF29 لمقاس 780، وغيرها للأصل).
const mid = (e) => `https://episodes.metahub.space/tt0903747/5/${e}/w780.jpg`;

it('النسخة الواضحة هي الصورة نفسها باسمها، لا رابط المقاس الآخر', async () => {
  const ask = vi.fn(async () => ({ url: 'https://image.tmdb.org/t/p/w780/tUQRcTWPJKMkQRMkFspcwuYDF29.jpg' }));
  expect(sharpNow(mid(1))).toBeNull();
  const [a, b] = await Promise.all([sharpFrame(mid(1), ask), sharpFrame(mid(1), ask)]);
  expect(a).toBe('https://image.tmdb.org/t/p/original/tUQRcTWPJKMkQRMkFspcwuYDF29.jpg');
  expect([b, ask.mock.calls.length, sharpNow(mid(1))]).toEqual([a, 1, a]);
  expect(sameFrame(mid(1), a)).toBe(true);
  expect(sameFrame(mid(1), mid(1).replace('w780', 'original'))).toBe(false);
});

it('تعذّر السؤال أو إحالة غير معروفة: الصورة تبقى كما هي، ويُسأل ثانية بعد عودة الشبكة', async () => {
  expect(await sharpFrame(mid(2), async () => { throw new Error('offline'); })).toBeNull();
  expect(await sharpFrame(mid(2), async () => ({ url: 'https://image.tmdb.org/t/p/w780/back.jpg' }))).toMatch(/original\/back\.jpg$/);
  expect(await sharpFrame(mid(3), async () => ({ url: 'https://elsewhere.example/x.jpg' }))).toBeNull();
  const ask = vi.fn();
  for (const src of [null, 'https://img/a.jpg', 'https://episodes.metahub.space.evil.example/a/w780.jpg']) expect(await sharpFrame(src, ask)).toBeNull();
  expect(ask).not.toHaveBeenCalled();
});

it('حارس: لا ملف يخمّن رابط مقاس آخر من لقطة metahub', () => {
  const root = new URL('..', import.meta.url).pathname;
  const files = (dir) => readdirSync(`${root}/${dir}`).flatMap((f) => { const p = `${dir}/${f}`; return statSync(`${root}/${p}`).isDirectory() ? files(p) : /\.js$/.test(f) && !/\.test\.js$/.test(f) ? [p] : []; });
  const guess = [...files('lib'), ...files('v35')].filter((p) => p !== 'lib/same-frame.js' && /['"`/]original\.jpg/.test(readFileSync(`${root}/${p}`, 'utf8')));
  expect(guess).toEqual([]);
});
