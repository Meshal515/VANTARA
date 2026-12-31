/** رمز QR: المصفوفة نفسها التي قرأها ZXing في كل إصدار من 1 إلى 10 (31 ديسمبر 2026)؛ بصمتها تمنع تغيّرها. */
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { qrCanvas, qrMatrix } from './qr.js';

const sizes = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
it('كل إصدار بمقاسه، وما لا يسعه الرمز لا يُرسم نصفه', () => {
  expect(sizes.map((n) => (qrMatrix('x'.repeat(n)).length - 17) / 4)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect([qrMatrix('x'.repeat(214)), qrMatrix(''), qrCanvas('x'.repeat(400), {})]).toEqual([null, null, null]);
  // الهامش الأبيض أربعة مربعات من كل جهة: بلاه لا تجده الكاميرا
  const drawn = [], canvas = { getContext: () => ({ fillRect: (...at) => drawn.push(at) }) };
  expect(qrCanvas('https://a.example', canvas).width).toBe(qrMatrix('https://a.example').length + 8);
  expect(Math.min(...drawn.slice(1).map(([x]) => x))).toBe(4);
});
it('الرمز ثابت كما قرأه ZXing', () => {
  const mark = (text) => createHash('sha256').update(JSON.stringify(qrMatrix(text))).digest('hex').slice(0, 12);
  expect(['https://a.example', 'https://vantara-sync-abc123.mine.workers.dev/?invite=0123456789abcdef0123456789abcdef', ...sizes.slice(1).map((n) => 'https://q.example/'.padEnd(n, 'Zk9-'))].map(mark).join(' ')).toBe('bba4910ce9a9 25567cfb0a3a a22fd6ff4fc7 1bd4a2236fe0 2abd7aa1c33c 0125ad379150 c2b8a4b1022b 618efbf67bcd eb1b461e3c60 697eec5c359e 8b337b24e46c');
});
