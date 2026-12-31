/**
 * طلبات MangaDex بطريق التطبيق وهويته الصريحة. واجهتها ترفض من يعرّف نفسه متصفحًا (302 إلى صفحة تحقق)، وWebView أندرويد كذلك، فكانت
 * أسماء الأعمال العربية ومطابقتها تعود فارغة بصمت على الجوال (31 ديسمبر 2026). ويندوز وأندرويد يطلبان باسم VANTARA نفسه.
 * يُرجع شكل fetch الذي يكفي قارئيه: `{ ok, status, json() }`.
 */
export async function dexFetch(url, { signal, headers } = {}) {
  const desk = globalThis.VantaraDesktop, phone = globalThis.Capacitor?.isNativePlatform?.() && globalThis.Capacitor.Plugins?.AddonEngine?.request;
  if (!desk?.requestResource && !phone) return globalThis.fetch(url, { signal, headers });
  signal?.throwIfAborted?.();
  try {
    if (desk?.requestResource) {
      const out = await desk.requestResource({ url: String(url), json: true, limit: 4 * 1024 * 1024, timeout: 15000 });
      signal?.throwIfAborted?.();
      return { ok: out.status >= 200 && out.status < 300, status: out.status, json: async () => JSON.parse(out.text) };
    }
    const data = await (await import('../addons/native-transport.js')).createNativeTransport().json(String(url), { signal });
    return { ok: true, status: 200, json: async () => data };
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return { ok: false, status: error?.status ?? 0, json: async () => null };
  }
}
