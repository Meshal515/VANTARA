import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { neighbour, pageStep } from './card-paths.js';

const RIGHT = [1, 0], LEFT = [-1, 0], UP = [0, -1], DOWN = [0, 1];
/** صفحة كما ترسم من اليمين: صفّان من خمس بطاقات، وبينهما سطر أزرار. */
const row = (y, n, w, h = 290) => Array.from({ length: n }, (_, i) => ({ x: 1100 - (i + 1) * (w + 20), y, w, h }));
const page = [...row(100, 5, 190), { x: 60, y: 420, w: 60, h: 30 }, ...row(470, 5, 190), ...row(900, 3, 340, 190)];

describe('الأسهم بين البطاقات', () => {
  it('يمين ويسار في الصف نفسه، ويقفان عند طرفيه', () => {
    expect(neighbour(page[0], page, LEFT)).toBe(1);
    expect(neighbour(page[1], page, RIGHT)).toBe(0);
    expect(neighbour(page[0], page, RIGHT)).toBe(-1);
    expect(neighbour(page[4], page, LEFT)).toBe(-1);
  });
  it('تحت: البطاقة التي تحتها في السطر التالي، لا أقرب شيء قطريًا', () => {
    expect(neighbour(page[2], [...page.slice(0, 5), ...page.slice(6)], DOWN)).toBe(5 + 2);
    expect(neighbour(page[6 + 2], page, UP)).not.toBe(-1);
  });
  it('نزول ثم صعود يعود إلى العمود نفسه ولو كان الصف الأوسط بعروض أخرى', () => {
    const cards = [...page.slice(0, 5), ...row(470, 3, 340, 190), ...row(760, 5, 190)];
    for (let i = 0; i < 5; i += 1) {
      const column = cards[i].x + cards[i].w / 2;
      const mid = neighbour(cards[i], cards, DOWN, column), low = neighbour(cards[mid], cards, DOWN, column);
      expect(low).toBe(8 + i);
      expect(neighbour(cards[neighbour(cards[low], cards, UP, column)], cards, UP, column)).toBe(i);
    }
  });
  it('ما طُوي (بلا مقاس) لا يُختار', () => {
    expect(neighbour(page[0], [{ x: 0, y: 0, w: 0, h: 0 }], DOWN)).toBe(-1);
  });
});

describe('الصف', () => {
  const css = readFileSync(new URL('./card-life.css', import.meta.url), 'utf8');
  const ranges = (kind) => [...css.matchAll(new RegExp(`^  @container (?!lineup)([^{]+)\\{ \\.v35 \\[data-shelf='${kind}'\\] \\{ --cols: (\\d+)`, 'gm'))].map((m) => ({ lo: Number(/min-width: (\d+)/.exec(m[1])?.[1] ?? 0), hi: Number(/max-width: (\d+)/.exec(m[1])?.[1] ?? Infinity), cols: Number(m[2]) }));
  /** عرض القسم على شاشة: بلا الشريط الجانبي، والهامش من الجهتين. */
  const inner = (section) => section - 2 * (section < 1000 ? 28 : section < 1200 ? 40 : 48);

  it('أعمدة لكل عرض بلا فجوة بين مدى ومدى، من التابلت إلى 3440 وما بعده', () => {
    for (const kind of ['cover', 'wide', 'rank']) {
      const list = ranges(kind);
      expect(list.length).toBeGreaterThan(4);
      expect(list[0].lo).toBe(0);
      expect(list.at(-1).hi).toBe(Infinity);
      list.slice(1).forEach((r, i) => { expect(r.lo).toBe(list[i].hi + 1); expect(r.cols).toBeGreaterThanOrEqual(list[i].cols); });
    }
  });
  it('لا بطاقة عملاقة ولا طابع: الغلاف بين 140 و240 على كل عرض من 700 إلى 3440', () => {
    const list = ranges('cover');
    for (let section = 700; section <= 3440; section += 1) {
      const { cols } = list.find((r) => section >= r.lo && section <= r.hi), w = (inner(section) - (cols - 1) * 20) / cols;
      expect(w, `${section}`).toBeGreaterThan(140);
      expect(w, `${section}`).toBeLessThan(240);
    }
  });
  it('بالفأرة: ما بعد العمود الأخير مخفي على كل مدى، فلا بطاقة مقصوصة؛ والأسهم وحدها تكشفه', () => {
    for (const kind of ['cover', 'wide', 'rank']) for (const { cols } of ranges(kind)) {
      expect(css).toContain(`:not([data-shelf-turn]) [data-shelf='${kind}']:not([data-shelf-all]) > :nth-child(n + ${cols + 1})`);
    }
    expect(css).toMatch(/:not\(\[data-shelf-turn\]\) \[data-shelf\] \{ overflow: visible; \}/);
  });
  it('السهم يقلب صفحة كاملة: التالية تبدأ ببطاقة كاملة', () => {
    for (const [width, cols] of [[1052, 5], [1532, 7], [3052, 13]]) {
      const card = (width - (cols - 1) * 20) / cols;
      expect(pageStep({ width, card, gap: 20 }) / (card + 20)).toBeCloseTo(cols, 6);
      expect(pageStep({ width, card, gap: 20 })).toBeCloseTo(width + 20, 6);
    }
  });
  it('قاعدة الجوال: لا سطر من هذا الملف تحت 700px غير الإخفاء والنافذة', () => {
    const wide = [...css.matchAll(/@media \(max-width: 699px\) \{([^}]*)\}/g)].map((m) => m[1]);
    expect(wide.join('')).toMatch(/\.cl-mark \{ display: none;/);
    const top = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{(?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*\}/g, '');
    for (const sel of [...top.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim())) expect(sel).toMatch(/\.cl-|--(anime|cinema)/);
  });
  it('كل شريط بطاقات في الأقسام يعلن نفسه صفًّا', () => {
    const dirs = ['.', 'anime', 'cinema', 'discover', 'shell'];
    const missing = [];
    for (const d of dirs) for (const f of readdirSync(new URL(`./${d}/`, import.meta.url)).filter((n) => n.endsWith('.js') && !n.includes('.test.'))) {
      const s = readFileSync(new URL(`./${d}/${f}`, import.meta.url), 'utf8');
      for (const m of s.matchAll(/const (\w+) = el\('div', '(an-strip|cn-strip|uv-rail uv-air-strip|uv-rv-grid|ul-peek|dw-rail)'\);([\s\S]{0,260})/g)) if (!m[3].includes(`${m[1]}.dataset.shelf`)) missing.push(`${d}/${f}: ${m[2]}`);
    }
    expect(missing).toEqual([]);
  });
});
