/**
 * بعد قبول الانضمام (قرار المالك، 5 ديسمبر 2026): «أنشئ حسابك» فوق، وتحته حسابات الخادم.
 * - حساب جديد: واحد لكل قبول، والمقعد يُحسب هنا (المؤرشف لا يأخذ مقعدًا).
 * - حساب موجود: يُفتح عبر `/v1/session` بأقوى رمز عليه (كلمة المرور ثم PIN)، وبلا رمز مباشرة مع تنبيه لصاحبه.
 */
import { createAccount, MAX_ACCOUNTS, SEAT_SQL } from './accounts.ts';
import { commitAtNextRevision } from './index.ts';
import { isOwner } from './admin.ts';
import { hmacHex, json, randomHex, resolveActiveMemberDevice, sanitizeAvatarUrl, validSecret } from './residency.ts';
import type { Env } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** المالك يؤرشف حسابًا لم يُستعمل من أي جهاز هذه المدة (قرار المالك، 3 ديسمبر 2026). */
export const ARCHIVE_IDLE_MS = 30 * DAY_MS;


type MemberDevice = { deviceId: string; credentialHash: string; allowance: number; userId: string | null };

/** جهاز عضو: رمز العضوية + برهان الجهاز نفسه الذي قُبل (لا يكفي الرمز وحده إن تسرّب). */
async function memberDevice(request: Request, env: Env, deviceCredential: unknown): Promise<MemberDevice | null> {
  const deviceId = await resolveActiveMemberDevice(request, env);
  if (!deviceId || !validSecret(deviceCredential)) return null;
  const credentialHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, deviceCredential);
  const row = await env.DB.prepare(
    `SELECT credential_hash, account_allowance, user_id FROM server_memberships WHERE device_id = ? AND status = 'ACTIVE'`,
  )
    .bind(deviceId)
    .first<{ credential_hash: string | null; account_allowance: number; user_id: string | null }>();
  if (!row) return null;
  if (row.credential_hash !== null) {
    if (row.credential_hash !== credentialHash) return null;
  } else {
    const trusted = await env.DB.prepare(
      'SELECT 1 AS ok FROM trusted_devices WHERE device_id = ? AND credential_hash = ? AND revoked_at IS NULL LIMIT 1',
    ).bind(deviceId, credentialHash).first<{ ok: number }>();
    if (!trusted) return null;
  }
  return { deviceId, credentialHash, allowance: Number(row.account_allowance ?? 0), userId: row.user_id };
}

async function bumpInfoRev(env: Env): Promise<void> {
  await env.DB.prepare('UPDATE server_bootstrap SET info_rev = info_rev + 1 WHERE id = 1').run().catch(() => {});
}

/** حسابات الخادم لشاشة ما بعد القبول، مع نوع حمايتها (كلمة مرور، PIN، أو لا شيء فيُفتح مباشرة). */
export async function returnableAccounts(request: Request, env: Env): Promise<Response> {
  const deviceId = await resolveActiveMemberDevice(request, env);
  if (!deviceId) return json({ error: 'unauthorized' }, { status: 401 });
  const me = await env.DB.prepare('SELECT account_allowance, user_id FROM server_memberships WHERE device_id = ?')
    .bind(deviceId)
    .first<{ account_allowance: number; user_id: string | null }>();
  const rows = await env.DB.prepare(
    `SELECT a.user_id, a.username, COALESCE(p.display_name, a.username) AS display_name, p.avatar_key, a.lifecycle,
            EXISTS (SELECT 1 FROM account_passwords w WHERE w.user_id = a.user_id) AS has_password,
            EXISTS (SELECT 1 FROM account_pins n WHERE n.user_id = a.user_id) AS has_pin
       FROM accounts a LEFT JOIN profiles p USING (user_id)
      WHERE a.lifecycle IN ('ACTIVE', 'ARCHIVED') AND a.suspended_at IS NULL
      ORDER BY a.created_at ASC`,
  ).all<{ user_id: string; username: string; display_name: string; avatar_key: string | null; lifecycle: string; has_password: number; has_pin: number }>();
  return json({
    // حال هذا الجهاز: الحساب المربوط به (إن وُجد) وكم حسابًا جديدًا بقي له
    me: { userId: me?.user_id ?? null, allowance: Number(me?.account_allowance ?? 0) },
    accounts: (rows.results ?? []).map((r) => ({
      userId: r.user_id,
      username: r.username,
      displayName: r.display_name,
      avatarKey: r.avatar_key ?? null,
      archived: r.lifecycle === 'ARCHIVED',
      protection: r.has_password ? 'password' : r.has_pin ? 'pin' : null,
    })),
  });
}

/** «حساب جديد» بعد القبول: حساب واحد لكل قبول، والجهاز يُعتمد له وحده. */
export async function createMemberAccount(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const member = await memberDevice(request, env, body?.['deviceCredential']);
  if (!member) return json({ error: 'unauthorized' }, { status: 401 });
  if (member.allowance < 1) return json({ error: 'account_allowance_used' }, { status: 403 });
  const seats = await env.DB.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE ${SEAT_SQL}`).first<{ n: number }>();
  if (Number(seats?.n ?? 0) >= MAX_ACCOUNTS) return json({ error: 'limit_reached' }, { status: 409 });
  // الحصة تُحجز ذريًا قبل الإنشاء: طلبان متزامنان لا ينشئان حسابين من قبول واحد
  const reserved = await env.DB.prepare(
    `UPDATE server_memberships SET account_allowance = account_allowance - 1
      WHERE device_id = ? AND status = 'ACTIVE' AND account_allowance > 0`,
  )
    .bind(member.deviceId)
    .run();
  if ((reserved.meta.changes ?? 0) !== 1) return json({ error: 'account_allowance_used' }, { status: 403 });

  const username = typeof body?.['username'] === 'string' && body['username'] ? body['username'] : null;
  const refund = () => env.DB.prepare('UPDATE server_memberships SET account_allowance = account_allowance + 1 WHERE device_id = ?').bind(member.deviceId).run();
  let created: Awaited<ReturnType<typeof createAccount>> | null = null;
  for (let attempt = 0; attempt < (username ? 1 : 3); attempt += 1) {
    created = await createAccount(env, now, {
      username: username ?? `m_${randomHex(5)}`,
      displayName: body?.['displayName'],
      avatarKey: sanitizeAvatarUrl(body?.['avatarKey']),
    }, (userId, exists) => [
      // في دفعة الإنشاء نفسها: لا يبقى حساب يأخذ مقعدًا ولا يفتحه أي جهاز
      env.DB.prepare(
        `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
         SELECT ?, ?, ?, ?, ?, NULL WHERE ${exists}`,
      ).bind(member.deviceId, userId, member.credentialHash, now, now, userId),
      env.DB.prepare(`UPDATE server_memberships SET user_id = ? WHERE device_id = ? AND ${exists}`).bind(userId, member.deviceId, userId),
    ]).catch(async (error: unknown) => {
      await refund();
      throw error;
    });
    if (created.ok || created.error !== 'username_taken') break;
  }
  if (!created?.ok) {
    await refund();
    return json({ error: created?.error ?? 'create_failed' }, { status: created?.status ?? 409 });
  }
  const userId = created.account.userId;
  await bumpInfoRev(env);
  return json({ ok: true, userId });
}

/** يعيد المؤرشف للنشاط إن وُجد مقعد. الشرط داخل UPDATE نفسه: لا يتجاوز طلبان متزامنان العشرة. */
export async function restoreArchived(env: Env, userId: string, now: number = Date.now()): Promise<boolean> {
  await commitAtNextRevision(env, now, [], (rev) => [
    env.DB.prepare(
      `UPDATE accounts SET lifecycle = 'ACTIVE', archived_at = NULL, archived_by = NULL, rev = ?
        WHERE user_id = ? AND lifecycle = 'ARCHIVED'
          AND (SELECT COUNT(*) FROM accounts WHERE ${SEAT_SQL}) < ?`,
    ).bind(rev, userId, MAX_ACCOUNTS),
  ]);
  const row = await env.DB.prepare('SELECT lifecycle FROM accounts WHERE user_id = ?').bind(userId).first<{ lifecycle: string }>();
  return row?.lifecycle === 'ACTIVE';
}

/** آخر استعمال للحساب من أي جهاز (أو إنشاؤه إن لم يُستعمل قط). */
export async function lastActiveAt(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT MAX(COALESCE((SELECT MAX(last_used_at) FROM trusted_devices WHERE user_id = ?), 0), created_at) AS at
       FROM accounts WHERE user_id = ?`,
  )
    .bind(userId, userId)
    .first<{ at: number | null }>();
  return Number(row?.at ?? 0);
}

/**
 * الأرشفة تُخرج الحساب من حد العشرة وتبقي بياناته كاملة. صاحب الحساب يؤرشف نفسه متى شاء
 * (جلسته نفسها استعمال، فلا يُشترط عليه خمول)، والمالك يؤرشف حسابًا خاملًا 30 يومًا.
 * الرجوع: برمز الحساب، أو بتأكيد المالك لحساب بلا رمز، أو من جهاز معتمد له مسبقًا.
 */
export async function archiveAccount(request: Request, env: Env, actorId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const userId = typeof body?.['userId'] === 'string' && body['userId'] ? body['userId'] : actorId;
  const self = userId === actorId;
  const target = await env.DB.prepare('SELECT lifecycle, badge FROM accounts WHERE user_id = ?').bind(userId).first<{ lifecycle: string; badge: string | null }>();
  if (!target || target.lifecycle === 'DELETED') return json({ error: 'unknown_account' }, { status: 404 });
  if (target.badge === 'owner') return json({ error: 'not_on_owner' }, { status: 409 });
  if (!self) {
    if (!(await isOwner(env, actorId))) return json({ error: 'forbidden' }, { status: 403 });
    const idleFor = now - (await lastActiveAt(env, userId));
    if (idleFor < ARCHIVE_IDLE_MS) return json({ error: 'recently_active', archivableAt: now - idleFor + ARCHIVE_IDLE_MS }, { status: 409 });
  }
  if (target.lifecycle !== 'ACTIVE') return json({ error: 'not_active', state: target.lifecycle }, { status: 409 });
  await commitAtNextRevision(env, now, [], (rev) => [
    env.DB.prepare(
      `UPDATE accounts SET lifecycle = 'ARCHIVED', archived_at = ?, archived_by = ?, rev = ? WHERE user_id = ? AND lifecycle = 'ACTIVE'`,
    ).bind(now, actorId, rev, userId),
    // لا إشعارات لحساب خارج الخادم؛ الأجهزة المعتمدة تبقى ليرجع منها صاحبها
    env.DB.prepare('DELETE FROM notify_devices WHERE user_id = ?').bind(userId),
    // ومن قائمة مفتاح الترجمة: رجوعه لاحقًا لا يعيدها له بصمت، يختاره المالك من جديد
    env.DB.prepare('DELETE FROM translation_key_members WHERE user_id = ?').bind(userId),
  ]);
  await bumpInfoRev(env);
  return json({ ok: true, state: 'ARCHIVED' });
}
