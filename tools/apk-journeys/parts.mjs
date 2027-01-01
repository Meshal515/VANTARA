/**
 * تقسيم الرحلات على المحاكيات: كل جزء جهاز نظيف وحده. رحلة «مشاهدة ماتت» تنشئ الحساب الذي تعمل به كل رحلة بعدها، فإن وقعت في
 * جزء وما بعدها في جزء آخر وقف الآخر كله على الترحيب (1 يناير 2027: رحلة جديدة حرّكت الحد بواحدة، فسقطت 16 رحلة سليمة).
 */
export const ACCOUNT = 'مشاهدة ماتت الواجهة خلفها';
export const journeyNames = (source) => [...source.matchAll(/^await journey\('([^']*)/gm)].map((m) => m[1]);
/** أي جزء (من 1) تقع فيه الرحلة n من total. */
export const partOf = (n, total, parts) => Math.floor((n * parts) / total) + 1;
/** هل يحتاج هذا الجزء حسابًا قبل أولى رحلاته؟ فيه رحلة بعد رحلة الحساب، ورحلة الحساب نفسها ليست فيه. */
export function needsAccount(names, { part = 1, parts = 1, only = null } = {}) {
  const at = names.findIndex((n) => n.startsWith(ACCOUNT));
  if (at < 0) throw new Error(`رحلة الحساب غابت أو تغيّر اسمها: ${ACCOUNT}`);
  const runs = (n) => partOf(n, names.length, parts) === part && (!only || only.test(names[n]));
  return !runs(at) && names.some((_, n) => n > at && runs(n));
}
