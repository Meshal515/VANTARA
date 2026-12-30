import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createSecurityNotice } from './security-notice.js';

afterEach(() => vi.unstubAllGlobals());

function world(events) {
  const { document } = parseHTML('<html><body></body></html>');
  const store = new Map();
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) });
  const sync = {
    signedIn: true,
    serverId: 'srv-1',
    user: { userId: 'u1' },
    securityEvents: vi.fn(async () => events),
    undoSecurityEvent: vi.fn(async () => ({ ok: true })),
  };
  const notify = vi.fn();
  const notice = createSecurityNotice({ getSync: () => sync, notify });
  const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent === text);
  return { document, sync, notify, notice, button };
}

const ADDED = { id: 'e1', kind: 'device_added', at: Date.now(), undoUntil: Date.now() + 1000 };

it('the account owner sees that their account opened on a new device, and «not me» puts that device out', async () => {
  const w = world([ADDED]);
  await w.notice.check();
  expect(w.document.querySelector('.vacct__title').textContent).toBe('انفتح حسابك من جهاز جديد');
  w.button('لست أنا').click();
  await vi.waitFor(() => expect(w.sync.undoSecurityEvent).toHaveBeenCalledWith('e1'));
  await vi.waitFor(() => expect(w.notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'أُخرج الجهاز من حسابك ✓' })));
  expect(w.document.querySelector('.security-notice')).toBeNull();
});

it('«it was me» is remembered on this device: the same event is not shown again', async () => {
  const w = world([ADDED]);
  await w.notice.check();
  w.button('هذا أنا').click();
  expect(w.document.querySelector('.security-notice')).toBeNull();
  await w.notice.check();
  expect(w.document.querySelector('.security-notice')).toBeNull();
  expect(w.sync.undoSecurityEvent).not.toHaveBeenCalled();
});

it('nothing is shown, and one call is made, when nothing happened or nobody is signed in', async () => {
  const w = world([]);
  await w.notice.check();
  expect(w.document.querySelector('.security-notice')).toBeNull();
  expect(w.sync.securityEvents).toHaveBeenCalledTimes(1);
  w.sync.signedIn = false;
  await w.notice.check();
  expect(w.sync.securityEvents).toHaveBeenCalledTimes(1);
});

it('on the owner account, «it was me» lets the new device manage the server; if that fails it is asked again', async () => {
  const w = world([{ ...ADDED, needsAdmin: true }]);
  w.sync.adminCall = vi.fn(async () => ({ ok: false, status: 0 }));
  await w.notice.check();
  expect(w.document.querySelector('.security-notice').textContent).toContain('إدارة الخادم');
  w.button('هذا أنا').click();
  await vi.waitFor(() => expect(w.notify).toHaveBeenCalled());
  w.sync.adminCall = vi.fn(async () => { w.sync.securityEvents = vi.fn(async () => [ADDED]); return { ok: true }; });
  await w.notice.check();
  w.button('هذا أنا').click();
  await vi.waitFor(() => expect(w.document.querySelector('.security-notice')).toBeNull());
  expect(w.sync.adminCall).toHaveBeenCalledWith('approve-device', { eventId: 'e1' });
  await w.notice.check();
  expect(w.document.querySelector('.security-notice')).toBeNull();
});

it('a device waiting to manage the server is asked about until decided, even if an older build marked it as seen', async () => {
  const w = world([{ ...ADDED, needsAdmin: true }]);
  localStorage.setItem('vantara.security.seen.v1:srv-1:u1', JSON.stringify(['e1']));
  w.sync.adminCall = vi.fn(async () => ({ ok: true }));
  await w.notice.check();
  w.button('هذا أنا').click();
  await vi.waitFor(() => expect(w.sync.adminCall).toHaveBeenCalledWith('approve-device', { eventId: 'e1' }));
});
