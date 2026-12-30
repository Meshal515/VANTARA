import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'ops-never-block-secret-at-least-32-characters';
const ME = '00000000-0000-4000-8000-000000000001';

/** عملية واحدة ترد بـ500 تُعاد إلى الأبد، ومعها كل ما بعدها في طابور الجهاز. */
describe('لا عملية توقف مزامنة جهاز', () => {
  async function send(ops: Array<{ opId: string; kind: string; payload: Record<string, unknown> }>) {
    const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
    db.prepare("INSERT INTO accounts (user_id, username, created_at, rev, badge) VALUES (?, 'me', 1, 1, 'owner')").run(ME);
    const res = await worker.fetch(new Request('https://sync.test/v1/ops', { method: 'POST', headers: { authorization: `Bearer ${await mintToken(ME, SECRET)}` }, body: JSON.stringify({ ops }) }), env, { waitUntil: () => {} });
    expect(res.status).toBe(200);
    return { db, body: (await res.json()) as { applied: string[] } };
  }

  it('عنوان طويل يقع حد القص في منتصف رمز تعبيري', async () => {
    const seriesRef = `ext:${'a'.repeat(195)}🔥 the end`;
    const { db, body } = await send([
      { opId: 'long', kind: 'library.add', payload: { seriesRef, seriesTitle: 'T' } },
      { opId: 'next', kind: 'rating.set', payload: { seriesRef: 's', score: 5 } },
    ]);
    expect(body.applied).toEqual(['long', 'next']);
    expect(db.prepare('SELECT series_ref FROM library').get()!['series_ref']).toBe(`ext:${'a'.repeat(195)}`);
  });

  it('تفاعل على معرّف غريب لا يسقط ما معه', async () => {
    const { body } = await send([
      { opId: 'odd', kind: 'reaction.set', payload: { commentId: '__proto__', emoji: 'x' } },
      { opId: 'next', kind: 'rating.set', payload: { seriesRef: 's', score: 5 } },
    ]);
    expect(body.applied).toEqual(['next']);
  });
});
