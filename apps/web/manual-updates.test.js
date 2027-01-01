import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Exercise the app's real boot/check handlers without mounting the unrelated shell.
function handlers(over = {}) {
  const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
  const section = source.slice(source.indexOf('// ───────────────────────────── التحديث'), source.indexOf('// ───────────────────────────── الإقلاع'));
  const deps = {
    reportHealthy: vi.fn(async () => ({ confirmed: true })),
    showToast: vi.fn(), checkDesktopUpdate: vi.fn(),
    findUpdate: vi.fn(async () => null), stageWeb: vi.fn(async () => true), activateStaged: vi.fn(async () => true),
    supports: () => false, document: { addEventListener: vi.fn() }, setInterval: vi.fn(), setTimeout: vi.fn(), askQuietly: vi.fn(async () => {}), noteUpdate: vi.fn(),
    appVersion: () => '1.0.0', ...over,
  };
  const context = vm.createContext(deps);
  vm.runInContext(section + '\nthis.handlers = { startUpdates, checkUpdates, newestVersion };', context);
  return { ...deps, ...context.handlers };
}

describe('updates require the Settings action', () => {
  it('boot confirms bundle health without checks, timers, visibility hooks or alerts', async () => {
    const app = handlers();
    await app.startUpdates();
    await app.startUpdates();
    expect(app.reportHealthy).toHaveBeenCalledTimes(1);
    expect(app.findUpdate).not.toHaveBeenCalled();
    expect(app.showToast).not.toHaveBeenCalled();
    expect(app.setInterval).not.toHaveBeenCalled();
    expect(app.document.addEventListener).not.toHaveBeenCalled();
  });
  // قرار المالك (1 يناير 2027): علامة «!» تقول إن تحديثًا نزل. سؤال واحد صامت بعد الإقلاع، بلا نافذة ولا تنزيل
  it('one quiet question after boot names the new version and touches nothing else', async () => {
    const web = { version: '1.0.1' }, app = handlers({ findUpdate: vi.fn(async () => ({ web, apk: null, device: {} })) });
    await app.startUpdates();
    expect(app.setTimeout).toHaveBeenCalledTimes(1);
    app.setTimeout.mock.calls[0][0](); // بلا requestIdleCallback هنا: يسأل مباشرة
    expect(await app.askQuietly.mock.calls[0][0]()).toBe('1.0.1');
    for (const f of ['showToast', 'stageWeb', 'activateStaged', 'noteUpdate']) expect(app[f]).not.toHaveBeenCalled();
  });
  it('no connection is unknown, not «up to date»; a browser updates itself', async () => {
    expect(await handlers({ findUpdate: vi.fn(async () => { throw new Error('offline'); }) }).newestVersion()).toBeUndefined();
    expect(await handlers({ findUpdate: vi.fn(async () => ({ web: null, apk: null })) }).newestVersion()).toBeNull();
    expect(await handlers({ supports: (n) => n === 'webUpdate' }).newestVersion()).toBeUndefined();
  });
  it('a background caller cannot query or install updates', async () => {
    const app = handlers();
    expect(await app.checkUpdates()).toBeNull();
    expect(app.findUpdate).not.toHaveBeenCalled();
    expect(app.stageWeb).not.toHaveBeenCalled();
    expect(app.activateStaged).not.toHaveBeenCalled();
  });
  it('Settings checks, verifies/stages and activates a compatible Android web update', async () => {
    const web = { version: '1.0.1', sha256: 'a'.repeat(64) };
    const app = handlers({ findUpdate: vi.fn(async () => ({ web, device: {} })) });
    await app.checkUpdates({ force: true });
    expect(app.findUpdate).toHaveBeenCalledWith({ force: true });
    expect(app.stageWeb).toHaveBeenCalledWith(web);
    expect(app.activateStaged).toHaveBeenCalledTimes(1);
  });
  it('a web update that could not be downloaded or applied is said, not swallowed', async () => {
    const web = { version: '1.0.1', sha256: 'a'.repeat(64) };
    for (const over of [{ stageWeb: vi.fn(async () => false) }, { activateStaged: vi.fn(async () => false) }]) {
      const app = handlers({ findUpdate: vi.fn(async () => ({ web, device: {} })), ...over });
      await app.checkUpdates({ force: true });
      expect(app.showToast).toHaveBeenCalledTimes(1);
      expect(app.showToast.mock.calls[0][0].title).toContain('تعذّر');
    }
  });
});

// قفل الحساب عند فتح التطبيق: showLock الحقيقية بلوحة بديلة تلتقط خياراتها
describe('forgotten PIN on the app lock', () => {
  const lock = (user, signIn) => {
    const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
    const section = source.slice(source.indexOf('let lockOpen = false;'), source.indexOf('async function boot() {'));
    let pad;
    const context = vm.createContext({ sync: { user, rows: () => [], signIn, unlock: async () => {} }, pinPad: (o) => { pad = o; }, switchToAccountGate: async () => {} });
    vm.runInContext(section + '\nshowLock();', context);
    return pad;
  };
  it('an account with a password opens with it; the owner key still works', async () => {
    const signIn = vi.fn(async () => ({}));
    const pad = lock({ userId: 'u1', pinDigits: 4, hasPassword: true }, signIn);
    expect(pad.forgotPassword).toBe(true);
    expect(await pad.forgot('my password')).toEqual({ ok: true });
    expect(await pad.forgot('VNTR-AAAA-BBBB-CCCC-DDDD')).toEqual({ ok: true });
    expect(signIn.mock.calls).toEqual([['u1', { forgotPin: true, password: 'my password' }], ['u1', { resetKey: 'VNTR-AAAA-BBBB-CCCC-DDDD' }]]);
  });
  it('without a password only the owner key is asked for, and a wrong password says so', async () => {
    expect(lock({ userId: 'u1', pinDigits: 4 }, vi.fn()).forgotPassword).toBe(false);
    const pad = lock({ userId: 'u1', pinDigits: 4, hasPassword: true }, async () => { throw Object.assign(new Error('x'), { code: 'password_wrong', status: 401 }); });
    expect((await pad.forgot('nope')).message).toBe('كلمة المرور غير صحيحة');
  });
});
