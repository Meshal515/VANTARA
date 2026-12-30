/**
 * مجسّات Update Engine على الجهاز.
 *
 * القاعدة: المصادر تكتشف، وVANTARA يقرّر ويحفظ الحقيقة. أي مسار يرى فصولًا أو
 * حلقات — Latest، البحث، صفحة العمل، جلب الفصول، الزحف، التحديث اليدوي — يبلّغ
 * هنا «هذا العمل وما أراه من وحداته»، والخادم وحده يقرّر: أول مشاهدة خط أساس بلا
 * أحداث، وما فوقه بعدها حدث واحد مهما تعددت مصادره (`/v1/updates/observe`).
 *
 * التقارير تُجمع وتُرسل دفعة كل بضع ثوانٍ، ولا تؤخّر القارئ ولا المشغّل شيئًا.
 */

import { chapterNumberOf, normalizeTitle } from './catalog.js';
import { adultManga, ecchiManga, isBlockedKey } from './adult-filter.js';
import { buildsLibrary, isSafeItemForLatest } from './source-policy.js';

const FLUSH_MS = 4000;
const MAX_UNITS = 40;
const MAX_BATCH = 20;
const MAX_BATCH_UNITS = 200;
// v1: الطابور كله في مفتاح واحد، يُحوَّل نصًا كاملًا مرتين مع كل تقرير (UQ1: كلفة تربيعية، 3.8 ث لـ600 عمل بلا إرسال).
// v2: مدخل لكل عمل وفهرس صغير بأسماء المداخل؛ التقرير يكتب مدخله وحده، والفهرس فقط حين يُضاف عمل أو يُحذف.
// القديم يُقرأ مرة ويُنقل (لا يضيع تقرير)، ثم يُفرَّغ.
const STORAGE_KEY = 'vantara.update-reports.v1';
const INDEX_KEY = 'vantara.update-reports.v2';
const ENTRY_PREFIX = 'vantara.update-reports.v2:';
const MAX_QUEUE_WORKS = 1000;
const MAX_QUEUE_UNITS = 50_000;
// UQ2: كان يحجز حتى 2MB من localStorage المشترك (المواضع، قرارات الأغلفة، سجل الدمج)
const MAX_STORAGE_BYTES = 1_000_000;

let transport = null;
let collectorMode = 'manga-local';
export function legacyUpdatesAllowed(section) {
  return collectorMode === 'hybrid' || (collectorMode === 'manga-local' && section !== 'manga');
}
export function setLegacyUpdateMode(mode) {
  if (!['hybrid', 'manga-local', 'exclusive'].includes(mode)) return false;
  collectorMode = mode;
  headCache.clear();
  clearTimeout(timer); timer = null;
  schedule();
  return true;
}
const pendingLegacy = () => [...queue.values()].some(work => legacyUpdatesAllowed(work.section));
const queue = new Map();
/** حجم كل مدخل محفوظ ووحداته: الإجمالي بعدّاد، لا بتحويل الطابور كله مع كل تقرير. */
const sizes = new Map();
let totalBytes = 0;
let totalUnits = 0;
let timer = null;
let inFlight = null;
let dropped = 0;
let storageFailed = false;

const keyOf = (r) => `${r.work}|${r.kind}|${r.source?.s ?? ''}`;
const unitKey = (u) => `${u.season ?? 0}:${u.number}`;
const order = (a, b) => (b.season ?? 0) - (a.season ?? 0) || b.number - a.number;
const store = () => globalThis.localStorage ?? null;

function account(key, entry) {
  const old = sizes.get(key);
  if (old) { totalBytes -= old.bytes; totalUnits -= old.units; }
  if (!entry) { sizes.delete(key); return null; }
  const text = JSON.stringify(entry);
  sizes.set(key, { bytes: text.length, units: entry.units.length });
  totalBytes += text.length; totalUnits += entry.units.length;
  return text;
}
function writeIndex() {
  if (pendingHydrateKeys.length) ensureHydrated();
  try { store()?.setItem(INDEX_KEY, JSON.stringify([...queue.keys()])); } catch { storageFailed = true; }
}
// الفهرس يُكتب مرة في نهاية اللحظة الجارية لا مع كل عمل جديد: مئات التقارير المتتالية (جلب قائمة) فهرس واحد
let indexPending = false;
function scheduleIndex() {
  if (indexPending) return;
  indexPending = true;
  queueMicrotask(() => { indexPending = false; writeIndex(); });
}
/** يحفظ مدخل عمل واحد (أو يمحوه)، والفهرس فقط إن تغيّرت قائمة الأعمال. */
function persistEntry(key, text, indexChanged) {
  const ls = store();
  if (!ls) { storageFailed = true; return; }
  try {
    if (text == null) { if (ls.removeItem) ls.removeItem(ENTRY_PREFIX + key); else ls.setItem(ENTRY_PREFIX + key, ''); }
    else ls.setItem(ENTRY_PREFIX + key, text);
    if (indexChanged) scheduleIndex();
    storageFailed = false;
  } catch { storageFailed = true; }
}
function setEntry(key, entry) {
  const isNew = !queue.has(key);
  queue.set(key, entry);
  persistEntry(key, account(key, entry), isNew);
}
function deleteEntry(key) {
  if (!queue.delete(key)) return;
  account(key, null);
  persistEntry(key, null, true);
}
const HYDRATE_CHUNK = 25;
let pendingHydrateKeys = [];
let hydrateScheduled = false;
function addHydratedRow(row) {
  if (queue.size < MAX_QUEUE_WORKS && row?.work && row?.title && Array.isArray(row.units)) {
    const k = keyOf(row);
    if (!queue.has(k)) { queue.set(k, row); account(k, row); }
  }
}
function hydrateSlice(maxCount) {
  if (!pendingHydrateKeys.length) return;
  const ls = store();
  if (!ls) { pendingHydrateKeys = []; return; }
  const take = maxCount == null ? pendingHydrateKeys.length : Math.min(maxCount, pendingHydrateKeys.length);
  const batch = pendingHydrateKeys.splice(0, take);
  for (const key of batch) {
    try { addHydratedRow(JSON.parse(ls.getItem(ENTRY_PREFIX + key) || 'null')); } catch { /* مدخل تالف لا يُسقط الباقي */ }
  }
  if (!pendingHydrateKeys.length && queue.size && transport) schedule();
}
function ensureHydrated() {
  if (pendingHydrateKeys.length) hydrateSlice(null);
}
function scheduleHydrate() {
  if (hydrateScheduled || !pendingHydrateKeys.length) return;
  hydrateScheduled = true;
  const run = () => {
    hydrateScheduled = false;
    hydrateSlice(HYDRATE_CHUNK);
    if (pendingHydrateKeys.length) scheduleHydrate();
  };
  if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(run, { timeout: 400 });
  else setTimeout(run, 0);
}
try {
  const ls = store();
  const rawIndex = ls?.getItem(INDEX_KEY);
  if (rawIndex) {
    const keys = JSON.parse(rawIndex);
    if (Array.isArray(keys) && keys.length) {
      pendingHydrateKeys = keys.slice(0, MAX_QUEUE_WORKS);
      scheduleHydrate();
    }
  }
  const rawLegacy = ls?.getItem(STORAGE_KEY);
  const legacy = rawLegacy && rawLegacy !== '[]' ? JSON.parse(rawLegacy) : null;
  if (Array.isArray(legacy) && legacy.length) {
    ensureHydrated();
    for (const row of legacy) if (!queue.has(keyOf(row ?? {}))) addHydratedRow(row);
    for (const [key, entry] of queue) persistEntry(key, JSON.stringify(entry), false);
    writeIndex();
    ls.setItem(STORAGE_KEY, '[]');
  }
} catch { storageFailed = true; }

export function updateReportStatus() {
  return { pendingWorks: queue.size + pendingHydrateKeys.length, pendingUnits: totalUnits, dropped, storageFailed, sending: Boolean(inFlight) };
}

/** `send(path, {method, body})` → `{status, body}` (نفس `sync.translation`). */
export function connectUpdates(send) {
  transport = send;
  headCache.clear();
  if (queue.size || pendingHydrateKeys.length) schedule();
}

function schedule() {
  if (!timer && transport && (pendingHydrateKeys.length || pendingLegacy())) timer = setTimeout(() => void flush(), FLUSH_MS);
}

export async function flush() {
  ensureHydrated();
  if (inFlight) return inFlight;
  clearTimeout(timer);
  timer = null;
  if (!transport || !pendingLegacy()) return;
  const works = [];
  let units = 0;
  for (const work of queue.values()) {
    if (!legacyUpdatesAllowed(work.section)) continue;
    const chunk = { ...work, units: work.units.slice(0, MAX_UNITS) };
    const count = chunk.units.length || 1;
    if (works.length >= MAX_BATCH || (works.length && units + count > MAX_BATCH_UNITS)) break;
    works.push(chunk); units += count;
  }
  // Keep in-flight reports durable until acknowledgement. A reload may resend;
  // server event IDs make that retry idempotent.
  inFlight = (async () => {
    let accepted = false;
    try {
      const res = await transport('/v1/updates/observe', { method: 'POST', body: { works } });
      accepted = res?.status >= 200 && res?.status < 300;
    } catch { /* Retry persisted observations. */ }
    if (accepted) for (const work of works) {
      const key = keyOf(work);
      const current = queue.get(key);
      if (!current) continue;
      const sent = new Map(work.units.map(u => [unitKey(u), JSON.stringify(u)]));
      const remaining = current.units.filter(u => sent.get(unitKey(u)) !== JSON.stringify(u));
      if (remaining.length) setEntry(key, { ...current, units: remaining });
      else deleteEntry(key);
    }
  })();
  try { await inFlight; } finally {
    inFlight = null;
    if (queue.size) schedule();
  }
}

/** يضيف تقريرًا (يدمج وحداته مع ما ينتظر للعمل نفسه من نفس المصدر). */
export function report(r) {
  if (!legacyUpdatesAllowed(r?.section)) return false;
  if (!r?.work || !r.title || (r.kind !== 'movie' && !r.units?.length)) return;
  const key = keyOf(r);
  if (pendingHydrateKeys.length) {
    const idx = pendingHydrateKeys.indexOf(key);
    if (idx !== -1) {
      pendingHydrateKeys.splice(idx, 1);
      try { addHydratedRow(JSON.parse(store()?.getItem(ENTRY_PREFIX + key) || 'null')); } catch {}
    }
  }
  const prev = queue.get(key);
  const units = new Map((prev?.units ?? []).map((u) => [unitKey(u), u]));
  for (const u of r.units ?? []) units.set(unitKey(u), { ...units.get(unitKey(u)), ...u });
  const merged = { ...prev, ...r, units: [...units.values()].sort(order) };
  // الحد بالعدّادات: كلفة التقرير بحجم عمله وحده، لا بحجم الطابور كله
  const old = sizes.get(key);
  const total = totalUnits - (old?.units ?? 0) + merged.units.length;
  const bytes = totalBytes - (old?.bytes ?? 0) + JSON.stringify(merged).length;
  if ((!prev && queue.size >= MAX_QUEUE_WORKS) || total > MAX_QUEUE_UNITS || bytes > MAX_STORAGE_BYTES) {
    dropped += r.units?.length ?? 1;
    return false;
  }
  setEntry(key, merged);
  schedule();
  return true;
}

/**
 * تواريخ رفع لا يُعتمد عليها: مصدر يضع «الآن» لكل فصوله (كلها في نفس الدقيقة).
 * نُسقطها؛ الخادم لا يُنشئ حدثًا بلا تاريخ إلا بعد تقدّم خط أساس المصدر.
 */
export function trustDates(units) {
  const dated = units.filter((u) => u.publishedAt);
  if (dated.length < 10) return units;
  const times = dated.map((u) => u.publishedAt);
  return Math.max(...times) - Math.min(...times) < 60_000 ? units.map(({ publishedAt, ...u }) => u) : units;
}

/** Listing-motion hint for diagnosis only. The server never uses this as proof
 * of publication or as permission to create an undated first-sighting event. */
const LISTED_TTL_MS = 120_000;
const listedHints = new Map();
const listedKey = (sourceId, manga) => `${sourceId}|${manga?.url ?? ''}|${normalizeTitle(manga?.title)}`;
export function noteListed(sourceId, manga, since, now = Date.now()) {
  if (!Number.isFinite(since) || since <= 0 || since > now) return;
  for (const [k, v] of listedHints) if (now - v.at > LISTED_TTL_MS) listedHints.delete(k);
  listedHints.set(listedKey(sourceId, manga), { since, at: now });
}
function takeListed(sourceId, manga) {
  const key = listedKey(sourceId, manga);
  const hint = listedHints.get(key);
  listedHints.delete(key);
  return hint && Date.now() - hint.at <= LISTED_TTL_MS ? hint.since : null;
}

let localMangaObserver = null;
/** يربط الاكتشاف السلبي للمانجا بمحرك SQLite المحلي مباشرة دون طلب شبكة إضافي (A3). */
export function connectLocalMangaObserver(fn) {
  localMangaObserver = typeof fn === 'function' ? fn : null;
}

/** المانجا: كل ما يجلبه محرك الإضافات من فصول (أي مسار). */
export function observeMangaChapters(sourceId, manga, chapters) {
  const key = normalizeTitle(manga?.title);
  const listed = takeListed(sourceId, manga);
  if (!key || !chapters?.length) return;
  const workKey = `ext:${key}`;
  // المحلي (SQLite): عربي SAFE + إنجليزي SAFE بطبقة أمان إيتشي؛ المشترك على الخادم: عربي SAFE فقط بلا إيتشي أو بالغ
  const localAllowed = isSafeItemForLatest(sourceId, manga, workKey);
  const legacyAllowed = buildsLibrary(sourceId) && !adultManga(manga) && !ecchiManga(manga) && !isBlockedKey(workKey);
  if (!localAllowed && !legacyAllowed) return;
  const units = trustDates(
    chapters
      .map((c) => ({ number: chapterNumberOf(c), ...(Number(c?.dateUpload) > 0 ? { publishedAt: Number(c.dateUpload) } : {}) }))
      .filter((u) => Number.isFinite(u.number) && u.number >= 0)
      .sort(order),
  );
  if (!units.length) return;
  const payload = {
    work: workKey,
    section: 'manga',
    kind: 'chapter',
    title: manga.title,
    cover: manga.thumbnailUrl ?? null,
    source: { s: sourceId, ...(manga.url ? { u: manga.url } : {}), ...(manga.title ? { t: manga.title } : {}), ...(typeof manga.memo === 'string' && manga.memo ? { m: manga.memo } : {}) },
    units,
    ...(listed ? { listed } : {}),
  };
  if (localAllowed && localMangaObserver) {
    try { void localMangaObserver(payload); } catch { /* passive local observe never breaks UI */ }
  }
  if (legacyAllowed) report(payload);
}

/** أعلى فصل لكل عمل مانجا كما يعرفه الخادم: [مفتاح، فصل]، أو null. */
export async function topChapters() {
  if (!legacyUpdatesAllowed('manga')) return null;
  if (!transport) return null;
  const res = await transport('/v1/updates/twins').catch(() => null);
  return res?.status === 200 && Array.isArray(res.body?.works) ? res.body.works : null;
}

/**
 * آخر التحديثات المحلي (المرحلة 6): بعد اكتمال الهجرة يُقرأ الخط الزمني من المخزن الدائم على الجهاز، ويُجلب جديد
 * الخادم إليه أولًا (مرآة متزايدة) أثناء فترة المقارنة، فلا يصير العرض أفقر من اليوم. قبل الاكتمال أو عند أي فشل
 * محلي: الخادم كما كان.
 */
let local = null;
export function connectLocalTimeline(source) {
  local = source;
  mirrored.clear();
  // المحفوظ يُطلب من المخزن قبل أي عمل آخر على الجسر (استعادة، سحب، هجرة): أول قراءة للشاشة تجده جاهزًا
  if (local?.first) { local.head = { section: local.first, at: Date.now(), page: Promise.resolve().then(() => source.store.timeline(source.first, { before: null, limit: 100 })) }; local.head.page.catch(() => {}); }
}
const mirrored = new Map();
const MIRROR_MS = { manga: 5 * 60_000, anime: 15 * 60_000, cinema: 30 * 60_000 };
const headCache = new Map();
const HEAD_CACHE_MS = 60_000;

/** جديد القواعد الرسمية من الخادم إلى مخزن الجهاز. لا يُنتظر إلا حين لا شيء محليًا أو طلبه المستخدم بيده. */
async function refreshMirror(section, force) {
  const now = Date.now();
  if (!legacyUpdatesAllowed(section) || (!force && now - (mirrored.get(section) ?? 0) <= (MIRROR_MS[section] ?? 15 * 60_000))) return;
  mirrored.set(section, now);
  const out = await Promise.resolve(local.mirror(section)).catch(() => ({ ok: false }));
  // فشل لا يُحسب دورة: يُعاد عند القراءة التالية بعد دقيقة، لا بعد ربع ساعة
  if (out?.ok === false) mirrored.set(section, now - (MIRROR_MS[section] ?? 15 * 60_000) + 60_000);
}

/** الخط الزمني من ذاكرة VANTARA: الأحدث أولًا، بمؤشر ثابت للصفحات التالية. المحلي فورًا، والشبكة تلحق بـ`runner.announce`. */
export async function timeline(section, { before = null, limit = 40, force = false } = {}) {
  const now = Date.now();
  if (local?.ready?.()) {
    try {
      const { store } = local;
      if (force && !before) await refreshMirror(section, true);
      const head = !before && !force && limit === 100 && local.head?.section === section && now - local.head.at < 3000 ? local.head.page : null; // أقدم من ذلك قد يكون كُتب بعده جديد
      local.head = null;
      let page = await (head ?? store.timeline(section, { before, limit }));
      if (!before && !force) {
        const mirroring = refreshMirror(section, false);
        if (!page.events.length) { await mirroring; page = await store.timeline(section, { before, limit }); }
      }
      return { ...page, snapshotAt: now, local: true };
    } catch { /* المخزن المحلي غير متاح: الخادم كما كان */ }
  }
  // Historical reads remain available while a device migrates or its local store fails.
  // This is read-only; it never reactivates any legacy collector or ingestion.
  if (!transport || (collectorMode === 'exclusive' && !legacyUpdatesAllowed(section))) return null;
  const cacheKey = `${section}|${limit}`;
  if (!before && !force) {
    const cached = headCache.get(cacheKey);
    if (cached && now - cached.at < HEAD_CACHE_MS) return cached.body;
  }
  const q = new URLSearchParams({ section, limit: String(limit), ...(before ? { before } : {}) });
  const res = await transport(`/v1/updates?${q}`).catch(() => null);
  if (res?.status !== 200) return null;
  if (!before) headCache.set(cacheKey, { at: now, body: res.body });
  return res.body;
}
