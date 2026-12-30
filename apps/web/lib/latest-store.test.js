import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createIndexedDbBackend, mergeEvent, normalizeEvent, openLatestStore } from './latest-store.js';

const require = createRequire(import.meta.url);
const desktop = require('../../desktop/latest-store.cjs');
const dirs = [];
const sqliteBackend = () => { const dir = mkdtempSync(join(tmpdir(), 'vantara-latest-')); dirs.push(dir); const s = desktop.createSqliteLatestStore({ dir }); return { kind: 'sqlite-desktop', dir, ...s }; };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

let n = 0;
const ev = (o = {}) => ({ id: `e${++n}`, work: 'w1', section: 'manga', kind: 'chapter', number: 10, title: 'عمل', at: 1000, firstSeenAt: 1000, sources: [{ s: 'src.a' }], ...o });

// العقد نفسه على الخلفيتين: أي اختلاف سلوك بين ويندوز والويب يفشل هنا
for (const [name, make] of [['IndexedDB', () => createIndexedDbBackend(indexedDB)], ['SQLite (ويندوز)', sqliteBackend]]) {
  describe(`مخزن آخر التحديثات — ${name}`, () => {
    it('يحفظ ويعيد الخط الزمني الأحدث أولًا بمؤشر ثابت، ولا يخلط الأقسام', async () => {
      const s = openLatestStore({ account: `a-${name}-1`, backend: make() });
      await s.putEvents([ev({ id: 'x1', at: 100 }), ev({ id: 'x2', at: 300 }), ev({ id: 'x3', at: 200 }), ev({ id: 'x4', at: 300, section: 'anime', kind: 'episode' })]);
      const p1 = await s.timeline('manga', { limit: 2 });
      expect(p1.events.map((e) => e.id)).toEqual(['x2', 'x3']);
      expect(p1.next).toBe('200~x3');
      const p2 = await s.timeline('manga', { limit: 2, before: p1.next });
      expect(p2.events.map((e) => e.id)).toEqual(['x1']);
      expect(p2.next).toBeNull();
      expect((await s.timeline('anime')).events.map((e) => e.id)).toEqual(['x4']);
    });

    it('الدمج: الأقدم وقتًا يفوز، والمصادر اتحاد، والتثبيت لا يسقط بكتابة لاحقة', async () => {
      const s = openLatestStore({ account: `a-${name}-2`, backend: make() });
      await s.putEvents([ev({ id: 'm', at: 500, firstSeenAt: 500, sources: [{ s: 'a' }] })], { pinned: true, origin: 'migrated' });
      const r = await s.putEvents([ev({ id: 'm', at: 400, firstSeenAt: 400, sources: [{ s: 'b' }] })]);
      expect(r).toMatchObject({ inserted: 0, updated: 1 });
      const e = await s.getEvent('m');
      expect(e.at).toBe(400);
      expect(e.sources.map((x) => x.s)).toEqual(['a', 'b']);
      expect(e.pinned).toBe(true);
      expect(e.origin).toBe('migrated');
      await s.putEvents([ev({ id: 'm', at: 900 })]);
      expect((await s.getEvent('m')).at).toBe(400);
    });

    it('أول صفحة ترى ما يُكتب الآن بلا انتظار الجسر، وبالترتيب والدمج والمؤشر الذي يرجعه المخزن بعد الحفظ', async () => {
      const real = make(), gate = { reads: 0, hold: null };
      const backend = { ...real, putEvents: async (a) => { await gate.hold; return real.putEvents(a); }, timeline: async (a) => { gate.reads++; return real.timeline(a); } };
      const s = openLatestStore({ account: `a-${name}-own`, backend });
      await s.putEvents([ev({ id: 'w1', at: 100 }), ev({ id: 'w2', at: 300 }), ev({ id: 'w3', at: 200, sources: [{ s: 'a' }] })]);
      await s.timeline('manga', { limit: 2 });
      let open; gate.hold = new Promise((r) => { open = r; }); gate.reads = 0;
      const saving = s.putEvents([ev({ id: 'w9', at: 900 }), ev({ id: 'w3', at: 150, sources: [{ s: 'b' }] }), ev({ id: 'w0', at: 50 }), ev({ id: 'other', at: 950, section: 'anime', kind: 'episode' })]);
      const during = await s.timeline('manga', { limit: 2 });
      expect(gate.reads).toBe(0);
      expect(during.events.map((e) => e.id)).toEqual(['w9', 'w2']);
      open(); await saving;
      expect(await s.timeline('manga', { limit: 2 })).toEqual(during);
      const rest = await s.timeline('manga', { limit: 2, before: during.next });
      expect(rest.events.map((e) => [e.id, e.at, e.sources.map((x) => x.s).join()])).toEqual([['w3', 150, 'a,b'], ['w1', 100, 'src.a']]);
    });

    it('كتابة تنتهي أثناء قراءة بدأت قبلها لا تسقط من الصفحة، وكتابة فشلت لا تبقى معروضة', async () => {
      const real = make(); let late = null, fail = false;
      const backend = { ...real, putEvents: (a) => (fail ? Promise.reject(new Error('القرص ممتلئ')) : real.putEvents(a)), timeline: async (a) => { const rows = await real.timeline(a); await late; return rows; } };
      const s = openLatestStore({ account: `a-${name}-race`, backend });
      await s.putEvents([ev({ id: 'r1', at: 100 })]);
      let open; late = new Promise((r) => { open = r; });
      const reading = s.timeline('manga', { limit: 5 });
      await new Promise((r) => setTimeout(r, 20));
      await s.putEvents([ev({ id: 'r2', at: 200 })]);
      open(); late = null;
      expect((await reading).events.map((e) => e.id)).toEqual(['r2', 'r1']);
      fail = true;
      await expect(s.putEvents([ev({ id: 'r3', at: 300 })])).rejects.toThrow('القرص ممتلئ');
      expect((await s.timeline('manga', { limit: 5 })).events.map((e) => e.id)).toEqual(['r2', 'r1']);
    });

    it('أول قراءة عالقة على الجسر: ما وصل من الشبكة يُعرض الآن، وصاحب القراءة الأولى يستلم القائمة كاملة، ولا يضيع الأقدم', async () => {
      const real = make(); let hold = null;
      const backend = { ...real, timeline: async (a) => { await (a.before ? null : hold); return real.timeline(a); }, putEvents: async (a) => { await hold; return real.putEvents(a); } };
      const s = openLatestStore({ account: `a-${name}-stuck`, backend });
      await s.putEvents([ev({ id: 's1', at: 100 }), ev({ id: 's2', at: 90 })]);
      let open; hold = new Promise((r) => { open = r; });
      const boot = s.timeline('manga', { limit: 10 });
      const saving = s.putEvents([ev({ id: 's9', at: 900 }), ev({ id: 's8', at: 800 })]);
      const now = await Promise.race([s.timeline('manga', { limit: 10 }), new Promise((r) => { setTimeout(() => r(null), 200); })]);
      expect(now?.events.map((e) => e.id)).toEqual(['s9', 's8']);
      expect((await s.timeline('manga', { limit: 10, before: now.next })).events.map((e) => e.id)).toEqual(['s1', 's2']);
      // قسم آخر لا جديد فيه ينتظر قراءته هو
      open(); await saving;
      expect((await boot).events.map((e) => e.id)).toEqual(['s9', 's8', 's1', 's2']);
    });

    it('كل حساب في قاعدة منفصلة', async () => {
      const b = make();
      const one = openLatestStore({ account: `p-${name}`, backend: b }), two = openLatestStore({ account: `q-${name}`, backend: b });
      await one.putEvents([ev({ id: 'only-one' })]);
      expect((await two.timeline('manga')).events).toEqual([]);
      expect((await one.timeline('manga')).events).toHaveLength(1);
    });

    it('يرفض الحدث الناقص بدل حفظ نصفه، ويعدّه', async () => {
      const s = openLatestStore({ account: `a-${name}-3`, backend: make() });
      const r = await s.putEvents([ev({ id: 'ok' }), { id: 'bad', work: 'w' }, ev({ id: 'bad2', section: 'other' })]);
      expect(r).toMatchObject({ inserted: 1, rejected: 2 });
    });

    it('خطوط الأساس لكل عمل ولكل مصدر، واللقطات، والإعدادات، والإحصاء', async () => {
      const s = openLatestStore({ account: `a-${name}-4`, backend: make() });
      await s.putMarks([{ work: 'w1', section: 'manga', season: null, number: 12, baselineAt: 1, updatedAt: 2 }]);
      expect(await s.getMarks(['w1', 'nope'])).toMatchObject([{ work: 'w1', number: 12 }]);
      await s.putSourceMarks([{ work: 'w1', sourceId: 'b', number: 11 }, { work: 'w1', sourceId: 'a', number: 12 }]);
      expect((await s.getSourceMarks('w1')).map((m) => [m.sourceId, m.number]).sort()).toEqual([['a', 12], ['b', 11]]);
      await s.putSnapshots([{ sourceId: 'src.a', payload: { items: [1, 2] }, fetchedAt: 5 }]);
      expect(await s.getSnapshot('src.a')).toMatchObject({ payload: { items: [1, 2] }, fetchedAt: 5 });
      await s.setMeta('migration', { page: 3 });
      expect(await s.getMeta('migration')).toEqual({ page: 3 });
      await s.putEvents([ev({ id: 's1' })], { pinned: true }); await s.putEvents([ev({ id: 's2' })]);
      expect(await s.stats()).toMatchObject({ events: 2, pinned: 1, marks: 1 });
    });

    it('خط الفصول لا يرجع للخلف مهما كان ترتيب الكتابات (أكثر من كاتب: المحرك والنسخ الاحتياطي والترحيل)', async () => {
      const s = openLatestStore({ account: `a-${name}-mono`, backend: make() });
      await s.putMarks([{ work: 'w1', section: 'manga', season: null, number: 9, baselineAt: 1, updatedAt: 1 }]);
      await s.putMarks([{ work: 'w1', section: 'manga', season: null, number: 7, baselineAt: 5, updatedAt: 5 }]);
      expect(await s.getMarks(['w1'])).toMatchObject([{ number: 9, baselineAt: 1 }]);
      await s.putMarks([{ work: 'w1', section: 'manga', season: 2, number: 1, baselineAt: 6, updatedAt: 6 }]);
      expect(await s.getMarks(['w1'])).toMatchObject([{ season: 2, number: 1, baselineAt: 1, updatedAt: 6 }]);
      await s.putMarks([{ work: 'w1', section: 'manga', season: null, number: 50, baselineAt: 7, updatedAt: 7 }]);
      expect(await s.getMarks(['w1'])).toMatchObject([{ season: 2, number: 1 }]);
      await s.putSourceMarks([{ work: 'w1', sourceId: 'a', number: 12 }]);
      await s.putSourceMarks([{ work: 'w1', sourceId: 'a', number: 4 }, { work: 'w1', sourceId: 'b', number: 3 }]);
      expect((await s.getSourceMarks('w1')).map((m) => [m.sourceId, m.number])).toEqual([['a', 12], ['b', 3]]);
    });

    it('الشكل الخارج نفس شكل /v1/updates (بلا حقول داخلية)', async () => {
      const s = openLatestStore({ account: `a-${name}-5`, backend: make() });
      await s.putEvents([ev({ id: 'shape', publishedAt: 77, observedAdvance: true, cover: 'https://x/c.jpg' })], { pinned: true });
      const [e] = (await s.timeline('manga')).events;
      expect(Object.keys(e).sort()).toEqual(['at', 'cover', 'firstSeenAt', 'id', 'kind', 'number', 'observedAdvance', 'publishedAt', 'season', 'section', 'sources', 'title', 'work'].sort());
    });
  });
}

describe('خلفية ويندوز (SQLite)', () => {
  it('تبقى بعد إغلاق التطبيق وإعادة فتحه (ملف دائم)، واسم الملف لا يكشف الحساب', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantara-latest-')); dirs.push(dir);
    const first = desktop.createSqliteLatestStore({ dir });
    await openLatestStore({ account: 'user-123', backend: first }).putEvents([ev({ id: 'durable' })]);
    first.close();
    const again = openLatestStore({ account: 'user-123', backend: desktop.createSqliteLatestStore({ dir }) });
    expect((await again.getEvent('durable'))?.id).toBe('durable');
    expect(readdirSync(dir).join()).not.toContain('user-123');
  });
  it('القناة لا تقبل إلا أسماء العمليات المعروفة، ولا عملية حذف أصلًا', () => {
    const s = sqliteBackend();
    expect(() => s.call({ method: 'exec', args: {} })).toThrow();
    for (const m of ['deleteEvents', 'prune', 'clear', 'drop']) expect(() => s.call({ method: m })).toThrow();
  });
  it('قاعدة الدمج في ويندوز مطابقة لقاعدة الويب', () => {
    const a = normalizeEvent(ev({ id: 'z', at: 5, sources: [{ s: 'a' }] }), { pinned: true, now: 1 });
    const b = normalizeEvent(ev({ id: 'z', at: 3, sources: [{ s: 'b' }] }), { now: 2 });
    expect(desktop.mergeEvent(a, b)).toEqual(mergeEvent(a, b));
  });
});

describe('أندرويد (LatestStorePlugin.kt) يطابق ويندوز', () => {
  const kt = require('node:fs').readFileSync(join(__dirname, '../../../android/app/src/main/kotlin/com/vantara/plugins/LatestStorePlugin.kt'), 'utf8');
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  it('نص المخطط نفسه وإصداره', () => {
    const schema = kt.match(/val SCHEMA = """([\s\S]*?)"""/)[1];
    expect(norm(schema)).toBe(norm(desktop.SCHEMA));
    expect(Number(kt.match(/const val SCHEMA_VERSION = (\d+)/)[1])).toBe(desktop.SCHEMA_VERSION);
  });
  it('كتابة خط الفصول لا تُنزله: نفس جملة SQL في القناتين', () => {
    for (const sql of [desktop.MARK_UPSERT, desktop.SOURCE_MARK_UPSERT]) expect(norm(kt)).toContain(norm(sql));
    expect(kt).not.toMatch(/insertWithOnConflict\("(marks|source_marks)"/);
  });
  it('أسماء العمليات نفسها في القناتين، ولا حذف في أي منهما', () => {
    const ktMethods = [...kt.match(/val METHODS = setOf\(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]).sort();
    const js = require('node:fs').readFileSync(join(__dirname, '../../desktop/latest-store.cjs'), 'utf8');
    const deskMethods = [...js.match(/const METHODS = new Set\(\[([^\]]*)\]\)/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
    expect(ktMethods).toEqual(deskMethods);
    expect(ktMethods.join()).not.toMatch(/delete|prune|clear|drop|remove/i);
  });
});
