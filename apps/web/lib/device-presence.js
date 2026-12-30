/**
 * «شارك نشاطي من هذا الجهاز»: هل يرسل هذا الجهاز حضورك (متصل، وما تقرأه أو تشاهده الآن)؟
 *
 * للحساب كله صف حضور واحد على الخادم، فآخر جهاز أرسل هو ما يراه الأصدقاء. الجهاز المُطفأ لا يرسل شيئًا أبدًا، لا «متصل»
 * بلا عمل: نبضة كهذه كانت ستمسح ما يرسله جهازك الآخر المفعّل. الاختيار يُحفظ هنا وحده ولا يعبر المزامنة.
 */
const KEY = 'vantara.presence.device.v1';
export function devicePresenceOn(storage = globalThis.localStorage) {
  try { return storage?.getItem(KEY) !== 'off'; } catch { return true; }
}
/** يعيد false إن رفض الجهاز الحفظ. */
export function setDevicePresence(on, storage = globalThis.localStorage) {
  try { if (on) storage.removeItem(KEY); else storage.setItem(KEY, 'off'); return true; } catch { return false; }
}
