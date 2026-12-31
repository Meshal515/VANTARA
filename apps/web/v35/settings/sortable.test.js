import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../motion-system.js', () => ({ DUR: { small: 1 }, EASE: {}, reduced: () => true, run: vi.fn() }));
const { sortable } = await import('./sortable.js');

let doc, frames;
beforeEach(() => {
  doc = parseHTML('<html><body></body></html>').document;
  frames = [];
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('requestAnimationFrame', (f) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => { frames.length = 0; });
});
/** عناصر بأماكن معلومة: linkedom بلا تخطيط. */
function build(rects, o = {}) {
  const list = doc.createElement('div'), order = [];
  const nodes = rects.map(([left, top, width, height]) => { const n = doc.createElement('div'), h = doc.createElement('button'); n.append(h); n.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height }); list.append(n); return n; });
  for (const item of nodes) sortable(list, { handle: item.firstChild, item, items: () => nodes, drop: (from, to) => order.push([from, to]), ...o });
  const send = (n, type, x, y) => n.firstChild.dispatchEvent(Object.assign(new doc.defaultView.Event(type), { clientX: x, clientY: y, pointerId: 1, button: 0 }));
  const drag = (n, a, b) => { send(nodes[n], 'pointerdown', ...a); send(nodes[n], 'pointermove', ...b); const look = nodes.map((x) => x.style.transform); send(nodes[n], 'pointerup', ...b); return look; };
  const key = (n, k) => nodes[n].firstChild.dispatchEvent(Object.assign(new doc.defaultView.Event('keydown'), { key: k }));
  return { nodes, order, drag, send, key };
}
const ROWS = [0, 1, 2, 3].map((i) => [0, 100 + i * 60, 300, 60]);
// شبكة عربية: الأول يمين
const TILES = [[210, 100, 200, 200], [0, 100, 200, 200], [210, 310, 200, 200], [0, 310, 200, 200]];

describe('الترتيب بالسحب', () => {
  it('صف يُسحب إلى الأول: البقية تنزل مكانًا واحدًا، ويُبلّغ بمكانيه مرة واحدة', () => {
    const m = build(ROWS), look = m.drag(3, [10, 310], [10, 110]);
    expect(look.slice(0, 3)).toEqual(Array(3).fill('translate3d(0px, 60px, 0)'));
    expect(m.order).toEqual([[3, 0]]);
    expect(m.nodes.every((n) => !n.style.transform && !n.classList.contains('is-drag'))).toBe(true);
  });
  it('لمسة بلا سحب لا تغيّر شيئًا', () => {
    const m = build(ROWS);
    m.drag(1, [10, 190], [12, 192]);
    expect(m.order).toEqual([]);
  });
  it('الشبكة تُسحب في الاتجاهين: الرابعة إلى مكان الأولى، وكل بلاطة تأخذ مكان التي بعدها', () => {
    const m = build(TILES, { grid: true }), look = m.drag(3, [100, 400], [310, 195]);
    expect(look.slice(0, 3)).toEqual(['translate3d(-210px, 0px, 0)', 'translate3d(210px, 210px, 0)', 'translate3d(-210px, 0px, 0)']);
    expect(m.order).toEqual([[3, 0]]);
  });
  it('الأسهم: فوق وتحت للصفوف، واليمين هو السابق في الشبكة، ولا شيء بعد الطرفين', () => {
    const rows = build(ROWS), tiles = build(TILES, { grid: true });
    rows.key(1, 'ArrowUp'); rows.key(1, 'ArrowDown'); rows.key(0, 'ArrowUp'); rows.key(3, 'ArrowDown'); rows.key(1, 'ArrowLeft');
    tiles.key(1, 'ArrowRight'); tiles.key(1, 'ArrowLeft'); tiles.key(0, 'ArrowRight');
    expect([rows.order, tiles.order]).toEqual([[[1, 0], [1, 2]], [[1, 0], [1, 2]]]);
  });
  // الورقة هي التي تُمرَّر، لا الصفحة خلفها
  it('داخل ورقة: عند حافتها تنزل هي، والصفحة خلفها ثابتة، وما نزلته يُحسب من السحبة', () => {
    const page = vi.fn(); vi.stubGlobal('scrollBy', page);
    const sheet = { scrollTop: 0, getBoundingClientRect: () => ({ top: 100, bottom: 500 }), scrollBy: (_, d) => { sheet.scrollTop += d; } };
    const m = build(ROWS, { scroller: sheet });
    m.send(m.nodes[0], 'pointerdown', 10, 130);
    m.send(m.nodes[0], 'pointermove', 10, 380);
    for (let i = 0; i < 5; i++) frames.shift()();
    m.send(m.nodes[0], 'pointerup', 10, 380);
    expect([sheet.scrollTop, page.mock.calls.length, m.order]).toEqual([40, 0, [[0, 3]]]);
  });
});
