'use strict';
// محرك إضافات المانجا في ويندوز: Suwayomi-Server (MPL-2.0، https://github.com/Suwayomi/Suwayomi-Server) يُنزَّل
// مرة عند أول حاجة، بإصدار مثبّت وبصمة SHA-256 مثبّتة، ويعمل محليًا فقط:
//  - يستمع على 127.0.0.1 بمنفذ عشوائي، بمصادقة BASIC وسر عشوائي جديد كل تشغيل (لا يعرفه إلا هذا التطبيق).
//  - واجهته الويب وأيقونة الشريط وفتح المتصفح معطلة؛ VANTARA تبقى الواجهة الوحيدة (قرار المالك: «محرك فقط»).
//  - بياناته في userData/suwayomi/data (لا تُمسح مع الكاش)، ويتوقف مع إغلاق التطبيق أو بعد 45 دقيقة بلا استعمال.
// لا شيء من هذا يمر عبر Cloudflare.
const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const childProcess = require('node:child_process');

// الإصدار المستقر v2.4.2366 رفض كل إضافات Keiyoushi الحالية على ويندوز حقيقي (VerifyError: إضافات ProGuard مع طبقة
// توافق أندرويد قديمة). المعاينة v2.4.2490 (7 نوفمبر) من مستودع Suwayomi الرسمي للمعاينات، ببصمة مثبّتة كذلك.
const PINNED = Object.freeze({
  version: 'v2.4.2490',
  url: 'https://github.com/Suwayomi/Suwayomi-Server-preview/releases/download/v2.4.2490/Suwayomi-Server-v2.4.2490-windows-x64.zip',
  sha256: '999de5d1b93168a6b155e3d8fdee938330bcd9128ee8fc4fccd456aa1d0666c5',
  folder: 'Suwayomi-Server-v2.4.2490-windows-x64',
  maxBytes: 420 * 1024 * 1024,
});
const USER = 'vantara';
const START_TIMEOUT_MS = 150_000;
const IDLE_STOP_MS = 45 * 60_000;
const LOG_LIMIT = 2 * 1024 * 1024;
const CONVERT_TIMEOUT_MS = 180_000;
const CONVERT_OUTPUT_LIMIT = 64 * 1024 * 1024;
/** طبقة ويندوز فوق Suwayomi (engine-tools/VantaraExtensionJar.java، مبنية بـtools/build-engine-tool.mjs). */
const TOOL_JAR = path.join(__dirname, 'engine-tools', 'vantara-extension-jar.jar');

const arabic = (message, code) => Object.assign(new Error(message), { code });

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}

/** معاملات JVM: إعدادات Suwayomi تُمرَّر كخصائص نظام (SystemPropertyOverridableConfigModule) فتعلو ملف الإعداد. */
function launchArgs({ dataDir, port, password, cloudflareUrl = null }) {
  // القيمة تُقرأ HOCON (`internal=<قيمة>`): النصوص بين علامتي تنصيص فلا تُفسَّر رقمًا أو تركيبًا
  const p = (key, value) => `-Dsuwayomi.tachidesk.config.server.${key}=${value}`;
  const q = (value) => JSON.stringify(String(value));
  return [
    // المترجم الأول وحده: المحرك ينتظر المواقع لا المعالج، وإقلاعه أسرع بالربع وذاكرته أقل (2.65 ث بدل 3.5، و476 بدل 536 ميجا)
    '-XX:TieredStopAtLevel=1', '-Xmx768m', '-Dfile.encoding=UTF-8', '-Djava.awt.headless=true',
    // مدقق بايت كود الـJVM شغال دائمًا ولا يُعطَّل. جُرّب توسيعه على ويندوز حقيقي (20 نوفمبر): MangaDex 1.6.4 الذي
    // رفضه المدقق بـVerifyError أسقط الـJVM كلها (EXCEPTION_ACCESS_VIOLATION) حين شُغّل بلا تدقيق. المدقق يمنع انهيار
    // المحرك بكود تحويل تالف؛ الإضافة المرفوضة تُقال للمستخدم صراحة ولا تُشغَّل.
    p('rootDir', dataDir), p('ip', q('127.0.0.1')), p('port', port),
    p('authMode', q('BASIC_AUTH')), p('authUsername', q(USER)), p('authPassword', q(password)),
    p('webUIEnabled', 'false'), p('initialOpenInBrowserEnabled', 'false'), p('systemTrayEnabled', 'false'),
    p('debugLogsEnabled', 'false'), p('autoDownloadNewChapters', 'false'), p('globalUpdateInterval', '0'),
    // KCEF (متصفح Chromium داخل المحرك) يُنزّل ~100MB عند الإقلاع: معطّل؛ صفحات التحقق لها متصفح VANTARA المخفي
    p('kcefEnabled', 'false'),
    // صفحات Cloudflare: جسر VANTARA المحلي بواجهة FlareSolverr (cf-bridge.cjs) يحلها بمتصفحها المخفي
    ...(cloudflareUrl ? [p('flareSolverrEnabled', 'true'), p('flareSolverrUrl', q(cloudflareUrl)), p('flareSolverrTimeout', '60'), p('flareSolverrAsResponseFallback', 'true')] : []),
    '-jar', path.join('bin', 'Suwayomi-Server.jar'),
  ];
}

function createSuwayomiRuntime({
  root, platform = process.platform, fetch = globalThis.fetch, spawn = childProcess.spawn,
  tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), onProgress = () => {}, now = Date.now,
  pinned = PINNED, healthIntervalMs = 500, startTimeoutMs = START_TIMEOUT_MS, idleStopMs = IDLE_STOP_MS,
  toolJar = TOOL_JAR, convertTimeoutMs = CONVERT_TIMEOUT_MS, cloudflare = null,
} = {}) {
  const engineDir = path.join(root, 'engine', pinned.version);
  const dataDir = path.join(root, 'data');
  const marker = path.join(engineDir, 'vantara-installed.json');
  let installing = null, starting = null, live = null, lastUse = 0, idleTimer = null, downloading = null, output = '', closed = false;
  // الإغلاق لا ينتظر تنزيل مئات الميغابايت ولا فكها: يُلغيهما
  const closing = new AbortController();

  const supported = () => platform === 'win32';
  const installed = () => fs.existsSync(marker) && fs.existsSync(path.join(engineDir, 'jre', 'bin', 'java.exe')) && fs.existsSync(path.join(engineDir, 'bin', 'Suwayomi-Server.jar'));

  async function download(file) {
    const response = await fetch(pinned.url, { redirect: 'follow', signal: closing.signal });
    if (!response.ok || !response.body) throw arabic(`تعذّر تنزيل محرك الإضافات (HTTP ${response.status})`, 'ENGINE_DOWNLOAD');
    const total = Number(response.headers.get('content-length')) || null;
    if (total && total > pinned.maxBytes) throw arabic('حجم محرك الإضافات أكبر من المتوقع؛ أُلغي التنزيل', 'ENGINE_SIZE');
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(file);
    let streamError = null;
    out.on('error', (err) => { streamError = err; });
    const waitDrain = () => new Promise((resolve, reject) => {
      if (streamError) return reject(streamError);
      const cleanup = () => {
        out.off('drain', onDrain);
        out.off('error', onErr);
        out.off('close', onClose);
      };
      const onDrain = () => { cleanup(); resolve(); };
      const onErr = (err) => { cleanup(); reject(err); };
      const onClose = () => { cleanup(); reject(streamError || arabic('انقطع حفظ ملف المحرك قبل اكتماله', 'ENGINE_DOWNLOAD')); };
      out.once('drain', onDrain);
      out.once('error', onErr);
      out.once('close', onClose);
    });
    let received = 0, said = 0;
    try {
      for await (const chunk of response.body) {
        if (closed) throw arabic('أُغلق محرك الإضافات', 'ENGINE_CLOSED');
        if (streamError) throw streamError;
        received += chunk.length;
        if (received > pinned.maxBytes) throw arabic('حجم محرك الإضافات أكبر من المتوقع؛ أُلغي التنزيل', 'ENGINE_SIZE');
        hash.update(chunk);
        if (!out.write(chunk)) await waitDrain();
        if (streamError) throw streamError;
        downloading = { received, total };
        if (received - said > 2 * 1024 * 1024 || received === total) { said = received; onProgress({ stage: 'download', received, total }); }
      }
      if (streamError) throw streamError;
      await new Promise((resolve, reject) => {
        const onErr = (err) => reject(err);
        out.once('error', onErr);
        out.end((error) => {
          out.off('error', onErr);
          if (error || streamError) reject(error || streamError);
          else resolve();
        });
      });
    } catch (error) {
      out.destroy();
      if (error?.code === 'ENOSPC') throw arabic('لا مساحة كافية على القرص لمحرك الإضافات (يحتاج قرابة 700MB)', 'ENOSPC');
      throw error;
    }
    if (hash.digest('hex') !== pinned.sha256) throw arabic('بصمة محرك الإضافات لا تطابق الإصدار الموثّق؛ لم يُثبَّت', 'ENGINE_DIGEST');
  }

  function extract(zip, into) {
    return new Promise((resolve, reject) => {
      // tar.exe (bsdtar) مدمج في ويندوز 10+ ويفك ZIP. نأخذ jre وbin فقط (النسخة تحمل Electron لا نحتاجه).
      const child = spawn(tar, ['-xf', zip, '-C', into, `${pinned.folder}/jre`, `${pinned.folder}/bin`], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      child.stderr?.on('data', (d) => { err = (err + d).slice(-2000); });
      const stopped = () => { try { child.kill(); } catch { /* */ } reject(arabic('أُغلق محرك الإضافات', 'ENGINE_CLOSED')); };
      if (closing.signal.aborted) return stopped();
      closing.signal.addEventListener('abort', stopped, { once: true });
      child.once('exit', () => closing.signal.removeEventListener('abort', stopped));
      child.on('error', reject);
      child.on('exit', (code) => (code === 0 ? resolve() : reject(arabic(`تعذّر فك محرك الإضافات (${code}) ${err.trim().slice(0, 200)}`, 'ENGINE_EXTRACT'))));
    });
  }

  /** تنزيل ⇒ تحقق البصمة ⇒ فك ⇒ نقل ذري. نداء واحد في كل مرة؛ والمحاولة الفاشلة لا تترك نصف محرك. */
  function install() {
    if (!supported()) return Promise.reject(arabic('محرك إضافات المانجا متاح في ويندوز', 'ENGINE_PLATFORM'));
    if (installed()) return Promise.resolve({ installed: true, version: pinned.version });
    installing ??= (async () => {
      const work = path.join(root, 'downloads');
      const zip = path.join(work, `${pinned.folder}.zip.part`);
      const staging = path.join(work, 'staging');
      await fsp.rm(work, { recursive: true, force: true });
      await fsp.mkdir(staging, { recursive: true });
      try {
        onProgress({ stage: 'download', received: 0, total: null });
        await download(zip);
        onProgress({ stage: 'extract' });
        await extract(zip, staging);
        const unpacked = path.join(staging, pinned.folder);
        if (!fs.existsSync(path.join(unpacked, 'jre', 'bin', 'java.exe')) || !fs.existsSync(path.join(unpacked, 'bin', 'Suwayomi-Server.jar'))) throw arabic('محرك الإضافات ناقص بعد الفك', 'ENGINE_EXTRACT');
        await fsp.rm(engineDir, { recursive: true, force: true });
        await fsp.mkdir(path.dirname(engineDir), { recursive: true });
        await fsp.rename(unpacked, engineDir);
        await fsp.writeFile(marker, JSON.stringify({ version: pinned.version, sha256: pinned.sha256, at: now() }));
        // إصدارات أقدم من المحرك لا تبقى (البيانات في data/ لا تُمس)
        for (const name of await fsp.readdir(path.dirname(engineDir)).catch(() => [])) if (name !== pinned.version) await fsp.rm(path.join(path.dirname(engineDir), name), { recursive: true, force: true }).catch(() => {});
        onProgress({ stage: 'installed' });
        return { installed: true, version: pinned.version };
      } finally {
        downloading = null;
        await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
      }
    })().finally(() => { installing = null; });
    return installing;
  }

  const authHeader = (password) => `Basic ${Buffer.from(`${USER}:${password}`).toString('base64')}`;

  async function healthy(endpoint) {
    try {
      const r = await fetch(`${endpoint.base}/api/v1/settings/about`, { headers: { authorization: endpoint.auth }, signal: AbortSignal.timeout(4000) });
      return r.ok;
    } catch { return false; }
  }

  function scheduleIdle() {
    if (idleTimer || !idleStopMs) return;
    idleTimer = setInterval(() => {
      if (live && !starting && now() - lastUse > idleStopMs) void stop();
    }, Math.min(idleStopMs, 60_000));
    idleTimer.unref?.();
  }

  /** يشغّل المحرك (ويثبّته أولًا إن لزم) ويعيد `{ base, auth }`. نداء واحد في كل مرة. */
  function start({ quiet = false } = {}) {
    if (closed) return Promise.reject(arabic('أُغلق محرك الإضافات', 'ENGINE_CLOSED'));
    lastUse = now();
    if (live && live.child.exitCode == null && !live.child.killed) return Promise.resolve(live.endpoint);
    starting ??= (async () => {
      await install();
      if (closed) throw arabic('أُغلق محرك الإضافات', 'ENGINE_CLOSED');
      // تسخين الخلفية لا يُظهر شيئًا؛ طلب ينتظره المستخدم يقول ما يحدث بدل انتظار صامت
      if (!quiet) onProgress({ stage: 'starting' });
      await fsp.mkdir(dataDir, { recursive: true });
      const port = await freePort();
      if (closed) throw arabic('أُغلق محرك الإضافات', 'ENGINE_CLOSED');
      const password = `v${crypto.randomBytes(24).toString('hex')}`;
      // الجسر اختياري: فشله لا يمنع المحرك (المصادر بلا Cloudflare تعمل كما هي)
      const cloudflareUrl = cloudflare ? await Promise.resolve(cloudflare()).catch(() => null) : null;
      if (closed) throw arabic('أُغلق محرك الإضافات', 'ENGINE_CLOSED');
      const logFile = path.join(root, 'engine.log');
      const prior = await fsp.stat(logFile).catch(() => null);
      if (prior && prior.size > LOG_LIMIT) await fsp.rm(logFile, { force: true }).catch(() => {});
      const log = fs.createWriteStream(logFile, { flags: 'a' });
      let logClosed = false;
      const closeLog = () => { if (!logClosed) { logClosed = true; log.end(); } };
      const child = spawn(path.join(engineDir, 'jre', 'bin', 'java.exe'), launchArgs({ dataDir, port, password, cloudflareUrl }), { cwd: engineDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let tail = '';
      const keep = (d) => { tail = (tail + d).slice(-4000); output = (output + String(d).replaceAll(password, '***')).slice(-16000); if (!logClosed) log.write(String(d).replaceAll(password, '***')); };
      child.stdout?.on('data', keep); child.stderr?.on('data', keep);
      let exited = null;
      const exit = new Promise((resolve) => {
        child.once('exit', (code) => { exited = code ?? -1; closeLog(); resolve(); });
        child.once('error', (error) => { exited = -1; tail += String(error?.message ?? error); closeLog(); resolve(); });
      });
      const endpoint = { base: `http://127.0.0.1:${port}`, auth: authHeader(password) };
      const deadline = now() + startTimeoutMs;
      while (!closed && exited == null && now() < deadline) {
        if (await healthy(endpoint)) {
          if (closed) break;
          live = { child, endpoint, exit };
          exit.then(() => { if (live?.child === child) live = null; });
          scheduleIdle();
          onProgress({ stage: 'running' });
          return endpoint;
        }
        if (closed) break;
        await new Promise((r) => setTimeout(r, healthIntervalMs));
      }
      try { child.kill(); } catch { /* */ }
      closeLog();
      if (closed) throw arabic('أُغلق محرك الإضافات', 'ENGINE_CLOSED');
      const why = exited != null ? `توقف المحرك عند الإقلاع (${exited})` : 'المحرك لم يجهز في الوقت';
      throw arabic(`${why}. ${tail.replaceAll(password, '***').split('\n').filter(Boolean).slice(-3).join(' ').slice(0, 300)}`.trim(), 'ENGINE_START');
    })().finally(() => { starting = null; });
    return starting;
  }

  async function stop() {
    const current = live;
    live = null;
    if (!current) return;
    try { current.child.kill(); } catch { /* */ }
    const timeout = new Promise((r) => { const t = setTimeout(r, 5000); t.unref?.(); });
    await Promise.race([current.exit, timeout]);
    if (current.child.exitCode == null && platform === 'win32' && current.child.pid) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; clearTimeout(tkTimer); resolve(); } };
        const tkTimer = setTimeout(finish, 4000);
        tkTimer.unref?.();
        try {
          const tk = spawn('taskkill', ['/pid', String(current.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          tk.once?.('close', finish);
          tk.once?.('error', finish);
        } catch { finish(); }
      });
    }
  }

  /**
   * كوكيز جلسة المحرك (لكل تشغيل): Suwayomi الجديد يطلب مع رفع الملفات (multipart) رمز CSRF من جلسته
   * (`suwayomi-basic-csrf` مع JSESSIONID) وإلا يرد 401 «CSRF mismatch» (ويندوز حقيقي، التشغيل 64). تبقى بين التطبيق
   * والمحرك على 127.0.0.1 ولا تُحفظ على القرص.
   */
  const jar = new Map();
  let jarFor = null;
  const remember = (response, base) => {
    if (jarFor !== base) { jar.clear(); jarFor = base; }
    const lines = typeof response?.headers?.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const line of lines) {
      const m = /^\s*([^=;\s]+)=([^;]*)/.exec(line);
      if (m && /^(JSESSIONID|suwayomi-basic-csrf)$/i.test(m[1])) jar.set(m[1], m[2]);
    }
  };
  const cookieHeader = (base) => (jarFor === base && jar.size ? [...jar].map(([k, v]) => `${k}=${v}`).join('; ') : null);

  /** طلب للمحرك بمصادقته. `path` يبدأ بـ/ ولا يغادر 127.0.0.1. */
  async function request(pathname, { method = 'GET', headers = {}, body = undefined, timeout = 90_000 } = {}) {
    if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.startsWith('//')) throw arabic('مسار غير صالح', 'ENGINE_PATH');
    const endpoint = await start();
    lastUse = now();
    const send = async (target, init) => {
      const cookie = cookieHeader(endpoint.base);
      const response = await fetch(`${endpoint.base}${target}`, { ...init, headers: { ...init.headers, authorization: endpoint.auth, ...(cookie ? { cookie } : {}) }, signal: AbortSignal.timeout(timeout) });
      remember(response, endpoint.base);
      return response;
    };
    // رفع ملف بلا جلسة بعد: طلب خفيف أولًا يمنح المحرك فرصة إصدار رمز الجلسة
    if (typeof body?.append === 'function' && !cookieHeader(endpoint.base)?.includes('suwayomi-basic-csrf')) {
      const probe = await send('/api/v1/settings/about', { method: 'GET', headers: {} });
      await probe.arrayBuffer().catch(() => {});
    }
    return send(pathname, { method, headers, body });
  }

  /**
   * APK موقّع ⇒ jar يعمل في JVM: أداة VANTARA الصغيرة تُشغَّل بـJRE المحرك نفسه ومكتباته (dex2jar وASM من
   * Suwayomi-Server.jar)، في عملية منفصلة قصيرة بلا شبكة، داخل مجلد عمل مؤقت يُحذف بعدها. التوقيع يُتحقق منه قبلها
   * (suwayomi-engine)، والأداة لا تغيّر إلا كود التحويل (انظر رأس ملفها).
   */
  async function convert(apkBytes) {
    if (!supported()) throw arabic('محرك الإضافات متاح في ويندوز فقط', 'ENGINE_UNSUPPORTED');
    if (!toolJar || !fs.existsSync(toolJar)) throw arabic('أداة تحويل الإضافات غير موجودة في التطبيق', 'ENGINE_CONVERT');
    // الأداة كما بُنيت ووُثّقت (بيانها بجوارها): ملف ناقص أو معدّل لا يُشغَّل
    const declared = JSON.parse(await fsp.readFile(toolJar.replace(/\.jar$/, '.json'), 'utf8').catch(() => 'null'));
    const actual = crypto.createHash('sha256').update(await fsp.readFile(toolJar)).digest('hex');
    if (!declared || declared.jarSha256 !== actual || declared.suwayomi?.version !== pinned.version) throw arabic('أداة تحويل الإضافات لا تطابق بيانها', 'ENGINE_CONVERT');
    await install();
    await fsp.mkdir(root, { recursive: true });
    const work = await fsp.mkdtemp(path.join(root, 'convert-'));
    try {
      const input = path.join(work, 'in.apk'), output = path.join(work, 'out.jar');
      await fsp.writeFile(input, apkBytes);
      const classpath = [path.join(engineDir, 'bin', 'Suwayomi-Server.jar'), toolJar].join(path.delimiter);
      const args = ['-Xmx512m', '-Djava.awt.headless=true', '-Dfile.encoding=UTF-8', `-Djava.io.tmpdir=${work}`, '-cp', classpath, 'VantaraExtensionJar', input, output];
      const { said, failure } = await new Promise((resolve, reject) => {
        const child = spawn(path.join(engineDir, 'jre', 'bin', 'java.exe'), args, { cwd: work, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        const keep = (d) => { out = (out + d).slice(-16000); };
        child.stdout?.on('data', keep); child.stderr?.on('data', keep);
        const timer = setTimeout(() => { try { child.kill(); } catch { /* */ } reject(arabic('تحويل الإضافة تجاوز الوقت', 'ENGINE_CONVERT')); }, convertTimeoutMs);
        timer.unref?.();
        child.once('error', (error) => { clearTimeout(timer); reject(arabic(`تعذّر تشغيل أداة التحويل: ${error?.message ?? error}`, 'ENGINE_CONVERT')); });
        child.once('exit', (code, signal) => {
          clearTimeout(timer);
          // الأداة تكتب سبب الفشل في تقريرها ثم تخرج برمز 2: السبب يُقرأ أولًا، والرمز يرفض تقريرًا قال «نجح»
          resolve({ said: out, failure: code !== 0 || signal ? `رمز الخروج ${code ?? signal}` : null });
        });
      });
      const line = String(said).split(/\r?\n/).filter((l) => l.startsWith('{')).pop();
      let report = null;
      try { report = JSON.parse(line); } catch { /* */ }
      if (!report?.ok) throw arabic(`تعذّر تحويل الإضافة: ${String(report?.error ?? said.split(/\r?\n/).filter(Boolean).pop() ?? 'بلا رد').slice(0, 300)}`, 'ENGINE_CONVERT');
      if (failure) throw arabic(`تعذّر تحويل الإضافة (${failure})`, 'ENGINE_CONVERT');
      const stat = await fsp.stat(output);
      if (stat.size > CONVERT_OUTPUT_LIMIT) throw arabic('ناتج التحويل أكبر من المعقول', 'ENGINE_CONVERT');
      return { jar: await fsp.readFile(output), report };
    } finally {
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  }

  return {
    pinned, supported, installed, install, start, stop, request, convert, logFile: path.join(root, 'engine.log'),
    /** آخر ما كتبه المحرك (لتشخيص رفض إضافة؛ السر محجوب فيه). */
    recentOutput: () => output,
    state: () => ({ supported: supported(), installed: installed(), running: Boolean(live), starting: Boolean(starting), downloading, version: pinned.version }),
    close: async () => {
      closed = true;
      closing.abort();
      if (idleTimer) clearInterval(idleTimer);
      idleTimer = null;
      if (starting) await starting.catch(() => {});
      if (installing) await installing.catch(() => {});
      await stop();
    },
  };
}

module.exports = { createSuwayomiRuntime, launchArgs, PINNED, TOOL_JAR };
