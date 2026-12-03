/**
 * Identity, membership and ownership invariants for every VANTARA server.
 * Each case states the required secure behavior; a failure here means an account,
 * a device or a server's ownership can be taken by someone who should not have it.
 */
import { describe, expect, it } from 'vitest';
import { mintIdentityToken } from '@vantara/domain';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import { createAccount } from './accounts.ts';
import { ensureOwnerBadge } from './index.ts';
import { isOwner } from './admin.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const IDENTITY = 'identity-secret-for-tests-only-32-chars';
const BOOTSTRAP = 'bootstrap-secret-for-tests-only-32-ch';
// Seeded by migrations/0002_accounts.sql on every database, personal servers included.
const DAHMI = '07588797-a471-44d1-99ce-7fb4f188c196';
const NGM = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const MANSOUR = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';

const ctx = { waitUntil: () => {} };
function testEnv(extra: Record<string, string> = {}) {
  return sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: IDENTITY,
    VANTARA_DEVICE_PEPPER: PEPPER,
    ...extra,
  });
}
type TestEnv = ReturnType<typeof testEnv>;
const call = (env: TestEnv['env'], method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  worker.fetch(
    new Request(`https://sync.test${path}`, {
      method,
      body: body === undefined ? null : JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...headers },
    }),
    env,
    ctx,
  );
const bearer = async (userId: string, deviceId: string) => ({
  authorization: `Bearer ${await mintIdentityToken({ userId, deviceId }, IDENTITY, Date.now())}`,
});
async function trust(t: TestEnv, deviceId: string, credential: string, userIds: string[]) {
  const hash = await hashDeviceSecret(credential, PEPPER);
  for (const userId of userIds) {
    t.db.prepare(
      `INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, 0, 0, NULL)`,
    ).run(deviceId, userId, hash);
  }
}
const session = (env: TestEnv['env'], userId: string, deviceId: string, deviceCredential: string) =>
  call(env, 'POST', '/v1/session', { userId, deviceId, deviceCredential });

describe('server identity and ownership', () => {
  it('sanity: a trusted device gets a session for its own account', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    expect((await session(t.env, DAHMI, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001')).status).toBe(200);
  });

  it('S-01 the retired device-code routes grant nothing to anyone', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    const attacker = { deviceId: 'attacker-device-01', deviceCredential: 'attacker-credential-0000000001' };
    for (const path of ['/v1/device/request', '/v1/device/claim', '/v1/device/recover']) {
      expect((await call(t.env, 'POST', path, attacker)).status).toBe(410);
    }
    expect((await call(t.env, 'POST', '/v1/device/approve', { code: 'ABCD-EFGH' }, await bearer(DAHMI, 'phone-dahmi-0001'))).status).toBe(410);
    expect((await call(t.env, 'GET', '/v1/device/pending', undefined, await bearer(DAHMI, 'phone-dahmi-0001'))).status).toBe(410);
    for (const userId of [NGM, DAHMI, MANSOUR]) {
      expect((await session(t.env, userId, attacker.deviceId, attacker.deviceCredential)).status).not.toBe(200);
    }
  });

  it('S-02 creating an account never trusts other members\' devices for it', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    const out = (await createAccount(t.env, Date.now(), { username: 'newuser', displayName: 'New' })) as { ok: boolean; user?: { userId: string } };
    expect(out.ok).toBe(true);
    const fresh = (t.db.prepare("SELECT user_id FROM accounts WHERE username = 'newuser'").get() as { user_id: string }).user_id;
    // Secure: DAHMI's phone has no claim on somebody else's new account.
    expect((await session(t.env, fresh, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001')).status).not.toBe(200);
  });

  it('S-03 knowing an Android device id is not enough to take over its accounts', async () => {
    const t = testEnv();
    const victim = 'android:0123456789abcdef';
    await trust(t, victim, 'credential-of-the-real-phone-0001', [MANSOUR]);
    // Unauthenticated: the attacker only knows the device id.
    await call(t.env, 'POST', '/v1/device/recover', { deviceId: victim, deviceCredential: 'attacker-credential-0000000001' });
    expect((await session(t.env, MANSOUR, victim, 'attacker-credential-0000000001')).status).not.toBe(200);
  });

  it('S-04 a suspended member cannot approve device codes with a still-valid token', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    const auth = await bearer(DAHMI, 'phone-dahmi-0001');
    t.db.prepare('UPDATE accounts SET suspended_at = ? WHERE user_id = ?').run(Date.now(), DAHMI);
    const { code } = (await (await call(t.env, 'POST', '/v1/device/request', { deviceId: 'other-device-0001', deviceCredential: 'other-credential-000000000001' })).json()) as { code: string };
    const approve = (await (await call(t.env, 'POST', '/v1/device/approve', { code }, auth)).json()) as { approved?: boolean };
    expect(approve.approved).not.toBe(true);
  });

  it('S-05 a member deleted by the owner cannot cancel the deletion on their own', async () => {
    const t = testEnv();
    t.db.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = ?").run(NGM);
    await trust(t, 'phone-owner-0001', 'credential-owner-phone-00000001', [NGM]);
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    const del = await call(t.env, 'POST', '/v1/admin/delete', { userId: DAHMI }, await bearer(NGM, 'phone-owner-0001'));
    expect(del.status).toBe(200);
    const restore = await call(t.env, 'POST', '/v1/accounts/restore', {}, await bearer(DAHMI, 'phone-dahmi-0001'));
    expect(restore.status).not.toBe(200);
  });

  it('S-06 a bootstrapped personal server keeps its owner without VANTARA_OWNERS', async () => {
    const t = testEnv({ VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP });
    const boot = await call(t.env, 'POST', '/v1/server/bootstrap', {
      username: 'owner', displayName: 'Owner', deviceId: 'owner-device-0001', deviceCredential: 'owner-credential-0000000000001',
    }, { 'x-vantara-bootstrap-secret': BOOTSTRAP });
    expect(boot.status).toBe(200);
    const { user } = (await boot.json()) as { user: { userId: string } };
    expect(await isOwner(t.env, user.userId)).toBe(true);
    await ensureOwnerBadge(t.env, Date.now(), { force: true }); // runs on every /v1/sync
    expect(await isOwner(t.env, user.userId)).toBe(true);
  });

  it('S-08 removing a member removes every door their phone had, including the owner account', async () => {
    const t = testEnv();
    t.db.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = ?").run(NGM);
    await trust(t, 'phone-owner-0001', 'credential-owner-phone-00000001', [NGM]);
    // A phone trusted under the old all-accounts model: rows for the friend AND the owner.
    const friend = { deviceId: 'phone-friend-0001', deviceCredential: 'credential-friend-phone-0000001' };
    await trust(t, friend.deviceId, friend.deviceCredential, [DAHMI, NGM]);
    const end = await call(t.env, 'POST', '/v1/admin/end-membership', { userId: DAHMI }, await bearer(NGM, 'phone-owner-0001'));
    expect(end.status).toBe(200);
    expect((await session(t.env, NGM, friend.deviceId, friend.deviceCredential)).status).not.toBe(200);
    expect((await session(t.env, DAHMI, friend.deviceId, friend.deviceCredential)).status).not.toBe(200);
    // The owner's own phone keeps working.
    expect((await session(t.env, NGM, 'phone-owner-0001', 'credential-owner-phone-00000001')).status).toBe(200);
  });

  it('S-07 a private (bootstrapped) server does not list its members to anonymous callers', async () => {
    const t = testEnv({ VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP });
    await call(t.env, 'POST', '/v1/server/bootstrap', {
      username: 'owner', displayName: 'Owner', deviceId: 'owner-device-0001', deviceCredential: 'owner-credential-0000000000001',
    }, { 'x-vantara-bootstrap-secret': BOOTSTRAP });
    const res = await call(t.env, 'GET', '/v1/accounts');
    const text = await res.text();
    // Secure: no roster, and certainly no hints about which accounts lack a password or PIN.
    expect(res.status === 401 || res.status === 403 || !/hasPassword|pinDigits|username/.test(text)).toBe(true);
  });
});

// ───────────── Join by request: name, bio and message; the owner decides ─────────────

async function bootServer(extra: Record<string, string> = {}) {
  const t = testEnv({ VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP, ...extra });
  const boot = await call(t.env, 'POST', '/v1/server/bootstrap', {
    username: 'owner', displayName: 'Owner', deviceId: 'owner-device-0001', deviceCredential: 'owner-credential-0000000000001',
  }, { 'x-vantara-bootstrap-secret': BOOTSTRAP });
  const { user } = (await boot.json()) as { user: { userId: string } };
  return { t, ownerId: user.userId, owner: await bearer(user.userId, 'owner-device-0001') };
}
const joiner = { deviceId: 'joiner-device-0001', deviceCredential: 'joiner-credential-000000000001' };
const ask = (env: TestEnv['env'], who = joiner, extra: Record<string, unknown> = {}) =>
  call(env, 'POST', '/v1/membership/request', { ...who, displayName: 'Sara', bio: 'أحب المانجا', message: 'أنا سارة صديقة خالد', ...extra });
const status = (env: TestEnv['env'], requestId: string, secret: string) =>
  call(env, 'GET', `/v1/membership/status?requestId=${requestId}`, undefined, { 'x-vantara-request-secret': secret });

describe('join by request', () => {
  it('the owner sees name, bio and message; approval creates the account and trusts only the requesting device', async () => {
    const { t, ownerId, owner } = await bootServer();
    const req = (await (await ask(t.env)).json()) as { status: string; requestId: string; requestSecret: string };
    expect(req.status).toBe('PENDING');
    const pending = (await (await call(t.env, 'GET', '/v1/membership/pending', undefined, owner)).json()) as { requests: Array<Record<string, unknown>> };
    expect(pending.requests[0]).toMatchObject({ display_name: 'Sara', bio: 'أحب المانجا', message: 'أنا سارة صديقة خالد' });
    const decided = await call(t.env, 'POST', '/v1/membership/decide', { requestId: req.requestId, decision: 'approve' }, owner);
    expect(decided.status).toBe(200);
    const st = (await (await status(t.env, req.requestId, req.requestSecret)).json()) as { status: string; userId: string; memberToken: string };
    expect(st.status).toBe('APPROVED');
    expect(st.memberToken).toMatch(/^[0-9a-f]{48}$/);
    // The member token is handed out once.
    expect(((await (await status(t.env, req.requestId, req.requestSecret)).json()) as { memberToken?: string }).memberToken).toBeUndefined();
    expect((await session(t.env, st.userId, joiner.deviceId, joiner.deviceCredential)).status).toBe(200);
    // Approval grants nothing else: not the owner account, and no other device on the new account.
    expect((await session(t.env, ownerId, joiner.deviceId, joiner.deviceCredential)).status).not.toBe(200);
    expect((await session(t.env, st.userId, 'owner-device-0001', 'owner-credential-0000000000001')).status).not.toBe(200);
    const rows = t.db.prepare('SELECT device_id FROM trusted_devices WHERE user_id = ?').all(st.userId) as { device_id: string }[];
    expect(rows.map((r) => r.device_id)).toEqual([joiner.deviceId]);
  });

  it('knowing a device id does not let anyone replace a pending request or take its membership', async () => {
    const { t, owner } = await bootServer();
    const real = (await (await ask(t.env)).json()) as { requestId: string; requestSecret: string };
    const hijack = await ask(t.env, { deviceId: joiner.deviceId, deviceCredential: 'attacker-credential-0000000001' });
    expect(hijack.status).toBe(409);
    await call(t.env, 'POST', '/v1/membership/decide', { requestId: real.requestId, decision: 'approve' }, owner);
    const st = (await (await status(t.env, real.requestId, real.requestSecret)).json()) as { userId: string };
    expect((await session(t.env, st.userId, joiner.deviceId, 'attacker-credential-0000000001')).status).not.toBe(200);
    // An active membership is not replaced by a new request either.
    expect((await ask(t.env)).status).toBe(409);
    expect((await ask(t.env, { deviceId: joiner.deviceId, deviceCredential: 'attacker-credential-0000000001' })).status).toBe(409);
  });

  it('a member who reinstalls returns to the same account when the owner links the request, without touching other devices', async () => {
    const { t, owner } = await bootServer();
    const first = (await (await ask(t.env)).json()) as { requestId: string; requestSecret: string };
    await call(t.env, 'POST', '/v1/membership/decide', { requestId: first.requestId, decision: 'approve' }, owner);
    const member = (await (await status(t.env, first.requestId, first.requestSecret)).json()) as { userId: string };
    // New phone (or a clean reinstall: new device id and credential).
    const phone = { deviceId: 'joiner-device-0009', deviceCredential: 'joiner-credential-000000000009' };
    const again = (await (await ask(t.env, phone)).json()) as { requestId: string; requestSecret: string };
    // An unknown account is refused and the request stays open for the owner.
    expect((await call(t.env, 'POST', '/v1/membership/decide', { requestId: again.requestId, decision: 'approve', linkUserId: 'no-such-account' }, owner)).status).toBe(409);
    const linked = await call(t.env, 'POST', '/v1/membership/decide', { requestId: again.requestId, decision: 'approve', linkUserId: member.userId }, owner);
    expect(linked.status).toBe(200);
    const st = (await (await status(t.env, again.requestId, again.requestSecret)).json()) as { status: string; userId: string };
    expect(st).toMatchObject({ status: 'APPROVED', userId: member.userId });
    expect((await session(t.env, member.userId, phone.deviceId, phone.deviceCredential)).status).toBe(200);
    expect((await session(t.env, member.userId, joiner.deviceId, joiner.deviceCredential)).status).toBe(200);
    expect((t.db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number }).n).toBe(2);
    // A member cannot decide (or link) anything.
    const other = (await (await ask(t.env, { deviceId: 'joiner-device-0010', deviceCredential: 'joiner-credential-000000000010' })).json()) as { requestId: string };
    const memberAuth = await bearer(member.userId, phone.deviceId);
    expect((await call(t.env, 'POST', '/v1/membership/decide', { requestId: other.requestId, decision: 'approve', linkUserId: member.userId }, memberAuth)).status).toBe(403);
  });

  it('a request without device proof is refused', async () => {
    const { t } = await bootServer();
    expect((await call(t.env, 'POST', '/v1/membership/request', { deviceId: joiner.deviceId, displayName: 'Sara' })).status).toBe(400);
  });

  it('instant join needs a live invite link; the server address alone still waits for the owner', async () => {
    const { t, owner } = await bootServer();
    await call(t.env, 'POST', '/v1/server/meta', { joinPolicy: 'invite_auto' }, owner);
    const plain = (await (await ask(t.env)).json()) as { status: string };
    expect(plain.status).toBe('PENDING');
    const invite = (await (await call(t.env, 'POST', '/v1/server/invites', { maxUses: 1 }, owner)).json()) as { token?: string; inviteToken?: string };
    const token = invite.token ?? invite.inviteToken;
    expect(token).toBeTruthy();
    const second = { deviceId: 'joiner-device-0002', deviceCredential: 'joiner-credential-000000000002' };
    const fast = (await (await ask(t.env, second, { inviteToken: token })).json()) as { status: string; userId: string };
    expect(fast.status).toBe('APPROVED');
    expect((await session(t.env, fast.userId, second.deviceId, second.deviceCredential)).status).toBe(200);
    // Single-use: a forwarded link does not admit a third person.
    const third = { deviceId: 'joiner-device-0003', deviceCredential: 'joiner-credential-000000000003' };
    expect(((await (await ask(t.env, third, { inviteToken: token })).json()) as { status: string }).status).toBe('PENDING');
  });

  it('only the owner creates accounts; nobody creates one without a session', async () => {
    const { t, owner } = await bootServer();
    const req = (await (await ask(t.env)).json()) as { requestId: string; requestSecret: string };
    await call(t.env, 'POST', '/v1/membership/decide', { requestId: req.requestId, decision: 'approve' }, owner);
    const st = (await (await status(t.env, req.requestId, req.requestSecret)).json()) as { userId: string };
    const member = await bearer(st.userId, joiner.deviceId);
    expect((await call(t.env, 'POST', '/v1/accounts/create', { username: 'extra1', displayName: 'X', ...joiner })).status).toBe(401);
    expect((await call(t.env, 'POST', '/v1/accounts/create', { username: 'extra2', displayName: 'X' }, member)).status).toBe(403);
    expect((await call(t.env, 'POST', '/v1/accounts/create', { username: 'extra3', displayName: 'X' }, owner)).status).toBe(200);
  });

  it('members of a private server can see its roster', async () => {
    const { t, owner } = await bootServer();
    expect((await call(t.env, 'GET', '/v1/accounts', undefined, owner)).status).toBe(200);
  });
});

// ───────────── Adopting a server created before personal servers (the owner keeps their account) ─────────────

describe('adopting a pre-residency server', () => {
  async function legacyServer() {
    const t = testEnv({ VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP });
    await trust(t, 'owner-phone-0001', 'owner-credential-0000000000001', [NGM]);
    await trust(t, 'friend-phone-001', 'friend-credential-000000000001', [DAHMI]);
    return t;
  }
  const adopt = async (t: TestEnv, auth: Record<string, string>, secret = BOOTSTRAP) =>
    call(t.env, 'POST', '/v1/server/adopt', { serverName: 'خادمي' }, { ...auth, 'x-vantara-bootstrap-secret': secret });

  it('an existing account with the bootstrap secret becomes the owner; no account is created or removed', async () => {
    const t = await legacyServer();
    const accountsBefore = (t.db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number }).n;
    const res = await adopt(t, await bearer(NGM, 'owner-phone-0001'));
    expect(res.status).toBe(200);
    const out = (await res.json()) as { adopted: boolean; memberToken: string; ownerUserId: string };
    expect(out).toMatchObject({ adopted: true, ownerUserId: NGM });
    expect(out.memberToken).toMatch(/^[0-9a-f]{48}$/);
    expect((t.db.prepare('SELECT owner_user_id FROM server_bootstrap WHERE id = 1').get() as { owner_user_id: string }).owner_user_id).toBe(NGM);
    expect((t.db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number }).n).toBe(accountsBefore);
    await ensureOwnerBadge(t.env, Date.now(), { force: true });
    expect(t.db.prepare("SELECT user_id FROM accounts WHERE badge = 'owner'").all()).toEqual([{ user_id: NGM }]);
    expect(await isOwner(t.env, NGM)).toBe(true);
    // Members keep their accounts and devices.
    expect((await session(t.env, DAHMI, 'friend-phone-001', 'friend-credential-000000000001')).status).toBe(200);
  });

  it('needs both the bootstrap secret and a live trusted session, and happens once', async () => {
    const t = await legacyServer();
    expect((await call(t.env, 'POST', '/v1/server/adopt', {}, { 'x-vantara-bootstrap-secret': BOOTSTRAP })).status).toBe(401);
    expect((await adopt(t, await bearer(NGM, 'owner-phone-0001'), 'wrong-secret-0000000000000000000')).status).toBe(403);
    // A token for a device that is not trusted for the account is refused before the secret matters.
    expect((await adopt(t, await bearer(NGM, 'friend-phone-001'))).status).toBe(401);
    expect((await adopt(t, await bearer(NGM, 'owner-phone-0001'))).status).toBe(200);
    expect((await adopt(t, await bearer(DAHMI, 'friend-phone-001'))).status).toBe(409);
    expect((t.db.prepare('SELECT owner_user_id FROM server_bootstrap WHERE id = 1').get() as { owner_user_id: string }).owner_user_id).toBe(NGM);
  });

  it('a server without a bootstrap secret cannot be adopted', async () => {
    const t = testEnv();
    await trust(t, 'owner-phone-0001', 'owner-credential-0000000000001', [NGM]);
    expect((await call(t.env, 'POST', '/v1/server/adopt', {}, { ...(await bearer(NGM, 'owner-phone-0001')), 'x-vantara-bootstrap-secret': BOOTSTRAP })).status).toBe(403);
  });
});
