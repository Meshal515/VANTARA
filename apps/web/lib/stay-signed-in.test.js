/**
 * حارس «من دخل الخادم مرة فهو فيه» (قرار المالك، 30 ديسمبر 2026): كل رمز خطأ يعرفه الخادم، بكل حالة HTTP، على كل نداء
 * يفعله التطبيق. لا يُنهي الجلسة إلا قرار صريح من القائمة أدناه، وعندها تُقال حقيقته. رمز جديد في الخادم يدخل هنا وحده.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSync } from './sync.js';

const src = join(import.meta.dirname, '../../../services/sync-worker/src');
const CODES = [...new Set(readdirSync(src).filter((f) => f.endsWith('.ts') && !f.includes('.test.'))
  .flatMap((f) => [...readFileSync(join(src, f), 'utf8').matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1])))].sort();
const STATUSES = [400, 401, 403, 404, 409, 410, 422, 426, 429, 500, 502, 503];
/** قرارات صريحة: المالك أوقف أو أنهى، أو صاحب الحساب أخرج الجهاز أو حذف حسابه أو قفله برمز. */
const DECISIONS = new Set(['account_suspended', 'membership_ended', 'device_revoked', 'account_deleted', 'pin_required']);

const SERVER = 'srv-live';
const BASE = 'https://srv.test';
const KEYS = { session: `vantara.session.v1:${SERVER}`, credential: `vantara.device.credential:${SERVER}`, id: `vantara.device.id:${SERVER}` };
let map;
beforeEach(() => {
  map = new Map();
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  map.set(KEYS.id, 'android:0123456789abcdef');
  map.set(KEYS.credential, 'credential-of-this-phone-0123456789');
  map.set('vantara.servers.v1', JSON.stringify([{ id: SERVER, url: BASE, name: 'العيال', membershipStatus: 'ACTIVE', memberToken: 'ab'.repeat(24) }]));
  map.set(KEYS.session, JSON.stringify({ token: 'token-1', user: { userId: 'u1', username: 'dahmi', displayName: 'دحمي' }, pinGrant: null, savedAt: 5 }));
});

/** يفتح التطبيق وكل ردود الخادم هي هذا الرد، ويفعل ما يفعله التطبيق المفتوح. */
async function openAgainst(reply) {
  globalThis.fetch = vi.fn(async () => reply());
  const sync = createSync({ baseUrl: BASE, serverId: SERVER });
  await sync.ready;
  const steps = [() => sync.pull(), () => sync.accounts(), () => sync.refreshSession(), () => sync.memberAccounts(), () => sync.adminCall('accounts'), () => sync.verifyDeletedAccount(), () => sync.accounts()];
  for (const step of steps) await Promise.resolve().then(step).catch(() => {});
  const saved = JSON.parse(map.get(KEYS.session));
  const server = JSON.parse(map.get('vantara.servers.v1'))[0];
  const state = { user: sync.user?.userId ?? null, signedIn: sync.signedIn, savedUser: saved.user?.userId ?? null, savedToken: saved.token ?? null, credential: map.get(KEYS.credential), id: map.get(KEYS.id), membership: server.membershipStatus, memberToken: Boolean(server.memberToken), ended: sync.membershipEnded, message: sync.health().message };
  sync.dispose();
  return state;
}
const INSIDE = { user: 'u1', signedIn: true, savedUser: 'u1', savedToken: 'token-1', credential: 'credential-of-this-phone-0123456789', id: 'android:0123456789abcdef', membership: 'ACTIVE', memberToken: true, ended: false };
const json = (status, body) => () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('لا خروج إلا بقرار صريح', () => {
  it('يعرف رموز الخادم كلها', () => {
    expect(CODES.length).toBeGreaterThan(100);
    for (const code of [...DECISIONS, 'device_untrusted', 'internal', 'server_unavailable'].filter((c) => c !== 'server_unavailable')) expect(CODES).toContain(code);
  });

  it('كل رمز غير قرار صريح، بكل حالة: يبقى داخلًا بجلسته واعتماده', async () => {
    const out = [];
    for (const code of [...CODES.filter((c) => !DECISIONS.has(c)), 'server_unavailable', 'a_code_from_a_newer_server']) for (const status of STATUSES) {
      const { message: _, ...state } = await openAgainst(json(status, { error: code }));
      if (JSON.stringify(state) !== JSON.stringify(INSIDE)) out.push(`${status} ${code}: ${JSON.stringify(state)}`);
    }
    expect(out).toEqual([]);
  }, 120_000);

  it('رد بلا معنى أو انقطاع أو عطل شبكة: يبقى داخلًا', async () => {
    const replies = [
      ...STATUSES.map((status) => () => new Response('<html>Error 1101</html>', { status })),
      () => new Response('', { status: 200 }), json(200, null), json(200, {}), json(200, { content: [] }),
      () => { throw new TypeError('Failed to fetch'); },
    ];
    for (const reply of replies) {
      const { message: _, ...state } = await openAgainst(reply);
      expect(state, String(reply)).toEqual(INSIDE);
    }
  });

  it('القرار الصريح ينهي الجلسة ويقول السبب الحقيقي، وحسابه وبياناته على الجهاز', async () => {
    const said = {};
    for (const [code, status] of [['account_suspended', 403], ['device_revoked', 403], ['account_deleted', 404], ['membership_ended', 403], ['pin_required', 401]]) {
      map.set(KEYS.session, JSON.stringify({ token: 'token-1', user: { userId: 'u1', username: 'dahmi', displayName: 'دحمي' }, pinGrant: null, savedAt: 5 }));
      const state = await openAgainst(json(status, { error: code, digits: 4 }));
      expect([state.user, state.signedIn, state.savedUser, state.credential], code).toEqual(['u1', false, 'u1', INSIDE.credential]);
      said[code] = state.ended ? 'membership_ended' : state.message;
    }
    expect(said.account_suspended).toContain('المالك أوقف');
    expect(said.device_revoked).toContain('أُخرج هذا الجهاز');
    expect(said.account_deleted).toContain('حُذف من الخادم');
    expect(said.membership_ended).toBe('membership_ended');
  });
});
