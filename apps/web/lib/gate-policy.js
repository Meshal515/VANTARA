/**
 * الحساب الذي دخله **هذا الجهاز** آخر مرة: تبدأ به شاشة «من يتابع؟». مفتاحه منفصل عن جلسة المزامنة لأن `signOut` يمحو
 * تلك. كان معه قفل يمنع دخول حساب مفتوح على جهاز آخر؛ أُزيل بقرار المالك (5 ديسمبر 2026): جهازان معًا أمر عادي.
 */

const GATE_ACCOUNT_KEY = 'vantara.gate.lastAccount';

export function rememberedGateAccount() {
  try {
    return localStorage.getItem(GATE_ACCOUNT_KEY) || null;
  } catch {
    // تخزين محجوب: لا استثناء، والقفل يعمل كما صُمّم
    return null;
  }
}

export function rememberGateAccount(userId) {
  try {
    localStorage.setItem(GATE_ACCOUNT_KEY, String(userId));
  } catch {
    // الحصة ممتلئة أو نافذة خاصة: الاستثناء تحسين لا شرط
  }
}
