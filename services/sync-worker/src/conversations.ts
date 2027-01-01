/**
 * المحادثات الخاصة والمجموعات. الهجرة 0078 تشرح الجداول، و`apps/web/lib/message-crypto.js` يشفر ما فيها.
 *
 * القواعد كلها في SQL، فلا تعتمد على ما يقوله الجهاز:
 *   - لا يخرج من محادثة شيء إلا لعضو فيها الآن، ومما كُتب بعد انضمامه. لا استثناء لمالك الخادم.
 *   - ما يصل هنا صندوق مشفر. النص الصريح يُرفض: لا محادثة خاصة مقروءة في القاعدة.
 *   - رسالة بمفتاح أقدم من آخر تغيّر في الأعضاء لا تُقبل: كان سيصل عضوًا لا يستطيع فتحها. يقول الرد أيها، فيعيد
 *     الجهاز إغلاقها بمفتاح جديد بالمعرّف نفسه.
 * العمليات تمر من `/v1/ops` كغيرها: الطابور دون اتصال وعدم التكرار والمعاملة الواحدة كما هي.
 */
import { MAX_MEDIA_BYTES, MAX_MEDIA_BYTES_PER_USER, isMediaHash } from '@vantara/domain';
import type { D1PreparedStatement, Env } from './types.ts';

export const MAX_GROUPS = 50;
export const PAIR_VAULT_MS = 10 * 60_000;
const MAX_BOX = 24_000;
const MAX_SEALED_KEY = 16_000;
const UNATTACHED_MEDIA_MS = 86_400_000;

export const CONVERSATION_TABLES = [
  ['conversations', 'id, kind, name, about, avatar_key, created_at, members_rev, rev'],
  ['conversation_members', 'conv_id, user_id, role, joined_at, left_at, rev'],
  ['conversation_messages', 'id, conv_id, sender_id, kind, box, media_id, created_at, deleted, born_rev, rev'],
  ['conversation_keys', 'conv_id, key_id, by_user, sealed, rev'],
  ['conversation_reactions', 'message_id, user_id, box, updated_at, rev'],
  ['conversation_reads', 'conv_id, user_id, read_at, rev'],
  ['message_identities', 'user_id, version, public_json, proof, created_at, rev'],
] as const;

type Scope = { sql: string; values: Array<string | number> };

/** عضو الآن في محادثة الصف، وبعلامة `?` واحدة. `born` يضيف «مما كُتب بعد انضمامه». */
const memberOf = (conv: string, born?: string) =>
  `EXISTS (SELECT 1 FROM conversation_members me WHERE me.conv_id = ${conv} AND me.user_id = ? AND me.left_at IS NULL${born ? ` AND ${born} >= me.since_rev` : ''})`;
const messageVisible = (idExpr: string) =>
  `EXISTS (SELECT 1 FROM conversation_messages v WHERE v.id = ${idExpr} AND ${memberOf('v.conv_id', 'v.born_rev')})`;

/** نطاق السحب لكل جدول هنا، أو null لجدول ليس منها. جدول جديد بلا نطاق مكتوب لا يخرج منه شيء. */
export function conversationScope(table: string, userId: string): Scope | null {
  if (!CONVERSATION_TABLES.some(([name]) => name === table)) return null;
  switch (table) {
    // المجموعة يعرفها أعضاء الخادم (يدخلها من شاء)، والخاص لا يعرف وجوده غير طرفيه
    case 'conversations': return { sql: ` AND (kind = 'group' OR ${memberOf('conversations.id')})`, values: [userId] };
    case 'conversation_members':
      return { sql: ` AND (EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_members.conv_id AND c.kind = 'group') OR ${memberOf('conversation_members.conv_id')})`, values: [userId] };
    case 'conversation_messages': return { sql: ` AND ${memberOf('conversation_messages.conv_id', 'conversation_messages.born_rev')}`, values: [userId] };
    case 'conversation_keys': return { sql: ` AND ${memberOf('conversation_keys.conv_id', 'conversation_keys.born_rev')}`, values: [userId] };
    case 'conversation_reactions': return { sql: ` AND ${messageVisible('conversation_reactions.message_id')}`, values: [userId] };
    case 'conversation_reads': return { sql: ` AND ${memberOf('conversation_reads.conv_id', 'conversation_reads.rev')}`, values: [userId] };
    // مفاتيح عامة: كل عضو يحتاج مفتاح من سيراسله
    case 'message_identities': return { sql: '', values: [] };
    default: return { sql: ' AND 0', values: [] };
  }
}

// ───────────── قراءة ما أرسله الجهاز ─────────────

type Payload = Record<string, unknown>;
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const pattern = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : null);
const convId = (v: unknown) => pattern(v, /^(?:dm|grp):[A-Za-z0-9:_.+-]{1,160}$/);
const messageId = (v: unknown) => pattern(v, /^[A-Za-z0-9_-]{16,80}$/);
const mediaId = (v: unknown) => pattern(v, /^[0-9a-f-]{36}$/);
const B64 = /^[A-Za-z0-9_-]+$/;

/** الصندوق بحقوله المعروفة وحدها: حقل زائد يعني نصًا تسرّب بجانبه، فيُرفض. */
function box(v: unknown): string | null {
  const b = v as Payload | null;
  if (!b || typeof b !== 'object' || b['v'] !== 1 || Object.keys(b).length !== 5) return null;
  if (!['k', 'n', 'c', 's'].every((f) => pattern(b[f], B64))) return null;
  const out = JSON.stringify(b);
  return out.length <= MAX_BOX ? out : null;
}
function sealedKey(v: unknown): { id: string; json: string } | null {
  const k = v as Payload | null;
  if (!k || typeof k !== 'object' || k['v'] !== 1 || Object.keys(k).length !== 4) return null;
  const id = pattern(k['id'], /^[A-Za-z0-9_-]{43}$/);
  const wraps = k['wraps'] as Record<string, unknown> | null;
  if (!id || !pattern(k['s'], B64) || !wraps || typeof wraps !== 'object') return null;
  if (!Object.entries(wraps).every(([to, w]) => /^[A-Za-z0-9_-]{43}$/.test(to) && pattern(w, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/))) return null;
  const json = JSON.stringify(k);
  return json.length <= MAX_SEALED_KEY ? { id, json } : null;
}

/** محادثة اثنين: معرّف واحد مهما كان البادئ. */
export const directId = (a: string, b: string) => `dm:${[a, b].sort().join('+')}`;

/** مجموعة بلا مشرف يستلمها أقدم من فيها. يُستدعى بعد خروج وبعد مسح حساب. */
export const PROMOTE_OWNER = `UPDATE conversation_members SET role = 'owner', rev = MAX(rev, ?)
  WHERE left_at IS NULL AND conv_id LIKE 'grp:%'
    AND NOT EXISTS (SELECT 1 FROM conversation_members o WHERE o.conv_id = conversation_members.conv_id AND o.role = 'owner' AND o.left_at IS NULL)
    AND user_id = (SELECT f.user_id FROM conversation_members f WHERE f.conv_id = conversation_members.conv_id AND f.left_at IS NULL ORDER BY f.joined_at, f.user_id LIMIT 1)`;

const CONTENT = {
  conversation_reactions: 'message_id IN (SELECT id FROM conversation_messages WHERE conv_id = ?)',
  conversation_messages: 'conv_id = ?', conversation_keys: 'conv_id = ?', conversation_reads: 'conv_id = ?', conversation_media: 'conv_id = ?',
} as const;

/**
 * عملية محادثة إلى SQL، أو undefined لعملية ليست منها، أو null لعملية فاسدة.
 */
export function conversationStatements(op: { opId: string; kind: string; payload: Payload }, userId: string, rev: number, now: number, db: Env['DB']): D1PreparedStatement[] | null | undefined {
  const p = op.payload;
  const run = (sql: string, ...values: unknown[]) => db.prepare(sql).bind(...values);
  /** تغيّر الأعضاء في هذه المعاملة: المفتاح القديم لا يصلح بعدها. */
  const membersChanged = (conv: string) =>
    run('UPDATE conversations SET members_rev = ?, rev = ? WHERE id = ? AND EXISTS (SELECT 1 FROM conversation_members m WHERE m.conv_id = conversations.id AND m.user_id = ? AND m.rev = ?)', rev, rev, conv, userId, rev);
  const event = (conv: string, kind: 'join' | 'leave') =>
    run(`INSERT INTO conversation_messages (id, conv_id, sender_id, kind, created_at, born_rev, rev)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM conversation_members m WHERE m.conv_id = ? AND m.user_id = ? AND m.rev = ?)
         ON CONFLICT (id) DO NOTHING`, `ev:${op.opId}`, conv, userId, kind, now, rev, rev, conv, userId, rev);
  const addMember = (conv: string, who: string, role: 'owner' | 'member') =>
    run(`INSERT INTO conversation_members (conv_id, user_id, role, joined_at, since_rev, rev)
         SELECT c.id, a.user_id, ?, ?, ?, ? FROM conversations c, accounts a
          WHERE c.id = ? AND c.rev = ? AND a.user_id = ? AND a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL
         ON CONFLICT (conv_id, user_id) DO NOTHING`, role, now, rev, rev, conv, rev, who);

  /** وقت الرسالة على الخادم، وبعد كل ما قبلها في محادثتها: دفعة واحدة كانت تعطي رسائلها وقتًا واحدًا فينقلب ترتيبها. `?` مرتان. */
  const AFTER_LAST = 'MAX(?, COALESCE((SELECT MAX(last.created_at) + 1 FROM conversation_messages last WHERE last.conv_id = ?), 0))';

  switch (op.kind) {
    case 'conv.open': {
      const peer = text(p['userId'], 80);
      if (!peer || peer === userId) return null;
      const id = directId(userId, peer);
      return [
        run(`INSERT INTO conversations (id, kind, created_by, created_at, members_rev, rev)
             SELECT ?, 'direct', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM accounts WHERE user_id = ? AND lifecycle = 'ACTIVE' AND suspended_at IS NULL)
             ON CONFLICT (id) DO NOTHING`, id, userId, now, rev, rev, peer),
        addMember(id, userId, 'member'),
        addMember(id, peer, 'member'),
      ];
    }

    case 'conv.create': {
      const name = text(p['name'], 40);
      const avatar = p['avatarKey'] ?? null;
      if (!name || (avatar !== null && !isMediaHash(avatar as string))) return null;
      const id = `grp:${op.opId}`;
      if (!convId(id)) return null;
      const others = Array.isArray(p['memberIds']) ? [...new Set(p['memberIds'].filter((u): u is string => typeof u === 'string' && u !== userId))].slice(0, 20) : [];
      return [
        run(`INSERT INTO conversations (id, kind, name, about, avatar_key, created_by, created_at, members_rev, rev)
             SELECT ?, 'group', ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM conversations WHERE kind = 'group') < ?
             ON CONFLICT (id) DO NOTHING`, id, name, text(p['about'], 200), avatar, userId, now, rev, rev, MAX_GROUPS),
        addMember(id, userId, 'owner'),
        ...others.map((who) => addMember(id, who, 'member')),
      ];
    }

    // يدخلها أي عضو في الخادم بلا موافقة. البداية رقم هذه المعاملة: ما كُتب قبلها لا يُقرأ أبدًا، ومن رجع يبدأ من رجوعه.
    case 'conv.join': {
      const conv = convId(p['convId']);
      if (!conv) return null;
      return [
        run(`INSERT INTO conversation_members (conv_id, user_id, role, joined_at, since_rev, rev)
             SELECT c.id, ?, 'member', ?, ?, ? FROM conversations c
              WHERE c.id = ? AND c.kind = 'group' AND EXISTS (SELECT 1 FROM conversation_members m WHERE m.conv_id = c.id AND m.left_at IS NULL)
             ON CONFLICT (conv_id, user_id) DO UPDATE SET role = 'member', joined_at = excluded.joined_at, since_rev = excluded.since_rev, left_at = NULL, rev = excluded.rev
              WHERE conversation_members.left_at IS NOT NULL`, userId, now, rev, rev, conv),
        membersChanged(conv),
        event(conv, 'join'),
      ];
    }

    case 'conv.leave': {
      const conv = convId(p['convId']);
      if (!conv) return null;
      const empty = "NOT EXISTS (SELECT 1 FROM conversation_members m WHERE m.conv_id = ? AND m.left_at IS NULL) AND ? LIKE 'grp:%'";
      return [
        run(`UPDATE conversation_members SET left_at = ?, role = 'member', rev = ?
              WHERE conv_id = ? AND user_id = ? AND left_at IS NULL AND conv_id LIKE 'grp:%'`, now, rev, conv, userId),
        membersChanged(conv),
        event(conv, 'leave'),
        run(PROMOTE_OWNER, rev),
        // آخر من خرج يطفئ النور: مجموعة بلا أحد لا يبقى محتواها
        ...Object.entries(CONTENT).map(([table, where]) => run(`DELETE FROM ${table} WHERE ${where} AND ${empty}`, conv, conv, conv)),
      ];
    }

    case 'conv.update': {
      const conv = convId(p['convId']);
      const name = text(p['name'], 40);
      const avatar = p['avatarKey'] ?? null;
      if (!conv || (avatar !== null && !isMediaHash(avatar as string)) || (!name && !avatar)) return null;
      return [
        run(`UPDATE conversations SET name = COALESCE(?, name), avatar_key = COALESCE(?, avatar_key), rev = ?
              WHERE id = ? AND kind = 'group' AND EXISTS (SELECT 1 FROM conversation_members m WHERE m.conv_id = conversations.id AND m.user_id = ? AND m.role = 'owner' AND m.left_at IS NULL)`, name, avatar, rev, conv, userId),
      ];
    }

    /** `membersRev` ما رآه الجهاز حين سلّم المفتاح: دخل أحد بعدها فالمفتاح ناقص ولا يُحفظ. */
    case 'conv.key': {
      const conv = convId(p['convId']);
      const key = sealedKey(p['key']);
      const seen = Number.isSafeInteger(p['membersRev']) ? Number(p['membersRev']) : -1;
      if (!conv || !key) return null;
      return [
        run(`INSERT INTO conversation_keys (conv_id, key_id, by_user, sealed, born_rev, rev)
             SELECT c.id, ?, ?, ?, ?, ? FROM conversations c WHERE c.id = ? AND (c.members_rev = ? OR c.members_rev = ?) AND ${memberOf('c.id')}
             ON CONFLICT (conv_id, key_id) DO NOTHING`, key.id, userId, key.json, rev, rev, conv, seen, rev, userId),
      ];
    }

    case 'conv.send': {
      const conv = convId(p['convId']);
      const id = messageId(p['id']);
      const sealed = box(p['box']);
      const media = p['mediaId'] == null ? null : mediaId(p['mediaId']);
      if (!conv || !id || !sealed || (p['mediaId'] != null && !media)) return null;
      return [
        run(`INSERT INTO conversation_messages (id, conv_id, sender_id, kind, box, media_id, created_at, born_rev, rev)
             SELECT ?, c.id, ?, 'sealed', ?, ?, ${AFTER_LAST}, ?, ? FROM conversations c
              WHERE c.id = ? AND ${memberOf('c.id')}
                AND EXISTS (SELECT 1 FROM conversation_keys k WHERE k.conv_id = c.id AND k.key_id = ? AND k.born_rev >= c.members_rev)
                AND (? IS NULL OR EXISTS (SELECT 1 FROM conversation_media d WHERE d.id = ? AND d.conv_id = c.id AND d.owner_id = ?))
             ON CONFLICT (id) DO NOTHING`,
        id, userId, sealed, media, now, conv, rev, rev, conv, userId, (p['box'] as Payload)['k'], media, media, userId),
        // إشعار واحد لكل محادثة يتجمّع. لا نص ولا اسم عمل: الخادم لا يعرفهما، والتطبيق المفتوح يعرض النص بعد فتحه
        run(`INSERT INTO notifications (id, user_id, kind, actor_id, series_ref, body, meta, link, read, seen, created_at, rev)
             SELECT 'conv:' || m.conv_id || ':' || m.user_id, m.user_id, 'MESSAGE', ?, NULL,
                    CASE c.kind WHEN 'direct' THEN 'أرسل لك رسالة خاصة' ELSE 'رسالة جديدة في ' || c.name END, '{"n":1}', 'vantara://chat/' || m.conv_id, 0, 0, ?, ?
               FROM conversation_members m JOIN conversations c ON c.id = m.conv_id JOIN accounts a ON a.user_id = m.user_id
              WHERE m.conv_id = ? AND m.user_id <> ? AND m.left_at IS NULL AND a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL
                AND EXISTS (SELECT 1 FROM conversation_messages WHERE id = ? AND rev = ?)
             ON CONFLICT (id) DO UPDATE SET actor_id = excluded.actor_id, body = excluded.body,
               meta = json_set('{}', '$.n', CASE WHEN notifications.read = 0 AND json_valid(notifications.meta) THEN COALESCE(json_extract(notifications.meta, '$.n'), 1) + 1 ELSE 1 END),
               read = 0, seen = 0, created_at = excluded.created_at, rev = excluded.rev`,
        userId, now, rev, conv, userId, id, rev),
      ];
    }

    case 'conv.react': {
      const id = messageId(p['messageId']);
      const sealed = p['box'] === null ? null : box(p['box']);
      if (!id || (p['box'] !== null && !sealed)) return null;
      return [
        run(`INSERT INTO conversation_reactions (message_id, user_id, box, updated_at, rev)
             SELECT ?, ?, ?, ?, ? WHERE ${messageVisible('?')} AND EXISTS (SELECT 1 FROM conversation_messages WHERE id = ? AND deleted = 0)
             ON CONFLICT (message_id, user_id) DO UPDATE SET box = excluded.box, updated_at = excluded.updated_at, rev = excluded.rev`, id, userId, sealed, now, rev, id, userId, id),
      ];
    }

    /** للجميع: كاتبها، أو مشرف المجموعة. مالك الخادم ليس طرفًا فلا صلاحية له هنا. */
    case 'conv.delete': {
      const id = messageId(p['id']);
      if (!id) return null;
      if (p['scope'] === 'me') return [run('INSERT INTO majlis_hidden (user_id, target, hidden_at, rev) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, target) DO NOTHING', userId, `conv:${id}`, now, rev)];
      if (p['scope'] !== 'everyone') return null;
      const mine = `kind = 'sealed' AND ${memberOf('conversation_messages.conv_id', 'conversation_messages.born_rev')}
        AND (sender_id = ? OR EXISTS (SELECT 1 FROM conversation_members o WHERE o.conv_id = conversation_messages.conv_id AND o.user_id = ? AND o.role = 'owner' AND o.left_at IS NULL))`;
      return [
        run(`DELETE FROM conversation_media WHERE id IN (SELECT media_id FROM conversation_messages WHERE id = ? AND deleted = 0 AND ${mine})`, id, userId, userId, userId),
        run(`UPDATE conversation_messages SET deleted = CASE WHEN sender_id = ? THEN 1 ELSE 2 END, box = NULL, media_id = NULL, rev = ? WHERE id = ? AND deleted = 0 AND ${mine}`, userId, rev, id, userId, userId, userId),
        run('UPDATE conversation_reactions SET box = NULL, rev = ? WHERE message_id = ? AND box IS NOT NULL AND EXISTS (SELECT 1 FROM conversation_messages WHERE id = ? AND rev = ?)', rev, id, id, rev),
      ];
    }

    case 'conv.read': {
      const conv = convId(p['convId']);
      const at = Math.min(Number.isFinite(p['at']) ? Number(p['at']) : now, now);
      if (!conv) return null;
      return [
        run(`INSERT INTO conversation_reads (conv_id, user_id, read_at, rev) SELECT ?, ?, ?, ? WHERE ${memberOf('?')}
             ON CONFLICT (conv_id, user_id) DO UPDATE SET read_at = excluded.read_at, rev = excluded.rev WHERE excluded.read_at > conversation_reads.read_at`, conv, userId, at, rev, conv, userId),
      ];
    }

    /**
     * مفتاح الحساب العام. النسخة التالية وحدها تُقبل، فلا يمحو جهاز متأخر مفتاحًا أحدث. الأجهزة الأخرى تفحص الشهادة
     * (`proof`) بنفسها ولا تأخذ بكلمة الخادم. وكل محادثاته تحتاج مفتاحًا جديدًا يفتحه المفتاح الجديد.
     */
    case 'message.identity': {
      const version = Number(p['version']);
      const pub = p['public'] as Payload | null;
      const proof = p['proof'] == null ? null : pattern(p['proof'], B64);
      if (!Number.isSafeInteger(version) || version < 1 || !pub || pub['v'] !== 1) return null;
      const [kem, sig] = [pattern(pub['kem'], /^[A-Za-z0-9_-]{87}$/), pattern(pub['sig'], /^[A-Za-z0-9_-]{87}$/)];
      if (!kem || !sig || (p['proof'] != null && !proof)) return null;
      return [
        run(`INSERT INTO message_identities (user_id, version, public_json, proof, created_at, rev)
             SELECT ?, ?, ?, ?, ?, ? WHERE COALESCE((SELECT MAX(version) FROM message_identities WHERE user_id = ?), 0) = ? - 1
             ON CONFLICT (user_id, version) DO NOTHING`, userId, version, JSON.stringify({ v: 1, kem, sig }), proof, now, rev, userId, version),
        run(`UPDATE conversations SET members_rev = ?, rev = ?
              WHERE id IN (SELECT conv_id FROM conversation_members WHERE user_id = ? AND left_at IS NULL)
                AND EXISTS (SELECT 1 FROM message_identities WHERE user_id = ? AND version = ? AND rev = ?)`, rev, rev, userId, userId, version, rev),
      ];
    }

    default:
      return undefined;
  }
}

/** ما أُرسل ولم يدخل: مفتاحه قديم، أو صاحبه لم يعد عضوًا. الجهاز يسحب ثم يعيد إغلاقها أو يقول لصاحبها. */
export async function unsettledMessages(ops: ReadonlyArray<{ kind: string; payload: Payload }>, userId: string, env: Env): Promise<string[]> {
  const ids = [...new Set(ops.filter((op) => op.kind === 'conv.send').map((op) => messageId(op.payload['id'])).filter((id): id is string => id !== null))];
  if (!ids.length) return [];
  const { results } = await env.DB.prepare('SELECT id FROM conversation_messages WHERE id IN (SELECT value FROM json_each(?)) AND sender_id = ?').bind(JSON.stringify(ids), userId).all<{ id: string }>();
  const kept = new Set((results ?? []).map((r) => r.id));
  return ids.filter((id) => !kept.has(id));
}

// ───────────── مسح حساب ─────────────

const DIRECT_OF = "SELECT conv_id FROM conversation_members WHERE user_id = ? AND conv_id LIKE 'dm:%'";
/**
 * محادثاته الخاصة تُمسح للطرفين: نصفها بلا النصف الآخر لا يعني شيئًا. ورسائله في المجموعات تُمسح، ومفاتيحها تبقى
 * بلا نسبة إليه: غيره يحتاجها ليقرأ ما كتبه هو. كل عبارة بعلامة `?` واحدة، والترتيب مقصود (الأعضاء آخرًا).
 */
export const CONVERSATION_WIPE: ReadonlyArray<string> = [
  'DELETE FROM conversation_reactions WHERE message_id IN (SELECT id FROM conversation_messages WHERE sender_id = ?)',
  `DELETE FROM conversation_reactions WHERE message_id IN (SELECT id FROM conversation_messages WHERE conv_id IN (${DIRECT_OF}))`,
  ...['conversation_messages', 'conversation_keys', 'conversation_reads', 'conversation_media'].map((t) => `DELETE FROM ${t} WHERE conv_id IN (${DIRECT_OF})`),
  "DELETE FROM notifications WHERE link LIKE 'vantara://chat/dm:%' AND instr(link, ?) > 0",
  "UPDATE conversation_keys SET by_user = '~deleted' WHERE by_user = ?",
  'UPDATE conversations SET created_by = NULL WHERE created_by = ?',
  `DELETE FROM conversations WHERE id IN (${DIRECT_OF})`,
  "DELETE FROM conversation_members WHERE conv_id LIKE 'dm:%' AND instr(conv_id, ?) > 0",
];
export const CONVERSATION_PERSONAL: ReadonlyArray<readonly [string, string]> = [
  ['conversation_reactions', 'user_id'], ['conversation_messages', 'sender_id'], ['conversation_reads', 'user_id'], ['conversation_media', 'owner_id'],
  ['conversation_members', 'user_id'], ['message_identities', 'user_id'], ['message_vaults', 'user_id'],
];

// ───────────── المسارات: الملفات وخزنة المفتاح ─────────────

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

/**
 *   POST /v1/conversations/media?conv=…   بايتات مشفرة ← { id }. لعضو في المحادثة.
 *   GET  /v1/conversations/media/<id>     لعضو يرى الرسالة التي تحملها. بلا رابط عام وبلا تخزين وسيط.
 *   /v1/conversations/vault…              خزنة صاحب الجلسة وحده (vaultRoute).
 */
export async function conversationRoute(path: string, url: URL, request: Request, env: Env, userId: string, now: number, encode: (bytes: Uint8Array) => string, decode: (text: string) => Uint8Array, readBody: (request: Request, max: number) => Promise<Uint8Array | 'too_large'>): Promise<Response | null> {
  if (path === '/v1/conversations/media' && request.method === 'POST') {
    const conv = convId(url.searchParams.get('conv'));
    const member = conv && await env.DB.prepare(`SELECT 1 AS ok WHERE ${memberOf('?')}`).bind(conv, userId).first<{ ok: number }>();
    if (!member) return reply({ error: 'not_found' }, 404);
    const bytes = await readBody(request, MAX_MEDIA_BYTES);
    if (bytes === 'too_large') return reply({ error: 'too_large', max: MAX_MEDIA_BYTES }, 413);
    if (!bytes.length) return reply({ error: 'empty' }, 400);
    // رفع انقطع قبل رسالته: يُنظَّف مع الرفع التالي، ولا يأكل حصة صاحبه
    await env.DB.prepare('DELETE FROM conversation_media WHERE owner_id = ? AND created_at < ? AND NOT EXISTS (SELECT 1 FROM conversation_messages m WHERE m.media_id = conversation_media.id)').bind(userId, now - UNATTACHED_MEDIA_MS).run();
    const id = crypto.randomUUID();
    const saved = await env.DB.prepare(
      `INSERT INTO conversation_media (id, conv_id, owner_id, size, data, created_at)
       SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COALESCE(SUM(size), 0) FROM conversation_media WHERE owner_id = ?) + ? <= ?`,
    ).bind(id, conv, userId, bytes.length, encode(bytes), now, userId, bytes.length, MAX_MEDIA_BYTES_PER_USER).run();
    return saved.meta?.changes ? reply({ id, size: bytes.length }) : reply({ error: 'quota' }, 413);
  }

  if (path.startsWith('/v1/conversations/media/') && request.method === 'GET') {
    const id = mediaId(path.slice('/v1/conversations/media/'.length));
    const row = id && await env.DB.prepare(
      `SELECT d.data FROM conversation_media d WHERE d.id = ? AND EXISTS (SELECT 1 FROM conversation_messages m WHERE m.media_id = d.id AND ${memberOf('m.conv_id', 'm.born_rev')})`,
    ).bind(id, userId).first<{ data: string }>();
    if (!row) return reply({ error: 'not_found' }, 404);
    return new Response(decode(row.data).slice().buffer as ArrayBuffer, { headers: { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff' } });
  }

  return vaultRoute(path, request, env, userId, now, encode, decode);
}

// ───────────── خزنة المفاتيح ─────────────

/** عشر محاولات خاطئة، ثم يوم كامل. رمز النقل المؤقت يسقط بدل أن يُقفل. */
export const VAULT_TRIES = 10;
export const VAULT_LOCK_MS = 86_400_000;
/** أقل كلفة تُقبل لكل تجربة (PBKDF2-SHA256). الجهاز يرفض ما دونها أيضًا، فلا يخفضها خادم معدّل. */
export const VAULT_ROUNDS = 600_000;

const VAULT_PATHS: Record<string, { kind: 'pin' | 'pair'; open: boolean }> = {
  '/v1/conversations/vault/pin': { kind: 'pin', open: false },
  '/v1/conversations/vault/pin/open': { kind: 'pin', open: true },
  '/v1/conversations/vault/pair': { kind: 'pair', open: false },
  '/v1/conversations/vault/pair/open': { kind: 'pair', open: true },
};

const te = new TextEncoder();
/** مفتاحان من سر الخادم: واحد يغلّف الخزنة، وواحد يبصم الإثبات. */
async function pepper(env: Env, purpose: 'wrap' | 'proof') {
  const base = await crypto.subtle.importKey('raw', te.encode(env.VANTARA_DEVICE_PEPPER), 'HKDF', false, ['deriveKey']);
  const from = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: te.encode(`vantara message vault ${purpose}`) };
  return purpose === 'wrap'
    ? crypto.subtle.deriveKey(from, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    : crypto.subtle.deriveKey(from, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
}

/**
 *   GET    /v1/conversations/vault              ما يوجد لصاحب الجلسة: الملح والكلفة وما بقي من محاولات. بلا الخزنة نفسها.
 *   POST   /v1/conversations/vault/<نوع>        { salt, rounds, vault, proof } يستبدل ما قبله.
 *   POST   /v1/conversations/vault/<نوع>/open   { proof } ← { vault }، أو 403 وما بقي، أو 429 ومتى يُفتح.
 *   DELETE /v1/conversations/vault/<نوع>
 */
async function vaultRoute(path: string, request: Request, env: Env, userId: string, now: number, encode: (bytes: Uint8Array) => string, decode: (text: string) => Uint8Array): Promise<Response | null> {
  type Row = { kind: string; salt: string; rounds: number; vault: string; proof: string; tries: number; locked_until: number | null };
  if (path === '/v1/conversations/vault' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT kind, salt, rounds, tries, locked_until FROM message_vaults WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)').bind(userId, now).all<Row>();
    const told = (kind: string) => {
      const r = (results ?? []).find((x) => x.kind === kind);
      const locked = r?.locked_until && r.locked_until > now ? r.locked_until : null;
      return r ? { salt: r.salt, rounds: r.rounds, left: locked ? 0 : Math.max(0, VAULT_TRIES - (r.locked_until ? 0 : r.tries)), lockedUntil: locked } : null;
    };
    return reply({ pin: told('pin'), pair: told('pair') });
  }
  const place = VAULT_PATHS[path];
  if (!place) return null;
  const { kind, open } = place;
  if (request.method === 'DELETE' && !open) {
    await env.DB.prepare('DELETE FROM message_vaults WHERE user_id = ? AND kind = ?').bind(userId, kind).run();
    return reply({ ok: true });
  }
  if (request.method !== 'POST') return null;
  const body = (await request.json().catch(() => null)) as Payload | null;
  const proof = pattern(body?.['proof'], /^[A-Za-z0-9_-]{43}$/);
  if (!body || !proof) return reply({ error: 'bad_request' }, 400);
  const aad = te.encode(`${userId}|${kind}`);
  const print = async () => encode(new Uint8Array(await crypto.subtle.sign('HMAC', await pepper(env, 'proof'), te.encode(`${userId}|${kind}|${proof}`))));

  if (!open) {
    const salt = pattern(body['salt'], /^[A-Za-z0-9_-]{22}$/);
    const vault = pattern(body['vault'], B64);
    const rounds = Number(body['rounds']);
    if (!salt || !vault || vault.length > 12_000 || !Number.isSafeInteger(rounds) || rounds < VAULT_ROUNDS || rounds > 10_000_000) return reply({ error: 'bad_request' }, 400);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, await pepper(env, 'wrap'), te.encode(vault)));
    await env.DB.prepare(
      `INSERT INTO message_vaults (user_id, kind, salt, rounds, vault, proof, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, kind) DO UPDATE SET salt = excluded.salt, rounds = excluded.rounds, vault = excluded.vault, proof = excluded.proof,
         tries = 0, locked_until = NULL, created_at = excluded.created_at, expires_at = excluded.expires_at`,
    ).bind(userId, kind, salt, rounds, `${encode(iv)}.${encode(wrapped)}`, await print(), now, kind === 'pair' ? now + PAIR_VAULT_MS : null).run();
    return reply({ ok: true });
  }

  // المحاولة تُحسب قبل أن تُفحص: مئة طلب معًا لا تأخذ أكثر من حدها. والقفل الذي انتهى يبدأ عدًّا جديدًا
  await env.DB.prepare(
    `UPDATE message_vaults SET tries = CASE WHEN locked_until IS NOT NULL THEN 1 ELSE tries + 1 END, locked_until = NULL
      WHERE user_id = ? AND kind = ? AND (locked_until IS NULL OR locked_until <= ?)`,
  ).bind(userId, kind, now).run();
  const row = await env.DB.prepare('SELECT * FROM message_vaults WHERE user_id = ? AND kind = ? AND (expires_at IS NULL OR expires_at > ?)').bind(userId, kind, now).first<Row>();
  if (!row) return reply({ error: 'not_found' }, 404);
  if (row.locked_until && row.locked_until > now) return reply({ error: 'locked', until: row.locked_until }, 429);
  if (row.tries <= VAULT_TRIES && await print() === row.proof) {
    await env.DB.prepare('UPDATE message_vaults SET tries = 0 WHERE user_id = ? AND kind = ?').bind(userId, kind).run();
    const [iv, sealed] = row.vault.split('.') as [string, string];
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv).slice(), additionalData: aad }, await pepper(env, 'wrap'), decode(sealed).slice()).catch(() => null);
    // سر الخادم تغيّر: الخزنة لا تُفتح بأي رمز، فلا يُقال لصاحبها إن رقمه خطأ
    return plain ? reply({ vault: new TextDecoder().decode(plain) }) : reply({ error: 'lost' }, 410);
  }
  if (row.tries < VAULT_TRIES) return reply({ error: 'bad_code', left: VAULT_TRIES - row.tries }, 403);
  if (kind === 'pair') await env.DB.prepare("DELETE FROM message_vaults WHERE user_id = ? AND kind = 'pair'").bind(userId).run();
  else await env.DB.prepare("UPDATE message_vaults SET locked_until = ? WHERE user_id = ? AND kind = 'pin' AND locked_until IS NULL").bind(now + VAULT_LOCK_MS, userId).run();
  return kind === 'pair' ? reply({ error: 'not_found' }, 404) : reply({ error: 'locked', until: now + VAULT_LOCK_MS }, 429);
}
