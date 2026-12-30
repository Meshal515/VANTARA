/**
 * ملكية الخادم (قرار المالك، 30 ديسمبر 2026): حساب المالك بلا كلمة مرور يدير من أي جهاز دخله. وعليه كلمة مرور: كل جهاز
 * يثبتها **مرة واحدة** ثم يدير دائمًا (`owner_proven_at`، 0071): عند دخوله الحساب، أو عند وضعها منه، أو عند أول فتح
 * للإدارة (prove-owner) لجهاز كان داخلًا قبل وضعها. الأعضاء لا يمسهم شيء من هذا.
 */
import { hasPassword, json, verifyPassword } from './residency.ts';
import type { Env } from './types.ts';

type Claims = { userId: string; deviceId: string };

/** ما يحتاج إثبات الملكية، ومعه كل `/v1/admin/`. وضع كلمة المرور وتغييرها ليسا هنا: يطلبان الحالية بأنفسهما. */
const OWNER_ROUTES = new Set([
  '/v1/membership/pending', '/v1/membership/decide', '/v1/server/meta', '/v1/server/invites', '/v1/server/invites/revoke',
  '/v1/accounts/create', '/v1/accounts/archive',
  // أسرار حساب المالك وأجهزته
  '/v1/pin', '/v1/accounts/delete', '/v1/device/logout-all', '/v1/devices/revoke', '/v1/trust/add', '/v1/trust/issue-code',
]);
export const PROVE_OWNER = '/v1/admin/prove-owner';

/** حساب المالك وعليه كلمة مرور لم يثبتها هذا الجهاز؟ قراءات بالمفتاح. */
export async function ownerUnproven(env: Env, claims: Claims): Promise<boolean> {
  return Boolean(await env.DB.prepare(
    `SELECT 1 AS ok FROM trusted_devices t
       JOIN accounts a ON a.user_id = t.user_id AND a.badge = 'owner'
       JOIN account_passwords p ON p.user_id = t.user_id
      WHERE t.device_id = ? AND t.user_id = ? AND t.owner_proven_at IS NULL`,
  ).bind(claims.deviceId, claims.userId).first<{ ok: number }>());
}

/** 403 لمسار إدارة من جهاز لم يثبت كلمة مرور المالك، وإلا null. القراءة لمسارات الإدارة وحدها. */
export async function ownerProofGate(env: Env, claims: Claims, path: string): Promise<Response | null> {
  if (path === PROVE_OWNER || !(path.startsWith('/v1/admin/') || OWNER_ROUTES.has(path))) return null;
  return (await ownerUnproven(env, claims)) ? json({ error: 'owner_password_required' }, { status: 403 }) : null;
}

/** هذا الجهاز يثبت كلمة مرور المالك مرة واحدة (محاولاتها محدودة: verifyPassword). */
export async function proveOwner(env: Env, claims: Claims, body: Record<string, unknown> | null, now: number): Promise<Response> {
  if (await hasPassword(env, claims.userId)) {
    const check = await verifyPassword(env, claims.userId, body?.['password'], now);
    if (!check.ok) return json(check, { status: check.error === 'password_locked' ? 429 : 401 });
    await env.DB.prepare('UPDATE trusted_devices SET owner_proven_at = ? WHERE device_id = ? AND user_id = ?').bind(now, claims.deviceId, claims.userId).run();
  }
  return json({ ok: true });
}
