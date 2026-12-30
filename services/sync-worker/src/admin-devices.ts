/**
 * الأجهزة الإدارية (قرار المالك، 5 ديسمبر 2026): حساب المالك يُفتح كأي حساب، لكن إدارة الخادم وأسرار حساب المالك من
 * جهاز إداري فقط. الجهاز إداري ما لم يكن له `admin_pending_at` (0071)، ويُكتب عند دخوله الحساب بلا كلمة مروره.
 * يصير إداريًا بموافقة جهاز إداري (approve-device)، أو بكلمة مرور المالك (عند الدخول أو prove-device)، أو باسترداد
 * Cloudflare (recoverOwner). لا أثر على الأعضاء: الشرط على حساب المالك وحده.
 */
import { hasPassword, json, verifyPassword } from './residency.ts';
import type { Env } from './types.ts';

type Claims = { userId: string; deviceId: string };

/** ما لا يفعله حساب المالك من جهاز غير إداري. كل `/v1/admin/` معها، إلا إثبات الجهاز نفسه. */
const ADMIN_DEVICE_ROUTES = new Set([
  '/v1/membership/pending', '/v1/membership/decide', '/v1/server/meta', '/v1/server/invites', '/v1/server/invites/revoke',
  '/v1/accounts/create', '/v1/accounts/archive',
  // أسرار حساب المالك وأجهزته: من يغيّرها ينتزع الحساب
  '/v1/account/password', '/v1/pin', '/v1/accounts/delete', '/v1/device/logout-all', '/v1/devices/revoke', '/v1/trust/add', '/v1/trust/issue-code',
]);
export const PROVE_DEVICE = '/v1/admin/prove-device';
export const APPROVE_DEVICE = '/v1/admin/approve-device';

/** 403 إن كان المسار لجهاز إداري وهذا الجهاز على حساب المالك لم يُعتمد بعد، وإلا null. قراءة واحدة بالمفتاح، لهذه المسارات فقط. */
export async function adminDeviceGate(env: Env, claims: Claims, path: string): Promise<Response | null> {
  if (path === PROVE_DEVICE || !(path.startsWith('/v1/admin/') || ADMIN_DEVICE_ROUTES.has(path))) return null;
  const pending = await env.DB.prepare(
    `SELECT 1 AS ok FROM trusted_devices t JOIN accounts a ON a.user_id = t.user_id AND a.badge = 'owner'
      WHERE t.device_id = ? AND t.user_id = ? AND t.admin_pending_at IS NOT NULL`,
  ).bind(claims.deviceId, claims.userId).first<{ ok: number }>();
  return pending ? json({ error: 'admin_device_required' }, { status: 403 }) : null;
}

/** جهاز إداري يعتمد جهازًا آخر على حسابه نفسه: `eventId` من تنبيه «انفتح حسابك من جهاز جديد»، أو جهاز من «أجهزتي». */
export async function approveDevice(env: Env, claims: Claims, body: Record<string, unknown> | null, deviceByRef: (ref: string) => Promise<string | null>): Promise<Response> {
  let deviceId: string | null = null;
  if (typeof body?.['eventId'] === 'string') {
    deviceId = (await env.DB.prepare('SELECT actor_device_id FROM security_events WHERE id = ? AND user_id = ?')
      .bind(body['eventId'], claims.userId).first<{ actor_device_id: string }>())?.actor_device_id ?? null;
  } else if (typeof body?.['ref'] === 'string') deviceId = await deviceByRef(body['ref']);
  if (!deviceId) return json({ error: 'unknown_device' }, { status: 404 });
  const out = await env.DB.prepare('UPDATE trusted_devices SET admin_pending_at = NULL WHERE device_id = ? AND user_id = ? AND revoked_at IS NULL')
    .bind(deviceId, claims.userId).run();
  return out.meta.changes ? json({ ok: true }) : json({ error: 'unknown_device' }, { status: 404 });
}

/** هذا الجهاز يثبت كلمة مرور المالك فيصير إداريًا (محاولاتها محدودة: verifyPassword). */
export async function proveDevice(env: Env, claims: Claims, body: Record<string, unknown> | null, now: number): Promise<Response> {
  if (!(await hasPassword(env, claims.userId))) return json({ error: 'no_password' }, { status: 409 });
  const check = await verifyPassword(env, claims.userId, body?.['password'], now);
  if (!check.ok) return json(check, { status: check.error === 'password_locked' ? 429 : 401 });
  await env.DB.prepare('UPDATE trusted_devices SET admin_pending_at = NULL WHERE device_id = ? AND user_id = ?').bind(claims.deviceId, claims.userId).run();
  return json({ ok: true });
}
