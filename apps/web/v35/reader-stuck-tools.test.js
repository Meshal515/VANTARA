import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
vi.mock('./reader-translate.js', () => ({ createReaderTranslation: () => ({ attach() {}, openGate() {}, focus() {}, needs: () => false, enabled: () => false, isOn: () => false, destroy() {}, onImage() {} }) }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** بلاغ المالك (13 ديسمبر): «زر الرجوع ما يرجع بعض الأحيان»، و«تختفي الأدوات وما أقدر أسوي شي». */
async function openReader({ enqueue = () => {}, scrollEnd = true } = {}) {
  vi.useFakeTimers(); vi.resetModules();
  const { window, document } = parseHTML('<html><body></body></html>');
  document.visibilityState = 'visible';
  vi.stubGlobal('document', document); vi.stubGlobal('window', window); vi.stubGlobal('navigator', { onLine: true });
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
  vi.stubGlobal('Image', class { constructor() { const img = document.createElement('img'); img.decode = async () => {}; img.naturalWidth = 800; img.naturalHeight = 3000; return img; } });
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.HTMLElement.prototype.scrollTo = function ({ top = 0 }) { this.scrollTop = top; };
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 1000, height: 1000 });
  if (scrollEnd) window.HTMLElement.prototype.onscrollend = null; // وWebView أقدم من كروم 114 بلا scrollend
  else delete window.HTMLElement.prototype.onscrollend;
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  const engine = {
    pages: async (sourceId, chapter) => Array.from({ length: 6 }, (_, i) => ({ url: `${sourceId}${chapter.url}/${i}` })),
    pageImage: async (sourceId, page) => ({ src: `img:${page.url}` }),
  };
  const rows = [1, 2].map((n) => ({ number: n, sourceId: 'A', label: 'A', chapter: { url: `/A/${n}`, name: `Chapter ${n}`, chapter_number: n } }));
  const sync = { user: { userId: 'u' }, rows: () => [], enqueue };
  const exit = vi.fn();
  const { openSmartReader } = await import('./reader.js');
  const reader = openSmartReader({ sync, engine, mount: (n) => document.body.append(n), exit },
    { title: 'Stuck', seriesRef: 'w', rows, row: rows[0], work: { id: 'w', _editions: [] } });
  for (let n = 0; n < 10; n++) await vi.advanceTimersByTimeAsync(200);
  const root = reader.root, scroll = root.querySelector('.rd-scroll');
  const fire = (node, type, extra = {}) => node.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), extra));
  return { reader, root, scroll, fire, exit, window };
}

it('back always leaves the reader, even when saving the reading position fails', async () => {
  let failing = false;
  const { reader, exit } = await openReader({ enqueue: () => { if (failing) throw new Error('تعذّر حفظ العملية محليًا'); } });
  failing = true;
  reader.handleBack();
  expect(exit).toHaveBeenCalledTimes(1);
});

it.each([true, false])('a scroll the reader makes itself neither hides the tools nor swallows the next tap (scrollend: %s)', async (scrollEnd) => {
  const { reader, root, scroll, fire } = await openReader({ scrollEnd });
  const tap = async () => {
    const point = { pointerId: 1, clientX: 200, clientY: 400, isPrimary: true };
    fire(scroll, 'pointerdown', point); fire(scroll, 'pointerup', point);
    await vi.advanceTimersByTimeAsync(400);
  };
  globalThis.window.innerWidth = 400; globalThis.window.innerHeight = 800;
  await tap();
  expect(root.classList.contains('rd--chrome')).toBe(true);
  scroll.scrollTop += 600; fire(scroll, 'scroll'); // صفحات وصلت فوقك أو متابعة المضيف
  expect(root.classList.contains('rd--chrome')).toBe(true);
  await tap(); // تخفيها اللمسة
  expect(root.classList.contains('rd--chrome')).toBe(false);
  scroll.scrollTop += 600; fire(scroll, 'scroll');
  await tap(); // وتعود ولو كان المحتوى تحرك قبل لحظة
  expect(root.classList.contains('rd--chrome')).toBe(true);
  // تمرير المستخدم ما زال يخفيها كما كان
  fire(scroll, 'touchmove', { touches: [{}] });
  scroll.scrollTop += 600; fire(scroll, 'scroll');
  expect(root.classList.contains('rd--chrome')).toBe(false);
  reader.destroy();
});

it('the translation wait screen never traps the reader: the back bar stays above it', () => {
  const css = readFileSync(new URL('./reader.css', import.meta.url), 'utf8');
  expect(css).toContain('.v35 .rd-tl-gate { z-index: 4; }');
  expect(css).toContain('.v35:has(> .rd-tl-gate) > .rd-top { transform: none; opacity: 1; pointer-events: auto; }');
});
