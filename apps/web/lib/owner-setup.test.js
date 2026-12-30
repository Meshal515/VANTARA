/** بلاغ 4 ديسمبر: صورة الخادم وصورة المالك ورمزه وكلمة سره لا تُرمى بصمت إن تعذّر الدخول وقت الإنشاء. */
import { describe, expect, it, vi } from 'vitest';
import { createOwnerSetup } from './owner-setup.js';

function fakeSync({ pinFails = false } = {}) {
  const calls = [];
  return {
    calls,
    uploadMedia: vi.fn(async () => ({ url: '/v1/media/abc' })),
    updateServerMeta: vi.fn(async (meta) => { calls.push(['meta', meta]); }),
    enqueue: vi.fn((kind, payload) => calls.push([kind, payload])),
    setPassword: vi.fn(async () => { calls.push(['password']); }),
    setPin: vi.fn(async () => { if (pinFails) throw new Error('pin_failed'); calls.push(['pin']); }),
  };
}

function setup(sync) {
  const saved = [];
  const toasts = [];
  const owner = createOwnerSetup({
    getSync: () => sync,
    saveServer: (s) => saved.push(s),
    resolveMediaUrl: (key, url) => `${url}${key}`,
    prepareAvatar: async (f) => f,
    notify: (t) => toasts.push(t),
  });
  return { owner, saved, toasts };
}

const server = { id: 'srv-1', url: 'https://s.example', name: 'خادمي' };
const ownerSpec = { username: 'hat', pin: '1234', password: 'pw-123456', avatarBlobFactory: async () => new Blob(['x']) };
const file = new Blob(['img']);

describe('owner choices from the create-server wizard', () => {
  it('a sign-in that failed at creation keeps them, and the owner’s first sign-in applies all of them', async () => {
    const sync = fakeSync();
    const { owner, saved } = setup(sync);
    owner.defer({ serverId: 'srv-1', userId: 'u-owner', ownerSpec, serverAvatarFile: file });
    // دخول حساب آخر لا يأخذها
    expect(await owner.take(server, { userId: 'someone-else' })).toBe(server);
    expect(sync.setPin).not.toHaveBeenCalled();
    const final = await owner.take(server, { userId: 'u-owner' });
    expect(final.avatarKey).toBe('https://s.example/v1/media/abc'); // الصورة لا حرف
    expect(saved[0]).toMatchObject({ id: 'srv-1', avatarKey: 'https://s.example/v1/media/abc' });
    expect(sync.calls.map((c) => c[0])).toEqual(['meta', 'profile.patch', 'password', 'pin']);
    expect(owner.pending).toBeNull(); // مرة واحدة فقط
  });

  it('what could not be set is said plainly, never a silent «protected» account', async () => {
    const sync = fakeSync({ pinFails: true });
    const { owner, toasts } = setup(sync);
    await owner.apply({ server, ownerSpec, serverAvatarFile: null });
    expect(toasts).toHaveLength(1);
    expect(toasts[0].title).toContain('الرمز');
  });

  it('a password or PIN the server refused (no exception, just «not ok») is said too', async () => {
    const sync = fakeSync();
    sync.setPassword = vi.fn(async () => ({ ok: false, status: 500, data: null }));
    sync.setPin = vi.fn(async () => ({ ok: false, status: 403, data: { error: 'x' } }));
    const { owner, toasts } = setup(sync);
    await owner.apply({ server, ownerSpec, serverAvatarFile: null });
    expect(toasts[0]?.title).toContain('كلمة السر');
    expect(toasts[0]?.title).toContain('الرمز');
  });
});
