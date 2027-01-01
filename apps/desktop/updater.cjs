'use strict';
/**
 * تحديث ويندوز كما في الـAPK: ينزّل المثبّت الرسمي في الخلفية ويتحقق من بايتاته، ثم
 * يثبّته بصمت (/S) — المثبّت ينتظر خروج كل عمليات VANTARA — ويعيد تشغيله.
 *
 * لا يُنزَّل إلا مثبّت VANTARA المنشور على GitHub (نفس قاعدة open-update-page)، ولا
 * يُشغَّل ملف لم تطابق بصمته SHA-256 وحجمه ما في بيان القناة.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// كل قناة تقبل مثبّتها فقط: Debug لا يثبّت Stable فوقه ولا العكس (مجلد وهوية مختلفان).
const OFFICIAL_PATHS = {
  stable: /^\/(?:vu1a|Meshal515)\/VANTARA\/releases\/download\/(?:stable-\d+|windows-v\d+\.\d+\.\d+)\/VANTARA-\d[^/]*-Windows-x64-Setup\.exe$/,
  debug: /^\/(?:vu1a|Meshal515)\/VANTARA\/releases\/download\/windows-debug-(\d+)\/VANTARA-Debug-\d+\.\d+\.(\d+)-Windows-x64-Setup\.exe$/,
};
const MAX_SIZE = 1024 * 1024 * 1024;
/** اتصال بلا أي بايت هذه المدة = انقطع. بلا حد كان زر التحديث يبقى «قيد التنزيل» ويرفض أي محاولة حتى إعادة التشغيل. */
const IDLE_MS = 60_000;
function withinIdle(promise, ms) {
  let timer;
  const idle = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('انقطع تنزيل التحديث؛ تحقق من الاتصال وحاول مجددًا')), ms); });
  return Promise.race([promise, idle]).finally(() => clearTimeout(timer));
}

function officialInstallerUrl(value, channel = 'stable') {
  let u;
  try { u = new URL(value); } catch { throw new Error('رابط تحديث غير صالح'); }
  const pattern = OFFICIAL_PATHS[channel];
  const match = pattern?.exec(u.pathname);
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port || u.search || u.hash || !match)
    throw new Error('التحديث يجب أن يكون مثبت VANTARA الرسمي المنشور لنفس القناة');
  // وسم Debug ورقم البناء في اسم المثبّت يجب أن يكونا الرقم نفسه
  if (channel === 'debug' && match[1] !== match[2]) throw new Error('رقم بناء التحديث لا يطابق وسمه');
  return u.href;
}

/** يتحقق من عنصر البيان ويعيده بشكل ثابت. */
function validUpdate(update, channel = 'stable') {
  const version = String(update?.version ?? '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(version)) throw new Error('رقم إصدار التحديث غير صالح');
  const sha256 = String(update?.sha256 ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('بصمة التحديث غير صالحة');
  const size = Number(update?.size);
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_SIZE) throw new Error('حجم التحديث غير صالح');
  const build = update?.build == null ? null : Number(update.build);
  if (build != null && (!Number.isSafeInteger(build) || build <= 0)) throw new Error('رقم بناء التحديث غير صالح');
  return { version, sha256, size, build, url: officialInstallerUrl(update?.url, channel) };
}

/**
 * حارس الرجوع في العملية الرئيسية (لا نثق بالواجهة وحدها): التحديث يجب أن يكون أحدث في رقم
 * الإصدار، وفي رقم البناء حين تعرفه القناة. مساوٍ أو أقدم = رفض، فلا يُثبَّت إصدار قديم أبدًا.
 */
function acceptableUpdate(update, installed) {
  const u = validUpdate(update, installed.channel);
  if (!newer(u.version, installed.version)) throw new Error('التحديث ليس أحدث من النسخة المثبتة');
  if (installed.channel === 'debug') {
    if (u.build == null) throw new Error('تحديث Debug بلا رقم بناء');
    if (installed.build != null && u.build <= installed.build) throw new Error('رقم بناء التحديث ليس أحدث من المثبت');
    if (!u.url.includes(`/windows-debug-${u.build}/`)) throw new Error('رقم بناء التحديث لا يطابق رابطه');
  } else if (installed.build != null && u.build != null && u.build <= installed.build) {
    throw new Error('رقم بناء التحديث ليس أحدث من المثبت');
  }
  return u;
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * ينزّل المثبّت إلى `dir` ويعيد مساره بعد التحقق. ملف سابق مطابق يُعاد بلا تنزيل.
 * `fetch` هو net.fetch في Electron (يتبع تحويل GitHub إلى خادم الملفات).
 */
async function downloadUpdate({ update, dir, fetch, onProgress = () => {}, installed = null, idleMs = IDLE_MS }) {
  const u = installed ? acceptableUpdate(update, installed) : validUpdate(update);
  await fs.promises.mkdir(dir, { recursive: true });
  const target = path.join(dir, `VANTARA-${u.version}-Setup.exe`);
  const stat = await fs.promises.stat(target).catch(() => null);
  if (stat?.size === u.size && (await hashFile(target)) === u.sha256) return target;
  // ملفات تحديث قديمة أو ناقصة لا تبقى تأكل المساحة
  for (const name of await fs.promises.readdir(dir).catch(() => [])) if (name !== 'attempt.json') await fs.promises.rm(path.join(dir, name), { force: true }).catch(() => {});
  const partial = `${target}.part`;
  const hash = crypto.createHash('sha256');
  let received = 0, lastReport = 0, reader = null, out = null;
  try {
    const res = await withinIdle(fetch(u.url, { redirect: 'follow' }), idleMs);
    if (!res?.ok || !res.body) throw new Error(`تعذر تنزيل التحديث (${res?.status ?? 'لا اتصال'})`);
    reader = res.body.getReader();
    // مقبض ملف لا تيار: فشل الكتابة (قرص ممتلئ) يرجع هنا خطأ. مع createWriteStream كان حدث error بلا مستمع يُسقط
    // العملية الرئيسية كلها، وانتظار drain بعده لا ينتهي.
    out = await fs.promises.open(partial, 'w');
    for (;;) {
      const { done, value } = await withinIdle(reader.read(), idleMs);
      if (done) break;
      received += value.byteLength;
      if (received > u.size) throw new Error('حجم التحديث أكبر من المعلن');
      hash.update(value);
      for (let at = 0; at < value.byteLength;) at += (await out.write(value, at, value.byteLength - at)).bytesWritten;
      if (received - lastReport >= 1024 * 1024 || received === u.size) { lastReport = received; onProgress({ received, total: u.size }); }
    }
    if (received !== u.size) throw new Error('التحديث وصل ناقصًا');
    if (hash.digest('hex') !== u.sha256) throw new Error('بصمة التحديث لا تطابق المنشور');
    await out.sync();
    await out.close();
    out = null;
    await fs.promises.rename(partial, target);
    return target;
  } catch (error) {
    await reader?.cancel().catch(() => {});
    await out?.close().catch(() => {});
    await fs.promises.rm(partial, { force: true }).catch(() => {});
    if (error?.code === 'ENOSPC') throw new Error(`المساحة لا تكفي لتنزيل التحديث (${Math.ceil(u.size / 1048576)} ميغابايت)؛ حرر مساحة ثم حاول مجددًا`);
    throw error;
  }
}

/**
 * أمر التثبيت: المثبّت نفسه، بلا PowerShell. الأمر السابق (powershell مخفي + EncodedCommand +
 * ExecutionPolicy Bypass + SilentlyContinue) هو النمط الذي يحجبه مضاد الفيروسات بصمت من تطبيق غير
 * موقّع، ويبتلع أي فشل: لا يُثبَّت شيء، ويعود التطبيق القديم فيعرض «التحديث جاهز» مرة أخرى للأبد.
 *
 * المثبّت (windows.nsi) يفهم /UPDATE: ينتظر تحرر VANTARA.exe والمحرّكات المرفقة قبل الكتابة، ثم
 * /RELAUNCH يعيد التشغيل. /D= يثبّت فوق المجلد الذي يعمل منه التطبيق فعلًا (آخر معامل، بلا علامات
 * تنصيص كما يشترط NSIS)، فالنسخة التي تُفتح بعد التحديث هي المحدَّثة نفسها.
 * `interactive`: إعادة محاولة بعد تحديث لم يكتمل — المثبّت بواجهته، فيرى المستخدم أي خطأ.
 */
function installCommand({ installer, exe, relaunch, interactive = false }) {
  const folder = path.win32.dirname(exe);
  if (/["\r\n]/.test(folder) || /["\r\n]/.test(installer)) throw new Error('مسار التثبيت غير صالح');
  const flags = [interactive ? null : '/S', '/UPDATE', relaunch ? '/RELAUNCH' : null, `/D=${folder}`].filter(Boolean);
  // سطر أوامر حرفي: Node كان سيضع /D=... بين علامات تنصيص عند وجود مسافة، وNSIS يرفضها
  return { file: installer, args: [flags.join(' ')], options: { detached: true, stdio: 'ignore', windowsVerbatimArguments: true, argv0: `"${installer}"` } };
}

/** هل يحمل الإصدار المثبّت تحديثًا حاول التطبيق تثبيته ولم يكتمل؟ */
function newer(candidate, installed) {
  const parse = (value) => /^(\d+)\.(\d+)\.(\d+)/.exec(String(value ?? ''))?.slice(1).map(Number) ?? null;
  const a = parse(candidate), b = parse(installed);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
function attemptFailed(attempt, installed) {
  return !!attempt && typeof attempt.version === 'string' && newer(attempt.version, installed);
}

module.exports = { officialInstallerUrl, validUpdate, acceptableUpdate, downloadUpdate, installCommand, attemptFailed, newer, hashFile };
