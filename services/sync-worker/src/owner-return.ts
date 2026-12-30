/**
 * المالك يرجع لخادمه من جهاز جديد بكلمة مرور حسابه أو PIN (قرار المالك، 30 ديسمبر 2026): هو من يقبل طلبات الانضمام،
 * فلا أحد يقبل طلبه، وكان مخرجه رمز Cloudflare وحده.
 *
 * الباب عام (رابط الخادم يكفي لطرقه)، فحدّه بالإجمال: [MAX_FAILED] أخطاء منذ آخر نجاح ثم يُغلق، ولا يُفتح بمرور الوقت.
 * PIN من 4 أرقام يبقى احتماله 0.1% مهما طال التخمين. المحاولة تُحسب قبل الفحص، فالمتوازية لا تتجاوز الحد. والعدّاد
 * مستقل عن عدّاد الحساب: غريب لا يقفل PIN المالك على أجهزته.
 */
import { hasPin, matchesPin, reopenOwnerReturn } from './accounts.ts';
import { hasPassword, json, matchesPassword, ownerDeviceStatements, randomHex, readOwner, validSecret } from './residency.ts';
import type { Env } from './types.ts';

export const MAX_FAILED = 10;


/** محاولة واحدة من الحد؛ false حين نفد. عبارة واحدة، فطلبان معًا لا يأخذان المحاولة نفسها. */
async function takeAttempt(env: Env): Promise<boolean> {
  const row = await env.DB.prepare(
    `INSERT INTO owner_return_guard (id, failed) VALUES (1, 1)
     ON CONFLICT (id) DO UPDATE SET failed = failed + 1 WHERE failed < ${MAX_FAILED} RETURNING failed`,
  ).first<{ failed: number }>();
  return Boolean(row);
}

export async function ownerReturn(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'].trim() : '';
  const deviceCredential = body?.['deviceCredential'];
  const secret = body?.['secret'];
  if (deviceId.length < 8 || deviceId.length > 128 || !validSecret(deviceCredential)) return json({ error: 'bad_device_proof' }, { status: 400 });
  if (typeof secret !== 'string' || !secret || secret.length > 256) return json({ error: 'secret_required' }, { status: 400 });
  const owner = await readOwner(env);
  if (!owner?.username) return json({ error: 'not_bootstrapped' }, { status: 404 });
  const [password, pin] = await Promise.all([hasPassword(env, owner.user_id), hasPin(env, owner.user_id)]);
  if (!password && !pin) return json({ error: 'no_owner_secret' }, { status: 409 });
  if (!(await takeAttempt(env))) return json({ error: 'return_closed' }, { status: 429 });

  const byPassword = password && (await matchesPassword(env, owner.user_id, secret));
  const byPin = !byPassword && pin && (await matchesPin(env, owner.user_id, secret));
  if (!byPassword && !byPin) {
    const used = (await env.DB.prepare('SELECT failed FROM owner_return_guard WHERE id = 1').first<{ failed: number }>())?.failed ?? MAX_FAILED;
    return json({ error: 'secret_wrong', left: Math.max(0, MAX_FAILED - used) }, { status: 401 });
  }
  const memberToken = randomHex(24);
  await env.DB.batch([
    // كلمة المرور موجودة ودخل بالـPIN: الحساب يفتح، والإدارة تطلبها مرة كأي جهاز لم يثبتها (owner-proof.ts)
    ...(await ownerDeviceStatements(env, { ownerId: owner.user_id, deviceId, deviceCredential, memberToken, approvedBy: 'owner_return', proofDue: password && !byPassword, now })),
    reopenOwnerReturn(env, owner.user_id),
    env.DB.prepare('UPDATE server_bootstrap SET info_rev = info_rev + 1 WHERE id = 1'),
  ]);
  return json({ recovered: true, memberToken, user: { userId: owner.user_id, username: owner.username } });
}
