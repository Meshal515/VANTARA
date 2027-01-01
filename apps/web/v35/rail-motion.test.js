import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

const css = readFileSync(new URL('./wide.css', import.meta.url), 'utf8');

/*
 * بلاغ المالك من ويندوز (1 يناير 2027): «بدل ما يصير سلس جدًا يقفز». كان الطي لقطتين (View Transitions): الصفحة الجديدة
 * بمقاسها الأخير من أول إطار ثم تنزلق. الاختبار السابق هنا كان يحرس تلك الطريقة نفسها، فاستُبدل معها. التخطيط الحقيقي
 * إطارًا بإطار قيس في كروميوم على ست صفحات؛ وهذه تحرس ما يمنع عودة القفزة.
 */
let document, moved;
const sizes = new Map();
const put = (n, right, top, height = 20) => sizes.set(n, { left: right - 24, right, top, bottom: top + height, width: 24, height });
beforeEach(() => {
  vi.useFakeTimers();
  ({ document } = parseHTML(`<body><main class="v35"><section class="page active"><div class="lib-grid"></div></section>
    <div id="rail"><button class="drawer-section"><svg></svg><b>مانجا</b></button><button class="drawer-item">الرئيسية</button></div></main></body>`));
  moved = [];
  vi.stubGlobal('innerHeight', 900);
  vi.stubGlobal('getComputedStyle', (n) => ({ display: 'grid', gridAutoFlow: 'row', gridTemplateColumns: n.style.gridTemplateColumns?.startsWith('repeat(')
    ? Array(Number(/\d+/.exec(n.style.gridTemplateColumns)[0])).fill('1px').join(' ') : Array(natural).fill('1px').join(' ') }));
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(document.createElement('div')));
  proto.getBoundingClientRect = function rect() { return sizes.get(this) ?? { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; };
  proto.getClientRects = function rects() { return [1]; };
  proto.checkVisibility = () => true;
  proto.animate = function animate(frames) { moved.push([this, frames]); return { cancel() {} }; };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); sizes.clear(); });
let natural = 5;

async function fold(after) {
  const { moveRail } = await import('./rail-motion.js');
  const root = document.querySelector('.v35');
  moveRail({ root, rail: document.querySelector('#rail'), page: document.querySelector('.page'), swap: () => { root.classList.toggle('rail-collapsed'); after(); } });
  return root;
}

it('ما يتغير مكانه داخل الشريط يبدأ من حيث كان بالضبط', async () => {
  const item = document.querySelector('.drawer-item'), icon = document.querySelector('svg');
  put(item, 1523, 130, 40);
  put(icon, 1400, 87);
  await fold(() => { put(item, 1523, 230, 46); put(icon, 1510, 181); });
  const frames = new Map(moved);
  // المنتصف لا الأعلى: البند يطول ستة بكسل وأيقونته في وسطه
  expect(frames.get(item)[0].translate).toBe('0px -103px');
  expect(frames.get(icon)[0].translate).toBe('-110px -94px');
  expect(frames.get(icon)[1].translate).toBe('0px 0px');
});

it('الشبكة لا تزيد عمودًا أثناء الطي، وترجع لحسابها حين يرجع العرض أو يتغير مقاس النافذة', async () => {
  const grid = document.querySelector('.lib-grid');
  put(grid, 1200, 100, 600);
  natural = 5;
  await fold(() => { natural = 6; });
  expect(grid.style.gridTemplateColumns).toBe('repeat(5, minmax(0, 1fr))');
  vi.advanceTimersByTime(1_000);
  expect(grid.style.gridTemplateColumns).toBe('repeat(5, minmax(0, 1fr))');
  await fold(() => { natural = 5; });
  vi.advanceTimersByTime(1_000);
  expect(grid.style.gridTemplateColumns ?? '').toBe('');
  await fold(() => { natural = 6; });
  const { releaseGrids } = await import('./rail-motion.js');
  releaseGrids();
  expect(grid.style.gridTemplateColumns ?? '').toBe('');
});

it('لا لقطات: الصفحة والشريط يتحركان معًا بمنحنى واحد، وعرض الشريط لا يُورَّث لكل ما تحته', () => {
  expect(css).not.toMatch(/view-transition/);
  const at = (sel, prop) => new RegExp(`\\${sel} \\{[^}]*transition: ${prop} 360ms cubic-bezier\\(0\\.16, 1, 0\\.3, 1\\)`);
  expect(css).toMatch(at('.v35 .app', 'margin'));
  expect(css).toMatch(at('.v35 .drawer-backdrop', 'width'));
  expect(css).toMatch(/@property --rail-w \{[^}]*inherits: false/);
});
