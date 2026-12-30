/**
 * عطل القاعدة (حصة D1 اليومية انتهت، أو خطأ عابر في أي استعلام): الخادم يقول 503 برمز ثابت، ولا يقول لأحد «لست معتمدًا»
 * أو «غير موجود»، ولا يفتح ما كان سيرفضه. كل خطوة تُعاد مع تعطيل كل استعلام من استعلاماتها على حدة.
 */
import { describe, expect, it } from 'vitest';
import worker from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'bootstrap-secret-for-tests-only-32-chars';
const QUOTA = "D1_ERROR: Exceeded maximum daily read limit for the D1 free tier: SQLITE_ERROR";
const OWNER = { deviceId: 'owner-phone-0001', deviceCredential: 'owner-credential-at-least-32-chars-01' };
const MEMBER = { deviceId: 'member-phone-0001', deviceCredential: 'member-credential-at-least-32-chars-1' };
const NEW = { deviceId: 'new-phone-00000001', deviceCredential: 'new-credential-at-least-32-chars-00001' };

async function world() {
  const { env, db } = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters', VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x', VANTARA_BOOTSTRAP_SECRET: SECRET,
  });
  let failAt = 0; // 0 سليم، n: الاستعلام رقم n وحده، -1: كلها
  let seen = 0;
  const DB = env.DB;
  const gate = () => { seen += 1; if (failAt === -1 || seen === failAt) throw new Error(QUOTA); };
  const wrap = (statement: any): any => new Proxy(statement, {
    get(target, key) {
      if (key === 'raw') return target;
      if (key === 'bind') return (...values: unknown[]) => wrap(target.bind(...values));
      if (key === 'first' || key === 'all' || key === 'run') return async () => { gate(); return target[key](); };
      return target[key];
    },
  });
  const broken = { ...env, DB: { ...DB, prepare: (sql: string) => wrap(DB.prepare(sql)), batch: async (list: any[]) => { gate(); return DB.batch(list.map((s) => s.raw ?? s)); } } } as typeof env;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    seen = 0;
    const res = await worker.fetch(new Request(`https://sync.test${path}`, { method, body: body === undefined ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }), broken, { waitUntil: () => {} });
    return { status: res.status, json: JSON.parse((await res.text()) || 'null') as any };
  };
  const boot = await call('POST', '/v1/server/bootstrap', { serverId: 'srv-live', serverName: 'العيال', username: 'boss', displayName: 'المالك', ...OWNER }, { 'x-vantara-bootstrap-secret': SECRET });
  const owner = { authorization: `Bearer ${boot.json.token}` };
  const join = async (device: typeof MEMBER) => {
    const asked = await call('POST', '/v1/membership/request', { ...device, displayName: 'عضو' });
    await call('POST', '/v1/membership/decide', { requestId: asked.json.requestId, decision: 'approve' }, owner);
    return { ...asked.json, ...(await call('POST', '/v1/membership/request', { ...device, displayName: 'عضو' })).json } as { memberToken: string; requestId: string; requestSecret: string };
  };
  const member = await join(MEMBER);
  const memberId = (await call('POST', '/v1/membership/account', { displayName: 'دحمي', username: 'dahmi_x', deviceCredential: MEMBER.deviceCredential }, { 'x-vantara-server-member': `${MEMBER.deviceId}:${member.memberToken}` })).json.userId as string;
  const session = (await call('POST', '/v1/session', { userId: memberId, ...MEMBER })).json.token as string;
  await join(NEW);
  await call('POST', '/v1/account/password', { action: 'set', password: 'owner-password-1' }, owner);
  return { db, call, owner, ownerId: boot.json.user.userId as string, member, memberId, auth: { authorization: `Bearer ${session}` }, memberHeader: { 'x-vantara-server-member': `${MEMBER.deviceId}:${member.memberToken}` }, fail: (n: number) => { failAt = n; }, queries: () => seen };
}
type World = Awaited<ReturnType<typeof world>>;

const STEPS: Record<string, (w: World) => ReturnType<World['call']>> = {
  'تجديد الجلسة': (w) => w.call('POST', '/v1/session', { userId: w.memberId, ...MEMBER }),
  'جهاز جديد يفتح حسابًا بلا رمز': (w) => w.call('POST', '/v1/session', { userId: w.memberId, ...NEW }),
  'جهاز جديد بلا كلمة المرور المطلوبة': (w) => w.call('POST', '/v1/session', { userId: w.ownerId, ...NEW }),
  'جهاز جديد بكلمة المرور': (w) => w.call('POST', '/v1/session', { userId: w.ownerId, ...NEW, password: 'owner-password-1' }),
  'قائمة الحسابات بالجلسة': (w) => w.call('GET', '/v1/accounts', undefined, w.auth),
  'قائمة الحسابات برمز العضوية': (w) => w.call('GET', '/v1/accounts', undefined, w.memberHeader),
  'حسابات ما بعد القبول': (w) => w.call('GET', '/v1/membership/accounts', undefined, w.memberHeader),
  'حال طلب الانضمام': (w) => w.call('GET', `/v1/membership/status?requestId=${w.member.requestId}`, undefined, { 'x-vantara-request-secret': w.member.requestSecret }),
  'استعادة رمز العضوية': (w) => w.call('POST', '/v1/membership/request', { ...MEMBER, displayName: 'عضو' }),
  'معاينة الخادم': (w) => w.call('GET', '/v1/server/prejoin'),
  'لقطة الخادم': (w) => w.call('GET', '/v1/server/snapshot', undefined, w.memberHeader),
  'المزامنة': (w) => w.call('GET', '/v1/sync?cursor=0', undefined, w.auth),
  'النبضة': (w) => w.call('GET', '/v1/pulse', undefined, w.auth),
  'أعضاء الخادم للمالك': (w) => w.call('GET', '/v1/admin/accounts', undefined, w.owner),
  'تنبيهات الأمان': (w) => w.call('POST', '/v1/security/events', { userId: w.memberId, ...MEMBER }),
};
const shape = (json: any) => (json && typeof json === 'object' ? JSON.stringify([json.error ?? null, json.serverId ?? null, json.status ?? null, json.membershipStatus ?? null, json.content?.length ?? null, json.accounts?.length ?? null, Boolean(json.token)]) : String(json));

describe('عطل القاعدة لا يصير قرارًا', () => {
  for (const [name, step] of Object.entries(STEPS)) {
    it(`${name}: 503 صريح أو الجواب السليم نفسه، مهما كان الاستعلام الذي تعطّل`, async () => {
      const healthy = await world();
      const right = await step(healthy);
      const count = healthy.queries();
      expect(count).toBeGreaterThan(0);
      const wrong: string[] = [];
      for (let n = -1; n <= count; n += 1) {
        if (n === 0) continue;
        const w = await world();
        w.fail(n);
        const out = await step(w);
        if (out.status === 503 && out.json.error === 'server_unavailable' && out.json.retryAt > Date.now()) continue;
        if (out.status !== right.status || shape(out.json) !== shape(right.json)) wrong.push(`استعلام ${n}: ${out.status} ${shape(out.json)} بدل ${right.status} ${shape(right.json)}`);
      }
      expect(wrong).toEqual([]);
    });
  }
});

describe('طلبات الانضمام المعلّقة', () => {
  const ask = (w: World, n: number, ip: string) => w.call('POST', '/v1/membership/request', { deviceId: `visitor-phone-${n}`, deviceCredential: `visitor-credential-at-least-32-chars-${n}`, displayName: 'زائر' }, { 'cf-connecting-ip': ip });
  it('شبكة واحدة لا تملأ القائمة على غيرها: لها خمسة معلّقة، وغيرها يطلب كالمعتاد', async () => {
    const w = await world();
    const same: number[] = [];
    for (let n = 0; n < 12; n += 1) same.push((await ask(w, n, `2001:db8:1:2:${n}::1`)).status);
    expect(same).toEqual([...Array(5).fill(200), ...Array(7).fill(429)]);
    expect((await ask(w, 0, '2001:db8:1:2:9::9')).status).toBe(200); // الجهاز نفسه يعيد طلبه المعلّق
    expect((await ask(w, 100, '198.51.100.7')).json.status).toBe('PENDING');
    expect(w.db.prepare("SELECT COUNT(*) AS n FROM membership_requests WHERE source_hash LIKE '%198.51%'").get()).toEqual({ n: 0 });
  });

  it('عنوان مشوّه في الإحصاءات ليس عطل خادم', async () => {
    const w = await world();
    for (const path of ['/v1/stats/%', '/v1/insights/%E0%A4']) expect((await w.call('GET', path, undefined, w.auth)).status, path).toBeLessThan(500);
  });
});
