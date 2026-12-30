import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

const { createTranslationKey } = await import('./translation-key.js');
const KEY = ['sk', 'proj', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let document;
let body;
let toasts;
let close;
let plugin;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const buttons = () => [...body.querySelectorAll('button')];
const press = async (label) => { const b = buttons().find((x) => x.textContent.includes(label)); if (!b) throw new Error(`لا زر «${label}» في: ${buttons().map((x) => x.textContent).join(' | ')}`); await b.onclick({}); await tick(); };
const field = () => body.querySelector('input[type="password"]');
const paste = (value) => { field().value = value; };
/** كل ما في الصفحة من نص وسمات وقيم خانات: المفتاح لا يظهر في شيء منها. */
const everywhere = () => document.documentElement.outerHTML + [...document.querySelectorAll('input')].map((i) => i.value).join() + toasts.join();

const open = async ({ owner = true, adminCall = async () => ({ ok: true, status: 200, data: { set: false } }), device = false } = {}) => {
  if (device) globalThis.Capacitor = { Plugins: { Translation: plugin } };
  const calls = [];
  const sync = { user: { userId: 'me' }, rows: () => (owner ? [{ user_id: 'me', badge: 'owner', lifecycle: 'ACTIVE' }] : []), adminCall: async (path, data, method) => { calls.push({ path, data, method: method ?? 'GET', page: everywhere() }); return adminCall(path, data, method ?? 'GET'); } };
  const sheet = createTranslationKey({ el, sync, toast: (t) => toasts.push(t), openSheet: (build) => { close = build(body); } });
  if (sheet.available()) { sheet.open(); await tick(5); }
  return { sheet, calls };
};

beforeEach(() => {
  ({ document } = parseHTML('<html><body><div id="s"></div></body></html>'));
  vi.stubGlobal('document', document);
  body = document.querySelector('#s');
  toasts = [];
  plugin = { translationKey: vi.fn(async () => ({ set: false })), saveTranslationKey: vi.fn(async () => ({ set: true, last4: '6789', savedAt: 1_798_000_000_000 })), removeTranslationKey: vi.fn(async () => ({ set: false })) };
});
afterEach(() => { close?.(); vi.unstubAllGlobals(); delete globalThis.Capacitor; });

describe('the key lives only in its field', () => {
  it('it is gone from the page before the request leaves, and never comes back', async () => {
    const { calls } = await open({ adminCall: async (_p, _d, method) => ({ ok: true, status: 200, data: method === 'POST' ? { set: true, last4: '6789', who: 'me', members: [], monthlyUsd: 10, spentUsd: 0, spend: [] } : { set: false } }) });
    paste(KEY);
    await press('احفظ المفتاح');
    const sent = calls.find((c) => c.method === 'POST');
    expect(sent.data).toEqual({ key: KEY });
    expect(sent.page).not.toContain(KEY);
    expect(everywhere()).not.toContain(KEY);
    expect(body.textContent).toContain('6789');
    expect(field()).toBe(null);
  });

  it('a refused key opens an empty field with the reason, not the key', async () => {
    await open({ adminCall: async (_p, _d, method) => (method === 'POST' ? { ok: false, status: 400, data: { error: 'key_rejected' } } : { ok: true, status: 200, data: { set: false } }) });
    paste(KEY);
    await press('احفظ المفتاح');
    expect(body.querySelector('[role="alert"]').textContent).toContain('OpenAI رفض');
    expect(field().value).toBe('');
    expect(everywhere()).not.toContain(KEY);
  });

  it('something that is not a key never leaves the phone', async () => {
    const { calls } = await open();
    for (const text of ['', 'my password', 'https://platform.openai.com/api-keys', 'sk-short']) { paste(text); await press('احفظ المفتاح'); }
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('closing the sheet or leaving the app empties the field', async () => {
    await open();
    paste(KEY);
    const input = field();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new document.defaultView.Event('visibilitychange'));
    expect(input.value).toBe('');
    input.value = KEY;
    close();
    close = null;
    expect(input.value).toBe('');
    expect(everywhere()).not.toContain(KEY);
  });

  it('«this device only» goes to the phone and to no server', async () => {
    const { calls } = await open({ device: true });
    await press('هذا الجهاز فقط');
    paste(KEY);
    await press('احفظ المفتاح');
    expect(plugin.saveTranslationKey).toHaveBeenCalledWith({ key: KEY });
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(JSON.stringify(calls)).not.toContain(KEY);
  });
});

describe('who sees what', () => {
  it('a member of someone else’s server is not offered that server, and without secure storage gets no screen', async () => {
    expect((await open({ owner: false })).sheet.available()).toBe(false);
    const { calls } = await open({ owner: false, device: true });
    expect(body.textContent).not.toContain('خادمي');
    expect(calls).toHaveLength(0);
  });

  const saved = { set: true, last4: '6789', savedAt: 1_798_000_000_000, rejected: null, who: 'members', members: ['a'], monthlyUsd: 10, memberUsd: null, spentUsd: 1.5, spend: [{ userId: 'a', name: 'علي', usd: 0.5, pages: 40 }] };
  const server = (over = {}) => async (path, change, method) => (path === 'accounts'
    ? { ok: true, status: 200, data: { accounts: [{ userId: 'me', owner: true, displayName: 'أنا' }, { userId: 'a', displayName: 'علي', lifecycle: 'ACTIVE' }, { userId: 'b', displayName: 'سارة', lifecycle: 'ACTIVE' }, { userId: 'c', displayName: 'قديم', lifecycle: 'PENDING_DELETE' }] } }
    : { ok: true, status: 200, data: method === 'PATCH' ? { ...saved, ...change } : { ...saved, ...over } });

  it('the owner chooses members by name, and each change is sent alone', async () => {
    const { calls } = await open({ adminCall: server() });
    await tick(5);
    const switches = [...body.querySelectorAll('input[type="checkbox"]')];
    expect(switches).toHaveLength(2); // بلا المالك ولا من خرج
    expect(switches.map((s) => Boolean(s.checked))).toEqual([true, false]);
    switches[1].checked = true;
    switches[1].onchange();
    await tick(5);
    expect(calls.find((c) => c.method === 'PATCH').data).toEqual({ members: ['a', 'b'] });
  });

  it('limits are numbers in dollars, and spending is shown per member', async () => {
    const { calls } = await open({ adminCall: server() });
    expect(body.textContent).toContain('علي: 0.50$');
    const month = () => body.querySelectorAll('.tl-ahead__range input')[0];
    month().value = 'كثير';
    await press('احفظ السقف');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    month().value = '4,5';
    await press('احفظ السقف');
    expect(calls.find((c) => c.method === 'PATCH').data).toEqual({ monthlyUsd: 4.5, memberUsd: null });
  });

  it('one tap does not delete the key; the second does', async () => {
    const { calls } = await open({ adminCall: async (path, change, method) => (method === 'DELETE' ? { ok: true, status: 200, data: { set: false } } : server()(path, change, method)) });
    await press('احذفه');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await press('اضغط مرة ثانية');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
    expect(field()).not.toBe(null);
  });

  it('a key OpenAI refused after it was saved says so', async () => {
    await open({ adminCall: server({ rejected: 'key_no_credit' }) });
    expect(body.querySelector('[role="alert"]').textContent).toContain('رصيد');
  });
});
