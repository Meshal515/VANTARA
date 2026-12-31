import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnilistGate, createShelvedFetch } from './anilist.js';
import { createShelf, shelfKey } from './anilist-shelf.js';
import { IDBFactory } from 'fake-indexeddb';

const URL_ = 'https://graphql.anilist.co';
const ask = (q, headers = {}) => ({ method: 'POST', headers, body: JSON.stringify({ query: q, variables: { id: 1 } }) });
const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
let clock, net, fetchShelved, idb;
beforeEach(() => {
  clock = 1_800_000_000_000; idb = new IDBFactory();
  net = vi.fn(async () => reply({ data: { Media: { id: 1 } } }));
  const gate = createAnilistGate({ fetchImpl: (...a) => net(...a), now: () => clock });
  fetchShelved = createShelvedFetch({ gate, shelf: createShelf({ idb, now: () => clock }), now: () => clock });
});
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('رف AniList: «تعذّر الجلب» لا يُرى لشيء وصل من قبل', () => {
  it('المصدر رفض (429 لعنوان الجوال المشترك): يُعرض ما وصل من قبل', async () => {
    await fetchShelved(URL_, ask('query A')); await settle();
    clock += 3600_000;
    net = vi.fn(async () => reply({ errors: [{ status: 429 }] }, 429, { 'retry-after': '60' }));
    const res = await fetchShelved(URL_, ask('query A'));
    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ data: { Media: { id: 1 } } });
    expect(res.headers.get('x-vantara-kept')).toBeTruthy();
    // والمنع قائم: لا طلب ولا انتظار
    await fetchShelved(URL_, ask('query A'));
    expect(net).toHaveBeenCalledTimes(1);
    await expect(fetchShelved(URL_, ask('query B'), { priority: 'user' })).rejects.toMatchObject({ code: 'anilist_busy' });
  });
  it('الطلب نفسه خلال دقائق لا يأخذ من حد الدقيقة، وبعدها يُجدَّد', async () => {
    await fetchShelved(URL_, ask('query A')); await settle();
    await fetchShelved(URL_, ask('query A'));
    expect(net).toHaveBeenCalledTimes(1);
    clock += 6 * 60_000;
    await fetchShelved(URL_, ask('query A'));
    expect(net).toHaveBeenCalledTimes(2);
  });
  it('حساب المستخدم في AniList وتعديل قائمته لا يُحفظان أبدًا، ولا رد خطأ', async () => {
    await fetchShelved(URL_, ask('query A', { Authorization: 'Bearer x' }));
    await fetchShelved(URL_, ask('mutation Save'));
    net = vi.fn(async () => reply({ errors: [{ message: 'bad' }] }));
    await fetchShelved(URL_, ask('query C')); await settle();
    const shelf = createShelf({ idb, now: () => clock });
    for (const q of ['query A', 'mutation Save', 'query C']) expect(await shelf.get(ask(q).body)).toBeNull();
  });
  it('مفتاحان مختلفان لطلبين مختلفين', () => { expect(shelfKey(ask('query A').body)).not.toBe(shelfKey(ask('query B').body)); });
});

// قراءة الكود (31 ديسمبر 2026): قاعدة متصفح معلّقة كانت توقف كل طلبات الأنمي قبل أن تخرج إلى الشبكة
describe('قاعدة لا ترد أبدًا', () => {
  it('الطلب يخرج بعد لحظة، والذي بعده فورًا بلا انتظار، وتُجرَّب القاعدة بعد دقيقة', async () => {
    vi.useFakeTimers();
    try {
      const open = vi.fn(() => ({}));
      const shelf = createShelf({ idb: { open } }), sent = [];
      const gate = { anilistFetch: async (url) => { sent.push(url); return new Response('{"data":{"a":1}}', { status: 200 }); }, state: () => ({ pausedUntil: 0 }) };
      const { createShelvedFetch } = await import('./anilist.js');
      const ask = createShelvedFetch({ gate, shelf }), body = { method: 'POST', body: '{"query":"query{a}"}' };
      const first = ask('https://graphql.anilist.co', body);
      await vi.advanceTimersByTimeAsync(1600);
      expect((await first).status).toBe(200);
      const second = ask('https://graphql.anilist.co', body);
      await vi.advanceTimersByTimeAsync(0);
      expect([sent.length, (await second).status]).toEqual([2, 200]);
      const tries = open.mock.calls.length;
      await vi.advanceTimersByTimeAsync(61_000);
      void shelf.get('x');
      expect(open.mock.calls.length).toBe(tries + 1);
    } finally { vi.useRealTimers(); }
  });
});
