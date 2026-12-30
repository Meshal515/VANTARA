/**
 * مفتاح الترجمة: أين هو ومن يستعمله. لا يحمل المفتاح نفسه ولا يحفظه في أي مكان (العقد 4، قرار المالك 30 ديسمبر 2026).
 *
 *   «هذا الجهاز فقط» : الإضافة الأصلية تحفظه مشفّرًا وتنادي OpenAI بنفسها. يدخل من الشاشة مرة ولا يرجع إلى JavaScript، ولا
 *                      يمر على أي خادم.
 *   «خادمي»          : المالك وحده، عبر `/v1/admin/translation-key`. الخادم يفحصه ويحفظه مشفّرًا، ولا يرجع منه إلا آخر 4
 *                      خانات وصرفه ومن يستخدمه.
 */
import { readKv } from './chapter-store.js';
import { deviceSpendKey } from './luna-device.js';
import { deviceKeyAvailable, deviceKeyStatus, removeDeviceKey as removeNative, saveDeviceKey as saveNative } from './translation-native.js';

export const deviceKeySupported = () => deviceKeyAvailable();

/** أسباب الرفض كما يفهمها صاحب المفتاح. ما ليس هنا عطل عابر. */
export const KEY_ERRORS = {
  key_format: 'هذا ليس مفتاح OpenAI كاملًا. يبدأ بـ sk-، فانسخه كله والصقه من جديد.',
  key_rejected: 'OpenAI رفض هذا المفتاح. تأكد أنه غير محذوف في حسابك، ثم الصقه من جديد.',
  key_no_credit: 'المفتاح صحيح، لكن رصيد حسابك في OpenAI منتهٍ. اشحنه ثم أعد المحاولة.',
  key_unreadable: 'لم يعد الخادم يستطيع قراءة المفتاح المحفوظ. الصقه من جديد.',
  key_store_failed: 'تعذّر حفظ المفتاح في هذا الجوال. أعد المحاولة.',
  key_check_failed: 'تعذّر التأكد من المفتاح الآن، فلم نحفظه. تأكد من الاتصال وأعد المحاولة.',
};
const codeOf = (error) => Object.keys(KEY_ERRORS).find((k) => String(error?.message ?? error ?? '').includes(k)) ?? 'key_check_failed';

/** فحص شكل قبل أي إرسال: لصقة ناقصة أو رابط أو جملة لا تخرج من الجهاز. */
export const looksLikeKey = (value) => /^sk-[A-Za-z0-9_-]{20,400}$/.test(value);

let device = null;
/** حال مفتاح الجهاز `{ set, last4, savedAt }`، أو null حيث لا تملكه المنصة. */
export async function deviceKey({ fresh = false } = {}) {
  if (!deviceKeySupported()) return null;
  if (device && !fresh) return device;
  try { return (device = await deviceKeyStatus()); } catch { return device ?? { set: false }; }
}
/** هل تترجم من هذا الجهاز بمفتاحه؟ متزامنة: آخر ما عُرف. */
export const deviceKeySet = () => Boolean(device?.set);

export async function saveDeviceKey(key) {
  try { return { ok: true, state: (device = await saveNative(key)) }; } catch (error) { return { ok: false, error: codeOf(error) }; }
}
export async function removeDeviceKey() {
  try { return { ok: true, state: (device = (await removeNative()) ?? { set: false }) }; } catch { return { ok: false }; }
}

/** صرف هذا الشهر بمفتاح الجهاز كما حسبه الجهاز من ردود OpenAI: `{ usd, pages }`. */
export async function deviceSpend(now = Date.now()) {
  const v = (await readKv(deviceSpendKey))?.value;
  return v?.month === new Date(now).toISOString().slice(0, 7) ? v : { usd: 0, pages: 0 };
}

/** مفتاح الخادم لمالكه. الرد كما هو من `sync.adminCall`: ‏`{ ok, status, data }`. */
const PATH = 'translation-key';
export const serverKey = (sync) => sync.adminCall(PATH);
export const saveServerKey = (sync, key) => sync.adminCall(PATH, { key }, 'POST');
export const changeServerKey = (sync, change) => sync.adminCall(PATH, change, 'PATCH');
export const removeServerKey = (sync) => sync.adminCall(PATH, {}, 'DELETE');
