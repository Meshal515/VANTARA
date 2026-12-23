import { beforeEach, expect, it, vi } from 'vitest';
import { createReaderScroll } from './reader/scroll-progress.js';

// قارئ ويندوز: يفرّغ كل 5 ثوانٍ، وكل usage.work كتابات على الخادم لا تندمج
let disk; let sent;
beforeEach(() => {
  disk = new Map(); sent = [];
  globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)), removeItem: (k) => disk.delete(k) };
});
const open = ({ ref = 'w', enqueue = (op, p, o) => sent.push({ op, ref: p.seriesRef, ms: p.activeMs, id: o.opId }) } = {}) => {
  const segs = [{ id: 's', pages: [], slots: [], activeMs: 0, row: { number: 1 } }];
  const view = createReaderScroll(new Proxy({ keyOf: () => 'k', writePosition() {}, ctx: { title: 'W' }, ref, nativeTime: false, sync: { serverId: 'srv', user: { userId: 'u' }, enqueue }, readerTogetherSection: () => ({ segs, state: { seg: null } }) }, { get: (t, k) => t[k] }));
  return { segs, view, read: (seconds) => { for (let t = 0; t < seconds; t += 5) { segs.at(-1).activeMs += 5000; view.flushProgress(); } } };
};
const total = () => sent.reduce((n, s) => n + s.ms, 0);

it('ساعة قراءة: 12 إرسالًا لا 720، والمجموع كامل، والباقي عند الخروج', () => {
  const r = open();
  r.read(3600);
  expect(sent).toHaveLength(12);
  r.read(20);
  expect(sent).toHaveLength(12);
  r.view.flushProgress({ final: true });
  expect(total()).toBe(3_620_000);
});

it('تبديل الفصول كل دقيقة لا يزيد الإرسال: الزمن للعمل كله', () => {
  const r = open();
  for (let chapter = 2; chapter <= 21; chapter += 1) { r.read(60); r.segs.push({ id: String(chapter), pages: [], slots: [], activeMs: 0, row: { number: chapter } }); if (r.segs.length > 2) r.segs.shift(); }
  expect(sent).toHaveLength(4);
  expect(total()).toBe(20 * 60_000);
});

it('إغلاق قسري في منتصف الدقائق الخمس: ما قرأته يُرسل عند فتح القارئ التالي، مرة واحدة', () => {
  open().read(200); // مات التطبيق هنا بلا خروج
  expect(sent).toHaveLength(0);
  open({ ref: 'other' }).view.flushProgress();
  expect(sent.map(({ ref, ms }) => [ref, ms])).toEqual([['w', 200_000]]);
  open({ ref: 'other' }).view.flushProgress();
  expect(sent).toHaveLength(1);
});

it('الطابور رفض الحفظ: المحاولة التالية بالمعرّف نفسه، فلا يضيع ولا يُحسب مرتين', () => {
  const ids = []; let refuse = true;
  const r = open({ enqueue: (_op, p, o) => { ids.push(o.opId); if (refuse) throw new Error('quota'); sent.push({ ms: p.activeMs }); } });
  r.read(60); r.view.flushProgress({ final: true });
  refuse = false;
  r.view.flushProgress({ final: true });
  expect(new Set(ids).size).toBe(1);
  expect(total()).toBe(60_000);
});

// موضع القراءة: كل قلبة صفحة كانت طلبًا وكتابة على الخادم (كل المنصات)
const reading = (pages = 60) => {
  const seg = { id: 's', pages: Array(pages), slots: [], activeMs: 0, current: 0, furthest: 0, row: { number: 1 } };
  const state = { seg };
  const view = createReaderScroll(new Proxy({ keyOf: () => 'k', writePosition() {}, ctx: { title: 'W' }, ref: 'w', nativeTime: true, sync: { user: { userId: 'u' }, enqueue: (op, p) => sent.push({ op, page: p.page }) }, readerTogetherSection: () => ({ segs: [seg], state }) }, { get: (t, k) => t[k] }));
  return { seg, view, turn: (page) => { seg.current = page; seg.furthest = Math.max(seg.furthest, page); view.flushProgress(); } };
};

it('خمس دقائق تقليب (صفحة كل 6 ث) = 6 إرسالات لا 50، وآخر صفحة تصل عند إغلاق الشاشة', () => {
  vi.useFakeTimers();
  try {
    const r = reading();
    for (let page = 0; page < 50; page += 1) { r.turn(page); vi.advanceTimersByTime(6000); }
    expect(sent.length).toBeLessThanOrEqual(6);
    expect(sent[0].page).toBe(0);
    r.view.flushProgress({ final: true });
    expect(sent.at(-1).page).toBe(49);
  } finally { vi.useRealTimers(); }
});

it('ترك الفصل أو إنهاؤه يصل فورًا', () => {
  const r = reading(10);
  r.turn(0); r.turn(3);
  expect(sent.map((s) => s.page)).toEqual([0]);
  r.view.flushProgress({ leaving: true });
  expect(sent.map((s) => s.page)).toEqual([0, 3]);
  r.turn(9);
  expect(sent.map((s) => s.page)).toEqual([0, 3, 9]);
});
