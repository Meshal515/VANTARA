import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createIndexedDbBackend, openLatestStore, pickBackend } from './latest-store.js';
import { MAX_CARRY, createLatestEngine } from './latest-engine.js';
import { latestAllowed, latestIdentity, startLatestRunner } from './latest-runner.js';
import { pullSignals, recordLocalEvents, restoreBackup } from './latest-threads.js';
import { migrateLatest } from './latest-migrate.js';
import { fieldFor, planSync } from './extension-sync.js';
import { adultSource } from './adult-filter.js';
import { MIXED, _resetSourceTiers, isEnrichOnlySource, isLatestSafeSource, noteSourceTiers, searchable, sourceTier, tierOf } from './source-policy.js';
import { connectLocalTimeline } from './update-engine.js';
import { groupEvents, latestGroups, mountTimeline, followWorks } from '../v35/updates-view.js';
import { orderUserSources } from '../v35/latest-hub.js';
import { isNonLatestSource, mangaProviders } from '../addons/latest-providers.js';
import { createNativeCatalog } from '../addons/native-catalog.js';
import { normalizeTitle } from './catalog.js';

let seq = 0;
const makeStore = () => openLatestStore({ account: `stab-${++seq}`, backend: createIndexedDbBackend(indexedDB) });
const readRepo = (rel) => readFileSync(fileURLToPath(new URL(`../../../${rel}`, import.meta.url)), 'utf8');

beforeEach(() => {
  _resetSourceTiers();
});

describe('THE GREAT STABILIZATION — Behavioral & Integration Verification', () => {
  it('#17 Streaming Enrichment: enriches fast source chapters before slow source finishes latest(1)', async () => {
    const store = makeStore();
    const order = [];
    let releaseSlow;
    const slowGate = new Promise((r) => { releaseSlow = r; });

    const fast = {
      key: 'eu.kanade.tachiyomi.extension.ar.fast#1',
      section: 'manga',
      host: 'fast.example',
      latest: async () => {
        order.push('fast:latest');
        return { items: [{ ref: { id: 'm1' }, title: 'Solo Leveling', url: '/m1', cover: 'https://fast/c1.jpg' }] };
      },
      units: async () => {
        order.push('fast:units');
        releaseSlow();
        return [{ number: 201, season: null, publishedAt: 1000 }];
      },
    };
    const slow = {
      key: 'eu.kanade.tachiyomi.extension.ar.slow#2',
      section: 'manga',
      host: 'slow.example',
      latest: async () => {
        await slowGate;
        order.push('slow:latest');
        return { items: [{ ref: { id: 'm2' }, title: 'One Piece', url: '/m2', cover: 'https://slow/c2.jpg' }] };
      },
      units: async () => {
        order.push('slow:units');
        return [{ number: 1120, season: null, publishedAt: 1000 }];
      },
    };

    const engine = createLatestEngine({
      store,
      providers: async () => [fast, slow],
      identify: async (_p, item) => `ext:${normalizeTitle(item.title)}`,
      seedOnEmpty: true,
      now: () => 5000,
    });
    const stats = await engine.runCycle({ mode: 'boot' });
    expect(stats.events).toBeGreaterThanOrEqual(2);
    expect(order.indexOf('fast:units')).toBeGreaterThan(-1);
    expect(order.indexOf('fast:units')).toBeLessThan(order.indexOf('slow:latest'));
  });

  it('#27 Fallback on failure: failing units() on Source A does not poison seen for Source B', async () => {
    const store = makeStore();
    const srcA = {
      key: 'eu.kanade.tachiyomi.extension.ar.a#1',
      section: 'manga',
      host: 'a.example',
      latest: async () => ({ items: [{ ref: { id: 'a1' }, title: 'Shared Work', url: '/shared', cover: null }] }),
      units: vi.fn(async () => { throw new Error('temporary 503'); }),
    };
    const srcB = {
      key: 'eu.kanade.tachiyomi.extension.ar.b#2',
      section: 'manga',
      host: 'b.example',
      latest: async () => ({ items: [{ ref: { id: 'b1' }, title: 'Shared Work', url: '/shared-b', cover: null }] }),
      units: vi.fn(async () => [{ number: 55, season: null, publishedAt: 2000 }]),
    };

    const engine = createLatestEngine({
      store,
      providers: async () => [srcA, srcB],
      identify: async (_p, item) => `ext:${normalizeTitle(item.title)}`,
      seedOnEmpty: true,
      concurrency: 1,
      now: () => 5000,
    });
    const stats = await engine.runCycle({ mode: 'boot' });
    expect(srcA.units).toHaveBeenCalledTimes(1);
    expect(srcB.units).toHaveBeenCalledTimes(1);
    expect(stats.events).toBe(1);
  });

  it('#16 Old accounts with marks but zero events still produce initial seeded updates', async () => {
    const store = makeStore();
    await store.putMarks([{ work: 'ext:tower of god', section: 'manga', season: null, number: 620, baselineAt: 100, updatedAt: 100 }]);
    await store.putSourceMarks([{ work: 'ext:tower of god', sourceId: 'eu.kanade.tachiyomi.extension.ar.s1#1', season: null, number: 620, updatedAt: 100 }]);

    const src = {
      key: 'eu.kanade.tachiyomi.extension.ar.s1#1',
      section: 'manga',
      host: 's1.example',
      latest: async () => ({ items: [{ ref: { id: 'tog' }, title: 'Tower of God', url: '/tog', cover: null }] }),
      units: async () => [{ number: 620, season: null, publishedAt: 1500 }],
    };
    const engine = createLatestEngine({
      store,
      providers: async () => [src],
      identify: async (_p, item) => `ext:${normalizeTitle(item.title)}`,
      seedOnEmpty: true,
      now: () => 5000,
    });
    const stats = await engine.runCycle({ mode: 'boot' });
    expect(stats.events).toBe(1);
    const tl = await store.timeline('manga', { limit: 10 });
    expect(tl.events.map((e) => e.work)).toContain('ext:tower of god');
    expect(tl.events[0].observedAdvance).toBe(false);
  });

  it('#15 Unsupported Latest sources are classified distinctly and skipped on subsequent auto/boot cycles', async () => {
    const store = makeStore();
    const unsupportedSrc = {
      key: 'eu.kanade.tachiyomi.extension.ar.nolatest#1',
      section: 'manga',
      host: 'nolatest.example',
      latest: vi.fn(async () => {
        throw Object.assign(new Error('هذا المصدر لا يدعم آخر التحديثات'), { code: 'CAPABILITY_UNSUPPORTED' });
      }),
      units: async () => [],
    };
    const engine = createLatestEngine({
      store,
      providers: async () => [unsupportedSrc],
      identify: async () => null,
      now: () => 10_000,
    });
    await engine.runCycle({ mode: 'boot' });
    expect(unsupportedSrc.latest).toHaveBeenCalledTimes(1);
    const profiles = await store.getMeta('engine.profiles');
    expect(profiles[unsupportedSrc.key].unsupportedLatest).toBe(true);
    expect(profiles[unsupportedSrc.key].lastStatus).toBe('unsupported');

    await engine.runCycle({ mode: 'auto', dueOnly: false });
    expect(unsupportedSrc.latest).toHaveBeenCalledTimes(1);
  });

  it('#11 & #15 Non-latest sources (Alkhariqun, Duskoryvile, EShadow, supportsLatest:false) excluded from mangaProviders only', () => {
    const list = mangaProviders({
      engine: { latest: async () => ({ mangas: [] }), chapters: async () => [] },
      sources: [
        { id: 'eu.kanade.tachiyomi.extension.ar.teamx#1', label: 'Team X', lang: 'ar', warning: 'SAFE', user: true, supportsLatest: true },
        { id: 'eu.kanade.tachiyomi.extension.ar.alkhariqun#2', label: 'Alkhariqun', lang: 'ar', warning: 'SAFE', user: true },
        { id: 'eu.kanade.tachiyomi.extension.ar.duskoryvile#3', label: 'Duskoryvile', lang: 'ar', warning: 'SAFE', user: true },
        { id: 'eu.kanade.tachiyomi.extension.ar.eshadow#4', label: 'EShadow', lang: 'ar', warning: 'SAFE', user: true },
        { id: 'eu.kanade.tachiyomi.extension.ar.custom#5', label: 'Custom', lang: 'ar', warning: 'SAFE', user: true, supportsLatest: false },
      ],
    });
    expect(list.map((p) => p.key)).toEqual(['eu.kanade.tachiyomi.extension.ar.teamx#1']);
    expect(isNonLatestSource({ id: 'eu.kanade.tachiyomi.extension.ar.alkhariqun#2' })).toBe(true);
  });

  it('#21 SAFE policy enforced in threads, restoreBackup, migrateLatest, and bootstrap events never broadcast as friend signals', async () => {
    const store = makeStore();
    await recordLocalEvents(store, [
      { id: 'boot-1', work: 'ext:one piece', section: 'manga', kind: 'chapter', season: null, number: 100, title: 'One Piece', at: 1000, observedAdvance: false, sources: [{ s: 'teamx' }] },
      { id: 'live-1', work: 'ext:kingdom', section: 'manga', kind: 'chapter', season: null, number: 800, title: 'Kingdom', at: 2000, observedAdvance: true, sources: [{ s: 'teamx' }] },
      { id: 'bad-1', work: 'ext:bad', section: 'manga', kind: 'chapter', season: null, number: 1, title: 'Hentai Special', at: 3000, observedAdvance: true, sources: [{ s: 'eu.kanade.tachiyomi.extension.en.nhentai#1' }] },
    ]);
    const outbox = await store.getMeta('signals.outbox');
    expect(outbox.map((s) => s.eventId)).toEqual(['live-1']);

    const store2 = makeStore();
    await restoreBackup(store2, async () => ({
      status: 200,
      body: {
        payload: {
          events: [
            { id: 'ok-1', work: 'ext:bleach', section: 'manga', kind: 'chapter', season: null, number: 10, title: 'Bleach', at: 1000, sources: [{ s: 'teamx' }] },
            { id: 'nsfw-1', work: 'ext:nsfw', section: 'manga', kind: 'chapter', season: null, number: 1, title: 'Yaoi Club', at: 2000, sources: [{ s: 'eu.kanade.tachiyomi.extension.en.toonily#1' }] },
          ],
        },
        next: null,
      },
    }));
    expect((await store2.timeline('manga', { limit: 10 })).events.map((e) => e.id)).toEqual(['ok-1']);

    const store3 = makeStore();
    await migrateLatest({
      store: store3,
      send: async (path) => {
        if (path === '/v1/source-latest') return { status: 200, body: { sources: [] } };
        if (path.includes('section=manga')) {
          return {
            status: 200,
            body: {
              events: [
                { id: 'm-safe', work: 'ext:naruto', section: 'manga', kind: 'chapter', season: null, number: 700, title: 'Naruto', at: 1000, sources: [{ s: 'teamx' }] },
                { id: 'm-bad', work: 'ext:x', section: 'manga', kind: 'chapter', season: null, number: 1, title: 'Hentai X', at: 1001, sources: [{ s: 'eu.kanade.tachiyomi.extension.en.nhentai#1' }] },
              ],
              next: null,
            },
          };
        }
        return { status: 200, body: { events: [], next: null } };
      },
    });
    expect((await store3.timeline('manga', { limit: 10 })).events.map((e) => e.id)).toEqual(['m-safe']);

    const store4 = makeStore();
    const pulled = await pullSignals(store4, async () => ({
      status: 200,
      body: {
        signals: [
          { eventId: 's-ok', work: 'ext:naruto', section: 'manga', kind: 'chapter', season: null, number: 701, title: 'Naruto', sourceId: 'teamx', at: 5000 },
          { eventId: 's-bad', work: 'ext:x', section: 'manga', kind: 'chapter', season: null, number: 1, title: 'Pornhwa Club', sourceId: 'eu.kanade.tachiyomi.extension.en.toonily#1', at: 5001 },
        ],
        next: 2,
      },
    }));
    expect(pulled).toEqual({ accepted: 1, rejected: 1 });
  });

  it('#23 & #24 adultSource inspects domains/baseUrl and extension-sync never restores or pushes blocked extensions', () => {
    expect(adultSource({ id: 'eu.kanade.tachiyomi.extension.en.cleanname#1', baseUrl: 'https://hiperdex.com' })).toBe(true);
    expect(adultSource({ id: 'eu.kanade.tachiyomi.extension.en.cleanname#2', domain: 'https://toonily.com/manga' })).toBe(true);

    expect(fieldFor({ type: 'ext', pkg: 'eu.kanade.tachiyomi.extension.en.toonily', repo: 'https://r.example', on: true }, 100)).toBeNull();
    const plan = planSync({
      account: {
        repos: new Map(),
        exts: new Map([
          ['extpkg_bad', { pkg: 'eu.kanade.tachiyomi.extension.en.nhentai', repo: 'https://r.example', on: true, at: 100 }],
          ['extpkg_ok', { pkg: 'eu.kanade.tachiyomi.extension.ar.teamx', repo: 'https://r.example', on: true, at: 100 }],
        ]),
      },
      local: {
        repos: [{ url: 'https://r.example', fingerprint: 'ab'.repeat(32) }], // مستودع يعرفه الجهاز: إضافاته تتزامن بلا سؤال
        installed: [{ pkg: 'eu.kanade.tachiyomi.extension.en.hiperdex', repo: 'https://r.example' }],
      },
      adopt: true,
      now: 200,
    });
    expect(plan.installs.map((x) => x.pkg)).toEqual(['eu.kanade.tachiyomi.extension.ar.teamx']);
    expect(plan.uninstalls).toContain('eu.kanade.tachiyomi.extension.en.hiperdex');
    expect(Object.values(plan.push).some((v) => String(v.pkg).includes('hiperdex'))).toBe(false);
  });

  it('#26 & #28 Carry queue preserves > 200 candidates fairly interleaved across 30 sources', async () => {
    const store = makeStore();
    const providersList = Array.from({ length: 30 }, (_, s) => ({
      key: `eu.kanade.tachiyomi.extension.ar.src${s}#${s}`,
      section: 'manga',
      host: `s${s}.example`,
      latest: async () => ({
        items: Array.from({ length: 15 }, (_, i) => ({
          ref: { id: `${s}-${i}` },
          title: `Work ${s} Item ${i}`,
          url: `/s${s}/w${i}`,
          cover: null,
        })),
      }),
      units: async () => [{ number: 1, season: null, publishedAt: 1000 }],
    }));

    const engine = createLatestEngine({
      store,
      providers: async () => providersList,
      identify: async (_p, item) => `ext:${normalizeTitle(item.title)}`,
      seedOnEmpty: true,
      unitBudget: 40,
      now: () => 10_000,
    });
    const stats = await engine.runCycle({ mode: 'boot' });
    const carry = await store.getMeta('engine.carry');
    expect(MAX_CARRY).toBeGreaterThanOrEqual(1000);
    expect(stats.carried).toBeGreaterThan(200);
    expect(carry.length).toBeGreaterThan(200);
    // All 30 sources remain fairly represented in carry
    expect(new Set(carry.map((c) => c.key)).size).toBe(30);
  });

  it('#19 Runner stop() aborts an in-flight cycle and blocks post-stop writes', async () => {
    const store = makeStore();
    let release;
    const gate = new Promise((r) => { release = r; });
    const src = {
      key: 'eu.kanade.tachiyomi.extension.ar.slow#1',
      section: 'manga',
      host: 'slow.example',
      latest: async () => {
        await gate;
        return { items: [{ ref: { id: 'm' }, title: 'Ghost Work', url: '/g', cover: null }] };
      },
      units: async () => [{ number: 10, season: null, publishedAt: 1000 }],
    };
    const runner = startLatestRunner({
      store,
      providers: async () => [src],
      firstDelayMs: 60_000,
    });
    const run = runner.runNow({ mode: 'boot' });
    runner.stop();
    release();
    await run;
    expect((await store.timeline('manga', { limit: 10 })).events).toEqual([]);
  });

  // تغيّر عن قصد (المالك، 2 يناير 2027: «الإنجليزي الآمن فقط في البحث»): كان كل عمل إنجليزي يبقى في القائمة العامة
  it('#18 English SAFE source tiers persist across cold boot; the public list keeps only the English works in his library', () => {
    const enId = 'eu.kanade.tachiyomi.extension.en.asurascans#99';
    noteSourceTiers([{ id: enId, lang: 'en', warning: 'SAFE', user: true, filler: true }]);
    expect(isLatestSafeSource(enId)).toBe(true);
    const list = () => groupEvents([
      { id: 'en-1', work: 'ext:nano machine', section: 'manga', kind: 'chapter', number: 220, title: 'Nano Machine', at: 5000, sources: [{ s: enId }] },
    ]);
    expect(list()).toHaveLength(0);
    followWorks((ref) => ref === 'ext:nano machine');
    const grouped = list();
    followWorks(null);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].work).toBe('ext:nano machine');
  });

  it('#10 & #11 Windows native-catalog uses VantaraDesktopBridges and honors supportsLatest:false', async () => {
    const prevDesktop = globalThis.VantaraDesktop;
    const prevBridges = globalThis.VantaraDesktopBridges;
    try {
      globalThis.VantaraDesktop = { platform: 'windows', requestResource: () => {}, startPlayback: () => {}, onEvent: () => () => {} };
      globalThis.VantaraDesktopBridges = {
        ExtensionEngine: {
          sources: async () => ({
            sources: [{
              id: 'eu.kanade.tachiyomi.extension.ar.alkhariqun#1',
              pkg: 'eu.kanade.tachiyomi.extension.ar.alkhariqun',
              label: 'Alkhariqun',
              lang: 'ar',
              baseUrl: 'https://alkhariqun.example',
              supportsLatest: false,
            }],
          }),
          catalogue: async () => ({ mangas: [], hasNextPage: false }),
          search: async () => ({ mangas: [], hasNextPage: false }),
          series: async () => ({ manga: { url: '/m', title: 'M' }, chapters: [] }),
          chapters: async () => ({ chapters: [] }),
          pages: async () => ({ pages: [] }),
          latest: async () => ({ mangas: [], hasNextPage: false }),
        },
      };
      const cat = await createNativeCatalog({ pkg: 'eu.kanade.tachiyomi.extension.ar.alkhariqun', kind: 'manga', name: 'Alkhariqun' });
      expect(cat.status).toBe('ready');
      expect(cat.addon.compatibility.desktop).toBe(true);
      expect(cat.addon.supportsLatest).toBe(false);
      expect(cat.addon.baseUrl).toBe('https://alkhariqun.example');
      expect(cat.adapter.latest).toBeUndefined();
      expect(cat.adapter.home).toBeUndefined();
    } finally {
      globalThis.VantaraDesktop = prevDesktop;
      globalThis.VantaraDesktopBridges = prevBridges;
    }
  });

  it('Anime/Cinema latestIdentity returns official IDs when present and null for title-only items', () => {
    expect(latestIdentity({ section: 'anime' }, { title: 'Frieren' })).toBeNull();
    expect(latestIdentity({ section: 'anime' }, { title: 'Frieren', anilistId: 154587 })).toBe('al:154587');
    expect(latestIdentity({ section: 'cinema' }, { title: 'Dune', imdbId: 'tt1160419' })).toBe('tt1160419');
    expect(latestAllowed({ section: 'anime', key: 'any.src' }, { title: 'Hentai Episode' })).toBe(false);
  });

  it('Android Kotlin stabilization contracts (#1-#7, #11-#14): ProfileStore UI-thread cache, early hydrate, engine verification, null-slug & safe DTOs', () => {
    const profiles = readRepo('android/app/src/main/kotlin/com/vantara/verification/VantaraProfiles.kt');
    expect(profiles).toContain('profileCookieManagers');
    expect(profiles).toContain('Looper.getMainLooper()');
    expect(profiles).toContain('onScopeChanged');

    const mainAct = readRepo('android/app/src/main/java/com/vantara/app/MainActivity.java');
    expect(mainAct).toMatch(/VantaraProfiles\.INSTANCE\.hydrate\(this\)[\s\S]*super\.onCreate/);

    const act = readRepo('android/app/src/main/kotlin/com/vantara/verification/VerificationActivity.kt');
    expect(act).toContain('confirmEngineRequest');
    expect(act).toContain('looksLikeBrowserVerification');

    const plugin = readRepo('android/app/src/main/kotlin/com/vantara/verification/VerificationPlugin.kt');
    expect(plugin).toContain('engineVerified');
    expect(plugin).toContain('resetForAccountSwitch');

    const cf = readRepo('android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt');
    expect(cf).toContain('lockCancellable(hostLock');
    expect(cf).toContain('lock.tryLock(');
    expect(cf).toContain('staleClearance');
    expect(cf).toContain('resetAccountState');

    const failure = readRepo('android/app/src/main/kotlin/com/vantara/plugins/ExtensionFailure.kt');
    expect(failure).toMatch(/BrowserVerificationException[\s\S]*VERIFICATION_REQUIRED/);

    const net = readRepo('android/app/src/main/kotlin/eu/kanade/tachiyomi/network/NetworkHelper.kt');
    expect(net).toContain('sanitizeNullSlugJsonArrays');

    const ext = readRepo('android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt');
    expect(ext).toContain('NativeSourcePolicy.isBlockedExtension');
    expect(ext).toContain('toJsOrNull');
    expect(ext).toContain('coerceInputValues = true');
    expect(ext).toContain('!source.supportsLatest');
    expect(ext).toContain('it.isMixedContent()');

    const latestPlugin = readRepo('android/app/src/main/kotlin/com/vantara/plugins/LatestStorePlugin.kt');
    expect(latestPlugin).toContain('LatestRules.optStr(a, "before")');
    expect(latestPlugin).toContain('LatestRules.optStr(a, "work")');
  });

  it('Android Capacitor LatestStore bridge: reproduces JSONObject.NULL ("null") zero-events bug vs fixed LatestRules.optStr across New Local, Old Local, and Synced accounts with 0 D1 reads', async () => {
    // محاكاة دقيقة لجسر Capacitor + Android org.json.JSONObject حيث تتحول null في JS إلى JSONObject.NULL
    // التي ترجع optString(key) لها النص الحرفي "null" ما لم تمر عبر LatestRules.optStr!
    const JSON_NULL = { toString: () => 'null' };
    const toAndroidJsonObj = (raw) => {
      const map = new Map();
      for (const [k, v] of Object.entries(raw ?? {})) {
        map.set(k, v === null ? JSON_NULL : v);
      }
      return {
        has: (k) => map.has(k),
        isNull: (k) => !map.has(k) || map.get(k) === JSON_NULL || map.get(k) === undefined,
        opt: (k) => (map.has(k) ? map.get(k) : null),
        optString: (k, fb = '') => {
          if (!map.has(k) || map.get(k) === undefined) return fb;
          return String(map.get(k)); // Android AOSP JSON.toString(JSONObject.NULL) === "null"!
        },
        getString: (k) => String(map.get(k)),
        optInt: (k, fb = 0) => (typeof map.get(k) === 'number' ? map.get(k) : fb),
      };
    };
    const latestRulesOptStr = (o, key, fallback = null) => {
      if (!o.has(key) || o.isNull(key)) return fallback;
      const raw = o.opt(key);
      if (raw == null || raw === JSON_NULL) return fallback;
      const s = raw.toString();
      return !s || s === 'null' ? fallback : s;
    };

    const makeAndroidCapacitorStore = (account, { buggyOptString = false } = {}) => {
      const idb = createIndexedDbBackend(indexedDB);
      const plugins = {
        LatestStore: {
          call: async ({ method, args }) => {
            const a = toAndroidJsonObj(args);
            if (method === 'timeline') {
              const before = buggyOptString
                ? (a.optString('before').length ? a.optString('before') : null)
                : latestRulesOptStr(a, 'before');
              const work = buggyOptString
                ? (a.optString('work').length ? a.optString('work') : null)
                : latestRulesOptStr(a, 'work');
              const value = await idb.timeline({
                account: latestRulesOptStr(a, 'account'),
                section: a.getString('section'),
                before,
                limit: a.optInt('limit', 40),
                work,
              });
              return { value };
            }
            const value = await idb[method](args);
            return { value: value ?? null };
          },
        },
      };
      return openLatestStore({ account, backend: pickBackend({ desktop: null, plugins }) });
    };

    const nativeEngine = {
      sources: async () => [
        { id: 'eu.kanade.tachiyomi.extension.ar.teamx#1', pkg: 'eu.kanade.tachiyomi.extension.ar.teamx', label: 'Team X', lang: 'ar', warning: 'SAFE', user: true, baseUrl: 'https://teamx.example' },
        { id: 'eu.kanade.tachiyomi.extension.ar.manga3asq#2', pkg: 'eu.kanade.tachiyomi.extension.ar.manga3asq', label: '3asq', lang: 'ar', warning: 'SAFE', user: true, baseUrl: 'https://3asq.example' },
      ],
      latest: async (sid) => ({
        mangas: sid.includes('teamx')
          ? [
              { url: '/tx/1', title: 'عودة البطل كساحر', thumbnailUrl: 'https://img.example/1.jpg' },
              { url: '/tx/2', title: 'السجان زيرو', thumbnailUrl: 'https://img.example/2.jpg' },
              { url: '/tx/3', title: 'البروفيسور العبقري يريد أن يرتاح', thumbnailUrl: 'https://img.example/3.jpg' },
            ]
          : [
              { url: '/sq/1', title: 'الدقيقة الثالثة عشرة', thumbnailUrl: 'https://img.example/4.jpg' },
              { url: '/sq/2', title: 'Kingdom', thumbnailUrl: 'https://img.example/5.jpg' },
            ],
        hasNextPage: false,
      }),
      chaptersSilent: async (_sid, manga) => [
        { url: `${manga.url}/ch-45`, name: 'الفصل 45', chapterNumber: 45, dateUpload: 1_732_900_000 }, // Unix seconds -> normalized to ms!
        { url: `${manga.url}/ch-44`, name: 'الفصل 44', chapterNumber: 44, dateUpload: 1_732_800_000 },
      ],
      chapters: vi.fn(),
    };
    const sourcesList = await nativeEngine.sources();
    noteSourceTiers(sourcesList);
    const providers = () => Promise.resolve(mangaProviders({ engine: nativeEngine, sources: sourcesList }));

    // 0) Proof of exact pre-fix failure: buggy optString("work") -> "null" drops timeline to 0 (`firstZeroStage: 'timeline'`)
    const buggyStore = makeAndroidCapacitorStore(`buggy-android-${++seq}`, { buggyOptString: true });
    const buggyRunner = startLatestRunner({ store: buggyStore, providers, send: null, firstDelayMs: 60_000 });
    await buggyRunner.runNow({ mode: 'boot' });
    const buggyTrace = buggyRunner.lastTrace();
    expect(buggyTrace.putEventsInserted).toBe(5);
    expect(buggyTrace.timelineHeadCount).toBe(0);
    expect(buggyTrace.firstZeroStage).toBe('timeline');
    buggyRunner.stop();

    // 1) Account Type 1: Brand-New Standalone Local Account (`send: null`, 0 D1 reads)
    const newLocalStore = makeAndroidCapacitorStore(`local:new-${++seq}`);
    connectLocalTimeline({ store: newLocalStore, ready: () => true, mirror: async () => { throw new Error('NO_SERVER'); } });
    const newLocalRunner = startLatestRunner({ store: newLocalStore, providers, send: null, firstDelayMs: 60_000 });
    await newLocalRunner.runNow({ mode: 'boot' });
    expect(newLocalRunner.running).toBe(false);
    expect(nativeEngine.chapters).not.toHaveBeenCalled(); // chaptersSilent used (no duplicate passive sense race!)
    const trace1 = newLocalRunner.lastTrace();
    expect(trace1).toMatchObject({
      providers: 2,
      latestCalls: 2,
      latestItems: 5,
      unitCalls: 5,
      decideSeeded: 5,
      putEventsInserted: 5,
      timelineHeadCount: 5,
      firstZeroStage: null,
    });
    const homeGroups1 = await latestGroups('manga', 14);
    expect(homeGroups1).toHaveLength(5);
    expect(homeGroups1[0].at).toBe(1_732_900_000_000); // Normalized from seconds to ms!
    newLocalRunner.stop();

    // 2) Account Type 2: Old Local Account (existing snapshots + marks in SQLite, 0 events, + slow source, 0 D1 reads)
    const oldLocalStore = makeAndroidCapacitorStore(`local:legacy-${++seq}`);
    await oldLocalStore.putSnapshots([
      {
        sourceId: 'latest:eu.kanade.tachiyomi.extension.ar.teamx#1',
        fetchedAt: Date.now() - 120_000,
        payload: {
          items: [
            { ref: { url: '/tx/1', title: 'عودة البطل كساحر' }, url: '/tx/1', title: 'عودة البطل كساحر', cover: 'https://img.example/1.jpg' },
            { ref: { url: '/tx/2', title: 'السجان زيرو' }, url: '/tx/2', title: 'السجان زيرو', cover: 'https://img.example/2.jpg' },
            { ref: { url: '/tx/3', title: 'البروفيسور العبقري يريد أن يرتاح' }, url: '/tx/3', title: 'البروفيسور العبقري يريد أن يرتاح', cover: 'https://img.example/3.jpg' },
          ],
        },
      },
    ]);
    await oldLocalStore.putMarks([
      { work: `ext:${normalizeTitle('عودة البطل كساحر')}`, section: 'manga', season: null, number: 45, baselineAt: 1000, updatedAt: 1000 },
    ]);
    let releaseSlow;
    const slowGate = new Promise((r) => { releaseSlow = r; });
    let streamedBeforeSlow = 0;
    const oldProviders = async () => {
      const base = await providers();
      return [
        ...base,
        {
          key: 'eu.kanade.tachiyomi.extension.ar.slow#9',
          section: 'manga',
          host: 'slow.example',
          latest: async () => {
            await slowGate;
            return { items: [] };
          },
          units: async () => [],
        },
      ];
    };
    connectLocalTimeline({ store: oldLocalStore, ready: () => true, mirror: async () => {} });
    const oldLocalRunner = startLatestRunner({ store: oldLocalStore, providers: oldProviders, send: null, firstDelayMs: 60_000 });
    oldLocalRunner.onEvents((evs) => { streamedBeforeSlow += evs.length; });
    const cyclePromise = oldLocalRunner.runNow({ mode: 'boot' });
    await new Promise((r) => setTimeout(r, 40));
    // Even with existing unchanged snapshots + existing marks, Streaming Enrichment fires BEFORE slow source finishes!
    expect(streamedBeforeSlow).toBeGreaterThanOrEqual(3);
    releaseSlow();
    await cyclePromise;
    expect(oldLocalRunner.running).toBe(false);
    expect(oldLocalRunner.lastTrace().firstZeroStage).toBeNull();
    expect((await latestGroups('manga', 14)).length).toBe(5);
    oldLocalRunner.stop();

    // 3) Account Type 3: Synced Account with offline/unreachable server (0 D1 reads) + Single-Flight manualRefresh + live mountTimeline streaming
    let d1Reads = 0;
    const offlineSend = vi.fn(async (path) => {
      if (String(path).startsWith('/v1/updates')) d1Reads++;
      throw new Error('SERVER_OFFLINE');
    });
    const syncedStore = makeAndroidCapacitorStore(`srv1:usr_synced_${++seq}`);
    connectLocalTimeline({ store: syncedStore, ready: () => true, mirror: async () => { throw new Error('SERVER_OFFLINE'); } });
    const syncedRunner = startLatestRunner({ store: syncedStore, providers, send: offlineSend, firstDelayMs: 60_000 });

    // Mount real timeline UI while store is initially empty -> streams multiple bootstrap batches into DOM live
    const doc = globalThis.document;
    let mountedCards = -1;
    let view = null;
    if (doc?.createElement) {
      const host = doc.createElement('div');
      doc.body.appendChild(host);
      const el = (tag, cls, txt) => {
        const n = doc.createElement(tag);
        if (cls) n.className = cls;
        if (txt != null) n.textContent = txt;
        return n;
      };
      view = mountTimeline(host, {
        section: 'manga',
        el,
        open: () => {},
        empty: () => el('div', 'empty-state', syncedRunner.running ? 'جارٍ جلب آخر التحديثات…' : 'لا توجد تحديثات بعد'),
        image: (src) => { const i = doc.createElement('img'); i.src = src; return i; },
        visible: () => true,
        subscribe: (fn) => {
          const a = syncedRunner.onEvents(fn);
          const b = syncedRunner.onProgress((p) => { if (p?.done) fn(); });
          return () => { a(); b(); };
        },
      });
      await new Promise((r) => setTimeout(r, 20));
      // Trigger concurrent boot + repeated manualRefresh(top10): Single-Flight must NOT chain infinite cycles!
      const topIds = ['eu.kanade.tachiyomi.extension.ar.teamx#1', 'eu.kanade.tachiyomi.extension.ar.manga3asq#2'];
      await Promise.all([
        syncedRunner.runNow({ mode: 'boot' }),
        syncedRunner.manualRefresh(topIds),
        syncedRunner.manualRefresh(topIds),
      ]);
      await new Promise((r) => setTimeout(r, 40));
      mountedCards = host.querySelectorAll('.up-card').length;
      view.dispose();
      host.remove();
    } else {
      await syncedRunner.runNow({ mode: 'boot' });
    }

    expect(d1Reads).toBe(0);
    expect(syncedRunner.running).toBe(false);
    expect(syncedRunner.lastTrace().latestCalls).toBe(2); // Single-Flight: only 2 latestCalls total, NOT 6!
    expect(syncedRunner.lastTrace().firstZeroStage).toBeNull();
    if (mountedCards !== -1) expect(mountedCards).toBe(5); // All 5 streamed bootstrap works rendered live!
    syncedRunner.stop();
  });

  it('Mangakakalot & unmoderated aggregators are strictly MIXED (enrich-only) even if previously cached as foreign', () => {
    const kakaId = 'eu.kanade.tachiyomi.extension.en.mangakakalot#2528986671771677900';
    const natoId = 'eu.kanade.tachiyomi.extension.en.manganato#11';
    const cleanEnId = 'eu.kanade.tachiyomi.extension.en.asurascans#6247824327199706550';

    // Even if user extension stored warning='SAFE' before the fix, source-policy classifies Mangakakalot & Manganato as MIXED
    const sources = [
      { id: kakaId, pkg: 'eu.kanade.tachiyomi.extension.en.mangakakalot', name: 'Mangakakalot', lang: 'en', warning: 'SAFE', user: true, filler: true },
      { id: natoId, pkg: 'eu.kanade.tachiyomi.extension.en.manganato', name: 'Manganato', lang: 'en', warning: 'SAFE', user: true, filler: true },
      { id: cleanEnId, pkg: 'eu.kanade.tachiyomi.extension.en.asurascans', name: 'Asura Scans', lang: 'en', warning: 'SAFE', user: true, filler: true },
    ];
    noteSourceTiers(sources);

    expect(sourceTier(sources[0])).toBe(MIXED);
    expect(tierOf(kakaId)).toBe(MIXED);
    expect(isEnrichOnlySource(sources[0])).toBe(true);
    expect(isLatestSafeSource(kakaId)).toBe(false);
    expect(searchable(kakaId)).toBe(false);

    expect(tierOf(natoId)).toBe(MIXED);
    expect(isLatestSafeSource(natoId)).toBe(false);

    // Clean scanlator Asura Scans remains SAFE Foreign
    expect(isLatestSafeSource(cleanEnId)).toBe(true);
    expect(searchable(cleanEnId)).toBe(true);

    // Excluded from Manga Home source strips (`orderUserSources`) and `mangaProviders`
    const homeOrdered = orderUserSources(sources, { filterSafe: true });
    expect(homeOrdered.map((s) => s.id)).toEqual([cleanEnId]);

    const latestProvs = mangaProviders({ engine: { latest: async () => ({ mangas: [] }), chapters: async () => [] }, sources });
    expect(latestProvs.map((p) => p.key)).toEqual([cleanEnId]);

    // Excluded from `groupEvents` timeline if it is the sole source
    expect(groupEvents([
      { id: 'dirty-1', work: 'ext:random adult', section: 'manga', kind: 'chapter', number: 1, title: 'Random Work', at: 1000, sources: [{ s: kakaId }] },
    ])).toEqual([]);
  });
});
