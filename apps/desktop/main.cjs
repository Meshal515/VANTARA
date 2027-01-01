const { app, BrowserWindow, ipcMain, protocol, net, Menu, shell, screen, session, dialog, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { assetPath, isAppFrame, configuredAddonUrl, assertPublicHttpsUrl } = require('./security.cjs');
const { fetchPublicBytes } = require('./public-fetch.cjs');
const { firstPartyRequest, cloudflareApiRequest, serverOrigin, ORIGIN: FIRST_PARTY_ORIGIN } = require('./first-party.cjs');
const { migratePortableProfile } = require('./profile.cjs');
const { createVideoHost } = require('./video-host.cjs');
const { createWindowFullscreen } = require('./fullscreen.cjs');
const windowFrame = require('./window-frame.cjs');
const { createDiscordRpc } = require('./discord-rpc.cjs');
const updater = require('./updater.cjs');
const channelInfo = require('./channel.cjs').readChannel(__dirname);

protocol.registerSchemesAsPrivileged([
  { scheme: 'vantara', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  // صور صفحات وأغلفة إضافات المانجا من المحرك المحلي (suwayomi-engine.cjs: مساران مسموحان فقط)
  { scheme: 'vantara-engine', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
// Debug: اسم ومعرّف مستقلان ⇒ userData وقفل نسخة واحدة ومجلد تثبيت منفصلة عن Stable.
app.setName(channelInfo.productName);
if (process.platform === 'win32') app.setAppUserModelId(channelInfo.appId);
// «وضع أول زائر» (Debug): مجلد بيانات جديد قبل القفل وقبل أي جلسة، فلا يُقرأ ملف من نسخة صاحب الجهاز
const visitorHome=require('./visitor.cjs').visitorProfile(channelInfo.channel);
if(visitorHome)app.setPath('userData',visitorHome);
if (!app.requestSingleInstanceLock()) app.exit(0);
const previousProfile=app.getPath('userData');
const executableFolder=path.dirname(app.getPath('exe'));
const portable=process.platform==='win32'&&app.isPackaged&&!require('node:fs').existsSync(path.join(executableFolder,'Uninstall.exe'));
const portableProfile=path.join(executableFolder,channelInfo.channel==='debug'?'VANTARA-Debug-data':'VANTARA-data');
// يكتمل النقل قبل اختيار userData وقبل أول session/BrowserWindow.
const profileReady=portable&&!visitorHome?migratePortableProfile(previousProfile,portableProfile)
  .then(()=>app.setPath('userData',portableProfile)):Promise.resolve();
let window;
let discord = null;
let services;
let mangaRuntime=null;
let mangaEngine=null;
let videoHost;
let overlay=null;
let overlayWindow=null;
let windowZoom=null; // window-zoom.cjs: حجم الواجهة من عرض النافذة
let fullscreenController;
let playbackSession=null;
let quitting = false;
const QUIT_DEADLINE_MS = 15_000;
// تحديث نُزّل وتحقق: يُثبَّت بإعادة التشغيل الآن، أو بصمت عند الإغلاق إن أُجّل
let pendingUpdate = null;
let updateDownload = null;
const appVersion = require('./package.json').version;
const updatesDir = () => path.join(app.getPath('userData'), 'updates');
const attemptFile = () => path.join(updatesDir(), 'attempt.json');
function readAttempt() {
  try { return JSON.parse(require('node:fs').readFileSync(attemptFile(), 'utf8')); } catch { return null; }
}
function spawnUpdateInstaller(relaunch) {
  if (!pendingUpdate || pendingUpdate.scheduled || process.platform !== 'win32') return null;
  // المحاولة الصامتة السابقة لهذا الإصدار لم تكتمل (ما زلنا على الإصدار الأقدم): المثبّت بواجهته هذه المرة
  const attempt = readAttempt();
  const interactive = attempt?.version === pendingUpdate.version && updater.attemptFailed(attempt, appVersion);
  const { file, args, options } = updater.installCommand({ installer: pendingUpdate.file, exe: app.getPath('exe'), relaunch, interactive });
  try { require('node:fs').writeFileSync(attemptFile(), JSON.stringify({ version: pendingUpdate.version, from: appVersion, at: Date.now(), interactive })); } catch {}
  const target = pendingUpdate;
  target.scheduled = true;
  let child;
  try {
    child = require('node:child_process').spawn(file, args, options);
  } catch (error) {
    target.scheduled = false;
    return { error };
  }
  return { child, target };
}
function scheduleUpdateInstall(relaunch) {
  const launched = spawnUpdateInstaller(relaunch);
  if (!launched || launched.error) return false;
  launched.child.once('error', () => { launched.target.scheduled = false; });
  launched.child.unref();
  return true;
}
async function scheduleUpdateInstallConfirmed(relaunch) {
  const launched = spawnUpdateInstaller(relaunch);
  if (!launched) return false;
  if (launched.error) throw launched.error;
  await new Promise((resolve, reject) => {
    const onSpawn = () => {
      launched.child.off('error', onError);
      resolve();
    };
    const onError = (error) => {
      launched.child.off('spawn', onSpawn);
      launched.target.scheduled = false;
      reject(error);
    };
    launched.child.once('spawn', onSpawn);
    launched.child.once('error', onError);
  });
  launched.child.unref();
  return true;
}
// بعد تحديث اكتمل: المثبّت وسجل المحاولة لا يبقيان على القرص
function clearFinishedUpdate() {
  const attempt = readAttempt();
  if (!attempt || updater.attemptFailed(attempt, appVersion)) return;
  require('node:fs').promises.rm(updatesDir(), { recursive: true, force: true }).catch(() => {});
}
const { linkRequest, isLinkReturn } = require('./link-api.cjs');
const settingsWindows = new Set();
/** أذونات كل جلسة صريحة: واجهة VANTARA كما كانت، وصفحات إعداد الإضافات لا تحتاج إلا النسخ وملء الشاشة. */
const SETTINGS_PARTITION = 'persist:vantara-addon-settings';
const SETTINGS_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);
function restrictPermissions() {
  const settings = session?.fromPartition?.(SETTINGS_PARTITION);
  settings?.setPermissionRequestHandler?.((_contents, permission, callback) => callback(SETTINGS_PERMISSIONS.has(permission)));
  settings?.setPermissionCheckHandler?.((_contents, permission) => SETTINGS_PERMISSIONS.has(permission));
  // الجلسة الافتراضية لواجهة VANTARA وحدها
  const own = (contents, details, origin) => isAppFrame(details?.requestingUrl || origin || contents?.getURL?.());
  session?.defaultSession?.setPermissionRequestHandler?.((contents, _permission, callback, details) => callback(own(contents, details)));
  session?.defaultSession?.setPermissionCheckHandler?.((contents, _permission, origin, details) => own(contents, details, origin));
}
const assets = path.join(__dirname, 'web');
const windowIcon = channelInfo.channel === 'debug'
  ? path.join(__dirname, process.platform === 'win32' ? 'assets/vantara-debug.ico' : 'assets/vantara-debug.png')
  : process.platform === 'win32' ? path.join(__dirname, 'assets/vantara.ico') : path.join(assets, 'icons/icon-512.png');
const native = path.join(__dirname, 'native');
const reportOption = process.argv.find(x => x.startsWith('--smoke-report='));
const videoReportOption=process.argv.find(x=>x.startsWith('--native-video-smoke-report='));
const torrentReportOption=process.argv.find(x=>x.startsWith('--native-torrent-smoke-report='));
const updateReportOption=process.argv.find(x=>x.startsWith('--update-smoke-report='));
const sourceReportOption=process.argv.find(x=>x.startsWith('--source-smoke-report='));
const mangaEngineReportOption=process.argv.find(x=>x.startsWith('--manga-engine-smoke-report='));
app.on('second-instance', () => { if (window && !window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); } });

function publish(event) {
  // MPV's native HWND cannot dispatch Electron renderer keyboard shortcuts.
  // Route its verified input.conf script messages to the real main-window
  // fullscreen controller and native-player lifecycle.
  if(event.type==='playback/action' && event.session===playbackSession){
    if(event.action==='fullscreen')fullscreenController?.toggle();
    else if(event.action==='close'){
      // Escape exits fullscreen first; outside fullscreen it closes playback.
      // Closing on the first Escape would destroy the live native video HWND
      // while the overlay and renderer still expect a valid session.
      if(window?.isFullScreen())fullscreenController?.set(false);
      else void services?.stopPlayback({session:event.session}).catch(()=>{});
    }
    return;
  }
  if(event.type==='playback/preparing')playbackSession=event.session;
  if(['playback/closed','playback/error'].includes(event.type)&&event.session===playbackSession)playbackSession=null;
  if (window && !window.isDestroyed()) window.webContents.send('vantara:event', event);
}

function openSettings(url) {
  const u = assertPublicHttpsUrl(url);
  const popup = new BrowserWindow({
    title: 'إعداد الإضافة · VANTARA', width: 1000, height: 800, parent: window,
    backgroundColor: '#08080a', autoHideMenuBar: true, icon: windowIcon,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: SETTINGS_PARTITION },
  });
  settingsWindows.add(popup);
  popup.on('closed', () => settingsWindows.delete(popup));
  const capture = (event, target) => {
    if (isLinkReturn(target)) { event.preventDefault(); publish({ type: 'link/return', url: target }); popup.close(); window.show(); window.focus(); return; }
    if (/^stremio:/i.test(target)) {
      event.preventDefault();
      try { publish({ type: 'addon/install', url: configuredAddonUrl(target) }); popup.close(); window.show(); window.focus(); }
      catch { popup.webContents.executeJavaScript('alert("رابط الإضافة غير صالح. انسخ رابط manifest.json إلى VANTARA.")').catch(() => {}); }
      return;
    }
    try { assertPublicHttpsUrl(target); }
    catch { event.preventDefault(); }
  };
  popup.webContents.on('will-navigate', capture);
  popup.webContents.on('will-redirect', capture);
  popup.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^stremio:/i.test(target)) {
      try { publish({ type: 'addon/install', url: configuredAddonUrl(target) }); popup.close(); window.focus(); } catch { /* الإرشاد المرئي في مدير الإضافات يبقى متاحًا */ }
    } else {
      try { assertPublicHttpsUrl(target); void popup.loadURL(target); } catch { /* */ }
    }
    return { action: 'deny' };
  });
  return popup.loadURL(u.href);
}

function register(channel, handler) {
  ipcMain.handle(`vantara:${channel}`, (event, args) => {
    if (event.sender !== window?.webContents || event.senderFrame !== window?.webContents.mainFrame || !isAppFrame(event.senderFrame?.url)) throw new Error('هذا الطلب ليس من VANTARA المحلي');
    return handler(args);
  });
}

Promise.all([app.whenReady(),profileReady]).then(async () => {
  clearFinishedUpdate();
  restrictPermissions();
  protocol.handle('vantara', async request => {
    try {
      const file = assetPath(assets, request.url);
      const result = await net.fetch(pathToFileURL(file).href);
      if (path.basename(file) === 'index.html' && path.dirname(file) === assets) {
        const html = (await result.text()).replace('<script type="module" src="/app.js"></script>', '<script type="module" src="/desktop/full-boot.js"></script>');
        return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return result;
    } catch { return new Response('الملف غير موجود', { status: 404 }); }
  });
  const { createDesktopServices, challengePage } = await import('./src/services.mjs');
  // صفحات تحقق المواقع (Cloudflare وحمايات الاستضافة): Chromium مخفي يحلها كـWebView الـAPK (source-browser.cjs)
  const { createSourceBrowser, chromeUserAgent } = require('./source-browser.cjs');
  // بلا جلسات Electron (بيئة اختبار): لا متصفح مخفي، والطلبات كما كانت
  const sourceBrowser = session?.fromPartition ? createSourceBrowser({ BrowserWindow, session, net, userAgent: chromeUserAgent(process.versions.chrome), isChallenge: challengePage }) : null;
  // إضافات Mihon (Suwayomi) تحل Cloudflare بالمتصفح نفسه عبر جسر محلي بواجهة FlareSolverr (cf-bridge.cjs)
  const cloudflareBridge = sourceBrowser ? require('./cf-bridge.cjs').createCloudflareBridge({
    solve: sourceBrowser.solve, cookies: sourceBrowser.cookies, request: sourceBrowser.request, userAgent: sourceBrowser.userAgent, isChallenge: challengePage,
    onChallenge: host => publish({ type: 'source-verification/required', host }),
  }) : null;
  if(process.platform==='win32')videoHost=createVideoHost({
    getWindow:()=>window,
    executable:process.env.VANTARA_VIDEO_HOST_BINARY||path.join(native,'vantara-video-host.exe'),
    scaleFactor:bounds=>screen.getDisplayMatching(bounds).scaleFactor,
    onFailure:session=>{publish({type:'playback/error',session,message:'أغلقت نافذة الفيديو المدمجة؛ اختر مصدرًا من جديد'});void services?.stopPlayback({session});},
  });
  // طبقة أدوات المشغل بتصميم الـAPK فوق الفيديو الأصلي (player-overlay.cjs)؛ ويندوز فقط
  if(videoHost){
    const {createPlayerOverlay}=require('./player-overlay.cjs');
    overlay=createPlayerOverlay({BrowserWindow,getWindow:()=>window,onWindow:win=>{overlayWindow=win;fullscreenController?.bindInput(win);win.webContents.on('did-finish-load',()=>win.webContents.setZoomFactor(windowZoom?.factor??1));},onFullscreen:(enabled,win)=>videoHost?.fullscreen(enabled,win.getNativeWindowHandle()),preload:path.join(__dirname,'overlay-preload.cjs'),url:'vantara://app/desktop/overlay.html',args:[`--vantara-channel=${channelInfo.channel==='debug'?'debug':'stable'}`],
      onCommand:message=>{if(window&&!window.isDestroyed())window.webContents.send('vantara:overlay-command',message);}});
    ipcMain.handle('vantara:overlay-command',(event,args)=>overlay.command(event,args));
  }
  services = createDesktopServices({
    userData: app.getPath('userData'),
    // libtorrent أساسي إن أُرفق (قرار المشروع: مستوى APK)، وrqbit احتياطي دائم (services.engineOrder)
    binaries: { libtorrent: process.env.VANTARA_TORRENT_HOST_BINARY || (require('node:fs').existsSync(path.join(native, 'vantara-torrent.exe')) ? path.join(native, 'vantara-torrent.exe') : null), rqbit: process.env.VANTARA_RQBIT_BINARY || path.join(native, 'rqbit.exe'), mpv: process.env.VANTARA_MPV_BINARY || path.join(native, 'mpv.exe') },
    platform: process.platform,
    videoHost,
    inputConf:path.join(__dirname,'native-host/input.conf'),
    // خطوط «شكل الترجمة»: تنسخها build-windows.mjs، وفي مجلد المشروع من مكانها
    subtitleFonts:[path.join(__dirname,'fonts'),path.join(__dirname,'../../android/app/src/main/assets/fonts/translation-v2')].find(dir=>require('node:fs').existsSync(dir))??null,
    onEvent: publish,
    browserFetch: sourceBrowser?.fetch ?? null,
    sourceUserAgent: sourceBrowser?.userAgent,
  });
  for (const [name, method] of [['request-resource', 'requestResource'], ['prewarm-torrent', 'prewarmTorrent'], ['warm-torrent', 'warmTorrent'], ['start-playback', 'startPlayback'], ['stop-playback', 'stopPlayback'], ['playback-command', 'playbackCommand'], ['preview-frame', 'previewFrame'], ['moment-still', 'momentStill']]) register(name, args => services[method](args));
  // صفحة التحقق الظاهرة (طلب صريح من المستخدم بزر «تحقق»): مضيف عام فقط، ونجاحها يمرر طلباته بجلسة المتصفح
  register('verify-source', async ({ host } = {}) => {
    const name = String(host ?? '').toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(name) || name.length > 253) return { host: name, state: 'failed', reason: 'invalid_endpoint' };
    if (!sourceBrowser) return { host: name, state: 'failed', reason: 'webview_unavailable' };
    const result = await sourceBrowser.verify({ url: `https://${name}/`, parent: window });
    if (result.state === 'verified') services.trustBrowserHost(name);
    return result;
  });
  // إضافات Mihon في ويندوز: محرك Suwayomi محلي (127.0.0.1، مصادقة بسر عشوائي)، والثقة والمستودعات عندنا
  {
    const { createSuwayomiRuntime } = require('./suwayomi-runtime.cjs');
    const { createSuwayomiEngine } = require('./suwayomi-engine.cjs');
    const mangaRoot = path.join(app.getPath('userData'), 'suwayomi');
    const loopback = url => /^http:\/\/127\.0\.0\.1:\d+\//.test(String(url));
    // الشبكة الخارجية عبر Chromium (إعدادات الوكيل في النظام)؛ المحرك المحلي عبر fetch الخاص بـNode
    const fetchFor = (url, init) => loopback(url) ? globalThis.fetch(url, init) : net.fetch(url, init);
    const fetchBytes = (url, limit) => fetchPublicBytes(url, limit, { net });
    mangaRuntime = createSuwayomiRuntime({ root: mangaRoot, fetch: fetchFor, cloudflare: cloudflareBridge ? () => cloudflareBridge.start() : null, onProgress: p => publish({ type: 'manga-engine/progress', ...p }) });
    mangaEngine = createSuwayomiEngine({ root: mangaRoot, runtime: mangaRuntime, fetchBytes, convert: (bytes) => mangaRuntime.convert(bytes), onEvent: publish });
    protocol.handle('vantara-engine', request => mangaEngine.media(request.url));
    register('manga-engine', ({ method, args } = {}) => mangaEngine.call(String(method ?? ''), args));
    // التحديث الذاتي الآمن مرة كل يوم وقت عمل المحرك فقط (لا يُشغَّل من أجله)
    setInterval(() => { void mangaEngine.autoUpdate().catch(() => {}); }, 60 * 60_000).unref?.();
    // تسخين بعد أن تظهر الواجهة (لا يبطئ الإقلاع)، لمن عنده إضافات فقط؛ ثم فحص التحديث اليومي
    if (!mangaEngineReportOption) setTimeout(() => { void mangaEngine.warmUp().then((on) => on && mangaEngine.autoUpdate()).catch(() => {}); }, 2500).unref?.();
  }
  discord = createDiscordRpc();
  register('discord-presence', (args) => discord.set(args?.clientId, args?.activity));
  register('open-external', ({ url }) => openSettings(url));
  // حفظ ملف نصي (VANTARA Passport) في مكان يختاره المستخدم، ثم قراءته من القرص ومطابقة بصمته: «حُفظ» يعني ملفًا دائمًا
  // يجده المستخدم بعد إعادة التشغيل، لا نافذة فُتحت. الحجم بالبايت محدود، والاسم يُنقّى، والإلغاء ليس نجاحًا.
  register('save-text-file', async ({ name, text, sha256 } = {}) => {
    const MAX = 32 * 1024 * 1024;
    const body = Buffer.from(String(text ?? ''), 'utf8');
    if (!body.length || body.length > MAX) throw new Error('حجم الملف غير مسموح');
    const safeName = String(name ?? 'vantara.json').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'vantara.json';
    const picked = await dialog.showSaveDialog(window, { defaultPath: path.join(app.getPath('documents'), safeName), filters: [{ name: 'VANTARA Passport', extensions: ['json'] }] });
    if (picked.canceled || !picked.filePath) return { status: 'cancelled' };
    const crypto = require('node:crypto');
    const tmpPath = path.join(path.dirname(picked.filePath), `.${path.basename(picked.filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
      const fh = await fs.open(tmpPath, 'w');
      try {
        await fh.writeFile(body);
        await fh.sync();
      } finally {
        await fh.close();
      }
      const back = await fs.readFile(tmpPath);
      const digest = crypto.createHash('sha256').update(back).digest('hex');
      if (back.length !== body.length || (sha256 && digest !== sha256)) {
        await fs.rm(tmpPath, { force: true }).catch(() => {});
        return { status: 'failed', reason: 'verify_mismatch' };
      }
      await fs.rename(tmpPath, picked.filePath);
      return { status: 'saved', location: picked.filePath, bytes: back.length, sha256: digest };
    } catch (error) {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      throw error;
    }
  });
  // آخر التحديثات المحلي: SQLite في مجلد بيانات المستخدم (يبقى بعد التحديث)، قاعدة لكل حساب. يُفتح عند أول طلب.
  let latestStore = null;
  register('latest-store', (request = {}) => { latestStore ??= require('./latest-store.cjs').createSqliteLatestStore({ dir: path.join(app.getPath('userData'), 'latest') }); return latestStore.call(request); });
  app.on('will-quit', () => latestStore?.close());
  register('open-update-page', async ({ url } = {}) => {
    await shell.openExternal(updater.officialInstallerUrl(url, channelInfo.channel));
    return true;
  });
  // النسخة المحمولة (ZIP) لا مثبّت لها: تبقى على فتح صفحة التنزيل
  register('download-update', async (update) => {
    if (portable || process.platform !== 'win32') return { ready: false, manual: true };
    if (pendingUpdate?.scheduled) throw new Error('التحديث قيد التثبيت بالفعل');
    const version = String(update?.version ?? '');
    if (pendingUpdate?.version === version) return { ready: true, version: pendingUpdate.version };
    if (updateDownload) {
      if (updateDownload.version === version) return updateDownload.promise;
      throw new Error('تنزيل تحديث آخر قيد التنفيذ بالفعل');
    }
    const promise = (async () => {
      const file = await updater.downloadUpdate({
        update, dir: path.join(app.getPath('userData'), 'updates'),
        installed: { channel: channelInfo.channel, version: appVersion, build: channelInfo.build },
        fetch: (url, options) => net.fetch(url, options),
        onProgress: (p) => publish({ type: 'update/progress', ...p }),
      });
      pendingUpdate = { version, file, scheduled: false };
      return { ready: true, version: pendingUpdate.version };
    })().finally(() => {
      if (updateDownload?.promise === promise) updateDownload = null;
    });
    updateDownload = { version, promise };
    return promise;
  });
  register('apply-update', async () => {
    if (!(await scheduleUpdateInstallConfirmed(true))) throw new Error('لا يوجد تحديث جاهز للتثبيت');
    setTimeout(() => app.quit(), 50);
    return true;
  });
  // خوادم المزامنة: الأصلي + أي خادم شخصي يختاره أو ينضم إليه المستخدم (محصورة بـHTTPS أو محلي)
  const allowedServerOrigins = new Set([FIRST_PARTY_ORIGIN]);
  register('first-party-origin', ({ origin } = {}) => {
    const o = serverOrigin(origin);
    if (!o) return false;
    if (allowedServerOrigins.size > 20) {
      const oldest = [...allowedServerOrigins].find((x) => x !== FIRST_PARTY_ORIGIN);
      if (oldest) allowedServerOrigins.delete(oldest);
    }
    allowedServerOrigins.add(o);
    return true;
  });
  register('request-first-party', args => firstPartyRequest(args,(url,options)=>net.fetch(url,options),[...allowedServerOrigins]));
  register('secret-store', require('./secret-store.cjs').createSecretStore({ dir: path.join(app.getPath('userData'), 'secrets'), safeStorage }));
  register('request-cloudflare-api', args => cloudflareApiRequest(args,(url,options)=>net.fetch(url,options)));
  register('request-linked', args => linkRequest(args,(url,options)=>net.fetch(url,options),appVersion));
  register('show-app',()=>{videoHost?.hide();window.show();window.focus();return true;});
  register('show-player',()=>{videoHost?.show();window.show();window.focus();return true;});
  register('player-viewport',args=>{overlay?.viewport(args);return videoHost?.viewport(args)??false;});
  register('player-overlay',args=>{
    if(!overlay)return false;
    if(args?.open===true)return overlay.open(args);
    if(args?.close===true)return overlay.close(args);
    return overlay.state(args);
  });
  register('visitor',require('./visitor.cjs').createVisitorCommand({app,channel:channelInfo.channel}));
  register('player-fullscreen',({enabled}={})=>fullscreenController.set(enabled));
  window = new BrowserWindow({
    title: channelInfo.title, width: 1400, height: 950, minWidth: 760, minHeight: 560,
    backgroundColor: '#08080a', show: false, icon: windowIcon, autoHideMenuBar: true, ...windowFrame.frameOptions(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), additionalArguments: [...require('./channel.cjs').rendererArguments(channelInfo, appVersion), ...windowFrame.frameArguments()], sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
  });
  // إغلاق النافذة الرئيسية ينهي التطبيق: صفحة تحقق مخفية (source-browser) كانت تُبقيه حيًا بلا نافذة ومحركاته تعمل
  window.on?.('closed',()=>app.quit());
  window.on?.('resize',()=>{videoHost?.resize();overlay?.place();});
  window.on?.('move',()=>{videoHost?.resize();overlay?.place();});
  window.on?.('minimize',()=>{videoHost?.hide();overlay?.place();});
  window.on?.('restore',()=>{videoHost?.show();overlay?.place();});
  fullscreenController=createWindowFullscreen({window,layout:()=>{videoHost?.resize();overlay?.place();},onState:enabled=>publish({type:'window/fullscreen',enabled})});
  register('window-control',windowFrame.createWindowControl({window,screen,publish}));
  window.webContents.on('did-start-navigation',(_event,_url,_inPlace,isMainFrame)=>{
    if(isMainFrame){videoHost?.hide();overlay?.close();if(playbackSession)void services.stopPlayback({session:playbackSession});}
  });
  window.webContents.session?.webRequest?.onHeadersReceived?.({urls:['https://vantara-sync.ngm-309.workers.dev/*']},(details,callback)=>{
    const headers=Object.fromEntries(Object.entries(details.responseHeaders??{}).filter(([key])=>key.toLowerCase()!=='access-control-allow-origin'));
    callback({responseHeaders:{...headers,'Access-Control-Allow-Origin':['vantara://app']}});
  });
  const smokeDiagnostics = { consoleErrors: [], failedLoads: [], assetFailures: [], rendererExits: [] };
  if (reportOption) {
    const safeText = value => String(value ?? '').replace(/(?:(?:https?|wss?):\/\/|stremio:\/\/)[^\s]+/gi, '[رابط خارجي]').slice(0, 2000);
    const safeURL = value => { try { const u = new URL(value); if (!isAppFrame(u.href)) return '[أصل خارجي]'; u.search = ''; u.hash = ''; return u.href; } catch { return '[رابط غير صالح]'; } };
    const append = (list, row) => { if (list.length < 200) list.push(row); };
    window.webContents.on('console-message', event => {
      const details = event.details ?? event;
      if (details.level >= 2) append(smokeDiagnostics.consoleErrors, { level: details.level, message: safeText(details.message), line: details.lineNumber, source: safeURL(details.sourceId) });
    });
    window.webContents.on('did-fail-load', (_event, code, message, url, mainFrame) => append(smokeDiagnostics.failedLoads, { code, message: safeText(message), url: safeURL(url), mainFrame }));
    window.webContents.on('render-process-gone', (_event, details) => append(smokeDiagnostics.rendererExits, { reason: details.reason, exitCode: details.exitCode }));
    window.webContents.session?.webRequest?.onErrorOccurred(details => {
      if (isAppFrame(details.url)) append(smokeDiagnostics.assetFailures, { url: safeURL(details.url), error: safeText(details.error), resourceType: details.resourceType });
    });
    window.webContents.session?.webRequest?.onCompleted(details => {
      if (isAppFrame(details.url) && details.statusCode >= 400) append(smokeDiagnostics.assetFailures, { url: safeURL(details.url), status: details.statusCode, resourceType: details.resourceType });
    });
  }
  let rendererCrashTimes = [];
  window.webContents.on('render-process-gone', (_event, details) => {
    if (reportOption) return;
    if (details?.reason === 'clean-exit') return;
    const now = Date.now();
    rendererCrashTimes = rendererCrashTimes.filter((t) => now - t < 60_000);
    if (rendererCrashTimes.length >= 2) return;
    rendererCrashTimes.push(now);
    if (!window.isDestroyed()) void window.loadURL('vantara://app/index.html').catch(() => {});
  });
  window.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/i.test(url)) void openSettings(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => { if (!isAppFrame(url)) { event.preventDefault(); if (/^https:/i.test(url)) void openSettings(url); } });
  window.once('ready-to-show', () => window.show());
  windowZoom = require('./window-zoom.cjs').attachWindowZoom(window, { also: () => [overlayWindow] });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'VANTARA', submenu: [
      { label: 'الواجهة الرئيسية', click: () => void window.loadURL('vantara://app/index.html') },
      { type: 'separator' }, { label: 'خروج', role: 'quit' },
    ] },
    { label: 'عرض', submenu: [{ label: 'إعادة تحميل', role: 'reload' }, { label: 'ملء الشاشة', accelerator: 'F11', click: ()=>fullscreenController.toggle() }, { label: 'تكبير', accelerator: 'CmdOrCtrl+=', click: () => windowZoom?.zoomIn() }, { label: 'تصغير', accelerator: 'CmdOrCtrl+-', click: () => windowZoom?.zoomOut() }, { label: 'الحجم المناسب للشاشة', accelerator: 'CmdOrCtrl+0', click: () => windowZoom?.reset() }] },
  ]));
  if(videoReportOption){
    if(!videoHost)throw new Error('إثبات HWND المدمج يحتاج Windows');
    const fixtureOption=process.argv.find(x=>x.startsWith('--native-video-smoke-fixture='));
    if(!fixtureOption)throw new Error('إثبات الفيديو يحتاج fixture مؤلفًا');
    await require('./video-smoke.cjs').runEmbeddedVideoSmoke({window,videoHost,playerOverlay:overlay,native,fixture:fixtureOption.slice('--native-video-smoke-fixture='.length),reportPath:videoReportOption.slice('--native-video-smoke-report='.length),publish,setServices:async replacement=>{await services.close();services=replacement;}});
    app.quit();return;
  }
  if(torrentReportOption){
    if(!videoHost)throw new Error('إثبات التورنت المدمج يحتاج Windows');
    const fixtureOption=process.argv.find(x=>x.startsWith('--native-torrent-smoke-fixture='));
    if(!fixtureOption)throw new Error('إثبات التورنت يحتاج fixture مؤلفًا');
    await require('./torrent-smoke.cjs').runEmbeddedTorrentSmoke({window,videoHost,native,fixture:fixtureOption.slice('--native-torrent-smoke-fixture='.length),reportPath:torrentReportOption.slice('--native-torrent-smoke-report='.length),publish,setServices:async replacement=>{await services.close();services=replacement;}});
    app.quit();return;
  }
  if (mangaEngineReportOption) {
    // إثبات إضافات Mihon في ويندوز الحقيقي: تنزيل المحرك الموثّق، تشغيله، مستودع حقيقي، تثبيت، تصفح، فصول، صورة صفحة
    await require('./suwayomi-smoke.cjs').runMangaEngineSmoke({ engine: mangaEngine, runtime: mangaRuntime, reportPath: mangaEngineReportOption.slice('--manga-engine-smoke-report='.length) }).catch(() => {});
    await mangaRuntime.close().catch(() => {});
    app.quit();return;
  }
  if (sourceReportOption) {
    // إثبات مصادر المانجا في ويندوز الحقيقي: Node ثم المتصفح المخفي عند صفحة تحقق (source-smoke.cjs)
    await require('./source-smoke.cjs').runSourceSmoke({ services, reportPath: sourceReportOption.slice('--source-smoke-report='.length) }).catch(() => {});
    app.quit();return;
  }
  await window.loadURL('vantara://app/index.html');
  if (updateReportOption) {
    // إثبات التحديث الداخلي: «البحث عن تحديثات» ← «تنزيل وتثبيت» ← «أعد التشغيل وحدّث» في الواجهة نفسها
    const result = await require('./update-smoke.cjs').runUpdateSmoke({ window, reportPath: updateReportOption.slice('--update-smoke-report='.length), channelInfo, appVersion, updater, userData: app.getPath('userData') });
    if (result.error) app.quit();
    else setTimeout(() => app.quit(), 15000); // الزر يطلب الإغلاق نفسه؛ هذا احتياط فقط
    return;
  }
  if (reportOption) {
    setTimeout(async () => {
      try {
        const report = await window.webContents.executeJavaScript('(async()=>{const r=window.VantaraDesktopBridges?.SourceRuntime?.getRuntime();await r?.ready;return {title:document.title,url:location.href,text:document.body.innerText.slice(0,8000),desktop:window.VantaraDesktop?.platform,desktopVersion:window.VantaraDesktop?.version,desktopChannel:window.VantaraDesktop?.channel,desktopBuild:window.VantaraDesktop?.build??null,updateSmokeMarker:localStorage.getItem("vantara.updateSmoke.marker"),hasBridge:!!window.VantaraDesktopBridges,canonical:!!document.querySelector("#root .v35"),gate:!!document.querySelector("#root .gate"),welcome:[...document.querySelectorAll(".vwel .vwel__card")].filter((b)=>b.getBoundingClientRect().height>0&&!b.disabled).length>=2,section:document.querySelector("#root .v35")?.dataset.section??null,sourceCount:r?.registry.list().length??0,defaultAddons:window.VantaraDesktopDefaults?.statuses().map(({name,state,httpStatus})=>({name,state,httpStatus}))??[]}})()');
        await fs.writeFile(reportOption.slice('--smoke-report='.length), JSON.stringify({ ...report, ...smokeDiagnostics }, null, 2));
        const image = await window.webContents.capturePage();
        await fs.writeFile(reportOption.slice('--smoke-report='.length) + '.png', image.toPNG());
        app.quit();
      } catch (error) { await fs.writeFile(reportOption.slice('--smoke-report='.length), JSON.stringify({ error: error.message })); app.quit(); }
    }, 12000);
  }
}).catch(error => { console.error('تعذر إقلاع VANTARA:', error.message); app.exit(1); });

app.on('window-all-closed', () => app.quit());
app.on('before-quit', event => {
  scheduleUpdateInstall(false);
  discord?.close(); // إغلاق القناة يمسح النشاط من Discord
  if (quitting || !services) return;
  event.preventDefault(); quitting = true;
  for (const popup of settingsWindows) popup.destroy();
  overlay?.destroy();
  // محرك لا يستجيب لا يحبس الإغلاق: عملية بلا نافذة كانت تبقى تمنع فتح التطبيق من جديد (قفل النسخة الواحدة) وتثبيت التحديث
  const forced = setTimeout(() => app.exit(0), QUIT_DEADLINE_MS);
  Promise.allSettled([services.close(), mangaRuntime?.close()]).finally(() => { clearTimeout(forced); app.quit(); });
});
