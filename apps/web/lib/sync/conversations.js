/**
 * ما تحتاجه المحادثات من الخادم خارج المزامنة: الملفات المشفرة والخزنة. لا يفتح شيئًا ولا يقفله؛ ذلك كله في
 * lib/conversations.js. بايتات الملف تخرج من هنا مقفلة، والرقم السري لا يصل إلى هذا الملف أصلًا.
 */
export function createSyncConversations(ctx) {
  // live: owner, pulledAt, scope, token, whole
  const { fetch, refreshSession, unsettledMessages } = ctx;

  async function bytes(path, init = {}, attempt = 0) {
    if (!ctx.token) throw Object.assign(new Error('unauthorized'), { status: 401 });
    const response = await fetch(path, { ...init, headers: { ...init.headers, authorization: `Bearer ${ctx.token}` } });
    if (response.status === 401 && attempt === 0) { await refreshSession(); return bytes(path, init, 1); }
    if (!response.ok) throw Object.assign(new Error(`http_${response.status}`), { status: response.status, payload: await response.json().catch(() => null) });
    return response;
  }
  const at = (kind) => `/v1/conversations/vault/${kind}`;
  // الخزنة بردّها كاملًا: «بقي لك 3 محاولات» و«مقفلة حتى كذا» في جسم الخطأ
  const told = async (path, method, body) => (await bytes(path, { method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) })).json();

  return {
    /** صاحب المرآة الآن، ومكان مفاتيحه على هذا الجهاز: لكل خادم ولكل حساب مكانه. */
    get owner() { return ctx.owner; },
    get scope() { return ctx.scope; },
    /** وصلت صفوف المحادثات كلها: قبلها غياب الهوية لا يعني أنها لم تُنشأ. */
    get whole() { return ctx.whole; },
    get pulledAt() { return ctx.pulledAt; },
    /** رسائل أُرسلت ولم تدخل (مفتاحها سبقه تغيّر الأعضاء). تُقرأ مرة. */
    takeUnsettled() { const ids = [...unsettledMessages]; unsettledMessages.clear(); return ids; },
    upload: async (conv, body) => (await bytes(`/v1/conversations/media?conv=${encodeURIComponent(conv)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body })).json(),
    download: async (id) => new Uint8Array(await (await bytes(`/v1/conversations/media/${encodeURIComponent(id)}`)).arrayBuffer()),
    vault: {
      status: () => told('/v1/conversations/vault', 'GET'),
      save: (kind, sealed) => told(at(kind), 'POST', sealed),
      open: (kind, proof) => told(`${at(kind)}/open`, 'POST', { proof }),
      remove: (kind) => told(at(kind), 'DELETE'),
    },
  };
}
