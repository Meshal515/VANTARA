const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');

test('أول إقلاع portable يرحل الحساب والإضافات قبل أن يفتح Electron ملفه الجديد', async t => {
  t.after(() => { delete require.cache[require.resolve('./main.cjs')]; });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vantara-portable-boot-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const old = path.join(dir, 'old-profile'), target = path.join(dir, 'VANTARA-data');
  await fs.mkdir(old);
  await fs.writeFile(path.join(old, 'account-and-addons.json'), 'previous-profile');
  let userData = old, finish, reject, appUserModelId, windowOptions;
  const loaded = new Promise((resolve, fail) => { finish = resolve; reject = fail; });
  const electron = {
    app: { isPackaged: true, setName() {}, setAppUserModelId(value) { appUserModelId = value; }, requestSingleInstanceLock: () => true, on() {},
      getPath: name => name === 'exe' ? path.join(dir, 'VANTARA.exe') : userData,
      setPath: (_name, value) => { userData = value; },
      whenReady: async () => { require('node:fs').mkdirSync(userData, { recursive: true }); },
      quit() {}, exit: code => reject(new Error(`exit ${code}`)) },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} }, ipcMain: { handle() {} }, net: {},
    Menu: { buildFromTemplate: value => value, setApplicationMenu() {} },
    BrowserWindow: class {
      constructor(options) {
        windowOptions = options;
        this.webContents = { setWindowOpenHandler() {}, on() {}, send() {} };
      }
      once() {}
      async loadURL() { finish(); }
    },
  };
  const previous = Module._load, platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Module._load = function(id, ...args) { return id === 'electron' ? electron : previous.call(this,id,...args); };
  Object.defineProperty(process, 'platform', { value: 'win32' });
  delete require.cache[require.resolve('./main.cjs')];
  try { require('./main.cjs'); }
  finally { Module._load = previous; Object.defineProperty(process, 'platform', platform); }
  await loaded;
  assert.equal(appUserModelId, 'com.vantara.desktop');
  assert.equal(windowOptions.icon, path.join(__dirname, 'assets/vantara.ico'));
  assert.equal(windowOptions.autoHideMenuBar, true);
  assert.equal(userData, target);
  assert.equal(await fs.readFile(path.join(target, 'account-and-addons.json'), 'utf8'), 'previous-profile');
  assert.equal(await fs.readFile(path.join(old, 'account-and-addons.json'), 'utf8'), 'previous-profile');
  delete require.cache[require.resolve('./main.cjs')];
});

// يشغّل main الحقيقي مع حدود Electron فقط بدل بناء واجهة renderer بديلة.
test('نافذة Windows تقلع الواجهة الأصلية مع sandbox ولا تعيد مدخل desktop المبسط', async () => {
  let finish;
  const loaded = new Promise(resolve => { finish = resolve; });
  const urls = [], windows = [], menus = [], handlers = new Map(), events = new Map();
  const reportDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vantara-canonical-test-'));
  const reportPath = path.join(reportDir, 'report.json');
  process.argv.push(`--smoke-report=${reportPath}`);
  let reportTimer;
  const previousTimer = globalThis.setTimeout;
  globalThis.setTimeout = (fn, delay, ...args) => delay === 12000 ? (reportTimer = fn, 0) : previousTimer(fn, delay, ...args);
  const electron = {
    app: { setName() {}, requestSingleInstanceLock: () => true, on() {}, whenReady: async () => {}, getPath: () => os.tmpdir(), quit() {}, exit(code) { finish(Promise.reject(new Error(`exit ${code}`))); } },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    ipcMain: { handle(name,fn) { handlers.set(name,fn); } },
    net: {},
    Menu: { buildFromTemplate(template) { menus.push(template); return template; }, setApplicationMenu() {} },
    BrowserWindow: class {
      constructor(options) {
        windows.push(options);
        this.webContents = { setWindowOpenHandler() {}, on(name,fn) { events.set(name,fn); }, send() {}, executeJavaScript: async () => ({ url: 'vantara://app/index.html', gate: true }), capturePage: async () => ({ toPNG: () => Buffer.from('fixture') }) };
      }
      once() {}
      async loadURL(url) { urls.push(url); finish(); }
    },
  };
  const previous = Module._load;
  Module._load = function(id, ...args) { return id === 'electron' ? electron : previous.call(this,id,...args); };
  try { require('./main.cjs'); } finally { Module._load = previous; }
  await loaded;
  await new Promise(resolve => previousTimer(resolve,0));
  globalThis.setTimeout = previousTimer;
  process.argv.pop();
  assert.deepEqual(urls, ['vantara://app/index.html']);
  assert.equal(windows[0].webPreferences.sandbox,true);
  assert.equal(windows[0].webPreferences.contextIsolation,true);
  assert.equal(windows[0].webPreferences.nodeIntegration,false);
  assert.equal(windows[0].webPreferences.webSecurity,true);
  for(const item of menus[0][0].submenu) if(item.click) await item.click();
  assert.ok(urls.every(url => url === 'vantara://app/index.html'));
  assert.ok(handlers.has('vantara:start-playback'));
  events.get('console-message')?.({ details: { level: 3, message: 'تعذر https://provider.test/secret?token=keep', lineNumber: 9, sourceId: 'vantara://app/app.js' } });
  events.get('did-fail-load')?.({}, -6, 'الملف غير موجود', 'vantara://app/missing.js', false);
  await reportTimer();
  const report = JSON.parse(await fs.readFile(reportPath, 'utf8'));
  assert.deepEqual(report.consoleErrors, [{ level: 3, message: 'تعذر [رابط خارجي]', line: 9, source: 'vantara://app/app.js' }]);
  assert.deepEqual(report.failedLoads, [{ code: -6, message: 'الملف غير موجود', url: 'vantara://app/missing.js', mainFrame: false }]);
  assert.ok(!JSON.stringify(report).includes('token=keep'));
  await fs.rm(reportDir,{recursive:true,force:true});
});

test('I5-D01: save-text-file يحفظ النسخة القديمة عند فشل مطابقة SHA-256 ويستبدل ذريًا عند النجاح فقط', async t => {
  t.after(() => { delete require.cache[require.resolve('./main.cjs')]; });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vantara-passport-atomic-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const targetPath = path.join(dir, 'passport.json');
  await fs.writeFile(targetPath, '{"old":"valid-passport"}');

  let finish, wc;
  const loaded = new Promise(resolve => { finish = resolve; });
  const handlers = new Map();
  const electron = {
    app: { setName() {}, requestSingleInstanceLock: () => true, on() {}, whenReady: async () => {}, getPath: () => dir, quit() {}, exit() {} },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    ipcMain: { handle(name, fn) { handlers.set(name, fn); } },
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath: targetPath }) },
    net: {},
    Menu: { buildFromTemplate: v => v, setApplicationMenu() {} },
    BrowserWindow: class {
      constructor() {
        const mainFrame = { url: 'vantara://app/index.html' };
        this.webContents = { mainFrame, setWindowOpenHandler() {}, on() {}, send() {} };
        wc = this.webContents;
      }
      once() {}
      async loadURL() { finish(); }
    },
  };
  const previous = Module._load;
  Module._load = function(id, ...args) { return id === 'electron' ? electron : previous.call(this, id, ...args); };
  delete require.cache[require.resolve('./main.cjs')];
  try { require('./main.cjs'); } finally { Module._load = previous; }
  await loaded;

  const save = handlers.get('vantara:save-text-file');
  const event = { sender: wc, senderFrame: wc.mainFrame };
  const bad = await save(event, { name: 'passport.json', text: '{"corrupt":true}', sha256: '0'.repeat(64) });
  assert.equal(bad.status, 'failed');
  assert.equal(bad.reason, 'verify_mismatch');
  // النسخة الصالحة السابقة لا يجوز أن تُمحى أو تُستبدل عند فشل التحقق
  assert.equal(await fs.readFile(targetPath, 'utf8'), '{"old":"valid-passport"}');
  assert.deepEqual(await fs.readdir(dir), ['passport.json']);

  const validText = '{"new":"verified-passport"}';
  const validSha = require('node:crypto').createHash('sha256').update(validText).digest('hex');
  const good = await save(event, { name: 'passport.json', text: validText, sha256: validSha });
  assert.equal(good.status, 'saved');
  assert.equal(good.sha256, validSha);
  assert.equal(await fs.readFile(targetPath, 'utf8'), validText);
  assert.deepEqual(await fs.readdir(dir), ['passport.json']);
});

test('I5-D02 & I5-D03: download-update يسلسل التنزيلات المتزامنة، وapply-update يعالج خطأ spawn دون إنهاء التطبيق أو نجاح زائف', async t => {
  t.after(() => { delete require.cache[require.resolve('./main.cjs')]; });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vantara-update-guard-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, 'updates'), { recursive: true });
  const { EventEmitter } = require('node:events');

  let finish, wc, downloadCalls = 0, resolveDownload, quitCalls = 0;
  const loaded = new Promise(resolve => { finish = resolve; });
  const handlers = new Map();
  const realUpdater = require('./updater.cjs');
  const fakeUpdater = {
    ...realUpdater,
    downloadUpdate: async ({ update }) => {
      downloadCalls += 1;
      return new Promise(resolve => {
        resolveDownload = () => resolve(path.join(dir, 'updates', `VANTARA-${update.version}-Setup.exe`));
      });
    },
  };
  const realCp = require('node:child_process');
  const fakeCp = {
    ...realCp,
    spawn: () => {
      const child = new EventEmitter();
      child.unref = () => {};
      setImmediate(() => child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })));
      return child;
    },
  };
  const electron = {
    app: { isPackaged: false, setName() {}, setAppUserModelId() {}, requestSingleInstanceLock: () => true, on() {}, whenReady: async () => {}, getPath: name => name === 'exe' ? path.join(dir, 'VANTARA.exe') : dir, quit() { quitCalls += 1; }, exit() {} },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    ipcMain: { handle(name, fn) { handlers.set(name, fn); } },
    net: {},
    Menu: { buildFromTemplate: v => v, setApplicationMenu() {} },
    BrowserWindow: class {
      constructor() {
        const mainFrame = { url: 'vantara://app/index.html' };
        this.webContents = { mainFrame, setWindowOpenHandler() {}, on() {}, send() {} };
        wc = this.webContents;
      }
      once() {}
      async loadURL() { finish(); }
    },
  };
  const previous = Module._load;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Module._load = function(id, ...args) {
    if (id === 'electron') return electron;
    if (id === './updater.cjs') return fakeUpdater;
    if (id === 'node:child_process') return fakeCp;
    return previous.call(this, id, ...args);
  };
  Object.defineProperty(process, 'platform', { value: 'win32' });
  delete require.cache[require.resolve('./main.cjs')];
  try { require('./main.cjs'); } finally { Module._load = previous; Object.defineProperty(process, 'platform', platform); }
  await loaded;

  const event = { sender: wc, senderFrame: wc.mainFrame };
  const dl = handlers.get('vantara:download-update');
  const apply = handlers.get('vantara:apply-update');

  // تنزيلان متزامنان لنفس الإصدار يجب ألا يشغّلا downloadUpdate مرتين
  const platform2 = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  const prevLoad2 = Module._load;
  Module._load = function(id, ...args) { return id === 'node:child_process' ? fakeCp : prevLoad2.call(this, id, ...args); };
  try {
    const p1 = dl(event, { version: '9.9.9', sha256: 'a'.repeat(64), size: 10, url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-9/VANTARA-9.9.9-Windows-x64-Setup.exe' });
    const p2 = dl(event, { version: '9.9.9', sha256: 'a'.repeat(64), size: 10, url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-9/VANTARA-9.9.9-Windows-x64-Setup.exe' });
    await new Promise(r => setImmediate(r));
    assert.equal(downloadCalls, 1, 'يجب تسلسل تنزيلات التحديث المتزامنة');
    resolveDownload();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ready, true);
    assert.equal(r2.ready, true);

    // فشل spawn يجب ألا يُسقط العملية بحدث error غير مُعالَج وألا يغلق التطبيق أو يعلن النجاح
    await assert.rejects(() => Promise.resolve(apply(event)));
    await new Promise(r => setTimeout(r, 80));
    assert.equal(quitCalls, 0, 'لا يجوز إغلاق التطبيق عند فشل تشغيل المثبّت');
  } finally {
    Module._load = prevLoad2;
    Object.defineProperty(process, 'platform', platform2);
  }
});

/** يقلع main الحقيقي بحدود Electron فقط، ويعيد أحداث التطبيق والنافذة والجلسات التي سجّلها. */
async function bootMain(t, { stubs = {} } = {}) {
  t.after(() => { delete require.cache[require.resolve('./main.cjs')]; });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vantara-main-life-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let finish;
  const loaded = new Promise(resolve => { finish = resolve; });
  const appEvents = new Map(), windowEvents = new Map(), calls = { quit: 0, exit: [] }, sessions = new Map();
  const ses = name => { if (!sessions.has(name)) sessions.set(name, { setPermissionRequestHandler(fn) { this.request = fn; }, setPermissionCheckHandler(fn) { this.check = fn; }, setUserAgent() {}, on() {}, cookies: {} }); return sessions.get(name); };
  const electron = {
    app: { setName() {}, requestSingleInstanceLock: () => true, on(name, fn) { appEvents.set(name, fn); }, whenReady: async () => {}, getPath: () => dir, quit() { calls.quit += 1; }, exit(code) { calls.exit.push(code); } },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} }, ipcMain: { handle() {} }, net: {},
    session: { fromPartition: ses, defaultSession: ses('default') },
    Menu: { buildFromTemplate: v => v, setApplicationMenu() {} },
    BrowserWindow: class {
      constructor() { this.webContents = { setWindowOpenHandler() {}, on() {}, send() {} }; }
      on(name, fn) { windowEvents.set(name, fn); }
      once() {}
      async loadURL() { finish(); }
    },
  };
  const previous = Module._load;
  Module._load = function(id, ...args) { return id === 'electron' ? electron : stubs[id] ?? previous.call(this, id, ...args); };
  t.after(() => { Module._load = previous; });
  delete require.cache[require.resolve('./main.cjs')];
  require('./main.cjs');
  await loaded;
  return { appEvents, windowEvents, calls, sessions };
}

test('إغلاق النافذة الرئيسية ينهي التطبيق ولو بقيت نافذة تحقق مخفية', async t => {
  const { windowEvents, calls } = await bootMain(t);
  assert.ok(windowEvents.has('closed'), 'main window close is handled');
  windowEvents.get('closed')();
  assert.equal(calls.quit, 1);
});

test('محرك لا يستجيب عند الإغلاق لا يُبقي عملية بلا نافذة', async t => {
  let closing = 0;
  const stuck = { createSuwayomiRuntime: () => ({ close: () => { closing += 1; return new Promise(() => {}); }, convert() {} }) };
  const { appEvents, calls } = await bootMain(t, { stubs: { './suwayomi-runtime.cjs': stuck } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  appEvents.get('before-quit')({ preventDefault() {} });
  assert.equal(closing, 1);
  assert.deepEqual(calls.exit, []);
  t.mock.timers.tick(20_000);
  assert.deepEqual(calls.exit, [0]);
});

test('صفحات إعداد الإضافات بلا أذونات جهاز، وواجهة VANTARA كما كانت', async t => {
  const { sessions } = await bootMain(t);
  const settings = sessions.get('persist:vantara-addon-settings');
  const ask = (target, permission, details = {}, contents = {}) => { let answer; target.request(contents, permission, value => { answer = value; }, details); return answer; };
  for (const permission of ['media', 'geolocation', 'notifications', 'midi', 'display-capture', 'openExternal']) {
    assert.equal(ask(settings, permission), false, permission);
    assert.equal(settings.check({}, permission, 'https://addon.example'), false, permission);
  }
  assert.equal(ask(settings, 'clipboard-sanitized-write'), true, 'copy buttons keep working');
  const main = sessions.get('default');
  assert.equal(ask(main, 'notifications', { requestingUrl: 'vantara://app/index.html' }), true);
  assert.equal(ask(main, 'media', { requestingUrl: 'https://embedded.example/' }), false);
  assert.equal(main.check({}, 'media', 'https://embedded.example/', {}), false);
});
