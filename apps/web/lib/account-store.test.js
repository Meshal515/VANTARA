import { afterEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createAccountStore } from './account-store.js';

afterEach(() => vi.unstubAllGlobals());

it('retains a transactional account snapshot and cursor when a later transaction aborts', async () => {
  const factory = new IDBFactory();
  vi.stubGlobal('indexedDB', factory);
  const store = createAccountStore();
  expect(await store.write('snapshot', 'u1', { cursor: 7, mirror: { library: { old: { title: 'keep' } } } })).toBe(true);
  const request = factory.open('vantara-account-recovery', 1);
  const db = await new Promise((resolve) => { request.onsuccess = () => resolve(request.result); });
  const tx = db.transaction('snapshot', 'readwrite');
  tx.objectStore('snapshot').put({ userId: 'u1', cursor: 99, mirror: {} }, 'u1');
  tx.abort();
  expect(await store.read('snapshot', 'u1')).toMatchObject({ cursor: 7, mirror: { library: { old: { title: 'keep' } } } });
  expect(await store.read('snapshot', 'u2')).toBeNull();
});

it('uses the independent Android file when IndexedDB is unavailable', async () => {
  vi.stubGlobal('indexedDB', { open() { throw new DOMException('full', 'QuotaExceededError'); } });
  const files = new Map();
  vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
    async write({ userId, kind, value }) { files.set(`${userId}/${kind}`, value); },
    async read({ userId, kind }) { return { value: files.get(`${userId}/${kind}`) ?? null }; },
  } } });
  const store = createAccountStore();
  expect(await store.write('snapshot', 'u1', { cursor: 8, mirror: { library: { a: {} } } })).toBe(true);
  expect(await store.write('queue', 'u1', { ops: [{ opId: 'pending' }] })).toBe(true);
  const reopened = createAccountStore();
  expect(await reopened.read('snapshot', 'u1')).toMatchObject({ cursor: 8 });
  expect(await reopened.read('queue', 'u1')).toMatchObject({ ops: [{ opId: 'pending' }] });
  expect(await reopened.read('snapshot', 'u2')).toBeNull();
});

it('keeps IndexedDB usable when Android backup fails and rejects wrong-account backup records', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
    async write() { throw new Error('disk full'); },
    async read() { return { value: JSON.stringify({ userId: 'u2', cursor: 900 }) }; },
  } } });
  const store = createAccountStore();
  expect(await store.write('snapshot', 'u1', { cursor: 9, mirror: {} })).toBe(true);
  expect(await store.read('snapshot', 'u1')).toMatchObject({ userId: 'u1', cursor: 9 });
  expect(await store.read('queue', 'u1')).toBeNull();
});

// Capacitor 6 parses every JS→native message on Android's main thread, the thread that drives
// WebView touch and fling. A whole-mirror backup there stalled the reader mid-scroll (Debug APK
// report: JSONTokener 158–256ms on main). The native copy must wait for a calm moment.
function fakePage() {
  const page = new EventTarget();
  page.visibilityState = 'visible';
  return page;
}

function recordingBackup() {
  const writes = [];
  const files = new Map();
  vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
    async write({ userId, kind, value }) { writes.push({ userId, kind, value: JSON.parse(value) }); files.set(`${userId}/${kind}`, value); },
    async read({ userId, kind }) { return { value: files.get(`${userId}/${kind}`) ?? null }; },
  } } });
  return writes;
}

it('defers the Android copy while the user scrolls and sends only the latest record once calm', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const writes = recordingBackup();
    const store = createAccountStore({ page });
    for (let cursor = 1; cursor <= 3; cursor += 1) {
      page.dispatchEvent(new Event('scroll'));
      expect(await store.write('snapshot', 'u1', { cursor, mirror: {} })).toBe(true);
      await vi.advanceTimersByTimeAsync(500);
    }
    // Still scrolling: nothing crossed the bridge yet, IndexedDB already holds the latest.
    page.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(writes).toHaveLength(0);
    expect(await createAccountStore({ page }).read('snapshot', 'u1')).toMatchObject({ cursor: 3 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ userId: 'u1', kind: 'snapshot', value: { cursor: 3 } });
  } finally {
    vi.useRealTimers();
  }
});

it('flushes the deferred Android copy as soon as the app is hidden', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const writes = recordingBackup();
    const store = createAccountStore({ page });
    page.dispatchEvent(new Event('touchstart'));
    await store.write('queue', 'u1', { ops: [{ opId: 'progress' }] });
    expect(writes).toHaveLength(0);
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toMatchObject([{ kind: 'queue', value: { ops: [{ opId: 'progress' }] } }]);
  } finally {
    vi.useRealTimers();
  }
});

it('never writes to the Android file during continuous scrolling, even past the 60 s deferral', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const writes = recordingBackup();
    const store = createAccountStore({ page });
    await store.write('snapshot', 'u1', { cursor: 5, mirror: {} });
    // Two minutes of fling: a scroll event every frame-ish, short gaps (<300ms) only.
    for (let t = 0; t < 120_000; t += 250) {
      page.dispatchEvent(new Event('scroll'));
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(writes).toHaveLength(0);
    // Overdue: the first real pause (fling ended) is enough, no need for the full 1.5 s.
    await vi.advanceTimersByTimeAsync(400);
    expect(writes).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('waits while a finger rests on the screen without scrolling', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const writes = recordingBackup();
    const store = createAccountStore({ page });
    page.dispatchEvent(new Event('touchstart'));
    await store.write('queue', 'u1', { ops: [] });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(writes).toHaveLength(0);
    page.dispatchEvent(new Event('touchend'));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(700);
    expect(writes).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps an owed Android record when the bridge write fails, retrying a bounded number of times', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', new IDBFactory());
    let attempts = 0;
    let failing = 1;
    const files = new Map();
    vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
      async write({ userId, kind, value }) { attempts += 1; if (failing-- > 0) throw new Error('disk busy'); files.set(`${userId}/${kind}`, value); },
      async read({ userId, kind }) { return { value: files.get(`${userId}/${kind}`) ?? null }; },
    } } });
    const store = createAccountStore({ page });
    await store.write('snapshot', 'u1', { cursor: 6, mirror: {} });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(attempts).toBe(2);
    expect(JSON.parse(files.get('u1/snapshot'))).toMatchObject({ cursor: 6 });
    // A permanently failing file is tried NATIVE_ATTEMPTS (3) times, then left to IndexedDB.
    attempts = 0;
    failing = Infinity;
    await store.write('queue', 'u1', { ops: [] });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(attempts).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});

it('reads an owed record from memory instead of sending it across the bridge', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const writes = recordingBackup();
    const store = createAccountStore({ page });
    page.dispatchEvent(new Event('scroll'));
    await store.write('snapshot', 'u1', { cursor: 7, mirror: {} });
    expect(await store.read('snapshot', 'u1')).toMatchObject({ cursor: 7 });
    expect(writes).toHaveLength(0);
  } finally {
    vi.useRealTimers();
  }
});

it('never lets an older record overwrite a newer one in the Android file', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const pending = [];
    let file = null;
    vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
      write({ value }) { return new Promise((resolve, reject) => pending.push({ value, resolve, reject })); },
      async read() { return { value: file }; },
    } } });
    const store = createAccountStore({ page });
    await store.write('snapshot', 'u1', { cursor: 1, mirror: {} });
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    await store.write('snapshot', 'u1', { cursor: 2, mirror: {} });
    page.dispatchEvent(new Event('visibilitychange'));
    expect(pending.map((p) => JSON.parse(p.value).cursor)).toEqual([1, 2]);
    // The older write fails after the newer was sent: it must not be queued again.
    pending[0].reject(new Error('disk busy'));
    file = pending[1].value;
    pending[1].resolve();
    page.visibilityState = 'visible';
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pending).toHaveLength(2);
    expect(JSON.parse(file)).toMatchObject({ cursor: 2 });
  } finally {
    vi.useRealTimers();
  }
});

it('restores the account snapshot and queue after a sudden kill, and keeps the last calm Android copy if WebView storage is lost', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    const webview = new IDBFactory();
    vi.stubGlobal('indexedDB', webview);
    recordingBackup();
    const store = createAccountStore({ page });
    await store.write('snapshot', 'u1', { cursor: 10, mirror: { library: { a: {} } } });
    await store.write('queue', 'u1', { ops: [{ opId: 'calm' }] });
    await vi.advanceTimersByTimeAsync(2_000);
    // Reading on: newer records reach IndexedDB, the Android copy is still owed when the app is killed.
    page.dispatchEvent(new Event('scroll'));
    await store.write('snapshot', 'u1', { cursor: 11, mirror: { library: { a: {}, b: {} } } });
    await store.write('queue', 'u1', { ops: [{ opId: 'calm' }, { opId: 'latest' }] });
    // Killed: no flush, no timers. Restart with the same WebView storage.
    const restarted = createAccountStore({ page: fakePage() });
    expect(await restarted.read('snapshot', 'u1')).toMatchObject({ cursor: 11 });
    expect(await restarted.read('queue', 'u1')).toMatchObject({ ops: [{ opId: 'calm' }, { opId: 'latest' }] });
    // WebView storage wiped as well: the Android file still holds the last calm copy, never nothing.
    vi.stubGlobal('indexedDB', new IDBFactory());
    const wiped = createAccountStore({ page: fakePage() });
    expect(await wiped.read('snapshot', 'u1')).toMatchObject({ cursor: 10 });
    expect(await wiped.read('queue', 'u1')).toMatchObject({ ops: [{ opId: 'calm' }] });
  } finally {
    vi.useRealTimers();
  }
});

it('reads a deferred Android record before it crosses the bridge', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const page = fakePage();
  try {
    vi.stubGlobal('indexedDB', { open() { throw new DOMException('full', 'QuotaExceededError'); } });
    recordingBackup();
    const store = createAccountStore({ page });
    // No IndexedDB: the Android file is the only copy, so it is written now, not deferred.
    page.dispatchEvent(new Event('scroll'));
    expect(await store.write('snapshot', 'u1', { cursor: 4, mirror: {} })).toBe(true);
    expect(await createAccountStore({ page }).read('snapshot', 'u1')).toMatchObject({ cursor: 4 });
  } finally {
    vi.useRealTimers();
  }
});

// قراءة الكود (31 ديسمبر 2026): قاعدة فشلت لحظة عند الفتح كانت تعني مكتبة فارغة تُكتب فوق الكاملة
const flaky = (factory, state) => ({ open: (...a) => { if (state.down === 'throw') throw new DOMException('x', 'UnknownError'); if (state.down === 'hang') return {}; return factory.open(...a); } });
it('a library that could not be read is never overwritten: the write is refused until its content is known', async () => {
  const state = { down: null };
  vi.stubGlobal('indexedDB', flaky(new IDBFactory(), state));
  expect(await createAccountStore().write('snapshot', 'u1', { cursor: 7, mirror: { library: { all: { title: 'keep' } } } })).toBe(true);
  state.down = 'throw';
  const store = createAccountStore();
  expect(await store.read('snapshot', 'u1')).toBeNull();
  state.down = null;
  expect(await store.write('snapshot', 'u1', { cursor: 0, mirror: {} })).toBe(false);
  expect(await createAccountStore().read('snapshot', 'u1')).toMatchObject({ cursor: 7, mirror: { library: { all: { title: 'keep' } } } });
});
it('a failed read of a library that does not exist does not block saving once the database is back', async () => {
  const state = { down: 'throw' };
  vi.stubGlobal('indexedDB', flaky(new IDBFactory(), state));
  const store = createAccountStore();
  expect(await store.read('snapshot', 'new')).toBeNull();
  expect(await store.write('snapshot', 'new', { cursor: 1, mirror: {} })).toBe(false);
  state.down = null;
  expect(await store.write('snapshot', 'new', { cursor: 1, mirror: {} })).toBe(true);
});
it('a database that never answers does not hold up the app, and Android keeps saving to its own file', async () => {
  vi.stubGlobal('indexedDB', { open: () => ({}) });
  const store = createAccountStore({ waitMs: 20 });
  expect(await store.read('snapshot', 'hung')).toBeNull();
  expect(await store.write('snapshot', 'hung', { cursor: 1, mirror: {} })).toBe(false);
  const files = new Map();
  vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: { async write({ userId, value }) { files.set(userId, value); }, async read({ userId }) { return { value: files.get(userId) ?? null }; } } } });
  const phone = createAccountStore({ waitMs: 20 });
  expect(await phone.read('snapshot', 'hung')).toBeNull();
  expect(await phone.write('snapshot', 'hung', { cursor: 2, mirror: {} })).toBe(true);
  expect(await createAccountStore({ waitMs: 20 }).read('snapshot', 'hung')).toMatchObject({ cursor: 2 });
});

// ── النسخة تعبر الجسر أجزاء (1 يناير 2027): رسالة واحدة بالحساب كله كانت تُحلَّل على خيط اللمس فتقف الشاشة (45–211ms على المحاكي) ──
/** الجهة الأصلية كما في AccountBackupPlugin.kt: الملف لا يتبدّل إلا بآخر جزء، وجزء خارج ترتيبه يلغي النسخة. */
function partsBackup(slow = 0) {
  const files = new Map(), log = { parts: [], reads: 0, peeks: 0 };
  let open = null;
  vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
    async write() { throw new Error('الحساب كله في رسالة واحدة'); },
    async writePart({ userId, kind, id, index, text, last, savedAt }) {
      log.parts.push({ id, index, size: text.length, at: Date.now() });
      if (slow) await new Promise((r) => { setTimeout(r, slow); });
      if (index === 0) open = { id, next: 0, text: '' };
      if (open?.id !== id || open.next !== index) { open = null; throw new Error('out of order'); }
      open.text += text; open.next += 1;
      if (last) { files.set(`${userId}/${kind}`, { value: open.text, savedAt }); open = null; }
    },
    async peek({ userId, kind }) { log.peeks += 1; const f = files.get(`${userId}/${kind}`); return { exists: Boolean(f), savedAt: f?.savedAt ?? 0 }; },
    async read({ userId, kind }) { log.reads += 1; return { value: files.get(`${userId}/${kind}`)?.value ?? null }; },
  } } });
  return { files, log, saved: (key) => JSON.parse(files.get(key)?.value ?? 'null') };
}
const library = (n, mark = 'a') => ({ library: Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, { series_ref: `manga:${i}`, mark, title: 'عنوان طويل يملأ الصف '.repeat(4) }])) });
const timed = async (run) => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); vi.stubGlobal('indexedDB', new IDBFactory()); try { await run(); } finally { vi.useRealTimers(); } };

it('حساب كبير يعبر إلى أندرويد أجزاء صغيرة، والملف هو السجل كاملًا', () => timed(async () => {
  const { log, saved } = partsBackup(), store = createAccountStore({ page: fakePage() });
  await store.write('snapshot', 'u1', { cursor: 3, mirror: library(3000) });
  await vi.advanceTimersByTimeAsync(4_000);
  expect(saved('u1/snapshot')).toMatchObject({ userId: 'u1', cursor: 3, mirror: library(3000) });
  expect(log.parts.length).toBeGreaterThan(5);
  expect(Math.max(...log.parts.map((p) => p.size))).toBeLessThan(60_000);
}));
it('إصبع على الشاشة يوقف النسخة بين جزأين، وتكمل بعد الهدوء', () => timed(async () => {
  const page = fakePage(), { log, saved } = partsBackup(20), store = createAccountStore({ page });
  await store.write('snapshot', 'u1', { cursor: 3, mirror: library(3000) });
  await vi.advanceTimersByTimeAsync(160);
  const sent = log.parts.length;
  expect(sent).toBeGreaterThan(0);
  page.dispatchEvent(new Event('touchstart'));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(log.parts.length).toBeLessThanOrEqual(sent + 1);
  expect(saved('u1/snapshot')).toBeNull();
  page.dispatchEvent(new Event('touchend'));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(saved('u1/snapshot')).toMatchObject({ cursor: 3 });
}));
it('نسخة أحدث تصل أثناء الكتابة: لا يختلط سجلّان في ملف، والأحدث هو الباقي', () => timed(async () => {
  const page = fakePage(), { saved } = partsBackup(20), store = createAccountStore({ page });
  await store.write('snapshot', 'u1', { cursor: 1, mirror: library(3000, 'old') });
  await vi.advanceTimersByTimeAsync(160);
  await store.write('snapshot', 'u1', { cursor: 2, mirror: library(3000, 'new') });
  await vi.advanceTimersByTimeAsync(10_000);
  const row = saved('u1/snapshot');
  expect(row.cursor).toBe(2);
  expect(new Set(Object.values(row.mirror.library).map((r) => r.mark))).toEqual(new Set(['new']));
}));
it('القاعدة تعطلت والنسخة الوحيدة هي أندرويد: لا تنتظر إصبعًا على الشاشة', async () => {
  vi.stubGlobal('indexedDB', { open() { throw new DOMException('full', 'QuotaExceededError'); } });
  const page = fakePage(), { saved } = partsBackup(), store = createAccountStore({ page });
  page.dispatchEvent(new Event('touchstart'));
  expect(await store.write('snapshot', 'u1', { cursor: 5, mirror: library(1500) })).toBe(true);
  expect(saved('u1/snapshot').cursor).toBe(5);
});
it('فتح التطبيق لا يقرأ نسخة أندرويد كاملة ما دامت القاعدة أجابت بمثلها، ويقرؤها إن كانت أحدث أو لم يُعرف وقتها', async () => {
  const factory = new IDBFactory();
  vi.stubGlobal('indexedDB', factory);
  const { files, log } = partsBackup();
  expect(await createAccountStore().read('snapshot', 'u1')).toBeNull();
  expect(log.reads).toBe(0);
  const first = createAccountStore();
  await first.write('snapshot', 'u1', { cursor: 1, mirror: library(4) });
  await vi.waitFor(() => expect(files.size).toBe(1));
  expect(await createAccountStore().read('snapshot', 'u1')).toMatchObject({ cursor: 1 });
  expect(log.reads).toBe(0);
  const newer = { userId: 'u1', cursor: 2, mirror: {}, savedAt: Date.now() + 1000 };
  files.set('u1/snapshot', { value: JSON.stringify(newer), savedAt: newer.savedAt });
  expect(await createAccountStore().read('snapshot', 'u1')).toMatchObject({ cursor: 2 });
  files.set('u1/snapshot', { value: JSON.stringify({ ...newer, cursor: 3 }), savedAt: 0 });
  expect(await createAccountStore().read('snapshot', 'u1')).toMatchObject({ cursor: 3 });
  expect(log.reads).toBe(2);
  // القاعدة ضاعت كلها: نسخة أندرويد تُرجع الحساب
  vi.stubGlobal('indexedDB', new IDBFactory());
  expect(await createAccountStore().read('snapshot', 'u1')).toMatchObject({ cursor: 3 });
});
