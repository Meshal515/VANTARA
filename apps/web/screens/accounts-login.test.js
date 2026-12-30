import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
vi.mock('../lib/silk.js', () => ({ cachedSilkPalette: () => null, createSilk: () => ({ setPalette() {}, destroy() {} }), followImage: () => () => {}, silkPaletteForSrc: async () => null }));
import { screenAccounts } from './accounts.js';

afterEach(() => vi.unstubAllGlobals());
async function gate({ signIn = async () => ({ userId: 'fixture' }), onSignedIn = async () => {}, returnState = false } = {}) {
  const { document, window } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 150 });
  const sync = { accountsLimit: 1, accounts: async () => [{ userId: 'fixture', displayName: 'Test account' }], signIn, signedIn: true, user: { userId: 'fixture' }, locked: false };
  await screenAccounts({ sync, mount: node => document.body.replaceChildren(node), onSignedIn });
  document.querySelector('.gate__enter').click();
  await vi.waitFor(() => expect(document.querySelector('.gate__message').textContent).not.toBe(''));
  return returnState ? { document, sync } : document.querySelector('.gate__message').textContent;
}

it('distinguishes a home startup failure from a failed login or transport', async () => {
  const message = await gate({ onSignedIn: async () => { throw new TypeError('Home view failed'); } });
  expect(message).toContain('تم تسجيل الدخول');
  expect(message).not.toContain('ما فيه اتصال');
});

it('identifies local storage errors without blaming the network', async () => {
  const message = await gate({ signIn: async () => { throw new DOMException('full', 'QuotaExceededError'); } });
  expect(message).toContain('التخزين');
  expect(message).not.toContain('ما فيه اتصال');
});

it('still identifies a failed session transport as a network failure', async () => {
  const message = await gate({ signIn: async () => { throw Object.assign(new TypeError('Failed to fetch'), { stage: 'session_transport' }); } });
  expect(message).toContain('ما فيه اتصال');
});

it('retries home without submitting another login while the same session remains valid', async () => {
  const signIn = vi.fn(async () => ({ userId: 'fixture' }));
  const onSignedIn = vi.fn().mockRejectedValueOnce(new TypeError('Home failed')).mockResolvedValueOnce();
  const { document } = await gate({ signIn, onSignedIn, returnState: true });
  document.querySelector('.gate__enter').click();
  await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(2));
  expect(signIn).toHaveBeenCalledTimes(1);
});

it('requires authentication again if the cached home retry session was signed out or locked', async () => {
  const signIn = vi.fn().mockResolvedValueOnce({ userId: 'fixture' }).mockRejectedValueOnce(Object.assign(new Error('denied'), { status: 401 }));
  const onSignedIn = vi.fn().mockRejectedValue(new TypeError('Home failed'));
  const { document, sync } = await gate({ signIn, onSignedIn, returnState: true });
  sync.signedIn = false;
  sync.locked = true;
  document.querySelector('.gate__enter').click();
  await vi.waitFor(() => expect(signIn).toHaveBeenCalledTimes(2));
  expect(onSignedIn).toHaveBeenCalledTimes(1);
});

async function offlineGate(error, { onLocal = vi.fn(), server = null } = {}) {
  const { document } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: (key) => (server && key === 'vantara.servers.v1' ? JSON.stringify([server]) : null), setItem() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  const sync = { accountsLimit: 10, serverId: server?.id ?? null, accounts: async () => { throw error; } };
  await screenAccounts({ sync, mount: node => document.body.replaceChildren(node), onSignedIn: async () => {}, onLocal });
  return { document, onLocal };
}

it('opens what is on the device straight away when the accounts cannot be reached', async () => {
  const { onLocal } = await offlineGate(new TypeError('Failed to fetch'));
  expect(onLocal).toHaveBeenCalledTimes(1);
});

it('a server refusal is not offline: the gate explains and offers the device', async () => {
  const { document, onLocal } = await offlineGate(new Error('http_503'));
  expect(onLocal).not.toHaveBeenCalled();
  expect(document.querySelector('.gate__message').textContent).toContain('تعذّر الوصول');
  document.querySelector('.gate__enter').click();
  expect(onLocal).toHaveBeenCalledTimes(1);
});

it('reachability: no network or a transport error is unreachable; an HTTP reply is not', async () => {
  const { unreachable } = await import('./accounts.js');
  expect(unreachable(new Error('http_500'), false)).toBe(true);
  expect(unreachable(new TypeError('Failed to fetch'), true)).toBe(true);
  expect(unreachable(new Error('http_500'), true)).toBe(false);
});

it('a device that is no longer in the server is told so, with both ways back: ask to join, or the owner recovers it', async () => {
  const { document, onLocal } = await offlineGate(new Error('http_401'), { server: { id: 'srv-1', url: 'https://srv.example', name: 'العيال' } });
  expect(onLocal).not.toHaveBeenCalled();
  expect(document.querySelector('.gate').textContent).toContain('هذا الجهاز ليس داخل هذا الخادم');
  const labels = [...document.querySelectorAll('.gate__choices button')].map((b) => b.textContent);
  expect(labels).toEqual(['اطلب الانضمام', 'أنا مالك الخادم']);
  [...document.querySelectorAll('.gate__choices button')][0].click();
  await vi.waitFor(() => expect(document.querySelector('[aria-label="الانضمام إلى خادم"] input[dir="ltr"], [aria-label="الانضمام إلى خادم"] .vacct__input')?.value).toBe('https://srv.example'));
});

it('a membership that ended can be asked for again from the servers list, by the address already saved', async () => {
  const { document } = parseHTML('<html><body></body></html>');
  const store = new Map();
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const { saveServer } = await import('../lib/residency.js');
  const { screenServersGate } = await import('./accounts.js');
  saveServer({ id: 'srv-1', url: 'https://srv.example', name: 'العيال', membershipStatus: 'ENDED' });
  const onJoinServer = vi.fn();
  screenServersGate({ mount: (node) => document.body.replaceChildren(node), onEnterServer() {}, onCreateServer() {}, onJoinServer });
  const again = [...document.querySelectorAll('button')].find((b) => b.textContent === 'أرسل طلبًا جديدًا');
  again.click();
  expect(onJoinServer).toHaveBeenCalledWith('https://srv.example');
});
