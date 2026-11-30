/**
 * «نسختي»: كل ما يخصك في ملف واحد على جهازك (المرحلة 1 من خطة «Cloudflare طبقة اختيارية»، قرار المالك 20 نوفمبر).
 *
 * المكتبة والقوائم (المفضلة، لاحقًا، أفضل 5) والمكتمل والتقييمات، وتقدم الفصول وعلاماتها، ومواضع التوقف في الحلقات
 * والأفلام، وإعدادات الحساب، و«إضافاتي» (lib/extensions-transfer.js). الملف يُستعاد على أي جهاز وأي حساب، حتى على
 * خادم آخر لو توقف خادمنا. لا أسرار فيه: لا رمز دخول ولا جلسة ولا كوكيز ولا معرّف حساب.
 *
 * الاستعادة **تضيف ما ينقص ولا تغلب الأحدث**: تمر بعمليات المزامنة المعتادة (`sync.enqueue`) فتبقى قواعد الخادم
 * هي الحَكَم (التقدم لا يرجع، الموضع الأحدث يفوز)، وصف موجود عندك أحدث من الملف لا يُلمس. وتُرسل دفعات صغيرة
 * فلا يمتلئ طابور المزامنة، وإعادتها بعد انقطاع لا تكرر شيئًا.
 */

export const FORMAT = 'vantara.backup';
export const VERSION = 1;
const MAX_BYTES = 32 * 1024 * 1024;
const BATCH = 150;
const COLLECTION_OPS = Object.freeze({ favorite: 'favorite.set', read_later: 'readLater.set', top: 'top.set' });
// إعدادات لا تنتقل بين الأجهزة: أسرار أو ما يخص هذا الجهاز وحده
const PRIVATE_SETTING = /token|secret|password|cookie|session|credential|apikey|api_key|device/i;

const str = (v, max = 600) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

function settingsOf(sync, userId) {
  try {
    const data = JSON.parse(sync.row('settings', userId)?.data ?? '{}') ?? {};
    return Object.fromEntries(Object.entries(data).filter(([k]) => !PRIVATE_SETTING.test(k)));
  } catch { return {}; }
}

/** يجمع بيانات الحساب الحالي من مرآة المزامنة (ما يراه التطبيق الآن، بما فيه ما لم يُرسل بعد). */
export async function collectBackup({ sync, extensions = null, platform = 'unknown', now = Date.now } = {}) {
  const userId = sync?.user?.userId;
  if (!userId) throw new Error('سجّل الدخول أولًا: النسخة تُؤخذ من حسابك');
  const mine = (table, keep = () => true) => sync.rows(table, (r) => r.user_id === userId && keep(r)).filter((r) => r.user_id === userId && keep(r));
  const works = new Map(sync.rows('works').map((w) => [w.series_ref, w]));
  const data = {
    library: mine('library', (r) => !Number(r.removed)).map((r) => ({
      seriesRef: r.series_ref, title: str(r.series_title ?? works.get(r.series_ref)?.title, 300), coverUrl: str(r.cover_url ?? works.get(r.series_ref)?.cover_url),
      sourceId: str(r.source_id ?? works.get(r.series_ref)?.source_id, 120), addedAt: num(r.added_at),
    })),
    collections: mine('collections', (r) => Number(r.member) !== 0 && COLLECTION_OPS[r.kind]).map((r) => ({ kind: r.kind, seriesRef: r.series_ref, position: num(r.position) })),
    completions: mine('completions', (r) => Number(r.member) !== 0).map((r) => ({ seriesRef: r.series_ref })),
    ratings: mine('ratings', (r) => num(r.score) != null).map((r) => ({ seriesRef: r.series_ref, score: num(r.score), updatedAt: num(r.updated_at) })),
    progress: mine('progress').map((r) => ({ chapterKey: r.chapter_key, seriesRef: r.series_ref, page: num(r.page) ?? 0, ratio: num(r.ratio) ?? 0, updatedAt: num(r.updated_at) })),
    marks: mine('chapter_marks').map((r) => ({ chapterKey: r.chapter_key, seriesRef: r.series_ref, read: Boolean(Number(r.read)), updatedAt: num(r.updated_at) })),
    positions: mine('playback_positions').map((r) => ({ mediaKey: r.media_key, seriesRef: r.series_ref, positionMs: num(r.position_ms), durationMs: num(r.duration_ms), at: num(r.watched_at) })),
    settings: settingsOf(sync, userId),
  };
  return { format: FORMAT, version: VERSION, exportedAt: now(), platform, data, extensions: extensions ?? null };
}

export const serialize = (doc) => JSON.stringify(doc);
export const fileName = (now = Date.now()) => `vantara-backup-${new Date(now).toISOString().slice(0, 10)}.json`;

const list = (v) => (Array.isArray(v) ? v : []);
/** يقرأ الملف ويتحقق منه بصرامة. يرمي برسالة عربية. */
export function parseBackup(raw) {
  const text = String(raw ?? '');
  if (text.length > MAX_BYTES) throw new Error('الملف أكبر من 32MB؛ ليس نسخة فانتارا');
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error('الملف ليس JSON صالحًا'); }
  if (doc?.format !== FORMAT) throw new Error('هذا ليس ملف «نسختي» من فانتارا');
  if (!Number.isInteger(doc.version) || doc.version > VERSION) throw new Error('الملف من إصدار أحدث من فانتارا؛ حدّث التطبيق ثم أعد المحاولة');
  const d = doc.data ?? {};
  const ref = (v) => str(v, 200);
  const data = {
    library: list(d.library).filter((x) => ref(x?.seriesRef)).map((x) => ({ seriesRef: ref(x.seriesRef), title: str(x.title, 300), coverUrl: str(x.coverUrl), sourceId: str(x.sourceId, 120), addedAt: num(x.addedAt) })),
    collections: list(d.collections).filter((x) => ref(x?.seriesRef) && COLLECTION_OPS[x?.kind]).map((x) => ({ kind: x.kind, seriesRef: ref(x.seriesRef), position: num(x.position) })),
    completions: list(d.completions).filter((x) => ref(x?.seriesRef)).map((x) => ({ seriesRef: ref(x.seriesRef) })),
    ratings: list(d.ratings).filter((x) => ref(x?.seriesRef) && num(x?.score) != null && x.score >= 0 && x.score <= 10).map((x) => ({ seriesRef: ref(x.seriesRef), score: num(x.score), updatedAt: num(x.updatedAt) })),
    progress: list(d.progress).filter((x) => ref(x?.chapterKey) && ref(x?.seriesRef)).map((x) => ({ chapterKey: ref(x.chapterKey), seriesRef: ref(x.seriesRef), page: Math.max(0, num(x.page) ?? 0), ratio: Math.min(1, Math.max(0, num(x.ratio) ?? 0)), updatedAt: num(x.updatedAt) })),
    marks: list(d.marks).filter((x) => ref(x?.chapterKey) && ref(x?.seriesRef) && typeof x?.read === 'boolean').map((x) => ({ chapterKey: ref(x.chapterKey), seriesRef: ref(x.seriesRef), read: x.read, updatedAt: num(x.updatedAt) })),
    positions: list(d.positions).filter((x) => ref(x?.mediaKey) && ref(x?.seriesRef) && num(x?.positionMs) != null && num(x?.durationMs) > 0 && num(x?.at) > 0).map((x) => ({ mediaKey: ref(x.mediaKey), seriesRef: ref(x.seriesRef), positionMs: num(x.positionMs), durationMs: num(x.durationMs), at: num(x.at) })),
    settings: d.settings && typeof d.settings === 'object' && !Array.isArray(d.settings) ? Object.fromEntries(Object.entries(d.settings).filter(([k]) => typeof k === 'string' && k.length <= 80 && !PRIVATE_SETTING.test(k))) : {},
  };
  return { format: FORMAT, version: doc.version, exportedAt: num(doc.exportedAt), platform: str(doc.platform, 20), data, extensions: doc.extensions && typeof doc.extensions === 'object' ? doc.extensions : null };
}

/** أعداد الملف للعرض قبل الاستعادة. */
export function summary(doc) {
  const d = doc.data;
  return {
    library: d.library.length, lists: d.collections.length + d.completions.length, ratings: d.ratings.length,
    chapters: new Set([...d.progress.map((x) => x.chapterKey), ...d.marks.map((x) => x.chapterKey)]).size,
    positions: d.positions.length, settings: Object.keys(d.settings).length,
  };
}

/**
 * العمليات اللازمة لإضافة ما ينقص هذا الحساب من الملف، بالترتيب: الأوصاف والمكتبة أولًا ثم القوائم ثم التقدم.
 * صف موجود عندك بقيمة أحدث (أو مساوية) لا يُعاد؛ والتقدم يُرسل وقاعدة الخادم (MAX) تحكم.
 */
export function planRestore(doc, sync) {
  const userId = sync?.user?.userId;
  if (!userId) throw new Error('سجّل الدخول أولًا: الاستعادة تكتب في حسابك');
  const d = doc.data;
  const have = (table, key) => sync.row(table, `${userId}/${key}`);
  const ops = [];
  const settings = settingsOf(sync, userId);
  const missingSettings = Object.fromEntries(Object.entries(d.settings).filter(([k]) => !(k in settings)));
  if (Object.keys(missingSettings).length) ops.push(['settings.patch', { fields: missingSettings }]);
  const titles = new Map(d.library.map((x) => [x.seriesRef, x]));
  const describe = (ref) => { const w = titles.get(ref); return w ? { seriesTitle: w.title, coverUrl: w.coverUrl, sourceId: w.sourceId } : {}; };
  for (const x of [...d.library].sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0))) {
    const row = have('library', x.seriesRef);
    if (row && !Number(row.removed)) continue;
    ops.push(['library.add', { seriesRef: x.seriesRef, seriesTitle: x.title, coverUrl: x.coverUrl, sourceId: x.sourceId }]);
  }
  for (const x of [...d.collections].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
    const row = sync.row('collections', `${userId}/${x.kind}/${x.seriesRef}`);
    if (row && Number(row.member) !== 0) continue;
    ops.push([COLLECTION_OPS[x.kind], { seriesRef: x.seriesRef, member: true, ...describe(x.seriesRef) }]);
  }
  for (const x of d.completions) {
    const row = have('completions', x.seriesRef);
    if (row && Number(row.member) !== 0) continue;
    ops.push(['completed.set', { seriesRef: x.seriesRef, member: true, ...describe(x.seriesRef) }]);
  }
  for (const x of d.ratings) {
    const row = have('ratings', x.seriesRef);
    if (row && (num(row.updated_at) ?? 0) >= (x.updatedAt ?? 0)) continue;
    ops.push(['rating.set', { seriesRef: x.seriesRef, score: x.score }]);
  }
  // علامات الفصول: عملية واحدة لكل عمل وحالة (chapter.markMany)، لا ألف عملية
  const marks = new Map();
  for (const x of d.marks) {
    const row = have('chapter_marks', x.chapterKey);
    if (row && (num(row.updated_at) ?? 0) >= (x.updatedAt ?? 0)) continue;
    const key = `${x.seriesRef}\n${x.read}`;
    if (!marks.has(key)) marks.set(key, { seriesRef: x.seriesRef, read: x.read, keys: [] });
    marks.get(key).keys.push(x.chapterKey);
  }
  for (const m of marks.values()) for (let i = 0; i < m.keys.length; i += 200) ops.push(['chapter.markMany', { seriesRef: m.seriesRef, read: m.read, keys: m.keys.slice(i, i + 200) }]);
  // التقدم بترتيبه الأصلي (الأقدم أولًا) فيبقى «تابع» على آخر ما قرأته فعلًا
  for (const x of [...d.progress].sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0))) {
    const row = have('progress', x.chapterKey);
    if (row && (num(row.page) ?? 0) >= x.page && (num(row.ratio) ?? 0) >= x.ratio) continue;
    ops.push(['progress.set', { chapterKey: x.chapterKey, seriesRef: x.seriesRef, page: x.page, ratio: x.ratio }]);
  }
  for (const x of d.positions) {
    const row = have('playback_positions', x.mediaKey);
    if (row && (num(row.watched_at) ?? 0) >= x.at) continue;
    ops.push(['position.set', { mediaKey: x.mediaKey, seriesRef: x.seriesRef, positionMs: x.positionMs, durationMs: x.durationMs, at: x.at }]);
  }
  return ops;
}

/**
 * يرسل خطة الاستعادة دفعات: يكتب دفعة في الطابور ثم ينتظر إرسالها قبل التالية. انقطاع الاتصال يوقفها بوضوح،
 * وإعادتها لاحقًا تكمل ما بقي فقط (الخطة تُحسب من جديد ضد ما وصل).
 */
export async function restoreBackup(doc, sync, { onProgress = () => {}, batch = BATCH } = {}) {
  const ops = planRestore(doc, sync);
  const positions = ops.some(([kind]) => kind === 'position.set') && sync.supports?.('position.set') === false;
  const runnable = positions ? ops.filter(([kind]) => kind !== 'position.set') : ops;
  let done = 0;
  onProgress({ done, total: runnable.length });
  for (let i = 0; i < runnable.length; i += batch) {
    for (const [kind, payload] of runnable.slice(i, i + batch)) sync.enqueue(kind, payload, { requireDurable: true });
    if (!sync.localMode) {
      await sync.push({ force: true });
      if (sync.pendingWrites >= batch) {
        throw Object.assign(new Error(`توقفت الاستعادة عند ${done} من ${runnable.length}: لا اتصال بالخادم. أعد المحاولة لاحقًا؛ ما استُعيد يبقى ولا يتكرر.`), { code: 'RESTORE_OFFLINE', done, total: runnable.length });
      }
    }
    done = Math.min(runnable.length, i + batch);
    onProgress({ done, total: runnable.length });
  }
  return { restored: done, total: runnable.length, skipped: ops.length - runnable.length };
}

// ───────────────────────── VANTARA Passport v2 (Plain + AES-256-GCM Encrypted + SHA-256 Integrity) ─────────────────────────

export const PASSPORT_FORMAT = 'vantara.passport';
export const PASSPORT_VERSION = 2;
const PASSPORT_PBKDF2_ITERATIONS = 120_000;
const AUTOSAVE_KEY_PREFIX = 'vantara.passport.autosave.v2:';

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function deriveAesKey(passphrase, saltBytes, iterations = PASSPORT_PBKDF2_ITERATIONS) {
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** يجمع جواز بيانات VANTARA الشامل (يشمل سجل المشاهدات، آخر التحديثات، المكتبة، التقدم، الإعدادات، والإضافات). */
export async function collectPassport({ sync, extensions = null, latestEntries = null, platform = 'unknown', now = Date.now } = {}) {
  const base = await collectBackup({ sync, extensions, platform, now });
  const userId = sync.user.userId;
  const views = sync
    .rows('work_views', (r) => r.user_id === userId && !Number(r.removed))
    .map((r) => ({
      seriesRef: str(r.series_ref, 200),
      viewedAt: num(r.viewed_at ?? r.updated_at),
    }))
    .filter((x) => x.seriesRef);
  const payload = {
    ...base.data,
    views,
    latest: Array.isArray(latestEntries) ? latestEntries.slice(0, 2000) : [],
  };
  const canonical = JSON.stringify(payload);
  const sha256 = await sha256Hex(canonical);
  return {
    format: PASSPORT_FORMAT,
    version: PASSPORT_VERSION,
    exportedAt: base.exportedAt,
    platform: base.platform,
    encrypted: false,
    sha256,
    data: payload,
    extensions: base.extensions,
  };
}

/** يشفّر جواز VANTARA بـ AES-256-GCM + PBKDF2-SHA256. */
export async function encryptPassport(passportDoc, passphrase) {
  const secret = String(passphrase ?? '');
  if (secret.length < 4) throw new Error('اختر كلمة مرور من 4 أحرف على الأقل لتشفير النسخة');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(secret, salt, PASSPORT_PBKDF2_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify({
    sha256: passportDoc.sha256,
    data: passportDoc.data,
    extensions: passportDoc.extensions ?? null,
  }));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return {
    format: PASSPORT_FORMAT,
    version: PASSPORT_VERSION,
    exportedAt: passportDoc.exportedAt ?? Date.now(),
    platform: passportDoc.platform ?? 'unknown',
    encrypted: true,
    kdf: { name: 'PBKDF2-SHA256', iterations: PASSPORT_PBKDF2_ITERATIONS, salt: bytesToBase64(salt) },
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv), payload: bytesToBase64(new Uint8Array(cipherBuf)) },
  };
}

/** يفكّ قراءة وتحقق جواز VANTARA (العادي أو المشفّر أو نسخة v1 القديمة). */
export async function parsePassport(raw, passphrase = '') {
  const text = String(raw ?? '');
  if (text.length > MAX_BYTES) throw new Error('الملف أكبر من 32MB؛ ليس نسخة فانتارا');
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error('الملف ليس JSON صالحًا'); }

  if (doc?.format === FORMAT) {
    const v1 = parseBackup(text);
    return { ...v1, format: PASSPORT_FORMAT, version: 1, encrypted: false, data: { ...v1.data, views: [], latest: [] } };
  }
  if (doc?.format !== PASSPORT_FORMAT) throw new Error('هذا ليس ملف نسخة VANTARA صالحًا');
  if (!Number.isInteger(doc.version) || doc.version > PASSPORT_VERSION) {
    throw new Error('الملف من إصدار أحدث من فانتارا؛ حدّث التطبيق ثم أعد المحاولة');
  }

  let inner = doc;
  if (doc.encrypted === true) {
    if (!passphrase) throw Object.assign(new Error('هذا الملف مشفّر؛ أدخل كلمة مرور فك التشفير'), { code: 'PASSPORT_ENCRYPTED' });
    try {
      const salt = base64ToBytes(doc.kdf.salt);
      const iv = base64ToBytes(doc.cipher.iv);
      const cipherBytes = base64ToBytes(doc.cipher.payload);
      const rawIter = Number(doc.kdf.iterations);
      const iterations = Number.isFinite(rawIter)
        ? Math.min(600_000, Math.max(10_000, Math.floor(rawIter)))
        : PASSPORT_PBKDF2_ITERATIONS;
      const key = await deriveAesKey(passphrase, salt, iterations);
      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
      const decoded = JSON.parse(new TextDecoder().decode(plainBuf));
      inner = { ...doc, encrypted: false, sha256: decoded.sha256, data: decoded.data, extensions: decoded.extensions };
    } catch {
      throw Object.assign(new Error('كلمة مرور فك التشفير غير صحيحة أو الملف تالف'), { code: 'PASSPORT_BAD_PASSWORD' });
    }
  }

  if (typeof inner.sha256 === 'string') {
    const actualHash = await sha256Hex(JSON.stringify(inner.data));
    if (actualHash !== inner.sha256) {
      throw Object.assign(new Error('فشل التحقق من سلامة الملف (SHA-256 غير مطابق)'), { code: 'PASSPORT_CORRUPT' });
    }
  }

  // Normalize through parseBackup validator for core tables + retain views & latest
  const normalizedBase = parseBackup(JSON.stringify({
    format: FORMAT,
    version: 1,
    exportedAt: inner.exportedAt,
    platform: inner.platform,
    data: inner.data,
    extensions: inner.extensions,
  }));
  const views = list(inner.data?.views)
    .filter((v) => str(v?.seriesRef, 200))
    .map((v) => ({ seriesRef: str(v.seriesRef, 200), viewedAt: num(v.viewedAt) }));
  const latest = list(inner.data?.latest).slice(0, 2000);

  return {
    format: PASSPORT_FORMAT,
    version: doc.version,
    exportedAt: normalizedBase.exportedAt,
    platform: normalizedBase.platform,
    encrypted: false,
    data: { ...normalizedBase.data, views, latest },
    extensions: normalizedBase.extensions,
  };
}

/** حفظ تلقائي محلي قبل الاستعادة أو تبديل الخوادم أو التراجع لضمان صفر فقدان بيانات. */
export async function saveSafetyPassportSnapshot(spaceKey, sync) {
  if (!spaceKey || !sync?.user?.userId) return false;
  try {
    const doc = await collectPassport({ sync });
    localStorage.setItem(`${AUTOSAVE_KEY_PREFIX}${spaceKey}`, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

export function readSafetyPassportSnapshot(spaceKey) {
  if (!spaceKey) return null;
  try {
    return localStorage.getItem(`${AUTOSAVE_KEY_PREFIX}${spaceKey}`);
  } catch {
    return null;
  }
}

/** استعادة جواز VANTARA مع لقطة حماية ذرية واستعادة سجل المشاهدات. */
export async function restorePassport(passportDoc, sync, { spaceKey = null, onProgress = () => {}, batch = BATCH } = {}) {
  if (spaceKey) await saveSafetyPassportSnapshot(spaceKey, sync);
  const res = await restoreBackup(passportDoc, sync, { onProgress, batch });
  let viewsRestored = 0;
  for (const v of passportDoc.data?.views ?? []) {
    const existing = sync.row('work_views', `${sync.user.userId}/${v.seriesRef}`);
    if (existing && !Number(existing.removed)) continue;
    sync.enqueue('view.add', { seriesRef: v.seriesRef, viewedAt: v.viewedAt ?? Date.now() }, { requireDurable: true });
    viewsRestored += 1;
  }
  if (!sync.localMode && viewsRestored > 0) await sync.push({ force: true });
  return { ...res, viewsRestored };
}

