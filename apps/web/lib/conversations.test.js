import { resolveObjectURL } from 'node:buffer';
import { afterEach, describe, expect, it } from 'vitest';
import { device, offline, realServer } from '../test-support/real-sync.js';

const open = [];
afterEach(() => { for (const p of open.splice(0)) { p.chat.stop(); p.kill(); } });

/** هاتف كامل: يدخل، ويسحب، وتعمل محادثاته. */
async function phone(server, id, name, userId, dev = null) {
  const d = dev ?? await device(server, id, [userId]);
  const app = await d.launch();
  if (app.sync.user?.userId !== userId) await app.sync.signIn(userId);
  const { chat, store } = await app.messages();
  const p = { dev: d, sync: app.sync, chat, store, me: userId, kill: app.kill };
  open.push(p);
  return p;
}
/** دورة كاملة كما تقع في التطبيق: سحب، فتح، إرسال، حتى لا يبقى ما يُعمل. */
async function round(...phones) {
  for (let i = 0; i < 4; i += 1) for (const p of phones) { await p.sync.pull(); await p.chat.settled(); await p.sync.push({ force: true }); await p.chat.settled(); }
}
const texts = async (p, conv) => { p.store.messages(conv); await p.chat.settled(); return p.store.messages(conv).filter((m) => m.type !== 'system').map((m) => m.body || m.type); };
async function pair() {
  const server = await realServer();
  const [a, b] = [await server.account('alpha'), await server.account('bravo')];
  const A = await phone(server, 'device-alpha-0001', 'alpha', a), B = await phone(server, 'device-bravo-0001', 'bravo', b);
  await round(A, B);
  return { server, A, B, a, b, conv: A.store.direct(b) };
}

describe('الخاص المشفّر بين هاتفين على الخادم الحقيقي', () => {
  it('كل صديق له سطر قبل أول كلمة، والرسالة تصل مقروءة للطرفين ولا يراها الخادم', async () => {
    const { server, A, B, a, conv } = await pair();
    expect(A.chat.status).toBe('ready');
    expect(A.store.conversations()[0].kind).toBe('server');
    expect(A.store.conversations().filter((c) => c.with === B.me)).toMatchObject([{ kind: 'direct', last: null, unread: 0 }]);
    A.store.send(conv, { type: 'text', body: 'شفت الحلقة؟' });
    expect(A.store.messages(conv)).toMatchObject([{ body: 'شفت الحلقة؟', pending: true }]); // تحت إصبعه فورًا
    await round(A, B);
    expect(await texts(B, conv)).toEqual(['شفت الحلقة؟']);
    expect(A.store.messages(conv)).toMatchObject([{ body: 'شفت الحلقة؟', pending: false }]);
    expect(B.store.conversations().find((c) => c.with === a)).toMatchObject({ unread: 1, last: { body: 'شفت الحلقة؟' } });
    B.store.markRead(conv, Date.now());
    await round(B, A);
    expect(A.store.readers(conv, A.store.messages(conv)[0])).toEqual([{ id: B.me, seen: true, seenAt: null }]);
    const stored = JSON.stringify(server.all('SELECT * FROM conversation_messages')) + JSON.stringify(server.all('SELECT * FROM notifications'));
    expect(stored).not.toContain('الحلقة');
  });

  it('محادثة تبدأ من الجهتين معًا بلا اتصال: كل رسالة تصل مرة واحدة', async () => {
    const { server, A, B, conv } = await pair();
    server.fault = offline;
    A.store.send(conv, { type: 'text', body: 'من ألف' }); B.store.send(conv, { type: 'text', body: 'من باء' });
    await A.chat.settled(); await B.chat.settled();
    server.fault = null;
    await round(A, B); await round(A, B);
    expect((await texts(A, conv)).sort()).toEqual(['من ألف', 'من باء']);
    expect((await texts(B, conv)).sort()).toEqual(['من ألف', 'من باء']);
    expect(server.one('SELECT COUNT(*) n FROM conversation_messages').n).toBe(2);
  });

  it('رسالة كُتبت وأُغلق التطبيق قبل إرسالها لا تضيع', async () => {
    const { server, A, B, a, conv } = await pair();
    server.fault = offline;
    A.store.send(conv, { type: 'text', body: 'قبل الإغلاق' });
    await A.chat.settled(); await A.sync.push({ force: true }).catch(() => {});
    A.chat.stop(); A.kill(); server.fault = null;
    const again = await phone(server, 'device-alpha-0001', 'alpha', a, A.dev);
    await round(again, B);
    expect(await texts(B, conv)).toEqual(['قبل الإغلاق']);
    expect(await texts(again, conv)).toEqual(['قبل الإغلاق']);
  });

  it('صديق لم يحدّث فانتارا: الرسالة تنتظره على جهازك، وتصله حين يحدّث', async () => {
    const server = await realServer();
    const [a, b] = [await server.account('alpha'), await server.account('bravo')];
    const A = await phone(server, 'device-alpha-0001', 'alpha', a);
    await round(A);
    const conv = A.store.direct(b);
    A.store.send(conv, { type: 'text', body: 'أول ما تحدّث' });
    await round(A);
    expect(A.store.messages(conv)).toMatchObject([{ pending: true, waiting: 'peer', failed: null }]);
    expect(server.one('SELECT COUNT(*) n FROM conversation_messages').n).toBe(0);
    const B = await phone(server, 'device-bravo-0001', 'bravo', b);
    await round(B, A, B);
    expect(await texts(B, conv)).toEqual(['أول ما تحدّث']);
  });

  it('تفاعل وحذف ورد: يراها الطرف الآخر', async () => {
    const { A, B, conv } = await pair();
    A.store.send(conv, { type: 'text', body: 'الأولى' });
    await round(A, B);
    const first = B.store.messages(conv)[0];
    await B.store.react(conv, first, '❤️');
    B.store.send(conv, { type: 'text', body: 'رد', replyTo: first.id });
    await round(B, A); await texts(A, conv);
    expect(A.store.messages(conv)).toMatchObject([{ reactions: [{ userId: B.me, emoji: '❤️' }] }, { body: 'رد', replyTo: first.id }]);
    A.store.remove(conv, A.store.messages(conv)[0], 'everyone');
    await round(A, B);
    expect(B.store.messages(conv)[0]).toMatchObject({ deleted: 1, body: '' });
  });

  it('صورة في الخاص: الخادم يحفظ بايتات لا يعرفها، والطرف الآخر يفتحها نفسها', async () => {
    const { server, A, B, conv } = await pair();
    const bytes = new TextEncoder().encode('صورة حقيقية');
    A.store.send(conv, { type: 'image', body: '', file: bytes, preview: 'blob:here', media: { width: 8, height: 8, type: 'image/png' } });
    expect(A.store.mediaUrl(A.store.messages(conv)[0].media)).toBe('blob:here');
    await round(A, B); await texts(B, conv);
    const m = B.store.messages(conv)[0];
    expect(m).toMatchObject({ type: 'image', media: { width: 8 } });
    B.store.mediaUrl(m.media);
    for (let i = 0; i < 40 && !B.store.mediaUrl(m.media); i += 1) await new Promise((r) => { setTimeout(r, 10); });
    expect(await resolveObjectURL(B.store.mediaUrl(m.media)).text()).toBe('صورة حقيقية');
    expect(server.one('SELECT data FROM conversation_media').data).not.toContain(Buffer.from(bytes).toString('base64'));
  });
});

describe('الرقم السري وجهاز جديد', () => {
  it('جهاز جديد مقفل، والرقم السري يعيد رسائله كلها؛ والرقم الخطأ يقول ما بقي', async () => {
    const { server, A, B, a, conv } = await pair();
    A.store.send(conv, { type: 'text', body: 'قديمة' });
    await round(A, B);
    await expect(A.chat.setPin('123456')).rejects.toMatchObject({ code: 'weak' });
    await A.chat.setPin('٧٣٠٢٩٤');
    const fresh = await phone(server, 'device-alpha-0002', 'alpha', a);
    await round(fresh);
    expect(fresh.chat.status).toBe('locked');
    expect(await texts(fresh, conv)).toEqual([]);
    expect(fresh.store.messages(conv)).toMatchObject([{ type: 'system', event: 'locked', count: 1 }]);
    await expect(fresh.chat.unlockWithPin('999111')).rejects.toMatchObject({ code: 'bad_code', left: 9 });
    await fresh.chat.unlockWithPin('730294');
    expect(fresh.chat.status).toBe('ready');
    expect(await texts(fresh, conv)).toEqual(['قديمة']);
    B.store.send(conv, { type: 'text', body: 'جديدة' });
    await round(B, fresh, A);
    expect(await texts(fresh, conv)).toEqual(['قديمة', 'جديدة']);
    expect(await texts(A, conv)).toEqual(['قديمة', 'جديدة']);
  }, 30_000);

  it('بلا رقم: رمز من الجهاز القديم يكفي', async () => {
    const { server, A, B, a, conv } = await pair();
    A.store.send(conv, { type: 'text', body: 'قديمة' });
    await round(A, B);
    const fresh = await phone(server, 'device-alpha-0002', 'alpha', a);
    await round(fresh);
    await expect(fresh.chat.unlockWithPin('730294')).rejects.toMatchObject({ code: 'not_found' });
    await fresh.chat.unlockWithPair((await A.chat.pairCode()).toLowerCase());
    expect(await texts(fresh, conv)).toEqual(['قديمة']);
  }, 30_000);

  it('بداية جديدة: ما بعدها يعمل للطرفين، وصديقه يُقال له إن المفتاح تغيّر', async () => {
    const { server, A, B, a, conv } = await pair();
    A.store.send(conv, { type: 'text', body: 'قديمة' });
    await round(A, B);
    expect(B.chat.changedAt(a)).toBe(null);
    const fresh = await phone(server, 'device-alpha-0002', 'alpha', a);
    await round(fresh);
    await fresh.chat.startOver();
    await round(fresh, B);
    expect(B.chat.changedAt(a)).toBeGreaterThan(0);
    B.store.send(conv, { type: 'text', body: 'أهلًا من جديد' });
    fresh.store.send(conv, { type: 'text', body: 'رجعت' });
    await round(B, fresh, B);
    expect((await texts(fresh, conv)).slice(1).sort()).toEqual(['أهلًا من جديد', 'رجعت']);
    expect((await texts(B, conv)).sort()).toEqual(['أهلًا من جديد', 'رجعت', 'قديمة']);
  }, 30_000);

  it('التذكير بعد خامس رسالة، و«لاحقًا» يؤجله، والرقم ينهيه', async () => {
    const { A, B, conv } = await pair();
    await A.chat.askPin();
    for (let i = 1; i <= 4; i += 1) A.store.send(conv, { type: 'text', body: `${i}` });
    expect(A.chat.pinDue).toBe(false);
    A.store.send(conv, { type: 'text', body: '5' });
    expect(A.chat.pinDue).toBe(true);
    A.chat.pinLater(); expect(A.chat.pinDue).toBe(false);
    await round(A, B);
    expect(await texts(B, conv)).toEqual(['1', '2', '3', '4', '5']);
    await A.chat.setPin('حلقة الليلة'); expect(A.chat.pinned).toBe(true);
  }, 30_000);

  it('جهاز لا يحفظ المفاتيح لا ينشر هوية تضيع', async () => {
    const server = await realServer();
    const a = await server.account('alpha');
    const dev = await device(server, 'device-alpha-0001', [a]); dev.noIdb = true;
    const A = await phone(server, 'device-alpha-0001', 'alpha', a, dev);
    await round(A);
    expect(A.chat.status).toBe('unavailable');
    expect(server.one('SELECT COUNT(*) n FROM message_identities').n).toBe(0);
  });
});

it('تبديل الحساب يهدم الواجهة ومحركها معها: المحرك الواقف لا يرسل شيئًا', async () => {
  const { server, A, B, conv } = await pair();
  A.store.stop();
  A.store.send(conv, { type: 'text', body: 'من محرك واقف' });
  for (let i = 0; i < 4; i += 1) { await new Promise((r) => { setTimeout(r, 60); }); await A.sync.pull(); await A.sync.push({ force: true }); }
  await round(B);
  expect(server.one('SELECT COUNT(*) n FROM conversation_messages').n).toBe(0);
});

describe('المجموعات', () => {
  it('عضو يدخل لاحقًا يقرأ ما بعد دخوله وحده، ومن خرج لا يقرأ ما بعد خروجه', async () => {
    const server = await realServer();
    const ids = [await server.account('alpha'), await server.account('bravo'), await server.account('charlie')];
    const [A, B, C] = [await phone(server, 'device-alpha-0001', 'alpha', ids[0]), await phone(server, 'device-bravo-0001', 'bravo', ids[1]), await phone(server, 'device-charlie-01', 'charlie', ids[2])];
    await round(A, B, C);
    const conv = A.store.createGroup({ name: 'الثلاثاء', memberIds: [ids[1]] });
    A.store.send(conv, { type: 'text', body: 'قبل شارلي' });
    await round(A, B, C);
    expect(C.store.joinable().map((g) => g.name)).toEqual(['الثلاثاء']);
    C.store.join(conv);
    await round(C, A, B);
    B.store.send(conv, { type: 'text', body: 'بعد شارلي' });
    await round(B, A, C);
    expect(await texts(C, conv)).toEqual(['بعد شارلي']);
    expect(await texts(A, conv)).toEqual(['قبل شارلي', 'بعد شارلي']);
    B.store.leave(conv);
    await round(B, A);
    A.store.send(conv, { type: 'text', body: 'بعد برافو' });
    await round(A, C, B);
    expect(await texts(C, conv)).toEqual(['بعد شارلي', 'بعد برافو']);
    expect(B.store.conversations().some((c) => c.id === conv)).toBe(false);
  }, 30_000);
});
