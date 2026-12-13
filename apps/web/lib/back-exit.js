/**
 * الرجوع من الجذر لا يُغلق التطبيق من أول ضغطة: ضغطة طائشة (أو رجوع زائد بعد الخروج من المشغّل)
 * كانت تطرد المستخدم. الأولى تنبّه، والثانية خلال المهلة تخرج.
 */
export function createExitGuard({ notify, now = () => Date.now(), windowMs = 2000 }) {
  let armedAt = -Infinity;
  return () => {
    const t = now();
    if (t - armedAt < windowMs) return true;
    armedAt = t;
    notify(windowMs);
    return false;
  };
}
