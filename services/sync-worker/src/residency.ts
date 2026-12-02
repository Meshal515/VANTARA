/**
 * VANTARA — Personal Server Bootstrap (Anti-Takeover), Server Snapshot (ETag),
 * Multi-Device Membership & Kick Revocation, Dual Password Auth, and VANTARA Trust.
 */

import { mintIdentityToken } from '@vantara/domain';
import { checkPin, MAX_ACCOUNTS, normalizeUsername, pinOf } from './accounts.ts';
import type { Env } from './types.ts';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };
const REQUEST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RECOVERY_CODE_TTL_MS = 15 * 60 * 1000;
const MAX_PENDING_REQUESTS = 20;
const PBKDF2_ITERATIONS = 100_000;

function json(body: unknown, init: ResponseInit = {}, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { ...JSON_HEADERS, ...extra, ...(init.headers ?? {}) },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes = 24): string {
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

async function hmacHex(secret: string, message: string): Promise<string> {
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

function validSecret(value: unknown, min = 16, max = 512): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

async function isOwner(env: Env, userId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM accounts WHERE user_id = ? AND badge = 'owner' AND lifecycle = 'ACTIVE' AND suspended_at IS NULL`,
  )
    .bind(userId)
    .first<{ ok: number }>();
  return Boolean(row);
}

function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  if (trimmed.startsWith('/v1/media/') || trimmed.startsWith('/avatars/')) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href;
  } catch {}
  return null;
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
      `INSERT INTO majlis_meta (id, name, avatar_key, updated_at, rev)
       VALUES ('main', ?, ?, ?, 1)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar_key = excluded.avatar_key, updated_at = excluded.updated_at, rev = 1`,
    ).bind(serverName, serverAvatar, now),
    env.DB.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`,
    ).bind(deviceId, ownerUserId, credentialHash, now, now),
    env.DB.prepare(
      `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at)
       VALUES (?, ?, ?, 'ACTIVE', ?, ?, NULL)`,
    ).bind(deviceId, ownerUserId, memberTokenHash, ownerUserId, now),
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

// ───────────────────────── 2. Prejoin & Hourly Server Snapshot (ETag) ─────────────────────────

export async function serverPrejoin(request: Request, env: Env, now: number): Promise<Response> {
  const url = new URL(request.url);
  const invite = url.searchParams.get('invite') ?? '';
  const [meta, boot, countRow] = await Promise.all([
    env.DB.prepare(`SELECT name, avatar_key FROM majlis_meta WHERE id = 'main'`).first<{ name: string | null; avatar_key: string | null }>().catch(() => null),
    env.DB.prepare('SELECT server_id, join_policy FROM server_bootstrap WHERE id = 1').first<{ server_id: string; join_policy: string }>().catch(() => null),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM accounts WHERE lifecycle != 'DELETED'`).first<{ cnt: number }>(),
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
    .catch(() => null);
  return json({
    serverId: boot?.server_id ?? 'ngm-main',
    name: meta?.name ?? 'خادم VANTARA',
    avatarKey: meta?.avatar_key ?? null,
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
  const sep = memberHeader.indexOf(':');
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
    env.DB.prepare(`UPDATE server_memberships SET user_id = ? WHERE device_id = ? AND status = 'ACTIVE'`).bind(userId, deviceId),
    env.DB.prepare(`UPDATE server_bootstrap SET info_rev = info_rev + 1 WHERE id = 1`),
  ]).catch(() => {});
}

async function resolveMembershipStatus(request: Request, env: Env, claimsUserId: string | null): Promise<'ACTIVE' | 'PENDING' | 'ENDED' | 'NONE'> {
  if (claimsUserId) {
    const acc = await env.DB.prepare(`SELECT lifecycle, suspended_at FROM accounts WHERE user_id = ?`).bind(claimsUserId).first<{ lifecycle: string; suspended_at: number | null }>();
    return acc?.lifecycle === 'ACTIVE' && acc.suspended_at == null ? 'ACTIVE' : 'ENDED';
  }
  const memberHeader = request.headers.get('x-vantara-server-member') ?? '';
  const sep = memberHeader.indexOf(':');
  if (sep > 0) {
    const deviceId = memberHeader.slice(0, sep);
    const memberToken = memberHeader.slice(sep + 1);
    if (deviceId.length >= 8 && validSecret(memberToken)) {
      const hash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
      const row = await env.DB.prepare(`SELECT m.status, m.user_id, a.lifecycle, a.suspended_at FROM server_memberships m
        LEFT JOIN accounts a ON a.user_id = m.user_id WHERE m.device_id = ? AND m.member_token_hash = ?`)
        .bind(deviceId, hash)
        .first<{ status: string; user_id: string | null; lifecycle: string | null; suspended_at: number | null }>();
      if (row?.status === 'ACTIVE') return row.user_id === null || (row.lifecycle === 'ACTIVE' && row.suspended_at == null) ? 'ACTIVE' : 'ENDED';
      if (row?.status === 'ENDED') return 'ENDED';
    }
  }
  return 'NONE';
}

export async function serverSnapshot(request: Request, env: Env, claimsUserId: string | null, now: number): Promise<Response> {
  // Fast-path: check membershipStatus + server_bootstrap.info_rev (2 PK lookups)
  // before scanning accounts or loading majlis_meta, so 304 costs at most 2 rows read.
  const [membershipStatus, boot] = await Promise.all([
    resolveMembershipStatus(request, env, claimsUserId),
    env.DB.prepare('SELECT server_id, info_rev, join_policy FROM server_bootstrap WHERE id = 1').first<{ server_id: string; info_rev: number; join_policy: string }>().catch(() => null),
  ]);

  const infoRev = Number(boot?.info_rev ?? 1);
  const etag = `W/"${infoRev}:${membershipStatus}"`;
  const inm = request.headers.get('if-none-match');
  if (inm && inm === etag) {
    return new Response(null, { status: 304, headers: { etag } });
  }

  const [meta, countRow, migRow] = await Promise.all([
    env.DB.prepare(`SELECT name, avatar_key FROM majlis_meta WHERE id = 'main'`).first<{ name: string | null; avatar_key: string | null }>().catch(() => null),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM accounts WHERE lifecycle != 'DELETED'`).first<{ cnt: number }>(),
    env.DB.prepare('SELECT migrated_to_url FROM server_bootstrap WHERE id = 1').first<{ migrated_to_url: string | null }>().catch(() => null),
  ]);
  const memberCount = Number(countRow?.cnt ?? 0);

  // Only ACTIVE members see authorized member display names & avatars!
  let members: Array<{ userId: string; displayName: string; avatarKey: string | null }> = [];
  if (membershipStatus === 'ACTIVE') {
    const rows = await env.DB.prepare(
      `SELECT a.user_id, COALESCE(p.display_name, a.username) AS display_name, p.avatar_key
         FROM accounts a LEFT JOIN profiles p USING (user_id)
        WHERE a.lifecycle = 'ACTIVE'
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
      avatarKey: meta?.avatar_key ?? null,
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

function sanitizeAvatarData(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\x00-\x1f\x7f"'\\()<>`;]/.test(trimmed)) return null;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return trimmed;
  return sanitizeAvatarUrl(trimmed);
}

export async function createMembershipRequest(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'].trim() : '';
  const displayName = typeof body?.['displayName'] === 'string' ? body['displayName'].trim().replace(/\s+/g, ' ') : '';
  const avatarData = sanitizeAvatarData(body?.['avatarData']);
  const inviteToken = typeof body?.['inviteToken'] === 'string' ? body['inviteToken'] : '';
  if (deviceId.length < 8 || deviceId.length > 128 || !displayName || [...displayName].length > 32) {
    return json({ error: 'bad_request' }, { status: 400 });
  }

  const [boot, countRow] = await Promise.all([
    env.DB.prepare('SELECT join_policy FROM server_bootstrap WHERE id = 1').first<{ join_policy: string }>().catch(() => null),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM accounts WHERE lifecycle != 'DELETED'`).first<{ cnt: number }>(),
  ]);
  if (Number(countRow?.cnt ?? 0) >= MAX_ACCOUNTS) {
    return json({ error: 'limit_reached' }, { status: 409 });
  }

  // Never allow unauthenticated request to overwrite an already-ACTIVE server_memberships row
  const activeMem = await env.DB.prepare(`SELECT status FROM server_memberships WHERE device_id = ?`)
    .bind(deviceId)
    .first<{ status: string }>()
    .catch(() => null);
  if (activeMem?.status === 'ACTIVE') {
    return json({ error: 'already_member' }, { status: 409 });
  }

  // invite_auto ONLY succeeds with a valid signed/hashed inviteToken — never by URL alone!
  if ((boot?.join_policy ?? 'owner_only') === 'invite_auto' && validSecret(inviteToken)) {
    const inviteHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `invite:${inviteToken}`);
    const consumed = await env.DB.prepare(
      `UPDATE server_invites SET uses = uses + 1
        WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ? AND uses < max_uses`,
    )
      .bind(inviteHash, now)
      .run();
    if ((consumed.meta.changes ?? 0) === 1) {
      const memberToken = randomHex(24);
      const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
      await env.DB.prepare(
        `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at)
         VALUES (?, NULL, ?, 'ACTIVE', 'invite_auto', ?, NULL)
         ON CONFLICT(device_id) DO UPDATE SET user_id = NULL, member_token_hash = excluded.member_token_hash, status = 'ACTIVE', approved_by = excluded.approved_by, ended_at = NULL
         WHERE server_memberships.status != 'ACTIVE'`,
      )
        .bind(deviceId, memberTokenHash, now)
        .run();
      await bumpInfoRev(env);
      return json({ status: 'APPROVED', memberToken });
    }
  }

  // Expire stale requests & enforce cap
  await env.DB.prepare(`UPDATE membership_requests SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= ?`).bind(now).run();
  const pendingCount = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM membership_requests WHERE status = 'PENDING'`).first<{ cnt: number }>();
  const existing = await env.DB.prepare(`SELECT request_id, request_secret_hash FROM membership_requests WHERE device_id = ? AND status = 'PENDING'`)
    .bind(deviceId)
    .first<{ request_id: string; request_secret_hash: string }>();
  if (existing) {
    // Reject hijacking another caller's pending request unless they prove possession of its secret
    const providedPrev = request.headers.get('x-vantara-request-secret') || (typeof body?.['requestSecret'] === 'string' ? body['requestSecret'] : '');
    if (!validSecret(providedPrev)) {
      return json({ error: 'already_pending' }, { status: 409 });
    }
    const prevHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `req:${providedPrev}`);
    if (!sameConstantTime(prevHash, existing.request_secret_hash)) {
      return json({ error: 'already_pending' }, { status: 409 });
    }
  }
  if (!existing && Number(pendingCount?.cnt ?? 0) >= MAX_PENDING_REQUESTS) {
    return json({ error: 'too_many_pending_requests' }, { status: 429 });
  }

  const requestId = existing?.request_id ?? crypto.randomUUID();
  const requestSecret = randomHex(24);
  const requestSecretHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `req:${requestSecret}`);
  const expiresAt = now + REQUEST_TTL_MS;

  if (existing) {
    await env.DB.prepare(
      `UPDATE membership_requests SET request_secret_hash = ?, display_name = ?, avatar_data = ?, expires_at = ? WHERE request_id = ?`,
    )
      .bind(requestSecretHash, displayName, avatarData, expiresAt, requestId)
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO membership_requests (request_id, device_id, request_secret_hash, display_name, avatar_data, status, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
    )
      .bind(requestId, deviceId, requestSecretHash, displayName, avatarData, now, expiresAt)
      .run();
  }

  return json({ status: 'PENDING', requestId, requestSecret, expiresAt });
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
    `SELECT status, expires_at, member_token_plain_once FROM membership_requests WHERE request_id = ? AND request_secret_hash = ?`,
  )
    .bind(requestId, hash)
    .first<{ status: string; expires_at: number; member_token_plain_once: string | null }>();
  if (!row) return json({ error: 'not_found' }, { status: 404 });

  if (row.status === 'PENDING' && row.expires_at <= now) {
    await env.DB.prepare(`UPDATE membership_requests SET status = 'EXPIRED' WHERE request_id = ?`).bind(requestId).run();
    return json({ status: 'EXPIRED' });
  }
  if (row.status === 'APPROVED' && row.member_token_plain_once) {
    // Deliver memberToken once and wipe plaintext from DB immediately
    await env.DB.prepare('UPDATE membership_requests SET member_token_plain_once = NULL WHERE request_id = ?').bind(requestId).run();
    return json({ status: 'APPROVED', memberToken: row.member_token_plain_once });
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
    `SELECT request_id, display_name, avatar_data, created_at, expires_at
       FROM membership_requests WHERE status = 'PENDING' ORDER BY created_at ASC`,
  ).all<{ request_id: string; display_name: string; avatar_data: string | null; created_at: number; expires_at: number }>();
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

  const reqRow = await env.DB.prepare(`SELECT device_id FROM membership_requests WHERE request_id = ? AND status = 'PENDING' AND expires_at > ?`)
    .bind(requestId, now)
    .first<{ device_id: string }>();
  if (!reqRow) return json({ error: 'already_processed' }, { status: 409 });

  const memberToken = randomHex(24);
  const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);

  // Atomic approval: checks status='PENDING', expires_at > now, AND active accounts < 10 in one SQL statement!
  const approved = await env.DB.prepare(
    `UPDATE membership_requests
        SET status = 'APPROVED', decided_by = ?, decided_at = ?, member_token_hash = ?, member_token_plain_once = ?
      WHERE request_id = ? AND status = 'PENDING' AND expires_at > ?
        AND (SELECT COUNT(*) FROM accounts WHERE lifecycle != 'DELETED') < ?`,
  )
    .bind(deciderUserId, now, memberTokenHash, memberToken, requestId, now, MAX_ACCOUNTS)
    .run();
  if ((approved.meta.changes ?? 0) !== 1) {
    const countRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM accounts WHERE lifecycle != 'DELETED'`).first<{ cnt: number }>();
    if (Number(countRow?.cnt ?? 0) >= MAX_ACCOUNTS) return json({ error: 'limit_reached' }, { status: 409 });
    return json({ error: 'already_processed' }, { status: 409 });
  }

  await env.DB.prepare(
    `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at)
     VALUES (?, NULL, ?, 'ACTIVE', ?, ?, NULL)
     ON CONFLICT(device_id) DO UPDATE SET user_id = NULL, member_token_hash = excluded.member_token_hash, status = 'ACTIVE', approved_by = excluded.approved_by, ended_at = NULL
     WHERE server_memberships.status != 'ACTIVE'`,
  )
    .bind(reqRow.device_id, memberTokenHash, deciderUserId, now)
    .run();
  await bumpInfoRev(env);
  return json({ ok: true, status: 'APPROVED' });
}

// ───────────────────────── 4. Multi-Device Kick / End Membership (All Devices Revoked!) ─────────────────────────

export async function endMemberMembership(request: Request, env: Env, ownerUserId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, ownerUserId))) return json({ error: 'forbidden' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const targetUserId = typeof body?.['userId'] === 'string' ? body['userId'] : '';
  if (!targetUserId || targetUserId === ownerUserId) return json({ error: 'bad_request' }, { status: 400 });

  const target = await env.DB.prepare('SELECT user_id FROM accounts WHERE user_id = ?').bind(targetUserId).first<{ user_id: string }>();
  if (!target) return json({ error: 'unknown_account' }, { status: 404 });

  const revRow = await env.DB.prepare('UPDATE sync_state SET rev = rev + 1 WHERE id = 1 RETURNING rev').first<{ rev: number }>();
  const rev = Number(revRow?.rev ?? 1);

  // Atomic multi-device revocation:
  // 1) Mark account DELETED + bump rev so all syncing peers remove them immediately
  // 2) End ALL server_memberships bound to this userId or exclusively to their devices
  // 3) Reject any pending membership_requests from their devices
  // 4) Revoke ALL trusted_devices rows for this member across all phones/desktops
  // 5) Delete ALL notify_devices rows for this member
  // 6) Revoke ALL trust_relationships & trust_recovery_codes involving this member
  await env.DB.batch([
    env.DB.prepare(`UPDATE accounts SET lifecycle = 'DELETED', deleted_at = ?, rev = ? WHERE user_id = ?`).bind(now, rev, targetUserId),
    env.DB.prepare(
      `UPDATE server_memberships SET status = 'ENDED', ended_at = ?
        WHERE user_id = ?
           OR device_id IN (
             SELECT device_id FROM trusted_devices WHERE user_id = ?
             EXCEPT
             SELECT device_id FROM trusted_devices WHERE user_id != ? AND revoked_at IS NULL
           )`,
    ).bind(now, targetUserId, targetUserId, targetUserId),
    env.DB.prepare(
      `UPDATE membership_requests SET status = 'REJECTED', decided_by = ?, decided_at = ?
        WHERE status = 'PENDING' AND device_id IN (SELECT device_id FROM trusted_devices WHERE user_id = ?)`,
    ).bind(ownerUserId, now, targetUserId),
    env.DB.prepare(`UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL WHERE user_id = ? AND revoked_at IS NULL`).bind(now, targetUserId),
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
  if (sameConstantTime(computed, row.password_hash)) {
    // A concurrent lockout or password change must not be erased by a stale verification.
    const accepted = await env.DB.prepare(
      'UPDATE account_passwords SET failed = 0, locked_until = 0 WHERE user_id = ? AND password_hash = ? AND locked_until <= ? RETURNING user_id',
    ).bind(userId, row.password_hash, now).first<{ user_id: string }>();
    if (accepted) return { ok: true };
    const latest = await env.DB.prepare('SELECT locked_until FROM account_passwords WHERE user_id = ?').bind(userId).first<{ locked_until: number }>();
    return latest && latest.locked_until > now
      ? { ok: false, error: 'password_locked', retryAt: latest.locked_until }
      : { ok: false, error: 'password_wrong' };
  }
  // Increment and establish lockout in the same serialized database statement.
  const updated = await env.DB.prepare(
    `UPDATE account_passwords
        SET failed = failed + 1,
            locked_until = CASE WHEN (failed + 1) % 5 = 0
              THEN ? + MIN(3600000, 60000 * (1 << MIN(6, ((failed + 1) / 5) - 1)))
              ELSE locked_until END
      WHERE user_id = ? AND password_hash = ? AND locked_until <= ?
      RETURNING failed, locked_until`,
  ).bind(now, userId, row.password_hash, now).first<{ failed: number; locked_until: number }>();
  if (!updated) {
    const latest = await env.DB.prepare('SELECT locked_until FROM account_passwords WHERE user_id = ?').bind(userId).first<{ locked_until: number }>();
    return latest && latest.locked_until > now
      ? { ok: false, error: 'password_locked', retryAt: latest.locked_until }
      : { ok: false, error: 'password_wrong' };
  }
  return updated.locked_until > now
    ? { ok: false, error: 'password_locked', retryAt: updated.locked_until }
    : { ok: false, error: 'password_wrong' };
}

export async function updatePassword(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.['action'];
  const existing = await hasPassword(env, userId);
  if (existing) {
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
  const salt = randomHex(16);
  const hash = await pbkdf2Hex(newPassword, salt, env.VANTARA_DEVICE_PEPPER, PBKDF2_ITERATIONS);
  await env.DB.prepare(
    `INSERT INTO account_passwords (user_id, password_hash, salt, iterations, failed, locked_until, updated_at)
     VALUES (?, ?, ?, ?, 0, 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET password_hash = excluded.password_hash, salt = excluded.salt,
       iterations = excluded.iterations, failed = 0, locked_until = 0, updated_at = excluded.updated_at`,
  )
    .bind(userId, hash, salt, PBKDF2_ITERATIONS, now)
    .run();
  return json({ ok: true, hasPassword: true });
}

// ───────────────────────── 6. VANTARA Trust (Decoupled from Server Owner!) ─────────────────────────

/** Recovery attempts are persisted per actual account, never per caller-provided device ID.
 * A fixed window reserves an attempt BEFORE checking the code so parallel isolates
 * cannot race past the limit. Unknown usernames never allocate database rows.
 */
const RECOVERY_ATTEMPT_LIMIT = 5;
const RECOVERY_WINDOW_MS = 60_000;

async function reserveRecoveryAttempt(env: Env, userId: string, now: number): Promise<{ attempts: number; window_until: number } | null> {
  return env.DB.prepare(
    `INSERT INTO trust_recovery_attempts (user_id, attempts, window_until)
       VALUES (?, 1, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         attempts = CASE WHEN window_until <= ? THEN 1 ELSE attempts + 1 END,
         window_until = CASE WHEN window_until <= ? THEN excluded.window_until ELSE window_until END
       WHERE window_until <= ? OR attempts < ?
       RETURNING attempts, window_until`,
  ).bind(userId, now + RECOVERY_WINDOW_MS, now, now, now, RECOVERY_ATTEMPT_LIMIT)
    .first<{ attempts: number; window_until: number }>();
}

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

  const account = await env.DB.prepare(
    `SELECT a.user_id, a.username, COALESCE(p.display_name, a.username) AS display_name
       FROM accounts a LEFT JOIN profiles p USING (user_id)
      WHERE a.username = ? AND a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL`,
  )
    .bind(username)
    .first<{ user_id: string; username: string; display_name: string }>();
  if (!account) return json({ error: 'recovery_invalid' }, { status: 401 });
  const attempt = await reserveRecoveryAttempt(env, account.user_id, now);
  if (!attempt) {
    const locked = await env.DB.prepare('SELECT window_until FROM trust_recovery_attempts WHERE user_id = ?').bind(account.user_id).first<{ window_until: number }>();
    return json({ error: 'recovery_locked', retryAt: locked?.window_until ?? (now + RECOVERY_WINDOW_MS) }, { status: 429 });
  }

  const codeHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `trust:${account.user_id}:${code}`);
  const consumed = await env.DB.prepare(
    `UPDATE trust_recovery_codes SET consumed_at = ?
      WHERE owner_user_id = ? AND code_hash = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
  )
    .bind(now, account.user_id, codeHash, now)
    .run();
  if ((consumed.meta.changes ?? 0) !== 1) {
    if (attempt.attempts >= RECOVERY_ATTEMPT_LIMIT) {
      return json({ error: 'recovery_locked', retryAt: attempt.window_until }, { status: 429 });
    }
    return json({ error: 'recovery_invalid' }, { status: 401 });
  }
  await env.DB.prepare('DELETE FROM trust_recovery_attempts WHERE user_id = ? AND window_until = ?').bind(account.user_id, attempt.window_until).run();

  // Trust the recovering device, revoke all other old devices, and clear forgotten password/PIN so owner can set new ones
  const credentialHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, deviceCredential);
  const memberToken = randomHex(24);
  const memberTokenHash = await hmacHex(env.VANTARA_DEVICE_PEPPER, `member:${memberToken}`);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE trusted_devices SET revoked_at = ?
        WHERE user_id = ? AND device_id != ? AND revoked_at IS NULL`,
    ).bind(now, account.user_id, deviceId),
    env.DB.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(device_id, user_id) DO UPDATE SET credential_hash = excluded.credential_hash, last_used_at = excluded.last_used_at, revoked_at = NULL`,
    ).bind(deviceId, account.user_id, credentialHash, now, now),
    env.DB.prepare(
      `INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, ended_at)
       VALUES (?, ?, ?, 'ACTIVE', 'trust_recovery', ?, NULL)
       ON CONFLICT(device_id) DO UPDATE SET user_id = excluded.user_id, member_token_hash = excluded.member_token_hash, status = 'ACTIVE', ended_at = NULL`,
    ).bind(deviceId, account.user_id, memberTokenHash, now),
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

  const currentMeta = await env.DB.prepare(`SELECT name, avatar_key FROM majlis_meta WHERE id = 'main'`)
    .first<{ name: string | null; avatar_key: string | null }>()
    .catch(() => null);
  const currentBoot = await env.DB.prepare(`SELECT join_policy FROM server_bootstrap WHERE id = 1`)
    .first<{ join_policy: string }>()
    .catch(() => null);

  const nextName = typeof body['name'] === 'string' && body['name'].trim().length >= 1
    ? body['name'].trim().slice(0, 40)
    : (currentMeta?.name ?? 'خادم VANTARA');
  const hasAvatarField = Object.prototype.hasOwnProperty.call(body, 'avatarKey');
  const nextAvatar = hasAvatarField
    ? sanitizeAvatarUrl(body['avatarKey'])
    : (currentMeta?.avatar_key ?? null);
  const nextJoinPolicy = body['joinPolicy'] === 'invite_auto' || body['joinPolicy'] === 'owner_only'
    ? body['joinPolicy']
    : (currentBoot?.join_policy ?? 'owner_only');
  const hasMigratedField = Object.prototype.hasOwnProperty.call(body, 'migratedToUrl');
  const nextMigratedUrl = hasMigratedField ? normalizeMigrationUrl(body['migratedToUrl']) : undefined;

  const revRow = await env.DB.prepare('UPDATE sync_state SET rev = rev + 1 WHERE id = 1 RETURNING rev').first<{ rev: number }>();
  const rev = Number(revRow?.rev ?? 1);

  const stmts = [
    env.DB.prepare(
      `INSERT INTO majlis_meta (id, name, avatar_key, updated_by, updated_at, rev)
       VALUES ('main', ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar_key = excluded.avatar_key, updated_by = excluded.updated_by, updated_at = excluded.updated_at, rev = excluded.rev`,
    ).bind(nextName, nextAvatar, userId, now, rev),
    env.DB.prepare(`UPDATE server_bootstrap SET join_policy = ?, info_rev = info_rev + 1 WHERE id = 1`).bind(nextJoinPolicy),
  ];
  await env.DB.batch(stmts);

  if (nextMigratedUrl !== undefined) {
    await env.DB.prepare(`UPDATE server_bootstrap SET migrated_to_url = ?, info_rev = info_rev + 1 WHERE id = 1`)
      .bind(nextMigratedUrl)
      .run()
      .catch(() => {});
  }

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
      LIMIT 25`,
  )
    .bind(now)
    .all<{ invite_id: string; max_uses: number; uses: number; expires_at: number; created_at: number }>();
  return json({ invites: rows.results ?? [] });
}

export async function createServerInvite(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  if (!(await isOwner(env, userId))) return json({ error: 'forbidden' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const maxUses = Math.max(1, Math.min(20, Number(body?.['maxUses']) || 5));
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

