/** فحص نظام المزامنة، 23 ديسمبر 2026: كل حالة تصف ما يراه المستخدم، وتسقط على الكود قبلها. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { projectQueue } from './optimistic.js';
import { createIndexedDbBackend, openLatestStore } from './latest-store.js';
import { pushThreads, restoreBackup } from './latest-threads.js';
import { startLatestRunner } from './latest-runner.js';
import { aniZipArt } from './together/art.js';

describe('الأثر الفوري للكتابة يطابق الخادم', () => {
  const ME = 'u1', row = (ref, position) => ({ user_id: ME, kind: 'top', series_ref: ref, member: 1, position });
  it('إعادة ترتيب «أفضل 5» تظهر فورًا، وعملية بلا موضع لا تمحو الترتيب', () => {
    const mirror = { collections: { 'u1/top/a': row('a', 0), 'u1/top/b': row('b', 1) } };
    const move = (seriesRef, position) => ({ kind: 'top.set', payload: { seriesRef, ...(position == null ? {} : { position }) } });
    const out = projectQueue([move('a', 1), move('b', 0)], mirror, ME).collections;
    expect([out['u1/top/a'].position, out['u1/top/b'].position]).toEqual([1, 0]);
    expect(projectQueue([move('b')], mirror, ME).collections['u1/top/b'].position).toBe(1);
  });
  it('«ألغِ الكل» يشمل فصولًا عُلّمت قبل لحظة ولم تُرسل بعد', () => {
    const queue = [
      { kind: 'chapter.markMany', payload: { seriesRef: 's', read: true, keys: ['c1', 'c2'] } },
      { kind: 'chapter.markMany', payload: { seriesRef: 's', read: false, all: true } },
    ];
    const out = projectQueue(queue, { chapter_marks: { 'u1/c0': { user_id: ME, chapter_key: 'c0', series_ref: 's', read: 1 } } }, ME).chapter_marks;
    expect(Object.fromEntries(Object.entries(out).map(([k, r]) => [k, r.read]))).toEqual({ 'u1/c0': 0, 'u1/c1': 0, 'u1/c2': 0 });
  });
});

describe('رفع «آخر التحديثات»', () => {
  const event = (n) => ({ id: `ext:w|c:${n}`, work: 'ext:w', section: 'manga', kind: 'chapter', season: null, number: n, title: 'عمل', at: 1000 + n, sources: [{ s: 'a.b.c', at: 1 }] });
  it('جهاز بإصدار قديم: ما كشفه ولم يُرفع يُرفع بعد الاستعادة، وما عند الخادم لا يُعاد', async () => {
    const store = await openLatestStore({ account: 'audit-restore', backend: createIndexedDbBackend(indexedDB) });
    await store.setMeta('backup.events', [event(1), event(2)]);
    const uploaded = [];
    const send = async (path, opts) => {
      if (opts?.method === 'POST' && path.endsWith('/events')) { uploaded.push(...opts.body.events.map((e) => e.number)); return { status: 200, body: { ok: true } }; }
      return { status: 200, body: { payload: { v: 2, events: [event(1)] }, next: null } };
    };
    await restoreBackup(store, send);
    await pushThreads(store, send);
    expect(uploaded).toEqual([2]);
  });
  it('رفعان لا يعملان معًا على الطابور نفسه مهما تتابعت الإشارات', async () => {
    const q = [], gates = [];
    let running = 0, most = 0;
    const meta = new Map([['backup.events', [event(1)]], ['backup.pending', [event(1).id]]]);
    const store = { getSnapshot: async () => null, putSnapshots: async () => {}, getMeta: async (k) => meta.get(k) ?? null, setMeta: async (k, v) => { if (k !== 'backup.pending') meta.set(k, v); } };
    const send = (path, opts) => {
      if (opts?.method !== 'POST') return Promise.resolve({ status: 200, body: { signals: [], next: 0 } });
      running++; most = Math.max(most, running);
      return new Promise((resolve) => gates.push(() => { running--; resolve({ status: 200, body: {} }); }));
    };
    const runner = startLatestRunner({ store, ready: () => true, doc: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }, providers: async () => [], send, setTimer: (fn, ms) => { q.push({ fn, ms }); return q.length; }, clearTimer() {}, firstDelayMs: 5 });
    const settle = () => new Promise((r) => setTimeout(r, 5));
    await settle();
    const kick = q.find((x) => x.ms === 5_000).fn;
    kick(); kick(); await settle();
    gates.shift()(); await settle();
    kick(); await settle();
    expect(most).toBe(1);
    runner.stop();
  });
});

describe('فن الأنمي', () => {
  const real = globalThis.fetch;
  beforeEach(() => { const m = new Map(); globalThis.localStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; });
  afterEach(() => { globalThis.fetch = real; delete globalThis.localStorage; });
  it('عملان كل منهما «بديل» للآخر: النتيجة فورًا لا بعد مهلة 8 ثوانٍ، ولا تضيع صور الحلقات', async () => {
    const other = { 1: 2, 2: 1 };
    const fetchImpl = async (url, init) => {
      if (url.includes('ani.zip')) return { ok: true, status: 200, json: async () => ({ episodes: { 1: { image: `https://img/${url.at(-1)}.jpg` } }, images: [{ coverType: 'Fanart', url: 'https://img/fan.jpg' }] }) };
      if (url.includes('graphql')) { const { id } = JSON.parse(init.body).variables; return { ok: true, status: 200, json: async () => ({ data: { Media: { title: { romaji: `W${id}` }, relations: { edges: [{ relationType: 'ALTERNATIVE', node: { id: other[id], type: 'ANIME' } }] } } } }) }; }
      return { ok: true, status: 200, json: async () => ({ metas: [] }) };
    };
    const started = Date.now();
    const [a, b] = await Promise.all([aniZipArt(1, { fetchImpl, timeoutMs: 1500 }), aniZipArt(2, { fetchImpl, timeoutMs: 1500 })]);
    expect(Date.now() - started).toBeLessThan(1000);
    expect([a?.episodes[1].image, b?.episodes[1].image]).toEqual(['https://img/1.jpg', 'https://img/2.jpg']);
  });
});
