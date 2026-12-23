/**
 * تشغيل محرك «آخر التحديثات» المحلي (خطة VANTARA 600):
 * - تدفئة مبكرة بعد 800ms من فتح التطبيق (قبل دخول صفحة آخر التحديثات).
 * - Single-Flight: دخول الصفحة يلتحق بالدورة الجارية بلا طلب مكرر.
 * - جدولة تكيفية كل 5 دقائق (والتطبيق ظاهر فقط) تفحص المصادر المستحقة فقط (`dueOnly: true`).
 * - تحديث يدوي (`manualRefresh`) بأولوية لأول 10 مصادر + تحديث مصدر واحد (`refreshSource`) عند التثبيت أو التحقق.
 * - الخيطان (1 و2) يبقيان للـ«الكل» والجماعات فقط، وتعطل الخادم لا يؤثر إطلاقًا على العمل المحلي.
 */
import { normalizeTitle } from './catalog.js';
import { adultSource, adultTitle, isBlockedKey } from './adult-filter.js';
import { isSafeItemForLatest, noteSourceTiers } from './source-policy.js';
import * as manga from './extension-engine.js';
import { animeProviders, mangaProviders, officialAnimeUpdatesProvider, officialCinemaUpdatesProvider } from '../addons/latest-providers.js';
import { ADAPTIVE_INTERVALS, createLatestEngine } from './latest-engine.js';
import { friendFresh, pullSignals, pushThreads, recordLocalEvents, restoreBackup, syncBackup } from './latest-threads.js';

export const REST_MS = ADAPTIVE_INTERVALS.TICK_MS; // 5 دقائق — يفحص المستحق فقط (`dueOnly: true`)
export const BOOT_PREWARM_MS = 800;
export const SIGNALS_MS = 5 * 60_000;
const PUSH_DEBOUNCE_MS = 2_000;

export function latestIdentity(p, item) {
  if (p?.section === 'manga') {
    const key = normalizeTitle(item?.title);
    return key ? `ext:${key}` : null;
  }
  // الأنمي والسينما لهما هوية رسمية موحدة (`anime:<id>` / `al:<id>` و`cinema:tt<id>` / `tt<id>`):
  // نعيد الهوية الرسمية فقط إن وُجدت صراحة على العنصر دون اختلاق مفتاح عنواني يفسد أنظمتهما الحالية.
  const ref = item?.ref ?? item;
  const directWork = typeof item?.work === 'string' ? item.work.trim() : '';
  if (/^(?:anime:\d+|cinema:tt\d+|al:\d+|tt\d+)$/i.test(directWork)) return directWork.toLowerCase();
  const alId = item?.anilistId ?? ref?.anilistId ?? ref?.alId;
  if (Number.isInteger(Number(alId)) && Number(alId) > 0 && p?.section === 'anime') {
    return `al:${Number(alId)}`;
  }
  const imdb = String(item?.imdbId ?? ref?.imdbId ?? '').trim().toLowerCase();
  if (/^tt\d+$/.test(imdb)) return imdb;
  return null;
}

export function latestAllowed(p, item) {
  if (adultSource({ id: p?.key }) || adultTitle(item?.title)) return false;
  if (p?.section !== 'manga') {
    const work = latestIdentity(p, item);
    return !(work && isBlockedKey(work));
  }
  const key = normalizeTitle(item?.title);
  return isSafeItemForLatest(p.key, item, key ? `ext:${key}` : null);
}

export async function installedProviders({ plugins = globalThis.Capacitor?.Plugins, includeOfficialFeeds = false, fetchImpl = globalThis.fetch } = {}) {
  const out = [];
  if (includeOfficialFeeds && typeof fetchImpl === 'function') {
    out.push(officialAnimeUpdatesProvider({ fetchImpl }));
    out.push(officialCinemaUpdatesProvider({ fetchImpl }));
  }
  try {
    const sources = await manga.sources();
    noteSourceTiers(sources);
    const prioritized = [...(sources ?? [])].sort((a, b) => {
      const arA = /^ar\b/i.test(String(a?.lang ?? '')) && !a?.filler ? 1 : 0;
      const arB = /^ar\b/i.test(String(b?.lang ?? '')) && !b?.filler ? 1 : 0;
      return arB - arA;
    });
    out.push(...mangaProviders({ engine: manga, sources: prioritized }));
  } catch { /* لا محرك مانجا هنا (الويب) */ }
  try { out.push(...await animeProviders({ plugin: plugins?.AnimeEngine })); } catch { /* لا محرك أنمي هنا */ }
  return out;
}

export function startLatestRunner({
  store,
  ready = () => true,
  send = null,
  doc = globalThis.document,
  restMs = REST_MS,
  firstDelayMs = BOOT_PREWARM_MS,
  providers = null,
  onCoverFound = null,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  signalsMs = SIGNALS_MS,
}) {
  const loadProviders = providers ?? (() => installedProviders({ includeOfficialFeeds: !send }));
  let current = [];
  let stopped = false;
  let booted = false;
  let pendingCatchUp = false;

  let pushTimer = null;
  let pushing = null;
  let signalsTimer = null;

  const kick = (ms = PUSH_DEBOUNCE_MS) => {
    if (!send || stopped) return;
    clearTimer(pushTimer);
    pushTimer = setTimer(() => {
      pushTimer = null;
      const mine = (pushing ?? Promise.resolve())
        .then(() => pushThreads(store, send))
        .catch(() => {})
        // رفع انتهى لا يمسح رفعًا انتظم خلفه: كان الثالث يبدأ مع الثاني على الطابور نفسه
        .finally(() => { if (pushing === mine) pushing = null; });
      pushing = mine;
    }, ms);
  };

  const engine = createLatestEngine({
    store,
    providers: async () => current,
    identify: async (p, i) => latestIdentity(p, i),
    allow: latestAllowed,
    skipWork: (p, work) => friendFresh(store, p.key, work),
    onListingCover: (info) => {
      if (info?.work && info?.cover && typeof onCoverFound === 'function') {
        try { onCoverFound(info); } catch {}
      }
    },
    seedOnEmpty: true,
    onEvents: async (events) => {
      await recordLocalEvents(store, events).catch(() => {});
      kick();
    },
  });

  const visible = () => !doc || doc.visibilityState !== 'hidden';
  const threadEventListeners = new Set();
  const emitThreadEvents = (events) => {
    if (!events?.length || stopped) return;
    for (const fn of threadEventListeners) {
      try { fn(events); } catch {}
    }
  };
  const allowSignal = (section, key, title) => latestAllowed({ section, key }, { title, ref: { title } });
  const allowBackupEvent = (e) => allowSignal(e.section, e.sources?.[0]?.s ?? '', e.title);

  let pulling = null;
  const pullNow = async () => {
    if (!send || stopped || !ready()) return { accepted: 0, rejected: 0, events: [] };
    if (pulling) return pulling;
    pulling = Promise.all([
      pullSignals(store, send, { allow: allowSignal, onEvents: emitThreadEvents }).catch(() => ({ accepted: 0, rejected: 0 })),
      syncBackup(store, send, { allow: allowBackupEvent, onEvents: emitThreadEvents }).catch(() => ({ synced: 0 })),
    ])
      .then(([sig, bak]) => ({ accepted: (sig?.accepted ?? 0) + (bak?.synced ?? 0), rejected: sig?.rejected ?? 0 }))
      .finally(() => { pulling = null; });
    return pulling;
  };

  const signalsLoop = () => {
    clearTimer(signalsTimer);
    if (send && !stopped) {
      signalsTimer = setTimer(async () => {
        if (visible()) await pullNow();
        signalsLoop();
      }, signalsMs);
    }
  };

  let hiddenSince = 0;
  const onVisible = () => {
    if (!visible()) {
      hiddenSince = Date.now();
      return;
    }
    const awayMs = hiddenSince ? Date.now() - hiddenSince : 0;
    hiddenSince = 0;
    void pullNow();
    kick(0);
    if (awayMs >= 60 * 60_000) pendingCatchUp = true;
    if (awayMs >= 15 * 60_000) schedule(200);
  };
  doc?.addEventListener?.('visibilitychange', onVisible);

  let initialThreads = null;
  async function threadsBefore() {
    if (!send || stopped) return;
    // سحب إشارات الأصدقاء أولًا وبالتوازي مع استعادة النسخة: تظهر اكتشافات الأصدقاء خلال أجزاء من الثانية قبل محرك 600
    await Promise.allSettled([
      pullNow(),
      restoreBackup(store, send, { onEvents: emitThreadEvents }).catch(() => {}),
    ]);
  }

  let timer = null;
  const schedule = (ms) => { clearTimer(timer); if (!stopped) timer = setTimer(tick, ms); };

  async function tick() {
    if (stopped) return;
    if (!ready() || !visible()) { schedule(60_000); return; }
    try {
      const threads = initialThreads ?? threadsBefore();
      initialThreads = null;
      // انتظر الخيط المشترك بحد أقصى 1.2 ثانية فقط: لو رد الخادم خلال 150ms يُفعَّل friendFresh قبل طرق المصادر،
      // ولو تعطل الخادم أو أبطأ يكمل الخيط المحلي فورًا بلا أي تعطيل (Local-First)
      if (send) {
        await Promise.race([threads, new Promise((r) => setTimer(r, 1200))]);
      }
      current = await loadProviders();
      // التدفئة الأولى تشمل الكل؛ الدورات التلقائية التالية تفحص المصادر المستحقة فقط (`dueOnly: true`)
      const mode = booted ? 'auto' : 'boot';
      const dueOnly = booted;
      const catchUp = pendingCatchUp;
      pendingCatchUp = false;
      booted = true;
      await engine.runCycle({ mode, dueOnly, catchUp });
      if (send) kick(0);
    } catch { /* دورة فاشلة لا توقف التي بعدها */ }
    schedule(restMs);
  }

  async function manualRefresh(prioritySourceIds = []) {
    if (stopped) return null;
    current = await loadProviders();
    void pullNow();
    return engine.runCycle({ mode: 'manual', prioritySourceIds, dueOnly: false });
  }

  async function refreshSource(sourceKey) {
    if (stopped || !sourceKey) return null;
    current = await loadProviders();
    return engine.refreshSource(sourceKey);
  }

  async function getCachedSourceFeeds(sourceIds) {
    const out = new Map();
    const profiles = (await store.getMeta('engine.profiles').catch(() => null)) ?? {};
    const nowTs = Date.now();
    for (const id of sourceIds ?? []) {
      const snap = await store.getSnapshot(`latest:${id}`).catch(() => null);
      const prof = profiles[id] ?? null;
      const items = Array.isArray(snap?.payload?.items) ? snap.payload.items : [];
      const fetchedAt = Number(snap?.fetchedAt ?? prof?.lastSuccessAt ?? 0);
      const isStale = Boolean(items.length && prof?.nextDueAt && nowTs > prof.nextDueAt);

      if (prof?.unsupportedLatest || prof?.lastStatus === 'unsupported') {
        out.set(id, {
          items: [],
          allItems: [],
          totalItems: 0,
          fetchedAt,
          status: 'unsupported',
          verificationHost: null,
        });
      } else if (prof?.needsVerification) {
        out.set(id, {
          items: items.slice(0, 4),
          allItems: items,
          totalItems: items.length,
          fetchedAt,
          status: 'verification_required',
          verificationHost: prof.verificationHost ?? null,
        });
      } else if (items.length) {
        out.set(id, {
          items: items.slice(0, 4),
          allItems: items,
          totalItems: items.length,
          fetchedAt,
          status: isStale ? 'cached_stale' : 'success',
          verificationHost: null,
        });
      } else if (prof?.lastStatus === 'empty') {
        out.set(id, {
          items: [],
          allItems: [],
          totalItems: 0,
          fetchedAt,
          status: 'empty',
          verificationHost: null,
        });
      } else if (prof?.lastStatus === 'error') {
        out.set(id, {
          items: [],
          allItems: [],
          totalItems: 0,
          fetchedAt,
          status: 'error',
          error: prof.lastError ?? null,
          verificationHost: null,
        });
      }
    }
    return out;
  }

  // إطلاق فوري للخيط المشترك عند الإقلاع (بعد microtask واحد كي يلحق المستدعي بتسجيل runner.onEvents فورًا)
  if (send && ready()) {
    initialThreads = Promise.resolve().then(() => (stopped ? null : threadsBefore()));
  }
  signalsLoop();
  kick(5_000);
  schedule(firstDelayMs);

  return {
    stop() {
      stopped = true;
      engine.abort?.();
      threadEventListeners.clear();
      clearTimer(timer);
      clearTimer(pushTimer);
      clearTimer(signalsTimer);
      doc?.removeEventListener?.('visibilitychange', onVisible);
    },
    runNow: async (opts) => { if (stopped) return null; current = await loadProviders(); return engine.runCycle(opts); },
    pullNow,
    manualRefresh,
    refreshSource,
    observe: (payload) => (stopped ? Promise.resolve([]) : engine.observeLocal(payload)),
    getCachedSourceFeeds,
    onSourceUpdate: engine.onSourceUpdate,
    onEvents(fn) {
      const offEngine = engine.onEvents(fn);
      threadEventListeners.add(fn);
      return () => {
        offEngine?.();
        threadEventListeners.delete(fn);
      };
    },
    onProgress: engine.onProgress,
    lastTrace: () => engine.lastTrace?.() ?? null,
    get running() { return engine.running; },
    flush: () => kick(0),
  };
}
