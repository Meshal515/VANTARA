import { describe, expect, it } from 'vitest';
// @ts-expect-error ملف عميل بلا أنواع
import * as mc from '../../../apps/web/lib/message-crypto.js';
import { createAccount, purgeAccount } from './accounts.ts';
import { PAIR_VAULT_MS, VAULT_LOCK_MS } from './conversations.ts';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

// محادثات بأجهزة تشفّر فعلًا وخادم حقيقي على SQLite. كل «جهاز» هنا لا يعرف إلا ما وصله في السحب، ولا يفتح إلا بمفتاحه.

const SECRET = 'conversations-secret-that-is-at-least-32-chars';
const OWNER = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const ctx = { waitUntil: () => {} };
type Row = Record<string, any>;

async function world() {
  const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET, VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars', VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x', VANTARA_OWNERS: OWNER });
  let seq = 0;
  const raw = async (as: string, path: string, init: RequestInit = {}) =>
    worker.fetch(new Request(`https://sync.test${path}`, { ...init, headers: { authorization: `Bearer ${await mintToken(as, SECRET)}`, 'content-type': 'application/json', ...init.headers } }), env, ctx);

  /** جهاز: هوية، ومرآة تُبنى من السحب بالفروقات وحدها. */
  async function phone(userId: string, identity?: Row) {
    const me = (identity ?? await mc.createIdentity()) as any;
    const mirror: Record<string, Map<string, Row>> = {};
    let cursor = 0;
    let wire = '';
    const keyOf: Record<string, (r: Row) => string> = {
      conversations: (r) => r.id, conversation_messages: (r) => r.id, conversation_members: (r) => `${r.conv_id}/${r.user_id}`, conversation_keys: (r) => `${r.conv_id}/${r.key_id}`,
      conversation_reactions: (r) => `${r.message_id}/${r.user_id}`, conversation_reads: (r) => `${r.conv_id}/${r.user_id}`, message_identities: (r) => `${r.user_id}/${r.version}`, notifications: (r) => r.id,
    };
    const pull = async (since = cursor) => {
      for (cursor = since; ;) {
        const text = await (await raw(userId, `/v1/sync?since=${cursor}`)).text();
        wire += text;
        const body = JSON.parse(text) as { cursor: number; more: boolean; changes: Record<string, Row[]> };
        for (const [table, rows] of Object.entries(body.changes)) for (const r of rows) (mirror[table] ??= new Map()).set((keyOf[table] ?? ((x: Row) => JSON.stringify(x)))(r), r);
        cursor = body.cursor;
        if (!body.more) return;
      }
    };
    const rows = (table: string, keep: (r: Row) => boolean = () => true) => [...(mirror[table]?.values() ?? [])].filter(keep);
    const ops = async (...list: Array<[string, Row]>) => {
      const res = await raw(userId, '/v1/ops', { method: 'POST', body: JSON.stringify({ ops: list.map(([kind, payload]) => ({ opId: `op-conv-${++seq}`, kind, payload })) }) });
      expect(res.status).toBe(200);
      return { ...(await res.json() as Row), last: `op-conv-${seq}` } as Row;
    };
    const publicOf = (who: string, at?: number) => {
      const all = rows('message_identities', (r) => r.user_id === who && (at === undefined || r.created_at <= at)).sort((a, b) => b.version - a.version);
      return all.length ? JSON.parse(all[0]!.public_json) : null;
    };
    const members = (conv: string) => rows('conversation_members', (r) => r.conv_id === conv && r.left_at === null).map((r) => r.user_id as string);
    /** مفتاح صالح للأعضاء الحاليين، أو جديد مسلَّم لهم. */
    const keyFor = async (conv: string, to: string[] = members(conv), fresh = false) => {
      const c = rows('conversations', (r) => r.id === conv)[0];
      const usable = fresh ? [] : rows('conversation_keys', (k) => k.conv_id === conv && Boolean(c) && k.rev >= c!.members_rev);
      for (const k of usable) return { key: await mc.openConversationKey({ conv, by: k.by_user, author: publicOf(k.by_user), identity: me, sealed: JSON.parse(k.sealed) }), op: null };
      const made = await mc.createConversationKey({ conv, by: userId, identity: me, members: to.filter((u) => u !== userId).map((u) => publicOf(u)).filter(Boolean) });
      return { key: made.key, op: ['conv.key', { convId: conv, key: made.sealed, membersRev: c?.members_rev ?? 0 }] as [string, Row] };
    };
    const seal = async (conv: string, content: Row, { before = [] as Array<[string, Row]>, to = undefined as string[] | undefined, id = `message-id-${++seq}-0000`, mediaId = undefined as string | undefined, held = undefined as any } = {}) => {
      const { key, op } = held ? { key: held, op: null } : await keyFor(conv, to, before.length > 0);
      const box = await mc.sealMessage({ key, conv, id, from: userId, identity: me, content });
      return { id, key, list: [...before, ...(op ? [op] : []), ['conv.send', { convId: conv, id, box, ...(mediaId ? { mediaId } : {}) }]] as Array<[string, Row]> };
    };
    const say = async (conv: string, content: Row, options: Row = {}) => {
      const s = await seal(conv, content, options);
      return { ...(await ops(...s.list)), id: s.id, key: s.key };
    };
    /** ما يقرؤه صاحب الجهاز على شاشته. */
    const read = async (conv: string) => {
      const out: string[] = [];
      for (const m of rows('conversation_messages', (r) => r.conv_id === conv).sort((a, b) => a.born_rev - b.born_rev)) {
        if (m.kind !== 'sealed') { out.push(`<${m.kind}>`); continue; }
        if (m.deleted) { out.push('<محذوفة>'); continue; }
        const box = JSON.parse(m.box);
        const k = rows('conversation_keys', (x) => x.conv_id === conv && x.key_id === box.k)[0];
        if (!k) { out.push('<بلا مفتاح>'); continue; }
        const key = await mc.openConversationKey({ conv, by: k.by_user, author: publicOf(k.by_user), identity: me, sealed: JSON.parse(k.sealed) }).catch(() => null);
        out.push(key ? (await mc.openMessage({ key, conv, id: m.id, from: m.sender_id, author: publicOf(m.sender_id), box }) as Row).body : '<لا يُفتح>');
      }
      return out;
    };
    if (!identity) await ops(['message.identity', { version: 1, public: me.public }]);
    return { userId, me, pull, rows, ops, say, seal, read, members, publicOf, keyFor, raw: (path: string, init?: RequestInit) => raw(userId, path, init), wire: () => wire };
  }
  const account = async (name: string) => {
    const made = await createAccount(env, Date.now(), { username: name, displayName: name });
    if (!made.ok) throw new Error(made.error);
    return made.account.userId;
  };
  const owner = await phone(OWNER);
  const sara = await phone(await account('sara'));
  const noura = await phone(await account('noura'));
  const all = [owner, sara, noura];
  const sync = async (...who: typeof all) => { for (const p of who.length ? who : all) await p.pull(); };
  await sync();
  const dm = async (a: typeof owner, b: typeof owner, body: string) => {
    const conv = `dm:${[a.userId, b.userId].sort().join('+')}`;
    const first = !a.rows('conversations', (c) => c.id === conv).length;
    const sent = await a.say(conv, { type: 'text', body }, first ? { before: [['conv.open', { userId: b.userId }]], to: [a.userId, b.userId] } : {});
    return { conv, ...sent };
  };
  return { env, db, raw, phone, account, owner, sara, noura, sync, dm };
}
const upload = async (p: { raw: (path: string, init?: RequestInit) => Promise<Response> }, conv: string, bytes: Uint8Array) =>
  p.raw(`/v1/conversations/media?conv=${encodeURIComponent(conv)}`, { method: 'POST', body: bytes as Uint8Array<ArrayBuffer>, headers: { 'content-type': 'application/octet-stream' } });

describe('الخاص', () => {
  it('يقرؤه طرفاه، ولا يصل لغيرهما ولا لمالك الخادم شيء منه: لا نص ولا صندوق ولا وجود محادثة', async () => {
    const w = await world();
    const { conv, id } = await w.dm(w.sara, w.noura, 'سر بيننا');
    await w.sync();
    await w.noura.say(conv, { type: 'work', body: 'شوفي هذا', work: { ref: 'anime:secret' } });
    await w.sync();
    expect(await w.sara.read(conv)).toEqual(['سر بيننا', 'شوفي هذا']);
    expect(await w.noura.read(conv)).toEqual(['سر بيننا', 'شوفي هذا']);
    await w.owner.pull(0); // سحب كامل من الصفر أيضًا
    for (const trace of [conv, id, 'سر بيننا', 'anime:secret']) expect(w.owner.wire()).not.toContain(trace);
    for (const path of ['/v1/admin/accounts', '/v1/week', `/v1/stats/${w.sara.userId}`]) expect(await (await w.owner.raw(path)).text()).not.toContain(conv);
  });

  it('القاعدة نفسها، كما يراها مالك الخادم في لوحة Cloudflare، لا تحمل نصًا ولا اسم عمل', async () => {
    const w = await world();
    const { conv } = await w.dm(w.sara, w.noura, 'سر بيننا');
    await w.sync();
    const file = await mc.sealFile(new TextEncoder().encode('VOICE-BYTES'));
    const { id: mediaId } = await (await upload(w.sara, conv, file.bytes)).json() as { id: string };
    await w.sara.say(conv, { type: 'work', body: 'رشّحته لك', work: { ref: 'cinema:hidden-title' }, media: { id: mediaId, ...file.secret } }, { mediaId });
    const tables = (w.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Row[]).map((t) => t.name as string);
    const dump = tables.map((t) => JSON.stringify(w.db.prepare(`SELECT * FROM "${t}"`).all())).join('\n');
    for (const plain of ['سر بيننا', 'رشّحته', 'hidden-title', 'VOICE-BYTES', btoa('VOICE-BYTES')]) expect(dump).not.toContain(plain);
    // والخاص لا يبقى في سجل العمليات ولا في الإشعار
    expect(w.db.prepare("SELECT body FROM notifications WHERE user_id = ? AND kind = 'MESSAGE'").get(w.noura.userId)).toEqual({ body: 'أرسل لك رسالة خاصة' });
  });

  it('من ليس طرفًا لا يكتب فيه ولا يتفاعل ولا يحذف ولا يعلّم قراءة ولا يرفع مفتاحًا، ولو عرف المعرّفات كلها', async () => {
    const w = await world();
    const { conv, id } = await w.dm(w.sara, w.noura, 'سر بيننا');
    await w.sync();
    const before = JSON.stringify(['conversations', 'conversation_members', 'conversation_messages', 'conversation_keys', 'conversation_reactions', 'conversation_reads'].map((t) => w.db.prepare(`SELECT * FROM ${t}`).all()));
    const forged = await mc.createConversationKey({ conv, by: OWNER, identity: w.owner.me, members: [w.sara.me.public] });
    const box = await mc.sealMessage({ key: forged.key, conv, id: 'message-id-forged-00', from: OWNER, identity: w.owner.me, content: { type: 'text', body: 'x' } });
    const membersRev = (w.db.prepare('SELECT members_rev FROM conversations WHERE id = ?').get(conv) as Row).members_rev;
    const out = await w.owner.ops(['conv.key', { convId: conv, key: forged.sealed, membersRev }], ['conv.send', { convId: conv, id: 'message-id-forged-00', box }], ['conv.react', { messageId: id, box }], ['conv.delete', { id, scope: 'everyone' }],
      ['conv.read', { convId: conv }], ['conv.join', { convId: conv }], ['conv.leave', { convId: conv }], ['conv.update', { convId: conv, name: 'اسم' }]);
    expect(out['unsettledMessages']).toEqual(['message-id-forged-00']);
    expect(JSON.stringify(['conversations', 'conversation_members', 'conversation_messages', 'conversation_keys', 'conversation_reactions', 'conversation_reads'].map((t) => w.db.prepare(`SELECT * FROM ${t}`).all()))).toBe(before);
  });

  it('واحدة لكل اثنين مهما بدأ، ولا تُفتح مع النفس ولا مع غير موجود', async () => {
    const w = await world();
    const a = await w.dm(w.sara, w.noura, 'أهلا');
    await w.sync(w.noura);
    await w.noura.ops(['conv.open', { userId: w.sara.userId }], ['conv.open', { userId: w.noura.userId }], ['conv.open', { userId: '00000000-0000-4000-8000-000000000000' }]);
    expect(w.db.prepare('SELECT id FROM conversations').all()).toEqual([{ id: a.conv }]);
    await w.sync();
    expect(await w.noura.read(a.conv)).toEqual(['أهلا']);
  });

  it('النص الصريح يُرفض: لا محادثة مقروءة تدخل القاعدة من عميل خاطئ', async () => {
    const w = await world();
    const { conv, key } = await w.dm(w.sara, w.noura, 'أهلا');
    const good = await mc.sealMessage({ key, conv, id: 'message-id-plain-000', from: w.sara.userId, identity: w.sara.me, content: { type: 'text', body: 'x' } });
    for (const box of [{ body: 'صريح' }, { ...good, body: 'صريح' }, 'صريح', null, { ...good, c: 'صريح' }]) await w.sara.ops(['conv.send', { convId: conv, id: 'message-id-plain-000', box }]);
    expect(w.db.prepare("SELECT COUNT(*) AS n FROM conversation_messages WHERE id = 'message-id-plain-000'").get()).toEqual({ n: 0 });
  });

  it('الملف لطرفيه وحدهما، وبعد حذف رسالته لا يبقى', async () => {
    const w = await world();
    const { conv } = await w.dm(w.sara, w.noura, 'أهلا');
    await w.sync();
    const voice = crypto.getRandomValues(new Uint8Array(5000));
    const file = await mc.sealFile(voice);
    expect((await upload(w.owner, conv, file.bytes)).status).toBe(404);
    const { id: mediaId } = await (await upload(w.sara, conv, file.bytes)).json() as { id: string };
    const { id } = await w.sara.say(conv, { type: 'voice', media: { id: mediaId, ...file.secret } }, { mediaId });
    const got = await w.noura.raw(`/v1/conversations/media/${mediaId}`);
    expect(await mc.openFile(new Uint8Array(await got.arrayBuffer()), file.secret)).toEqual(voice);
    expect(got.headers.get('cache-control')).toBe('no-store');
    expect((await w.owner.raw(`/v1/conversations/media/${mediaId}`)).status).toBe(404);
    expect((await worker.fetch(new Request(`https://sync.test/v1/conversations/media/${mediaId}`), w.env, ctx)).status).toBe(401);
    await w.sara.ops(['conv.delete', { id, scope: 'everyone' }]);
    expect((await w.noura.raw(`/v1/conversations/media/${mediaId}`)).status).toBe(404);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM conversation_media').get()).toEqual({ n: 0 });
  });
});

describe('المجموعة', () => {
  async function group(w: Awaited<ReturnType<typeof world>>) {
    const { last } = await w.sara.ops(['conv.create', { name: 'سهرة الخميس', memberIds: [w.noura.userId] }]);
    const conv = `grp:${last}`;
    await w.sync();
    await w.sara.say(conv, { type: 'text', body: 'قبل المالك' });
    await w.sync();
    return conv;
  }

  it('يدخلها أي عضو بلا موافقة، ولا يصله ولا يفتح ما قبل دخوله، ويقرأ ما بعده', async () => {
    const w = await world();
    const conv = await group(w);
    // قبل دخوله: يعرف اسمها ومن فيها، لا كلمة منها
    expect(w.owner.rows('conversations')[0]).toMatchObject({ id: conv, name: 'سهرة الخميس' });
    expect(w.owner.members(conv).sort()).toEqual([w.sara.userId, w.noura.userId].sort());
    expect(w.owner.rows('conversation_messages')).toEqual([]);
    expect(w.owner.rows('conversation_keys')).toEqual([]);

    await w.owner.ops(['conv.join', { convId: conv }]);
    await w.sync();
    await w.noura.say(conv, { type: 'text', body: 'حياك' });
    await w.sync();
    expect(await w.owner.read(conv)).toEqual(['<join>', 'حياك']);
    await w.owner.pull(0);
    expect(await w.owner.read(conv)).toEqual(['<join>', 'حياك']);
    expect(await w.sara.read(conv)).toEqual(['قبل المالك', '<join>', 'حياك']);
  });

  it('حذف القديمة أو التفاعل عليها بعد دخوله لا يكشفها له، ولا يستطيع مسّها', async () => {
    const w = await world();
    const conv = await group(w);
    const old = w.sara.rows('conversation_messages')[0]!.id as string;
    await w.owner.ops(['conv.join', { convId: conv }]);
    await w.sync();
    const { key } = await w.noura.keyFor(conv);
    const heart = await mc.sealMessage({ key, conv, id: `r:${old}`, from: w.noura.userId, identity: w.noura.me, content: { emoji: '❤️' } });
    await w.noura.ops(['conv.react', { messageId: old, box: heart }]);
    await w.owner.ops(['conv.react', { messageId: old, box: heart }], ['conv.delete', { id: old, scope: 'everyone' }]);
    expect(w.db.prepare('SELECT user_id FROM conversation_reactions').all()).toEqual([{ user_id: w.noura.userId }]);
    await w.sara.ops(['conv.delete', { id: old, scope: 'everyone' }]);
    await w.sync();
    expect(w.owner.wire()).not.toContain(old);
    expect((await w.sara.read(conv))[0]).toBe('<محذوفة>');
  });

  it('رسالة كُتبت بلا اتصال قبل دخول عضو لا تدخل بمفتاح لا يفتحه، ويعيدها الجهاز بالمعرّف نفسه فيقرؤها', async () => {
    const w = await world();
    const conv = await group(w);
    const waiting = await w.sara.seal(conv, { type: 'text', body: 'كتبتها في الطيارة' });
    await w.owner.ops(['conv.join', { convId: conv }]);
    const first = await w.sara.ops(...waiting.list);
    expect(first['unsettledMessages']).toEqual([waiting.id]);
    await w.sara.pull();
    const again = await w.sara.say(conv, { type: 'text', body: 'كتبتها في الطيارة' }, { id: waiting.id });
    expect(again).not.toHaveProperty('unsettledMessages');
    await w.sync();
    expect((await w.owner.read(conv)).at(-1)).toBe('كتبتها في الطيارة');
    expect((await w.noura.read(conv)).at(-1)).toBe('كتبتها في الطيارة');
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM conversation_messages WHERE id = ?').get(waiting.id)).toEqual({ n: 1 });
  });

  it('مفتاح سُلّم لأعضاء الأمس لا يُحفظ بعد دخول عضو', async () => {
    const w = await world();
    const conv = await group(w);
    const seen = w.sara.rows('conversations')[0]!.members_rev;
    await w.owner.ops(['conv.join', { convId: conv }]);
    const stale = await mc.createConversationKey({ conv, by: w.sara.userId, identity: w.sara.me, members: [w.noura.me.public] });
    await w.sara.ops(['conv.key', { convId: conv, key: stale.sealed, membersRev: seen }]);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM conversation_keys WHERE key_id = ?').get(stale.key.id)).toEqual({ n: 0 });
  });

  it('من خرج يتوقف وصوله فورًا حتى بسحب كامل، ومن رجع يبدأ من رجوعه', async () => {
    const w = await world();
    const conv = await group(w);
    await w.noura.ops(['conv.leave', { convId: conv }]);
    await w.sync();
    await w.sara.say(conv, { type: 'text', body: 'بعد خروجها' });
    const fresh = await w.phone(w.noura.userId, w.noura.me);
    await fresh.pull();
    expect(fresh.rows('conversation_messages')).toEqual([]);
    expect(fresh.rows('conversation_keys')).toEqual([]);
    // ولا إشعار بعد خروجها
    expect(w.db.prepare("SELECT json_extract(meta, '$.n') AS n FROM notifications WHERE user_id = ? AND kind = 'MESSAGE'").get(w.noura.userId)).toEqual({ n: 1 });
    await fresh.ops(['conv.join', { convId: conv }]);
    await w.sync();
    await w.sara.say(conv, { type: 'text', body: 'رجعت' });
    await w.sync();
    await fresh.pull(0);
    expect(await fresh.read(conv)).toEqual(['<join>', 'رجعت']);
  });

  it('المشرف وحده يعدّلها، وإن خرج يستلمها أقدم من فيها، وآخر من يخرج لا يترك محتواها', async () => {
    const w = await world();
    const conv = await group(w);
    await w.noura.ops(['conv.update', { convId: conv, name: 'مسروقة' }]);
    await w.owner.ops(['conv.update', { convId: conv, name: 'مسروقة' }]);
    expect(w.db.prepare('SELECT name FROM conversations WHERE id = ?').get(conv)).toEqual({ name: 'سهرة الخميس' });
    await w.sara.ops(['conv.leave', { convId: conv }]);
    await w.noura.ops(['conv.update', { convId: conv, name: 'سهرة الجمعة' }]);
    expect(w.db.prepare('SELECT name FROM conversations WHERE id = ?').get(conv)).toEqual({ name: 'سهرة الجمعة' });
    await w.noura.ops(['conv.leave', { convId: conv }]);
    for (const t of ['conversation_messages', 'conversation_keys', 'conversation_reads', 'conversation_reactions']) expect(w.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get(), t).toEqual({ n: 0 });
    await w.owner.ops(['conv.join', { convId: conv }]);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM conversation_members WHERE left_at IS NULL').get()).toEqual({ n: 0 });
  });
});

describe('مفتاح الحساب', () => {
  /** ما يفعله الجهاز: يرفع الخزنة، ثم جهاز آخر لصاحبها يفتحها بالرمز. */
  const post = (p: Row, path: string, body: unknown) => p.raw(`/v1/conversations/vault${path}`, { method: 'POST', body: JSON.stringify(body) }) as Promise<Response>;
  const openVault = async (p: Row, kind: 'pin' | 'pair', code: string) => {
    const told = (await (await p.raw('/v1/conversations/vault')).json() as Row)[kind];
    if (!told) return { status: 404 } as Row;
    const { key, proof } = await mc.codeKeys({ kind, code, salt: told.salt, rounds: told.rounds, userId: p.userId });
    const res = await post(p, `/${kind}/open`, { proof });
    const body = await res.json() as Row;
    return { status: res.status, ...body, ring: res.ok ? await mc.unlockRing(body.vault, { kind, key, userId: p.userId }) as Row[] : null } as Row;
  };

  it('ينتقل لجهاز ثانٍ برمز لا يراه الخادم فيقرأ القديم، وخزنة النقل تسقط بعد عشر دقائق ولا تُفتح لغير صاحبها', async () => {
    const w = await world();
    const { conv } = await w.dm(w.sara, w.noura, 'قديمة');
    const code = mc.newPairCode();
    const sealed = await mc.lockRing([{ version: 1, identity: w.noura.me }], { kind: 'pair', code, userId: w.noura.userId });
    expect((await post(w.noura, '/pair', sealed)).status).toBe(200);
    expect(await (await w.owner.raw('/v1/conversations/vault')).json()).toEqual({ pin: null, pair: null });
    expect((await post(w.owner, '/pair/open', { proof: sealed.proof })).status).toBe(404);
    const got = await openVault(w.noura, 'pair', code.toLowerCase().replace('-', ' '));
    const second = await w.phone(w.noura.userId, got['ring'][0].identity);
    await second.pull();
    expect(await second.read(conv)).toEqual(['قديمة']);
    w.db.prepare('UPDATE message_vaults SET expires_at = expires_at - ?').run(PAIR_VAULT_MS + 1);
    expect((await openVault(w.noura, 'pair', code)).status).toBe(404);
    expect((await post(w.noura, '/pair/open', { proof: sealed.proof })).status).toBe(404);
  }, 30_000);

  it('الرقم السري: لا يكفي من سرق القاعدة، وعشر محاولات خاطئة معًا تقفله يومًا ولو جاءت الصحيحة بعدها', async () => {
    const w = await world();
    const me = w.noura;
    const sealed = await mc.lockRing([{ version: 1, identity: me.me }], { kind: 'pin', code: '٤٨٢٩١٧', userId: me.userId });
    expect((await post(me, '/pin', { ...sealed, rounds: 1000 })).status).toBe(400);
    expect((await post(me, '/pin', sealed)).status).toBe(200);
    // ما في القاعدة ليس ما رفعه الجهاز: لا الخزنة ولا الإثبات
    const stored = JSON.stringify(w.db.prepare('SELECT * FROM message_vaults').all());
    expect(stored).not.toContain(sealed.proof);
    expect(stored).not.toContain(sealed.vault.slice(0, 40));
    expect((await openVault(me, 'pin', '482917'))['ring'][0].identity.public).toEqual(me.me.public);

    expect(await openVault(me, 'pin', '000111')).toMatchObject({ status: 403, error: 'bad_code', left: 9 });
    const wrong = 'A'.repeat(43);
    const burst = await Promise.all(Array.from({ length: 30 }, () => post(me, '/pin/open', { proof: wrong })));
    expect(burst.every((r) => !r.ok)).toBe(true);
    expect(await openVault(me, 'pin', '482917')).toMatchObject({ status: 429, error: 'locked' });
    // بعد يوم: عدّ جديد، والصحيح يفتح
    w.db.prepare('UPDATE message_vaults SET locked_until = locked_until - ?').run(VAULT_LOCK_MS + 1);
    expect((await openVault(me, 'pin', '482917')).status).toBe(200);
  }, 30_000);

  it('جهاز فتح حسابًا بلا مفتاحه لا يقرأ شيئًا قديمًا، وتبديل المفتاح يلزم مفتاح محادثة جديدًا', async () => {
    const w = await world();
    const { conv } = await w.dm(w.sara, w.noura, 'قديمة');
    const stranger = await w.phone(w.noura.userId, await mc.createIdentity() as Row);
    await stranger.pull();
    expect(await stranger.read(conv)).toEqual(['<لا يُفتح>']);
    await stranger.ops(['message.identity', { version: 1, public: stranger.me.public }]); // النسخة الأولى مأخوذة
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM message_identities WHERE user_id = ?').get(w.noura.userId)).toEqual({ n: 1 });
    await stranger.ops(['message.identity', { version: 2, public: stranger.me.public }]);
    await w.sync();
    const [latest] = w.sara.rows('message_identities', (r) => r.user_id === w.noura.userId && r.version === 2);
    expect(latest!.proof).toBeNull(); // بلا شهادة القديم: التطبيق يقول «تغيّر مفتاح نورة»
    await w.sara.say(conv, { type: 'text', body: 'جديدة' });
    await stranger.pull();
    expect(await stranger.read(conv)).toEqual(['<لا يُفتح>', 'جديدة']);
  });
});

it('حذف الحساب يمسح محادثاته الخاصة للطرفين ورسائله في المجموعات، ولا يبقى له أثر، ويبقى لغيره ما كتبه', async () => {
  const w = await world();
  await w.dm(w.sara, w.noura, 'سر');
  const { last } = await w.noura.ops(['conv.create', { name: 'مجموعة', memberIds: [w.sara.userId, OWNER] }]);
  const conv = `grp:${last}`;
  await w.sync();
  await w.noura.say(conv, { type: 'text', body: 'من نورة' });
  await w.sync();
  await w.sara.say(conv, { type: 'text', body: 'من سارة' });
  await w.sync();
  w.db.prepare("UPDATE accounts SET lifecycle = 'PENDING_DELETE', purge_after = 1 WHERE user_id = ?").run(w.noura.userId);
  expect(await purgeAccount(w.env, Date.now(), w.noura.userId)).toBe(true);
  const tables = (w.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'accounts'").all() as Row[]).map((t) => t.name as string);
  for (const t of tables) expect(JSON.stringify(w.db.prepare(`SELECT * FROM "${t}"`).all()), t).not.toContain(w.noura.userId);
  expect(w.db.prepare('SELECT sender_id FROM conversation_messages').all()).toEqual([{ sender_id: w.sara.userId }]);
  expect(w.db.prepare("SELECT user_id FROM conversation_members WHERE role = 'owner'").all()).toHaveLength(1);
  // من كان عنده مفتاح نورة العام يقرأ ما كتبته سارة بمفتاح صنعته نورة
  await w.owner.pull();
  const k = w.owner.rows('conversation_keys', (r) => r.conv_id === conv)[0]!;
  expect(k.by_user).toBe(w.noura.userId); // ما وصل الجهاز قبل المسح باقٍ عليه
});
