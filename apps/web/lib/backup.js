/**
 * VANTARA Passport: كل ما يخصك في ملف واحد على جهازك، يُستعاد على أي جهاز وأي حساب (محلي أو على أي خادم).
 *
 * العقد (الإصدار 3):
 * - البيانات: المكتبة، والقوائم (المفضلة، لاحقًا، أفضل 5) بترتيبها، والمكتمل، والتقييمات، وتقدم الفصول وعلاماتها،
 *   ومواضع المشاهدة، وسجل المشاهدات، وإعدادات الحساب العامة، ووصف كل عمل تذكره النسخة (اسمه وغلافه ومصدره)،
 *   و«إضافاتي» مع حالة جمعها. التواريخ الأصلية تُحفظ وتُستعاد كما هي.
 * - لا أسرار: لا رمز دخول ولا جلسة ولا كوكيز ولا معرّف حساب ولا كلمة مرور، ولا إعدادات تخص هذا الجهاز.
 * - السلامة: SHA-256 على النسخة كلها (البيانات والإضافات والوصف) بصيغة JSON قانونية، إلزامية من الإصدار 2. البصمة تكشف
 *   التلف لا التزوير؛ الأصالة للنسخة المشفرة وحدها (AES-256-GCM، والغلاف مربوط بالتشفير).
 * - الاستعادة تضيف ما ينقص ولا تغلب الأحدث، ولا تُحيي ما حذفته، ولا تبدأ قبل لقطة حماية محفوظة فعلًا، ولا تعلن النجاح
 *   إلا لعمليات أقرّها الخادم (أو حُفظت في الحساب المحلي). المرفوض يُعدّ ويُذكر.
 * - المعرّفات تُحفظ كما هي بلا قص: معرّف أطول من الحد يُرفض ويُذكر، لا يُقطع فيلتقي بغيره.
 */

export const FORMAT = 'vantara.backup';
export const VERSION = 1;
export const PASSPORT_FORMAT = 'vantara.passport';
export const PASSPORT_VERSION = 3;
/** حد واحد بالبايت (UTF-8) للتصدير والاستيراد ولحفظ الملف على كل منصة. */
export const MAX_BYTES = 32 * 1024 * 1024;
const BATCH = 150;
const PBKDF2_ITERATIONS = 600_000;
const COLLECTION_OPS = Object.freeze({ favorite: 'favorite.set', read_later: 'readLater.set', top: 'top.set' });
// إعدادات لا تنتقل بين الأجهزة: أسرار أو ما يخص هذا الجهاز وحده
const PRIVATE_WORD = /token|secret|password|passphrase|cookie|session|credential|api_?key|device/i;
/** `pin` و`auth` كلمة كاملة في الاسم (pinDigits، userAuth) لا حروفًا داخل غيرها: «mappings» و«author» إعدادان عاديان. */
const PRIVATE_SETTING = { test: (key) => PRIVATE_WORD.test(key) || String(key).replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).some((w) => ['pin', 'pins', 'pincode', 'auth', 'oauth'].includes(w)) };
/** سقف الخادم لحقول العملية الواحدة 64، وما فوقه يسقط هناك بصمت. */
const SETTINGS_PER_OP = 40;
const MAX_REF = 200;

const utf8 = (value) => new TextEncoder().encode(value);
export const byteLength = (value) => utf8(String(value)).length;
const num = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const text = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const list = (v) => (Array.isArray(v) ? v : []);

/** JSON بمفاتيح مرتبة: نفس البيانات تعطي نفس البايتات على كل منصة، فتصلح للبصمة. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', typeof input === 'string' ? utf8(input) : input);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * مفتاح الفصل القانوني: قبل #323 U-28 كان رقم الفصل يمر بـFloat فيُكتب `n:2.0999999046325684` بدل `n:2.1`. القيمتان
 * عدد Float واحد بالضبط (Math.fround)، فهما الفصل نفسه. فصلان مختلفان (2.1 و2.2) لا يلتقيان أبدًا.
 */
export function canonicalChapterKey(key) {
  const match = /^(.*#n:)(-?\d+\.\d+)$/.exec(String(key ?? ''));
  if (!match) return key;
  const n = Number(match[2]);
  if (!Number.isFinite(n) || Math.fround(n) !== n) return key;
  for (let digits = 1; digits <= 9; digits += 1) {
    const short = Number(n.toPrecision(digits));
    if (Math.fround(short) === n) return `${match[1]}${short}`;
  }
  return key;
}

function settingsOf(sync, userId) {
  try {
    const data = JSON.parse(sync.row('settings', userId)?.data ?? '{}') ?? {};
    return Object.fromEntries(Object.entries(data).filter(([k]) => !PRIVATE_SETTING.test(k)));
  } catch { return {}; }
}

/** يدمج صفوف الفصل الواحد (مفاتيح Float قديمة وجديدة): التقدم الأكبر، والعلامة الأحدث، وأحدث وقت. */
function mergeChapters(progress, marks) {
  const p = new Map();
  for (const x of progress) {
    const key = canonicalChapterKey(x.chapterKey);
    const prev = p.get(key);
    p.set(key, prev
      ? { ...prev, page: Math.max(prev.page, x.page), ratio: Math.max(prev.ratio, x.ratio), updatedAt: Math.max(prev.updatedAt ?? 0, x.updatedAt ?? 0) || null }
      : { ...x, chapterKey: key });
  }
  const m = new Map();
  for (const x of marks) {
    const key = canonicalChapterKey(x.chapterKey);
    const prev = m.get(key);
    if (!prev || (x.updatedAt ?? 0) > (prev.updatedAt ?? 0)) m.set(key, { ...x, chapterKey: key });
  }
  return { progress: [...p.values()], marks: [...m.values()] };
}

// ───────────────────────── الجمع ─────────────────────────

/**
 * يجمع Passport الحساب الحالي من مرآة المزامنة. `extensions` ما جمعته صفحة الإضافات، و`extensionsStatus` حال جمعها
 * (`{ included, reason }`): نسخة بلا إضافات تقول ذلك صراحة ولا تبدو كاملة.
 */
export async function collectPassport({ sync, extensions = null, extensionsStatus = null, platform = 'unknown', appVersion = null, now = Date.now } = {}) {
  const userId = sync?.user?.userId;
  if (!userId) throw new Error('سجّل الدخول أولًا: النسخة تُؤخذ من حسابك');
  const mine = (table, keep = () => true) => sync.rows(table, (r) => r.user_id === userId && keep(r)).filter((r) => r.user_id === userId && keep(r));
  const worksRows = new Map(sync.rows('works').map((w) => [w.series_ref, w]));
  const library = mine('library', (r) => !Number(r.removed)).map((r) => ({
    seriesRef: r.series_ref, title: r.series_title ?? worksRows.get(r.series_ref)?.title ?? null,
    coverUrl: r.cover_url ?? worksRows.get(r.series_ref)?.cover_url ?? null, sourceId: r.source_id ?? worksRows.get(r.series_ref)?.source_id ?? null,
    addedAt: num(r.added_at),
  }));
  const chapters = mergeChapters(
    mine('progress').map((r) => ({ chapterKey: r.chapter_key, seriesRef: r.series_ref, page: num(r.page) ?? 0, ratio: num(r.ratio) ?? 0, updatedAt: num(r.updated_at) })),
    mine('chapter_marks').map((r) => ({ chapterKey: r.chapter_key, seriesRef: r.series_ref, read: Boolean(Number(r.read)), updatedAt: num(r.updated_at) })),
  );
  const data = {
    library,
    collections: mine('collections', (r) => Number(r.member) !== 0 && COLLECTION_OPS[r.kind]).map((r) => ({ kind: r.kind, seriesRef: r.series_ref, position: num(r.position), updatedAt: num(r.updated_at) })),
    completions: mine('completions', (r) => Number(r.member) !== 0).map((r) => ({ seriesRef: r.series_ref, updatedAt: num(r.updated_at) })),
    ratings: mine('ratings', (r) => num(r.score) != null).map((r) => ({ seriesRef: r.series_ref, score: num(r.score), updatedAt: num(r.updated_at) })),
    progress: chapters.progress,
    marks: chapters.marks,
    positions: mine('playback_positions').map((r) => ({ mediaKey: r.media_key, seriesRef: r.series_ref, positionMs: num(r.position_ms), durationMs: num(r.duration_ms), at: num(r.watched_at) })),
    views: mine('work_views', (r) => !Number(r.removed)).map((r) => ({ seriesRef: r.series_ref, viewedAt: num(r.viewed_at ?? r.updated_at), chapterLabel: r.chapter_label ?? null, chapterNumber: num(r.chapter_number) })),
    settings: settingsOf(sync, userId),
  };
  // وصف كل عمل تذكره النسخة ولو لم يكن في المكتبة: بلاه يُستعاد تقدم عمل بلا اسم ولا غلاف
  const inLibrary = new Set(library.map((x) => x.seriesRef));
  const referenced = new Set([...data.collections, ...data.completions, ...data.ratings, ...data.progress, ...data.marks, ...data.positions, ...data.views].map((x) => x.seriesRef));
  data.works = [...referenced].filter((ref) => ref && !inLibrary.has(ref)).map((ref) => {
    const w = worksRows.get(ref);
    return { seriesRef: ref, title: w?.title ?? null, coverUrl: w?.cover_url ?? null, sourceId: w?.source_id ?? null };
  }).filter((w) => w.title || w.coverUrl);

  const body = {
    format: PASSPORT_FORMAT,
    version: PASSPORT_VERSION,
    exportedAt: now(),
    platform,
    app: appVersion ? { version: String(appVersion) } : null,
    data,
    extensions: extensions ?? null,
    extensionsStatus: extensionsStatus ?? (extensions ? { included: true } : { included: false, reason: 'not_collected' }),
  };
  return { ...body, encrypted: false, integrity: { alg: 'SHA-256', value: await sha256Hex(canonicalJson(body)) } };
}

export const serialize = (doc) => JSON.stringify(doc);
export const fileName = (now = Date.now()) => `vantara-passport-${new Date(now).toISOString().slice(0, 10)}.vantara.json`;

// ───────────────────────── التشفير ─────────────────────────

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function base64ToBytes(b64) {
  const binary = atob(String(b64 ?? ''));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}
async function deriveKey(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', utf8(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const envelopeAad = (env) => utf8(canonicalJson({ format: env.format, version: env.version, kdf: env.kdf, cipher: { name: env.cipher.name, iv: env.cipher.iv } }));

/** AES-256-GCM بمفتاح PBKDF2-SHA256 (600 ألف دورة). الغلاف (الصيغة والإصدار ومعاملات المفتاح) مربوط بالتشفير. */
export async function encryptPassport(passportDoc, passphrase) {
  const secret = String(passphrase ?? '');
  if (secret.length < 8) throw new Error('اختر كلمة مرور من 8 أحرف على الأقل لتشفير النسخة');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(secret, salt, PBKDF2_ITERATIONS);
  const envelope = {
    format: PASSPORT_FORMAT, version: PASSPORT_VERSION, exportedAt: passportDoc.exportedAt, platform: passportDoc.platform, encrypted: true,
    kdf: { name: 'PBKDF2-SHA256', iterations: PBKDF2_ITERATIONS, salt: bytesToBase64(salt) },
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv), payload: '' },
  };
  const { encrypted: _e, ...inner } = passportDoc;
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: envelopeAad(envelope) }, key, utf8(canonicalJson(inner)));
  envelope.cipher.payload = bytesToBase64(new Uint8Array(cipherBuf));
  return envelope;
}

async function decryptEnvelope(doc, passphrase) {
  if (!passphrase) throw Object.assign(new Error('هذا الملف مشفّر؛ أدخل كلمة مرور فك التشفير'), { code: 'PASSPORT_ENCRYPTED' });
  const iterations = Math.floor(Number(doc?.kdf?.iterations));
  if (!(iterations >= 10_000 && iterations <= 2_000_000) || typeof doc?.kdf?.salt !== 'string' || typeof doc?.cipher?.iv !== 'string' || typeof doc?.cipher?.payload !== 'string') {
    throw Object.assign(new Error('غلاف النسخة المشفرة تالف'), { code: 'PASSPORT_CORRUPT' });
  }
  try {
    const key = await deriveKey(passphrase, base64ToBytes(doc.kdf.salt), iterations);
    const params = { name: 'AES-GCM', iv: base64ToBytes(doc.cipher.iv), ...(doc.version >= 3 ? { additionalData: envelopeAad(doc) } : {}) };
    const plain = await crypto.subtle.decrypt(params, key, base64ToBytes(doc.cipher.payload));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw Object.assign(new Error('كلمة مرور فك التشفير غير صحيحة أو الملف تالف'), { code: 'PASSPORT_BAD_PASSWORD' });
  }
}

// ───────────────────────── القراءة والتحقق ─────────────────────────

const corrupt = (message) => Object.assign(new Error(`الملف تالف: ${message}`), { code: 'PASSPORT_CORRUPT' });

/**
 * يتحقق من بيانات النسخة صفًّا صفًّا. البنية الخاطئة (قائمة ليست قائمة) ترفض الملف كله؛ الصف التالف يُسقط ويُعدّ في
 * `dropped` ليعرضه التطبيق، فلا إسقاط صامت. المعرّف الأطول من الحد يُرفض لا يُقص.
 */
export function validateData(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw corrupt('لا بيانات فيه');
  for (const field of ['library', 'collections', 'completions', 'ratings', 'progress', 'marks', 'positions', 'views', 'works']) {
    if (d[field] !== undefined && d[field] !== null && !Array.isArray(d[field])) throw corrupt(`«${field}» ليس قائمة`);
  }
  if (d.settings !== undefined && d.settings !== null && (typeof d.settings !== 'object' || Array.isArray(d.settings))) throw corrupt('«settings» ليس كائنًا');
  const dropped = {};
  const keep = (table, rows, ok, shape) => {
    const out = [];
    for (const row of list(rows)) {
      if (row && typeof row === 'object' && ok(row)) out.push(shape(row));
      else dropped[table] = (dropped[table] ?? 0) + 1;
    }
    return out;
  };
  const ref = (v) => typeof v === 'string' && v.length > 0 && v.length <= MAX_REF;
  const time = (v) => { const n = num(v); return n !== null && n > 0 ? n : null; };
  const chapters = mergeChapters(
    keep('progress', d.progress, (x) => ref(x.chapterKey) && ref(x.seriesRef) && num(x.page ?? 0) !== null && num(x.ratio ?? 0) !== null,
      (x) => ({ chapterKey: x.chapterKey, seriesRef: x.seriesRef, page: Math.max(0, num(x.page) ?? 0), ratio: Math.min(1, Math.max(0, num(x.ratio) ?? 0)), updatedAt: time(x.updatedAt) })),
    keep('marks', d.marks, (x) => ref(x.chapterKey) && ref(x.seriesRef) && typeof x.read === 'boolean',
      (x) => ({ chapterKey: x.chapterKey, seriesRef: x.seriesRef, read: x.read, updatedAt: time(x.updatedAt) })),
  );
  const data = {
    library: keep('library', d.library, (x) => ref(x.seriesRef),
      (x) => ({ seriesRef: x.seriesRef, title: text(x.title, 300), coverUrl: text(x.coverUrl, 600), sourceId: text(x.sourceId, 120), addedAt: time(x.addedAt) })),
    collections: keep('collections', d.collections, (x) => ref(x.seriesRef) && COLLECTION_OPS[x.kind],
      (x) => ({ kind: x.kind, seriesRef: x.seriesRef, position: num(x.position), updatedAt: time(x.updatedAt) })),
    completions: keep('completions', d.completions, (x) => ref(x.seriesRef), (x) => ({ seriesRef: x.seriesRef, updatedAt: time(x.updatedAt) })),
    ratings: keep('ratings', d.ratings, (x) => ref(x.seriesRef) && num(x.score) !== null && x.score >= 0 && x.score <= 10,
      (x) => ({ seriesRef: x.seriesRef, score: num(x.score), updatedAt: time(x.updatedAt) })),
    progress: chapters.progress,
    marks: chapters.marks,
    positions: keep('positions', d.positions, (x) => ref(x.mediaKey) && ref(x.seriesRef) && num(x.positionMs) !== null && x.positionMs >= 0 && num(x.durationMs) > 0 && time(x.at),
      (x) => ({ mediaKey: x.mediaKey, seriesRef: x.seriesRef, positionMs: num(x.positionMs), durationMs: num(x.durationMs), at: time(x.at) })),
    views: keep('views', d.views, (x) => ref(x.seriesRef), (x) => ({ seriesRef: x.seriesRef, viewedAt: time(x.viewedAt), chapterLabel: text(x.chapterLabel, 120), chapterNumber: num(x.chapterNumber) })),
    works: keep('works', d.works, (x) => ref(x.seriesRef) && (text(x.title, 300) || text(x.coverUrl, 600)),
      (x) => ({ seriesRef: x.seriesRef, title: text(x.title, 300), coverUrl: text(x.coverUrl, 600), sourceId: text(x.sourceId, 120) })),
    settings: Object.fromEntries(Object.entries(d.settings ?? {}).filter(([k]) => {
      const okKey = typeof k === 'string' && k.length <= 80 && !PRIVATE_SETTING.test(k);
      if (!okKey) dropped.settings = (dropped.settings ?? 0) + 1;
      return okKey;
    })),
  };
  return { data, dropped };
}

function parseJson(raw) {
  const value = String(raw ?? '');
  if (byteLength(value) > MAX_BYTES) throw Object.assign(new Error(`الملف أكبر من ${MAX_BYTES / 1024 / 1024}MB`), { code: 'PASSPORT_TOO_LARGE' });
  try { return JSON.parse(value); } catch { throw Object.assign(new Error('الملف ليس JSON صالحًا'), { code: 'PASSPORT_NOT_JSON' }); }
}

/** v1 (`vantara.backup`): يُقرأ للتوافق. لا بصمة فيه أصلًا، فسلامته «غير محققة» ويُذكر ذلك. */
export function parseBackup(raw) {
  const doc = typeof raw === 'string' ? parseJson(raw) : raw;
  if (doc?.format !== FORMAT) throw new Error('هذا ليس ملف «نسختي» من فانتارا');
  if (!Number.isInteger(doc.version) || doc.version > VERSION) throw new Error('الملف من إصدار أحدث من فانتارا؛ حدّث التطبيق ثم أعد المحاولة');
  const { data, dropped } = validateData(doc.data ?? {});
  return {
    format: PASSPORT_FORMAT, version: 1, exportedAt: num(doc.exportedAt), platform: text(doc.platform, 20), encrypted: false,
    data, extensions: doc.extensions && typeof doc.extensions === 'object' ? doc.extensions : null, extensionsStatus: null,
    report: { integrity: 'unverified_legacy', dropped },
  };
}

/**
 * يقرأ أي نسخة VANTARA (v1 القديمة، وv2، وv3، عادية أو مشفرة) ويتحقق منها. البصمة إلزامية من v2: ملف بلا بصمة أو
 * ببصمة لا تطابق يُرفض. يرجع النسخة المطبّعة ومعها `report` (السلامة، وما أُسقط ولماذا).
 */
export async function parsePassport(raw, passphrase = '') {
  const doc = parseJson(raw);
  if (doc?.format === FORMAT) return parseBackup(doc);
  if (doc?.format !== PASSPORT_FORMAT) throw new Error('هذا ليس ملف نسخة VANTARA صالحًا');
  if (!Number.isInteger(doc.version) || doc.version < 2) throw corrupt('إصدار غير معروف');
  if (doc.version > PASSPORT_VERSION) throw new Error('الملف من إصدار أحدث من فانتارا؛ حدّث التطبيق ثم أعد المحاولة');
  const encrypted = doc.encrypted === true;
  const inner = encrypted ? { ...(await decryptEnvelope(doc, passphrase)) } : doc;

  if (doc.version === 2) {
    // v2: البصمة على data وحدها بـJSON.stringify كما كُتبت. إلزامية: كل v2 أصدره التطبيق كان يحملها
    if (typeof inner.sha256 !== 'string') throw corrupt('بلا بصمة سلامة');
    if (await sha256Hex(JSON.stringify(inner.data)) !== inner.sha256) throw Object.assign(new Error('فشل التحقق من سلامة الملف (SHA-256 غير مطابق)'), { code: 'PASSPORT_CORRUPT' });
  } else {
    const value = inner.integrity?.value;
    if (inner.integrity?.alg !== 'SHA-256' || typeof value !== 'string') throw corrupt('بلا بصمة سلامة');
    const { encrypted: _e, integrity: _i, ...body } = { ...inner, format: doc.format, version: doc.version };
    if (await sha256Hex(canonicalJson(body)) !== value) throw Object.assign(new Error('فشل التحقق من سلامة الملف (SHA-256 غير مطابق)'), { code: 'PASSPORT_CORRUPT' });
  }
  const { data, dropped } = validateData(inner.data);
  return {
    format: PASSPORT_FORMAT,
    version: doc.version,
    exportedAt: num(inner.exportedAt ?? doc.exportedAt),
    platform: text(inner.platform ?? doc.platform, 20),
    encrypted,
    data,
    extensions: inner.extensions && typeof inner.extensions === 'object' ? inner.extensions : null,
    extensionsStatus: inner.extensionsStatus && typeof inner.extensionsStatus === 'object' ? inner.extensionsStatus : null,
    report: { integrity: encrypted ? 'verified_authenticated' : 'verified', dropped },
  };
}

/** أعداد النسخة للعرض قبل الاستعادة. */
export function summary(doc) {
  const d = doc.data;
  return {
    library: d.library.length, lists: d.collections.length + d.completions.length, ratings: d.ratings.length,
    chapters: new Set([...d.progress.map((x) => x.chapterKey), ...d.marks.map((x) => x.chapterKey)]).size,
    positions: d.positions.length, views: d.views.length, works: d.works.length, settings: Object.keys(d.settings).length,
    extensions: Boolean(doc.extensions), extensionsMissing: doc.extensionsStatus?.included === false ? doc.extensionsStatus.reason ?? 'unknown' : null,
    dropped: Object.values(doc.report?.dropped ?? {}).reduce((a, b) => a + b, 0),
  };
}

// ───────────────────────── الاستعادة ─────────────────────────

/**
 * العمليات اللازمة لإضافة ما ينقص هذا الحساب من النسخة، بالترتيب: الأوصاف والمكتبة أولًا، ثم القوائم، ثم التقدم.
 * صف موجود بقيمة أحدث (أو مساوية) لا يُعاد. صف حذفته (removed أو member=0) لا يُحيا. التواريخ الأصلية تُرسل (`at`).
 */
export function planRestore(doc, sync) {
  const userId = sync?.user?.userId;
  if (!userId) throw new Error('سجّل الدخول أولًا: الاستعادة تكتب في حسابك');
  const d = doc.data;
  const have = (table, key) => sync.row(table, `${userId}/${key}`);
  const ops = [];
  const kept = { removedByYou: 0, newerHere: 0 };
  const settings = settingsOf(sync, userId);
  const missingSettings = Object.fromEntries(Object.entries(d.settings).filter(([k]) => !(k in settings)));
  const missing = Object.entries(missingSettings);
  for (let i = 0; i < missing.length; i += SETTINGS_PER_OP) ops.push(['settings.patch', { fields: Object.fromEntries(missing.slice(i, i + SETTINGS_PER_OP)) }]);
  const described = new Map([...d.works, ...d.library.map((x) => ({ seriesRef: x.seriesRef, title: x.title, coverUrl: x.coverUrl, sourceId: x.sourceId }))].map((w) => [w.seriesRef, w]));
  const describe = (ref) => { const w = described.get(ref); return w ? { seriesTitle: w.title, coverUrl: w.coverUrl, sourceId: w.sourceId } : {}; };
  for (const w of d.works) {
    const local = sync.row('works', w.seriesRef);
    if (local?.title && (local.cover_url || !w.coverUrl)) continue;
    ops.push(['work.describe', { seriesRef: w.seriesRef, title: w.title, coverUrl: w.coverUrl }]);
  }
  for (const x of [...d.library].sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0))) {
    const row = have('library', x.seriesRef);
    if (row && !Number(row.removed)) { kept.newerHere += 1; continue; }
    if (row && Number(row.removed)) { kept.removedByYou += 1; continue; }
    ops.push(['library.add', { seriesRef: x.seriesRef, seriesTitle: x.title, coverUrl: x.coverUrl, sourceId: x.sourceId, ...(x.addedAt ? { at: x.addedAt } : {}) }]);
  }
  // خانة في القائمة مأخوذة هنا (مثل «أفضل 5») لا يزاحمها المستعاد: يُضاف بلا رقم فيأتي بعدها
  const taken = new Set((sync.rows?.('collections', (r) => r.user_id === userId && Number(r.member) !== 0 && r.position != null) ?? []).map((r) => `${r.kind}/${r.position}`));
  const when = (at) => (at ? { at } : {});
  for (const x of [...d.collections].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
    const row = sync.row('collections', `${userId}/${x.kind}/${x.seriesRef}`);
    if (row && Number(row.member) !== 0) { kept.newerHere += 1; continue; }
    if (row) { kept.removedByYou += 1; continue; }
    ops.push([COLLECTION_OPS[x.kind], { seriesRef: x.seriesRef, member: true, ...(x.position != null && !taken.has(`${x.kind}/${x.position}`) ? { position: x.position } : {}), ...when(x.updatedAt), ...describe(x.seriesRef) }]);
  }
  for (const x of d.completions) {
    const row = have('completions', x.seriesRef);
    if (row && Number(row.member) !== 0) { kept.newerHere += 1; continue; }
    if (row) { kept.removedByYou += 1; continue; }
    ops.push(['completed.set', { seriesRef: x.seriesRef, member: true, ...when(x.updatedAt), ...describe(x.seriesRef) }]);
  }
  for (const x of d.ratings) {
    const row = have('ratings', x.seriesRef);
    if (row && (num(row.updated_at) ?? 0) >= (x.updatedAt ?? 0)) { kept.newerHere += 1; continue; }
    ops.push(['rating.set', { seriesRef: x.seriesRef, score: x.score, ...when(x.updatedAt) }]);
  }
  // علامات الفصول: عملية واحدة لكل عمل وحالة (chapter.markMany)
  const marks = new Map();
  for (const x of d.marks) {
    const row = have('chapter_marks', x.chapterKey);
    if (row && (num(row.updated_at) ?? 0) >= (x.updatedAt ?? 0)) { kept.newerHere += 1; continue; }
    const key = `${x.seriesRef}\n${x.read}`;
    if (!marks.has(key)) marks.set(key, { seriesRef: x.seriesRef, read: x.read, keys: [], at: 0 });
    const group = marks.get(key);
    group.keys.push(x.chapterKey);
    group.at = Math.max(group.at, x.updatedAt ?? 0);
  }
  for (const m of marks.values()) for (let i = 0; i < m.keys.length; i += 200) ops.push(['chapter.markMany', { seriesRef: m.seriesRef, read: m.read, keys: m.keys.slice(i, i + 200), ...when(m.at) }]);
  // التقدم بترتيبه الأصلي وبوقته الأصلي، فيبقى «تابع» و«آخر قراءة» على ما كانا
  for (const x of [...d.progress].sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0))) {
    const row = have('progress', x.chapterKey);
    if (row && (num(row.page) ?? 0) >= x.page && (num(row.ratio) ?? 0) >= x.ratio) { kept.newerHere += 1; continue; }
    ops.push(['progress.set', { chapterKey: x.chapterKey, seriesRef: x.seriesRef, page: x.page, ratio: x.ratio, ...(x.updatedAt ? { at: x.updatedAt } : {}) }]);
  }
  for (const x of d.positions) {
    const row = have('playback_positions', x.mediaKey);
    if (row && (num(row.watched_at) ?? 0) >= x.at) { kept.newerHere += 1; continue; }
    ops.push(['position.set', { mediaKey: x.mediaKey, seriesRef: x.seriesRef, positionMs: x.positionMs, durationMs: x.durationMs, at: x.at }]);
  }
  for (const x of d.views) {
    const row = sync.row('work_views', `${userId}/${x.seriesRef}`);
    if (row && !Number(row.removed)) { kept.newerHere += 1; continue; }
    if (row) { kept.removedByYou += 1; continue; }
    ops.push(['view.add', { seriesRef: x.seriesRef, ...(x.viewedAt ? { at: x.viewedAt } : {}), ...(x.chapterLabel ? { chapterLabel: x.chapterLabel } : {}), ...(x.chapterNumber != null ? { chapterNumber: x.chapterNumber } : {}), ...describe(x.seriesRef) }]);
  }
  return { ops, kept };
}

/**
 * لقطة حماية قبل أي استعادة أو تبديل خادم، في IndexedDB (localStorage يضيق عن نسخة كبيرة). تُحفظ آخر لقطتين لكل مساحة.
 * `idb` قابل للحقن في الاختبار.
 */
export function createSnapshotStore(idb = globalThis.indexedDB) {
  const open = () => new Promise((resolve, reject) => {
    if (!idb) return reject(new Error('IndexedDB غير متاح'));
    const req = idb.open('vantara-passport', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('snapshots', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
  const run = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('snapshots', mode);
        const req = fn(tx.objectStore('snapshots'));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB'));
      });
    } finally { db.close(); }
  };
  return {
    async save(spaceKey, doc) {
      const value = serialize(doc);
      const id = `${spaceKey}|${doc.exportedAt}`;
      const all = list(await run('readonly', (s) => s.getAll()));
      const older = all.filter((r) => r.space === spaceKey).sort((a, b) => b.at - a.at).slice(1);
      await run('readwrite', (s) => {
        for (const old of older) s.delete(old.id);
        return s.put({ id, space: spaceKey, at: doc.exportedAt, text: value });
      });
      const back = await run('readonly', (s) => s.get(id));
      return back?.text === value;
    },
    async latest(spaceKey) {
      const all = list(await run('readonly', (s) => s.getAll()));
      return all.filter((r) => r.space === spaceKey).sort((a, b) => b.at - a.at)[0]?.text ?? null;
    },
  };
}

let defaultSnapshots = null;
const snapshots = () => (defaultSnapshots ??= createSnapshotStore());

/** لقطة حماية للحساب الحالي. يرجع true فقط إن حُفظت وقُرئت من جديد مطابقة. */
export async function saveSafetyPassportSnapshot(spaceKey, sync, store = snapshots()) {
  if (!spaceKey || !sync?.user?.userId) return false;
  try { return await store.save(spaceKey, await collectPassport({ sync })); } catch { return false; }
}

export async function readSafetyPassportSnapshot(spaceKey, store = snapshots()) {
  if (!spaceKey) return null;
  try { return await store.latest(spaceKey); } catch { return null; }
}

/**
 * يستعيد Passport في الحساب الحالي:
 * 1. لقطة حماية إلزامية: إن لم تُحفظ فعلًا لا يتغير شيء.
 * 2. دفعات: كل دفعة تُحفظ في الطابور حفظًا دائمًا ثم تُرسل، والحكم لكل عملية بعينها (`sync.opState`).
 * 3. انقطاع: يتوقف بوضوح؛ الإعادة تكمل ما بقي ولا تكرر (الخطة تُحسب من جديد ضد ما وصل).
 * 4. النتيجة: ما أُقرّ فعلًا، وما رفضه الخادم بنوعه، وما تُرك لأنه أحدث عندك أو حذفته.
 */
export async function restorePassport(doc, sync, { spaceKey, snapshotStore = snapshots(), onProgress = () => {}, batch = BATCH } = {}) {
  if (!spaceKey) throw Object.assign(new Error('تعذّر تحديد الحساب لحفظ نسخة حماية؛ لم يتغير شيء'), { code: 'RESTORE_NO_SAFETY' });
  if (!(await saveSafetyPassportSnapshot(spaceKey, sync, snapshotStore))) {
    throw Object.assign(new Error('تعذّر حفظ نسخة حماية من حسابك الحالي؛ أوقفنا الاستعادة ولم يتغير شيء'), { code: 'RESTORE_NO_SAFETY' });
  }
  const { ops, kept } = planRestore(doc, sync);
  // خادم قديم بلا ميزة مواضع المشاهدة (`supports('position.set')` ميزة خادم لا نوع عملية): تُستثنى وتُعدّ
  const noPositions = !sync.localMode && sync.supports?.('position.set') === false;
  const runnable = noPositions ? ops.filter(([kind]) => kind !== 'position.set') : ops;
  const rejected = {};
  let committed = 0;
  onProgress({ done: 0, total: runnable.length });
  for (let i = 0; i < runnable.length; i += batch) {
    const ids = runnable.slice(i, i + batch).map(([kind, payload]) => [kind, sync.enqueue(kind, payload, { requireDurable: true })]);
    await sync.push({ force: true });
    let pending = 0;
    for (const [kind, id] of ids) {
      const state = sync.opState ? sync.opState(id) : 'committed';
      if (state === 'committed') committed += 1;
      else if (state === 'rejected') rejected[kind] = (rejected[kind] ?? 0) + 1;
      else pending += 1;
    }
    if (pending) {
      throw Object.assign(new Error(`توقفت الاستعادة: ${committed} من ${runnable.length} وصلت، والباقي محفوظ على جهازك ينتظر الاتصال. أعد المحاولة لاحقًا؛ ما وصل لا يتكرر.`), { code: 'RESTORE_OFFLINE', committed, total: runnable.length });
    }
    onProgress({ done: Math.min(runnable.length, i + batch), total: runnable.length });
  }
  const rejectedCount = Object.values(rejected).reduce((a, b) => a + b, 0);
  return { ok: rejectedCount === 0, total: runnable.length, committed, rejected, unsupported: ops.length - runnable.length, kept, extensionsAvailable: Boolean(doc.extensions) };
}
