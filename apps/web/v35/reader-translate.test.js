import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

// الترجمة داخل القارئ كما يراها المستخدم: الكاش على الجهاز بذاكرة، والإضافة الأصلية وخادم الترجمة بديلان يعدّان ما طُلب منهما
const kv = new Map();
vi.mock('../lib/chapter-store.js', () => ({
  readKv: async (key) => (kv.has(key) ? kv.get(key) : null),
  writeKv: async (key, value) => { kv.set(key, { value, at: Date.now() }); return key; },
}));
vi.mock('../lib/capabilities.js', () => ({ supports: () => true }));

const { createReaderTranslation } = await import('./reader-translate.js');
const { LOCAL_PIPELINE_VERSION, pageHashOf } = await import('../lib/translate.js');
const { writeTranslateSettings } = await import('../lib/translate-settings.js');

const FILE = 'http://localhost/_capacitor_file_';
const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) };
};
const node = () => ({
  children: [], dataset: {}, style: {}, textContent: '', isConnected: true,
  classList: { set: new Set(), add(...c) { c.forEach((x) => this.set.add(x)); }, remove(...c) { c.forEach((x) => this.set.delete(x)); }, toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); }, contains(c) { return this.set.has(c); } },
  setAttribute() {}, append(...n) { this.children.push(...n); }, remove() { this.isConnected = false; },
});
const { document: dom } = parseHTML('<html><body></body></html>');
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms = 3000) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await tick(); return check(); };

let calls;
let online;
let answer;
const listeners = new Map();
let n = 0;
beforeEach(() => {
  n += 1;
  kv.clear();
  listeners.clear();
  calls = { luna: [], images: [] };
  online = true;
  answer = async (body) => ({ status: 200, body: { engine: body.speed === 'fast' ? 'luna:t4:fast' : 'luna:t4', regions: [{ id: 'r1', kind: 'speech', arabic: 'مرحبًا' }] } });
  vi.stubGlobal('localStorage', memory());
  vi.stubGlobal('navigator', { get onLine() { return online; } });
  vi.stubGlobal('document', { fonts: { add() {} }, createElement: (tag) => (tag === 'canvas' ? { getContext: () => ({ measureText: (w) => ({ width: w.length * 50 }) }) } : dom.createElement(tag)), createElementNS: (...a) => dom.createElementNS(...a) });
  vi.stubGlobal('FontFace', class { load() { return Promise.resolve(this); } });
  vi.stubGlobal('Image', class { decode() { return Promise.resolve(); } });
  vi.stubGlobal('addEventListener', (type, fn) => listeners.set(type, (listeners.get(type) ?? new Set()).add(fn)));
  vi.stubGlobal('removeEventListener', (type, fn) => listeners.get(type)?.delete(fn));
  // بايتات كل صفحة من رابطها: رابط آخر = صورة أخرى
  vi.stubGlobal('fetch', async (src) => new Response(new TextEncoder().encode(String(src))));
  vi.stubGlobal('Capacitor', {
    convertFileSrc: (p) => `${FILE}${p}`,
    Plugins: { Translation: {
      models: async () => ({ installed: true }),
      focusPage: async () => {},
      quickPage: async ({ path, pageHash }) => ({ pageHash, width: 800, height: 1200, textless: false, thumbnail: 'AAAA', regions: [{ id: 'r1', box: [1, 2, 300, 40], area: [0, 0, 310, 50], lines: [[1, 2, 300, 40]], shape: 'rect', flat: true, fill: '#ffffff', ink: '#000000', glyphHeight: 12, kind: 'speech', source: `HI ${path}`, status: 'pending' }], perf: { stages: {}, counts: {} } }),
      renderPage: async ({ path }) => ({ path: `/files/translated-pages${path}`, translated: 1, perf: { stages: {}, counts: {} } }),
    } },
  });
  writeTranslateSettings({ enabled: true, mode: 'auto', speed: 'smart' });
});
afterEach(() => vi.unstubAllGlobals());

const ask = async (body) => {
  if (!body.image?.data) return { status: 409, body: { error: 'need_image' } };
  calls.luna.push({ chapterKey: body.chapterKey, sourceId: body.sourceId, pageIndex: body.pageIndex });
  return answer(body);
};
const sync = { translation: async (path, { body }) => path !== '/v1/translate/text-batch' ? ask(body)
  : { status: 200, body: { pages: await Promise.all(body.pages.map(async (p) => ({ pageHash: p.pageHash, pageIndex: p.pageIndex, ...(await ask(p)) }))) } } };
const segment = (number, pages, { sourceId = 'src', dir = `c${number}`, url = `/${dir}` } = {}) => {
  const slots = Array.from({ length: pages }, (_, i) => {
    const frame = dom.createElement('div');
    const img = dom.createElement('img');
    img.src = `${FILE}/${n}/${dir}/${i}.jpg`;
    Object.assign(img, { naturalWidth: 800, naturalHeight: 1200, complete: true });
    frame.append(img);
    return { img, frame };
  });
  return { row: { lang: 'en', sourceId, number, chapter: { url } }, slots, current: 0 };
};
const reader = (over = {}) => {
  const root = node();
  const toasts = [];
  const tl = createReaderTranslation({
    sync, ref: `ext:w${n}`, title: 'W', root, toast: (t) => toasts.push(t), keyOf: (row) => `ext:w${n}#n:${row.number}`,
    getImage: async (seg, i) => { calls.images.push(seg.slots[i].img.src); return seg.slots[i].img.dataset.original ?? seg.slots[i].img.src; },
    ...over,
  });
  return { tl, root, toasts };
};
const arabic = (seg, i) => seg.slots[i].img.src.includes('/files/translated-pages');
const saveTranslated = async (seg, i, over = {}) => {
  const hash = await pageHashOf(seg.slots[i].img.src);
  kv.set(`tl4:${hash}`, { value: { image: `${FILE}/files/translated-pages/saved-${i}.webp`, translated: 1, regions: [], engine: 'luna:t4', at: Date.now(), pipelineVersion: LOCAL_PIPELINE_VERSION, ...over }, at: 1 });
};

// أول صفحة وحدها كانت تدفع ثمن تحميل المحرك وفتح الاتصال: «في البداية مثلا تقعد 6-7 ثواني» (المالك، 2 يناير 2027)
it('a foreign chapter warms the engine once before its first page is asked for, and an Arabic one never does', async () => {
  const { resetWarmth } = await import('../lib/translation-native.js'); const order = [], plugin = globalThis.Capacitor.Plugins.Translation, read = plugin.quickPage;
  plugin.warmUp = async () => { order.push('warm'); return {}; }; plugin.quickPage = (a) => { order.push('page'); return read(a); };
  resetWarmth(); const ar = reader(), local = segment(1, 2); local.row.lang = 'ar'; ar.tl.attach(local); await tick(20); expect(order).toEqual([]); ar.tl.destroy();
  const { tl } = reader(), seg = segment(2, 3); tl.attach(seg); tl.focus(seg, 0, [seg]);
  expect(await until(() => order.includes('page'))).toBe(true); expect(order[0]).toBe('warm');
  const next = segment(3, 2); tl.attach(next); await tick(20); expect(order.filter((x) => x === 'warm')).toHaveLength(1); tl.destroy();
});

describe('leaving a chapter', () => {
  it('pages of a chapter you jumped away from are not translated, and the chapter you opened is', async () => {
    const { tl } = reader();
    const left = segment(1, 30);
    const opened = segment(50, 3);
    const segs = [left];
    tl.attach(left);
    tl.focus(left, 0, segs);
    await until(() => calls.luna.length > 0);
    // القارئ يفرّغ القائمة نفسها ثم يضع الفصل الجديد (reader.js openChapter)
    segs.length = 0;
    segs.push(opened);
    tl.attach(opened);
    tl.focus(opened, 0, segs);
    expect(await until(() => [0, 1, 2].every((i) => arabic(opened, i)), 9000)).toBe(true);
    await tick(400);
    // ما كان جاريًا لحظة القفز يكتمل ويُحفظ؛ البقية لا تُطلب
    expect(calls.luna.filter((c) => c.chapterKey.endsWith('#n:1')).length).toBeLessThan(20);
    tl.destroy();
  });

  it('switching the source while the chapter is being translated never puts the old source page in the new one', async () => {
    const { tl } = reader();
    const a = segment(7, 2, { sourceId: 'src-a', dir: 'a7' });
    const b = segment(7, 2, { sourceId: 'src-b', dir: 'b7' });
    let open;
    const wait = new Promise((r) => { open = r; });
    const normal = answer;
    answer = async (body) => { if (body.sourceId === 'src-a') await wait; return normal(body); };
    const segs = [a];
    tl.attach(a);
    tl.focus(a, 0, segs);
    await until(() => calls.luna.length > 0);
    segs.length = 0;
    segs.push(b);
    tl.attach(b);
    tl.focus(b, 0, segs);
    open();
    expect(await until(() => arabic(b, 0) && arabic(b, 1))).toBe(true);
    for (const s of b.slots) expect(s.img.src).toContain('/b7/');
    tl.destroy();
  });
});

describe('what is already translated stays readable', () => {
  it('a server that refuses new pages does not hide the chapters saved on the phone', async () => {
    answer = async () => ({ status: 503, body: { error: 'translation_not_configured' } });
    const { tl, toasts } = reader();
    const fresh = segment(1, 1);
    const saved = segment(2, 3);
    for (const i of [0, 1, 2]) await saveTranslated(saved, i);
    const segs = [fresh];
    tl.attach(fresh);
    tl.focus(fresh, 0, segs);
    await until(() => toasts.length > 0);
    expect(toasts).toHaveLength(1);
    tl.attach(saved);
    segs.push(saved);
    tl.focus(saved, 0, segs);
    expect(await until(() => [0, 1, 2].every((i) => arabic(saved, i)))).toBe(true);
    expect(calls.luna).toHaveLength(1);
    tl.destroy();
  });

  it('a fast page opened later in smart mode is Arabic at once, and stays Arabic when the better one cannot be made', async () => {
    answer = async () => ({ status: 503, body: { error: 'no_credit' } });
    const { tl } = reader();
    const seg = segment(3, 1);
    await saveTranslated(seg, 0, { engine: 'luna:t4:fast' });
    tl.attach(seg);
    tl.focus(seg, 0, [seg]);
    expect(await until(() => arabic(seg, 0))).toBe(true);
    await tick(100);
    expect(arabic(seg, 0)).toBe(true);
    tl.destroy();
  });
});

it('an incomplete better translation never replaces the complete one already saved', async () => {
  // Luna أجابت بلا عربي للفقاعة: ناقصة
  answer = async () => ({ status: 200, body: { engine: 'luna:t4', regions: [] } });
  const { tl } = reader();
  const seg = segment(6, 1);
  await saveTranslated(seg, 0, { engine: 'luna:t4:fast' });
  const key = [...kv.keys()][0];
  tl.attach(seg);
  tl.focus(seg, 0, [seg]);
  await until(() => calls.luna.length >= 1);
  await tick(150);
  expect(arabic(seg, 0)).toBe(true);
  expect(kv.get(key).value).toMatchObject({ translated: 1, engine: 'luna:t4:fast' });
  expect(kv.get(key).value.image).toContain('saved-0');
  tl.destroy();
});

it('pages that failed while the phone was offline are translated when the connection returns', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    online = false;
    answer = async () => { if (!online) throw new Error('Failed to fetch'); return { status: 200, body: { engine: 'luna:t4', regions: [{ id: 'r1', kind: 'speech', arabic: 'نص' }] } }; };
    const { tl } = reader();
    const seg = segment(4, 1);
    tl.attach(seg);
    tl.focus(seg, 0, [seg]);
    // المؤقتات وهمية والتخزين والبصمة بالوقت الحقيقي: ننتظر الحالة نفسها لا عدد خطوات
    const pass = async (check) => { const end = Date.now() + 4000; while (!check() && Date.now() < end) { await vi.advanceTimersByTimeAsync(1_000); await new Promise((r) => setImmediate(r)); } return check(); };
    expect(await pass(() => seg.tl.failed.has(0))).toBe(true); // استنفدت محاولاتها كلها
    expect(arabic(seg, 0)).toBe(false);
    online = true;
    for (const fn of listeners.get('online') ?? []) fn();
    expect(await pass(() => arabic(seg, 0))).toBe(true);
    tl.destroy();
    expect(listeners.get('online')?.size ?? 0).toBe(0);
  } finally { vi.useRealTimers(); }
});

it('turning translation on in the middle of a chapter waits for the pages in front of you, not the first pages', async () => {
  answer = () => new Promise(() => {});
  const { tl, root } = reader();
  const seg = segment(5, 30);
  seg.current = 20;
  for (const i of [20, 21, 22]) await saveTranslated(seg, i);
  tl.attach(seg);
  tl.toggle([seg], seg); // إيقاف
  tl.toggle([seg], seg); // تشغيل
  const card = () => root.children.filter((c) => c.isConnected);
  expect(await until(() => [20, 21, 22].every((i) => arabic(seg, i)))).toBe(true);
  expect(card()).toHaveLength(0);
  tl.destroy();
});

describe('bubbles first', () => {
  /** خط بديل بعقد translate-line.js: الاختبار يقرر متى يصل ماذا. */
  const fakeLine = (saved = null) => {
    const pages = new Map();
    return { pages, add: (p) => pages.set(p.index, p), drop: (only) => { for (const [i, p] of pages) if (only(p.key)) pages.delete(i); }, focus() {}, saved: async (meta) => saved?.(meta) ?? null };
  };
  const state = (over = {}) => ({ hash: 'h', pack: 'murim', width: 800, height: 1200, regions: [{ id: 'a', source: 'HI', status: 'pending', flat: true, box: [10, 10, 200, 60], lines: [[10, 10, 200, 60]], area: [0, 0, 220, 80], shape: 'rect' }], arabic: { a: { arabic: 'أهلًا', kind: 'speech' } }, answered: true, ready: true, ...over });
  const layer = (seg, i) => seg.slots[i].frame.querySelector('.rd-tl-layer');

  it('no waiting screen: Arabic is over the page as it arrives, then the final image takes its place', async () => {
    const line = fakeLine();
    const { tl, root } = reader({ line });
    const seg = segment(1, 3);
    tl.attach(seg);
    tl.focus(seg, 0, [seg]);
    expect(await until(() => line.pages.size === 3)).toBe(true);
    expect(root.children).toHaveLength(0);
    line.pages.get(0).on.bubbles(state());
    expect(await until(() => layer(seg, 0)?.textContent.includes('أهلًا'))).toBe(true);
    line.pages.get(0).on.final({ image: 'final-0.webp', translated: 1, hash: 'h' });
    expect(await until(() => seg.slots[0].img.src.includes('final-0') && !layer(seg, 0))).toBe(true);
    tl.destroy();
    expect(line.pages.size).toBe(0);
  });

  it('a page that ran out of retries says so on the page, and its button tries again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const line = fakeLine();
      const { tl } = reader({ line });
      const seg = segment(2, 1);
      tl.attach(seg);
      tl.focus(seg, 0, [seg]);
      await vi.advanceTimersByTimeAsync(50);
      let asked = 0;
      while (!seg.slots[0].frame.querySelector('.rd-tl-retry') && asked < 20) { const p = line.pages.get(0); if (p) { asked += 1; line.pages.delete(0); p.on.fail('timeout'); } await vi.advanceTimersByTimeAsync(100_000); }
      const button = seg.slots[0].frame.querySelector('.rd-tl-retry');
      expect(asked).toBe(5);
      expect(button.textContent).toContain('أعد');
      button.onclick({ stopPropagation() {} });
      expect(line.pages.get(0).retry).toBe(true);
      expect(seg.slots[0].frame.querySelector('.rd-tl-retry')).toBe(null);
      tl.destroy();
    } finally { vi.useRealTimers(); }
  });

  it('a phone that cannot say whether its files are there still translates, and is not left silent', async () => {
    globalThis.Capacitor.Plugins.Translation.models = async () => { throw new Error('busy'); };
    const line = fakeLine();
    const { tl } = reader({ line });
    const seg = segment(9, 2);
    tl.attach(seg);
    tl.focus(seg, 0, [seg]);
    expect(await until(() => line.pages.size === 2)).toBe(true);
    tl.destroy();
  });

  it('no credit: one message, nothing more is asked, and pages saved before still show their Arabic', async () => {
    const line = fakeLine((meta) => (meta.pageIndex === 2 ? { bubbles: state() } : null));
    const { tl, toasts } = reader({ line });
    const seg = segment(3, 4);
    tl.attach(seg);
    tl.focus(seg, 0, [seg]);
    await until(() => line.pages.size === 4);
    line.pages.get(0).on.fail('no_credit');
    expect(await until(() => layer(seg, 2)?.textContent.includes('أهلًا'))).toBe(true);
    expect(line.pages.size).toBe(0);
    expect(toasts).toHaveLength(1);
    tl.focus(seg, 1, [seg]);
    await tick(30);
    expect(line.pages.size).toBe(0);
    // الصفحة التي تقف عليها تقول لماذا، وبعد الشحن زرها يكمل الفصل كله
    const button = seg.slots[1].frame.querySelector('.rd-tl-retry');
    expect(button.textContent).toContain('انتهى رصيد الترجمة');
    expect(seg.slots[2].frame.querySelector('.rd-tl-retry')).toBe(null);
    button.onclick({ stopPropagation() {} });
    expect(await until(() => line.pages.size >= 3)).toBe(true);
    expect(seg.slots[1].frame.querySelector('.rd-tl-retry')).toBe(null);
    tl.destroy();
  });

  it('one page whose file the engine cannot read does not stop the chapter: the others are translated, and it says so itself', async () => {
    const { createPageLine } = await import('../lib/translate-line.js');
    const line = createPageLine({ capacity: null, record: () => {},
      engine: { quickPage: async ({ pageHash }) => ({ pageHash, ...state(), perf: {} }), analyzePage: async () => { throw new Error('no'); }, renderPage: async ({ regions }) => ({ path: '/f.webp', translated: regions.length, perf: { stages: {}, counts: {} } }) },
      ask: async (_s, page) => ({ status: 200, body: { engine: 'luna:t4', regions: page.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: 'أهلًا' })) } }) });
    const { tl, toasts } = reader({ line });
    const seg = segment(8, 3);
    seg.slots[1].img.src = 'https://site.example/2.jpg'; // لا ملف لها على الجهاز، وكتابته تعذّرت
    tl.attach(seg);
    tl.focus(seg, 0, [seg]);
    expect(await until(() => [0, 2].every((i) => seg.tl.results.get(i)?.image || seg.tl.bubbles.get(i)?.ready))).toBe(true);
    await tick(60);
    expect(toasts).toEqual([]);
    expect(seg.tl.tries.get(1)).toBe(1); // تُعاد وحدها
    tl.destroy();
  });
});
