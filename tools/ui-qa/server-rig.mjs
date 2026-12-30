// التطبيق الكامل (app-rig.mjs) على خادم VANTARA حقيقي: secure-index.ts فوق SQLite بكل الترحيلات، في هذه العملية بلا شبكة.
// جهازان للمالك: «الأول» (نداءات مباشرة) أنشأ الخادم، والتطبيق جهاز ثانٍ قُبل. يحتاج node --experimental-transform-types.
import { launchApp, sleep } from './app-rig.mjs';

const { default: worker } = await import('../../services/sync-worker/src/secure-index.ts');
const { sqliteEnv } = await import('../../services/sync-worker/src/test-d1.ts');
const BOOT = 'bootstrap-secret-for-tests-only-32-chars';
export const SERVER_URL = 'https://vantara-sync-abc123.fixture.workers.dev';
const FIRST = { deviceId: 'owner-phone-0001', deviceCredential: 'owner-credential-at-least-32-chars-01' };
const APP = { deviceId: 'fixture-app-device-01', deviceCredential: 'fixture-credential-at-least-32-chars-1' };

/** @param {{ as?: 'owner'|'member', password?: string|null }} o `password`: يضعها المالك من جهازه الأول بعد أن دخل التطبيق. */
export async function launchOnServer({ as = 'owner', password = null, ...options } = {}) {
  const t = sqliteEnv({ VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters', VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars', VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x', VANTARA_BOOTSTRAP_SECRET: BOOT });
  const ctx = { waitUntil: () => {} };
  const call = async (method, path, body, headers = {}) => {
    const res = await worker.fetch(new Request(`${SERVER_URL}${path}`, { method, body: body === undefined ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', ...headers } }), t.env, ctx);
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const need = (out, what) => { if (out.status !== 200 && out.status !== 201) throw new Error(`${what}: ${out.status} ${JSON.stringify(out.json)}`); return out.json; };
  const boot = need(await call('POST', '/v1/server/bootstrap', { serverId: 'srv-rig', serverName: 'ديوانية', username: 'boss', displayName: 'المالك', ...FIRST }, { 'x-vantara-bootstrap-secret': BOOT }), 'bootstrap');
  const first = { authorization: `Bearer ${boot.token}` };
  const member = need(await call('POST', '/v1/accounts/create', { username: 'sara', displayName: 'سارة' }, first), 'member');
  const memberId = member.account?.userId ?? member.userId ?? member.user?.userId;
  const asked = need(await call('POST', '/v1/membership/request', { ...APP, displayName: 'جهاز' }), 'request');
  need(await call('POST', '/v1/membership/decide', { requestId: asked.requestId, decision: 'approve' }, first), 'approve');
  if (as === 'member') {
    const { hashDeviceSecret } = await import('../../services/sync-worker/src/secure-index.ts');
    t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, 1, 1, NULL)').run(APP.deviceId, memberId, await hashDeviceSecret(APP.deviceCredential, t.env.VANTARA_DEVICE_PEPPER));
  }
  const h = await launchApp(options);
  const { page } = h;
  h.serverCalls = [];
  h.fault = null;
  await page.route(`${SERVER_URL}/**`, async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (h.net.offline) return route.abort('internetdisconnected');
    const { pathname } = new URL(req.url());
    const res = await worker.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders().then((all) => Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith(':')))), body: ['GET', 'HEAD'].includes(req.method()) ? null : req.postDataBuffer() }), t.env, ctx);
    h.serverCalls.push(`${req.method()} ${pathname} ${res.status}`);
    return route.fulfill({ status: res.status, headers: { ...Object.fromEntries(res.headers), ...cors }, body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.goto(h.origin);
  await page.waitForSelector('.vwel__card--secondary');
  await page.evaluate(async ({ url, app }) => {
    const { saveServer } = await import('/lib/residency.js');
    const out = saveServer({ id: 'srv-rig', url, name: 'ديوانية', membershipStatus: 'ACTIVE' });
    if (!out.ok) throw new Error(out.error);
    localStorage.setItem('vantara.choose.v1', 'done'); // هذه الرحلات لمن استعمل التطبيق من قبل
    localStorage.setItem('vantara.device.id:srv-rig', app.deviceId);
    localStorage.setItem('vantara.device.credential:srv-rig', app.deviceCredential);
  }, { url: SERVER_URL, app: APP });
  await page.reload();
  await page.waitForSelector('.vwel__card');
  await sleep(1500);
  const visible = (label) => page.evaluate((label) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(label) && x.getBoundingClientRect().width); b?.click(); return Boolean(b); }, label);
  /** من الترحيب إلى رئيسية الحساب، كما يفعل المستخدم. */
  h.enter = async () => {
    await page.click('.vwel__card >> nth=0');
    await page.waitForFunction(() => /دخول الخادم/.test(document.body.innerText), null, { timeout: 10_000 });
    await sleep(500); await visible('دخول الخادم');
    await page.waitForFunction(() => /ادخل حسابك/.test(document.body.innerText), null, { timeout: 10_000 });
    await sleep(1000);
    // قرص الحسابات: المفتاح نفسه الذي يقلبه، حتى يظهر الاسم المطلوب
    const name = as === 'member' ? 'سارة' : 'المالك';
    for (let i = 0; i < 6 && !(await page.evaluate((name) => [...document.querySelectorAll('.gate *')].some((n) => !n.children.length && n.textContent.trim() === name && n.getBoundingClientRect().width), name)); i += 1) {
      await page.evaluate(() => { const flow = document.querySelector('[role="listbox"], .gate__flow'); flow.focus(); flow.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
      await sleep(600);
    }
    await sleep(500); await visible('متابعة');
    await page.waitForFunction(() => Boolean(document.querySelector('#home.active')), null, { timeout: 15_000 });
    await sleep(2500);
  };
  h.press = visible;
  return Object.assign(h, { db: t.db, env: t.env, call, first, ownerId: boot.user.userId, memberId, setOwnerPassword: async () => need(await call('POST', '/v1/account/password', { action: 'set', password }, first), 'password') });
}
