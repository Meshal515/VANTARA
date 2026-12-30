/** غطاء الفقاعات خارج خيط الواجهة (`reader-cover.js`): `{ page, blob }` صورة صفحة، ثم `{ id, page, region, width, height, glyph }`. */
import { coverFrom } from './reader-cover.js';

/** صفحات مفكوكة الآن: ما على الشاشة وما حولها. الصورة الكاملة بلا ضغط، فلا تبقى بعد فقاعاتها. */
const KEEP = 3;
const HOLD_MS = 4_000;
const blobs = new Map();
const open = new Map();
const canvas = new OffscreenCanvas(1, 1);
const context = canvas.getContext('2d', { willReadFrequently: true });

function drop(page) {
  const entry = open.get(page);
  if (!entry) return;
  open.delete(page);
  clearTimeout(entry.timer);
  void entry.bitmap.then((b) => b.close(), () => {});
}
function decoded(page) {
  let entry = open.get(page);
  if (!entry) {
    entry = { bitmap: createImageBitmap(blobs.get(page)) };
    open.set(page, entry);
    for (const old of [...open.keys()].slice(0, -KEEP)) drop(old);
  }
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => drop(page), HOLD_MS);
  return entry.bitmap;
}

let turn = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.blob) {
    blobs.set(data.page, data.blob);
    if (blobs.size > 40) blobs.delete(blobs.keys().next().value);
    return;
  }
  const { id, page, region, width, height, glyph } = data;
  // بالدور: صورة لا تُغلق وفقاعة تُقرأ منها
  turn = turn.then(async () => {
    const bitmap = await decoded(page);
    const k = bitmap.width / width;
    const read = ([x1, y1, x2, y2], cols, rows) => {
      canvas.width = cols;
      canvas.height = rows;
      context.imageSmoothingQuality = 'medium';
      context.drawImage(bitmap, x1 * k, y1 * k, (x2 - x1) * k, (y2 - y1) * k, 0, 0, cols, rows);
      return context.getImageData(0, 0, cols, rows);
    };
    return coverFrom(region, { width, height, glyph, read });
  }).then((path) => self.postMessage({ id, path }), () => self.postMessage({ id }));
};
