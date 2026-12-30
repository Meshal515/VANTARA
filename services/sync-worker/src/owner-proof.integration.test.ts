/**
 * ملكية الخادم بكلمة مرور المالك (قراره، 30 ديسمبر 2026): بلا كلمة مرور لا يُطلب شيء. وبها يثبتها كل جهاز جديد مرة
 * واحدة. الأجهزة الداخلة لا تُخرَج أبدًا بسببها. على Worker حقيقي فوق SQLite بكل الترحيلات.
 */
import { describe, expect, it } from 'vitest';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import { UNDO_WINDOW_MS, completeSecurityEvents } from './security-events.ts';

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
  const manage = async (auth: Record<string, string>) => { const out = await call('GET', '/v1/admin/accounts', undefined, auth); return out.json?.error ?? out.status; };
  const setPassword = (auth: Record<string, string>, password: string, extra = {}) => call('POST', '/v1/account/password', { action: 'set', password, ...extra }, auth);
  return { ...t, call, ownerId, first, admit, enter, auth, events, manage, setPassword };
}

/** ما يحتاج كلمة مرور المالك مرة على كل جهاز، إن وُضعت. */
const OWNER_ONLY: Array<[string, string, unknown?]> = [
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
  ['POST', '/v1/pin', { action: 'set', pin: '1357' }],
  ['POST', '/v1/accounts/delete', {}],
  ['POST', '/v1/device/logout-all'],
  ['POST', '/v1/devices/revoke', { ref: 'x' }],
  ['POST', '/v1/trust/add', { trustedUserId: 'x' }],
  ['POST', '/v1/trust/issue-code', { ownerUserId: 'x' }],
];

describe('ملكية الخادم وكلمة مرور المالك', () => {
  it('بلا كلمة مرور: كل جهاز دخل حساب المالك يدير الخادم، بلا أي سؤال', async () => {
    const s = await setup();
    await s.admit(SECOND);
    expect(await s.manage(s.auth(await s.enter(SECOND)))).toBe(200);
    expect(await s.manage(s.first)).toBe(200);
  });

  it('عليه كلمة مرور: الجهاز الجديد يكتبها مرة عند الدخول، ثم يدير دائمًا ولو تغيّرت بعده', async () => {
    const s = await setup();
    expect((await s.setPassword(s.first, 'owner-password-1')).status).toBe(200);
    expect(await s.manage(s.first)).toBe(200); // من وضعها أثبتها
    await s.admit(SECOND);
    expect((await s.enter(SECOND)).json.error).toBe('password_required');
    const second = s.auth(await s.enter(SECOND, { password: 'owner-password-1' }));
    expect(await s.manage(second)).toBe(200);
    expect(await s.manage(s.auth(await s.enter(SECOND)))).toBe(200); // فتح ثانٍ: لا سؤال
    expect((await s.setPassword(s.first, 'owner-password-2', { currentPassword: 'owner-password-1' })).status).toBe(200);
    expect(await s.manage(s.auth(await s.enter(SECOND)))).toBe(200);
  });

  it('جهاز كان داخلًا قبل وضعها: يبقى داخلًا ويستعمل الحساب، وكل ما يخص الإدارة يطلبها منه مرة واحدة', async () => {
    const s = await setup();
    await s.admit(SECOND);
    await s.enter(SECOND);
    expect((await s.setPassword(s.first, 'owner-password-1')).json).toMatchObject({ signedOutDevices: 0 });
    const session = await s.enter(SECOND);
    expect(session.status).toBe(200);
    const second = s.auth(session);
    expect((await s.call('GET', '/v1/sync?cursor=0', undefined, second)).status).toBe(200);
    const open: string[] = [];
    for (const [method, path, body] of OWNER_ONLY) {
      const out = await s.call(method, path, body, second);
      if (out.status !== 403 || out.json?.error !== 'owner_password_required') open.push(`${method} ${path} → ${out.status} ${out.json?.error ?? ''}`);
    }
    expect(open).toEqual([]);
    expect((await s.call('POST', '/v1/admin/prove-owner', { password: 'wrong-password' }, second)).json.error).toBe('password_wrong');
    expect((await s.call('POST', '/v1/admin/prove-owner', { password: 'owner-password-1' }, second)).status).toBe(200);
    expect(await s.manage(second)).toBe(200);
    expect(await s.manage(s.auth(await s.enter(SECOND)))).toBe(200);
  });

  it('محاولات إثباتها محدودة كأي محاولة', async () => {
    const s = await setup();
    await s.admit(SECOND);
    const second = s.auth(await s.enter(SECOND));
    await s.setPassword(s.first, 'owner-password-1');
    for (let i = 0; i < 5; i += 1) await s.call('POST', '/v1/admin/prove-owner', { password: `wrong-${i}` }, second);
    expect((await s.call('POST', '/v1/admin/prove-owner', { password: 'owner-password-1' }, second)).status).toBe(429);
  });

  it('إخراج بقية الأجهزة مع كلمة المرور بطلب صريح فقط، ومن جهاز جديد يتأجل حتى تنتهي مهلة «لست أنا»', async () => {
    const s = await setup();
    await s.admit(SECOND);
    await s.enter(SECOND);
    expect((await s.setPassword(s.first, 'owner-password-1', { signOutOthers: true })).json).toMatchObject({ signedOutDevices: 1 });
    expect((await s.enter(SECOND)).json.error).toBe('password_required');
    s.db.prepare('UPDATE trusted_devices SET created_at = created_at - 1000 WHERE device_id = ?').run(FIRST.deviceId);
    const second = s.auth(await s.enter(SECOND, { password: 'owner-password-1' }));
    await s.setPassword(second, 'owner-password-2', { currentPassword: 'owner-password-1', signOutOthers: true });
    expect((await s.enter(FIRST)).status).toBe(200);
    await completeSecurityEvents(s.env, Date.now() + UNDO_WINDOW_MS + 1);
    expect((await s.enter(FIRST)).json.error).toBe('password_required');
  });

  it('دخيل وضع كلمة مرور على حساب مالك بلا كلمة مرور: «لست أنا» من الجهاز الأقدم تزيلها وتُخرجه، واسترداد Cloudflare يكسرها', async () => {
    const s = await setup();
    s.db.prepare('UPDATE trusted_devices SET created_at = created_at - 1000').run();
    await s.admit(SECOND);
    const second = s.auth(await s.enter(SECOND));
    await s.setPassword(second, 'intruder-password');
    // في الملي ثانية نفسها: الأحدث كتابةً يبقى أول القائمة
    s.db.prepare('UPDATE security_events SET created_at = (SELECT MAX(created_at) FROM security_events)').run();
    expect(await s.manage(s.first)).toBe('owner_password_required');
    const event = (await s.events(FIRST)).json.events[0];
    expect(event.kind).toBe('password_set');
    expect((await s.call('POST', '/v1/security/undo', { userId: s.ownerId, ...FIRST, eventId: event.id })).status).toBe(200);
    expect(await s.manage(s.first)).toBe(200);
    expect((await s.call('GET', '/v1/sync?cursor=0', undefined, second)).status).toBe(401);

    await s.admit(THIRD);
    await s.setPassword(s.auth(await s.enter(THIRD)), 'intruder-password');
    await s.call('POST', '/v1/server/recover-owner', FIRST, { 'x-vantara-bootstrap-secret': SECRET });
    expect(await s.manage(s.auth(await s.enter(FIRST)))).toBe(200);
    expect((await s.setPassword(s.first, 'owner-password-9')).status).toBe(200);
  });

  it('إعادة التثبيت: بكلمة المرور تُكتب مرة ويعود الجهاز يدير', async () => {
    const s = await setup();
    await s.setPassword(s.first, 'owner-password-1');
    await s.admit(THIRD);
    expect(await s.manage(s.auth(await s.enter(THIRD, { password: 'owner-password-1' })))).toBe(200);
  });

  it('إدارة المجلس والأعمال من جهاز لم يكتبها: بلا أثر ويُقال ما ينتظرها، ورسائله هو يحذفها كما هي', async () => {
    const s = await setup();
    const made = await s.call('POST', '/v1/accounts/create', { username: 'member_one', displayName: 'عضو' }, s.first);
    const member = s.auth(await s.call('POST', '/v1/session', { userId: made.json.account.userId, ...FIRST }));
    const ops = (list: unknown[], auth: Record<string, string>) => s.call('POST', '/v1/ops', { ops: list }, auth);
    const send = (id: string) => ({ opId: id, kind: 'majlis.send', payload: { kind: 'text', body: 'مرحبا' } });
    const erase = (id: string, message: string) => ({ opId: id, kind: 'majlis.delete', payload: { target: `msg:${message}`, scope: 'everyone' } });
    await s.admit(SECOND);
    const second = s.auth(await s.enter(SECOND));
    await s.setPassword(s.first, 'owner-password-1');
    await ops([send('msg-member')], member);
    await ops([send('msg-owner')], second);
    const manage = (tag: string) => [
      { opId: `${tag}-1`, kind: 'majlis.meta', payload: { name: `اسم ${tag}` } },
      erase(`${tag}-2`, 'msg-member'),
      { opId: `${tag}-3`, kind: 'work.remove', payload: { key: 'k', kind: 'anime', title: 'ع', tokens: ['0123456789abcdef'] } },
    ];
    const state = () => ({
      name: (s.db.prepare("SELECT name FROM majlis_meta WHERE id = 'main'").get() as { name: string }).name,
      deleted: (s.db.prepare("SELECT deleted FROM majlis_messages WHERE id = 'msg-member'").get() as { deleted: number }).deleted,
      removed: (s.db.prepare('SELECT COUNT(*) AS n FROM removed_works').get() as { n: number }).n,
    });
    const before = state();
    expect((await ops([...manage('early'), erase('own-del', 'msg-owner')], second)).json.ownerPassword).toEqual(['early-1', 'early-2', 'early-3']);
    expect(state()).toEqual(before);
    expect((s.db.prepare("SELECT deleted FROM majlis_messages WHERE id = 'msg-owner'").get() as { deleted: number }).deleted).toBe(1);

    await s.call('POST', '/v1/admin/prove-owner', { password: 'owner-password-1' }, second);
    expect((await ops(manage('proven'), second)).json.ownerPassword).toBeUndefined();
    expect(state()).toEqual({ name: 'اسم proven', deleted: 2, removed: 1 });
  });

  it('الأعضاء لا يمسهم شيء من هذا', async () => {
    const s = await setup();
    const made = await s.call('POST', '/v1/accounts/create', { username: 'member_one', displayName: 'عضو' }, s.first);
    await s.admit(THIRD);
    const member = s.auth(await s.call('POST', '/v1/session', { userId: made.json.account.userId, ...THIRD }));
    expect((await s.setPassword(member, 'member-password')).status).toBe(200);
    expect((await s.call('POST', '/v1/pin', { action: 'set', pin: '1357' }, member)).status).toBe(200);
    expect(await s.manage(member)).toBe('owner_only');
    expect((await s.call('POST', '/v1/admin/prove-owner', { password: 'member-password' }, member)).json.error).toBe('owner_only');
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

  it('خادم غير مؤسَّس (كالأصلي): استرداد Cloudflare يعمل عليه أيضًا بشارة المالك', async () => {
    const s = await setup();
    s.db.prepare('DELETE FROM server_memberships').run();
    s.db.prepare('DELETE FROM server_bootstrap').run();
    const again = { deviceId: FIRST.deviceId, deviceCredential: 'owner-credential-after-reinstall-0001' };
    expect((await s.enter(again)).json.error).toBe('device_untrusted');
    expect((await s.call('POST', '/v1/server/recover-owner', again)).status).toBe(403);
    const back = await s.call('POST', '/v1/server/recover-owner', again, { 'x-vantara-bootstrap-secret': SECRET });
    expect(back.json.user.userId).toBe(s.ownerId);
    expect(await s.manage(s.auth(await s.enter(again)))).toBe(200);
  });
});
