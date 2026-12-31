/**
 * فصل جديد لا يضيع من «آخر التحديثات» (قراءة الكود، 31 ديسمبر 2026): كانت لقطة المصدر تُحفظ قبل فحص فصول عناصرها، فعنصر فشل طلب
 * فصوله، أو أُغلق التطبيق قبل فحصه، يُرى في الدورة التالية قديمًا ولا يظهر حتى ينزل الفصل الذي بعده.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createIndexedDbBackend, openLatestStore } from './latest-store.js';
import { createLatestEngine } from './latest-engine.js';

let acc = 0;
const norm = (t) => t.toLowerCase();
function setup() {
  const store = openLatestStore({ account: `due-${++acc}`, backend: createIndexedDbBackend(indexedDB) });
  const s = { order: ['A', 'B', 'C', 'D', 'E'], works: { A: [1], B: [1], C: [1], D: [1], E: [1] }, down: false, hang: null, asked: [] };
  const provider = {
    key: 'src', host: 'src.example', section: 'manga',
    latest: vi.fn(async () => ({ items: s.order.map((t) => ({ ref: { title: t }, title: t, url: `/${t}`, cover: null })), hasNext: false })),
    units: vi.fn(async (ref) => {
      s.asked.push(ref.title);
      if (s.hang) await s.hang;
      if (s.down) throw new Error('timeout');
      return s.works[ref.title].map((n) => ({ number: n, season: null }));
    }),
  };
  let clock = 1_700_000_000_000;
  const engine = (topK) => createLatestEngine({ store, providers: async () => [{ ...provider }], identify: async (_p, item) => `ext:${norm(item.title)}`, now: () => clock, topK });
  return { s, store, engine, later: () => { clock += 30 * 60_000; }, saw: async () => JSON.stringify((await store.timeline('manga', { limit: 100 })).events) };
}
/** خط الأساس لكل الأعمال، ثم فصل جديد للعمل الأخير يرفعه إلى أول الصفحة. */
async function published(t) {
  const first = t.engine(10);
  await first.runCycle({ mode: 'manual' }); t.later();
  await first.runCycle({ mode: 'manual' }); t.later();
  t.s.works.E = [1, 2];
  t.s.order = ['E', 'A', 'B', 'C', 'D'];
  t.s.asked = [];
}
const has2 = (events) => /"number":2\b/.test(events);

describe('فصل جديد لا يضيع', () => {
  it('فشل طلب فصوله مرة: يُفحص في الدورة التالية ويظهر', async () => {
    const t = setup();
    await published(t);
    t.s.down = true;
    await t.engine(0).runCycle({ mode: 'manual' });
    expect(has2(await t.saw())).toBe(false);
    t.s.down = false; t.later();
    await t.engine(0).runCycle({ mode: 'manual' });
    expect(has2(await t.saw())).toBe(true);
    // ظهر: لا يُسأل عنه مرة أخرى بلا جديد
    t.s.asked = []; t.later();
    await t.engine(0).runCycle({ mode: 'manual' });
    expect(t.s.asked).toEqual([]);
  });

  it('أُغلق التطبيق قبل أن يُفحص: يُفحص بعد فتحه', async () => {
    const t = setup();
    await published(t);
    let answer;
    t.s.hang = new Promise((r) => { answer = r; });
    const closing = t.engine(0);
    const run = closing.runCycle({ mode: 'manual' });
    await vi.waitFor(() => expect(t.s.asked).toEqual(['E']));
    closing.abort();
    answer(); t.s.hang = null;
    await run;
    t.later();
    await t.engine(0).runCycle({ mode: 'manual' });
    expect(has2(await t.saw())).toBe(true);
  });

  it('عمل لا يرد أبدًا لا يُسأل عنه بلا نهاية', async () => {
    const t = setup();
    await published(t);
    t.s.down = true;
    for (let i = 0; i < 12; i++) { await t.engine(0).runCycle({ mode: 'manual' }); t.later(); }
    expect(t.s.asked.length).toBeLessThanOrEqual(5);
  });
});
