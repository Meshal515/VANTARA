/**
 * أساس الترجمة على الجوال: المحفوظ، والبصمة، وطريق النص إلى Luna، ورسائل الأسباب. الترتيب والمراحل كلها في
 * `translate-line.js`، وهو الطريق الوحيد من الصفحة إلى عربيها.
 *
 * الصفحة تُعرف ببصمة بايتات صورتها الأصلية (الصورة نفسها عند صديقك = البصمة نفسها = الترجمة نفسها). `tl4:<hash>` الصورة
 * النهائية، و`tl-page-v1:` فهرسها بالمصدر والفصل والرقم. لا يُحذف محفوظ قديم ولا يُعاد دفع ما فيه عربيه.
 */

import { readKv, writeKv } from './chapter-store.js';
import { deviceTranslate, nativeBackend, nativePathFromSrc, quickPage } from './translation-native.js';
import { createTextBatcher } from './translate-batch.js';
import { recordPerf } from './translate-perf.js';
import { matchSaved } from './luna-core.js';
import { createDeviceStream } from './luna-device.js';
import { deviceKey, deviceKeySupported } from './translate-key.js';
import { runtimeCapacity } from './runtime-capacity.js';

// لا يُغيَّر اسم الكاش مرة أخرى: تغييره يُخفي كل صفحة مترجمة محفوظة (tl3 → tl4 فعلها مرة).
const CACHE_PREFIX = 'tl4:';
const OLD_CACHE_PREFIX = 'tl3:';
/**
 * فهرس الصفحة المنطقي: كاش البصمة يبقى مصدر الحقيقة، لكن بعض مصادر الصور
 * تعيد ترميز البايتات نفسها أو تغيّر رابطها بين فتحتي الفصل. حينها SHA البايتات
 * يتغير رغم أن الصفحة نفسها، وكان القارئ يرجع للإنجليزي ويعيد 40–100 ثانية عملًا.
 *
 * المفتاح يشمل المصدر + الفصل + رقم الصفحة، فلا تختلط نسختان مختلفتان للعمل.
 * القيمة نفسها لها مهلة طويلة لكن محدودة؛ ملف الصورة المترجمة نفسه سيكشف إن اختفى.
 */
const PAGE_CACHE_PREFIX = 'tl-page-v1:';
export const PAGE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** يُختم به كل محفوظ، فنسخة أقدم من التطبيق (بعد رجوع) تعرفه حديثًا ولا تعيده. */
export const LOCAL_PIPELINE_VERSION = 4;
/** محاولات الرسم (أو الترقية من «سريعة» إلى «ذكية») لصفحة قبل أن تبقى على ما عندها. */
export const MAX_REPAIRS = 3;

/** «ذكية» والمحفوظ «سريعة» كاملة: تُرقّى لأنك طلبت الأدق، ما لم تُجرَّب حتى الحد ولم تنجح. */
export const wantsUpgrade = (local, meta) => meta?.speed !== 'fast' && String(local?.engine ?? '').endsWith(':fast') && (Number(local.tries) || 0) < MAX_REPAIRS;

/** نسخة التبييض على الجهاز. 2 (1 يناير 2027): الحبر وحده يُمسح، والنقش يكمل بنقشه، والفقاعات الملتصقة لا يمسح بعضها بعضًا.
 * 3 (2 يناير 2027): لون الخطّاط لا يُقلب، واللوحة المائلة تُكتب بميلها، والنص المموّه يُمسح ويُكتب. */
export const CLEANER = 6; // 4: الهالة نور لا حدّ، وأبيضها يبقى أبيض. 5: ما تحت الكلام فوق رسم ملوّن يكمله الترميم (مقارنة المالك بعمل فريق محترف، 2 يناير 2027) 6: قناع واحد لكل الطرق
/**
 * محفوظة بتبييض أقدم: تُبيَّض مرة واحدة من جديد حين تُفتح، بعربيها المدفوع نفسه وبلا أي نداء، والمعروض يبقى حتى تنجح. ما لم يتطابق نصه يُترك كما هو.
 */
export const wantsRedraw = (local) => Number(local?.cleaner ?? 1) < CLEANER && Boolean(local?.image) && Number(local?.translated) > 0 && Boolean(local?.regions?.some((r) => r?.arabic));

/** محفوظة كاملة تصح للعرض (لا ناقصة، ولا من نسخة stable-124 المعطوبة). */
export const showable = (local) => typeof local?.translated === 'number' && !local.incomplete && Number(local.pipelineVersion) !== 2;

export function pageCacheKey(meta) {
  const index = Number(meta?.pageIndex);
  if (!meta?.seriesRef || !meta?.sourceId || !meta?.chapterKey || !Number.isInteger(index) || index < 0) return null;
  return PAGE_CACHE_PREFIX + [meta.seriesRef, meta.sourceId, meta.chapterKey, index].map((v) => encodeURIComponent(String(v))).join('|');
}

/**
 * الفهرس المنطقي يقول «الصفحة 3 من الفصل 9»، لا «هذه الصورة». المصدر أعاد رفع الفصل بعدد صفحات آخر، أو عنده نسختان من
 * الفصل بالرقم نفسه: الصفحة 3 هنا صورة أخرى، وترجمة تلك لا تُعرض مكانها. محفوظ أقدم بلا هاتين يبقى كما كان.
 */
export const otherPages = (alias, meta) => ['pageCount', 'edition'].some((k) => alias[k] != null && meta?.[k] != null && alias[k] !== meta[k]);
export const pageIdentity = (meta) => ({ ...(meta?.pageCount != null ? { pageCount: meta.pageCount } : {}), ...(meta?.edition != null ? { edition: meta.edition } : {}) });
/** ما يُرسل للخادم من وصف الصفحة: هوية الفهرس المحلي تبقى على الجهاز. */
export const wireMeta = ({ pageCount, edition, pack, ...meta } = {}) => meta;

export async function readPageCache(hash, meta) {
  const direct = (await readKv(CACHE_PREFIX + hash))?.value ?? (await fromOldCache(hash));
  if (direct && typeof direct.translated === 'number') return { value: direct, cacheKey: pageCacheKey(meta), kind: 'hash' };
  const cacheKey = pageCacheKey(meta);
  if (!cacheKey) return { value: null, cacheKey: null, kind: null };
  const alias = (await readKv(cacheKey))?.value;
  if (!alias || typeof alias.translated !== 'number' || otherPages(alias, meta)) return { value: null, cacheKey, kind: null };
  if (Date.now() - Number(alias.at ?? 0) > PAGE_CACHE_TTL_MS) {
    void writeKv(cacheKey, null);
    return { value: null, cacheKey, kind: null };
  }
  return { value: alias, cacheKey, kind: 'page' };
}

export function writePageCache(hash, meta, value) {
  const cacheKey = pageCacheKey(meta);
  const stored = { ...value, sourceHash: hash, ...pageIdentity(meta), pipelineVersion: LOCAL_PIPELINE_VERSION };
  const writes = [writeKv(CACHE_PREFIX + hash, stored)];
  if (cacheKey) writes.push(writeKv(cacheKey, stored));
  return { cacheKey, stored, written: Promise.all(writes) };
}

/**
 * إصدار تعليمات Luna للمسار النصي — يطابق `TEXT_PROMPT_VERSION` في `services/sync-worker/src/translate.ts` (اختبار يتحقق).
 * صفحة كاملة محفوظة بإصدار أقدم تبقى كما هي: لا يُعاد دفعها من تلقاء نفسها.
 */
export const TEXT_PROMPT_VERSION = 4;

/**
 * صفحة حُفظت بالاسم القديم (tl3) قبل أن تُعرف «الناقصة». تُعرض فورًا بلا
 * ترجمة جديدة، وتُنقل للاسم الحالي. وإن كان فيها فقاعة مقروءة بلا عربي تُعلَّم
 * ناقصة: صورتها لا تُعرض، وعربيها يبقى ويُسأل عن الناقص وحده (`keptArabic`).
 */
async function fromOldCache(hash) {
  const old = (await readKv(OLD_CACHE_PREFIX + hash))?.value;
  if (!old || typeof old.translated !== 'number') return null;
  const incomplete = Boolean(old.incomplete) || (old.regions ?? []).some((r) => r.status === 'pending' && r.source && !(typeof r.arabic === 'string' && r.arabic.trim()));
  const value = { ...old, incomplete, at: incomplete ? 0 : Date.now(), tries: 0 };
  void writeKv(CACHE_PREFIX + hash, value);
  return value;
}

/** المحفوظ لصفحة ببصمتها (لتشخيص التبييض: عربيّها يُعاد رسمه). */
export async function cachedPage(hash, cacheKey = null) {
  const direct = hash ? (await readKv(CACHE_PREFIX + hash))?.value : null;
  if (direct) return direct;
  return cacheKey ? ((await readKv(cacheKey))?.value ?? null) : null;
}

/**
 * صورة مترجمة محفوظة اختفت من الجهاز (أندرويد ينظّف الكاش): صورتها وحدها تُنسى، ببصمتها وبعنوانها. عربيها يبقى، فتُرسم
 * من جديد بلا دفع.
 */
export async function forgetPage(hash, cacheKey = null, sourceHash = null) {
  const keys = [...new Set([hash, sourceHash].filter(Boolean).flatMap((h) => [CACHE_PREFIX + h, OLD_CACHE_PREFIX + h])), ...(cacheKey ? [cacheKey] : [])];
  await Promise.all(keys.map(async (key) => {
    const value = (await readKv(key))?.value;
    if (value) await writeKv(key, { ...value, image: null, translated: 0, incomplete: true });
  }));
}

/**
 * عربي مدفوع لمناطق جديدة: المعرّفات تغيّرت مع القراءة السريعة، فالفقاعة تُعرف بنصها (قراءة أدق قد تصلح حرفًا أو كلمة).
 * القاعدة نفسها في الخادم (`matchSaved`). ما لا يطابق يُسأل عنه. `kept`: لا يعرفها الخادم بمعرّفها، فلا تدخل سؤالًا بعدها.
 */
export function keptArabic(regions, saved = []) {
  const paid = saved.filter((r) => typeof r?.arabic === 'string' && r.arabic.trim());
  return matchSaved(regions, paid).regions.filter((r) => r.arabic).map((r) => {
    const { arabic, kind, mood, emphasis, recipe, speaker } = r;
    return { id: r.id, kept: true, source: r.source, arabic: arabic.trim(), kind: kind ?? 'speech', speaker: speaker ?? null, ...(mood ? { mood } : {}), ...(emphasis ? { emphasis } : {}), ...(recipe ? { recipe } : {}) };
  });
}

/** عربي الصفحة نفسها لإعادة تبييضها: المنطقة بمعرّفها كما حُفظت (ولو كانت «لا كلام فيها»)، وما تبدّل معرّفه بنصه. */
export function savedFor(regions, saved = []) {
  const ids = new Map(saved.map((r) => [r?.id, r]));
  const same = regions.filter((r) => ids.has(r.id)).map((r) => ({ ...ids.get(r.id), kept: true }));
  const left = saved.filter((s) => !same.some((k) => k.id === s?.id));
  return [...same, ...keptArabic(regions.filter((r) => !ids.has(r.id)), left)];
}

// ───────────────────────── الصورة ─────────────────────────

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });

/** بصمة الصفحة من بايتات صورتها كما جاءت من المصدر — لا من إعادة ترميزنا. */
export async function pageHashOf(src) {
  const bytes = await (await fetch(src)).arrayBuffer();
  return sha256Hex(bytes);
}

/**
 * مسار ملف الصفحة على الجهاز من رابط `convertFileSrc` (`http://localhost/_capacitor_file_/data/…`)، أو null لرابط عادي.
 */
export const filePathFromSrc = (src) => nativePathFromSrc(src);

export function classifyTranslationError(error, online = globalThis.navigator?.onLine) {
  if (online === false) return 'offline';
  const name=String(error?.name ?? '').toLowerCase();
  const message=String(error?.message ?? error ?? '').toLowerCase();
  if (name === 'aborterror' || message.includes('abort') || message.includes('cancel')) return 'aborted';
  if (message === 'image' || message.includes('image fetch') || message.includes('image load')) return 'image_fetch_failed';
  if (message.includes('timeout') || message.includes('timed out')) return 'timeout';
  if (message.includes('bridge') || message.includes('capacitor') || message.includes('native')) return 'native_bridge_failed';
  if (message.includes('failed to fetch') || message.includes('network request') || message.includes('networkerror') ||
      message.includes('connection reset') || message.includes('connection refused') || message.includes('enotfound')) return 'network_failed';
  return 'reader_exception';
}

// ───────────────────────── رد Luna والرسم ─────────────────────────

/**
 * ردّ Luna بالمعرّفات → ما يُرسل للرسم: المناطق التي لها عربي فقط.
 * المؤثرات والحقوق وما لم تردّ عليه Luna تبقى كما هي على الصفحة.
 */
export function renderPlan(analysis, reply) {
  const byId = new Map((reply?.regions ?? []).map((r) => [r.id, r]));
  const regions = [];
  for (const r of analysis?.regions ?? []) {
    const hit = byId.get(r.id);
    if (!hit || typeof hit.arabic !== 'string' || !hit.arabic.trim()) continue;
    if (hit.kind === 'sfx' || hit.kind === 'credit') continue;
    regions.push({ id: r.id, arabic: hit.arabic.trim(), kind: hit.kind ?? r.kind, source: hit.source ?? r.source, ...(hit.lettering ? { lettering: hit.lettering } : {}), ...(hit.mood ? { mood: hit.mood } : {}), ...(hit.emphasis ? { emphasis: hit.emphasis } : {}), ...(hit.recipe ? { recipe: hit.recipe } : {}) });
  }
  return regions;
}

/** ما قالت Luna إنه يبقى أصله عمدًا (مؤثر، حقوق، لافتة): ليس نقصًا في فقاعته. */
export function leftAsIs(reply) {
  return (reply?.regions ?? []).filter((r) => ['sfx', 'credit', 'sign'].includes(r.kind)).map((r) => r.id);
}

/** فقاعات مقروءة لم تأخذ عربيًا من Luna (المؤثر واللافتة والحقوق بلا عربي جواب صحيح). */
export function unansweredIds(readable, reply) {
  const byId = new Map((reply?.regions ?? []).map((r) => [r.id, r]));
  return readable
    .filter((r) => {
      const hit = byId.get(r.id);
      if (!hit) return true;
      return !(typeof hit.arabic === 'string' && hit.arabic.trim()) && !['sfx', 'credit', 'sign'].includes(hit.kind);
    })
    .map((r) => r.id);
}

/**
 * لماذا الصفحة «جزئية»؟ تقرير الجهاز كان يقول «0 مكتملة، 2 جزئية» بلا سبب. كل
 * سبب هنا هو الشرط نفسه الذي يجعل `incomplete` صحيحًا، بعدده.
 */
export function incompleteReasonsOf({ textless = false, coverageUnknown = 0, regions = [], readable = null, unanswered = 0, drawn = null, planned = null, renderCounts = null } = {}) {
  const out = {};
  if (coverageUnknown > 0) out.coverageUnknown = coverageUnknown;
  const unreadable = regions.filter(r => r?.status === 'skipped:unreadable').length;
  if (unreadable) out.unreadable = unreadable;
  if (readable === 0 && !textless) out.noReadable = 1;
  if (unanswered > 0) out.unanswered = unanswered;
  if (Number.isFinite(drawn) && Number.isFinite(planned) && drawn < planned) out.notDrawn = planned - drawn;
  for (const k of ['residualLatin', 'noFit', 'invisible', 'bubbleKept']) {
    const n = Number(renderCounts?.[k] ?? 0);
    if (n > 0) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

/** سطر في سجل الأداء. */
export function logPage(deps, meta, hash, clock, extra, written = null) {
  const record = (cacheWrite) => {
    const stages = { ...clock.stages, ...(cacheWrite === null ? {} : { cacheWrite }) };
    const total = Object.values(stages).reduce((a, b) => a + (Number(b) || 0), 0);
    recordPerf({ at: Date.now(), backend: nativeBackend(), runId: deps.runId ?? meta?.runId ?? null, via: deps.via ?? null, chapterKey: meta?.chapterKey ?? null, pageIndex: meta?.pageIndex ?? null, hash, path: deps.imagePath ?? null, speed: meta?.speed ?? 'smart', total, stages, capacity: runtimeCapacity.compactTelemetry(), ...extra });
  };
  if (!written) return record(null);
  const t = Date.now();
  void Promise.resolve(written).then(
    () => record(Date.now() - t),
    () => record(Date.now() - t),
  );
}

// ───────────────────────── الطريق إلى Luna ─────────────────────────

/**
 * Pages of a chapter that will need Luna but have not asked Luna yet. The
 * batcher holds an ahead page for companions only while this is non-zero, so one
 * provider call carries a chapter chunk instead of one page. Entries expire so a
 * dropped/abandoned page can never stall a batch beyond its bounded chunk wait.
 */
export const LUNA_EXPECT_TTL_MS = 90_000;
export const LUNA_CHUNK_WAIT_MS = 2500;
const lunaExpected = new Map();
const lunaMode = meta => meta?.speed === 'fast' ? 'fast' : 'quality';
export function expectLuna(hash, meta, now = Date.now()) {
  if (!hash || !meta?.chapterKey) return;
  lunaExpected.set(hash, { chapterKey: meta.chapterKey, mode: lunaMode(meta), at: now });
}
export function settleLuna(hash) {
  if (lunaExpected.delete(hash)) for (const batcher of liveBatchers) batcher.poke?.();
}
export function expectedLunaPages(page, now = Date.now()) {
  let n = 0;
  for (const [hash, e] of lunaExpected) {
    if (now - e.at > LUNA_EXPECT_TTL_MS) { lunaExpected.delete(hash); continue; }
    if (hash !== page?.pageHash && e.chapterKey === page?.chapterKey && e.mode === lunaMode(page)) n += 1;
  }
  return n;
}
const liveBatchers = new Set();

/**
 * طريق النص إلى Luna: مفتاح «هذا الجهاز» إن وُضع (من الطبقة الأصلية إلى OpenAI مباشرة، بلا أي خادم)، وإلا خادم الحساب.
 * الشكل واحد في الحالين (العقد 1)، فالطابور والقارئ لا يعرفان الفرق.
 */
let ownStream = null;
export async function streamText(sync, path, body, options) {
  if ((await deviceKey())?.set) {
    ownStream ??= createDeviceStream({ deviceTranslate, promptVersion: TEXT_PROMPT_VERSION,
      storage: { get: async (key) => (await readKv(key))?.value ?? null, set: (key, value) => writeKv(key, value) } });
    return ownStream(path, body, options);
  }
  if (sync.localMode || typeof sync.stream !== 'function') return { status: 503, error: 'translation_not_configured' };
  return sync.stream(path, body, options);
}

/**
 * ملفات آخر صفحات مرت من خط الصفحة ببصمتها: Luna تطلب أحيانًا أن ترى أصحاب الكلام (ألوان الشخصيات، العقد 6)، وأربع صفحات
 * لكل فصل على الأكثر. المصغّرة من الجهاز (كشف الصفحة محفوظ عنده فلا يُعاد) ثم تُصغّر هنا إلى ما يكفي لرؤية الألوان.
 */
const pageFiles = new Map();
const MAX_PAGE_FILES = 240;
const FACE_WIDTH = 540;
const FACE_PIXELS = 900_000;
const MAX_FACE_BASE64 = 500_000;
export function rememberPageFile(hash, file) {
  pageFiles.delete(hash);
  pageFiles.set(hash, file);
  if (pageFiles.size > MAX_PAGE_FILES) pageFiles.delete(pageFiles.keys().next().value);
}
/** مقاس المصغّرة: عرض 540، وشريط طويل يصغر حتى تبقى بكسلاته محدودة. */
export const facePlan = (width, height) => { const s = Math.min(1, FACE_WIDTH / width, Math.sqrt(FACE_PIXELS / (width * height))); return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) }; };
function encodeFace(img, plan) {
  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  canvas.getContext('2d').drawImage(img, 0, 0, plan.width, plan.height);
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
}
/** `{ mediaType, data }` لصفحة فُتحت، أو null: لا مصغّرة = لا ألوان، والترجمة كما هي. */
export async function pageThumbnail(hash) {
  const file = pageFiles.get(hash);
  if (!file) return null;
  try {
    const { thumbnail } = (await quickPage({ ...file, pageHash: hash, priority: 'low', thumbnail: true })) ?? {};
    if (!thumbnail) return null;
    const img = await loadImage(`data:image/jpeg;base64,${thumbnail}`);
    const data = encodeFace(img, facePlan(img.naturalWidth, img.naturalHeight));
    return data && data.length <= MAX_FACE_BASE64 ? { mediaType: 'image/jpeg', data } : null;
  } catch { return null; }
}

/** حدود الطابور إلى Luna. المقيس والسبب في docs/translation-v3-throughput.md، ويعيده tools/ui-qa/translate-sim.mjs. */
export const TEXT_BATCHING = Object.freeze({ waitMs: 40, maxInFlight: 6, adaptive: true, limits: { maxPages: 6, maxRegions: 48, maxSourceChars: 7000, maxSourceTokens: 2600 }, chunkWaitMs: LUNA_CHUNK_WAIT_MS });
const textBatchers = new WeakMap();
function textBatcher(sync) {
  if (!textBatchers.has(sync)) {
    // Runtime limits actual HTTP requests, never logical pages waiting inside
    // Luna's batch assembly. Packing/deadlines remain Luna-owned.
    const request = (path,body) => runtimeCapacity.withNetworkAdmission(
      () => sync.translation(path,{method:'POST',body}),
      { interactive: !Array.isArray(body?.pages), kind:'luna' },
    );
    textBatchers.set(sync, createTextBatcher(
      request,
      {
        ...TEXT_BATCHING,
        expectMore:page => expectedLunaPages(page),
        // البث: كل فقاعة لحظة وصول عربيها (العقد 1). خادم لا يبث: الرد نفسه دفعة واحدة
        // بلا withNetworkAdmission: حجزه ينتهي عند الترويسة والبث باقٍ، وتوازي الطلبات عند الطابور نفسه
        ...(typeof sync.stream === 'function' || deviceKeySupported() ? { streamRequest: (path,body,opts) => streamText(sync,path,body,opts), thumbnailOf: pageThumbnail } : {}),
      },
    ));
    liveBatchers.add(textBatchers.get(sync));
  }
  return textBatchers.get(sync);
}

/** صفحة إلى Luna من خط الصفحة السريعة: الدفعات والبث والحدود عند `textBatcher` وحده. */
export const askLuna = (sync, page, options = {}) => textBatcher(sync).enqueueTextPage(page, options);

/** رسالة لسبب الرفض، بكلام الناس. */
export const TRANSLATE_ERRORS = {
  translation_locked: 'لم يفتح لك مالك الخادم الترجمة',
  translation_not_configured: 'لا مفتاح ترجمة يعمل هنا. راجعه من الإعدادات، قسم الترجمة',
  member_budget: 'وصلت سقفك لهذا الشهر على هذا الخادم. الصفحات المترجمة من قبل تعمل',
  key_rejected: 'مفتاح الترجمة منتهٍ أو مرفوض عند OpenAI. استبدله من الإعدادات، قسم الترجمة',
  key_unreadable: 'مفتاح الترجمة يحتاج إعادة إدخال من الإعدادات، قسم الترجمة',
  key_no_credit: 'رصيد مفتاح الترجمة في OpenAI منتهٍ. الصفحات المترجمة من قبل تعمل',
  models_missing: 'ملفات الترجمة غير محمّلة. حمّلها من الإعدادات ← الترجمة',
  device_failed: 'تعثّرت الترجمة على الجهاز في هذه الصفحة',
  weekly_limit: 'انتهت حصة الترجمة لهذا الأسبوع (5000 صفحة و100 فصل). تتجدد الخميس 5 عصرًا بتوقيت مكة',
  monthly_budget: 'وصلت الترجمة إلى سقف الشهر للتطبيق كله. الصفحات المترجمة من قبل تعمل',
  no_credit: 'انتهى رصيد الترجمة. الفصول المترجمة من قبل تعمل',
  busy: 'الترجمة مشغولة الآن. نحاول بعد قليل',
  offline: 'لا اتصال. الصفحات المترجمة من قبل تعمل',
  network_failed: 'تعثّرت الشبكة أثناء الترجمة. سنحاول الصفحة من جديد',
  image_fetch_failed: 'لم تصل صورة الصفحة إلى المترجم. سنحاولها من جديد',
  aborted: 'توقفت محاولة الترجمة لأن الصفحة تغيّرت — بنعيدها عند الحاجة',
  timeout: 'أخذت الترجمة وقتًا أطول من الحد. سنحاولها من جديد',
  native_bridge_failed: 'تعثّر اتصال التطبيق بمحرك الترجمة في هذه الصفحة',
  reader_exception: 'حدث خطأ محلي في مسار الصفحة. سنحاولها من جديد',
  refused: 'لم تُترجم هذه الصفحة',
};
