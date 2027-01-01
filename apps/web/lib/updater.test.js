import { describe, expect, it } from 'vitest';
import { decideUpdate, dismissedRecently, isNewer, manifestForChannel, DEBUG_MANIFEST_URL, MANIFEST_URL } from './updater.js';

const manifest = (over = {}) => ({
  format: 2,
  versionName: '0.0.9',
  versionCode: 9,
  native: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  minimumSupportedVersionCode: 0,
  changelog: ['تحسين القارئ'],
  apk: { url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-9/VANTARA-stable.apk', sha256: 'a'.repeat(64), size: 1 },
  web: { url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-9/VANTARA-web.zip', sha256: 'b'.repeat(64), size: 1 },
  ...over,
});
const device = (over = {}) => ({ versionCode: 5, native: 'aaaaaaaaaaaaaaaaaaaaaaaa', webVersion: '0.0.7', bad: [], staged: null, ...over });

describe('isNewer', () => {
  it('compares numerically, part by part', () => {
    expect(isNewer('0.0.12', '0.0.9')).toBe(true);
    expect(isNewer('0.0.9', '0.0.9')).toBe(false);
    expect(isNewer('0.0.9', null)).toBe(true);
  });
});

describe('decideUpdate', () => {
  it('same native code: a newer web bundle, silently, and no APK', () => {
    const out = decideUpdate(manifest(), device());
    expect(out.apk).toBeNull();
    expect(out.web).toMatchObject({ version: '0.0.9', url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-9/VANTARA-web.zip' });
    // تغيّر اسم الحساب (1 يناير 2027): الخبر من الاسم الجديد وحده، والملف بأيٍّ من الاسمين (بصمته في الخبر)، ولا اسم ثالث
    const from = (owner) => { const m = manifest(); return decideUpdate({ ...m, web: { ...m.web, url: m.web.url.replace('Meshal515', owner) } }, device()).web; };
    expect(from('vu1a')?.version).toBe('0.0.9'); for (const other of ['someone', 'vu1a-x', 'Meshal5155']) expect(from(other)).toBeNull();
    for (const channel of ['stable', 'debug']) expect(manifestForChannel(channel)).toMatch(/^https:\/\/github\.com\/vu1a\/VANTARA\/releases\//);
  });

  it('native code changed: the APK, never a web bundle that needs code the phone lacks', () => {
    const out = decideUpdate(manifest({ native: 'bbbbbbbbbbbbbbbbbbbbbbbb' }), device());
    expect(out.web).toBeNull();
    expect(out.apk).toMatchObject({ version: '0.0.9', versionCode: 9, required: false, changelog: ['تحسين القارئ'] });
  });

  it('below the minimum supported version: the APK is required, even with the same native code', () => {
    const out = decideUpdate(manifest({ minimumSupportedVersionCode: 6 }), device());
    expect(out.apk).toMatchObject({ required: true });
  });

  it('never offers an APK that is not newer than the installed one', () => {
    expect(decideUpdate(manifest({ native: 'c'.repeat(24), versionCode: 5 }), device()).apk).toBeNull();
  });

  it('skips a web version this phone already rolled back, or already has waiting', () => {
    expect(decideUpdate(manifest(), device({ bad: ['0.0.9'] })).web).toBeNull();
    expect(decideUpdate(manifest(), device({ staged: '0.0.9' })).web).toBeNull();
    expect(decideUpdate(manifest(), device({ webVersion: '0.0.9' })).web).toBeNull();
  });

  it('requires a checksum for anything it downloads', () => {
    expect(decideUpdate(manifest({ web: { url: 'https://x/w.zip' } }), device()).web).toBeNull();
    expect(decideUpdate(manifest({ native: 'd'.repeat(24), apk: { url: 'https://x/a.apk' } }), device()).apk).toBeNull();
  });

  it('a local debug build never updates itself; an old-format manifest is ignored', () => {
    expect(decideUpdate(manifest(), device({ native: 'dev' }))).toEqual({ web: null, apk: null });
    expect(decideUpdate({ versionName: '0.0.9', nativeApi: 2 }, device())).toEqual({ web: null, apk: null });
  });
});

describe('dismissedRecently', () => {
  it('a required update can never be postponed', () => {
    expect(dismissedRecently({ version: '0.0.9', required: true })).toBe(false);
  });
});

describe('stable platform manifest boundaries',()=>{
  it('Windows assets never become an APK update',()=>{
    const desktop={url:'https://github.com/Meshal515/VANTARA/releases/download/stable-9/VANTARA-0.0.9-Windows-x64-Setup.exe',sha256:'a'.repeat(64),size:2048};
    expect(decideUpdate(manifest({native:'b'.repeat(24),apk:desktop,desktop}),device()).apk).toBeNull();
    expect(decideUpdate(manifest({native:'b'.repeat(24),apk:null,desktop}),device()).apk).toBeNull();
  });
  it('rejects wrong tags, malformed hashes, absent sizes and unpublished metadata',()=>{
    for(const apk of [
      {...manifest().apk,url:manifest().apk.url.replace('stable-9','stable-10')},
      {...manifest().apk,sha256:'bad'}, {...manifest().apk,size:0},
    ]) expect(decideUpdate(manifest({native:'b'.repeat(24),apk}),device()).apk).toBeNull();
    for(const over of [{format:1},{versionName:'preview'},{versionCode:'9'},{minimumSupportedVersionCode:10}])
      expect(decideUpdate(manifest(over),device())).toEqual({web:null,apk:null});
    expect(decideUpdate(manifest({native:'b'.repeat(24)}),device({official:false})).apk).toBeNull();
  });
});

describe('manual web staging ownership', () => {
  it('marks the requested download so native boot may finish it after interruption', async () => {
    const previous = globalThis.Capacitor;
    let requested;
    globalThis.Capacitor = { Plugins: { AppUpdate: { downloadWeb: async options => { requested = options; } } } };
    try {
      const { stageWeb } = await import('./updater.js');
      expect(await stageWeb({ url: 'https://x/web.zip', version: '0.0.9', sha256: 'a'.repeat(64) })).toBe(true);
      expect(requested.userInitiated).toBe(true);
    } finally { globalThis.Capacitor = previous; }
  });
});

describe('upgradeable debug APK channel', () => {
  it('checks its own debug feed, never Stable', () => {
    expect(manifestForChannel('debug')).toBe(DEBUG_MANIFEST_URL);
    expect(manifestForChannel('stable')).toBe(MANIFEST_URL);
    expect(manifestForChannel()).toBe(MANIFEST_URL);
  });
  it('permits an APK update with the same native fingerprint on debug only', () => {
    const debug = manifest({
      channel: 'debug',
      apk: {url:'https://github.com/Meshal515/VANTARA/releases/download/debug-channel/VANTARA-debug.apk',sha256:'a'.repeat(64),size:1234},
      web: null,
    });
    const installed = device({channel:'debug',versionCode:6,webVersion:'0.0.6',official:true});
    expect(decideUpdate(debug,installed).apk).toMatchObject({versionCode:9,required:false});
    expect(decideUpdate(debug,installed).web).toBeNull();
    expect(decideUpdate(debug,device({channel:'stable'})).apk).toBeNull();
    expect(decideUpdate(manifest(),installed).apk).toBeNull();
    expect(decideUpdate(debug,{...installed,official:false}).apk).toBeNull();
    expect(decideUpdate({...debug,apk:{...debug.apk,url:manifest().apk.url}},installed).apk).toBeNull();
    expect(decideUpdate({...debug,versionCode:6},installed).apk).toBeNull();
  });
});

describe('تشخيص فشل تحديث الـAPK', () => {
  it('سطر النسخة يبيّن الرقم وحالة التوقيع واسم الحزمة', async () => {
    const { versionLine } = await import('./updater.js');
    expect(versionLine({ versionName: '0.0.3037', versionCode: 3037, official: true, package: 'com.vantara.anime.debug' })).toBe('0.0.3037 (3037) · توقيع رسمي · com.vantara.anime.debug');
    expect(versionLine({ versionName: '0.0.3050', versionCode: 3050, official: false, signer: 'a1b2c3d4e5f6' })).toBe('0.0.3050 (3050) · توقيع آخر a1b2c3d4e5f6');
    expect(versionLine(null)).toBe(null);
  });
  it('رسالة أندرويد الحرفية تصل للواجهة مع نتيجة التثبيت', async () => {
    const { installApk } = await import('./updater.js');
    const listeners = {};
    globalThis.Capacitor = { Plugins: { AppUpdate: {
      addListener: async (name, fn) => { listeners[name] = fn; return { remove() {} }; },
      installApk: async () => { listeners.installResult({ status: 'conflict', message: 'INSTALL_FAILED_DUPLICATE_PERMISSION: x' }); return { started: true }; },
    } } };
    const seen = [];
    await installApk({ url: 'https://x', sha256: 'a', size: 1 }, { onResult: (s, m) => seen.push([s, m]) });
    expect(seen).toEqual([['conflict', 'INSTALL_FAILED_DUPLICATE_PERMISSION: x']]);
    delete globalThis.Capacitor;
  });
});

describe('فحص التحديث الذي طلبه المستخدم', () => {
  const withPlugin = async (plugin, run) => {
    const previous = globalThis.Capacitor;
    globalThis.Capacitor = { Plugins: { AppUpdate: plugin } };
    try { return await run(await import('./updater.js')); } finally { globalThis.Capacitor = previous; }
  };
  const offline = { info: async () => device(), manifest: async () => { throw new Error('Unable to resolve host'); } };

  it('بلا اتصال يفشل الفحص، ولا يُقال «عندك آخر نسخة»', async () => {
    await withPlugin(offline, ({ findUpdate }) => expect(findUpdate({ force: true })).rejects.toThrow(/resolve host/));
    await withPlugin({ ...offline, manifest: async () => ({ json: '<html>' }) }, ({ findUpdate }) => expect(findUpdate({ force: true })).rejects.toThrow());
  });

  it('الفحص الخلفي يبقى صامتًا، والجهاز المحدّث يصل بلا تحديث', async () => {
    await withPlugin(offline, async ({ findUpdate }) => expect(await findUpdate()).toBeNull());
    const current = { info: async () => device({ versionCode: 9, staged: manifest().versionName }), manifest: async () => ({ json: JSON.stringify(manifest()) }) };
    await withPlugin(current, async ({ findUpdate }) => expect(await findUpdate({ force: true })).toMatchObject({ web: null, apk: null }));
  });
});
