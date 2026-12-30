import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
vi.mock('../lib/silk.js', () => ({ cachedSilkPalette: () => null, createSilk: () => ({ setPalette() {}, destroy() {} }), followImage: () => () => {}, silkPaletteForSrc: async () => null }));
import { screenAccounts } from './accounts.js';

// بعد قبول الجهاز في الخادم (قرار المالك، 5 ديسمبر 2026): حسابات الخادم و«أنشئ حسابك» في شاشة واحدة. لا سؤال «كنت هنا».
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
const OLD = { userId: 'old-1', username: 'sara', displayName: 'سارة', avatarKey: null, archived: true, protection: null };

// تغيّر عن قصد (30 ديسمبر 2026): كان «أنشئ حسابك» أبيض فوق الوجوه، فظنه المالك طريق حسابه القائم وهو يدخل من جهاز
// ثانٍ. الآن الوجوه أولًا وزرها هو الأبيض، والإنشاء تحته ظاهر وأهدأ. ما يضمنه الاختبار باقٍ: يظهر ما دام القبول يسمح.
it('an admitted device sees the server faces first, and «create your account» right below them while its approval allows one', async () => {
  const { document } = await memberGate({ memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [OLD] }) });
  const create = document.querySelector('.gate__create');
  expect(create?.textContent).toBe('أنشئ حسابك');
  // It comes after the faces and their button, and no «were you here before» question is asked.
  const order = [...document.querySelectorAll('.gate-flow, .gate__enter, .gate__create')].map((n) => n.className.split(' ')[0]);
  expect(order).toEqual(['gate-flow', 'gate__enter', 'gate__create']);
  expect(document.querySelector('.vacct__title')).toBeNull();
  // The server accounts, archived ones included, are what the gate shows.
  expect(document.querySelector('.gate__status').textContent).toContain('مؤرشف');
  const spent = await memberGate({ memberAccounts: async () => ({ me: { userId: null, allowance: 0 }, accounts: [OLD] }) });
  expect(spent.document.querySelector('.gate__create')).toBeNull();
});

it('a device that already has its account here gets the usual gate', async () => {
  const { document } = await memberGate({
    accounts: async () => [{ userId: 'u1', displayName: 'Sara' }],
    memberAccounts: async () => ({ me: { userId: 'u1', allowance: 0 }, accounts: [] }),
  });
  expect(document.querySelector('.gate__create')).toBeNull();
  expect(document.querySelector('.vacct__title')).toBeNull();
});

it('a protected account asks for its PIN; the owner is never asked', async () => {
  const signIn = vi.fn(async () => { throw Object.assign(new Error('pin_required'), { code: 'pin_required', digits: 4 }); });
  const { document } = await memberGate({
    memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [{ ...OLD, archived: false, protection: 'pin' }] }),
    signIn,
  });
  document.querySelector('.gate__enter:not(.gate__create)').click();
  await vi.waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(document.body.textContent).toContain('اكتب رمز الحساب'));
});

it('an account without any secret opens directly: no request, no waiting for the owner', async () => {
  const signIn = vi.fn(async () => ({ userId: 'old-1' }));
  const { document, onSignedIn } = await memberGate({
    memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [OLD] }),
    signIn,
  });
  document.querySelector('.gate__enter:not(.gate__create)').click();
  await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledWith({ userId: 'old-1' }));
  expect(signIn).toHaveBeenCalledTimes(1);
});

it('a device put out of an account is told so, not sent to «join the server» again', async () => {
  const signIn = vi.fn(async () => { throw Object.assign(new Error('device_revoked'), { code: 'device_revoked', status: 403 }); });
  const { document } = await memberGate({ memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [OLD] }), signIn });
  document.querySelector('.gate__enter:not(.gate__create)').click();
  await vi.waitFor(() => expect(document.querySelector('.gate__message').textContent).toBe('صاحب هذا الحساب أخرج هذا الجهاز منه.'));
});

it('the owner key already used by a dropped connection: the PIN is gone, so the person gets in instead of «wrong key»', async () => {
  vi.useFakeTimers();
  let pinGone = false;
  const signIn = vi.fn(async (_id, { resetKey } = {}) => {
    if (resetKey !== undefined) throw Object.assign(new Error('reset_key_wrong'), { code: 'reset_key_wrong', status: 401 });
    if (!pinGone) throw Object.assign(new Error('pin_required'), { code: 'pin_required', digits: 4 });
    return { userId: 'old-1' };
  });
  const { document, onSignedIn } = await memberGate({ accounts: async () => [{ userId: 'old-1', displayName: 'سارة', pinDigits: 4 }], signIn });
  document.querySelector('.gate__enter').click();
  await vi.runAllTimersAsync();
  document.querySelector('.vpin__forgot').click();
  document.querySelector('.vpin__keyinput').value = 'VNTR-ABCD-EFGH-2345-6789';
  const send = () => document.querySelector('.vpin__keybtn:not(.vpin__keybtn--ghost)').click();
  send();
  await vi.runAllTimersAsync();
  expect(document.querySelector('.vpin__note').textContent).toContain('غير صحيح'); // مفتاح خاطئ والرمز باقٍ
  pinGone = true;
  send();
  await vi.runAllTimersAsync();
  expect(onSignedIn).toHaveBeenCalledWith({ userId: 'old-1' });
});

it('forgot the PIN of an account that has a password: the password gets its owner in, right where the PIN is asked', async () => {
  vi.useFakeTimers();
  const signIn = vi.fn(async (_id, creds = {}) => {
    if (creds.forgotPin && creds.password === 'my-own-password') return { userId: 'old-1' };
    if (creds.forgotPin) throw Object.assign(new Error('password_wrong'), { code: 'password_wrong', status: 401 });
    throw Object.assign(new Error('pin_required'), { code: 'pin_required', digits: 4 });
  });
  const { document, onSignedIn } = await memberGate({ accounts: async () => [{ userId: 'old-1', displayName: 'سارة', pinDigits: 4, hasPassword: true }], signIn });
  document.querySelector('.gate__enter').click();
  await vi.runAllTimersAsync();
  document.querySelector('.vpin__forgot').click();
  expect(document.querySelector('.vpin__keyhelp').textContent).toContain('كلمة مرورك');
  const typed = document.querySelector('.vpin__keyinput');
  const send = async (value) => { typed.value = value; document.querySelector('.vpin__keybtn:not(.vpin__keybtn--ghost)').click(); await vi.runAllTimersAsync(); };
  await send('not-my-password');
  expect(document.querySelector('.vpin__note').textContent).toContain('كلمة المرور');
  await send('my-own-password');
  expect(onSignedIn).toHaveBeenCalledWith({ userId: 'old-1' });
});

it('an account open on another device right now says so and still opens (two devices at once is normal)', async () => {
  const signIn = vi.fn(async () => ({ userId: 'old-1' }));
  const { document, onSignedIn } = await memberGate({ accounts: async () => [{ userId: 'old-1', displayName: 'سارة', active: true, status: 'ONLINE' }], signIn });
  expect(document.querySelector('.gate__message').textContent).toContain('مستخدم الآن على جهاز آخر');
  const enter = document.querySelector('.gate__enter');
  expect(enter.disabled).toBeFalsy();
  enter.click();
  await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledWith({ userId: 'old-1' }));
});
