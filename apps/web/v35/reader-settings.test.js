import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('./reader-translate.js', () => ({ createReaderTranslation: () => ({ attach() {}, openGate() {}, focus() {}, needs: () => false, enabled: () => false, isOn: () => false, destroy() {}, onImage() {} }) }));

let document, window, disk, prefs, reading, reader, volume;
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules();
  ({ window, document } = parseHTML('<html><body></body></html>'));
  document.visibilityState = 'visible';
  disk = new Map();
  Object.assign(window, { innerWidth: 390, innerHeight: 844 });
  for (const [k, v] of Object.entries({ document, window, innerWidth: 390, innerHeight: 844, navigator: { onLine: true }, localStorage: { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)), removeItem: (k) => disk.delete(k) }, CSS: { supports: () => false }, IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} }, requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout, Image: class { constructor() { const i = document.createElement('img'); i.decode = async () => {}; i.naturalWidth = 360; i.naturalHeight = 540; return i; } } })) vi.stubGlobal(k, v);
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 540, height: 540, width: 360 });
  window.HTMLElement.prototype.scrollTo = function ({ top = 0 }) { this.scrollTop = top; };
  prefs = await import('../lib/prefs.js');
  reading = await import('../lib/tune/reading.js');
});
afterEach(() => { reader?.destroy(); reader = null; vi.useRealTimers(); vi.unstubAllGlobals(); });

async function open(ref = 'w', pages = 6) {
  const { openSmartReader } = await import('./reader.js');
  const row = { number: 1, sourceId: 'A', chapter: { url: '/1', name: 'Chapter 1' } };
  volume = { on: [], off: 0 };
  reader = openSmartReader({ sync: { user: { userId: 'u' }, rows: () => [], enqueue() {} }, exit() {}, mount: (n) => document.body.append(n), volumeKeys: (turn) => { volume.turn = turn; return { set: (v) => volume.on.push(v), off: () => { volume.off += 1; } }; }, engine: { pages: async () => Array.from({ length: pages }, (_, i) => ({ url: `p${i}` })), pageImage: async (_s, p) => ({ src: `img:${p.url}` }) } }, { title: 'W', seriesRef: ref, rows: [row], row, work: null });
  for (let n = 0; n < 15; n++) await vi.advanceTimersByTimeAsync(100);
  const root = document.querySelector('.rd'), scroll = document.querySelector('#rdScroll'), shown = [], moved = [];
  document.querySelectorAll('.rd-page').forEach((f) => { f.scrollIntoView = () => shown.push(Number(f.dataset.index)); });
  Object.defineProperty(scroll, 'clientHeight', { value: 800 });
  scroll.scrollBy = ({ top }) => moved.push(Math.sign(top));
  const key = (k) => { const e = new window.Event('keydown'); Object.defineProperty(e, 'key', { value: k }); document.dispatchEvent(e); };
  return { root, scroll, shown, moved, key };
}

it('من لم يغيّر شيئًا يقرأ كما كان، ومن ضبط قارئه قديمًا يجد ضبطه مرة واحدة', async () => {
  const p = await open();
  expect([p.root.dataset.mode, p.root.style.getPropertyValue('--rd-w'), p.root.style.getPropertyValue('--rd-gap'), p.root.style.getPropertyValue('--rd-dim')]).toEqual(['vertical', '820px', '0px', '0']);
  reading.moveOldReader({ mode: 'paged', gap: 24, pinchZoom: true, prefetch: 'never' });
  expect(reading.readerSettings()).toMatchObject({ mode: 'paged', gap: 24, pinchZoom: true, prefetch: 'never' });
  prefs.resetPref('read.mode'); reading.moveOldReader({ mode: 'paged' });
  expect(prefs.pref('read.mode')).toBe('vertical');
});
it('ما ضبطه يصل الصفحة: اللون والسطوع والعرض والاتجاه', async () => {
  for (const [id, v] of [['read.bg', 'white'], ['read.dim', 60], ['read.width', 'full'], ['read.dir', 'ltr'], ['read.mode', 'paged']]) prefs.setPref(id, v);
  const p = await open();
  expect([p.root.style.getPropertyValue('--rd-bg'), p.root.style.getPropertyValue('--rd-dim'), p.root.style.getPropertyValue('--rd-w'), p.root.dataset.dir]).toEqual(['#ffffff', '0.4', '100%', 'ltr']);
});
it('«من اليسار»: السهم الأيمن للتالية، والعكس في «من اليمين»', async () => {
  prefs.setPref('read.mode', 'paged');
  const a = await open(); a.key('ArrowLeft'); expect(a.shown).toEqual([1]);
  reader.destroy(); document.body.replaceChildren(); prefs.setPref('read.dir', 'ltr');
  const b = await open(); b.key('ArrowLeft'); b.key('ArrowRight'); expect(b.shown).toEqual([0, 1]);
});
it('أزرار الصوت تقلّب لمن اختارها وحده، وتعود للصوت بعد الخروج', async () => {
  const p = await open();
  expect(volume.on.at(-1)).toBe(false);
  reader.destroy(); reader = null; expect(volume.off).toBe(1);
  document.body.replaceChildren(); prefs.setPref('read.volume', true);
  const q = await open();
  expect(volume.on.at(-1)).toBe(true);
  volume.turn(1); volume.turn(-1);
  expect([q.moved, p.moved]).toEqual([[1, -1], []]);
});
it('ضبط هذا العمل لا يمس غيره، و«كل الأعمال» يسري هنا أيضًا', async () => {
  await open('berserk');
  document.querySelector('[data-act="menu"], [data-act="more"]')?.click();
  const press = (text) => [...document.querySelectorAll('#rdSheetBody button')].find((b) => b.textContent.includes(text)).click();
  press('إعدادات القارئ'); press('هذا العمل'); press('صفحة صفحة');
  expect([reading.readerSettings('manga:berserk').mode, reading.readerSettings('manga:other').mode, document.querySelector('.rd').dataset.mode]).toEqual(['paged', 'vertical', 'paged']);
  press('كل الأعمال'); press('تمرير');
  expect([reading.readerSettings('manga:berserk').mode, reading.readerSettings().mode, document.querySelector('.rd').dataset.mode]).toEqual(['vertical', 'vertical', 'vertical']);
});
it('صفحتان معًا: الغلاف وحده، ثم كل اثنتين، والأخيرة بلا أخت وحدها، والتقليب بينها لا في نصفها', async () => {
  const { stepPage } = await import('./reader-core.js');
  const walk = (n) => { const out = [0]; for (let i = 0; i < 12; i++) out.push(stepPage(out.at(-1), 1, n, true)); return [...new Set(out)]; };
  expect([walk(6), walk(5), stepPage(4, -1, 6, true), stepPage(1, -1, 6, true), stepPage(5, 1, 6, false)]).toEqual([[0, 1, 3, 5], [0, 1, 3], 1, 0, 5]);
  prefs.setPref('read.mode', 'paged'); prefs.setPref('read.double', true);
  vi.stubGlobal('innerWidth', 1400); vi.stubGlobal('innerHeight', 900);
  const p = await open();
  expect([p.root.dataset.double, [...document.querySelectorAll('.rd-page')].map((f) => f.dataset.side)]).toEqual(['true', ['one', 'lead', 'mate', 'lead', 'mate', 'one']]);
  p.key('PageDown'); expect(p.shown).toEqual([1]);
});
it('لا يُعرض ما لا أثر له: أزرار الصوت على أندرويد، والاتجاه مع التقليب، والعمود على شاشة واسعة', () => {
  const ids = () => prefs.prefDefs('read').map((d) => d.id);
  expect(ids()).not.toEqual(expect.arrayContaining(['read.volume'])); expect(ids()).not.toEqual(expect.arrayContaining(['read.dir'])); expect(ids()).not.toEqual(expect.arrayContaining(['read.width']));
  prefs.setPref('read.mode', 'paged'); vi.stubGlobal('Capacitor', { getPlatform: () => 'android' });
  expect(ids()).toEqual(expect.arrayContaining(['read.volume', 'read.dir', 'read.fit', 'read.awake']));
});
