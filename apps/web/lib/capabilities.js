/**
 * القرار الواحد: هل تُعرض هذه الميزة هنا؟
 *
 *   supports('rafiq')          قدرة المنصة (من RELEASE.features)
 *   supports('pwaCinema')      مفتاح ميزة (من RELEASE.flags)، بحسب المنصة والحساب
 *
 * الواجهة تسأل هذا وحده، لا `isPwa` ولا `isAndroid`. ميزة غير مدعومة تُخفى
 * نظيفة (لا زرّ ميت، ولا «غير مدعوم» في كل مكان). منصة جديدة أو ميزة جديدة
 * = سطر في `lib/release.js`، لا تعديل في الشاشات.
 */

import { RELEASE } from './release.js';
import { isNative, isDesktop } from '../pwa/platform.js';

/** 'apk' داخل التطبيق الأصلي، و'pwa' في المتصفح. */
export function currentPlatform(g = globalThis) {
  return isDesktop(g) ? 'desktop' : isNative(g) ? 'apk' : 'pwa';
}

/** الحساب الحالي (اسم المستخدم) لمفاتيح الحسابات. يضبطه app.js بعد الدخول. */
function flagOn(flag, platform) {
  if (!flag || flag.enabled === false) return false;
  if (Array.isArray(flag.platforms) && !flag.platforms.includes(platform)) return false;
  return true;
}

/**
 * @param {string} name ميزة أو مفتاح
 * @param {{ platform?: 'apk'|'pwa', release?: typeof RELEASE }} [opts]
 */
export function supports(name, { platform = currentPlatform(), release = RELEASE } = {}) {
  const feature = release.features[name];
  const flag = release.flags[name];
  if (!feature && !flag) return false;
  if (feature && !feature.includes(platform)) return false;
  if (flag && !flagOn(flag, platform)) return false;
  return true;
}

/** كل ما تدعمه المنصة الآن (للتشخيص والإعدادات). */
export function supportedList(opts = {}) {
  const release = opts.release ?? RELEASE;
  return [...new Set([...Object.keys(release.features), ...Object.keys(release.flags)])].filter((n) => supports(n, opts)).sort();
}
