/**
 * دورة حياة الحساب في عميل المزامنة: PIN، والإضافة، والحذف.
 *
 * الخادم يحرس القواعد (`accounts.integration.test.ts`). هنا ما يخص الجهاز:
 * إذن الـPIN يعيش مع الحساب المفتوح بعد إعادة تشغيل التطبيق، لا ينتقل إلى غيره
 * ويُمحى عند الخروج/التبديل. والحساب المحذوف يختفي من كل شاشة.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function fakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function jsonResponse(body, status = 200) {
  const res = {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  };
  res.clone = () => res;
  return res;
}

const ME = { userId: 'u1', username: 'dahmi', displayName: 'دحمي' };

let local;
let session;

// كل نسخة تُغلق بعد اختبارها: نسخة باقية تكمل أعمالها المتأخرة في تخزين الاختبار التالي
const live = [];
afterEach(() => { while (live.length) live.pop().dispose(); });

async function loadSync(fetchImpl) {
  globalThis.localStorage = local;
  globalThis.sessionStorage = session;
  globalThis.fetch = fetchImpl;
  const { createSync } = await import('./sync.js');
  const sync = createSync({ baseUrl: 'https://sync.test' });
  live.push(sync);
  return sync;
}

beforeEach(() => {
  vi.resetModules();
  local = fakeStorage();
  session = fakeStorage();
  local.setItem('vantara.public-views.v1', '1');
});

describe('PIN', () => {
  it('sends the PIN once, then renews with the grant it received', async () => {
    const bodies = [];
    const sync = await loadSync(vi.fn(async (url, options) => {
      if (String(url).endsWith('/v1/session')) {
        const body = JSON.parse(options.body);
        bodies.push(body);
        return jsonResponse({ token: `t${bodies.length}`, user: { ...ME, pinDigits: 4 }, ...(body.pin ? { pinGrant: 'grant-0123456789abcdef' } : {}) });
      }
      return jsonResponse({ reset: false, cursor: 0, changes: {} });
    }));

    await sync.signIn('u1', { pin: '2580' });
    expect(bodies[0].pin).toBe('2580');
    expect(sync.locked).toBe(false);
    expect(JSON.parse(local.getItem('vantara.session.v1:ngm-main'))).toMatchObject({ user: { userId: 'u1' }, pinGrant: 'grant-0123456789abcdef' });
    expect(session.getItem('vantara.pin.grant')).toBeNull();

    await sync.refreshSession();
    expect(bodies[1].pin).toBeUndefined();
    expect(bodies[1].pinGrant).toBe('grant-0123456789abcdef');
  });

  it('reopens without PIN while the same account has its device-bound grant', async () => {
    local.setItem('vantara.token', 'old');
    local.setItem('vantara.user', JSON.stringify({ ...ME, pinDigits: 6 }));
    local.setItem('vantara.pin.grant.v2', JSON.stringify({ userId: ME.userId, grant: 'reopen-grant-0123456789abcdef' }));
    const bodies = [];
    const sync = await loadSync(vi.fn(async (url, options) => {
      if (String(url).endsWith('/v1/session')) {
        bodies.push(JSON.parse(options.body));
        return jsonResponse({ token: 'renewed', user: { ...ME, pinDigits: 6 } });
      }
      return jsonResponse({});
    }));
    expect(sync.signedIn).toBe(true);
    expect(sync.locked).toBe(false);
    await sync.refreshSession();
    expect(bodies[0].pin).toBeUndefined();
    expect(bodies[0].pinGrant).toBe('reopen-grant-0123456789abcdef');
  });

  it('locks an app reopened without any valid saved grant', async () => {
    local.setItem('vantara.token', 'old');
    local.setItem('vantara.user', JSON.stringify({ ...ME, pinDigits: 6 }));
    const sync = await loadSync(vi.fn(async () => jsonResponse({})));
    expect(sync.signedIn).toBe(true);
    expect(sync.locked).toBe(true);
  });

  it('surfaces a wrong PIN and a lockout with their codes', async () => {
    let answer = { error: 'pin_wrong', digits: 4 };
    let status = 401;
    const sync = await loadSync(vi.fn(async () => jsonResponse(answer, status)));
    await expect(sync.signIn('u1', { pin: '1111' })).rejects.toMatchObject({ code: 'pin_wrong', digits: 4 });
    answer = { error: 'pin_locked', retryAt: 99_000, digits: 4 };
    status = 429;
    await expect(sync.signIn('u1', { pin: '1111' })).rejects.toMatchObject({ code: 'pin_locked', retryAt: 99_000 });
    expect(sync.signedIn).toBe(false);
  });

  it('locks instead of signing out when another device added a PIN', async () => {
    local.setItem('vantara.token', 'old');
    local.setItem('vantara.user', JSON.stringify(ME));
    const sync = await loadSync(vi.fn(async () => jsonResponse({ error: 'pin_required', digits: 6 }, 401)));
    await expect(sync.refreshSession()).rejects.toMatchObject({ code: 'pin_required' });
    expect(sync.user?.userId).toBe('u1');
    expect(sync.locked).toBe(true);
    expect(sync.user.pinDigits).toBe(6);
  });

  it('never carries a grant into another account', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify({ ...ME, pinDigits: 4 }));
    local.setItem('vantara.pin.grant.v2', JSON.stringify({ userId: ME.userId, grant: 'grant-of-u1-000000' }));
    const bodies = [];
    const sync = await loadSync(vi.fn(async (url, options) => {
      if (String(url).endsWith('/v1/session')) {
        bodies.push(JSON.parse(options.body));
        return jsonResponse({ token: 't2', user: { userId: 'u2', username: 'sara', displayName: 'سارة', pinDigits: null } });
      }
      return jsonResponse({ reset: false, cursor: 0, changes: {} });
    }));
    await sync.signIn('u2');
    expect(bodies[0].pinGrant).toBeUndefined();
    expect(local.getItem('vantara.pin.grant.v2')).toBeNull();
  });

  it('forgets the grant on sign out', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify({ ...ME, pinDigits: 4 }));
    local.setItem('vantara.pin.grant.v2', JSON.stringify({ userId: ME.userId, grant: 'grant-of-u1-000000' }));
    const sync = await loadSync(vi.fn(async () => jsonResponse({})));
    expect(sync.locked).toBe(false);
    sync.signOut();
    expect(local.getItem('vantara.pin.grant.v2')).toBeNull();
  });

  it('ignores a grant saved for another account', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify({ ...ME, pinDigits: 4 }));
    local.setItem('vantara.pin.grant.v2', JSON.stringify({ userId: 'another-account', grant: 'not-ours' }));
    const sync = await loadSync(vi.fn(async () => jsonResponse({})));
    expect(sync.locked).toBe(true);
  });
});

describe('accounts', () => {
  it('reads the limit the server enforces', async () => {
    const sync = await loadSync(vi.fn(async () => jsonResponse({ content: [{ userId: 'u1', displayName: 'دحمي' }], limit: 10 })));
    expect(await sync.accounts()).toHaveLength(1);
    expect(sync.accountsLimit).toBe(10);
  });

  it('owner account creation never sends a device credential (the shared legacy key must not reach any server)', async () => {
    let seen = null;
    const sync = await loadSync(vi.fn(async (url, options) => {
      seen = { url: String(url), headers: options.headers, body: JSON.parse(options.body) };
      return jsonResponse({ error: 'unauthorized' }, 401);
    }));
    const out = await sync.createAccount({ username: 'sara', displayName: 'سارة' });
    expect(out).toMatchObject({ ok: false, status: 401 });
    expect(seen.url).toBe('https://sync.test/v1/accounts/create');
    expect(seen.body.deviceId).toBeUndefined();
    expect(seen.body.deviceCredential).toBeUndefined();
  });

  it('an admitted member creates their account with this server’s own credential and membership', async () => {
    globalThis.localStorage = local;
    const { saveServer } = await import('./residency.js');
    const { deviceCredentialKeyFor } = await import('./session-store.js');
    saveServer({ id: 'srv-a', url: 'https://sync.test', name: 'A', membershipStatus: 'ACTIVE', memberToken: 'm'.repeat(48) });
    local.setItem('vantara.device.id', 'device-0000001');
    local.setItem(deviceCredentialKeyFor('srv-a'), 'srv-a-credential-0000000001');
    local.setItem('vantara.device.credential', 'shared-legacy-credential-000001');
    const seen = [];
    globalThis.fetch = vi.fn(async (url, options) => {
      seen.push({ url: String(url), headers: options.headers, body: options.body ? JSON.parse(options.body) : null });
      return jsonResponse({ ok: true, userId: 'new-user' });
    });
    const { createSync } = await import('./sync.js');
    const sync = createSync({ baseUrl: 'https://sync.test', serverId: 'srv-a' });
    const out = await sync.createMemberAccount({ username: 'sara', displayName: 'سارة' });
    expect(out).toEqual({ ok: true, data: { account: { userId: 'new-user' } } });
    expect(seen[0].url).toBe('https://sync.test/v1/membership/account');
    expect(seen[0].headers['x-vantara-server-member']).toBe(`device-0000001:${'m'.repeat(48)}`);
    expect(seen[0].body.deviceCredential).toBe('srv-a-credential-0000000001');
    expect(seen[0].headers.authorization).toBeUndefined();
  });

  it('hides a deleted account and its profile everywhere', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify(ME));
    local.setItem('vantara.mirror', JSON.stringify({
      accounts: { u1: { user_id: 'u1' }, gone: { user_id: 'gone', deleted_at: 5 } },
      profiles: { u1: { user_id: 'u1', display_name: 'دحمي' }, gone: { user_id: 'gone', display_name: 'محذوف' } },
    }));
    const sync = await loadSync(vi.fn(async () => jsonResponse({})));
    expect(sync.rows('accounts').map((r) => r.user_id)).toEqual(['u1']);
    expect(sync.rows('profiles').map((r) => r.user_id)).toEqual(['u1']);
  });

  it('hides an account in PENDING_DELETE but keeps its data until the tombstone arrives', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify(ME));
    local.setItem('vantara.mirror', JSON.stringify({
      accounts: { u1: { user_id: 'u1' }, f: { user_id: 'f', lifecycle: 'PENDING_DELETE' } },
      profiles: { u1: { user_id: 'u1' }, f: { user_id: 'f' } },
      library: { 'f/a': { user_id: 'f', series_ref: 'a' } },
    }));
    const sync = await loadSync(vi.fn(async () => jsonResponse({})));
    expect(sync.rows('accounts').map((r) => r.user_id)).toEqual(['u1']);
    expect(sync.rows('profiles').map((r) => r.user_id)).toEqual(['u1']);
    // في المهلة لا شيء يُمسح: التراجع يُظهره كما كان
    expect(sync.rows('library')).toHaveLength(1);
  });

  it('a tombstone from the sync revision wipes that UUID from this device, and only that UUID', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify(ME));
    local.setItem('vantara.cursor', '5');
    local.setItem('vantara.mirror', JSON.stringify({
      accounts: { u1: { user_id: 'u1' }, f: { user_id: 'f', lifecycle: 'PENDING_DELETE' } },
      profiles: { u1: { user_id: 'u1' }, f: { user_id: 'f' } },
      library: { 'f/a': { user_id: 'f', series_ref: 'a' }, 'u1/a': { user_id: 'u1', series_ref: 'a' } },
      comments: { c1: { id: 'c1', author_id: 'f' }, c2: { id: 'c2', author_id: 'u1' } },
      majlis_messages: { m1: { id: 'm1', sender_id: 'f' } },
      notifications: { n1: { id: 'n1', user_id: 'u1', actor_id: 'f' } },
    }));
    const sync = await loadSync(vi.fn(async (url) => String(url).includes('/v1/sync')
      ? jsonResponse({ cursor: 6, more: false, changes: { accounts: [{ user_id: 'f', username: '~f', lifecycle: 'DELETED', rev: 6 }] } })
      : jsonResponse({})));
    await sync.pull();
    expect(sync.rows('library').map((r) => r.user_id)).toEqual(['u1']);
    expect(sync.rows('comments').map((r) => r.id)).toEqual(['c2']);
    expect(sync.rows('majlis_messages')).toEqual([]);
    expect(sync.rows('notifications')[0]).toMatchObject({ id: 'n1', actor_id: null });
    expect(sync.rows('accounts').map((r) => r.user_id)).toEqual(['u1']);
  });

  it('reports its own account state, and a 410 from a stale token marks it DELETED', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify(ME));
    local.setItem('vantara.mirror', JSON.stringify({ accounts: { u1: { user_id: 'u1', lifecycle: 'PENDING_DELETE' } } }));
    const sync = await loadSync(vi.fn(async () => jsonResponse({ error: 'account_deleted', state: 'DELETED' }, 410)));
    expect(sync.accountState).toBe('PENDING_DELETE');
    const seen = [];
    sync.onChange((tables) => seen.push(...tables));
    await sync.pull();
    expect(sync.accountState).toBe('DELETED');
    expect(seen).toContain('accounts');
  });

  it('does not delete a newly selected account from a delayed 410 of the previous session', async () => {
    local.setItem('vantara.token', 'old-account-token');
    local.setItem('vantara.user', JSON.stringify(ME));
    let finishOldFetch;
    const sync = await loadSync(vi.fn(async (url) => {
      if (String(url).includes('/v1/sync?')) {
        return new Promise((resolve) => { finishOldFetch = resolve; });
      }
      if (String(url).endsWith('/v1/session')) {
        return jsonResponse({ token: 'new-account-token', user: {
          userId: 'u2', username: 'sara', displayName: 'سارة', pinDigits: null,
        } });
      }
      return jsonResponse({});
    }));
    const pending = sync.pull();
    await vi.waitFor(() => expect(finishOldFetch).toBeTypeOf('function'));
    await sync.signIn('u2');
    finishOldFetch(jsonResponse({ error: 'account_deleted', state: 'DELETED' }, 410));
    await pending;
    expect(sync.user.userId).toBe('u2');
    expect(sync.accountState).toBe('ACTIVE');
    expect(JSON.parse(local.getItem('vantara.session.v1:ngm-main')).token).toBe('new-account-token');
  });

  it('does not mark an unrelated 410 as account deletion', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify(ME));
    const sync = await loadSync(vi.fn(async () => jsonResponse({ error: 'resource_gone' }, 410)));
    await sync.pull();
    expect(sync.user.userId).toBe(ME.userId);
    expect(sync.accountState).toBe('ACTIVE');
  });


  it('does not sign out from an old DELETED mirror when the live account is ACTIVE', async () => {
    local.setItem('vantara.token', 'valid-token');
    local.setItem('vantara.user', JSON.stringify(ME));
    local.setItem('vantara.cursor', '12');
    local.setItem('vantara.mirror', JSON.stringify({ accounts: { u1: { user_id: 'u1', lifecycle: 'DELETED' } } }));
    local.setItem('vantara.queue', JSON.stringify([{ opId: 'pending-1', kind: 'progress.save', payload: {}, at: 1 }]));
    const sync = await loadSync(vi.fn(async (url) => {
      if (String(url).endsWith('/v1/accounts')) return jsonResponse({ content: [{ userId: 'u1', username: 'dahmi' }], limit: 10 });
      return jsonResponse({ cursor: 0, more: false, changes: {} });
    }));
    expect(sync.accountState).toBe('DELETED');
    expect(await sync.verifyDeletedAccount()).toBe('active');
    expect(sync.signedIn).toBe(true);
    expect(sync.accountState).toBe('ACTIVE');
    expect(local.getItem('vantara.token')).toBe('valid-token');
    expect(local.getItem('vantara.queue')).toContain('pending-1');
  });

  it('requires an explicit authenticated DELETED tombstone, not absence or an offline error', async () => {
    local.setItem('vantara.token', 'valid-token');
    local.setItem('vantara.user', JSON.stringify(ME));
    local.setItem('vantara.mirror', JSON.stringify({ accounts: { u1: { user_id: 'u1', lifecycle: 'DELETED' } } }));
    let result = jsonResponse({ error: 'pin_required' }, 401);
    const sync = await loadSync(vi.fn(async (url) => {
      if (String(url).endsWith('/v1/accounts')) return jsonResponse({ content: [], limit: 10 });
      return result;
    }));
    expect(await sync.verifyDeletedAccount()).toBe('unknown');
    expect(sync.signedIn).toBe(true);
    result = jsonResponse({ error: 'account_deleted', state: 'DELETED' }, 410);
    expect(await sync.verifyDeletedAccount()).toBe('deleted');
    expect(sync.signedIn).toBe(true); // Only the caller may initiate sign-out.
  });

  it('a successful sign-in overrides an old deletion tombstone without dropping pending writes', async () => {
    local.setItem('vantara.token', 'expired-token');
    local.setItem('vantara.user', JSON.stringify(ME));
    local.setItem('vantara.mirror', JSON.stringify({ accounts: { u1: { user_id: 'u1', lifecycle: 'DELETED' } } }));
    local.setItem('vantara.queue', JSON.stringify([{ opId: 'pending-2', kind: 'progress.save', payload: {}, at: 1 }]));
    const sync = await loadSync(vi.fn(async (url) => {
      if (String(url).endsWith('/v1/session')) {
        return jsonResponse({ token: 'new-token', user: { ...ME, pinDigits: null } });
      }
      return jsonResponse({ cursor: 0, more: false, changes: {} });
    }));
    await sync.signIn('u1');
    expect(sync.accountState).toBe('ACTIVE');
    expect(sync.signedIn).toBe(true);
    expect(local.getItem('vantara.queue')).toContain('pending-2');
  });

  it('waits for the server deadline before signing out', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify(ME));
    const answers = [{ state: 'PENDING_DELETE', retryInMs: 20 }, { state: 'DELETED' }];
    const fetchImpl = vi.fn(async () => jsonResponse(answers.shift() ?? {}));
    const sync = await loadSync(fetchImpl);
    const out = await sync.commitDeletion();
    expect(out.data).toEqual({ state: 'DELETED' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sync.signedIn).toBe(false);
  });

  it('signs out after the deletion is committed', async () => {
    local.setItem('vantara.token', 't');
    local.setItem('vantara.user', JSON.stringify(ME));
    const sync = await loadSync(vi.fn(async () => jsonResponse({ state: 'DELETED' })));
    const out = await sync.commitDeletion();
    expect(out.ok).toBe(true);
    expect(sync.signedIn).toBe(false);
    expect(sync.user).toBeNull();
  });

  it('wires native scope epoch from setAccountScope into setPinGrant across A -> B -> A switches', async () => {
    let nativeScope = 'local:default';
    let nativeEpoch = 0;
    const pinGrantCalls = [];
    const scopeCalls = [];
    let activeVaultEntry = null;

    globalThis.Capacitor = {
      getPlatform: () => 'android',
      Plugins: {
        Verification: {
          setAccountScope: vi.fn(async ({ scope }) => {
            if (scope !== nativeScope) {
              nativeScope = scope;
              nativeEpoch += 1;
              activeVaultEntry = null;
            }
            scopeCalls.push({ scope: nativeScope, epoch: nativeEpoch });
            return { scope: nativeScope, epoch: nativeEpoch };
          }),
          setPinGrant: vi.fn(async ({ scope, grant, ttlMs, epoch }) => {
            pinGrantCalls.push({ scope, grant, ttlMs, epoch });
            if (epoch !== nativeEpoch || scope !== nativeScope) {
              return { ok: false, epoch: nativeEpoch };
            }
            activeVaultEntry = { scope, grant, epoch };
            return { ok: true, epoch: nativeEpoch };
          }),
          getPinGrant: vi.fn(async ({ scope }) => ({
            grant: activeVaultEntry?.scope === scope && activeVaultEntry?.epoch === nativeEpoch ? activeVaultEntry.grant : null,
            epoch: nativeEpoch,
          })),
          revokePinGrant: vi.fn(async () => {
            activeVaultEntry = null;
            return { ok: true };
          }),
        },
      },
    };

    try {
      const U2 = { userId: 'u2', name: 'سارة', displayName: 'سارة' };
      const fetchImpl = vi.fn(async (url, init) => {
        if (String(url).endsWith('/v1/session')) {
          const body = JSON.parse(init?.body ?? '{}');
          const uid = body.userId;
          if (uid === 'u1') return jsonResponse({ token: `tok-u1-${nativeEpoch}`, user: ME, pinGrant: `grant-u1-${nativeEpoch + 1}` });
          if (uid === 'u2') return jsonResponse({ token: `tok-u2-${nativeEpoch}`, user: U2, pinGrant: `grant-u2-${nativeEpoch + 1}` });
        }
        return jsonResponse({ cursor: 0, more: false, changes: {} });
      });

      const sync = await loadSync(fetchImpl);
      // 1) Sign in as A (u1)
      await sync.signIn('u1');
      await new Promise((r) => setTimeout(r, 15));
      expect(pinGrantCalls.length).toBeGreaterThanOrEqual(1);
      const callA1 = pinGrantCalls[pinGrantCalls.length - 1];
      expect(callA1.epoch).toBe(nativeEpoch);
      expect(callA1.epoch).toBeGreaterThanOrEqual(1);
      expect(callA1.ttlMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000);

      // 2) Switch to B (u2) -> epoch advances
      await sync.signIn('u2');
      await new Promise((r) => setTimeout(r, 15));
      const callB = pinGrantCalls[pinGrantCalls.length - 1];
      expect(callB.epoch).toBe(nativeEpoch);
      expect(callB.epoch).toBeGreaterThan(callA1.epoch);

      // 3) Switch back to A (u1) -> epoch advances again (A -> B -> A)
      await sync.signIn('u1');
      await new Promise((r) => setTimeout(r, 15));
      const callA3 = pinGrantCalls[pinGrantCalls.length - 1];
      expect(callA3.epoch).toBe(nativeEpoch);
      expect(callA3.epoch).toBeGreaterThan(callB.epoch);

      // 4) Replaying stale callA1 payload against native Verification MUST be rejected!
      const replay = await globalThis.Capacitor.Plugins.Verification.setPinGrant(callA1);
      expect(replay.ok).toBe(false);
    } finally {
      delete globalThis.Capacitor;
    }
  });
});
