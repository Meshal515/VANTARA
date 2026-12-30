/**
 * ما يغطي الإنجليزي تحت الفقاعة العربية، من بكسلات الصفحة نفسها.
 *
 * القاعدة: لا بكسل خارج داخل الفقاعة يُغطى. الداخل = الورق المتصل حول الكلام وما يحيط به من حبر؛ إطار الفقاعة وما وراءه يصلان
 * إلى حافة النافذة فلا يدخلان، ولو قالت الأسطر المقيسة غير ذلك. حرف ملتصق بالإطار لا يُفصل عنه: تنتظر فقاعته صورتها النهائية.
 */

/** أطول ضلع للنافذة المقروءة: ربع بكسل من إطار أسود يكفي ليُرى فيها، وحسابها لا يأخذ إطارًا من التمرير. */
const SAMPLE = 240;
/** بُعد اللون عن ورق الفقاعة قبل أن يُعد حبرًا أو إطارًا. */
const PAPER = 44;
/** من حبر الأسطر ما خرج مع الإطار وورق الفقاعة على جانبيه: أكثر من هذا = كلمة ملتصقة بالإطار، لا انحناءة فيه. */
const LOST_INK = 0.12;
const grow = ([x1, y1, x2, y2], by) => [x1 - by, y1 - by, x2 + by, y2 + by];
const hex = (fill) => { const n = Number.parseInt(String(fill ?? '#ffffff').slice(1, 7), 16); return Number.isFinite(n) ? [n >> 16 & 255, n >> 8 & 255, n & 255] : [255, 255, 255]; };

/**
 * خلايا الغطاء من نافذة مقروءة `{ data (RGBA), width, height }`، والأسطر `rects` بوحداتها. null = الداخل غير معروف. `cut`:
 * أطراف النافذة [يسار، أعلى، يمين، أسفل] التي هي طرف الصورة: حرف يقطعه الطرف داخل فقاعته، لا خارجها.
 */
export function insideOf({ data, width, height }, rects, fill, cut = []) {
  const total = width * height;
  const [r, g, b] = hex(fill);
  const paper = new Uint8Array(total);
  for (let i = 0, p = 0; i < total; i++, p += 4) paper[i] = Math.max(Math.abs(data[p] - r), Math.abs(data[p + 1] - g), Math.abs(data[p + 2] - b)) <= PAPER ? 1 : 0;
  const lined = new Uint8Array(total);
  for (const [x1, y1, x2, y2] of rects) for (let y = Math.max(0, Math.floor(y1)); y < Math.min(height, Math.ceil(y2)); y++) lined.fill(1, y * width + Math.max(0, Math.floor(x1)), y * width + Math.min(width, Math.ceil(x2)));
  const stack = new Int32Array(total);
  // الورق: قطعه بأربعة جوانب (إطار مائل رفيع يفصل)، وورق الفقاعة أكثرها في الأسطر
  const label = new Int32Array(total);
  let main = 0;
  let most = 0;
  for (let from = 0, next = 0; from < total; from++) {
    if (!paper[from] || !lined[from] || label[from]) continue;
    next += 1;
    let n = 0;
    let top = 0;
    stack[top++] = from;
    label[from] = next;
    while (top) {
      const i = stack[--top];
      if (lined[i]) n += 1;
      const x = i % width;
      for (const j of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (j >= 0 && j < total && paper[j] && !label[j]) { label[j] = next; stack[top++] = j; }
    }
    if (n > most) { most = n; main = next; }
  }
  if (!main) return null;
  // ما وراء الفقاعة: كل ما يصل حافة النافذة بلا أن يمر بورقها
  const out = new Uint8Array(total);
  let top = 0;
  const leave = (i) => { if (!out[i] && label[i] !== main) { out[i] = 1; stack[top++] = i; } };
  for (let x = 0; x < width; x++) { if (!cut[1]) leave(x); if (!cut[3]) leave(total - 1 - x); }
  for (let y = 0; y < height; y++) { if (!cut[0]) leave(y * width); if (!cut[2]) leave(y * width + width - 1); }
  while (top) {
    const i = stack[--top];
    const x = i % width;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * width + dx; if (x + dx >= 0 && x + dx < width && j >= 0 && j < total) leave(j); }
  }
  // ورق الفقاعة على الجانبين، أفقيًا أو رأسيًا: لسان دخلها، لا حدّها
  const between = new Uint8Array(total);
  const sweep = (start, step, count) => {
    let seen = -1;
    for (let n = 0, i = start; n < count; n++, i += step) if (label[i] === main) { if (seen >= 0) for (let k = seen + 1; k < n; k++) between[start + k * step] = 1; seen = n; }
  };
  for (let y = 0; y < height; y++) sweep(y * width, 1, width);
  for (let x = 0; x < width; x++) sweep(x, width, height);
  let ink = 0;
  let lost = 0;
  for (let i = 0; i < total; i++) if (lined[i] && !paper[i]) { if (!out[i]) ink += 1; else if (between[i]) { ink += 1; lost += 1; } }
  if (lost > ink * LOST_INK) return null;
  // خلية فاصلة عن الإطار، فلا تمس حافته الناعمة
  const inside = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (!lined[i] || out[i]) continue;
    const x = i % width;
    inside[i] = (x && out[i - 1]) || (x < width - 1 && out[i + 1]) || (i >= width && out[i - width]) || (i < total - width && out[i + width]) ? 0 : 1;
  }
  return inside;
}

/** الخلايا إلى مسار واحد بوحدات الصفحة: صفوف متشابهة تُجمع في مستطيل. */
function pathOf(inside, width, height, left, top, scaleX, scaleY) {
  const across = (n) => Math.round((left + n / scaleX) * 10) / 10;
  const down = (n) => Math.round((top + n / scaleY) * 10) / 10;
  let open = new Map();
  let d = '';
  const close = (key, y1, y2) => { const [x1, x2] = key.split(','); d += `M${across(Number(x1))} ${down(y1)}H${across(Number(x2))}V${down(y2)}H${across(Number(x1))}Z`; };
  for (let y = 0; y <= height; y++) {
    const runs = new Map();
    if (y < height) for (let x = 0; x < width; x++) {
      if (!inside[y * width + x]) continue;
      const from = x;
      while (x < width && inside[y * width + x]) x += 1;
      const key = `${from},${x}`;
      runs.set(key, open.get(key) ?? y);
    }
    for (const [key, since] of open) if (!runs.has(key)) close(key, since, y);
    open = runs;
  }
  return d;
}

/** الأسطر المقيسة ضيقة، وبلا أسطر لا غطاء: حين لا تُقرأ بكسلات الصورة. */
export const linesPath = (lines, by = 2) => (lines?.length ? lines.map((l) => { const [x1, y1, x2, y2] = grow(l, by).map(Math.round); return `M${x1} ${y1}H${x2}V${y2}H${x1}Z`; }).join('') : null);

/**
 * مسار الغطاء لمنطقة، أو null: لا يُعرف ما داخل الفقاعة. `read([x1, y1, x2, y2], cols, rows)` بوحدات الصفحة ترجع النافذة مصغّرة.
 */
export function coverFrom({ box, lines, fill }, { width, height, glyph, read }) {
  if (lines && !lines.length) return ''; // نصف فقاعة عابرة بلا سطر في هذه الصورة: لا شيء يُغطى
  const rects = lines ?? [box];
  const pad = Math.max(3, glyph * 0.2);
  const all = rects.reduce(([a, b, c, d], [x1, y1, x2, y2]) => [Math.min(a, x1), Math.min(b, y1), Math.max(c, x2), Math.max(d, y2)], [Infinity, Infinity, -Infinity, -Infinity]);
  const [left, top, right, bottom] = grow(all, pad + Math.max(8, glyph * 0.5)).map((v, i) => Math.round(Math.min(i % 2 ? height : width, Math.max(0, v))));
  const scale = Math.min(1, SAMPLE / Math.max(right - left, bottom - top, 1));
  // المقياس بعد التقريب إلى خلايا كاملة: آخر خلية تصل طرف النافذة تمامًا، وقد يكون طرف الصورة
  const [cols, rows] = [right - left, bottom - top].map((n) => Math.max(1, Math.round(n * scale)));
  const scaleX = cols / (right - left);
  const scaleY = rows / (bottom - top);
  const page = read([left, top, right, bottom], cols, rows);
  if (!page) return linesPath(lines);
  const inside = insideOf(page, rects.map((l) => grow(l, pad).map((v, i) => (i % 2 ? (v - top) * scaleY : (v - left) * scaleX))), fill, [left <= 0, top <= 0, right >= width, bottom >= height]);
  return inside && (pathOf(inside, page.width, page.height, left, top, scaleX, scaleY) || null);
}

// ── خارج خيط الواجهة: فك الصورة وحساب الداخل يأخذان إطارات من التمرير على جوال (`reader-cover-worker.js`) ──

let worker;
let asked = 0;
const answers = new Map();
/** صور أُرسلت بايتاتها: مرة لكل صفحة، وفقاعاتها بعدها بلا نقل. */
const sent = new Map();
function start() {
  try {
    worker = new Worker(new URL('./reader-cover-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { answers.get(data.id)?.(data.path); answers.delete(data.id); };
    worker.onerror = () => { worker = null; for (const done of answers.values()) done(undefined); answers.clear(); };
  } catch { worker = null; }
}
const bytesOf = (src) => {
  if (!sent.has(src)) {
    sent.set(src, fetch(src).then((r) => r.blob()).then((blob) => worker?.postMessage({ page: src, blob })));
    if (sent.size > 40) sent.delete(sent.keys().next().value);
  }
  return sent.get(src);
};

/** غطاء فقاعة على الصورة المعروضة. null = تنتظر صورتها النهائية. */
export async function coverPath({ box, lines, fill }, { img, width, height, glyph }) {
  if (lines && !lines.length) return '';
  if (worker === undefined) start();
  if (!worker) return linesPath(lines);
  try {
    const { src } = img;
    await bytesOf(src);
    if (!worker) return linesPath(lines);
    const path = await new Promise((done) => { asked += 1; answers.set(asked, done); worker.postMessage({ id: asked, page: src, region: { box, lines, fill }, width, height, glyph }); });
    return path === undefined ? linesPath(lines) : path;
  } catch { return linesPath(lines); }
}
