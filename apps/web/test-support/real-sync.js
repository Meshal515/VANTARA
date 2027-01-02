/**
 * أجهزة حقيقية على خادم حقيقي بلا شبكة: createSync نفسه يكلّم secure-index.ts على SQLite بكل الترحيلات، ولكل جهاز
 * localStorage وIndexedDB خاصان به، وشبكة تُعطَّل في النقطة المطلوبة، و«قتل بالقوة» يوقف كل كتابة لاحقة للتشغيلة.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, vi } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

globalThis.IDBKeyRange ??= IDBKeyRange;
import worker, { hashDeviceSecret } from '../../../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../../../services/sync-worker/src/test-d1.ts';
import { createAccount } from '../../../services/sync-worker/src/accounts.ts';

const tempDirs = new Set();
afterAll(() => { for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true }); tempDirs.clear(); });

const { createSqliteLatestStore } = createRequire(import.meta.url)('../../desktop/latest-store.cjs');
const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
export const BASE = 'https://srv.test';
export const SERVER_ID = 'srv-main';
const VERSION_HEADERS = { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.259' };

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const offline = () => { throw new TypeError('Failed to fetch'); };

/**
 * لكل تشغيلة localStorage وIndexedDB وشبكة لا تراها غيرها، ولو كان جهازان يعملان معًا: ما يبدأ من نداء على تطبيق يبقى
 * (بمؤقتاته ووعوده) على تخزينه هو. كان آخر من أُطلق يعطي تخزينه للاثنين، فيرسل كل جهاز طابور الآخر.
 */
const running = new AsyncLocalStorage();
function ownGlobals(own) {
  for (const name of Object.keys(own)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    if (before?.get?.perDevice) { globalThis[name] = own[name]; continue; }
    let shared = own[name];
    const get = () => { const mine = running.getStore(); return mine ? mine[name] : shared; };
    get.perDevice = true;
    Object.defineProperty(globalThis, name, { configurable: true, enumerable: true, get, set: (value) => { shared = value; } });
  }
}
const on = (own, target) => new Proxy(target, {
  get(object, name) {
    const value = Reflect.get(object, name, object);
    return typeof value === 'function' ? (...args) => running.run(own, () => value.apply(object, args)) : value;
  },
});

/** خادم حقيقي. `fault(path, init, next)` يُستدعى لكل طلب إن وُضع: يرجع ردًّا، أو يرمي، أو ينادي `next()` ليمر. */
export async function realServer(overrides = {}) {
  const t = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: PEPPER,
    ENFORCE_VERSION_GATE: '1',
    MIN_STABLE_ANDROID_VERSION: '0.0.240',
    ...overrides,
  });
  const server = { ...t, fault: null, calls: [], one: (sql, ...args) => t.db.prepare(sql).get(...args), all: (sql, ...args) => t.db.prepare(sql).all(...args) };
  server.latencyMs = 0;
  server.fetch = async (url, init = {}) => {
    const { pathname: path, origin } = new URL(String(url), BASE);
    if (origin !== BASE) return server.elsewhere?.(url, init) ?? new Response(null, { status: 404 }); // ملف من حزمة التطبيق أو موقع آخر: ليس الخادم
    server.calls.push(path);
    if (server.latencyMs) await new Promise((resolve) => { setTimeout(resolve, server.latencyMs); });
    const next = () => worker.fetch(new Request(String(url), init), t.env, { waitUntil: () => {} });
    return server.fault ? server.fault(path, init, next) : next();
  };
  server.account = async (username) => {
    const out = await createAccount(t.env, Date.now(), { username, displayName: username });
    if (!out.account) throw new Error(`account: ${JSON.stringify(out)}`);
    return out.account.userId;
  };
  return server;
}

/** جهاز معتمد لحساب أو أكثر على الخادم. */
export async function device(server, deviceId, userIds) {
  const credential = `credential-${deviceId}-at-least-32-characters`;
  const map = new Map([[`vantara.device.id:${SERVER_ID}`, deviceId], [`vantara.device.credential:${SERVER_ID}`, credential]]);
  const idb = new IDBFactory();
  const hash = await hashDeviceSecret(credential, PEPPER);
  for (const userId of userIds) {
    server.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
      .run(deviceId, userId, hash, 1, 1);
  }
  // مخزن ويندوز الحقيقي (SQLite على القرص). `bridgeMs`: كلفة عبور الجسر لكل نداء (أندرويد وويندوز) عند القياس
  const latestDir = mkdtempSync(join(tmpdir(), 'vantara-latest-'));
  // يُحذف مع انتهاء ملف الاختبار: تركه ملأ القرص بواحد وعشرين ألف مجلد (31 ديسمبر 2026)
  tempDirs.add(latestDir);
  const latestDb = createSqliteLatestStore({ dir: latestDir });
  // `eventMs`: كلفة كتابة كل حدث، والنداءات خلف بعضها كما في جسر أندرويد البطيء
  let line = Promise.resolve();
  const bridge = {
    calls: 0,
    latestStore: async (request) => {
      bridge.calls += 1;
      const input = structuredClone(request);
      const run = async () => {
        const ms = dev.bridgeMs + dev.eventMs * (input.args?.events?.length ?? 0);
        if (ms) await new Promise((resolve) => { setTimeout(resolve, ms); });
        return structuredClone(latestDb.call(input));
      };
      if (!dev.eventMs) return run();
      const mine = line.then(run);
      line = mine.catch(() => {});
      return mine;
    },
  };
  const dev = {
    map,
    idb,
    bridge,
    bridgeMs: 0,
    eventMs: 0,
    /** حذف التطبيق وإعادة تثبيته: لا يبقى إلا ما يعيده النظام (معرّف الجهاز) واعتماد جديد يُعتمد من جديد. */
    wipe() {
      for (const key of [...map.keys()]) if (!key.startsWith('vantara.device.')) map.delete(key);
      dev.wiped = (dev.wiped ?? 0) + 1;
    },
    /** كل كتابة localStorage ترمي كما يفعل المتصفح الممتلئ. */
    full: false,
    noIdb: false,
    /** تشغيلة جديدة للتطبيق على تخزين الجهاز كما هو الآن. `kill()` يوقف كل كتابة لاحقة منها. */
    async launch({ localMode = false, serverId = SERVER_ID } = {}) {
      let dead = false, busy = 0;
      const storage = {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => {
          if (dead) throw new Error('killed');
          if (dev.full) throw new DOMException('quota', 'QuotaExceededError');
          map.set(k, String(v));
        },
        removeItem: (k) => { if (!dead) map.delete(k); },
        key: (i) => [...map.keys()][i] ?? null,
        get length() { return map.size; },
      };
      const factory = dev.noIdb ? undefined : {
        open(...args) {
          const request = idb.open(...args);
          request.addEventListener('success', () => {
            const db = request.result;
            const transaction = db.transaction.bind(db);
            db.transaction = (...a) => {
              if (dead) throw new Error('killed');
              const tx = transaction(...a);
              busy += 1;
              const over = () => { busy -= 1; };
              tx.addEventListener('complete', over); tx.addEventListener('abort', over);
              return tx;
            };
          });
          return request;
        },
      };
      vi.resetModules();
      vi.doMock('../lib/config.js', async (orig) => ({ ...(await orig()), clientVersionHeaders: () => ({ ...VERSION_HEADERS }) }));
      const own = { localStorage: storage, indexedDB: factory, fetch: async (...args) => { busy += 1; try { return await server.fetch(...args); } finally { busy -= 1; } } };
      ownGlobals(own);
      delete globalThis.Capacitor;
      delete globalThis.document;
      const sync = await running.run(own, async () => {
        const { createSync } = await import('../lib/sync.js');
        const made = localMode ? createSync({ baseUrl: '', serverId: null, localMode: true }) : createSync({ baseUrl: BASE, serverId });
        await made.ready;
        return on(own, made);
      });
      return on(own, {
        sync, storage,
        /** ينتظر حتى لا يبقى طلب في الطريق ولا كتابة مفتوحة (يُقاس بدورات الحلقة لا بالزمن، فالجهاز المحمّل لا يغيّره). */
        async idle() { for (let quiet = 0; quiet < 10; quiet = busy ? 0 : quiet + 1) await new Promise((resolve) => { setImmediate(resolve); }); },
        kill() { dead = true; sync.dispose(); },
        /** المحادثات كما يربطها shell.js: المحرك والمتجر الذي تقرأ منه الشاشة. */
        async messages() {
          const [{ createConversations }, { createSyncStore }] = await Promise.all([import('../lib/conversations.js'), import('../v35/messages/store.js')]);
          const chat = createConversations({ sync });
          return { chat: on(own, chat), store: on(own, createSyncStore(sync, { engine: chat })) };
        },
        /**
         * «آخر التحديثات» كما يربطها shell.js لهذا الحساب: المخزن الدائم، والمحرك (بلا مصادر هنا ما لم تُعط)، والخط الذي
         * ترسمه الشاشة (`groups`). `sources`: ما ثبّته صاحب الجهاز.
         */
        async latest({ sources = [], /** null: مزوّدات التطبيق نفسها. */ providers = async () => [], start = true, ...options } = {}) {
          const [{ openLatestStore, pickBackend }, runnerModule, { mirrorServer }, engine, view, policy, threads] = await Promise.all([
            import('../lib/latest-store.js'), import('../lib/latest-runner.js'), import('../lib/latest-migrate.js'),
            import('../lib/update-engine.js'), import('../v35/updates-view.js'), import('../lib/source-policy.js'), import('../lib/latest-threads.js'),
          ]);
          policy.noteSourceTiers(sources);
          const account = localMode ? `local:${sync.user?.userId}` : `${serverId}:${sync.user?.userId}`;
          const store = openLatestStore({ account: `${dev.wiped ?? ''}${account}`, backend: pickBackend({ desktop: bridge }) });
          const send = (path, opts) => (sync.localMode ? Promise.resolve(null) : sync.translation(path, opts));
          let runner = null;
          const mirror = (section) => mirrorServer({ store, send, section, onEvents: (events) => runner?.announce?.(events) });
          engine.connectUpdates(send);
          engine.connectLocalTimeline({ store, ready: () => true, mirror });
          runner = start ? runnerModule.startLatestRunner({ store, account: `${dev.wiped ?? ''}${account}`, send: localMode ? null : send, providers, ...options }) : null;
          return { store, send, runner, threads, mirror, groups: (section, n = 14) => view.latestGroups(section, n), follow: (fn) => view.followWorks(fn), stop: () => runner?.stop() };
        },
      });
    },
  };
  return dev;
}

export const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
