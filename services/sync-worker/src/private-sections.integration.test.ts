import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';

const SECRET = 'private-sections-secret-at-least-32-chars';
const OWNER = '11111111-1111-4111-8111-111111111111', FRIEND = '22222222-2222-4222-8222-222222222222';
const REF = 'ext:hidden-work', NAME = 'عمل لا يراه غيري';

function world() {
  const { env, db } = sqliteEnv({ VANTARA_IDENTITY_SECRET: SECRET, VANTARA_SESSION_SECRET: SECRET });
  for (const [id, name] of [[OWNER, 'owner_p'], [FRIEND, 'friend_p']] as const) db.prepare("INSERT INTO accounts (user_id, username, created_at, rev) VALUES (?, ?, 1, 1)").run(id, name);
  const call = async (user: string, path: string, body?: unknown) => (await worker.fetch(new Request(`https://s.test${path}`, {
    method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${await mintToken(user, SECRET)}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
  }), env, { waitUntil: () => {} })).json() as Promise<{ changes: Record<string, Array<Record<string, unknown>>>; features: string[] }>;
  let n = 0;
  const op = (kind: string, payload: unknown) => call(OWNER, '/v1/ops', { ops: [{ opId: `op-private-${++n}`, kind, payload }] });
  const activity = async (user: string) => ((await call(user, '/v1/sync?since=0')).changes['activity'] ?? []).filter((r) => r['actor_id'] === OWNER);
  return { op, call, activity };
}

describe('القسم المقفل لا يخرج منه شيء، ولا خبر ما أُضيف إليه', () => {
  const cases = [
    ['المكتبة', { shareLibrary: false }, 'library.add'],
    ['المفضلة', { shareFavorites: false }, 'favorite.set'],
    ['المجموعات', { shareCollections: false }, 'favorite.set'],
  ] as const;
  for (const [name, off, kind] of cases) {
    it(`${name}: مقفل ثم كُتب، وكُتب ثم أُقفل. وصاحبه يراه، وبقية نشاطه تصل`, async () => {
      for (const lockFirst of [true, false]) {
        const { op, activity } = world();
        const lock = () => op('settings.patch', { fields: off });
        if (lockFirst) await lock();
        await op(kind, { seriesRef: REF, seriesTitle: NAME, member: true });
        await op('rating.set', { seriesRef: 'ext:open', score: 9 });
        if (!lockFirst) await lock();
        const seen = await activity(FRIEND);
        expect(seen.map((r) => r['series_ref']), `${name} ${lockFirst}`).toEqual(['ext:open']);
        expect((await activity(OWNER)).some((r) => r['series_ref'] === REF)).toBe(true);
      }
    });
  }

  it('المفتوح يصل كما كان، والخادم يعلن دعمه ليقول القفل ذلك بصدق', async () => {
    const { op, activity, call } = world();
    await op('library.add', { seriesRef: REF, seriesTitle: NAME });
    expect((await activity(FRIEND)).map((r) => r['verb'])).toEqual(['LIBRARY_ADD']);
    expect((await call(FRIEND, '/v1/sync?since=0')).features).toContain('private-sections');
  });
});
