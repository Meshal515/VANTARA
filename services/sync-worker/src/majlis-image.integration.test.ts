import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

// صور المجلس: من يرسلها، ومن يحذفها، وأين يذهب ملفها. الخادم هو الحكم لا الواجهة.

const SECRET = 'majlis-image-secret-that-is-at-least-32-chars';
const OWNER = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const B = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const C = '07588797-a471-44d1-99ce-7fb4f188c196';

const testEnv = () => sqliteEnv({
  VANTARA_SESSION_SECRET: SECRET,
  VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
  VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
  VANTARA_OWNERS: OWNER,
});
type Made = ReturnType<typeof testEnv>;
const ctx = { waitUntil: () => {} };
let seq = 0;

async function call(env: Made['env'], as: string, path: string, init: RequestInit = {}, type = 'application/json') {
  const token = await mintToken(as, SECRET);
  return worker.fetch(new Request(`https://sync.test${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': type } }), env, ctx as never);
}
async function op(env: Made['env'], as: string, kind: string, payload: Record<string, unknown>) {
  const opId = `op-image-${++seq}`;
  const res = await call(env, as, '/v1/ops', { method: 'POST', body: JSON.stringify({ ops: [{ opId, kind, payload, at: Date.now() }] }) });
  expect(res.status).toBe(200);
  return opId;
}
const row = (db: Made['db'], id: string) => db.prepare('SELECT * FROM majlis_messages WHERE id = ?').get(id) as Record<string, unknown> | undefined;

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
async function upload(env: Made['env'], as: string) {
  const res = await call(env, as, '/v1/media', { method: 'POST', body: PNG }, 'image/png');
  expect(res.status).toBe(200);
  return ((await res.json()) as { hash: string }).hash;
}

describe('صور المجلس', () => {
  it('صاحب الصورة يرسلها ومعها كلامه، وتصل الجميع بأبعادها وإشعارها', async () => {
    const { env, db } = testEnv();
    const hash = await upload(env, B);
    const id = await op(env, B, 'majlis.send', { kind: 'image', mediaKey: hash, body: ' شوف هذي ', meta: { width: 1600, height: 900.4, gif: false, extra: 'x' } });
    const pulled = (await (await call(env, C, '/v1/sync?since=0')).json()) as { changes: Record<string, Array<Record<string, unknown>>> };
    const seen = (pulled.changes['majlis_messages'] ?? []).find((m) => m['id'] === id);
    expect(seen).toMatchObject({ kind: 'image', media_key: hash, body: 'شوف هذي', meta_json: JSON.stringify({ width: 1600, height: 900 }) });
    expect(db.prepare("SELECT body FROM notifications WHERE user_id = ? AND kind = 'MESSAGE'").get(C)).toEqual({ body: 'شوف هذي' });
  });

  it('صورة رفعها غيره، أو بصمة مخترعة، لا تصير رسالة', async () => {
    const { env, db } = testEnv();
    const hash = await upload(env, B);
    const borrowed = await op(env, C, 'majlis.send', { kind: 'image', mediaKey: hash, meta: { width: 1, height: 1 } });
    const made = await op(env, C, 'majlis.send', { kind: 'image', mediaKey: 'a'.repeat(64), meta: {} });
    expect([row(db, borrowed), row(db, made)]).toEqual([undefined, undefined]);
  });

  it('عضو آخر لا يحذفها للجميع، والمالك يحذفها ويُمسح ملفها', async () => {
    const { env, db } = testEnv();
    await call(env, OWNER, '/v1/sync?since=0'); // شارة المالك تُكتب أول ما يتصل
    const hash = await upload(env, B);
    const id = await op(env, B, 'majlis.send', { kind: 'image', mediaKey: hash, meta: { width: 4, height: 3 } });
    await op(env, C, 'majlis.delete', { target: `msg:${id}`, scope: 'everyone' });
    expect(row(db, id)).toMatchObject({ deleted: 0, media_key: hash });
    await op(env, OWNER, 'majlis.delete', { target: `msg:${id}`, scope: 'everyone' });
    expect(row(db, id)).toMatchObject({ deleted: 2, media_key: null, body: null });
    expect(db.prepare('SELECT COUNT(*) AS n FROM media WHERE hash = ?').get(hash)).toEqual({ n: 0 });
  });

  it('حذفها عندي وحدي لا يمس غيري', async () => {
    const { env, db } = testEnv();
    const hash = await upload(env, B);
    const id = await op(env, B, 'majlis.send', { kind: 'image', mediaKey: hash, meta: { width: 4, height: 3 } });
    await op(env, C, 'majlis.delete', { target: `msg:${id}`, scope: 'me' });
    expect(row(db, id)).toMatchObject({ deleted: 0, media_key: hash });
    expect(db.prepare('SELECT user_id FROM majlis_hidden WHERE target = ?').all(`msg:${id}`)).toEqual([{ user_id: C }]);
  });
});
