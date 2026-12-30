import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { openJoinServer } from './join-server.js';
import { DEVICE_CREDENTIAL_KEY, deviceCredentialKeyFor, deviceIdKeyFor, sessionRecordKeyFor } from '../lib/session-store.js';
import { listSavedServers, removeServerFromDevice, saveServer } from '../lib/residency.js';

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
    // قرار المالك (5 ديسمبر 2026): خادم جديد على الجهاز يأخذ معرّفًا خاصًا به، لا المعرّف المشترك (كان 'device-0000001')،
    // ويُثبَّت مع اعتماده فلا يتغيّر بعدها
    expect(requests[0]).toMatchObject({ displayName: 'سارة', bio: 'أحب المانجا', message: 'أنا صديقة خالد' });
    expect(requests[0].deviceId).toMatch(/^d-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(localStorage.getItem(deviceIdKeyFor('srv-a'))).toBe(requests[0].deviceId);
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
    expect(requests[1].deviceId).toBe(requests[0].deviceId);
  });

  it('two servers never see the same device id (no server can link this device to another)', async () => {
    const a = [];
    const b = [];
    await join('https://a.example', server('srv-a', a));
    await join('https://b.example', server('srv-b', b));
    expect(a[0].deviceId).not.toBe(b[0].deviceId);
  });

  it('a server this device already belongs to keeps the old id, so its membership and trusted accounts stay', async () => {
    localStorage.setItem(deviceCredentialKeyFor('srv-a'), 'existing-credential-for-srv-a-01');
    const requests = [];
    await join('https://a.example', server('srv-a', requests));
    expect(requests[0].deviceId).toBe('device-0000001');
    expect(requests[0].deviceCredential).toBe('existing-credential-for-srv-a-01');
  });
});

describe('two servers that announce the same id', () => {
  it('stay two separate servers on this device, each with its own credential and its own address', async () => {
    const first = [];
    const second = [];
    await join('https://a.example', server('srv-same', first));
    await join('https://b.example', server('srv-same', second));
    expect(second[0].deviceCredential).not.toBe(first[0].deviceCredential);
    expect(second[0].deviceId).not.toBe(first[0].deviceId);
    const saved = listSavedServers();
    expect(saved.map((s) => s.url)).toEqual(['https://a.example', 'https://b.example']);
    expect(saved[0]).toMatchObject({ id: 'srv-same', requestId: 'r-1' });
    expect(saved[1].id).not.toBe('srv-same');
  });

  it('still separate after the first one was removed from the device; coming back to the first keeps its credential', async () => {
    const first = [];
    const second = [];
    await join('https://a.example', server('srv-same', first));
    removeServerFromDevice('srv-same');
    await join('https://b.example', server('srv-same', second));
    expect(second[0].deviceCredential).not.toBe(first[0].deviceCredential);
    await join('https://a.example', server('srv-same', first));
    expect(first[1].deviceCredential).toBe(first[0].deviceCredential);
    expect(first[1].deviceId).toBe(first[0].deviceId);
  });

  it('a server saved from an older build without prejoin never replaces another saved server', async () => {
    saveServer({ id: 'srv-abcdefghijklmnop', url: 'https://abcdefghijklmnop.one.example', name: 'الأول' });
    const old = async (url) => (String(url).endsWith('/v1/accounts') ? Response.json({ content: [], limit: 10 }) : new Response('not found', { status: 404 }));
    openJoinServer({ mount: document.body, initialUrl: 'https://abcdefghijklmnop.two.example', fetchImpl: old, getDeviceId: () => 'device-0000001' });
    const action = document.body.lastElementChild.querySelector('.vacct__create');
    await action.onclick();
    await action.onclick();
    expect(listSavedServers().map((s) => s.url)).toEqual(['https://abcdefghijklmnop.one.example', 'https://abcdefghijklmnop.two.example']);
  });
});

describe('a device the server knows under another credential', () => {
  it('asks again as a new device, so the owner simply sees a request (no dead end)', async () => {
    localStorage.setItem(deviceCredentialKeyFor('srv-a'), 'credential-the-server-does-not-know-01');
    const sent = [];
    const fetchImpl = async (url, init) => {
      if (String(url).includes('/v1/server/prejoin')) return Response.json({ serverId: 'srv-a', name: 'srv-a', joinPolicy: 'approval', spotsLeft: 5, inviteValid: false });
      const body = JSON.parse(init.body);
      sent.push(body);
      if (body.deviceId === 'device-0000001') return Response.json({ error: 'already_member' }, { status: 409 });
      return Response.json({ status: 'PENDING', requestId: 'r-1', requestSecret: 's'.repeat(32) });
    };
    await join('https://a.example', fetchImpl);
    expect(sent).toHaveLength(2);
    expect(sent[1].deviceId).toMatch(/^d-/);
    expect(sent[1].deviceCredential).not.toBe('credential-the-server-does-not-know-01');
    expect(localStorage.getItem(deviceIdKeyFor('srv-a'))).toBe(sent[1].deviceId);
    expect(localStorage.getItem(deviceCredentialKeyFor('srv-a'))).toBe(sent[1].deviceCredential);
    expect(listSavedServers()[0]).toMatchObject({ id: 'srv-a', membershipStatus: 'PENDING' });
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

// حادثة 4 ديسمبر: شاشة الانضمام نادت الخادم بلا نسخة العميل، فردّت بوابة النسخ 426 وظهر الخادم «غير متاح».
// الحل معماري: طبقة اتصال واحدة (lib/server-api.js) تضيف النسخة دائمًا، وهذا الاختبار يرفض أي fetch مباشر إلى خادم
// VANTARA خارجها، بمسار ثابت (`/v1/…`) أو متغير (`${base}${path}`). الاستثناء: الجسر المحلي (ليس خادم VANTARA).
describe('every call to a VANTARA server goes through lib/server-api.js', () => {
  it('no direct fetch to a VANTARA server anywhere else', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join, relative } = await import('node:path');
    const root = new URL('..', import.meta.url).pathname;
    // ليست خوادم VANTARA: الجسر المحلي، وJikan (lib/anime-meta.js) واجهة أنمي خارجية
    const notServer = new Set(['lib/server-api.js', 'pwa/net/endpoint.js', 'pwa/net/fetcher.js', 'bridge/vantara-bridge.js', 'lib/anime-meta.js']);
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (name === 'node_modules' || name.startsWith('.')) continue;
        if (statSync(full).isDirectory()) walk(full);
        else if (name.endsWith('.js') && !name.endsWith('.test.js') && name !== 'sw.js') files.push(full);
      }
    };
    walk(root);
    const direct = [];
    for (const file of files) {
      const rel = relative(root, file);
      if (notServer.has(rel) || rel.startsWith('android/') || rel.startsWith('server-bundle/')) continue;
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\bfetch(?:Impl)?\(\s*`(?:[^`]*\/v1\/[^`]*|\$\{\w+(?:\.\w+)*\}\$\{path\}[^`]*)`/g)) {
        direct.push(`${rel}: ${m[0].slice(0, 90)}`);
      }
    }
    expect(direct).toEqual([]);
  });

  it('serverFetch adds the version headers and keeps the caller’s own auth headers', async () => {
    const { serverFetch } = await import('../lib/server-api.js');
    const calls = [];
    await serverFetch('https://s.test/', '/v1/x', { method: 'POST', headers: { authorization: 'Bearer t' } }, async (url, init) => { calls.push([url, init]); return new Response('{}'); });
    expect(calls[0][0]).toBe('https://s.test/v1/x');
    expect(calls[0][1].headers).toMatchObject({ authorization: 'Bearer t', 'x-vantara-channel': expect.any(String), 'x-vantara-platform': expect.any(String) });
    expect(calls[0][1].method).toBe('POST');
  });
});

describe('a full server', () => {
  const full = (requests) => async (url, init) => {
    if (String(url).includes('/v1/server/prejoin')) return Response.json({ serverId: 'srv-full', name: 'العيال', joinPolicy: 'owner_only', accountsCount: 10, limit: 10, spotsLeft: 0, inviteValid: false });
    requests.push(JSON.parse(init.body));
    return Response.json({ status: 'PENDING', requestId: 'r-1', requestSecret: 's'.repeat(32) });
  };
  it('still takes the request of someone who has an account there: their new phone needs no new seat', async () => {
    const requests = [];
    openJoinServer({ mount: document.body, initialUrl: 'https://full.example', fetchImpl: full(requests), onSavedPending: vi.fn() });
    const action = document.body.lastElementChild.querySelector('.vacct__create');
    await action.onclick();
    expect(action.disabled).toBe(false);
    await action.onclick();
    expect(requests).toHaveLength(1);
    expect(listSavedServers()[0]).toMatchObject({ id: 'srv-full', membershipStatus: 'PENDING' });
  });
});

describe('five saved servers', () => {
  it('a server already saved can be asked again (declined request, ended membership); a sixth cannot', async () => {
    for (let i = 1; i <= 5; i += 1) saveServer({ id: `srv-${i}`, url: `https://s${i}.example`, name: `خادم ${i}`, membershipStatus: i === 3 ? 'ENDED' : 'ACTIVE' });
    const requests = [];
    await join('https://s3.example', server('srv-3', requests));
    expect(requests).toHaveLength(1);
    expect(listSavedServers().find((s) => s.id === 'srv-3').membershipStatus).toBe('PENDING');
    openJoinServer({ mount: document.body, initialUrl: 'https://s6.example', fetchImpl: server('srv-6', requests) });
    expect(document.body.lastElementChild.querySelector('.vacct__title').textContent).toBe('اكتملت الخوادم المحفوظة');
  });
});
