import { describe, expect, it } from 'vitest';
import { createAccount } from './accounts.ts';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

// مجلس الخادم يبدأ عند كل عضو من يوم دخوله (قرار المالك، 30 ديسمبر 2026). الاختبار لا يسأل عن جدول ولا عمود: يزرع
// كلمة لا تتكرر في كل شيء كُتب قبل الدخول، ثم يفتح كل مسار يقرؤه عضو ويبحث عنها في الرد نفسه.

const SECRET = 'room-boundary-secret-that-is-at-least-32-chars';
const OWNER = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const FRIEND = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const ctx = { waitUntil: () => {} };
const VOICE = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6]);

async function setup() {
  const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET, VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars', VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x', VANTARA_OWNERS: OWNER });
  let seq = 0;
  const raw = async (as: string, path: string, init: RequestInit = {}) =>
    worker.fetch(new Request(`https://sync.test${path}`, { ...init, headers: { authorization: `Bearer ${await mintToken(as, SECRET)}`, 'content-type': 'application/json', ...init.headers } }), env, ctx);
  const op = async (as: string, kind: string, payload: Record<string, unknown>) => {
    const opId = `op-room-${++seq}`;
    const res = await raw(as, '/v1/ops', { method: 'POST', body: JSON.stringify({ ops: [{ opId, kind, payload, at: Date.now() }] }) });
    expect(res.status).toBe(200);
    return opId;
  };
  const everything = async (as: string, since = '0') => {
    let cursor = since;
    let text = '';
    for (let page = 0; page < 20; page += 1) {
      const res = await raw(as, `/v1/sync?since=${cursor}`);
      const body = await res.text();
      text += body;
      const next = JSON.parse(body) as { cursor: number; more: boolean };
      cursor = String(next.cursor);
      if (!next.more) break;
    }
    return text;
  };
  const changes = async (as: string) => (JSON.parse(await (await raw(as, '/v1/sync?since=0')).text()) as { changes: Record<string, Array<Record<string, unknown>>> }).changes;
  const join = async (name: string) => {
    const made = await createAccount(env, Date.now(), { username: name, displayName: name });
    if (!made.ok) throw new Error(made.error);
    return made.account.userId;
  };
  /** كل ما يُقال في المجلس قبل الدخول، وفي كل واحد منه كلمة «PAST». */
  const seed = async (tag: string) => {
    const uploaded = (await (await raw(FRIEND, '/v1/media', { method: 'POST', body: VOICE, headers: { 'content-type': 'audio/webm' } })).json()) as { hash?: string };
    const text = await op(FRIEND, 'majlis.send', { kind: 'text', body: `${tag} نص` });
    const voice = uploaded.hash ? await op(FRIEND, 'majlis.send', { kind: 'voice', mediaKey: uploaded.hash, meta: { durationMs: 1000 } }) : null;
    const reply = await op(OWNER, 'majlis.send', { kind: 'text', body: `${tag} رد`, replyTo: `msg:${text}` });
    const rec = await op(FRIEND, 'recommendation.send', { seriesRef: 'anime:one', seriesTitle: 'عمل', message: `${tag} شوفوه` });
    const frame = await op(FRIEND, 'frame.send', { sourceId: 's', work: { sourceId: 's', url: '/w', title: 'عمل', thumbnailUrl: null }, chapter: { url: '/c', name: 'الفصل 1', number: 1 }, pages: [{ index: 0, url: 'https://img.test/1.jpg' }], message: `${tag} لقطة` });
    await op(OWNER, 'majlis.react', { targetKind: 'rec', targetId: rec, emoji: '🔥' });
    await op(FRIEND, 'together.invite', { code: 'ABCDEF', invitees: '*', media: { kind: 'anime', label: `${tag} حلقة`, title: 'عمل' } });
    await op(OWNER, 'majlis.read', { at: Date.now() });
    if (!uploaded.hash) throw new Error('voice was not stored');
    return { text, voice, reply, rec, frame, hash: uploaded.hash ?? null };
  };
  return { env, db, raw, op, everything, changes, join, seed };
}

/** كل مسار قراءة لعضو في index.ts. مسار جديد يعيد رسائل يُضاف هنا. */
const READS = ['/v1/sync?since=0&afterZero=1', '/v1/week', '/v1/presence', '/v1/collections', '/v1/updates', '/v1/latest/backup', '/v1/latest/signals', '/v1/progress/pending', '/v1/rafiq/state', '/v1/rafiq/conversations', '/v1/accounts',
  `/v1/stats/${FRIEND}`, `/v1/stats/${OWNER}`, `/v1/insights/${FRIEND}`, `/v1/insights/${OWNER}`];

describe('العضو الجديد في مجلس الخادم', () => {
  it('لا يصله شيء قيل قبل دخوله من أي مسار، ومن كان فيه لا يفقد شيئًا', async () => {
    const t = await setup();
    const past = await t.seed('PAST');
    const late = await t.join('late');

    expect(await t.everything(late)).not.toContain('PAST');
    for (const path of READS) expect(await (await t.raw(late, path)).text(), path).not.toContain('PAST');
    const token = ((await (await t.raw(late, '/v1/notify/device', { method: 'POST', body: '{}' })).json()) as { token: string }).token;
    expect(await (await t.raw(late, '/v1/notify/pending', { headers: { authorization: `Notify ${token}` } })).text()).not.toContain('PAST');
    // ولا معرّفاتها: وجود رسالة لا يُعرف من إيصال أو تفاعل عليها، ولا رابط الصوت
    const all = await t.everything(late);
    for (const id of Object.values(past)) if (id) expect(all).not.toContain(id);

    for (const old of [OWNER, FRIEND]) {
      const seen = await t.everything(old);
      for (const word of ['PAST نص', 'PAST رد', 'PAST شوفوه', 'PAST لقطة', 'PAST حلقة']) expect(seen).toContain(word);
    }
  });

  it('ما يُقال بعد دخوله يصله كله، والرد على رسالة قديمة لا يحمل نصها', async () => {
    const t = await setup();
    const past = await t.seed('PAST');
    const late = await t.join('late');
    await t.seed('NOW');
    const reply = await t.op(FRIEND, 'majlis.send', { kind: 'text', body: 'NOW رد على قديمة', replyTo: `msg:${past.text}` });
    const seen = await t.everything(late);
    for (const word of ['NOW نص', 'NOW رد', 'NOW شوفوه', 'NOW لقطة']) expect(seen).toContain(word);
    expect(seen).not.toContain('PAST');
    expect((await t.changes(late))['majlis_messages']?.map((m) => m['id'])).toContain(reply);
  });

  it('لا يفعل شيئًا بما قبله: لا تفاعل ولا إيصال ولا قراءة تصل أصحابها، ولا إشعار من حذفه', async () => {
    const t = await setup();
    const past = await t.seed('PAST');
    const late = await t.join('late');
    await t.op(late, 'majlis.react', { targetKind: 'rec', targetId: past.rec, emoji: '❤️' });
    await t.op(late, 'majlis.react', { targetKind: 'frame', targetId: past.frame, emoji: '❤️' });
    await t.op(late, 'majlis.receipt', { targetKind: 'frame', targetId: past.frame, seen: true });
    await t.op(late, 'majlis.read', { at: Date.now() });
    for (const table of ['majlis_reactions', 'majlis_receipts', 'majlis_message_receipts']) {
      expect(t.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(late), table).toEqual({ n: 0 });
    }
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE actor_id = ?").get(late)).toEqual({ n: 0 });
    // حذف رسالة قديمة أو تعديل حالتها يرفع رقمها: لا تصير جديدة عنده
    await t.op(FRIEND, 'majlis.delete', { target: `msg:${past.text}`, scope: 'everyone' });
    await t.op(FRIEND, 'majlis.delete', { target: `frame:${past.frame}`, scope: 'everyone' });
    const all = await t.everything(late);
    for (const id of [past.text, past.frame]) expect(all).not.toContain(id);
  });

  it('الترشيح والفريم لشخص بعينه يصلان إليه وحده، ولا يعرف بهما غيره ولا المالك', async () => {
    const t = await setup();
    const third = await t.join('third');
    await t.op(FRIEND, 'recommendation.send', { toId: third, seriesRef: 'anime:two', seriesTitle: 'عمل', message: 'ONLY لك' });
    await t.op(FRIEND, 'frame.send', { toId: third, sourceId: 's', work: { sourceId: 's', url: '/w', title: 'عمل', thumbnailUrl: null }, chapter: { url: '/c', name: 'الفصل 1', number: 1 }, pages: [{ index: 0, url: 'https://img.test/1.jpg' }], message: 'ONLY لقطة' });
    expect(await t.everything(OWNER)).not.toContain('ONLY');
    for (const who of [third, FRIEND]) {
      const seen = await t.everything(who);
      expect(seen).toContain('ONLY لك');
      expect(seen).toContain('ONLY لقطة');
    }
  });
});
