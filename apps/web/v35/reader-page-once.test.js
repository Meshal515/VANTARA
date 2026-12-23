import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
vi.mock('./reader-translate.js', () => ({ createReaderTranslation: () => ({ attach() {}, openGate() {}, focus() {}, needs: () => false, enabled: () => false, isOn: () => false, destroy() {}, onImage() {} }), translationOn: () => false, setTranslation() {} }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** قارئ حقيقي بمصدر واحد. `decode(src, order)` يقرر مصير كل صورة، و`order` ترتيبها بين صور الرابط نفسه. */
async function open({ decode }) {
  vi.useFakeTimers(); vi.resetModules();
  const { window, document } = parseHTML('<html><body></body></html>');
  document.visibilityState = 'visible';
  vi.stubGlobal('document', document); vi.stubGlobal('window', window); vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  const made = [];
  vi.stubGlobal('Image', class {
    constructor() {
      const img = document.createElement('img'); made.push(img);
      const broken = () => decode(img.src, made.filter((x) => x.src === img.src).indexOf(img)) === 'broken';
      Object.defineProperty(img, 'complete', { get: () => true });
      Object.defineProperty(img, 'naturalWidth', { get: () => (broken() ? 0 : 800) });
      Object.defineProperty(img, 'naturalHeight', { get: () => (broken() ? 0 : 1200) });
      // كما في المتصفح: صورة تالفة اكتملت، decode يرفض، وحدث error فات
      img.decode = async () => { if (broken()) throw new Error('EncodingError'); };
      return img;
    }
  });
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.HTMLElement.prototype.scrollTo = function ({ top = 0 }) { this.scrollTop = top; };
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 1000, height: 1000 });
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  const asked = [];
  const engine = { pages: async () => Array.from({ length: 4 }, (_, i) => ({ url: `/p/${i}` })), pageImage: async (_s, page) => { asked.push(page.url); return { src: `img:${page.url}` }; } };
  const rows = [{ number: 1, sourceId: 's', label: 'A', chapter: { url: '/c/1', name: 'Chapter 1', chapter_number: 1 } }];
  const { openSmartReader } = await import('./reader.js');
  const reader = openSmartReader({ sync: { user: { userId: 'u' }, rows: () => [], enqueue() {} }, engine, mount: (n) => document.body.append(n), exit() {} }, { title: 'W', seriesRef: 'w', rows, row: rows[0], work: { id: 'w', _editions: [] } });
  const wait = async (ms) => { for (let t = 0; t < ms; t += 200) await vi.advanceTimersByTimeAsync(200); };
  await wait(1200);
  return { reader, document, made, asked, wait, page: (i) => document.querySelector(`.rd-page[data-index="${i}"]`) };
}

it('RD-01: صورة تالفة لا تترك الصفحة هيكلًا للأبد: تُعاد، ثم تقول السبب ومعها زر الإعادة', async () => {
  const r = await open({ decode: (src) => (src === 'img:/p/2' ? 'broken' : 'ok') });
  await r.wait(8000);
  expect(r.page(1).querySelector('img')).not.toBeNull();
  expect(r.page(2).querySelector('.rd-page-error button')).not.toBeNull();
  expect(r.asked.filter((u) => u === '/p/2').length).toBeGreaterThan(1);
  r.reader.destroy();
});

it('RD-01: تالفة مرة ثم سليمة: الإعادة وحدها تعرضها', async () => {
  const r = await open({ decode: (src, order) => (src === 'img:/p/2' && order === 0 ? 'broken' : 'ok') });
  await r.wait(3000);
  expect(r.page(2).querySelector('img')).not.toBeNull();
  expect(r.page(2).querySelector('.rd-page-error')).toBeNull();
  r.reader.destroy();
});

it('RD-02: طلبات متزامنة لصفحة واحدة تبني صورتها مرة واحدة', async () => {
  const { createReaderChapter } = await import('./reader/chapter.js');
  const { document } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('document', document);
  const made = [];
  vi.stubGlobal('Image', class { constructor() { const img = document.createElement('img'); made.push(img); img.naturalWidth = 8; img.naturalHeight = 9; img.decode = async () => {}; return img; } });
  let answer; const bumped = [];
  const scheduler = { request: () => new Promise((r) => { answer = r; }), bump: (key, p) => bumped.push(p), forget() {} };
  const state = { token: 1 };
  const inner = { tl: { onImage() {} }, nativeAnchoring: true, scroll: document.body };
  const chapter = createReaderChapter(new Proxy({ $ctx: inner, scheduler, imageKey: (_r, i) => `k${i}`, readerTogetherSection: () => ({ state }), settings: {}, ctx: {}, tickActive() {}, reportScroll() {} }, { get: (t, k) => (k in t ? t[k] : k in inner ? inner[k] : undefined) }));
  const frame = document.createElement('div'); document.body.append(frame);
  const seg = { row: { sourceId: 's' }, pages: [{}], slots: [{ page: {}, frame, loaded: false }] };
  const all = [chapter.loadSlot(seg, 0, 3), chapter.loadSlot(seg, 0, 0), chapter.loadSlot(seg, 0, 1)];
  answer('img:x');
  await Promise.all(all);
  expect(made).toHaveLength(1);
  expect(bumped).toEqual([0, 1]);
  expect(frame.querySelectorAll('img')).toHaveLength(1);
});
