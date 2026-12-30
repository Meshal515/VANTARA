/**
 * رقم طلب الانضمام: رقمان يظهران على الجهاز الجديد وعند المالك، فيعرف أن الطلب الذي يقبله هو الجهاز الذي أمامه.
 * محسوب من معرّف الطلب الذي يعرفه الطرفان أصلًا: لا شيء جديد يُرسل. مطابقة للعين لا سر: لا يفتح شيئًا وحده.
 */
export function requestNumber(requestId) {
  if (!requestId) return null;
  let h = 0x811c9dc5;
  for (const c of String(requestId)) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return String(10 + ((h ^ (h >>> 16)) >>> 0) % 90);
}
