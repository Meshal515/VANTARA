import { describe, expect, it } from 'vitest';
import { coverFrom } from './reader-cover.js';

/** صفحة بالبكسل: خلفية، وفقاعة بيضاوية بإطار أسود، وكلام كبير يملؤها كما في الصفحات التي رآها المالك مقطوعة الإطار. */
const W = 1000;
const H = 760;
const [CX, CY, RX, RY] = [500, 380, 440, 330];
const STROKE = 5;
const away = (x, y, by = 0) => ((x - CX) / (RX - by)) ** 2 + ((y - CY) / (RY - by)) ** 2;
const TEXT = [[250, 150, 750, 230], [130, 330, 870, 430], [230, 530, 770, 610]];
const inked = (x, y) => TEXT.some(([x1, y1, x2, y2]) => x >= x1 && x < x2 && y >= y1 && y < y2 && (x - x1) % 40 < 24);
const colour = (x, y, { art = 40, letters = inked } = {}) => (away(x, y) > 1 ? art : away(x, y, STROKE) > 1 ? 0 : letters(x, y) ? 10 : 255);
const reader = (over) => ([x1, y1, x2, y2], width, height) => {
  const data = new Uint8ClampedArray(width * height * 4);
  const step = (x2 - x1) / width;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0;
    let n = 0;
    for (let b = y1 + y * step; b < y1 + (y + 1) * step; b++) for (let a = x1 + x * step; a < x1 + (x + 1) * step; a++) { sum += colour(Math.floor(a), Math.floor(b), over); n += 1; }
    data.fill(sum / n, (y * width + x) * 4, (y * width + x) * 4 + 4);
  }
  return { data, width, height };
};
const look = (d) => {
  const on = new Uint8Array(W * H);
  for (const [, x1, y1, x2, y2] of (d ?? '').matchAll(/M([\d.-]+) ([\d.-]+)H([\d.-]+)V([\d.-]+)H[\d.-]+Z/g)) for (let y = Math.floor(y1); y < Math.ceil(y2); y++) for (let x = Math.floor(x1); x < Math.ceil(x2); x++) if (x >= 0 && x < W && y >= 0 && y < H) on[y * W + x] = 1;
  let outside = 0;
  let left = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (on[y * W + x] && away(x, y, STROKE) > 1) outside += 1; if (inked(x, y) && !on[y * W + x]) left += 1; }
  return { outside, left };
};
const at = { width: W, height: H, glyph: 70 };

describe('what covers the English never leaves the inside of the bubble', () => {
  it('big text that fills an oval: every letter is covered and the outline is untouched, on dark art and on white paper', () => {
    for (const art of [40, 255]) expect(look(coverFrom({ box: [130, 150, 870, 610], lines: TEXT, fill: '#ffffff' }, { ...at, read: reader({ art }) }))).toEqual({ outside: 0, left: 0 });
  });

  it('even when the measured lines, or the box alone, reach over the outline', () => {
    const wide = [[110, 100, 890, 240], [60, 330, 940, 430], [100, 520, 900, 660]];
    for (const lines of [wide, undefined]) expect(look(coverFrom({ box: [60, 100, 940, 660], lines, fill: '#ffffff' }, { ...at, read: reader() }))).toEqual({ outside: 0, left: 0 });
  });

  it('a picture that ends in the middle of a line: the half letters are covered up to its edge, and the outline is not', () => {
    const top = 380; // الصورة تبدأ من وسط السطر الثاني
    const read = ([x1, y1, x2, y2], width, height) => reader()([x1, y1 + top, x2, y2 + top], width, height);
    const d = coverFrom({ box: [130, 0, 870, 230], lines: [[60, 0, 940, 50], [230, 150, 770, 230]], fill: '#ffffff' }, { width: W, height: H - top, glyph: 70, read });
    const moved = d.replace(/M([\d.-]+) ([\d.-]+)H([\d.-]+)V([\d.-]+)/g, (_, x1, y1, x2, y2) => `M${x1} ${Number(y1) + top}H${x2}V${Number(y2) + top}`);
    const seen = look(moved);
    expect(seen.outside).toBe(0);
    const above = look(`M0 0H1000V${top}H0Z`).left; // ما بقي حين يُغطى كل ما فوق الحد = حبر هذه الصورة كلها
    const total = look('').left;
    expect(seen.left).toBe(total - above); // حبر الصورة العليا وحده بلا غطاء
  });

  it('a word that touches the outline cannot be told from it: this bubble waits for its final image', () => {
    const letters = (x, y) => inked(x, y) || (y >= 360 && y < 400 && x < 500);
    expect(coverFrom({ box: [60, 150, 870, 610], lines: [[60, 330, 870, 430]], fill: '#ffffff' }, { ...at, read: reader({ letters }) })).toBe(null);
  });

  it('a picture whose pixels cannot be read: tight lines, and without lines nothing is covered', () => {
    const read = () => null;
    expect(coverFrom({ box: [130, 150, 870, 610], lines: [TEXT[0]], fill: '#fff' }, { ...at, read })).toBe('M248 148H752V232H248Z');
    expect(coverFrom({ box: [130, 150, 870, 610], fill: '#fff' }, { ...at, read })).toBe(null);
  });
});
