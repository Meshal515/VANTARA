import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'activity-cost-secret-at-least-32-characters';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('كلفة النشاط الاجتماعي', () => {
  it('إنهاء فصل يكتب العدد نفسه من الصفوف في خادم من عضوين أو عشرة، ويصل الأصدقاء كما كان', async () => {
    const cost = async (members: number) => {
      const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: SECRET });
      db.exec('DELETE FROM accounts');
      for (let i = 0; i < members; i++) db.prepare('INSERT INTO accounts (user_id, username, created_at, rev, badge) VALUES (?, ?, 1, 1, ?)').run(id(i), `m${i}`, i ? null : 'owner');
      const call = async (as: number, path: string, body?: unknown) => {
        const res = await worker.fetch(new Request(`https://sync.test${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${await mintToken(id(as), SECRET)}` }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { waitUntil: () => {} });
        expect(res.status).toBe(200);
        return (await res.json()) as { changes: Record<string, Array<Record<string, unknown>>> };
      };
      const written = () => Number(db.prepare('SELECT total_changes() AS n').get()!['n']);
      const before = written();
      await call(0, '/v1/ops', { ops: [{ opId: 'done-1', kind: 'chapter.complete', payload: { chapterKey: 'c1', seriesRef: 's1', seriesTitle: 'T', chapterNumber: 4, ratio: 1, activeMs: 60_000 } }] });
      const rows = written() - before;
      const friend = await call(1, '/v1/sync?since=0');
      expect(friend.changes['activity']!.map((a) => [a['actor_id'], a['verb'], a['series_ref']])).toEqual([[id(0), 'CHAPTER_DONE', 's1']]);
      return rows;
    };
    expect(await cost(10)).toBe(await cost(2));
  });
});
