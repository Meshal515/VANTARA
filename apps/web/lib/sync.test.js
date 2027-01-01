/**
 * اختبارات عميل المزامنة نفسه، لا قواعده وحدها.
 *
 * `queue.test.js` يثبت القواعد النقية. هذا يثبت أن العميل يطبّقها على طابور
 * حقيقي وشبكة تفشل: التراجع، والعزل، وألا يمسح إعادةُ بناء الخادم كتاباتٍ لم
 * تُرسل بعد. هذه المسارات لا تظهر في اختبار دالة نقية، وهي تمامًا حيث يضيع
 * عمل المستخدم.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** مفتاح نسخة الحساب المقصورة على خادمه (`lib/sync.js` scopedKey). */
const at = (key, userId = 'u1') => `${key}:srv:ngm-main:${userId}`;

/** `localStorage` في الذاكرة، مع سقف اختياري لمحاكاة الامتلاء. */
function fakeStorage({ failOn = null } = {}) {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (failOn && failOn(key, value)) {
        const error = new Error('QuotaExceededError');
        error.name = 'QuotaExceededError';
        throw error;
      }
      map.set(key, String(value));
    },
    removeItem: (key) => map.delete(key),
  };
}

const SIGNED_IN = { userId: 'u1', username: 'dahmi', displayName: 'دحمي' };

// كل عميل يُنشأ هنا يُوقف بعد اختباره: مؤقّت إرسال مؤجّل من اختبار سابق كان
// يعمل متأخرًا تحت الضغط ويكتب في تخزين الاختبار التالي فيفشله عشوائيًا.
const live = [];
afterEach(() => {
  while (live.length) live.pop().dispose();
});

async function loadSync({ storage, fetchImpl }) {
  globalThis.localStorage = storage;
  globalThis.fetch = fetchImpl;
  const { createSync } = await import('./sync.js');
  const sync = createSync({ baseUrl: 'https://sync.test' });
  live.push(sync);
  return sync;
}

function jsonResponse(body, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    // `Response` الحقيقي يحمل `headers` دائمًا. نموذجٌ بلا هذا يجعل أي كود
    // يقرأ ترويسةً يسقط في الاختبار وحده — وقد سقط فعلًا حين قرأنا معرّف
    // الربط، فبدا العطل في المزامنة وهو في النموذج.
    headers: { get: (name) => headers[String(name).toLowerCase()] ?? null },
    json: async () => body,
    clone: () => jsonResponse(body, status, headers),
  };
}

let storage;

beforeEach(() => {
  vi.resetModules();
  storage = fakeStorage();
  storage.setItem('vantara.token', 'token-1');
  storage.setItem('vantara.user', JSON.stringify(SIGNED_IN));
  storage.setItem('vantara.public-views.v1', '1');
});

describe('revoking a friend’s recent views', () => {
  it('clears legacy peer rows once and replays the public projection from the server', async () => {
    storage.removeItem('vantara.public-views.v1');
    storage.setItem('vantara.cursor', '42');
    storage.setItem('vantara.mirror', JSON.stringify({ work_views: {
      'u1/own': { user_id: 'u1', series_ref: 'own' },
      'friend/old': { user_id: 'friend', series_ref: 'old' },
    } }));
    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'offline' }, 503));
    const sync = await loadSync({ storage, fetchImpl });
    expect(sync.rows('work_views').map((r) => r.series_ref)).toEqual(['own']);
    // المرآة القديمة تُتبنّى بمؤشر صفري، فيُعاد سحب ما يُسمح بعرضه الآن
    await sync.pull().catch(() => {});
    const pulls = fetchImpl.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/v1/sync'));
    expect(pulls.length).toBeGreaterThan(0);
    expect(pulls.every((url) => new URL(url).searchParams.get('since') === '0')).toBe(true);
  });

  it('erases old local copies and rejects a public row delivered in the same pull', async () => {
    storage.setItem('vantara.public-views.v1', '1');
    storage.setItem('vantara.mirror', JSON.stringify({
      accounts: { u1: { user_id: 'u1' } },
      work_views: {
        'u1/own': { user_id: 'u1', series_ref: 'own' },
        'friend/old': { user_id: 'friend', series_ref: 'old' },
      },
    }));
    const fetchImpl = vi.fn(async () => jsonResponse({
      cursor: 4, more: false,
      changes: {
        public_work_views: [{ user_id: 'friend', series_ref: 'new', rev: 3 }],
        view_privacy: [{ user_id: 'friend', visible: 0, rev: 4 }],
      },
    }));
    const sync = await loadSync({ storage, fetchImpl });
    await sync.pull();
    expect(sync.rows('work_views').map((r) => r.series_ref)).toEqual(['own']);
    // لا نسخة محفوظة على الجهاز تحمل صفوف الصديق: لا المقصورة ولا العامة القديمة بعد تبنّيها
    expect(String(storage.getItem(at('vantara.mirror')))).not.toContain('friend/');
    await vi.waitFor(() => expect(String(storage.getItem('vantara.mirror'))).not.toContain('friend/'));
  });
});

describe('queue durability', () => {
  it('rejects a strict source choice past the hard queue limit without reporting success or changing saved work', async () => {
    // الرفض صار فوق السقف الصلب (5000) لا فوق 500: تحته لا يُسقط شيء ولا يُرفض شيء
    const saved = Array.from({ length: 5000 }, (_, i) => ({
      opId: `saved-work-${i}`, kind: 'usage.work',
      payload: { section: 'manga', seriesRef: `manga:${i}`, activeMs: 1000 }, at: i + 1,
    }));
    storage.setItem(at('vantara.queue'), JSON.stringify(saved));
    const sync = await loadSync({ storage, fetchImpl: vi.fn(async () => jsonResponse({ error: 'offline' }, 503)) });
    const queueBefore = storage.getItem(at('vantara.queue'));
    const choices = await import('./source-entitlement.js');
    const pkg = 'eu.kanade.tachiyomi.extension.ar.dilar';
    choices.setChoiceOwner('account:u1');
    choices.setEntitlement({ state: 'clean' });
    choices.setChoiceWriter(async fields => {
      await sync.enqueue('settings.patch', { fields }, { opId: 'capacity-source-choice', requireDurable: true });
    });
    try {
      await expect(choices.choosePackage(pkg, true)).rejects.toMatchObject({ code: 'QUEUE_CAPACITY_EXCEEDED' });
      expect(choices.entitlement().added.has(pkg)).toBe(false);
      expect(sync.rows('settings')).toEqual([]);
      expect(sync.pendingWrites).toBe(5000);
      expect(storage.getItem(at('vantara.queue'))).toBe(queueBefore);
      expect(JSON.parse(queueBefore).map(op => op.opId)).toEqual(saved.map(op => op.opId));
    } finally {
      choices.setChoiceWriter(null);
      choices.setChoiceOwner(null);
      choices.setEntitlement({ state: 'unknown' });
    }
  });

  it('rejects a quota-blocked durable source choice without publishing its selection or overwriting saved writes', async () => {
    const saved = [{ opId: 'already-saved', kind: 'view.add', payload: { seriesRef: 'saved' }, at: 1 }];
    storage.setItem(at('vantara.queue'), JSON.stringify(saved));
    const sync = await loadSync({ storage, fetchImpl: vi.fn(async () => jsonResponse({ error: 'offline' }, 503)) });
    const queueBefore = storage.getItem(at('vantara.queue'));
    const setItem = storage.setItem;
    storage.setItem = (key, value) => {
      if (key === at('vantara.queue')) throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
      setItem(key, value);
    };
    const choices = await import('./source-entitlement.js');
    const pkg = 'eu.kanade.tachiyomi.extension.ar.dilar';
    choices.setChoiceOwner('account:u1');
    choices.setEntitlement({ state: 'clean' });
    choices.setChoiceWriter(async fields => {
      await sync.enqueue('settings.patch', { fields }, { requireDurable: true });
    });
    try {
      await expect(choices.choosePackage(pkg, true)).rejects.toThrow('تعذّر حفظ');
      expect(choices.entitlement().added.has(pkg)).toBe(false);
      expect(choices.visible({ id: pkg })).toBe(false);
      expect(storage.getItem(at('vantara.queue'))).toBe(queueBefore);
      expect(sync.rows('settings')).toEqual([]);
    } finally {
      choices.setChoiceWriter(null);
      choices.setChoiceOwner(null);
      choices.setEntitlement({ state: 'unknown' });
    }
  });

  it('retains a following write and its account backup after a strict candidate was rejected', async () => {
    const { IDBFactory } = await import('fake-indexeddb');
    const previousDatabase = globalThis.indexedDB;
    globalThis.indexedDB = new IDBFactory();
    try {
      const sync = await loadSync({ storage, fetchImpl: vi.fn(async () => jsonResponse({ error: 'offline' }, 503)) });
      const setItem = storage.setItem;
      storage.setItem = (key, value) => {
        if (key === at('vantara.queue') && value.includes('rejected-source-choice')) {
          throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
        }
        setItem(key, value);
      };
      expect(() => sync.enqueue('settings.patch', { fields: { sourceChoice: true } }, {
        opId: 'rejected-source-choice', requireDurable: true,
      })).toThrow('تعذّر حفظ');
      sync.enqueue('view.add', { seriesRef: 'kept-after-rejection' }, { opId: 'following-write' });
      const { createAccountStore } = await import('./account-store.js');
      const backup = createAccountStore();
      await vi.waitFor(async () => {
        const saved = await backup.read('queue', 'srv:ngm-main:u1');
        expect(saved?.ops.map(op => op.opId)).toEqual(['following-write']);
      });
      expect(JSON.parse(storage.getItem(at('vantara.queue'))).map(op => op.opId)).toEqual(['following-write']);
      expect(sync.rows('settings')).toEqual([]);
      expect(sync.pendingWrites).toBe(1);
    } finally {
      globalThis.indexedDB = previousDatabase;
    }
  });

  it('restores queued profile colors after an offline reload and preserves a later reset', async () => {
    storage.setItem(at('vantara.mirror'), JSON.stringify({ profiles: { u1: { user_id: 'u1', background_color: '#111111', bio: 'نبذة' } } }));
    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'offline' }, 503));
    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('profile.patch', { fields: { backgroundColor: '#223344', backgroundGradient: '#445566', backgroundAngle: 90, cardColor: '#ffffff' } });
    const reloaded = await loadSync({ storage, fetchImpl });
    expect(reloaded.rows('profiles')[0]).toMatchObject({ background_color: '#223344', background_gradient: '#445566', background_angle: 90, card_color: '#ffffff', bio: 'نبذة' });
    reloaded.enqueue('profile.patch', { fields: { backgroundColor: null, backgroundGradient: null, backgroundAngle: null, cardColor: null } });
    const reset = await loadSync({ storage, fetchImpl });
    expect(reset.rows('profiles')[0]).toMatchObject({ background_color: null, background_gradient: null, background_angle: null, card_color: null, bio: 'نبذة' });
  });

  it('keeps unsent writes when the server asks for a full resync', async () => {
    // D1 استُعيدت من نسخة احتياطية فرجع عدّادها. الكود القديم كان يمسح الطابور
    // مع المرآة: كتابات المستخدم غير المرسلة تضيع لسبب لا علاقة له بها.
    storage.setItem(at('vantara.cursor'), '90');
    let syncCalls = 0;
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/sync')) {
        syncCalls += 1;
        if (syncCalls === 1) return jsonResponse({ reset: true, cursor: 0, serverRev: 3, changes: {} });
        return jsonResponse({ reset: false, cursor: 3, serverRev: 3, changes: {} });
      }
      // لا نريد إرسالًا في هذا الاختبار: نعطّل الشبكة لمسار الكتابة
      return jsonResponse({ error: 'down' }, 500);
    });

    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('chapter.complete', { chapterKey: 'c1', seriesRef: 's', ratio: 1, activeMs: 9000 });
    await sync.pull();

    expect(sync.pendingWrites).toBe(1);
    expect(JSON.parse(storage.getItem(at('vantara.queue')))).toHaveLength(1);
  });

  it('never drops a read chapter to make room in a full queue', async () => {
    // العيب القديم: الطابور الممتلئ يُسقط الأقدم. الأقدم هنا فصلٌ قُرئ فعلًا،
    // وهو تمامًا ما لا يُستعاد — بينما مئات عمليات الحالة بعده تصححها أول
    // كتابة قادمة.
    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'down' }, 500));
    const sync = await loadSync({ storage, fetchImpl });

    sync.enqueue('chapter.complete', { chapterKey: 'precious', seriesRef: 's', ratio: 1, activeMs: 9000 });
    for (let i = 0; i < 500; i += 1) {
      sync.enqueue('favorite.set', { seriesRef: `series-${i}`, member: true });
    }

    const saved = JSON.parse(storage.getItem(at('vantara.queue')));
    // لا شيء يُسقط لإفساح مكان: الفصل والمفضلات الخمسمئة كلها باقية (كانت 500 بإسقاط أقدم مفضلة)
    expect(saved).toHaveLength(501);
    expect(saved.some((op) => op.payload.chapterKey === 'precious')).toBe(true);
  });

  it('600 different offline changes all reach the server; none is silently dropped to fit the queue', async () => {
    // C2: كان الطابور يُسقط أقدم عمليات «الحالة» فوق 500. المفاتيح مختلفة، فلا كتابة لاحقة تصحح المفضلة الأولى
    let online = false;
    const landed = new Set();
    const fetchImpl = vi.fn(async (url, options) => {
      if (!online) return jsonResponse({ error: 'offline' }, 503);
      if (String(url).includes('/v1/ops')) {
        const ops = JSON.parse(options.body).ops;
        for (const op of ops) landed.add(op.payload.seriesRef);
        return jsonResponse({ applied: ops.map((op) => op.opId), skipped: [], cursor: 9 });
      }
      return jsonResponse({ reset: false, cursor: 9, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    for (let i = 0; i < 600; i += 1) sync.enqueue('favorite.set', { seriesRef: `series-${i}`, member: true });
    expect(sync.pendingWrites).toBe(600);
    online = true;
    for (let round = 0; round < 10 && sync.pendingWrites > 0; round += 1) await sync.push({ force: true });
    expect(landed.size).toBe(600);
    expect(landed.has('series-0')).toBe(true);
  });

  it('preserves the mirror and old durable queue when saving a new write exceeds quota', async () => {
    // A quota failure must retain BOTH the previous mirror and already saved
    // pending writes; the new unsaved operation stays in memory as degraded.
    let queueStorageFull = false;
    const full = fakeStorage({
      failOn: (key) => queueStorageFull && key === at('vantara.queue') && !full.map.has('__freed__'),
    });
    full.setItem('vantara.token', 'token-1');
    full.setItem('vantara.user', JSON.stringify(SIGNED_IN));
    full.setItem(at('vantara.queue'), JSON.stringify([{ opId: 'saved-one', kind: 'view.add', payload: { seriesRef: 'saved' }, at: 1 }]));
    queueStorageFull = true;
    full.setItem(at('vantara.mirror'), JSON.stringify({ library: { a: { series_ref: 'a' } } }));
    const originalRemove = full.removeItem;
    full.removeItem = (key) => {
      if (key === at('vantara.mirror')) full.map.set('__freed__', '1');
      return originalRemove(key);
    };

    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'down' }, 500));
    const sync = await loadSync({ storage: full, fetchImpl });
    sync.enqueue('usage.add', { activeMs: 60_000, day: '2026-09-17' });

    expect(full.getItem(at('vantara.mirror'))).toContain('series_ref');
    expect(sync.rows('library')).toHaveLength(1);
    expect(JSON.parse(full.getItem(at('vantara.queue'))).map((op) => op.opId)).toEqual(['saved-one']);
    expect(sync.pendingWrites).toBe(2);
    expect(sync.health().state).toBe('degraded');
  });

  it('reports degraded storage when a queued write has no durable copy', async () => {
    const full = fakeStorage({ failOn: (key) => key === at('vantara.queue') });
    full.setItem('vantara.token', 'token-1');
    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'down' }, 500));
    const sync = await loadSync({ storage: full, fetchImpl });
    sync.enqueue('usage.add', { activeMs: 1000 });
    expect(sync.health().state).toBe('degraded');
  });
});

describe('retry and backoff', () => {
  it('stops hammering a failing server and resumes when forced', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/sync')) return jsonResponse({ reset: false, cursor: 1, changes: {} });
      return jsonResponse({ error: 'boom' }, 500);
    });
    const sync = await loadSync({ storage, fetchImpl });

    const opsCalls = () => fetchImpl.mock.calls.filter((call) => String(call[0]).includes('/v1/ops')).length;

    sync.enqueue('usage.add', { activeMs: 1000 });
    await Promise.resolve();
    // التجميع: الكتابة لا تُرسل في نفس اللحظة، فتلحق بها الكتابات المتلاحقة
    expect(opsCalls()).toBe(0);

    await sync.push({ force: true });
    expect(opsCalls()).toBe(1);

    // فشل 500 يضع تراجعًا: الدورة الزمنية لا تحاول الآن
    await sync.push();
    expect(opsCalls()).toBe(1);

    // ضغطة المستخدم تتجاوز التراجع
    await sync.push({ force: true });
    expect(opsCalls()).toBe(2);
    expect(sync.pendingWrites).toBe(1);
  });

  it('keeps the write and the session intact on a 401', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'unauthorized' }, 401));
    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('chapter.complete', { chapterKey: 'c1', seriesRef: 's', ratio: 1, activeMs: 9000 });
    await sync.push({ force: true });

    // الجلسة انتهت لا العملية فسدت: لا عزل، والكتابة تنتظر جلسة جديدة
    expect(sync.quarantined).toBe(0);
    expect(sync.pendingWrites).toBe(1);
    // تغيّر مقصود (قرار المالك، 30 ديسمبر 2026: لا يخرج أحد إلا بقرار صريح): «unauthorized» بلا سبب ليس قرارًا، فالجلسة باقية
    expect(sync.signedIn).toBe(true);
  });
});

describe('the server database is down for hours (daily quota)', () => {
  it('keeps every write in the queue without quarantine, and sends them once it is back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let down = true;
      const sent = [];
      const fetchImpl = vi.fn(async (url, options = {}) => {
        if (down) return jsonResponse({ error: 'server_unavailable', reason: 'quota' }, 503);
        if (String(url).includes('/v1/ops')) {
          const ops = JSON.parse(String(options.body)).ops;
          sent.push(...ops.map((op) => op.payload.chapterKey));
          return jsonResponse({ applied: ops.map((op) => op.opId), skipped: [], cursor: 2 });
        }
        return jsonResponse({ reset: false, cursor: 2, changes: {} });
      });
      const sync = await loadSync({ storage, fetchImpl });
      for (const chapterKey of ['c1', 'c2']) sync.enqueue('chapter.complete', { chapterKey, seriesRef: 's', ratio: 1, activeMs: 9000 });
      for (let i = 0; i < 30; i += 1) { await sync.push(); vi.setSystemTime(Date.now() + 10 * 60_000); }
      expect([sync.quarantined, sync.pendingWrites, sync.signedIn]).toEqual([0, 2, true]);
      down = false;
      await sync.push();
      expect(sent).toEqual(['c1', 'c2']);
      expect([sync.quarantined, sync.pendingWrites]).toEqual([0, 0]);
    } finally { vi.useRealTimers(); }
  });
});

describe('B2 auth + B5 queue integration', () => {
  it('refreshes an expired session and resends the same queued write without quarantine', async () => {
    let opsCalls = 0;
    let sessionCalls = 0;
    const authHeaders = [];

    const fetchImpl = vi.fn(async (url, options = {}) => {
      const value = String(url);
      if (value.includes('/v1/session')) {
        sessionCalls += 1;
        const body = JSON.parse(String(options.body));
        expect(body.userId).toBe('u1');
        expect(typeof body.deviceId).toBe('string');
        expect(typeof body.deviceCredential).toBe('string');
        return jsonResponse({ token: 'token-2', user: SIGNED_IN });
      }
      if (value.includes('/v1/ops')) {
        opsCalls += 1;
        authHeaders.push(options.headers?.authorization);
        if (opsCalls === 1) return jsonResponse({ error: 'expired' }, 401);
        const ops = JSON.parse(String(options.body)).ops;
        return jsonResponse({ applied: ops.map((entry) => entry.opId), skipped: [], cursor: 2 });
      }
      if (value.includes('/v1/sync')) {
        return jsonResponse({ reset: false, cursor: 2, changes: {} });
      }
      throw new Error(`unexpected fetch: ${value}`);
    });

    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('usage.add', { activeMs: 1000 });
    await sync.push({ force: true });

    expect(sessionCalls).toBe(1);
    expect(opsCalls).toBe(2);
    expect(authHeaders).toEqual(['Bearer token-1', 'Bearer token-2']);
    expect(sync.pendingWrites).toBe(0);
    expect(sync.quarantined).toBe(0);
    expect(sync.signedIn).toBe(true);
    expect(JSON.parse(storage.getItem('vantara.session.v1:ngm-main')).token).toBe('token-2');
  });
});

describe('quarantine', () => {
  it('quarantines an op the server rejects outright', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/ops')) return jsonResponse({ error: 'bad_request' }, 400);
      return jsonResponse({ reset: false, cursor: 1, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('usage.add', { activeMs: 1000 });
    await sync.push({ force: true });

    expect(sync.quarantined).toBe(1);
    expect(sync.pendingWrites).toBe(0);
    expect(sync.health().state).toBe('blocked');
  });

  it('quarantines an op a successful response never mentions', async () => {
    // الخادم يُسقط عملية لا يستطيع تحليلها ولا يذكرها في applied. إبقاؤها في
    // الطابور يعني محاولة أبدية وكتابة معلّقة لا تنتهي.
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/ops')) return jsonResponse({ applied: [], skipped: [], cursor: 5 });
      return jsonResponse({ reset: false, cursor: 5, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('usage.add', { activeMs: 1000 });
    await sync.push({ force: true });

    expect(sync.quarantined).toBe(1);
    expect(sync.pendingWrites).toBe(0);
  });

  it('puts a quarantined op back when the user asks', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/ops')) return jsonResponse({ error: 'bad_request' }, 400);
      return jsonResponse({ reset: false, cursor: 1, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('usage.add', { activeMs: 1000 });
    await sync.push({ force: true });
    expect(sync.quarantined).toBe(1);

    const revived = sync.retryQuarantined();
    expect(revived).toBe(1);
    expect(sync.quarantined).toBe(0);
  });
});

describe('push', () => {
  it('compacts the queue before sending it', async () => {
    let sent = null;
    const fetchImpl = vi.fn(async (url, options) => {
      if (String(url).includes('/v1/ops')) {
        sent = JSON.parse(options.body).ops;
        return jsonResponse({ applied: sent.map((op) => op.opId), skipped: [], cursor: 9 });
      }
      return jsonResponse({ reset: false, cursor: 9, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });

    // ثلاث كتابات تقدم لنفس الفصل: الخادم يحتاج الأعلى منها فقط
    sync.enqueue('progress.set', { chapterKey: 'c1', seriesRef: 's', page: 4, ratio: 0.1 });
    sync.enqueue('progress.set', { chapterKey: 'c1', seriesRef: 's', page: 30, ratio: 0.9 });
    sync.enqueue('progress.set', { chapterKey: 'c1', seriesRef: 's', page: 12, ratio: 0.4 });
    await sync.push({ force: true });

    expect(sent).toHaveLength(1);
    expect(sent[0].payload).toMatchObject({ page: 30, ratio: 0.9 });
    expect(sync.pendingWrites).toBe(0);
    // The write queue is clear, but this fixture has no local account mirror.
    // Reporting fully synced here would recreate the owner's false-green APK.
    expect(sync.health().state).not.toBe('ok');
    expect(sync.health().backlog).toBe(true);
  });

  it('records the last successful sync', async () => {
    const fetchImpl = vi.fn(async (url, options) => {
      if (String(url).includes('/v1/ops')) {
        const ops = JSON.parse(options.body).ops;
        return jsonResponse({ applied: ops.map((op) => op.opId), skipped: [], cursor: 2 });
      }
      return jsonResponse({ reset: false, cursor: 2, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    sync.enqueue('usage.add', { activeMs: 1000 });
    await sync.push({ force: true });
    expect(Number(storage.getItem('vantara.lastPush'))).toBeGreaterThan(0);
  });
});

/**
 * سطح الهوية الذي يستهلكه خادم المحتوى.
 *
 * `lib/content-api.js` يقرأ الترويسة من هنا ويطلب التجديد من هنا. لو كان
 * السطح قيمةً تُقرأ مرة واحدة لأُرسلت ترويسة حسابٍ سابق بعد تبديل الحساب،
 * ولو غاب التجديد لسجّل التطبيق خروجًا في وجه القارئ في منتصف فصل.
 *
 * كُتبت في B3 على `signIn`، وأُعيد توجيهها هنا إلى عقد B2: التجديد يمرّ بإثبات
 * الجهاز. النية لم تتغيّر — التأكيد وحده تبع التنفيذ الأصحّ.
 */
describe('the identity seam the content api reads', () => {
  it('exposes the header only while signed in', async () => {
    const sync = await loadSync({ storage, fetchImpl: vi.fn(async () => jsonResponse({})) });
    expect(sync.authorizationHeader).toBe('Bearer token-1');

    sync.signOut();
    expect(sync.authorizationHeader).toBeNull();
    expect(sync.signedIn).toBe(false);
  });

  it('follows the token when it is rotated, rather than freezing at boot', async () => {
    const fetchImpl = vi.fn(async (url) =>
      String(url).includes('/v1/session')
        ? jsonResponse({ token: 'token-2', user: SIGNED_IN })
        : jsonResponse({ reset: false, cursor: 0, changes: {} }),
    );
    const sync = await loadSync({ storage, fetchImpl });
    expect(sync.authorizationHeader).toBe('Bearer token-1');

    await sync.refreshSession();
    expect(sync.authorizationHeader).toBe('Bearer token-2');
  });

  it('refreshes through device proof, and asks the reader for nothing', async () => {
    // اختيار الحساب هو الدخول: التجديد لا يعرض شاشة ولا يطلب سرًّا — لكنه
    // **يثبت الجهاز**، وهذا ما يمنع من يعرف عنوان الـWorker من انتحال حساب
    const bodies = [];
    const fetchImpl = vi.fn(async (url, options) => {
      if (String(url).includes('/v1/session')) {
        bodies.push(JSON.parse(options.body));
        return jsonResponse({ token: 'token-2', user: SIGNED_IN });
      }
      return jsonResponse({ reset: false, cursor: 0, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });

    await expect(sync.refreshSession()).resolves.toMatchObject({ token: 'token-2' });
    expect(bodies).toHaveLength(1);
    expect(bodies[0].userId).toBe('u1');
    expect(typeof bodies[0].deviceId).toBe('string');
    expect(typeof bodies[0].deviceCredential).toBe('string');
  });

  it('keeps the mirror when refreshing, since the account did not change', async () => {
    // مسح المرآة عند كل تجديد يعني شاشة فارغة كل خمس عشرة دقيقة
    storage.setItem(at('vantara.cursor'), '42');
    const fetchImpl = vi.fn(async (url) =>
      String(url).includes('/v1/session')
        ? jsonResponse({ token: 'token-2', user: SIGNED_IN })
        : jsonResponse({ reset: false, cursor: 42, changes: {} }),
    );
    const sync = await loadSync({ storage, fetchImpl });

    await sync.refreshSession();
    expect(storage.getItem(at('vantara.cursor'))).toBe('42');
  });

  it('refuses with 401 when there is no account to refresh', async () => {
    // لا يتظاهر بالنجاح: عقد B2 يرمي، و`content-api` يلتقط ويُبلّغ 401 الأصلي.
    // كان عقدي يرجع `false` بهدوء — وهو أسوأ، لأن الصامت يمرّ بلا معالجة.
    storage.removeItem('vantara.user');
    storage.removeItem('vantara.token');
    const sync = await loadSync({ storage, fetchImpl: vi.fn(async () => jsonResponse({})) });
    await expect(sync.refreshSession()).rejects.toMatchObject({ status: 401 });
  });

  it('preserves the session when renewal fails on the network', async () => {
    // عطل النقل لا يلغي الهوية؛ الدورة التالية تعيد التجديد دون لمس الكتابات.
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    });
    const sync = await loadSync({ storage, fetchImpl });
    await expect(sync.refreshSession()).rejects.toThrow('offline');
    expect(sync.signedIn).toBe(true);
    expect(sync.authorizationHeader).toBe('Bearer token-1');
  });
});

describe('adversarial session races', () => {
  it('discards an old-account pull that returns after switching accounts', async () => {
    let releasePull;
    const heldPull = new Promise((resolve) => { releasePull = resolve; });
    const accountB = { userId: 'u2', username: 'mansour', displayName: 'منصور' };
    let firstPull = true;
    const fetchImpl = vi.fn(async (url) => {
      const value = String(url);
      if (value.includes('/v1/session')) {
        return jsonResponse({ token: 'token-b', user: accountB });
      }
      if (value.includes('/v1/sync') && firstPull) {
        firstPull = false;
        await heldPull;
        return jsonResponse({
          reset: false,
          cursor: 50,
          changes: { library: [{ user_id: 'u1', series_ref: 'secret-a', rev: 50 }] },
        });
      }
      return jsonResponse({ reset: false, cursor: 0, changes: {} });
    });

    const sync = await loadSync({ storage, fetchImpl });
    const oldPull = sync.pull();
    await sync.signIn('u2');
    releasePull();
    await oldPull;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sync.user.userId).toBe('u2');
    expect(sync.rows('library')).toEqual([]);
    // سحب الحساب القديم لا يُكتب مؤشره لأي من الحسابين
    expect(storage.getItem(at('vantara.cursor'))).not.toBe('50');
    expect(storage.getItem(at('vantara.cursor', 'u2'))).not.toBe('50');
  });

  it('keeps the device credential and signed-in state when remote logout fails', async () => {
    storage.setItem('vantara.deviceCredential', 'keep-me-for-retry');
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/device/logout-all')) {
        return jsonResponse({ error: 'down' }, 503);
      }
      return jsonResponse({});
    });
    const sync = await loadSync({ storage, fetchImpl });

    await expect(sync.logoutAll()).rejects.toMatchObject({ status: 503 });
    expect(storage.getItem('vantara.deviceCredential')).toBe('keep-me-for-retry');
    expect(sync.signedIn).toBe(true);
  });
});

describe('durable native time handoff', () => {
  it('keeps a stable operation id across repeated delivery and persists only one pending credit', async () => {
    const sync = await loadSync({ storage, fetchImpl: vi.fn(async () => jsonResponse({}, 503)) });
    const payload = { section: 'anime', seriesRef: 'anime:1', activeMs: 5000 };
    sync.enqueue('usage.work', payload, { opId: 'native-time-1', requireDurable: true });
    sync.enqueue('usage.work', payload, { opId: 'native-time-1', requireDurable: true });
    const ops = JSON.parse(storage.getItem(at('vantara.queue')));
    expect(ops.filter(o => o.opId === 'native-time-1')).toHaveLength(1);
    expect(ops.find(o => o.opId === 'native-time-1').payload.activeMs).toBe(5000);
  });
});

it('waits for an in-flight time write before a second caller reads statistics', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const sync = await loadSync({ storage, fetchImpl: async (url, options) => {
    if (String(url).includes('/v1/ops')) {
      await gate;
      return jsonResponse({ applied: JSON.parse(options.body).ops.map(x => x.opId), skipped: [], cursor: 1 });
    }
    return jsonResponse({ reset: false, cursor: 1, changes: {} });
  } });
  sync.enqueue('usage.work', { section: 'anime', seriesRef: 'anime:1', activeMs: 5000 });
  const first = sync.push();
  let settled = false;
  const second = sync.push().then(() => { settled = true; });
  await Promise.resolve(); await Promise.resolve();
  const premature = settled;
  release();
  await Promise.all([first, second]);
  expect(premature).toBe(false);
  expect(sync.pendingWrites).toBe(0);
});

describe('source latest publication', () => {
  it('forwards the claimed lease token in the actual publication request', async () => {
    let sent;
    const sync = await loadSync({ storage, fetchImpl: async (url, options) => {
      expect(String(url)).toBe('https://sync.test/v1/source-latest');
      expect(options.method).toBe('POST');
      sent = JSON.parse(options.body);
      return jsonResponse({ ok: sent.leaseToken === 'claimed-token' });
    } });
    const value = { mangas: [{ title: 'Work', url: '/work' }], hasNextPage: false };
    const result = await sync.publishLatest('source.ar', value, 145_000, 'claimed-token');
    expect(result.ok).toBe(true);
    expect(sent).toEqual({ sourceId: 'source.ar', value, leaseUntil: 145_000, leaseToken: 'claimed-token' });
  });

  it('preserves tokenless publication for an older server', async () => {
    let sent;
    const sync = await loadSync({ storage, fetchImpl: async (_url, options) => {
      sent = JSON.parse(options.body);
      return jsonResponse({ ok: true });
    } });
    const value = { mangas: [], hasNextPage: false };
    expect((await sync.publishLatest('source.ar', value, 120_000)).ok).toBe(true);
    expect(sent).toEqual({ sourceId: 'source.ar', value, leaseUntil: 120_000 });
  });
});


describe('server-authoritative mirror recovery after APK 177', () => {
  it('restores 61 historical views, library, friends and Majlis from a complete staged snapshot while keeping the offline queue', async () => {
    const historic = Array.from({ length: 61 }, (_, i) => ({
      user_id: 'u1', series_ref: `work-${i}`, series_title: `Work ${i}`,
      viewed_at: 100 + i, removed: 0, rev: 100,
    }));
    storage.setItem(at('vantara.cursor'), '700');
    storage.setItem('vantara.resync.accounts', '1'); // old one-shot guard was exhausted
    storage.setItem(at('vantara.mirror'), JSON.stringify({
      work_views: { 'u1/work-0': historic[0] },
    }));
    storage.setItem(at('vantara.queue'), JSON.stringify([
      { opId: 'offline-one', kind: 'view.add', payload: { seriesRef: 'offline-work' }, at: 1 },
    ]));
    const accounts = ['u1', 'u2', 'u3'].map((user_id) => ({
      user_id, username: user_id, lifecycle: 'ACTIVE', rev: 0,
    }));
    const fetchImpl = vi.fn(async (url) => {
      const since = new URL(url).searchParams.get('since');
      if (since === '700') return jsonResponse({
        reset: false, cursor: 701, more: false,
        changes: { work_views: [historic[60]] },
      });
      if (since === '0') return jsonResponse({
        reset: false, cursor: 200, more: true,
        changes: {
          accounts,
          library: [{ user_id: 'u1', series_ref: 'work-0', added_at: 10, removed: 0, rev: 10 }],
          majlis_meta: [{ id: 'main', name: 'المجلس', rev: 12 }],
          majlis_messages: [{ id: 'msg1', sender_id: 'u2', body: 'hello', rev: 20 }],
          work_views: historic.slice(0, 30),
        },
      });
      if (since === '200') return jsonResponse({
        reset: false, cursor: 701, more: false,
        changes: { work_views: historic.slice(30) },
      });
      return jsonResponse({ reset: false, cursor: 701, more: false, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    await sync.pull();
    await vi.waitFor(() => expect(sync.rows('work_views', (r) => r.user_id === 'u1' && r.series_ref !== 'offline-work')).toHaveLength(61));
    expect(sync.rows('accounts')).toHaveLength(3);
    expect(sync.rows('library')).toHaveLength(1);
    expect(sync.rows('majlis_messages')).toHaveLength(1);
    expect(sync.rows('majlis_meta')).toHaveLength(1);
    expect(storage.getItem(at('vantara.cursor'))).toBe('701');
    expect(storage.getItem(at('vantara.queue'))).toContain('offline-one');
    expect(JSON.parse(storage.getItem('vantara.mirror.audit.v1')).userId).toBe('u1');
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes('since=0'))).toBe(true);
  });

  it('keeps the old offline mirror when a full server snapshot is unexpectedly smaller', async () => {
    storage.setItem(at('vantara.cursor'), '40');
    storage.setItem(at('vantara.mirror'), JSON.stringify({
      accounts: { u1: { user_id: 'u1', username: 'dahmi', lifecycle: 'ACTIVE' } },
      work_views: { 'u1/keep': { user_id: 'u1', series_ref: 'keep', rev: 10 } },
    }));
    const fetchImpl = vi.fn(async (url) => {
      const since = new URL(url).searchParams.get('since');
      if (since === '0') return jsonResponse({
        reset: false, cursor: 40, more: false,
        changes: { accounts: [{ user_id: 'u1', username: 'dahmi', lifecycle: 'ACTIVE', rev: 0 }] },
      });
      return jsonResponse({ reset: false, cursor: 40, more: false, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    await sync.pull();
    await vi.waitFor(() => expect(sync.health().lastError?.code).toBe('mirror_audit_shrank_work_views'));
    expect(sync.rows('work_views')).toHaveLength(1);
    expect(storage.getItem(at('vantara.cursor'))).toBe('40');
    expect(storage.getItem(at('vantara.mirror'))).toContain('keep');
    expect(storage.getItem('vantara.mirror.audit.v1')).toBeNull();
  });

  it('a pull round with no new rows does not rewrite the mirror (SY1: was 3 full saves on the main thread every 60s)', async () => {
    storage.setItem(at('vantara.cursor'), '40');
    storage.setItem(at('vantara.mirror'), JSON.stringify({ work_views: { 'u1/a': { user_id: 'u1', series_ref: 'a', rev: 40 } } }));
    const sync = await loadSync({ storage, fetchImpl: vi.fn(async () => jsonResponse({ reset: false, cursor: 40, more: false, changes: {} })) });
    await sync.pull();
    let writes = 0;
    const set = storage.setItem;
    storage.setItem = (key, value) => { if (key === at('vantara.mirror')) writes++; return set(key, value); };
    await sync.pull();
    await sync.pull();
    expect(writes).toBe(0);
    // صف جديد يُحفظ كما كان، والمؤشر بعد الحفظ
    sync.dispose();
  });

  it('never advances a persisted cursor when writing the mirror fails', async () => {
    let outOfSpace = false;
    const limited = fakeStorage({ failOn: (key) => outOfSpace && key === at('vantara.mirror') });
    limited.setItem('vantara.token', 't1');
    limited.setItem('vantara.user', JSON.stringify(SIGNED_IN));
    limited.setItem(at('vantara.cursor'), '33');
    limited.setItem('vantara.public-views.v1', '1');
    const sync = await loadSync({
      storage: limited,
      fetchImpl: vi.fn(async () => jsonResponse({
        reset: false, cursor: 99,
        changes: { work_views: [{ user_id: 'u1', series_ref: 'new', rev: 99 }] },
      })),
    });
    outOfSpace = true;
    await sync.pull();
    expect(limited.getItem(at('vantara.cursor'))).toBe('33');
    expect(sync.health().lastError).toBeTruthy();
  });
});


describe('real recovery diagnosis remains visible', () => {
  it('retains the snapshot failure code after a successful incremental poll', async () => {
    storage.setItem(at('vantara.cursor'), '30');
    storage.setItem(at('vantara.mirror'), JSON.stringify({ work_views: {
      'u1/a': { user_id: 'u1', series_ref: 'a', rev: 29 },
    } }));
    const requests = vi.fn(async (url) => {
      const since = new URL(String(url)).searchParams.get('since');
      if (since === '0') return jsonResponse({
        reset: false, cursor: 30, more: false, changes: {},
      });
      return jsonResponse({ reset: false, cursor: 30, more: false, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl: requests });
    await sync.pull();
    await vi.waitFor(() => {
      expect(sync.health().lastError?.code).toBe('mirror_audit_missing_active_owner');
    });
    // A fresh incremental request may succeed. It must not hide the previously
    // observed failure to restore the authoritative history.
    await sync.pull();
    expect(sync.health()).toMatchObject({
      state: 'degraded',
      lastError: { code: 'mirror_audit_missing_active_owner' },
    });
    expect(sync.rows('work_views')).toHaveLength(1);
  });
});


describe('migrated revision-zero snapshot continuation', () => {
  it('restores the older accounts and new work views without replaying rev zero forever', async () => {
    storage.setItem(at('vantara.cursor'), '80');
    storage.setItem(at('vantara.mirror'), JSON.stringify({ work_views: {} }));
    const legacyAccounts = ['u1', 'u2', 'u3'].map((id) => ({
      user_id: id, username: id, lifecycle: 'ACTIVE', rev: 0,
    }));
    const readings = Array.from({ length: 61 }, (_, i) => ({
      user_id: 'u1', series_ref: `work-${i}`, rev: i + 1, removed: 0,
    }));
    const fetchImpl = vi.fn(async (url) => {
      const query = new URL(String(url)).searchParams;
      if (query.get('since') === '80') return jsonResponse({
        cursor: 80, more: false, changes: {},
      });
      if (query.get('since') === '0' && query.get('afterZero') === '1') {
        return jsonResponse({
          cursor: 80, more: false,
          changes: { work_views: readings },
        });
      }
      if (query.get('since') === '0') return jsonResponse({
        cursor: 0, more: true,
        changes: { accounts: legacyAccounts },
      });
      return jsonResponse({ cursor: 80, more: false, changes: {} });
    });
    const sync = await loadSync({ storage, fetchImpl });
    await sync.pull();
    await vi.waitFor(() => expect(sync.rows('work_views')).toHaveLength(61));
    expect(sync.rows('accounts')).toHaveLength(3);
    expect(sync.health().state).toBe('ok');
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes('afterZero=1'))).toBe(true);
  });
});


describe('independent account persistence under localStorage quota', () => {
  it('commits the full historical snapshot and reopens offline even when localStorage rejects the snapshot', async () => {
    const { IDBFactory } = await import('fake-indexeddb');
    vi.stubGlobal('indexedDB', new IDBFactory());
    const limited = fakeStorage({ failOn: (key, value) => key === at('vantara.mirror') && value.includes('historic') });
    for (const [key, value] of storage.map) limited.setItem(key, value);
    limited.setItem(at('vantara.cursor'), '40');
    limited.setItem(at('vantara.mirror'), JSON.stringify({ accounts: { u1: { user_id: 'u1', lifecycle: 'ACTIVE' } } }));
    limited.setItem(at('vantara.queue'), JSON.stringify([{ opId: 'pending', kind: 'view.add', payload: { seriesRef: 'offline' }, at: 1 }]));
    const sync = await loadSync({ storage: limited, fetchImpl: async (url) => jsonResponse({
      cursor: 40, more: false,
      changes: new URL(url).searchParams.get('since') === '0' ? {
        accounts: [{ user_id: 'u1', lifecycle: 'ACTIVE' }],
        library: [{ user_id: 'u1', series_ref: 'historic' }],
      } : {},
    }) });
    await sync.pull();
    await vi.waitFor(() => expect(sync.rows('library')).toHaveLength(1));
    expect(sync.health().lastError?.code).not.toBe('mirror_audit_storage_full');
    // SY2: المرآة في IndexedDB، ونسخة localStorage المشتركة تُحذف لتحرير مساحتها للمواضع والأغلفة وسجل الدمج
    expect(limited.getItem(at('vantara.mirror'))).toBeNull();
    sync.dispose();
    const reopened = await loadSync({ storage: limited, fetchImpl: async () => { throw new Error('offline'); } });
    await reopened.pull();
    expect(reopened.rows('library')[0].series_ref).toBe('historic');
    expect(reopened.pendingWrites).toBe(1);
    vi.unstubAllGlobals();
  });
});

it('keeps the full offline mirror while a server reset snapshot is still in flight', async () => {
  storage.setItem(at('vantara.cursor'), '90');
  storage.setItem(at('vantara.mirror'), JSON.stringify({
    accounts: { u1: { user_id: 'u1', lifecycle: 'ACTIVE' } },
    library: { 'u1/old': { user_id: 'u1', series_ref: 'old' } },
  }));
  let complete;
  const sync = await loadSync({ storage, fetchImpl: async (url) => {
    if (new URL(url).searchParams.get('since') === '90') return jsonResponse({ reset: true, cursor: 0, changes: {} });
    return new Promise((resolve) => { complete = resolve; });
  } });
  const pulling = sync.pull();
  await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
  expect(sync.rows('library')).toHaveLength(1);
  expect(storage.getItem(at('vantara.mirror'))).toContain('old');
  complete(jsonResponse({ cursor: 3, more: false, changes: {
    accounts: [{ user_id: 'u1', lifecycle: 'ACTIVE' }],
    library: [{ user_id: 'u1', series_ref: 'old' }],
  } }));
  await pulling;
});

it('discards delayed backup hydration after sign-out instead of replaying another session queue', async () => {
  const completions = [];
  vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
    read({ kind }) { return new Promise((resolve) => completions.push(() => resolve({ value: JSON.stringify(
      kind === 'snapshot'
        ? { userId: 'srv:ngm-main:u1', cursor: 70, mirror: { library: { a: { series_ref: 'old-account' } } } }
        : { userId: 'srv:ngm-main:u1', ops: [{ opId: 'old-account-write', kind: 'view.add', payload: {}, at: 1 }] },
    ) }))); },
    async write() {},
  } } });
  const sync = await loadSync({ storage, fetchImpl: async () => jsonResponse({ changes: {}, cursor: 0 }) });
  sync.signOut();
  completions.forEach((complete) => complete());
  await sync.pull();
  expect(sync.user).toBeNull();
  expect(sync.pendingWrites).toBe(0);
  expect(sync.rows('library')).toEqual([]);
  expect(storage.getItem(at('vantara.cursor'))).not.toBe('70');
  vi.unstubAllGlobals();
});

it('retries a quota-blocked recovery on request while preserving the old offline copy', async () => {
  let rejectWrites = false;
  const limited = fakeStorage({ failOn: (key) => rejectWrites && key === at('vantara.mirror') });
  for (const [key, value] of storage.map) limited.setItem(key, value);
  limited.setItem(at('vantara.cursor'), '40');
  limited.setItem(at('vantara.mirror'), JSON.stringify({
    accounts: { u1: { user_id: 'u1', lifecycle: 'ACTIVE' } },
    library: { 'u1/keep': { user_id: 'u1', series_ref: 'keep' } },
  }));
  const sync = await loadSync({ storage: limited, fetchImpl: async () => jsonResponse({ cursor: 41, more: false, changes: {
    accounts: [{ user_id: 'u1', lifecycle: 'ACTIVE' }],
    library: [{ user_id: 'u1', series_ref: 'keep' }, { user_id: 'u1', series_ref: 'restored' }],
  } }) });
  rejectWrites = true;
  await sync.resync();
  expect(sync.rows('library').map((row) => row.series_ref)).toEqual(['keep']);
  expect(limited.getItem(at('vantara.mirror'))).toContain('keep');
  expect(limited.getItem(at('vantara.cursor'))).toBe('40');
  rejectWrites = false;
  await sync.resync();
  expect(sync.rows('library')).toHaveLength(2);
  expect(sync.health().state).toBe('ok');
});

it('never labels a new account delta snapshot with the previous account full-audit proof', async () => {
  storage.setItem('vantara.mirror.audit.v1', JSON.stringify({ userId: 'u1', at: Date.now() }));
  const snapshots = [];
  vi.stubGlobal('Capacitor', { Plugins: { AccountBackup: {
    async read() { return {}; },
    async write({ userId, kind, value }) { if (kind === 'snapshot') snapshots.push(JSON.parse(value)); },
  } } });
  let syncCalls = 0;
  const sync = await loadSync({ storage, fetchImpl: async (url) => {
    if (String(url).includes('/v1/session')) return jsonResponse({ token: 'token-b', user: { userId: 'u2', username: 'other' } });
    syncCalls += 1;
    if (syncCalls > 1) throw new Error('offline during full audit');
    return jsonResponse({ cursor: 7, more: false, changes: {
      accounts: [{ user_id: 'u2', lifecycle: 'ACTIVE' }],
      library: [{ user_id: 'u2', series_ref: 'delta-only' }],
    } });
  } });
  await sync.signIn('u2');
  await sync.pull();
  expect(snapshots.find((row) => row.userId === 'srv:ngm-main:u2')).toMatchObject({ auditedAt: null, cursor: 7 });
  expect(JSON.parse(storage.getItem('vantara.mirror.audit.v1')).userId).toBe('u1');
  vi.unstubAllGlobals();
});

// ANX1: عملية جديدة لا تُرسل لخادم أقدم (كان سيعزلها فتضيع)؛ الخادم يعلن ما يدعمه في /v1/sync
describe('server features', () => {
  it('learns supported ops from the sync response, keeps them, and stores playback positions apart from manga progress', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      cursor: 5, more: false, features: ['position.set'],
      changes: { playback_positions: [{ user_id: 'u1', media_key: 'anime:21#ep:3', series_ref: 'anime:21', position_ms: 600_000, duration_ms: 1_440_000, watched_at: 10, rev: 5 }] },
    }));
    const sync = await loadSync({ storage, fetchImpl });
    expect(sync.supports('position.set')).toBe(false);
    await sync.pull();
    expect(sync.supports('position.set')).toBe(true);
    expect(sync.rows('playback_positions').map((r) => r.media_key)).toEqual(['anime:21#ep:3']);
    expect(sync.rows('progress')).toEqual([]);
    expect(JSON.parse(storage.getItem('vantara.sync.features'))).toEqual(['position.set']);
  });
});

describe('durable writes on a personal server', () => {
  it('a strict write is saved for an account outside the old shared cache, and survives a restart', async () => {
    storage.setItem('vantara.session.v1:s2', JSON.stringify({ token: 'tok', user: { userId: 'u2', username: 'u2' }, savedAt: 1 }));
    globalThis.localStorage = storage;
    globalThis.fetch = vi.fn(async () => jsonResponse({ error: 'offline' }, 503));
    const { createSync } = await import('./sync.js');
    const first = createSync({ baseUrl: 'https://sync.test', serverId: 's2' });
    live.push(first);
    await first.ready?.catch?.(() => {});
    await first.enqueue('settings.patch', { fields: { a: 1 } }, { opId: 'strict-on-s2', requireDurable: true });
    expect(first.pendingWrites).toBe(1);
    expect(storage.getItem(at('vantara.queue'))).toBeNull(); // the old shared cache is never relabelled
    first.dispose?.();
    vi.resetModules();
    const again = (await import('./sync.js')).createSync({ baseUrl: 'https://sync.test', serverId: 's2' });
    live.push(again);
    await again.ready?.catch?.(() => {});
    await vi.waitFor(() => expect(again.pendingWrites).toBe(1));
  });
});

// ───── Atomic Credential Migration (طلب المالك، 4 ديسمبر) ─────
// خادم وهمي بنفس منطق /v1/session و/v1/device/rotate: يثق بصف (جهاز، اعتماد)، والترحيل يستبدله ذريًا.
function migrationServer({ trusted = ['SHARED-credential-old-0000000000001'], dropRotateResponse = 0, rotateDown = 0 } = {}) {
  const state = { trusted: new Set(trusted), rotations: [], sessions: [] };
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === '/v1/device/rotate') {
      if (rotateDown > 0) { rotateDown--; throw new TypeError('network down'); }
      state.rotations.push(body);
      let result;
      if (state.trusted.has(body.oldCredential)) { state.trusted.delete(body.oldCredential); state.trusted.add(body.newCredential); result = jsonResponse({ rotated: 1 }); }
      else if (state.trusted.has(body.newCredential)) result = jsonResponse({ rotated: 0, already: true });
      else result = jsonResponse({ error: 'old_untrusted' }, 401);
      if (dropRotateResponse > 0) { dropRotateResponse--; throw new TypeError('closed before the response'); }
      return result;
    }
    if (path === '/v1/session') {
      state.sessions.push(body.deviceCredential);
      return state.trusted.has(body.deviceCredential)
        ? jsonResponse({ token: 'tok', user: { userId: body.userId, username: body.userId } })
        : jsonResponse({ error: 'device_untrusted' }, 401);
    }
    return jsonResponse({ error: 'offline' }, 503);
  });
  return { state, fetchImpl };
}
const SHARED = 'SHARED-credential-old-0000000000001';
async function start(serverId, fetchImpl, base = 'https://sync.test') {
  globalThis.localStorage = storage;
  globalThis.fetch = fetchImpl;
  vi.resetModules();
  const { createSync } = await import('./sync.js');
  const sync = createSync({ baseUrl: base, serverId });
  live.push(sync);
  return sync;
}
function legacyDevice(servers) {
  storage.setItem('vantara.device.id', 'device-0000-0001');
  storage.setItem('vantara.device.credential', SHARED);
  storage.setItem('vantara.servers.v1', JSON.stringify(servers));
}

describe('atomic credential migration', () => {
  it('the owner case: a pre-split server with a stray new credential migrates, signs in, and the shared credential retires', async () => {
    legacyDevice([{ id: 'owner-srv', url: 'https://sync.test' }]);
    storage.setItem('vantara.device.credential:owner-srv', 'stray-credential-the-server-never-saw-01');
    const { state, fetchImpl } = migrationServer();
    const sync = await start('owner-srv', fetchImpl);
    await sync.signIn('owner');
    expect(sync.user?.userId).toBe('owner');
    expect(state.rotations).toHaveLength(1);
    const own = storage.getItem('vantara.device.credential:owner-srv');
    expect(own).toBe(state.rotations[0].newCredential);
    expect(state.trusted.has(own)).toBe(true);
    expect(state.trusted.has(SHARED)).toBe(false);
    expect(storage.getItem('vantara.device.credential')).toBeNull(); // compatibility path removed
    expect(state.sessions.at(-1)).toBe(own);
  });

  it('a network failure leaves the migration pending; the session still works on the old credential; the next start finishes with the same new credential', async () => {
    legacyDevice([{ id: 'srv', url: 'https://sync.test' }]);
    const { state, fetchImpl } = migrationServer({ rotateDown: 1 });
    const first = await start('srv', fetchImpl);
    await first.signIn('u1');
    expect(state.sessions.at(-1)).toBe(SHARED);
    const pending = JSON.parse(storage.getItem('vantara.device.rotation.v1:https://sync.test'));
    expect(pending.state).toBe('rotating');
    first.dispose?.();
    const again = await start('srv', fetchImpl);
    await again.signIn('u1');
    expect(state.rotations.at(-1).newCredential).toBe(pending.next);
    expect(storage.getItem('vantara.device.credential:srv')).toBe(pending.next);
    expect(state.sessions.at(-1)).toBe(pending.next);
  });

  it('the app closing after the server applied the rotation but before the reply: the retry is answered already done', async () => {
    legacyDevice([{ id: 'srv', url: 'https://sync.test' }]);
    const { state, fetchImpl } = migrationServer({ dropRotateResponse: 1 });
    const first = await start('srv', fetchImpl);
    await first.signIn('u1').catch(() => {}); // the server already moved to the new credential
    const pending = JSON.parse(storage.getItem('vantara.device.rotation.v1:https://sync.test'));
    first.dispose?.();
    const again = await start('srv', fetchImpl);
    await again.signIn('u1');
    expect(again.user?.userId).toBe('u1');
    expect(storage.getItem('vantara.device.credential:srv')).toBe(pending.next);
    expect(state.trusted.has(pending.next)).toBe(true);
  });

  it('several servers each get their own credential; the shared one is kept until the last migrates', async () => {
    legacyDevice([{ id: 'a', url: 'https://a.test' }, { id: 'b', url: 'https://b.test' }]);
    const A = migrationServer();
    const B = migrationServer();
    const a = await start('a', A.fetchImpl, 'https://a.test');
    await a.signIn('u1');
    expect(storage.getItem('vantara.device.credential')).toBe(SHARED);
    a.dispose?.();
    const b = await start('b', B.fetchImpl, 'https://b.test');
    await b.signIn('u1');
    const ownA = storage.getItem('vantara.device.credential:a'), ownB = storage.getItem('vantara.device.credential:b');
    expect(ownA).toBeTruthy(); expect(ownB).toBeTruthy(); expect(ownA).not.toBe(ownB);
    expect(storage.getItem('vantara.device.credential')).toBeNull();
  });

  it('a server that never trusted the old credential gets no further use of it, and signing in there needs authorized re-trust', async () => {
    legacyDevice([{ id: 'srv', url: 'https://sync.test' }]);
    const { state, fetchImpl } = migrationServer({ trusted: [] });
    const sync = await start('srv', fetchImpl);
    await expect(sync.signIn('u1')).rejects.toMatchObject({ code: 'device_untrusted' });
    // last legacy server resolved: the shared credential and the migration record are gone, nothing retries it
    expect(storage.getItem('vantara.device.credential')).toBeNull();
    expect(storage.getItem('vantara.device.legacyOrigins.v1')).toBe('[]');
    expect(state.sessions.at(-1)).not.toBe(SHARED);
    expect(state.rotations).toHaveLength(1);
  });

  it('a server added after the freeze never receives the shared credential, not even in a migration request', async () => {
    legacyDevice([{ id: 'old', url: 'https://old.test' }]);
    const first = await start('old', migrationServer({ rotateDown: 1 }).fetchImpl, 'https://old.test');
    first.dispose?.();
    storage.setItem('vantara.servers.v1', JSON.stringify([{ id: 'old', url: 'https://old.test' }, { id: 'new', url: 'https://new.test' }]));
    const N = migrationServer({ trusted: [] });
    const fresh = await start('new', N.fetchImpl, 'https://new.test');
    await fresh.signIn('u1').catch(() => {});
    expect(N.state.rotations).toHaveLength(0);
    expect(N.state.sessions).not.toContain(SHARED);
  });
});

describe('credential migration against a server that does not know /v1/device/rotate yet', () => {
  it('the owner is not locked out: the session goes with the old credential that server trusts, and migration waits', async () => {
    legacyDevice([{ id: 'owner-srv', url: 'https://sync.test' }]);
    storage.setItem('vantara.device.credential:owner-srv', 'stray-credential-the-server-never-saw-01');
    const sessions = [];
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const path = new URL(String(url)).pathname;
      const body = init.body ? JSON.parse(init.body) : {};
      if (path === '/v1/device/rotate') return jsonResponse({ error: 'unauthorized' }, 401); // older server: no such route
      if (path === '/v1/session') { sessions.push(body.deviceCredential); return body.deviceCredential === SHARED ? jsonResponse({ token: 'tok', user: { userId: 'owner', username: 'owner' } }) : jsonResponse({ error: 'device_untrusted' }, 401); }
      return jsonResponse({ error: 'offline' }, 503);
    });
    const sync = await start('owner-srv', fetchImpl);
    await sync.signIn('owner');
    expect(sync.user?.userId).toBe('owner');
    expect(sessions).toEqual(['stray-credential-the-server-never-saw-01', SHARED]);
    expect(storage.getItem('vantara.device.credential')).toBe(SHARED); // migration still pending, nothing retired
    expect(JSON.parse(storage.getItem('vantara.device.rotation.v1:https://sync.test')).state).toBe('rotating');
  });
});

// ───── نسختان على جوال واحد (Stable و«VANTARA اختبار»): مفتاح توقيع واحد = ANDROID_ID واحد (حادثة 4 ديسمبر) ─────
// الخادم يحفظ اعتمادًا واحدًا لكل (جهاز، حساب). بمعرّف مشترك كانت كل نسخة تُسقط ثقة الأخرى.
describe('two apps on one phone do not share a device identity', () => {
  const ANDROID_SHARED = '0123456789abcdef';
  function rowServer() {
    const rows = new Map(); // `${deviceId}|${userId}` -> credential (صف trusted_devices)
    const fetchImpl = vi.fn(async (url, init = {}) => {
      const path = new URL(String(url)).pathname;
      const body = init.body ? JSON.parse(init.body) : {};
      if (path === '/v1/session') {
        const key = `${body.deviceId}|${body.userId}`;
        if (body.pin === '1234') rows.set(key, body.deviceCredential); // إثبات صاحب الحساب يستبدل الصف (ON CONFLICT)
        return rows.get(key) === body.deviceCredential
          ? jsonResponse({ token: 'tok', user: { userId: body.userId, username: body.userId } })
          : jsonResponse({ error: 'device_untrusted' }, 401);
      }
      return jsonResponse({ error: 'offline' }, 503);
    });
    return { rows, fetchImpl };
  }
  // تخزين كل تطبيق منفصل، والأصلي يعطي ما يعطيه SystemUiPlugin.deviceId لحزمته
  async function app(store, fetchImpl, native) {
    globalThis.localStorage = store;
    globalThis.fetch = fetchImpl;
    globalThis.Capacitor = { Plugins: { SystemUi: { deviceId: async () => native } } };
    vi.resetModules();
    const { createSync } = await import('./sync.js');
    const sync = createSync({ baseUrl: 'https://sync.test', serverId: 'ngm-main' });
    live.push(sync);
    return sync;
  }
  const STABLE = { identifier: ANDROID_SHARED };
  const DEBUG = { identifier: 'fedcba9876543210', shared: ANDROID_SHARED };
  afterEach(() => { delete globalThis.Capacitor; });

  it('the debug app proving its PIN no longer locks the stable app out of the same account', async () => {
    const { rows, fetchImpl } = rowServer();
    const stableStore = fakeStorage();
    const debugStore = fakeStorage();
    const stable = await app(stableStore, fetchImpl, STABLE);
    await stable.signIn('owner', { pin: '1234' });
    const debug = await app(debugStore, fetchImpl, DEBUG);
    await debug.signIn('owner', { pin: '1234' });
    // تثبيت جديد: معرّف خاص بهذا الخادم لكل نسخة (5 ديسمبر 2026)، فلا يشتركان في هوية ولو تشاركا ANDROID_ID
    expect(new Set([...rows.keys()].map((k) => k.split('|')[0])).size).toBe(2);
    expect(rows.size).toBe(2);
    const again = await app(stableStore, fetchImpl, STABLE);
    await again.signIn('owner');
    expect(again.user?.userId).toBe('owner');
  });

  it('a debug install that already holds the shared id moves to its own id once; stable keeps the shared id', async () => {
    const { rows, fetchImpl } = rowServer();
    const debugStore = fakeStorage();
    debugStore.setItem('vantara.device.id', `android:${ANDROID_SHARED}`);
    debugStore.setItem('vantara.device.credential', 'debug-credential-0000000000000000001');
    rows.set(`android:${ANDROID_SHARED}|owner`, 'stable-credential-000000000000000001');
    const debug = await app(debugStore, fetchImpl, DEBUG);
    await debug.signIn('owner', { pin: '1234' });
    expect(debugStore.getItem('vantara.device.id')).toBe('android:fedcba9876543210');
    expect(rows.get(`android:${ANDROID_SHARED}|owner`)).toBe('stable-credential-000000000000000001'); // Stable untouched
    const stableStore = fakeStorage();
    stableStore.setItem('vantara.device.id', `android:${ANDROID_SHARED}`);
    stableStore.setItem('vantara.device.credential', 'stable-credential-000000000000000001');
    const stable = await app(stableStore, fetchImpl, STABLE);
    await stable.signIn('owner');
    expect(stable.user?.userId).toBe('owner');
    expect(stableStore.getItem('vantara.device.id')).toBe(`android:${ANDROID_SHARED}`);
  });
});

// ───── الحساب المحلي يحفظ بياناته كلها (4 ديسمبر 2026) ─────
// كان الطابور قاعدة بيانات الحساب المحلي، وسقفه 500 عملية: أضاف 600 عمل فبقي 500 وحُذفت أقدم 100 بصمت.
describe('a local account keeps all its data', () => {
  it('600 library adds survive, and survive a restart', async () => {
    await import('fake-indexeddb/auto');
    globalThis.localStorage = storage;
    let { createSync } = await import('./sync.js');
    let sync = createSync({ baseUrl: '', localMode: true });
    live.push(sync);
    await sync.enterLocalAccount({ userId: 'local:keep-all', username: 'keep', displayName: 'محلي' });
    for (let i = 0; i < 600; i++) {
      sync.enqueue('library.add', { seriesRef: `ext:keep-${i}`, seriesTitle: `عمل ${i}` }, { requireDurable: true });
      if (i % 100 === 99) await sync.push({ force: true });
    }
    await sync.push({ force: true });
    expect(sync.rows('library', (r) => !Number(r.removed))).toHaveLength(600);
    expect(sync.pendingWrites).toBe(0);
    sync.dispose();
    vi.resetModules();
    ({ createSync } = await import('./sync.js'));
    sync = createSync({ baseUrl: '', localMode: true });
    live.push(sync);
    await sync.enterLocalAccount({ userId: 'local:keep-all', username: 'keep', displayName: 'محلي' });
    expect(sync.rows('library', (r) => !Number(r.removed))).toHaveLength(600);
    expect(sync.rows('library', (r) => r.series_ref === 'ext:keep-0')[0]?.series_title).toBe('عمل 0');
  });
});

describe('a local account keeps reading progress and watch positions', () => {
  it('progress survives a restart, never goes back, and keeps its original time; the newest watch position wins', async () => {
    await import('fake-indexeddb/auto');
    globalThis.localStorage = storage;
    let { createSync } = await import('./sync.js');
    let sync = createSync({ baseUrl: '', localMode: true });
    live.push(sync);
    await sync.enterLocalAccount({ userId: 'local:reader', username: 'reader', displayName: 'قارئ' });
    const at = Date.now() - 86_400_000 * 30;
    sync.enqueue('progress.set', { chapterKey: 'ext:w#n:5', seriesRef: 'ext:w', page: 12, ratio: 0.6, at }, { requireDurable: true });
    sync.enqueue('progress.set', { chapterKey: 'ext:w#n:5', seriesRef: 'ext:w', page: 3, ratio: 0.1 }, { requireDurable: true }); // لا يرجع
    sync.enqueue('position.set', { mediaKey: 'anime:21#ep:3', seriesRef: 'anime:21', positionMs: 60_000, durationMs: 1_400_000, at: at + 10 }, { requireDurable: true });
    sync.enqueue('position.set', { mediaKey: 'anime:21#ep:3', seriesRef: 'anime:21', positionMs: 5_000, durationMs: 1_400_000, at: at + 5 }, { requireDurable: true }); // أقدم
    await sync.push({ force: true });
    expect(sync.pendingWrites).toBe(0);
    sync.dispose();
    vi.resetModules();
    ({ createSync } = await import('./sync.js'));
    sync = createSync({ baseUrl: '', localMode: true });
    live.push(sync);
    await sync.enterLocalAccount({ userId: 'local:reader', username: 'reader', displayName: 'قارئ' });
    const progress = sync.rows('progress', (r) => r.chapter_key === 'ext:w#n:5')[0];
    expect(progress).toMatchObject({ page: 12, ratio: 0.6, updated_at: at });
    expect(sync.rows('playback_positions', (r) => r.media_key === 'anime:21#ep:3')[0]).toMatchObject({ position_ms: 60_000, watched_at: at + 10 });
  });
});

// الجذر خلف تذبذب journeys.test «عضوية أنهاها المالك»: pull() أثناء سحب جارٍ كان يرجع فورًا (pullAgain فقط)،
// فـ`await sync.pull()` لا يضمن سحبًا بدأ بعد النداء؛ الحالة التي يطلبها النداء (إنهاء العضوية، صفوف جديدة)
// تصل بعد أن يكمل المنادي. تحت حمل CI يتداخل السحب الخلفي أكثر فيفشل الاختبار مرة من مرتين.
it('a pull awaited while another is in flight resolves only after a pull that started after it', async () => {
  let releaseFirst;
  let requests = 0;
  let changed = false; // الخادم تغيّر بعد بدء السحب الخلفي (المالك أنهى العضوية مثلًا)
  const sync = await loadSync({ storage, fetchImpl: async (url) => {
    if (!String(url).includes('/v1/sync')) return jsonResponse({});
    requests += 1;
    const answer = () => jsonResponse({ cursor: 10 + requests, more: false, changes: { library: [{ user_id: 'u1', series_ref: changed ? 'after' : 'before' }] } });
    if (requests === 1) return new Promise((resolve) => { releaseFirst = () => resolve(answer()); });
    return answer();
  } });
  const background = sync.pull();
  await vi.waitFor(() => expect(releaseFirst).toBeTypeOf('function'));
  changed = true;
  let done = false;
  const awaited = sync.pull().then(() => { done = true; });
  await Promise.resolve(); await Promise.resolve();
  expect(done).toBe(false); // كان يرجع هنا فورًا قبل أي سحب يرى التغيير
  releaseFirst();
  await background;
  await awaited;
  expect(requests).toBeGreaterThanOrEqual(2);
  expect(sync.rows('library').map((r) => r.series_ref)).toContain('after');
});

// قراءة الكود (1 يناير 2027): كل قلب وكل علامة كانا يمحوان كل الجداول المبنية ثلاث مرات، والسحب الفارغ كذلك
describe('what changed is rebuilt, and nothing else', () => {
  const base = {
    accounts: [{ user_id: 'u1', username: 'dahmi', lifecycle: 'ACTIVE' }, { user_id: 'f', username: 'f', lifecycle: 'ACTIVE' }],
    profiles: [{ user_id: 'u1' }, { user_id: 'f' }],
    works: [{ series_ref: 'manga:1', title: 'One' }],
  };
  const seeded = async (changes = () => ({})) => {
    let rev = 50, first = true;
    const sync = await loadSync({ storage, fetchImpl: vi.fn(async (url) => {
      if (!String(url).includes('/v1/sync')) return jsonResponse({ error: 'offline' }, 503);
      const whole = first || new URL(url).searchParams.get('since') === '0';
      first = false;
      return jsonResponse({ cursor: whole ? rev : ++rev, more: false, changes: whole ? base : changes() });
    }) });
    await sync.pull();
    for (const table of ['accounts', 'profiles', 'works', 'library']) sync.rows(table);
    expect(sync.rows('works').map((r) => r.title)).toContain('One');
    return sync;
  };
  it('a library add shows at once and leaves the other tables as they were built', async () => {
    const sync = await seeded(), works = sync.snapshot().get('works');
    expect(sync.rows('library').map((r) => r.series_ref)).not.toContain('manga:1');
    await sync.enqueue('library.add', { seriesRef: 'manga:1' });
    expect(sync.rows('library').map((r) => r.series_ref)).toContain('manga:1');
    expect(sync.snapshot().get('works')).toBe(works);
  });
  it('an empty pull rebuilds nothing', async () => {
    const sync = await seeded();
    await sync.pull();
    const built = sync.snapshot();
    await sync.pull();
    expect(sync.snapshot()).toBe(built);
  });
  it('a pull that changes a table shows it, and a deleted account takes its profile with it', async () => {
    let now = {};
    const sync = await seeded(() => now);
    await sync.pull();
    now = { works: [{ series_ref: 'manga:2', title: 'Two' }] };
    await sync.pull();
    expect(sync.rows('works').map((r) => r.title)).toEqual(expect.arrayContaining(['One', 'Two']));
    now = { accounts: [{ user_id: 'f', username: 'f', lifecycle: 'PENDING_DELETE', deleted_at: 1 }] };
    await sync.pull();
    for (const table of ['accounts', 'profiles']) { const who = sync.rows(table).map((r) => r.user_id); expect(who).toContain('u1'); expect(who).not.toContain('f'); }
  });
});
