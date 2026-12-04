/**
 * تخزين الخوادم: بنية واحدة لكل خادم، بلا استثناء. جلسة كل خادم وسجل حماية جلسته ومنحة PIN وطابوره ومرآته
 * بمفاتيح مقصورة عليه (`…:<serverId>`، `srv:<serverId>:<account>`).
 *
 * التبنّي (مرحلة «توسيع»): الخادم الأصلي (`LEGACY_SERVER_ID`) كان يحفظ بمفاتيح عامة بلا معرّف. حين يُقرأ مفتاح خادمه
 * المقصور فارغًا، يُقرأ المفتاح العام مرة ويُنسخ إليه **دون حذفه**، فلا يضيع شيء ولو رجع المستخدم لإصدار قديم.
 * هذا الملف وحده يعرف تلك المفاتيح القديمة؛ يُحذف تبنّيها في مرحلة «الانكماش» بعد إثباته على الأجهزة.
 */
export const LEGACY_SERVER_ID = 'ngm-main';

/** معرّف الخادم الفعلي: الغائب (نسخ قديمة) هو الخادم الأصلي. */
export const serverIdOf = (serverId) => serverId || LEGACY_SERVER_ID;

const isLegacy = (serverId) => serverIdOf(serverId) === LEGACY_SERVER_ID;

/**
 * قيمة المفتاح المقصور، أو تبنّي المفتاح العام القديم إن كان المقصور فارغًا وهذا خادمه الأصلي.
 * `storage` أي كائن بشكل localStorage.
 */
export function readScoped(storage, scopedKey, legacyKey, serverId) {
  let value = null;
  try { value = storage.getItem(scopedKey); } catch { return null; }
  if (value !== null || !legacyKey || !isLegacy(serverId)) return value;
  let legacy = null;
  try { legacy = storage.getItem(legacyKey); } catch { return null; }
  if (legacy === null) return null;
  try { storage.setItem(scopedKey, legacy); } catch { /* التخزين ممتلئ: القيمة تُستعمل لهذا التشغيل */ }
  return legacy;
}

/** المفتاح العام القديم لخادم ما، أو null لغير الخادم الأصلي (لا تبنّي لغيره). */
export const legacyKeyFor = (serverId, legacyKey) => (isLegacy(serverId) ? legacyKey : null);

/**
 * الخروج يُكتب أيضًا في المفتاح العام القديم للخادم الأصلي (مرحلة التوسيع وحدها): مستخدم خرج ثم رجع لإصدار قديم
 * يقرأ ذلك المفتاح، فلا تعود جلسته. البيانات لا تُكتب هناك (الخادم يحملها)؛ الأمان وحده.
 */
export function mirrorLegacySignOut(storage, serverId, witness, legacyKey) {
  if (!isLegacy(serverId) || !witness?.signedOut) return;
  try { storage.setItem(legacyKey, JSON.stringify(witness)); } catch { /* التخزين ممتلئ: الجلسة المقصورة خرجت على أي حال */ }
}

// ───── مفاتيح الخادم الأصلي القديمة (العامة بلا معرّف). لا يعرفها ملف غير هذا ─────
const LEGACY = Object.freeze({
  session: 'vantara.session.v1', token: 'vantara.token', user: 'vantara.user', pinGrant: 'vantara.pin.grant.v2',
  mirror: 'vantara.mirror', cursor: 'vantara.cursor', queue: 'vantara.queue', quarantine: 'vantara.quarantine', owner: 'vantara.cache.owner.v1',
});
const readJsonFrom = (storage, key) => { try { return JSON.parse(storage.getItem(key) ?? 'null'); } catch { return null; } };

/** صاحب الذاكرة العامة القديمة على الخادم الأصلي (وسمها، وإلا مستخدمها المحفوظ). */
export function legacyCacheOwner(storage) {
  const tag = readJsonFrom(storage, LEGACY.owner);
  return typeof tag === 'string' ? tag : readJsonFrom(storage, LEGACY.user)?.userId ?? null;
}

/**
 * جلسة جهاز قديم جدًا حفظ الرمز والمستخدم فقط (قبل سجل الجلسة): تُبنى منها مرة لخادمها الأصلي، ومعها منحة PIN إن كانت
 * لنفس الحساب. لغير الخادم الأصلي أو بلا رمز: null.
 */
export function legacySessionRecord(storage, serverId) {
  if (!isLegacy(serverId)) return null;
  let token = null;
  try { token = storage.getItem(LEGACY.token); } catch { return null; }
  const user = readJsonFrom(storage, LEGACY.user);
  if (!token || !user?.userId) return null;
  const grant = readJsonFrom(storage, LEGACY.pinGrant);
  return { token, user, pinGrant: grant?.userId === user.userId && typeof grant.grant === 'string' ? grant.grant : null, savedAt: 1 };
}

/** صفوف هذا الحساب وحده من ذاكرة قديمة كانت تخلط سجل المشاهدات والإحصاء بغيره. */
function ownRowsOnly(mirror, ownerId) {
  const out = { ...mirror };
  for (const table of ['work_views', 'usage_daily']) {
    if (out[table]) out[table] = Object.fromEntries(Object.entries(out[table]).filter(([, row]) => row?.user_id === ownerId));
  }
  return out;
}

/**
 * يتبنّى بيانات حساب على الخادم الأصلي من مخازنه القديمة حين لا يوجد له سجل مقصور بعد: سجل مخزن الحساب بالمعرّف
 * الخام، وإلا ذاكرة localStorage العامة (لصاحبها فقط). الطابور القديم يُدمج مرة واحدة لكل حساب؛ الخادم يتجاهل
 * المكرر (applied_ops). لا يحذف شيئًا من المخازن القديمة.
 */
export async function adoptLegacyAccount({ storage, accountStore, serverId, ownerId }) {
  if (!isLegacy(serverId) || !ownerId) return { snapshot: null, queue: null };
  const [rawSnapshot, rawQueue] = await Promise.all([accountStore.read('snapshot', ownerId), accountStore.read('queue', ownerId)]);
  let snapshot = rawSnapshot?.mirror ? { mirror: rawSnapshot.mirror, cursor: rawSnapshot.cursor ?? 0, auditedAt: rawSnapshot.auditedAt ?? null } : null;
  const cacheOwner = legacyCacheOwner(storage) === ownerId;
  if (!snapshot && cacheOwner) {
    const mirror = readJsonFrom(storage, LEGACY.mirror);
    if (mirror && typeof mirror === 'object' && !Array.isArray(mirror)) {
      let cursor = 0;
      try { cursor = Number(storage.getItem(LEGACY.cursor)) || 0; } catch { /* صفر */ }
      snapshot = { mirror: ownRowsOnly(mirror, ownerId), cursor, auditedAt: null };
    }
  }
  const ops = [...(rawQueue?.ops ?? [])];
  const quarantine = [...(rawQueue?.quarantine ?? [])];
  const mark = `vantara.queue.adopted.v1:${ownerId}`;
  let adoptedLocal = false;
  try { adoptedLocal = storage.getItem(mark) !== null; } catch { adoptedLocal = true; }
  if (cacheOwner && !adoptedLocal) {
    for (const op of readJsonFrom(storage, LEGACY.queue) ?? []) ops.push(op);
    for (const entry of readJsonFrom(storage, LEGACY.quarantine) ?? []) quarantine.push(entry);
    try { storage.setItem(mark, '1'); } catch { /* يُعاد الدمج لاحقًا؛ المكرر يتجاهله الخادم */ }
  }
  const uniqueOps = [...new Map(ops.filter((op) => op?.opId).map((op) => [op.opId, op])).values()];
  const uniqueQuarantine = [...new Map(quarantine.filter((e) => e?.op?.opId).map((e) => [e.op.opId, e])).values()];
  return { snapshot, queue: uniqueOps.length || uniqueQuarantine.length ? { ops: uniqueOps, quarantine: uniqueQuarantine } : null };
}

/** الخروج من الخادم الأصلي يمحو بقايا جلسته القديمة (الرمز والمستخدم والمنحة) فلا تعود في إصدار قديم. */
export function clearLegacySession(storage, serverId) {
  if (!isLegacy(serverId)) return;
  for (const key of [LEGACY.token, LEGACY.user, LEGACY.pinGrant]) { try { storage.removeItem(key); } catch { /* لا شيء */ } }
}
