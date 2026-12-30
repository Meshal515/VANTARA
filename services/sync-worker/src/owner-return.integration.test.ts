/** المالك يرجع لخادمه من جهاز جديد برمزه، والغريب الذي يعرف الرابط لا يدخل ولا يقفل شيئًا على المالك. */
import { describe, expect, it } from 'vitest';
import worker from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'bootstrap-secret-for-tests-only-32-chars';
const PHONE = { deviceId: 'owner-phone-0001', deviceCredential: 'owner-credential-at-least-32-chars-01' };
const LAPTOP = { deviceId: 'owner-laptop-0002', deviceCredential: 'laptop-credential-at-least-32-chars-2' };
const STRANGER = { deviceId: 'stranger-0000003', deviceCredential: 'stranger-credential-at-least-32-ch-3' };
const PATH = '/v1/server/owner-return';

async function server({ pin = '4821', password }: { pin?: string | null; password?: string } = {}) {
  const t = sqliteEnv({ VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters', VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars', VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x', VANTARA_BOOTSTRAP_SECRET: SECRET });
  const call = async (path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST') => {
    const res = await worker.fetch(new Request(`https://sync.test${path}`, { method, body: method === 'GET' ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }), t.env as never, { waitUntil: () => {} } as never);
    return { status: res.status, json: JSON.parse((await res.text()) || 'null') };
  };
  const boot = await call('/v1/server/bootstrap', { serverId: 'srv-hat', serverName: 'العيال', username: 'hat', displayName: 'H', ...PHONE }, { 'x-vantara-bootstrap-secret': SECRET });
  const auth = { authorization: `Bearer ${boot.json.token}` };
  if (pin) expect((await call('/v1/pin', { action: 'set', pin }, auth)).status).toBe(200);
  if (password) expect((await call('/v1/account/password', { action: 'set', password, pin }, auth)).json.ok).toBe(true);
  return { ...t, call, auth, ownerId: boot.json.user.userId as string };
}
const count = (s: { db: any }, sql: string) => (s.db.prepare(sql).get() as { n: number }).n;

describe('the owner comes back from a new device with the PIN, without Cloudflare', () => {
  it('opens the same owner account, manages the server, keeps the PIN, and the first phone is told', async () => {
    const s = await server();
    const back = await s.call(PATH, { ...LAPTOP, secret: '4821' });
    expect(back.status).toBe(200);
    expect(back.json.user.userId).toBe(s.ownerId);
    const session = await s.call('/v1/session', { userId: s.ownerId, pin: '4821', ...LAPTOP });
    expect(session.status).toBe(200);
    expect((await s.call('/v1/membership/pending', null, { authorization: `Bearer ${session.json.token}` }, 'GET')).status).toBe(200);
    expect(count(s, "SELECT COUNT(*) AS n FROM accounts WHERE badge = 'owner'")).toBe(1);
    expect(count(s, 'SELECT COUNT(*) AS n FROM account_pins')).toBe(1);
    const seen = await s.call('/v1/security/events', { userId: s.ownerId, ...PHONE });
    expect(seen.json.events.map((e: { kind: string }) => e.kind)).toEqual(['owner_recovered']);
  });

  it('a stranger with the link gets ten guesses for good, even in parallel, and never locks the owner PIN on the owner phone', async () => {
    const s = await server();
    const tries = await Promise.all(Array.from({ length: 30 }, (_, i) => s.call(PATH, { ...STRANGER, secret: String(1000 + i) })));
    expect(tries.filter((r) => r.json.error === 'secret_wrong')).toHaveLength(10);
    expect(tries.filter((r) => r.json.error === 'return_closed')).toHaveLength(20);
    // الصحيح بعد الإغلاق لا يمر، ولو بعد سنة
    expect((await s.call(PATH, { ...STRANGER, secret: '4821' })).json.error).toBe('return_closed');
    expect((s.db.prepare('SELECT failed, locked_until FROM account_pins').get() as object)).toEqual({ failed: 0, locked_until: 0 });
    expect((await s.call('/v1/session', { userId: s.ownerId, pin: '4821', ...PHONE })).status).toBe(200);
    expect((await s.call('/v1/session', { userId: s.ownerId, pin: '4821', ...STRANGER })).status).not.toBe(200);
    expect(count(s, `SELECT COUNT(*) AS n FROM server_memberships WHERE device_id = '${STRANGER.deviceId}'`)).toBe(0);
    // المالك يغيّر رمزه من جواله: الباب يُفتح له من جديد
    expect((await s.call('/v1/pin', { action: 'set', currentPin: '4821', pin: '7730' }, s.auth)).status).toBe(200);
    expect((await s.call(PATH, { ...LAPTOP, secret: '7730' })).status).toBe(200);
  });

  it('with a password too: the PIN opens the account, managing still asks for the password; the password does both', async () => {
    const s = await server({ password: 'a long password 1' });
    expect((await s.call(PATH, { ...LAPTOP, secret: '4821' })).status).toBe(200);
    expect((s.db.prepare('SELECT owner_proof_due AS due FROM trusted_devices WHERE device_id = ?').get(LAPTOP.deviceId) as { due: number }).due).toBe(1);
    // ولا يلتفّ على كلمة المرور بتبديلها من هذا الجهاز بالـPIN نفسه
    const session = await s.call('/v1/session', { userId: s.ownerId, pin: '4821', password: 'a long password 1', ...LAPTOP });
    const laptop = { authorization: `Bearer ${session.json.token}` };
    s.db.prepare('UPDATE trusted_devices SET owner_proof_due = 1 WHERE device_id = ?').run(LAPTOP.deviceId);
    expect((await s.call('/v1/account/password', { action: 'set', password: 'another password', pin: '4821' }, laptop)).status).not.toBe(200);
    expect((await s.call('/v1/membership/pending', null, laptop, 'GET')).json.error).toBe('owner_password_required');
    expect((await s.call(PATH, { ...LAPTOP, secret: 'a long password 1' })).status).toBe(200);
    expect((s.db.prepare('SELECT owner_proof_due AS due FROM trusted_devices WHERE device_id = ?').get(LAPTOP.deviceId) as { due: number | null }).due).toBeNull();
  });

  it('an owner without PIN or password is told so, and nothing opens', async () => {
    const s = await server({ pin: null });
    expect(await s.call(PATH, { ...LAPTOP, secret: '0000' })).toMatchObject({ status: 409, json: { error: 'no_owner_secret' } });
  });
});
