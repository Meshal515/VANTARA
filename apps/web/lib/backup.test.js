/**
 * VANTARA Passport: الحكم بما يحصل عليه المستخدم فعلًا. الرحلة الكاملة تمر بحسابين محليين حقيقيين (createSync):
 * تصدير ثم استيراد ثم تصدير، والبيانات بعدها هي نفسها. ومعها: السلامة، والتشفير، والحدود، والتحقق، والحذف، والتواريخ،
 * ونسخة الحماية الإلزامية، والحكم لكل عملية (معلّقة أو مرفوضة لا تُعلن نجاحًا).
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_BYTES, PASSPORT_FORMAT, canonicalChapterKey, collectPassport, createSnapshotStore, encryptPassport, parsePassport,
  planRestore, restorePassport, serialize, summary,
} from './backup.js';

const ME = 'u-me';
const NOW = 1_800_000_000_000;

function fakeSync(tables = {}, { userId = ME, push = 'commit', rejectKinds = [], localMode = false } = {}) {
  const mirror = structuredClone(tables);
  const queue = [];
  const sent = [];
  const rejected = new Set();
  let n = 0;
  return {
    user: userId ? { userId } : null,
    localMode,
    rows: (t, p = () => true) => Object.values(mirror[t] ?? {}).filter(p),
    row: (t, k) => mirror[t]?.[k] ?? null,
    enqueue: (kind, payload) => { const opId = `op-${n++}`; queue.push({ opId, kind, payload }); return opId; },
    push: async () => {
      if (push === 'offline') return;
      for (const op of queue.splice(0)) (rejectKinds.includes(op.kind) ? rejected.add(op.opId) : sent.push(op));
    },
    opState: (id) => (queue.some((o) => o.opId === id) ? 'pending' : rejected.has(id) ? 'rejected' : 'committed'),
    get pendingWrites() { return queue.length; },
    queue, sent,
  };
}

const okStore = () => ({ async save() { return true; }, async latest() { return null; } });

const tables = () => ({
  library: {
    [`${ME}/w1`]: { user_id: ME, series_ref: 'w1', series_title: 'سولو', cover_url: 'https://img.example/1.jpg', source_id: 'ext.a#1', added_at: NOW - 9e8, removed: 0 },
    [`${ME}/w2`]: { user_id: ME, series_ref: 'w2', removed: 1 },
    ['other/w9']: { user_id: 'other', series_ref: 'w9', removed: 0 },
  },
  works: { w5: { series_ref: 'w5', title: 'عمل خارج المكتبة', cover_url: 'https://img.example/5.jpg' } },
  collections: { [`${ME}/favorite/w1`]: { user_id: ME, kind: 'favorite', series_ref: 'w1', position: 1, member: 1 } },
  ratings: { [`${ME}/w1`]: { user_id: ME, series_ref: 'w1', score: 9, updated_at: NOW - 5e8 } },
  progress: {
    [`${ME}/w5#n:2.1`]: { user_id: ME, chapter_key: 'w5#n:2.1', series_ref: 'w5', page: 4, ratio: 0.3, updated_at: NOW - 3e8 },
    [`${ME}/w5#n:2.0999999046325684`]: { user_id: ME, chapter_key: 'w5#n:2.0999999046325684', series_ref: 'w5', page: 10, ratio: 0.8, updated_at: NOW - 4e8 },
    [`${ME}/w5#n:2.2`]: { user_id: ME, chapter_key: 'w5#n:2.2', series_ref: 'w5', page: 1, ratio: 0.05, updated_at: NOW - 2e8 },
  },
  settings: { [ME]: { user_id: ME, data: JSON.stringify({ readerMode: 'webtoon', translateApiKey: 'sk-secret', deviceName: 'pc', pinHint: 'x' }) } },
});

afterEach(() => vi.useRealTimers());

describe('collect', () => {
  it('no secrets or account id; one row per chapter (float duplicates merged, distinct chapters kept); names for works outside the library', async () => {
    const doc = await collectPassport({ sync: fakeSync(tables()), now: () => NOW });
    const out = serialize(doc);
    expect(out).not.toContain('sk-secret');
    expect(out).not.toContain(ME);
    expect(doc.data.settings).toEqual({ readerMode: 'webtoon' });
    expect(doc.data.progress.map((p) => [p.chapterKey, p.page, p.ratio]).sort()).toEqual([['w5#n:2.1', 10, 0.8], ['w5#n:2.2', 1, 0.05]]);
    expect(doc.data.works).toEqual([{ seriesRef: 'w5', title: 'عمل خارج المكتبة', coverUrl: 'https://img.example/5.jpg', sourceId: null }]);
    expect(doc.data.library.map((x) => x.seriesRef)).toEqual(['w1']);
    expect(doc.extensionsStatus).toEqual({ included: false, reason: 'not_collected' });
    expect('latest' in doc.data).toBe(false);
  });

  it('canonical chapter keys merge only the same Float, never two chapters', () => {
    expect(canonicalChapterKey('x#n:356.1000061035156')).toBe('x#n:356.1');
    expect(canonicalChapterKey('x#n:2.0999999046325684')).toBe('x#n:2.1');
    expect(canonicalChapterKey('x#n:2.1')).toBe('x#n:2.1');
    expect(canonicalChapterKey('x#n:2.15')).toBe('x#n:2.15');
    expect(canonicalChapterKey('x#u:src:/c/1')).toBe('x#u:src:/c/1');
  });
});

describe('integrity, authenticity and limits', () => {
  it('the checksum covers data, extensions and metadata; any change is refused', async () => {
    const doc = await collectPassport({ sync: fakeSync(tables()), extensions: { format: 'vantara.extensions', native: {} }, now: () => NOW });
    expect((await parsePassport(serialize(doc))).report.integrity).toBe('verified');
    for (const tamper of [(d) => { d.extensions.native.x = 1; }, (d) => { d.exportedAt += 1; }, (d) => { d.data.library[0].title = 'x'; }]) {
      const bad = structuredClone(doc);
      tamper(bad);
      await expect(parsePassport(serialize(bad))).rejects.toMatchObject({ code: 'PASSPORT_CORRUPT' });
    }
  });

  it('v2 must carry its checksum; a valid v2 and an old v1 still restore', async () => {
    const data = { library: [{ seriesRef: 'w1', title: 'سولو' }], progress: [] };
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data))))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await expect(parsePassport(JSON.stringify({ format: PASSPORT_FORMAT, version: 2, data }))).rejects.toMatchObject({ code: 'PASSPORT_CORRUPT' });
    expect((await parsePassport(JSON.stringify({ format: PASSPORT_FORMAT, version: 2, sha256: sha, data }))).data.library).toHaveLength(1);
    const v1 = await parsePassport(JSON.stringify({ format: 'vantara.backup', version: 1, data }));
    expect(v1.report.integrity).toBe('unverified_legacy');
  });

  it('encrypted: needs the passphrase, refuses a wrong one and a tampered envelope, opens with the right one', async () => {
    const doc = await collectPassport({ sync: fakeSync(tables()), now: () => NOW });
    const enc = await encryptPassport(doc, 'correct horse');
    expect(serialize(enc)).not.toContain('سولو');
    await expect(parsePassport(serialize(enc))).rejects.toMatchObject({ code: 'PASSPORT_ENCRYPTED' });
    await expect(parsePassport(serialize(enc), 'wrong pass')).rejects.toMatchObject({ code: 'PASSPORT_BAD_PASSWORD' });
    await expect(parsePassport(serialize({ ...enc, kdf: { ...enc.kdf, iterations: 100_000 } }), 'correct horse')).rejects.toMatchObject({ code: 'PASSPORT_BAD_PASSWORD' });
    const open = await parsePassport(serialize(enc), 'correct horse');
    expect(open.report.integrity).toBe('verified_authenticated');
    expect(open.data.library[0].title).toBe('سولو');
    await expect(encryptPassport(doc, 'short')).rejects.toThrow();
  });

  it('the size limit is bytes, not characters', async () => {
    const arabic = 'ا'.repeat(Math.floor(MAX_BYTES / 2) + 10); // تحت الحد بالأحرف، فوقه بالبايت
    await expect(parsePassport(`{"x":"${arabic}"}`)).rejects.toMatchObject({ code: 'PASSPORT_TOO_LARGE' });
  });

  it('wrong structure is refused; bad rows are dropped and counted, long ids are refused not truncated', async () => {
    await expect(parsePassport(JSON.stringify({ format: 'vantara.backup', version: 1, data: { library: 'x' } }))).rejects.toMatchObject({ code: 'PASSPORT_CORRUPT' });
    const doc = await parsePassport(JSON.stringify({ format: 'vantara.backup', version: 1, data: { library: [{ seriesRef: 'w'.repeat(201) }, { seriesRef: 'ok' }, 5], ratings: [{ seriesRef: 'ok', score: 99 }] } }));
    expect(doc.data.library.map((x) => x.seriesRef)).toEqual(['ok']);
    expect(doc.report.dropped).toEqual({ library: 2, ratings: 1 });
    expect(summary(doc).dropped).toBe(3);
  });
});

describe('restore', () => {
  const parsed = async () => parsePassport(serialize(await collectPassport({ sync: fakeSync(tables()), now: () => NOW })));

  it('original dates travel with every write; what you removed is not revived; names come for works outside the library', async () => {
    const doc = await parsed();
    const target = fakeSync({ library: { [`${ME}/w1`]: { user_id: ME, series_ref: 'w1', removed: 1 } } });
    const { ops, kept } = planRestore(doc, target);
    expect(ops.find(([k]) => k === 'library.add')).toBeUndefined();
    expect(kept.removedByYou).toBe(1);
    expect(ops.filter(([k]) => k === 'progress.set').map(([, p]) => [p.chapterKey, p.at])).toEqual([['w5#n:2.1', NOW - 3e8], ['w5#n:2.2', NOW - 2e8]]);
    expect(ops.find(([k]) => k === 'work.describe')?.[1]).toMatchObject({ seriesRef: 'w5', title: 'عمل خارج المكتبة' });
  });

  it('no safety copy, no restore: nothing is written', async () => {
    const target = fakeSync({});
    await expect(restorePassport(await parsed(), target, { spaceKey: 's', snapshotStore: { save: async () => false } })).rejects.toMatchObject({ code: 'RESTORE_NO_SAFETY' });
    await expect(restorePassport(await parsed(), target, { spaceKey: null, snapshotStore: okStore() })).rejects.toMatchObject({ code: 'RESTORE_NO_SAFETY' });
    expect(target.queue).toHaveLength(0);
    expect(target.sent).toHaveLength(0);
  });

  it('offline: stops and says so; rejected writes are counted and the restore is not called a success', async () => {
    await expect(restorePassport(await parsed(), fakeSync({}, { push: 'offline' }), { spaceKey: 's', snapshotStore: okStore() })).rejects.toMatchObject({ code: 'RESTORE_OFFLINE' });
    const out = await restorePassport(await parsed(), fakeSync({}, { rejectKinds: ['progress.set'] }), { spaceKey: 's', snapshotStore: okStore() });
    expect(out.ok).toBe(false);
    expect(out.rejected).toEqual({ 'progress.set': 2 });
  });

  it('the safety copy really lands in IndexedDB and can be read back', async () => {
    const store = createSnapshotStore(indexedDB);
    const out = await restorePassport(await parsed(), fakeSync({}), { spaceKey: 'srv:me', snapshotStore: store });
    expect(out.ok).toBe(true);
    expect(JSON.parse(await store.latest('srv:me')).format).toBe(PASSPORT_FORMAT);
  });
});

describe('the whole journey on real local accounts: export → import → export gives the same data', () => {
  it('library, lists, ratings, progress, marks, positions, views, works and original dates all survive an encrypted round trip', async () => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    vi.resetModules();
    const { createSync } = await import('./sync.js');
    const backup = await import('./backup.js');
    const a = createSync({ baseUrl: '', localMode: true });
    await a.enterLocalAccount({ userId: 'local:a', username: 'a', displayName: 'أ' });
    const day = 86_400_000;
    const t0 = Date.now() - 40 * day;
    a.enqueue('library.add', { seriesRef: 'ext:solo', seriesTitle: 'سولو', coverUrl: 'https://img.example/s.jpg', sourceId: 'src#1', at: t0 }, { requireDurable: true });
    a.enqueue('favorite.set', { seriesRef: 'ext:solo', member: true }, { requireDurable: true });
    a.enqueue('rating.set', { seriesRef: 'ext:solo', score: 8 }, { requireDurable: true });
    a.enqueue('work.describe', { seriesRef: 'ext:other', title: 'عمل آخر', coverUrl: 'https://img.example/o.jpg' }, { requireDurable: true });
    a.enqueue('progress.set', { chapterKey: 'ext:other#n:3', seriesRef: 'ext:other', page: 7, ratio: 0.5, at: t0 + day }, { requireDurable: true });
    a.enqueue('chapter.markMany', { seriesRef: 'ext:solo', read: true, keys: ['ext:solo#n:1', 'ext:solo#n:2'] }, { requireDurable: true });
    a.enqueue('position.set', { mediaKey: 'anime:21#ep:4', seriesRef: 'anime:21', positionMs: 90_000, durationMs: 1_400_000, at: t0 + 2 * day }, { requireDurable: true });
    a.enqueue('view.add', { seriesRef: 'ext:solo', at: t0 + 3 * day }, { requireDurable: true });
    await a.push({ force: true });
    const first = await backup.collectPassport({ sync: a });
    const file = backup.serialize(await backup.encryptPassport(first, 'passphrase-1'));
    a.dispose();

    const b = createSync({ baseUrl: '', localMode: true });
    await b.enterLocalAccount({ userId: 'local:b', username: 'b', displayName: 'ب' });
    const out = await backup.restorePassport(await backup.parsePassport(file, 'passphrase-1'), b, { spaceKey: 'local:b', snapshotStore: backup.createSnapshotStore(indexedDB) });
    expect(out).toMatchObject({ ok: true, rejected: {} });
    expect(b.pendingWrites).toBe(0);
    const second = await backup.collectPassport({ sync: b });
    b.dispose();

    const strip = (rows, ...keys) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
    const norm = (d) => JSON.parse(backup.canonicalJson({ ...d, marks: strip(d.marks, 'updatedAt'), ratings: strip(d.ratings, 'updatedAt'), collections: strip(d.collections, 'updatedAt', 'position'), completions: strip(d.completions, 'updatedAt') }));
    expect(norm(second.data)).toEqual(norm(first.data));
    expect(second.data.library[0].addedAt).toBe(t0);
    expect(second.data.progress[0].updatedAt).toBe(t0 + day);
    expect(second.data.views[0].viewedAt).toBe(t0 + 3 * day);
    expect(second.data.positions[0].at).toBe(t0 + 2 * day);
    expect(second.data.works).toEqual([{ seriesRef: 'ext:other', title: 'عمل آخر', coverUrl: 'https://img.example/o.jpg', sourceId: null }]);
  });
});
