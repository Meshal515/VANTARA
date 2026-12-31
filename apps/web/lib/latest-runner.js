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
import { forgetUnsent, friendFresh, pullSignals, pushThreads, recordLocalEvents, restoreBackup, shownHere, syncBackup, topHint } from './latest-threads.js';

export const REST_MS = ADAPTIVE_INTERVALS.TICK_MS; // 5 دقائق — يفحص المستحق فقط (`dueOnly: true`)
export const BOOT_PREWARM_MS = 800;
export const SIGNALS_MS = 5 * 60_000;
const PUSH_DEBOUNCE_MS = 2_000;
/** سحب فشل (شبكة تصحو مع الجهاز) يُعاد بعد ثوانٍ لا بعد خمس دقائق؛ بعدها الإيقاع العادي. */
const PULL_RETRY_MS = [2_000, 8_000, 30_000];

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

const COLLECTORS_KEY = 'collectors.status';
const COLLECTORS_CHECK_MS = 60 * 60_000;
/** خادم لم يُحدَّث لا يقول إن كانت مجمّعاته تعمل: يُستدل من آخر ما رصده هو. */
const COLLECTED_RECENTLY_MS = 48 * 3_600_000;

/**
 * الأقسام الرسمية (الأنمي من AniList، والسينما من Cinemeta) التي يكتشفها هذا الجهاز بنفسه: كلها بلا خادم، ومع خادم ما
 * لا يجمعه الخادم فعلًا. خادم شخصي بلا مهام مجدولة كان يترك القسمين فارغين لأعضائه. السؤال مرة كل ساعة، وتعذّره يعني
 * الاكتشاف هنا: المعرّفات واحدة، فلا يتكرر حدث.
 */
export async function sectionsToDiscover(store, send, now = Date.now()) {
  if (!send) return { anime: true, cinema: true };
  const known = await store.getMeta(COLLECTORS_KEY).catch(() => null);
  if (known && now - known.at < COLLECTORS_CHECK_MS) return known.discover;
  const res = await send('/v1/latest/collector-policy').catch(() => null);
  if (res?.status !== 200) return known?.discover ?? { anime: true, cinema: true };
  let active = res.body?.active;
  if (!active) {
    const collects = async (section) => {
      if (res.body?.mode === 'exclusive') return false;
      const head = await send(`/v1/updates?section=${section}&limit=1`).catch(() => null);
      return now - (Number(head?.body?.events?.[0]?.firstSeenAt) || 0) <= COLLECTED_RECENTLY_MS;
    };
    active = { anime: await collects('anime'), cinema: await collects('cinema') };
  }
  const discover = { anime: !active.anime, cinema: !active.cinema };
  await store.setMeta(COLLECTORS_KEY, { at: now, discover }).catch(() => {});
  return discover;
}

export async function installedProviders({ plugins = globalThis.Capacitor?.Plugins, includeOfficialFeeds = false, fetchImpl = globalThis.fetch } = {}) {
  const out = [];
  if (includeOfficialFeeds && typeof fetchImpl === 'function') {
    if (includeOfficialFeeds === true || includeOfficialFeeds.anime) out.push(officialAnimeUpdatesProvider({ fetchImpl }));
    if (includeOfficialFeeds === true || includeOfficialFeeds.cinema) out.push(officialCinemaUpdatesProvider({ fetchImpl }));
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
  account = null,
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
  const loadProviders = providers ?? (async () => installedProviders({ includeOfficialFeeds: await sectionsToDiscover(store, send) }));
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
    shown: shownHere,
    onEvents: async (events) => {
      if (!send) return; // بلا خادم: الخط الزمني نفسه هو السجل، ولا أحد يرفع ما ينتظر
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
  const threadOptions = { onEvents: emitThreadEvents, visible: shownHere };
  const hint = account ? topHint(account) : null;
  let pulling = null, retryTimer = null, failures = 0;
  /** الخيطان معًا: السجل المشترك، ونسخة الحساب (استعادة في أول تشغيل ثم الجديد فقط). الشاشة تُبلَّغ مع كل صفحة تصل. */
  const pullNow = async () => {
    if (!send || stopped || !ready()) return { accepted: 0, rejected: 0, events: [] };
    if (pulling) return pulling;
    clearTimer(retryTimer);
    pulling = Promise.all([
      pullSignals(store, send, { ...threadOptions, hint }).catch(() => ({ accepted: 0, rejected: 0, ok: false })),
      restoreBackup(store, send, threadOptions)
        .then((r) => (r.ok === false ? { synced: r.restored, ok: false } : syncBackup(store, send, threadOptions)))
        .catch(() => ({ synced: 0, ok: false })),
    ])
      .then(([sig, bak]) => {
        const failed = sig.ok === false || (bak.ok === false && !bak.needsServerUpdate);
        failures = failed ? failures + 1 : 0;
        const wait = PULL_RETRY_MS[failures - 1];
        if (failed && wait && !stopped) retryTimer = setTimer(() => { if (!stopped && visible()) void pullNow(); }, wait);
        return { accepted: sig.accepted + (bak.synced ?? 0), rejected: sig.rejected };
      })
      .finally(() => { pulling = null; });
    return pulling;
  };
  const onOnline = () => { failures = 0; void pullNow(); };
  globalThis.addEventListener?.('online', onOnline);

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
      // ما كُشف قبل لحظات يصل الأعضاء الآن، لا حين يُفتح هذا الجهاز بعد أيام
      kick(0);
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
    await pullNow();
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
  if (!send) void forgetUnsent(store).catch(() => {});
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
      clearTimer(retryTimer);
      globalThis.removeEventListener?.('online', onOnline);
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
    /** أحداث وصلت بطريق آخر (مرآة الخادم، الهجرة): الشاشات تُبلَّغ بها كما تُبلَّغ بالخيطين. */
    announce: emitThreadEvents,
    onProgress: engine.onProgress,
    lastTrace: () => engine.lastTrace?.() ?? null,
    get running() { return engine.running; },
    flush: () => kick(0),
  };
}
