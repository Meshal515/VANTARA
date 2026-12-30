import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { openOwnerRecovery } from './cloudflare-wizard.js';
import { listSavedServers } from '../lib/residency.js';

const SERVER = { id: 'srv-hat', url: 'https://x.workers.dev', name: 'العيال' };
const open = vi.fn();
let document;
beforeEach(() => {
  ({ document } = parseHTML('<html><body></body></html>'));
  const map = new Map();
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', { open });
  vi.stubGlobal('localStorage', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const shown = () => [...document.querySelector('.vacct__panel').children].filter((n) => !n.hidden).map((n) => n.textContent).join(' | ');
const show = (answer, onRecovered = vi.fn()) => {
  const fetchImpl = vi.fn(async () => Response.json(answer.body, { status: answer.status }));
  openOwnerRecovery({ mount: document.body, server: SERVER, cfClient: {}, fetchImpl, onRecovered, deviceProof: async () => ({ deviceId: 'device-0001', deviceCredential: 'c'.repeat(32) }) });
  const input = document.querySelector('.vacct__input');
  const enter = [...document.querySelectorAll('button')].find((b) => b.textContent === 'ارجع لخادمي');
  return { fetchImpl, onRecovered, enter, async type(secret) { input.value = secret; input.oninput(); await enter.onclick(); } };
};

it('المالك يكتب PIN فيرجع لخادمه، بلا أي ذكر لـCloudflare', async () => {
  const w = show({ status: 200, body: { recovered: true, memberToken: 'm'.repeat(48), user: { userId: 'u1' } } });
  expect(shown()).not.toMatch(/Cloudflare/);
  expect(w.enter.disabled).toBe(true);
  await w.type('4821');
  expect(w.fetchImpl.mock.calls[0][0]).toBe('https://x.workers.dev/v1/server/owner-return');
  expect(JSON.parse(w.fetchImpl.mock.calls[0][1].body)).toMatchObject({ deviceId: 'device-0001', secret: '4821' });
  expect(w.onRecovered).toHaveBeenCalledWith({ userId: 'u1' });
  expect(listSavedServers().find((s) => s.id === 'srv-hat')).toMatchObject({ membershipStatus: 'ACTIVE' });
  expect(document.querySelector('.vacct')).toBeNull();
});

it('رمز خطأ: يعرف كم بقي ويبقى في مكانه', async () => {
  const w = show({ status: 401, body: { error: 'secret_wrong', left: 7 } });
  await w.type('0000');
  expect(shown()).toMatch(/الرمز غير صحيح. بقي 7/);
  expect(shown()).not.toMatch(/Cloudflare/);
  expect(w.enter.disabled).toBe(false);
});

it.each([
  ['بلا رمز على الحساب', { status: 409, body: { error: 'no_owner_secret' } }, /بلا كلمة مرور ولا PIN/],
  ['نفدت المحاولات', { status: 429, body: { error: 'return_closed' } }, /انتهت المحاولات/],
  ['خادم أقدم', { status: 404, body: { error: 'not_found' } }, /بنسخة أقدم/],
])('%s: السبب يُقال ويُفتح الطريق الآخر', async (_name, answer, why) => {
  const w = show(answer);
  await w.type('4821');
  expect(shown()).toMatch(why);
  expect(shown()).toMatch(/أثبت ملكيتك من Cloudflare/);
});

it('من نسيهما يعرف مخرجيه: جهاز آخر داخل الخادم، أو رمز Cloudflare جديد، ويعرف ما يُمسح قبل أن يضغط', () => {
  show({ status: 500, body: null });
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'نسيتهما').onclick();
  expect(shown()).toMatch(/جهاز آخر داخل الخادم.*اطلب الانضمام/);
  expect(shown()).toMatch(/أنشئ رمزًا جديدًا/);
  expect(shown()).toMatch(/Account Settings → Read.*Workers Scripts → Edit/);
  expect(shown()).toMatch(/تُمسح كلمة مرور حسابك ورمز PIN/);
  document.querySelector('.vacct__upload-pill').onclick();
  expect(open.mock.calls[0][0]).toBe('https://dash.cloudflare.com/profile/api-tokens');
});
