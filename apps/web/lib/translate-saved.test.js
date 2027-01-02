import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ما حُفظ على الجوال قبل خط الصفحة (tl3، tl4 كاملًا وناقصًا، وصور نظّفها أندرويد): يُعرض أو يُكمَل من عربيه، ولا يُدفع ثانية.
// المعرّفات تغيّرت مع القراءة السريعة، فالمحفوظ القديم يُعرف بنصه لا بمعرّفه.
const kv = new Map();
vi.mock('./chapter-store.js', () => ({
  readKv: async (key) => (kv.has(key) ? structuredClone(kv.get(key)) : null),
  writeKv: async (key, value) => { kv.set(key, structuredClone({ value, at: Date.now() })); return key; },
}));
const { createPageLine } = await import('./translate-line.js');
const { CLEANER, PAGE_CACHE_TTL_MS, forgetPage, keptArabic, pageCacheKey, pageHashOf } = await import('./translate.js');

const SRC = 'http://localhost/_capacitor_file_/c/1.jpg';
const meta = { seriesRef: 'ext:w', sourceId: 's', chapterKey: 'c', pageIndex: 0, sourceLang: 'en' };
const TEXT = { a: "I'll never forgive you.", b: 'Then come at me!' };
const region = (id, source) => ({ id, source, kind: 'speech', status: 'pending', box: [0, 0, 90, 40], area: [0, 0, 90, 40], shape: 'rect', flat: true, fill: '#ffffff', ink: '#000000', glyphHeight: 12 });
const old = (over = {}) => ({ image: '/files/old.webp', translated: 2, engine: 'gpt-6-luna:t4', at: Date.now(), pipelineVersion: 4, cleaner: CLEANER, incomplete: false, tries: 0,
  regions: [{ id: 'old-1', status: 'pending', kind: 'speech', source: "I'LL NEVER FORGIVE YOU", arabic: 'لن أسامحك أبدًا.', box: [1, 1, 80, 30] }, { id: 'old-2', status: 'pending', kind: 'speech', source: 'THEN COME AT ME!', arabic: 'إذن واجهني!', box: [1, 50, 80, 80] }], ...over });
let calls;
let lines = [];
beforeEach(() => {
  kv.clear();
  calls = { ask: [], render: [], quick: 0 };
  device = { quickFails: false, counts: () => ({}) };
  vi.stubGlobal('fetch', async (src) => new Response(new TextEncoder().encode(String(src))));
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  vi.stubGlobal('Capacitor', { convertFileSrc: (p) => `http://localhost/_capacitor_file_${p}`, Plugins: { Translation: { renderPage: async (a) => { calls.render.push(a); return { path: '/new.webp', translated: a.regions.length, perf: { stages: {}, counts: device.counts() } }; } } } });
});
afterEach(async () => { for (const l of lines) l.drop(() => true); lines = []; await new Promise((r) => setTimeout(r, 15)); vi.unstubAllGlobals(); });
const until = async (check, ms = 2500) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 4)); return check(); };
let device;
const open = (over = {}) => {
  const line = createPageLine({ capacity: null, record: () => {},
    engine: { quickPage: async ({ pageHash }) => { calls.quick += 1; if (device.quickFails) throw new Error('boom'); return { pageHash, width: 100, height: 100, textless: false, regions: device.regions ?? [region('n1', TEXT.a), region('n2', TEXT.b)], perf: {} }; },
      analyzePage: async () => ({ width: 100, height: 100, regions: [region('n1', TEXT.a), region('n2', TEXT.b), region('n3', 'A new line here')], perf: {} }), renderPage: (a) => globalThis.Capacitor.Plugins.Translation.renderPage(a) },
    ask: async (_s, page) => { calls.ask.push(page.regions.map((r) => r.id)); return { status: 200, body: { engine: 'gpt-6-luna:s1:t4', regions: page.regions.map((r) => ({ id: r.id, kind: 'speech', arabic: `جديد ${r.id}` })) } }; } });
  lines.push(line);
  const seen = { finals: [], bubbles: [], fail: null };
  line.add({ key: 'k', chapterKey: 'c', index: 0, meta: { ...meta, ...over.meta }, sync: {}, load: async () => over.src ?? SRC, again: over.again, ...(over.via ? { via: over.via } : {}), on: { final: (r) => seen.finals.push(r), bubbles: (s) => seen.bubbles.push(s), text: () => {}, fail: (c) => { seen.fail = c; } } });
  return seen;
};
const settle = () => new Promise((r) => setTimeout(r, 60));

describe('a complete saved page is shown as it is, and never paid for again', () => {
  it.each([['the current name', 'tl4'], ['the name before the rename', 'tl3']])('saved under %s', async (_n, prefix) => {
    kv.set(`${prefix}:${await pageHashOf(SRC)}`, { value: old(), at: 1 });
    const seen = open();
    expect(await until(() => seen.finals.length > 0)).toBe(true);
    await settle();
    expect(seen.finals[0]).toMatchObject({ image: '/files/old.webp', translated: 2 });
    expect([calls.quick, calls.ask.length, calls.render.length]).toEqual([0, 0, 0]);
  });

  it('even when it was translated with older instructions or drawn by an older engine', async () => {
    kv.set(`tl4:${await pageHashOf(SRC)}`, { value: old({ engine: 'gpt-6-luna:t2', pipelineVersion: 1, at: 1 }), at: 1 });
    const seen = open();
    expect(await until(() => seen.finals.length > 0)).toBe(true);
    await settle();
    expect(calls.ask).toHaveLength(0);
  });

  it('the same logical page with re-encoded bytes keeps its Arabic, but not forever', async () => {
    const key = pageCacheKey(meta);
    kv.set(key, { value: old({ sourceHash: 'other-bytes' }), at: 1 });
    expect(await until(((s) => () => s.finals.length > 0)(open()))).toBe(true);
    kv.set(key, { value: old({ sourceHash: 'other-bytes', at: Date.now() - PAGE_CACHE_TTL_MS - 1 }), at: 1 });
    const later = open();
    expect(await until(() => calls.render.length > 0)).toBe(true);
    expect(later.finals.some((f) => f.image === '/files/old.webp')).toBe(false);
  });

  it('a page of another upload of the chapter is never shown this one’s translation', async () => {
    const key = pageCacheKey(meta);
    for (const other of [{ pageCount: 21, edition: '/a' }, { pageCount: 20, edition: '/b' }]) {
      kv.clear();
      kv.set(key, { value: old({ sourceHash: 'other', ...other }), at: 1 });
      const seen = open({ meta: { pageCount: 20, edition: '/a' } });
      expect(await until(() => seen.finals.length > 0)).toBe(true);
      expect(seen.finals.every((f) => f.image !== '/files/old.webp')).toBe(true);
    }
    expect(pageCacheKey(meta)).not.toBe(pageCacheKey({ ...meta, sourceId: 'other' }));
  });
});

describe('what was paid for is not paid again', () => {
  it('the phone cleaned the translated image away: it is drawn again from the saved Arabic', async () => {
    const hash = await pageHashOf(SRC);
    kv.set(`tl4:${hash}`, { value: old(), at: 1 });
    kv.set(pageCacheKey(meta), { value: old({ sourceHash: hash }), at: 1 });
    await forgetPage(hash, pageCacheKey(meta), hash);
    const seen = open({ again: true });
    expect(await until(() => seen.finals.some((f) => f.image?.includes('/new.webp')))).toBe(true);
    expect(calls.ask).toHaveLength(0);
    expect(calls.render[0].regions.map((r) => [r.id, r.arabic])).toEqual([['n1', 'لن أسامحك أبدًا.'], ['n2', 'إذن واجهني!']]);
  });

  it('a page left incomplete by the old engine: only the bubble it missed is asked for', async () => {
    kv.set(`tl4:${await pageHashOf(SRC)}`, { value: old({ incomplete: true, image: null, translated: 0, tries: 3, repairVersion: 4, regions: [old().regions[0], { ...old().regions[1], arabic: null }] }), at: 1 });
    const seen = open();
    expect(await until(() => seen.finals.length > 0)).toBe(true);
    expect(calls.ask).toEqual([['n2']]);
    expect(seen.finals[0].regions.map((r) => r.arabic)).toEqual(['لن أسامحك أبدًا.', 'جديد n2']);
    expect(seen.bubbles[0].arabic.n1.arabic).toBe('لن أسامحك أبدًا.'); // يُعرض قبل أن ترد Luna
  });

  it('nor when the page needs a second reading, now or after the app was closed: only what it newly sees is asked for', async () => {
    const save = async () => kv.set(`tl4:${await pageHashOf(SRC)}`, { value: old({ incomplete: true, image: null, translated: 0 }), at: 1 });
    await save();
    device.quickFails = true;
    const seen = open();
    expect(await until(() => seen.finals.length > 0)).toBe(true);
    expect(calls.ask).toEqual([['n3']]);

    kv.clear();
    calls.ask.length = 0;
    device.quickFails = false;
    await save();
    // أول رسم يترك إنجليزيًا، والتطبيق يُغلق قبل أن تُعاد
    device.counts = () => { lines.at(-1).drop(() => true); return { residualLatin: 1 }; };
    open();
    const before = calls.render.length;
    expect(await until(() => calls.render.length > before)).toBe(true);
    await settle();
    let first = true;
    device.counts = () => { const residualLatin = first ? 1 : 0; first = false; return { residualLatin }; };
    const again = open();
    expect(await until(() => again.finals.length > 0)).toBe(true);
    expect(calls.ask).toEqual([['n3']]);
  });

  it('the image known to be broken on the phone is never shown, and its Arabic is used', async () => {
    kv.set(`tl4:${await pageHashOf(SRC)}`, { value: old({ pipelineVersion: 2 }), at: 1 });
    const seen = open();
    expect(await until(() => seen.finals.length > 0)).toBe(true);
    expect(seen.finals.every((f) => f.image !== '/files/old.webp')).toBe(true);
    expect(calls.ask).toHaveLength(0);
  });

  it('a short cry is not another short cry, and one word can turn a sentence around', async () => {
    const saved = [{ ...old().regions[0], source: 'NO!' }, { ...old().regions[1], source: 'I WILL NOT KILL YOU TONIGHT, OLD FRIEND.' }];
    expect(keptArabic([region('n1', 'NO...'), region('n2', 'I WILL KILL YOU TONIGHT, OLD FRIEND.')], saved)).toEqual([]);
    expect(keptArabic([region('n1', 'NO!!'), region('n2', 'I WILL N0T KILL YOU TONIGHT OLD FRIEND')], saved).map((r) => [r.id, r.arabic])).toEqual([['n1', saved[0].arabic], ['n2', saved[1].arabic]]);
  });

  it('different words are not the same bubble', async () => {
    kv.set(`tl4:${await pageHashOf(SRC)}`, { value: old({ incomplete: true, image: null, regions: [{ ...old().regions[0], source: 'I WILL ALWAYS LOVE YOU' }] }), at: 1 });
    const seen = open();
    expect(await until(() => seen.finals.length > 0)).toBe(true);
    expect(calls.ask).toEqual([['n1', 'n2']]);
  });
});

// التبييض القديم كان يترك نصف كلمات ويطمس رسمًا. ما دُفع ثمنه يُبيَّض من جديد بعربيه نفسه مرة واحدة، والمعروض يبقى حتى تجهز
describe('a page saved with the older cleaning', () => {
  const page = async (over = {}) => { const value = old({ cleaner: undefined, ...over }); kv.set(`tl4:${await pageHashOf(SRC)}`, { value, at: 1 }); return value; };
  it('stays on screen, is cleaned again with its own Arabic, and nobody is asked', async () => {
    await page(); const seen = open();
    expect(await until(() => seen.finals.length === 2)).toBe(true);
    expect(seen.finals.map((f) => f.image)).toEqual(['/files/old.webp', expect.stringContaining('/new.webp')]);
    expect(seen.bubbles).toEqual([]); expect(calls.ask).toEqual([]);
    expect(calls.render[0].regions.map((r) => [r.id, r.arabic])).toEqual([['n1', 'لن أسامحك أبدًا.'], ['n2', 'إذن واجهني!']]);
    await settle(); const again = open(); expect(await until(() => again.finals.length > 0)).toBe(true); await settle();
    expect([calls.render.length, calls.ask.length, again.finals.length]).toEqual([1, 0, 1]);
  });
  // أسلوب محفوظ قيس قبل إصلاح اللون والميل: كان يُرسم به من جديد فيبقى الرمادي رماديًا
  it('a page read but not yet drawn is measured again when it is drawn, and a fresh one keeps its look', async () => {
    const hash = await pageHashOf(SRC); const record = (look) => ({ hash, ...(look ? { look } : {}), width: 100, height: 100, regions: [region('n1', TEXT.a), region('n2', TEXT.b)].map((r) => ({ ...r, style: { fill: '#242728' } })), reply: { engine: 'gpt-6-luna:t4', regions: ['n1', 'n2'].map((id) => ({ id, arabic: 'عربي.', kind: 'speech' })) } });
    const drawn = async (look) => { kv.clear(); calls.render.length = 0; kv.set(`tl-quick-v1:${hash}`, { value: record(look), at: 1 }); open(); expect(await until(() => calls.render.length === 1)).toBe(true); await settle(); return calls.render[0].regions.map((r) => r.style ?? null); };
    expect(await drawn(0)).toEqual([null, null]); expect(await drawn(CLEANER)).toEqual([{ fill: '#242728' }, { fill: '#242728' }]);
  });
  // الصوت يُحسب من أسلوب الأصل ومن القصة، مرة للطبقة ومرة للصورة النهائية: لو اختلفا قفز الخط حين تصل الصورة
  it('the final image is lettered in the very voice the layer showed, and remembers it', async () => {
    const { spokenAs } = await import('./lettering.js'); const panel = { role: 'speech', fill: '#ffffff', paper: '#1a98cc', flat: true, weight: 700, heft: 0.2, beat: 2, slant: 0, rotate: 0 };
    device.regions = [region('n1', TEXT.a), region('n2', TEXT.b)].map((r, i) => (i ? r : { ...r, style: panel })); const seen = open(); expect(await until(() => calls.render.length === 1)).toBe(true); await settle();
    const layer = seen.bubbles.at(-1), shown = layer.regions.find((r) => r.id === 'n1'), drawn = calls.render[0].regions.find((r) => r.id === 'n1');
    expect(shown.style).toMatchObject({ hand: 'flat', odd: false }); expect(spokenAs(shown, layer.arabic.n1)).toEqual({ mood: 'system', force: 0.85 }); expect(drawn).toMatchObject({ mood: 'system', force: 0.85, style: shown.style });
  });
  it('a page whose words no longer match is left exactly as it was, and not tried again', async () => {
    await page({ regions: [{ id: 'x', status: 'pending', kind: 'speech', source: 'Something else entirely', arabic: 'شيء آخر تمامًا.', box: [1, 1, 80, 30] }] }); const seen = open();
    expect(await until(() => calls.quick === 1)).toBe(true); await settle();
    expect([calls.render.length, calls.ask.length, seen.finals.length]).toEqual([0, 0, 1]);
    open(); await settle(); expect(calls.quick).toBe(1);
  });
  it('a page being prepared in the background is not cleaned for nobody', async () => {
    await page(); const seen = open({ via: 'job' }); expect(await until(() => seen.finals.length > 0)).toBe(true); await settle();
    expect([calls.quick, calls.render.length]).toEqual([0, 0]);
  });
});

it('smart after a fast page: the fast one stays on screen, and is redone once because you asked for better', async () => {
  kv.set(`tl4:${await pageHashOf(SRC)}`, { value: old({ engine: 'gpt-6-luna:t4:fast' }), at: 1 });
  const fast = open({ meta: { speed: 'fast' } });
  expect(await until(() => fast.finals.length > 0)).toBe(true);
  await settle();
  expect(calls.ask).toHaveLength(0);
  const smart = open();
  expect(await until(() => smart.finals.length === 2)).toBe(true);
  expect(smart.finals[0].image).toBe('/files/old.webp');
  expect(calls.ask).toEqual([['n1', 'n2']]);
});

it('a page whose file cannot be written for the engine fails alone, as an image that did not arrive', async () => {
  const seen = open({ src: 'https://site.example/1.jpg' });
  expect(await until(() => seen.fail)).toBe('image_fetch_failed');
  expect(calls.quick).toBe(0);
});
