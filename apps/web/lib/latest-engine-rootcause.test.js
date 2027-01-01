/**
 * عيوب جذرية في محرك «آخر الإصدارات» (خطة VANTARA 600)، كل اختبار يثبت عطلًا كان قائمًا:
 * 1. الجدولة التكيفية ميتة في الدورة: ملف المصدر يُحدَّث قبل الإثراء بلا عدد الأحداث، فلا يصير مصدر «ساخنًا» أبدًا.
 * 2. المؤجَّل (`engine.carry`) يضيع: لمصدر لم يحن وقته، أو لعمل نزل من الصفحة الأولى.
 * 3. تحديث مصدر واحد أثناء دورة جارية يُمحى: الدورة تكتب نسختها القديمة من الملفات فوقه.
 * 4. خط الفصول يتراجع: كتابتان متزامنتان لنفس العمل، والأقدم قراءةً تكتب أخيرًا (كل المخازن استبدال أعمى).
 * 5. مستخدم أنمي بلا مانجا يبقى «يحتاج تأسيسًا» للأبد لأن الفحص يقرأ خط المانجا وحده.
 * 6. مصدر متأخر يُسقط فصلًا جديدًا عند غيره: العمل يُستبعد كمكرر قبل أن يُعرف أن الفحص الأول لم يجد شيئًا.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createIndexedDbBackend, openLatestStore } from './latest-store.js';
import { ADAPTIVE_INTERVALS, createLatestEngine } from './latest-engine.js';
import { eventId } from './update-decision.js';

let acc = 0;
const fresh = () => openLatestStore({ account: `root-${++acc}`, backend: createIndexedDbBackend(indexedDB) });
const norm = (t) => t.toLowerCase().replace(/\s+/g, '');
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

function source(key, { section = 'manga', works = {}, latestDelay = 0, unitsDelay = 0 } = {}) {
  const s = { key, section, order: Object.keys(works), works, unitCalls: [], latestDelay, unitsDelay, fail: null };
  s.provider = {
    key, host: `${key}.example`, section,
    latest: vi.fn(async (page = 1) => {
      if (s.latestDelay) await tick(s.latestDelay);
      if (s.fail) throw s.fail;
      const list = page === 1 ? s.order : (s.pages?.[page] ?? []);
      return { items: list.map((t) => ({ ref: { title: t }, title: t, url: `/${key}/${norm(t)}`, cover: null })), hasNext: false };
    }),
    units: vi.fn(async (ref) => {
      s.unitCalls.push(ref.title);
      if (s.unitsDelay) await tick(s.unitsDelay);
      return s.works[ref.title].map((n) => ({ number: n, season: null }));
    }),
  };
  return s;
}
const engineFor = (store, sources, opts = {}) => createLatestEngine({
  // like the runner (`current = await providers()`): every call hands the engine NEW provider objects
  store, providers: async () => sources.map((s) => ({ ...s.provider })), identify: async (_p, item) => `ext:${norm(item.title)}`, ...opts,
});

describe('latest engine root causes', () => {
  it('a source that keeps publishing becomes hot: its new chapters reach the schedule', async () => {
    const store = fresh();
    let clock = 1_700_000_000_000;
    const a = source('a', { works: { Solo: [1] } });
    const e = engineFor(store, [a], { now: () => clock });
    // first cycle records the page, second sets the baseline; then a chapter every 30 min (EWMA from a 6h prior)
    for (let i = 0; i < 7; i += 1) {
      await e.runCycle({ mode: 'auto' });
      a.works.Solo = [...a.works.Solo, a.works.Solo.length + 1];
      clock += 30 * 60_000;
    }
    const profile = (await store.getMeta('engine.profiles')).a;
    expect(profile.hits).toBeGreaterThan(0);
    expect(profile.cadenceMs).toBeLessThanOrEqual(2 * 3600_000);
    expect(profile.nextDueAt - profile.lastSuccessAt).toBe(ADAPTIVE_INTERVALS.HOT_MS);
  });

  it('candidates carried for a source that is not due yet are still checked', async () => {
    const store = fresh();
    let clock = 1_700_000_000_000;
    const works = Object.fromEntries(['A', 'B', 'C', 'D'].map((t) => [t, [1]]));
    const b = source('b', { works });
    const e = engineFor(store, [b], { now: () => clock, topK: 0, unitBudget: 1 });
    await e.runCycle({ mode: 'boot' });
    b.order = [...b.order].reverse(); // D and C move up: one is checked now, one is carried
    const st = await e.runCycle({ mode: 'manual' });
    expect(st.carried).toBe(1);
    clock += 5 * 60_000; // not due: its latest page is not fetched, but the backlog is still worked
    const st2 = await e.runCycle({ mode: 'auto', dueOnly: true });
    expect(st2.skippedNotDue).toBe(1);
    expect(b.provider.latest).toHaveBeenCalledTimes(2);
    expect(new Set(b.unitCalls)).toEqual(new Set(['D', 'C']));
    expect((await store.getMeta('engine.carry')) ?? []).toEqual([]);
  });

  it('a carried work that slid off page one is still checked', async () => {
    const store = fresh();
    const works = Object.fromEntries(['A', 'B', 'C', 'D', 'E', 'F'].map((t) => [t, [1]]));
    const s = source('s', { works });
    s.order = ['A', 'B', 'C', 'D'];
    const e = engineFor(store, [s], { now: () => 1_000_000, topK: 0, unitBudget: 1 });
    await e.runCycle({ mode: 'boot' });
    s.order = ['D', 'C', 'B', 'A'];
    const st = await e.runCycle({ mode: 'manual' }); // D checked, C carried
    expect(st.carried).toBe(1);
    s.order = ['F', 'E']; // C is gone from page one
    await e.runCycle({ mode: 'manual' });
    await e.runCycle({ mode: 'manual' });
    expect(s.unitCalls).toContain('C');
  });

  // كل طرق لمصدر محجوب يفتح له متصفحًا مخفيًا: كان يقع مع كل فتح للتطبيق
  it('opening the app leaves a blocked source alone for hours, then tries it once; a manual refresh never waits', async () => {
    const store = fresh();
    const blocked = source('blocked', { works: { X: [1] } }), open = source('open', { works: { Y: [1] } });
    let clock = 100 * 3_600_000;
    await store.setMeta('engine.profiles', { blocked: { ewmaMs: 700, failures: 0, needsVerification: true, verificationHost: 'b.example', lastStatus: 'verification_required', lastAttemptAt: clock - 3_600_000, backoffUntil: 0, nextDueAt: 0 } });
    const asked = () => blocked.provider.latest.mock.calls.length;
    await engineFor(store, [blocked, open], { now: () => clock }).runCycle({ mode: 'boot' });
    expect(asked()).toBe(0);
    expect(open.provider.latest).toHaveBeenCalledTimes(1);
    clock += 6 * 3_600_000;
    await engineFor(store, [blocked, open], { now: () => clock }).runCycle({ mode: 'boot' });
    expect(asked()).toBe(1);
    await engineFor(store, [blocked, open], { now: () => clock }).runCycle({ mode: 'manual' });
    expect(asked()).toBe(2);
  });

  it('a source refreshed during a running cycle keeps its new state when the cycle ends', async () => {
    const store = fresh();
    const v = source('v', { works: { X: [1] } });
    const slow = source('slow', { works: { Y: [1] }, latestDelay: 60 });
    await store.setMeta('engine.profiles', { v: { ewmaMs: 700, failures: 0, needsVerification: true, verificationHost: 'v.example', lastStatus: 'verification_required', backoffUntil: 0, nextDueAt: 0 } });
    const e = engineFor(store, [v, slow], { concurrency: 2 });
    const cycle = e.runCycle({ mode: 'auto' });
    await tick(5);
    await e.refreshSource('v'); // the user passed the check: verified now
    await cycle;
    expect((await store.getMeta('engine.profiles')).v.needsVerification).toBe(false);
  });

  it('two concurrent writers never move a work’s chapter line backwards', async () => {
    const store = fresh();
    const e = engineFor(store, []);
    const work = 'ext:w';
    await e.observeLocal({ work, title: 'W', source: { s: 'a', u: '/a/w' }, units: [{ number: 3 }] });
    await Promise.all([
      e.observeLocal({ work, title: 'W', source: { s: 'a', u: '/a/w' }, units: [{ number: 3 }, { number: 4 }, { number: 5 }, { number: 6 }, { number: 7 }] }),
      e.observeLocal({ work, title: 'W', source: { s: 'b', u: '/b/w' }, units: [{ number: 3 }, { number: 4 }, { number: 5 }] }),
    ]);
    const [mark] = await store.getMarks([work]);
    expect(mark.number).toBe(7);
  });

  it('an anime-only library is not stuck in first-run seeding because the manga timeline is empty', async () => {
    const store = fresh();
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Show ${i}`, [1]]));
    const an = source('an', { section: 'anime', works: many });
    an.pages = { 2: Array.from({ length: 12 }, (_, i) => `More ${i}`) };
    for (const t of an.pages[2]) an.works[t] = [1];
    for (let i = 0; i < 6; i += 1) {
      await store.putEvents([{ id: eventId(`ext:old${i}`, 'episode', null, 1), work: `ext:old${i}`, section: 'anime', kind: 'episode', season: null, number: 1, title: `Old ${i}`, at: 1_000 + i, firstSeenAt: 1_000 + i, sources: [{ s: 'an' }] }], { origin: 'local' });
    }
    const e = engineFor(store, [an], { now: () => 1_000_000, seedOnEmpty: true });
    await e.runCycle({ mode: 'boot' });
    const st = await e.runCycle({ mode: 'manual' });
    expect(st.expandedPages).toBeGreaterThan(0);
  });

  it('refreshing one source still proves the new chapter on its peers', async () => {
    const store = fresh();
    const a = source('a', { works: { W: [1] } });
    const b = source('b', { works: { W: [1] } });
    const e = engineFor(store, [a, b], { now: () => 1_000_000 });
    await e.runCycle({ mode: 'boot' });
    await e.runCycle({ mode: 'manual' }); // baseline W at chapter 1
    a.works.W = [1, 2];
    b.works.W = [1, 2];
    await e.refreshSource('a');
    const ev = (await store.timeline('manga', { limit: 50 })).events.find((x) => x.id === eventId('ext:w', 'chapter', null, 2));
    expect(ev?.sources?.map((x) => x.s).sort()).toEqual(['a', 'b']);
  });

  it('a lagging mirror does not hide a new chapter that another source already has', async () => {
    const store = fresh();
    const a = source('a', { works: { X: [1], W: [1] }, unitsDelay: 30 }); // lagging mirror: no chapter 2 yet
    const b = source('b', { works: { X: [1], W: [1] } });
    const e = engineFor(store, [a, b], { now: () => 1_000_000, topK: 2, concurrency: 1 });
    await e.runCycle({ mode: 'boot' });
    await e.runCycle({ mode: 'manual' }); // baseline W at chapter 1
    b.works.W = [1, 2];
    a.order = ['W', 'X'];
    b.order = ['W', 'X'];
    await e.runCycle({ mode: 'manual' });
    const ids = (await store.timeline('manga', { limit: 50 })).events.map((x) => x.id);
    expect(ids).toContain(eventId('ext:w', 'chapter', null, 2));
  });
});
