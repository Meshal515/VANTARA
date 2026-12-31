/** شاشات الخوادم والوجوه: لا تنتظر الخادم، ولا يُعاد بناؤها حين يرد، والشكل الثاني للخوادم في Debug وحدها. */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { listSavedServers, saveServer, updateServerSnapshot } from '../lib/residency.js';
import { requestNumber } from '../lib/request-number.js';
import { SERVERS_LOOK_KEY, serverCards } from '../lib/servers-look.js';
import { screenAccounts, screenServersGate } from './accounts.js';
import { openJoinServer } from './join-server.js';
import { rememberServerOwner, serverCard, serverState } from './server-card.js';

let document;
beforeEach(() => {
  ({ document } = parseHTML('<html><body></body></html>'));
  const map = new Map();
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  document.documentElement.dataset.motion = 'off';
});
afterEach(() => vi.unstubAllGlobals());
const mount = (node) => document.body.replaceChildren(node);
const text = (sel) => document.querySelector(sel)?.textContent ?? '';
const fire = (node, type, extra = {}) => { const e = new document.defaultView.Event(type, { bubbles: true, cancelable: true }); Object.assign(e, extra); node.dispatchEvent(e); };
const PEOPLE = [{ userId: 'u1', displayName: 'سارة', avatarKey: 'https://a.example/1.webp' }, { userId: 'u2', displayName: 'فهد', avatarKey: null }];
const SERVER = { id: 'srv-1', url: 'https://srv.example', name: 'العيال', avatarKey: 'https://a.example/s.webp', membershipStatus: 'ACTIVE', membersPreview: PEOPLE, memberCount: 2 };
const servers = (over = {}) => screenServersGate({ mount, onEnterServer() {}, onJoinServer() {}, onCreateServer() {}, onCancelPending() {}, ...over });

describe('السرعة بلا وميض', () => {
  it('من في الخادم يظهرون قبل أن يرد، ومن ضغط وجهه يدخل حين يرد، والشاشة نفسها لا تُبنى ثانية', async () => {
    saveServer(SERVER);
    let answer;
    const calls = [];
    const sync = { serverId: 'srv-1', accountsLimit: 10, accounts: () => { calls.push('accounts'); return new Promise((r) => { answer = r; }); }, signIn: async (id) => { calls.push(`signIn ${id}`); return { userId: id }; } };
    const mounts = [];
    const done = screenAccounts({ sync, mount: (node) => { mounts.push(node); mount(node); }, onSignedIn: async () => {} });
    const shown = document.querySelector('.gate');
    const face = document.querySelector('.gate-card img');
    expect([...document.querySelectorAll('.gate-card')].map((n) => n.getAttribute('aria-label'))).toEqual(['سارة', 'فهد', 'أضف حسابًا']);
    document.querySelector('.gate__enter').click();
    expect(calls).toEqual(['accounts']); // لا دخول قبل أن يقول الخادم حاله
    expect(shown.classList.contains('gate--busy')).toBe(true);
    answer([{ ...PEOPLE[0], status: 'READING', active: true }, { ...PEOPLE[1], pinDigits: 4 }]);
    await done;
    await vi.waitFor(() => expect(calls).toEqual(['accounts', 'signIn u1']));
    expect(mounts).toHaveLength(1);
    expect(document.querySelector('.gate')).toBe(shown);
    expect(document.querySelector('.gate-card img')).toBe(face);
    expect(document.querySelectorAll('.gate-card__pin')).toHaveLength(1);
  });

  it('تحديث الخوادم في الخلفية يبدّل الكلمة في مكانها: الشاشة والصورة والمختار كما هي', () => {
    saveServer(SERVER);
    saveServer({ ...SERVER, id: 'srv-2', url: 'https://two.example', name: 'مجلس' });
    servers();
    const node = document.querySelector('.gate');
    const img = document.querySelector('.gate-card img');
    fire(document.querySelector('[role="listbox"]'), 'keydown', { key: 'ArrowLeft' });
    expect(text('.gate__name')).toBe('مجلس');
    updateServerSnapshot('srv-2', { online: false, stale: true });
    servers();
    expect(document.querySelector('.gate')).toBe(node);
    expect(document.querySelector('.gate-card img')).toBe(img);
    expect(text('.gate__name')).toBe('مجلس');
    expect(text('.gate__status')).toBe('لا يرد الآن · ما على جهازك يفتح');
    expect(document.querySelectorAll('.gate-card')[1].querySelector('.gate-card__live')).toBeNull();
  });
});

describe('الحال بأيقونته', () => {
  it('كتاب لمن يقرأ، وتشغيل لمن يشاهد، وقفل للمقفول ولما يطلب سرًا', async () => {
    const see = async (account, member = null) => {
      const accounts = [{ userId: 'x', displayName: 'سارة', ...account }];
      await screenAccounts({ sync: { serverId: `s${Math.random()}`, accountsLimit: 10, accounts: async () => (member ? [] : accounts), ...(member ? { memberAccounts: async () => ({ me: { userId: null, allowance: 1 }, accounts }) } : {}) }, mount, onSignedIn: async () => {} });
      return [text('.gate__status'), Boolean(document.querySelector('.gate__status svg'))];
    };
    expect(await see({ status: 'READING', active: true })).toEqual(['يقرأ الآن', true]);
    expect(await see({ status: 'WATCHING', active: true })).toEqual(['يشاهد الآن', true]);
    expect((await see({ status: 'OFFLINE', pinDigits: 4 }))[0]).toMatch(/^مقفول برمز · /);
    expect(await see({ protection: 'password' }, true)).toEqual(['يطلب كلمة مروره', true]);
    expect(await see({ status: 'OFFLINE' })).toEqual(['لم يدخل بعد', false]);
  });
});

describe('الخوادم', () => {
  it('رقم الطلب في إطاره بعيدًا عن الاسم، ومن رُفض يعرف ما يفعل', () => {
    saveServer({ ...SERVER, membershipStatus: 'PENDING', requestId: 'req-7', requestSecret: 's' });
    servers({ onCheckPending() {} });
    expect(text('.gate__wait-number')).toBe(`رقم طلبك${requestNumber('req-7')}`);
    updateServerSnapshot('srv-1', { membershipStatus: 'ENDED', requestOutcome: 'REJECTED' });
    servers();
    expect(text('.gate__slot')).toMatch(/راسل مالكه/);
  });

  it('الزر الأيمن على الخادم يفتح ورقته: أعضاؤه وإزالته', () => {
    saveServer(SERVER);
    servers();
    fire(document.querySelector('.gate-card'), 'contextmenu');
    expect(text('.vacct')).toMatch(/العيال.*الأعضاء.*إزالة من هذا الجهاز/);
  });

  it('المالك يُحفظ مما زامنه الجهاز وحده، ولا يغيّر موعد تحديث الخادم', () => {
    saveServer(SERVER);
    updateServerSnapshot('srv-1', { lastSnapshotAt: 5 });
    const rows = { accounts: [{ user_id: 'u2', username: 'fahd', badge: 'owner' }, { user_id: 'u1', username: 'sara' }], profiles: [{ user_id: 'u2', display_name: 'فهد' }] };
    rememberServerOwner({ signedIn: true, serverId: 'srv-1', user: { userId: 'u1' }, rows: (table, pick) => rows[table].filter(pick) });
    expect(listSavedServers()[0]).toMatchObject({ owner: { name: 'فهد', mine: false }, lastSnapshotAt: 5 });
    saveServer({ id: 'srv-1', url: 'https://srv.example', name: 'العيال 2' });
    expect(listSavedServers()[0].owner).toEqual({ name: 'فهد', mine: false });
  });
});

describe('شكل «بطاقة» لاختيار الخادم', () => {
  it('Debug وحدها، ومطفأ أصلًا: Stable لا تراه ولو كان المفتاح محفوظًا', () => {
    expect(serverCards('debug')).toBe(false);
    localStorage.setItem(SERVERS_LOOK_KEY, 'card');
    expect([serverCards('debug'), serverCards('stable'), serverCards('pwa')]).toEqual([true, false, false]);
    saveServer(SERVER);
    servers();
    expect(document.querySelector('.scard')).toBeNull(); // قناة الاختبار ليست debug
  });

  it('الحال بكلمة واحدة، والاسم والمالك ومن فيه؛ والمعلّق عليه رقمه؛ وبلا صورة حرفه', () => {
    const say = (o, here) => serverState({ ...SERVER, ...o }, here).label;
    expect([say({}), say({}, 'srv-1'), say({ online: false }), say({ membershipStatus: 'PENDING' }), say({ membershipStatus: 'ENDED' }), say({ membershipStatus: 'ENDED', requestOutcome: 'REJECTED' })])
      .toEqual(['متاح', 'أنت فيه الآن', 'غير متاح الآن', 'بانتظار الموافقة', 'انتهت عضويتك', 'لم يُقبل طلبك']);
    expect(serverCard({ ...SERVER, owner: { name: 'فهد', mine: false } }).querySelector('.scard__words').textContent).toBe('مالكه فهد · عضوان');
    expect(serverCard({ ...SERVER, membershipStatus: 'PENDING', requestId: 'req-7' }).querySelector('.scard__number b').textContent).toBe(requestNumber('req-7'));
    expect(serverCard({ ...SERVER, avatarKey: null }).querySelector('.scard__letter').textContent).toBe('ع');
  });
});

it('الانضمام: السؤال وحده أولًا، وجوابه يفتح ما يلزمه، ويُغيَّر بضغطة', async () => {
  openJoinServer({ mount: document.body, initialUrl: 'https://a.example', fetchImpl: async () => Response.json({ serverId: 'x', name: 'العيال', spotsLeft: 3, accountsCount: 4, joinPolicy: 'owner_only' }) });
  await document.querySelector('.vacct__create').onclick();
  const stage = () => document.querySelector('[data-stage]').dataset.stage;
  const main = document.querySelector('.vacct__main');
  expect([stage(), main.classList.contains('is-asking')]).toEqual(['ask', true]);
  document.querySelector('.vacct__intent[data-intent="new"]').click();
  expect([stage(), main.classList.contains('is-asking'), text('.vacct__title'), text('.vacct__answer strong')]).toEqual(['answer', false, 'عرّف بنفسك', 'أنا جديد']);
  document.querySelector('.vacct__answer').click();
  expect(stage()).toBe('ask');
});
