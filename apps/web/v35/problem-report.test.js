// «أبلغ عن مشكلة»: العضو يكتب في الورقة الحقيقية، وcreateSync الحقيقي يرسل، والخادم الحقيقي (secure-index على SQLite) يوصل.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { device, offline, realServer } from '../test-support/real-sync.js';

let server, owner, member, other, toasts, sheet, running;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const until = (check) => vi.waitFor(check, { timeout: 8000, interval: 20 });

beforeEach(async () => {
  server = await realServer();
  [owner, member, other] = [await server.account('owner1'), await server.account('member1'), await server.account('member2')];
  server.db.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = ?").run(owner);
  toasts = []; running = [];
});
afterEach(() => { for (const app of running) app.kill(); vi.unstubAllGlobals(); });

/** تطبيق مفتوح على جهاز، ومعه ورقته. */
async function open(userId, id = `device-${userId}`, dev = null) {
  const phone = dev ?? await device(server, id, [userId]);
  const app = await phone.launch();
  running.push(app);
  if (!app.sync.user) await app.sync.signIn(userId);
  await app.sync.pull();
  const { openReport, openReceivedReport } = await import('./problem-report.js');
  const ui = {
    show(screen = 'القارئ: Work 1 · الفصل 12') {
      globalThis.document = parseHTML('<html><body></body></html>').document;
      openReport({ sync: app.sync, el, screen, toast: (t) => toasts.push(t), closeSheet: () => { sheet = null; }, openSheet: (build) => { sheet = document.createElement('div'); build(sheet); } });
      return ui;
    },
    get send() { return [...sheet.querySelectorAll('button')].find((b) => b.textContent === 'إرسال'); },
    get line() { return sheet.querySelector('.an-note').textContent; },
    get note() { return sheet.querySelector('textarea'); },
    write(text) { ui.note.value = text; ui.note.oninput(); return ui; },
  };
  return { ...app, phone, ui, openReceivedReport };
}
const reports = (sync) => sync.rows('notifications', (n) => n.kind === 'SYSTEM');
const inbox = () => server.all("SELECT * FROM notifications WHERE kind = 'SYSTEM'");

describe('على خادم', () => {
  it('عضو يكتب فيصل المالك وحده باسمه، ومعه الشاشة والمنصة والإصدار، ولا يُقال «أُرسل» قبل إقرار الخادم', async () => {
    const m = await open(member);
    m.ui.show();
    expect(m.ui.send.disabled).toBe(true);
    expect(m.ui.line).toContain('القارئ: Work 1 · الفصل 12 · أندرويد · إصدار 0.0.259');
    m.ui.write('الفصل ما يفتح').send.onclick();
    expect(sheet).toBeNull();
    expect(toasts).toEqual([]);
    await until(() => expect(toasts).toEqual(['أُرسل لمالك الخادم']));
    expect(inbox()).toEqual([expect.objectContaining({ user_id: owner, actor_id: member, body: 'الفصل ما يفتح', read: 0 })]);

    const o = await open(owner);
    const [row] = reports(o.sync);
    const { describeNotification } = await import('../lib/notifications.js');
    expect(describeNotification(row, 'member1')).toMatchObject({ title: 'member1 أبلغ عن مشكلة', body: 'الفصل ما يفتح' });
    expect(JSON.parse(row.meta)).toEqual({ r: 1, s: 'القارئ: Work 1 · الفصل 12', p: 'android', v: '0.0.259' });
    // لا المرسل ولا عضو آخر يقرأ البلاغ
    await m.sync.pull();
    expect(reports(m.sync)).toEqual([]);
    expect(reports((await open(other)).sync)).toEqual([]);
  });

  it('نص العضو يُعرض للمالك نصًا لا HTML', async () => {
    const m = await open(member);
    m.ui.show().write('<img src=x onerror=alert(1)>').send.onclick();
    await until(() => expect(inbox()).toHaveLength(1));
    const o = await open(owner);
    o.ui.show();
    o.openReceivedReport({ row: reports(o.sync)[0], from: '<b>x</b>', el, toast() {}, openSheet: (build) => { sheet = document.createElement('div'); build(sheet); } });
    expect(sheet.querySelectorAll('img, b')).toHaveLength(0);
    expect(sheet.querySelector('p').textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('المالك نفسه يرسل فيصله', async () => {
    const o = await open(owner);
    o.ui.show('الإعدادات').write('ملاحظة لي').send.onclick();
    await until(() => expect(reports(o.sync)).toHaveLength(1));
  });

  it('بلا اتصال: يُقال إنه محفوظ، ويبقى بعد إغلاق التطبيق، ويصل مرة واحدة ولو ضاع رد الخادم', async () => {
    const m = await open(member);
    server.fault = offline;
    vi.stubGlobal('navigator', { onLine: false });
    m.ui.show().write('بلا نت').send.onclick();
    await until(() => expect(toasts).toEqual(['محفوظ وسيُرسل عند الاتصال']));
    m.kill();
    vi.stubGlobal('navigator', { onLine: true });
    server.fault = null;
    // الخادم كتب البلاغ، والرد ضاع في الطريق مرة
    let lost = 0;
    server.fault = async (path, _init, next) => { const res = await next(); if (path === '/v1/ops' && !lost) { lost += 1; offline(); } return res; };
    const back = await open(member, null, m.phone);
    await back.sync.push({ force: true }).catch(() => {});
    await back.sync.push({ force: true });
    await until(() => expect(back.sync.health().pending).toBe(0));
    expect(lost).toBe(1);
    expect(inbox().map((n) => n.body)).toEqual(['بلا نت']);
  });

  it('خادم قديم: لا عملية تُرسل له، ويُقال إنه يحتاج تحديثًا، والنص باقٍ', async () => {
    server.fault = async (path, _init, next) => {
      const res = await next();
      if (path !== '/v1/sync') return res;
      return new Response(JSON.stringify({ ...(await res.json()), features: ['position.set'] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const m = await open(member);
    m.ui.show().write('نص مهم');
    await until(() => expect(m.ui.line).toContain('يحتاج تحديثًا'));
    expect(m.ui.send.disabled).toBe(true);
    m.ui.send.onclick();
    expect(m.sync.health().pending).toBe(0);
    expect(inbox()).toEqual([]);
    // حُدّث الخادم: الورقة نفسها تسأله وتفتح الإرسال بالنص المحفوظ
    server.fault = null;
    m.ui.show();
    expect(m.ui.note.value).toBe('نص مهم');
    await until(() => expect(m.ui.send.disabled).toBe(false));
  });

  it('حد اليوم: التطبيق يقف قبل الإرسال، والخادم يرفض من تجاوزه، ولا يمس حد غيره', async () => {
    const m = await open(member);
    for (let i = 0; i < 10; i += 1) m.ui.show().write(`بلاغ ${i}`).send.onclick();
    await until(() => expect(inbox()).toHaveLength(10));
    m.ui.show().write('الحادي عشر');
    expect(m.ui.send.disabled).toBe(true);
    expect(m.ui.line).toContain('10 بلاغات اليوم');
    const late = m.sync.enqueue('report.send', { text: 'من عميل معدّل' });
    await until(() => expect(m.sync.opState(late)).toBe('rejected'));
    const o = await open(other);
    o.ui.show().write('من عضو آخر').send.onclick();
    await until(() => expect(inbox()).toHaveLength(11));
  });

  it('الخادم يحد الطول، ولا يقبل فارغًا، ولا رقم منصة أو إصدار مختلقًا', async () => {
    const m = await open(member);
    const empty = m.sync.enqueue('report.send', { text: '   ' });
    m.sync.enqueue('report.send', { text: 'ا'.repeat(5000), screen: 'x'.repeat(500), platform: 'ios', version: 'https://x.test/?t=1' });
    await until(() => expect(inbox()).toHaveLength(1));
    expect(m.sync.opState(empty)).toBe('rejected');
    const [row] = inbox();
    expect(row.body).toHaveLength(2000);
    expect(JSON.parse(row.meta)).toMatchObject({ p: null, v: null });
    expect(JSON.parse(row.meta).s).toHaveLength(160);
  });

  it('الخروج من الحساب والبلاغ معلّق لا يقول «أُرسل»', async () => {
    const m = await open(member);
    server.fault = offline;
    m.ui.show().write('معلّق').send.onclick();
    await m.sync.signOut?.().catch(() => {});
    await new Promise((r) => { setTimeout(r, 100); });
    expect(toasts).not.toContain('أُرسل لمالك الخادم');
  });
});

it('الورقة أُغلقت بلا إرسال: النص يعود، ولكل حساب نصه', async () => {
  const m = await open(member);
  m.ui.show().write('نصف كلام');
  sheet = null;
  expect(m.ui.show().note.value).toBe('نصف كلام');
  const o = await open(other, null, await device(server, 'shared-phone', [other]));
  expect(o.ui.show().note.value).toBe('');
});

it('حساب محلي بلا خادم: لا «إرسال»، بل نسخ مع سطر يقول السبب، ولا عملية في الطابور', async () => {
  globalThis.document = parseHTML('<html><body></body></html>').document;
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const { openReport } = await import('./problem-report.js');
  const enqueue = vi.fn();
  openReport({ sync: { localMode: true, supports: () => true, user: { userId: 'l' }, enqueue }, el, screen: 'الإعدادات', toast: (t) => toasts.push(t), closeSheet() {}, openSheet: (build) => { sheet = document.createElement('div'); build(sheet); } });
  const labels = [...sheet.querySelectorAll('button')].map((b) => b.textContent);
  expect(labels).toEqual(['نسخ']);
  expect(sheet.querySelector('.an-note').textContent).toContain('محلي بلا خادم');
  const note = sheet.querySelector('textarea');
  note.value = 'مشكلة'; note.oninput();
  await sheet.querySelector('button').onclick();
  await vi.waitFor(() => expect(writeText.mock.calls[0][0]).toMatch(/^مشكلة\n\nالإعدادات/));
  expect(enqueue).not.toHaveBeenCalled();
});

it('المدخل نفسه في الإعدادات وصفحة العمل للأقسام الثلاثة والقارئ', () => {
  for (const file of ['./shell.js', './shell/personal-rating.js', './reader/menu.js']) {
    expect(readFileSync(new URL(file, import.meta.url), 'utf8'), file).toMatch(/openReport\(\{ sync, openSheet/);
  }
});
