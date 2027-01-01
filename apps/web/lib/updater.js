/** تحديث Android: فحص وتنزيل من الإعدادات، مع التحقق من البصمة والتوافق. */

import { appVersion } from './config.js';

/**
 * اسم حساب المستودع تغيّر في 1 يناير 2027. البيان يُقرأ من الاسم الجديد وحده: القديم قد يأخذه غيرنا. والملف يُقبل بالاسمين لأن
 * بصمته في البيان، والإصدارات تبقى تكتب القديم حتى تحدّث النسخ التي لا تعرف غيره (260 وما قبلها).
 */
const OWNERS = ['vu1a', 'Meshal515'];
export const MANIFEST_URL = 'https://github.com/vu1a/VANTARA/releases/latest/download/vantara-update.json';
export const DEBUG_MANIFEST_URL = 'https://github.com/vu1a/VANTARA/releases/download/debug-channel/vantara-debug-update.json';
export const manifestForChannel = (channel) => channel === 'debug' ? DEBUG_MANIFEST_URL : MANIFEST_URL;
const CHECK_EVERY_MS = 3 * 60 * 60 * 1000;
const LAST_CHECK_KEY = 'vantara.update.checkedAt';
const DISMISS_KEY = 'vantara.update.dismissed';
const DISMISS_FOR_MS = 24 * 60 * 60 * 1000;

const plugin = () => globalThis.Capacitor?.Plugins?.AppUpdate ?? null;

function storage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    // تسريع لا حقيقة: الفحص يتكرر فقط
  }
  return null;
}

/** `0.0.12` > `0.0.9`: رقمًا رقمًا. */
export function isNewer(candidate, current) {
  const a = String(candidate ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const b = String(current ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/**
 * القرار وحده، بلا شبكة.
 * @param {object} manifest
 * @param {{ versionCode:number, native:string, webVersion:string|null, staged?:string|null, bad?:string[], official?:boolean }} device
 * @returns {{ web: null | object, apk: null | object }}
 */
export function decideUpdate(manifest, device) {
  const none = { web: null, apk: null };
  if (!manifest || manifest.format !== 2 || !/^[a-f0-9]{24}$/.test(manifest.native ?? '') ||
      !/^\d+\.\d+\.\d+$/.test(manifest.versionName ?? '') ||
      !Number.isSafeInteger(manifest.versionCode) || manifest.versionCode < 1 ||
      !Number.isSafeInteger(manifest.minimumSupportedVersionCode ?? 0) ||
      (manifest.minimumSupportedVersionCode ?? 0) < 0 ||
      (manifest.minimumSupportedVersionCode ?? 0) > manifest.versionCode) return none;
  const artifact = (entry, filename) => {
    if (!entry || !/^[a-f0-9]{64}$/i.test(entry.sha256 ?? '') || !Number.isSafeInteger(entry.size) || entry.size < 1) return false;
    const releasePath = device?.channel === 'debug'
      ? 'debug-channel/' + (filename === 'VANTARA-stable.apk' ? 'VANTARA-debug.apk' : filename)
      : 'stable-' + manifest.versionCode + '/' + filename;
    return OWNERS.some((owner) => entry.url === `https://github.com/${owner}/VANTARA/releases/download/${releasePath}`);
  };
  // بناء محلي (debug): لا بصمة، ولا مفتاح رسمي يثبت فوقه تحديث
  if (!/^[a-f0-9]{24}$/.test(device?.native ?? '') || !Number.isSafeInteger(device.versionCode) || device.versionCode < 1) return none;
  // A debug build only trusts its own distribution channel, never Stable assets.
  if (device?.channel === 'debug' && manifest.channel !== 'debug') return none;
  if (device?.channel !== 'debug' && manifest.channel === 'debug') return none;
  const version = String(manifest.versionName ?? '');
  const changelog = Array.isArray(manifest.changelog) ? manifest.changelog.map(String).slice(0, 6) : [];
  const required = Number(device.versionCode) < Number(manifest.minimumSupportedVersionCode ?? 0);
  const sameNative = manifest.native === device.native;

  let apk = null;
  const apkNewer = Number(manifest.versionCode) > Number(device.versionCode) && device.official !== false && artifact(manifest.apk, 'VANTARA-stable.apk');
  if (apkNewer && (device?.channel === 'debug' || !sameNative || required)) {
    apk = { version, versionCode: Number(manifest.versionCode), changelog, required, ...manifest.apk };
  }

  let web = null;
  if (
    sameNative &&
    artifact(manifest.web, 'VANTARA-web.zip') &&
    isNewer(version, device.webVersion) &&
    !(device.bad ?? []).includes(version) &&
    device.staged !== version
  ) {
    web = { version, ...manifest.web };
  }
  return { web, apk };
}

/** هل رفض المستخدم هذا الإصدار في آخر يوم؟ الإجباري لا يُؤجَّل. */
export function dismissedRecently(update, now = Date.now()) {
  if (!update || update.required) return false;
  try {
    const d = JSON.parse(storage(DISMISS_KEY) ?? 'null');
    return d?.version === update.version && now - Number(d.at) < DISMISS_FOR_MS;
  } catch {
    return false;
  }
}
export const dismiss = (update) => storage(DISMISS_KEY, JSON.stringify({ version: update.version, at: Date.now() }));

export async function deviceInfo() {
  const native = plugin();
  if (!native) return null;
  try {
    return { ...(await native.info()), webVersion: appVersion() };
  } catch {
    return null;
  }
}

/**
 * يسأل البيان (مرة كل ثلاث ساعات إلا بـ`force`). null في المتصفح أو حين لا جديد. الفحص الذي طلبه المستخدم (`force`) يرمي إن
 * لم يصل البيان: كان الفشل null كذلك، فيُقال لمن بلا اتصال «عندك آخر نسخة».
 */
export async function findUpdate({ force = false } = {}) {
  const native = plugin();
  if (!native) return null;
  if (!force && Date.now() - Number(storage(LAST_CHECK_KEY) ?? '0') < CHECK_EVERY_MS) return null;
  try {
    const device = await deviceInfo();
    if (!device) return null;
    const raw = await native.manifest({ url: manifestForChannel(device.channel) });
    storage(LAST_CHECK_KEY, String(Date.now()));
    return { ...decideUpdate(JSON.parse(raw.json), device), device };
  } catch (error) {
    if (force) throw error;
    return null;
  }
}

/** الواجهة: تنزل وتُتحقق وتُجهَّز للإقلاع التالي. لا تغيّر ما على الشاشة. */
export async function stageWeb(web) {
  const native = plugin();
  if (!native || !web) return false;
  try {
    await native.downloadWeb({ url: web.url, sha256: web.sha256, version: web.version, size: web.size, userInitiated: true });
    return true;
  } catch {
    return false;
  }
}

/** الواجهة المجهّزة تُعرض الآن (يعيد تحميل الصفحة). false إن لا شيء جاهز. */
export async function activateStaged() {
  try {
    return Boolean((await plugin()?.activate())?.activated);
  } catch {
    return false;
  }
}

/**
 * الواجهة المعروضة تعمل: تُعتمد نسخةً سليمة، وإلا رجع التطبيق عنها وحده.
 * @returns {Promise<{ confirmed?: boolean, rolledBack?: string }>}
 */
export async function reportHealthy() {
  try {
    return (await plugin()?.healthy({ version: appVersion() ?? '' })) ?? {};
  } catch {
    return {};
  }
}

export async function resetWeb() {
  await plugin()?.reset();
}

/** أسباب رفض الـAPK من الكود الأصلي (`ApkCheck.Verdict`) بكلام مفهوم. */
export const APK_ERRORS = {
  INSTALLED_DIFFERENT_KEY: 'نسختك تجريبية بمفتاح مختلف. احذفها مرة واحدة وثبّت VANTARA الرسمي',
  NOT_OFFICIAL: 'الملف ليس إصدار VANTARA الرسمي، فلم نثبّته',
  WRONG_PACKAGE: 'الملف ليس VANTARA، فلم نثبّته',
  NOT_NEWER: 'عندك نفس الإصدار أو أحدث',
  UNREADABLE: 'وصل الملف تالفًا. جرّب من جديد',
};

/**
 * الـAPK: ينزل ويُتحقق ثم يفتح شاشة تثبيت أندرويد. `onProgress(0..1, { received, total })` بالبايت.
 * `onResult('success'|'cancelled'|'failed'|...)` بعد قرار المستخدم في شاشة أندرويد.
 * @returns {Promise<{ started?: boolean, needsPermission?: boolean, error?: string }>}
 */
export async function installApk(apk, { onProgress = () => {}, onResult = () => {} } = {}) {
  const native = plugin();
  if (!native || !apk) return { error: 'no updater' };
  const progress = await native.addListener?.('progress', ({ received, total }) => {
    if (total > 0) onProgress(Math.min(1, received / total), { received, total });
  });
  const result = await native.addListener?.('installResult', ({ status, message }) => {
    void result?.remove?.();
    // رسالة PackageInstaller الحرفية: السبب الحقيقي لرفض أندرويد (تعارض، مساحة، حزمة…)
    onResult(status, typeof message === 'string' ? message.slice(0, 200) : '');
  });
  try {
    const out = await native.installApk({ url: apk.url, sha256: apk.sha256, size: apk.size });
    if (!out?.started) void result?.remove?.();
    return out?.needsPermission ? { needsPermission: true } : { started: true };
  } catch (error) {
    void result?.remove?.();
    return { error: String(error?.code ?? error?.message ?? error) };
  } finally {
    await progress?.remove?.();
  }
}

/** سطر النسخة في الإعدادات: الإصدار ورقمه وحالة التوقيع، لتشخيص «فشل التثبيت» من الجوال نفسه. */
export function versionLine(info) {
  if (!info?.versionName) return null;
  const sign = info.official ? 'توقيع رسمي' : `توقيع آخر ${info.signer || '؟'}`;
  return `${info.versionName} (${info.versionCode ?? '؟'}) · ${sign}${info.package ? ` · ${info.package}` : ''}`;
}

export async function canInstall() {
  try {
    return Boolean((await plugin()?.info())?.canInstall);
  } catch {
    return false;
  }
}
