import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createSecurityNotice } from './security-notice.js';

afterEach(() => vi.unstubAllGlobals());

/** مخزن الجهاز كما يبقى بين تشغيلين. */
const disk = () => { const m = new Map(); return { get: async (ns, k) => (m.has(k) ? { value: m.get(k) } : null), set: async (ns, k, v) => { m.set(k, v); return true; } }; };

function world(events, { seenStore = disk(), full = false } = {}) {
  const { document } = parseHTML('<html><body></body></html>');
  const store = new Map();
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); store.set(k, String(v)); } });
  const sync = {
    signedIn: true,
    serverId: 'srv-1',
    user: { userId: 'u1' },
    securityEvents: vi.fn(async () => events),
    undoSecurityEvent: vi.fn(async () => ({ ok: true })),
    confirmSecurityEvent: vi.fn(async () => ({ ok: true })),
  };
  const notify = vi.fn();
  const notice = createSecurityNotice({ getSync: () => sync, notify, seenStore });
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

// بلاغ المالك (30 ديسمبر 2026): أكّد ثلاث مرات والسؤال يرجع كل دخول. جهاز امتلأت مساحة localStorage فيه يرفض الكتابة بصمت
it('«هذا أنا» يبقى بعد إعادة فتح التطبيق ولو رفض الجهاز الكتابة، ويصل الخادم فلا تُسأل بقية الأجهزة', async () => {
  const seenStore = disk();
  const first = world([ADDED], { seenStore, full: true });
  await first.notice.check();
  first.button('هذا أنا').click();
  await vi.waitFor(() => expect(first.sync.confirmSecurityEvent).toHaveBeenCalledWith('e1'));
  await new Promise((r) => setTimeout(r, 5));
  const again = world([ADDED], { seenStore, full: true });
  await again.notice.check();
  expect(again.document.querySelector('.security-notice')).toBeNull();
});
