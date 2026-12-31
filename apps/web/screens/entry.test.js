/** ما يراه الشخص في الدخول، خطوة بخطوة: زر أبيض واحد هو الخطوة الممكنة، ولا طريق مسدود بلا مخرج. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createLocalAccount, saveServer, updateServerSnapshot } from '../lib/residency.js';
import { requestNumber } from '../lib/request-number.js';
import { screenAccounts, screenLocalAccountsGate, screenSavedAccountsGate, screenServersGate } from './accounts.js';
import { openJoinServer } from './join-server.js';
import { openOwnerRecovery } from './cloudflare-wizard.js';
import { pinPad } from './pin-pad.js';
import { suggestUsername } from './add-account.js';
import { screenWelcome } from './welcome.js';

let document;
beforeEach(() => {
  ({ document } = parseHTML('<html><body></body></html>'));
  const map = new Map();
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());
const mount = (node) => document.body.replaceChildren(node);
const text = (sel) => document.querySelector(sel)?.textContent ?? '';
const by = (label, root = document) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const SERVER = { id: 'srv-1', url: 'https://srv.example', name: 'العيال' };

describe('الخوادم', () => {
  const gate = (over = {}) => screenServersGate({ mount, onEnterServer: vi.fn(), onJoinServer: vi.fn(), onCreateServer() {}, onCancelPending() {}, onCheckPending: vi.fn(), ...over });

  it('طلب معلّق: الزر الأبيض يفحص الموافقة، والرقم هو ما يراه المالك، والشاشة تقول أين يقبله', () => {
    saveServer({ ...SERVER, membershipStatus: 'PENDING', requestId: 'req-77', requestSecret: 's' });
    const onCheckPending = vi.fn();
    gate({ onCheckPending });
    const enter = document.querySelector('.gate__enter');
    expect(enter.textContent).toBe('تحقق من الموافقة');
    expect(enter.disabled).toBeFalsy();
    enter.click();
    expect(onCheckPending).toHaveBeenCalledTimes(1);
    expect(text('.gate__wait-number b')).toBe(requestNumber('req-77'));
    expect(text('.gate__wait')).toMatch(/جهازك الداخل.*الإعدادات.*إدارة الخادم.*طلبات الانضمام/);
  });

  it('طلب رُفض: يُقال ما حدث، والزر الأبيض يرسل طلبًا جديدًا بالعنوان نفسه', () => {
    saveServer({ ...SERVER, membershipStatus: 'PENDING', requestId: 'r', requestSecret: 's' });
    updateServerSnapshot('srv-1', { membershipStatus: 'ENDED', requestOutcome: 'REJECTED' });
    const onJoinServer = vi.fn();
    gate({ onJoinServer });
    expect(text('.gate__status')).toBe('لم يقبل مالك الخادم طلبك');
    document.querySelector('.gate__enter').click();
    expect(onJoinServer).toHaveBeenCalledWith('https://srv.example');
  });

  it('«+» وجه في الصف: بخادم واحد يبقى الخادم هو المختار، والسهم يصل إلى الإضافة', () => {
    saveServer({ ...SERVER, membershipStatus: 'ACTIVE' });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    document.documentElement.dataset.motion = 'off';
    gate();
    expect(text('.gate__name')).toBe('العيال');
    const event = new document.defaultView.Event('keydown', { bubbles: true, cancelable: true });
    Object.assign(event, { key: 'ArrowLeft' });
    document.querySelector('[role="listbox"]').dispatchEvent(event);
    expect(text('.gate__name')).toBe('خادم آخر');
    document.querySelector('.gate__enter').click();
    expect(document.querySelector('.vacct')?.textContent).toMatch(/ادخل خادمًا موجودًا.*أنشئ خادمًا جديدًا/);
  });

  // «لا تخلي ما له زر… كبّر حجم الزر وخل الانتقال سلس بدل فراغ» (المالك، 31 ديسمبر 2026)
  it('وجه بلا فعل ثانٍ تحته: زره يكبر فيأخذ مكانه والفعل يغيب معه، ويرجعان حين يعود إلى خادمه', () => {
    saveServer({ ...SERVER, membershipStatus: 'ACTIVE' });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    document.documentElement.dataset.motion = 'off';
    gate();
    const more = document.querySelector('.gate__subactions'), state = () => [Number(document.querySelector('.gate__enter').style.getPropertyValue('--grow')), Number(more.style.opacity), Boolean(more.inert)];
    const go = (key) => { const e = new document.defaultView.Event('keydown', { bubbles: true, cancelable: true }); Object.assign(e, { key }); document.querySelector('[role="listbox"]').dispatchEvent(e); };
    expect(state()).toEqual([0, 1, false]);
    go('ArrowLeft');
    expect([text('.gate__name'), ...state()]).toEqual(['خادم آخر', 1, 0, true]);
    go('ArrowRight');
    expect([text('.gate__name'), ...state()]).toEqual(['العيال', 0, 1, false]);
  });
});

describe('من قُبل للتو', () => {
  const OLD = { userId: 'old-1', username: 'sara', displayName: 'سارة', archived: false, protection: 'password' };
  const open = (joinIntent) => {
    saveServer({ ...SERVER, membershipStatus: 'ACTIVE' });
    updateServerSnapshot('srv-1', { joinIntent });
    return screenAccounts({ sync: { serverId: 'srv-1', accountsLimit: 10, accounts: async () => [], memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts: [OLD] }) }, mount, onSignedIn: async () => {} });
  };

  it('قال «لي حساب هنا»: وجهه أمامه وما يطلبه حسابه مكتوب قبل الضغط، ولا صفحة إنشاء فوقه', async () => {
    await open('returning');
    expect(text('.gate__name')).toBe('سارة');
    expect(text('.gate__status')).toBe('يطلب كلمة مروره');
    expect(document.querySelector('.vacct')).toBeNull();
  });

  it('قال «أنا جديد»: تُفتح صفحة حسابه مباشرة، ولا يُسأل مرتين', async () => {
    await open('new');
    expect(text('.vacct__title')).toBe('حساب جديد');
  });
});

describe('الانضمام', () => {
  const show = async (url, prejoin) => {
    openJoinServer({ mount: document.body, initialUrl: url, fetchImpl: async () => Response.json({ serverId: 'x', name: 'العيال', spotsLeft: 3, accountsCount: 4, ...prejoin }) });
    await document.querySelector('.vacct__create').onclick();
  };

  it('رابط الخادم وحده: السؤال «لك حساب هنا؟»، والجواب يغيّر ما سيحدث، ومن يملك الخادم يعرف أنه يقبل من جهازه الداخل', async () => {
    await show('https://a.example', { joinPolicy: 'owner_only', inviteValid: false });
    expect(text('.vacct__title')).toBe('لك حساب هنا؟');
    const checked = () => document.querySelector('.vacct__intent[aria-checked="true"]').dataset.intent;
    expect(checked()).toBe('returning');
    expect(text('.vacct__next')).toMatch(/الخادم لك؟ اقبل الطلب من جهازك الداخل/);
    document.querySelector('[data-intent="new"]').click();
    expect(checked()).toBe('new');
    expect(text('.vacct__next')).toMatch(/بعد قبوله تنشئ حسابك/);
    expect(document.querySelector('.vacct__input').value).toBe('https://a.example');
    // الطريق الأخير نص صغير بعد الزر الأساسي لا فوقه، ويقول لمن هو
    const foot = [...document.querySelectorAll('.vacct__foot button')].map((b) => b.textContent);
    expect(foot).toEqual(['أرسل الطلب', 'هذا خادمي، ولا جهاز لي داخله']);
  });

  it('الدعوة تُرسل لمن هو جديد: يبدأ بها، والفورية تُدخل مباشرة', async () => {
    await show(`https://a.example/?invite=${'t'.repeat(24)}`, { joinPolicy: 'invite_auto', inviteValid: true });
    expect(document.querySelector('.vacct__intent[aria-checked="true"]').dataset.intent).toBe('new');
    expect(text('.vacct__create')).toBe('ادخل الخادم');
  });
});

it('خادم بلا مالك مسجّل: ليس طريقًا مسدودًا. الرسالة تقول ما العمل، والزر نفسه يصير «اطلب الانضمام»', async () => {
  const onAskInstead = vi.fn();
  openOwnerRecovery({ mount: document.body, server: SERVER, cfClient: {}, onAskInstead, deviceProof: async () => ({ deviceId: 'd', deviceCredential: 'c' }), fetchImpl: async () => Response.json({ error: 'not_bootstrapped' }, { status: 404 }) });
  const input = document.querySelector('.vacct__input');
  input.value = '4821';
  input.oninput();
  await by('ارجع لخادمي').onclick();
  expect(document.querySelector('.vacct__error').textContent).toMatch(/اطلب الانضمام، واقبله من جهازك الداخل/);
  by('اطلب الانضمام').onclick();
  expect(onAskInstead).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.vacct')).toBeNull();
});

it('حساب على الجهاز وحده نُسي رقمه: لا يُطلب مفتاح من مالك لا يوجد، ويُقال ما يمكن فعله', () => {
  pinPad({ mode: 'enter', title: 'فهد', submit: vi.fn(), forgotNote: 'لا طريق لاستعادته. استعد نسختك.' });
  document.querySelector('.vpin__forgot').click();
  expect(document.querySelector('.vpin__keyinput')).toBeNull();
  expect(text('.vpin__keyhelp')).toContain('استعد نسختك');
  expect(document.querySelector('.vpin__pad').hidden).toBe(true);
  by('رجوع للرقم').click();
  expect(document.querySelector('.vpin__pad').hidden).toBe(false);
});

it('حساب الجهاز المفتوح الآن: زر واحد يرجع إليه، لا زران للفعل نفسه', () => {
  localStorage.setItem('vantara.localAccounts.v1', JSON.stringify([{ userId: 'l1', displayName: 'نورة' }]));
  screenLocalAccountsGate({ mount, activeLocalUserId: 'l1', activeSession: { userId: 'l1', displayName: 'نورة', serverId: null }, onResumeActive() {}, onSelectLocalAccount() {} });
  expect(text('.gate__enter')).toBe('ارجع إلى حسابك');
  expect(document.querySelector('.gate__resume').hidden).toBe(true);
});

it('الترحيب: من له حساب على الجهاز يرى وجهه أولًا، ومن ليس له فلا', () => {
  mount(screenWelcome({ faces: [{ displayName: 'سارة' }], onFaces: vi.fn(), onServer() {}, onLocal() {} }));
  expect(text('.vwel__faces')).toContain('ادخل بحساب سارة');
  expect(document.querySelectorAll('.vwel__card--primary').length).toBe(0);
  mount(screenWelcome({ faces: [], onFaces: vi.fn(), onServer() {}, onLocal() {} }));
  expect(document.querySelector('.vwel__faces')).toBeNull();
  expect(document.querySelectorAll('.vwel__card--primary').length).toBe(1);
});

it('اسم المستخدم يُقترح من الاسم، صالحًا وغير مأخوذ', () => {
  expect(suggestUsername('سارة')).toBe('sara');
  expect(suggestUsername('سارة', new Set(['sara']))).toBe('sara2');
  expect(suggestUsername('Abdul Aziz')).toBe('abdul_aziz');
  for (const name of ['نورة', 'خالد', 'عبدالرحمن', 'Yuki', 'مي', 'أحمد علي']) expect(suggestUsername(name)).toMatch(/^[a-z0-9_.]{3,20}$/);
  expect(suggestUsername('😀')).toBe('');
});

describe('من رجع بعد خروج', () => {
  it('يرى وجهه و«ادخل»، لا «بدّل إليه»: لا حساب مفتوح يبدّل منه', () => {
    const local = createLocalAccount({ displayName: 'سارة' }).account;
    const open = (over) => screenSavedAccountsGate({ mount, onSelectAccount() {}, onAddAccountToQuickSwitch() {}, onBack() {}, ...over });
    open();
    expect(text('.gate__question')).toBe('من يتابع؟');
    expect(text('.gate__enter')).toBe('ادخل');
    open({ activeUserId: local.userId });
    expect(text('.gate__question')).toBe('حساباتي');
  });
});

it('لوحة الأرقام: الحذف يسار الصفر تحت الـ7، ويبهت في مكانه حين لا يوجد ما يُحذف ولا يختفي', () => {
  pinPad({ mode: 'enter', title: 'فهد', submit: vi.fn() });
  const pad = document.querySelector('.vpin__pad'), cells = [...pad.children].map((b) => b.getAttribute('aria-label') ?? b.textContent);
  expect(cells).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'احذف رقمًا', '0', '']);
  const erase = pad.children[9], filled = () => document.querySelectorAll('.vpin__dot--on').length;
  expect(pad.classList.contains('vpin__pad--empty')).toBe(true);
  pad.children[4].click();
  expect([filled(), pad.classList.contains('vpin__pad--empty')]).toEqual([1, false]);
  erase.click();
  expect([filled(), pad.classList.contains('vpin__pad--empty')]).toEqual([0, true]);
});
