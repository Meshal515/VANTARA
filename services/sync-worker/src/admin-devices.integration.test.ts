/**
 * الأجهزة الإدارية (قرار المالك، 5 ديسمبر 2026): حساب المالك يُفتح كأي حساب، وصلاحيات إدارة الخادم وأسرار حساب المالك
 * من جهاز إداري فقط. الجهاز إداري إن أُنشئ منه الخادم، أو دخل بكلمة مرور المالك، أو وافق عليه جهاز إداري، أو استُرد
 * بمفتاح Cloudflare. على Worker حقيقي فوق SQLite بكل الترحيلات.
 */
import { describe, expect, it } from 'vitest';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const SECRET = 'bootstrap-secret-for-tests-only-32-chars';
const ctx = { waitUntil: () => {} };
const FIRST = { deviceId: 'owner-phone-0001', deviceCredential: 'owner-credential-at-least-32-chars-01' };
const SECOND = { deviceId: 'second-phone-0002', deviceCredential: 'second-credential-at-least-32-chars-2' };
const THIRD = { deviceId: 'third-phone-0003', deviceCredential: 'third-credential-at-least-32-chars-03' };
type Device = typeof FIRST;

async function setup() {
  const t = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: PEPPER,
    VANTARA_BOOTSTRAP_SECRET: SECRET,
  });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await worker.fetch(new Request(`https://sync.test${path}`, {
      method, body: body === undefined ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers },
    }), t.env, ctx);
    const text = await res.text();
    return { status: res.status, json: (text ? JSON.parse(text) : null) as any };
  };
  const boot = await call('POST', '/v1/server/bootstrap', { serverId: 'srv-admin', serverName: 'خادمي', username: 'boss', displayName: 'المالك', ...FIRST }, { 'x-vantara-bootstrap-secret': SECRET });
  const ownerId = boot.json.user.userId as string;
  const first = { authorization: `Bearer ${boot.json.token}` };
  /** جهاز يدخل الخادم بطلب يقبله المالك (الموافقة على دخول الخادم فقط). */
  const admit = async (device: Device) => {
    const asked = await call('POST', '/v1/membership/request', { ...device, displayName: 'جهاز' });
    const out = await call('POST', '/v1/membership/decide', { requestId: asked.json.requestId, decision: 'approve' }, first);
    expect(out.status).toBe(200);
  };
  const enter = (device: Device, extra: Record<string, unknown> = {}) => call('POST', '/v1/session', { userId: ownerId, ...device, ...extra });
  const auth = (session: { json: any }) => ({ authorization: `Bearer ${session.json.token}` });
  const events = (device: Device) => call('POST', '/v1/security/events', { userId: ownerId, ...device });
  return { ...t, call, ownerId, first, admit, enter, auth, events };
}

/** ما لا يفعله حساب المالك إلا من جهاز إداري. */
const ADMIN_ONLY: Array<[string, string, unknown?]> = [
  ['GET', '/v1/admin/accounts'],
  ['POST', '/v1/admin/delete', { userId: 'x' }],
  ['POST', '/v1/admin/signout', { userId: 'x' }],
  ['POST', '/v1/admin/pin-key', { userId: 'x' }],
  ['POST', '/v1/admin/end-membership', { userId: 'x' }],
  ['POST', '/v1/admin/collector-policy', { mode: 'exclusive' }],
  ['GET', '/v1/membership/pending'],
  ['POST', '/v1/membership/decide', { requestId: 'x', decision: 'approve' }],
  ['PATCH', '/v1/server/meta', { migratedToUrl: 'https://else.example' }],
  ['POST', '/v1/server/meta', { name: 'اسم' }],
  ['GET', '/v1/server/invites'],
  ['POST', '/v1/server/invites', {}],
  ['POST', '/v1/server/invites/revoke', { inviteId: 'x' }],
  ['POST', '/v1/accounts/create', { username: 'kid', displayName: 'طفل' }],
  ['POST', '/v1/accounts/archive', { userId: 'x' }],
  // أسرار حساب المالك وأجهزته: بها يُنتزع الحساب
  ['POST', '/v1/account/password', { action: 'set', password: 'new-password-1' }],
  ['POST', '/v1/pin', { action: 'set', pin: '1357' }],
  ['POST', '/v1/accounts/delete', {}],
  ['POST', '/v1/device/logout-all'],
  ['POST', '/v1/devices/revoke', { ref: 'x' }],
  ['POST', '/v1/trust/add', { trustedUserId: 'x' }],
  ['POST', '/v1/trust/issue-code', { ownerUserId: 'x' }],
];

describe('الأجهزة الإدارية', () => {
  it('جهاز ثانٍ يفتح حساب المالك ويستعمله، ولا يدير الخادم ولا يغيّر أسرار الحساب حتى يصير إداريًا', async () => {
    const s = await setup();
    await s.admit(SECOND);
    const session = await s.enter(SECOND);
    expect(session.status).toBe(200);
    const second = s.auth(session);
    expect((await s.call('GET', '/v1/sync?cursor=0', undefined, second)).status).toBe(200);
    const open: string[] = [];
    for (const [method, path, body] of ADMIN_ONLY) {
      const out = await s.call(method, path, body, second);
      if (out.status !== 403 || out.json?.error !== 'admin_device_required') open.push(`${method} ${path} → ${out.status} ${out.json?.error ?? ''}`);
    }
    expect(open).toEqual([]);
    // والجهاز الأول ما زال داخلًا ويدير
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.first)).status).toBe(200);
  });

  it('موافقة الجهاز الإداري من تنبيه «انفتح حسابك من جهاز جديد» تجعل الثاني إداريًا، وغير الإداري لا يوافق', async () => {
    const s = await setup();
    await s.admit(SECOND);
    await s.admit(THIRD);
    const second = s.auth(await s.enter(SECOND));
    s.db.prepare('UPDATE trusted_devices SET created_at = created_at - 1000 WHERE device_id != ?').run(THIRD.deviceId);
    const third = s.auth(await s.enter(THIRD));
    const list = await s.events(FIRST);
    expect(list.json.events).toHaveLength(2);
    expect(list.json.events.every((e: { needsAdmin: boolean }) => e.needsAdmin)).toBe(true);
    const devices = (await s.call('GET', '/v1/devices', undefined, s.first)).json.devices as Array<{ current: boolean; admin: boolean }>;
    expect(devices.filter((d) => d.admin)).toEqual([expect.objectContaining({ current: true })]);

    for (const event of list.json.events) {
      expect((await s.call('POST', '/v1/admin/approve-device', { eventId: event.id }, second)).status).toBe(403);
      expect((await s.call('POST', '/v1/admin/approve-device', { eventId: event.id }, third)).status).toBe(403);
    }
    // تنبيه الجهاز الثاني وحده يُوافق عليه: الثالث يبقى غير إداري
    const secondEvent = s.db.prepare('SELECT id FROM security_events WHERE actor_device_id = ?').get(SECOND.deviceId) as { id: string };
    expect((await s.call('POST', '/v1/admin/approve-device', { eventId: secondEvent.id }, s.first)).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, second)).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, third)).status).toBe(403);
  });

  it('الدخول بكلمة مرور المالك يجعل الجهاز إداريًا فورًا؛ وبالرمز وحده لا، حتى يثبت كلمة المرور', async () => {
    const s = await setup();
    expect((await s.call('POST', '/v1/pin', { action: 'set', pin: '2468' }, s.first)).status).toBe(200);
    await s.admit(SECOND);
    const byPin = await s.enter(SECOND, { pin: '2468' });
    expect(byPin.status).toBe(200);
    const second = s.auth(byPin);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, second)).json.error).toBe('admin_device_required');
    expect((await s.call('POST', '/v1/admin/prove-device', { password: 'anything' }, second)).json.error).toBe('no_password');

    expect((await s.call('POST', '/v1/account/password', { action: 'set', password: 'owner-password-1', pin: '2468' }, s.first)).status).toBe(200);
    await s.admit(THIRD);
    const byPassword = await s.enter(THIRD, { password: 'owner-password-1', pin: '2468' });
    expect(byPassword.status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.auth(byPassword))).status).toBe(200);

    s.db.prepare('UPDATE trusted_devices SET admin_pending_at = 1 WHERE device_id = ?').run(THIRD.deviceId);
    expect((await s.call('POST', '/v1/admin/prove-device', { password: 'wrong-password' }, s.auth(byPassword))).json.error).toBe('password_wrong');
    expect((await s.call('POST', '/v1/admin/prove-device', { password: 'owner-password-1' }, s.auth(byPassword))).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.auth(byPassword))).status).toBe(200);
  });

  it('محاولات كلمة المرور في إثبات الجهاز محدودة كأي محاولة', async () => {
    const s = await setup();
    await s.call('POST', '/v1/account/password', { action: 'set', password: 'owner-password-1' }, s.first);
    await s.admit(SECOND);
    const second = s.auth(await s.enter(SECOND, { password: 'owner-password-1' }));
    s.db.prepare('UPDATE trusted_devices SET admin_pending_at = 1 WHERE device_id = ?').run(SECOND.deviceId);
    for (let i = 0; i < 5; i += 1) await s.call('POST', '/v1/admin/prove-device', { password: `wrong-${i}` }, second);
    expect((await s.call('POST', '/v1/admin/prove-device', { password: 'owner-password-1' }, second)).status).toBe(429);
  });

  it('استرداد Cloudflare يجعل الجهاز إداريًا، ولو كان داخلًا قبله بلا صلاحية', async () => {
    const s = await setup();
    await s.admit(SECOND);
    const second = s.auth(await s.enter(SECOND));
    expect((await s.call('GET', '/v1/admin/accounts', undefined, second)).status).toBe(403);
    expect((await s.call('POST', '/v1/server/recover-owner', SECOND, { 'x-vantara-bootstrap-secret': SECRET })).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, second)).status).toBe(200);
  });

  it('جهاز غير إداري لا يُخرج جهازًا غيره بـ«لست أنا»، ولا يبقى إداريًا جهاز أُخرج ثم رجع بلا كلمة مرور', async () => {
    const s = await setup();
    await s.admit(SECOND);
    await s.enter(SECOND);
    s.db.prepare('UPDATE trusted_devices SET created_at = created_at - 5000').run();
    await s.admit(THIRD);
    await s.enter(THIRD);
    const event = s.db.prepare('SELECT id FROM security_events WHERE actor_device_id = ?').get(THIRD.deviceId) as { id: string };
    expect((await s.events(SECOND)).json.events).toEqual([]);
    expect((await s.call('POST', '/v1/security/undo', { userId: s.ownerId, ...SECOND, eventId: event.id })).status).toBe(409);
    expect((await s.call('POST', '/v1/security/undo', { userId: s.ownerId, ...FIRST, eventId: event.id })).status).toBe(200);

    s.db.prepare('UPDATE trusted_devices SET admin_pending_at = NULL WHERE device_id = ?').run(SECOND.deviceId);
    s.db.prepare('UPDATE trusted_devices SET revoked_at = 1 WHERE device_id = ?').run(SECOND.deviceId);
    const back = await s.enter(SECOND);
    expect(back.status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.auth(back))).json.error).toBe('admin_device_required');
  });

  it('أجهزة المالك من قبل هذا التحديث تبقى إدارية، والأعضاء لا يتغير عليهم شيء', async () => {
    const s = await setup();
    s.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, 1, 1, NULL)')
      .run(SECOND.deviceId, s.ownerId, await hashDeviceSecret(SECOND.deviceCredential, PEPPER));
    const old = s.auth(await s.enter(SECOND));
    expect((await s.call('GET', '/v1/admin/accounts', undefined, old)).status).toBe(200);

    const made = await s.call('POST', '/v1/accounts/create', { username: 'member_one', displayName: 'عضو' }, s.first);
    await s.admit(THIRD);
    const member = s.auth(await s.call('POST', '/v1/session', { userId: made.json.account.userId, ...THIRD }));
    expect((await s.call('POST', '/v1/pin', { action: 'set', pin: '1357' }, member)).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, member)).json.error).toBe('owner_only');
  });
});

describe('المالك يعيد تثبيت التطبيق على جهازه الوحيد، بلا كلمة مرور', () => {
  const REINSTALLED = { deviceId: FIRST.deviceId, deviceCredential: 'owner-credential-after-reinstall-0001' };
  const recover = (s: Awaited<ReturnType<typeof setup>>, device: Device) => s.call('POST', '/v1/server/recover-owner', device, { 'x-vantara-bootstrap-secret': SECRET });

  it('خادم مؤسَّس: المعرّف نفسه باعتماد جديد لا يفتح شيئًا، والاسترداد يعيده إداريًا على جهازه', async () => {
    const s = await setup();
    expect((await s.enter(REINSTALLED)).json.error).toBe('device_untrusted');
    expect((await s.call('POST', '/v1/membership/request', { ...REINSTALLED, displayName: 'المالك' })).json.error).toBe('already_member');
    expect((await recover(s, REINSTALLED)).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.auth(await s.enter(REINSTALLED)))).status).toBe(200);
  });

  it('خادم مؤسَّس يقبل بالرابط: يدخل حسابه كأي جهاز جديد بلا إدارة، والاسترداد يعطيها له', async () => {
    const s = await setup();
    await s.call('POST', '/v1/server/meta', { joinPolicy: 'invite_auto' }, s.first);
    const { token } = (await s.call('POST', '/v1/server/invites', {}, s.first)).json;
    const fresh = { deviceId: 'd-fresh-install-0001', deviceCredential: 'fresh-install-credential-0000000001' };
    expect((await s.call('POST', '/v1/membership/request', { ...fresh, displayName: 'المالك', inviteToken: token })).json.status).toBe('APPROVED');
    const again = s.auth(await s.enter(fresh));
    expect((await s.call('GET', '/v1/admin/accounts', undefined, again)).json.error).toBe('admin_device_required');
    expect((await recover(s, fresh)).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, again)).status).toBe(200);
  });

  /** خادم من قبل التأسيس (كالأصلي): حسابات وشارة مالك وأجهزة موثوقة، بلا server_bootstrap ولا صفوف عضوية. */
  async function unbootstrapped() {
    const s = await setup();
    s.db.prepare('DELETE FROM server_memberships').run();
    s.db.prepare('DELETE FROM server_bootstrap').run();
    return s;
  }

  it('خادم غير مؤسَّس: الاسترداد يعمل عليه أيضًا، فيعود المالك إداريًا بحسابه نفسه', async () => {
    const s = await unbootstrapped();
    expect((await s.enter(REINSTALLED)).json.error).toBe('device_untrusted');
    expect((await s.call('POST', '/v1/server/recover-owner', REINSTALLED)).status).toBe(403);
    const back = await recover(s, REINSTALLED);
    expect(back.status).toBe(200);
    expect(back.json.user.userId).toBe(s.ownerId);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.auth(await s.enter(REINSTALLED)))).status).toBe(200);
  });

  it('خادم غير مؤسَّس: جهاز المالك الذي قُبل من جديد بمعرّفه نفسه يبقى إداريًا', async () => {
    const s = await unbootstrapped();
    await s.admit(REINSTALLED);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.auth(await s.enter(REINSTALLED)))).status).toBe(200);
  });

  it('غياب كل الأجهزة الإدارية لا يجعل جهازًا معلّقًا إداريًا، لا الداخل قبله ولا الداخل بعده', async () => {
    const s = await setup();
    await s.admit(SECOND);
    await s.admit(THIRD);
    const second = s.auth(await s.enter(SECOND));
    expect((await s.call('POST', '/v1/device/logout-all', undefined, second)).json.error).toBe('admin_device_required');
    expect((await s.call('POST', '/v1/device/logout', undefined, s.first)).status).toBe(204);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, second)).json.error).toBe('admin_device_required');
    const [a, b] = await Promise.all([s.enter(SECOND), s.enter(THIRD)]);
    for (const session of [a, b]) expect((await s.call('GET', '/v1/admin/accounts', undefined, s.auth(session))).json.error).toBe('admin_device_required');
  });
});

describe('طلب الاعتماد الإداري يبقى حتى يُقرَّر', () => {
  const DAYS = 24 * 60 * 60 * 1000;
  async function late() {
    const s = await setup();
    await s.admit(SECOND);
    const second = s.auth(await s.enter(SECOND));
    s.db.prepare('UPDATE security_events SET created_at = created_at - ?, undo_until = undo_until - ?').run(10 * DAYS, 10 * DAYS);
    return { ...s, second };
  }

  it('بعد مهلة التراجع بأيام: يظهر مرة واحدة لأي جهاز إداري ولو أحدث منه، والموافقة تعتمده وتُخفيه', async () => {
    const s = await late();
    s.db.prepare('UPDATE trusted_devices SET created_at = created_at + ? WHERE device_id = ?').run(DAYS, FIRST.deviceId);
    await s.events(FIRST);
    const { events } = (await s.events(FIRST)).json;
    expect(events).toEqual([expect.objectContaining({ kind: 'device_added', needsAdmin: true })]);
    expect((await s.events(SECOND)).json.events).toEqual([]);
    expect((await s.call('POST', '/v1/admin/approve-device', { eventId: events[0].id }, s.first)).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/accounts', undefined, s.second)).status).toBe(200);
    expect((await s.events(FIRST)).json.events).toEqual([]);
  });

  it('«لست أنا» بعد المهلة يُخرج الجهاز المعلّق وحده، ولا يمس رمز المالك', async () => {
    const s = await late();
    await s.call('POST', '/v1/pin', { action: 'set', pin: '2468' }, s.first);
    const { events } = (await s.events(FIRST)).json;
    expect((await s.call('POST', '/v1/security/undo', { userId: s.ownerId, ...FIRST, eventId: events[0].id })).status).toBe(200);
    expect((await s.call('GET', '/v1/sync?cursor=0', undefined, s.second)).status).toBe(401);
    expect((await s.enter(FIRST, { pin: '2468' })).status).toBe(200);
    expect((await s.events(FIRST)).json.events).toEqual([]);
  });

  it('جهاز اعتُمد لا يُخرج بتنبيه انتهت مهلته', async () => {
    const s = await late();
    const { events } = (await s.events(FIRST)).json;
    await s.call('POST', '/v1/admin/approve-device', { eventId: events[0].id }, s.first);
    expect((await s.call('POST', '/v1/security/undo', { userId: s.ownerId, ...FIRST, eventId: events[0].id })).status).toBe(409);
  });
});

describe('ملكية الخادم لا تضيع', () => {
  it('حُذف حساب المالك نفسه: استرداد Cloudflare يعيد للخادم مالكًا، والأعضاء وبياناتهم كما هم', async () => {
    const s = await setup();
    const made = await s.call('POST', '/v1/accounts/create', { username: 'member_one', displayName: 'عضو' }, s.first);
    expect((await s.call('POST', '/v1/accounts/delete', {}, s.first)).status).toBe(200);
    s.db.prepare('UPDATE accounts SET purge_after = 1 WHERE user_id = ?').run(s.ownerId);
    expect((await s.call('POST', '/v1/accounts/delete/commit', {}, s.first)).json.state).toBe('DELETED');

    const back = await s.call('POST', '/v1/server/recover-owner', SECOND, { 'x-vantara-bootstrap-secret': SECRET });
    expect(back.status).toBe(200);
    const newOwner = back.json.user.userId as string;
    expect(newOwner).not.toBe(s.ownerId);
    const session = await s.call('POST', '/v1/session', { userId: newOwner, ...SECOND });
    expect(session.status).toBe(200);
    const accounts = (await s.call('GET', '/v1/admin/accounts', undefined, s.auth(session))).json.accounts as Array<{ userId: string; owner: boolean }>;
    expect(accounts.map((a) => [a.userId, a.owner]).sort()).toEqual([[made.json.account.userId, false], [newOwner, true]].sort());
    // مرة ثانية على جهاز آخر: الحساب نفسه، لا مالك جديد
    const again = await s.call('POST', '/v1/server/recover-owner', THIRD, { 'x-vantara-bootstrap-secret': SECRET });
    expect(again.json.user.userId).toBe(newOwner);
  });
});
