/**
 * مصفوفة الصلاحيات: كل مسار `/v1/*` في كود الخادم يُستخرج من المصدر نفسه، فلا يفلت مسار جديد.
 *
 * - مسار محمي: بلا جلسة، وبجلسة جهاز أُلغي، وبجلسة حساب موقوف، لا يرد بنجاح (2xx) ولا بانهيار (5xx).
 * - مسار عام: مذكور هنا باسمه وسببه (له برهانه الخاص أو بياناته عامة)، ولا ينهار لطلب ناقص أو عابث.
 *
 * مسار جديد لا يصنّفه كاتبه يُختبر كمحمي تلقائيًا: إن كان يرد بلا جلسة يفشل هذا الاختبار حتى يُذكر هنا بسببه.
 * مستوى الصرامة (قرار المالك، 4 ديسمبر 2026): فوق المتوسط. الرفض المقبول أي 4xx بسبب واضح، لا رمز بعينه.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { createAccount } from './accounts.ts';
import { sqliteEnv } from './test-d1.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const BOOTSTRAP = 'bootstrap-secret-for-tests-only-32-chars';
const ctx = { waitUntil: () => {} };

/** عام بسبب: له برهانه الخاص (جهاز، سر طلب، سر تأسيس، رمز عضوية) أو بياناته عامة بطبيعتها. */
const PUBLIC: Record<string, string> = {
  '/health': 'فحص الحياة',
  '/v1/version': 'أقل نسخة مدعومة (عامة)',
  '/v1/session': 'إصدار الجلسة ببرهان الجهاز',
  '/v1/server/bootstrap': 'سر التأسيس',
  '/v1/server/prejoin': 'معاينة الخادم قبل الانضمام',
  '/v1/server/snapshot': 'لقطة الخادم لأعضائه ومعاينته (اسم وصورة)',
  '/v1/membership/request': 'طلب انضمام ببرهان الجهاز',
  '/v1/membership/cancel': 'سر الطلب',
  '/v1/membership/status': 'سر الطلب',
  '/v1/membership/accounts': 'رمز العضوية',
  '/v1/membership/account': 'رمز العضوية',
  '/v1/membership/claim': 'رمز العضوية',
  '/v1/trust/recover': 'رمز استعادة من الأمين',
  '/v1/device/pair': 'رمز اقتران',
  '/v1/device/rotate': 'الاعتماد القديم للجهاز',
  '/v1/security/events': 'برهان جهاز موثوق («لست أنا»)',
  '/v1/security/undo': 'برهان جهاز موثوق («لست أنا»)',
  '/v1/accounts': 'قائمة «من يتابع؟» (لأعضاء الخادم المؤسَّس فقط)',
  '/v1/media/': 'صورة بمعرّف محتواها (لا يُخمَّن)',
  '/v1/notify/pending': 'رمز إشعارات الجهاز',
  '/v1/notify/seen': 'رمز إشعارات الجهاز',
  '/v1/notify/device': 'رمز إشعارات الجهاز',
};

/** يقبل رمزًا ساريًا ولو أُلغي جهازه، لأنه يُنقص الصلاحية ولا يزيدها: الجهاز يخرج نفسه فقط. */
const SELF_REDUCING: Record<string, string> = {
  '/v1/device/logout': 'الجهاز يُلغي نفسه',
};

/** كل مسار وطريقته كما في الكود (مقارنة path === '…' وطريقة الطلب إن ذُكرت في السطر نفسه). */
function routesFromSource(): Array<{ path: string; method: string }> {
  const dir = import.meta.dirname;
  const out = new Map<string, { path: string; method: string }>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test.') && f !== 'test-d1.ts')) {
    for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
      for (const m of line.matchAll(/path(?: === |\.startsWith\()'(\/(?:v1\/[^']+|health))'(?:[^\n]*?request\.method === '([A-Z]+)')?/g)) {
        const methods = m[2] ? [m[2]] : ['GET', 'POST'];
        for (const method of methods) out.set(`${method} ${m[1]}`, { path: m[1]!, method });
      }
    }
  }
  return [...out.values()].sort((a, b) => `${a.path}${a.method}`.localeCompare(`${b.path}${b.method}`));
}

const isPublic = (path: string) => Object.keys(PUBLIC).some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p));

async function call(env: unknown, method: string, path: string, token?: string) {
  const res = await worker.fetch(new Request(`https://sync.test${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: method === 'GET' ? null : JSON.stringify({ userId: 'not-a-user', deviceId: 'not-a-device-0000', deviceCredential: 'x'.repeat(40) }),
  }), env as never, ctx);
  return res.status;
}

async function world() {
  const { env, db } = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: PEPPER,
    VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP,
  });
  const boot = await worker.fetch(new Request('https://sync.test/v1/server/bootstrap', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-vantara-bootstrap-secret': BOOTSTRAP },
    body: JSON.stringify({ serverId: 'srv-authz', serverName: 'خادم', username: 'owner_authz', displayName: 'المالك', deviceId: 'owner-device-000001', deviceCredential: 'owner-credential-at-least-32-chars-01' }),
  }), env, ctx);
  if (!boot.ok) throw new Error(`bootstrap failed ${boot.status}`);
  /** حساب عضو بجهاز موثوق وجلسة سارية، ثم يُفسد كما يُطلب (جهاز ملغى، حساب موقوف). */
  const member = async (name: string) => {
    const created = await createAccount(env, Date.now(), { username: name, displayName: name });
    if (!created.ok) throw new Error('account');
    const userId = created.account.userId;
    const deviceId = `${name}-device-0001`;
    const credential = `${name}-credential-at-least-32-chars-000`;
    db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
      .run(deviceId, userId, await hashDeviceSecret(credential, PEPPER), Date.now(), Date.now());
    const session = await worker.fetch(new Request('https://sync.test/v1/session', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, deviceId, deviceCredential: credential }),
    }), env, ctx);
    const token = (await session.json() as { token?: string }).token;
    if (!token) throw new Error(`session ${session.status}`);
    return { userId, deviceId, token };
  };
  const revoked = await member('revoked_member');
  db.prepare('UPDATE trusted_devices SET revoked_at = ? WHERE device_id = ?').run(Date.now(), revoked.deviceId);
  const suspended = await member('suspended_member');
  db.prepare('UPDATE accounts SET suspended_at = ? WHERE user_id = ?').run(Date.now(), suspended.userId);
  return { env, revokedToken: revoked.token, suspendedToken: suspended.token };
}

const ok = (status: number) => status >= 200 && status < 300;

describe('مصفوفة الصلاحيات: كل مسار في الخادم', () => {
  const routes = routesFromSource();

  it('يجد مسارات الخادم كلها من الكود (لا قائمة يدوية تنسى جديدًا)', () => {
    expect(routes.length).toBeGreaterThan(80);
  });

  it('كل مسار محمي يرفض بلا جلسة، وبجهاز ملغى، وبحساب موقوف، ولا ينهار', async () => {
    const { env, revokedToken, suspendedToken } = await world();
    const leaks: string[] = [];
    for (const { path, method } of routes.filter((r) => !isPublic(r.path))) {
      for (const [who, token] of [['بلا جلسة', undefined], ['جهاز ملغى', revokedToken], ['حساب موقوف', suspendedToken]] as const) {
        if (token && SELF_REDUCING[path]) continue;
        const status = await call(env, method, path, token);
        if (ok(status) || status >= 500) leaks.push(`${method} ${path} (${who}) → ${status}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('كل مسار عام لا ينهار لطلب ناقص أو عابث، ولا يُعلن عامًا ما ليس في الكود', async () => {
    const { env } = await world();
    const crashes: string[] = [];
    for (const { path, method } of routes.filter((r) => isPublic(r.path))) {
      const status = await call(env, method, path);
      if (status >= 500) crashes.push(`${method} ${path} → ${status}`);
    }
    expect(crashes).toEqual([]);
    const stale = Object.keys(PUBLIC).filter((p) => !routes.some((r) => (p.endsWith('/') ? r.path.startsWith(p) : r.path === p)));
    expect(stale).toEqual([]);
  });
});
