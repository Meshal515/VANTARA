import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
// @ts-expect-error ملف عميل بلا أنواع
import * as mc from '../../../apps/web/lib/message-crypto.js';
import { createAccount } from './accounts.ts';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'conversations-upgrade-secret-at-least-32-chars';
const A = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const B = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const DIR = join(import.meta.dirname, '../migrations');
const NEW = '0078_conversations.sql';
const ctx = { waitUntil: () => {} };
const settings = { VANTARA_SESSION_SECRET: SECRET, VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars', VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x', VANTARA_OWNERS: A };

const client = (env: ReturnType<typeof sqliteEnv>['env']) => {
  let seq = 0;
  const call = async (as: string, path: string, body?: unknown) =>
    worker.fetch(new Request(`https://sync.test${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${await mintToken(as, SECRET)}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, ctx);
  return {
    pull: async (as: string) => ((await (await call(as, '/v1/sync?since=0')).json()) as { changes: Record<string, Array<Record<string, unknown>>> }).changes,
    ops: async (as: string, ...list: Array<[string, Record<string, unknown>]>) => call(as, '/v1/ops', { ops: list.map(([kind, payload]) => ({ opId: `op-up-${++seq}`, kind, payload })) }),
  };
};

it('خادم قائم: كل ما كان عند أعضائه يبقى لهم كما هو، ومن يدخل بعد التحديث يبدأ من دخوله', async () => {
  // قاعدة بلا 0078، فيها محادثة قائمة، ثم تُطبَّق الهجرة عليها حيّة
  const { env, db } = sqliteEnv(settings);
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>) db.exec(`PRAGMA foreign_keys = OFF; DROP TABLE "${name}"`);
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.sql') && x < NEW).sort()) db.exec(readFileSync(join(DIR, f), 'utf8'));
  db.exec(`
    UPDATE sync_state SET rev = 40;
    INSERT INTO majlis_messages (id, sender_id, kind, body, created_at, rev) VALUES ('old-msg', '${B}', 'text', 'من قبل التحديث', 10, 30);
    INSERT INTO recommendations (id, from_id, to_id, series_ref, message, state, created_at, rev, audience) VALUES ('old-rec', '${B}', NULL, 's', 'رشحته قبل التحديث', 'SENT', 11, 31, 'MAJLIS');
    INSERT INTO frames (id, from_id, to_id, source_id, series_title, chapter_label, work_json, chapter_json, pages_json, message, created_at, rev, audience, broadcast) VALUES ('old-frame', '${B}', '${B}', 's', 'ع', 'ف', '{}', '{}', '[]', 'لقطة قبل التحديث', 12, 32, 'MAJLIS', 1);
    INSERT INTO majlis_reactions (target_kind, target_id, user_id, emoji, updated_at, rev) VALUES ('rec', 'old-rec', '${A}', '🔥', 13, 33);`);
  const before = await tables(db);
  db.exec(readFileSync(join(DIR, NEW), 'utf8'));
  expect(await tables(db)).toEqual(before);

  const t = client(env);
  const made = await createAccount(env, Date.now(), { username: 'late', displayName: 'late' });
  const late = made.ok ? made.account.userId : '';
  for (const old of [A, B]) {
    const seen = await t.pull(old);
    expect(seen['majlis_messages']).toMatchObject([{ id: 'old-msg', body: 'من قبل التحديث' }]);
    expect(seen['recommendations']).toMatchObject([{ id: 'old-rec' }]);
    expect(seen['frames']).toMatchObject([{ id: 'old-frame' }]);
    expect(seen['majlis_reactions']).toMatchObject([{ emoji: '🔥' }]);
  }
  const seen = await t.pull(late);
  for (const table of ['majlis_messages', 'recommendations', 'frames', 'majlis_reactions']) expect(seen[table], table).toEqual([]);
});

/** الصفوف القائمة بأعمدتها القديمة. */
async function tables(db: DatabaseSync) {
  const out: Record<string, unknown> = {};
  for (const [name, cols] of [['accounts', 'user_id, username, rev'], ['majlis_messages', 'id, body, created_at, rev'], ['recommendations', 'id, message, rev'], ['frames', 'id, message, rev'], ['majlis_reactions', 'target_id, emoji, rev']]) out[name!] = db.prepare(`SELECT ${cols} FROM ${name}`).all().map((r) => ({ ...r }));
  return out;
}

it('مجلس الخادم: التفاعل على رسالة نصية يصل كاتبها، وعلى رسالة محذوفة لا', async () => {
  const { env, db } = sqliteEnv(settings);
  const t = client(env);
  await t.ops(B, ['majlis.send', { kind: 'text', body: 'هلا' }]);
  const id = (db.prepare('SELECT id FROM majlis_messages').get() as { id: string }).id;
  await t.ops(A, ['majlis.react', { targetKind: 'msg', targetId: id, emoji: '😂' }]);
  expect((await t.pull(B))['majlis_reactions']).toMatchObject([{ target_kind: 'msg', target_id: id, emoji: '😂' }]);
  expect(db.prepare("SELECT user_id, body FROM notifications WHERE kind = 'REACTION'").get()).toEqual({ user_id: B, body: '😂' });
  await t.ops(B, ['majlis.delete', { target: `msg:${id}`, scope: 'everyone' }]);
  await t.ops(A, ['majlis.react', { targetKind: 'msg', targetId: id, emoji: '🔥' }]);
  expect(db.prepare('SELECT emoji FROM majlis_reactions').get()).toEqual({ emoji: '😂' });
});

describe('الكلفة على الخطة المجانية (100 ألف صف مكتوب يوميًا)', () => {
  /** صفوف D1 المكتوبة: الصف، وصف لكل فهرس دخله (developers.cloudflare.com/d1/platform/pricing). التحديث يعدّ فهارس ما تغيّر. */
  function meter(db: DatabaseSync) {
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map((r) => r.name);
    const info = Object.fromEntries(names.map((name) => {
      const columns = db.prepare(`PRAGMA table_info("${name}")`).all() as Array<{ name: string; pk: number }>;
      const rowless = /WITHOUT ROWID\s*$/i.test(String((db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name) as { sql: string }).sql));
      const indexes = (db.prepare(`PRAGMA index_list("${name}")`).all() as Array<{ name: string; origin: string; partial: number }>)
        .filter((i) => !i.partial && !(rowless && i.origin === 'pk'))
        .map((i) => (db.prepare(`PRAGMA index_info("${i.name}")`).all() as Array<{ name: string }>).map((c) => c.name));
      return [name, { pk: columns.filter((c) => c.pk).map((c) => c.name), indexes }];
    }));
    const shot = () => new Map(names.flatMap((name) => (db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>).map((r) => [`${name}|${info[name]!.pk.map((c) => r[c]).join('|')}`, { name, r }] as const)));
    return async (work: () => Promise<unknown>) => {
      const a = shot();
      await work();
      let written = 0;
      for (const [key, { name, r }] of shot()) {
        const was = a.get(key)?.r;
        if (!was) written += 1 + info[name]!.indexes.length;
        else {
          const changed = Object.keys(r).filter((c) => r[c] !== was[c]);
          if (changed.length) written += 1 + info[name]!.indexes.filter((i) => i.some((c) => changed.includes(c))).length;
        }
      }
      return written;
    };
  }

  it('رسالة خاصة، ورسالة في مجموعة من عشرة، وفتح محادثة', async () => {
    const { env, db } = sqliteEnv(settings);
    const t = client(env);
    const people = [A, B];
    while (people.length < 10) {
      const made = await createAccount(env, Date.now(), { username: `m_${people.length}`, displayName: 'عضو' }, undefined, { overLimit: true });
      if (made.ok) people.push(made.account.userId);
    }
    const ids = await Promise.all(people.map(() => mc.createIdentity()));
    for (const [i, who] of people.entries()) await t.ops(who, ['message.identity', { version: 1, public: ids[i]!.public }]);
    const measure = meter(db);
    let n = 0;
    const talk = async (conv: string, before: Array<[string, Record<string, unknown>]>, to: number[]) => {
      const { key, sealed } = await mc.createConversationKey({ conv, by: A, identity: ids[0], members: to.map((i) => ids[i]!.public) });
      const send = async (prefix: Array<[string, Record<string, unknown>]>) => {
        const id = `message-cost-${++n}-00000`;
        const box = await mc.sealMessage({ key, conv, id, from: A, identity: ids[0], content: { type: 'text', body: 'هلا، متى نبدأ الحلقة الليلة؟' } });
        expect(await (await t.ops(A, ...prefix, ['conv.send', { convId: conv, id, box }])).json()).not.toHaveProperty('unsettledMessages');
        return JSON.stringify(box).length;
      };
      await send([...before, ['conv.key', { convId: conv, key: sealed, membersRev: (db.prepare('SELECT members_rev AS r FROM conversations WHERE id = ?').get(conv) as { r: number } | undefined)?.r ?? 0 }]]);
      let bytes = 0;
      const written = await measure(async () => { bytes = await send([]); });
      return { written, bytes, key: JSON.stringify(sealed).length };
    };
    const direct = `dm:${[A, B].sort().join('+')}`;
    const one = await talk(direct, [['conv.open', { userId: B }]], [0, 1]);
    await t.ops(A, ['conv.create', { name: 'الكل', memberIds: people.slice(1) }]);
    const group = (db.prepare("SELECT id FROM conversations WHERE kind = 'group'").get() as { id: string }).id;
    const ten = await talk(group, [], people.map((_, i) => i));
    const read = await measure(() => t.ops(B, ['conv.read', { convId: direct, at: Date.now() }]));
    const room = await measure(() => t.ops(A, ['majlis.send', { kind: 'text', body: 'هلا' }]));
    console.log(JSON.stringify({ direct: one, groupOfTen: ten, read, serverRoomToday: room }));
    expect(one.written).toBeLessThanOrEqual(16);
    expect(ten.written).toBeLessThanOrEqual(70);
    expect(ten.written).toBeLessThanOrEqual(room); // لا أغلى من رسالة المجلس اليوم
    expect(read).toBeLessThanOrEqual(8);
    expect(one.bytes).toBeLessThan(600);
    expect(ten.key).toBeLessThan(4_000);
  });
});
