import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker from './index.ts';
import { mintToken } from './session.ts';
import { sqliteEnv } from './test-d1.ts';
import { rafiqAllowed } from './rafiq.ts';
import { translationAllowed } from './translate.ts';

const A = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const B = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const SECRET = 'd1-paths-secret-at-least-32-characters';

describe('bounded D1 reads', () => {
  it('an incremental pull seeks every delta table by revision, never through its whole history', async () => {
    const { env, db } = sqliteEnv({
      VANTARA_SESSION_SECRET: SECRET,
      VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
      VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    });
    db.prepare('UPDATE sync_state SET rev = 50 WHERE id = 1').run();
    const observed: Array<{ sql: string; values: unknown[] }> = [];
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (sql: string) => {
      const statement = prepare(sql);
      if (/^SELECT .* FROM \w+ WHERE rev > \?/s.test(sql)) {
        const bind = statement.bind;
        statement.bind = (...values: unknown[]) => {
          observed.push({ sql, values });
          return bind(...values);
        };
      }
      return statement;
    };
    const token = await mintToken(A, SECRET);
    const response = await worker.fetch(new Request('https://sync.test/v1/sync?since=49', {
      headers: { authorization: `Bearer ${token}` },
    }), env, { waitUntil() {} });
    expect(response.status).toBe(200);
    // الأعضاء قلائل (accounts) والإعدادات صف واحد لصاحبها: مسحهما لا يكبر مع الوقت
    const bounded = new Set(['accounts', 'settings']);
    const walking: string[] = [];
    let checked = 0;
    for (const { sql, values } of observed) {
      const table = /FROM (\w+) WHERE rev > \?/.exec(sql)![1]!;
      if (bounded.has(table)) continue;
      checked += 1;
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values as Array<string | number>).map((row) => String(row.detail));
      const own = plan.find((detail) => new RegExp(`^(SEARCH|SCAN) ${table} `).test(detail)) ?? plan.join(' | ');
      if (!/rev>\?/.test(own) || plan.some((detail) => detail === 'MULTI-INDEX OR')) walking.push(`${table}: ${own}`);
    }
    expect(checked).toBeGreaterThan(25);
    expect(walking).toEqual([]);
  });

  it('uses user-scoped delta paths and preserves the sender/recipient visibility', async () => {
    const { env, db } = sqliteEnv({
      VANTARA_SESSION_SECRET: SECRET,
      VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
      VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    });
    db.prepare("INSERT INTO activity(id,actor_id,verb,created_at,rev) VALUES ('event',?,'READ',0,3)").run(A);
    db.prepare("INSERT INTO activity_receipts(event_id,user_id,rev) VALUES ('event',?,3)").run(B);
    db.prepare("INSERT INTO chapter_marks(user_id,chapter_key,series_ref,read,updated_at,rev) VALUES (?,'chapter','work',1,0,3)").run(B);
    db.prepare('UPDATE sync_state SET rev = 3 WHERE id = 1').run();
    const observed: Array<{ sql: string; values: unknown[] }> = [];
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (sql: string) => {
      const statement = prepare(sql);
      if (/^SELECT .* FROM (chapter_marks|activity_receipts|majlis_reactions) WHERE/.test(sql)) {
        const bind = statement.bind;
        statement.bind = (...values: unknown[]) => {
          observed.push({ sql, values });
          return bind(...values);
        };
      }
      return statement;
    };
    let lastServerRev = 3;
    for (const userId of [A, B]) {
      const token = await mintToken(userId, SECRET);
      const response = await worker.fetch(new Request('https://sync.test/v1/sync?since=1', {
        headers: { authorization: `Bearer ${token}` },
      }), env, { waitUntil() {} });
      expect(response.status).toBe(200);
      const body = await response.json() as { serverRev: number; changes: Record<string, Array<Record<string, unknown>>> };
      lastServerRev = body.serverRev;
      expect(body.changes.activity_receipts?.map((x) => x.user_id)).toEqual([B]);
      expect(body.changes.chapter_marks?.length ?? 0).toBe(userId === B ? 1 : 0);
    }
    const planFor = (name: string) => {
      const call = observed.find((x) => x.sql.includes(`FROM ${name} WHERE`));
      expect(call).toBeDefined();
      return db.prepare(`EXPLAIN QUERY PLAN ${call!.sql}`).all(...call!.values as Array<string | number>)
        .map((row) => String(row.detail)).join(' | ');
    };
    expect(planFor('chapter_marks')).toContain('chapter_marks_user_rev');
    expect(planFor('activity_receipts')).toContain('SEARCH activity_receipts USING INDEX activity_receipts_rev (rev>?)');
    expect(planFor('activity_receipts')).not.toContain('SCAN activity_receipts');
    expect(planFor('majlis_reactions')).toContain('SEARCH majlis_reactions USING INDEX majlis_reactions_rev (rev>?)');
    expect(planFor('majlis_reactions')).not.toContain('SCAN frames');
    expect(planFor('majlis_reactions')).not.toContain('SCAN activity');

    // Idle sync (cursor === serverRev) must short-circuit without querying any delta table.
    const beforeIdle = observed.length;
    const token = await mintToken(A, SECRET);
    const idleRes = await worker.fetch(new Request(`https://sync.test/v1/sync?since=${lastServerRev}`, {
      headers: { authorization: `Bearer ${token}` },
    }), env, { waitUntil() {} });
    expect(idleRes.status).toBe(200);
    expect(observed.length).toBe(beforeIdle);
    const idleBody = await idleRes.json() as { cursor: number; serverRev: number; more: boolean; changes: Record<string, unknown[]> };
    expect(idleBody.cursor).toBe(lastServerRev);
    expect(idleBody.serverRev).toBe(lastServerRev);
    expect(idleBody.more).toBe(false);
    expect(idleBody.changes.activity_receipts).toEqual([]);
  });

  it('uses partial indexes for update_events timeline and pending activity social_at', () => {
    const { db } = sqliteEnv();
    const timelinePlan = db.prepare(
      `EXPLAIN QUERY PLAN SELECT id, work, section, kind, season, number, title,
              COALESCE((SELECT cover_url FROM works WHERE works.series_ref = update_events.work), cover) AS cover,
              at, published_at, first_seen_at, sources, observed_advance
       FROM update_events WHERE section = ? AND timeline_visible = 1 ORDER BY at DESC, id DESC LIMIT ?`,
    ).all('manga', 41).map((row) => String(row.detail)).join(' | ');
    expect(timelinePlan).toContain('update_events_visible_timeline');
    expect(timelinePlan).not.toContain('SCAN update_events');

    for (const section of ['manga', 'anime', 'cinema']) {
      const cursorPlan = db.prepare(
        `EXPLAIN QUERY PLAN SELECT id, work, section, kind, season, number, title,
                COALESCE((SELECT cover_url FROM works WHERE works.series_ref = update_events.work), cover) AS cover,
                at, published_at, first_seen_at, sources, observed_advance
         FROM update_events WHERE section = ? AND timeline_visible = 1
         AND (at, id) < (?, ?) ORDER BY at DESC, id DESC LIMIT ?`,
      ).all(section, 1000, 'cursor', 41).map((row) => String(row.detail)).join(' | ');
      expect(cursorPlan).toContain('update_events_visible_timeline');
      expect(cursorPlan).toMatch(/section=\?.*at.*id.*<|section=\?.*at</);
      expect(cursorPlan).not.toContain('SCAN update_events');
    }

    const socialPlan = db.prepare(
      'EXPLAIN QUERY PLAN SELECT EXISTS (SELECT 1 FROM activity WHERE social_at > 0 AND social_at <= ?) AS due',
    ).all(Date.now()).map((row) => String(row.detail)).join(' | ');
    expect(socialPlan).toContain('activity_social_at_pending');
    expect(socialPlan).not.toContain('SCAN activity');
  });

  it('a sync poll with changes never walks whole social tables to scope a delta', async () => {
    // Every write bumps the server rev, so most polls are not idle. A scoping subquery that
    // materialises all frames/recommendations runs on each of them, and these tables only grow.
    const { env, db } = sqliteEnv({
      VANTARA_SESSION_SECRET: SECRET,
      VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
      VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    });
    db.prepare("INSERT INTO majlis_reactions(target_kind,target_id,user_id,emoji,updated_at,rev) VALUES ('frame','f1',?,'x',0,2)").run(B);
    db.prepare('UPDATE sync_state SET rev = 3 WHERE id = 1').run();
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (sql: string) => {
      const statement = prepare(sql);
      const bind = statement.bind;
      statement.bind = (...values: unknown[]) => { statements.push({ sql, values }); return bind(...values); };
      return statement;
    };
    const token = await mintToken(A, SECRET);
    const response = await worker.fetch(new Request('https://sync.test/v1/sync?since=1', { headers: { authorization: `Bearer ${token}` } }), env, { waitUntil() {} });
    expect(response.status).toBe(200);
    const deltas = statements.filter((x) => /^SELECT .* WHERE rev > \?/.test(x.sql));
    expect(deltas.length).toBeGreaterThan(20);
    const walks = deltas.flatMap(({ sql, values }) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values as Array<string | number>)
      .map((row) => String(row.detail))
      .filter((d) => /^SCAN (frames|recommendations|activity)\b/.test(d))
      .map((d) => `${d} :: ${sql.slice(0, 80)}`));
    expect(walks).toEqual([]);
  });

  it('latest-updates cursor pages seek inside the (section, at, id) index for every section', () => {
    const { db } = sqliteEnv();
    for (const section of ['manga', 'anime', 'cinema']) {
      const plan = db.prepare(
        `EXPLAIN QUERY PLAN SELECT id FROM update_events
         WHERE section = ? AND (at, id) < (?, ?) ORDER BY at DESC, id DESC LIMIT ?`,
      ).all(section, 1000, 'cursor', 41).map((row) => String(row.detail)).join(' | ');
      expect(plan).toContain('update_events_timeline');
      expect(plan).toMatch(/section=\? AND at<\?|section=\?.*\(at,id\)<|section=\?.*at</);
      expect(plan).not.toContain('SCAN update_events');
    }
    // The feed query must use the row-value seek, never the OR form that scans the whole section (Z-01).
    const source = readFileSync(new URL('./updates.ts', import.meta.url), 'utf8');
    expect(source).toContain("'(at, id) < (?, ?)'");
    expect(source).not.toMatch(/at < \? OR \(at = \? AND id < \?\)/);
  });

  it('backup restore pages seek to the cursor instead of walking the account history from the start', () => {
    const source = readFileSync(new URL('./latest-threads.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/at > \? OR \(at = \? AND event_id > \?\)/);
    const { db } = sqliteEnv();
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT event_id, payload, at FROM latest_backup_events
      WHERE user_id = ? AND (at, event_id) > (?, ?) ORDER BY at ASC, event_id ASC LIMIT 500`).all('u', 1, 'e')
      .map((row) => String(row.detail)).join(' | ');
    expect(plan).toContain('(at,event_id)>(?,?)');
  });

  it('maintains the translation-owner ranking on inserts and ignores duplicate pages', async () => {
    const { env, db } = sqliteEnv();
    const add = db.prepare(`INSERT INTO translation_pages(page_hash,engine,width,height,regions_json,created_by,created_at)
      VALUES (?,'v1',1,1,'[]',?,?) ON CONFLICT DO NOTHING`);
    add.run('a', A, 10);
    add.run('b', B, 1);
    add.run('c', B, 2);
    add.run('c', A, 0);
    expect(db.prepare('SELECT page_count FROM translation_creator_totals WHERE created_by = ?').get(B)).toEqual({ page_count: 2 });
    expect(await translationAllowed(env, B)).toBe(true);
    expect(await translationAllowed(env, A)).toBe(false);
    expect(await rafiqAllowed(env, B)).toBe(true);
    const plan = db.prepare('EXPLAIN QUERY PLAN SELECT created_by FROM translation_creator_totals ORDER BY page_count DESC, first_at LIMIT 1')
      .all().map((row) => String(row.detail)).join(' | ');
    expect(plan).toContain('translation_creator_rank');
  });
});
