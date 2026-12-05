/**
 * بعد قبول الانضمام: الجهاز عضو في الخادم بلا حساب. صاحبه يختار بنفسه:
 * - «حساب جديد»: حساب واحد لكل قبول، والمقعد يُحسب هنا (المؤرشف لا يأخذ مقعدًا).
 * - «كنت هنا من قبل»: حساب عليه كلمة سر أو PIN يدخله صاحبه بها عبر `/v1/session` (مسؤوليته).
 *   حساب بلا أي رمز يرجع بتأكيد المالك هنا (`account_claims`). المالك لا يختار الحساب ولا يبدأ الربط.
 */
import { createAccount, MAX_ACCOUNTS, pinOf, SEAT_SQL } from './accounts.ts';
import { commitAtNextRevision } from './index.ts';
import { isOwner } from './admin.ts';
import { hasPassword, hmacHex, json, randomHex, resolveActiveMemberDevice, sanitizeAvatarUrl, validSecret } from './residency.ts';
import type { Env } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const CLAIM_TTL_MS = 7 * DAY_MS;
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
  if (!row || (row.credential_hash !== null && row.credential_hash !== credentialHash)) return null;
  return { deviceId, credentialHash, allowance: Number(row.account_allowance ?? 0), userId: row.user_id };
}

async function protection(env: Env, userId: string): Promise<'password' | 'pin' | null> {
  if (await hasPassword(env, userId)) return 'password';
  if (await pinOf(env, userId)) return 'pin';
  return null;
}

async function bumpInfoRev(env: Env): Promise<void> {
  await env.DB.prepare('UPDATE server_bootstrap SET info_rev = info_rev + 1 WHERE id = 1').run().catch(() => {});
}

/** الحسابات التي يمكن الرجوع لها، مع نوع حمايتها (حتى يعرف التطبيق: يسأل الرمز أم يطلب تأكيد المالك). */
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
  let created: Awaited<ReturnType<typeof createAccount>> | null = null;
  for (let attempt = 0; attempt < (username ? 1 : 3); attempt += 1) {
    created = await createAccount(env, now, {
      username: username ?? `m_${randomHex(5)}`,
      displayName: body?.['displayName'],
      avatarKey: sanitizeAvatarUrl(body?.['avatarKey']),
    });
    if (created.ok || created.error !== 'username_taken') break;
  }
  if (!created?.ok) {
    await env.DB.prepare('UPDATE server_memberships SET account_allowance = account_allowance + 1 WHERE device_id = ?').bind(member.deviceId).run();
    return json({ error: created?.error ?? 'create_failed' }, { status: created?.status ?? 409 });
  }
  const userId = created.account.userId;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`,
    ).bind(member.deviceId, userId, member.credentialHash, now, now),
    env.DB.prepare('UPDATE server_memberships SET user_id = ? WHERE device_id = ?').bind(userId, member.deviceId),
  ]);
  await bumpInfoRev(env);
  return json({ ok: true, userId });
}

/** «كنت هنا من قبل» لحساب بلا أي رمز: طلب رجوع ينتظر تأكيد المالك. حساب برمز يُرفض هنا. */
export async function claimAccount(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const member = await memberDevice(request, env, body?.['deviceCredential']);
  if (!member) return json({ error: 'unauthorized' }, { status: 401 });
  const userId = typeof body?.['userId'] === 'string' ? body['userId'] : '';
  const account = await env.DB.prepare(
    `SELECT 1 AS ok FROM accounts WHERE user_id = ? AND lifecycle IN ('ACTIVE', 'ARCHIVED') AND suspended_at IS NULL`,
  )
    .bind(userId)
    .first<{ ok: number }>();
  if (!account) return json({ error: 'unknown_account' }, { status: 404 });
  const guard = await protection(env, userId);
  // عليه رمز: صاحبه يدخله بالرمز عبر /v1/session، ولا تأكيد من المالك يغني عنه
  if (guard) return json({ error: `${guard}_required` }, { status: 409 });
  // المالك الوحيد لا يرجع بطلب ينتظر «المالك»: هو من يوافق، فيبقى الطلب معلّقًا للأبد. طريقه استرجاع الملكية من
  // Cloudflare (/v1/server/recover-owner)، أو مالك آخر إن وُجد يقرر كأي طلب.
  const owners = await env.DB.prepare(
    `SELECT SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS target, SUM(CASE WHEN user_id <> ? THEN 1 ELSE 0 END) AS others
       FROM accounts WHERE badge = 'owner' AND lifecycle = 'ACTIVE' AND suspended_at IS NULL`,
  )
    .bind(userId, userId)
    .first<{ target: number | null; others: number | null }>();
  if (Number(owners?.target ?? 0) > 0 && Number(owners?.others ?? 0) === 0) {
    return json({ error: 'owner_recovery_required' }, { status: 409 });
  }

  await env.DB.prepare(`UPDATE account_claims SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= ?`).bind(now).run();
  // طلب رجوع واحد معلّق لكل جهاز
  await env.DB.prepare(`UPDATE account_claims SET status = 'CANCELLED' WHERE device_id = ? AND status = 'PENDING'`).bind(member.deviceId).run();
  const claimId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO account_claims (claim_id, device_id, user_id, credential_hash, status, created_at, expires_at)
     VALUES (?, ?, ?, ?, 'PENDING', ?, ?)`,
  )
    .bind(claimId, member.deviceId, userId, member.credentialHash, now, now + CLAIM_TTL_MS)
    .run();
  return json({ status: 'PENDING', claimId });
}

export async function claimStatus(request: Request, env: Env, now: number): Promise<Response> {
  const deviceId = await resolveActiveMemberDevice(request, env);
  if (!deviceId) return json({ error: 'unauthorized' }, { status: 401 });
  const claimId = new URL(request.url).searchParams.get('claimId') ?? '';
  const row = await env.DB.prepare('SELECT user_id, status, expires_at FROM account_claims WHERE claim_id = ? AND device_id = ?')
    .bind(claimId, deviceId)
    .first<{ user_id: string; status: string; expires_at: number }>();
  if (!row) return json({ error: 'not_found' }, { status: 404 });
  const status = row.status === 'PENDING' && row.expires_at <= now ? 'EXPIRED' : row.status;
  return json({ status, ...(status === 'APPROVED' ? { userId: row.user_id } : {}) });
}

/** طلبات الرجوع المعلّقة: للمالك وحده، منفصلة عن طلبات الانضمام. */
export async function listAccountClaims(env: Env, ownerId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, ownerId))) return json({ error: 'forbidden' }, { status: 403 });
  const rows = await env.DB.prepare(
    `SELECT c.claim_id, c.user_id, c.created_at, COALESCE(p.display_name, a.username) AS display_name, p.avatar_key,
            (SELECT r.display_name FROM membership_requests r WHERE r.device_id = c.device_id AND r.status = 'APPROVED'
              ORDER BY r.decided_at DESC LIMIT 1) AS requester_name,
            (SELECT r.bio FROM membership_requests r WHERE r.device_id = c.device_id AND r.status = 'APPROVED'
              ORDER BY r.decided_at DESC LIMIT 1) AS requester_bio
       FROM account_claims c
       JOIN accounts a ON a.user_id = c.user_id
       LEFT JOIN profiles p ON p.user_id = c.user_id
      WHERE c.status = 'PENDING' AND c.expires_at > ?
      ORDER BY c.created_at ASC`,
  )
    .bind(now)
    .all();
  return json({ claims: rows.results ?? [] });
}

export async function decideAccountClaim(request: Request, env: Env, ownerId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, ownerId))) return json({ error: 'forbidden' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const claimId = typeof body?.['claimId'] === 'string' ? body['claimId'] : '';
  const decision = body?.['decision'];
  if (!claimId || (decision !== 'approve' && decision !== 'reject')) return json({ error: 'bad_request' }, { status: 400 });
  const status = decision === 'approve' ? 'APPROVED' : 'REJECTED';
  if (status === 'APPROVED') {
    const pending = await env.DB.prepare(
      `SELECT c.user_id, a.lifecycle FROM account_claims c JOIN accounts a ON a.user_id = c.user_id
        WHERE c.claim_id = ? AND c.status = 'PENDING' AND c.expires_at > ?`,
    )
      .bind(claimId, now)
      .first<{ user_id: string; lifecycle: string }>();
    if (!pending) return json({ error: 'already_processed' }, { status: 409 });
    // إن وضع صاحب الحساب رمزًا بعد الطلب، فالرمز وحده يفتحه بعد الآن
    if (await protection(env, pending.user_id)) {
      await env.DB.prepare(`UPDATE account_claims SET status = 'REJECTED', decided_by = ?, decided_at = ? WHERE claim_id = ? AND status = 'PENDING'`)
        .bind(ownerId, now, claimId)
        .run();
      return json({ error: 'account_now_protected' }, { status: 409 });
    }
    if (pending.lifecycle !== 'ACTIVE' && pending.lifecycle !== 'ARCHIVED') return json({ error: 'unknown_account' }, { status: 404 });
    // الرجوع يعيد المؤرشف للنشاط بشرط مقعد شاغر؛ وإلا يبقى الطلب معلّقًا
    if (pending.lifecycle === 'ARCHIVED' && !(await restoreArchived(env, pending.user_id, now))) {
      return json({ error: 'limit_reached' }, { status: 409 });
    }
  }
  const decided = await env.DB.prepare(
    `UPDATE account_claims SET status = ?, decided_by = ?, decided_at = ?
      WHERE claim_id = ? AND status = 'PENDING' AND expires_at > ?
      RETURNING device_id, user_id, credential_hash`,
  )
    .bind(status, ownerId, now, claimId, now)
    .first<{ device_id: string; user_id: string; credential_hash: string }>();
  if (!decided) return json({ error: 'already_processed' }, { status: 409 });
  if (status === 'REJECTED') return json({ ok: true, status });

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(device_id, user_id) DO UPDATE SET credential_hash = excluded.credential_hash,
         last_used_at = excluded.last_used_at, revoked_at = NULL, pin_grant_hash = NULL`,
    ).bind(decided.device_id, decided.user_id, decided.credential_hash, now, now),
    env.DB.prepare(`UPDATE server_memberships SET user_id = ? WHERE device_id = ? AND status = 'ACTIVE'`).bind(decided.user_id, decided.device_id),
  ]);
  await bumpInfoRev(env);
  return json({ ok: true, status, userId: decided.user_id });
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
  ]);
  await bumpInfoRev(env);
  return json({ ok: true, state: 'ARCHIVED' });
}
