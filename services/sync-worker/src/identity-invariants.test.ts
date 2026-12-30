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
import { verifyPassword } from './residency.ts';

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

  it('BE-01 ending a child account created from the owner device keeps the owner trusted on their own device', async () => {
    const { t, ownerId, owner } = await bootServer();
    const created = await call(t.env, 'POST', '/v1/accounts/create', { username: 'kid', displayName: 'Kid' }, owner);
    expect(created.status).toBe(200);
    const { account: kid } = (await created.json()) as { account: { userId: string } };

    // Confirm the child account was trusted on the owner's device as /v1/accounts/create does.
    expect((await session(t.env, kid.userId, 'owner-device-0001', 'owner-credential-0000000000001')).status).toBe(200);

    // Owner ends the child account's membership from their own device.
    const ended = await call(t.env, 'POST', '/v1/admin/end-membership', { userId: kid.userId }, owner);
    expect(ended.status).toBe(200);

    // Child account is revoked immediately.
    expect((await session(t.env, kid.userId, 'owner-device-0001', 'owner-credential-0000000000001')).status).not.toBe(200);
    // Owner MUST still be trusted and able to use the server on their own device (no 401 device_revoked).
    expect((await call(t.env, 'GET', '/v1/accounts', undefined, owner)).status).toBe(200);
    expect((await session(t.env, ownerId, 'owner-device-0001', 'owner-credential-0000000000001')).status).toBe(200);
  });

  it('BE-01 ending a member does not revoke another active member device that once hosted them', async () => {
    const { t, owner } = await bootServer();
    const memberA = { deviceId: 'member-a-device-01', deviceCredential: 'member-a-cred-000000000000001' };
    const memberB = { deviceId: 'member-b-device-01', deviceCredential: 'member-b-cred-000000000000001' };
    const adA = await admit(t, owner, memberA);
    const adB = await admit(t, owner, memberB);
    const resA = await newAccount(t.env, adA, memberA, { username: 'membera', displayName: 'A' });
    const resB = await newAccount(t.env, adB, memberB, { username: 'memberb', displayName: 'B' });
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const userA = ((await resA.json()) as { userId: string }).userId;
    const userB = ((await resB.json()) as { userId: string }).userId;

    // Member A temporarily logged into Member B's device (and also had an old revoked row on owner's device).
    await trust(t, memberB.deviceId, memberB.deviceCredential, [userA]);
    t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, 1, 1, 2)')
      .run('owner-device-0001', userA, await hashDeviceSecret('owner-credential-0000000000001', PEPPER));

    const ended = await call(t.env, 'POST', '/v1/admin/end-membership', { userId: userA }, owner);
    expect(ended.status).toBe(200);

    // Member A is revoked everywhere.
    expect((await session(t.env, userA, memberA.deviceId, memberA.deviceCredential)).status).not.toBe(200);
    expect((await session(t.env, userA, memberB.deviceId, memberB.deviceCredential)).status).not.toBe(200);
    // Member B's own device and owner's device remain trusted.
    expect((await session(t.env, userB, memberB.deviceId, memberB.deviceCredential)).status).toBe(200);
    expect((await call(t.env, 'GET', '/v1/accounts', undefined, owner)).status).toBe(200);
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

type Admitted = { memberToken: string; header: Record<string, string> };
async function admit(t: TestEnv, owner: Record<string, string>, who = joiner): Promise<Admitted> {
  const req = (await (await ask(t.env, who)).json()) as { requestId: string; requestSecret: string };
  expect((await call(t.env, 'POST', '/v1/membership/decide', { requestId: req.requestId, decision: 'approve' }, owner)).status).toBe(200);
  const st = (await (await status(t.env, req.requestId, req.requestSecret)).json()) as { memberToken: string };
  return { memberToken: st.memberToken, header: { 'x-vantara-server-member': `${who.deviceId}:${st.memberToken}` } };
}
const newAccount = (env: TestEnv['env'], m: Admitted, who = joiner, extra: Record<string, unknown> = {}) =>
  call(env, 'POST', '/v1/membership/account', { deviceCredential: who.deviceCredential, displayName: 'Sara', ...extra }, m.header);
const accountCount = (t: TestEnv) => (t.db.prepare("SELECT count(*) AS n FROM accounts WHERE lifecycle != 'DELETED'").get() as { n: number }).n;

describe('join by request', () => {
  it('the owner sees name, bio and message; approval admits the device and creates no account', async () => {
    const { t, ownerId, owner } = await bootServer();
    const before = accountCount(t);
    const req = (await (await ask(t.env)).json()) as { status: string; requestId: string; requestSecret: string };
    expect(req.status).toBe('PENDING');
    const pending = (await (await call(t.env, 'GET', '/v1/membership/pending', undefined, owner)).json()) as { requests: Array<Record<string, unknown>> };
    expect(pending.requests[0]).toMatchObject({ display_name: 'Sara', bio: 'أحب المانجا', message: 'أنا سارة صديقة خالد' });
    expect((await call(t.env, 'POST', '/v1/membership/decide', { requestId: req.requestId, decision: 'approve' }, owner)).status).toBe(200);
    const st = (await (await status(t.env, req.requestId, req.requestSecret)).json()) as { status: string; userId: string | null; memberToken: string };
    expect(st.status).toBe('APPROVED');
    expect(st.memberToken).toMatch(/^[0-9a-f]{48}$/);
    expect(st.userId ?? null).toBeNull();
    // The member token is handed out once.
    expect(((await (await status(t.env, req.requestId, req.requestSecret)).json()) as { memberToken?: string }).memberToken).toBeUndefined();
    expect(accountCount(t)).toBe(before);
    // Approval itself trusts the device for no account. An account with a secret stays closed to it; one without a
    // secret opens with a notice to its owner's devices (owner decision, 5 Dec 2026: the secret is each owner's choice).
    expect((t.db.prepare('SELECT count(*) AS n FROM trusted_devices WHERE device_id = ?').get(joiner.deviceId) as { n: number }).n).toBe(0);
    expect((await call(t.env, 'POST', '/v1/account/password', { action: 'set', password: 'owner-secret-1' }, owner)).status).toBe(200);
    expect(await (await session(t.env, ownerId, joiner.deviceId, joiner.deviceCredential)).json()).toMatchObject({ error: 'password_required' });
  });

  it('an admitted member creates exactly one account, trusted on that device only', async () => {
    const { t, ownerId, owner } = await bootServer();
    const m = await admit(t, owner);
    const made = await newAccount(t.env, m);
    expect(made.status).toBe(200);
    const { userId } = (await made.json()) as { userId: string };
    expect((await session(t.env, userId, joiner.deviceId, joiner.deviceCredential)).status).toBe(200);
    // Creating trusts the creating device only; another device meets the account's own secret.
    expect((t.db.prepare('SELECT count(*) AS n FROM trusted_devices WHERE user_id = ?').get(userId) as { n: number }).n).toBe(1);
    expect((await call(t.env, 'POST', '/v1/pin', { action: 'set', pin: '1357' }, await bearer(userId, joiner.deviceId))).status).toBe(200);
    expect(await (await session(t.env, userId, 'owner-device-0001', 'owner-credential-0000000000001')).json()).toMatchObject({ error: 'pin_required' });
    expect((await call(t.env, 'POST', '/v1/pin', { action: 'set', pin: '2468' }, owner)).status).toBe(200);
    expect(await (await session(t.env, ownerId, joiner.deviceId, joiner.deviceCredential)).json()).toMatchObject({ error: 'pin_required' });
    // One account per approval, even when two creations race.
    const again = await Promise.all([newAccount(t.env, m), newAccount(t.env, m)]);
    expect(again.map((r) => r.status)).toEqual([403, 403]);
    // The member token alone (copied to another device) is not enough.
    const m2 = await admit(t, owner, { deviceId: 'joiner-device-0002', deviceCredential: 'joiner-credential-000000000002' });
    expect((await newAccount(t.env, m2, { deviceId: 'joiner-device-0002', deviceCredential: 'attacker-credential-0000000001' })).status).toBe(401);
    expect((await newAccount(t.env, m2, { deviceId: 'joiner-device-0002', deviceCredential: 'joiner-credential-000000000002' })).status).toBe(200);
  });

  it('knowing a device id does not let anyone replace a pending request or take its membership', async () => {
    const { t, owner } = await bootServer();
    const real = (await (await ask(t.env)).json()) as { requestId: string; requestSecret: string };
    const hijack = await ask(t.env, { deviceId: joiner.deviceId, deviceCredential: 'attacker-credential-0000000001' });
    expect(hijack.status).toBe(409);
    await call(t.env, 'POST', '/v1/membership/decide', { requestId: real.requestId, decision: 'approve' }, owner);
    const st = (await (await status(t.env, real.requestId, real.requestSecret)).json()) as { memberToken: string };
    const header = { 'x-vantara-server-member': `${joiner.deviceId}:${st.memberToken}` };
    expect((await call(t.env, 'POST', '/v1/membership/account', { deviceCredential: 'attacker-credential-0000000001', displayName: 'X' }, header)).status).toBe(401);
    // An active membership is not replaced by a new request from another credential.
    expect((await ask(t.env, { deviceId: joiner.deviceId, deviceCredential: 'attacker-credential-0000000001' })).status).toBe(409);
    // The admitted device itself, having lost its member token, gets a fresh one; the old token stops working.
    const fresh = (await (await ask(t.env)).json()) as { status: string; memberToken: string };
    expect(fresh.status).toBe('APPROVED');
    expect(fresh.memberToken).not.toBe(st.memberToken);
    expect((await call(t.env, 'GET', '/v1/membership/accounts', undefined, header)).status).toBe(401);
    const renewed = { 'x-vantara-server-member': `${joiner.deviceId}:${fresh.memberToken}` };
    expect((await call(t.env, 'POST', '/v1/membership/account', { deviceCredential: joiner.deviceCredential, displayName: 'Sara' }, renewed)).status).toBe(200);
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
    const fast = (await (await ask(t.env, second, { inviteToken: token })).json()) as { status: string; memberToken: string };
    expect(fast.status).toBe('APPROVED');
    const made = await newAccount(t.env, { memberToken: fast.memberToken, header: { 'x-vantara-server-member': `${second.deviceId}:${fast.memberToken}` } }, second);
    expect(made.status).toBe(200);
    // Single-use: a forwarded link does not admit a third person.
    const third = { deviceId: 'joiner-device-0003', deviceCredential: 'joiner-credential-000000000003' };
    expect(((await (await ask(t.env, third, { inviteToken: token })).json()) as { status: string }).status).toBe('PENDING');
  });

  it('a closed server takes no new device, even with a link; members already in are untouched', async () => {
    const { t, owner } = await bootServer();
    const m = await admit(t, owner);
    const invite = (await (await call(t.env, 'POST', '/v1/server/invites', { maxUses: 5 }, owner)).json()) as { token?: string; inviteToken?: string };
    expect((await call(t.env, 'POST', '/v1/server/meta', { joinPolicy: 'closed' }, owner)).status).toBe(200);
    const stranger = { deviceId: 'joiner-device-0004', deviceCredential: 'joiner-credential-000000000004' };
    for (const extra of [{}, { inviteToken: invite.token ?? invite.inviteToken }]) {
      const refused = await ask(t.env, stranger, extra);
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ error: 'join_closed' });
    }
    expect((await newAccount(t.env, m)).status).toBe(200);
  });

  it('only the owner creates accounts through /v1/accounts/create; members use their one approval', async () => {
    const { t, owner } = await bootServer();
    const m = await admit(t, owner);
    const { userId } = (await (await newAccount(t.env, m)).json()) as { userId: string };
    const member = await bearer(userId, joiner.deviceId);
    expect((await call(t.env, 'POST', '/v1/accounts/create', { username: 'extra1', displayName: 'X', ...joiner })).status).toBe(401);
    expect((await call(t.env, 'POST', '/v1/accounts/create', { username: 'extra2', displayName: 'X' }, member)).status).toBe(403);
    expect((await call(t.env, 'POST', '/v1/accounts/create', { username: 'extra3', displayName: 'X' }, owner)).status).toBe(200);
  });

  it('a full server still takes requests; the member finds the limit only when creating an account', async () => {
    const { t, owner } = await bootServer();
    for (let i = accountCount(t); i < 10; i += 1) {
      expect((await call(t.env, 'POST', '/v1/accounts/create', { username: `fill${i}`, displayName: 'X' }, owner)).status).toBe(200);
    }
    const m = await admit(t, owner);
    const full = await newAccount(t.env, m);
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ error: 'limit_reached' });
    // The refused attempt does not spend the approval.
    expect((t.db.prepare('SELECT account_allowance AS n FROM server_memberships WHERE device_id = ?').get(joiner.deviceId) as { n: number }).n).toBe(1);
  });

  it('members of a private server can see its roster', async () => {
    const { t, owner } = await bootServer();
    expect((await call(t.env, 'GET', '/v1/accounts', undefined, owner)).status).toBe(200);
  });
});

// ───────────── «كنت في هذا الخادم من قبل»: the member proves the account; the owner never picks it ─────────────

const phone = { deviceId: 'joiner-device-0009', deviceCredential: 'joiner-credential-000000000009' };
async function memberWithAccount(protect: 'password' | 'pin' | null) {
  const server = await bootServer();
  const m = await admit(server.t, server.owner);
  const { userId } = (await (await newAccount(server.t.env, m)).json()) as { userId: string };
  const auth = await bearer(userId, joiner.deviceId);
  if (protect === 'password') {
    expect((await call(server.t.env, 'POST', '/v1/account/password', { action: 'set', password: 'sara-secret-1' }, auth)).status).toBe(200);
  }
  if (protect === 'pin') expect((await call(server.t.env, 'POST', '/v1/pin', { action: 'set', pin: '4821' }, auth)).status).toBe(200);
  // New phone (or a clean reinstall): new device id and credential, admitted again by the owner.
  const back = await admit(server.t, server.owner, phone);
  return { ...server, userId, back };
}
const enter = (env: TestEnv['env'], userId: string, extra: Record<string, unknown> = {}) =>
  call(env, 'POST', '/v1/session', { userId, ...phone, ...extra });

describe('opening an existing account from a newly admitted device', () => {
  // قرار المالك (5 ديسمبر 2026): موافقة المالك تُدخل الجهاز الخادم؛ الحساب يحميه صاحبه بما اختار. لا «كنت هنا من قبل»
  // ولا مطالبة ينتظر فيها المالك. حساب بلا رمز يُفتح مباشرة، وأجهزة صاحبه ترى ذلك وتُخرج الجهاز بضغطة.
  const events = (env: TestEnv['env'], userId: string, device = joiner) =>
    call(env, 'POST', '/v1/security/events', { userId, ...device }).then((r) => r.json() as Promise<{ events: Array<{ id: string; kind: string }> }>);

  it('an account without any secret opens directly; its owner sees the new device and can put it out', async () => {
    const { t, userId } = await memberWithAccount(null);
    expect((await enter(t.env, userId)).status).toBe(200);
    const seen = await events(t.env, userId);
    expect(seen.events.map((e) => e.kind)).toEqual(['device_added']);
    // The new device does not see (or undo) its own arrival.
    expect((await events(t.env, userId, phone)).events).toEqual([]);
    expect((await call(t.env, 'POST', '/v1/security/undo', { userId, ...joiner, eventId: seen.events[0]!.id })).status).toBe(200);
    // Put out by the account's owner, it does not walk back in: the account has no secret to prove anything with.
    expect(await (await enter(t.env, userId)).json()).toMatchObject({ error: 'device_revoked' });
    // The owner's old phone is untouched.
    expect((await session(t.env, userId, joiner.deviceId, joiner.deviceCredential)).status).toBe(200);
  });

  it('an Android-prefixed device is admitted per server, sees the roster, and opens a secret-less account', async () => {
    const { t, owner } = await bootServer();
    const original = await admit(t, owner);
    const { userId } = (await (await newAccount(t.env, original)).json()) as { userId: string };
    const android = { deviceId: 'android:0123456789abcdef', deviceCredential: 'android-return-credential-000001' };
    const back = await admit(t, owner, android);
    const otherServer = await bootServer();
    // The same header never authenticates across server databases.
    expect((await call(otherServer.t.env, 'GET', '/v1/membership/accounts', undefined, back.header)).status).toBe(401);
    expect((await call(t.env, 'GET', '/v1/membership/accounts', undefined, back.header)).status).toBe(200);
    expect(await (await call(t.env, 'GET', '/v1/server/snapshot', undefined, back.header)).json()).toMatchObject({ membershipStatus: 'ACTIVE' });
    // The device proof must be the admitted one.
    expect((await session(t.env, userId, android.deviceId, 'wrong-credential-for-android-00001')).status).toBe(401);
    expect((await session(t.env, userId, android.deviceId, android.deviceCredential)).status).toBe(200);
    // The retired claim routes are gone.
    for (const [method, path] of [['POST', '/v1/membership/claim'], ['GET', '/v1/membership/claim'], ['GET', '/v1/membership/claims'], ['POST', '/v1/membership/claims/decide']] as const) {
      const status = (await call(t.env, method, path, method === 'POST' ? { userId } : undefined, path.includes('claims') ? owner : back.header)).status;
      expect(status === 200 || status === 409).toBe(false);
    }
  });

  it('the admitted device sees which accounts need a password or a PIN', async () => {
    const { t, userId, back } = await memberWithAccount('pin');
    const list = (await (await call(t.env, 'GET', '/v1/membership/accounts', undefined, back.header)).json()) as { me: unknown; accounts: Array<{ userId: string; protection: string | null }> };
    expect(list.accounts.find((a) => a.userId === userId)?.protection).toBe('pin');
    expect(list.me).toEqual({ userId: null, allowance: 1 });
    expect((await call(t.env, 'GET', '/v1/membership/accounts')).status).toBe(401);
  });

  it('a password account opens on a new device only with its password, and its owner sees it', async () => {
    const { t, userId, back } = await memberWithAccount('password');
    expect(await (await enter(t.env, userId)).json()).toMatchObject({ error: 'password_required' });
    expect((await enter(t.env, userId, { password: 'wrong-guess-00' })).status).toBe(401);
    expect((await enter(t.env, userId, { password: 'sara-secret-1' })).status).toBe(200);
    expect((await events(t.env, userId)).events.map((e) => e.kind)).toEqual(['device_added']);
    // The old phone keeps working; no other device was touched.
    expect((await session(t.env, userId, joiner.deviceId, joiner.deviceCredential)).status).toBe(200);
    expect((t.db.prepare('SELECT user_id FROM server_memberships WHERE device_id = ?').get(phone.deviceId) as { user_id: string }).user_id).toBe(userId);
    // Opening an account did not spend the new approval's account.
    expect((await newAccount(t.env, back, phone)).status).toBe(200);
  });

  it('a PIN-only account opens on a new device only with its PIN (the strongest secret it has)', async () => {
    const { t, userId } = await memberWithAccount('pin');
    expect(await (await enter(t.env, userId)).json()).toMatchObject({ error: 'pin_required', digits: 4 });
    expect((await enter(t.env, userId, { pin: '0000' })).status).toBe(401);
    const ok = await enter(t.env, userId, { pin: '4821' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { token?: string }).token).toBeTruthy();
  });

  it('an account with a password and a PIN asks a new device for the password only; the PIN guards it from then on', async () => {
    const { t, owner } = await bootServer();
    const mine = await admit(t, owner);
    const userId = ((await (await newAccount(t.env, mine)).json()) as { userId: string }).userId;
    const auth = await bearer(userId, joiner.deviceId);
    expect((await call(t.env, 'POST', '/v1/pin', { action: 'set', pin: '2468' }, auth)).status).toBe(200);
    expect((await call(t.env, 'POST', '/v1/account/password', { action: 'set', password: 'both-secrets-1', pin: '2468' }, auth)).status).toBe(200);
    const phone = { deviceId: 'new-phone-of-sara-01', deviceCredential: 'new-phone-credential-0000000001' };
    await admit(t, owner, phone);
    const open = (extra: Record<string, unknown>) => call(t.env, 'POST', '/v1/session', { userId, ...phone, ...extra });
    expect((await open({ pin: '2468' })).status).toBe(401);
    expect((await open({ password: 'wrong-password' })).status).toBe(401);
    const first = await open({ password: 'both-secrets-1' });
    expect(first.status).toBe(200);
    const { pinGrant } = (await first.json()) as { pinGrant?: string };
    expect((await open({ pinGrant })).status).toBe(200); // جلسة هذا الدخول تتجدد بلا سؤال
    // خرج إلى شاشة اختيار الحساب: الـPIN وحده
    expect(((await (await open({})).json()) as { error: string }).error).toBe('pin_required');
    expect((await open({ pin: '2468' })).status).toBe(200);
  });

  it('a device that is not a member cannot open any account, with or without a secret', async () => {
    for (const protect of ['pin', null] as const) {
      const { t, userId } = await memberWithAccount(protect);
      const stranger = { deviceId: 'stranger-device-01', deviceCredential: 'stranger-credential-0000000001' };
      expect((await call(t.env, 'POST', '/v1/session', { userId, ...stranger, pin: '4821' })).status).toBe(401);
      // Nor someone who knows an admitted device's id: the device proof must match the admitted device.
      expect((await call(t.env, 'POST', '/v1/session', { userId, deviceId: phone.deviceId, deviceCredential: 'attacker-credential-0000000001', pin: '4821' })).status).toBe(401);
    }
  });
});

// ───────────── Archive (outside the 10-seat limit) and owner deletion with a one-hour undo ─────────────

const DAY = 24 * 60 * 60 * 1000;
describe('archive and owner deletion', () => {
  it('the owner archives only an account idle for 30 days; archived accounts free a seat', async () => {
    const { t, owner, userId, back } = await memberWithAccount(null);
    const busy = await call(t.env, 'POST', '/v1/accounts/archive', { userId }, owner);
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ error: 'recently_active' });
    t.db.prepare('UPDATE trusted_devices SET last_used_at = ? WHERE user_id = ?').run(Date.now() - 31 * DAY, userId);
    t.db.prepare('UPDATE accounts SET created_at = ? WHERE user_id = ?').run(Date.now() - 31 * DAY, userId);
    const seats = () => (t.db.prepare("SELECT count(*) AS n FROM accounts WHERE lifecycle = 'ACTIVE' OR (lifecycle = 'PENDING_DELETE' AND archived_at IS NULL)").get() as { n: number }).n;
    const before = seats();
    expect((await call(t.env, 'POST', '/v1/accounts/archive', { userId }, owner)).status).toBe(200);
    expect(seats()).toBe(before - 1);
    // Nobody archives the owner, and a member cannot archive someone else.
    expect(await (await call(t.env, 'POST', '/v1/accounts/archive', {}, owner)).json()).toMatchObject({ error: 'not_on_owner' });
    const m2 = await admit(t, owner, { deviceId: 'joiner-device-0002', deviceCredential: 'joiner-credential-000000000002' });
    const { userId: other } = (await (await newAccount(t.env, m2, { deviceId: 'joiner-device-0002', deviceCredential: 'joiner-credential-000000000002' })).json()) as { userId: string };
    t.db.prepare('UPDATE trusted_devices SET last_used_at = ? WHERE user_id = ?').run(Date.now() - 31 * DAY, other);
    t.db.prepare('UPDATE accounts SET created_at = ? WHERE user_id = ?').run(Date.now() - 31 * DAY, other);
    const { userId: actor } = (await (await newAccount(t.env, back, phone)).json()) as { userId: string };
    const byMember = await call(t.env, 'POST', '/v1/accounts/archive', { userId: other }, await bearer(actor, phone.deviceId));
    expect(byMember.status).toBe(403);
  });

  it('a member archives their own account any time, and returns to it from their device', async () => {
    const { t, userId } = await memberWithAccount(null);
    const auth = await bearer(userId, joiner.deviceId);
    expect((await call(t.env, 'POST', '/v1/accounts/archive', {}, auth)).status).toBe(200);
    expect((t.db.prepare('SELECT lifecycle FROM accounts WHERE user_id = ?').get(userId) as { lifecycle: string }).lifecycle).toBe('ARCHIVED');
    // An archived account's token is closed until it returns.
    expect((await call(t.env, 'POST', '/v1/pin', { action: 'set', pin: '1111' }, auth)).status).toBe(410);
    expect((await session(t.env, userId, joiner.deviceId, joiner.deviceCredential)).status).toBe(200);
    expect((t.db.prepare('SELECT lifecycle FROM accounts WHERE user_id = ?').get(userId) as { lifecycle: string }).lifecycle).toBe('ACTIVE');
  });

  it('an archived account returns only when a seat is free', async () => {
    const { t, owner, userId } = await memberWithAccount('pin');
    expect((await call(t.env, 'POST', '/v1/accounts/archive', {}, await bearer(userId, joiner.deviceId))).status).toBe(200);
    for (let i = accountCount(t) - 1; i < 10; i += 1) {
      expect((await call(t.env, 'POST', '/v1/accounts/create', { username: `fill${i}`, displayName: 'X' }, owner)).status).toBe(200);
    }
    const full = await enter(t.env, userId, { pin: '4821' });
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ error: 'limit_reached' });
    expect((t.db.prepare('SELECT lifecycle FROM accounts WHERE user_id = ?').get(userId) as { lifecycle: string }).lifecycle).toBe('ARCHIVED');
  });

  it('the owner deletes any time; the account waits one hour and the owner can undo', async () => {
    const { t, owner, userId } = await memberWithAccount(null);
    const del = (await (await call(t.env, 'POST', '/v1/admin/delete', { userId }, owner)).json()) as { state: string; purgeAfter: number };
    expect(del.state).toBe('PENDING_DELETE');
    expect(del.purgeAfter - Date.now()).toBeGreaterThan(59 * 60 * 1000);
    // The member cannot cancel the owner's deletion.
    expect((await call(t.env, 'POST', '/v1/accounts/restore', {}, await bearer(userId, joiner.deviceId))).status).not.toBe(200);
    const undo = await call(t.env, 'POST', '/v1/admin/undelete', { userId }, owner);
    expect(undo.status).toBe(200);
    expect(await undo.json()).toMatchObject({ state: 'ACTIVE' });
    expect((await session(t.env, userId, joiner.deviceId, joiner.deviceCredential)).status).toBe(200);
  });

  it('undoing the deletion of an archived account keeps it archived', async () => {
    const { t, owner, userId } = await memberWithAccount(null);
    await call(t.env, 'POST', '/v1/accounts/archive', {}, await bearer(userId, joiner.deviceId));
    expect((await call(t.env, 'POST', '/v1/admin/delete', { userId }, owner)).status).toBe(200);
    expect(await (await call(t.env, 'POST', '/v1/admin/undelete', { userId }, owner)).json()).toMatchObject({ state: 'ARCHIVED' });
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

describe('notification tokens follow the sessions', () => {
  it('log out of all devices also silences every phone-notification token of the account', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    const auth = await bearer(DAHMI, 'phone-dahmi-0001');
    const registered = await call(t.env, 'POST', '/v1/notify/device', undefined, auth);
    expect(registered.status).toBe(200);
    const { token } = (await registered.json()) as { token: string };
    const pending = () => call(t.env, 'GET', '/v1/notify/pending', undefined, { authorization: `Notify ${token}` });
    expect((await pending()).status).toBe(200);
    expect((await call(t.env, 'POST', '/v1/device/logout-all', undefined, auth)).status).toBe(200);
    expect((await pending()).status).toBe(401);
  });
});

describe('password guessing', () => {
  it('parallel wrong passwords are all counted and lock the account; the right one is refused while locked', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    const auth = await bearer(DAHMI, 'phone-dahmi-0001');
    expect((await call(t.env, 'POST', '/v1/account/password', { action: 'set', password: 'right-password-1' }, auth)).status).toBe(200);
    const now = Date.now();
    const results = await Promise.all(Array.from({ length: 10 }, () => verifyPassword(t.env, DAHMI, 'wrong-password-x', now)));
    const row = t.db.prepare('SELECT failed, locked_until FROM account_passwords WHERE user_id = ?').get(DAHMI) as { failed: number; locked_until: number };
    expect(row.failed).toBeGreaterThanOrEqual(5);
    expect(row.locked_until).toBeGreaterThan(now);
    expect(results.some((r) => !r.ok && r.error === 'password_locked')).toBe(true);
    expect(await verifyPassword(t.env, DAHMI, 'right-password-1', now)).toMatchObject({ ok: false, error: 'password_locked' });
  });
});

describe('trust recovery code guessing', () => {
  it('wrong guesses count per account, whatever device id the request claims; then the pending code is burned', async () => {
    const t = testEnv();
    const CODE = 'ABCDE23456';
    const hash = await hashDeviceSecret(`trust:${DAHMI}:${CODE}`, PEPPER);
    t.db.prepare(`INSERT INTO trust_recovery_codes (code_id, owner_user_id, issued_by_user_id, code_hash, expires_at, created_at)
      VALUES ('c1', ?, ?, ?, ?, 0)`).run(DAHMI, MANSOUR, hash, Date.now() + 3_600_000);
    const username = (t.db.prepare('SELECT username FROM accounts WHERE user_id = ?').get(DAHMI) as { username: string }).username;
    for (let i = 0; i < 6; i++) {
      const res = await call(t.env, 'POST', '/v1/trust/recover', { username, code: `WRONG${i}XXXX`, deviceId: `attacker-device-${i}0`, deviceCredential: `attacker-credential-${i}-000000000001` });
      expect(res.status).not.toBe(200);
    }
    const right = await call(t.env, 'POST', '/v1/trust/recover', { username, code: CODE, deviceId: 'attacker-device-99', deviceCredential: 'attacker-credential-99-00000000001' });
    expect(right.status).not.toBe(200);
  });
});

describe('media quota', () => {
  it('parallel uploads never take an account past its quota', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', 'credential-dahmi-phone-00000001', [DAHMI]);
    const auth = await bearer(DAHMI, 'phone-dahmi-0001');
    // 1.3MB left: one ~1MB image fits, three in parallel must not all land
    t.db.prepare("INSERT INTO media (hash, owner_id, mime, size, data, created_at) VALUES ('prefill', ?, 'image/png', ?, '', 0)").run(DAHMI, 25_000_000 - 1_300_000);
    const big = (n: number) => { const b = new Uint8Array(1_000_000); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); b[20] = n; return b; };
    const upload = (n: number) => worker.fetch(new Request('https://sync.test/v1/media', { method: 'POST', body: big(n), headers: { 'content-type': 'image/png', ...auth } }), t.env, ctx);
    const results = await Promise.all([1, 2, 3].map(upload));
    const total = (t.db.prepare('SELECT SUM(size) AS t FROM media WHERE owner_id = ?').get(DAHMI) as { t: number }).t;
    expect(total).toBeLessThanOrEqual(25_000_000);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });
});

describe('atomic device credential migration', () => {
  const OLD = 'shared-credential-old-device-00000001';
  const NEW = 'own-credential-for-this-server-000001';
  const rotate = (t: TestEnv, body: Record<string, unknown>) => call(t.env, 'POST', '/v1/device/rotate', body);

  it('moves exactly this device’s trust from the old credential to the new one, for every account it opened', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', OLD, [DAHMI, MANSOUR]);
    await trust(t, 'phone-other-0001', OLD, [NGM]); // another device sharing the same secret is not touched
    const res = await rotate(t, { deviceId: 'phone-dahmi-0001', oldCredential: OLD, newCredential: NEW });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rotated: 2 });
    for (const user of [DAHMI, MANSOUR]) {
      expect((await session(t.env, user, 'phone-dahmi-0001', OLD)).status).toBe(401);
      expect((await session(t.env, user, 'phone-dahmi-0001', NEW)).status).toBe(200);
    }
    expect((await session(t.env, NGM, 'phone-other-0001', OLD)).status).toBe(200);
  });

  it('rotates an admitted Android device before any account is trusted, including retry after lost reply', async () => {
    const { t, owner } = await bootServer();
    const who = { deviceId: 'android:1123456789abcdef', deviceCredential: OLD };
    const member = await admit(t, owner, who);
    const request = { deviceId: who.deviceId, oldCredential: OLD, newCredential: NEW };
    expect((await rotate(t, request)).status).toBe(200);
    expect(await (await rotate(t, request)).json()).toEqual({ rotated: 0, already: true });
    expect((await newAccount(t.env, member, who)).status).toBe(401);
    expect((await newAccount(t.env, member, { ...who, deviceCredential: NEW })).status).toBe(200);
  });

  it('rotates a pending admission and recognizes a retry without granting membership', async () => {
    const { t, owner } = await bootServer();
    const who = { deviceId: 'android:2123456789abcdef', deviceCredential: OLD };
    const pending = (await (await ask(t.env, who)).json()) as { requestId: string; requestSecret: string };
    const request = { deviceId: who.deviceId, oldCredential: OLD, newCredential: NEW };
    expect((await rotate(t, request)).status).toBe(200);
    expect(await (await rotate(t, request)).json()).toEqual({ rotated: 0, already: true });
    expect((await session(t.env, DAHMI, who.deviceId, NEW)).status).not.toBe(200);
    expect((await call(t.env, 'POST', '/v1/membership/decide', { requestId: pending.requestId, decision: 'approve' }, owner)).status).toBe(200);
    const st = (await (await status(t.env, pending.requestId, pending.requestSecret)).json()) as { memberToken: string };
    const member = { memberToken: st.memberToken, header: { 'x-vantara-server-member': who.deviceId + ':' + st.memberToken } };
    expect((await newAccount(t.env, member, who)).status).toBe(401);
    expect((await newAccount(t.env, member, { ...who, deviceCredential: NEW })).status).toBe(200);
  });

  it('a lost response is safe: the same request again answers already done, and nothing else changes', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', OLD, [DAHMI]);
    expect((await rotate(t, { deviceId: 'phone-dahmi-0001', oldCredential: OLD, newCredential: NEW })).status).toBe(200);
    const again = await rotate(t, { deviceId: 'phone-dahmi-0001', oldCredential: OLD, newCredential: NEW });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ rotated: 0, already: true });
  });

  it('an old credential the server never trusted moves nothing and asks for authorized re-trust', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', OLD, [DAHMI]);
    const res = await rotate(t, { deviceId: 'phone-dahmi-0001', oldCredential: 'guessed-credential-0000000000000001', newCredential: NEW });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'old_untrusted' });
    expect((await session(t.env, DAHMI, 'phone-dahmi-0001', OLD)).status).toBe(200);
  });

  it('a revoked device cannot rotate its way back in', async () => {
    const t = testEnv();
    await trust(t, 'phone-dahmi-0001', OLD, [DAHMI]);
    t.db.prepare('UPDATE trusted_devices SET revoked_at = 1').run();
    expect((await rotate(t, { deviceId: 'phone-dahmi-0001', oldCredential: OLD, newCredential: NEW })).status).toBe(401);
  });
});

// ───────────── الجهاز المُخرَج ينقطع فورًا: التوكن الذي بيده (صالح 15 دقيقة) يموت مع الإخراج، لا بعد انتهائه ─────────────

describe('a device put out loses the session it already holds, at once', () => {
  async function liveOnBoth() {
    const server = await memberWithAccount(null);
    const opened = await enter(server.t.env, server.userId); // الجوال الجديد فتح الحساب بلا رمز وأخذ جلسة حقيقية
    expect(opened.status).toBe(200);
    const { token } = (await opened.json()) as { token: string };
    expect(token).toBeTruthy();
    const held = { authorization: `Bearer ${token}` };
    const routes = async () => [
      (await call(server.t.env, 'GET', '/v1/devices', undefined, held)).status, // مسار البوابة الآمنة
      (await call(server.t.env, 'GET', '/v1/privacy/capabilities', undefined, held)).status, // مسار قديم خلف البوابة
    ];
    expect(await routes()).toEqual([200, 200]);
    return { ...server, held, routes };
  }

  it('«لست أنا» from the account owner: the held token is refused on the next request', async () => {
    const s = await liveOnBoth();
    const ev = (await (await call(s.t.env, 'POST', '/v1/security/events', { userId: s.userId, ...joiner })).json()) as { events: Array<{ id: string }> };
    expect((await call(s.t.env, 'POST', '/v1/security/undo', { userId: s.userId, ...joiner, eventId: ev.events[0]!.id })).status).toBe(200);
    expect(await s.routes()).toEqual([401, 401]);
  });

  it('removed from «أجهزتي» by the account owner: the held token is refused on the next request', async () => {
    const s = await liveOnBoth();
    const ownerSide = await bearer(s.userId, joiner.deviceId);
    const { devices } = (await (await call(s.t.env, 'GET', '/v1/devices', undefined, ownerSide)).json()) as { devices: Array<{ ref: string; current: boolean }> };
    const other = devices.find((d) => !d.current)!;
    const out = await call(s.t.env, 'POST', '/v1/devices/revoke', { ref: other.ref }, ownerSide);
    expect(await out.json()).toMatchObject({ ok: true });
    expect(await s.routes()).toEqual([401, 401]);
  });

  it('membership ended by the server owner: the held token is refused on the next request', async () => {
    const s = await liveOnBoth();
    expect((await call(s.t.env, 'POST', '/v1/admin/end-membership', { userId: s.userId }, s.owner)).status).toBe(200);
    const after = await s.routes();
    for (const code of after) expect([401, 410]).toContain(code);
  });
});

describe('BE-02 «لست أنا» guard covers logout-all, accounts/delete, and trust/add', () => {
  it('a newly added device calling /v1/device/logout-all defers older devices so the original owner can undo via «لست أنا»', async () => {
    const { t, ownerId, owner } = await bootServer();
    const member = { deviceId: 'be02-old-device-001', deviceCredential: 'be02-old-cred-000000000000001' };
    const intruder = { deviceId: 'be02-new-device-002', deviceCredential: 'be02-new-cred-000000000000002' };
    const adOld = await admit(t, owner, member);
    const adNew = await admit(t, owner, intruder);
    const userId = ((await (await newAccount(t.env, adOld, member, { username: 'victim', displayName: 'Victim' })).json()) as { userId: string }).userId;
    // Age the original device slightly earlier than the intruder's arrival.
    t.db.prepare('UPDATE trusted_devices SET created_at = created_at - 60000 WHERE user_id = ? AND device_id = ?').run(userId, member.deviceId);

    // Intruder opens the passwordless account on a new device.
    expect((await session(t.env, userId, intruder.deviceId, intruder.deviceCredential)).status).toBe(200);
    const intruderAuth = await bearer(userId, intruder.deviceId);

    // Intruder tries to evict the owner immediately via logout-all.
    const out = await call(t.env, 'POST', '/v1/device/logout-all', {}, intruderAuth);
    expect(out.status).toBe(200);
    const outBody = (await out.json()) as { pending?: boolean; undoUntil?: number };
    expect(outBody.pending).toBe(true);
    expect(typeof outBody.undoUntil).toBe('number');

    // Original owner device MUST still be trusted and able to list & undo via «لست أنا».
    const evRes = await call(t.env, 'POST', '/v1/security/events', { userId, ...member });
    expect(evRes.status).toBe(200);
    const ev = (await evRes.json()) as { events: Array<{ id: string; kind: string }> };
    expect(ev.events.some((e) => e.kind === 'logout_all')).toBe(true);

    const undoRes = await call(t.env, 'POST', '/v1/security/undo', { userId, ...member, eventId: ev.events[0]!.id });
    expect(undoRes.status).toBe(200);

    // After undo: original device still works; intruder is revoked.
    expect((await session(t.env, userId, member.deviceId, member.deviceCredential)).status).toBe(200);
    expect((await session(t.env, userId, intruder.deviceId, intruder.deviceCredential)).status).not.toBe(200);
  });

  it('a newly added device cannot delete the account or add a trusted recovery friend while older devices exist', async () => {
    const { t, ownerId, owner } = await bootServer();
    const member = { deviceId: 'be02-old-device-003', deviceCredential: 'be02-old-cred-000000000000003' };
    const intruder = { deviceId: 'be02-new-device-004', deviceCredential: 'be02-new-cred-000000000000004' };
    const adOld = await admit(t, owner, member);
    const adNew = await admit(t, owner, intruder);
    const userId = ((await (await newAccount(t.env, adOld, member, { username: 'victim2', displayName: 'Victim2' })).json()) as { userId: string }).userId;
    t.db.prepare('UPDATE trusted_devices SET created_at = created_at - 60000 WHERE user_id = ? AND device_id = ?').run(userId, member.deviceId);

    expect((await session(t.env, userId, intruder.deviceId, intruder.deviceCredential)).status).toBe(200);
    const intruderAuth = await bearer(userId, intruder.deviceId);

    const delRes = await call(t.env, 'POST', '/v1/accounts/delete', {}, intruderAuth);
    expect(delRes.status).toBe(403);
    expect((await delRes.json()) as Record<string, unknown>).toMatchObject({ error: 'new_device_restricted' });

    const trustRes = await call(t.env, 'POST', '/v1/trust/add', { trustedUserId: ownerId }, intruderAuth);
    expect(trustRes.status).toBe(403);
    expect((await trustRes.json()) as Record<string, unknown>).toMatchObject({ error: 'new_device_restricted' });

    // Older device itself is still allowed to add a trusted friend.
    const oldAuth = await bearer(userId, member.deviceId);
    expect((await call(t.env, 'POST', '/v1/trust/add', { trustedUserId: ownerId }, oldAuth)).status).toBe(200);
  });

  it('a newly added device cannot issue a recovery code in the account owner\'s name while older devices exist', async () => {
    const { t, ownerId, owner } = await bootServer();
    const member = { deviceId: 'be02-old-device-005', deviceCredential: 'be02-old-cred-000000000000005' };
    const added = { deviceId: 'be02-new-device-006', deviceCredential: 'be02-new-cred-000000000000006' };
    const adOld = await admit(t, owner, member);
    await admit(t, owner, added);
    const userId = ((await (await newAccount(t.env, adOld, member, { username: 'trustee', displayName: 'Trustee' })).json()) as { userId: string }).userId;
    expect((await call(t.env, 'POST', '/v1/trust/add', { trustedUserId: userId }, owner)).status).toBe(200);
    t.db.prepare('UPDATE trusted_devices SET created_at = created_at - 60000 WHERE user_id = ? AND device_id = ?').run(userId, member.deviceId);
    expect((await session(t.env, userId, added.deviceId, added.deviceCredential)).status).toBe(200);

    const refused = await call(t.env, 'POST', '/v1/trust/issue-code', { ownerUserId: ownerId }, await bearer(userId, added.deviceId));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'new_device_restricted' });
    const issued = await call(t.env, 'POST', '/v1/trust/issue-code', { ownerUserId: ownerId }, await bearer(userId, member.deviceId));
    expect(issued.status).toBe(200);
  });
});

describe('BE-03, BE-04, BE-05: membership suspension, snapshot gate, and adopt owner badge', () => {
  it('BE-03 suspending or deleting a member revokes their active server_memberships so they cannot browse accounts or open another account, and unsuspending/undeleting restores it', async () => {
    const { t, ownerId, owner } = await bootServer();
    const member = { deviceId: 'be03-member-dev-001', deviceCredential: 'be03-member-cred-0000000000001' };
    const ad = await admit(t, owner, member);
    const userId = ((await (await newAccount(t.env, ad, member, { username: 'be03user', displayName: 'BE03' })).json()) as { userId: string }).userId;

    // Before suspend: member token works for /v1/membership/accounts
    expect((await call(t.env, 'GET', '/v1/membership/accounts', undefined, ad.header)).status).toBe(200);

    // Suspend member
    expect((await call(t.env, 'POST', '/v1/admin/suspend', { userId, on: true }, owner)).status).toBe(200);
    expect((await call(t.env, 'GET', '/v1/membership/accounts', undefined, ad.header)).status).toBe(401);
    expect((await session(t.env, ownerId, member.deviceId, member.deviceCredential)).status).not.toBe(200);

    // Unsuspend restores membership
    expect((await call(t.env, 'POST', '/v1/admin/suspend', { userId, on: false }, owner)).status).toBe(200);
    expect((await call(t.env, 'GET', '/v1/membership/accounts', undefined, ad.header)).status).toBe(200);

    // Owner delete also suspends membership until undelete
    expect((await call(t.env, 'POST', '/v1/admin/delete', { userId }, owner)).status).toBe(200);
    expect((await call(t.env, 'GET', '/v1/membership/accounts', undefined, ad.header)).status).toBe(401);

    // Undelete restores membership
    expect((await call(t.env, 'POST', '/v1/admin/undelete', { userId }, owner)).status).toBe(200);
    expect((await call(t.env, 'GET', '/v1/membership/accounts', undefined, ad.header)).status).toBe(200);
  });

  it('BE-04 a revoked device holding a live JWT cannot read member roster via /v1/server/snapshot', async () => {
    const { t, owner } = await bootServer();
    const member = { deviceId: 'be04-member-dev-001', deviceCredential: 'be04-member-cred-0000000000001' };
    const ad = await admit(t, owner, member);
    const userId = ((await (await newAccount(t.env, ad, member, { username: 'be04user', displayName: 'BE04' })).json()) as { userId: string }).userId;
    const heldToken = await bearer(userId, member.deviceId);

    // While active, snapshot shows ACTIVE and members list
    const before = (await (await call(t.env, 'GET', '/v1/server/snapshot', undefined, heldToken)).json()) as { membershipStatus: string; members?: unknown[] };
    expect(before.membershipStatus).toBe('ACTIVE');
    expect((before.members ?? []).length).toBeGreaterThan(0);

    // Admin signs out the member's devices
    expect((await call(t.env, 'POST', '/v1/admin/signout', { userId }, owner)).status).toBe(200);

    // Held JWT must NOT receive ACTIVE status or members list
    const after = (await (await call(t.env, 'GET', '/v1/server/snapshot', undefined, heldToken)).json()) as { membershipStatus: string; members?: unknown[] };
    expect(after.membershipStatus).not.toBe('ACTIVE');
    expect(after.members ?? []).toEqual([]);
  });

  it('BE-05 adopting a pre-residency server grants badge=owner so the adopter can use /v1/admin/* routes', async () => {
    const t = testEnv({ VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP });
    // Legacy account without owner badge
    t.db.prepare("UPDATE accounts SET badge = NULL WHERE user_id = ?").run(DAHMI);
    await trust(t, 'adopt-owner-dev-001', 'adopt-owner-cred-0000000000001', [DAHMI]);
    const auth = await bearer(DAHMI, 'adopt-owner-dev-001');

    const adopted = await call(t.env, 'POST', '/v1/server/adopt', { serverName: 'Adopted' }, { ...auth, 'x-vantara-bootstrap-secret': BOOTSTRAP });
    expect(adopted.status).toBe(200);
    expect(await isOwner(t.env, DAHMI)).toBe(true);
    // Owner can actually call an owner-only route immediately
    const pending = await call(t.env, 'GET', '/v1/membership/pending', undefined, auth);
    expect(pending.status).toBe(200);
  });
});

describe('BE-06, BE-07, BE-08: notify device revocation, null credential_hash guard, and migratedToUrl validation', () => {
  it('BE-06 revoking a single device immediately invalidates its notify token while keeping other devices active', async () => {
    const { t, owner } = await bootServer();
    const devA = { deviceId: 'be06-device-a-0001', deviceCredential: 'be06-cred-a-000000000000001' };
    const devB = { deviceId: 'be06-device-b-0002', deviceCredential: 'be06-cred-b-000000000000002' };
    const adA = await admit(t, owner, devA);
    await admit(t, owner, devB);
    const userId = ((await (await newAccount(t.env, adA, devA, { username: 'be06user', displayName: 'BE06' })).json()) as { userId: string }).userId;
    t.db.prepare('UPDATE trusted_devices SET created_at = created_at - 60000 WHERE user_id = ? AND device_id = ?').run(userId, devA.deviceId);
    expect((await session(t.env, userId, devB.deviceId, devB.deviceCredential)).status).toBe(200);

    const authA = await bearer(userId, devA.deviceId);
    const authB = await bearer(userId, devB.deviceId);

    const regA = await call(t.env, 'POST', '/v1/notify/device', {}, authA);
    const regB = await call(t.env, 'POST', '/v1/notify/device', {}, authB);
    expect(regA.status).toBe(200);
    expect(regB.status).toBe(200);
    const tokA = ((await regA.json()) as { token: string }).token;
    const tokB = ((await regB.json()) as { token: string }).token;

    // Revoke device B from device A
    const { devices } = (await (await call(t.env, 'GET', '/v1/devices', undefined, authA)).json()) as { devices: Array<{ ref: string; current: boolean }> };
    const refB = devices.find((d) => !d.current)!.ref;
    expect((await call(t.env, 'POST', '/v1/devices/revoke', { ref: refB }, authA)).status).toBe(200);

    // Device B's notify token MUST be rejected (401); device A's notify token MUST still work (200).
    expect((await call(t.env, 'GET', '/v1/notify/pending', undefined, { authorization: `Notify ${tokB}` })).status).toBe(401);
    expect((await call(t.env, 'GET', '/v1/notify/pending', undefined, { authorization: `Notify ${tokA}` })).status).toBe(200);

    // Defense-in-depth: even if notify_devices row remains, revoking trusted_devices alone MUST reject tokA.
    t.db.prepare('UPDATE trusted_devices SET revoked_at = ? WHERE user_id = ? AND device_id = ?').run(Date.now(), userId, devA.deviceId);
    expect((await call(t.env, 'GET', '/v1/notify/pending', undefined, { authorization: `Notify ${tokA}` })).status).toBe(401);
  });

  it('BE-07 a legacy server_memberships row with credential_hash IS NULL cannot be bypassed with an arbitrary deviceCredential', async () => {
    const { t, ownerId, owner } = await bootServer();
    const member = { deviceId: 'be07-legacy-dev-001', deviceCredential: 'be07-real-cred-0000000000001' };
    const ad = await admit(t, owner, member);
    // Simulate legacy row where credential_hash is NULL
    t.db.prepare('UPDATE server_memberships SET credential_hash = NULL WHERE device_id = ?').run(member.deviceId);

    const fakeCred = 'be07-FAKE-cred-9999999999999';
    // Must be refused on /v1/membership/account
    const accRes = await call(t.env, 'POST', '/v1/membership/account', { deviceCredential: fakeCred, displayName: 'Fake' }, ad.header);
    expect(accRes.status).toBe(401);
    // Must be refused on /v1/session
    const sessRes = await session(t.env, ownerId, member.deviceId, fakeCred);
    expect([401, 403]).toContain(sessRes.status);
  });

  it('BE-08 invalid migratedToUrl in PATCH /v1/server/meta returns 400 and preserves the previous URL', async () => {
    const { t, owner } = await bootServer();
    const ok = await call(t.env, 'PATCH', '/v1/server/meta', { migratedToUrl: 'https://new-server.example.workers.dev' }, owner);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { migratedToUrl: string }).migratedToUrl).toBe('https://new-server.example.workers.dev');

    // Sending an invalid URL must NOT silently wipe migrated_to_url
    const bad = await call(t.env, 'PATCH', '/v1/server/meta', { migratedToUrl: 'javascript:alert(1)' }, owner);
    expect(bad.status).toBe(400);
    const row = t.db.prepare('SELECT migrated_to_url FROM server_bootstrap WHERE id = 1').get() as { migrated_to_url: string | null };
    expect(row.migrated_to_url).toBe('https://new-server.example.workers.dev');

    // Explicitly clearing with null still works
    const cleared = await call(t.env, 'PATCH', '/v1/server/meta', { migratedToUrl: null }, owner);
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as { migratedToUrl: string | null }).migratedToUrl).toBeNull();
  });
});

// ───────────── إدارة الخادم: ما يفعله المالك لا يحبس أحدًا ولا يُخرج غير المقصود ─────────────

describe('owner actions on members', () => {
  const guest = { deviceId: 'guest-device-00001', deviceCredential: 'guest-credential-0000000000001' };
  async function withMember() {
    const s = await bootServer();
    const m = await admit(s.t, s.owner);
    const { userId } = (await (await newAccount(s.t.env, m)).json()) as { userId: string };
    return { ...s, m, userId };
  }
  const enterAs = async (env: TestEnv['env'], userId: string, who = joiner) => {
    const res = await session(env, userId, who.deviceId, who.deviceCredential);
    return res.status === 200 ? null : ((await res.json()) as { error: string }).error;
  };
  const snapshot = (env: TestEnv['env'], header: Record<string, string>, etag?: string) =>
    call(env, 'GET', '/v1/server/snapshot', undefined, { ...header, ...(etag ? { 'if-none-match': etag } : {}) });

  it('signing a no-code member out of every device needs a new approval, and that approval lets them back in', async () => {
    const { t, owner, userId } = await withMember();
    expect((await call(t.env, 'POST', '/v1/admin/signout', { userId }, owner)).status).toBe(200);
    expect(await enterAs(t.env, userId)).toBe('membership_ended');
    await admit(t, owner);
    expect(await enterAs(t.env, userId)).toBeNull();
  });

  it('a member removed by mistake, restored and approved again gets their account back on the same phone', async () => {
    const { t, owner, userId } = await withMember();
    expect((await call(t.env, 'POST', '/v1/admin/end-membership', { userId }, owner)).status).toBe(200);
    expect((await call(t.env, 'POST', '/v1/admin/undelete', { userId }, owner)).status).toBe(200);
    expect(await enterAs(t.env, userId)).toBe('membership_ended');
    await admit(t, owner);
    expect(await enterAs(t.env, userId)).toBeNull();
  });

  it('a phone put out by the account holder («لست أنا») stays out while its old approval stands', async () => {
    const { t, owner, userId } = await withMember();
    await admit(t, owner, guest);
    expect(await enterAs(t.env, userId, guest)).toBeNull();
    t.db.prepare('UPDATE trusted_devices SET revoked_at = ? WHERE device_id = ? AND user_id = ?').run(Date.now() + 1, guest.deviceId, userId);
    expect(await enterAs(t.env, userId, guest)).toBe('device_revoked');
  });

  it('a member account opened once on another phone does not take that phone with it when removed', async () => {
    const { t, ownerId, owner, userId } = await withMember();
    const g = await admit(t, owner, guest);
    const made = (await (await newAccount(t.env, g, guest, { displayName: 'Guest' })).json()) as { userId: string };
    expect(await enterAs(t.env, userId, guest)).toBeNull();
    expect((await call(t.env, 'POST', '/v1/session', { userId, deviceId: 'owner-device-0001', deviceCredential: 'owner-credential-0000000000001' })).status).toBe(200);
    // خادم قائم سُجّل فيه جهاز المالك باسم العضو قبل هذا الإصلاح
    t.db.prepare('UPDATE server_memberships SET user_id = ? WHERE device_id = ?').run(userId, 'owner-device-0001');
    expect((await call(t.env, 'POST', '/v1/admin/end-membership', { userId }, owner)).status).toBe(200);
    expect(await enterAs(t.env, made.userId, guest)).toBeNull();
    expect(t.db.prepare('SELECT device_id, user_id, status FROM server_memberships ORDER BY device_id').all().map((r) => ({ ...r }))).toEqual([
      { device_id: guest.deviceId, user_id: made.userId, status: 'ACTIVE' },
      { device_id: joiner.deviceId, user_id: userId, status: 'ENDED' },
      { device_id: 'owner-device-0001', user_id: ownerId, status: 'ACTIVE' },
    ]);
  });

  it('a suspended or removed phone does not walk back in through an instant invite link', async () => {
    for (const path of ['/v1/admin/suspend', '/v1/admin/end-membership']) {
      const { t, owner, userId } = await withMember();
      await call(t.env, 'POST', '/v1/server/meta', { joinPolicy: 'invite_auto' }, owner);
      const { token } = (await (await call(t.env, 'POST', '/v1/server/invites', { maxUses: 5 }, owner)).json()) as { token: string };
      expect((await call(t.env, 'POST', path, { userId, on: true }, owner)).status).toBe(200);
      expect(((await (await ask(t.env, joiner, { inviteToken: token })).json()) as { status: string }).status).toBe('PENDING');
      // الرابط لم يُستهلك، وغيره يدخل به
      expect(((await (await ask(t.env, guest, { inviteToken: token })).json()) as { status: string }).status).toBe('APPROVED');
    }
  });

  it('an approval that fails midway leaves the request waiting for the owner, not lost', async () => {
    const { t, owner } = await bootServer();
    const req = (await (await ask(t.env)).json()) as { requestId: string; requestSecret: string };
    t.db.exec("CREATE TRIGGER broken BEFORE INSERT ON server_memberships BEGIN SELECT RAISE(ABORT, 'disk'); END");
    expect((await call(t.env, 'POST', '/v1/membership/decide', { requestId: req.requestId, decision: 'approve' }, owner)).status).toBe(500);
    t.db.exec('DROP TRIGGER broken');
    const pending = (await (await call(t.env, 'GET', '/v1/membership/pending', undefined, owner)).json()) as { requests: unknown[] };
    expect(pending.requests).toHaveLength(1);
    expect((await call(t.env, 'POST', '/v1/membership/decide', { requestId: req.requestId, decision: 'approve' }, owner)).status).toBe(200);
    expect(((await (await status(t.env, req.requestId, req.requestSecret)).json()) as { memberToken: string }).memberToken).toMatch(/^[0-9a-f]{48}$/);
  });

  it('members see the roster change after a delete, an undo, a suspension and a rename; otherwise 304', async () => {
    const { t, ownerId, owner, userId } = await withMember();
    const g = await admit(t, owner, guest);
    let etag = '';
    const names = async () => {
      const res = await snapshot(t.env, g.header, etag);
      if (res.status === 304) return 'same';
      etag = res.headers.get('etag')!;
      return ((await res.json()) as { members: Array<{ userId: string }> }).members.map((x) => x.userId);
    };
    await names();
    expect(await names()).toBe('same');
    await call(t.env, 'POST', '/v1/admin/delete', { userId }, owner);
    expect(await names()).not.toContain(userId);
    await call(t.env, 'POST', '/v1/admin/undelete', { userId }, owner);
    expect(await names()).toContain(userId);
    await call(t.env, 'POST', '/v1/admin/suspend', { userId, on: true }, owner);
    expect(await names()).not.toContain(userId);
    t.db.prepare("UPDATE profiles SET display_name = 'New name', rev = (SELECT rev + 1 FROM sync_state) WHERE user_id = ?").run(ownerId);
    expect(await names()).not.toBe('same');
    expect(await names()).toBe('same');
  });

  it('an unusable server picture is refused and the current one stays; clearing it is explicit', async () => {
    const { t, owner } = await bootServer();
    const picture = 'https://img.example/server.png';
    const meta = (body: unknown) => call(t.env, 'POST', '/v1/server/meta', body, owner);
    const shown = async () => ((await (await call(t.env, 'GET', '/v1/server/prejoin')).json()) as { avatarKey: string | null }).avatarKey;
    expect((await meta({ avatarKey: picture })).status).toBe(200);
    expect((await meta({ avatarKey: 'http://img.example/other.png' })).status).toBe(400);
    expect(await shown()).toBe(picture);
    expect((await meta({ avatarKey: null })).status).toBe(200);
    expect(await shown()).toBeNull();
  });
});
