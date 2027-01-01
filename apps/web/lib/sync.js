/**
 * عميل المزامنة.
 *
 * النموذج: الواجهة تقرأ من مرآة محلية دائمًا، والشبكة تحدّث المرآة في
 * الخلفية. لا شاشة تحميل عند كل مزامنة، ولا انتظار لـCloudflare قبل أول رسم.
 *
 * ثلاث قواعد تحمي التجربة:
 *
 * 1. **الـcursor يتقدّم بعد التطبيق لا قبله.** سقوط الشبكة في منتصف الدفعة
 *    يعيد نفس الدفعة، لا يفقدها.
 *
 * 2. **الطابور دائم ومرتّب.** الكتابة تُسجَّل محليًا وتظهر فورًا، ثم تُرسل.
 *    إغلاق التطبيق قبل الإرسال لا يفقدها، وكل عملية تحمل op_id ثابتًا فإعادة
 *    الإرسال لا تُحتسب مرتين.
 *
 * 3. **الإشعار بالتغيير مُصنَّف.** المشتركون يعرفون *ما* تغيّر فيرقّعون العنصر
 *    وحده. إعادة رسم الشاشة كل 25 ثانية تُعيد تحميل الصور وتُرجع التمرير
 *    للأعلى، وهذا وحده كفيل بأن يجعل التطبيق يبدو معطوبًا.
 */

import { createShortCache } from './request-pace.js';
import {
  classifyFailure,
  compactQueue,
  deservesRetry,
  nextAttemptDelay,
  rejectsContent,
  shouldQuarantine,
  stateKeyOf,
  syncHealth,
  trimQueue,
} from './queue.js';
import { createAccountStore } from './account-store.js';
import { clientVersionHeaders } from './config.js';
import { accountWithIdentity } from './identity.js';
import { putLocalMedia } from './local-media.js';
import { devicePresenceOn } from './device-presence.js';

function dispatchUpgradeRequired(body) {
  try {
    globalThis.dispatchEvent?.(new CustomEvent('vantara:update-required', {
      detail: {
        minVersion: typeof body?.minVersion === 'string' ? body.minVersion : null,
        updateUrl: typeof body?.updateUrl === 'string' ? body.updateUrl : null,
      },
    }));
  } catch { /* بيئة اختبار بلا CustomEvent */ }
}
import { PROJECTIONS, projectQueue } from './optimistic.js';
import { getSavedServer, updateServerSnapshot } from './residency.js';
import { DEVICE_CREDENTIAL_KEY, SESSION_RECORD_KEY, abandonRotation, deviceIdFor, deviceIdKeyFor, storedDeviceIdFor, siblingSafeDeviceId, beginRotation, createSessionStore, finishRotation, freezeLegacyOrigins, legacyPending, markOwnCredentialTrusted, originOf, deviceCredentialKeyFor, newDeviceCredential, credentialFor, sessionRecordKeyFor, storedSession } from './session-store.js';
import { createSyncSession } from './sync/session.js';
import { createSyncWrite } from './sync/write.js';
import { createSyncAccountLifecycle } from './sync/account-lifecycle.js';
import { createSyncLocalRead } from './sync/local-read.js';
import { createSyncConversations } from './sync/conversations.js';
import { serverFetch } from './server-api.js';
import { LEGACY_SERVER_ID, adoptLegacyAccount, clearLegacySession, forgetLegacyPinGrant, legacyLocalCopies, markLegacyAdopted, mirrorLegacySignOut, releaseLegacyMirror, serverIdOf } from './server-storage.js';

const CURSOR_KEY = 'vantara.cursor';
const QUEUE_KEY = 'vantara.queue';
const MIRROR_KEY = 'vantara.mirror';
// A verified server snapshot, not a local delta cursor, establishes mirror completeness.
const MIRROR_AUDIT_KEY = 'vantara.mirror.audit.v1';
const MIRROR_AUDIT_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
/** المراجعة الكاملة تقرأ كل صفوف الحساب من D1: فشلها يُعاد بعد 5 دقائق، ثم ساعة، ثم 6 ساعات، ثم يوم. يبقى بعد الإغلاق. */
const MIRROR_AUDIT_RETRY_MS = [5 * 60_000, 60 * 60_000, 6 * 60 * 60_000, 24 * 60 * 60_000];
const MIRROR_AUDIT_RETRY_KEY = 'vantara.mirror.audit.retry';
const MAX_MIRROR_AUDIT_PAGES = 200;
const QUARANTINE_KEY = 'vantara.quarantine';
const DEVICE_ID_KEY = 'vantara.device.id';
const TRANSLATION_TIMEOUT_MS = 240_000;
const SYNC_TIMEOUT_MS = 30_000;

/** مهلة النقل تشمل قراءة الجسم أيضًا كي لا يبقى قفل السحب أو الإرسال عالقًا. */
async function withSyncDeadline(run) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('انتهت مهلة اتصال المزامنة', 'TimeoutError')), SYNC_TIMEOUT_MS);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * سقف الطابور.
 *
 * تجاوزه يعني انقطاعًا طويلًا جدًا. الإسقاط ليس «الأقدم أولًا»: `trimQueue`
 * يضغط أولًا ثم يُسقط أقدم عمليات **الحالة** فقط، ولا يمسّ عملية تراكمية —
 * فصل قُرئ لا يُستعاد، أما موضع قراءة قديم فتصححه أول كتابة قادمة.
 */
const MAX_QUEUE = 500;
/**
 * فوق MAX_QUEUE الصحة تقول «متأخر» ولا يُسقط شيء. فوق هذا السقف (نحو 1MB في localStorage) يُرفض الجديد برسالة
 * ولا يُؤكل القديم: الرفض ظاهر للمستخدم، والإسقاط الصامت فقد بيانات (C2).
 */
const HARD_QUEUE_LIMIT = 5000;
const queueFull = () => Object.assign(new Error('طابور المزامنة ممتلئ؛ لم تُحفظ العملية الجديدة. اتصل بالإنترنت ليُرسل ما سبق.'), { code: 'QUEUE_CAPACITY_EXCEEDED' });

/** المعزولة كتابة لصاحبها لا سطر تشخيص: سقفها سقف الطابور (كان 100 فيُمحى الأقدم بصمت). */
const MAX_QUARANTINE = HARD_QUEUE_LIMIT;

/**
 * سقف جولات السحب في نداء واحد.
 *
 * الخادم يقطع الدفعة عند 500 صفّ لكل جدول، فالمتأخر الكبير يحتاج جولات. والسقف
 * يمنع نداءً واحدًا من الاستمرار إلى الأبد على شبكة بطيئة.
 *
 * لكن الخروج عند السقف **ليس** مزامنة تامّة: تُرفع `backlog` فتقول الحالة
 * الحقيقة، ويُعاد السحب فورًا بدل انتظار الدورة التالية.
 */
const MAX_PULL_ROUNDS = 20;

/** الجداول التي تصل في الفروقات، ومفتاح كل صف. */
const FEATURES_KEY = 'vantara.sync.features';
/**
 * جداول عرفها هذا التطبيق بعد أن عبر المؤشر صفوفها: الإصدار السابق ألقاها (بلا مفتاح في KEYS) فلا ترجع بالفروق.
 * سحب كامل واحد لكل حساب يأتي بها، بعد أن يعلن الخادم الميزة.
 */
const LATE_TABLES = 'conversations';
const LATE_KEY = 'vantara.sync.tables';

const KEYS = {
  accounts: (row) => row.user_id,
  profiles: (row) => row.user_id,
  library: (row) => `${row.user_id}/${row.series_ref}`,
  progress: (row) => `${row.user_id}/${row.chapter_key}`,
  chapter_reads: (row) => `${row.user_id}/${row.chapter_key}`,
  // عين الفصل: علامة المالك وحده، آخر كتابة تفوز
  chapter_marks: (row) => `${row.user_id}/${row.chapter_key}`,
  // موضع التوقف داخل الحلقة/الفيلم (ANX1): جدول مستقل عن تقدم المانجا، الأحدث بوقت القياس يفوز
  playback_positions: (row) => `${row.user_id}/${row.media_key}`,
  usage_daily: (row) => `${row.user_id}/${row.day}`,
  collections: (row) => `${row.user_id}/${row.kind}/${row.series_ref}`,
  // «المكتمل»: صف لكل عمل أكملته
  completions: (row) => `${row.user_id}/${row.series_ref}`,
  ratings: (row) => `${row.user_id}/${row.series_ref}`,
  comments: (row) => row.id,
  // وصف العمل: عنوانه وغلافه. بلا مفتاح هنا كانت صفوفه تُلقى ويعبر المؤشر
  // فوقها، فتعرض شاشة المكتبة معرّفًا خامًا ولا تعود الصفوف أبدًا.
  works: (row) => row.series_ref,
  reactions: (row) => `${row.comment_id}/${row.user_id}/${row.emoji}`,
  recommendations: (row) => row.id,
  // تفاعل المجلس: صف لكل شخص على كل هدف، والجديد يستبدل القديم
  majlis_reactions: (row) => `${row.target_kind}/${row.target_id}/${row.user_id}`,
  // الفريم: صف لكل مستلم. بلا مفتاح يُلقى ويعبر المؤشر فوقه فلا يصل أبدًا
  frames: (row) => row.id,
  // حالة كل مستلم مستقلة (§19): بلا هذا لا يظهر «منصور قبل · NGM رفض»
  recommendation_recipients: (row) => `${row.recommendation_id}/${row.user_id}`,
  notifications: (row) => row.id,
  activity: (row) => row.id,
  // إيصالات المشاهدة (§13–§15): بلا هذا لا تُعرف من شاهد شيئًا
  activity_receipts: (row) => `${row.event_id}/${row.user_id}`,
  // وصله/شافه في المجلس: صف لكل شخص على كل رسالة
  majlis_receipts: (row) => `${row.target_kind}/${row.target_id}/${row.user_id}`,
  // «آخر المشاهدات»: صف لكل عمل في حسابك، والحذف شاهد قبر
  work_views: (row) => `${row.user_id}/${row.series_ref}`,
  public_work_views: (row) => `${row.user_id}/${row.series_ref}`,
  view_privacy: (row) => row.user_id,
  privacy_state: (row) => row.user_id,
  settings: (row) => row.user_id,
  // المجلس محادثة: رسائل، و«إخفاء لدي»، واسمه وصورته، وآخر ما قرأه كل عضو
  majlis_messages: (row) => row.id,
  majlis_hidden: (row) => `${row.user_id}/${row.target}`,
  majlis_meta: (row) => row.id,
  majlis_reads: (row) => row.user_id,
  majlis_message_receipts: (row) => `${row.message_id}/${row.user_id}`,
  together_invites: (row) => row.code,
  // المحادثات الخاصة والمجموعات: صفوفها هنا مقفلة، وlib/conversations.js يفتحها في الذاكرة وحدها
  conversations: (row) => row.id,
  conversation_members: (row) => `${row.conv_id}/${row.user_id}`,
  conversation_messages: (row) => row.id,
  conversation_keys: (row) => `${row.conv_id}/${row.key_id}`,
  conversation_reactions: (row) => `${row.message_id}/${row.user_id}`,
  conversation_reads: (row) => `${row.conv_id}/${row.user_id}`,
  message_identities: (row) => `${row.user_id}/${row.version}`,
  // «حذف العمل»: أرشيف المالك، والبصمات لكل جهاز
  removed_works: (row) => row.key,
  removed_work_tokens: (row) => row.token,
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/** أقصى انتظار لنسخ الخروج الاحتياطية بعد كتابة شاهده. */
const SIGN_OUT_WAIT_MS = 2500;

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Android 8+ يوفّر ANDROID_ID ثابتًا لنفس (مفتاح توقيع التطبيق + المستخدم +
 * الجهاز). لا نستعمله كـcredential؛ دوره معرفة أن التثبيت الجديد عاد إلى
 * جهاز سبق اعتماده، بينما سر الجهاز نفسه يبقى عشوائيًا ويتدوّر.
 */
export async function nativeStableDeviceId() {
  const plugin = globalThis.Capacitor?.Plugins?.SystemUi;
  if (!plugin || typeof plugin.deviceId !== 'function') return null;
  try {
    const result = await plugin.deviceId();
    const identifier = String(result?.identifier ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{16}$/.test(identifier)) return null;
    return `android:${identifier}`;
  } catch {
    return null;
  }
}

/**
 * الموجود محليًا لا يتغيّر أثناء التحديث العادي. في تثبيت Android نظيف نأخذ
 * المعرّف الثابت، وفي المتصفح نرجع إلى UUID عشوائي محفوظ محليًا.
 */
const proofs = new Map();
function deviceProof(deviceIdProvider, sessionStore = null, serverId = null, baseUrl = null) {
  // نداءان معًا عند الإقلاع والنسخة الاحتياطية تُقرأ ببطء: برهان واحد، لا اعتمادان يلغي أحدهما الآخر
  const key = `${serverId ?? ''}|${baseUrl ?? ''}`;
  if (!proofs.has(key)) proofs.set(key, readDeviceProof(deviceIdProvider, sessionStore, serverId, baseUrl).finally(() => proofs.delete(key)));
  return proofs.get(key);
}

async function readDeviceProof(deviceIdProvider, sessionStore, serverId, baseUrl) {
  const credentialKey = deviceCredentialKeyFor(serverId);
  let deviceId = localStorage.getItem(deviceIdKeyFor(serverId));
  let deviceCredential = credentialFor(serverId, baseUrl);
  if (!deviceCredential && sessionStore?.readDevice) {
    // تخزين الجهاز لم يفتح بعد: لا يُعرف هل للجهاز اعتماد. اعتماد جديد هنا يُخرج عضوًا قائمًا، فتُعاد المحاولة
    const backedUp = await sessionStore.readDevice().catch((error) => {
      if (getSavedServer(serverId)?.memberToken || storedSession(serverId)?.user) throw error;
      return null;
    });
    if (backedUp?.deviceCredential) {
      deviceCredential = backedUp.deviceCredential;
      try { localStorage.setItem(credentialKey, deviceCredential); } catch {}
      if (!deviceId && backedUp.deviceId) {
        deviceId = backedUp.deviceId;
        try { localStorage.setItem(deviceIdKeyFor(serverId), deviceId); } catch {}
      }
    }
  }
  if (!deviceId) {
    deviceId = await deviceIdFor(serverId, {
      known: Boolean(deviceCredential),
      legacyId: async () => localStorage.getItem(DEVICE_ID_KEY)
        || (await sessionStore?.readDevice?.().catch(() => null))?.deviceId
        || (await deviceIdProvider())
        || null,
    });
    if (sessionStore) sessionStore._deviceBackedUp = false;
  }
  let created = false;
  let storageError = null;
  if (!deviceCredential) {
    deviceCredential = newDeviceCredential();
    try { localStorage.setItem(credentialKey, deviceCredential); } catch (err) { storageError = err; }
    created = true;
  }
  if (storageError) {
    const backedUpOk = sessionStore?.writeDevice
      ? await sessionStore.writeDevice({ deviceId, deviceCredential }).catch(() => false)
      : false;
    if (!backedUpOk) throw storageError;
    sessionStore._deviceBackedUp = true;
  } else if (sessionStore?.writeDevice && (created || !sessionStore._deviceBackedUp)) {
    sessionStore._deviceBackedUp = true;
    void sessionStore.writeDevice({ deviceId, deviceCredential }).catch(() => false);
  }
  return { deviceId, deviceCredential };
}

/**
 * برهان الجهاز لخادم بعينه من المصدر نفسه الذي يدخل به createSync (اعتماد هذا الخادم، والمعرّف المفصول لنسخة الاختبار):
 * معالج إنشاء الخادم يسجّل المالك به، فيدخل التطبيق حسابه بعدها مباشرة بلا «طلب رجوع».
 */
export function deviceProofForServer(serverId, baseUrl = null) {
  return deviceProof(nativeStableDeviceId, createSessionStore(serverId), serverId, baseUrl);
}

/**
 * ما يُنهي الجلسة: قرار صريح فقط (المالك أوقفه أو أنهى عضويته، أو صاحب الحساب أخرج الجهاز أو حذف حسابه أو قفله برمز).
 * كل رد غيرها عطل يُعاد بصمت والمستخدم داخل ببياناته («من دخل الخادم مرة فهو فيه»، stay-signed-in.test.js).
 */
const SESSION_ENDING_CODES = new Set([
  'pin_required',
  'account_suspended',
  'account_deleted',
  'membership_ended',
  'device_revoked',
]);

const ENDED_MESSAGE = {
  account_suspended: 'المالك أوقف هذا الحساب. ما على جهازك محفوظ، ويرجع لك كل شيء حين يعيده',
  device_revoked: 'أُخرج هذا الجهاز من هذا الحساب. ما على جهازك محفوظ',
  account_deleted: 'هذا الحساب حُذف من الخادم. ما على جهازك محفوظ',
};

export function createSync({ baseUrl, deviceIdProvider = nativeStableDeviceId, serverId = null, localMode = false }) {
  const listeners = new Set();
  // كل خادم بالمفاتيح والمنطق نفسه. الخادم الأصلي يختلف في شيء واحد: تبنّي بياناته القديمة مرة (`server-storage.js`)
  const legacyOrigin = !localMode && serverIdOf(serverId) === LEGACY_SERVER_ID;
  // ترحيل الاعتماد: تُجمَّد خوادم الاعتماد المشترك القديم مرة واحدة، قبل أن يُضاف أي خادم جديد
  if (!localMode) freezeLegacyOrigins(baseUrl, { isDefaultServer: legacyOrigin });
  // ما أعلنه هذا الخادم وحده: ميزة خادم حديث كانت تُنسب لخادم أقدم بعد التبديل، فتُرسل له عملية لا يعرفها
  const featuresKey = serverIdOf(serverId) === LEGACY_SERVER_ID ? FEATURES_KEY : `${FEATURES_KEY}:${serverId}`;
  let serverFeatures = new Set([readJson(featuresKey, [])].flat().filter((x) => typeof x === 'string'));
  const noteFeatures = (list) => {
    const next = new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string').slice(0, 64));
    if (next.size === serverFeatures.size && [...next].every((x) => serverFeatures.has(x))) return;
    serverFeatures = next;
    writeJson(featuresKey, [...next]);
  };
  const lateKey = () => `${LATE_KEY}:${storeKeyFor(user?.userId)}`;
  /** صفوف الجداول المتأخرة كلها هنا (سُحب كل شيء بعد أن عرفها التطبيق). */
  const tablesWhole = () => !serverFeatures.has(LATE_TABLES) || readJson(lateKey(), null) === LATE_TABLES;
  const noteTables = () => { if (serverFeatures.has(LATE_TABLES) && !tablesWhole()) writeJson(lateKey(), LATE_TABLES); };
  const sessionKey = sessionRecordKeyFor(serverId);
  const sessionStore = createSessionStore(serverId);
  // بيانات كل حساب مقصورة على خادمه: `srv:<serverId>:<account>`، والحساب المحلي `local:<account>`
  const storeKeyFor = (ownerId) => {
    if (!ownerId) return null;
    if (localMode) return ownerId.startsWith('local:') ? ownerId : `local:${ownerId}`;
    return `srv:${serverIdOf(serverId)}:${ownerId}`;
  };
  let currentSession = localMode ? null : storedSession(serverId);
  let sessionClock = currentSession?.savedAt ?? 0;
  // البيانات تُحمَّل لصاحبها بعد قراءة الجلسة (`selectOwner`)، لا قبلها
  let dataOwner = null;
  let token = localMode ? null : currentSession?.token ?? null;
  let user = localMode ? null : accountWithIdentity(currentSession?.user ?? null);
  let accountsLimit = 10;
  let deletingHere = false;
  let refreshInFlight = null;
  const nativeVerification = () => globalThis.Capacitor?.getPlatform?.() === 'android'
    ? globalThis.Capacitor?.Plugins?.Verification ?? null
    : (globalThis.VantaraDesktopBridges?.Verification ?? null);
  const currentAccountScope = () => (localMode ? `local:${user?.userId || 'default'}` : `${serverId || 'default'}:${user?.userId || 'anon'}`);
  let lastSyncedScope = null;
  let scopeGen = 0;
  let syncedScopeEpoch = null;
  let scopeSyncPromise = Promise.resolve();
  const syncNativeAccountScope = ({ force = false } = {}) => {
    const scope = currentAccountScope();
    if (!force && scope === lastSyncedScope) return scopeSyncPromise;
    lastSyncedScope = scope;
    const myGen = ++scopeGen;
    syncedScopeEpoch = null;
    try {
      const call = nativeVerification()?.setAccountScope?.({ scope });
      scopeSyncPromise = Promise.resolve(call)
        .then((res) => {
          if (myGen === scopeGen && Number.isFinite(Number(res?.epoch))) {
            syncedScopeEpoch = Number(res.epoch);
          }
          return res ?? null;
        })
        .catch(() => null);
    } catch {
      scopeSyncPromise = Promise.resolve(null);
    }
    return scopeSyncPromise;
  };
  // لا نكتب default:anon فوق نطاق الحساب المحفوظ على القرص قبل انتهاء sessionReady، حتى لا تضيع كوكيز Cloudflare عند الإقلاع.
  if (localMode || user?.userId) syncNativeAccountScope();

  // منحة PIN (من الخادم، مربوطة بالجهاز) تُحفظ في سجل الجلسة لحسابه وحده، ولا تُحفظ أرقام PIN أبدًا.
  // الخروج أو القفل أو تبديل الحساب أو إلغاء الخادم يُسقطها؛ إغلاق التطبيق لا.
  let pinGrant = token && user?.userId ? currentSession?.pinGrant ?? null : null;
  // Recover in-memory Kotlin PinGrantVault after WebView renderer crash (onRenderProcessGone -> recreate)
  // Awaitable before refreshSession() so a 15-minute token renewal never fires with pinGrant=null!
  const pinGrantVaultReady = (!pinGrant && token && user?.userId)
    ? Promise.resolve(nativeVerification()?.getPinGrant?.({ scope: currentAccountScope() }))
        .then((res) => {
          if (!pinGrant && res?.grant && token && user?.userId) pinGrant = res.grant;
        })
        .catch(() => {})
    : Promise.resolve();
  const PIN_GRANT_NATIVE_TTL_MS = 24 * 60 * 60 * 1000;
  const keepGrant = (grant) => {
    pinGrant = grant || null;
    const scope = currentAccountScope();
    const myGen = scopeGen;
    const targetGrant = pinGrant;
    try {
      if (targetGrant && user?.userId && token) {
        // Keep in-memory native PinGrantVault alive (24h cap matching PinGrantVault.MAX_TTL_MS, revoked on logout/switch)
        // Chain after setAccountScope so the exact native epoch is always passed, blocking A -> B -> A replays.
        void scopeSyncPromise.then(() => {
          if (myGen !== scopeGen || currentAccountScope() !== scope || pinGrant !== targetGrant) return null;
          const payload = { scope, grant: targetGrant, ttlMs: PIN_GRANT_NATIVE_TTL_MS };
          if (Number.isFinite(syncedScopeEpoch)) payload.epoch = syncedScopeEpoch;
          return Promise.resolve(nativeVerification()?.setPinGrant?.(payload)).catch(() => null);
        });
      } else {
        // منحة قديمة باقية في مفتاح الخادم الأصلي لا تعود في إصدار قديم بعد إسقاطها هنا
        forgetLegacyPinGrant(localStorage, serverId);
        void Promise.resolve(nativeVerification()?.revokePinGrant?.({ scope })).catch(() => null);
      }
    } catch {
      // Blocked storage: keep permission in memory for this run only.
    }
  };
  let cursor = 0;
  let queue = [];
  let mirror = {};
  let quarantine = [];
  /** أثر الكتابات التي لم يُقرّها الخادم بعد (`lib/optimistic.js`). يُحسب ولا يُحفظ. */
  let overlay = {};
  /**
   * عملياتٌ أقرّها الخادم ولم تصل مرآتنا بعد: `rev` الذي كُتبت فيه.
   *
   * بلا هذه الطبقة يسقط الأثر لحظة الإقرار، وسحبٌ كان في الطريق قبل الكتابة
   * يصل بعدها بالصف القديم — فيرجع الإشعار «غير مقروء» والقلب فارغًا حتى
   * السحب التالي. الأثر يبقى حتى تبلغ المرآة `rev` كتابته.
   */
  let landing = [];
  /** قيم كل جدول (المرآة + الطبقة) محسوبة مرة حتى يتغير أحدهما: الشاشات تسأل مئات المرات. */
  let valuesCache = new Map();
  /**
   * `changed`: الجداول التي تغيّرت في المرآة. يُعاد بناؤها هي وما دخل الطبقة أو خرج منها، ويبقى غيرها كما بُني: كان كل قلب وكل علامة
   * يمحو الجداول كلها ثلاث مرات فتُبنى وتُفحص صفًا صفًا من جديد. وبلا قائمة: الكل.
   */
  const refreshOverlay = (changed = null) => {
    const before = overlay;
    overlay = projectQueue(landing.length ? [...landing.map((l) => l.op), ...queue] : queue, mirror, user?.userId ?? null);
    if (!changed) { valuesCache = new Map(); return; }
    const stale = new Set([...changed, ...Object.keys(before), ...Object.keys(overlay)]);
    if (stale.has('accounts')) stale.add('profiles'); // ملف حساب محذوف يختفي معه
    if (stale.size) valuesCache = new Map([...valuesCache].filter(([table]) => !stale.has(table)));
  };
  // Reopening offline must show durable queued edits before the first network pull.
  refreshOverlay();
  let pulling = false;
  let pullAgain = false;
  /** من نادى pull() أثناء سحب جارٍ ينتظر السحب الذي يبدأ بعده، لا يرجع فارغ اليدين. */
  let pullNext = null;
  let sessionGeneration = 0;
  let loginAttempt = 0;
  let pushing = false;
  let pushWaiters = [];

  /** محاولات متتالية لكل عملية، بمفتاح op_id. لا تُحفظ: العدّ لكل جلسة. */
  const attemptsOf = new Map();
  /** لا نرسل قبل هذا الوقت: تراجع أُسّي بعد فشل مؤقت. */
  let nextPushAt = 0;
  let pushTimer = null;
  // بعد dispose لا يعمل أي مؤقّت مؤجّل لهذا العميل (تبديل حساب، أو اختبار انتهى)
  let disposed = false;
  /** طلب إرسال وصل أثناء إرسال جارٍ: يُنفَّذ بعده لا يُلغى. */
  let pushAgain = false;
  /**
   * آخر **كتابة** وصلت الخادم.
   *
   * منفصل عن آخر سحب بقصد: السحب ينجح بينما الكتابة معلّقة، فلو خلطناهما لبقيت
   * الصحة تقول «مزامَن» وطابور الكتابة عالق منذ ساعة.
   */
  let lastSuccessAt = Number(localStorage.getItem('vantara.lastPush') ?? '0') || 0;
  let lastSyncAt = Number(localStorage.getItem('vantara.lastSync') ?? '0') || 0;
  // خرج السحب عند سقف الجولات وقد بقي `more`: القراءة ناقصة، والحالة يجب أن
  // تقولها. بلا هذا يعرض الجهاز «مُزامَن» وهو خلف بآلاف الصفوف.
  let backlog = false;
  let lastError = null;
  let auditingMirror = false;
  let auditCompletion = null;
  let completeAudit = null;
  let auditFailure = null;
  let nextAuditAttemptAt = 0;
  const auditRetry = (failed) => {
    const key = scopedKey(MIRROR_AUDIT_RETRY_KEY);
    if (!failed) { nextAuditAttemptAt = 0; if (key) try { localStorage.removeItem(key); } catch { /* يُعاد */ } return; }
    const failures = (Number(readJson(key ?? '', null)?.failures) || 0) + 1;
    nextAuditAttemptAt = Date.now() + MIRROR_AUDIT_RETRY_MS[Math.min(failures, MIRROR_AUDIT_RETRY_MS.length) - 1];
    if (key) writeJson(key, { failures, at: nextAuditAttemptAt });
  };
  const loadAuditRetry = () => { nextAuditAttemptAt = Number(readJson(scopedKey(MIRROR_AUDIT_RETRY_KEY) ?? '', null)?.at) || 0; };
  /** سحب بدأ من الصفر بمرآة فارغة ووصل آخره هو نفسه المراجعة الكاملة: لا تُنزَّل النسخة مرة ثانية للتأكد. */
  let pullingEverything = false;
  /** هل نجح آخر حفظ محلي. كتابة لا تُحفظ ليست كتابة دائمة. */
  let durable = true;
  let overflowing = false;
  let sessionStorageFailed = false;

  const emit = (tables) => {
    for (const listener of listeners) {
      try {
        listener(tables);
      } catch {
        // مشترك معطوب لا يوقف البقية
      }
    }
  };

  const accountStore = createAccountStore();
  /**
   * نسخ localStorage الصغيرة المتزامنة لكل حساب بمفتاح مقصور عليه (`<key>:srv:<serverId>:<account>`): المؤشر والعزل،
   * والمرآة حين يتعذر IndexedDB، والطابور المتين الذي تحتاجه كل عملية `requireDurable`. لكل حساب على كل خادم نسخته.
   */
  const scopedKey = (key, ownerId = dataOwner) => { const k = storeKeyFor(ownerId); return k ? `${key}:${k}` : null; };
  const writeLocalCache = (key, value) => { const k = scopedKey(key); return k ? writeJson(k, value) : false; };
  /** نص الطابور المحفوظ كما عرفته هذه النافذة آخر مرة وعملياته، وكل عملية مرّت بها: ما عداها كتبته نافذة أخرى للحساب نفسه. */
  let queueText = null, queueStored = new Set();
  const queuedHere = new Set();
  const queueTextNow = (ownerId) => { try { return localStorage.getItem(scopedKey(QUEUE_KEY, ownerId)); } catch { return null; } };
  const writeDurableQueue = (ops) => {
    const saved = writeLocalCache(QUEUE_KEY, ops);
    if (saved) { queueText = queueTextNow(); queueStored = new Set(ops.map((op) => op.opId)); }
    for (const op of ops) queuedHere.add(op.opId);
    return saved;
  };
  /**
   * نافذتا ويب لحساب واحد: ما كتبته الأخرى يُضم قبل أن نكتب فوقه، وإرساله من النافذتين لا يُحسب مرتين (`opId`). وحالةٌ
   * أخرجتها الأخرى (وصلت، أو حلّت محلها أحدث منها) تخرج هنا، فلا تُرسل القديمة بعد الجديدة.
   */
  const adoptOtherWindow = () => {
    const key = scopedKey(QUEUE_KEY);
    const text = key ? queueTextNow() : null;
    if (!text || text === queueText) return;
    queueText = text;
    const ops = readJson(key, null);
    if (!Array.isArray(ops)) return;
    const stored = new Set(ops.map((op) => op?.opId));
    const added = ops.filter((op) => op?.opId && !queuedHere.has(op.opId));
    for (const op of added) queuedHere.add(op.opId);
    queue = queue.filter((op) => stored.has(op.opId) || !queueStored.has(op.opId) || stateKeyOf(op) === null);
    queueStored = stored;
    if (added.length) queue = [...queue, ...added].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  };
  /** نسخ localStorage المقصورة على حساب: الطابور والعزل دائمًا، والمرآة ومؤشرها إن لم تُحفظ في IndexedDB بعد. */
  const readLocalCopies = (ownerId) => {
    const ops = readJson(scopedKey(QUEUE_KEY, ownerId), null);
    queueText = queueTextNow(ownerId);
    queueStored = new Set((Array.isArray(ops) ? ops : []).map((op) => op?.opId));
    for (const id of queueStored) queuedHere.add(id);
    const isolated = readJson(scopedKey(QUARANTINE_KEY, ownerId), null);
    const fallback = readJson(scopedKey(MIRROR_KEY, ownerId), null);
    const fallbackCursor = Number(readJson(scopedKey(CURSOR_KEY, ownerId), 0));
    const hasMirror = fallback && typeof fallback === 'object' && !Array.isArray(fallback) && Number.isSafeInteger(fallbackCursor) && fallbackCursor >= 0;
    return { ops: Array.isArray(ops) ? ops : null, quarantine: Array.isArray(isolated) ? isolated : null, mirror: hasMirror ? fallback : null, cursor: hasMirror ? fallbackCursor : 0 };
  };
  /**
   * سجلات الحساب الدائمة (IndexedDB/نسخة أندرويد). أول تشغيل بعد التوحيد على الخادم الأصلي: إن لم يوجد سجل مقصور
   * تُنسخ بيانات الحساب من مخازنه القديمة (لا تُنقل ولا تُحذف).
   */
  const readOwnerRecords = async (ownerId) => {
    const storageOwner = storeKeyFor(ownerId);
    const [saved, pending] = await Promise.all([accountStore.read('snapshot', storageOwner), accountStore.read('queue', storageOwner)]);
    // سجل مقصور للمرآة يعني أن التبنّي تمّ؛ طابور مقصور وحده قد يكون كتابة سبقت التبنّي، فلا يمنعه
    if (!ownerId || !legacyOrigin || saved) return { saved, pending, adopted: false };
    const legacy = await adoptLegacyAccount({ storage: localStorage, accountStore, serverId, ownerId }).catch(() => ({}));
    if (!legacy.snapshot && !legacy.queue) return { saved, pending, adopted: false };
    const byId = (list, id) => [...new Map(list.map((x) => [id(x), x])).values()];
    const merged = {
      ops: byId([...(legacy.queue?.ops ?? []), ...(pending?.ops ?? [])], (op) => op.opId),
      quarantine: byId([...(legacy.queue?.quarantine ?? []), ...(pending?.quarantine ?? [])], (e) => e.op?.opId).slice(-MAX_QUARANTINE),
    };
    return { saved: legacy.snapshot ?? null, pending: merged, adopted: true };
  };
  const cloneSnapshot = (value) => {
    if (typeof structuredClone === 'function') {
      try { return structuredClone(value); } catch {}
    }
    return JSON.parse(JSON.stringify(value));
  };
  /**
   * المرآة كما هي الآن: جداولها نسخ وصفوفها هي نفسها. الصف في المرآة يُستبدل ولا يُعدَّل في مكانه، والتخزين ينسخها بنفسه. كانت كل كتابة
   * صغيرة تنسخ الحساب كله صفًا صفًا على خيط الواجهة قبل أن ينسخه التخزين مرة ثانية.
   */
  const mirrorNow = (source) => Object.fromEntries(Object.entries(source ?? {}).map(([table, rows]) => [table, Array.isArray(rows) ? [...rows] : rows && typeof rows === 'object' ? { ...rows } : rows]));
  let storageWrites = Promise.resolve();
  const storeCopy = (kind, value, ownerId = dataOwner, { immutable = false } = {}) => {
    const storageOwner = storeKeyFor(ownerId);
    const captured = immutable ? value : kind === 'snapshot' ? { ...value, mirror: mirrorNow(value.mirror) } : cloneSnapshot(value);
    const result = storageWrites.then(() => accountStore.write(kind, storageOwner, captured));
    storageWrites = result.catch(() => false);
    return result;
  };
  // الحساب المحفوظ يملك بياناته من أول لحظة على كل خادم: نسخها المتزامنة تُقرأ الآن، ونسخة IndexedDB تُدمج في `recovered`
  if (user?.userId) {
    dataOwner = user.userId;
    loadAuditRetry();
    const scoped = readLocalCopies(dataOwner);
    // أول إقلاع بعد التوحيد على الخادم الأصلي: نسخه القديمة تُعرض فورًا كما كانت
    const legacy = !scoped.ops && !scoped.mirror && legacyOrigin ? legacyLocalCopies(localStorage, serverId, dataOwner) : null;
    const local = legacy ?? scoped;
    if (local.ops) queue = local.ops;
    if (local.quarantine) quarantine = local.quarantine.slice(-MAX_QUARANTINE);
    if (local.mirror) { mirror = local.mirror; cursor = local.cursor; }
    if (legacy) {
      if (quarantine.length) writeLocalCache(QUARANTINE_KEY, quarantine);
      // التبنّي يُثبَّت بعد حفظ الطابور في مفتاحه المقصور فقط؛ إن تعذّر يُعاد في الإقلاع التالي
      if (writeDurableQueue(queue)) markLegacyAdopted(localStorage, dataOwner);
      // المرآة تُحفظ في مخزن الحساب ثم تُحذف نسختها العامة؛ بلا IndexedDB تبقى في المفتاح المقصور
      if (local.mirror) {
        const keepLocally = () => writeLocalCache(MIRROR_KEY, mirror) && writeLocalCache(CURSOR_KEY, cursor);
        void storeCopy('snapshot', { mirror, cursor, auditedAt: null }).then((saved) => saved || keepLocally(), keepLocally)
          .then((kept) => { if (kept && !disposed) releaseLegacyMirror(localStorage, serverId); });
      }
    }
    refreshOverlay();
  }
  let lastAudit = readJson(MIRROR_AUDIT_KEY, null);
  const checkpointOwner = () => {
    const ownerId = dataOwner;
    if (!ownerId) return Promise.resolve();
    const storageOwner = storeKeyFor(ownerId);
    const snapshot = { mirror: mirrorNow(mirror), cursor, auditedAt: lastAudit?.userId === ownerId ? lastAudit.at : null };
    const ops = cloneSnapshot(queue);
    const isolated = cloneSnapshot(quarantine);
    const result = storageWrites.then(async () => {
      const [saved, pending] = await Promise.all([accountStore.read('snapshot', storageOwner), accountStore.read('queue', storageOwner)]);
      const merged = new Map([...(pending?.ops ?? []), ...ops].map(op => [op.opId, op]));
      await Promise.all([
        saved?.cursor > snapshot.cursor ? Promise.resolve(true) : accountStore.write('snapshot', storageOwner, snapshot),
        accountStore.write('queue', storageOwner, { ops: [...merged.values()], quarantine: [...new Map([...(pending?.quarantine ?? []), ...isolated].map(entry => [entry.op?.opId, entry])).values()].slice(-MAX_QUARANTINE) }),
      ]);
    });
    storageWrites = result.catch(() => false);
    return result;
  };
  const detachData = (ownerId) => {
    dataOwner = ownerId;
    pullingEverything = false;
    loadAuditRetry();
    cursor = 0;
    mirror = {};
    queue = [];
    queueText = null;
    queueStored = new Set();
    queuedHere.clear();
    quarantine = [];
    landing = [];
    attemptsOf.clear();
    nextPushAt = 0;
    overflowing = false;
    refreshOverlay();
  };
  /** عمليات حساب محلي حُفظ أثرها في المرآة ثم قُتل التطبيق قبل إخراجها من الطابور: لا تُحسب مرة ثانية. */
  const dropFolded = (saved) => {
    if (!localMode || !Array.isArray(saved?.folded)) return;
    const folded = new Set(saved.folded);
    queue = queue.filter((op) => !folded.has(op.opId));
  };
  /** المعزول بعطل أو بنسخة سابقة يرجع للطابور عند الإقلاع وحده: لا زر يصل إليه إلا مالك الخادم. */
  const clientVersion = String(clientVersionHeaders()['x-vantara-version'] ?? '');
  const reviveQuarantine = () => {
    const back = quarantine.filter((entry) => deservesRetry(entry, clientVersion));
    if (!back.length) return;
    const known = new Set(queue.map((op) => op.opId));
    // بترتيب إنشائها: الأقدم قبل ما كُتب بعده على الشيء نفسه
    queue = [...queue, ...back.map((entry) => entry.op).filter((op) => !known.has(op.opId))].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    quarantine = quarantine.filter((entry) => !back.includes(entry));
    persistQuarantine();
    persistQueue();
  };
  const selectOwner = async (ownerId, generation) => {
    if (dataOwner === ownerId) return;
    await checkpointOwner();
    if (disposed || sessionGeneration !== generation) throw Object.assign(new Error('stale_session'), { stale: true });
    // Read the destination before changing ownership. Logout during this await
    // must checkpoint the loaded source, never an empty placeholder for B.
    const { saved, pending, adopted } = await readOwnerRecords(ownerId);
    await checkpointOwner();
    if (disposed || sessionGeneration !== generation) throw Object.assign(new Error('stale_session'), { stale: true });
    detachData(ownerId);
    const local = ownerId ? readLocalCopies(ownerId) : { ops: null, quarantine: null, mirror: null, cursor: 0 };
    if (saved?.mirror && Number.isSafeInteger(saved.cursor) && saved.cursor >= 0) {
      mirror = saved.mirror; cursor = saved.cursor;
      if (saved.auditedAt) lastAudit = { userId: ownerId, at: saved.auditedAt };
    } else if (local.mirror) { mirror = local.mirror; cursor = local.cursor; } // بلا IndexedDB
    // ما حُفظ متزامنًا ولم يلحق بالنسخة الدائمة (إغلاق مفاجئ بعد الحفظ) يُدمج: لا عملية مقبولة تضيع
    const scoped = local.ops;
    const restored = Array.isArray(pending?.ops) ? [...pending.ops] : [];
    if (Array.isArray(scoped)) {
      const known = new Set(restored.map((op) => op?.opId));
      for (const op of scoped) if (op?.opId && !known.has(op.opId)) restored.push(op);
    }
    if (Array.isArray(pending?.ops) || restored.length) queue = restored;
    dropFolded(saved);
    if (Array.isArray(pending?.quarantine)) quarantine = pending.quarantine.slice(-MAX_QUARANTINE);
    else if (local.quarantine) quarantine = local.quarantine.slice(-MAX_QUARANTINE);
    reviveQuarantine();
    refreshOverlay();
    // ما تُبنّي يُحفظ في نسخ الحساب المقصورة فورًا، فلا يتوقف على خروج أو تبديل لاحق
    if (adopted) {
      if (writeDurableQueue(queue)) markLegacyAdopted(localStorage, ownerId);
      void checkpointOwner();
    }
  };
  // Restore before the account gate or a new login. A late disk read must never
  // replace a newer login/logout, and a logout tombstone beats older credentials.
  const restoringGeneration = sessionGeneration;
  const sessionReady = localMode ? Promise.resolve() : sessionStore.read().then(saved => {
    // Track disk's clock even when logout invalidates the pending auth restore.
    sessionClock = Math.max(sessionClock, saved?.savedAt ?? 0);
    if (disposed || sessionGeneration !== restoringGeneration || !saved || saved.savedAt <= (currentSession?.savedAt ?? -1)) return;
    currentSession = saved;
    token = saved.token ?? null;
    user = accountWithIdentity(saved.user ?? null);
    pinGrant = token && user?.userId ? (saved.pinGrant ?? pinGrant ?? null) : null;
    syncNativeAccountScope();
    refreshOverlay();
  }).finally(() => {
    if (!disposed) syncNativeAccountScope();
  });
  // SY2: المرآة (آلاف الصفوف، حتى 4MB) كانت تُكتب في localStorage المشترك، فامتلاؤه يُسقط بصمت ما هو أصغر وأهم: مواضع
  // القراءة وقرارات الأغلفة وسجل الدمج (refAliases). مكانها IndexedDB (ونسخة أندرويد): حين تُحفظ هناك تُحذف نسخة
  // localStorage لتحرير المساحة. بلا IndexedDB (وضع خاص، متصفح يمنعه) تبقى في localStorage كما كانت. الإقلاع ينتظر
  // sync.ready (القراءة من IndexedDB) قبل رسم الواجهة، فلا وميض.
  const releaseLocalMirror = () => {
    const key = scopedKey(MIRROR_KEY);
    if (!key) return;
    try { localStorage.removeItem(key); } catch { /* يبقى؛ النسخة المستقلة محفوظة */ }
  };
  const persistMirror = () => {
    const snapshot = mirror;
    void storeCopy('snapshot', { mirror: snapshot, cursor, auditedAt: lastAudit?.userId === user?.userId ? lastAudit.at : null })
      .then((saved) => { if (saved) releaseLocalMirror(); else writeLocalCache(MIRROR_KEY, snapshot); }, () => writeLocalCache(MIRROR_KEY, snapshot));
  };
  const commitMirror = async (snapshot, nextCursor, auditedAt = lastAudit?.userId === user?.userId ? lastAudit.at : null) => {
    const independentSaved = await storeCopy('snapshot', { mirror: snapshot, cursor: nextCursor, auditedAt }).catch(() => false);
    if (independentSaved) { releaseLocalMirror(); return true; }
    return writeLocalCache(MIRROR_KEY, snapshot);
  };
  const recovered = sessionReady.then(async () => {
    const recoveryOwner = user?.userId;
    const recoveryToken = token;
    const recoveryGeneration = sessionGeneration;
    await selectOwner(recoveryOwner ?? null, recoveryGeneration);
    const { saved, pending, adopted } = await readOwnerRecords(recoveryOwner);
    if (disposed || user?.userId !== recoveryOwner || token !== recoveryToken || sessionGeneration !== recoveryGeneration) return;
    if (saved?.mirror && Number.isSafeInteger(saved.cursor) && saved.cursor >= cursor) {
      mirror = saved.mirror;
      cursor = saved.cursor;
      if (saved.auditedAt) {
        lastAudit = { userId: recoveryOwner, at: saved.auditedAt };
        writeJson(MIRROR_AUDIT_KEY, lastAudit);
      }
    }
    if (Array.isArray(pending?.ops)) {
      const known = new Set(queue.map((op) => op.opId));
      queue.push(...pending.ops.filter((op) => !known.has(op.opId)));
    }
    if (Array.isArray(pending?.quarantine)) quarantine = [...new Map([...quarantine, ...pending.quarantine].map(entry => [entry.op?.opId, entry])).values()].slice(-MAX_QUARANTINE);
    reviveQuarantine();
    refreshOverlay();
    // ما تُبنّي يُحفظ في نسخ الحساب المقصورة فورًا
    if (adopted) {
      if (writeDurableQueue(queue)) markLegacyAdopted(localStorage, recoveryOwner);
      void checkpointOwner();
    }
    emit([...Object.keys(KEYS), 'sync']);
  }).catch(() => {});

  // Storage pressure must never delete an account's offline mirror. The server
  // may be unavailable and a newer cursor does not prove history is recoverable.
  let queueSaveVersion = 0;
  const persistQueue = (alreadySavedLocally = false, changed = []) => {
    adoptOtherWindow();
    refreshOverlay(changed);
    const localSaved = alreadySavedLocally || writeDurableQueue(queue);
    durable = localSaved;
    const version = ++queueSaveVersion;
    const generation = sessionGeneration;
    void storeCopy('queue', { ops: queue, quarantine }).then((saved) => {
      if (disposed || generation !== sessionGeneration || version !== queueSaveVersion) return;
      durable = localSaved || saved;
      emit(['sync']);
    });
    return localSaved;
  };

  const persistQuarantine = () => writeLocalCache(QUARANTINE_KEY, quarantine);

  /** ينسى عدّ المحاولات لعمليات لم تبقَ في الطابور (ضُغطت أو استقرّت). */
  const pruneAttempts = () => {
    const alive = new Set(queue.map((entry) => entry.opId));
    for (const key of [...attemptsOf.keys()]) if (!alive.has(key)) attemptsOf.delete(key);
  };

  /**
   * يعزل عملية لا أمل في نجاحها.
   *
   * بلا عزل تبقى في رأس الطابور إلى الأبد: كل دورة تحاولها، ولا تنجح، وتُحتسب
   * ككتابة معلّقة فتبدو المزامنة متأخرة دائمًا بلا سبب ظاهر.
   */
  const quarantineOp = (op, status, reason) => {
    quarantine.push({ op, status, reason, at: Date.now(), version: clientVersion });
    if (quarantine.length > MAX_QUARANTINE) quarantine = quarantine.slice(-MAX_QUARANTINE);
    queue = queue.filter((entry) => entry.opId !== op.opId);
    attemptsOf.delete(op.opId);
    persistQuarantine();
    persistQueue();
  };

  /**
   * يرحّل اعتماد هذا الخادم من المشترك القديم إلى اعتماد خاص (session-store.js: Atomic Credential Migration) قبل أي
   * جلسة. فشل الشبكة يُبقيه معلّقًا ويُستأنف بنفس الاعتماد الجديد؛ الخادم الذي لا يعرف القديم يُترك، والثقة تعود
   * بالمسارات المصرّح بها. لا يمنع الجلسة: ما دام الترحيل معلّقًا فالقديم ما زال اعتماد هذا الخادم.
   */
  async function ensureCredentialMigrated(signal) {
    if (localMode || !baseUrl) return;
    const origin = originOf(baseUrl);
    const deviceId = await siblingSafeDeviceId(storedDeviceIdFor(serverId));
    if (!deviceId) return;
    const plan = beginRotation(origin);
    if (!plan) return;
    let response;
    try {
      response = await serverFetch(baseUrl, `/v1/device/rotate`, {
        signal,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId, oldCredential: plan.old, newCredential: plan.next }),
      });
    } catch { return; }
    if (response.ok) {
      if (finishRotation(origin, serverId, plan.next)) void sessionStore.writeDevice?.({ deviceId, deviceCredential: plan.next })?.catch?.(() => false);
      return;
    }
    const code = response.status === 401 ? (await response.json().catch(() => null))?.error : null;
    if (code === 'old_untrusted') abandonRotation(origin);
  }

  async function sessionPayload(userId, extra = {}, signal, migrated = false) {
    if (!signal) return withSyncDeadline((deadline) => sessionPayload(userId, extra, deadline));
    const origin = originOf(baseUrl);
    const ownBefore = localStorage.getItem(deviceCredentialKeyFor(serverId));
    // خادم قديم بلا اعتماد خاص: يُرحَّل قبل الجلسة. له اعتماد خاص: يُجرَّب أولًا، والترحيل فقط إن رفضه الخادم.
    if (!migrated && !ownBefore && legacyPending(origin)) { await ensureCredentialMigrated(signal); migrated = true; }
    let proof;
    try { proof = await deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl); }
    catch (error) { throw Object.assign(error, { code: 'device_storage_unavailable' }); }
    // خادم قديم رفض الاعتماد الخاص ولم يكتمل الترحيل (خادم لا يعرف /v1/device/rotate بعد): الجلسة بالمشترك الذي ما زال
    // يثق به هذا الخادم القديم نفسه (أصله في القائمة المجمّدة)، والترحيل يكمل حين يدعمه الخادم.
    if (migrated === 'legacy' && legacyPending(origin)) proof = { ...proof, deviceCredential: localStorage.getItem(DEVICE_CREDENTIAL_KEY) };
    const response = await serverFetch(baseUrl, `/v1/session`, {
      signal,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        userId,
        ...proof,
        ...(pinGrant && extra.pin === undefined ? { pinGrant } : {}),
        ...extra,
      }),
    }).catch(error => { throw Object.assign(error, { stage: 'session_transport' }); });
    if (!response.ok) {
      if (response.status === 426) {
        const body = await response.clone().json().catch(() => null);
        if (body?.error === 'update_required') dispatchUpgradeRequired(body);
        throw Object.assign(new Error('update_required'), { status: 426, code: 'update_required' });
      }
      // PIN: سبب الرفض ومعه طول الرمز ووقت انتهاء القفل
      if (response.status === 401 || response.status === 429) {
        const body = await response.clone().json().catch(() => null);
        if (typeof body?.error === 'string' && body.error.startsWith('pin_')) {
          throw Object.assign(new Error(body.error), { status: response.status, code: body.error, digits: body.digits ?? null, retryAt: body.retryAt ?? null });
        }
      }
      const error = new Error(`http_${response.status}`);
      error.status = response.status;
      // رمز الخطأ من الخادم (`weekly_limit`، `translation_not_configured`…) إن وُجد
      error.translationError = await response
        .clone()
        .json()
        .then((b) => (typeof b?.error === 'string' ? b.error : null))
        .catch(() => null);
      // «جهاز غير موثوق» يختلف عن انقطاع: الشاشة تعرض رمز الاعتماد بدل «حاول مرة أخرى»
      error.code = (await response.json().catch(() => null))?.error ?? null;
      // خادم قديم رفض الاعتماد الخاص (اعتماد شارد لم يعرفه): يُرحَّل المشترك الذي يثق به، ثم محاولة واحدة
      if (error.code === 'device_untrusted' && migrated !== 'legacy' && legacyPending(origin) && proof.deviceCredential !== localStorage.getItem(DEVICE_CREDENTIAL_KEY)) {
        await ensureCredentialMigrated(signal);
        return sessionPayload(userId, extra, signal, legacyPending(origin) ? 'legacy' : true);
      }
      throw error;
    }
    if (proof.deviceCredential === localStorage.getItem(deviceCredentialKeyFor(serverId))) markOwnCredentialTrusted(origin);
    const payload = await response.json().catch(() => null);
    if (typeof payload?.token !== 'string' || !payload.token || payload?.user?.userId !== userId) {
      throw Object.assign(new Error('invalid_session_response'), { status: 502, code: 'session_invalid_response' });
    }
    return payload;
  }

  async function saveSessionRecord(signedOut = false) {
    if (localMode) return true;
    const generation = sessionGeneration;
    const contents = signedOut ? { signedOut: true } : { token, user, pinGrant };
    await sessionReady;
    if (generation !== sessionGeneration) return false;
    sessionClock = Math.max(Date.now(), sessionClock + 1, (currentSession?.savedAt ?? 0) + 1);
    currentSession = { savedAt: sessionClock, ...contents };
    const primary = writeJson(sessionKey, currentSession);
    mirrorLegacySignOut(localStorage, serverId, currentSession, SESSION_RECORD_KEY);
    const backup = await sessionStore.write(currentSession);
    sessionStorageFailed = !primary && !backup;
    return !sessionStorageFailed;
  }

  async function persistSession(payload) {
    const generation = sessionGeneration;
    const attempt = loginAttempt;
    await selectOwner(payload.user?.userId ?? null, generation);
    if (generation !== sessionGeneration || attempt !== loginAttempt || dataOwner !== payload.user?.userId || disposed) throw Object.assign(new Error('stale_session'), { stale: true });
    token = payload.token;
    endedCode = null;
    user = accountWithIdentity(payload.user);
    syncNativeAccountScope();
    if (payload.pinGrant) keepGrant(payload.pinGrant);
    // A successful, server-issued session proves this account is ACTIVE.
    // Old revisions could cache an incorrect DELETED tombstone for another
    // account. Repair that derived mirror without clearing unsent local edits.
    const cachedAccount = mirror.accounts?.[user?.userId];
    if (cachedAccount && (cachedAccount.lifecycle === 'DELETED' || cachedAccount.lifecycle === 'PENDING_DELETE' || cachedAccount.deleted_at)) {
      // Keep the other social tables and their revision cursor intact.
      // Clearing the entire mirror here made friends, Majlis and feed vanish
      // immediately after a valid account session was issued.
      mirror.accounts[user.userId] = { ...cachedAccount, lifecycle: 'ACTIVE', deleted_at: null };
      persistMirror();
      queueMicrotask(() => void pull());
    }
    refreshOverlay();
    sessionGeneration += 1;
    // Failure to cache an already-issued session is a local storage failure,
    // not a network failure. Keep both the current session and existing data.
    await saveSessionRecord();
  }

  async function refreshSession() {
    if (localMode) return null;
    await recovered;
    if (!user?.userId) {
      const error = new Error('unauthorized');
      error.status = 401;
      throw error;
    }
    const refreshUserId = user.userId;
    const refreshGeneration = sessionGeneration;
    // Single-flight mutex: concurrent 401s after 15m token expiry share ONE
    // /v1/session call instead of racing and wiping each other's token/pinGrant.
    if (refreshInFlight && refreshInFlight.userId === refreshUserId && refreshInFlight.generation === refreshGeneration) {
      return refreshInFlight.promise;
    }
    const promise = (async () => {
      try {
        await pinGrantVaultReady;
        let payload;
        try {
          payload = await sessionPayload(refreshUserId);
        } catch (firstError) {
          if (firstError?.code === 'pin_required' && sessionGeneration === refreshGeneration && user?.userId === refreshUserId) {
            const recoveredGrant = await Promise.resolve(nativeVerification()?.getPinGrant?.({ scope: currentAccountScope() })).catch(() => null);
            if (recoveredGrant?.grant && recoveredGrant.grant !== pinGrant && sessionGeneration === refreshGeneration && user?.userId === refreshUserId) {
              pinGrant = recoveredGrant.grant;
              payload = await sessionPayload(refreshUserId);
            } else {
              throw firstError;
            }
          } else {
            throw firstError;
          }
        }
        // Never let an old refresh replace the credentials of a switched account.
        if (sessionGeneration !== refreshGeneration || user?.userId !== refreshUserId) {
          throw Object.assign(new Error('stale_session'), { stale: true });
        }
        await persistSession(payload);
        emit(['session']);
        return payload;
      } catch (error) {
        if (error?.stale || sessionGeneration !== refreshGeneration || user?.userId !== refreshUserId) {
          throw Object.assign(new Error('stale_session'), { stale: true });
        }
        // انقطاع أو عطل خادم أو 426 تحديث ليس إلغاء اعتماد. إبقاء التوكن وpinGrant
        // يمنع تسجيل الخروج التلقائي وتكرار طلب PIN عند أي تعثر عابر.
        if (classifyFailure(error?.status ?? 0) === 'retry' || !SESSION_ENDING_CODES.has(error?.code)) {
          throw error;
        }
        token = null;
        endedCode = error.code;
        if (error?.code === 'membership_ended') noteMembershipEnded();
        // PIN أُضيف من جهاز آخر أو الإذن انتهى: الحساب يُقفل بدل أن يُطرد
        if (error?.code === 'pin_required' && user) {
          keepGrant(null);
          user = { ...user, pinDigits: error.digits ?? user.pinDigits ?? 4 };
        }
        await saveSessionRecord();
        emit(['session']);
        throw error;
      }
    })();
    refreshInFlight = { userId: refreshUserId, generation: refreshGeneration, promise };
    try {
      return await promise;
    } finally {
      if (refreshInFlight?.promise === promise) refreshInFlight = null;
    }
  }

  /**
   * المالك أنهى عضوية هذا الحساب. يُعلَّم مرة، فتعرض الواجهة «الخروج الآمن» وتحفظ نسخة Passport من المرآة المحلية
   * (لا تحتاج الشبكة) قبل أي خروج. البيانات المحلية لا تُمس.
   */
  let membershipEnded = false;
  /** القرار الصريح الذي أنهى الجلسة: يُقال لصاحبها في حالة المزامنة بدل «تعذّر الاتصال». */
  let endedCode = null;
  function noteMembershipEnded() {
    if (membershipEnded || !user?.userId) return;
    membershipEnded = true;
    emit(['accounts', 'session']);
  }

  async function request(path, options = {}, allowRefresh = true) {
    if (localMode) return null;
    if (!options.signal && (path === '/v1/ops' || path.startsWith('/v1/sync?'))) {
      return withSyncDeadline((signal) => request(path, { ...options, signal }, allowRefresh));
    }
    // Tie every response to the account and session that initiated the request.
    // A delayed 410 from a deleted account must never tombstone the next account
    // if the user switched profiles while the fetch was in flight.
    const requestUserId = user?.userId ?? null;
    const requestToken = token;
    const requestGeneration = sessionGeneration;
    const headers = { ...(options.headers ?? {}) };
    if (requestToken) headers.authorization = `Bearer ${requestToken}`;
    if (options.body) headers['content-type'] = 'application/json';
    const response = await serverFetch(baseUrl, path, {
      ...options,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (response.status === 426) {
      const body = await response.clone().json().catch(() => null);
      if (body?.error === 'update_required') dispatchUpgradeRequired(body);
      const error = new Error('update_required');
      error.status = 426;
      error.code = 'update_required';
      error.translationError = 'update_required';
      throw error;
    }

    if (response.status === 401) {
      if (requestGeneration !== sessionGeneration || user?.userId !== requestUserId || token !== requestToken) {
        // Another concurrent request already refreshed the session cleanly: retry once with the fresh token.
        if (allowRefresh && user?.userId === requestUserId && token && token !== requestToken) {
          return request(path, options, false);
        }
        throw Object.assign(new Error('stale_session'), { stale: true });
      }
      if (allowRefresh && user?.userId) {
        try {
          await refreshSession();
          return request(path, options, false);
        } catch (error) {
          // الفشل العابر في التجديد يستحق تراجع النقل، لا تحويله إلى رفض هوية.
          if (classifyFailure(error?.status ?? 0) === 'retry' || !SESSION_ENDING_CODES.has(error?.code)) throw error;
          // قرار صريح: refreshSession طوى الجلسة.
        }
      }
      // رفض بعد تجديد ناجح قبل لحظات ليس قرارًا على أحد: يُعاد في الدورة التالية والجلسة باقية
      const error = new Error('unauthorized');
      error.status = 401;
      throw error;
    }

    if (response.status === 410 &&
        requestUserId &&
        user?.userId === requestUserId &&
        token === requestToken &&
        sessionGeneration === requestGeneration &&
        !deletingHere) {
      // 410 alone means "Gone", not necessarily "account deleted". Only a
      // definitive tombstone for THIS unchanged session may log out its owner.
      const body = await response.clone().json().catch(() => null);
      if (body?.error === 'membership_ended') noteMembershipEnded();
      if (body?.error === 'account_deleted' && body?.state === 'DELETED') {
        mirror.accounts = {
          ...(mirror.accounts ?? {}),
          [requestUserId]: {
            ...(mirror.accounts?.[requestUserId] ?? { user_id: requestUserId }),
            lifecycle: 'DELETED',
          },
        };
        valuesCache = new Map();
        emit(['accounts']);
      }
    }
    if (!response.ok) {
      const error = new Error(`http_${response.status}`);
      error.status = response.status;
      // B10: الخيط إلى سطر السجلّ عند الخادم. يُحمل على الخطأ فيصل إلى
      // `lastError` ومنه إلى البلاغ، بدل أن يبقى البلاغ يقول «ما اشتغل».
      error.correlationId = response.headers.get('x-correlation-id') ?? null;
      // رمز الخادم (`weekly_limit`، `translation_locked`…): الترجمة تعرض سببه بدل «http_429»
      error.translationError = await response
        .json()
        .then((b) => (typeof b?.error === 'string' ? b.error : null))
        .catch(() => null);
      throw error;
    }
    if (options.raw) return response;
    return response.status === 204 ? null : response.json();
  }

  // ───────────────────────── الجلسة ─────────────────────────

  async function pairDevice(pairingToken) {
    const response = await serverFetch(baseUrl, `/v1/device/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pairingToken, ...(await deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl)) }),
    });
    if (!response.ok) throw new Error(`pair_${response.status}`);
    return response.json();
  }

  async function consumePairingUrl(value) {
    const url = new URL(value);
    const pairingToken = url.searchParams.get('pair');
    if (!pairingToken) return false;
    await pairDevice(pairingToken);
    return true;
  }

  // Moved to sync/session.js (6 declarations; 9 stateful statements stay here in order). Created lazily.
  var syncSessionSection$;
  function syncSessionSection() {
    return (syncSessionSection$ ??= createSyncSession({
      get consumePairingUrl() { return consumePairingUrl; },
      get mirror() { return mirror; }, set mirror(v) { mirror = v; },
      get cursor() { return cursor; }, set cursor(v) { cursor = v; },
      get landing() { return landing; }, set landing(v) { landing = v; },
      get valuesCache() { return valuesCache; }, set valuesCache(v) { valuesCache = v; },
      get writeLocalCache() { return writeLocalCache; },
      get CURSOR_KEY() { return CURSOR_KEY; },
      get persistMirror() { return persistMirror; },
      get auditingMirror() { return auditingMirror; }, set auditingMirror(v) { auditingMirror = v; },
      get auditCompletion() { return auditCompletion; }, set auditCompletion(v) { auditCompletion = v; },
      get user() { return user; },
      get token() { return token; },
      get dataOwner() { return dataOwner; },
      get disposed() { return disposed; },
      get nextAuditAttemptAt() { return nextAuditAttemptAt; }, set nextAuditAttemptAt(v) { nextAuditAttemptAt = v; },
      get lastAudit() { return lastAudit; }, set lastAudit(v) { lastAudit = v; },
      get MIRROR_AUDIT_INTERVAL_MS() { return MIRROR_AUDIT_INTERVAL_MS; },
      get completeAudit() { return completeAudit; }, set completeAudit(v) { completeAudit = v; },
      get emit() { return emit; },
      get sessionGeneration() { return sessionGeneration; },
      get MAX_MIRROR_AUDIT_PAGES() { return MAX_MIRROR_AUDIT_PAGES; },
      get request() { return request; },
      get KEYS() { return KEYS; },
      get commitMirror() { return commitMirror; },
      get refreshOverlay() { return refreshOverlay; },
      get writeJson() { return writeJson; },
      get MIRROR_AUDIT_KEY() { return MIRROR_AUDIT_KEY; },
      get lastSyncAt() { return lastSyncAt; }, set lastSyncAt(v) { lastSyncAt = v; },
      get lastError() { return lastError; }, set lastError(v) { lastError = v; },
      get auditFailure() { return auditFailure; }, set auditFailure(v) { auditFailure = v; },
      get pull() { return pull; },
      get auditRetry() { return auditRetry; },
      get tablesWhole() { return tablesWhole; },
      get noteTables() { return noteTables; },
    }));
  }
  function auditMirror() { return syncSessionSection().auditMirror.apply(this, arguments); }
  function consumePairingFromUrl() { return syncSessionSection().consumePairingFromUrl.apply(this, arguments); }
  function dropAccountRows() { return syncSessionSection().dropAccountRows.apply(this, arguments); }
  function gone() { return syncSessionSection().gone.apply(this, arguments); }

  async function attachNativeLinkBridge(appPlugin) {
    if (
      !appPlugin ||
      typeof appPlugin.getLaunchUrl !== 'function' ||
      typeof appPlugin.addListener !== 'function'
    ) {
      return null;
    }

    // سجّل المستمع أولًا كي لا نفقد رابطًا يصل أثناء الإقلاع.
    const listener = await appPlugin.addListener('appUrlOpen', (event) => {
      if (typeof event?.url !== 'string') return;
      void consumePairingUrl(event.url).catch(() => {
        // رابط قديم/منتهي لا يقتل التطبيق. الدخول سيكشف إن كان الجهاز يحتاج pairing جديدًا.
      });
    });

    try {
      const launched = await appPlugin.getLaunchUrl();
      if (typeof launched?.url === 'string') {
        await consumePairingUrl(launched.url);
      }
    } catch {
      // cold-start pairing مساعد للإقلاع، وليس شرطًا لبناء واجهة التطبيق.
    }

    return listener;
  }

  /** قائمة أعضاء خادم مُهيأ ليست عامة: الجلسة أو رمز عضوية هذا الجهاز في هذا الخادم. */
  function rosterHeaders() {
    if (token) return { authorization: `Bearer ${token}` };
    const member = serverId ? getSavedServer(serverId) : null;
    const deviceId = storedDeviceIdFor(serverId);
    return member?.memberToken && deviceId ? { 'x-vantara-server-member': `${deviceId}:${member.memberToken}` } : {};
  }

  /** قائمة الحسابات للشاشة الأولى. بلا توكن: تُطلب بعد pairing إن وُجد. */
  async function accounts() {
    await consumePairingFromUrl();
    const read = () => serverFetch(baseUrl, `/v1/accounts`, { headers: { ...rosterHeaders() } });
    let response = await read();
    // جلسة انتهت مدتها أو رمز عضوية استُبدل ولم يصل بديله: الجهاز ما زال داخل الخادم، فيُجدَّد ما معه ويُعاد السؤال
    if (response.status === 401 && token && user?.userId) {
      const renewed = await refreshSession().then(() => true, () => false);
      if (renewed || !token) response = await read();
    }
    if (response.status === 401 && getSavedServer(serverId)) {
      const memberToken = await recoverMemberToken();
      response = await serverFetch(baseUrl, `/v1/accounts`, { headers: { 'x-vantara-server-member': `${storedDeviceIdFor(serverId)}:${memberToken}` } });
    }
    if (response.status === 426) {
      const body = await response.clone().json().catch(() => null);
      if (body?.error === 'update_required') dispatchUpgradeRequired(body);
      throw Object.assign(new Error('update_required'), { status: 426, code: 'update_required' });
    }
    if (!response.ok) throw new Error(`http_${response.status}`);
    const body = await response.json();
    accountsLimit = Number(body.limit) || 10;
    return (body.content ?? []).map(accountWithIdentity);
  }

  /**
   * A cached tombstone is not proof of deletion. Check the active account list
   * first, then require an explicit server DELETED response for this exact
   * authenticated account before the UI signs out or tells the user it is gone.
   * Network errors must never clear a session, offline queue or PIN grant.
   */
  async function verifyDeletedAccount() {
    const checkedUserId = user?.userId;
    const checkedToken = token;
    const checkedGeneration = sessionGeneration;
    if (!checkedUserId || !checkedToken) return 'unknown';
    const stillCurrent = () => user?.userId === checkedUserId && token === checkedToken && sessionGeneration === checkedGeneration;
    try {
      const response = await serverFetch(baseUrl, `/v1/accounts`, { cache: 'no-store', headers: { authorization: `Bearer ${checkedToken}` } });
      if (!response.ok) return 'unknown';
      const body = await response.json();
      if (!Array.isArray(body?.content) || !stillCurrent()) return 'unknown';
      if (body.content.some((account) => account?.userId === checkedUserId)) {
        // The server says ACTIVE; throw away only the derived cached mirror.
        // Re-fetch it from revision zero while preserving the durable queue.
        const cached = mirror.accounts?.[checkedUserId];
        if (cached) {
          mirror.accounts[checkedUserId] = { ...cached, lifecycle: 'ACTIVE', deleted_at: null };
          refreshOverlay(['accounts']);
          persistMirror();
        }
        emit(['accounts']);
        queueMicrotask(() => void pull());
        return 'active';
      }
      // An absent account may also be PENDING_DELETE. The public list alone is
      // insufficient to assert permanent deletion or discard local writes.
      const probe = await serverFetch(baseUrl, `/v1/pulse`, {
        headers: { authorization: `Bearer ${checkedToken}` },
        cache: 'no-store',
      });
      const result = await probe.json().catch(() => null);
      return stillCurrent() && probe.status === 410 && result?.error === 'account_deleted' && result?.state === 'DELETED'
        ? 'deleted'
        : 'unknown';
    } catch {
      return 'unknown';
    }
  }

  /** اختيار الحساب هو الدخول، وإثبات الجهاز جزء من إصدار الجلسة. */
  async function signIn(userId, { pin, password, resetKey, forgotPin = false } = {}) {
    const attempt = ++loginAttempt;
    await recovered;
    const generation = sessionGeneration;
    const current = () => attempt === loginAttempt && generation === sessionGeneration && !disposed;
    const stale = () => Object.assign(new Error('stale_session'), { stale: true });
    const previousId = user?.userId ?? null;
    // إذن PIN يخص حسابه: الدخول لحساب آخر يبدأ بلا إذن
    if (previousId !== userId) {
      membershipEnded = false;
      keepGrant(null);
      if (previousId) await saveSessionRecord();
    }
    const extra = {
      ...(resetKey !== undefined ? { pinResetKey: resetKey } : {}),
      // نسي الرمز: كلمة المرور تدخله ويُزال الرمز، فيُطلب رمز جديد بعد الدخول (pinCleared)
      ...(forgotPin ? { forgotPin: true } : {}),
      ...(pin !== undefined ? { pin } : {}),
      ...(password !== undefined ? { password } : {}),
    };
    let payload;
    try {
      // «نسيت الرقم»: مفتاح المالك بدل الـPIN (يُستهلك في الخادم ويُزال الـPIN)
      payload = await sessionPayload(userId, extra);
    } catch (error) {
      // جهاز غير موثوق (تثبيت نظيف أو جهاز جديد) يُقبل في الخادم بطلب انضمام، ثم يدخل صاحبه حسابه برمزه
      // أو برمز استعادة من صديق موثوق. لا استعادة بمعرّف الجهاز وحده.
      if (!current()) throw stale();
      throw error;
    }
    if (!current()) throw stale();
    await persistSession(payload);
    if (attempt !== loginAttempt || sessionGeneration !== generation + 1 || !token || user?.userId !== userId) throw stale();
    // أُزيل الـPIN بمفتاح المالك: الواجهة تطلب رقمًا جديدًا بعد الدخول (app.js)
    if (payload?.pinCleared) {
      try { sessionStorage.setItem('vantara.pinCleared', userId); } catch { /* لا يمنع الدخول */ }
    }
    emit(['session']);
    return user;
  }
  // ‹2› sync/session.js: declarations that were here moved with the section above

  function signOut() {
    const checkpoint = checkpointOwner();
    loginAttempt += 1;
    keepGrant(null);
    sessionGeneration += 1;
    token = null;
    user = null;
    syncNativeAccountScope({ force: true });
    // Explicit logout invalidates credentials only. Removing the larger old
    // record also reserves room for its small tombstone under string quota.
    localStorage.removeItem(sessionKey);
    clearLegacySession(localStorage, serverId);
    // شاهد الخروج يُكتب هنا فورًا، قبل أي انتظار: أحدث تاريخًا من النسخة الاحتياطية فلا تُرجع الحساب
    let tombstone = false;
    if (!localMode) {
      sessionClock = Math.max(Date.now(), sessionClock + 1, (currentSession?.savedAt ?? 0) + 1);
      currentSession = { savedAt: sessionClock, signedOut: true };
      tombstone = writeJson(sessionKey, currentSession);
      mirrorLegacySignOut(localStorage, serverId, currentSession, SESSION_RECORD_KEY);
    }
    detachData(null);
    emit(['session']);
    const durable = Promise.all([checkpoint, saveSessionRecord(true)]).then(([, saved]) => saved);
    if (!tombstone) return durable;
    // قاعدة المتصفح قد تعلق بلا رد (ويندوز): الخروج محفوظ، فلا يبقى الزر بلا أثر
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(true), SIGN_OUT_WAIT_MS);
      durable.then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }

  async function logoutDevice() {
    // الإلغاء البعيد هو العملية الأمنية. إذا فشل لا نمسح الدليل المحلي ولا
    // ندّعي نجاح logout؛ يستطيع المستخدم إعادة المحاولة أو اختيار signOut محليًا.
    if (token) await request('/v1/device/logout', { method: 'POST' }, false);
    try { localStorage.removeItem(deviceCredentialKeyFor(serverId)); } catch {}
    abandonRotation(originOf(baseUrl));
    await sessionStore.clearDevice?.().catch(() => {});
    await signOut();
  }

  async function logoutAll() {
    if (token) await request('/v1/device/logout-all', { method: 'POST' }, false);
    try { localStorage.removeItem(deviceCredentialKeyFor(serverId)); } catch {}
    abandonRotation(originOf(baseUrl));
    await sessionStore.clearDevice?.().catch(() => {});
    await signOut();
  }
  // ‹3› sync/session.js: declarations that were here moved with the section above

  // ───────────────────────── السحب ─────────────────────────

  /**
   * يسحب الفروقات ويطبّقها.
   *
   * التطبيق أولًا ثم الـcursor: العكس يفقد دفعة عند سقوط الشبكة. و`more`
   * تعني دفعة مقطوعة عند السقف، فنُكمل فورًا بلا انتظار الدورة القادمة.
   */
  async function pull() {
    if (localMode) return;
    await recovered;
    if (!token || disposed || dataOwner !== user?.userId) return;
    if (pulling) {
      pullAgain = true;
      // `await sync.pull()` يعني «سحبًا بدأ بعد ندائي»: كان يرجع فورًا فيكمل المنادي قبل أن يرى ما طلبه
      // (إنهاء العضوية، صفوف الاستعادة) إن صادف سحبًا خلفيًا جاريًا
      if (!pullNext) {
        let resolve;
        pullNext = { promise: new Promise((r) => { resolve = r; }), resolve };
      }
      return pullNext.promise;
    }
    pulling = true;
    const generation = sessionGeneration;
    const pullUserId = user?.userId ?? null;
    let skippedInitialZero = false;
    if (cursor === 0 && !Object.keys(mirror).length) pullingEverything = true;
    try {
      // كل مسارات النداء تستخدم `void pull()`، فرفضٌ بلا معالجة كان يصبح
      // unhandled rejection: لا يظهر للمستخدم، ولا يُسجّل في صحة المزامنة
      for (let round = 0; round < MAX_PULL_ROUNDS; round += 1) {
        const continuation = cursor === 0 && skippedInitialZero ? '&afterZero=1' : '';
        const asked = mirror;
        const payload = await request(`/v1/sync?since=${cursor}${continuation}`);
        if (!payload) break;
        // المراجعة الكاملة أبدلت المرآة ومؤشرها أثناء الطلب: ردّه من مؤشر آخر، وقبوله كان يقفز فوق ما بينهما فيضيع من هذا الجهاز
        if (mirror !== asked) { pullAgain = true; break; }

        // رد بدأ تحت حساب/جلسة أقدم لا يملك حق لمس مرآة الحساب الحالي.
        if (generation !== sessionGeneration || dataOwner !== pullUserId || pullUserId !== (user?.userId ?? null)) {
          pullAgain = true;
          break;
        }

        if (payload.reset) {
          // عدّاد الخادم رجع (استعادة نسخة احتياطية): نُعيد بناء المرآة، ولا
          // نمسّ الطابور — كتاباتنا غير المرسلة ليست جزءًا مما استُعيد
          // Stage a complete replacement while the previous offline copy stays
          // readable. A server restore never authorizes clearing local data.
          await auditMirror({ force: true, serverRestored: true });
          break;
        }

        // ما يدعمه الخادم من عمليات جديدة (position.set…): لا تُرسل عملية لخادم أقدم فيعزلها وتضيع
        noteFeatures(payload.features);
        const touched = [];
        // شاهد قبر وصل: كل صف في المرآة يخص ذلك الـUUID يُمسح هنا أيضًا، فلا
        // يبقى على هذا الجهاز ما مُسح من الخادم (الخادم يمسح ولا يرسل «حُذف»)
        for (const account of payload.changes?.accounts ?? []) {
          if (account?.lifecycle === 'DELETED' && account.user_id && account.user_id !== pullUserId) {
            touched.push(...dropAccountRows(account.user_id));
          }
        }
        for (const [table, rows] of Object.entries(payload.changes ?? {})) {
          const keyOf = KEYS[table];
          if (!keyOf || !Array.isArray(rows) || rows.length === 0) continue;
          const bucket = (mirror[table === 'public_work_views' ? 'work_views' : table] ??= {});
          for (const row of rows) bucket[keyOf(row)] = row;
          touched.push(table === 'public_work_views' ? 'work_views' : table);
        }
        for (const privacy of Object.values(mirror.view_privacy ?? {})) {
          if (privacy?.visible !== 0 || privacy.user_id === pullUserId) continue;
          let purged = false;
          for (const [key, row] of Object.entries(mirror.work_views ?? {})) {
            if (row.user_id !== privacy.user_id) continue;
            delete mirror.work_views[key];
            purged = true;
          }
          if (purged) touched.push('work_views');
        }
        // سحب البيانات التي أصبحت خاصة من مرآة جهاز الصديق دون حذف بيانات صاحب الحساب أبدًا (BE-10)
        for (const ps of Object.values(mirror.privacy_state ?? {})) {
          const targetId = ps?.user_id;
          if (!targetId || targetId === pullUserId) continue;
          const allOff = Number(ps.private_all ?? 0) !== 0;
          const allowFav = !allOff && Number(ps.share_favorites ?? 1) !== 0 && Number(ps.share_collections ?? 1) !== 0;
          const allowLater = !allOff && Number(ps.share_read_later ?? 1) !== 0 && Number(ps.share_collections ?? 1) !== 0;
          const allowTop = !allOff && Number(ps.share_top ?? 1) !== 0;
          const allowOtherCol = !allOff && Number(ps.share_collections ?? 1) !== 0;
          const allowLib = !allOff && Number(ps.share_library ?? 1) !== 0;
          const allowComp = !allOff && Number(ps.share_completions ?? 1) !== 0 && Number(ps.share_activity ?? 1) !== 0;
          const allowAct = !allOff && Number(ps.share_activity ?? 1) !== 0;
          const allowViews = !allOff && Number(ps.show_recent_views ?? 1) !== 0;

          if (!allowFav || !allowLater || !allowTop || !allowOtherCol) {
            let purged = false;
            for (const [key, row] of Object.entries(mirror.collections ?? {})) {
              if (row?.user_id !== targetId) continue;
              const k = row.kind;
              const allowed = k === 'favorite' ? allowFav : k === 'read_later' ? allowLater : k === 'top' ? allowTop : allowOtherCol;
              if (!allowed) { delete mirror.collections[key]; purged = true; }
            }
            if (purged) touched.push('collections');
          }
          if (!allowLib) {
            let purged = false;
            for (const [key, row] of Object.entries(mirror.library ?? {})) {
              if (row?.user_id !== targetId) continue;
              delete mirror.library[key];
              purged = true;
            }
            if (purged) touched.push('library');
          }
          if (!allowComp) {
            let purged = false;
            for (const [key, row] of Object.entries(mirror.completions ?? {})) {
              if (row?.user_id !== targetId) continue;
              delete mirror.completions[key];
              purged = true;
            }
            if (purged) touched.push('completions');
          }
          if (!allowAct) {
            let purgedRatings = false;
            for (const [key, row] of Object.entries(mirror.ratings ?? {})) {
              if (row?.user_id !== targetId) continue;
              delete mirror.ratings[key];
              purgedRatings = true;
            }
            if (purgedRatings) touched.push('ratings');
          }
          // الفعل يتبع القسم الذي وقع فيه، كما يفعل الخادم (activityShared)
          const allowVerb = { LIBRARY_ADD: allowLib, FAVORITED: allowFav, CHAPTER_DONE: allowComp, EPISODE_DONE: allowComp };
          let purgedAct = false;
          for (const [key, row] of Object.entries(mirror.activity ?? {})) {
            if (row?.actor_id !== targetId || (allowAct && (allowVerb[row.verb] ?? true))) continue;
            delete mirror.activity[key];
            purgedAct = true;
          }
          if (purgedAct) touched.push('activity');
          if (!allowViews) {
            let purged = false;
            for (const [key, row] of Object.entries(mirror.work_views ?? {})) {
              if (row?.user_id !== targetId) continue;
              delete mirror.work_views[key];
              purged = true;
            }
            if (purged) touched.push('work_views');
          }
        }

        const nextCursor = Number(payload.cursor ?? cursor) || cursor;
        // جولة بلا صفوف لا تُعيد حفظ المرآة كاملة (SY1: ثلاث كتابات كاملة على الخيط الرئيسي كل 60 ث وبعد كل إرسال).
        // المؤشر يتقدم في الذاكرة فقط: لا شيء وصل ليضيع، وبعد إعادة الفتح يُسحب من المؤشر المحفوظ فيرجع الفراغ نفسه.
        // القاعدة باقية: ما وصل يُحفظ قبل أن يتقدم المؤشر المحفوظ، وفشل الحفظ يوقف السحب (mirror_storage_full).
        if (touched.length && !await commitMirror(mirror, nextCursor)) { valuesCache = new Map(); throw new Error('mirror_storage_full'); }
        if (generation !== sessionGeneration || dataOwner !== pullUserId || pullUserId !== (user?.userId ?? null)) break;
        if (mirror !== asked) { pullAgain = true; break; }
        if (payload.more && nextCursor === 0) {
          if (skippedInitialZero) throw new Error('mirror_delta_stalled_zero');
          skippedInitialZero = true;
        } else {
          skippedInitialZero = false;
        }
        cursor = nextCursor;
        // ما لم يُرسل بعد، وما أُقرّ ولم يصل بعد، يبقى ظاهرًا فوق ما وصل:
        // سحبٌ أسبق من الكتابة لا يُرجع القلب ولا نقطة الإشعار
        const landed = landing.length;
        if (landed) landing = landing.filter((l) => l.rev > cursor);
        // سحب فارغ لم يبدّل شيئًا: ما بُني يبقى
        if (touched.length || landing.length !== landed) refreshOverlay(touched);
        writeLocalCache(CURSOR_KEY, cursor);
        if (touched.length > 0) emit(touched);
        lastSyncAt = Date.now();
        writeJson('vantara.lastSync', lastSyncAt);
        if (!payload.more) {
          backlog = false;
          if (pullingEverything && mirror.accounts?.[pullUserId]?.lifecycle === 'ACTIVE') {
            noteTables();
            lastAudit = { userId: pullUserId, at: Date.now() };
            persistMirror();
          }
          pullingEverything = false;
          break;
        }
        // الجولة الأخيرة وما زال هناك مزيد: نخرج بالسقف، لكن لا نُعلنها
        // مزامنة تامّة، ونعود فورًا بدل انتظار الدورة التالية.
        if (round === MAX_PULL_ROUNDS - 1) {
          backlog = true;
          emit(['sync']);
          setTimeout(() => void pull(), 0);
        }
      }
      lastError = null;
      // The old one-shot 'vantara.resync.accounts' flag allowed a broken local
      // mirror to stay empty forever. Verify the FULL server state periodically,
      // and immediately whenever even the owner's account row is missing.
      if (!backlog) void auditMirror();
    } catch (error) {
      if (generation !== sessionGeneration || dataOwner !== pullUserId || pullUserId !== user?.userId) return;
      lastError = { status: error?.status ?? 0, at: Date.now(), correlationId: error?.correlationId ?? null, code: error?.message === 'mirror_storage_full' ? 'mirror_storage_full' : null };
      if (error?.message === 'mirror_storage_full') auditFailure = 'mirror_storage_full';
      emit(['sync']);
    } finally {
      pulling = false;
      if (pullAgain) {
        pullAgain = false;
        const waiting = pullNext;
        pullNext = null;
        queueMicrotask(() => { void pull().finally(() => waiting?.resolve()); });
      }
    }
  }

  // ───────────────────────── الكتابة ─────────────────────────

  /**
   * يسجّل عملية ويرسلها.
   *
   * الـop_id يُولَّد مرة واحدة هنا ويبقى ثابتًا عبر كل إعادة إرسال — هذا ما
   * يمنع احتساب الفصل مرتين بعد انقطاع.
   */
  function enqueue(kind, payload = {}, { opId = crypto.randomUUID(), requireDurable = false } = {}) {
    if (user?.userId && dataOwner !== user.userId) throw Object.assign(new Error('stale_session'), { stale: true });
    adoptOtherWindow();
    const existing = queue.find((op) => op.opId === opId);
    if (existing) {
      if (requireDurable && !writeDurableQueue(queue)) {
        durable = false;
        throw new Error('تعذّر حفظ العملية محليًا');
      }
      persistQueue(requireDurable);
      schedulePush();
      return opId;
    }
    const op = { opId, kind, payload, at: Date.now() };
    if (requireDurable) {
      // Strict operations are private candidates until the synchronous durable commit.
      // A failed save must not publish an optimistic choice or queue it for later backup/upload.
      let candidate = [...queue, op];
      let candidateOverflowing = overflowing;
      if (candidate.length > MAX_QUEUE) {
        const trimmed = trimQueue(candidate, MAX_QUEUE);
        candidate = trimmed.ops;
        candidateOverflowing = trimmed.overflowing;
      }
      if (candidate.length > HARD_QUEUE_LIMIT || !candidate.some(entry => entry.opId === opId)) throw queueFull();
      if (!writeDurableQueue(candidate)) {
        durable = false;
        throw new Error('تعذّر حفظ العملية محليًا');
      }
      queue = candidate;
      overflowing = candidateOverflowing;
      pruneAttempts();
      persistQueue(true);
    } else {
      let next = [...queue, op];
      let nextOverflowing = overflowing;
      if (next.length > MAX_QUEUE) {
        const trimmed = trimQueue(next, MAX_QUEUE);
        next = trimmed.ops;
        nextOverflowing = trimmed.overflowing;
      }
      if (next.length > HARD_QUEUE_LIMIT) throw queueFull();
      queue = next;
      overflowing = nextOverflowing;
      pruneAttempts();
      persistQueue();
    }
    // الأثر يظهر الآن لا بعد الرحلة: القلب والنقطة والتفاعل يتغيرون تحت الإصبع
    const touched = new Set();
    try {
      for (const change of PROJECTIONS[kind]?.(op, (t, k) => overlay[t]?.[k] ?? mirror[t]?.[k] ?? null, user?.userId, mirror) ?? []) {
        touched.add(change.table);
      }
    } catch {
      // إسقاطٌ معطوب لا يمنع الكتابة نفسها
    }
    if (touched.size) emit([...touched]);
    schedulePush();
    return op.opId;
  }

  // Moved to sync/write.js (3 declarations; 4 stateful statements stay here in order). Created lazily.
  var syncWriteSection$;
  function syncWriteSection() {
    return (syncWriteSection$ ??= createSyncWrite({
      get pushTimer() { return pushTimer; }, set pushTimer(v) { pushTimer = v; },
      get disposed() { return disposed; },
      get push() { return push; },
    }));
  }
  function schedulePush() { return syncWriteSection().schedulePush.apply(this, arguments); }

  /**
   * يرسل الطابور.
   *
   * `force` يتجاوز التراجع: عودة الاتصال أو ضغط المستخدم على «مزامنة الآن»
   * سببان يستحقان محاولة فورية، بينما الدورة الزمنية تحترم التراجع.
   */
  /**
   * الحساب المحلي لا خادم له يقرّ عملياته: كانت تبقى في الطابور للأبد، والطابور سقفه MAX_QUEUE فتُحذف أقدم البيانات
   * بصمت (حساب محلي أضاف 600 عمل احتفظ بـ500). هنا «الإقرار» المحلي: العمليات تُطوى في المرآة بنفس إسقاطاتها
   * (optimistic.js)، وتُحفظ المرآة في مخزن الحساب، وبعد نجاح الحفظ فقط تخرج من الطابور. فشل الحفظ يُبقيها كما هي.
   */
  let localCommit = null;
  function commitLocal() {
    if (!localMode || !dataOwner || !user?.userId || queue.length === 0) return Promise.resolve(true);
    if (localCommit) return localCommit;
    localCommit = (async () => {
      // ما له إسقاط محلي يُطوى في المرآة، والعمليات السحابية المؤقتة البحتة فقط تُصرف في الوضع المحلي؛
      // أما أي عملية أخرى غير مسقطة فتبقى محفوظة في الطابور دون حذف بيانات المستخدم.
      const EPHEMERAL_CLOUD_ONLY = new Set(['presence.ping', 'presence.clear', 'majlis.read', 'progress.confirm', 'activity.add', 'activity.delivered', 'activity.seen', 'work.cover.repair']);
      const folding = queue.filter((op) => PROJECTIONS[op.kind]);
      const processedIds = new Set(
        queue.filter((op) => PROJECTIONS[op.kind] || EPHEMERAL_CLOUD_ONLY.has(op.kind)).map((op) => op.opId),
      );
      if (!processedIds.size) return true;
      const generation = sessionGeneration;
      const changes = folding.length ? projectQueue(folding, mirror, user.userId) : {};
      const next = { ...mirror };
      for (const [table, rowsByKey] of Object.entries(changes)) next[table] = { ...(mirror[table] ?? {}), ...rowsByKey };
      const saved = await storeCopy('snapshot', { mirror: next, cursor, auditedAt: null, folded: [...processedIds] }, dataOwner, { immutable: true }).catch(() => false);
      if (!saved || disposed || generation !== sessionGeneration) return false;
      mirror = next;
      queue = queue.filter((op) => !processedIds.has(op.opId));
      pruneAttempts();
      persistQueue(false, Object.keys(changes));
      if (Object.keys(changes).length) emit(Object.keys(changes));
      return true;
    })().finally(() => { localCommit = null; });
    return localCommit;
  }

  async function push({ force = false } = {}) {
    if (localMode) { await commitLocal(); return; }
    await recovered;
    adoptOtherWindow();
    if (!token || queue.length === 0 || dataOwner !== user?.userId) return;
    if (pushing) {
      // طلب أثناء إرسال جارٍ لا يُهمل: الدفعة الحالية قد لا تحمل آخر عملية
      pushAgain = true;
      await new Promise(resolve => pushWaiters.push(resolve));
      return push({ force });
    }
    if (!force && Date.now() < nextPushAt) return;
    if (!force && typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const pushOwner = user?.userId;
    // A same-account token renewal may advance sessionGeneration mid-request.
    // An explicit login/unlock/logout still invalidates the old queue attempt.
    const attemptAtStart = loginAttempt;
    const ownsQueue = () => !disposed && dataOwner === pushOwner && user?.userId === pushOwner && loginAttempt === attemptAtStart;

    // رد 200 ليس من خادمنا (صفحة دخول شبكة عامة، وسيط) لا يحمل إقرارًا: عطل طريق، لا رفض للعمليات
    const send = async (ops) => {
      const out = await request('/v1/ops', { method: 'POST', body: { ops } });
      if (!Array.isArray(out?.applied)) throw new Error('unrecognised_response');
      return out;
    };

    pushing = true;
    try {
      // لا شيء في الطريق الآن، فالضغط آمن: يقلّص الطلبات بعد انقطاع طويل
      const compacted = compactQueue(queue);
      if (compacted.length !== queue.length) {
        queue = compacted;
        pruneAttempts();
        persistQueue();
      }

      while (queue.length > 0) {
        if (!ownsQueue()) return;
        let batch = queue.slice(0, syncWriteSection().MAX_PUSH_BATCH);
        let payload;
        try {
          payload = await send(batch);
        } catch (error) {
          if (!ownsQueue()) return;
          let effectiveError = error;
          const initialStatus = error?.status ?? 0;

          // 5xx on a multi-op batch may be D1 statement pressure or one poison
          // operation. Probe only the first durable op. If it succeeds, remove it
          // normally and continue; the backlog drains instead of wedging forever.
          // If it also fails, treat just that op as the failed unit — repeated
          // retries can quarantine that one without sacrificing the other chapters.
          if ((initialStatus >= 500 || rejectsContent(initialStatus)) && batch.length > 1 && error?.translationError !== 'server_unavailable') {
            const probe = [batch[0]];
            try {
              payload = await send(probe);
              batch = probe;
              effectiveError = null;
            } catch (probeError) {
              batch = probe;
              effectiveError = probeError;
            }
          }

          if (effectiveError) {
            if (!ownsQueue()) return;
            const status = effectiveError?.status ?? 0;
            lastError = { status, at: Date.now(), correlationId: effectiveError?.correlationId ?? null };
            const verdict = classifyFailure(status);
            // الجلسة انتهت: الكتابات سليمة وتنتظر جلسة جديدة، فلا عزل ولا تراجع
            if (verdict === 'auth') return;
            // قاعدة الخادم متوقفة (حصتها اليومية مثلًا، لساعات): العطل ليس في الكتابات، فلا تُحسب محاولة ولا تُعزل
            if (effectiveError?.translationError === 'server_unavailable') {
              outages += 1;
              nextPushAt = Date.now() + nextAttemptDelay(outages);
              emit(['sync']);
              return;
            }

            for (const op of batch) attemptsOf.set(op.opId, (attemptsOf.get(op.opId) ?? 0) + 1);
            const [head] = batch;
            const attempts = attemptsOf.get(head.opId);
            // عملية يفشل عندها الخادم مرارًا: التالية تقول أهي العلة أم الخادم كله
            let othersPass = false;
            if (status >= 500 && shouldQuarantine({ attempts, status }) && queue.length > 1) {
              const other = queue.find((op) => op.opId !== head.opId);
              payload = await send([other]).catch(() => null);
              if (!ownsQueue()) return;
              othersPass = Boolean(payload);
              if (payload) batch = [other];
            }
            if (shouldQuarantine({ attempts, status, othersPass })) quarantineOp(head, status, verdict);
            if (!othersPass) {
              if (rejectsContent(status) && queue.length) { emit(['sync']); continue; }
              nextPushAt = Date.now() + nextAttemptDelay(attempts);
              emit(['sync']);
              return;
            }
          }
        }

        if (!ownsQueue()) return;
        const settled = new Set([...(payload?.applied ?? []), ...(payload?.skipped ?? [])]);
        // إدارة المجلس والأعمال من جهاز لم يكتب كلمة مرور المالك بعد: تُطلب مرة، ثم تُعاد العملية نفسها
        const awaiting = batch.filter((op) => payload?.ownerPassword?.includes?.(op.opId));
        if (awaiting.length) void proveOwner().then((ok) => { if (ok && ownsQueue()) for (const op of awaiting) enqueue(op.kind, op.payload); });
        // استجابة ناجحة لا تذكر عملية تعني أن الخادم رفضها عند التحليل — لا
        // تصلح بإعادة الإرسال. تُعزل حالًا بدل أن تُحاول إلى الأبد.
        for (const op of batch) {
          if (!settled.has(op.opId)) quarantineOp(op, 422, 'not_settled');
        }
        // رسالة أُقفلت بمفتاح سبقه تغيّر الأعضاء: محرك المحادثات يعيد إقفالها بعد السحب
        for (const id of payload?.unsettledMessages ?? []) unsettledMessages.add(id);
        const writtenAt = Number(payload?.serverRev ?? payload?.cursor ?? 0);
        if (writtenAt > cursor) {
          for (const op of batch) if (settled.has(op.opId) && PROJECTIONS[op.kind]) landing.push({ op, rev: writtenAt });
          if (landing.length > 400) landing = landing.slice(-400);
        }
        queue = queue.filter((op) => !settled.has(op.opId));
        pruneAttempts();
        persistQueue();

        lastSuccessAt = Date.now();
        outages = 0;
        writeJson('vantara.lastPush', lastSuccessAt);
        lastError = null;
        nextPushAt = 0;
        overflowing = false;
        if (settled.size === 0) break;
      }
      // الكتابة تُنتج revs جديدة: نسحبها فورًا حتى يرى الجهاز أثر كتابته
      await pull();
      emit(['sync']);
    } finally {
      pushing = false;
      const waiters = pushWaiters;
      pushWaiters = [];
      for (const resolve of waiters) resolve();
      if (pushAgain) {
        pushAgain = false;
        schedulePush();
      }
    }
  }

  /**
   * يعيد المعزولات إلى الطابور.
   *
   * قرار المستخدم لا قرارنا: بعض العزل سببه عطل زائل (نسخة خادم قديمة لا تعرف
   * نوع العملية) وتستحق محاولة ثانية بعد التحديث.
   */
  function retryQuarantined() {
    if (quarantine.length === 0) return 0;
    const revived = quarantine.map((entry) => entry.op).filter(Boolean);
    // الإعادة قد تتجاوز السقف: نفس قاعدة التقليم تُطبَّق، فلا تُسقط الإعادة
    // عملية تراكمية كانت في الطابور
    const trimmed = trimQueue(queue.concat(revived), MAX_QUEUE);
    queue = trimmed.ops;
    overflowing = trimmed.overflowing;
    quarantine = [];
    persistQuarantine();
    persistQueue();
    void push({ force: true });
    return revived.length;
  }

  function health() {
    const result = syncHealth({
      lastSyncAt,
      backlog: backlog || auditingMirror || (cursor > 0 && !mirror.accounts?.[user?.userId]),
      pending: queue.length,
      quarantined: quarantine.length,
      lastSuccessAt,
      lastError,
      online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
      durable,
      overflowing,
      now: Date.now(),
    });
    if (ENDED_MESSAGE[endedCode] && !token) return { ...result, state: 'blocked', message: ENDED_MESSAGE[endedCode], lastError: { ...(result.lastError ?? {}), code: endedCode } };
    if (sessionStorageFailed) return { ...result, state: 'degraded', message: 'دخلت حسابك، لكن تعذّر حفظ الجلسة على الجهاز. بياناتك القديمة محفوظة', lastError: { ...(result.lastError ?? {}), code: 'session_storage_full' } };
    return auditFailure
      ? {
          ...result, state: 'degraded',
          message: auditFailure.endsWith('storage_full')
            ? 'تعذّر حفظ بيانات الحساب على الجهاز؛ وفّر مساحة ثم اضغط زامن الآن. بياناتك القديمة محفوظة'
            : 'لم يكتمل استرجاع بيانات الحساب؛ ستُعاد المحاولة',
          // A later successful delta poll clears lastError, but must never hide
          // the real full-history restoration failure.
          lastError: { ...(result.lastError ?? {}), code: auditFailure },
        }
      : result;
  }

  // ───────────────────────── الحضور ─────────────────────────

  async function beat(body) {
    if (localMode || !token || !devicePresenceOn()) return;
    try {
      const out = await request('/v1/presence', { method: 'POST', body });
      // خادم حديث يعيد رقم المزامنة مع الحضور: نبضة الحضور تغني عن نبضة الجديد (request-pace.js)
      if (Number.isFinite(out?.rev)) { pulsedAt = Date.now(); await noticeRev(out.rev); }
    } catch {
      // نبضة فائتة لا تستحق خطأً مرئيًا
    }
  }

  // الرئيسية والمجلس والأصدقاء والمحادثة كلها تسأل عن الحضور بمؤقتاتها: طلب واحد يكفيها كلها
  const presenceCache = createShortCache({ ttlMs: 4_000 });

  async function presence() {
    if (!token) return [];
    try {
      const rows = await presenceCache(`${sessionGeneration}:${user?.userId ?? ''}`, async () => (await request('/v1/presence'))?.content ?? []);
      return rows.map(accountWithIdentity);
    } catch {
      return [];
    }
  }

  /**
   * طلب الترجمة: يرجع `{ status, body }` ولا يرمي على 4xx/5xx — القارئ يحتاج
   * سبب الرفض (غير مفعّلة، الحد اليومي، مشغول) لا مجرد «فشل».
   */
  async function translation(path, options = {}) {
    if (!token) return { status: 401, body: { error: 'unauthorized' } };
    try {
      // طلب معلّق على نت ضعيف لا ينتظر للأبد: يُقطع فيُعاد كعطل عابر
      const signal = globalThis.AbortSignal?.timeout ? AbortSignal.timeout(TRANSLATION_TIMEOUT_MS) : undefined;
      return { status: 200, body: await request(path, { ...options, signal }) };
    } catch (error) {
      if (!error?.status) return { status: 0, body: { error: 'offline' } };
      return { status: error.status, body: { error: error.translationError ?? `http_${error.status}` } };
    }
  }

  /**
   * طلب بثّ (SSE): الرد كما هو ليُقرأ وهو يصل. الجلسة تتجدد كالعادة، والخطأ يرجع
   * بحالته ورمز الخادم (`not_configured`…).
   */
  async function stream(path, body, { signal } = {}) {
    if (!token) return { status: 401, error: 'unauthorized' };
    try {
      return { status: 200, response: await request(path, { method: 'POST', body, signal, raw: true }) };
    } catch (error) {
      if (error?.name === 'AbortError') return { status: 0, error: 'aborted' };
      if (!error?.status) return { status: 0, error: 'offline' };
      return { status: error.status, error: error.translationError ?? `http_${error.status}` };
    }
  }

  async function stats(userId) {
    if (!token) return null;
    try {
      return await request(`/v1/stats/${encodeURIComponent(userId)}`);
    } catch {
      return null;
    }
  }

  async function insights(userId, seriesRef = null) {
    if (!token) return null;
    try {
      const work = seriesRef ? `?work=${encodeURIComponent(seriesRef)}` : '';
      return await request(`/v1/insights/${encodeURIComponent(userId)}${work}`);
    } catch (error) {
      if (error?.status === 403) return { locked: true };
      return null;
    }
  }

  /** إخفاء عمل من إحصائياتي نهائيًا (عن الجميع وعني)؛ وقته يبقى في المجموع. */
  async function hideInsight(seriesRef) {
    if (!token || !seriesRef) return false;
    try { await request('/v1/insights/hide', { method: 'POST', body: { seriesRef } }); return true; } catch { return false; }
  }

  // Moved to sync/account-lifecycle.js (2 declarations; 26 stateful statements stay here in order). Created lazily.
  var syncAccountLifecycleSection$;
  function syncAccountLifecycleSection() {
    return (syncAccountLifecycleSection$ ??= createSyncAccountLifecycle({
      get token() { return token; },
      get deviceProof() { return () => deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl); },
      get deviceIdProvider() { return deviceIdProvider; },
      get baseUrl() { return baseUrl; },
      get user() { return user; }, set user(v) { user = v; },
      get refreshSession() { return refreshSession; },
      get proveOwner() { return proveOwner; },
      get emit() { return emit; },
    }));
  }
  function accountCall() { return syncAccountLifecycleSection().accountCall.apply(this, arguments); }
  function rememberPinDigits() { return syncAccountLifecycleSection().rememberPinDigits.apply(this, arguments); }

  /** لوحة المالك (/v1/admin/*): الشارة يفحصها الخادم؛ هنا النقل وتجديد الجلسة فقط. */
  /**
   * على حساب المالك كلمة مرور لم يثبتها هذا الجهاز (كان داخلًا قبل وضعها): تُطلب مرة واحدة عند أول فتح للإدارة، ثم يكمل
   * ما طلبه. الواجهة تعرض الخانة وتستدعي `verify(password)`، وترجع true إن قُبلت. نداءان معًا = خانة واحدة.
   */
  let ownerPrompt = null;
  let proving = null;
  let declinedAt = 0;
  // النجاح يجدد الجلسة: هذا الجهاز لم يكن يعرف أن للحساب كلمة مرور، فتبقى «احمِ ملكيتك» معروضة على من حماها
  function proveOwner() {
    // أغلق الخانة: بقية نداءات الشاشة نفسها لا تفتحها ثانية
    if (!ownerPrompt || Date.now() - declinedAt < 1500) return Promise.resolve(false);
    proving ??= Promise.resolve(ownerPrompt((password) => adminCall('prove-owner', { password }))).then(Boolean, () => false).then((ok) => { proving = null; if (!ok) declinedAt = Date.now(); else void refreshSession().catch(() => {}); return ok; });
    return proving;
  }
  /** محاولات إرسال متتالية وقاعدة الخادم متوقفة: للتراجع وحده. */
  let outages = 0;
  const needsOwnerPassword = (out) => out?.data?.error === 'owner_password_required';

  async function adminCall(path, body = null, method = body ? 'POST' : 'GET') {
    const out = await adminRequest(path, body, method);
    return needsOwnerPassword(out) && (await proveOwner()) ? adminRequest(path, body, method) : out;
  }

  async function adminRequest(path, body, method) {
    const send = () => serverFetch(baseUrl, `/v1/admin/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    let response = await send();
    let data = await response.json().catch(() => null);
    // جلسة انتهت وحدها تُجدَّد ويُعاد الطلب. كلمة مرور خاطئة ليست جلسة منتهية: إعادتها كانت تحسب المحاولة مرتين فيُقفل أسرع
    if (response.status === 401 && user?.userId && (!data?.error || data.error === 'unauthorized')) {
      await refreshSession().catch(() => {});
      response = await send();
      data = await response.json().catch(() => null);
    }
    return { ok: response.ok, status: response.status, data };
  }

  /**
   * حساب جديد بيد مالك الخادم (بجلسته). العضو المقبول ينشئ حسابه بـcreateMemberAccount.
   * لا يُرسل اعتماد الجهاز هنا: كان يذهب الاعتماد المشترك القديم لأي خادم بلا جلسة.
   */
  async function createAccount({ username, displayName, avatarKey = null }) {
    return accountCall('/v1/accounts/create', { username, displayName, avatarKey });
  }

  /** فتح حساب عليه PIN بعد أن أُغلق التطبيق (الجلسة موجودة والإذن لا). */
  async function unlock(pin) {
    const attempt = ++loginAttempt;
    await recovered;
    const generation = sessionGeneration;
    const owner = user?.userId;
    const payload = await sessionPayload(owner, { pin });
    if (attempt !== loginAttempt || generation !== sessionGeneration || user?.userId !== owner || disposed) throw Object.assign(new Error('stale_session'), { stale: true });
    await persistSession(payload);
    if (attempt !== loginAttempt || sessionGeneration !== generation + 1 || user?.userId !== owner || !token) throw Object.assign(new Error('stale_session'), { stale: true });
    emit(['session']);
    return user;
  }
  // ‹2› sync/account-lifecycle.js: declarations that were here moved with the section above

  async function setPin(pin, currentPin) {
    const out = await accountCall('/v1/pin', { action: 'set', pin, ...(currentPin ? { currentPin } : {}) });
    if (out.ok) {
      keepGrant(out.data?.pinGrant);
      rememberPinDigits(out.data?.digits ?? pin.length);
      await saveSessionRecord();
    }
    return out;
  }

  async function removePin(currentPin) {
    const out = await accountCall('/v1/pin', { action: 'remove', currentPin });
    if (out.ok) {
      keepGrant(null);
      rememberPinDigits(null);
      await saveSessionRecord();
    }
    return out;
  }

  async function setPassword(password, currentPassword, pin, { signOutOthers = false } = {}) {
    const out = await accountCall('/v1/account/password', {
      action: 'set',
      password,
      ...(currentPassword ? { currentPassword } : {}),
      ...(pin ? { pin } : {}),
      ...(signOutOthers ? { signOutOthers: true } : {}),
    });
    if (out.ok && user) {
      user = { ...user, hasPassword: true };
      await saveSessionRecord();
      emit(['session']);
    }
    return out;
  }

  async function removePassword(currentPassword) {
    const out = await accountCall('/v1/account/password', { action: 'remove', currentPassword });
    if (out.ok && user) {
      user = { ...user, hasPassword: false };
      await saveSessionRecord();
      emit(['session']);
    }
    return out;
  }

  /** «أجهزتي»: الأجهزة الداخلة على الحساب الآن ({ devices: [{ ref, platform, channel, addedAt, lastUsedAt, current }] }). */
  async function listDevices() {
    if (localMode || !token) return { devices: [] };
    return request('/v1/devices');
  }

  /** يُخرج جهازًا ضاع أو بِيع من الحساب؛ الجهاز الحالي يخرج بالخروج نفسه. */
  async function revokeDevice(ref) {
    return accountCall('/v1/devices/revoke', { ref });
  }

  /**
   * «لست أنا» بإثبات هذا الجهاز (معرّفه واعتماده لهذا الخادم) لا بجلسة: تعمل والحساب مقفل برمز وضعه غيره.
   * التغييرات الأمنية التي أجراها جهاز أُضيف بعد هذا الجهاز وما زالت مهلتها مفتوحة.
   */
  async function securityCall(path, extra = {}) {
    if (localMode || !user?.userId) return { ok: false, status: 0, data: null };
    const proof = await deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl);
    const response = await serverFetch(baseUrl, path, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: user.userId, ...proof, ...extra }),
    });
    return { ok: response.ok, status: response.status, data: await response.json().catch(() => null) };
  }
  async function securityEvents() {
    const out = await securityCall('/v1/security/events');
    return out.data?.events ?? [];
  }
  /** «هذا أنا»: يُغلق التنبيه للحساب كله، فلا تسأل عنه بقية أجهزته. خادم قديم لا يعرفه: يبقى التأكيد على هذا الجهاز. */
  async function confirmSecurityEvent(eventId) {
    return securityCall('/v1/security/confirm', { eventId });
  }
  /** يلغي تغييرًا أمنيًا: كلمة المرور والرمز كما كانا، والجهاز الذي أجراه يخرج. */
  async function undoSecurityEvent(eventId) {
    return securityCall('/v1/security/undo', { eventId });
  }

  async function listTrust() {
    if (localMode || !token) return { trustedByMe: [], trustingMe: [] };
    return request('/v1/trust');
  }

  async function addTrustedMember({ trustedUserId, password, pin }) {
    return accountCall('/v1/trust/add', { trustedUserId, ...(password ? { password } : {}), ...(pin ? { pin } : {}) });
  }

  async function removeTrustedMember(trustedUserId) {
    return accountCall('/v1/trust/remove', { trustedUserId });
  }

  async function issueTrustCode({ ownerUserId, password, pin }) {
    return accountCall('/v1/trust/issue-code', { ownerUserId, ...(password ? { password } : {}), ...(pin ? { pin } : {}) });
  }

  async function recoverWithTrust({ username, code }) {
    const proof = await deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl);
    const response = await serverFetch(baseUrl, `/v1/trust/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, code, ...proof }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(data?.error || `http_${response.status}`), { status: response.status, code: data?.error, retryAt: data?.retryAt });
    await persistSession(data);
    // الاستعادة تعطي الجهاز رمز عضوية جديدًا ويبطل السابق: بلا حفظه تقول قائمة الحسابات لاحقًا «لست في هذا الخادم»
    if (serverId && typeof data?.memberToken === 'string') updateServerSnapshot(serverId, { memberToken: data.memberToken, membershipStatus: 'ACTIVE' });
    emit(['session']);
    return data;
  }

  /** strict: الفشل يُرمى بدل قائمة فارغة، فشاشة المالك لا تقول «لا توجد طلبات» وهي لم تصل للخادم. */
  async function pendingMembershipRequests({ strict = false } = {}) {
    if (localMode || !token) return [];
    try {
      const out = await request('/v1/membership/pending');
      return Array.isArray(out?.requests) ? out.requests : [];
    } catch (error) {
      if (strict && error?.translationError === 'owner_password_required' && (await proveOwner())) return pendingMembershipRequests({ strict });
      if (strict) throw error;
      return [];
    }
  }

  /** القبول يُدخل الجهاز للخادم فقط؛ الحساب يختاره صاحب الطلب بنفسه (جديد أو رجوع لحسابه). */
  async function decideMembershipRequest(requestId, decision) {
    return accountCall('/v1/membership/decide', { requestId, decision });
  }

  // ───── بعد القبول: «هل كنت في هذا الخادم من قبل؟» (رمز عضوية هذا الجهاز، لا جلسة) ─────
  /**
   * رمز العضوية يُسلَّم مرة؛ إن ضاع (موافقة وصلت على نسخة قديمة، أو انقطاع بعد التسليم) يطلب الجهاز نفسه رمزًا جديدًا
   * ببرهانه، كما تفعل شاشة الانتظار (server-snapshot.recoverMemberToken). بلا هذا «تعذّر إرسال طلب الرجوع» بلا سبب.
   */
  async function recoverMemberToken() {
    const member = serverId ? getSavedServer(serverId) : null;
    const refused = (code) => Object.assign(new Error('http_401'), { status: 401, code });
    // طلب ينتظر المالك: لا يُمس (استعادة الرمز كانت تستبدل سره)
    if (member?.membershipStatus === 'PENDING') throw refused('not_member');
    const proof = await deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl);
    const response = await serverFetch(baseUrl, '/v1/membership/request', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId: proof.deviceId, deviceCredential: proof.deviceCredential, displayName: member?.requestName || 'عضو', recoverOnly: true }),
    });
    const out = await response.json().catch(() => null);
    // عطل مؤقت ليس «لست عضوًا»
    if (!response.ok && (classifyFailure(response.status) === 'retry' || response.status === 426)) {
      throw Object.assign(new Error(`http_${response.status}`), { status: response.status, code: out?.error });
    }
    if (out?.status !== 'APPROVED' || typeof out.memberToken !== 'string') throw refused(out?.error === 'membership_ended' ? 'membership_ended' : 'not_member');
    updateServerSnapshot(serverId, { memberToken: out.memberToken, membershipStatus: 'ACTIVE' });
    return out.memberToken;
  }

  async function memberCall(path, { method = 'GET', body = null } = {}) {
    if (localMode) throw Object.assign(new Error('local_mode'), { code: 'local_mode' });
    const proof = await deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl);
    if (!proof?.deviceId) throw Object.assign(new Error('not_member'), { code: 'not_member' });
    let memberToken = (serverId ? getSavedServer(serverId) : null)?.memberToken ?? null;
    if (!memberToken) memberToken = await recoverMemberToken();
    const send = (token) => serverFetch(baseUrl, path, {
      method,
      headers: {
        'x-vantara-server-member': `${proof.deviceId}:${token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify({ ...body, deviceCredential: proof.deviceCredential }) : undefined,
    });
    let response = await send(memberToken);
    if (response.status === 401) {
      // رمز محفوظ لم يعد يطابق (استُبدل من جهاز آخر أو بعد استعادة): يُطلب جديد مرة واحدة
      response = await send(await recoverMemberToken());
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(data?.error || `http_${response.status}`), { status: response.status, code: data?.error });
    return data;
  }

  /** حسابات الخادم التي يمكن الرجوع لها مع نوع حمايتها، وحال هذا الجهاز ({userId, allowance}). */
  async function memberAccounts() {
    const out = await memberCall('/v1/membership/accounts');
    return { me: out?.me ?? { userId: null, allowance: 0 }, accounts: Array.isArray(out?.accounts) ? out.accounts : [] };
  }

  /** «أول مرة هنا»: حساب واحد لكل قبول، معتمد لهذا الجهاز وحده. الشكل نفسه لنتيجة createAccount. */
  async function createMemberAccount({ username, displayName, avatarKey = null } = {}) {
    try {
      const out = await memberCall('/v1/membership/account', {
        method: 'POST',
        body: { ...(username ? { username } : {}), displayName, ...(avatarKey ? { avatarKey } : {}) },
      });
      return { ok: true, data: { account: { userId: out.userId } } };
    } catch (error) {
      return { ok: false, data: { error: error?.code || (error?.status ? 'create_failed' : 'network') } };
    }
  }

  /** بلا userId: صاحب الجلسة يؤرشف حسابه. بمعرّف: المالك لحساب خامل 30 يومًا. */
  async function archiveAccount(targetUserId = null) {
    return accountCall('/v1/accounts/archive', targetUserId ? { userId: targetUserId } : {});
  }

  async function endMemberMembership(targetUserId) {
    return accountCall('/v1/admin/end-membership', { userId: targetUserId });
  }

  async function updateServerMeta(patch) {
    return accountCall('/v1/server/meta', patch);
  }

  async function listServerInvites({ strict = false } = {}) {
    if (localMode || !token) return [];
    try {
      const out = await request('/v1/server/invites');
      return Array.isArray(out?.invites) ? out.invites : [];
    } catch (error) {
      if (strict && error?.translationError === 'owner_password_required' && (await proveOwner())) return listServerInvites({ strict });
      if (strict) throw error;
      return [];
    }
  }

  async function createServerInvite({ maxUses = 5, expiresInHours = 168 } = {}) {
    return accountCall('/v1/server/invites', { maxUses, expiresInHours });
  }

  async function revokeServerInvite(inviteId) {
    return accountCall('/v1/server/invites/revoke', { inviteId });
  }

  /**
   * الحذف: PENDING_DELETE على الخادم (لا شيء يُمسح)، ثم عشر ثوانٍ، ثم المسح
   * النهائي. هذا الجهاز يعرف أنه صاحب العدّ، فلا يعامل حالته كحذف من جهاز آخر.
   */
  async function deleteAccount(pinOrProof) {
    const payload = typeof pinOrProof === 'string'
      ? { pin: pinOrProof }
      : pinOrProof && typeof pinOrProof === 'object'
        ? { ...(pinOrProof.pin ? { pin: pinOrProof.pin } : {}), ...(pinOrProof.password ? { password: pinOrProof.password } : {}) }
        : {};
    const out = await accountCall('/v1/accounts/delete', payload);
    if (out.ok) deletingHere = true;
    return out;
  }
  async function restoreAccount() {
    const out = await accountCall('/v1/accounts/restore', {});
    if (out.ok && out.data?.restored) deletingHere = false;
    return out;
  }
  /** بعد العدّ: الخادم يمسح إن انتهت المهلة، وإلا يقول كم بقي فننتظره. ثم خروج. */
  async function commitDeletion() {
    let out = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      out = await accountCall('/v1/accounts/delete/commit', {}).catch(() => null);
      const wait = out?.data?.state === 'PENDING_DELETE' ? Number(out.data.retryInMs) || 0 : 0;
      if (!wait) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait + 150, 5_000)));
    }
    deletingHere = false;
    await signOut();
    return out;
  }

  /**
   * رفع صورة ملف شخصي (الصورة أو البانر). يرجع `{ url, hash }`.
   * في الوضع المحلي تُحفظ الصورة (بما فيها GIF المتحركة) محليًا كـ data URL داخل IndexedDB بلا شبكة.
   *
   * جسمٌ ثنائي لا JSON، فلا يمرّ من `request`. والفشل يُرمى بحالته: الواجهة
   * تفرّق بين «كبيرة» (413) و«ليست صورة» (415) و«لا اتصال».
   */
  const unsettledMessages = new Set();
  const conversations = localMode ? null : createSyncConversations({
    refreshSession, unsettledMessages,
    fetch: (path, init) => serverFetch(baseUrl, path, init),
    get token() { return token; },
    get owner() { return user?.userId && dataOwner === user.userId ? user.userId : null; },
    get scope() { return storeKeyFor(user?.userId); },
    get whole() { return serverFeatures.has(LATE_TABLES) && tablesWhole() && !backlog && !auditingMirror && Boolean(mirror.accounts?.[user?.userId]); },
    get pulledAt() { return lastSyncAt; },
  });

  async function uploadMedia(blob, attempt = 0) {
    if (localMode) {
      const stored = await putLocalMedia(blob);
      return { url: stored.ref, hash: stored.hash };
    }
    if (!token) throw Object.assign(new Error('unauthorized'), { status: 401 });
    const response = await serverFetch(baseUrl, `/v1/media`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': blob.type || 'application/octet-stream' },
      body: blob,
    });
    if (response.status === 401 && attempt === 0 && user?.userId) {
      await refreshSession();
      return uploadMedia(blob, 1);
    }
    if (!response.ok) throw Object.assign(new Error(`http_${response.status}`), { status: response.status });
    return response.json();
  }

  /** «أفضل 5» لأي حساب: واجهة الملف يراها الأصدقاء. */
  /** تقييم السيرفر لعمل (متوسط مستخدمي VANTARA من 5، يبدأ 0). */
  async function ratingsAvg(refs) {
    if (!token) return null;
    try { return await request(`/v1/ratings/avg?refs=${encodeURIComponent(refs.join(','))}`); } catch { return null; }
  }

  async function topWorks(userId) {
    if (!token) return [];
    try {
      const out = await request(`/v1/collections?kind=top&user=${encodeURIComponent(userId)}`);
      return out?.content ?? [];
    } catch {
      return [];
    }
  }

  /**
   * صفوف التقدم التي لم يستلمها مالكها بعد.
   *
   * تُقرأ من الخادم لا من المرآة المحلية: الصندوق قد يحمل ما كتبه جهاز آخر
   * وفشلت كتابته عند المالك، وهذا الجهاز هو من يستطيع تصريفه الآن.
   */
  async function pendingProgress() {
    if (!token) return null;
    return await request('/v1/progress/pending');
  }

  // Moved to sync/local-read.js (4 declarations; 9 stateful statements stay here in order). Created lazily.
  var syncLocalReadSection$;
  function syncLocalReadSection() {
    return (syncLocalReadSection$ ??= createSyncLocalRead({
      get valuesCache() { return valuesCache; },
      get emit() { return emit; },
      get mirror() { return mirror; },
    }));
  }
  function isInternalRow() { return syncLocalReadSection().isInternalRow.apply(this, arguments); }
  function view() { return syncLocalReadSection().view.apply(this, arguments); }

  function rows(table, predicate) {
    let all = valuesCache.get(table);
    if (!all) {
      const bucket = overlay[table] ? { ...mirror[table], ...overlay[table] } : mirror[table];
      if (!bucket) return [];
      all = table === 'profiles' ? Object.values(bucket).map((r) => view(table, r)) : Object.values(bucket);
      // حارس مركزي: ما يكتبه فحص الخادم (`__verify__…`) وأي كيان داخلي لا يصل شاشة أبدًا
      all = all.filter((r) => !isInternalRow(r));
      // حساب في مهلة الحذف أو محذوف (شاهد قبر): يختفي هو وملفه من كل شاشة
      if (table === 'accounts') all = all.filter((r) => !gone(r));
      else if (table === 'profiles') all = all.filter((r) => !gone(mirror.accounts?.[r.user_id]));
      valuesCache.set(table, all);
    }
    return predicate ? all.filter(predicate) : [...all];
  }

  function row(table, key) {
    return view(table, overlay[table]?.[key] ?? mirror[table]?.[key] ?? null);
  }

  /**
   * هل عند الخادم جديد؟ رقم واحد لا فروقات: رخيص بما يكفي ليُسأل كل ثوانٍ
   * والتطبيق مفتوح، فتصل رسالة صديقك وإيصاله في ثوانٍ.
   */
  let pulsedAt = 0;
  /** أعلى = جديد. أقل = الخادم استُعيد من نسخة أقدم، والسحب يعيد البناء (needsFullResync). */
  async function noticeRev(rev) {
    if (Number.isFinite(rev) && rev !== cursor && !pulling) await pull();
  }
  async function pulse() {
    if (localMode || !token || pulling) return;
    try {
      const out = await request('/v1/pulse');
      pulsedAt = Date.now();
      await noticeRev(Number(out?.rev));
    } catch {
      // نبضة فائتة؛ السحب الدوري يلتقط ما فات
    }
  }

  /**
   * الدخول في حساب محلي مستقل: صفر طلبات شبكة، مع عزل كامل في IndexedDB تحت `local:<id>`.
   */
  async function enterLocalAccount(localAccount) {
    if (!localMode || !localAccount?.userId) throw new Error('local_mode_required');
    await recovered;
    const generation = sessionGeneration;
    await selectOwner(localAccount.userId, generation);
    if (disposed || generation !== sessionGeneration) throw Object.assign(new Error('stale_session'), { stale: true });
    user = {
      userId: localAccount.userId,
      username: localAccount.username || localAccount.userId,
      displayName: localAccount.displayName || 'محلي',
      avatarKey: localAccount.avatarKey ?? null,
      pinDigits: localAccount.pinDigits ?? null,
      local: true,
    };
    token = 'local-session';
    syncNativeAccountScope();
    const existingProfile = mirror.profiles?.[user.userId] ?? {};
    mirror.profiles = {
      ...(mirror.profiles ?? {}),
      [user.userId]: {
        ...existingProfile,
        user_id: user.userId,
        display_name: existingProfile.display_name || user.displayName,
        avatar_key: existingProfile.avatar_key ?? user.avatarKey,
      },
    };
    mirror.accounts = {
      ...(mirror.accounts ?? {}),
      [user.userId]: {
        user_id: user.userId,
        username: user.username,
        lifecycle: 'ACTIVE',
      },
    };
    refreshOverlay();
    sessionGeneration += 1;
    emit(['session', 'accounts', 'profiles']);
    return user;
  }

  /**
   * عودة الاتصال محاولة فورية.
   *
   * الدورة الزمنية كل 15 ثانية مع تراجع أُسّي قد تُبقي كتابة تنتظر دقائق بعد
   * عودة الشبكة فعلًا. حدث `online` يعرف اللحظة بالضبط، فنتجاوز التراجع مرة.
   */
  const onWindowOnline = () => {
    if (disposed) return;
    nextPushAt = 0;
    void push({ force: true });
    void pull();
  };
  const onWindowOffline = () => {
    if (!disposed) emit(['sync']);
  };
  const onVisibilityChange = () => {
    if (!disposed && document.visibilityState === 'hidden') void push({ force: true });
  };
  if (typeof window !== 'undefined' && !localMode) {
    window.addEventListener('online', onWindowOnline);
    window.addEventListener('offline', onWindowOffline);
    // الخروج من التطبيق: آخر فرصة لإرسال ما تراكم قبل أن يُجمَّد التبويب
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return {
    ready: recovered,
    get localMode() {
      return localMode;
    },
    get serverId() {
      return serverId;
    },
    get baseUrl() {
      return baseUrl;
    },
    enterLocalAccount,
    /** يوقف مؤقّتات هذا العميل ومستمعاته المؤجّلة؛ لا يمسّ الطابور المحفوظ. */
    dispose() {
      disposed = true;
      accountStore.dispose();
      if (pushTimer !== null) clearTimeout(pushTimer);
      pushTimer = null;
      if (typeof window !== 'undefined' && !localMode) {
        window.removeEventListener('online', onWindowOnline);
        window.removeEventListener('offline', onWindowOffline);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    },
    get user() {
      return user;
    },
    /** آخر مرة قال فيها الخادم رقم المزامنة (نبضة أو حضور). */
    get pulsedAt() {
      return pulsedAt;
    },
    get signedIn() {
      return Boolean(token);
    },
    get authorizationHeader() {
      return !localMode && token ? `Bearer ${token}` : null;
    },
    async playerPresence() {
      if (localMode || !token || !user?.userId || !devicePresenceOn()) return null;
      return { authorization: `Bearer ${token}`, userId: user.userId, ...(await deviceProof(deviceIdProvider, sessionStore, serverId, baseUrl)) };
    },
    get pendingWrites() {
      return queue.length;
    },
    accounts,
    verifyDeletedAccount,
    get accountsLimit() {
      return accountsLimit;
    },
    createAccount,
    unlock,
    setPin,
    removePin,
    setPassword,
    removePassword,
    listTrust,
    listDevices,
    revokeDevice,
    securityEvents,
    confirmSecurityEvent,
    undoSecurityEvent,
    addTrustedMember,
    removeTrustedMember,
    issueTrustCode,
    recoverWithTrust,
    pendingMembershipRequests,
    decideMembershipRequest,
    memberAccounts,
    createMemberAccount,
    archiveAccount,
    endMemberMembership,
    updateServerMeta,
    listServerInvites,
    createServerInvite,
    revokeServerInvite,
    adminCall,
    setOwnerPrompt(fn) { ownerPrompt = fn; },
    deleteAccount,
    restoreAccount,
    commitDeletion,
    /** حالة حسابك كما وصلت بالمزامنة: ACTIVE، PENDING_DELETE، DELETED. */
    /** المالك أنهى عضوية الحساب الحالي (`membership_ended` من الخادم). */
    get membershipEnded() {
      return membershipEnded;
    },
    get accountState() {
      const row = user?.userId ? mirror.accounts?.[user.userId] : null;
      return row?.lifecycle ?? 'ACTIVE';
    },
    /** هذا الجهاز هو من بدأ الحذف (عدّه التنازلي ظاهر هنا). */
    get deletingHere() {
      return deletingHere;
    },
    /** الحساب الحالي عليه PIN ولم يُدخل منذ فُتح التطبيق. */
    get locked() {
      return Boolean(user?.pinDigits) && !pinGrant;
    },
    pairDevice,
    consumePairingUrl,
    attachNativeLinkBridge,
    refreshSession,
    signIn,
    signOut,
    logoutDevice,
    logoutAll,
    pull,
    pulse,
    push,
    enqueue,
    beat,
    presence,
    uploadMedia,
    /** قناة المحادثات: null في الحساب المحلي (لا أحد يراسله). */
    conversations,
    topWorks,
    ratingsAvg,
    stats,
    insights,
    hideInsight,
    translation,
    stream,
    pendingProgress,
    /** هل يدعم الخادم هذه العملية؟ (أعلنها في /v1/sync). قبل أول سحب: لا. الحساب المحلي يحفظ كل شيء عنده. */
    supports: (feature) => localMode || serverFeatures.has(feature),
    /** هوية ما تراه `rows` الآن: تتبدل مع كل تغيّر، فمن حسب منها شيئًا كبيرًا يعرف متى يعيده. */
    snapshot: () => valuesCache,
    latestSnapshots: () => request('/v1/source-latest'),
    privacyCapability: () => request('/v1/privacy/capabilities'),
    claimLatest: (sourceId) => request('/v1/source-latest/claim', { method: 'POST', body: { sourceId } }),
    publishLatest: (sourceId, value, leaseUntil, leaseToken) => request('/v1/source-latest', { method: 'POST', body: { sourceId, value, leaseUntil, leaseToken } }),
    health,
    retryQuarantined,
    // Explicit recovery retries storage immediately, keeping the old offline
    // mirror until the complete server snapshot has a durable replacement.
    async resync() {
      await recovered;
      nextAuditAttemptAt = 0;
      await auditMirror({ force: true });
    },
    async retryRecovery() {
      await recovered;
      if (!auditFailure && !auditingMirror) return;
      nextAuditAttemptAt = 0;
      await auditMirror({ force: true });
    },
    get quarantined() {
      return quarantine.length;
    },
    /**
     * حال عملية بعينها: «pending» ما دامت في الطابور، «rejected» إن عزلها الخادم، وإلا «committed» (أقرّها الخادم،
     * ولو لم تنزل المرآة بعد: `landing` عمليات أقرّها الخادم تنتظر السحب لتُعرض، وليست معلقة).
     * الاستعادة تحكم بهذا على كل عملية، لا بحجم الطابور (كان يعلن النجاح وعمليات ما زالت معلقة أو مرفوضة).
     */
    opState(opId) {
      if (queue.some((op) => op.opId === opId)) return 'pending';
      if (quarantine.some((entry) => entry.op?.opId === opId)) return 'rejected';
      return 'committed';
    },
    rows,
    row,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
