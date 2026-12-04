import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
vi.mock('../lib/silk.js', () => ({ cachedSilkPalette: () => null, createSilk: () => ({ setPalette() {}, destroy() {} }), followImage: () => () => {}, silkPaletteForSrc: async () => null }));
import { screenAccounts } from './accounts.js';

// «هل كنت في هذا السيرفر من قبل؟»: جهاز قُبل في الخادم ولم يختر حسابًا بعد.
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function memberGate(sync) {
  const { document, window } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 150 });
  const onSignedIn = vi.fn(async () => {});
  const base = { accountsLimit: 10, accounts: async () => [], signedIn: false, user: null, locked: false };
  await screenAccounts({ sync: { ...base, ...sync }, mount: (node) => document.body.append(node), onSignedIn });
  return { document, onSignedIn };
}
const titles = (document) => [...document.querySelectorAll('.vacct__choice strong')].map((n) => n.textContent);
const OLD = { userId: 'old-1', username: 'sara', displayName: 'سارة', avatarKey: null, archived: true, protection: null };

it('asks whether the member was here before, offering a new account only while the approval allows one', async () => {
  const { document } = await memberGate({ memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [OLD] }) });
  expect(document.querySelector('.vacct__title').textContent).toBe('هل كنت في هذا السيرفر من قبل؟');
  expect(titles(document)).toEqual(['نعم، كان عندي حساب', 'لا، أول مرة']);
  // The old accounts, archived ones included, are what the gate shows.
  expect(document.querySelector('.gate__status').textContent).toContain('مؤرشف');
});

it('a device that already has its account here skips the question', async () => {
  const { document } = await memberGate({
    accounts: async () => [{ userId: 'u1', displayName: 'Sara' }],
    memberAccounts: async () => ({ me: { userId: 'u1', allowance: 0 }, accounts: [] }),
  });
  expect(document.querySelector('.vacct__title')).toBeNull();
});

it('a protected account asks for its PIN; the owner is never asked', async () => {
  const claimAccount = vi.fn();
  const signIn = vi.fn(async () => { throw Object.assign(new Error('pin_required'), { code: 'pin_required', digits: 4 }); });
  const { document } = await memberGate({
    memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [{ ...OLD, archived: false, protection: 'pin' }] }),
    signIn,
    claimAccount,
  });
  document.querySelector('.vacct__choice').click();
  document.querySelector('.gate__enter').click();
  await vi.waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(document.body.textContent).toContain('اكتب رمز الحساب'));
  expect(claimAccount).not.toHaveBeenCalled();
});

it('an account without any secret sends a return request and enters once the owner confirms', async () => {
  vi.useFakeTimers();
  const signIn = vi.fn()
    .mockRejectedValueOnce(Object.assign(new Error('claim_required'), { code: 'claim_required', status: 409 }))
    .mockResolvedValueOnce({ userId: 'old-1' });
  const claimStatus = vi.fn().mockResolvedValueOnce({ status: 'PENDING' }).mockResolvedValueOnce({ status: 'APPROVED', userId: 'old-1' });
  const claimAccount = vi.fn(async () => ({ status: 'PENDING', claimId: 'c1' }));
  const { document, onSignedIn } = await memberGate({
    memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [OLD] }),
    signIn,
    claimAccount,
    claimStatus,
  });
  document.querySelector('.vacct__choice').click();
  document.querySelector('.gate__enter').click();
  await vi.waitFor(() => expect(claimAccount).toHaveBeenCalledWith('old-1'));
  await vi.waitFor(() => expect(document.querySelector('.gate__message').textContent).toContain('تأكيد المالك'));
  await vi.advanceTimersByTimeAsync(5000);
  expect(onSignedIn).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(5000);
  await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledWith({ userId: 'old-1' }));
  expect(signIn).toHaveBeenCalledTimes(2);
});
