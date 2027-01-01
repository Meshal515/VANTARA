/**
 * «فيه تحديث» بعلامة، بلا نافذة (المالك، 1 يناير 2027): علامة «!» على «الإعدادات»، ثم على «المساعدة»، ثم على سطر التحديث
 * نفسه، فيصل الشخص إليه بعينه. كان التطبيق لا يسأل وحده أبدًا، فلا يعرف بالجديد إلا من ضغط «ابحث عن تحديث».
 *
 * السؤال صامت: يقرأ بيان الإصدار مرة كل ساعات عند فتح التطبيق، ولا ينزّل ولا يفتح شيئًا. والعلامة تختفي وحدها حين تصير
 * النسخة المثبتة هي الجديدة.
 */
import { isNewer } from './updater.js';
import { appVersion } from './config.js';

const KEY = 'vantara.update.new';
const ASKED_KEY = 'vantara.update.askedAt';
/** ما رآه الشخص في الإشعارات: نقطة الجرس تنطفئ، والسطر يبقى حتى يحدّث. */
const SEEN_KEY = 'vantara.update.seen';
const ASK_EVERY_MS = 3 * 60 * 60 * 1000;
const listeners = new Set();
const store = () => globalThis.localStorage;
/** النسخة على هذا الجهاز: برنامج الكمبيوتر له رقمه، وغيره رقم الواجهة. */
const installed = () => globalThis.VantaraDesktop?.version ?? appVersion();

/** رقم التحديث الذي ينتظر، أو null. */
export function pendingUpdate(current = installed()) {
  try {
    const version = store().getItem(KEY);
    return version && current && isNewer(version, current) ? version : null;
  } catch { return null; }
}

/** ما عُرف الآن: رقم الجديد، أو null إن كانت النسخة آخر نسخة. */
export function noteUpdate(version) {
  const before = pendingUpdate();
  try { if (version) store().setItem(KEY, String(version)); else store().removeItem(KEY); } catch { /* بلا تخزين: تُعرف في الفتحة التالية */ }
  if (pendingUpdate() !== before) for (const fn of [...listeners]) fn();
}

/** تحديث لم يره الشخص في الإشعارات بعد (يُعدّ واحدًا على الجرس). */
export function unseenUpdate() {
  const version = pendingUpdate();
  try { return version && store().getItem(SEEN_KEY) !== version ? version : null; } catch { return null; }
}
export function sawUpdate() {
  const version = unseenUpdate();
  if (!version) return;
  try { store().setItem(SEEN_KEY, version); } catch { return; }
  for (const fn of [...listeners]) fn();
}

export function onUpdateMark(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/**
 * يسأل بصمت. `find` يعيد رقم الجديد، أو null إن لا جديد، أو undefined إن لم يُعرف (بلا اتصال): المجهول لا يمسح علامة قائمة.
 */
export async function askQuietly(find, { now = Date.now() } = {}) {
  try {
    if (now - Number(store().getItem(ASKED_KEY) ?? 0) < ASK_EVERY_MS) return;
    const version = await find();
    if (version === undefined) return;
    store().setItem(ASKED_KEY, String(now));
    noteUpdate(version);
  } catch { /* سؤال صامت: يُعاد في الفتحة التالية */ }
}

/** العلامة نفسها في كل مكان. */
export function updateMark() {
  const mark = document.createElement('b');
  mark.className = 'up-mark';
  mark.textContent = '!';
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', 'فيه تحديث');
  return mark;
}

/** «الإعدادات» في القائمة: تُرسم على الزر وحده حين يُعرف الجديد، فالشريط ظاهر دائمًا على الكمبيوتر. */
export function paintUpdateMark(button) {
  button.querySelector('.up-mark')?.remove();
  if (pendingUpdate()) button.append(updateMark());
}

/** كل «الإعدادات» في القشرة: أسفل القائمة، خارج قائمتها المتحركة (بقيت العلامة بعد التحديث لأن البحث كان فيها وحدها). */
export const paintUpdateMarks = (root) => root.querySelectorAll('.drawer-item[data-key="settings"]').forEach((b) => paintUpdateMark(b));
