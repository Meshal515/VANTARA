/**
 * الترجمة على الجوال: الجسر إلى الإضافة الأصلية `Translation` (Kotlin + ONNX Runtime).
 *
 * الرؤية (الفقاعات، الحروف، OCR)، والتبييض، والرسم العربي كلها داخل الجهاز؛
 * Luna وحدها عبر sync-worker. النماذج (~300MB) ليست في الـAPK: تُنزَّل مرة
 * حين تفعّل الترجمة أول مرة، وتُحذف أو تُحدَّث من الإعدادات.
 *
 * العقد مع الطبقة الأصلية (`TranslationPlugin.kt`):
 *   models()              → { installed, version, latestVersion, bytes, expectedBytes, files: [{name, bytes, present}] }
 *   downloadModels()      → يبدأ التنزيل؛ أحداث 'modelsProgress' { received, total, file } ثم يعود { installed: true }
 *   cancelDownload()
 *   removeModels()        → { installed: false }
 *   quickPage({ path, pageHash, priority }) → { width, height, textless, regions: [...], perf }  (كشف وقراءة، العقد 2)
 *   analyzePage({ path, priority })         → الشكل نفسه: قراءة ثانية لصفحة تعثرت سريعتها أو نقص رسمها
 *   renderPage({ path, regions: [{id, arabic}], leave: [id] }) → { path, translated, failed: [{id, status}], perf }  (تبييض + عربي؛ ملف WebP بلا فقد باسم جديد)
 *   diagnoseCleaning({ path, regions, leave }) → صورة بعد التبييض وقبل العربي + قياس البكسلات
 *   jobProgress({ title, text, done, total }) / jobFinished({ title, text }) / jobStop()  (خدمة الترجمة المقدّمة)
 *   notificationPermission() → { granted }
 *
 * على الويب (بلا Capacitor) لا ترجمة على الجهاز: `available()` = false والإعدادات تقول ذلك.
 */

/**
 * Backend resolution is the only platform-specific seam. The APK exposes the
 * Capacitor plugin; the Windows desktop app (Electron, onnxruntime-node) exposes
 * the same contract on `globalThis.vantaraDesktop.translation` from its preload.
 * Scheduler, Luna chunking, caching and the perf report stay shared JS.
 */
const desktop = () => globalThis.vantaraDesktop?.translation ?? null;
const plugin = () => globalThis.Capacitor?.Plugins?.Translation ?? desktop();

/** Which local engine answers (`android` | `desktop` | null) — for the perf report. */
export const nativeBackend = () => globalThis.Capacitor?.Plugins?.Translation ? 'android' : desktop() ? 'desktop' : null;

/** Local file path of a reader image URL, or null (Capacitor `_capacitor_file_` or desktop hook). */
export function nativePathFromSrc(src) {
  const m = /_capacitor_file_(\/.*)$/.exec(String(src ?? ''));
  if (m) {
    try { return decodeURIComponent(m[1]); } catch { return m[1]; }
  }
  try { return desktop()?.pathFromSrc?.(String(src ?? '')) ?? null; } catch { return null; }
}

/**
 * صفحة لا مسار لها على الجهاز (فصل منزّل يُعرض بروابط blob: من IndexedDB): تُكتب ملفًا مؤقتًا في الإضافة فتُترجم
 * على الجهاز كأي صفحة (MG5). null إن فشلت: الصفحة تُعاد وحدها.
 */
const staged = new Map();
export async function stagedPathFromSrc(src) {
  const value = String(src ?? '');
  if (!value.startsWith('blob:')) return null;
  const p = plugin();
  if (!p || typeof p.stagePage !== 'function') return null;
  if (staged.has(value)) return staged.get(value);
  const pending = (async () => {
    try {
      const blob = await (await fetch(value)).blob();
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      const out = await p.stagePage({ data });
      return typeof out?.path === 'string' && out.path ? out.path : null;
    } catch { return null; }
  })();
  staged.set(value, pending);
  if (staged.size > 400) staged.delete(staged.keys().next().value);
  const path = await pending;
  if (!path) staged.delete(value);
  return path;
}

/** URL the reader can load for a rendered local file. */
export function nativeFileSrc(path) {
  const convert = globalThis.Capacitor?.convertFileSrc ?? desktop()?.fileSrc;
  return typeof convert === 'function' ? convert(path) : path;
}

export const nativeTranslationAvailable = () => Boolean(plugin());

export async function modelsStatus() {
  const p = plugin();
  if (!p) return { available: false, installed: false, version: null, latestVersion: null, bytes: 0, expectedBytes: 0, files: [] };
  const status = await p.models();
  return { available: true, ...status };
}

/**
 * ينزّل النماذج ويبلّغ التقدم. `onProgress({ received, total, file })`.
 * يرجع الحالة النهائية. يرمي عند الفشل (شبكة، مساحة، بصمة مختلفة).
 */
export async function downloadModels(onProgress) {
  const p = plugin();
  if (!p) throw new Error('native_unavailable');
  let handle = null;
  if (onProgress && typeof p.addListener === 'function') {
    handle = await p.addListener('modelsProgress', (e) => onProgress(e));
  }
  try {
    return await p.downloadModels();
  } finally {
    handle?.remove?.();
  }
}

export async function cancelDownload() {
  await plugin()?.cancelDownload?.();
}

export async function removeModels() {
  const p = plugin();
  if (!p) return { installed: false };
  return p.removeModels();
}

/** الصفحة السريعة (العقد 2 في مكتب الترجمة): كشف وقراءة فقط، ومعها موضع العربي ولونه لكل منطقة. */
export const quickPageAvailable = () => typeof plugin()?.quickPage === 'function';
/** null = لا إضافة هنا. الفشل يُرمى، و«models» في رسالته = نماذج ناقصة. */
export async function quickPage({ path, pageHash = null, chapterKey = null, pageIndex = null, priority = 'high', thumbnail = true }) {
  if (!quickPageAvailable()) return null;
  return plugin().quickPage({ path, pageHash, priority, thumbnail, ...where(chapterKey, pageIndex) });
}

/**
 * حبر اللحظة النادرة (العقد 6: دم، حافة جافة، تشقق) من شكل الحرف نفسه، كما سيُرسم في الصورة النهائية. موضعه بوحدات الصفحة.
 * null = إضافة لا تملكه أو تعذّر: النص الملوّن في الطبقة يبقى كما هو.
 */
export async function letterArt(input) {
  const p = plugin();
  if (typeof p?.letterArt !== 'function') return null;
  const art = await p.letterArt(input).catch(() => null);
  return art?.image ? { src: nativeFileSrc(art.image), x: art.x, y: art.y, width: art.width, height: art.height } : null;
}

/**
 * حد صورتين متتاليتين يقطع فقاعة (العقد 8): `above` و`below` = { path, pageHash }. يرجع { changed:false }، أو المناطق
 * الكاملة للصفحتين والعابرة فيهما بمعرّف واحد. `apart`: الصورتان لا تُعرضان معًا. null = الإضافة لا تملكها.
 */
export async function quickSeam({ above, below, apart = false, chapterKey = null, pageIndex = null, priority = 'high' }) {
  const p = plugin();
  if (typeof p?.quickSeam !== 'function') return null;
  return p.quickSeam({ above, below, apart, priority, ...where(chapterKey, pageIndex) });
}

/** هذا الإصدار من التطبيق يملك `quickEyes`: بدونه لا مراجعة ولا ضغطة، والصفحة كما كانت. */
export const quickEyesAvailable = () => typeof plugin()?.quickEyes === 'function';
/**
 * مقصوصات مناطق بعينها لـLuna بلا كشف ثانٍ: `ids` من الصفحة بأي حالة، و`at` = [x, y] بإحداثياتها لما تحت الإصبع.
 * يرجع { regions, sheet }، و`regions` فارغة إن لم يكن هناك نص. null = الإضافة لا تملكها.
 */
export async function quickEyes({ path, ids = null, at = null, chapterKey = null, pageIndex = null, priority = 'high' }) {
  const p = plugin();
  if (typeof p?.quickEyes !== 'function') return null;
  return p.quickEyes({ path, priority, ...(ids ? { ids } : {}), ...(at ? { at } : {}), ...where(chapterKey, pageIndex) });
}

let warmedAt = -Infinity;
export const resetWarmth = () => { warmedAt = -Infinity; };
/** محرك القراءة واتصال الترجمة قبل أول صفحة. مرة كل دقيقتين، وبلا كلفة: لا صفحة ولا نص يُرسل. */
export function warmUp(now = Date.now()) {
  const p = plugin();
  if (typeof p?.warmUp !== 'function' || now - warmedAt < 120_000) return;
  warmedAt = now;
  Promise.resolve(p.warmUp()).catch(() => { warmedAt = -Infinity; });
}

/** قراءة ثانية للصفحة نفسها على الجهاز، بشكل `quickPage` ومعرّفاتها. */
export async function analyzePage({ path, priority = 'high', chapterKey = null, pageIndex = null }) {
  const p = plugin();
  if (!p) throw new Error('native_unavailable');
  return p.analyzePage({ path, priority, ...where(chapterKey, pageIndex) });
}

/** التبييض والرسم على الجهاز. يرجع مسار الصورة المترجمة. */
export async function renderPage({ path, regions, leave = [], priority = 'high', chapterKey = null, pageIndex = null, pack = null }) {
  const p = plugin();
  if (!p) throw new Error('native_unavailable');
  return p.renderPage({ path, regions, leave, priority, ...(pack ? { pack } : {}), ...where(chapterKey, pageIndex) });
}

/** موضع الصفحة في فصلها: الجهاز يقدّم الأقرب لصفحتك في دور المعالج. */
const where = (chapterKey, pageIndex) => (chapterKey && Number.isInteger(pageIndex) ? { chapterKey: String(chapterKey), pageIndex } : {});

/**
 * القارئ على هذه الصفحة الآن: على الجهاز، الصفحة التي أمامك ثم التي بعدها تأخذ
 * المعالج قبل غيرها (والحساب لحظة تسليم الدور). APK أقدم بلا الدالة: لا شيء.
 */
export function focusPage(chapterKey, pageIndex, pageCount = null) {
  const p = plugin();
  if (!p?.focusPage) return;
  void Promise.resolve(p.focusPage({ ...where(chapterKey, pageIndex), ...(Number.isInteger(pageCount) && pageCount > 0 ? { pageCount } : {}) })).catch(() => {});
}

/** تشخيص محلي: نفس Cleaner/LaMa الفعليين، لكن الناتج قبل رسم العربي. */
export async function diagnoseCleaning({ path, regions, leave = [], chapterKey = null, pageIndex = null }) {
  const p = plugin();
  if (!p?.diagnoseCleaning) return null;
  return p.diagnoseCleaning({ path, regions, leave, ...where(chapterKey, pageIndex) });
}

// ── مفتاح «هذا الجهاز فقط» (العقد 4): يدخل الطبقة الأصلية مرة ولا يعود منها ──

export const deviceKeyAvailable = () => typeof plugin()?.saveTranslationKey === 'function';
/** { set, last4?, savedAt? } */
export async function deviceKeyStatus() {
  return deviceKeyAvailable() ? plugin().translationKey() : { set: false };
}
/**
 * يُفحص عند OpenAI ثم يُحفظ مشفّرًا في الجهاز. الخطأ رمز: key_format / key_rejected / key_no_credit / key_check_failed.
 * نسخة Debug تطبع وسائط كل نداء إضافة في سجل الجهاز (`logToNative` في Capacitor): يُطفأ حول هذا النداء وحده،
 * والنداء يعبر الجسر متزامنًا، فلا يظهر المفتاح في logcat.
 */
export async function saveDeviceKey(key) {
  if (!deviceKeyAvailable()) throw new Error('native_unavailable');
  const cap = globalThis.Capacitor;
  const logging = cap?.isLoggingEnabled;
  let pending;
  try {
    if (logging) cap.isLoggingEnabled = false;
    pending = plugin().saveTranslationKey({ key });
  } finally {
    if (logging) cap.isLoggingEnabled = logging;
  }
  return pending;
}
export async function removeDeviceKey() {
  return deviceKeyAvailable() ? plugin().removeTranslationKey() : { set: false };
}

let lunaListener = null;
const lunaStreams = new Map();
/**
 * نداء Luna بمفتاح الجهاز من الطبقة الأصلية. `onChunk(text)`: SSE خام كما وصل، بترتيبه. يرجع { status, error? }؛
 * status 0 = انقطع في وسطه. `signal` يلغي النداء نفسه لا انتظاره.
 */
export async function deviceTranslate(body, { onChunk, signal } = {}) {
  const p = plugin();
  if (typeof p?.deviceTranslate !== 'function') throw new Error('native_unavailable');
  signal?.throwIfAborted();
  const streamId = `luna-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const abort = () => { void Promise.resolve(p.cancelDeviceTranslate?.({ streamId })).catch(() => {}); };
  lunaStreams.set(streamId, onChunk ?? (() => {}));
  try {
    // مستمع واحد للإضافة كلها: مستمع لكل نداء يتراكم في الجسر
    lunaListener ??= Promise.resolve(p.addListener('lunaChunk', (e) => lunaStreams.get(e?.streamId)?.(e.text))).catch((e) => { lunaListener = null; throw e; });
    await lunaListener;
    signal?.throwIfAborted();
    signal?.addEventListener('abort', abort, { once: true });
    const out = await p.deviceTranslate({ streamId, body });
    signal?.throwIfAborted();
    return out;
  } finally {
    signal?.removeEventListener('abort', abort);
    lunaStreams.delete(streamId);
  }
}

/** «٤١٢ ميجابايت» وما شابه، للإعدادات. */
/**
 * خدمة الترجمة المقدّمة: إشعار تقدّم ثابت يُبقي التطبيق حيًّا والشاشة مطفأة.
 * APK أقدم بلا هذه الدوال: تمرّ بصمت، والطابور يعمل ما دام التطبيق مفتوحًا.
 */
async function call(name, args) {
  try {
    await plugin()?.[name]?.(args);
    return true;
  } catch {
    return false;
  }
}
export const jobProgress = (args) => call('jobProgress', args);
export const jobFinished = (args) => call('jobFinished', args);
export const jobStop = () => call('jobStop');

/** أندرويد 13+ يطلب إذن الإشعارات مرة. */
export async function notificationPermission() {
  try {
    return Boolean((await plugin()?.notificationPermission?.())?.granted);
  } catch {
    return false;
  }
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} جيجابايت`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} ميجابايت`;
  if (n >= 1024) return `${Math.round(n / 1024)} كيلوبايت`;
  return `${n} بايت`;
}
