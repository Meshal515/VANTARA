
import { serverFetch } from '../server-api.js';
// Extracted from sync.js (createSync) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

export function createSyncAccountLifecycle(ctx) {
  const { baseUrl, deviceIdProvider, deviceProof, proveOwner, refreshSession } = ctx;
  // live: emit, token, user

  // ───────────────────────── دورة حياة الحساب ─────────────────────────

  /** طلب لا يرمي: `{ ok, status, data }` — رموز PIN والسقف تُقرأ من data. */
  async function accountCall(path, body, { withDevice = false, asked = false } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (ctx.token && !withDevice) headers.authorization = `Bearer ${ctx.token}`;
    const payload = withDevice ? { ...body, ...(await deviceProof(deviceIdProvider)) } : body;
    let response = await serverFetch(baseUrl, path, { method: 'POST', headers, body: JSON.stringify(payload ?? {}) });
    if (response.status === 401 && !withDevice && ctx.user?.userId) {
      // توكن انتهى (15 دقيقة): جدّد مرة ثم أعد
      const data = await response.clone().json().catch(() => null);
      if (data?.error === 'unauthorized') {
        await refreshSession().catch(() => {});
        if (ctx.token) headers.authorization = `Bearer ${ctx.token}`;
        response = await serverFetch(baseUrl, path, { method: 'POST', headers, body: JSON.stringify(payload ?? {}) });
      }
    }
    const data = await response.json().catch(() => null);
    // إدارة الخادم من جهاز لم يثبت كلمة مرور المالك: تُطلب مرة، ثم يكمل الطلب نفسه
    if (!asked && data?.error === 'owner_password_required' && (await proveOwner())) return accountCall(path, body, { withDevice, asked: true });
    return { ok: response.ok, status: response.status, data };
  }

  // ‹2› stateful statements in between stay in sync.js
  function rememberPinDigits(digits) {
    if (!ctx.user) return;
    ctx.user = { ...ctx.user, pinDigits: digits ?? null };
    ctx.emit(['session']);
  }

  return { accountCall, rememberPinDigits };
}
