/**
 * مخارج مالك الخادم الشخصي من الحبسات (5 ديسمبر 2026): كل حالة هنا كانت تُبقيه خارج حسابه بلا مخرج، أو تترك عضويته
 * بلا ربط باعتماد جهازه. قاعدة «من يعرف المعرّف وحده لا يأخذ طلب غيره ولا عضويته» تبقى كما هي (identity-invariants.test.ts).
 * على Worker حقيقي (secure-index.ts) فوق SQLite بكل الترحيلات.
 */
import { describe, expect, it } from 'vitest';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';

const BOOTSTRAP_SECRET = 'bootstrap-secret-for-tests-only-32-chars';
const ctx = { waitUntil: () => {} };
const OWNER = { deviceId: 'owner-phone-0001', deviceCredential: 'owner-credential-at-least-32-chars-01' };

function makeEnv(extra: Record<string, string> = {}) {
  return sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET,
    ...extra,
  });
}

async function req(env: any, path: string, { method = 'POST', body, headers = {} }: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await worker.fetch(new Request(`https://sync.test${path}`, {
    method,
    body: body === undefined ? null : JSON.stringify(body),
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
  }), env, ctx);
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

async function server() {
  const t = makeEnv();
  const boot = await req(t.env, '/v1/server/bootstrap', {
    headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET },
    body: { serverId: 'srv-hat', serverName: 'خادمي', username: 'hat', displayName: 'Ĥ', ...OWNER },
  });
  expect(boot.status).toBe(200);
  const owner = { authorization: `Bearer ${boot.json.token}` };
  return { ...t, boot: boot.json, owner, ownerId: boot.json.user.userId as string };
}

describe('server exits: no device is left locked out with no way back', () => {
  it('the owner membership is bound to the owner device credential: a leaked member token alone opens nothing', async () => {
    const s = await server();
    const stolen = await req(s.env, '/v1/membership/claim', {
      headers: { 'x-vantara-server-member': `${OWNER.deviceId}:${s.boot.memberToken}` },
      body: { deviceCredential: 'attacker-credential-at-least-32-chars-00', userId: s.ownerId },
    });
    expect(stolen.status).toBe(401);
  });

  it('owner recovery through Cloudflare: the secret alone (set by the server owner) brings this device back into the owner account', async () => {
    const s = await server();
    const newPhone = { deviceId: 'android:0123456789abcdef', deviceCredential: 'owner-credential-after-reinstall-00007' };
    expect((await req(s.env, '/v1/session', { body: { userId: s.ownerId, ...newPhone } })).json.error).toBe('device_untrusted');

    expect((await req(s.env, '/v1/server/recover-owner', { body: newPhone })).status).toBe(403);
    expect((await req(s.env, '/v1/server/recover-owner', { headers: { 'x-vantara-bootstrap-secret': 'wrong-secret-0000000000000000000000' }, body: newPhone })).status).toBe(403);

    const recovered = await req(s.env, '/v1/server/recover-owner', { headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET }, body: newPhone });
    expect(recovered.status).toBe(200);
    expect(recovered.json.user.userId).toBe(s.ownerId);
    const session = await req(s.env, '/v1/session', { body: { userId: s.ownerId, ...newPhone } });
    expect(session.status).toBe(200);
    // لا حساب جديد، والجهاز الأول ما زال يدخل
    expect((s.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE badge = 'owner'").get() as { n: number }).n).toBe(1);
    expect((await req(s.env, '/v1/session', { body: { userId: s.ownerId, ...OWNER } })).status).toBe(200);
    // الاسترجاع يظهر على جوال المالك الأول، ومنه يُلغى لو لم يكن هو
    const seen = await req(s.env, '/v1/security/events', { body: { userId: s.ownerId, ...OWNER } });
    expect(seen.json.events.map((e: { kind: string }) => e.kind)).toEqual(['owner_recovered']);
    // وعضويته مربوطة باعتماده الجديد
    const accounts = await req(s.env, '/v1/membership/accounts', {
      method: 'GET', headers: { 'x-vantara-server-member': `${newPhone.deviceId}:${recovered.json.memberToken}` },
    });
    expect(accounts.status).toBe(200);
  });

  it('a membership saved without a credential (owners before this fix) is bound when the same trusted device proves itself, never by the id alone', async () => {
    const s = await server();
    s.db.prepare('UPDATE server_memberships SET credential_hash = NULL WHERE device_id = ?').run(OWNER.deviceId);
    const stranger = await req(s.env, '/v1/membership/request', {
      body: { deviceId: OWNER.deviceId, deviceCredential: 'stranger-who-knows-the-device-id-0008', displayName: 'x' },
    });
    expect(stranger.json.error).toBe('already_member'); // لا عضوية لمن يعرف المعرّف وحده
    const owner = await req(s.env, '/v1/membership/request', { body: { ...OWNER, displayName: 'Ĥ' } });
    expect(owner.json.status).toBe('APPROVED');
    const bound = s.db.prepare('SELECT credential_hash FROM server_memberships WHERE device_id = ?').get(OWNER.deviceId) as { credential_hash: string | null };
    expect(bound.credential_hash).not.toBeNull();
  });

  it('a device trusted since before memberships is already in: it gets its membership at once, and the owner sees no request', async () => {
    const t = makeEnv(); // خادم من قبل التأسيس: أجهزة موثوقة وبلا صفوف عضوية
    const who = { deviceId: 'android:00112233445566aa', deviceCredential: 'trusted-before-memberships-000000001' };
    const userId = (t.db.prepare("SELECT user_id FROM accounts WHERE lifecycle = 'ACTIVE' LIMIT 1").get() as { user_id: string }).user_id;
    t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, 1, 1, NULL)')
      .run(who.deviceId, userId, await hashDeviceSecret(who.deviceCredential, 'device-pepper-for-tests-only-32-chars-x'));
    const count = () => (t.db.prepare("SELECT COUNT(*) AS n FROM membership_requests WHERE status = 'PENDING'").get() as { n: number }).n;

    const out = await req(t.env, '/v1/membership/request', { body: { ...who, displayName: 'عضو' } });
    expect(out.json.status).toBe('APPROVED');
    expect(count()).toBe(0);
    const mine = await req(t.env, '/v1/membership/accounts', { method: 'GET', headers: { 'x-vantara-server-member': `${who.deviceId}:${out.json.memberToken}` } });
    expect(mine.json.me).toEqual({ userId, allowance: 0 }); // حسابه القائم، لا حصة حساب جديد

    // المعرّف وحده بلا اعتماده، أو جهاز أُخرج: طلب عادي ينتظر المالك
    const stranger = await req(t.env, '/v1/membership/request', { body: { deviceId: 'android:99112233445566aa', deviceCredential: 'nobody-knows-this-credential-0000001', displayName: 'x' } });
    expect(stranger.json.status).toBe('PENDING');
    t.db.prepare("UPDATE server_memberships SET status = 'ENDED'").run();
    expect((await req(t.env, '/v1/membership/request', { body: { ...who, displayName: 'عضو' } })).json.status).toBe('PENDING');
  });

  it('an owner who forgot their PIN gets back in with Cloudflare, sets new secrets, and an older owner device can still undo it', async () => {
    const s = await server();
    expect((await req(s.env, '/v1/pin', { headers: s.owner, body: { action: 'set', pin: '2468' } })).status).toBe(200);
    expect((await req(s.env, '/v1/account/password', { headers: s.owner, body: { action: 'set', password: 'forgotten-too-1', pin: '2468' } })).status).toBe(200);
    s.db.prepare('UPDATE trusted_devices SET created_at = 1').run();
    const phone = { deviceId: 'owner-new-phone-0002', deviceCredential: 'owner-credential-new-phone-000000002' };
    expect((await req(s.env, '/v1/server/recover-owner', { headers: { 'x-vantara-bootstrap-secret': BOOTSTRAP_SECRET }, body: phone })).status).toBe(200);
    const session = await req(s.env, '/v1/session', { body: { userId: s.ownerId, ...phone } });
    expect(session.status).toBe(200);
    const auth = { authorization: `Bearer ${session.json.token}` };
    // نسي الاثنين: رمز جديد، ثم به كلمة مرور جديدة
    expect((await req(s.env, '/v1/pin', { headers: auth, body: { action: 'set', pin: '1357' } })).status).toBe(200);
    expect((await req(s.env, '/v1/account/password', { headers: auth, body: { action: 'set', password: 'brand-new-pass-1', pin: '1357' } })).status).toBe(200);

    // لم يكن هو: جهاز المالك الأول يلغي الاسترداد فيرجع رمزه وكلمة مروره كما كانا
    const seen = await req(s.env, '/v1/security/events', { body: { userId: s.ownerId, ...OWNER } });
    const recovery = seen.json.events.find((e: { kind: string }) => e.kind === 'owner_recovered');
    expect((await req(s.env, '/v1/security/undo', { body: { userId: s.ownerId, ...OWNER, eventId: recovery.id } })).status).toBe(200);
    expect((await req(s.env, '/v1/session', { body: { userId: s.ownerId, ...OWNER, pin: '2468' } })).status).toBe(200);
    expect((await req(s.env, '/v1/session', { body: { userId: s.ownerId, ...phone } })).json.error).toBe('password_required'); // خرج، ولا يرجع بلا أسرار المالك
  });
});
