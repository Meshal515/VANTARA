import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { guardImages, setImageRescue } from './image-heal.js';

let doc, heard;
// أحداث الصور لا تصعد: تُسمع في طور الالتقاط، وlinkedom لا ينفّذه، فيُنادى المستمع نفسه كما يناديه المتصفح
beforeEach(() => { vi.useFakeTimers(); ({ document: doc } = parseHTML('<html><body></body></html>')); heard = {}; guardImages({ addEventListener: (type, fn, capture) => { if (capture === true) heard[type] = fn; } }); });
afterEach(() => { vi.useRealTimers(); setImageRescue(null); });
const image = (src) => { const i = doc.createElement('img'); i.src = src; doc.body.append(i); return i; };
const fire = async (i, type) => { heard[type]({ target: i }); await vi.advanceTimersByTimeAsync(1); };

it('صورة فشلت في أي شاشة تختفي في لحظتها، ومحرّك مصدرها يجلبها فتظهر', async () => {
  setImageRescue(vi.fn(async () => 'file:///covers/1.jpg'));
  const i = image('https://source.test/lookism.jpg');
  await fire(i, 'error');
  expect(i.getAttribute('src')).toBe('file:///covers/1.jpg');
  expect(i.classList.contains('img-dead')).toBe(true);
  await fire(i, 'load');
  expect(i.classList.contains('img-dead')).toBe(false);
});
it('رابط ميت عند المحرّك أيضًا يبقى مخفيًا، ولا يُسأل عنه المحرّك مع كل بطاقة', async () => {
  const ask = vi.fn(async () => null); setImageRescue(ask);
  const a = image('https://source.test/gone.jpg'), b = image('https://source.test/gone.jpg');
  await fire(a, 'error'); await fire(b, 'error');
  expect([ask.mock.calls.length, a.classList.contains('img-dead'), b.classList.contains('img-dead')]).toEqual([1, true, true]);
});
it('شاشة لها بديلها تتولى الأمر وحدها', async () => {
  const ask = vi.fn(async () => 'file:///x.jpg'); setImageRescue(ask);
  const i = image('https://source.test/a.jpg'); i.onerror = () => {};
  await fire(i, 'error');
  expect(ask).not.toHaveBeenCalled();
});
