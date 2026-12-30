/**
 * VANTARA — Personal Server Bootstrap (Anti-Takeover), Server Snapshot (ETag),
 * Multi-Device Membership & Kick Revocation, Dual Password Auth, and VANTARA Trust.
 */

import { mintIdentityToken } from '@vantara/domain';
import { checkPin, createAccount, DELETE_NETWORK_ALLOWANCE_MS, isOwner, MAX_ACCOUNTS, normalizeUsername, OWNER_DELETE_GRACE_MS, pinOf, SEAT_SQL, reopenOwnerReturn } from './accounts.ts';
import { ifMissing } from './db-errors.ts';
import { commitAtNextRevision } from './index.ts';
import type { D1PreparedStatement, Env } from './types.ts';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };
const REQUEST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RECOVERY_CODE_TTL_MS = 15 * 60 * 1000;
const MAX_PENDING_REQUESTS = 50;
/** من عنوان شبكة واحد: بيت كامل ينضم معًا، ولا يملأ زائر واحد القائمة على غيره. */
const MAX_PENDING_PER_SOURCE = 5;
const PBKDF2_ITERATIONS = 100_000;

export function json(body: unknown, init: ResponseInit = {}, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { ...JSON_HEADERS, ...extra, ...(init.headers ?? {}) },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomHex(bytes = 24): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function randomRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(10);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < buf.length; i += 1) {
    if (i === 5) out += '-';
    out += alphabet[buf[i]! % alphabet.length];
  }
  return out;
}

function sameConstantTime(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

async function pbkdf2Hex(password: string, salt: string, pepper: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(`${password}:${pepper}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

export function validSecret(value: unknown, min = 16, max = 512): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

export function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  if (trimmed.startsWith('/v1/media/') || trimmed.startsWith('/avatars/')) return trimmed;
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return `/v1/media/${trimmed.toLowerCase()}`;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href;
  } catch {}
  return null;
}

/** معرّف وسائط بلا مسار (بصمة SHA-256 كما يحفظها المجلس) يصير مسار وسائط الخادم: صورة تظهر في كل عميل. */
export function serverMediaRef(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return /^[0-9a-f]{64}$/i.test(raw) ? `/v1/media/${raw.toLowerCase()}` : raw;
}

/**
 * هوية الخادم (اسمه وصورته) من server_profile، منفصلة عن المجلس (0062). خادم لم يُطبَّق عليه الترحيل بعد،
 * أو بلا صف، يرجع لاسم المجلس وصورته كما كان: لا خادم يفقد هويته أثناء التحديث.
 */
export async function readServerIdentity(env: Env): Promise<{ name: string | null; avatarKey: string | null }> {
  const own = await env.DB.prepare('SELECT name, avatar_key FROM server_profile WHERE id = 1')
    .first<{ name: string | null; avatar_key: string | null }>()
    .catch(ifMissing);
  const row = own ?? (await env.DB.prepare(`SELECT name, avatar_key FROM majlis_meta WHERE id = 'main'`)
    .first<{ name: string | null; avatar_key: string | null }>()
    .catch(ifMissing));
  return { name: row?.name ?? null, avatarKey: serverMediaRef(row?.avatar_key ?? null) };
}

async function bumpInfoRev(env: Env): Promise<void> {
  await env.DB.prepare('UPDATE server_bootstrap SET info_rev = info_rev + 1 WHERE id = 1').run().catch(() => {});
}

// ───────────────────────── 1. Protected Bootstrap (Anti-Takeover) ─────────────────────────

export async function bootstrapServer(request: Request, env: Env, now: number): Promise<Response> {
  const expectedSecret = env.VANTARA_BOOTSTRAP_SECRET;
  const providedSecret = request.headers.get('x-vantara-bootstrap-secret') ?? '';
  if (!expectedSecret || expectedSecret.length < 16 || !sameConstantTime(providedSecret, expectedSecret)) {
    return json({ error: 'bootstrap_forbidden' }, { status: 403 });
  }

  const already = await env.DB.prepare('SELECT id, server_id, owner_user_id FROM server_bootstrap WHERE id = 1')
    .first<{ id: number; server_id: string; owner_user_id: string }>();
  if (already) {
    return json({ error: 'already_bootstrapped', serverId: already.server_id }, { status: 409 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const serverId = typeof body?.['serverId'] === 'string' && body['serverId'].trim().length >= 4
    ? body['serverId'].trim().slice(0, 64)
    : `srv-${randomHex(6)}`;
  const serverName = typeof body?.['serverName'] === 'string' && body['serverName'].trim()
    ? body['serverName'].trim().slice(0, 48)
    : 'خادمي';
  const serverAvatar = sanitizeAvatarUrl(body?.['serverAvatar']);
  const username = normalizeUsername(body?.['username']);
  if (!username) return json({ error: 'bad_username' }, { status: 400 });
  const displayName = typeof body?.['displayName'] === 'string' ? body['displayName'].trim().replace(/\s+/g, ' ') : '';
  if (!displayName || [...displayName].length > 32) return json({ error: 'bad_name' }, { status: 400 });
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'].trim() : '';
  const deviceCredential = body?.['deviceCredential'];
  if (deviceId.length < 8 || deviceId.length > 128 || !validSecret(deviceCredential)) {
    return json({ error: 'bad_device_proof' }, { status: 400 });
  }

  const ownerUserId = crypto.randomUUID();
  const credentialHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, deviceCredential);
  const memberToken = randomHex(24);
  const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);

  // Clean unused rev=0 seed rows ONLY when no trusted devices exist yet
  const anyDevice = await env.DB.prepare('SELECT 1 AS ok FROM trusted_devices LIMIT 1').first<{ ok: number }>();
  const statements = [];
  if (!anyDevice) {
    statements.push(
      env.DB.prepare('DELETE FROM profiles WHERE user_id IN (SELECT user_id FROM accounts WHERE rev = 0)'),
      env.DB.prepare('DELETE FROM presence WHERE user_id IN (SELECT user_id FROM accounts WHERE rev = 0)'),
      env.DB.prepare('DELETE FROM settings WHERE user_id IN (SELECT user_id FROM accounts WHERE rev = 0)'),
      env.DB.prepare('DELETE FROM accounts WHERE rev = 0'),
    );
  }
  statements.push(
    env.DB.prepare(
      `INSERT INTO server_bootstrap (id, server_id, join_policy, info_rev, bootstrapped_at, owner_user_id)
       VALUES (1, ?, 'owner_only', 1, ?, ?)`,
    ).bind(serverId, now, ownerUserId),
    env.DB.prepare(
      `INSERT INTO accounts (user_id, username, created_at, rev, badge, lifecycle)
       VALUES (?, ?, ?, 1, 'owner', 'ACTIVE')`,
    ).bind(ownerUserId, username, now),
    env.DB.prepare(
      `INSERT INTO profiles (user_id, display_name, avatar_key, field_revs, rev)
       VALUES (?, ?, ?, '{}', 1)`,
    ).bind(ownerUserId, displayName, null),
    env.DB.prepare(`INSERT INTO presence (user_id, status, beat_at) VALUES (?, 'OFFLINE', 0)`).bind(ownerUserId),
    env.DB.prepare(`INSERT INTO settings (user_id, data, field_revs, rev) VALUES (?, '{}', '{}', 1)`).bind(ownerUserId),
    env.DB.prepare(
      `INSERT INTO server_profile (id, name, avatar_key, updated_by, updated_at) VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar_key = excluded.avatar_key, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).bind(serverName, serverAvatar, ownerUserId, now),
    // المجلس يبدأ باسم الخادم وصورته، ثم يعيش هويته الخاصة
    env.DB.prepare(
      `INSERT INTO majlis_meta (id, name, avatar_key, updated_at, rev)
       VALUES ('main', ?, ?, ?, 1)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar_key = excluded.avatar_key, updated_at = excluded.updated_at, rev = 1`,
    ).bind(serverName, serverAvatar, now),
    env.DB.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`,
    ).bind(deviceId, ownerUserId, credentialHash, now, now),
    env.DB.prepare(
      // عضوية المالك مربوطة باعتماد جهازه كأي عضو: رمز العضوية وحده لا يكفي لمن يتسرّب إليه
      `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at, credential_hash)
       VALUES (?, ?, ?, 'ACTIVE', ?, ?, NULL, ?)`,
    ).bind(deviceId, ownerUserId, memberTokenHash, ownerUserId, now, credentialHash),
  );

  try {
    await env.DB.batch(statements);
  } catch {
    return json({ error: 'already_bootstrapped' }, { status: 409 });
  }

  const token = await mintIdentityToken({ userId: ownerUserId, deviceId }, env.VANTARA_IDENTITY_SECRET, now);
  return json({
    bootstrapped: true,
    serverId,
    serverName,
    memberToken,
    token,
    user: { userId: ownerUserId, username, displayName, badge: 'owner' },
  });
}

/**
 * تبنّي خادم أُنشئ قبل نظام الخوادم الشخصية (بلا `server_bootstrap`): حساب قائم يصير مالكه
 * ببرهانين معًا: سر التأسيس (يملكه صاحب حساب Cloudflare) وجلسة سارية من جهاز موثوق لذلك الحساب.
 * لا يُنشأ حساب ولا يُحذف شيء: المالك يبقى بحسابه ومكتبته، والأعضاء بحساباتهم وأجهزتهم.
 */
export async function adoptServer(
  request: Request,
  env: Env,
  claims: { userId: string; deviceId: string },
  now: number,
): Promise<Response> {
  const expectedSecret = env.VANTARA_BOOTSTRAP_SECRET;
  const providedSecret = request.headers.get('x-vantara-bootstrap-secret') ?? '';
  if (!expectedSecret || expectedSecret.length < 16 || !sameConstantTime(providedSecret, expectedSecret)) {
    return json({ error: 'bootstrap_forbidden' }, { status: 403 });
  }
  const already = await env.DB.prepare('SELECT server_id FROM server_bootstrap WHERE id = 1').first<{ server_id: string }>();
  if (already) return json({ error: 'already_bootstrapped', serverId: already.server_id }, { status: 409 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const serverId = typeof body?.['serverId'] === 'string' && body['serverId'].trim().length >= 4
    ? body['serverId'].trim().slice(0, 64)
    : `srv-${randomHex(6)}`;
  const serverName = typeof body?.['serverName'] === 'string' && body['serverName'].trim()
    ? body['serverName'].trim().slice(0, 48)
    : null;
  const memberToken = randomHex(24);
  const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
  const statements = [
    env.DB.prepare(
      `INSERT INTO server_bootstrap (id, server_id, join_policy, info_rev, bootstrapped_at, owner_user_id)
       VALUES (1, ?, 'owner_only', 1, ?, ?)`,
    ).bind(serverId, now, claims.userId),
    env.DB.prepare(`UPDATE accounts SET badge = NULL WHERE badge = 'owner' AND user_id != ?`).bind(claims.userId),
    env.DB.prepare(`UPDATE accounts SET badge = 'owner' WHERE user_id = ?`).bind(claims.userId),
    env.DB.prepare(
      // العضوية تُربط باعتماد الجهاز الموثوق نفسه الذي أثبتته الجلسة (لا عضوية بلا اعتماد)
      `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at, credential_hash)
       VALUES (?, ?, ?, 'ACTIVE', ?, ?, NULL,
         (SELECT credential_hash FROM trusted_devices WHERE device_id = ? AND user_id = ? AND revoked_at IS NULL))
       ON CONFLICT(device_id) DO UPDATE SET user_id = excluded.user_id, member_token_hash = excluded.member_token_hash,
         status = 'ACTIVE', approved_by = excluded.approved_by, ended_at = NULL, credential_hash = excluded.credential_hash`,
    ).bind(claims.deviceId, claims.userId, memberTokenHash, claims.userId, now, claims.deviceId, claims.userId),
  ];
  if (serverName) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO server_profile (id, name, avatar_key, updated_by, updated_at)
         VALUES (1, ?, (SELECT avatar_key FROM majlis_meta WHERE id = 'main'), ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(serverName, claims.userId, now),
      env.DB.prepare(
        `INSERT INTO majlis_meta (id, name, avatar_key, updated_at, rev) VALUES ('main', ?, NULL, ?, 1)
         ON CONFLICT(id) DO NOTHING`,
      ).bind(serverName, now),
    );
  }
  try {
    await env.DB.batch(statements);
  } catch {
    return json({ error: 'already_bootstrapped' }, { status: 409 });
  }
  return json({ adopted: true, serverId, memberToken, ownerUserId: claims.userId });
}

/**
 * مالك الخادم: من سجل تأسيسه، وخادم من قبل التأسيس (كالأصلي) من شارته؛ فالاسترداد يعمل على كل خادم. `username` فارغ:
 * حسابه محذوف. null: لا مالك.
 */
export async function readOwner(env: Env): Promise<{ user_id: string; username: string | null } | null> {
  return env.DB.prepare(
    `SELECT o.user_id, a.username
       FROM (SELECT COALESCE((SELECT owner_user_id FROM server_bootstrap WHERE id = 1),
                             (SELECT user_id FROM accounts WHERE badge = 'owner' AND lifecycle != 'DELETED' ORDER BY created_at LIMIT 1)) AS user_id) o
       LEFT JOIN accounts a ON a.user_id = o.user_id AND a.lifecycle != 'DELETED'
      WHERE o.user_id IS NOT NULL`,
  ).first<{ user_id: string; username: string | null }>();
}

/**
 * المالك حذف حسابه نفسه: الخادم بأعضائه بلا أحد يديره ولا يقبل أحدًا. الاسترداد يعطيه حساب مالك جديدًا فارغًا
 * (الأعضاء وبياناتهم كما هم)، ولو كانت المقاعد كاملة. شرط الملكية داخل العبارة: استردادان معًا لا يصنعان مالكين.
 */
async function replaceDeletedOwner(env: Env, now: number, deletedOwnerId: string): Promise<void> {
  for (const username of ['owner', `owner_${randomHex(3)}`]) {
    const created = await createAccount(env, now, { username, displayName: 'المالك' }, (userId, exists) => [
      env.DB.prepare(`UPDATE server_bootstrap SET owner_user_id = ? WHERE id = 1 AND owner_user_id = ? AND ${exists}`).bind(userId, deletedOwnerId, userId),
      env.DB.prepare(`UPDATE accounts SET badge = 'owner' WHERE user_id = ? AND EXISTS (SELECT 1 FROM server_bootstrap WHERE id = 1 AND owner_user_id = ?)`).bind(userId, userId),
    ], { overLimit: true });
    if (created.ok || created.error !== 'username_taken') return;
  }
}

/** هذا الجهاز يُعتمد لحساب المالك ويصير عضوًا باعتماده. من يناديها أثبت الملكية قبلها. */
export async function ownerDeviceStatements(
  env: Env,
  { ownerId, deviceId, deviceCredential, memberToken, approvedBy, proofDue, now }: { ownerId: string; deviceId: string; deviceCredential: string; memberToken: string; approvedBy: string; proofDue: boolean; now: number },
): Promise<D1PreparedStatement[]> {
  const credentialHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, deviceCredential);
  const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
  const due = proofDue ? 1 : null;
  return [
    env.DB.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at, owner_proof_due)
       VALUES (?, ?, ?, ?, ?, NULL, ?)
       ON CONFLICT(device_id, user_id) DO UPDATE SET credential_hash = excluded.credential_hash, last_used_at = excluded.last_used_at, revoked_at = NULL,
         pin_grant_hash = NULL, owner_proof_due = excluded.owner_proof_due`,
    ).bind(deviceId, ownerId, credentialHash, now, now, due),
    env.DB.prepare(
      `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at, credential_hash)
       VALUES (?, ?, ?, 'ACTIVE', ?, ?, NULL, ?)
       ON CONFLICT(device_id) DO UPDATE SET user_id = excluded.user_id, member_token_hash = excluded.member_token_hash, status = 'ACTIVE',
         approved_by = excluded.approved_by, ended_at = NULL, credential_hash = excluded.credential_hash`,
    ).bind(deviceId, ownerId, memberTokenHash, approvedBy, now, credentialHash),
    env.DB.prepare(`UPDATE account_claims SET status = 'CANCELLED' WHERE device_id = ? AND status = 'PENDING'`).bind(deviceId),
    env.DB.prepare(`UPDATE membership_requests SET status = 'CANCELLED' WHERE device_id = ? AND status = 'PENDING'`).bind(deviceId),
  ];
}

/**
 * استرجاع ملكية الخادم على هذا الجهاز، لصاحب حساب Cloudflare وحده: المالك الوحيد بلا رمز، أو بجهاز أضاع اعتماده،
 * لا يرجع بطلب (هو من يوافق على الطلبات). التطبيق يضع سرًا عشوائيًا جديدًا في VANTARA_BOOTSTRAP_SECRET بمفتاح
 * Cloudflare (صلاحية من يملك الخادم فعليًا ويستطيع استبداله كله)، يستدعي هذا المسار، ثم يحذف السر.
 * لا يُنشأ حساب ولا يُحذف شيء ولا يُخرج جهاز: هذا الجهاز يُعتمد لحساب المالك ويصير عضوًا باعتماده.
 */
export async function recoverOwner(request: Request, env: Env, now: number): Promise<Response> {
  const expectedSecret = env.VANTARA_BOOTSTRAP_SECRET;
  const providedSecret = request.headers.get('x-vantara-bootstrap-secret') ?? '';
  if (!expectedSecret || expectedSecret.length < 16 || !sameConstantTime(providedSecret, expectedSecret)) {
    return json({ error: 'bootstrap_forbidden' }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'].trim() : '';
  const deviceCredential = body?.['deviceCredential'];
  if (deviceId.length < 8 || deviceId.length > 128 || !validSecret(deviceCredential)) {
    return json({ error: 'bad_device_proof' }, { status: 400 });
  }
  let owner = await readOwner(env);
  if (!owner) return json({ error: 'not_bootstrapped' }, { status: 404 });
  if (!owner.username) {
    await replaceDeletedOwner(env, now, owner.user_id);
    owner = await readOwner(env);
    if (!owner?.username) return json({ error: 'owner_unavailable' }, { status: 409 });
  }
  const memberToken = randomHex(24);
  await env.DB.batch([
    ...(await ownerDeviceStatements(env, { ownerId: owner.user_id, deviceId, deviceCredential, memberToken, approvedBy: 'owner_recovery', proofDue: false, now })),
    // والرمز وكلمة المرور يسقطان، منسيين كانا أو وضعهما دخيل: المالك يضع غيرهما. يرجعان بـ«لست أنا» من جهاز أقدم
    env.DB.prepare('DELETE FROM account_pins WHERE user_id = ?').bind(owner.user_id),
    env.DB.prepare('DELETE FROM account_passwords WHERE user_id = ?').bind(owner.user_id),
    reopenOwnerReturn(env, owner.user_id),
    // ومن بدأ حذف حسابه ثم استرد خادمه قبل المسح: الاسترداد يلغي الحذف
    env.DB.prepare(
      `UPDATE accounts SET lifecycle = 'ACTIVE', archived_at = NULL, archived_by = NULL, delete_requested_at = NULL, delete_requested_by = NULL, purge_after = NULL
        WHERE user_id = ? AND lifecycle IN ('ARCHIVED', 'PENDING_DELETE')`,
    ).bind(owner.user_id),
  ]);
  await bumpInfoRev(env);
  return json({ recovered: true, memberToken, user: { userId: owner.user_id, username: owner.username } });
}

// ───────────────────────── 2. Prejoin & Hourly Server Snapshot (ETag) ─────────────────────────

export async function serverPrejoin(request: Request, env: Env, now: number): Promise<Response> {
  const url = new URL(request.url);
  const invite = url.searchParams.get('invite') ?? '';
  const [meta, boot, countRow] = await Promise.all([
    readServerIdentity(env),
    env.DB.prepare('SELECT server_id, join_policy FROM server_bootstrap WHERE id = 1').first<{ server_id: string; join_policy: string }>().catch(ifMissing),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM accounts WHERE ${SEAT_SQL}`).first<{ cnt: number }>(),
  ]);

  let inviteValid = false;
  if (invite && validSecret(invite)) {
    const hash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `invite:${invite}`);
    const row = await env.DB.prepare(
      `SELECT 1 AS ok FROM server_invites WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ? AND uses < max_uses`,
    )
      .bind(hash, now)
      .first<{ ok: number }>();
    inviteValid = Boolean(row);
  }

  const accountsCount = Number(countRow?.cnt ?? 0);
  const migRow = await env.DB.prepare('SELECT migrated_to_url FROM server_bootstrap WHERE id = 1')
    .first<{ migrated_to_url: string | null }>()
    .catch(ifMissing);
  return json({
    serverId: boot?.server_id ?? 'ngm-main',
    name: meta?.name ?? 'خادم VANTARA',
    avatarKey: meta?.avatarKey ?? null,
    joinPolicy: boot?.join_policy ?? 'owner_only',
    migratedToUrl: migRow?.migrated_to_url ?? null,
    accountsCount,
    limit: MAX_ACCOUNTS,
    spotsLeft: Math.max(0, MAX_ACCOUNTS - accountsCount),
    inviteValid,
  });
}

export async function resolveActiveMemberDevice(request: Request, env: Env): Promise<string | null> {
  const memberHeader = request.headers.get('x-vantara-server-member') ?? '';
  // Member tokens are generated as hex; the device ID may contain ':' (Android).
  const sep = memberHeader.lastIndexOf(':');
  if (sep <= 0) return null;
  const deviceId = memberHeader.slice(0, sep);
  const memberToken = memberHeader.slice(sep + 1);
  if (deviceId.length < 8 || !validSecret(memberToken)) return null;
  const hash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
  const row = await env.DB.prepare('SELECT status FROM server_memberships WHERE device_id = ? AND member_token_hash = ?')
    .bind(deviceId, hash)
    .first<{ status: string }>();
  return row?.status === 'ACTIVE' ? deviceId : null;
}

export async function bindMemberDeviceUser(env: Env, deviceId: string, userId: string): Promise<void> {
  await env.DB.batch([
    // الجهاز لصاحبه الأول: من فتح حسابه على جوال غيره مرة لا يصير الجوال له، وإلا أخرج المالك صاحب الجوال (أو نفسه) مع إنهاء عضوية الضيف
    env.DB.prepare(
      `UPDATE server_memberships SET user_id = ? WHERE device_id = ? AND status = 'ACTIVE'
         AND NOT EXISTS (SELECT 1 FROM trusted_devices t WHERE t.device_id = server_memberships.device_id AND t.user_id = server_memberships.user_id AND t.revoked_at IS NULL)`,
    ).bind(userId, deviceId),
    env.DB.prepare(`UPDATE server_bootstrap SET info_rev = info_rev + 1 WHERE id = 1`),
  ]).catch(() => {});
}

/** جهاز المالك الذي يدير منه الآن يبقى له، ولو سُجّل قديمًا باسم عضو فُتح حسابه عليه. */
export function keepOwnerDevice(env: Env, ownerUserId: string, ownerDeviceId: string, targetUserId: string) {
  return env.DB.prepare('UPDATE server_memberships SET user_id = ? WHERE device_id = ? AND user_id = ?').bind(ownerUserId, ownerDeviceId, targetUserId);
}

async function resolveMembershipStatus(request: Request, env: Env, claimsUserId: string | null): Promise<'ACTIVE' | 'PENDING' | 'ENDED' | 'NONE'> {
  if (claimsUserId) {
    const acc = await env.DB.prepare(`SELECT lifecycle, suspended_at FROM accounts WHERE user_id = ?`).bind(claimsUserId).first<{ lifecycle: string; suspended_at: number | null }>();
    return acc?.lifecycle === 'ACTIVE' && acc.suspended_at == null ? 'ACTIVE' : 'ENDED';
  }
  const memberHeader = request.headers.get('x-vantara-server-member') ?? '';
  // Member tokens are generated as hex; the device ID may contain ':' (Android).
  const sep = memberHeader.lastIndexOf(':');
  if (sep > 0) {
    const deviceId = memberHeader.slice(0, sep);
    const memberToken = memberHeader.slice(sep + 1);
    if (deviceId.length >= 8 && validSecret(memberToken)) {
      const hash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
      const row = await env.DB.prepare('SELECT status FROM server_memberships WHERE device_id = ? AND member_token_hash = ?')
        .bind(deviceId, hash)
        .first<{ status: string }>();
      if (row?.status === 'ACTIVE') return 'ACTIVE';
      if (row?.status === 'ENDED') return 'ENDED';
    }
  }
  return 'NONE';
}

export async function serverSnapshot(request: Request, env: Env, claimsUserId: string | null, now: number): Promise<Response> {
  // Fast-path: check membershipStatus + server_bootstrap.info_rev (2 PK lookups)
  // before loading the roster or majlis_meta; a member's 304 also reads the newest account/profile rev (one short table).
  const [membershipStatus, boot] = await Promise.all([
    resolveMembershipStatus(request, env, claimsUserId),
    env.DB.prepare('SELECT server_id, info_rev, join_policy FROM server_bootstrap WHERE id = 1').first<{ server_id: string; info_rev: number; join_policy: string }>().catch(ifMissing),
  ]);

  const infoRev = Number(boot?.info_rev ?? 1);
  // خادم قديم بلا server_bootstrap (لا info_rev يتغير): وقت تعديل هوية الخادم يدخل الوسم، وإلا لا يرى الأعضاء الاسم والصورة الجديدين أبدًا
  const identityStamp = boot ? '' : `:${(await env.DB.prepare('SELECT updated_at FROM server_profile WHERE id = 1').first<{ updated_at: number }>().catch(ifMissing))?.updated_at ?? 0}`;
  // قائمة الأعضاء وعددهم للعضو وحده: حذف حساب أو رجوعه أو تغيير اسم وصورة يرفع rev لا info_rev، فكان يبقى القديم معروضًا بـ304
  const roster = membershipStatus === 'ACTIVE'
    ? await env.DB.prepare('SELECT (SELECT MAX(rev) FROM accounts) AS a, (SELECT MAX(rev) FROM profiles) AS p').first<{ a: number | null; p: number | null }>()
    : null;
  const rosterStamp = roster ? `:${roster.a ?? 0}.${roster.p ?? 0}` : '';
  const etag = `W/"${infoRev}:${membershipStatus}${identityStamp}${rosterStamp}"`;
  const inm = request.headers.get('if-none-match');
  if (inm && inm === etag) {
    return new Response(null, { status: 304, headers: { etag } });
  }

  const [meta, countRow, migRow] = await Promise.all([
    readServerIdentity(env),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM accounts WHERE ${SEAT_SQL}`).first<{ cnt: number }>(),
    env.DB.prepare('SELECT migrated_to_url FROM server_bootstrap WHERE id = 1').first<{ migrated_to_url: string | null }>().catch(ifMissing),
  ]);
  const memberCount = Number(countRow?.cnt ?? 0);

  // Only ACTIVE members see authorized member display names & avatars!
  let members: Array<{ userId: string; displayName: string; avatarKey: string | null }> = [];
  if (membershipStatus === 'ACTIVE') {
    const rows = await env.DB.prepare(
      `SELECT a.user_id, COALESCE(p.display_name, a.username) AS display_name, p.avatar_key
         FROM accounts a LEFT JOIN profiles p USING (user_id)
        WHERE a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL
        ORDER BY a.created_at ASC
        LIMIT 10`,
    ).all<{ user_id: string; display_name: string; avatar_key: string | null }>();
    members = (rows.results ?? []).map((r) => ({
      userId: r.user_id,
      displayName: r.display_name,
      avatarKey: r.avatar_key ?? null,
    }));
  }

  return json(
    {
      serverId: boot?.server_id ?? 'ngm-main',
      name: meta?.name ?? 'خادم VANTARA',
      avatarKey: meta?.avatarKey ?? null,
      joinPolicy: boot?.join_policy ?? 'owner_only',
      migratedToUrl: migRow?.migrated_to_url ?? null,
      online: true,
      memberCount: membershipStatus === 'ACTIVE' ? memberCount : null,
      members,
      infoRev,
      membershipStatus,
      updatedAt: now,
    },
    { status: 200 },
    { etag },
  );
}

// ───────────────────────── 3. Membership Requests (Pending -> Approved/Rejected/Cancelled/Expired) ─────────────────────────

/** بصمة شبكة الطالب (لا العنوان نفسه)، وعناوين IPv6 لبيت واحد بصمة واحدة. null: خادم بلا Cloudflare. */
async function networkHash(request: Request, env: Env): Promise<string | null> {
  const ip = request.headers.get('cf-connecting-ip');
  if (!ip) return null;
  return hmacHex(env.VANTARA_DEVICE_PEPPER, `net:${ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip}`);
}

export async function createMembershipRequest(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'].trim() : '';
  const deviceCredential = body?.['deviceCredential'];
  const displayName = typeof body?.['displayName'] === 'string' ? body['displayName'].trim().replace(/\s+/g, ' ') : '';
  const avatarData = typeof body?.['avatarData'] === 'string' && body['avatarData'].length <= 2048 ? body['avatarData'] : null;
  const bio = boundedText(body?.['bio'], 160);
  const message = boundedText(body?.['message'], 280);
  const inviteToken = typeof body?.['inviteToken'] === 'string' ? body['inviteToken'] : '';
  // إثبات الجهاز شرط: هو ما يربط العضوية بصاحب الطلب الأصلي وحده
  if (deviceId.length < 8 || deviceId.length > 128 || !validSecret(deviceCredential) || !displayName || [...displayName].length > 32) {
    return json({ error: 'bad_request' }, { status: 400 });
  }
  const credentialHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, deviceCredential);

  const [boot, member, existing] = await Promise.all([
    env.DB.prepare('SELECT join_policy FROM server_bootstrap WHERE id = 1').first<{ join_policy: string }>().catch(ifMissing),
    env.DB.prepare(`SELECT status, credential_hash FROM server_memberships WHERE device_id = ?`).bind(deviceId).first<{ status: string; credential_hash: string | null }>(),
    env.DB.prepare(`SELECT request_id, credential_hash FROM membership_requests WHERE device_id = ? AND status = 'PENDING' AND expires_at > ?`)
      .bind(deviceId, now)
      .first<{ request_id: string; credential_hash: string | null }>(),
  ]);
  const active = member?.status === 'ACTIVE' ? member : null;
  if (active) {
    // الجهاز المقبول نفسه (ببرهانه) أضاع رمز عضويته، مثل انقطاع بعد تسليمه مرة واحدة: رمز جديد يبطل القديم.
    // عضوية قديمة بلا اعتماد محفوظ (المالك قبل ربطها عند التأسيس، وأعضاء ما قبل 0061) تُربط هنا بشرط أن يثبت
    // الجهاز نفسه باعتماد موثوق لحساب على هذا الخادم: لا يربطها من يعرف المعرّف وحده.
    const proven = active.credential_hash
      ? active.credential_hash === credentialHash
      : Boolean(await env.DB.prepare('SELECT 1 AS ok FROM trusted_devices WHERE device_id = ? AND credential_hash = ? AND revoked_at IS NULL LIMIT 1')
        .bind(deviceId, credentialHash)
        .first<{ ok: number }>());
    if (proven) {
      const memberToken = randomHex(24);
      await env.DB.prepare(
        `UPDATE server_memberships SET member_token_hash = ?, credential_hash = ?
          WHERE device_id = ? AND status = 'ACTIVE' AND (credential_hash = ? OR credential_hash IS NULL)`,
      )
        .bind(await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`), credentialHash, deviceId, credentialHash)
        .run();
      return json({ status: 'APPROVED', memberToken });
    }
    // غيره لا يستبدل عضوية قائمة بطلب جديد: من يعرف المعرّف وحده لا يأخذ عضوية غيره (identity-invariants.test.ts).
    // مالك الخادم الذي أضاع اعتماده يرجع بإثبات ملكيته من Cloudflare (/v1/server/recover-owner).
    return json({ error: 'already_member' }, { status: 409 });
  }
  // جهاز موثوق لحساب هنا من قبل العضويات (بلا صف عضوية قط) داخل أصلًا: يأخذ عضويته، ولا يصل المالك طلب من عضو قائم.
  // من أُخرج له صف ENDED أو ثقة ملغاة، فيمر بطلب عادي
  if (!member) {
    const memberToken = randomHex(24);
    const adopted = await env.DB.prepare(
      `INSERT OR IGNORE INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at, credential_hash, account_allowance)
       SELECT t.device_id, t.user_id, ?, 'ACTIVE', 'trusted_device', ?, NULL, t.credential_hash, 0
         FROM trusted_devices t JOIN accounts a ON a.user_id = t.user_id AND a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL
        WHERE t.device_id = ? AND t.credential_hash = ? AND t.revoked_at IS NULL
        ORDER BY t.last_used_at DESC LIMIT 1`,
    ).bind(await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`), now, deviceId, credentialHash).run();
    if ((adopted.meta.changes ?? 0) === 1) return json({ status: 'APPROVED', memberToken });
  }
  // جهاز يستعيد رمز عضويته بصمت (recoverOnly) لا يفتح طلب انضمام عند المالك؛ والسبب يُقال لصاحب الجهاز ببرهانه وحده
  if (body?.['recoverOnly'] === true) {
    return member?.status === 'ENDED' && member.credential_hash === credentialHash
      ? json({ error: 'membership_ended' }, { status: 403 })
      : json({ error: 'not_member' }, { status: 401 });
  }
  // «مقفول»: المالك أوقف الانضمام الجديد. العضو القائم (أعلاه) لا يتأثر
  if (boot?.join_policy === 'closed') return json({ error: 'join_closed' }, { status: 403 });
  // طلب معلّق لجهاز آخر بنفس المعرّف لا يُستبدل: من يعرف المعرّف وحده لا يأخذ طلب غيره
  if (existing && existing.credential_hash !== credentialHash) return json({ error: 'request_exists' }, { status: 409 });
  // الخادم الممتلئ لا يمنع الطلب: الراجع لحسابه لا يأخذ مقعدًا جديدًا. السقف يُفحص عند إنشاء الحساب.

  await env.DB.prepare(`UPDATE membership_requests SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= ?`).bind(now).run();
  const sourceHash = await networkHash(request, env);
  if (!existing) {
    const pendingCount = await env.DB.prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(source_hash = ?), 0) AS same FROM membership_requests WHERE status = 'PENDING'`)
      .bind(sourceHash).first<{ cnt: number; same: number }>();
    if (Number(pendingCount?.cnt ?? 0) >= MAX_PENDING_REQUESTS || Number(pendingCount?.same ?? 0) >= MAX_PENDING_PER_SOURCE) return json({ error: 'too_many_pending_requests' }, { status: 429 });
  }

  const requestId = existing?.request_id ?? crypto.randomUUID();
  const requestSecret = randomHex(24);
  const requestSecretHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `req:${requestSecret}`);
  const expiresAt = now + REQUEST_TTL_MS;
  if (existing) {
    await env.DB.prepare(
      `UPDATE membership_requests SET request_secret_hash = ?, display_name = ?, avatar_data = ?, bio = ?, message = ?, expires_at = ?
        WHERE request_id = ? AND status = 'PENDING' AND credential_hash = ?`,
    )
      .bind(requestSecretHash, displayName, avatarData, bio, message, expiresAt, requestId, credentialHash)
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO membership_requests (request_id, device_id, request_secret_hash, credential_hash, display_name, avatar_data, bio, message, status, created_at, expires_at, source_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`,
    )
      .bind(requestId, deviceId, requestSecretHash, credentialHash, displayName, avatarData, bio, message, now, expiresAt, sourceHash)
      .run();
  }

  // قبول فوري: يصح برابط دعوة سارٍ فقط، لا بعنوان الخادم وحده، ويستهلك استخدامًا منه
  // ومن أوقفه المالك أو أخرجه من قبل لا يرجع بالرابط وحده: طلبه ينتظر قرار المالك
  if ((boot?.join_policy ?? 'owner_only') === 'invite_auto' && !member && validSecret(inviteToken)) {
    const inviteHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `invite:${inviteToken}`);
    const consumed = await env.DB.prepare(
      `UPDATE server_invites SET uses = uses + 1
        WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ? AND uses < max_uses`,
    )
      .bind(inviteHash, now)
      .run();
    if ((consumed.meta.changes ?? 0) === 1) {
      const admitted = await admitMember(env, now, requestId, 'invite_auto');
      if (admitted.ok) return json({ status: 'APPROVED', requestId, requestSecret, memberToken: admitted.memberToken });
      // تعذّر القبول (سباق مع قرار المالك): يبقى الطلب كما هو، والاستخدام يُعاد
      await env.DB.prepare('UPDATE server_invites SET uses = uses - 1 WHERE token_hash = ? AND uses > 0').bind(inviteHash).run();
    }
  }

  return json({ status: 'PENDING', requestId, requestSecret, expiresAt });
}

function boundedText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
  return text ? [...text].slice(0, max).join('') : null;
}

type Admission = { ok: true; memberToken: string } | { ok: false; error: string };

/**
 * يقبل طلبًا معلّقًا: يُدخل **الجهاز** للخادم فقط، بإثبات الجهاز المسجّل في الطلب نفسه.
 * لا حساب يُنشأ ولا ثقة تُمنح لأي حساب: بعد القبول ينشئ العضو حسابه (واحد لكل قبول) أو يدخل حسابًا قائمًا من
 * القائمة بكلمة سره أو رمزه، وبلا رمز مباشرة مع تنبيه لصاحبه (قرار المالك، 5 ديسمبر 2026).
 */
async function admitMember(env: Env, now: number, requestId: string, approvedBy: string): Promise<Admission> {
  const memberToken = randomHex(24);
  const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
  // معاملة واحدة: عطل بين القبول وإنشاء العضوية كان يترك الطلب معلقًا للأبد، لا يراه المالك ولا يدخل صاحبه
  const mine = "request_id = ? AND status = 'ADMITTING' AND decided_by = ? AND decided_at = ?";
  const [claimed] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE membership_requests SET status = 'ADMITTING', decided_by = ?, decided_at = ?
        WHERE request_id = ? AND status = 'PENDING' AND expires_at > ? AND credential_hash IS NOT NULL`,
    ).bind(approvedBy, now, requestId, now),
    env.DB.prepare(
      `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at, credential_hash, account_allowance)
       SELECT device_id, NULL, ?, 'ACTIVE', ?, ?, NULL, credential_hash, 1 FROM membership_requests WHERE ${mine}
       ON CONFLICT(device_id) DO UPDATE SET user_id = NULL, member_token_hash = excluded.member_token_hash, status = 'ACTIVE',
         approved_by = excluded.approved_by, ended_at = NULL, credential_hash = excluded.credential_hash, account_allowance = 1`,
    ).bind(memberTokenHash, approvedBy, now, requestId, approvedBy, now),
    env.DB.prepare(`UPDATE membership_requests SET status = 'APPROVED', member_token_hash = ?, member_token_plain_once = ? WHERE ${mine}`)
      .bind(memberTokenHash, memberToken, requestId, approvedBy, now),
  ]);
  if ((claimed?.meta.changes ?? 0) !== 1) return { ok: false, error: 'already_processed' };
  await bumpInfoRev(env);
  return { ok: true, memberToken };
}

export async function cancelMembershipRequest(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const requestId = typeof body?.['requestId'] === 'string' ? body['requestId'] : '';
  const requestSecret = body?.['requestSecret'];
  if (!requestId || !validSecret(requestSecret)) return json({ error: 'bad_request' }, { status: 400 });
  const hash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `req:${requestSecret}`);
  const out = await env.DB.prepare(
    `UPDATE membership_requests SET status = 'CANCELLED' WHERE request_id = ? AND request_secret_hash = ? AND status = 'PENDING'`,
  )
    .bind(requestId, hash)
    .run();
  return json({ cancelled: (out.meta.changes ?? 0) === 1 });
}

export async function membershipRequestStatus(request: Request, env: Env, now: number): Promise<Response> {
  const url = new URL(request.url);
  const requestId = url.searchParams.get('requestId') ?? '';
  const requestSecret = request.headers.get('x-vantara-request-secret') ?? '';
  if (!requestId || !validSecret(requestSecret)) return json({ error: 'bad_request' }, { status: 400 });
  const hash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `req:${requestSecret}`);
  const row = await env.DB.prepare(
    `SELECT status, expires_at, member_token_plain_once, user_id FROM membership_requests WHERE request_id = ? AND request_secret_hash = ?`,
  )
    .bind(requestId, hash)
    .first<{ status: string; expires_at: number; member_token_plain_once: string | null; user_id: string | null }>();
  if (!row) return json({ error: 'not_found' }, { status: 404 });

  if (row.status === 'PENDING' && row.expires_at <= now) {
    await env.DB.prepare(`UPDATE membership_requests SET status = 'EXPIRED' WHERE request_id = ? AND status = 'PENDING'`).bind(requestId).run();
    return json({ status: 'EXPIRED' });
  }
  if (row.status === 'ADMITTING') return json({ status: 'PENDING' });
  if (row.status === 'APPROVED') {
    if (row.member_token_plain_once) {
      // memberToken يُسلَّم مرة واحدة ثم يُمسح نصه من القاعدة
      await env.DB.prepare('UPDATE membership_requests SET member_token_plain_once = NULL WHERE request_id = ?').bind(requestId).run();
      return json({ status: 'APPROVED', userId: row.user_id, memberToken: row.member_token_plain_once });
    }
    return json({ status: 'APPROVED', userId: row.user_id });
  }
  return json({ status: row.status });
}

export async function listPendingMembershipRequests(env: Env, userId: string, now: number): Promise<Response> {
  // ONLY the server owner may view pending join requests, regardless of joinPolicy!
  if (!(await isOwner(env, userId))) {
    return json({ error: 'forbidden' }, { status: 403 });
  }
  await env.DB.prepare(`UPDATE membership_requests SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= ?`).bind(now).run();
  const rows = await env.DB.prepare(
    `SELECT request_id, display_name, avatar_data, bio, message, created_at, expires_at
       FROM membership_requests WHERE status = 'PENDING' ORDER BY created_at ASC`,
  ).all<{ request_id: string; display_name: string; avatar_data: string | null; bio: string | null; message: string | null; created_at: number; expires_at: number }>();
  return json({ requests: rows.results ?? [] });
}

export async function decideMembershipRequest(request: Request, env: Env, deciderUserId: string, now: number): Promise<Response> {
  // ONLY the server owner may approve or reject pending join requests, regardless of joinPolicy!
  if (!(await isOwner(env, deciderUserId))) {
    return json({ error: 'forbidden' }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const requestId = typeof body?.['requestId'] === 'string' ? body['requestId'] : '';
  const decision = body?.['decision'];
  if (!requestId || (decision !== 'approve' && decision !== 'reject')) {
    return json({ error: 'bad_request' }, { status: 400 });
  }

  if (decision === 'reject') {
    const out = await env.DB.prepare(
      `UPDATE membership_requests SET status = 'REJECTED', decided_by = ?, decided_at = ?
        WHERE request_id = ? AND status = 'PENDING' AND expires_at > ?`,
    )
      .bind(deciderUserId, now, requestId, now)
      .run();
    if ((out.meta.changes ?? 0) !== 1) return json({ error: 'already_processed' }, { status: 409 });
    return json({ ok: true, status: 'REJECTED' });
  }

  const admitted = await admitMember(env, now, requestId, deciderUserId);
  if (!admitted.ok) {
    return json({ error: admitted.error }, { status: 409 });
  }
  return json({ ok: true, status: 'APPROVED' });
}

// ───────────────────────── 4. Multi-Device Kick / End Membership (All Devices Revoked!) ─────────────────────────

export async function endMemberMembership(
  request: Request,
  env: Env,
  ownerUserId: string,
  now: number,
  ownerDeviceId = '',
): Promise<Response> {
  if (!(await isOwner(env, ownerUserId))) return json({ error: 'forbidden' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const targetUserId = typeof body?.['userId'] === 'string' ? body['userId'] : '';
  if (!targetUserId || targetUserId === ownerUserId) return json({ error: 'bad_request' }, { status: 400 });

  const target = await env.DB.prepare('SELECT user_id FROM accounts WHERE user_id = ?').bind(targetUserId).first<{ user_id: string }>();
  if (!target) return json({ error: 'unknown_account' }, { status: 404 });

  // Atomic multi-device revocation:
  // 1) Account → PENDING_DELETE (purged after the owner's 1-hour grace) + bump rev
  // 2) End ALL server_memberships bound to this userId or exclusively to their devices
  // 3) Reject any pending membership_requests from their exclusive devices
  // 4) Revoke ALL trusted_devices rows for this member across all phones/desktops,
  //    plus other rows on devices that belong exclusively to this member (never the owner's
  //    own device or another active member's device, and never via already-revoked history)
  // 5) Delete ALL notify_devices rows for this member
  // 6) Revoke ALL trust_relationships & trust_recovery_codes involving this member
  // الرقم والتغيير في معاملة واحدة: من يسحب بينهما كان يتجاوز الرقم ولا يصله خروج العضو أبدًا
  await commitAtNextRevision(env, now, [], (rev) => [
    keepOwnerDevice(env, ownerUserId, ownerDeviceId, targetUserId),
    // الحساب يُحذف بعد ساعة كأي حذف من المالك (يتراجع عنه بـ/v1/admin/undelete)، والأجهزة تُفصل فورًا
    env.DB.prepare(
      `UPDATE accounts SET lifecycle = 'PENDING_DELETE', delete_requested_at = ?, delete_requested_by = ?, purge_after = ?, rev = ?
        WHERE user_id = ? AND lifecycle IN ('ACTIVE', 'ARCHIVED')`,
    ).bind(now, ownerUserId, now + OWNER_DELETE_GRACE_MS + DELETE_NETWORK_ALLOWANCE_MS, rev, targetUserId),
    env.DB.prepare(
      `UPDATE server_memberships SET status = 'ENDED', ended_at = ?
        WHERE user_id = ?
           OR (device_id != ? AND device_id IN (
             SELECT device_id FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL
             EXCEPT
             SELECT device_id FROM trusted_devices WHERE user_id != ? AND revoked_at IS NULL
           ))`,
    ).bind(now, targetUserId, ownerDeviceId, targetUserId, targetUserId),
    env.DB.prepare(
      `UPDATE membership_requests SET status = 'REJECTED', decided_by = ?, decided_at = ?
        WHERE status = 'PENDING'
          AND device_id != ?
          AND device_id IN (
            SELECT device_id FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL
            EXCEPT
            SELECT device_id FROM server_memberships WHERE user_id IS NOT NULL AND user_id != ? AND status = 'ACTIVE'
          )`,
    ).bind(ownerUserId, now, ownerDeviceId, targetUserId, targetUserId),
    // كل باب على أجهزة العضو الفعلية (لا جهاز المالك ولا جهاز عضو آخر نشط ولا صفوف ملغاة قديمًا)
    env.DB.prepare(
      `UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL
        WHERE revoked_at IS NULL
          AND (
            user_id = ?
            OR (
              device_id != ?
              AND device_id IN (SELECT device_id FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL)
              AND device_id NOT IN (SELECT device_id FROM server_memberships WHERE user_id IS NOT NULL AND user_id != ? AND status = 'ACTIVE')
            )
          )`,
    ).bind(now, targetUserId, ownerDeviceId, targetUserId, targetUserId),
    env.DB.prepare(`DELETE FROM notify_devices WHERE user_id = ?`).bind(targetUserId),
    env.DB.prepare(`UPDATE trust_relationships SET revoked_at = ? WHERE (owner_user_id = ? OR trusted_user_id = ?) AND revoked_at IS NULL`).bind(now, targetUserId, targetUserId),
    env.DB.prepare(`UPDATE trust_recovery_codes SET revoked_at = ? WHERE owner_user_id = ? AND revoked_at IS NULL`).bind(now, targetUserId),
    env.DB.prepare(`UPDATE trust_recovery_codes SET revoked_at = ? WHERE issued_by_user_id = ? AND revoked_at IS NULL`).bind(now, targetUserId),
    env.DB.prepare(`UPDATE server_bootstrap SET info_rev = info_rev + 1 WHERE id = 1`),
  ]);

  return json({ ok: true, ended: true, userId: targetUserId });
}

// ───────────────────────── 5. Dual Independent Password Auth ─────────────────────────

export async function hasPassword(env: Env, userId: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT 1 AS ok FROM account_passwords WHERE user_id = ?').bind(userId).first<{ ok: number }>();
  return Boolean(row);
}

export async function verifyPassword(
  env: Env,
  userId: string,
  password: unknown,
  now: number,
): Promise<{ ok: true } | { ok: false; error: 'password_required' | 'password_wrong' | 'password_locked'; retryAt?: number }> {
  const row = await env.DB.prepare('SELECT password_hash, salt, iterations, failed, locked_until FROM account_passwords WHERE user_id = ?')
    .bind(userId)
    .first<{ password_hash: string; salt: string; iterations: number; failed: number; locked_until: number }>();
  if (!row) return { ok: true };
  if (row.locked_until > now) return { ok: false, error: 'password_locked', retryAt: row.locked_until };
  if (typeof password !== 'string' || password.length === 0) return { ok: false, error: 'password_required' };

  const computed = await pbkdf2Hex(password, row.salt, env.VANTARA_DEVICE_PEPPER, row.iterations);
  // مثل PIN (#323): العدّ والقفل ذريّان في SQL، وكل خطوة مشروطة بأن القفل لم يُضرب في الأثناء. القراءة ثم
  // كتابة failed+1 من الذاكرة كانت تجعل المحاولات المتوازية تُحسب واحدة، فلا يُقفل الحساب أبدًا.
  const locked = async () => {
    const latest = await env.DB.prepare('SELECT locked_until FROM account_passwords WHERE user_id = ?').bind(userId).first<{ locked_until: number }>();
    return { ok: false as const, error: 'password_locked' as const, retryAt: latest?.locked_until ?? now };
  };
  if (sameConstantTime(computed, row.password_hash)) {
    if (row.failed > 0 || row.locked_until > 0) {
      const reset = await env.DB.prepare('UPDATE account_passwords SET failed = 0, locked_until = 0 WHERE user_id = ? AND locked_until <= ?')
        .bind(userId, now).run();
      if (!reset.meta?.changes) return locked();
    } else {
      const still = await env.DB.prepare('SELECT locked_until FROM account_passwords WHERE user_id = ?').bind(userId).first<{ locked_until: number }>();
      if (still && still.locked_until > now) return locked();
    }
    return { ok: true };
  }
  // كل خامس خطأ يقفل: دقيقة ثم يتضاعف حتى ساعة (نفس القاعدة السابقة)
  const counted = await env.DB.prepare(
    `UPDATE account_passwords SET failed = failed + 1,
       locked_until = CASE WHEN (failed + 1) % 5 = 0 THEN ? + MIN(3600000, 60000 * (1 << ((failed + 1) / 5 - 1))) ELSE locked_until END
     WHERE user_id = ? AND locked_until <= ? RETURNING failed, locked_until`,
  ).bind(now, userId, now).first<{ failed: number; locked_until: number }>();
  if (!counted) return locked();
  return counted.locked_until > now ? { ok: false, error: 'password_locked', retryAt: counted.locked_until } : { ok: false, error: 'password_wrong' };
}

/** المقارنة وحدها بلا عدّاد الحساب، لمن يحدّ محاولاته بنفسه (owner-return.ts). */
export async function matchesPassword(env: Env, userId: string, password: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT password_hash, salt, iterations FROM account_passwords WHERE user_id = ?')
    .bind(userId).first<{ password_hash: string; salt: string; iterations: number }>();
  return Boolean(row) && sameConstantTime(await pbkdf2Hex(password, row!.salt, env.VANTARA_DEVICE_PEPPER, row!.iterations), row!.password_hash);
}

/**
 * كلمة السر تثبت صاحب الحساب على جهاز جديد، وPIN قفل شاشة اختيار الحساب:
 * - وضعها أو تغييرها لا يُخرج أحدًا (قرار المالك، 30 ديسمبر 2026: لا يخرج جهاز إلا بقرار صريح). `signOutOthers: true`
 *   يُخرج البقية معها. كانت تُخرجهم كلهم، فيجد صاحب الحساب جهازه الآخر «غير معتمد».
 * - نسيها: من جهاز موثوق (هذه جلسته) PIN الحساب يكفي لكلمة جديدة. من جهاز جديد لا يكفي PIN وحده.
 */
export async function updatePassword(
  request: Request, env: Env, claims: { userId: string; deviceId: string }, now: number, { deferRevocation = false } = {},
): Promise<Response> {
  const { userId } = claims;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.['action'];
  const existing = await hasPassword(env, userId);
  // جهاز المالك الذي لم يثبت كلمة المرور لا يبدّلها بالـPIN: كان يصير بها مديرًا، فلا يبقى لكلمة المرور معنى
  const unproven = Boolean(await env.DB.prepare(
    `SELECT 1 AS ok FROM trusted_devices t JOIN accounts a ON a.user_id = t.user_id AND a.badge = 'owner'
      WHERE t.device_id = ? AND t.user_id = ? AND t.owner_proof_due IS NOT NULL`,
  ).bind(claims.deviceId, userId).first<{ ok: number }>());
  const forgotWithPin = existing && !unproven && action === 'set' && body?.['currentPassword'] === undefined && body?.['pin'] !== undefined && (await pinOf(env, userId));
  if (forgotWithPin) {
    const pinCheck = await checkPin(env, userId, body?.['pin'], now);
    if (!pinCheck.ok) return json(pinCheck, { status: pinCheck.error === 'pin_locked' ? 429 : 401 });
  } else if (existing) {
    const check = await verifyPassword(env, userId, body?.['currentPassword'], now);
    if (!check.ok) return json(check, { status: check.error === 'password_locked' ? 429 : 401 });
  } else if (await pinOf(env, userId)) {
    const pinCheck = await checkPin(env, userId, body?.['pin'], now);
    if (!pinCheck.ok) return json(pinCheck, { status: pinCheck.error === 'pin_locked' ? 429 : 401 });
  }
  if (action === 'remove') {
    await env.DB.prepare('DELETE FROM account_passwords WHERE user_id = ?').bind(userId).run();
    return json({ ok: true, hasPassword: false });
  }
  if (action !== 'set') return json({ error: 'bad_request' }, { status: 400 });
  const newPassword = body?.['password'];
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
    return json({ error: 'bad_password' }, { status: 400 });
  }
  const signOutOthers = body?.['signOutOthers'] === true;
  const revokeNow = signOutOthers && !deferRevocation ? 1 : 0;
  const salt = randomHex(16);
  const hash = await pbkdf2Hex(newPassword, salt, env.VANTARA_DEVICE_PEPPER, PBKDF2_ITERATIONS);
  const revoked = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO account_passwords (user_id, password_hash, salt, iterations, failed, locked_until, updated_at)
       VALUES (?, ?, ?, ?, 0, 0, ?)
       ON CONFLICT(user_id) DO UPDATE SET password_hash = excluded.password_hash, salt = excluded.salt,
         iterations = excluded.iterations, failed = 0, locked_until = 0, updated_at = excluded.updated_at`,
    ).bind(userId, hash, salt, PBKDF2_ITERATIONS, now),
    // إخراج البقية بطلب صريح، في الدفعة نفسها. من جهاز جديد على الحساب يتأجل حتى تنتهي مهلة «لست أنا» (security-events.ts)
    env.DB.prepare(`UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL WHERE user_id = ? AND device_id != ? AND revoked_at IS NULL AND ? = 1`)
      .bind(now, userId, claims.deviceId, revokeNow),
    env.DB.prepare(`DELETE FROM notify_devices WHERE user_id = ? AND (device_id IS NULL OR device_id != ?) AND ? = 1`)
      .bind(userId, claims.deviceId, revokeNow),
    // من وضعها أثبتها (owner-proof.ts). والتغيير لا يسأل من أثبت من قبل؛ أول كلمة مرور تسأل البقية مرة عند الإدارة
    env.DB.prepare('UPDATE trusted_devices SET owner_proof_due = CASE WHEN device_id = ? THEN NULL WHEN ? = 1 THEN owner_proof_due ELSE 1 END WHERE user_id = ?')
      .bind(claims.deviceId, existing ? 1 : 0, userId),
    reopenOwnerReturn(env, userId),
  ]);
  return json({ ok: true, hasPassword: true, signedOutDevices: revoked[1]?.meta?.changes ?? 0, signOutOthers });
}

// ───────────────────────── 6. VANTARA Trust (Decoupled from Server Owner!) ─────────────────────────

/** خمسة تخمينات خاطئة على حساب تحرق رموزه المعلّقة (العدّاد في القاعدة، لكل حساب: migrations/0062). */
const MAX_RECOVERY_GUESSES = 5;

export async function listTrust(env: Env, userId: string): Promise<Response> {
  const [iTrust, trustMe] = await Promise.all([
    env.DB.prepare(
      `SELECT t.trusted_user_id AS userId, a.username, COALESCE(p.display_name, a.username) AS displayName, p.avatar_key AS avatarKey, t.created_at AS createdAt
         FROM trust_relationships t
         JOIN accounts a ON a.user_id = t.trusted_user_id
         LEFT JOIN profiles p ON p.user_id = t.trusted_user_id
        WHERE t.owner_user_id = ? AND t.revoked_at IS NULL AND a.lifecycle = 'ACTIVE'`,
    )
      .bind(userId)
      .all(),
    env.DB.prepare(
      `SELECT t.owner_user_id AS userId, a.username, COALESCE(p.display_name, a.username) AS displayName, p.avatar_key AS avatarKey, t.created_at AS createdAt
         FROM trust_relationships t
         JOIN accounts a ON a.user_id = t.owner_user_id
         LEFT JOIN profiles p ON p.user_id = t.owner_user_id
        WHERE t.trusted_user_id = ? AND t.revoked_at IS NULL AND a.lifecycle = 'ACTIVE'`,
    )
      .bind(userId)
      .all(),
  ]);
  return json({
    trustedByMe: iTrust.results ?? [],
    trustingMe: trustMe.results ?? [],
  });
}

export async function addTrustedMember(request: Request, env: Env, ownerUserId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const trustedUserId = typeof body?.['trustedUserId'] === 'string' ? body['trustedUserId'] : '';
  if (!trustedUserId || trustedUserId === ownerUserId) return json({ error: 'bad_request' }, { status: 400 });

  // Sensitive action: verify owner's password (if set) or PIN (if set)
  if (await hasPassword(env, ownerUserId)) {
    const check = await verifyPassword(env, ownerUserId, body?.['password'], now);
    if (!check.ok) return json(check, { status: check.error === 'password_locked' ? 429 : 401 });
  } else if (await pinOf(env, ownerUserId)) {
    const check = await checkPin(env, ownerUserId, body?.['pin'], now);
    if (!check.ok) return json(check, { status: check.error === 'pin_locked' ? 429 : 401 });
  }

  const member = await env.DB.prepare(`SELECT 1 AS ok FROM accounts WHERE user_id = ? AND lifecycle = 'ACTIVE'`).bind(trustedUserId).first<{ ok: number }>();
  if (!member) return json({ error: 'unknown_account' }, { status: 404 });

  await env.DB.prepare(
    `INSERT INTO trust_relationships (owner_user_id, trusted_user_id, created_at, revoked_at)
     VALUES (?, ?, ?, NULL)
     ON CONFLICT(owner_user_id, trusted_user_id) DO UPDATE SET created_at = excluded.created_at, revoked_at = NULL`,
  )
    .bind(ownerUserId, trustedUserId, now)
    .run();
  return json({ ok: true, trustedUserId });
}

export async function removeTrustedMember(request: Request, env: Env, ownerUserId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const trustedUserId = typeof body?.['trustedUserId'] === 'string' ? body['trustedUserId'] : '';
  if (!trustedUserId) return json({ error: 'bad_request' }, { status: 400 });

  // Revoking trust IMMEDIATELY invalidates all pending recovery codes issued by that trustee!
  await env.DB.batch([
    env.DB.prepare(`UPDATE trust_relationships SET revoked_at = ? WHERE owner_user_id = ? AND trusted_user_id = ?`).bind(now, ownerUserId, trustedUserId),
    env.DB.prepare(
      `UPDATE trust_recovery_codes SET revoked_at = ?
        WHERE owner_user_id = ? AND issued_by_user_id = ? AND consumed_at IS NULL AND revoked_at IS NULL`,
    ).bind(now, ownerUserId, trustedUserId),
  ]);
  return json({ ok: true, revoked: true });
}

export async function issueTrustRecoveryCode(request: Request, env: Env, trusteeUserId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const ownerUserId = typeof body?.['ownerUserId'] === 'string' ? body['ownerUserId'] : '';
  if (!ownerUserId || ownerUserId === trusteeUserId) return json({ error: 'bad_request' }, { status: 400 });

  // Strictly check explicit trust relationship — server owner badge has ZERO implicit access!
  const rel = await env.DB.prepare(
    `SELECT 1 AS ok FROM trust_relationships WHERE owner_user_id = ? AND trusted_user_id = ? AND revoked_at IS NULL`,
  )
    .bind(ownerUserId, trusteeUserId)
    .first<{ ok: number }>();
  if (!rel) return json({ error: 'not_trusted' }, { status: 403 });

  // Require re-authentication of the trustee before issuing a recovery code
  if (await hasPassword(env, trusteeUserId)) {
    const check = await verifyPassword(env, trusteeUserId, body?.['password'], now);
    if (!check.ok) return json(check, { status: check.error === 'password_locked' ? 429 : 401 });
  } else if (await pinOf(env, trusteeUserId)) {
    const check = await checkPin(env, trusteeUserId, body?.['pin'], now);
    if (!check.ok) return json(check, { status: check.error === 'pin_locked' ? 429 : 401 });
  }

  const code = randomRecoveryCode();
  const codeHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `trust:${ownerUserId}:${code}`);
  const expiresAt = now + RECOVERY_CODE_TTL_MS;
  await env.DB.prepare(
    `INSERT INTO trust_recovery_codes (code_id, owner_user_id, issued_by_user_id, code_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), ownerUserId, trusteeUserId, codeHash, expiresAt, now)
    .run();

  return json({ ok: true, code, expiresAt });
}

export async function consumeTrustRecoveryCode(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const username = normalizeUsername(body?.['username']);
  const code = typeof body?.['code'] === 'string' ? body['code'].trim().toUpperCase() : '';
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'].trim() : '';
  const deviceCredential = body?.['deviceCredential'];
  if (!username || !code || deviceId.length < 8 || !validSecret(deviceCredential)) {
    return json({ error: 'bad_request' }, { status: 400 });
  }

  const invalid = () => json({ error: 'recovery_invalid' }, { status: 401 });
  // المالك وحده يقرر من يدخل خادمه: الرمز يعيد صاحب الحساب إلى حسابه على جهاز قبله المالك، ولا يُدخل جهازًا للخادم.
  // يُفحص قبل استهلاك الرمز، فمن لم يُقبل بعد لا يضيّع رمز صديقه.
  const credentialHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, deviceCredential);
  const member = await env.DB.prepare(
    `SELECT credential_hash FROM server_memberships WHERE device_id = ? AND status = 'ACTIVE'`,
  ).bind(deviceId).first<{ credential_hash: string | null }>();
  let memberOk = Boolean(member && member.credential_hash !== null && member.credential_hash === credentialHash);
  if (member && member.credential_hash === null) {
    const trusted = await env.DB.prepare(
      'SELECT 1 AS ok FROM trusted_devices WHERE device_id = ? AND credential_hash = ? AND revoked_at IS NULL LIMIT 1',
    ).bind(deviceId, credentialHash).first<{ ok: number }>();
    memberOk = Boolean(trusted);
  }
  if (!memberOk) {
    return json({ error: 'not_member' }, { status: 403 });
  }
  const account = await env.DB.prepare(
    `SELECT a.user_id, a.username, COALESCE(p.display_name, a.username) AS display_name
       FROM accounts a LEFT JOIN profiles p USING (user_id)
      WHERE a.username = ? AND a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL`,
  )
    .bind(username)
    .first<{ user_id: string; username: string; display_name: string }>();
  if (!account) return invalid();

  const codeHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `trust:${account.user_id}:${code}`);
  const consumed = await env.DB.prepare(
    `UPDATE trust_recovery_codes SET consumed_at = ?
      WHERE owner_user_id = ? AND code_hash = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
  )
    .bind(now, account.user_id, codeHash, now)
    .run();
  if ((consumed.meta.changes ?? 0) !== 1) {
    // كل خطأ يُعدّ على كل رموز الحساب المعلّقة (لا على الجهاز المُدّعى)، وما بلغ الحد يُحرق
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE trust_recovery_codes SET failed = failed + 1
          WHERE owner_user_id = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
      ).bind(account.user_id, now),
      env.DB.prepare(
        `UPDATE trust_recovery_codes SET revoked_at = ?
          WHERE owner_user_id = ? AND consumed_at IS NULL AND revoked_at IS NULL AND failed >= ?`,
      ).bind(now, account.user_id, MAX_RECOVERY_GUESSES),
    ]);
    return invalid();
  }

  // Trust the recovering device, revoke all other old devices, and clear forgotten password/PIN so owner can set new ones
  const memberToken = randomHex(24);
  const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL
        WHERE user_id = ? AND device_id != ? AND revoked_at IS NULL`,
    ).bind(now, account.user_id, deviceId),
    env.DB.prepare(
      `DELETE FROM notify_devices WHERE user_id = ? AND (device_id IS NULL OR device_id != ?)`,
    ).bind(account.user_id, deviceId),
    env.DB.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(device_id, user_id) DO UPDATE SET credential_hash = excluded.credential_hash, last_used_at = excluded.last_used_at, revoked_at = NULL,
         pin_grant_hash = NULL`,
    ).bind(deviceId, account.user_id, credentialHash, now, now),
    env.DB.prepare(
      // عضوية هذا الجهاز (قبلها المالك) تُربط بالحساب المسترد، ورمز عضوية جديد له؛ لا عضوية تُنشأ هنا
      `UPDATE server_memberships SET user_id = ?, member_token_hash = ?, credential_hash = ?
        WHERE device_id = ? AND status = 'ACTIVE'`,
    ).bind(account.user_id, memberTokenHash, credentialHash, deviceId),
    env.DB.prepare('DELETE FROM account_passwords WHERE user_id = ?').bind(account.user_id),
    env.DB.prepare('DELETE FROM account_pins WHERE user_id = ?').bind(account.user_id),
    env.DB.prepare(
      `UPDATE trust_recovery_codes SET revoked_at = ?
        WHERE owner_user_id = ? AND consumed_at IS NULL AND revoked_at IS NULL`,
    ).bind(now, account.user_id),
  ]);

  const token = await mintIdentityToken({ userId: account.user_id, deviceId }, env.VANTARA_IDENTITY_SECRET, now);
  return json({
    recovered: true,
    token,
    memberToken,
    user: { userId: account.user_id, username: account.username, displayName: account.display_name, pinDigits: null, hasPassword: false },
  });
}

// ───────────────────── إدارة الخادم للمالك (التعديل، الدعوات، الترحيل الآمن) ─────────────────────

function normalizeMigrationUrl(raw: unknown): string | null {
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.trim());
    const local = u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname);
    if ((u.protocol !== 'https:' && !local) || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export async function updateServerMeta(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, userId))) return json({ error: 'forbidden' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: 'bad_request' }, { status: 400 });

  const currentMeta = await readServerIdentity(env);
  const currentBoot = await env.DB.prepare(`SELECT join_policy FROM server_bootstrap WHERE id = 1`)
    .first<{ join_policy: string }>()
    .catch(ifMissing);

  const nextName = typeof body['name'] === 'string' && body['name'].trim().length >= 1
    ? [...body['name'].trim()].slice(0, 40).join('')
    : (currentMeta?.name ?? 'خادم VANTARA');
  const hasAvatarField = Object.prototype.hasOwnProperty.call(body, 'avatarKey');
  const nextAvatar = hasAvatarField
    ? sanitizeAvatarUrl(body['avatarKey'])
    : (currentMeta?.avatarKey ?? null);
  // صورة غير مقبولة لا تمسح الصورة الحالية بصمت: الحذف بـnull صريح
  if (hasAvatarField && nextAvatar === null && body['avatarKey'] !== null && body['avatarKey'] !== '') return json({ error: 'invalid_avatar' }, { status: 400 });
  const nextJoinPolicy = body['joinPolicy'] === 'invite_auto' || body['joinPolicy'] === 'owner_only' || body['joinPolicy'] === 'closed'
    ? body['joinPolicy']
    : (currentBoot?.join_policy ?? 'owner_only');
  const hasMigratedField = Object.prototype.hasOwnProperty.call(body, 'migratedToUrl');
  const rawMigrated = body['migratedToUrl'];
  let nextMigratedUrl: string | null | undefined = undefined;
  if (hasMigratedField) {
    if (rawMigrated === null || (typeof rawMigrated === 'string' && !rawMigrated.trim())) {
      nextMigratedUrl = null;
    } else {
      const normalized = normalizeMigrationUrl(rawMigrated);
      if (!normalized) return json({ error: 'invalid_migration_url' }, { status: 400 });
      nextMigratedUrl = normalized;
    }
  }

  // هوية الخادم وحدها: المجلس له اسمه وصورته (0062). لا تمر بالمزامنة، فلا رفع لـ sync_state.rev
  const stmts = [
    env.DB.prepare(
      `INSERT INTO server_profile (id, name, avatar_key, updated_by, updated_at) VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar_key = excluded.avatar_key, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).bind(nextName, nextAvatar, userId, now),
    env.DB.prepare(`UPDATE server_bootstrap SET join_policy = ?, info_rev = info_rev + 1 WHERE id = 1`).bind(nextJoinPolicy),
  ];
  // في الدفعة نفسها: عنوان الانتقال لا يفشل بصمت ويُقال للمالك «حُفظ»
  if (nextMigratedUrl !== undefined) stmts.push(env.DB.prepare('UPDATE server_bootstrap SET migrated_to_url = ? WHERE id = 1').bind(nextMigratedUrl));
  await env.DB.batch(stmts);

  return json({
    ok: true,
    name: nextName,
    avatarKey: nextAvatar,
    joinPolicy: nextJoinPolicy,
    ...(nextMigratedUrl !== undefined ? { migratedToUrl: nextMigratedUrl } : {}),
  });
}

export async function listServerInvites(env: Env, userId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, userId))) return json({ error: 'forbidden' }, { status: 403 });
  const rows = await env.DB.prepare(
    `SELECT invite_id, max_uses, uses, expires_at, created_at
       FROM server_invites
      WHERE revoked_at IS NULL AND expires_at > ? AND uses < max_uses
      ORDER BY created_at DESC
      LIMIT 200`,
  )
    .bind(now)
    .all<{ invite_id: string; max_uses: number; uses: number; expires_at: number; created_at: number }>();
  return json({ invites: rows.results ?? [] });
}

export async function createServerInvite(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, userId))) return json({ error: 'forbidden' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const maxUses = Math.max(1, Math.min(20, Math.floor(Number(body?.['maxUses'])) || 5));
  const ttlHours = Math.max(1, Math.min(24 * 30, Number(body?.['expiresInHours']) || 24 * 7));
  const expiresAt = now + ttlHours * 60 * 60 * 1000;
  const inviteId = crypto.randomUUID();
  const token = randomHex(18);
  const tokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `invite:${token}`);

  await env.DB.prepare(
    `INSERT INTO server_invites (invite_id, token_hash, created_by, max_uses, uses, expires_at, revoked_at, created_at)
     VALUES (?, ?, ?, ?, 0, ?, NULL, ?)`,
  )
    .bind(inviteId, tokenHash, userId, maxUses, expiresAt, now)
    .run();

  return json({ ok: true, inviteId, token, maxUses, expiresAt });
}

export async function revokeServerInvite(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, userId))) return json({ error: 'forbidden' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const inviteId = typeof body?.['inviteId'] === 'string' ? body['inviteId'].trim() : '';
  if (!inviteId) return json({ error: 'bad_request' }, { status: 400 });
  await env.DB.prepare(`UPDATE server_invites SET revoked_at = ? WHERE invite_id = ?`).bind(now, inviteId).run();
  return json({ ok: true, revoked: true });
}

