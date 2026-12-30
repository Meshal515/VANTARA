import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const picture = (src) => Object.assign(node(), { src, naturalHeight: 0 });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms = 3000) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await tick(); return check(); };

let calls;
let online;
let answer;
let gates;
const listeners = new Map();
let n = 0;
beforeEach(() => {
  n += 1;
  kv.clear();
  listeners.clear();
  calls = { luna: [], analyzed: [], images: [] };
  gates = [];
  online = true;
  answer = async (body) => ({ status: 200, body: { engine: body.speed === 'fast' ? 'luna:t4:fast' : 'luna:t4', regions: [{ id: 'r1', kind: 'speech', arabic: 'مرحبًا' }] } });
  vi.stubGlobal('localStorage', memory());
  vi.stubGlobal('navigator', { get onLine() { return online; } });
  vi.stubGlobal('document', { createElement: () => node() });
  vi.stubGlobal('addEventListener', (type, fn) => listeners.set(type, (listeners.get(type) ?? new Set()).add(fn)));
  vi.stubGlobal('removeEventListener', (type, fn) => listeners.get(type)?.delete(fn));
  // بايتات كل صفحة من رابطها: رابط آخر = صورة أخرى
  vi.stubGlobal('fetch', async (src) => new Response(new TextEncoder().encode(String(src))));
  vi.stubGlobal('Capacitor', {
    convertFileSrc: (p) => `${FILE}${p}`,
    Plugins: { Translation: {
      models: async () => ({ installed: true }),
      focusPage: async () => {},
      analyzePage: async ({ path }) => {
        calls.analyzed.push(path);
        return { width: 800, height: 1200, thumbnail: 'AAAA', regions: [{ id: 'r1', box: [1, 2, 3, 4], kind: 'speech', source: `HI ${path}`, status: 'pending' }], perf: { stages: {}, counts: {} } };
      },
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
    const img = picture(`${FILE}/${n}/${dir}/${i}.jpg`);
    return { img, frame: { querySelector: () => img } };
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
