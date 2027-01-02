import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// خط الصفحة كما يراه القارئ: مخزن الجهاز بذاكرة، والجهاز وLuna بديلان يُمسك الاختبار بزمامهما ويعدّ ما طُلب منهما
const kv = new Map();
let full = false; // تخزين الجهاز لا يقبل كتابة
vi.mock('./chapter-store.js', () => ({
  readKv: async (key) => (kv.has(key) ? structuredClone(kv.get(key)) : null),
  writeKv: async (key, value) => { if (full) return null; kv.set(key, structuredClone({ value, at: Date.now() })); return key; },
}));

const { createPageLine, LEAD } = await import('./translate-line.js');

const FILE = 'http://localhost/_capacitor_file_';
const tick = (ms = 4) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms = 2500) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await tick(); return check(); };
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }; };
const region = (id, over = {}) => ({ id, source: `TEXT ${id}`, kind: 'speech', status: 'pending', box: [10, 10, 90, 40], area: [5, 5, 95, 45], shape: 'rect', flat: true, fill: '#ffffff', ink: '#000000', glyphHeight: 12, ...over });

let calls;
let notes;
let device;
let luna;
beforeEach(() => {
  kv.clear();
  notes = [];
  calls = { quick: [], analyze: [], render: [], ask: [], images: [], seams: [], eyes: [] };
  device = { regions: () => [region('a'), region('b')], final: null, quick: async () => {}, edges: () => null, seam: null, analyze: async () => {}, render: async () => {} };
  luna = async (page) => ({ status: 200, body: { engine: 'luna:t4', regions: page.regions.map((r) => ({ id: r.id, source: r.source, kind: 'speech', arabic: `عربي ${r.id}` })) } });
  vi.stubGlobal('localStorage', memory());
  vi.stubGlobal('fetch', async (src) => new Response(new TextEncoder().encode(String(src))));
  vi.stubGlobal('Capacitor', { convertFileSrc: (p) => `${FILE}${p}`, Plugins: { Translation: {
    renderPage: async ({ path, regions }) => { calls.render.push(path); const { failed = [], ...counts } = (await device.render(path)) ?? {}; return { path: `/final${path}`, translated: regions.length - failed.length, failed, perf: { stages: { encode: 80 }, counts } }; },
  } } });
});
// خطوط اختبار سابق لا تكمل صفحاتها داخل عدّاد الذي بعده
let lines = [];
afterEach(async () => { for (const l of lines) l.drop(() => true); lines = []; await tick(20); vi.unstubAllGlobals(); });

const newLine = (over = {}) => { const l = createPageLine({
  engine: {
    quickPage: async (args) => { calls.quick.push(args.path); await device.quick(args.path); const regions = device.regions(args.path); return { pageHash: args.pageHash, width: 100, height: 200, textless: !regions.length, regions, ...(device.eyes ? { sheet: device.eyes } : {}), ...(device.edges(args.path) ? { edges: device.edges(args.path) } : {}), thumbnail: args.thumbnail ? 'AAAA' : '', perf: { stages: {}, counts: {} } }; },
    quickSeam: async ({ above, below, apart }) => { calls.seams.push([name(above.path), name(below.path), apart]); return device.seam?.(above, below) ?? { changed: false }; },
    get eyes() { return Boolean(device.under); },
    quickEyes: async ({ path, ids, at }) => { calls.eyes.push({ page: name(path), ids, at }); const regions = device.under(path, ids, at); return { regions: regions.map((r, i) => ({ ...r, needsEyes: true, crop: i + 1 })), sheet: { mediaType: 'image/jpeg', data: `SHEET ${name(path)}`, width: 100, height: 100 } }; },
    renderPage: (args) => globalThis.Capacitor.Plugins.Translation.renderPage(args),
    analyzePage: async ({ path }) => { calls.analyze.push(path); await device.analyze(path); return { width: 100, height: 200, thumbnail: 'AAAA', regions: (device.final ?? device.regions)(path), perf: { stages: {}, counts: {} } }; },
  },
  ask: async (_sync, page, options) => { calls.ask.push(page); return luna(page, options); },
  capacity: null,
  dwell: 20,
  reviewDwell: 10,
  note: (entries) => notes.push(...entries),
  record: () => {},
  ...over,
}); lines.push(l); return l; };
const page = (line, i, over = {}) => {
  const seen = { bubbles: [], final: null, text: null, fail: null };
  const { chapter = 'c1', meta = {}, ...rest } = over;
  line.add({
    key: `${chapter}#${i}`, chapterKey: chapter, index: i, sync: {},
    meta: { seriesRef: 'ext:w', sourceId: 's', chapterKey: chapter, pageIndex: i, pageCount: 100, sourceLang: 'en', ...meta },
    load: async () => { calls.images.push(i); return `${FILE}/${chapter}/${i}.jpg`; },
    on: { bubbles: (s) => seen.bubbles.push(s), final: (r) => { seen.final = r; }, text: (s) => { seen.text = s; }, fail: (c) => { seen.fail = c; } },
    ...rest,
  });
  return seen;
};
const shown = (state) => Object.values(state?.arabic ?? {}).filter((h) => h.arabic).length;
const name = (path) => Number(/(\d+)\.jpg/.exec(path)[1]);

describe('a page is readable before it is finished', () => {
  it('each bubble is on the page as soon as its Arabic arrives, long before the final image', async () => {
    let send;
    let finish;
    luna = (p, { onRegion }) => new Promise((resolve) => { send = onRegion; finish = () => resolve({ status: 200, body: { engine: 'luna:t4', regions: p.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: `نهائي ${r.id}` })) } }); });
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => Boolean(send))).toBe(true);
    send({ id: 'a', arabic: 'أهلًا', kind: 'speech' });
    expect(shown(seen.bubbles.at(-1))).toBe(1);
    expect(seen.bubbles.at(-1).ready).toBe(false);
    send({ id: 'b', arabic: 'وسهلًا', kind: 'speech' });
    expect(seen.bubbles.at(-1)).toMatchObject({ ready: true, answered: false }); // تُقرأ قبل الرد النهائي
    expect(seen.final).toBe(null);
    finish();
    expect(await until(() => seen.bubbles.at(-1).answered)).toBe(true);
    expect(seen.bubbles.at(-1).arabic.a.arabic).toBe('نهائي a'); // الرد النهائي هو الحقيقة
    expect(await until(() => seen.final?.image)).toContain('/final/c1/0.jpg');
  });

  it('a page without text ends with its quick look: no Luna, no heavy work', async () => {
    device.regions = () => [];
    const line = newLine();
    const seen = page(line, 0);
    expect(await until(() => Boolean(seen.final))).toBe(true);
    expect(seen.final).toMatchObject({ image: null, incomplete: false });
    expect([calls.ask.length, calls.analyze.length, calls.render.length]).toEqual([0, 0, 0]);
  });

  it('the final image is drawn for the pages near you only; the others wait, readable, until you come', async () => {
    device.regions = (path) => [region('a'), region('b', { flat: ![0, 12].includes(name(path)) })];
    // كل النصوص جاهزة قبل أول رسم، فالترتيب ترتيب القرب لا ترتيب وصول الردود
    const answer = luna;
    luna = async (...args) => { await until(() => calls.ask.flatMap((p) => p.pageIndex).includes(0)); if (args[0].pageIndex) await until(() => all[0].bubbles.at(-1)?.answered); return answer(...args); };
    const line = newLine();
    line.focus('c1', 0);
    const all = Array.from({ length: 16 }, (_, i) => page(line, i));
    expect(await until(() => all.every((s) => s.bubbles.at(-1)?.answered) && [0, 1, 2].every((i) => all[i].final))).toBe(true);
    await tick(80);
    expect(calls.render.map(name).sort((a, b) => a - b)).toEqual([0, 1, 2]);
    expect(calls.render.map(name)[0]).toBe(0); // نصها فوق رسم وهي أمامك
    line.focus('c1', 8); // اقتربت من 12: نصها فوق رسم فتُرسم من الآن، والمقروءة كاملة حين تصلها
    expect(await until(() => [8, 9, 10, 12].every((i) => all[i].final))).toBe(true);
    await tick(60);
    expect([11, 13, 14, 15].some((i) => all[i].final)).toBe(false);
    expect(calls.analyze).toHaveLength(0); // السريعة تكفي الرسم: لا كشف ولا قراءة مرة ثانية
  });

  it('the page in front of you is drawn while far pages are still being read', async () => {
    const line = newLine();
    line.focus('c1', 0);
    device.quick = (path) => (name(path) > 8 ? new Promise(() => {}) : undefined);
    const all = Array.from({ length: 30 }, (_, i) => page(line, i));
    expect(await until(() => all[0].final && all[1].final)).toBeTruthy();
    expect(calls.quick.length).toBeLessThan(30);
  });

  it('flicking through pages draws nothing until you stay on one', async () => {
    const line = newLine({ dwell: 120 });
    line.focus('c1', 0);
    const all = Array.from({ length: 12 }, (_, i) => page(line, i));
    expect(await until(() => all.every((s) => s.bubbles.at(-1)?.answered))).toBe(true);
    for (let i = 1; i < 9; i++) { line.focus('c1', i); await tick(25); }
    expect(calls.render).toHaveLength(0);
    expect(await until(() => all[8].final)).toBeTruthy();
  });
});

describe('the order follows the reader', () => {
  it('a near page whose text lies on art is drawn before a page that already reads fully from its bubbles', async () => {
    device.regions = (path) => [region('a', { flat: name(path) !== 3 })];
    const line = newLine();
    line.focus('c1', 0);
    const all = [0, 1, 2, 3, 4].map((i) => page(line, i));
    device.quick = () => tick(6);
    expect(await until(() => all[3].final && all[0].final)).toBeTruthy();
    expect(calls.render.map(name)[0]).toBe(3);
  });

  it('the page in front of you, then the ones after it, then the rest', async () => {
    const line = newLine();
    line.focus('c1', 40);
    let open;
    const gate = new Promise((r) => { open = r; });
    device.quick = () => gate;
    for (let i = 0; i < 100; i++) page(line, i);
    await until(() => calls.images.length >= LEAD + 1);
    await tick(20);
    open();
    await until(() => calls.quick.length > 12);
    // أول من وصلت صورته يأخذ الجهاز الفارغ؛ وما بعده بالترتيب
    const [first, ...rest] = calls.quick.map(name).slice(0, LEAD + 1);
    expect([40, 41, 42, 43, 44, 45, 46].filter((n) => n !== first)).toEqual(rest);
  });

  it('a jump changes the very next page, and a chapter you left starts nothing new', async () => {
    const line = newLine();
    device.quick = () => tick(15);
    line.focus('c1', 0);
    for (let i = 0; i < 60; i++) page(line, i);
    await until(() => calls.quick.length === 3);
    line.focus('c2', 5, { c2: 0 });
    line.drop((key) => key.startsWith('c1#'));
    await tick(0); // ما أُعطي دوره قبل القفزة بلحظة يبدأ
    const before = calls.quick.length;
    const opened = page(line, 5, { chapter: 'c2' });
    expect(await until(() => Boolean(opened.final))).toBe(true);
    await tick(60);
    expect(calls.quick.slice(before).every((p) => p.includes('/c2/'))).toBe(true);
    expect(line.size().pages).toBe(0);
  });

  it('a page prepared ahead whose picture arrives first still lets the page in front of you be read first', async () => {
    const line = newLine();
    line.focus('c1', 0);
    device.quick = () => tick(10);
    const slow = (i) => async () => { await tick(60); return `${FILE}/c1/${i}.jpg`; };
    const job = [0, 1].map((i) => page(line, i, { chapter: 'c9', via: 'job' }));
    const mine = [0, 1].map((i) => page(line, i, { load: slow(i) }));
    expect(await until(() => [...job, ...mine].every((s) => s.final || s.text), 5000)).toBe(true);
    expect(calls.quick.map((p) => p.match(/\/(c\d)\//)[1])).toEqual(['c1', 'c1', 'c9', 'c9']);
  });

  it('pages prepared ahead wait for the reader, and the same page wanted by both is translated once', async () => {
    const line = newLine();
    line.focus('c1', 0);
    device.quick = () => tick(10);
    const job = [0, 1, 2].map((i) => page(line, i, { chapter: 'c9', via: 'job' }));
    const same = page(line, 0, { via: 'job', key: 'job:c1:0' });
    const mine = [0, 1, 2].map((i) => page(line, i));
    expect(await until(() => [...job, same, ...mine].every((s) => s.final || s.text), 5000)).toBe(true);
    const first = calls.quick.findIndex((p) => p.includes('/c9/'));
    expect(calls.quick.filter((p) => p.includes('/c1/')).length).toBe(3);
    expect(first).toBeGreaterThan(calls.quick.findLastIndex((p) => p.includes('/c1/')) - 1);
  });
});

describe('nothing is paid or computed twice', () => {
  it('coming back shows the saved bubbles without the image, the phone engine or Luna', async () => {
    device.render = () => new Promise(() => {}); // الرسم النهائي لم يكتمل قبل الخروج
    const first = newLine();
    const before = page(first, 0);
    expect(await until(() => before.bubbles.at(-1)?.answered)).toBe(true);
    await tick(20);
    calls = { quick: [], analyze: [], render: [], ask: [], images: [] };
    const back = newLine();
    const seen = page(back, 0, { load: () => new Promise(() => {}) });
    expect(await until(() => shown(seen.bubbles.at(-1)) === 2)).toBe(true);
    expect([calls.quick.length, calls.ask.length]).toEqual([0, 0]);
  });

  it('the final image is drawn from the saved Arabic, without another request', async () => {
    let block = true;
    device.render = () => (block ? Promise.reject(new Error('stopped')) : undefined);
    const first = newLine();
    const before = page(first, 0);
    expect(await until(() => Boolean(before.text))).toBe(true); // ثلاث محاولات رسم، والفقاعات بقيت
    block = false;
    calls.ask = [];
    const seen = page(newLine(), 0, { retry: true });
    expect(await until(() => Boolean(seen.final?.image))).toBe(true);
    expect(calls.ask).toHaveLength(0);
  });

  it('a page prepared ahead is done when its bubbles cover all its text; one with text on art is drawn too', async () => {
    device.regions = (path) => [region('a', { flat: name(path) === 0 })];
    const line = newLine();
    const flat = page(line, 0, { via: 'job' });
    const art = page(line, 1, { via: 'job' });
    expect(await until(() => flat.text?.ready && art.final?.image)).toBeTruthy();
    expect(calls.render.map(name)).toEqual([1]);
  });

  it('a first drawing that still shows English is redone from a full analysis; what only it sees is asked for once', async () => {
    device.render = async () => (calls.render.length === 1 ? { residualLatin: 1 } : {});
    device.final = () => [region('a'), region('b'), region('late', { box: [10, 100, 90, 140] })];
    const line = newLine();
    const seen = page(line, 0);
    expect(await until(() => Boolean(seen.final?.image))).toBe(true);
    expect(calls.ask).toHaveLength(2);
    expect(seen.final.regions.find((r) => r.id === 'late').arabic).toBe('عربي late');
  });

  it('the app goes away in the middle of a page: the bubbles already shown are kept, and only the rest is asked for', async () => {
    const heard = [];
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: (type, fn) => type === 'visibilitychange' && heard.push(fn) });
    luna = (p, { onRegion }) => { onRegion({ id: 'a', arabic: 'أهلًا', kind: 'speech' }); return new Promise(() => {}); };
    const seen = page(newLine(), 0);
    expect(await until(() => shown(seen.bubbles.at(-1)) === 1)).toBe(true);
    document.visibilityState = 'hidden';
    for (const fn of heard) fn();
    await tick(20);
    calls.ask.length = 0;
    luna = async (p) => ({ status: 200, body: { engine: 'luna:t4', regions: p.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: `عربي ${r.id}` })) } });
    const back = page(newLine(), 0);
    expect(await until(() => back.bubbles.at(-1)?.ready)).toBe(true);
    expect(calls.ask.map((p) => p.regions.map((r) => r.id))).toEqual([['b']]);
    expect(back.bubbles.at(-1).arabic.a.arabic).toBe('أهلًا');
  });

  it('a page you left while Luna was answering is saved when the answer comes', async () => {
    let finish;
    luna = (p) => new Promise((resolve) => { finish = () => resolve({ status: 200, body: { engine: 'luna:t4', regions: p.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: 'نص' })) } }); });
    const line = newLine();
    page(line, 0);
    await until(() => Boolean(finish));
    line.drop(() => true);
    finish();
    expect(await until(() => [...kv.keys()].some((k) => k.startsWith('tl-quick-v1:')))).toBe(true);
    await tick(20);
    expect(calls.analyze).toHaveLength(0);
  });
});

it('the page picture goes to Luna only when a reading is doubtful, or when the server insists', async () => {
  device.regions = (path) => [region('a', { confidence: name(path) === 1 ? 0.6 : 0.99 })];
  const line = newLine();
  const [sure, doubt] = [page(line, 0), page(line, 1)];
  expect(await until(() => sure.final && doubt.final)).toBeTruthy();
  const sent = Object.fromEntries(calls.ask.map((p) => [p.pageIndex, p.image.data]));
  expect(sent).toEqual({ 0: '', 1: 'AAAA' });
  expect(calls.ask[0].regions[0].confidence).toBeGreaterThan(0);
  const good = luna;
  luna = async (p) => (p.image.data ? good(p) : { status: 409, body: { error: 'need_image' } });
  const old = page(line, 2);
  expect(await until(() => Boolean(old.final))).toBe(true);
});

it('mood, emphasis and the recipe of a rare moment reach the layer, the final drawing, and the next visit', async () => {
  const recipe = { why: 'تحدي وريث العائلة', ink: ['#c1121f'], fx: [{ k: 'drip', amt: 0.4 }] };
  luna = async (p) => ({ status: 200, body: { engine: 'luna:t4', work: { genre: 'murim', looks: [] }, regions: p.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: 'عائلتي', ...(r.id === 'a' ? { mood: 'vow', emphasis: ['عائلتي'], recipe } : {}) })) } });
  const drawn = [];
  const render = globalThis.Capacitor.Plugins.Translation.renderPage;
  globalThis.Capacitor.Plugins.Translation.renderPage = (args) => { drawn.push(args); return render(args); };
  const seen = page(newLine(), 0);
  expect(await until(() => Boolean(seen.final?.image))).toBe(true);
  const want = { mood: 'vow', emphasis: ['عائلتي'], recipe };
  expect(seen.bubbles.at(-1).arabic.a).toMatchObject(want);
  expect(drawn[0].regions.find((r) => r.id === 'a')).toMatchObject(want);
  expect(drawn[0].pack).toBe(seen.bubbles.at(-1).pack);
  const back = await newLine().saved({ seriesRef: 'ext:w', sourceId: 's', chapterKey: 'other', pageIndex: 0 }, `${FILE}/c1/0.jpg`);
  expect(back.final?.regions.find((r) => r.id === 'a')).toMatchObject(want);
});

describe('what cannot be translated is said, and what was shown stays', () => {
  it('a refused request fails the page with its reason, and the retry continues from the quick look', async () => {
    const good = luna;
    luna = async () => ({ status: 0, body: { error: 'offline' } });
    const line = newLine();
    const seen = page(line, 0);
    expect(await until(() => seen.fail)).toBe('offline');
    luna = good;
    const again = page(line, 0);
    expect(await until(() => Boolean(again.final?.image))).toBe(true);
    expect(calls.quick).toHaveLength(1); // الكشف لم يُعد
  });

  it('an engine that never answers ends with a timeout instead of waiting forever', async () => {
    device.quick = () => new Promise(() => {});
    device.analyze = () => new Promise(() => {});
    const line = newLine({ timeouts: { load: 500, quick: 30, ask: 500, analyze: 30, render: 30 } });
    const seen = page(line, 0);
    expect(await until(() => seen.fail)).toBe('timeout');
  });

  it('a final image that lost a bubble you were reading never replaces the bubbles', async () => {
    device.regions = () => [region('a'), region('b', { box: [10, 100, 90, 140] })];
    device.final = () => [region('a')];
    device.render = async () => (calls.render.length === 1 ? { residualLatin: 1 } : {});
    const line = newLine();
    const seen = page(line, 0);
    expect(await until(() => Boolean(seen.text), 4000)).toBe(true);
    expect(seen.final).toBe(null);
    expect(shown(seen.bubbles.at(-1))).toBe(2);
    expect(calls.render).toHaveLength(3); // محاولات معدودة، لا دوران
  });

  it('text the phone could not read stays as drawn, and does not keep the finished page away', async () => {
    device.regions = () => [region('a'), region('x', { status: 'skipped:unreadable', source: '' })];
    const seen = page(newLine(), 0);
    expect(await until(() => Boolean(seen.final?.image))).toBe(true);
    expect(calls.render).toHaveLength(1);
    expect(calls.ask[0].regions.map((r) => r.id)).toEqual(['a']);
  });

  it('a page the quick look cannot handle still goes through the full analysis', async () => {
    device.quick = () => Promise.reject(new Error('boom'));
    const seen = page(newLine(), 0);
    expect(await until(() => Boolean(seen.final?.image))).toBe(true);
  });

  it('a page where no Arabic was drawn keeps its own picture, never a cleaned one', async () => {
    device.render = async () => ({ failed: [{ id: 'a', status: 'noFit' }, { id: 'b', status: 'noFit' }] });
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.text)).toBeTruthy();
    expect(seen.final).toBe(null);
    expect([...kv.values()].some((e) => e.value?.image)).toBe(false);
    expect(shown(seen.bubbles.at(-1))).toBe(2); // وعربيها يبقى معروضًا في طبقته
  });

  // عينا أرنب حُسبتا كلامًا وجاء لهما عربي: الجهاز يرفض مسحهما، والصفحة تامة بما فيها من كلام
  it('a face the phone refuses to erase is not a missing bubble: the page is finished, and the face has no Arabic', async () => {
    device.render = async () => ({ translated: 1, failed: [{ id: 'b', status: 'skipped:not_text' }] });
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => Boolean(seen.final?.image))).toBe(true);
    expect(calls.render).toHaveLength(1);
    expect(seen.final.regions.find((r) => r.id === 'a').arabic).toBeTruthy();
    expect(seen.final.regions.find((r) => r.id === 'b').arabic ?? null).toBe(null);
  });

  it('a phone with no room left: the reader still shows the page, and a page prepared ahead is not counted as saved', async () => {
    full = true;
    try {
      const line = newLine();
      line.focus('c1', 0);
      const read = page(line, 0);
      const ahead = page(line, 5, { via: 'job', chapter: 'c9' });
      expect(await until(() => ahead.fail)).toBe('storage_failed');
      expect(await until(() => read.final)).toBeTruthy();
    } finally { full = false; }
  });

  it('a drawing that fails is in the log with its reason, and the page stays readable from its bubbles', async () => {
    const log = [];
    device.render = () => Promise.reject(new Error('webp write failed'));
    const line = newLine({ record: (e) => log.push(e) });
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.text)).toBeTruthy();
    expect(seen.text.ready).toBe(true);
    expect(log.filter((e) => e.from === 'draw')).toEqual(Array(3).fill(expect.objectContaining({ step: 'render', error: 'webp write failed', pageIndex: 0 })));
  });

  it('text neither reading understands stays as drawn: the page is finished, not failed, and nobody is asked to try again', async () => {
    device.regions = () => [region('a', { status: 'skipped:unreadable', source: '' })];
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.final)).toMatchObject({ image: null, incomplete: false, unread: 1 });
    expect([calls.analyze.length, calls.ask.length, seen.fail]).toEqual([1, 0, null]);
  });

  it('missing models are reported as such', async () => {
    device.quick = () => Promise.reject(new Error('models_missing'));
    const seen = page(newLine(), 0);
    expect(await until(() => seen.fail)).toBe('models_missing');
  });
});

it('smart after fast: the complete fast page stays until the smart one is complete', async () => {
  device.render = () => new Promise(() => {});
  luna = async (p) => ({ status: 200, body: { engine: p.speed === 'fast' ? 'luna:t4:fast' : 'luna:t4', regions: p.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: 'سريع' })) } });
  const fast = page(newLine(), 0, { meta: { speed: 'fast' } });
  expect(await until(() => fast.bubbles.at(-1)?.answered)).toBe(true);
  await tick(20);
  let send;
  let finish;
  luna = (p, { onRegion }) => new Promise((resolve) => { send = onRegion; finish = () => resolve({ status: 200, body: { engine: 'luna:t4', regions: p.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: 'ذكي' })) } }); });
  const smart = page(newLine(), 0);
  await until(() => Boolean(send));
  send({ id: 'a', arabic: 'ذكي', kind: 'speech' });
  expect(shown(smart.bubbles.at(-1))).toBe(2);
  expect(smart.bubbles.at(-1).arabic.a.arabic).toBe('سريع');
  finish();
  expect(await until(() => smart.bubbles.at(-1).arabic.a.arabic === 'ذكي')).toBe(true);
});

describe('a bubble the site cut between two pictures', () => {
  const cut = (path) => (name(path) === 0 ? { top: false, bottom: true } : name(path) === 1 ? { top: true, bottom: false } : null);
  const parts = (path) => [[region('a'), region('half-1', { edge: 'bottom', source: 'THIS OPERATION WAS' })], [region('half-2', { edge: 'top', source: 'NEVER ABOUT JUSTICE.' }), region('b')], [region('c')]][name(path)];
  const whole = (lines) => region('whole', { shared: true, source: 'THIS OPERATION WAS NEVER ABOUT JUSTICE.', lines });
  const joined = () => ({ changed: true, shared: ['whole'], above: { regions: [region('a'), whole([[10, 180, 90, 200]])] }, below: { regions: [whole([[10, 0, 90, 20]]), region('b')] } });
  const asked = () => calls.ask.map((p) => [p.pageIndex, p.regions.map((r) => r.id)]);
  // ما دُفع: كل منطقة مرة ومن صفحتها. وفي كم طلب ليس مهمًا: الجاهزة لا تنتظر المقطوعة، فقد تسبقها بطلبها
  const paid = () => asked().flatMap(([i, ids]) => ids.map((id) => `${i}:${id}`)).sort();
  beforeEach(() => { device.edges = cut; device.regions = parts; device.seam = joined; });

  it('is asked for once, as one sentence, and both pictures show and draw its Arabic', async () => {
    const line = newLine();
    line.focus('c1', 0);
    const [up, down] = [0, 1].map((i) => page(line, i));
    expect(await until(() => up.final && down.final)).toBeTruthy();
    expect(calls.seams).toEqual([[0, 1, false]]);
    expect(paid()).toEqual(['0:a', '1:b', '1:whole']);
    for (const seen of [up, down]) {
      expect(seen.final.regions.find((r) => r.id === 'whole').arabic).toBe('عربي whole');
      expect(seen.bubbles.at(-1)).toMatchObject({ ready: true });
      expect(seen.bubbles.some((s) => s.arabic['half-1'] || s.arabic['half-2'])).toBe(false); // نصف جملة لا يُعرض أبدًا
    }
  });

  it('is still asked for once when the lower page is read first, a moment before the upper one', async () => {
    device.quick = (path) => tick(name(path) === 0 ? 60 : 5);
    const line = newLine();
    line.focus('c1', 0);
    const [up, down] = [0, 1].map((i) => page(line, i));
    expect(await until(() => up.final && down.final)).toBeTruthy();
    expect(paid()).toEqual(['0:a', '1:b', '1:whole']);
  });

  it('the rest of the page does not wait for its neighbour; a neighbour that never comes ends the wait', async () => {
    const line = newLine({ seamWait: 120 });
    line.focus('c1', 0);
    const up = page(line, 0);
    page(line, 1, { load: () => new Promise(() => {}) });
    expect(await until(() => shown(up.bubbles.at(-1)) === 1)).toBe(true);
    expect(asked()).toEqual([[0, ['a']]]);
    expect(await until(() => up.final)).toBeTruthy();
    expect(asked()).toEqual([[0, ['a']], [0, ['half-1']]]);
    expect(calls.seams).toHaveLength(0);
  });

  // بلاغ المالك (31 ديسمبر 2026): تجمّد التطبيق كله وهو يقرأ والترجمة تعمل: لا أدوات ولا رجوع. انتهت مهلة انتظار الجارة والسبب باقٍ، فأُعيدت
  // الجدولة في اللحظة نفسها بلا نهاية، والخيط لا يصل إلى لمسة ولا إلى الرد الذي ينتظره. العدّاد يقطع الدوران ليُرى فشلًا لا تعليقًا
  const watched = () => { const w = { calls: 0, spun: false }; w.now = () => { if ((w.calls += 1) > 30_000) { w.spun = true; throw new Error('spinning'); } return Date.now(); }; return w; };
  it('Luna answers the lower page later than the wait: the app never spins, and the sentence arrives on both', async () => {
    const answer = luna, w = watched();
    luna = async (p) => { if (p.pageIndex === 1) await tick(260); return answer(p); };
    const line = newLine({ seamWait: 30, now: w.now });
    line.focus('c1', 0);
    const [up, down] = [0, 1].map((i) => page(line, i));
    let alive = 0;
    const beat = setInterval(() => { alive += 1; }, 10);
    expect(await until(() => up.final && down.final)).toBeTruthy();
    clearInterval(beat);
    expect(w.spun).toBe(false);
    expect(alive).toBeGreaterThan(15); // الخيط ظل يخدم غيره طوال الانتظار
    expect(paid()).toEqual(['0:a', '1:b', '1:whole']);
  });
  it('the phone reads the seam slower than the wait: the same, and it is still read once', async () => {
    const w = watched();
    device.seam = async () => { await tick(260); return joined(); };
    const line = newLine({ seamWait: 30, now: w.now });
    line.focus('c1', 0);
    const [up, down] = [0, 1].map((i) => page(line, i));
    expect(await until(() => up.final && down.final)).toBeTruthy();
    expect([w.spun, calls.seams.length]).toEqual([false, 1]);
    expect(paid()).toEqual(['0:a', '1:b', '1:whole']);
  });

  it('whatever makes the line spin, the screen stays alive: a break after a burst of turns, and it is logged', async () => {
    const log = [], line = newLine({ record: (e) => log.push(e), capacity: { heat: () => { line_?.focus('c9', 0); return 0; } } }), line_ = line;
    page(line, 0);
    let alive = 0;
    const beat = setInterval(() => { alive += 1; }, 5);
    await tick(150);
    clearInterval(beat);
    line.drop(() => true);
    expect(alive).toBeGreaterThan(10);
    expect(log.filter((e) => e.step === 'spin').length).toBeGreaterThan(0);
  });

  it('opening the chapter on the lower page shows its other bubbles at once, then the cut one when the page above is read', async () => {
    let open;
    const gate = new Promise((r) => { open = r; });
    device.quick = (path) => (name(path) === 0 ? gate : undefined);
    const line = newLine();
    line.focus('c1', 1);
    // صورة العليا تصل بعد السفلى: لو سبقتها أخذت دور القراءة الوحيد، وهي هنا موقوفة عمدًا
    const up = page(line, 0, { load: async () => { await until(() => calls.quick.length > 0); return `${FILE}/c1/0.jpg`; } });
    const down = page(line, 1);
    expect(await until(() => shown(down.bubbles.at(-1)) === 1)).toBe(true);
    expect(asked()).toEqual([[1, ['b']]]);
    open();
    expect(await until(() => up.bubbles.at(-1)?.ready && down.final)).toBeTruthy();
    expect(asked().filter(([, ids]) => ids.includes('whole'))).toHaveLength(1);
  });

  it('pictures that only happen to touch are translated as they are', async () => {
    device.seam = () => ({ changed: false });
    const line = newLine();
    line.focus('c1', 0);
    const [up, down] = [0, 1].map((i) => page(line, i));
    expect(await until(() => up.final && down.final)).toBeTruthy();
    expect(asked().flatMap(([, ids]) => ids).sort()).toEqual(['a', 'b', 'half-1', 'half-2']);
  });

  it('leaving while the cut bubble waits keeps what was paid for: coming back asks for the rest only', async () => {
    const first = newLine();
    first.focus('c1', 0);
    const before = page(first, 0);
    page(first, 1, { load: () => new Promise(() => {}) });
    expect(await until(() => before.bubbles.at(-1)?.answered)).toBe(true);
    await tick(20);
    first.drop(() => true);
    calls.ask.length = 0;
    const back = newLine();
    back.focus('c1', 0);
    const [up, down] = [0, 1].map((i) => page(back, i));
    expect(await until(() => up.bubbles.at(-1)?.ready && down.final)).toBeTruthy();
    expect(asked().flatMap(([, ids]) => ids).sort()).toEqual(['b', 'whole']);
  });

  it('separate pages are told apart from a strip', async () => {
    const line = newLine();
    line.focus('c1', 0);
    const [up] = [0, 1].map((i) => page(line, i, { apart: () => true }));
    expect(await until(() => up.final)).toBeTruthy();
    expect(calls.seams).toEqual([[0, 1, true]]);
  });
});

describe('text the phone cannot read is read by Luna from its picture', () => {
  const sheet = { mediaType: 'image/jpeg', data: 'SHEET', width: 300, height: 200 };
  beforeEach(() => {
    device.eyes = sheet;
    device.regions = () => [region('a'), region('kr', { needsEyes: true, crop: 1, source: '' })];
    luna = async (p) => ({ status: 200, body: { engine: 'luna:t4', regions: p.regions.map((r) => ({ id: r.id, source: r.crop ? '입학을 축하한다' : r.source, kind: 'speech', arabic: `عربي ${r.id}` })) } });
  });

  it('goes with the readable lines in one request, after them, and the page is not called finished without it', async () => {
    let read;
    const answer = luna;
    luna = async (p, { onRegion }) => { onRegion({ id: 'a', arabic: 'عربي a', kind: 'speech' }); await new Promise((r) => { read = r; }); return answer(p); };
    device.regions = () => [region('kr', { needsEyes: true, crop: 1, source: '', print: 'f0' }), region('a')];
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => shown(seen.bubbles.at(-1)) === 1 && read)).toBeTruthy();
    expect(calls.ask).toHaveLength(1);
    expect(calls.ask[0]).toMatchObject({ sheet, regions: [{ id: 'a', source: 'TEXT a' }, { id: 'kr', source: '', crop: 1, print: 'f0' }] });
    expect(seen.bubbles.at(-1).ready).toBe(false); // لا تُقال مكتملة وفيها نص لم يُقرأ
    read();
    expect(await until(() => seen.final)).toBeTruthy();
    expect(seen.final.regions.find((r) => r.id === 'kr')).toMatchObject({ source: '입학을 축하한다', arabic: 'عربي kr' });
  });

  it('a whole page in another language needs one request, and coming back needs none', async () => {
    device.regions = () => [region('k1', { needsEyes: true, crop: 1, source: '' }), region('k2', { needsEyes: true, crop: 2, source: '' })];
    device.render = () => new Promise(() => {});
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.bubbles.at(-1)?.ready)).toBe(true);
    expect(calls.ask).toHaveLength(1);
    expect(calls.ask[0]).toMatchObject({ sheet, regions: [{ id: 'k1', crop: 1 }, { id: 'k2', crop: 2 }] });
    await tick(20);
    line.drop(() => true);
    const again = page(newLine(), 0);
    expect(await until(() => shown(again.bubbles.at(-1)) === 2)).toBe(true);
    expect(calls.ask).toHaveLength(1);
  });

  it('the site’s mark at the foot of every page is asked about once; a word of the same shape elsewhere is still asked', async () => {
    const print = 'f0'.repeat(18);
    const mark = (over) => region('mark', { needsEyes: true, crop: 1, source: '', print, box: [40, 190, 60, 196], ...over });
    device.regions = (path) => [region('a'), mark(name(path) === 1 ? { print: `f1${print.slice(2)}` } : name(path) === 2 ? { box: [40, 60, 60, 66] } : {})];
    luna = async (p) => ({ status: 200, body: { engine: 'luna:t4', regions: p.regions.map((r) => (r.crop && r.box[1] > 100 ? { id: r.id, source: '', kind: 'sign', arabic: null } : { id: r.id, source: 'x', kind: 'speech', arabic: 'عربي' })) } });
    const line = newLine();
    line.focus('c1', 0);
    const first = page(line, 0);
    expect(await until(() => first.final)).toBeTruthy();
    const rest = [1, 2].map((i) => page(line, i));
    expect(await until(() => rest.every((s) => s.final))).toBe(true);
    expect(calls.ask.map((p) => [p.pageIndex, p.regions.map((r) => r.id)]).sort()).toEqual([[0, ['a', 'mark']], [1, ['a']], [2, ['a', 'mark']]]);
    expect(calls.ask.find((p) => p.pageIndex === 1).sheet).toBeUndefined();
  });
});

describe('nobody has to notice what was left foreign', () => {
  // خمسة أسباب للسقوط، ومعها ما يُترك بقصد: مؤثر وشعار ونقاط
  const five = () => [region('none'), region('blank'), region('latin'), region('late', { needsEyes: true, source: '' }), region('rule', { status: 'skipped:no_text', source: '!', confidence: 0.84 }),
    region('good'), region('boom'), region('logo'), region('dots', { status: 'skipped:no_text', source: '...', confidence: 0.99 })];
  const first = { none: null, blank: { kind: 'speech', arabic: null }, latin: { kind: 'speech', arabic: 'YUTA' }, boom: { kind: 'sfx', arabic: null, left: 'effect' }, logo: { kind: 'sign', arabic: null, left: 'logo' } };
  const reviews = () => calls.ask.filter((p) => p.regions.some((r) => r.reread === 'review'));
  beforeEach(() => {
    device.regions = five;
    device.under = (_path, ids) => five().filter((r) => ids?.includes(r.id));
    luna = async (p) => ({ status: 200, body: { engine: 'luna:t4', regions: p.regions.flatMap((r) => (r.reread ? [{ id: r.id, source: `READ ${r.id}`, kind: 'speech', arabic: 'كلام' }] : first[r.id] === null ? [] : [{ id: r.id, source: r.source, kind: 'speech', arabic: 'كلام', ...first[r.id] }])) } });
  });

  it('five different ways to be dropped: one request for the page you stop on, and no speech is left foreign; what was left on purpose is not asked again', async () => {
    const line = newLine();
    line.focus('c1', 0);
    let before = null;
    const under = device.under;
    device.under = (...args) => { before ??= { analyze: calls.analyze.length }; return under(...args); };
    const all = Array.from({ length: 12 }, (_, i) => page(line, i));
    expect(await until(() => [0, 1, 2].every((i) => all[i].final?.regions.filter((r) => r.arabic === 'كلام').length === 6), 6000)).toBe(true);
    const { regions, image } = all[0].final;
    expect(image).toBeTruthy();
    expect(regions.filter((r) => r.arabic === 'كلام').map((r) => r.id).sort()).toEqual(['blank', 'good', 'late', 'latin', 'none', 'rule']);
    expect(regions.filter((r) => !r.arabic).map((r) => r.id).sort()).toEqual(['boom', 'dots', 'logo']);
    // مرة لكل صفحة وصلتها، ولا شيء لما لم تصله، ولا كشف ثانٍ ولا قراءة ثانية
    // ترتيب الصفحات من سرعة وصولها، لا من العقد: كل صفحة مرة، وكل ما سقط فيها مرة، وما تُرك بقصد لا يُسأل عنه
    expect(reviews().map((p) => [p.pageIndex, p.regions.map((r) => r.id).sort()]).sort(([a], [b]) => a - b)).toEqual([0, 1, 2].map((i) => [i, ['blank', 'late', 'latin', 'none', 'rule']]));
    expect(reviews().every((p) => p.sheet.data === `SHEET ${p.pageIndex}`)).toBe(true);
    expect(reviews()[0].beside.map((r) => r.id)).toContain('good');
    expect(calls.quick).toHaveLength(12);
    // المراجعة بعد كل عمل الصفحات: لا سؤال أول ولا تحليل بعد أول مقصوصة
    expect(calls.analyze.length).toBe(before.analyze);
    expect(notes.filter((n) => n.pageIndex === 0).map((n) => [n.id, n.why, n.outcome]).sort()).toEqual([['blank', 'blank', 'review'], ['late', 'no_crop', 'review'], ['latin', 'foreign', 'review'], ['none', 'unanswered', 'review'], ['rule', 'rule', 'review']]);
  });

  it('the page is drawn first and the review is added to it: turned off, there is no call, no work and no timer', async () => {
    device.regions = () => five().filter((r) => r.id !== 'none');
    const run = async (reviewing) => {
      kv.clear();
      for (const k of ['ask', 'eyes', 'render', 'quick']) calls[k].length = 0;
      const seen = [];
      const line = newLine({ reviewing: () => reviewing });
      line.focus('c1', 0);
      page(line, 0, { on: { bubbles: (s) => seen.push(s.touched ? 'added' : 'bubbles'), final: (r) => seen.push(`final ${r.regions.filter((x) => x.arabic === 'كلام').length}`), text: () => seen.push('text'), fail: () => seen.push('fail') } });
      expect(await until(() => seen.some((x) => x.startsWith('final')))).toBe(true);
      await tick(120);
      return { seen, reviews: reviews().length, eyes: calls.eyes.length, renders: calls.render.length, works: line.size().works };
    };
    const off = await run(false);
    const on = await run(true);
    expect(off).toMatchObject({ reviews: 0, eyes: 0, renders: 1, works: 0 });
    expect(on.seen.slice(0, off.seen.length)).toEqual(off.seen);
    expect(on.seen.slice(off.seen.length)).toEqual(['added', 'final 5']);
    expect(on).toMatchObject({ reviews: 1, eyes: 1, renders: 2, works: 0 });
  });

  it('work for the reader that begins before the review is sent goes first', async () => {
    const line = newLine();
    line.focus('c1', 0);
    const under = device.under;
    let next = null;
    device.under = (...args) => { if (!next) { next = page(line, 1); } return under(...args); };
    const first = page(line, 0);
    expect(await until(() => reviews().length === 2, 4000)).toBe(true);
    expect(first.fail).toBe(null);
    const order = calls.ask.map((p) => `${p.pageIndex}${p.regions[0].reread ? ' review' : ''}`).filter((x, i, all) => all.indexOf(x) === i);
    expect(order.indexOf('1')).toBeLessThan(order.indexOf('0 review'));
    expect(next.final).toBeTruthy();
  });

  it('what Luna leaves on purpose when she sees it is neither a fault nor asked again; what she cannot read is kept in the log, and the page is still finished', async () => {
    const answer = luna;
    luna = async (p) => (p.regions[0].reread ? { status: 200, body: { regions: p.regions.map((r) => ({ id: r.id, source: '', kind: r.id === 'none' ? 'sign' : 'speech', arabic: null })) } } : answer(p));
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.final?.image && notes.length)).toBeTruthy();
    expect(notes.map((n) => [n.id, n.outcome]).sort()).toEqual([['blank', 'left'], ['late', 'left'], ['latin', 'left'], ['rule', 'left']]);
    const again = page(newLine(), 0);
    expect(await until(() => again.final)).toBeTruthy();
    await tick(40);
    expect(reviews()).toHaveLength(1);
  });

  it('flicking past a page does not send it for review, and a review that fails never holds the page', async () => {
    const answer = luna;
    luna = async (p) => (p.regions[0].reread ? { status: 503, body: { error: 'busy' } } : answer(p));
    const line = newLine({ reviewDwell: 150 });
    line.focus('c1', 0);
    const all = Array.from({ length: 6 }, (_, i) => page(line, i));
    expect(await until(() => all.every((s) => s.bubbles.at(-1)?.answered))).toBe(true);
    for (let i = 1; i < 6; i++) { line.focus('c1', i); await tick(20); }
    expect(reviews()).toHaveLength(0);
    expect(await until(() => reviews().length > 0)).toBe(true);
    expect(all[5].fail).toBe(null);
    expect(shown(all[5].bubbles.at(-1))).toBe(2);
  });

  it('a page finished before reviews existed is reviewed when you stop on it, once', async () => {
    const { under } = device;
    device.under = null;
    const old = page(newLine(), 0);
    expect(await until(() => old.bubbles.at(-1)?.answered)).toBe(true);
    await tick(20);
    const hash = [...kv.keys()].find((k) => k.startsWith('tl-quick-v1:')).slice('tl-quick-v1:'.length);
    const record = kv.get(`tl-quick-v1:${hash}`).value;
    kv.set(`tl4:${hash}`, { value: { image: '/old.webp', translated: 1, engine: 'luna:t4', incomplete: false, at: Date.now(), pipelineVersion: 4, regions: record.regions.map((r) => (r.id === 'good' ? { ...r, arabic: 'كلام' } : r)) }, at: 1 });
    device.under = under;
    calls.quick.length = 0;
    const line = newLine();
    line.focus('c1', 0);
    const seen = [];
    page(line, 0, { on: { final: (r) => seen.push(r), bubbles: () => {}, text: () => {}, fail: () => {} } });
    expect(await until(() => seen.length === 2)).toBe(true);
    expect(seen[0].image).toBe('/old.webp');
    expect(seen[1].regions.filter((r) => r.arabic)).toHaveLength(6);
    expect([reviews().length, calls.quick.length]).toEqual([1, 0]);
  });
});

describe('a long press on something left foreign', () => {
  const spec = (i, seen) => ({ key: `c1#${i}`, chapterKey: 'c1', index: i, sync: {}, meta: { seriesRef: 'ext:w', sourceId: 's', chapterKey: 'c1', pageIndex: i, pageCount: 100, sourceLang: 'en' }, load: async () => `${FILE}/c1/${i}.jpg`,
    on: { bubbles: (s) => seen.bubbles.push(s), final: (r) => { seen.final = r; }, text: () => {}, fail: (c) => { seen.fail = c; } } });
  const touches = () => calls.ask.filter((p) => p.regions[0].reread === 'touch');
  beforeEach(() => {
    device.regions = () => [region('a'), region('boom')];
    device.under = (_path, ids, at) => (ids ? [] : at[0] < 50 ? [region('boom', { source: '' })] : at[0] < 90 ? [region('tap-60-60', { source: '', box: [55, 55, 80, 70] })] : []);
    luna = async (p) => ({ status: 200, body: { engine: 'luna:t4', regions: p.regions.map((r) => (r.reread ? { id: r.id, source: 'SEEN', kind: r.id === 'boom' ? 'sfx' : 'narration', arabic: 'دويّ' } : { id: r.id, source: r.source, kind: r.id === 'boom' ? 'sfx' : 'speech', arabic: r.id === 'boom' ? null : 'عربي' })) } });
  });

  it('translates it at once, whatever it is, even on a finished page and even what the phone never saw', async () => {
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.final)).toBeTruthy();
    const pressed = { bubbles: [], final: null };
    // ما يُحدَّد تحت الإصبع هو ما يُترجم، ولا يُسأل الجهاز عنه مرتين
    const found = await line.find(spec(0, pressed), [0.2, 0.2], { width: 100, height: 200 });
    expect([found.region.id, calls.eyes.length, touches().length]).toEqual(['boom', 1, 0]);
    expect(await line.touch(spec(0, pressed), [0.2, 0.2], found.eyes)).toMatchObject({ found: true, arabic: 'دويّ' });
    expect(calls.eyes).toHaveLength(1);
    expect(await until(() => pressed.final)).toBeTruthy();
    expect(pressed.bubbles.at(-1)).toMatchObject({ touched: ['boom'], arabic: { boom: { arabic: 'دويّ', kind: 'speech' } } });
    expect(await line.touch(spec(0, pressed), [0.6, 0.6])).toMatchObject({ found: true });
    expect(await until(() => pressed.final.regions.some((r) => r.id === 'tap-60-60' && r.arabic))).toBe(true);
    expect(pressed.final.regions.filter((r) => r.arabic).map((r) => r.id).sort()).toEqual(['a', 'boom', 'tap-60-60']);
    expect([calls.quick.length, touches().length]).toEqual([1, 2]);
    expect(notes.map((n) => [n.id, n.why, n.outcome])).toEqual([['boom', 'chosen', 'touch'], ['tap-60-60', 'undetected', 'touch']]);
  });

  it('on empty art says so, changes nothing, and pays nothing; on a bubble already in Arabic too', async () => {
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.final)).toBeTruthy();
    const pressed = { bubbles: [], final: null };
    expect(await line.find(spec(0, pressed), [0.95, 0.95], { width: 100, height: 200 })).toBe(null);
    expect(await line.touch(spec(0, pressed), [0.95, 0.95])).toMatchObject({ found: false });
    device.under = () => [region('a')];
    expect(await line.find(spec(0, pressed), [0.2, 0.2], { width: 100, height: 200 })).toBe(null);
    expect(await line.touch(spec(0, pressed), [0.2, 0.2])).toMatchObject({ found: true, known: true, arabic: 'عربي' });
    await tick(30);
    expect([touches().length, pressed.final, pressed.bubbles.length, calls.render.length]).toEqual([0, null, 0, 1]);
    expect(line.size().works).toBe(0);
  });

  it('with no connection it says why, and the page is untouched', async () => {
    const line = newLine();
    line.focus('c1', 0);
    const seen = page(line, 0);
    expect(await until(() => seen.final)).toBeTruthy();
    luna = async () => ({ status: 0, body: { error: 'offline' } });
    const pressed = { bubbles: [], final: null, fail: null };
    expect(await line.touch(spec(0, pressed), [0.2, 0.2])).toMatchObject({ found: false, code: 'offline' });
    expect([pressed.final, pressed.fail]).toEqual([null, null]);
  });
});
