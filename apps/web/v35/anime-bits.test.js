// صورة «شاهد الحلقة» (31 ديسمبر 2026): اللقطة الأوضح تفشل فترجع إلى الغلاف المعروض نفسه بقصّة أخرى، فتقفز الصورة في إطار
import { parseHTML } from 'linkedom';
import { afterEach, expect, it, vi } from 'vitest';
import { createAnimeBits } from './anime/bits.js';

afterEach(() => vi.unstubAllGlobals());
const rig = () => {
  const { document } = parseHTML('<html><body><div><img class="an-img loaded" src="https://img/cover.jpg"></div></body></html>');
  vi.stubGlobal('document', document);
  let next = null;
  const bits = createAnimeBits({ el: null, button: null, image: (src, cls) => { next = document.createElement('img'); next.className = cls; next.src = src; return next; } });
  return { bits, shown: document.querySelector('img'), box: document.querySelector('div'), made: () => next, event: () => new (document.defaultView.Event)('load') };
};
const flush = () => new Promise((r) => setTimeout(r, 0));

it('an upgrade that failed and fell back to the very picture on screen changes nothing', async () => {
  const { bits, shown, box, made, event } = rig();
  let told = 0;
  bits.swapWhenReady(shown, 'https://img/still.jpg', {}, () => { told += 1; });
  made().src = 'https://img/cover.jpg'; // onerror في anime.js: البديل التالي
  made().dispatchEvent(event());
  await flush();
  expect(box.querySelectorAll('img')).toHaveLength(1);
  expect(box.firstElementChild).toBe(shown);
  expect(told).toBe(0);
});

it('a real upgrade still replaces it', async () => {
  const { bits, shown, box, made, event } = rig();
  bits.swapWhenReady(shown, 'https://img/still.jpg');
  made().dispatchEvent(event());
  await flush();
  expect(box.querySelector('img').src).toBe('https://img/still.jpg');
});
