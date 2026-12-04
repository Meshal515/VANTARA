/**
 * طبقة الاتصال الوحيدة بخوادم VANTARA. كل نداء لخادم (`/v1/…`) يمر من هنا، فيحمل نسخة العميل وقناته ومنصته دائمًا
 * (بوابة النسخ في الخادم ترد 426 بلاها). لا تُنسى الترويسة لأن لا طريق آخر: اختبار في join-server.test.js يرفض أي
 * fetch مباشر إلى خادم VANTARA خارج هذا الملف.
 *
 * المصادقة لا تُضاف تلقائيًا: لكل خادم جلسته واعتماده، والمنادي يمرر ترويسة المصادقة الخاصة بهذا الخادم صراحة
 * (جلسة، أو رمز عضوية، أو سر طلب). إضافتها تلقائيًا كانت ستُرسل جلسة خادم إلى خادم آخر.
 */
import { clientVersionHeaders } from './config.js';

/**
 * @param {string} baseUrl أصل الخادم (بلا `/` في آخره أو معه)
 * @param {string} path يبدأ بـ`/`
 * @param {RequestInit} [init]
 * @param {typeof fetch} [fetchImpl] للاختبارات والشاشات التي تحقن fetch
 */
export function serverFetch(baseUrl, path, init = {}, fetchImpl = globalThis.fetch) {
  const base = String(baseUrl ?? '').replace(/\/+$/, '');
  return fetchImpl(`${base}${path}`, { ...init, headers: { ...clientVersionHeaders(), ...(init.headers ?? {}) } });
}
