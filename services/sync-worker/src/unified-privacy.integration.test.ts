import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';
import type { Env, ExecutionContext } from './types.ts';

const SECRET = 'unified-privacy-secret-at-least-32-chars';
const OWNER = '11111111-1111-4111-8111-111111111111';
const FRIEND = '22222222-2222-4222-8222-222222222222';
const NOW = 1_780_000_000_000;
const VERSION_HEADERS = {
  'x-vantara-platform': 'android',
  'x-vantara-channel': 'debug',
  'x-vantara-version': '9.9.9',
};

function makeEnv() {
  const { env, db } = sqliteEnv({ VANTARA_IDENTITY_SECRET: SECRET, VANTARA_SESSION_SECRET: SECRET });
  for (const [id, name] of [[OWNER, 'owner_u'], [FRIEND, 'friend_u']] as const) {
    db.prepare(
      `INSERT INTO accounts (user_id, username, lifecycle, created_at)
       VALUES (?, ?, 'ACTIVE', 1)`,
    ).run(id, name);
    db.prepare(
      `INSERT INTO profiles (user_id, display_name, field_revs, rev) VALUES (?, ?, '{}', 1)`,
    ).run(id, name);
  }
  return { env, db };
}

async function req(
  env: Env,
  method: string,
  path: string,
  userId: string,
  body?: unknown,
  now = NOW,
): Promise<Response> {
  const token = await mintToken(userId, SECRET);
  return worker.fetch(
    new Request(`https://sync.test${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        'x-test-now': String(now),
        ...VERSION_HEADERS,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
  );
}

async function patchSettings(env: Env, userId: string, opId: string, fields: Record<string, unknown>, now = NOW) {
  const res = await req(env, 'POST', '/v1/ops', userId, {
    ops: [{ opId, kind: 'settings.patch', payload: { fields } }],
  }, now);
  expect(res.status).toBe(200);
}

async function pullSync(env: Env, userId: string, since = 0) {
  const res = await req(env, 'GET', `/v1/sync?since=${since}`, userId);
  expect(res.status).toBe(200);
  return (await res.json()) as {
    cursor: number;
    changes: Record<string, Array<Record<string, unknown>>>;
  };
}

function seedOwnerData(db: ReturnType<typeof sqliteEnv>['db']) {
  db.prepare(
    `INSERT INTO collections (user_id, kind, series_ref, member, position, updated_at, rev) VALUES
      (?, 'favorite', 'manga:fav-1', 1, NULL, 10, 10),
      (?, 'read_later', 'manga:later-1', 1, NULL, 10, 10),
      (?, 'top', 'manga:top-1', 1, 0, 10, 10)`,
  ).run(OWNER, OWNER, OWNER);
  db.prepare(
    `INSERT INTO library (user_id, series_ref, series_title, cover_url, source_id, added_at, removed, rev)
     VALUES (?, 'manga:lib-1', 'Lib Work', NULL, NULL, 10, 0, 10)`,
  ).run(OWNER);
  db.prepare(
    `INSERT INTO completions (user_id, series_ref, member, updated_at, rev)
     VALUES (?, 'manga:done-1', 1, 10, 10)`,
  ).run(OWNER);
  db.prepare(
    `INSERT INTO ratings (user_id, series_ref, score, updated_at, rev)
     VALUES (?, 'manga:rate-1', 9, 10, 10)`,
  ).run(OWNER);
  db.prepare(
    `INSERT INTO activity (id, actor_id, verb, series_ref, payload, created_at, rev, target_user_id, social_at)
     VALUES ('act-owner-1', ?, 'CHAPTER_READ', 'manga:lib-1', '{}', 10, 10, NULL, NULL)`,
  ).run(OWNER);
  db.prepare(
    `INSERT INTO public_work_views (user_id, series_ref, series_title, viewed_at, removed, rev, social_at)
     VALUES (?, 'manga:view-1', 'Viewed Work', 10, 0, 10, NULL)`,
  ).run(OWNER);
  db.prepare(
    `INSERT INTO work_insights (user_id, series_ref, section, series_title, active_ms, updated_at)
     VALUES (?, 'manga:lib-1', 'manga', 'Lib Work', 600000, 10)`,
  ).run(OWNER);
  db.prepare(
    `INSERT INTO presence (user_id, status, screen, series_ref, series_title, chapter_label, chapter_number, beat_at)
     VALUES (?, 'READING', 'reader', 'manga:lib-1', 'Lib Work', 'Ch 5', 5, ?)`,
  ).run(OWNER, Date.now() - 1000);
  db.prepare('UPDATE sync_state SET rev = 10 WHERE id = 1').run();
}

describe('BE-10 Unified Privacy Policy — RED -> GREEN -> Regression', () => {
  it('enforces granular privacy (favorites, read_later, library, top, activity) identically across /v1/sync and /v1/collections', async () => {
    const { env, db } = makeEnv();
    seedOwnerData(db);

    // By default, friend sees owner's collections/library/activity in both /v1/sync and /v1/collections
    expect((await req(env, 'GET', `/v1/collections?kind=favorite&user=${OWNER}`, FRIEND)).status).toBe(200);
    expect((await req(env, 'GET', `/v1/collections?kind=read_later&user=${OWNER}`, FRIEND)).status).toBe(200);
    expect((await req(env, 'GET', `/v1/collections?kind=top&user=${OWNER}`, FRIEND)).status).toBe(200);

    // Owner hides favorites and library, keeps read_later and top
    await patchSettings(env, OWNER, 'op-p1', { shareFavorites: false, shareLibrary: false });

    // API /v1/collections matches policy
    expect((await req(env, 'GET', `/v1/collections?kind=favorite&user=${OWNER}`, FRIEND)).status).toBe(403);
    expect((await req(env, 'GET', `/v1/collections?kind=read_later&user=${OWNER}`, FRIEND)).status).toBe(200);
    expect((await req(env, 'GET', `/v1/collections?kind=top&user=${OWNER}`, FRIEND)).status).toBe(200);
    // Owner still accesses own favorites
    expect((await req(env, 'GET', `/v1/collections?kind=favorite`, OWNER)).status).toBe(200);

    // Snapshot /v1/sync?since=0 for friend must NOT leak owner's favorites or library from server
    const snap = await pullSync(env, FRIEND, 0);
    const ownerCols = (snap.changes['collections'] ?? []).filter((r) => r['user_id'] === OWNER);
    expect(ownerCols.map((r) => r['kind']).sort()).toEqual(['read_later', 'top']);
    const ownerLib = (snap.changes['library'] ?? []).filter((r) => r['user_id'] === OWNER);
    expect(ownerLib).toEqual([]);

    // Owner's own sync snapshot still receives all their own data
    const ownerSnap = await pullSync(env, OWNER, 0);
    expect((ownerSnap.changes['collections'] ?? []).filter((r) => r['user_id'] === OWNER).map((r) => r['kind']).sort()).toEqual([
      'favorite',
      'read_later',
      'top',
    ]);
    expect((ownerSnap.changes['library'] ?? []).filter((r) => r['user_id'] === OWNER)).toHaveLength(1);
  });

  it('privateAll overrides all individual settings across every endpoint and restores prior individual preferences when disabled', async () => {
    const { env, db } = makeEnv();
    seedOwnerData(db);

    // First configure custom individual preferences: shareInsights=true, shareFavorites=false, shareReadLater=true, shareTop=true
    await patchSettings(env, OWNER, 'op-custom', {
      shareInsights: true,
      shareFavorites: false,
      shareReadLater: true,
      shareTop: true,
    });
    expect((await req(env, 'GET', `/v1/insights/${OWNER}`, FRIEND)).status).toBe(200);
    const beforeInsights = (await (await req(env, 'GET', `/v1/insights/${OWNER}`, FRIEND)).json()) as { timeShared: boolean };
    expect(beforeInsights.timeShared).toBe(true);

    // Friend syncs before privateAll so we have a delta cursor
    const beforeCursor = (await pullSync(env, FRIEND, 0)).cursor;

    // Enable global privateAll
    await patchSettings(env, OWNER, 'op-priv-on', { privateAll: true });

    // Every API endpoint blocks friend access
    expect((await req(env, 'GET', `/v1/collections?kind=favorite&user=${OWNER}`, FRIEND)).status).toBe(403);
    expect((await req(env, 'GET', `/v1/collections?kind=read_later&user=${OWNER}`, FRIEND)).status).toBe(403);
    expect((await req(env, 'GET', `/v1/collections?kind=top&user=${OWNER}`, FRIEND)).status).toBe(403);
    expect((await req(env, 'GET', `/v1/stats/${OWNER}`, FRIEND)).status).toBe(403);

    const lockedInsights = (await (await req(env, 'GET', `/v1/insights/${OWNER}`, FRIEND)).json()) as {
      locked: boolean;
      totalMs: number;
      content: unknown[];
    };
    expect(lockedInsights.locked).toBe(true);
    expect(lockedInsights.totalMs).toBe(0);
    expect(lockedInsights.content).toEqual([]);

    const presence = (await (await req(env, 'GET', '/v1/presence', FRIEND)).json()) as {
      content: Array<Record<string, unknown>>;
    };
    const ownerPresence = presence.content.find((p) => p['userId'] === OWNER);
    expect(ownerPresence?.['status']).toBe('READING');
    expect(ownerPresence?.['screen']).toBe('reader');
    expect(ownerPresence?.['workHidden']).toBe(true);
    expect(ownerPresence?.['seriesRef']).toBeNull();
    expect(ownerPresence?.['seriesTitle']).toBeNull();
    expect(ownerPresence?.['chapterLabel']).toBeNull();
    expect(ownerPresence?.['chapterNumber']).toBeNull();

    // Friend snapshot (since=0) receives ZERO private rows for OWNER
    const friendSnap = await pullSync(env, FRIEND, 0);
    expect((friendSnap.changes['collections'] ?? []).filter((r) => r['user_id'] === OWNER)).toEqual([]);
    expect((friendSnap.changes['library'] ?? []).filter((r) => r['user_id'] === OWNER)).toEqual([]);
    expect((friendSnap.changes['completions'] ?? []).filter((r) => r['user_id'] === OWNER)).toEqual([]);
    expect((friendSnap.changes['ratings'] ?? []).filter((r) => r['user_id'] === OWNER)).toEqual([]);
    expect((friendSnap.changes['activity'] ?? []).filter((r) => r['actor_id'] === OWNER)).toEqual([]);
    expect((friendSnap.changes['public_work_views'] ?? []).filter((r) => r['user_id'] === OWNER)).toEqual([]);

    // Friend delta since beforeCursor receives privacy_state revocation row for OWNER
    const delta = await pullSync(env, FRIEND, beforeCursor);
    const privRow = (delta.changes['privacy_state'] ?? []).find((r) => r['user_id'] === OWNER);
    expect(privRow).toMatchObject({
      user_id: OWNER,
      private_all: 1,
      share_favorites: 0,
      share_read_later: 0,
      share_library: 0,
      share_top: 0,
      share_activity: 0,
    });

    // Owner's own devices still see ALL their own data without loss
    const ownerSnap = await pullSync(env, OWNER, 0);
    expect((ownerSnap.changes['collections'] ?? []).filter((r) => r['user_id'] === OWNER)).toHaveLength(3);
    expect((ownerSnap.changes['library'] ?? []).filter((r) => r['user_id'] === OWNER)).toHaveLength(1);

    // Disable privateAll -> prior individual settings (shareFavorites=false, shareReadLater=true, shareTop=true, shareInsights=true) are restored!
    await patchSettings(env, OWNER, 'op-priv-off', { privateAll: false });
    expect((await req(env, 'GET', `/v1/collections?kind=favorite&user=${OWNER}`, FRIEND)).status).toBe(403);
    expect((await req(env, 'GET', `/v1/collections?kind=read_later&user=${OWNER}`, FRIEND)).status).toBe(200);
    expect((await req(env, 'GET', `/v1/collections?kind=top&user=${OWNER}`, FRIEND)).status).toBe(200);
    const restoredInsights = (await (await req(env, 'GET', `/v1/insights/${OWNER}`, FRIEND)).json()) as { timeShared: boolean };
    expect(restoredInsights.timeShared).toBe(true);
  });
});
