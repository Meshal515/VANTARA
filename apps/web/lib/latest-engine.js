/**
 * VANTARA Latest-First Adaptive Engine — خطة VANTARA 600 (0 قراءات D1 للاكتشاف المحلي).
 *
 * الفلسفة: «فانتارا هو الأب، والمصادر أدوات اكتشاف»
 * 1. الخمسة أعمال حد بصري فقط: كل مصدر يعيد ~20-30 عملًا عبر `latest(1)` تُحفظ وتُوحّد كلها
 *    في SQLite، ويبثّ المصدر نتائجه فورًا للواجهة عبر `onSourceUpdate` دون انتظار أي مصدر آخر.
 * 2. خطة VANTARA 600: ميزانية اكتشاف ذكية ومرنة (ليست 600 طلب شبكة وليست رقمًا إلزاميًا).
 *    - كل مصدر يُفحص مستقلًا على الصفحة 1 كي لا يضيع أي تحديث حصري.
 *    - إذا ظلّ عدد الأعمال الموحدة دون الهدف المرن (`softTargetWorks = 600`) وتبيّن تشابه بين
 *      مصادر، يتوسّع المحرك في صفحات `latest(2..3)` من أسرع وأكثر المصادر تنوعًا، ويتوقف فور
 *      انخفاض العائد (`< 30%` أعمال جديدة) دون تأخير تدفق النتائج أبدًا.
 * 3. المسار السريع والبطيء (معيار موحّد `SLOW_HOST_MS = 1500ms` + منع تجويع البطيء):
 *    المصادر البطيئة لا تخنق السريعة، لكن بعد كل 3 إرسالات سريعة يُضمن مقعد لمصدر بطيء منتظر.
 * 4. التوقيت الصادق بلا حد 7 أيام اعتباطي وبلا رفع عند إعادة النشر:
 *    تاريخ النشر الحقيقي إن توفر (`<= now`) وإلا وقت الاكتشاف. وإذا أعاد مصدر ثانٍ نشر الفصل
 *    نفسه يُضاف كمصدر مُثبت لنفس `eventId` مع بقاء أقدم توقيت (`Math.min`) بلا رفع للصدارة.
 * 5. وعي الفصول المقفلة/المدفوعة (`isLockedUnit`): لا ترفع خط الأساس المجاني.
 * 6. الجدولة التكيفية لكل مصدر (`nextDueAt`): ساخن 5-10د، عادي 15-20د، هادئ 45-60د.
 */
import { JUMP, decide, eventId, isAbove } from './update-decision.js';
import { isSourceChallenge } from './source-verification.js';
import { normalizeTitle } from './catalog.js';

export const SLOW_HOST_MS = 1_500;
/** كم دورة يُعاد فيها فصل جديد فشل فحصه قبل أن يُترك. */
const MAX_DUE_TRIES = 5;
/** مصدر ينتظر تحققًا: أقل مدة بين محاولتين عند فتح التطبيق. */
const BLOCKED_RETRY_MS = 6 * 60 * 60_000;
export const MAX_CARRY = 1_500;
export const PLAN_600_DEFAULTS = Object.freeze({
  SOFT_TARGET_WORKS: 600,
  MAX_EXPAND_PAGES: 3,
  MIN_NEW_YIELD_RATIO: 0.30,
  MAX_EXPAND_LEADERS: 4,
});

export const ADAPTIVE_INTERVALS = Object.freeze({
  HOT_MS: 8 * 60_000,      // مصادر سريعة النشر (<= ساعتين بين التحديثات)
  NORMAL_MS: 18 * 60_000,  // مصادر متوسطة (2 - 12 ساعة)
  QUIET_MS: 50 * 60_000,   // مصادر هادئة (> 12 ساعة)
  TICK_MS: 5 * 60_000,     // نبضة تفقد خفيفة كل 5 دقائق تفحص المستحق فقط
});

export const LATEST_SLA = Object.freeze({
  CACHED_PAINT_TARGET_MS: 50,
  FIRST_LIVE_SOURCE_TARGET_MS: 1_500,
  MANUAL_TOP10_TARGET_MS: 4_000,
  PASSIVE_DISCOVERY_LATENCY_MS: 0,
  FRIEND_SIGNAL_LATENCY_MS: 5 * 60_000,
  SLOW_HOST_MS,
  DEFAULT_MOBILE_CONCURRENCY: 4,
  DEFAULT_DESKTOP_CONCURRENCY: 6,
});

const LOCKED_CHAPTER_RE = /\b(?:vip|locked|paid|coin|coins|premium|early\s*access)\b|(?:مقفل|مدفوع|حصري)/i;
const unitKey = (u) => `${u.season ?? 0}:${u.number}`;
const identityKey = (title) => normalizeTitle(title) || String(title ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function isLockedUnit(unit) {
  if (!unit || typeof unit !== 'object') return false;
  if (unit.locked === true || unit.isLocked === true || unit.paid === true) return true;
  const label = `${unit.name ?? ''} ${unit.title ?? ''} ${unit.scanlator ?? ''}`;
  return label.trim().length > 0 && LOCKED_CHAPTER_RE.test(label);
}

export function adaptiveIntervalFor(cadenceMs) {
  if (!Number.isFinite(cadenceMs) || cadenceMs <= 0) return ADAPTIVE_INTERVALS.NORMAL_MS;
  if (cadenceMs <= 2 * 3600_000) return ADAPTIVE_INTERVALS.HOT_MS;
  if (cadenceMs <= 12 * 3600_000) return ADAPTIVE_INTERVALS.NORMAL_MS;
  return ADAPTIVE_INTERVALS.QUIET_MS;
}

function defaultConcurrency() {
  return globalThis.Capacitor?.getPlatform?.() === 'android'
    ? LATEST_SLA.DEFAULT_MOBILE_CONCURRENCY
    : LATEST_SLA.DEFAULT_DESKTOP_CONCURRENCY;
}

/**
 * تجمّع ثنائي المسار (Fast-Lane / Slow-Lane) مع ضمان منع تجويع المصادر البطيئة (Anti-Starvation):
 * - المصادر البطيئة لا تحتل أكثر من `slowLimit` خانة بالتوازي حتى تتدفق السريعة فورًا.
 * - بعد كل `slowAgingThreshold` (3) إرسالات سريعة، يُمنح أول مصدر بطيء منتظر الأولوية تلقائيًا.
 */
export async function runPool(jobs, { concurrency = 6, perHost = 2, slowLimit = 1, slowAgingThreshold = 3 } = {}) {
  const queue = jobs.map((j, idx) => ({ ...j, _fallbackHost: `\u0000${j.key || idx}` }));
  const hostKeyOf = (j) => (j.host ? String(j.host) : j._fallbackHost);
  const hosts = new Map();
  let active = 0;
  let activeSlow = 0;
  let fastSinceSlow = 0;

  return new Promise((resolve) => {
    const pickNextIndex = () => {
      const hasWaitingSlow = queue.some((j) => j.slow && (hosts.get(hostKeyOf(j)) ?? 0) < perHost);
      const hasWaitingFast = queue.some((j) => !j.slow && (hosts.get(hostKeyOf(j)) ?? 0) < perHost);

      // Anti-starvation: after N fast dispatches, guarantee a slot for a waiting slow job
      if (hasWaitingSlow && activeSlow < slowLimit && fastSinceSlow >= slowAgingThreshold) {
        const idx = queue.findIndex((j) => j.slow && (hosts.get(hostKeyOf(j)) ?? 0) < perHost);
        if (idx !== -1) return idx;
      }

      for (let i = 0; i < queue.length; i++) {
        const job = queue[i];
        const h = hostKeyOf(job);
        if ((hosts.get(h) ?? 0) >= perHost) continue;
        if (job.slow && activeSlow >= slowLimit && hasWaitingFast) continue;
        return i;
      }
      return -1;
    };

    const pump = () => {
      if (!queue.length && !active) { resolve(); return; }
      while (active < concurrency && queue.length) {
        const idx = pickNextIndex();
        if (idx === -1) break;
        const job = queue.splice(idx, 1)[0];
        const h = hostKeyOf(job);
        active++;
        if (job.slow) {
          activeSlow++;
          fastSinceSlow = 0;
        } else {
          fastSinceSlow++;
        }
        hosts.set(h, (hosts.get(h) ?? 0) + 1);
        Promise.resolve().then(job.run).catch(() => {}).finally(() => {
          active--;
          if (job.slow) activeSlow--;
          hosts.set(h, Math.max(0, (hosts.get(h) ?? 1) - 1));
          pump();
        });
      }
    };
    pump();
  });
}

const withTimeout = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error('انتهت مهلة المصدر'), { code: 'SOURCE_TIMEOUT' })), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

function isVerificationError(err) {
  return isSourceChallenge(err);
}

function isUnsupportedLatestError(err) {
  const code = String(err?.code ?? '').toUpperCase();
  if (code === 'CAPABILITY_UNSUPPORTED' || code === 'UNSUPPORTED_CAPABILITY') return true;
  const msg = String(err?.message ?? '');
  return /not implemented|does not support latest|unsupported operation|لا يدعم آخر التحديثات|لا يدعم هذه الوظيفة/i.test(msg);
}

/** خلط عادل بين المصادر داخل كل مستوى أولوية حتى لا تبتلع المصادر الأولى ميزانية الفصول عند وجود عشرات المصادر. */
function interleaveCandidates(list) {
  if (list.length <= 1) return list;
  const byPriority = new Map();
  for (const c of list) {
    const p = Number.isFinite(c.priority) ? c.priority : 9;
    if (!byPriority.has(p)) byPriority.set(p, []);
    byPriority.get(p).push(c);
  }
  const out = [];
  for (const p of [...byPriority.keys()].sort((a, b) => a - b)) {
    const group = byPriority.get(p);
    const queues = new Map();
    for (const c of group) {
      const k = c.p?.key ?? c.key ?? '';
      if (!queues.has(k)) queues.set(k, []);
      queues.get(k).push(c);
    }
    for (const q of queues.values()) q.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    const keys = [...queues.keys()];
    let progress = true;
    while (progress) {
      progress = false;
      for (const k of keys) {
        const q = queues.get(k);
        if (q.length) {
          out.push(q.shift());
          progress = true;
        }
      }
    }
  }
  return out;
}

function extractVerificationHost(err, fallbackHost = null) {
  const raw = err?.data?.verificationHost
    ?? err?.verificationHost
    ?? /^Cloudflare wants a human check for ([^;]+);/i.exec(String(err?.message ?? ''))?.[1]
    ?? fallbackHost;
  return typeof raw === 'string' && raw.trim() ? raw.trim().toLowerCase() : null;
}

export function createLatestEngine({
  store,
  providers,
  identify,
  allow = () => true,
  now = () => Date.now(),
  skipWork = null,
  onListingCover = null,
  onEvents = null,
  onSourceUpdate = null,
  onProgress = null,
  concurrency = defaultConcurrency(),
  perHost = 2,
  topK = 3,
  unitBudget = 60,
  fanOut = 4,
  timeoutMs = 15_000,
  seedOnEmpty = false,
  /** ما يظهر للمستخدم من المخزن: قسم فيه أحداث لا تُعرض هنا ما زال فارغًا أمامه ويحتاج التأسيس. */
  shown = () => true,
  softTargetWorks = PLAN_600_DEFAULTS.SOFT_TARGET_WORKS,
  maxExpandPages = PLAN_600_DEFAULTS.MAX_EXPAND_PAGES,
  minNewYieldRatio = PLAN_600_DEFAULTS.MIN_NEW_YIELD_RATIO,
}) {
  let running = null;
  let aborted = false;
  let lastTraceSnapshot = null;
  const sourceListeners = new Set();
  const eventListeners = new Set();
  const progressListeners = new Set();

  const makeTrace = (mode = 'auto') => ({
    mode,
    startedAt: now(),
    durationMs: 0,
    providers: 0,
    latestCalls: 0,
    latestItems: 0,
    streamEnqueued: 0,
    unitCalls: 0,
    unitsReturned: 0,
    decideSeeded: 0,
    decideAdvanced: 0,
    putEventsInserted: 0,
    putEventsRejected: 0,
    timelineHeadCount: 0,
    firstZeroStage: null,
    dropReasons: {
      disallowed: 0,
      unidentified: 0,
      deduped: 0,
      friendSkip: 0,
      emptyUnits: 0,
      lockedOnly: 0,
      unitErrors: 0,
      latestErrors: 0,
    },
  });

  const finalizeTrace = (trace) => {
    trace.durationMs = Math.max(0, now() - trace.startedAt);
    const totalDecided = trace.decideSeeded + trace.decideAdvanced;
    if (trace.providers === 0) trace.firstZeroStage = 'providers';
    else if (trace.latestCalls > 0 && trace.latestItems === 0) trace.firstZeroStage = 'latest';
    else if (trace.unitCalls > 0 && trace.unitsReturned === 0) trace.firstZeroStage = 'units';
    else if (trace.unitsReturned > 0 && totalDecided === 0) trace.firstZeroStage = 'decideUnits';
    else if (totalDecided > 0 && trace.putEventsInserted === 0) trace.firstZeroStage = 'putEvents';
    else if (trace.putEventsInserted > 0 && trace.timelineHeadCount === 0) trace.firstZeroStage = 'timeline';
    else trace.firstZeroStage = null;
    lastTraceSnapshot = trace;
    return trace;
  };

  if (typeof onSourceUpdate === 'function') sourceListeners.add(onSourceUpdate);
  if (typeof onEvents === 'function') eventListeners.add(onEvents);
  if (typeof onProgress === 'function') progressListeners.add(onProgress);

  const emitSource = (payload) => {
    if (aborted) return;
    for (const fn of sourceListeners) { try { fn(payload); } catch {} }
  };
  const emitEvents = async (events) => {
    if (aborted || !events?.length) return;
    for (const fn of eventListeners) { try { await fn(events); } catch {} }
  };
  const emitProgress = (progress) => {
    if (aborted) return;
    for (const fn of progressListeners) { try { fn(progress); } catch {} }
  };

  async function snapshotOf(key) {
    return (await store.getSnapshot(`latest:${key}`))?.payload ?? null;
  }

  async function readProfiles() {
    return (await store.getMeta('engine.profiles')) ?? {};
  }

  // دورة وتحديث مصدر واحد قد يتزامنان، وكل منهما يحمل نسخته من الملفات. الكتابة تدمج المفاتيح التي
  // لمسها الكاتب وحده فوق أحدث المحفوظ، وتمر بطابور واحد: لا يمحو أحدهما حال مصدر حدّثه الآخر.
  let metaChain = Promise.resolve();
  const serialMeta = (fn) => {
    const run = metaChain.then(fn, fn);
    metaChain = run.catch(() => {});
    return run;
  };

  async function writeProfiles(profiles, touched) {
    if (aborted || !touched?.size) return;
    const keys = [...touched];
    await serialMeta(async () => {
      const latest = await readProfiles();
      for (const k of keys) if (profiles[k]) latest[k] = profiles[k];
      await store.setMeta('engine.profiles', latest);
    });
  }

  async function writeAffinity(affinity) {
    if (aborted) return;
    await serialMeta(async () => {
      const latest = await readAffinity();
      for (const [pair, n] of Object.entries(affinity)) latest[pair] = Math.max(Number(latest[pair]) || 0, Number(n) || 0);
      await store.setMeta('engine.affinity', latest);
    });
  }

  // كتابات خط الفصول لعمل واحد تمر واحدة بعد الأخرى: المخازن الثلاثة تستبدل الصف كما هو،
  // فقراءة قديمة تُكتب بعد أحدث منها كانت تُرجع الخط إلى الوراء.
  const workLocks = new Map();
  async function withWork(work, fn) {
    const before = workLocks.get(work) ?? Promise.resolve();
    let release;
    const mine = new Promise((r) => { release = r; });
    const chained = before.then(() => mine);
    workLocks.set(work, chained);
    await before;
    try {
      return await fn();
    } finally {
      release();
      if (workLocks.get(work) === chained) workLocks.delete(work);
    }
  }

  async function readAffinity() {
    return (await store.getMeta('engine.affinity')) ?? {};
  }

  function noteAffinity(affinity, srcA, srcB) {
    if (!srcA || !srcB || srcA === srcB) return;
    const pair = srcA < srcB ? `${srcA}|${srcB}` : `${srcB}|${srcA}`;
    affinity[pair] = Math.min(100, (Number(affinity[pair]) || 0) + 1);
  }

  function affinityScore(affinity, srcA, srcB) {
    if (!srcA || !srcB || srcA === srcB) return 0;
    const pair = srcA < srcB ? `${srcA}|${srcB}` : `${srcB}|${srcA}`;
    return Number(affinity[pair]) || 0;
  }

  function updateSourceProfile(profiles, key, {
    ok, ms, verification = false, verificationHost = null, unsupported = false, empty = false, error = null, newEvents = 0, uniqueWorks = 0, ts,
  }) {
    const prev = profiles[key] ?? {
      ewmaMs: 700,
      failures: 0,
      hits: 0,
      lastHitAt: 0,
      cadenceMs: 6 * 3600_000,
      needsVerification: false,
      verificationHost: null,
      unsupportedLatest: false,
      lastStatus: null,
      lastError: null,
      backoffUntil: 0,
      nextDueAt: 0,
      avgUniqueWorks: 0,
    };
    const ewmaMs = Number.isFinite(ms) ? Math.round(prev.ewmaMs * 0.65 + ms * 0.35) : prev.ewmaMs;
    if (unsupported) {
      profiles[key] = {
        ...prev,
        ewmaMs,
        needsVerification: false,
        verificationHost: null,
        unsupportedLatest: true,
        lastStatus: 'unsupported',
        lastError: error ?? 'CAPABILITY_UNSUPPORTED',
        backoffUntil: Number.MAX_SAFE_INTEGER,
        nextDueAt: Number.MAX_SAFE_INTEGER,
        lastAttemptAt: ts,
      };
      return profiles[key];
    }
    if (verification) {
      profiles[key] = {
        ...prev,
        ewmaMs,
        needsVerification: true,
        verificationHost: verificationHost ?? prev.verificationHost ?? null,
        unsupportedLatest: false,
        lastStatus: 'verification_required',
        lastError: error,
        lastAttemptAt: ts,
      };
      return profiles[key];
    }
    if (!ok) {
      const failures = (prev.failures ?? 0) + 1;
      const backoffMs = Math.min(60 * 60_000, 60_000 * 2 ** Math.min(6, failures - 1));
      profiles[key] = {
        ...prev,
        ewmaMs,
        failures,
        lastStatus: 'error',
        lastError: error,
        backoffUntil: ts + backoffMs,
        nextDueAt: ts + backoffMs,
        lastAttemptAt: ts,
      };
      return profiles[key];
    }
    const { cadenceMs, lastHitAt } = cadenceAfter(prev, newEvents, ts);
    const nextInterval = adaptiveIntervalFor(cadenceMs);
    const avgUniqueWorks = uniqueWorks > 0
      ? Math.round((prev.avgUniqueWorks ?? uniqueWorks) * 0.6 + uniqueWorks * 0.4)
      : (prev.avgUniqueWorks ?? 0);
    profiles[key] = {
      ...prev,
      ewmaMs,
      failures: 0,
      needsVerification: false,
      verificationHost: null,
      unsupportedLatest: false,
      lastStatus: empty ? 'empty' : 'success',
      lastError: null,
      backoffUntil: 0,
      hits: (prev.hits ?? 0) + newEvents,
      lastHitAt,
      cadenceMs,
      avgUniqueWorks,
      nextDueAt: ts + nextInterval,
      lastSuccessAt: ts,
      lastAttemptAt: ts,
    };
    return profiles[key];
  }

  function cadenceAfter(prev, newEvents, ts) {
    let cadenceMs = prev.cadenceMs ?? 6 * 3600_000;
    let lastHitAt = prev.lastHitAt ?? 0;
    if (newEvents > 0) {
      if (lastHitAt > 0 && ts > lastHitAt) {
        const delta = Math.max(10 * 60_000, Math.min(7 * 86_400_000, ts - lastHitAt));
        cadenceMs = Math.round(cadenceMs * 0.7 + delta * 0.3);
      }
      lastHitAt = ts;
    }
    return { cadenceMs, lastHitAt };
  }

  /**
   * ملف المصدر يُكتب بعد طلب «الأحدث» مباشرة، والفصول الجديدة تُكتشف بعده في الإثراء. هنا يُحتسب ما
   * كشفه المصدر فعلًا (تقدّم حقيقي لا تأسيس)، فيصير المصدر الذي ينشر كثيرًا «ساخنًا» ويُفحص أسرع.
   */
  function applyHits(profiles, key, newEvents, ts) {
    const prev = profiles[key];
    if (!prev || newEvents <= 0 || prev.lastStatus === 'unsupported') return;
    const { cadenceMs, lastHitAt } = cadenceAfter(prev, newEvents, ts);
    const from = prev.lastSuccessAt ?? ts;
    profiles[key] = {
      ...prev,
      hits: (prev.hits ?? 0) + newEvents,
      cadenceMs,
      lastHitAt,
      nextDueAt: prev.backoffUntil > ts ? prev.nextDueAt : from + adaptiveIntervalFor(cadenceMs),
    };
  }

  /**
   * يقرر وحدات عمل من مصدر واحد:
   * - يستبعد الفصول المقفلة/VIP من رفع خط الأساس المجاني.
   * - لا قاعدة 7 أيام اعتباطية: تاريخ النشر الحقيقي (`<= t`) إن توفر، وإلا وقت الرصد الصادق (`publishedAt: null`).
   * - إذا كان الفصل مسجلًا أصلًا عند `mark` وأعاد مصدر ثانٍ نشره لاحقًا، يُضاف المصدر المُثبت إلى
   *   الحدث نفسه (`eventId`) دون رفع توقيت الحدث للصدارة (`mergeEvent` يحفظ أقدم `at`).
   * - عند التأسيس الأولي (`bootstrap = true` في حساب/تثبيت جديد فارغ أو حساب قديم له marks بلا events):
   *   يسجّل أحدث فصل مجاني حقيقي بتاريخه الصادق (`observedAdvance: false`) دون بثه كإشارة جديدة.
   */
  function decideUnits(p, item, work, rawUnits, stats, opts = {}) {
    return withWork(work, () => decideUnitsLocked(p, item, work, rawUnits, stats, opts));
  }

  async function decideUnitsLocked(p, item, work, rawUnits, stats, { bootstrap = false } = {}) {
    if (aborted) return [];
    const rawList = rawUnits ?? [];
    const units = rawList.filter((u) => !isLockedUnit(u));
    if (!units.length) {
      if (stats.trace) {
        if (rawList.length > 0) stats.trace.dropReasons.lockedOnly++;
        else stats.trace.dropReasons.emptyUnits++;
      }
      return [];
    }
    const kind = item?.kind === 'movie' ? 'movie' : p.section === 'manga' ? 'chapter' : 'episode';
    const t = now();
    const [mark] = await store.getMarks([work]);
    const srcMark = (await store.getSourceMarks(work)).find((m) => m.sourceId === p.key);
    const raise = async (unit, { work: w = true, source = true } = {}) => {
      if (aborted) return;
      const m = { season: unit.season ?? null, number: unit.number };
      if (w && (!mark || isAbove(m, mark))) await store.putMarks([{ work, section: p.section, ...m, baselineAt: mark?.baselineAt ?? t, updatedAt: t }]);
      if (source && (!srcMark || isAbove(m, srcMark))) await store.putSourceMarks([{ work, sourceId: p.key, ...m, updatedAt: t }]);
    };
    const recordPut = (res) => {
      if (!stats.trace || !res) return;
      stats.trace.putEventsInserted += Number(res.inserted ?? 0) + Number(res.updated ?? 0);
      stats.trace.putEventsRejected += Number(res.rejected ?? 0);
    };

    if (kind === 'movie') {
      const dated = units.find((u) => Number.isFinite(u.publishedAt) && u.publishedAt > 0 && u.publishedAt <= t);
      if (!dated) return [];
      const movieUnit = { season: null, number: 0 };
      const mid = eventId(work, 'movie', null, null);
      const already = typeof store.getEvent === 'function' ? await store.getEvent(mid).catch(() => null) : null;
      await raise(movieUnit, { work: !mark, source: !srcMark });
      const movieEvent = {
        id: mid,
        work,
        section: p.section,
        kind: 'movie',
        season: null,
        number: 0,
        title: item.title,
        cover: item.cover ?? null,
        at: Math.min(dated.publishedAt, t),
        publishedAt: Math.min(dated.publishedAt, t),
        firstSeenAt: t,
        observedAdvance: !already && (!bootstrap || p.family === 'official'),
        sources: [{ s: p.key, ...(item.url ? { u: item.url } : {}), t: item.title }],
      };
      const putRes = await store.putEvents([movieEvent], { origin: 'local' });
      recordPut(putRes);
      if (already) return [];
      if (stats.trace) stats.trace[bootstrap ? 'decideSeeded' : 'decideAdvanced'] += 1;
      stats.events += 1;
      stats.created.push(movieEvent);
      return [movieEvent];
    }

    // قاعدة رسمية بمعرّف وتاريخ بث معلنين: كل حلقة مؤرخة حدث بوقتها، كما يقرر الخادم (decide). خط الأساس للمصادر التي
    // لا يُعرف منها إلا «أعلى فصل»؛ هنا كان يبتلع أول حلقة تُرى لكل عمل ولا يشارك الأصحاب شيئًا من أول فحص
    if (p.family === 'official') {
      const known = new Set();
      const dated = units.filter((u) => Number.isFinite(u.publishedAt) && u.publishedAt > 0 && u.publishedAt <= t);
      const events = dated.map((u) => ({
        id: eventId(work, kind, u.season ?? null, u.number), work, section: p.section, kind, season: u.season ?? null, number: u.number,
        title: item.title, cover: item.cover ?? null, at: u.publishedAt, publishedAt: u.publishedAt, firstSeenAt: t, observedAdvance: true,
        sources: [{ s: p.key, ...(item.url ? { u: item.url } : {}), t: item.title }],
      }));
      await Promise.all(events.map(async (e) => { if (await store.getEvent(e.id)) known.add(e.id); }));
      const fresh = events.filter((e) => !known.has(e.id));
      if (!fresh.length || aborted) return [];
      recordPut(await store.putEvents(fresh, { origin: 'local' }));
      const top = [...dated].sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || a.number - b.number).at(-1);
      await raise(top);
      if (stats.trace) stats.trace.decideAdvanced += fresh.length;
      stats.hitsBySource?.set(p.key, (stats.hitsBySource.get(p.key) ?? 0) + fresh.length);
      stats.events += fresh.length;
      stats.created.push(...fresh);
      return fresh;
    }

    const limit = JUMP[kind];
    const sorted = [...units].sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || a.number - b.number);
    const top = sorted[sorted.length - 1];

    if (!mark) {
      const first = decide({ kind, units: sorted.map((u) => ({ season: u.season ?? null, number: u.number, publishedAt: null })) }, null).mark;
      await raise(first, { work: true, source: true });
      stats.baselined++;
      if (!bootstrap || aborted) return [];
      const matchedUnit = sorted.find((u) => (u.season ?? null) === (first.season ?? null) && u.number === first.number) ?? top;
      const hasValidDate = Number.isFinite(matchedUnit?.publishedAt) && matchedUnit.publishedAt > 0 && matchedUnit.publishedAt <= t;
      const seededEvent = {
        id: eventId(work, kind, first.season ?? null, first.number),
        work,
        section: p.section,
        kind,
        season: first.season ?? null,
        number: first.number,
        title: item.title,
        cover: item.cover ?? null,
        at: hasValidDate ? Math.min(matchedUnit.publishedAt, t) : t,
        publishedAt: hasValidDate ? Math.min(matchedUnit.publishedAt, t) : null,
        firstSeenAt: t,
        observedAdvance: false,
        sources: [{ s: p.key, ...(item.url ? { u: item.url } : {}), t: item.title }],
      };
      const putRes = await store.putEvents([seededEvent], { origin: 'local' });
      recordPut(putRes);
      if (stats.trace) stats.trace.decideSeeded += 1;
      stats.events += 1;
      stats.created.push(seededEvent);
      return [seededEvent];
    }

    const base = srcMark && isAbove(srcMark, mark) ? srcMark : mark;
    const fresh = sorted.filter((u) => isAbove(u, base) && (((u.season ?? 0) > (base.season ?? 0)) ? (u.season ?? 0) === (base.season ?? 0) + 1 && u.number <= limit : u.number - base.number <= limit));
    if (!fresh.length) {
      const matchMark = sorted.find((u) => (u.season ?? null) === (mark.season ?? null) && u.number === mark.number);
      // إصلاح #16: الحسابات القديمة التي تملك marks دون events في SQLite كانت تعود فارغة للأبد.
      // في حالة التأسيس الأولي (`bootstrap`) نتحقق إن كان الحدث غائبًا فعلًا من المخزن وننشئ حدث تأسيس صادق.
      if (bootstrap && !aborted) {
        const seedUnit = matchMark ?? top;
        const seedId = eventId(work, kind, seedUnit.season ?? null, seedUnit.number);
        const alreadyInStore = typeof store.getEvent === 'function' ? await store.getEvent(seedId).catch(() => null) : null;
        if (!alreadyInStore) {
          await raise(seedUnit, { work: false, source: true });
          const hasValidDate = Number.isFinite(seedUnit.publishedAt) && seedUnit.publishedAt > 0 && seedUnit.publishedAt <= t;
          const seededEvent = {
            id: seedId,
            work,
            section: p.section,
            kind,
            season: seedUnit.season ?? null,
            number: seedUnit.number,
            title: item.title,
            cover: item.cover ?? null,
            at: hasValidDate ? Math.min(seedUnit.publishedAt, t) : t,
            publishedAt: hasValidDate ? Math.min(seedUnit.publishedAt, t) : null,
            firstSeenAt: t,
            observedAdvance: false,
            sources: [{ s: p.key, ...(item.url ? { u: item.url } : {}), t: item.title }],
          };
          const putRes = await store.putEvents([seededEvent], { origin: 'local' });
          recordPut(putRes);
          if (stats.trace) stats.trace.decideSeeded += 1;
          stats.events += 1;
          stats.created.push(seededEvent);
          return [seededEvent];
        }
      }
      // لحاق مصدر آخر بنفس الفصل الموجود عند mark: يثبت توفر المصدر في الحدث دون رفع التوقيت للصدارة
      if (matchMark && (!srcMark || isAbove(matchMark, srcMark))) {
        await raise(matchMark, { work: false, source: true });
        const hasValidDate = Number.isFinite(matchMark.publishedAt) && matchMark.publishedAt > 0 && matchMark.publishedAt <= t;
        const attachEvent = {
          id: eventId(work, kind, matchMark.season ?? null, matchMark.number),
          work,
          section: p.section,
          kind,
          season: matchMark.season ?? null,
          number: matchMark.number,
          title: item.title,
          cover: item.cover ?? null,
          at: hasValidDate ? Math.min(matchMark.publishedAt, t) : t,
          publishedAt: hasValidDate ? Math.min(matchMark.publishedAt, t) : null,
          firstSeenAt: t,
          observedAdvance: false,
          sources: [{ s: p.key, ...(item.url ? { u: item.url } : {}), t: item.title }],
        };
        const putRes = await store.putEvents([attachEvent], { origin: 'local' });
        recordPut(putRes);
      } else if (!isAbove(top, mark)) {
        await raise(top, { work: false });
      } else if (!srcMark) {
        await raise(mark, { work: false });
      }
      return [];
    }

    const events = fresh.map((u) => {
      const hasValidDate = Number.isFinite(u.publishedAt) && u.publishedAt > 0 && u.publishedAt <= t;
      const at = hasValidDate ? Math.min(u.publishedAt, t) : t;
      return {
        id: eventId(work, kind, u.season ?? null, u.number),
        work,
        section: p.section,
        kind,
        season: u.season ?? null,
        number: u.number,
        title: item.title,
        cover: item.cover ?? null,
        at,
        publishedAt: hasValidDate ? Math.min(u.publishedAt, t) : null,
        firstSeenAt: t,
        observedAdvance: true,
        sources: [{ s: p.key, ...(item.url ? { u: item.url } : {}), t: item.title }],
      };
    });
    if (aborted) return [];
    const putRes = await store.putEvents(events, { origin: 'local' });
    recordPut(putRes);
    if (stats.trace) stats.trace.decideAdvanced += events.length;
    stats.hitsBySource?.set(p.key, (stats.hitsBySource.get(p.key) ?? 0) + events.length);
    await raise(fresh[fresh.length - 1]);
    stats.events += events.length;
    stats.created.push(...events);
    return events;
  }

  /** الاكتشاف السلبي: يغذّي SQLite و«الكل» فور البحث أو تصفح العمل أو فتح فصوله (0 HTTP). */
  async function observeLocal({ work, section = 'manga', title, cover = null, source, units }) {
    if (aborted || !work || !source?.s || !Array.isArray(units) || !units.length) return [];
    const stats = { created: [], events: 0, baselined: 0 };
    const created = await decideUnits(
      { key: source.s, section },
      { title, cover, url: source.u ?? '' },
      work,
      units,
      stats,
    );
    if (created.length) await emitEvents(created);
    return created;
  }

  /**
   * `seen`: عمل فُحص في هذه الدورة ← كم حدثًا أنشأ. `inFlightWorks`: عمل يُفحص الآن ← وعد بالعدد نفسه.
   * عمل وجد فحصه الأول جديدًا انتشر لنظرائه، فلا يُعاد. وعمل لم يجد فحصه الأول شيئًا يُفحص ثانية من
   * مصدر صعد فيه العمل (أولوية 0 أو 1): مرآة متأخرة لا تُخفي فصلًا نزل عند غيرها.
   */
  async function check(p, item, all, stats, seen, affinity, { bootstrap = false, inFlightWorks = null, failedWorkSources = null, failedItems = null, priority = 2 } = {}) {
    if (aborted) return;
    if (!allow(p, item)) {
      stats.skipped++;
      if (stats.trace) stats.trace.dropReasons.disallowed++;
      return;
    }
    const work = await identify(p, item);
    if (!work) {
      stats.unidentified++;
      if (stats.trace) stats.trace.dropReasons.unidentified++;
      return;
    }
    while (inFlightWorks?.has(work)) {
      if (aborted) return;
      await inFlightWorks.get(work).catch(() => 0);
    }
    if (seen.has(work) && (seen.get(work) > 0 || priority > 1)) {
      stats.deduped++;
      if (stats.trace) stats.trace.dropReasons.deduped++;
      return;
    }
    if (item?.cover && typeof onListingCover === 'function') {
      try { onListingCover({ work, cover: item.cover, sourceId: p.key, url: item.url ?? null, title: item.title ?? '' }); } catch {}
    }
    if (skipWork && await skipWork(p, work)) {
      stats.friendSkip++;
      if (stats.trace) stats.trace.dropReasons.friendSkip++;
      return;
    }
    // إصلاح #27: لا يُسجَّل العمل في `seen` قبل نجاح جلب الفصول، فإن فشل هذا المصدر (مهلة/Cloudflare/خطأ)
    // جرّبه المصدر البديل في الدورة نفسها. ومن ينتظر فحصًا جاريًا لنفس العمل يعرف نتيجته قبل أن يقرر.
    let settle;
    const flight = new Promise((r) => { settle = r; });
    inFlightWorks?.set(work, flight);
    let created = [];
    try {
      let units;
      try {
        stats.unitCalls++;
        if (stats.trace) stats.trace.unitCalls++;
        units = await withTimeout(p.units(item.ref), timeoutMs);
        if (stats.trace) stats.trace.unitsReturned += (units?.length ?? 0);
      } catch (err) {
        failedWorkSources?.add(`${p.key}|${work}`);
        failedItems?.add(`${p.key}|${item.url}`);
        if (stats.trace) stats.trace.dropReasons.unitErrors++;
        throw err;
      }
      if (aborted) return;
      created = await decideUnits(p, item, work, units, stats, { bootstrap });
      seen.set(work, Math.max(seen.get(work) ?? 0, created.length));
    } finally {
      if (inFlightWorks?.get(work) === flight) inFlightWorks.delete(work);
      settle(created.length);
    }
    if (!created.length || aborted) return;
    await emitEvents(created);

    // إثبات التوفر في المصادر النظيرة بالتوازي (لا يُنسب فصل لمصدر دون إثبات فعلي عبر q.units)
    const peers = all
      .filter((q) => q !== p && q.section === p.section && !failedWorkSources?.has(`${q.key}|${work}`) && q.snapshot?.items?.some((x) => x.title && x.ref && identityKey(x.title) === identityKey(item.title)))
      .sort((a, b) => affinityScore(affinity, p.key, b.key) - affinityScore(affinity, p.key, a.key))
      .slice(0, fanOut);

    await Promise.allSettled(peers.map(async (q) => {
      if (aborted) return;
      const hit = q.snapshot.items.find((x) => identityKey(x.title) === identityKey(item.title));
      if (!allow(q, hit)) return;
      try {
        stats.unitCalls++;
        stats.fanOut++;
        if (stats.trace) stats.trace.unitCalls++;
        const peerUnits = (await withTimeout(q.units(hit.ref), timeoutMs)).filter((u) => !isLockedUnit(u));
        if (stats.trace) stats.trace.unitsReturned += peerUnits.length;
        const have = new Set(peerUnits.map(unitKey));
        const matched = created.filter((e) => have.has(`${e.season ?? 0}:${e.number}`));
        if (matched.length && !aborted) {
          noteAffinity(affinity, p.key, q.key);
          const peerTop = matched.at(-1);
          const add = matched.map((e) => ({ ...e, sources: [{ s: q.key, ...(hit.url ? { u: hit.url } : {}), t: hit.title }] }));
          await withWork(peerTop.work, async () => {
            const old = (await store.getSourceMarks(peerTop.work)).find((m) => m.sourceId === q.key);
            const m = { season: peerTop.season, number: peerTop.number };
            if (!old || isAbove(m, old)) {
              await store.putSourceMarks([{ work: peerTop.work, sourceId: q.key, ...m, updatedAt: now() }]);
            }
            await store.putEvents(add, { origin: 'local' });
          });
          await emitEvents(add);
        }
      } catch {
        stats.errors++;
        if (stats.trace) stats.trace.dropReasons.unitErrors++;
      }
    }));
  }

  /** فحص مصدر واحد فورًا (عند تثبيت مصدر جديد أو بعد نجاح تحقق Cloudflare). */
  async function refreshSource(sourceKey) {
    if (aborted) return null;
    const list = await providers();
    const p = list.find((x) => x.key === sourceKey);
    if (!p || aborted) return null;
    // الموفّرون كائنات جديدة في كل نداء: نظراء القسم يحتاجون لقطاتهم المحفوظة ليعمل الفحص المتقاطع.
    await Promise.all(list
      .filter((q) => q !== p && q.section === p.section && !q.snapshot)
      .map(async (q) => { const snap = await snapshotOf(q.key).catch(() => null); if (snap && !q.snapshot) q.snapshot = { items: [...(snap.items ?? [])] }; }));
    if (aborted) return null;
    const profiles = await readProfiles();
    const affinity = await readAffinity();
    const prev = await snapshotOf(p.key);
    const existingCount = seedOnEmpty
      ? ((await store.timeline(p.section || 'manga', { limit: 100 }).catch(() => null))?.events?.filter(shown).length ?? 0)
      : 6;
    const needsInitialSeed = seedOnEmpty && existingCount < 5;
    emitSource({
      sourceId: p.key,
      status: prev?.items?.length ? 'revalidating' : 'loading',
      ...(prev?.items?.length ? { items: prev.items.slice(0, 5), allItems: prev.items, totalItems: prev.items.length } : {}),
    });
    const trace = makeTrace('source');
    trace.providers = 1;
    const stats = { created: [], friendSkip: 0, deduped: 0, providers: 1, latestCalls: 0, unitCalls: 0, fanOut: 0, events: 0, baselined: 0, firstSeen: 0, skipped: 0, unidentified: 0, errors: 0, carried: 0, expandedPages: 0, unifiedWorks: 0, hitsBySource: new Map(), trace };
    const started = now();
    stats.latestCalls++;
    trace.latestCalls++;
    try {
      const page = await withTimeout(p.latest(1), timeoutMs);
      if (aborted) return stats;
      const items = (page?.items ?? []).filter((x) => x?.url && x?.title);
      trace.latestItems += items.length;
      p.snapshot = { items: items.map(({ ref, title, url, cover }) => ({ ref, title, url, cover })) };
      const fetchedAt = now();
      await store.putSnapshots([{ sourceId: `latest:${p.key}`, payload: p.snapshot, fetchedAt }]);
      stats.unifiedWorks = new Set(items.map((x) => identityKey(x.title)).filter(Boolean)).size;
      const status = items.length ? 'success' : 'empty';
      emitSource({
        sourceId: p.key,
        items: p.snapshot.items.slice(0, 5),
        allItems: p.snapshot.items,
        totalItems: p.snapshot.items.length,
        fetchedAt,
        status,
      });
      const seen = new Map();
      const inFlightWorks = new Map();
      const failedWorkSources = new Set();
      const before = prev ? new Map((prev.items ?? []).map((x, idx) => [x.url, idx])) : null;
      // القاعدة الرسمية قائمتها أسبوع كامل: ما لا يُفحص في أول مرة لا يعود «جديدًا» بعدها
      const seedCap = p.family === 'official' ? 50 : Math.max(topK, 3);
      const targets = before
        ? items
            .map((item, i) => {
              const was = before.get(item.url);
              return { item, priority: was == null ? 0 : was > i ? 1 : i < topK ? 2 : null };
            })
            .filter((t) => t.priority != null)
            .slice(0, p.family === 'official' ? 16 : 8)
        : (needsInitialSeed || p.family === 'official' ? items.slice(0, seedCap).map((item) => ({ item, priority: 1 })) : []);
      for (const { item, priority } of targets) {
        if (aborted) break;
        await check(p, item, list, stats, seen, affinity, { bootstrap: needsInitialSeed, inFlightWorks, failedWorkSources, priority }).catch(() => { stats.errors++; });
      }
      updateSourceProfile(profiles, p.key, {
        ok: true,
        ms: now() - started,
        empty: !items.length,
        newEvents: stats.hitsBySource.get(p.key) ?? 0,
        uniqueWorks: stats.unifiedWorks,
        ts: now(),
      });
    } catch (err) {
      stats.errors++;
      trace.dropReasons.latestErrors++;
      const unsupported = isUnsupportedLatestError(err);
      const needsVerification = !unsupported && isVerificationError(err);
      const verificationHost = needsVerification ? extractVerificationHost(err, p.host) : null;
      updateSourceProfile(profiles, p.key, {
        ok: false,
        ms: now() - started,
        unsupported,
        verification: needsVerification,
        verificationHost,
        error: err?.message ?? null,
        ts: now(),
      });
      emitSource({
        sourceId: p.key,
        status: unsupported ? 'unsupported' : (needsVerification ? 'verification_required' : 'error'),
        verificationHost,
        error: err?.message ?? null,
      });
    }
    if (!aborted) {
      await writeProfiles(profiles, new Set([p.key]));
      await writeAffinity(affinity);
      if (typeof store.timeline === 'function') {
        const headAfter = await store.timeline(p.section || 'manga', { limit: 20 }).catch(() => null);
        trace.timelineHeadCount = Array.isArray(headAfter?.events) ? headAfter.events.length : 0;
      } else {
        trace.timelineHeadCount = trace.putEventsInserted;
      }
      finalizeTrace(trace);
    }
    return stats;
  }

  let activeHeadSet = new Set();
  let streamDrainResolve = null;

  /**
   * دورة خطة VANTARA 600 الذكية المتدفقة (Streaming Enrichment):
   * 1. كل مصدر يُفحص مستقلًا على الصفحة 1 (استقبال كامل الـ 20-30 عملًا وبثها فورًا، و4-5 حد بصري فقط).
   * 2. Streaming Enrichment: فور انتهاء أي مصدر سريع من `latest(1)` يبدأ إثراء فصول أولى مرشحيه بالتوازي
   *    دون انتظار المصادر البطيئة أو توسّع الصفحات 2..3.
   * 3. في `mode: 'auto'` تُفحص المصادر المستحقة فقط (`nextDueAt <= now`) وتُستبعد المصادر غير الداعمة لـLatest نهائيًا.
   * 4. عدالة الجدولة وحفظ التقدم التدريجي (`profiles` + `engine.carry` حتى 1500 مرشح بخلط عادل بين المصادر).
   */
  async function runCycle({ mode = 'auto', prioritySourceIds = [], dueOnly = false, catchUp = false } = {}) {
    const seen = new Map();
    const inFlightWorks = new Map();
    const touched = new Set();
    const failedWorkSources = new Set();
    const failedItems = new Set();
    /**
     * جديد لم تُفحص فصوله بعد يُكتب «مستحقًا» (due = كم مرة فشل) داخل اللقطة نفسها. كانت اللقطة تُحفظ قبل الفحص، فعنصر
     * فشل طلب فصوله أو أُغلق التطبيق قبله يُرى في الدورة التالية قديمًا، ولا يظهر فصله أبدًا حتى ينزل الذي بعده.
     */
    const due = new Map(); // المصدر ← (الرابط ← المرات)
    const written = new Map(); // المصدر ← آخر لقطة كُتبت في هذه الدورة
    const saveSnapshot = async (p, fetchedAt) => {
      const owed = due.get(p.key);
      written.set(p.key, { p, fetchedAt });
      const items = (p.snapshot?.items ?? []).map(({ due: _old, ...x }) => (owed?.has(x.url) ? { ...x, due: owed.get(x.url) } : x));
      await store.putSnapshots([{ sourceId: `latest:${p.key}`, payload: { ...p.snapshot, items }, fetchedAt }]);
    };
    const owe = (p, item, tries = 0) => { if (!due.has(p.key)) due.set(p.key, new Map()); due.get(p.key).set(item.url, tries); };
    const unifiedWorkKeys = new Set();
    const sourceWorkSets = new Map();
    const overflowedSources = new Set();
    const trace = makeTrace(mode);
    const stats = {
      created: [], friendSkip: 0, deduped: 0, providers: 0, latestCalls: 0, unitCalls: 0,
      fanOut: 0, events: 0, baselined: 0, firstSeen: 0, skipped: 0, unidentified: 0,
      errors: 0, carried: 0, skippedNotDue: 0, expandedPages: 0, unifiedWorks: 0, mode, trace,
      hitsBySource: new Map(),
    };
    if (aborted) return stats;
    const rawList = await providers();
    if (aborted) return stats;
    stats.providers = rawList.length;
    trace.providers = rawList.length;
    const profiles = await readProfiles();
    const affinity = await readAffinity();

    // التأسيس الأول يُقرَّر لكل قسم من خطه هو: مكتبة أنمي بلا مانجا ليست «فارغة».
    const sections = [...new Set(rawList.map((p) => p.section || 'manga'))];
    const seedBySection = new Map();
    for (const sec of sections) {
      const existing = seedOnEmpty && typeof store.timeline === 'function'
        ? ((await store.timeline(sec, { limit: 100 }).catch(() => null))?.events?.filter(shown).length ?? 0)
        : (seedOnEmpty ? 0 : 6);
      seedBySection.set(sec, seedOnEmpty && existing < 5);
    }
    const needsSeed = (p) => seedBySection.get(p.section || 'manga') === true;

    const prioritySet = new Set(prioritySourceIds);
    const rrOffset = rawList.length > 1 ? Number((await store.getMeta('engine.rrCursor')) ?? 0) % rawList.length : 0;
    let ordered;
    if (mode === 'manual' || mode === 'boot' || prioritySet.size > 0) {
      const head = rawList.filter((p, idx) => prioritySet.has(p.key) || (prioritySet.size === 0 && idx < 10));
      const headKeys = new Set(head.map((p) => p.key));
      activeHeadSet = headKeys;
      const tail = rawList.filter((p) => !headKeys.has(p.key));
      ordered = [...head, ...tail];
    } else {
      activeHeadSet = new Set(rawList.slice(0, 10).map((p) => p.key));
      ordered = rrOffset > 0 ? [...rawList.slice(rrOffset), ...rawList.slice(0, rrOffset)] : rawList;
      if (rawList.length > 1) {
        await store.setMeta('engine.rrCursor', (rrOffset + Math.max(1, Math.min(8, Math.ceil(rawList.length / 4)))) % rawList.length);
      }
    }

    const candidates = [];
    const dispatchedKeys = new Set();
    const streamedWorks = new Set();
    const streamingQueue = [];
    const streamLimit = Math.max(1, Math.min(3, Math.floor(concurrency / 2) || 1));
    let activeStream = 0;
    let streamedCount = 0;
    const streamBudget = Math.max(1, Math.floor(unitBudget * 0.6));
    streamDrainResolve = null;
    const streamPromises = [];

    const pumpStream = () => {
      while (!aborted && activeStream < streamLimit && streamingQueue.length > 0) {
        const c = streamingQueue.shift();
        activeStream++;
        const job = Promise.resolve()
          .then(() => check(c.p, c.item, ordered, stats, seen, affinity, { bootstrap: Boolean(c.bootstrap), inFlightWorks, failedWorkSources, failedItems, priority: c.priority }))
          .catch(() => { stats.errors++; })
          .finally(() => {
            activeStream--;
            pumpStream();
            if (activeStream === 0 && streamingQueue.length === 0 && streamDrainResolve) {
              const fn = streamDrainResolve;
              streamDrainResolve = null;
              fn();
            }
          });
        streamPromises.push(job);
      }
    };

    const enqueueStream = (c) => {
      if (aborted || streamedCount >= streamBudget) return false;
      const ck = `${c.p.key}|${c.item.url}`;
      if (dispatchedKeys.has(ck)) return false;
      // Avoid burning streamBudget on multiple mirrors of the same title across sources;
      // alternate mirrors remain in `candidates` (Wave 2) if the primary source fails or is stale.
      const wk = `${c.p.section ?? 'manga'}|${identityKey(c.item.title)}`;
      if (wk && streamedWorks.has(wk)) return false;
      dispatchedKeys.add(ck);
      if (wk) streamedWorks.add(wk);
      streamedCount++;
      trace.streamEnqueued++;
      streamingQueue.push(c);
      pumpStream();
      return true;
    };

    let completedSources = 0;
    let dirtyProfiles = 0;
    const maybeFlushProfiles = async () => {
      dirtyProfiles++;
      if (!aborted && dirtyProfiles >= 5) {
        dirtyProfiles = 0;
        await writeProfiles(profiles, touched).catch(() => {});
      }
    };
    const totalSources = ordered.length;
    emitProgress({ mode, completed: 0, total: totalSources, done: false });

    await runPool(ordered.map((p, sourceOrder) => {
      const prof = profiles[p.key];
      const slow = (prof?.ewmaMs ?? 0) >= SLOW_HOST_MS;
      return {
        key: p.key,
        host: p.host,
        slow,
        run: async () => {
          if (aborted) return;
          const ts = now();
          // اللقطة السابقة تُحمَّل قبل أي تخطٍّ: المصدر غير المستحق يبقى قادرًا على خدمة المؤجَّل والفحص المتقاطع.
          const prev = await snapshotOf(p.key);
          if (aborted) return;
          if (prev && !p.snapshot) p.snapshot = { items: [...(prev.items ?? [])] };
          // إصلاح #15: المصادر التي أعلنت أو ثبت أنها لا تدعم Latest لا يُعاد طرقها في الدورات التلقائية أو الإقلاع
          if (prof?.unsupportedLatest && mode !== 'manual') {
            completedSources++;
            emitSource({ sourceId: p.key, status: 'unsupported' });
            emitProgress({ mode, completed: completedSources, total: totalSources, done: false });
            return;
          }
          // عند فتح التطبيق: كل طرق لمصدر محجوب يفتح له متصفحًا مخفيًا حتى 20 ثانية، أول ما يمسك الشخص جواله. يُجرَّب مرة كل ساعات، فمصدر
          // زال حجبه يرجع وحده. والطلب اليدوي والتحقق لا ينتظران
          if (prof?.needsVerification && (mode === 'auto' || (mode === 'boot' && ts - (prof.lastAttemptAt ?? 0) < BLOCKED_RETRY_MS))) {
            completedSources++;
            emitSource({
              sourceId: p.key,
              status: 'verification_required',
              verificationHost: prof.verificationHost ?? p.host ?? null,
            });
            emitProgress({ mode, completed: completedSources, total: totalSources, done: false });
            return;
          }
          if (mode === 'auto' && prof?.backoffUntil && ts < prof.backoffUntil) {
            completedSources++;
            emitProgress({ mode, completed: completedSources, total: totalSources, done: false });
            return;
          }
          if (dueOnly && mode === 'auto' && prof?.nextDueAt && ts < prof.nextDueAt) {
            stats.skippedNotDue++;
            completedSources++;
            emitProgress({ mode, completed: completedSources, total: totalSources, done: false });
            return;
          }

          stats.latestCalls++;
          trace.latestCalls++;
          const started = now();
          let page;
          try {
            page = await withTimeout(p.latest(1), timeoutMs);
          } catch (err) {
            stats.errors++;
            trace.dropReasons.latestErrors++;
            const unsupported = isUnsupportedLatestError(err);
            const needsVerification = !unsupported && isVerificationError(err);
            const verificationHost = needsVerification ? extractVerificationHost(err, p.host) : null;
            updateSourceProfile(profiles, p.key, {
              ok: false,
              ms: now() - started,
              unsupported,
              verification: needsVerification,
              verificationHost,
              error: err?.message ?? null,
              ts: now(),
            });
            touched.add(p.key);
            completedSources++;
            emitSource({
              sourceId: p.key,
              status: unsupported ? 'unsupported' : (needsVerification ? 'verification_required' : 'error'),
              verificationHost,
              error: err?.message ?? null,
            });
            emitProgress({ mode, completed: completedSources, total: totalSources, done: false });
            await maybeFlushProfiles();
            return;
          }
          if (aborted) return;
          const elapsed = now() - started;
          // استقبال كامل الأعمال (مثلًا 20-30 عملًا) وحفظها؛ العرض البصري 4-5 فقط
          const items = (page?.items ?? []).filter((x) => x?.url && x?.title);
          trace.latestItems += items.length;
          p.snapshot = { items: items.map(({ ref, title, url, cover, work, kind }) => ({ ref, title, url, cover, ...(work ? { work } : {}), ...(kind ? { kind } : {}) })) };
          const fetchedAt = now();
          const owedBefore = new Map((prev?.items ?? []).filter((x) => x.due != null).map((x) => [x.url, Number(x.due) || 0]));
          if (prev) {
            const known = new Map((prev.items ?? []).map((x, i) => [x.url, i]));
            items.forEach((item, i) => { const was = known.get(item.url); if (was == null || was > i || owedBefore.has(item.url)) owe(p, item, owedBefore.get(item.url) ?? 0); });
          }
          await saveSnapshot(p, fetchedAt);

          const workKeys = new Set(items.map((x) => identityKey(x.title)).filter(Boolean));
          sourceWorkSets.set(p.key, workKeys);
          for (const k of workKeys) unifiedWorkKeys.add(k);

          updateSourceProfile(profiles, p.key, {
            ok: true,
            ms: elapsed,
            empty: !items.length,
            uniqueWorks: workKeys.size,
            ts: fetchedAt,
          });
          touched.add(p.key);
          completedSources++;
          emitSource({
            sourceId: p.key,
            items: p.snapshot.items.slice(0, 5),
            allItems: p.snapshot.items,
            totalItems: p.snapshot.items.length,
            fetchedAt,
            ms: elapsed,
            status: items.length ? 'success' : 'empty',
          });
          emitProgress({ mode, completed: completedSources, total: totalSources, done: false });
          await maybeFlushProfiles();

          if (!prev) {
            stats.firstSeen++;
            if ((needsSeed(p) || p.family === 'official') && items.length) {
              // Streaming Enrichment: نبدأ إثراء الدفعة الأولى (topK) فورًا بالتوازي مع بقية المصادر
              let streamedForSource = 0;
              items.forEach((item, i) => {
                const cand = {
                  p,
                  item,
                  priority: i < topK ? 1 : 3,
                  rank: i,
                  sourceOrder,
                  bootstrap: true,
                };
                if (i < topK && streamedForSource < Math.max(1, topK) && enqueueStream(cand)) {
                  streamedForSource++;
                } else {
                  candidates.push(cand);
                }
              });
            }
            return;
          }
          const before = new Map((prev.items ?? []).map((x, i) => [x.url, i]));
          // إذا لم يتقاطع أي عنصر من الصفحة 1 مع اللقطة السابقة بعد غياب طويل، فالتحديثات تجاوزت الصفحة 1
          if (before.size >= 5 && items.length >= 10 && !items.some((x) => before.has(x.url))) {
            overflowedSources.add(p.key);
          }
          const same = before.size === items.length && items.every((x, i) => before.get(x.url) === i);
          let streamedForSource = 0;
          items.forEach((item, i) => {
            const was = before.get(item.url);
            const priority = owedBefore.has(item.url) ? 0 : !same && was == null ? 0 : !same && was > i ? 1 : i < topK ? 2 : null;
            if (priority != null) {
              const cand = { p, item, priority, rank: i, sourceOrder, bootstrap: needsSeed(p) };
              // Streaming Enrichment: حتى لو وُجدت لقطات سابقة (`prev !== null`)، إن كان قسم المصدر ما زال يحتاج التأسيس
              // نبدأ إثراء أول topK فورًا دون انتظار المصادر البطيئة أو التوسّع.
              if ((priority <= 1 || (needsSeed(p) && i < topK)) && streamedForSource < Math.max(1, topK) && enqueueStream(cand)) {
                streamedForSource++;
              } else {
                candidates.push(cand);
              }
            }
          });
        },
      };
    }), { concurrency, perHost, slowLimit: Math.max(1, Math.floor(concurrency / 3)) });

    // خطة VANTARA 600: توسّع ذكي مرن في صفحات Latest عند الحاجة من أسرع وأكثر المصادر تنوعًا
    // (يتجاوز دورة البذر الفارغ الأولى لإنهاء التحميل الأولي فورًا، ويعمل أيضًا في `auto` عند فيضان الصفحة 1 بعد غياب طويل).
    const allowExpand = mode === 'manual' || mode === 'boot' || catchUp || overflowedSources.size > 0;
    if (!aborted && unifiedWorkKeys.size < softTargetWorks && maxExpandPages > 1 && allowExpand) {
      const leaders = ordered
        .filter((p) => {
          if (needsSeed(p) || (sourceWorkSets.get(p.key)?.size ?? 0) < 10) return false;
          if (profiles[p.key]?.needsVerification || profiles[p.key]?.unsupportedLatest) return false;
          if (mode === 'auto' && !catchUp && !overflowedSources.has(p.key)) return false;
          return true;
        })
        .sort((a, b) => {
          const ovA = overflowedSources.has(a.key) ? 1 : 0;
          const ovB = overflowedSources.has(b.key) ? 1 : 0;
          if (ovA !== ovB) return ovB - ovA;
          const scoreA = (sourceWorkSets.get(a.key)?.size ?? 0) / Math.max(100, profiles[a.key]?.ewmaMs ?? 700);
          const scoreB = (sourceWorkSets.get(b.key)?.size ?? 0) / Math.max(100, profiles[b.key]?.ewmaMs ?? 700);
          return scoreB - scoreA;
        })
        .slice(0, PLAN_600_DEFAULTS.MAX_EXPAND_LEADERS);

      for (const leader of leaders) {
        if (aborted || unifiedWorkKeys.size >= softTargetWorks) break;
        for (let pg = 2; pg <= maxExpandPages; pg++) {
          if (aborted || unifiedWorkKeys.size >= softTargetWorks) break;
          stats.latestCalls++;
          trace.latestCalls++;
          stats.expandedPages++;
          let extra;
          try { extra = await withTimeout(leader.latest(pg), timeoutMs); } catch { break; }
          if (aborted) break;
          const extraItems = (extra?.items ?? []).filter((x) => x?.url && x?.title);
          if (!extraItems.length) break;
          trace.latestItems += extraItems.length;
          let newlyAdded = 0;
          const prevUrls = new Set((leader.snapshot?.items ?? []).map((x) => x.url));
          for (const item of extraItems) {
            const ik = identityKey(item.title);
            if (ik && !unifiedWorkKeys.has(ik)) {
              unifiedWorkKeys.add(ik);
              newlyAdded++;
            }
            if (!prevUrls.has(item.url)) {
              prevUrls.add(item.url);
              leader.snapshot.items.push({ ref: item.ref, title: item.title, url: item.url, cover: item.cover });
              owe(leader, item);
              candidates.push({ p: leader, item, priority: overflowedSources.has(leader.key) ? 1 : 2, rank: leader.snapshot.items.length, sourceOrder: 0, bootstrap: false });
            }
          }
          await saveSnapshot(leader, now());
          // إيقاف التوسع فورًا عندما تصبح العوائد ضعيفة
          if (newlyAdded / extraItems.length < minNewYieldRatio) break;
        }
      }
    }

    stats.unifiedWorks = unifiedWorkKeys.size;

    // انتظار اكتمال الإثراء المتدفق الجاري بالكامل قبل حساب المتبقي من الميزانية
    while (!aborted && (activeStream > 0 || streamingQueue.length > 0)) {
      await new Promise((res) => { streamDrainResolve = res; });
    }
    if (streamPromises.length > 0) {
      await Promise.allSettled(streamPromises);
    }
    if (aborted) return stats;

    // المؤجَّل يحمل العنصر نفسه: لا يضيع إن نزل العمل من الصفحة الأولى. مصدر محجوب (تحقق/تراجع/لا يدعم)
    // يبقى مؤجَّله محفوظًا حتى يعود، ومصدر أُزيل يسقط مؤجَّله. المؤجَّل يتقدم درجة كل دورة فلا يجوع.
    const carried = (await store.getMeta('engine.carry')) ?? [];
    const held = [];
    const cycleNow = now();
    for (const c of carried) {
      const ck = `${c.key}|${c.url}`;
      if (dispatchedKeys.has(ck)) continue;
      const p = ordered.find((x) => x.key === c.key);
      if (!p) continue;
      const prof = profiles[p.key];
      if (prof?.unsupportedLatest || prof?.needsVerification || (prof?.backoffUntil ?? 0) > cycleNow) {
        held.push(c);
        continue;
      }
      const item = p.snapshot?.items.find((x) => x.url === c.url) ?? (c.item?.url ? c.item : null);
      if (item && !candidates.some((x) => x.p === p && x.item.url === item.url)) {
        candidates.push({ p, item, priority: Math.max(0, (c.priority ?? 2) - 1), rank: -1, sourceOrder: c.sourceOrder ?? -1, bootstrap: Boolean(c.bootstrap) });
      }
    }

    // إصلاح #26 و#28 وSection 04: خلط عادل بين المصادر داخل كل أولوية مع فصل الموجة الأولى (عمل واحد مميّز لكل عنوان)
    // عن المرايا المكررة (الموجة الثانية) وقياس الميزانية بعدد استدعاءات `unitCalls` الفعلية فلا تهدر المرايا الميزانية.
    const fairCandidates = interleaveCandidates(candidates);
    const seenPrimaryWorks = new Set(streamedWorks);
    const primaryWave = [];
    const mirrorWave = [];
    for (const c of fairCandidates) {
      const wk = `${c.p.section ?? 'manga'}|${identityKey(c.item.title)}`;
      if (wk && !seenPrimaryWorks.has(wk)) {
        seenPrimaryWorks.add(wk);
        primaryWave.push(c);
      } else {
        mirrorWave.push(c);
      }
    }
    const orderedQueue = [...primaryWave, ...mirrorWave];
    const later = [];
    const activeHosts = new Map();
    let activeWorkers = 0;
    let activeSlowWorkers = 0;
    const slowCap = Math.max(1, Math.floor(concurrency / 3));

    // Dispatch against actual `stats.unitCalls < unitBudget` so deduped/skipped checks consume 0 budget
    await new Promise((resolve) => {
      const pending = [...orderedQueue];
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        for (const rem of pending) later.push(rem);
        resolve();
      };
      const waveHostOf = (c) => (c.p.host ? String(c.p.host) : `\u0000${c.p.key}`);
      const pick = () => {
        for (let i = 0; i < pending.length; i++) {
          const c = pending[i];
          const h = waveHostOf(c);
          if ((activeHosts.get(h) ?? 0) >= perHost) continue;
          const isSlow = (profiles[c.p.key]?.ewmaMs ?? 0) >= SLOW_HOST_MS;
          if (isSlow && activeSlowWorkers >= slowCap && pending.some((x) => (profiles[x.p.key]?.ewmaMs ?? 0) < SLOW_HOST_MS)) continue;
          return i;
        }
        return -1;
      };
      const pump = () => {
        if (aborted || (stats.unitCalls >= unitBudget && activeWorkers === 0) || (!pending.length && !activeWorkers)) {
          if (!activeWorkers) finish();
          return;
        }
        while (!aborted && activeWorkers < concurrency && pending.length && stats.unitCalls + activeWorkers < unitBudget) {
          const idx = pick();
          if (idx === -1) break;
          const c = pending.splice(idx, 1)[0];
          const h = waveHostOf(c);
          const isSlow = (profiles[c.p.key]?.ewmaMs ?? 0) >= SLOW_HOST_MS;
          activeWorkers++;
          if (isSlow) activeSlowWorkers++;
          activeHosts.set(h, (activeHosts.get(h) ?? 0) + 1);
          Promise.resolve()
            .then(() => check(c.p, c.item, ordered, stats, seen, affinity, { bootstrap: Boolean(c.bootstrap), inFlightWorks, failedWorkSources, failedItems, priority: c.priority }))
            .catch(() => { stats.errors++; })
            .finally(() => {
              activeWorkers--;
              if (isSlow) activeSlowWorkers--;
              activeHosts.set(h, Math.max(0, (activeHosts.get(h) ?? 1) - 1));
              pump();
            });
        }
        if (!activeWorkers && (stats.unitCalls >= unitBudget || !pending.length || aborted)) finish();
      };
      pump();
    });

    const carryPayload = [...held, ...later.map((c) => ({
      key: c.p.key,
      url: c.item.url,
      priority: c.priority,
      rank: c.rank ?? 0,
      sourceOrder: c.sourceOrder ?? 0,
      bootstrap: Boolean(c.bootstrap),
      item: { ref: c.item.ref, title: c.item.title, url: c.item.url, cover: c.item.cover ?? null, ...(c.item.work ? { work: c.item.work } : {}), ...(c.item.kind ? { kind: c.item.kind } : {}) },
    }))].slice(0, MAX_CARRY);
    await store.setMeta('engine.carry', carryPayload);
    // المفحوص والمؤجَّل المحفوظ لم يعودا مستحقَّين. ما فشل يُعاد في الدورات التالية (MAX_DUE_TRIES)، ودورة أُوقفت تترك كل ما فيها مستحقًا
    if (!aborted) for (const { p, fetchedAt } of written.values()) {
      const owed = due.get(p.key);
      if (!owed?.size) continue;
      for (const [url, tries] of owed) if (failedItems.has(`${p.key}|${url}`) && tries + 1 < MAX_DUE_TRIES) owed.set(url, tries + 1); else owed.delete(url);
      await saveSnapshot(p, fetchedAt);
    }
    stats.carried = later.length + held.length;

    if (aborted) return stats;
    const doneAt = now();
    for (const [key, n] of stats.hitsBySource) {
      applyHits(profiles, key, n, doneAt);
      touched.add(key);
    }
    await writeProfiles(profiles, touched);
    await writeAffinity(affinity);
    if (typeof store.timeline === 'function') {
      let head = 0;
      for (const sec of sections) {
        const headAfter = await store.timeline(sec, { limit: 20 }).catch(() => null);
        head += Array.isArray(headAfter?.events) ? headAfter.events.length : 0;
      }
      trace.timelineHeadCount = head;
    } else {
      trace.timelineHeadCount = trace.putEventsInserted;
    }
    finalizeTrace(trace);
    const { created, hitsBySource, ...summary } = stats;
    await store.setMeta('engine.lastCycle', { at: now(), ...summary });
    emitProgress({ mode, completed: totalSources, total: totalSources, done: true, events: stats.events, unifiedWorks: stats.unifiedWorks });
    return stats;
  }

  // Single-Flight حقيقي: يمنع تسلسل دورات يدوية لا نهائية عندما تكون الدورة الجارية تغطي بالفعل المصادر المطلوبة بلا `dueOnly`
  let runningMode = null;
  let runningDueOnly = false;
  let pendingManualPriority = null;
  let pendingManualFollowUp = null;
  function launchCycle(opts = {}) {
    if (aborted) return Promise.resolve(null);
    if (running) {
      const wantsManual = opts?.mode === 'manual';
      const incomingIds = (opts?.prioritySourceIds ?? []).filter(Boolean);
      const hasUncoveredPriority = incomingIds.some((id) => !activeHeadSet.has(id));
      if (wantsManual && (runningDueOnly || hasUncoveredPriority)) {
        if (!pendingManualPriority) pendingManualPriority = new Set();
        for (const id of incomingIds) pendingManualPriority.add(id);
        if (!pendingManualFollowUp) {
          pendingManualFollowUp = running.catch(() => null).then(() => {
            if (aborted) return null;
            const promoted = [...(pendingManualPriority ?? [])];
            pendingManualPriority = null;
            pendingManualFollowUp = null;
            return launchCycle({ mode: 'manual', prioritySourceIds: promoted, dueOnly: false });
          });
        }
        return pendingManualFollowUp;
      }
      return running;
    }
    runningMode = opts?.mode ?? 'auto';
    runningDueOnly = Boolean(opts?.dueOnly);
    activeHeadSet = new Set((opts?.prioritySourceIds ?? []).filter(Boolean));
    const flight = runCycle(opts).finally(() => {
      running = null;
      runningMode = null;
      runningDueOnly = false;
      activeHeadSet = new Set();
    });
    running = flight;
    return flight;
  }

  return {
    runCycle: (opts) => launchCycle(opts),
    refreshSource,
    observeLocal,
    lastTrace: () => lastTraceSnapshot,
    abort() {
      aborted = true;
      if (streamDrainResolve) {
        const fn = streamDrainResolve;
        streamDrainResolve = null;
        fn();
      }
      pendingManualPriority = null;
      pendingManualFollowUp = null;
      sourceListeners.clear();
      eventListeners.clear();
      progressListeners.clear();
    },
    onSourceUpdate(fn) { sourceListeners.add(fn); return () => sourceListeners.delete(fn); },
    onEvents(fn) { eventListeners.add(fn); return () => eventListeners.delete(fn); },
    onProgress(fn) { progressListeners.add(fn); return () => progressListeners.delete(fn); },
    get running() { return Boolean(running); },
  };
}
