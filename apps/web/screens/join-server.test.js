import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { openJoinServer } from './join-server.js';
import { DEVICE_CREDENTIAL_KEY, deviceCredentialKeyFor, sessionRecordKeyFor } from '../lib/session-store.js';
import { listSavedServers } from '../lib/residency.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

beforeEach(() => {
  const { document } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('requestAnimationFrame', (cb) => cb(0));
});
afterEach(() => vi.unstubAllGlobals());

function server(serverId, requests) {
  return async (url, init) => {
    if (String(url).includes('/v1/server/prejoin')) {
      return Response.json({ serverId, name: serverId, joinPolicy: 'approval', spotsLeft: 5, inviteValid: false });
    }
    if (String(url).endsWith('/v1/membership/request')) {
      requests.push(JSON.parse(init.body));
      return Response.json({ status: 'PENDING', requestId: `r-${requests.length}`, requestSecret: 's'.repeat(32) });
    }
    return new Response('not found', { status: 404 });
  };
}

async function join(url, fetchImpl, { name = 'سارة', bio = '', message = '' } = {}) {
  openJoinServer({ mount: document.body, initialUrl: url, fetchImpl, getDeviceId: () => 'device-0000001', onSavedPending: vi.fn() });
  const dialog = document.body.lastElementChild;
  const action = dialog.querySelector('.vacct__create');
  await action.onclick(); // معاينة
  const [, nameInput, bioInput, messageInput] = dialog.querySelectorAll('.vacct__input');
  nameInput.value = name;
  bioInput.value = bio;
  messageInput.value = message;
  await action.onclick(); // إرسال الطلب
}

describe('join request carries a per-server device credential', () => {
  it('sends name, bio, message and a credential stored for this server only', async () => {
    const requests = [];
    await join('https://a.example', server('srv-a', requests), { bio: 'أحب المانجا', message: 'أنا صديقة خالد' });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ deviceId: 'device-0000001', displayName: 'سارة', bio: 'أحب المانجا', message: 'أنا صديقة خالد' });
    expect(requests[0].deviceCredential.length).toBeGreaterThanOrEqual(16);
    expect(localStorage.getItem(deviceCredentialKeyFor('srv-a'))).toBe(requests[0].deviceCredential);
    expect(listSavedServers()[0]).toMatchObject({ id: 'srv-a', membershipStatus: 'PENDING', requestId: 'r-1' });
  });

  it('never sends the shared legacy credential, or one server’s credential, to another server', async () => {
    localStorage.setItem(DEVICE_CREDENTIAL_KEY, 'shared-legacy-credential-000001');
    const a = [];
    const b = [];
    await join('https://a.example', server('srv-a', a));
    await join('https://b.example', server('srv-b', b));
    const sent = [a[0].deviceCredential, b[0].deviceCredential];
    expect(sent).not.toContain('shared-legacy-credential-000001');
    expect(sent[0]).not.toBe(sent[1]);
  });

  it('a resent request to the same server keeps its credential, so the pending request is refreshed, not refused', async () => {
    const requests = [];
    const fetchImpl = server('srv-a', requests);
    await join('https://a.example', fetchImpl);
    await join('https://a.example', fetchImpl);
    expect(requests[1].deviceCredential).toBe(requests[0].deviceCredential);
  });
});

describe('legacy credential scope', () => {
  it('a server joined after the freeze never sees the shared credential, the frozen ones keep using it until migrated', async () => {
    const { freezeLegacyOrigins, credentialFor } = await import('../lib/session-store.js');
    localStorage.setItem(DEVICE_CREDENTIAL_KEY, 'shared-legacy-credential-000001');
    localStorage.setItem('vantara.servers.v1', JSON.stringify([{ id: 'srv-old', url: 'https://old.example' }]));
    freezeLegacyOrigins('https://old.example', { isDefaultServer: false });
    expect(credentialFor('srv-old', 'https://old.example')).toBe('shared-legacy-credential-000001');
    expect(credentialFor('srv-new', 'https://new.example')).toBeNull();
    expect(deviceCredentialKeyFor('ngm-main')).not.toBe(DEVICE_CREDENTIAL_KEY); // no server keeps the shared key as its own
  });
});
