import { describe, expect, it } from 'vitest';
import { mintIdentityToken } from '@vantara/domain';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import type { ExecutionContext } from './types.ts';

const PEPPER = 'test-pepper-batch2-0123456789abcdef';
const SECRET = 'test-secret-batch2-0123456789abcdef';
const VERSION_HEADERS = {
  'x-vantara-platform': 'android',
  'x-vantara-channel': 'debug',
  'x-vantara-version': '9.9.9',
};

function makeEnv() {
  const { env, db } = sqliteEnv({
    VANTARA_DEVICE_PEPPER: PEPPER,
    VANTARA_IDENTITY_SECRET: SECRET,
    VANTARA_SESSION_SECRET: SECRET,
  });
  return { env, db };
}

async function trustDevice(
  db: ReturnType<typeof makeEnv>['db'],
  deviceId: string,
  cred: string,
  userId: string,
) {
  const hash = await hashDeviceSecret(cred, PEPPER);
  const now = Date.now();
  db.prepare(
    'INSERT OR REPLACE INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)',
  ).run(deviceId, userId, hash, now - 86_400_000, now);
}

async function req(
  env: ReturnType<typeof makeEnv>['env'],
  method: string,
  path: string,
  opts: { userId?: string; deviceId?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { ...VERSION_HEADERS, ...(opts.headers ?? {}) };
  if (opts.userId && opts.deviceId) {
    const token = await mintIdentityToken({ userId: opts.userId, deviceId: opts.deviceId }, SECRET, Date.now());
    headers['authorization'] = `Bearer ${token}`;
  }
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const init: RequestInit = opts.body !== undefined
    ? { method, headers, body: JSON.stringify(opts.body) }
    : { method, headers };
  return worker.fetch(
    new Request(`https://sync.example${path}`, init),
    env,
    { waitUntil() {} } as unknown as ExecutionContext,
  );
}

const NGM = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const DAHMI = '07588797-a471-44d1-99ce-7fb4f188c196';

describe('Batch 2 core backend invariants (BE-09..BE-12)', () => {
  it('BE-09 delegated /v1/sync returns Access-Control-Allow-Origin for https://vantara-bcf.pages.dev', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be09-0001', 'cred-be09-0000000000000001', NGM);
    const res = await req(env, 'GET', '/v1/sync?since=0', {
      userId: NGM,
      deviceId: 'dev-be09-0001',
      headers: { origin: 'https://vantara-bcf.pages.dev' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://vantara-bcf.pages.dev');
  });

  it('BE-10 /v1/collections forbids another user favorite and read_later while allowing top', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be10-a001', 'cred-be10-a000000000000001', NGM);
    await trustDevice(db, 'dev-be10-b002', 'cred-be10-b000000000000002', DAHMI);

    const ops = [
      { opId: 'be10-fav', kind: 'favorite.set', payload: { seriesRef: 'manga:secret-fav', member: true } },
      { opId: 'be10-later', kind: 'readLater.set', payload: { seriesRef: 'manga:secret-later', member: true } },
      { opId: 'be10-top', kind: 'top.set', payload: { seriesRef: 'manga:public-top', member: true, position: 1 } },
      { opId: 'be10-priv', kind: 'settings.patch', payload: { fields: { shareFavorites: false, shareReadLater: false } } },
    ];
    const write = await req(env, 'POST', '/v1/ops', { userId: NGM, deviceId: 'dev-be10-a001', body: { ops } });
    expect(write.status).toBe(200);

    // Other user querying /v1/collections: hidden favorite & read_later must be 403, visible top is 200.
    expect((await req(env, 'GET', `/v1/collections?kind=favorite&user=${NGM}`, { userId: DAHMI, deviceId: 'dev-be10-b002' })).status).toBe(403);
    expect((await req(env, 'GET', `/v1/collections?kind=read_later&user=${NGM}`, { userId: DAHMI, deviceId: 'dev-be10-b002' })).status).toBe(403);
    expect((await req(env, 'GET', `/v1/collections?kind=top&user=${NGM}`, { userId: DAHMI, deviceId: 'dev-be10-b002' })).status).toBe(200);
  });

  it('BE-11 active incognitoUntil hides view.add from public_work_views even when shareCurrent is true', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be11-a001', 'cred-be11-a000000000000001', NGM);
    await trustDevice(db, 'dev-be11-b002', 'cred-be11-b000000000000002', DAHMI);

    const future = Date.now() + 3_600_000;
    const setIncog = await req(env, 'POST', '/v1/ops', {
      userId: NGM,
      deviceId: 'dev-be11-a001',
      body: { ops: [{ opId: 'be11-incog', kind: 'settings.patch', payload: { fields: { shareCurrent: true, incognitoUntil: future } } }] },
    });
    expect(setIncog.status).toBe(200);

    const view = await req(env, 'POST', '/v1/ops', {
      userId: NGM,
      deviceId: 'dev-be11-a001',
      body: { ops: [{ opId: 'be11-view', kind: 'view.add', payload: { seriesRef: 'manga:hidden-read', seriesTitle: 'Hidden Read' } }] },
    });
    expect(view.status).toBe(200);

    // Friend syncs: must NOT see ngm's incognito view in public_work_views
    const syncB = await req(env, 'GET', '/v1/sync?since=0', { userId: DAHMI, deviceId: 'dev-be11-b002' });
    const bodyB = (await syncB.json()) as { changes: { public_work_views?: Array<{ user_id: string; series_ref: string }> } };
    const leaked = (bodyB.changes.public_work_views ?? []).filter((r) => r.user_id === NGM && r.series_ref === 'manga:hidden-read');
    expect(leaked).toEqual([]);
  });

  it('BE-12 profile.patch rejects javascript: URLs, CSS injection in accent, and oversized bio/displayName; settings.patch rejects oversized payloads', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be12-a001', 'cred-be12-a000000000000001', NGM);

    const evilProfile = await req(env, 'POST', '/v1/ops', {
      userId: NGM,
      deviceId: 'dev-be12-a001',
      body: {
        ops: [
          {
            opId: 'be12-evil-profile',
            kind: 'profile.patch',
            payload: {
              fields: {
                avatarKey: 'javascript:alert(1)',
                bannerKey: 'https://evil.test/x.png);background:url(evil)',
                accent: 'red; background-image: url(evil)',
                bio: 'x'.repeat(2000),
                displayName: 'n'.repeat(500),
              },
            },
          },
          {
            opId: 'be12-huge-settings',
            kind: 'settings.patch',
            payload: {
              fields: {
                hugeBlob: 'a'.repeat(100_000),
              },
            },
          },
        ],
      },
    });
    expect(evilProfile.status).toBe(200);

    const prof = db.prepare('SELECT display_name, avatar_key, banner_key, accent, bio FROM profiles WHERE user_id = ?').get(NGM) as Record<string, string | null>;
    expect(prof.avatar_key).not.toBe('javascript:alert(1)');
    expect(prof.banner_key ?? '').not.toContain('background:url');
    expect(prof.accent ?? '').not.toContain(';');
    expect((prof.bio ?? '').length).toBeLessThanOrEqual(240);
    expect((prof.display_name ?? '').length).toBeLessThanOrEqual(40);

    const settings = db.prepare('SELECT data FROM settings WHERE user_id = ?').get(NGM) as { data: string } | undefined;
    expect((settings?.data ?? '').length).toBeLessThan(40_000);
  });

  it('BE-13 duplicate voice media uploaded by another member still inserts majlis.send voice message', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be13-a001', 'cred-be13-a000000000000001', NGM);
    await trustDevice(db, 'dev-be13-b002', 'cred-be13-b000000000000002', DAHMI);

    // Minimal valid OggS header so sniffAudioType recognizes audio/ogg
    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const tokenA = await mintIdentityToken({ userId: NGM, deviceId: 'dev-be13-a001' }, SECRET, Date.now());
    const tokenB = await mintIdentityToken({ userId: DAHMI, deviceId: 'dev-be13-b002' }, SECRET, Date.now());

    const upA = await worker.fetch(
      new Request('https://sync.example/v1/media', { method: 'POST', headers: { ...VERSION_HEADERS, authorization: `Bearer ${tokenA}` }, body: ogg }),
      env,
      { waitUntil() {} } as unknown as ExecutionContext,
    );
    expect(upA.status).toBe(200);
    const { hash } = (await upA.json()) as { hash: string };

    // Member B uploads identical voice clip (ON CONFLICT DO NOTHING keeps owner_id = NGM)
    const upB = await worker.fetch(
      new Request('https://sync.example/v1/media', { method: 'POST', headers: { ...VERSION_HEADERS, authorization: `Bearer ${tokenB}` }, body: ogg }),
      env,
      { waitUntil() {} } as unknown as ExecutionContext,
    );
    expect(upB.status).toBe(200);

    // Member B sends voice message in majlis
    const sendB = await req(env, 'POST', '/v1/ops', {
      userId: DAHMI,
      deviceId: 'dev-be13-b002',
      body: { ops: [{ opId: 'be13-voice-b', kind: 'majlis.send', payload: { kind: 'voice', mediaKey: hash, meta: { durationMs: 2500, waveform: [0.2, 0.8] } } }] },
    });
    expect(sendB.status).toBe(200);

    const msg = db.prepare('SELECT id, sender_id, media_key FROM majlis_messages WHERE id = ?').get('be13-voice-b') as { id: string; sender_id: string; media_key: string } | undefined;
    expect(msg).toBeDefined();
    expect(msg?.sender_id).toBe(DAHMI);
    expect(msg?.media_key).toBe(hash);
  });

  it('BE-15 suspended accounts are excluded from /v1/accounts, /v1/presence, and /v1/week', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be15-a001', 'cred-be15-a000000000000001', NGM);
    db.prepare('UPDATE accounts SET suspended_at = ? WHERE user_id = ?').run(Date.now(), DAHMI);
    db.prepare('INSERT OR REPLACE INTO presence (user_id, status, beat_at) VALUES (?, ?, ?)').run(DAHMI, 'ONLINE', Date.now());

    const accRes = await req(env, 'GET', '/v1/accounts', { userId: NGM, deviceId: 'dev-be15-a001' });
    const accBody = (await accRes.json()) as { content: Array<{ userId: string }> };
    expect(accBody.content.some((a) => a.userId === DAHMI)).toBe(false);

    const presRes = await req(env, 'GET', '/v1/presence', { userId: NGM, deviceId: 'dev-be15-a001' });
    const presBody = (await presRes.json()) as { content: Array<{ userId: string }> };
    expect(presBody.content.some((a) => a.userId === DAHMI)).toBe(false);

    const weekRes = await req(env, 'GET', '/v1/week', { userId: NGM, deviceId: 'dev-be15-a001' });
    const weekBody = (await weekRes.json()) as { members?: Array<{ userId: string }> };
    expect((weekBody.members ?? []).some((a) => a.userId === DAHMI)).toBe(false);
  });

  it('BE-24 malformed after cursor on /v1/latest/backup returns 400 instead of silently falling back to afterAt=0', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be24-a001', 'cred-be24-a000000000000001', NGM);
    const bad = await req(env, 'GET', '/v1/latest/backup?after=malformed_without_pipe', { userId: NGM, deviceId: 'dev-be24-a001' });
    expect(bad.status).toBe(400);
  });

  it('BE-14 majlis.read caps receipts to recent 30 days and max 200 messages for a new member', async () => {
    const { env, db } = makeEnv();
    await trustDevice(db, 'dev-be14-a001', 'cred-be14-a000000000000001', DAHMI);
    const now = Date.now();
    const insertMsg = db.prepare(
      `INSERT INTO majlis_messages (id, sender_id, kind, body, created_at, rev, deleted) VALUES (?, ?, 'text', 'hi', ?, 1, 0)`,
    );
    // 50 old messages (> 40 days ago) + 220 recent messages
    for (let i = 0; i < 50; i += 1) insertMsg.run(`old-${i}`, NGM, now - 45 * 86_400_000 + i);
    for (let i = 0; i < 220; i += 1) insertMsg.run(`recent-${i}`, NGM, now - 60_000 + i);

    const res = await req(env, 'POST', '/v1/ops', {
      userId: DAHMI,
      deviceId: 'dev-be14-a001',
      body: { ops: [{ opId: 'be14-read-1', kind: 'majlis.read', payload: { at: now } }] },
    });
    expect(res.status).toBe(200);

    const total = (db.prepare('SELECT COUNT(*) AS n FROM majlis_message_receipts WHERE user_id = ?').get(DAHMI) as { n: number }).n;
    const oldCount = (db.prepare("SELECT COUNT(*) AS n FROM majlis_message_receipts WHERE user_id = ? AND message_id LIKE 'old-%'").get(DAHMI) as { n: number }).n;
    expect(total).toBe(200);
    expect(oldCount).toBe(0);
  });

  it('Migration 0066 upgrades an existing pre-0066 database without breaking accounts, sessions, legacy notify tokens, or legacy audio media', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');

    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    const migrationsDir = join(import.meta.dirname, '../migrations');
    const allMigrations = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    const pre0066 = allMigrations.filter((f) => f < '0066_');
    const mig0066 = allMigrations.find((f) => f.startsWith('0066_'));
    expect(mig0066).toBeDefined();
    for (const f of pre0066) db.exec(readFileSync(join(migrationsDir, f), 'utf8'));

    // Seed live pre-0066 data: trusted device, legacy notify_devices row (no device_id col yet), legacy audio in media
    const now = Date.now();
    const credHash = await hashDeviceSecret('legacy-cred-0000000000000001', PEPPER);
    db.prepare(
      'INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)',
    ).run('legacy-dev-0001', NGM, credHash, now - 86_400_000, now);

    const legacyNotifyToken = 'vn_legacy_token_0123456789abcdef012345';
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`notify:${legacyNotifyToken}`)));
    const legacyNotifyHash = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
    db.prepare('INSERT INTO notify_devices (token_hash, user_id, created_at, last_used_at) VALUES (?, ?, ?, NULL)')
      .run(legacyNotifyHash, NGM, now - 10_000);

    const legacyAudioHash = 'a'.repeat(64);
    db.prepare('INSERT INTO media (hash, owner_id, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(legacyAudioHash, NGM, 'audio/ogg', 16, 'T2dnUw==', now - 10_000);

    // Apply 0066 migration live on populated database
    db.exec(readFileSync(join(migrationsDir, mig0066!), 'utf8'));

    // The Worker always runs after every migration in the repository (CI and the in-app update apply them first)
    for (const f of allMigrations.filter((name) => name > mig0066!)) db.exec(readFileSync(join(migrationsDir, f), 'utf8'));

    // Build Worker env wired to this upgraded DB
    const { env } = sqliteEnv({ VANTARA_DEVICE_PEPPER: PEPPER, VANTARA_IDENTITY_SECRET: SECRET, VANTARA_SESSION_SECRET: SECRET });
    const upgradedEnv = {
      ...env,
      DB: {
        prepare(sql: string) {
          let values: unknown[] = [];
          const stmt = {
            bind(...v: unknown[]) { values = v; return stmt; },
            async first<T>() { return (db.prepare(sql).get(...(values as never[])) ?? null) as T; },
            async all<T>() { return { results: db.prepare(sql).all(...(values as never[])) as T[], success: true, meta: {} }; },
            async run<T>() { const o = db.prepare(sql).run(...(values as never[])); return { results: [] as T[], success: true, meta: { changes: Number(o.changes) } }; },
          };
          return stmt;
        },
        async batch(stmts: Array<{ run(): Promise<unknown>; all(): Promise<unknown> }>) {
          db.exec('BEGIN');
          try {
            const out = [];
            for (const s of stmts) out.push(await s.run());
            db.exec('COMMIT');
            return out;
          } catch (e) {
            db.exec('ROLLBACK');
            throw e;
          }
        },
        async exec(sql: string) { db.exec(sql); return { count: 0, duration: 0 }; },
      },
    } as unknown as ReturnType<typeof makeEnv>['env'];

    // 1) Legacy session still works
    expect((await req(upgradedEnv, 'GET', '/v1/accounts', { userId: NGM, deviceId: 'legacy-dev-0001' })).status).toBe(200);
    // 2) Legacy notify token (device_id IS NULL) still works after upgrade
    expect((await req(upgradedEnv, 'GET', '/v1/notify/pending', { headers: { authorization: `Notify ${legacyNotifyToken}` } })).status).toBe(200);
    // 3) Legacy audio uploaded before media_owners still sends cleanly via media.owner_id fallback
    const voiceRes = await req(upgradedEnv, 'POST', '/v1/ops', {
      userId: NGM,
      deviceId: 'legacy-dev-0001',
      body: { ops: [{ opId: 'mig0066-voice', kind: 'majlis.send', payload: { kind: 'voice', mediaKey: legacyAudioHash, meta: { durationMs: 2000, waveform: [0.5] } } }] },
    });
    expect(voiceRes.status).toBe(200);
    expect(db.prepare('SELECT id FROM majlis_messages WHERE id = ?').get('mig0066-voice')).toBeDefined();
  });
});
