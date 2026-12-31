/**
 * B2 security gate around the legacy sync worker.
 *
 * Publicly exposed auth is v2 only: a trusted device proves possession of a
 * random credential, then receives a 15-minute VANTARA identity token. The
 * old worker implementation stays behind this wrapper temporarily so B2 can
 * replace authentication without rewriting sync semantics in the same patch.
 */

import { adminRoute, consumeResetKey, isOwner, isSuspended } from './admin.ts';
import { handleTranslationKey, TRANSLATION_KEY_PATH } from './translation-key.ts';
import {
  CORRELATION_HEADER,
  correlationIdFrom,
  mintIdentityToken,
  verifyIdentityToken,
} from '@vantara/domain';
import legacyWorker from './index.ts';
import { INTERNAL_DEVICE_HEADER } from './latest-threads.ts';
import { collectTimelines } from './collectors.ts';
import { collectorPolicy, collectorStatus } from './collector-policy.ts';
import { togetherRoute } from './together.ts';
export { TogetherRoom } from './together.ts';
import { bearerFrom, mintToken } from './session.ts';
import { cancelDeletion, checkPin, createAccount, grantPin, grantValid, lifecycleOf, pinOf, purgeAccount, purgeExpired, requestDeletion, updatePin } from './accounts.ts';
import {
  addTrustedMember,
  bindMemberDeviceUser,
  adoptServer,
  bootstrapServer,
  readOwner,
  recoverOwner,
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
import { evaluateVersionGate, normalizeChannel, normalizePlatform } from './version-gate.ts';
import { completeSecurityEvents, confirmSecurityEvent, listSecurityEvents, NEW_DEVICE_MS, newDeviceGuard, priorSecrets, recordSecurityEvent, undoSecurityEvent } from './security-events.ts';
import { archiveAccount, createMemberAccount, restoreArchived, returnableAccounts } from './member-return.ts';
import { ifMissing, unavailableResponse } from './db-errors.ts';
import { ownerProofGate, PROVE_OWNER, proveOwner } from './owner-proof.ts';
import { ownerReturn } from './owner-return.ts';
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

  // جهاز مقبول في الخادم يفتح حسابًا لأول مرة: بأقوى رمز عليه (كلمة المرور ثم PIN)، وبلا رمز مباشرة مع تنبيه
  // لأجهزة صاحبه. الرمز مسؤولية صاحبه: لا موافقة من المالك تغني عنه ولا تُطلب (قرار المالك، 5 ديسمبر 2026).
  let pinVerified = false;
  if (!trusted) {
    // لا يُكشف وجود الحساب ولا العضوية لجهاز غير عضو
    const membershipRow = await env.DB.prepare(`SELECT status, credential_hash FROM server_memberships WHERE device_id = ?`)
      .bind(deviceId)
      .first<{ status: string; credential_hash: string | null }>()
      .catch(ifMissing);
    const bootstrapped = await env.DB.prepare('SELECT 1 AS ok FROM server_bootstrap WHERE id = 1')
      .first<{ ok: number }>()
      .catch(ifMissing);
    const activeMember = membershipRow?.status === 'ACTIVE';
    // العضوية مربوطة ببرهان الجهاز المقبول: معرّف جهاز عضو وحده لا يفتح محاولة رمز من جهاز آخر
    let memberProven = Boolean(activeMember && membershipRow?.credential_hash != null && membershipRow.credential_hash === credentialHash);
    if (activeMember && membershipRow?.credential_hash == null) {
      const provenLegacy = await env.DB.prepare(
        'SELECT 1 AS ok FROM trusted_devices WHERE device_id = ? AND credential_hash = ? AND revoked_at IS NULL LIMIT 1',
      ).bind(deviceId, credentialHash).first<{ ok: number }>();
      memberProven = Boolean(provenLegacy);
    }
    const legacyOpen = !bootstrapped && membershipRow?.status !== 'ENDED';

    // الجهاز نفسه كان موثوقًا لهذا الحساب باعتماده القديم (المشترك قبل فصل الاعتماد لكل خادم)، والتطبيق تقاعد ذلك
    // الاعتماد بعد أن قُبل اعتماده الجديد في حساب آخر. العضوية النشطة المربوطة باعتماده الحالي تثبت أنه الجهاز نفسه:
    // تنتقل ثقته السابقة غير الملغاة إلى اعتماده الحالي بلا موافقة جديدة. PIN وكلمة المرور يبقيان كما هما (يُسأل
    // عنهما بعد هذا، وإذن PIN القديم يُمسح). لا يستفيد جهاز بلا عضوية، ولا عضوية بلا اعتماد مربوط، ولا صف ملغى.
    if (activeMember && membershipRow?.credential_hash && membershipRow.credential_hash === credentialHash) {
      const carried = await env.DB.prepare(
        `UPDATE trusted_devices SET credential_hash = ?, last_used_at = ?, pin_grant_hash = NULL
          WHERE device_id = ? AND user_id = ? AND revoked_at IS NULL AND credential_hash <> ?`,
      ).bind(credentialHash, now, deviceId, userId, credentialHash).run().catch(ifMissing);
      if ((carried?.meta?.changes ?? 0) === 1) trusted = { ok: 1 };
    }

    if (!trusted && (memberProven || (legacyOpen && !activeMember))) {
      const account = await env.DB.prepare(
        `SELECT lifecycle FROM accounts WHERE user_id = ? AND lifecycle IN ('ACTIVE', 'ARCHIVED') AND suspended_at IS NULL`,
      )
        .bind(userId)
        .first<{ lifecycle: string }>()
        .catch(ifMissing);
      const passwordEnabled = account ? await hasPassword(env, userId) : false;
      const accountPin = account && memberProven && !passwordEnabled ? await pinOf(env, userId) : null;
      let proven = false;
      if (passwordEnabled) {
        if (body?.['password'] !== undefined) {
          const pwCheck = await verifyPassword(env, userId, body['password'], now);
          if (!pwCheck.ok) return json(pwCheck, { status: pwCheck.error === 'password_locked' ? 429 : 401 });
          // السر الأقوى أثبت صاحب الحساب على الجهاز الجديد: الـPIN قفل شاشة الاختيار بعد الخروج، لا سؤال ثانٍ هنا
          proven = pinVerified = true;
        } else if (memberProven) {
          return json({ error: 'password_required' }, { status: 401 });
        }
      } else if (accountPin) {
        if (body?.['pin'] === undefined) return json({ error: 'pin_required', digits: accountPin.digits }, { status: 401 });
        const check = await checkPin(env, userId, body['pin'], now);
        if (!check.ok) return json(check, { status: check.error === 'pin_locked' ? 429 : 401 });
        proven = pinVerified = true;
      } else if (account && memberProven) {
        // صاحب الحساب أخرج هذا الجهاز منه («لست أنا» أو «أجهزتي»): لا يرجع إليه بلا رمز
        // إلا إن قَبِل المالك الجهاز من جديد بعد إخراجه: قبوله الجديد كقبول جهاز جديد، وإلا انحبس من أُخرج ثم رجع
        const putOut = await env.DB.prepare(
          `SELECT 1 AS ok FROM trusted_devices WHERE device_id = ? AND user_id = ? AND revoked_at IS NOT NULL
             AND revoked_at > COALESCE((SELECT MAX(decided_at) FROM membership_requests WHERE device_id = ? AND status = 'APPROVED' AND credential_hash = ?), 0)`,
        ).bind(deviceId, userId, deviceId, credentialHash).first<{ ok: number }>();
        if (putOut) return json({ error: 'device_revoked' }, { status: 403 });
        // حساب بلا كلمة مرور ولا PIN: الجهاز المقبول في الخادم يدخله مباشرة (قرار المالك، 5 ديسمبر 2026).
        // صاحب الحساب يرى «انفتح حسابك من جهاز جديد» على أجهزته، ويُخرجه بـ«لست أنا» (security-events.ts).
        proven = true;
      }
      if (proven && account) {
        // الرجوع يعيد المؤرشف للنشاط، بشرط مقعد شاغر (المؤرشف خارج حد العشرة)
        if (account.lifecycle === 'ARCHIVED' && !(await restoreArchived(env, userId, now))) {
          return json({ error: 'limit_reached' }, { status: 409 });
        }
        await env.DB.prepare(
          `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, NULL)
           ON CONFLICT(device_id, user_id) DO UPDATE SET credential_hash = excluded.credential_hash, last_used_at = excluded.last_used_at, revoked_at = NULL,
             pin_grant_hash = NULL, owner_proof_due = NULL`, // كلمة المرور إن وُجدت أُثبتت أعلاه (owner-proof.ts). جهاز رجع بعد إلغاء لا يستعمل إذن PIN قديمًا: يثبت PIN من جديد
        )
          .bind(deviceId, userId, credentialHash, now, now)
          .run();
        if (activeMember) await bindMemberDeviceUser(env, deviceId, userId);
        // كل حساب ينفتح على جهاز لأول مرة يظهر لأجهزته الأقدم، ومنها يُخرَج بضغطة
        await recordSecurityEvent(env, { userId, kind: 'device_added', actorDeviceId: deviceId, actorAddedAt: now, prior: null, pendingRevocations: [], now });
        trusted = { ok: 1 };
      }
    }
  }
  if (!trusted) {
    // جهاز أنهى المالك عضويته: سبب واضح بدل «جهاز غير معتمد»
    const ended = await env.DB.prepare(`SELECT 1 AS ok FROM server_memberships WHERE device_id = ? AND status = 'ENDED'`)
      .bind(deviceId).first<{ ok: number }>().catch(ifMissing);
    if (ended) return json({ error: 'membership_ended' }, { status: 403 });
    // جهاز كان على هذا الحساب وأخرجه صاحبه: السبب الحقيقي، ببرهان الجهاز نفسه
    const putOut = await env.DB.prepare(
      'SELECT 1 AS ok FROM trusted_devices WHERE device_id = ? AND user_id = ? AND credential_hash = ? AND revoked_at IS NOT NULL',
    ).bind(deviceId, userId, credentialHash).first<{ ok: number }>();
    if (putOut) return json({ error: 'device_revoked' }, { status: 401 });
    return json({ error: 'device_untrusted' }, { status: 401 });
  }
  // جهاز معتمد لحساب مؤرشف: صاحبه يرجع منه مباشرة، بشرط مقعد شاغر
  const archived = await env.DB.prepare(`SELECT 1 AS ok FROM accounts WHERE user_id = ? AND lifecycle = 'ARCHIVED' AND suspended_at IS NULL`)
    .bind(userId)
    .first<{ ok: number }>();
  if (archived && !(await restoreArchived(env, userId, now))) return json({ error: 'limit_reached' }, { status: 409 });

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
    if (pinVerified) {
      pinGrant = await grantPin(env, deviceId, userId);
    } else if (body?.['pin'] !== undefined) {
      const check = await checkPin(env, userId, body['pin'], now);
      if (!check.ok) return json(check, { status: check.error === 'pin_locked' ? 429 : 401 });
      pinGrant = await grantPin(env, deviceId, userId);
    } else if (body?.['forgotPin'] === true && (await hasPassword(env, userId))) {
      // «نسيت الرمز»: كلمة المرور (السر الأقوى) تدخله، ويُزال الرمز فيضع صاحبه رمزًا جديدًا بعد الدخول
      const check = await verifyPassword(env, userId, body?.['password'], now);
      if (!check.ok) return json(check, { status: check.error === 'password_locked' ? 429 : 401 });
      await env.DB.prepare('DELETE FROM account_pins WHERE user_id = ?').bind(userId).run();
      pinCleared = true;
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
  // نوع الجهاز لقائمة «أجهزتي»: خارج استعلام الإصدار الحرج، وفشله (ترحيل 0063 لم يُطبَّق بعد) لا يمنع الدخول
  await env.DB.prepare('UPDATE trusted_devices SET label = ? WHERE device_id = ? AND user_id = ?')
    .bind(deviceLabel(request), deviceId, userId).run().catch(() => {});

  const token = await mintIdentityToken(
    { userId: account.user_id, deviceId },
    env.VANTARA_IDENTITY_SECRET,
    now,
  );
  const pwSet = await hasPassword(env, account.user_id);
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

async function isBootstrapped(env: Env): Promise<boolean> {
  const row = await env.DB.prepare('SELECT 1 AS ok FROM server_bootstrap WHERE id = 1').first<{ ok: number }>().catch(ifMissing);
  return Boolean(row);
}

/** نقاط الحساب: كلها بهوية جلسة سارية، وكلها على الحساب نفسه وحده. */
async function accountRoute(path: string, request: Request, env: Env, now: number): Promise<Response | null> {
  const routes = ['/v1/accounts/create', '/v1/pin', '/v1/accounts/delete', '/v1/accounts/restore', '/v1/accounts/delete/commit'];
  if (request.method !== 'POST' || !routes.includes(path)) return null;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const claims = await requireIdentity(request, env, now);
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  // نفس البوابة العامة: موقوف أو جهاز ملغى لا يغيّر شيئًا في حسابه
  const blocked = await sessionGate(env, claims, { allowPendingDelete: true });
  if (blocked) return blocked;
  const limited = await ownerProofGate(env, claims, path);
  if (limited) return limited;
  const state = await lifecycleOf(env, claims.userId);
  if (!state) return json({ error: 'unknown_account' }, { status: 404 });
  const finishing = path === '/v1/accounts/restore' || path === '/v1/accounts/delete/commit';
  if (state.lifecycle !== 'ACTIVE' && !finishing) return json({ error: 'account_deleted', state: state.lifecycle }, { status: 410 });

  if (path === '/v1/accounts/create') {
    // الحسابات تُنشأ بقبول طلب انضمام، أو بيد مالك الخادم؛ لا من أي عضو
    if (!(await isOwner(env, claims.userId))) return json({ error: 'owner_only' }, { status: 403 });
    const out = await createAccount(env, now, body);
    if (!out.ok) return json({ error: out.error }, { status: out.status });
    // يُفتح من جهاز المالك الذي أنشأه وحده (ملف لطفل مثلًا)، بنفس إثبات هذا الجهاز؛ لا من أي جهاز آخر
    await env.DB.prepare(
      `INSERT OR IGNORE INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       SELECT device_id, ?, credential_hash, ?, ?, NULL FROM trusted_devices
        WHERE device_id = ? AND user_id = ? AND revoked_at IS NULL`,
    )
      .bind(out.account.userId, now, now, claims.deviceId, claims.userId)
      .run();
    return json({ account: out.account });
  }
  if (path === '/v1/pin') {
    const guard = await newDeviceGuard(env, claims, now);
    const prior = guard ? await priorSecrets(env, claims.userId) : null;
    const out = await updatePin(env, now, claims.userId, claims.deviceId, body);
    if (!out.ok) {
      const { status, ...rest } = out;
      return json(rest, { status });
    }
    if (guard) {
      const event = await recordSecurityEvent(env, {
        userId: claims.userId, kind: out.enabled ? 'pin_set' : 'pin_removed', actorDeviceId: claims.deviceId,
        actorAddedAt: guard.addedAt, prior, pendingRevocations: [], now,
      });
      return json({ ...out, undoUntil: event.undoUntil });
    }
    return json(out);
  }
  if (path === '/v1/accounts/delete') {
    const guard = await newDeviceGuard(env, claims, now);
    if (guard) return json({ error: 'new_device_restricted', retryAt: guard.addedAt + NEW_DEVICE_MS }, { status: 403 });
    if (await hasPassword(env, claims.userId)) {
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

/**
 * البوابة الواحدة لكل مسار محمي: حساب محذوف أو موقوف أو جهاز ملغى يُرفض فورًا،
 * دون انتظار انتهاء التوكن (15 دقيقة)، باستعلام واحد بالمفتاح الأساسي.
 */
async function sessionGate(
  env: Env,
  claims: { userId: string; deviceId: string },
  { allowPendingDelete = false } = {},
): Promise<Response | null> {
  const gate = await env.DB.prepare(
    `SELECT a.lifecycle, a.suspended_at, a.delete_requested_by, t.revoked_at, t.device_id AS trusted
       FROM accounts a
       LEFT JOIN trusted_devices t ON t.device_id = ? AND t.user_id = a.user_id
      WHERE a.user_id = ?`,
  )
    .bind(claims.deviceId, claims.userId)
    .first<{ lifecycle: string; suspended_at: number | null; delete_requested_by: string | null; revoked_at: number | null; trusted: string | null }>();
  // المالك أنهى العضوية (حذف بمهلة ساعة بيد غير صاحب الحساب): يُقال صراحة، فيأخذ العضو نسخته ولا يُقال له
  // «بدأ حذفه من جهاز آخر». النسخ القديمة لا تعرف هذا الرمز فتتجاهله كما كانت تتجاهل PENDING_DELETE.
  if (gate?.lifecycle === 'PENDING_DELETE' && gate.delete_requested_by && gate.delete_requested_by !== claims.userId) {
    return json({ error: 'membership_ended', state: 'PENDING_DELETE' }, { status: 410 });
  }
  if (!gate || gate.lifecycle === 'DELETED' || (gate.lifecycle !== 'ACTIVE' && !allowPendingDelete)) {
    return json({ error: 'account_deleted', state: gate?.lifecycle ?? null }, { status: 410 });
  }
  if (gate.suspended_at != null) return json({ error: 'account_suspended' }, { status: 403 });
  if (gate.trusted == null || gate.revoked_at != null) return json({ error: 'device_revoked' }, { status: 401 });
  return null;
}

async function requireIdentity(request: Request, env: Env, now: number) {
  const token = bearerFrom(request);
  if (!token) return null;
  return verifyIdentityToken(token, env.VANTARA_IDENTITY_SECRET, now);
}

/**
 * ترحيل اعتماد الجهاز (Atomic Credential Migration): الجهاز يثبت حيازة اعتماده الحالي الذي يثق به هذا الخادم، ويستبدله
 * باعتماد جديد خاص بهذا الخادم وحده. يُحدَّث فقط ما يطابق الاعتماد القديم لهذا الجهاز، في دفعة واحدة. إعادة الطلب نفسه
 * بعد نجاحه (انقطاع قبل وصول الرد) تُجاب «تم من قبل». اعتماد قديم لا يعرفه الخادم: old_untrusted، وإعادة الثقة عبر
 * المسارات المصرّح بها (PIN أو كلمة السر أو قبول المالك)، بلا أي تجاوز.
 */
async function rotateDeviceCredential(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'] : '';
  const oldCredential = body?.['oldCredential'];
  const newCredential = body?.['newCredential'];
  if (deviceId.length < 8 || !validSecretPart(oldCredential) || !validSecretPart(newCredential) || oldCredential === newCredential) {
    return json({ error: 'bad_request' }, { status: 400 });
  }
  const [oldHash, newHash] = await Promise.all([
    hashDeviceSecret(oldCredential, env.VANTARA_DEVICE_PEPPER),
    hashDeviceSecret(newCredential, env.VANTARA_DEVICE_PEPPER),
  ]);
  const [moved, memberMoved, requestMoved] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE trusted_devices SET credential_hash = ?, last_used_at = ?
        WHERE device_id = ? AND credential_hash = ? AND revoked_at IS NULL`,
    ).bind(newHash, now, deviceId, oldHash),
    env.DB.prepare("UPDATE server_memberships SET credential_hash = ? WHERE device_id = ? AND credential_hash = ? AND status = 'ACTIVE'").bind(newHash, deviceId, oldHash),
    env.DB.prepare(`UPDATE membership_requests SET credential_hash = ? WHERE device_id = ? AND credential_hash = ? AND status = 'PENDING' AND expires_at > ?`).bind(newHash, deviceId, oldHash, now),
  ]);
  const rotated = Number(moved?.meta?.changes ?? 0);
  // A device may be admitted (or pending admission) before it has any trusted account.
  // A successful membership/request rotation must not be reported as old_untrusted.
  if (rotated > 0 || (memberMoved?.meta?.changes ?? 0) > 0 || (requestMoved?.meta?.changes ?? 0) > 0) return json({ rotated });
  const already = await env.DB.prepare(
    `SELECT 1 AS ok FROM trusted_devices WHERE device_id = ? AND credential_hash = ? AND revoked_at IS NULL
     UNION ALL SELECT 1 AS ok FROM server_memberships WHERE device_id = ? AND credential_hash = ? AND status = 'ACTIVE'
     UNION ALL SELECT 1 AS ok FROM membership_requests WHERE device_id = ? AND credential_hash = ? AND status = 'PENDING' AND expires_at > ?
     LIMIT 1`,
  ).bind(deviceId, newHash, deviceId, newHash, deviceId, newHash, now).first<{ ok: number }>();
  if (already) return json({ rotated: 0, already: true });
  return json({ error: 'old_untrusted' }, { status: 401 });
}

async function logoutDevice(request: Request, env: Env, now: number): Promise<Response> {
  const claims = await requireIdentity(request, env, now);
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL
        WHERE device_id = ? AND user_id = ? AND revoked_at IS NULL`,
    ).bind(now, claims.deviceId, claims.userId),
    env.DB.prepare('DELETE FROM notify_devices WHERE user_id = ? AND device_id = ?').bind(claims.userId, claims.deviceId),
  ]);
  return new Response(null, { status: 204 });
}

async function logoutAll(request: Request, env: Env, now: number): Promise<Response> {
  const claims = await requireIdentity(request, env, now);
  if (!claims) return json({ error: 'unauthorized' }, { status: 401 });
  // جهاز أُلغي (ضاع وأُخرج) لا يُخرج بقية أجهزة الحساب برمزه الباقي: بوابة الجلسة نفسها
  const blocked = (await sessionGate(env, claims)) ?? (await ownerProofGate(env, claims, '/v1/device/logout-all'));
  if (blocked) return blocked;
  // جهاز جديد على الحساب لا يُخرج الأجهزة الأقدم منه فورًا: يتأجل إخراجها حتى تنتهي مهلة «لست أنا»
  const guard = await newDeviceGuard(env, claims, now);
  if (guard) {
    const olderSet = new Set(guard.older);
    const immediate = [claims.deviceId, ...guard.others.filter((id) => !olderSet.has(id))];
    const batch = immediate.map((deviceId) =>
      env.DB.prepare(
        `UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL
          WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL`,
      ).bind(now, claims.userId, deviceId),
    );
    const results = batch.length ? await env.DB.batch(batch) : [];
    const revoked = results.reduce((sum, r) => sum + Number(r?.meta?.changes ?? 0), 0);
    const event = await recordSecurityEvent(env, {
      userId: claims.userId,
      kind: 'logout_all',
      actorDeviceId: claims.deviceId,
      actorAddedAt: guard.addedAt,
      prior: null,
      pendingRevocations: guard.older,
      now,
    });
    return json({ revoked, pending: true, undoUntil: event.undoUntil });
  }
  // رموز إشعارات الجوال تسقط معها: «الخروج من كل الأجهزة» يشمل الجهاز الضائع الذي ما زال يفحص الإشعارات
  const [result] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL
        WHERE user_id = ? AND revoked_at IS NULL`,
    ).bind(now, claims.userId),
    env.DB.prepare('DELETE FROM notify_devices WHERE user_id = ?').bind(claims.userId),
  ]);
  return json({ revoked: result?.meta?.changes ?? 0 });
}

/** نوع الجهاز كما يعلنه التطبيق نفسه (منصة وقناة)، لا نص حر من الطلب. */
function deviceLabel(request: Request): string {
  return `${normalizePlatform(request.headers.get('x-vantara-platform'))}:${normalizeChannel(request.headers.get('x-vantara-channel'))}`;
}

/** مرجع ثابت لجهاز في قائمة صاحبه، لا يكشف معرّف الجهاز نفسه (المعرّف نصف برهانه). */
async function deviceRef(env: Env, deviceId: string): Promise<string> {
  return (await hashDeviceSecret(`devref:${deviceId}`, env.VANTARA_DEVICE_PEPPER)).slice(0, 24);
}

/** «أجهزتي»: الأجهزة الداخلة على هذا الحساب الآن، والجهاز الحالي معلَّم. */
async function listDevices(env: Env, claims: { userId: string; deviceId: string }): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT device_id, label, created_at, last_used_at FROM trusted_devices
      WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_used_at DESC LIMIT 50`,
  ).bind(claims.userId).all<{ device_id: string; label: string | null; created_at: number; last_used_at: number }>();
  const devices = await Promise.all((results ?? []).map(async (row) => {
    const [platform, channel] = String(row.label ?? '').split(':');
    return {
      ref: await deviceRef(env, row.device_id),
      platform: platform || null,
      channel: channel || null,
      addedAt: row.created_at,
      lastUsedAt: row.last_used_at,
      current: row.device_id === claims.deviceId,
    };
  }));
  return json({ devices });
}

/** يُخرج جهازًا واحدًا (ضاع أو بِيع) من هذا الحساب: جلسته تسقط فورًا، ولا إشعارات تصله. الجهاز الحالي يخرج بالخروج نفسه. */
async function revokeDevice(request: Request, env: Env, claims: { userId: string; deviceId: string }, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const ref = typeof body?.['ref'] === 'string' ? body['ref'] : '';
  if (!ref) return json({ error: 'bad_request' }, { status: 400 });
  const { results } = await env.DB.prepare(
    'SELECT device_id FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL',
  ).bind(claims.userId).all<{ device_id: string }>();
  let target: string | null = null;
  for (const row of results ?? []) if ((await deviceRef(env, row.device_id)) === ref) target = row.device_id;
  if (!target) return json({ error: 'unknown_device' }, { status: 404 });
  if (target === claims.deviceId) return json({ error: 'current_device' }, { status: 409 });
  // جهاز جديد على الحساب يُخرج جهازًا أقدم منه: يتأجل حتى تنتهي مهلة «لست أنا»
  const guard = await newDeviceGuard(env, claims, now);
  if (guard?.older.includes(target)) {
    const event = await recordSecurityEvent(env, {
      userId: claims.userId, kind: 'device_revoked', actorDeviceId: claims.deviceId, actorAddedAt: guard.addedAt,
      prior: null, pendingRevocations: [target], now,
    });
    return json({ ok: true, pending: true, undoUntil: event.undoUntil });
  }
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL',
    ).bind(now, claims.userId, target),
    env.DB.prepare('DELETE FROM notify_devices WHERE user_id = ? AND device_id = ?').bind(claims.userId, target),
  ]);
  return json({ ok: true });
}

// /v1/device/pair (5 ديسمبر 2026): رمز الربط لا يُنشأ إلا بأداة سطر أوامر، ويعتمد جهازًا لحساب بلا قبول مالك الخادم
const RETIRED_DEVICE_ROUTES = new Set(['/v1/device/request', '/v1/device/claim', '/v1/device/recover', '/v1/device/approve', '/v1/device/pending', '/v1/device/pair']);

export default {
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(collectTimelines(env, { now: event.scheduledTime, scheduled: true }));
    ctx.waitUntil(purgeExpired(env, event.scheduledTime));
    ctx.waitUntil(completeSecurityEvents(env, event.scheduledTime).catch(() => {}));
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
      if (path === '/v1/server/recover-owner' && request.method === 'POST') {
        const asked = (await request.clone().json().catch(() => null)) as { deviceId?: unknown } | null;
        const ownerBefore = (await readOwner(env))?.user_id;
        const prior = ownerBefore ? await priorSecrets(env, ownerBefore) : null;
        const response = await recoverOwner(request, env, now);
        const text = await response.text();
        const recovered = response.ok ? (JSON.parse(text) as { user?: { userId?: string } }) : null;
        // الاسترجاع يظهر على أجهزة المالك الأخرى، ومنها يُلغى بـ«لست أنا» لو لم يكن هو
        if (recovered?.user?.userId && typeof asked?.deviceId === 'string') {
          await recordSecurityEvent(env, { userId: recovered.user.userId, kind: 'owner_recovered', actorDeviceId: asked.deviceId.trim(), actorAddedAt: now, prior: recovered.user.userId === ownerBefore ? prior : null, pendingRevocations: [], now });
        }
        return new Response(text, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/owner-return' && request.method === 'POST') {
        const asked = (await request.clone().json().catch(() => null)) as { deviceId?: unknown } | null;
        const response = await ownerReturn(request, env, now);
        const text = await response.text();
        const back = response.ok ? (JSON.parse(text) as { user?: { userId?: string } }) : null;
        // مثل الاسترجاع: يظهر على أجهزة المالك الأخرى، ومنها «لست أنا»
        if (back?.user?.userId && typeof asked?.deviceId === 'string') {
          await recordSecurityEvent(env, { userId: back.user.userId, kind: 'owner_recovered', actorDeviceId: asked.deviceId.trim(), actorAddedAt: now, prior: null, pendingRevocations: [], now });
        }
        return new Response(text, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/adopt' && request.method === 'POST') {
        const claims = await requireIdentity(request, env, now).catch(() => null);
        if (!claims) return json({ error: 'unauthorized' }, { status: 401, headers: cors });
        const blocked = await sessionGate(env, claims);
        const response = blocked ?? (await adoptServer(request, env, claims, now));
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/prejoin' && request.method === 'GET') {
        const response = await serverPrejoin(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/server/snapshot' && request.method === 'GET') {
        const maybeClaims = await requireIdentity(request, env, now).catch(() => null);
        const activeUserId = maybeClaims && !(await sessionGate(env, maybeClaims)) ? maybeClaims.userId : null;
        const response = await serverSnapshot(request, env, activeUserId, now);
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
      // بعد القبول: «أنشئ حسابك»، وتحته حسابات الخادم (member-return.ts)
      if (path === '/v1/membership/accounts' && request.method === 'GET') {
        const response = await returnableAccounts(request, env);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/membership/account' && request.method === 'POST') {
        const response = await createMemberAccount(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      // «لست أنا»: بإثبات الجهاز القديم نفسه لا بجلسة، فمن وضع رمزًا على حساب غيره لا يحبس صاحبه عنه
      if (path === '/v1/security/events' && request.method === 'POST') {
        const response = await listSecurityEvents(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/security/confirm' && request.method === 'POST') {
        const response = await confirmSecurityEvent(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/security/undo' && request.method === 'POST') {
        const response = await undoSecurityEvent(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust/recover' && request.method === 'POST') {
        const response = await consumeTrustRecoveryCode(request, env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }

      // اعتماد الأجهزة القديم انتهى (قرار المالك، 3 ديسمبر 2026): الدخول بطلب انضمام وحده
      if (RETIRED_DEVICE_ROUTES.has(path)) {
        return new Response(JSON.stringify({ error: 'retired', replacement: 'membership' }), {
          status: 410,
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
      if (path === '/v1/device/rotate' && request.method === 'POST') {
        const response = await rotateDeviceCredential(request, env, now);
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
      // خادم شخصي: قائمة أعضائه لأعضائه فقط (جلسة سارية أو جهاز عضو)، لا لأي زائر
      if (path === '/v1/accounts' && request.method === 'GET' && (await isBootstrapped(env))) {
        const viewer = await requireIdentity(request, env, now);
        const allowed = viewer ? !(await sessionGate(env, viewer)) : Boolean(await resolveActiveMemberDevice(request, env));
        if (!allowed) return json({ error: 'unauthorized' }, { status: 401 }, cors);
      }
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
      const blocked = (await sessionGate(env, claims)) ?? (await ownerProofGate(env, claims, path));
      if (blocked) return new Response(blocked.body, { status: blocked.status, headers: { ...JSON_HEADERS, ...cors } });

      if (path === '/v1/latest/collector-policy' && request.method === 'GET') {
        return json(await collectorStatus(env, now), {}, cors);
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
      if (path === '/v1/accounts/archive' && request.method === 'POST') {
        const response = await archiveAccount(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/admin/end-membership' && request.method === 'POST') {
        const response = await endMemberMembership(request, env, claims.userId, now, claims.deviceId);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === PROVE_OWNER && request.method === 'POST' && (await isOwner(env, claims.userId))) {
        const response = await proveOwner(env, claims, (await request.json().catch(() => null)) as Record<string, unknown> | null, now);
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
        const guard = await newDeviceGuard(env, claims, now);
        const prior = guard ? await priorSecrets(env, claims.userId) : null;
        const response = await updatePassword(request, env, claims, now, { deferRevocation: Boolean(guard) });
        if (guard && response.ok) {
          const out = (await response.json()) as Record<string, unknown>;
          const event = await recordSecurityEvent(env, {
            userId: claims.userId, kind: out['hasPassword'] ? 'password_set' : 'password_removed', actorDeviceId: claims.deviceId,
            actorAddedAt: guard.addedAt, prior, pendingRevocations: out['signOutOthers'] ? guard.others : [], now,
          });
          return json({ ...out, undoUntil: event.undoUntil }, {}, cors);
        }
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/devices' && request.method === 'GET') {
        const response = await listDevices(env, claims);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/devices/revoke' && request.method === 'POST') {
        const response = await revokeDevice(request, env, claims, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust' && request.method === 'GET') {
        const response = await listTrust(env, claims.userId);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      // إضافة موثوق وإصدار رمز لغيرك يفتحان حسابًا: لا من جهاز جديد على الحساب وأجهزته الأقدم لم تره بعد
      if ((path === '/v1/trust/add' || path === '/v1/trust/issue-code') && request.method === 'POST') {
        const guard = await newDeviceGuard(env, claims, now);
        if (guard) {
          return new Response(JSON.stringify({ error: 'new_device_restricted', retryAt: guard.addedAt + NEW_DEVICE_MS }), {
            status: 403,
            headers: { ...JSON_HEADERS, ...cors },
          });
        }
        const response = await (path === '/v1/trust/add' ? addTrustedMember : issueTrustRecoveryCode)(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      if (path === '/v1/trust/remove' && request.method === 'POST') {
        const response = await removeTrustedMember(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }

      if (path === TRANSLATION_KEY_PATH) {
        const response = await handleTranslationKey(request, env, claims.userId, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, 'cache-control': 'no-store', ...cors } });
      }
      const admin = await adminRoute(path, request, env, now, claims.userId, claims.deviceId);
      if (admin) return new Response(admin.body, { status: admin.status, headers: { ...JSON_HEADERS, ...cors } });

      // Temporary B2 adapter: old sync handlers receive a legacy token generated
      // inside the Worker. The browser never sees or can mint this token. B3 can
      // delete the adapter after transport/auth migration is complete.
      const internalToken = await mintToken(claims.userId, env.VANTARA_SESSION_SECRET, now);
      const headers = new Headers(request.headers);
      headers.set('authorization', `Bearer ${internalToken}`);
      // الجهاز من الجلسة الموثقة وحدها: ما أرسله العميل بهذا الاسم يُستبدل (آخر التحديثات بين أجهزة الحساب)
      headers.set(INTERNAL_DEVICE_HEADER, claims.deviceId);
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
      const unavailable = unavailableResponse(error, now, { ...cors, [CORRELATION_HEADER]: correlationId });
      if (unavailable) return unavailable;
      return json({ error: 'internal', correlationId }, { status: 500 }, {
        ...cors,
        [CORRELATION_HEADER]: correlationId,
      });
    }
  },
};
