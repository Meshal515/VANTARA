import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createFramePages } from './frame-pages.js';
import { createStore } from './idb-store.js';

const spaces = { page: { ttlMs: 1e9, maxBytes: 1e7 }, thumb: { ttlMs: 1e9, maxBytes: 1e6 } };
const FRAME = { id: 'f1', source_id: 's', chapter_json: '{"url":"/c/1"}', pages_json: '[{"index":4,"url":"old-4"},{"index":5,"url":"old-5"}]' };
/** مصدر يعطي رابطًا جديدًا كل مرة، ومحفوظ الإرسال لا يفتح. */
function phone(idb = new IDBFactory(), { list = true } = {}) {
  const calls = [];
  const frames = createFramePages({
    store: createStore({ name: 't', indexedDB: idb, spaces }),
    pages: async (source, chapter) => { calls.push(`list ${source} ${chapter.url}`); if (!list) throw new Error('down'); return Array.from({ length: 9 }, (_, i) => ({ index: i, url: `new-${i}` })); },
    image: async (_source, page) => { calls.push(`image ${page.url}`); if (page.url.startsWith('old')) throw new Error('expired'); return { src: `file:${page.url}` }; },
    draw: async (src, width, ratio) => ({ src: `kept:${src}@${width}${ratio ? ':top' : ''}`, width: 800, height: 1400 }),
  });
  return { idb, frames, calls };
}

describe('صفحات الفريم على الجهاز', () => {
  it('البطاقة تعرض الصفحة المرسلة بعينها، برابط اليوم لا برابط وقت الإرسال', async () => {
    const p = phone();
    expect(p.frames.peek(FRAME)).toBeNull();
    expect(await p.frames.thumb(FRAME)).toMatchObject({ src: expect.stringContaining('new-4'), width: 800, height: 1400 });
    expect(p.frames.peek(FRAME).src).toMatch(/:top$/);
    // العارض بعدها: الصفحة نفسها محفوظة، والقائمة سُئلت مرة
    expect((await p.frames.page(FRAME, 0)).src).toContain('new-4');
    expect((await p.frames.page(FRAME, 1)).src).toContain('new-5');
    expect(p.calls).toEqual(['list s /c/1', 'image new-4', 'image new-5']);
  });
  it('بعد إغلاق التطبيق: من القرص بلا أي سؤال للمصدر', async () => {
    const first = phone();
    await first.frames.thumb(FRAME);
    await first.frames.page(FRAME, 1);
    await new Promise((r) => { setTimeout(r, 20); });
    const again = phone(first.idb, { list: false });
    expect((await again.frames.thumb(FRAME, { fetch: false })).src).toContain('new-4');
    expect((await again.frames.page(FRAME, 0)).src).toContain('new-4');
    expect((await again.frames.page(FRAME, 1)).src).toContain('new-5');
    expect(again.calls).toEqual([]);
  });
  it('ما على الجهاز وحده: لا يسأل المصدر، ثم يُجلب حين يُطلب، والفشل يُعاد في المرة القادمة', async () => {
    const idb = new IDBFactory();
    const off = phone(idb, { list: false });
    expect(await off.frames.thumb(FRAME, { fetch: false })).toBeNull();
    expect(off.calls).toEqual([]);
    await expect(off.frames.thumb(FRAME)).rejects.toThrow('expired');
    await expect(off.frames.thumb(FRAME)).rejects.toThrow('expired');
    expect(off.calls.filter((c) => c.startsWith('list'))).toHaveLength(2);
    expect(off.frames.peek(FRAME)).toBeNull();
  });
  it('طلبان معًا جلب واحد، ومنصة لا تقرأ البكسلات تعرض الصورة كما هي', async () => {
    const p = phone();
    await Promise.all([p.frames.page(FRAME, 0), p.frames.page(FRAME, 0), p.frames.thumb(FRAME)]);
    expect(p.calls).toEqual(['list s /c/1', 'image new-4']);
    const raw = createFramePages({ store: createStore({ name: 'u', indexedDB: new IDBFactory(), spaces }), pages: async () => [{ index: 4, url: 'x' }], image: async () => ({ src: 'file:x' }), draw: async () => { throw new Error('tainted'); } });
    expect((await raw.page(FRAME, 0)).src).toBe('file:x');
  });
});
