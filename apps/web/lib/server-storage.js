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
