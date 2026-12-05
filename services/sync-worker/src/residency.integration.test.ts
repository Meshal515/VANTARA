/**
 * اختبارات تكامل أمان الخادم الشخصي على D1 حقيقية:
 * 1) حماية /v1/server/bootstrap ضد الاستيلاء (VANTARA_BOOTSTRAP_SECRET + منع التكرار).
 * 2) Server Snapshot مع ETag (304) وحجب بيانات الأعضاء عن غير الأعضاء الفاعلين.
 * 3) دورة حياة طلبات الانضمام + القبول الذري بدون تكرار + سقف 10 حسابات.
 * 4) طرد عضو عبر عدة أجهزة (3 أجهزة + notify_devices) ينهي صلاحيات جميع أجهزته فورًا.
 * 5) كلمة المرور المستقلة + VANTARA Trust (فصل المالك، إبطال الرموز عند إلغاء الثقة، استرداد على جهاز جديد).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const BOOTSTRAP_SECRET = 'bootstrap-secret-for-tests-only-32-chars';
const ctx = { waitUntil: () => {} };

function makeEnv(extra: Record<string, string> = {}) {
  return sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: PEPPER,
    VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET,
    ...extra,
  });
}

async function req(
  env: any,
  path: string,
  { method = 'POST', body, headers = {} }: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const res = await worker.fetch(
    new Request(`https://sync.test${path}`, {
      method,
      body: body === undefined ? null : JSON.stringify(body),
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
    }),
    env,
    ctx,
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { res, json };
}

describe('حماية Bootstrap، وSnapshot، والانضمام، وطرد الأجهزة المتعددة، وVANTARA Trust', () => {
  it('يحمي /v1/server/bootstrap ضد الاستيلاء بدون السر ويمنع إعادة التهيئة بعد إنشاء المالك الأول', async () => {
    const { env } = makeEnv();
    const ownerDevice = { deviceId: 'owner-dev-0001', deviceCredential: 'owner-cred-at-least-32-characters-01' };

    // 1. No secret -> 403
    const noSecret = await req(env, '/v1/server/bootstrap', {
      body: { serverName: 'خادمي', username: 'owner_one', displayName: 'المالك', ...ownerDevice },
    });
    expect(noSecret.res.status).toBe(403);
    expect(noSecret.json.error).toBe('bootstrap_forbidden');

    // 2. Wrong secret -> 403
    const wrongSecret = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': 'wrong-secret-00000000000000000000' },
      body: { serverName: 'خادمي', username: 'owner_one', displayName: 'المالك', ...ownerDevice },
    });
    expect(wrongSecret.res.status).toBe(403);

    // 3. Valid secret -> 200, creates owner & cleans unused rev=0 seeds
    const ok = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: { serverId: 'srv-personal-1', serverName: 'مجلسنا', username: 'Meshal_01', displayName: 'مشعل', ...ownerDevice },
    });
    expect(ok.res.status).toBe(200);
    expect(ok.json.bootstrapped).toBe(true);
    expect(ok.json.user).toMatchObject({ username: 'meshal_01', badge: 'owner' });
    expect(typeof ok.json.token).toBe('string');
    expect(typeof ok.json.memberToken).toBe('string');

    // 4. Second bootstrap attempt even with valid secret -> 409 already_bootstrapped
    const second = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: { serverName: 'استيلاء', username: 'hijacker', displayName: 'مخترق', ...ownerDevice },
    });
    expect(second.res.status).toBe(409);
    expect(second.json.error).toBe('already_bootstrapped');
  });

  it('Server Snapshot يحجب الأعضاء عن غير الأعضاء الفاعلين ويعيد 304 Not Modified عند تطابق ETag', async () => {
    const { env } = makeEnv();
    const ownerDevice = { deviceId: 'owner-dev-0002', deviceCredential: 'owner-cred-at-least-32-characters-02' };
    const boot = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: { serverName: 'العيال', username: 'ngm_owner', displayName: 'Meshal', ...ownerDevice },
    });
    expect(boot.res.status).toBe(200);

    // Stranger / unauthenticated gets ZERO member names/avatars
    const stranger = await req(env, '/v1/server/snapshot', { method: 'GET' });
    expect(stranger.res.status).toBe(200);
    expect(stranger.json.membershipStatus).toBe('NONE');
    expect(stranger.json.members).toEqual([]);

    // Active member via X-Vantara-Server-Member gets authorized member list + ETag
    const memberHeader = `${ownerDevice.deviceId}:${boot.json.memberToken}`;
    const snap1 = await req(env, '/v1/server/snapshot', {
      method: 'GET',
      headers: { 'x-vantara-server-member': memberHeader },
    });
    expect(snap1.res.status).toBe(200);
    expect(snap1.json.membershipStatus).toBe('ACTIVE');
    expect(snap1.json.members).toHaveLength(1);
    expect(snap1.json.members[0].displayName).toBe('Meshal');
    const etag = snap1.res.headers.get('etag');
    expect(etag).toBeTruthy();

    // Conditional request with If-None-Match -> 304 Not Modified (0 bytes)
    const snap2 = await req(env, '/v1/server/snapshot', {
      method: 'GET',
      headers: { 'x-vantara-server-member': memberHeader, 'if-none-match': etag! },
    });
    expect(snap2.res.status).toBe(304);
    expect(snap2.json).toBeNull();
  });

  it('طرد عضو مسجل على 3 أجهزة ينهي صلاحيات جميع أجهزته الثلاثة واشتراكات الإشعارات فورًا', async () => {
    const { env, db } = makeEnv();
    const ownerDevice = { deviceId: 'owner-dev-0003', deviceCredential: 'owner-cred-at-least-32-characters-03' };
    const boot = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: { serverName: 'العيال', username: 'owner_main', displayName: 'Owner', ...ownerDevice },
    });
    const ownerToken = boot.json.token as string;

    // Create member account
    const created = await req(env, '/v1/accounts/create', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: { username: 'friend_multi', displayName: 'صديق' },
    });
    expect(created.res.status).toBe(200);
    const friendId = created.json.account.userId as string;

    // Register 3 separate devices for friend + 3 server_memberships + 2 notify_devices
    const devices = [
      { deviceId: 'friend-phone-01', deviceCredential: 'friend-cred-phone-at-least-32-chars' },
      { deviceId: 'friend-pc-00002', deviceCredential: 'friend-cred-pc-at-least-32-chars-02' },
      { deviceId: 'friend-tab-0003', deviceCredential: 'friend-cred-tab-at-least-32-chars-3' },
    ];
    for (const d of devices) {
      const credHash = await hashDeviceSecret(d.deviceCredential, PEPPER);
      const memHash = await hashDeviceSecret(`member:tok-${d.deviceId}`, PEPPER);
      db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, 1, 1, NULL)').run(d.deviceId, friendId, credHash);
      db.prepare(`INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at) VALUES (?, ?, ?, 'ACTIVE', ?, 1)`).run(d.deviceId, friendId, memHash, boot.json.user.userId);
    }
    db.prepare(`INSERT INTO notify_devices (token_hash, user_id, created_at, last_used_at) VALUES ('nh1', ?, 1, 1)`).run(friendId);
    db.prepare(`INSERT INTO notify_devices (token_hash, user_id, created_at, last_used_at) VALUES ('nh2', ?, 1, 1)`).run(friendId);

    // Verify all 3 devices can issue a session BEFORE kick
    for (const d of devices) {
      const s = await req(env, '/v1/session', { body: { userId: friendId, ...d } });
      expect(s.res.status).toBe(200);
    }

    // Owner kicks friend via /v1/admin/end-membership
    const kicked = await req(env, '/v1/admin/end-membership', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: { userId: friendId },
    });
    expect(kicked.res.status).toBe(200);
    expect(kicked.json.ended).toBe(true);

    // ALL 3 devices MUST now be rejected from /v1/session, with the reason the member can act on
    for (const d of devices) {
      const s = await req(env, '/v1/session', { body: { userId: friendId, ...d } });
      expect(s.res.status).toBe(403);
      expect(s.json.error).toBe('membership_ended');
      expect(s.json.token).toBeUndefined();
    }

    // ALL 3 server_memberships MUST be ENDED & notify_devices MUST be 0!
    const activeMems = db.prepare(`SELECT COUNT(*) AS cnt FROM server_memberships WHERE user_id = ? AND status = 'ACTIVE'`).get(friendId) as { cnt: number };
    const notifyLeft = db.prepare(`SELECT COUNT(*) AS cnt FROM notify_devices WHERE user_id = ?`).get(friendId) as { cnt: number };
    expect(activeMems.cnt).toBe(0);
    expect(notifyLeft.cnt).toBe(0);
  });

  it('VANTARA Trust: المالك لا يملك استردادًا تلقائيًا، وإلغاء الثقة يبطل الرموز المعلقة فورًا، والرمز الصالح يسترد على جهاز جديد', async () => {
    const { env, db } = makeEnv();
    const ownerDevice = { deviceId: 'owner-dev-0004', deviceCredential: 'owner-cred-at-least-32-characters-04' };
    const boot = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: { serverName: 'العيال', username: 'owner_trust', displayName: 'Owner', ...ownerDevice },
    });
    const ownerToken = boot.json.token as string;
    const ownerId = boot.json.user.userId as string;

    // Create member A and member B
    const accA = (await req(env, '/v1/accounts/create', { headers: { authorization: `Bearer ${ownerToken}` }, body: { username: 'alice_a', displayName: 'Alice' } })).json.account;
    const accB = (await req(env, '/v1/accounts/create', { headers: { authorization: `Bearer ${ownerToken}` }, body: { username: 'bob_b', displayName: 'Bob' } })).json.account;

    const tokA = (await req(env, '/v1/session', { body: { userId: accA.userId, ...ownerDevice } })).json.token as string;
    const tokB = (await req(env, '/v1/session', { body: { userId: accB.userId, ...ownerDevice } })).json.token as string;

    // 1. Server Owner tries to issue a recovery code for Alice WITHOUT being trusted -> 403 not_trusted!
    const ownerTry = await req(env, '/v1/trust/issue-code', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: { ownerUserId: accA.userId },
    });
    expect(ownerTry.res.status).toBe(403);
    expect(ownerTry.json.error).toBe('not_trusted');

    // 2. Alice sets a Password and adds Bob as trusted
    const setPw = await req(env, '/v1/account/password', {
      headers: { authorization: `Bearer ${tokA}` },
      body: { action: 'set', password: 'StrongPassword!123' },
    });
    expect(setPw.res.status).toBe(200);

    const addTrust = await req(env, '/v1/trust/add', {
      headers: { authorization: `Bearer ${tokA}` },
      body: { trustedUserId: accB.userId, password: 'StrongPassword!123' },
    });
    expect(addTrust.res.status).toBe(200);

    // 3. Bob issues recovery code #1 for Alice, then Alice revokes Bob -> code #1 MUST be invalidated!
    const code1 = await req(env, '/v1/trust/issue-code', {
      headers: { authorization: `Bearer ${tokB}` },
      body: { ownerUserId: accA.userId },
    });
    expect(code1.res.status).toBe(200);
    expect(typeof code1.json.code).toBe('string');

    await req(env, '/v1/trust/remove', {
      headers: { authorization: `Bearer ${tokA}` },
      body: { trustedUserId: accB.userId },
    });

    const newDevice = { deviceId: 'alice-brand-new-dev', deviceCredential: 'alice-brand-new-cred-32-chars-0001' };
    // 5 ديسمبر 2026: المالك وحده يُدخل الأجهزة خادمه. جهاز لم يُقبل لا يسترد (ولا يحرق الرمز)؛ يطلب الانضمام أولًا
    const notAdmitted = await req(env, '/v1/trust/recover', { body: { username: 'alice_a', code: code1.json.code, ...newDevice } });
    expect(notAdmitted.res.status).toBe(403);
    expect(notAdmitted.json.error).toBe('not_member');
    const asked = await req(env, '/v1/membership/request', { body: { ...newDevice, displayName: 'Alice' } });
    expect((await req(env, '/v1/membership/decide', { headers: { authorization: `Bearer ${ownerToken}` }, body: { requestId: asked.json.requestId, decision: 'approve' } })).res.status).toBe(200);
    const revokedAttempt = await req(env, '/v1/trust/recover', {
      body: { username: 'alice_a', code: code1.json.code, ...newDevice },
    });
    expect(revokedAttempt.res.status).toBe(401);

    // 4. Alice re-trusts Bob, Bob issues code #2, Alice recovers on her new (admitted, not yet trusted) device
    await req(env, '/v1/trust/add', {
      headers: { authorization: `Bearer ${tokA}` },
      body: { trustedUserId: accB.userId, password: 'StrongPassword!123' },
    });
    const code2 = await req(env, '/v1/trust/issue-code', {
      headers: { authorization: `Bearer ${tokB}` },
      body: { ownerUserId: accA.userId },
    });
    expect(code2.res.status).toBe(200);

    const recovered = await req(env, '/v1/trust/recover', {
      body: { username: 'alice_a', code: code2.json.code, ...newDevice },
    });
    expect(recovered.res.status).toBe(200);
    expect(recovered.json.recovered).toBe(true);
    expect(typeof recovered.json.token).toBe('string');

    // Replaying the same 1-time code fails!
    const replay = await req(env, '/v1/trust/recover', {
      body: { username: 'alice_a', code: code2.json.code, ...newDevice },
    });
    expect(replay.res.status).toBe(401);
    expect(db.prepare('SELECT 1 FROM trusted_devices WHERE device_id = ? AND user_id = ? AND revoked_at IS NULL').get(newDevice.deviceId, accA.userId)).toBeTruthy();
    expect(ownerId).toBeTruthy();
  });

  it('طلب الانضمام يُقبل ذريًا مرة واحدة فقط ولا يتضاعف عند موافقتين متزامنتين', async () => {
    const { env } = makeEnv();
    const ownerDevice = { deviceId: 'owner-dev-0005', deviceCredential: 'owner-cred-at-least-32-characters-05' };
    const boot = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: { serverName: 'العيال', username: 'owner_join', displayName: 'Owner', ...ownerDevice },
    });
    const ownerToken = boot.json.token as string;

    const joinReq = await req(env, '/v1/membership/request', {
      body: { deviceId: 'guest-device-0001', deviceCredential: 'guest-credential-000000000001', displayName: 'ضيف جديد' },
    });
    expect(joinReq.res.status).toBe(200);
    expect(joinReq.json.status).toBe('PENDING');

    const { requestId, requestSecret } = joinReq.json;
    const approve1 = await req(env, '/v1/membership/decide', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: { requestId, decision: 'approve' },
    });
    const approve2 = await req(env, '/v1/membership/decide', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: { requestId, decision: 'approve' },
    });
    expect(approve1.res.status).toBe(200);
    expect(approve2.res.status).toBe(409);
    expect(approve2.json.error).toBe('already_processed');

    // Status delivers memberToken ONCE and clears plaintext afterward
    const status1 = await req(env, `/v1/membership/status?requestId=${requestId}`, {
      method: 'GET',
      headers: { 'x-vantara-request-secret': requestSecret },
    });
    expect(status1.res.status).toBe(200);
    expect(status1.json.status).toBe('APPROVED');
    expect(typeof status1.json.memberToken).toBe('string');
    // القبول يُدخل الجهاز وحده: لا حساب ينشأ، وموافقتان لا تمنحان حصتين
    expect(status1.json.userId ?? null).toBeNull();
    const membership = await env.DB.prepare("SELECT account_allowance AS n, user_id FROM server_memberships WHERE device_id = 'guest-device-0001'").first<{ n: number; user_id: string | null }>();
    expect(membership).toMatchObject({ n: 1, user_id: null });
    const approvedRows = await env.DB.prepare("SELECT COUNT(*) AS n FROM membership_requests WHERE status = 'APPROVED'").first<{ n: number }>();
    expect(approvedRows?.n).toBe(1);

    const status2 = await req(env, `/v1/membership/status?requestId=${requestId}`, {
      method: 'GET',
      headers: { 'x-vantara-request-secret': requestSecret },
    });
    expect(status2.json.memberToken).toBeUndefined();
  });

  it('الأمان الجذري: منع تصعيد الصلاحيات تحت invite_auto ومنع تجاوز العضوية بكلمة المرور وتطهير رابط الصورة', async () => {
    const { env, db } = makeEnv();
    const boot = await req(env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: {
        serverId: 'srv-sec-1',
        serverName: 'خادم محصّن',
        serverAvatar: 'javascript:alert(1)',
        username: 'secowner',
        displayName: 'المالك',
        deviceId: 'owner-sec-dev-0001',
        deviceCredential: 'owner-sec-cred-00000000001',
      },
    });
    expect(boot.res.status).toBe(200);
    const ownerToken = boot.json.token as string;
    const ownerUserId = boot.json.user.userId as string;

    // 1) XSS avatarKey rejected cleanly (stored as null)
    const pre = await req(env, '/v1/server/prejoin', { method: 'GET' });
    expect(pre.json.avatarKey).toBeNull();

    // 2) Owner sets password, updates joinPolicy to invite_auto, creates invite, and sets migration pointer
    expect((await req(env, '/v1/account/password', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: { action: 'set', password: 'super-secret-password' },
    })).res.status).toBe(200);

    const metaUp = await req(env, '/v1/server/meta', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: {
        name: 'خادم محدّث',
        avatarKey: '/v1/media/clean-logo.webp',
        joinPolicy: 'invite_auto',
        migratedToUrl: 'https://new-server.workers.dev',
      },
    });
    expect(metaUp.res.status).toBe(200);
    expect(metaUp.json.avatarKey).toBe('/v1/media/clean-logo.webp');
    expect(metaUp.json.migratedToUrl).toBe('https://new-server.workers.dev');

    // 3) Outsider non-member device CANNOT bypass membership via POST /v1/session even with correct password!
    const bypassAttempt = await req(env, '/v1/session', {
      body: {
        userId: ownerUserId,
        deviceId: 'outsider-dev-9999',
        deviceCredential: 'outsider-cred-000000000099',
        password: 'super-secret-password',
      },
    });
    expect(bypassAttempt.res.status).toBe(401);
    expect(bypassAttempt.json.error).toBe('device_untrusted');

    // 4) Create invite, join member device, create non-owner member account
    const inv = await req(env, '/v1/server/invites', {
      headers: { authorization: `Bearer ${ownerToken}` },
      body: { maxUses: 2, expiresInHours: 24 },
    });
    expect(inv.res.status).toBe(200);
    const memberDevice = { deviceId: 'member-sec-dev-0001', deviceCredential: 'member-sec-cred-0000000001' };
    const joined = await req(env, '/v1/membership/request', {
      body: { ...memberDevice, displayName: 'عضو عادي', inviteToken: inv.json.token },
    });
    expect(joined.json.status).toBe('APPROVED');
    // بعد القبول ينشئ العضو حسابه بنفسه من الجهاز المقبول
    const created = await req(env, '/v1/membership/account', {
      headers: { 'x-vantara-server-member': `${memberDevice.deviceId}:${joined.json.memberToken}` },
      body: { deviceCredential: memberDevice.deviceCredential, displayName: 'عضو عادي' },
    });
    expect(created.res.status).toBe(200);
    const memberId = created.json.userId as string;

    const pendingJoin = await req(env, '/v1/membership/request', {
      body: { deviceId: 'guest-pending-0002', deviceCredential: 'guest-pending-cred-00000002', displayName: 'ضيف منتظر' },
    });
    expect(pendingJoin.json.status).toBe('PENDING');

    // الحساب الجديد معتمد لجهاز العضو وحده
    const memberSess = await req(env, '/v1/session', { body: { userId: memberId, ...memberDevice } });
    expect(memberSess.res.status).toBe(200);
    const memberTokenJwt = memberSess.json.token as string;
    expect((await req(env, '/v1/session', { body: { userId: ownerUserId, ...memberDevice } })).res.status).toBe(401);

    // 5) Non-owner member MUST get 403 on listPending & decideMembershipRequest even when joinPolicy === 'invite_auto'!
    const listAsMember = await req(env, '/v1/membership/pending', {
      method: 'GET',
      headers: { authorization: `Bearer ${memberTokenJwt}` },
    });
    expect(listAsMember.res.status).toBe(403);

    const decideAsMember = await req(env, '/v1/membership/decide', {
      headers: { authorization: `Bearer ${memberTokenJwt}` },
      body: { requestId: pendingJoin.json.requestId, decision: 'approve' },
    });
    expect(decideAsMember.res.status).toBe(403);
  });
});


// ───── هوية الخادم منفصلة عن المجلس (0062، 4 ديسمبر 2026) ─────
describe('server identity is separate from the majlis', () => {
  const MIGRATION = readFileSync(join(import.meta.dirname, '../migrations/0062_server_profile.sql'), 'utf8');
  const HASH = 'b3d50c3b82e15a3852e482377da6867baa3eb303bc61b9307823572d2032b33c';
  async function bootServer() {
    const t = makeEnv();
    const boot = await req(t.env, '/v1/server/bootstrap', {
      headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
      body: { serverName: 'العيال', username: 'owner_identity', displayName: 'Owner', deviceId: 'owner-dev-identity', deviceCredential: 'owner-cred-at-least-32-characters-id' },
    });
    return { ...t, ownerAuth: { authorization: `Bearer ${boot.json.token}` } };
  }

  it('changing the majlis never changes the server, and changing the server never changes the majlis', async () => {
    const { env, db, ownerAuth } = await bootServer();
    db.prepare(`UPDATE majlis_meta SET name = 'دردشة العيال', avatar_key = ? WHERE id = 'main'`).run(HASH);
    let pre = await req(env, '/v1/server/prejoin', { method: 'GET' });
    expect(pre.json).toMatchObject({ name: 'العيال', avatarKey: null });

    const up = await req(env, '/v1/server/meta', { headers: ownerAuth, body: { name: 'العيال الجدد', avatarKey: HASH } });
    expect(up.res.status).toBe(200);
    pre = await req(env, '/v1/server/prejoin', { method: 'GET' });
    expect(pre.json).toMatchObject({ name: 'العيال الجدد', avatarKey: `/v1/media/${HASH}` });
    expect(db.prepare(`SELECT name, avatar_key FROM majlis_meta WHERE id = 'main'`).get()).toMatchObject({ name: 'دردشة العيال', avatar_key: HASH });
  });

  it('the migration keeps the current name and image, and re-running it loses nothing', async () => {
    const { env, db } = await bootServer();
    // خادم قبل 0062: الهوية في المجلس وحده، بصورة محفوظة بمعرّفها
    db.exec('DROP TABLE server_profile');
    db.prepare(`UPDATE majlis_meta SET name = 'العيال', avatar_key = ? WHERE id = 'main'`).run(HASH);
    let pre = await req(env, '/v1/server/prejoin', { method: 'GET' }); // قبل الترحيل: الرجوع للمجلس، والصورة تظهر
    expect(pre.json).toMatchObject({ name: 'العيال', avatarKey: `/v1/media/${HASH}` });
    db.exec(MIGRATION);
    pre = await req(env, '/v1/server/prejoin', { method: 'GET' });
    expect(pre.json).toMatchObject({ name: 'العيال', avatarKey: `/v1/media/${HASH}` });
    db.prepare(`UPDATE server_profile SET name = 'اسم عدّله المالك' WHERE id = 1`).run();
    db.exec(MIGRATION); // مرة ثانية وثالثة: لا يكتب فوق ما عدّله المالك
    db.exec(MIGRATION);
    expect(db.prepare('SELECT COUNT(*) AS n FROM server_profile').get()).toMatchObject({ n: 1 });
    expect(db.prepare('SELECT name FROM server_profile WHERE id = 1').get()).toMatchObject({ name: 'اسم عدّله المالك' });
  });

  it('a server from before server_bootstrap (like the original server) still tells members a new name and image', async () => {
    const { env, db } = makeEnv();
    db.prepare(`INSERT OR REPLACE INTO majlis_meta (id, name, avatar_key, updated_at, rev) VALUES ('main', 'العيال', NULL, 1, 1)`).run();
    db.exec(MIGRATION);
    const first = await req(env, '/v1/server/snapshot', { method: 'GET' });
    const etag = first.res.headers.get('etag');
    expect((await req(env, '/v1/server/snapshot', { method: 'GET', headers: { 'if-none-match': etag! } })).res.status).toBe(304);
    db.prepare(`UPDATE server_profile SET name = 'اسم جديد', updated_at = 99 WHERE id = 1`).run();
    const after = await req(env, '/v1/server/snapshot', { method: 'GET', headers: { 'if-none-match': etag! } });
    expect(after.res.status).toBe(200);
    expect(after.json.name).toBe('اسم جديد');
  });
});
