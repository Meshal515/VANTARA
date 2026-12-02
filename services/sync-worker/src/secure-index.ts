/**
 * B2 security gate around the legacy sync worker.
 *
 * Publicly exposed auth is v2 only: a trusted device proves possession of a
 * random credential, then receives a 15-minute VANTARA identity token. The
 * old worker implementation stays behind this wrapper temporarily so B2 can
 * replace authentication without rewriting sync semantics in the same patch.
 */

import { adminRoute, consumeResetKey, isSuspended } from './admin.ts';
import {
  CORRELATION_HEADER,
  correlationIdFrom,
  mintIdentityToken,
  verifyIdentityToken,
} from '@vantara/domain';
import legacyWorker from './index.ts';
import { collectTimelines } from './collectors.ts';
import { collectorPolicy } from './collector-policy.ts';
import { togetherRoute } from './together.ts';
export { TogetherRoom } from './together.ts';
import { bearerFrom, mintToken } from './session.ts';
import { cancelDeletion, checkPin, createAccount, grantPin, grantValid, lifecycleOf, pinOf, purgeAccount, purgeExpired, requestDeletion, updatePin } from './accounts.ts';
import {
  addTrustedMember,
  bindMemberDeviceUser,
  bootstrapServer,
  cancelMembershipRequest,
  consumeTrustRecoveryCode,
  createMembershipRequest,
  createServerInvite,
  decideMembershipRequest,
  endMemberMembership,
  hasPassword,
  issueTrustRecoveryCode,
  listPendingMembershipRequests,
  listServerInvites,
  listTrust,
  membershipRequestStatus,
  removeTrustedMember,
  resolveActiveMemberDevice,
  revokeServerInvite,
  serverPrejoin,
  serverSnapshot,
  updatePassword,
  updateServerMeta,
  verifyPassword,
} from './residency.ts';
import { evaluateVersionGate } from './version-gate.ts';
import type { Env, ExecutionContext } from './types.ts';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };
const DEFAULT_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  // ويندوز (Electron): أصل الواجهة. بدونه لا يعمل ويندوز على خادم بديل يشغّله المستخدم (خطة Cloudflare الاختيارية)
  'vantara://app',
  // تطبيق الويب الرسمي (PWA): لتمكين الانضمام للخوادم الشخصية من المتصفح أيضًا
  'https://vantara-bcf.pages.dev',
  'http://localhost:4173',
  'http://localhost:5173',
];

interface PairingRow {
  token_hash: string;
  user_id: string | null;
  expires_at: number;
  consumed_at: number | null;
}

interface AccountRow {
  user_id: string;
  username: string;
  display_name: string | null;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  const allowed = [
    ...DEFAULT_ORIGINS,
    ...(env.ALLOWED_ORIGINS?.split(',').map((value) => value.trim()).filter(Boolean) ?? []),
  ];
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'authorization, content-type, if-none-match, x-vantara-version, x-vantara-channel, x-vantara-platform, x-vantara-bootstrap-secret, x-vantara-server-member, x-vantara-request-secret',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function json(
  body: unknown,
  init: ResponseInit = {},
  extra: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { ...JSON_HEADERS, ...extra, ...(init.headers ?? {}) },
  });
}

function validSecretPart(value: unknown, max = 512): value is string {
  return typeof value === 'string' && value.length >= 16 && value.length <= max;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** D1 never stores pairing/device credentials themselves. */
export async function hashDeviceSecret(value: string, pepper: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return bytesToHex(new Uint8Array(signature));
}

async function pairDevice(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'] : '';
  const deviceCredential = body?.['deviceCredential'];
  const pairingToken = body?.['pairingToken'];
  if (
    deviceId.length < 8 ||
    deviceId.length > 128 ||
    !validSecretPart(deviceCredential) ||
    !validSecretPart(pairingToken)
  ) {
    return json({ error: 'bad_request' }, { status: 400 });
  }

  const pairingHash = await hashDeviceSecret(pairingToken, env.VANTARA_DEVICE_PEPPER);
  const pairing = await env.DB.prepare(
    `SELECT token_hash, user_id, expires_at, consumed_at
       FROM pairing_tokens WHERE token_hash = ?`,
  )
    .bind(pairingHash)
    .first<PairingRow>();

  if (!pairing || pairing.consumed_at !== null || pairing.expires_at <= now) {
    return json({ error: 'pairing_invalid' }, { status: 401 });
  }

  // Consume first. If a later write fails the Owner creates a fresh token; we
  // never risk one pairing token being replayed because provisioning failed.
  const consumed = await env.DB.prepare(
    `UPDATE pairing_tokens SET consumed_at = ?
      WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
  )
    .bind(now, pairingHash, now)
    .run();
  if ((consumed.meta.changes ?? 0) !== 1) {
    return json({ error: 'pairing_invalid' }, { status: 401 });
  }

  const credentialHash = await hashDeviceSecret(deviceCredential, env.VANTARA_DEVICE_PEPPER);
  const accounts = pairing.user_id
    ? [{ user_id: pairing.user_id }]
    : (
        await env.DB.prepare("SELECT user_id FROM accounts WHERE lifecycle = 'ACTIVE' ORDER BY created_at")
          .all<{ user_id: string }>()
      ).results;

  if (accounts.length === 0) return json({ error: 'no_accounts' }, { status: 409 });

  await env.DB.batch(
    accounts.map((account) =>
      env.DB.prepare(
        `INSERT INTO trusted_devices
           (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, NULL)
         ON CONFLICT(device_id, user_id) DO UPDATE SET
           credential_hash = excluded.credential_hash,
           last_used_at = excluded.last_used_at,
           revoked_at = NULL`,
      ).bind(deviceId, account.user_id, credentialHash, now, now),
    ),
  );

  return json({ paired: true, accounts: accounts.length });
}

/** أبجدية الرمز: بلا حروف تلتبس (0/O، 1/I/L، U/V) — يُقرأ بصوت ويُكتب بلا غلط. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTWXYZ23456789';
const DEVICE_REQUEST_TTL_MS = 30 * 60_000;
/** سقف الطلبات المفتوحة معًا: الطلب بلا جلسة، فلا يُترك بابًا لملء القاعدة. */
const MAX_OPEN_DEVICE_REQUESTS = 30;
/**
 * Android 8+ ANDROID_ID is a 64-bit hexadecimal value scoped to
 * (app signing key, Android user, device). Prefixing it keeps it impossible
 * to confuse with the browser's random UUID device ids.
 */
const STABLE_ANDROID_DEVICE_ID = /^android:[0-9a-f]{16}$/;

export function normalizeDeviceCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8 || [...code].some((c) => !CODE_ALPHABET.includes(c))) return null;
  return code;
}

function newDeviceCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/**
 * جهاز جديد يطلب الاعتماد. يرجع رمزًا يُعرض على الشاشة ويرسله صاحبه للمالك.
 * طلبٌ جديد من نفس الجهاز يلغي ما قبله: رمز واحد حيّ لكل جهاز.
 */
async function requestDevice(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'] : '';
  const deviceCredential = body?.['deviceCredential'];
  if (deviceId.length < 8 || deviceId.length > 128 || !validSecretPart(deviceCredential)) {
    return json({ error: 'bad_request' }, { status: 400 });
  }
  await env.DB.prepare('DELETE FROM device_requests WHERE expires_at <= ? OR (device_id = ? AND approved_at IS NULL)')
    .bind(now, deviceId)
    .run();
  const open = await env.DB.prepare('SELECT COUNT(*) AS n FROM device_requests WHERE consumed_at IS NULL')
    .first<{ n: number }>();
  if (Number(open?.n ?? 0) >= MAX_OPEN_DEVICE_REQUESTS) {
    return json({ error: 'too_many_requests' }, { status: 429 });
  }
  const code = newDeviceCode();
  const credentialHash = await hashDeviceSecret(deviceCredential, env.VANTARA_DEVICE_PEPPER);
  const codeHash = await hashDeviceSecret(`device-code:${code}`, env.VANTARA_DEVICE_PEPPER);
  const expiresAt = now + DEVICE_REQUEST_TTL_MS;
  await env.DB.prepare(
    `INSERT INTO device_requests (code_hash, device_id, credential_hash, created_at, expires_at, approved_at, consumed_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL)`,
  )
    .bind(codeHash, deviceId, credentialHash, now, expiresAt)
    .run();
  return json({ code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt });
}

/**
 * الجهاز يسأل: هل اعتُمد؟ عند الاعتماد يُثبَّت موثوقًا للحسابات الثلاثة
 * (مثل رمز الربط بلا حساب) ويُستهلك الطلب. الـcredential نفسه شرط: من يعرف
 * device_id وحده لا يأخذ اعتماد جهاز غيره.
 */
async function claimDevice(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'] : '';
  const deviceCredential = body?.['deviceCredential'];
  if (deviceId.length < 8 || deviceId.length > 128 || !validSecretPart(deviceCredential)) {
    return json({ error: 'bad_request' }, { status: 400 });
  }
  const credentialHash = await hashDeviceSecret(deviceCredential, env.VANTARA_DEVICE_PEPPER);
  const approved = await env.DB.prepare(
    `SELECT code_hash, approved_user_id FROM device_requests
      WHERE device_id = ? AND credential_hash = ? AND approved_at IS NOT NULL
        AND consumed_at IS NULL AND expires_at > ?`,
  )
    .bind(deviceId, credentialHash, now)
    .first<{ code_hash: string; approved_user_id: string | null }>();
  if (!approved) {
    const pending = await env.DB.prepare(
      `SELECT 1 AS ok FROM device_requests
        WHERE device_id = ? AND credential_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
    )
      .bind(deviceId, credentialHash, now)
      .first<{ ok: number }>();
    return json({ paired: false, pending: Boolean(pending) });
  }
  const consumed = await env.DB.prepare(
    'UPDATE device_requests SET consumed_at = ? WHERE code_hash = ? AND consumed_at IS NULL',
  )
    .bind(now, approved.code_hash)
    .run();
  if ((consumed.meta.changes ?? 0) !== 1) return json({ paired: false, pending: false });

  // In-app approval is always account-scoped. NULL is reserved for explicit
  // legacy operator approvals from the out-of-band administration tool.
  const accounts = approved.approved_user_id
    ? (await env.DB.prepare("SELECT user_id FROM accounts WHERE user_id = ? AND lifecycle = 'ACTIVE' AND suspended_at IS NULL")
        .bind(approved.approved_user_id).all<{ user_id: string }>()).results
    : (await env.DB.prepare("SELECT user_id FROM accounts WHERE lifecycle = 'ACTIVE' AND suspended_at IS NULL ORDER BY created_at")
        .all<{ user_id: string }>()).results;
  if (accounts.length === 0) return json({ error: 'no_accounts' }, { status: 409 });
  await env.DB.batch(
    accounts.map((account) =>
      env.DB.prepare(
        `INSERT INTO trusted_devices
           (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, NULL)
         ON CONFLICT(device_id, user_id) DO UPDATE SET
           credential_hash = excluded.credential_hash,
           last_used_at = excluded.last_used_at,
           revoked_at = NULL`,
      ).bind(deviceId, account.user_id, credentialHash, now, now),
    ),
  );
  return json({ paired: true, accounts: accounts.length });
}

/**
 * حذف التطبيق يمسح الـcredential المحلي، لكنه لا يغيّر ANDROID_ID ما دام
 * التطبيق بنفس package + signing key. نسمح بتدوير credential فقط لجهاز Android
 * كان موثوقًا من قبل وما زال غير revoked. جهاز جديد تمامًا يظل يمرّ بمسار
 * الاعتماد اليدوي المعتاد.
 *
 * ANDROID_ID هنا معرّف استرجاع لا سرّ مصادقة عام: لا نقبل UUID المتصفح أو أي
 * قيمة حرة، ولا نحيي صفوفًا ألغاها المستخدم صراحةً.
 */
async function recoverDevice(request: Request, _env: Env, _now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'].toLowerCase() : '';
  const deviceCredential = body?.['deviceCredential'];
  if (!STABLE_ANDROID_DEVICE_ID.test(deviceId) || !validSecretPart(deviceCredential)) {
    return json({ error: 'bad_request' }, { status: 400 });
  }

  // ANDROID_ID identifies a device but cannot authenticate possession.
  // Existing credentials remain untouched; use explicit account/device approval
  // or the authenticated trust-recovery flow instead.
  return json({ recovered: false, accounts: 0, error: 'recovery_proof_required' }, { status: 403 });
}

async function issueSession(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const userId = typeof body?.['userId'] === 'string' ? body['userId'] : '';
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'] : '';
  const deviceCredential = body?.['deviceCredential'];
  if (!userId || deviceId.length < 8 || !validSecretPart(deviceCredential)) {
    return json({ error: 'device_proof_required' }, { status: 401 });
  }

  const credentialHash = await hashDeviceSecret(deviceCredential, env.VANTARA_DEVICE_PEPPER);
  let trusted = await env.DB.prepare(
    `SELECT 1 AS ok FROM trusted_devices
      WHERE device_id = ? AND user_id = ? AND credential_hash = ?
        AND revoked_at IS NULL`,
  )
    .bind(deviceId, userId, credentialHash)
    .first<{ ok: number }>();

  if (!trusted) {
    // Check verified server membership + active account BEFORE allowing password-based trust on a new device!
    // Never reveal account existence (404) or membership details to untrusted/revoked devices.
    const verifiedMemberDevice = await resolveActiveMemberDevice(request, env).catch(() => null);
    const membershipRow = verifiedMemberDevice === deviceId
      ? await env.DB.prepare(`SELECT status, user_id FROM server_memberships WHERE device_id = ?`)
          .bind(deviceId)
          .first<{ status: string; user_id: string | null }>()
          .catch(() => null)
      : null;
    const isActiveMember =
      membershipRow?.status === 'ACTIVE' &&
      (membershipRow.user_id === null || membershipRow.user_id === userId);

    if (isActiveMember) {
      const activeAcc = await env.DB.prepare(
        `SELECT 1 AS ok FROM accounts WHERE user_id = ? AND lifecycle = 'ACTIVE' AND suspended_at IS NULL`,
      )
        .bind(userId)
        .first<{ ok: number }>()
        .catch(() => null);
      const passwordEnabled = activeAcc ? await hasPassword(env, userId).catch(() => false) : false;
      if (passwordEnabled) {
        if (body?.['password'] !== undefined) {
          const pwCheck = await verifyPassword(env, userId, body['password'], now);
          if (!pwCheck.ok) return json(pwCheck, { status: pwCheck.error === 'password_locked' ? 429 : 401 });
          await env.DB.prepare(
            `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
             VALUES (?, ?, ?, ?, ?, NULL)
             ON CONFLICT(device_id, user_id) DO UPDATE SET credential_hash = excluded.credential_hash, last_used_at = excluded.last_used_at, revoked_at = NULL`,
          )
            .bind(deviceId, userId, credentialHash, now, now)
            .run();
          await bindMemberDeviceUser(env, deviceId, userId);
          trusted = { ok: 1 };
        } else {
          return json({ error: 'password_required' }, { status: 401 });
        }
      }
    }
  }
  if (!trusted) return json({ error: 'device_untrusted' }, { status: 401 });

  const account = await env.DB.prepare(
    `SELECT a.user_id, a.username, p.display_name
       FROM accounts a LEFT JOIN profiles p USING (user_id)
      WHERE a.user_id = ? AND a.lifecycle = 'ACTIVE'`,
  )
    .bind(userId)
    .first<AccountRow>();
  if (!account) return json({ error: 'unknown_account' }, { status: 404 });
  // أوقفه المالك: لا جلسة جديدة حتى يعيده (البيانات باقية)
  if (await isSuspended(env, userId)) return json({ error: 'account_suspended' }, { status: 403 });

  // «نسيت الرقم»: مفتاح استعادة من المالك بدل الـPIN، من جهاز معتمد لهذا الحساب نفسه.
  // يُستهلك ويُزال الـPIN، فيضع صاحبه رقمًا جديدًا بعد الدخول
  let pinCleared = false;
  if (body?.['pinResetKey'] !== undefined) {
    if (!(await consumeResetKey(env, userId, body['pinResetKey'], now))) return json({ error: 'reset_key_wrong' }, { status: 401 });
    pinCleared = true;
  }

  // PIN: يُفحص هنا، عند إصدار الجلسة نفسها. حساب محمي لا جلسة له إلا بـPIN
  // صحيح أو بإذن هذا الجهاز من PIN صحيح سابق (يبقى في ذاكرة التطبيق المفتوح).
  let pinGrant: string | undefined;
  const pin = await pinOf(env, userId);
  if (pin) {
    if (body?.['pin'] !== undefined) {
      const check = await checkPin(env, userId, body['pin'], now);
      if (!check.ok) return json(check, { status: check.error === 'pin_locked' ? 429 : 401 });
      pinGrant = await grantPin(env, deviceId, userId);
    } else if (!(await grantValid(env, deviceId, userId, body?.['pinGrant']))) {
      return json({ error: 'pin_required', digits: pin.digits }, { status: 401 });
    }
  }

  // هذه هي نقطة الخطّية لإصدار الجلسة: قد يكون الجهاز أُلغي بعد SELECT
  // الأول وقبل الوصول هنا. لا يجوز إصدار توكن جديد إن سبقنا logout إلى هذا
  // التحديث. وإذا جاء logout بعد نجاحه فالتوكن يُعد صادرًا قبله ويخضع لعقد
  // العمر القصير (15 دقيقة) المعروف.
  const touched = await env.DB.prepare(
    `UPDATE trusted_devices SET last_used_at = ?
      WHERE device_id = ? AND user_id = ? AND credential_hash = ?
        AND revoked_at IS NULL`,
  )
    .bind(now, deviceId, userId, credentialHash)
    .run();
  if ((touched.meta.changes ?? 0) !== 1) {
    return json({ error: 'device_untrusted' }, { status: 401 });
  }

  const token = await mintIdentityToken(
    { userId: account.user_id, deviceId },
    env.VANTARA_IDENTITY_SECRET,
    now,
  );
  const pwSet = await hasPassword(env, account.user_id).catch(() => false);
  return json({
    token,
    user: {
      userId: account.user_id,
      username: account.username,
      displayName: account.display_name ?? account.username,
      pinDigits: pin?.digits ?? null,
      hasPassword: pwSet,
    },
    ...(pinGrant ? { pinGrant } : {}),
    ...(pinCleared ? { pinCleared: true } : {}),
  });
}

/** جهاز معتمد الآن لحساب واحد على الأقل من المجموعة (credential صحيح وغير ملغى). */
async function trustedDevice(env: Env, body: Record<string, unknown> | null): Promise<{ userId: string; deviceId: string } | null> {
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'] : '';
  const credential = body?.['deviceCredential'];
  if (deviceId.length < 8 || !validSecretPart(credential)) return null;
  const hash = await hashDeviceSecret(credential, env.VANTARA_DEVICE_PEPPER);
  const row = await env.DB.prepare(
    `SELECT t.user_id FROM trusted_devices t JOIN accounts a USING (user_id)
      WHERE t.device_id = ? AND t.credential_hash = ? AND t.revoked_at IS NULL AND a.lifecycle = 'ACTIVE'
        AND a.suspended_at IS NULL LIMIT 1`,
  )
    .bind(deviceId, hash)
    .first<{ user_id: string }>();
  return row ? { userId: row.user_id, deviceId } : null;
}

async function sessionGate(
  env: Env,
  claims: { userId: string; deviceId: string },
  { allowPendingDelete = false } = {},
): Promise<{ ok: true; badge: string | null } | { ok: false; response: Response }> {
  const gate = await env.DB.prepare(
    `SELECT a.lifecycle, a.suspended_at, a.badge, t.revoked_at, t.device_id AS trusted_device_id
       FROM accounts a
       LEFT JOIN trusted_devices t ON t.device_id = ? AND t.user_id = a.user_id
      WHERE a.user_id = ?`,
  )
    .bind(claims.deviceId, claims.userId)
    .first<{ lifecycle: string; suspended_at: number | null; badge: string | null; revoked_at: number | null; trusted_device_id: string | null }>();
  if (!gate || (gate.lifecycle !== 'ACTIVE' && !(allowPendingDelete && gate.lifecycle === 'PENDING_DELETE'))) {
    return { ok: false, response: json({ error: 'account_deleted', state: gate?.lifecycle ?? null }, { status: 410 }) };
  }
  if (gate.suspended_at != null) {
    return { ok: false, response: json({ error: 'account_suspended' }, { status: 403 }) };
  }
  if (!gate.trusted_device_id || gate.revoked_at != null) {
    return { ok: false, response: json({ error: 'device_revoked' }, { status: 401 }) };
  }
  return { ok: true, badge: gate.badge ?? null };
}

/** نقاط الحساب: كلها بهوية جلسة سارية، وكلها على الحساب نفسه وحده. */
async function accountRoute(path: string, request: Request, env: Env, now: number): Promise<Response | null> {
  const routes = ['/v1/accounts/create', '/v1/pin', '/v1/accounts/delete', '/v1/accounts/restore', '/v1/accounts/delete/commit'];
  if (request.method !== 'POST' || !routes.includes(path)) return null;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const claims = await requireIdentity(request, env, now);
  // «+» في شاشة «من يتابع؟» قبل أي دخول: يكفي إثبات جهاز معتمد لحساب قائم
  if (!claims && path === '/v1/accounts/create') {
    const creator = await trustedDevice(env, body);
    if (creator) {
      const out = await createAccount(env, now, body, creator);
      return out.ok ? json({ account: out.account }) : json({ error: out.error }, { status: out.status });
    }
  }
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  // حساب في مهلة الحذف أو محذوف أو موقوف أو جهاز ملغي: نتحقق فورًا قبل أي عملية
  const finishing = path === '/v1/accounts/restore' || path === '/v1/accounts/delete/commit';
  const gate = await sessionGate(env, claims, { allowPendingDelete: finishing });
  if (!gate.ok) return gate.response;
  const state = await lifecycleOf(env, claims.userId);
  if (!state) return json({ error: 'unknown_account' }, { status: 404 });

  if (path === '/v1/accounts/create') {
    const out = await createAccount(env, now, body, claims);
    return out.ok ? json({ account: out.account }) : json({ error: out.error }, { status: out.status });
  }
  if (path === '/v1/pin') {
    const out = await updatePin(env, now, claims.userId, claims.deviceId, body);
    if (!out.ok) {
      const { status, ...rest } = out;
      return json(rest, { status });
    }
    return json(out);
  }
  if (path === '/v1/accounts/delete') {
    if (await hasPassword(env, claims.userId).catch(() => false)) {
      const pwCheck = await verifyPassword(env, claims.userId, body?.['password'], now);
      if (!pwCheck.ok) return json(pwCheck, { status: pwCheck.error === 'password_locked' ? 429 : 401 });
    }
    const out = await requestDeletion(env, now, claims.userId, body?.['pin']);
    if (!out.ok) {
      const { status, ...rest } = out;
      return json(rest, { status });
    }
    return json(out);
  }
  if (path === '/v1/accounts/restore') {
    const restored = await cancelDeletion(env, now, claims.userId);
    const after = await lifecycleOf(env, claims.userId);
    return json({ restored, state: after?.lifecycle ?? null }, { status: restored ? 200 : 409 });
  }
  // إتمام من الجهاز بعد انتهاء العدّ: يمسح إن انتهت المهلة، وإلا يقول كم بقي
  if (state.lifecycle === 'PENDING_DELETE' && (state.purge_after ?? 0) > now) {
    return json({ state: 'PENDING_DELETE', retryInMs: (state.purge_after ?? now) - now });
  }
  if (state.lifecycle === 'PENDING_DELETE') await purgeAccount(env, now, claims.userId);
  const final = await lifecycleOf(env, claims.userId);
  return json({ state: final?.lifecycle ?? null });
}

async function requireIdentity(request: Request, env: Env, now: number) {
  const token = bearerFrom(request);
  if (!token) return null;
  return verifyIdentityToken(token, env.VANTARA_IDENTITY_SECRET, now);
}

/**
 * اعتماد جوال جديد برمزه من داخل التطبيق:
 * على الخوادم المؤسَّسة (server_bootstrap) يُسمح للمالك فقط باعتماد الأجهزة الجديدة
 * لمنع أي عضو من منح جهاز جديد صلاحية الدخول لحساب المالك أو بقية الأعضاء.
 */
async function approveDeviceCode(request: Request, env: Env, now: number): Promise<Response> {
  const claims = await requireIdentity(request, env, now);
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  const gate = await sessionGate(env, claims);
  if (!gate.ok) return gate.response;
  const bootstrapped = await env.DB.prepare('SELECT 1 AS ok FROM server_bootstrap WHERE id = 1')
    .first<{ ok: number }>()
    .catch(() => null);
  if (bootstrapped && gate.badge !== 'owner') {
    return json({ error: 'forbidden' }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const code = normalizeDeviceCode(body?.['code']);
  if (!code) return json({ approved: false, error: 'code_invalid' }, { status: 400 });
  const codeHash = await hashDeviceSecret(`device-code:${code}`, env.VANTARA_DEVICE_PEPPER);
  const result = await env.DB.prepare(
    `UPDATE device_requests SET approved_at = ?, approved_user_id = ?
      WHERE code_hash = ? AND approved_at IS NULL AND consumed_at IS NULL AND expires_at > ?`,
  )
    .bind(now, claims.userId, codeHash, now)
    .run();
  return json({ approved: (result.meta.changes ?? 0) === 1 });
}

/** كم جوال ينتظر الاعتماد الآن: لتنبيه من في الإعدادات. */
async function pendingDevices(request: Request, env: Env, now: number): Promise<Response> {
  const claims = await requireIdentity(request, env, now);
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  const gate = await sessionGate(env, claims);
  if (!gate.ok) return gate.response;
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM device_requests WHERE approved_at IS NULL AND consumed_at IS NULL AND expires_at > ?',
  )
    .bind(now)
    .first<{ n: number }>();
  return json({ pending: Number(row?.n ?? 0) });
}

async function logoutDevice(request: Request, env: Env, now: number): Promise<Response> {
  const claims = await requireIdentity(request, env, now);
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  await env.DB.prepare(
    `UPDATE trusted_devices SET revoked_at = ?
      WHERE device_id = ? AND user_id = ? AND revoked_at IS NULL`,
  )
    .bind(now, claims.deviceId, claims.userId)
    .run();
  return new Response(null, { status: 204 });
}

async function logoutAll(request: Request, env: Env, now: number): Promise<Response> {
  const claims = await requireIdentity(request, env, now);
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  const result = await env.DB.prepare(
    `UPDATE trusted_devices SET revoked_at = ?
      WHERE user_id = ? AND revoked_at IS NULL`,
  )
    .bind(now, claims.userId)
    .run();
  return json({ revoked: result.meta.changes ?? 0 });
}

export default {
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(collectTimelines(env, { now: event.scheduledTime, scheduled: true }));
    ctx.waitUntil(purgeExpired(env, event.scheduledTime));
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const now = Date.now();
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    // بوابة قطع إصدارات Stable القديمة: تعمل قبل أي استعلام D1 أو تحقق هوية.
    const gated = evaluateVersionGate(path, request, env, cors);
    if (gated) return gated;

    try {
      if (path === '/v1/server/bootstrap' && request.method === 'POST') {
        const response = await bootstrapServer(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/prejoin' && request.method === 'GET') {
        const response = await serverPrejoin(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/snapshot' && request.method === 'GET') {
        const maybeClaims = await requireIdentity(request, env, now).catch(() => null);
        if (maybeClaims) {
          const gate = await sessionGate(env, maybeClaims);
          if (!gate.ok) return new Response(gate.response.body, { status: gate.response.status, headers: { ...JSON_HEADERS, ...cors } });
        }
        const response = await serverSnapshot(request, env, maybeClaims?.userId ?? null, now);
        const extraHeaders: Record<string, string> = { ...cors };
        const etag = response.headers.get('etag');
        if (etag) extraHeaders.etag = etag;
        if (response.status === 304) return new Response(null, { status: 304, headers: extraHeaders });
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...extraHeaders } });
      }
      if (path === '/v1/membership/request' && request.method === 'POST') {
        const response = await createMembershipRequest(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/membership/cancel' && request.method === 'POST') {
        const response = await cancelMembershipRequest(request, env);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/membership/status' && request.method === 'GET') {
        const response = await membershipRequestStatus(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust/recover' && request.method === 'POST') {
        const response = await consumeTrustRecoveryCode(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }

      if (path === '/v1/device/pair' && request.method === 'POST') {
        const response = await pairDevice(request, env, now);
        return new Response(response.body, {
          status: response.status,
          headers: { ...JSON_HEADERS, ...cors },
        });
      }
      if ((path === '/v1/device/request' || path === '/v1/device/claim') && request.method === 'POST') {
        const response =
          path === '/v1/device/request' ? await requestDevice(request, env, now) : await claimDevice(request, env, now);
        return new Response(response.body, {
          status: response.status,
          headers: { ...JSON_HEADERS, ...cors },
        });
      }
      if (path === '/v1/device/recover' && request.method === 'POST') {
        const response = await recoverDevice(request, env, now);
        return new Response(response.body, {
          status: response.status,
          headers: { ...JSON_HEADERS, ...cors },
        });
      }
      if (path === '/v1/session' && request.method === 'POST') {
        const response = await issueSession(request, env, now);
        return new Response(response.body, {
          status: response.status,
          headers: { ...JSON_HEADERS, ...cors },
        });
      }
      if (path === '/v1/device/approve' && request.method === 'POST') {
        const response = await approveDeviceCode(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/device/pending' && request.method === 'GET') {
        const response = await pendingDevices(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/device/logout' && request.method === 'POST') {
        const response = await logoutDevice(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...cors } });
      }
      if (path === '/v1/device/logout-all' && request.method === 'POST') {
        const response = await logoutAll(request, env, now);
        return new Response(response.body, {
          status: response.status,
          headers: { ...JSON_HEADERS, ...cors },
        });
      }

      // Together قبل البوابة العامة: WebSocket المتصفح يحمل التوكن بروتوكولًا فرعيًا لا ترويسة
      if (path.startsWith('/v1/together/')) {
        const tClaims = await requireIdentity(request, env, now);
        if (tClaims) {
          const tGate = await sessionGate(env, tClaims);
          if (!tGate.ok) {
            return new Response(tGate.response.body, { status: tGate.response.status, headers: { ...JSON_HEADERS, ...cors } });
          }
        }
      }
      const together = await togetherRoute(path, request, env, now);
      if (together) {
        if (together.status === 101) return together;
        return new Response(together.body, { status: together.status, headers: { ...JSON_HEADERS, ...cors } });
      }

      const accountResponse = await accountRoute(path, request, env, now);
      if (accountResponse) {
        return new Response(accountResponse.body, { status: accountResponse.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      // ما انتهت نافذة تراجعه يُمسح قبل أن تُرسم قائمة «من يتابع؟»
      if (path === '/v1/accounts' && request.method === 'GET') await purgeExpired(env, now);

      // Health + account chooser stay public exactly as before. Profile images
      // too: `<img>` sends no identity, and the id is an unguessable content hash.
      if (
        path === '/health' ||
        (path === '/v1/accounts' && request.method === 'GET') ||
        (path.startsWith('/v1/media/') && request.method === 'GET') ||
        // فحص الجوال الدوري: رمز الإشعارات الضيق لا الجلسة، ويفحصه notify-device.ts نفسه
        ((path === '/v1/notify/pending' && request.method === 'GET') ||
          (path === '/v1/notify/seen' && request.method === 'POST') ||
          (path === '/v1/notify/device' && request.method === 'DELETE'))
      ) {
        return legacyWorker.fetch(request, env, ctx);
      }

      const claims = await requireIdentity(request, env, now);
      if (!claims) return json({ error: 'unauthorized' }, { status: 401 }, cors);
      // فحص واحد مفهرس بالمفتاح الأساسي: يرفض الحساب المحذوف أو الموقوف أو الجهاز الملغي فورًا
      // دون انتظار انتهاء صلاحية التوكن (15 دقيقة) وبنفس كلفة استعلام واحد فقط.
      const gate = await sessionGate(env, claims);
      if (!gate.ok) return new Response(gate.response.body, { status: gate.response.status, headers: { ...JSON_HEADERS, ...cors } });

      if (path === '/v1/latest/collector-policy' && request.method === 'GET') {
        return json(await collectorPolicy(env), {}, cors);
      }
      // Exclusive test blocks the obsolete ingestion path even for older clients.
      // Keep historical GETs, account maintenance and both latest threads intact.
      if (request.method === 'POST' && (path === '/v1/updates/observe' || path.startsWith('/v1/source-latest'))) {
        const { mode } = await collectorPolicy(env);
        if (mode === 'exclusive') return json({ error: 'legacy_collectors_disabled' }, { status: 409 }, cors);
        if (mode === 'manga-local') {
          if (path.startsWith('/v1/source-latest')) return json({ error: 'legacy_manga_disabled' }, { status: 409 }, cors);
          // Mixed legacy batches are rejected rather than falsely acknowledging lost manga observations.
          const body = await request.clone().json().catch(() => null) as { works?: { section?: unknown }[] } | null;
          if (Array.isArray(body?.works) && body.works.some(work => work?.section === 'manga')) {
            return json({ error: 'legacy_manga_disabled' }, { status: 409 }, cors);
          }
        }
      }

      // لوحة المالك: الشارة تُفحص في القاعدة لكل عملية (admin.ts)
      if (path === '/v1/membership/pending' && request.method === 'GET') {
        const response = await listPendingMembershipRequests(env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/membership/decide' && request.method === 'POST') {
        const response = await decideMembershipRequest(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/admin/end-membership' && request.method === 'POST') {
        const response = await endMemberMembership(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/meta' && (request.method === 'POST' || request.method === 'PATCH')) {
        const response = await updateServerMeta(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/invites' && request.method === 'GET') {
        const response = await listServerInvites(env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/invites' && request.method === 'POST') {
        const response = await createServerInvite(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/invites/revoke' && request.method === 'POST') {
        const response = await revokeServerInvite(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/account/password' && request.method === 'POST') {
        const response = await updatePassword(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust' && request.method === 'GET') {
        const response = await listTrust(env, claims.userId);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust/add' && request.method === 'POST') {
        const response = await addTrustedMember(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust/remove' && request.method === 'POST') {
        const response = await removeTrustedMember(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust/issue-code' && request.method === 'POST') {
        const response = await issueTrustRecoveryCode(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }

      const admin = await adminRoute(path, request, env, now, claims.userId);
      if (admin) return new Response(admin.body, { status: admin.status, headers: { ...JSON_HEADERS, ...cors } });

      // Temporary B2 adapter: old sync handlers receive a legacy token generated
      // inside the Worker. The browser never sees or can mint this token. B3 can
      // delete the adapter after transport/auth migration is complete.
      const internalToken = await mintToken(claims.userId, env.VANTARA_SESSION_SECRET, now);
      const headers = new Headers(request.headers);
      headers.set('authorization', `Bearer ${internalToken}`);
      const delegated = new Request(request, { headers });
      return legacyWorker.fetch(delegated, env, ctx);
    } catch (error) {
      // B10: نفس قاعدة البوابة الأخرى — الرسالة تبقى، والمعرّف يخرج
      const correlationId = correlationIdFrom(request.headers.get(CORRELATION_HEADER));
      console.error(
        'sync-worker secure gate',
        correlationId,
        error instanceof Error ? error.message : error,
      );
      return json({ error: 'internal', correlationId }, { status: 500 }, {
        ...cors,
        [CORRELATION_HEADER]: correlationId,
      });
    }
  },
};
