import { describe, expect, it, vi } from 'vitest';
import { catalogChoices, catalogKey, loadAddonRows, MAX_ADDON_ROWS, readAddonRows, writeAddonRows } from './addon-rows.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
const addon = (key, catalogs, more = {}) => ({ key, name: key, protocol: 'stremio', enabled: true, catalogs, ...more });
const cat = (id, type = 'movie', extra = []) => ({ id, type, name: `قائمة ${id}`, extra });
const work = (n, more = {}) => ({ id: `tt000000${n}`, name: `Work ${n}`, type: 'movie', ...more });
const runtime = (addons, catalog) => ({ ready: Promise.resolve(), registry: { list: () => addons }, adapter: (key) => ({ catalog: (args) => catalog(key, args) }) });

describe('كتالوجات الإضافات في رئيسية السينما', () => {
  it('بلا اختيار: لا صف ولا طلب واحد لأي إضافة', async () => {
    const catalog = vi.fn(async () => [work(1)]);
    expect(await loadAddonRows({ runtime: runtime([addon('a', [cat('top')])], catalog), account: 'u1', storage: memory() })).toEqual([]);
    expect(catalog).not.toHaveBeenCalled();
  });

  it('يعرض ما يمكن فتحه فقط: لا موقوفة ولا إباحية ولا غير مُعدّة ولا كتالوج يلزمه بحث', () => {
    const list = catalogChoices([
      addon('ok', [cat('top'), cat('find', 'movie', [{ name: 'search', isRequired: true }]), cat('tv', 'tv'), cat('g', 'series', [{ name: 'genre', isRequired: true, options: ['الكل', 'دراما'] }])]),
      addon('off', [cat('top')], { enabled: false }),
      addon('adult', [cat('top')], { behaviorHints: { adult: true } }),
      addon('setup', [cat('top')], { configuration: { required: true, configured: false } }),
    ]);
    expect(list.map((c) => [c.addonKey, c.id])).toEqual([['ok', 'top'], ['ok', 'g']]);
    expect(list[1].extra).toEqual({ genre: 'الكل' });
  });

  it('الاختيار لكل حساب وحده، وبسقف، والتخزين الممتلئ يُبلَّغ', () => {
    const storage = memory();
    expect(writeAddonRows('u1', Array.from({ length: 30 }, (_, i) => `k${i}`), storage)).toBe(true);
    expect(readAddonRows('u1', storage)).toHaveLength(MAX_ADDON_ROWS);
    expect(readAddonRows('u2', storage)).toEqual([]);
    expect(writeAddonRows('u1', ['x'], { setItem() { throw new Error('quota'); } })).toBe(false);
  });

  it('إضافة معلّقة وأخرى معطلة لا تُسقطان الصف السليم ولا تغيّران ترتيب الاختيار', async () => {
    const storage = memory();
    const addons = [addon('slow', [cat('a')]), addon('bad', [cat('b')]), addon('good', [cat('c')])];
    writeAddonRows('u1', [catalogKey('slow', 'movie', 'a'), catalogKey('bad', 'movie', 'b'), catalogKey('good', 'movie', 'c'), catalogKey('removed', 'movie', 'z')], storage);
    let slowSignal;
    const arrived = [];
    const rows = await loadAddonRows({
      runtime: runtime(addons, (key, { signal }) => {
        if (key === 'slow') { slowSignal = signal; return new Promise(() => {}); }
        if (key === 'bad') throw new Error('HTTP 500');
        return Promise.resolve([work(1), work(1), work(2)]);
      }),
      account: 'u1', storage, timeoutMs: 20, onRow: (r) => arrived.push(r.addonKey),
    });
    expect(rows.map((r) => [r.addonKey, r.state])).toEqual([['slow', 'failed'], ['bad', 'failed'], ['good', 'ready']]);
    expect(rows[2].items.map((m) => m.id)).toEqual(['tt0000001', 'tt0000002']);
    expect(arrived.indexOf('good')).toBeLessThan(arrived.indexOf('slow'));
    expect(slowSignal.aborted).toBe(true);
  });

  it('أعمال بلا رقم IMDb تُعلن غير مدعومة، والإباحي لا يظهر', async () => {
    const storage = memory();
    writeAddonRows('u1', [catalogKey('k', 'movie', 'a'), catalogKey('m', 'movie', 'b')], storage);
    const rows = await loadAddonRows({
      runtime: runtime([addon('k', [cat('a')]), addon('m', [cat('b')])], async (key) => (key === 'k' ? [{ id: 'kitsu:1', name: 'X', type: 'movie' }] : [work(1, { genres: ['Erotica'] }), work(2)])),
      account: 'u1', storage,
    });
    expect(rows.map((r) => r.state)).toEqual(['unsupported', 'ready']);
    expect(rows[1].items.map((m) => m.id)).toEqual(['tt0000002']);
  });

  it('خروج المستخدم أثناء الجلب: لا صف يُرسم بعد الإلغاء', async () => {
    const storage = memory();
    writeAddonRows('u1', [catalogKey('a', 'movie', 'a')], storage);
    const c = new AbortController();
    const onRow = vi.fn();
    const pending = loadAddonRows({ runtime: runtime([addon('a', [cat('a')])], async () => { c.abort(); return [work(1)]; }), account: 'u1', storage, signal: c.signal, onRow });
    expect(await pending).toEqual([]);
    expect(onRow).not.toHaveBeenCalled();
  });
});
