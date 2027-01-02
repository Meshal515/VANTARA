/**
 * VANTARA — القشرة والتوجيه.
 *
 * قاعدة الأداء الحاكمة: الواجهة تُرسم من المحلي فورًا، والشبكة تُصحّح بعدها.
 * لا شاشة تحميل عند كل مزامنة، ولا انتظار لـCloudflare قبل أول رسم:
 *
 *   0ms    إقلاع
 *   ~300ms واجهة من المرآة المحلية
 *   خلفية  جلسة · فروقات · حضور · إشعارات
 *
 * والتحديث جزئي دائمًا. إعادة رسم الشاشة كل نبضة تُعيد تحميل الصور وتُرجع
 * التمرير للأعلى، وذلك وحده يجعل التطبيق يبدو معطوبًا حتى لو كان كل رقم صحيحًا.
 */

// الـPWA: جسور الويب قبل أي وحدة تسأل عن الإضافات الأصلية. داخل الـAPK لا يفعل شيئًا.
import { systemReader } from './lib/tune/reading.js';
import './pwa/boot.js';
import './lib/native-listeners.js';
import { watchDetachedImages } from './lib/detached-images.js';
import { runMigrations } from './lib/migrations.js';
import { supports } from './lib/capabilities.js';
import { backFromUpdatePanel, openUpdatePanel } from './lib/update-panel.js';
import { RELEASE, releaseNotesFor, unseenRelease } from './lib/release.js';
import { createSync, deviceProofForServer } from './lib/sync.js';
import { createOwnerSetup } from './lib/owner-setup.js';
import { siblingSafeDeviceId } from './lib/session-store.js';
import { appVersion, endpoints, setEndpoints, syncConfigured } from './lib/config.js';
import {
  screenAccounts,
  screenLocalAccountsGate,
  screenSavedAccountsGate,
  screenServersGate,
  LOCAL_PIN_LOST,
} from './screens/accounts.js';
import { initialOf, playEntrance } from './screens/entry-ui.js';
import { screenWelcome } from './screens/welcome.js';
import { readSection } from './v35/sections.js';
import { shellOLED } from './v35/appearance.js';
import { openCreateServerWizard } from './screens/cloudflare-wizard.js';
import { openJoinServer } from './screens/join-server.js';
import { screenSafeExit } from './screens/safe-exit.js';
import { holdWorld } from './screens/entry-world.js';
import { mountVisitorMark } from './v35/visitor.js';
import { finishPageMotion, swapStage } from './v35/page-motion.js';
import { choiceDue, chooseLook, offerChoice, settleChoice } from './screens/choose-look.js';
import {
  DEFAULT_SERVER_ID,
  RESIDENCY_MODES,
  addQuickAccount,
  createLocalAccount,
  enterSafeExit,
  exitAccount,
  exitServer,
  getLocalAccount,
  getResidency,
  getSavedServer,
  hydrateLocalMediaAssets,
  listLocalAccounts,
  listQuickAccounts,
  listSavedServers,
  migrateLegacyResidency,
  resolveServerMediaUrl,
  saveServer,
  setResidency,
} from './lib/residency.js';
import { createServerSnapshotManager } from './lib/server-snapshot.js';
import { SCHEDULE_REFUSED } from './lib/server-update.js';
import { collectPassport, parsePassport, restorePassport, saveSafetyPassportSnapshot } from './lib/backup.js';
import { canManageDangerZone } from './lib/identity.js';
import { pinPad } from './screens/pin-pad.js';
import { screenCatalog, screenExtReader, screenWork } from './screens/sources.js';
import { frameIdFromLink } from './lib/frame.js';
import { createPhoneNotify, notificationLinkTarget, phoneWanted } from './lib/phone-notify.js';
import './lib/extension-engine.js';
import { glyphNode } from './v35/icons.js';
import { glyph } from './v35/icons.js';
import { mountV35 } from './v35/shell.js';
import { openSmartReader } from './v35/reader.js';
import { openFrameViewer } from './v35/frame-viewer.js';
import { createFramePages } from './lib/frame-pages.js';
import engine from './lib/extension-engine.js';
// الفصل المحمّل يُقرأ من الجهاز أينما فُتح؛ نفس الكائن الذي تجهّز به صفحة العمل الفصل التالي
import { readerEngine } from './lib/reader-engine.js';
import {
  APK_ERRORS,
  versionLine,
  activateStaged,
  canInstall,
  deviceInfo,
  dismiss,
  dismissedRecently,
  findUpdate,
  installApk,
  reportHealthy,
  resetWeb,
  stageWeb,
} from './lib/updater.js';
import { askQuietly, noteUpdate } from './lib/update-mark.js';
import { showForceUpdate } from './lib/force-update.js';
import { showToast } from './lib/toast.js';
import { createExitGuard } from './lib/back-exit.js';
import { createSecurityNotice } from './screens/security-notice.js';
import { createDiscordPublisher } from './lib/discord-presence.js';
import { devicePresenceOn } from './lib/device-presence.js';
import { assertChoiceContext, decide, readLocalChoices, setChoiceOwner, setChoiceWriter, setEntitlement, usedPackagesFrom, writeLocalChoices } from './lib/source-entitlement.js';
import { startExtensionSync } from './lib/extension-sync.js';
import { showExtensionConsent } from './lib/extension-consent.js';
import { guardImages } from './lib/image-heal.js';
import { BEAT_MS, beatInterval, IDLE_AFTER_MS, pulseInterval } from './lib/request-pace.js';
import { createUsageMeter } from './lib/usage-meter.js';
import {
  NOTIFICATION_LABELS,
  popupPatch,
  popupSettings,
  togetherInvite,
  toastable,
  describeNotification,
  recommendationAbout,
  unreadCount,
  digestNotifications,
} from './lib/notifications.js';

// قبل أول شاشة: صورة فاشلة لا تُظهر أيقونة المتصفح المكسورة في أي مكان
guardImages();

const $ = (selector, root = document) => root.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const root = $('#root');
// البيانات المحلية تُرحَّل لنسخة هذا الإصدار قبل أن يقرأها أي شيء (ومنها عنوان خادم الأجهزة القديمة)
// سطح الشاشات كلها من أول رسم، قبل الدخول وبعده: «أسود صافٍ» سمة واحدة على <html> (tokens.css)
document.documentElement.dataset.black = shellOLED() ? 'on' : 'off';
runMigrations();
const config = endpoints();
// نسخة الاختبار تنتقل إلى معرّف جهازها الخاص قبل أي طلب (session-store.js: siblingSafeDeviceId)
await Promise.race([
  siblingSafeDeviceId(localStorage.getItem('vantara.device.id')).catch(() => {}),
  new Promise((r) => setTimeout(r, 1500)),
]);

const initialResidency = getResidency();
const initialServer = initialResidency.serverId ? getSavedServer(initialResidency.serverId) : null;
const initialLocal = initialResidency.mode === RESIDENCY_MODES.LOCAL_ACCOUNT || initialResidency.mode === RESIDENCY_MODES.LOCAL_GATE;
let sync = createSync({
  baseUrl: initialLocal ? '' : (initialServer?.url || config.sync),
  serverId: initialLocal ? null : (initialServer?.id || DEFAULT_SERVER_ID),
  localMode: initialLocal,
});
let syncUnsub = null;
// الـPWA تطلب المصادر عبر جالب الويب بتوكن الجلسة نفسها (داخل الـAPK: VantaraWeb غير موجود)
globalThis.VantaraWeb?.attachAuth?.({ header: () => sync.authorizationHeader, refresh: () => sync.refreshSession() });
// Capacitor injects native plugins before user JS. On normal web this is
// undefined, so the bridge is a no-op without requiring a browser npm import.
const nativeLinksReady = sync.attachNativeLinkBridge(globalThis.Capacitor?.Plugins?.App);

/**
 * من يرى مصادر المانجا التي كانت مدمجة في التطبيق (lib/source-entitlement.js): القرار من صف
 * الحساب المتزامن (`created_at`) واختياراته في `settings`، لا من مخزن الجهاز.
 */
/** الحساب المحلي لا صف له في خادم: تاريخ إنشائه على الجهاز هو ما يقول أقديم هو أم جديد. */
const localCohort = (userId) => { const at = userId ? getLocalAccount(userId)?.createdAt : null; return at ? { created_at: at } : null; };
function refreshSourceEntitlement() {
  const standalone = !syncConfigured();
  const userId = sync.user?.userId;
  setChoiceOwner(standalone ? 'standalone' : userId ? `account:${userId}` : null);
  setEntitlement(decide({
    standalone,
    account: standalone ? localCohort(userId) : userId ? sync.rows('accounts', (row) => row.user_id === userId)[0] ?? null : null,
    settings: standalone ? readLocalChoices() : userId ? sync.row('settings', userId)?.data ?? null : null,
    // ما يستعمله الحساب فعلًا، بعد اكتمال المزامنة فقط (قبلها «غير معروف» فلا يختفي شيء لحظة الإقلاع)
    used: syncLoaded && userId ? usedPackagesFrom({
      library: sync.rows('library', (r) => r.user_id === userId),
      progress: sync.rows('progress', (r) => r.user_id === userId),
      chapterMarks: sync.rows('chapter_marks', (r) => r.user_id === userId),
      works: sync.rows('works'),
    }) : null,
  }));
}
let syncLoaded = false;
setChoiceWriter(async (fields, context) => {
  const local = !syncConfigured();
  const userId = sync.user?.userId;
  // Read the actual session again at dispatch, including before a delayed session event is delivered.
  setChoiceOwner(local ? 'standalone' : userId ? `account:${userId}` : null);
  assertChoiceContext(context);
  if (local) writeLocalChoices(fields);
  else if (!userId) throw new Error('سجّل الدخول لتضيف مصدرًا لحسابك');
  else await sync.enqueue('settings.patch', { fields }, { requireDurable: true });
  refreshSourceEntitlement();
});
refreshSourceEntitlement();
void sync.ready.then(() => { syncLoaded = true; refreshSourceEntitlement(); }, () => {});

const state = {
  route: { name: 'gate' },
  /** يُستدعى قبل استبدال الشاشة: مراقبات وخلفيات WebGL تُفكّ هنا. */
  teardown: null,
  presence: [],
  screen: 'GATE',
  reading: null,
  /** رجوع الشاشة الحالية: يرجع `true` إن تصرّف (أغلق ورقة، رجع صفحة). */
  back: null,
};

let mountedOnce = false;
function mount(node) {
  mountedOnce = true;
  if (!GATE_ROUTE_NAMES.has(state.route?.name)) leaveEntry();
  if (state.teardown) state.teardown();
  state.teardown = null;
  swapScreen(node);
}

/** عمق كل شاشة دخول: إلى الأعمق فتح، وإلى الأقرب رجوع. */
const ENTRY_DEPTH = { welcome: 0, savedAccounts: 1, servers: 1, localGate: 1, safeExit: 1, gate: 2 };
let shownRoute = null;
/**
 * شاشة دخول مكان شاشة دخول: القديمة تبقى حتى تُبنى الجديدة، ثم الانتقال الواحد بينهما فوق الفن نفسه (page-motion.js: swapStage).
 * تحديث الشاشة نفسها (لقطة خادم وصلت) يُبدّل في مكانه بلا حركة: لم ينتقل أحد.
 */
function swapScreen(node) {
  if (swapping) finishPageMotion(); // عاد قبل أن يكتمل: ما كان ذاهبًا قد يكون هو الراجع، فلا يُزال بعد رجوعه
  const route = state.route, was = shownRoute, old = root.querySelector(':scope > :is(.gate, .vwel, .v35)');
  shownRoute = route;
  node.inert = false;
  if (old === node && root.childElementCount === 1) return; // حدّثت نفسها في مكانها: لا تُنزع وتُعاد
  // من الرئيسية إلى الحسابات فتحٌ كغيره: كانت تختفي في إطار واحد
  const fresh = was?.name in ENTRY_DEPTH ? was === route || was.name !== route.name : old?.classList.contains('v35');
  const moved = old && old !== node && route?.name in ENTRY_DEPTH && fresh;
  if (!moved) return void root.replaceChildren(node);
  let landed;
  const mine = (swapping = new Promise((r) => { landed = r; }));
  old.inert = true;
  root.replaceChildren(node, old); // القديمة آخرًا: فوق الجديدة حتى تذهب، ومن يبحث عن الشاشة يجد الجديدة أولًا
  swapStage(old, node, { scene: old.classList.contains('v35') ? entryHold?.world.node : null, back: ENTRY_DEPTH[route.name] < ENTRY_DEPTH[was?.name], done: () => { old.remove(); old.inert = false; if (swapping === mine) swapping = null; landed(); } });
}
/** تحديث وصل والانتقال جارٍ: يُرسم بعده، لا في منتصفه. */
let swapping = null;
const afterSwap = (fn) => (swapping ? void swapping.then(fn) : fn());

// ───────────────────────────── الحضور ووقت الاستخدام ─────────────────────────────


let beatTimer = null;
const usageMeter = createUsageMeter({
  enqueue: (usage) => sync.enqueue('usage.add', usage),
  scope: () => (sync?.user?.userId ? `${sync.serverId ?? ''}:${sync.user.userId}` : null),
});
let lastBeatAt = 0;
let lastTick = Date.now();

function tickUsage() {
  const now = Date.now();
  const delta = now - lastTick;
  lastTick = now;
  // الخلفية والشاشة المقفلة لا تُحتسب: النبضة لا تصل أصلًا وهو مخفي، والفجوة
  // مسقوفة حتى لا تُسجّل فترة نوم الجهاز كاستخدام
  if (document.visibilityState === 'visible' && delta > 0) {
    usageMeter.add(Math.min(delta, BEAT_MS * 2));
  }
}

function flushUsage() {
  usageMeter.flush();
}

function presencePayload() {
  if (state.reading) {
    return {
      status: 'READING',
      screen: state.reading.watching ? 'ANIME' : 'READER',
      seriesId: state.reading.seriesId,
      seriesTitle: state.reading.seriesTitle,
      chapterId: state.reading.chapterId,
      chapterLabel: state.reading.chapterLabel,
      chapterNumber: state.reading.chapterNumber,
    };
  }
  return { status: 'ONLINE', screen: state.screen };
}

/**
 * نبضة الآن لا بعد 25 ثانية: فتحتَ التطبيق أو بدأت فصلًا أو خرجت منه، فيرى
 * أصدقاؤك «متصل» و«يقرأ الآن: …» في ثوانٍ. المتلاحق يُجمع في نبضة واحدة.
 */
let beatSoonTimer = null;
function beatSoon() {
  clearTimeout(beatSoonTimer);
  beatSoonTimer = setTimeout(() => {
    if (document.visibilityState === 'visible') void sync.beat(presencePayload());
  }, 800);
}

/** «نشاطي على Discord» (ويندوز): يتبع ما يُقرأ ويُشاهد هنا، ومعه خصوصية الحساب ومفتاح هذا الجهاز. */
const discord = createDiscordPublisher({
  get: () => {
    const me = sync?.user?.userId ?? null;
    let privacy = {};
    try { privacy = JSON.parse(sync?.row?.('settings', me)?.data ?? '{}') ?? {}; } catch { /* إعدادات لم تصل: لا شيء يُخفى أكثر من مفتاح الجهاز */ }
    const ref = state.reading?.seriesId;
    return { reading: state.reading, privacy, shares: devicePresenceOn(), cover: ref ? sync?.rows?.('work_views', (r) => r.user_id === me && r.series_ref === ref)[0]?.cover_url ?? null : null };
  },
});
globalThis.addEventListener?.('vantara:discord', () => discord.update());

const securityNotice = createSecurityNotice({ getSync: () => sync, notify: showToast });

function startHeartbeat() {
  // كل دخول للرئيسية: هل انفتح الحساب أو تغيّر رمزه من جهاز جديد؟ (نداء واحد، ولا شيء إن لم يحدث)
  void securityNotice.check();
  if (beatTimer) return;
  beatSoon();
  lastTick = Date.now();
  beatTimer = setInterval(() => {
    tickUsage();
    // المشغّل الأصلي يرسل نبضته بنفسه؛ مؤقت WebView يتوقف في الخلفية.
    if (document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastBeatAt >= beatInterval({ idleMs: now - lastInputAt, reading: Boolean(state.reading) }) - 250) {
      lastBeatAt = now;
      void sync.beat(presencePayload());
    }
    // شريط الأصدقاء القديم وحده يرسم من هنا؛ بقية الشاشات تسأل بنفسها وهي ظاهرة
    if (document.querySelector('[data-role="friends"]')) void refreshPresence();
  }, BEAT_MS);

  document.addEventListener('visibilitychange', () => {
    tickUsage();
    if (document.visibilityState === 'visible') {
      void sync.beat(presencePayload());
      void sync.pull();
    } else {
      // الخروج من التطبيق: ما تراكم يُرسل الآن لا في الدورة القادمة
      flushUsage();
    }
  });
}

// ───────────────────────────── القشرة ─────────────────────────────

function avatarNode(person, className = 'avatar') {
  if (person?.avatarKey) {
    const image = el('img', className);
    image.src = person.avatarKey;
    image.alt = '';
    image.decoding = 'async';
    image.loading = 'lazy';
    return image;
  }
  const node = el('div', `${className} ${className}--letter`);
  node.textContent = [...String(person?.displayName ?? '؟')][0] ?? '؟';
  return node;
}

function topbar({ title = 'VANTARA', back = null } = {}) {
  const bar = el('header', 'topbar');

  if (back) {
    const button = el('button', 'topbar__icon');
    button.type = 'button';
    button.setAttribute('aria-label', 'رجوع');
    button.append(glyphNode('back'));
    button.addEventListener('click', back);
    bar.append(button);
  } else {
    const menu = el('button', 'topbar__icon');
    menu.type = 'button';
    menu.setAttribute('aria-label', 'القائمة');
    menu.append(glyphNode('menu'));
    menu.addEventListener('click', openSidebar);
    bar.append(menu);
  }

  const brand = el('div', 'topbar__brand');
  brand.append(el('span', 'topbar__title', title));
  bar.append(brand);

  const actions = el('div', 'topbar__actions');
  const bell = el('button', 'topbar__icon');
  bell.type = 'button';
  bell.append(glyphNode('bell'));
  bell.setAttribute('aria-label', 'الإشعارات');
  bell.addEventListener('click', () => void go({ name: 'notifications' }));
  const unread = unreadCount(sync.rows('notifications', (row) => row.user_id === sync.user?.userId));
  if (unread > 0) bell.append(el('span', 'topbar__dot'));
  actions.append(bell);

  const me = el('button', 'topbar__me');
  me.type = 'button';
  me.setAttribute('aria-label', 'حسابي');
  me.append(avatarNode(myProfile(), 'avatar avatar--sm'));
  me.addEventListener('click', () => void go({ name: 'me' }));
  actions.append(me);

  bar.append(actions);
  return bar;
}

const NAV = [
  { id: 'home', label: 'الرئيسية', icon: 'home' },
  { id: 'library', label: 'مكتبتي', icon: 'library' },
  { id: 'explore', label: 'استكشاف', icon: 'search' },
];

function bottomNav(active) {
  const nav = el('nav', 'tabbar');
  for (const entry of NAV) {
    const button = el('button', `tabbar__item${entry.id === active ? ' tabbar__item--on' : ''}`);
    button.type = 'button';
    const glyph = el('span', 'tabbar__icon');
    glyph.append(glyphNode(entry.icon, { size: 21 }));
    button.append(glyph, el('span', 'tabbar__label', entry.label));
    button.addEventListener('click', () => void go({ name: entry.id }));
    nav.append(button);
  }
  return nav;
}

function myProfile() {
  const me = sync.user;
  if (!me) return null;
  const profile = sync.row('profiles', me.userId);
  return {
    userId: me.userId,
    username: me.username,
    displayName: profile?.display_name ?? me.displayName ?? me.username,
    avatarKey: profile?.avatar_key ?? null,
    bannerKey: profile?.banner_key ?? null,
    bio: profile?.bio ?? null,
  };
}

function friends() {
  const meId = sync.user?.userId;
  return state.presence.filter((person) => person.userId !== meId);
}

// ───────────────────────────── الشريط الجانبي ─────────────────────────────

const SIDEBAR_LINKS = [
  { id: 'home', label: 'الرئيسية' },
  { id: 'library', label: 'مكتبتي' },
  { id: 'explore', label: 'استكشاف' },
  { id: 'notifications', label: 'الإشعارات' },
  { id: 'friends', label: 'الأصدقاء', friends: true },
  { id: 'activity', label: 'النشاط' },
  { id: 'recommendations', label: 'التوصيات' },
  { id: 'favorites', label: 'المفضلة' },
  { id: 'readLater', label: 'أقرأ لاحقًا' },
  { id: 'downloads', label: 'التنزيلات' },
  { id: 'settings', label: 'الإعدادات' },
  { id: 'me', label: 'حسابي' },
];

let sidebarNode = null;

function closeSidebar() {
  if (!sidebarNode) return;
  sidebarNode.classList.remove('drawer--open');
  const node = sidebarNode;
  sidebarNode = null;
  // يُنتظر انتهاء الانتقال: الإزالة الفورية تُلغي حركة الإغلاق
  setTimeout(() => node.remove(), 240);
}

function openSidebar() {
  if (sidebarNode) return;
  const drawer = el('div', 'drawer');
  const scrim = el('div', 'drawer__scrim');
  scrim.addEventListener('click', closeSidebar);
  const panel = el('aside', 'drawer__panel');

  const me = myProfile();
  const head = el('button', 'drawer__me');
  head.type = 'button';
  head.append(avatarNode(me, 'avatar avatar--lg'));
  const info = el('div', 'drawer__me-info');
  info.append(el('div', 'drawer__me-name', me?.displayName ?? '—'));
  info.append(el('div', 'drawer__me-user', `@${me?.username ?? ''}`));
  const live = el('div', 'drawer__me-live');
  live.append(el('span', 'dot dot--online'), el('span', null, 'متصل الآن'));
  info.append(live);
  head.append(info);
  head.addEventListener('click', () => {
    closeSidebar();
    void go({ name: 'me' });
  });
  panel.append(head);

  const list = el('nav', 'drawer__nav');
  const online = friends().filter((person) => person.status !== 'OFFLINE');
  for (const link of SIDEBAR_LINKS) {
    const item = el('button', 'drawer__link');
    item.type = 'button';
    const label = el('span', 'drawer__link-label', link.label);
    item.append(label);

    if (link.friends) {
      // «الأصدقاء» وحدها لا تكفي: العدد والوجوه هما ما يجعل الفتح مُغريًا
      label.textContent = online.length > 0 ? `الأصدقاء • ${online.length} متصلين` : 'الأصدقاء';
      const faces = el('span', 'drawer__faces');
      for (const person of online.slice(0, 3)) {
        const face = el('span', 'drawer__face');
        face.append(avatarNode(person, 'avatar avatar--xs'), el('span', 'dot dot--online'));
        faces.append(face);
      }
      item.append(faces);
    } else if (link.id === 'notifications') {
      const unread = sync.rows(
        'notifications',
        (row) => row.user_id === sync.user?.userId && !row.read,
      ).length;
      if (unread > 0) item.append(el('span', 'pill pill--accent', String(unread)));
    }

    item.addEventListener('click', () => {
      closeSidebar();
      void go({ name: link.id });
    });
    list.append(item);
  }
  panel.append(list);

  const out = el('button', 'drawer__out', 'تبديل الحساب');
  out.type = 'button';
  out.addEventListener('click', () => {
    closeSidebar();
    void switchToAccountGate();
  });
  panel.append(out);

  drawer.append(scrim, panel);
  document.body.append(drawer);
  sidebarNode = drawer;
  requestAnimationFrame(() => drawer.classList.add('drawer--open'));
}


async function refreshPresence() {
  const list = await sync.presence();
  if (list.length === 0) return;
  state.presence = list;
}


// ───────────────────────────── الأصدقاء ─────────────────────────────



/** «قبل قليل / قبل 4د / قبل 3س / قبل يومين» — لا طابع زمني خام في الواجهة. */
function relativeTime(at) {
  const seconds = Math.max(0, Math.floor((Date.now() - at) / 1000));
  if (seconds < 45) return 'قبل قليل';
  if (seconds < 3600) return `قبل ${Math.round(seconds / 60)}د`;
  if (seconds < 86_400) return `قبل ${Math.round(seconds / 3600)}س`;
  const days = Math.round(seconds / 86_400);
  return days === 1 ? 'أمس' : `قبل ${days} يوم`;
}


// ───────────────────────────── الإشعارات والنشاط ─────────────────────────────



/** اسم المعروض من المرآة، وإلا اسم الحساب، وإلا المعرّف. */
function nameOf(userId) {
  const profile = sync.rows('profiles', (row) => row.user_id === userId)[0];
  if (profile?.display_name) return profile.display_name;
  const account = sync.rows('accounts', (row) => row.user_id === userId)[0];
  return account?.username ?? userId;
}


async function screenPlaceholder(title, note) {
  const wrap = el('main', 'page');
  wrap.append(topbar({ title, back: () => go({ name: 'home' }) }));
  const body = el('div', 'page__body');
  body.append(el('p', 'state', note));
  wrap.append(body, bottomNav('home'));
  mount(wrap);
}


// ───────────────────────────── التوجيه ─────────────────────────────

/**
 * ما تحتاجه شاشات المصادر من القشرة.
 *
 * تُمرَّر حقنًا لا استيرادًا: `screens/sources.js` لا يعرف عن `app.js` شيئًا،
 * فيبقى قابلًا للقراءة والاختبار وحده — وهو نفس عقد `screens/accounts.js`.
 */
function screenDeps() {
  return {
    mount,
    topbar,
    bottomNav,
    go,
    // `screen` وحده يُحدَّث، ولا يُلمس `state.reading`: ذاك يحمل معرّف عمل
    // وفصل داخل VANTARA تبني عليهما شاشةُ الصديق رابطًا، وعملُ مصدرٍ خارجي
    // لا معرّف له عندنا. فتلفيقُ واحد يصنع رابطًا يفتح لا شيء.
    setScreen: (name) => {
      state.screen = name;
    },
    frames: sync.user ? frameCapability() : null,
  };
}

/**
 * ما يحتاجه القارئ ليرسل فريمًا، بلا أن يعرف `sync`.
 *
 * كل الحسابات لا المتصلين وحدهم: الفريم يصل صديقًا نائمًا ويجده حين يفتح.
 */
function frameCapability() {
  return {
    friends: () => {
      const meId = sync.user?.userId;
      return sync
        .rows('accounts', (row) => row.user_id !== meId)
        .map((row) => ({
          userId: row.user_id,
          displayName: nameOf(row.user_id),
          avatarKey: sync.rows('profiles', (p) => p.user_id === row.user_id)[0]?.avatar_key ?? null,
        }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'ar'));
    },
    send: (payload) => {
      sync.enqueue('frame.send', payload);
    },
  };
}

/** صفحات الفريمات على هذا الجهاز: تشترك فيها بطاقة المحادثة وعارضها. */
const framePages = createFramePages({ pages: (sourceId, chapter) => engine.pages(sourceId, chapter), image: (sourceId, page) => engine.pageImage(sourceId, page) });

/** الفريم من المرآة، أو بعد سحبٍ واحد إن لم يصل بعد (إشعارٌ سبق صفَّه). */
async function screenFrameById(id, given = null) {
  // لقطة محوّلة في محادثة مشفرة: صفها في الرسالة نفسها، ولا يعرفها الخادم
  const find = () => given ?? sync.rows('frames', (row) => row.id === id)[0];
  let frame = find();
  if (!frame) {
    await sync.pull();
    frame = find();
  }
  if (!frame) return screenPlaceholder('فريم', 'لم يصل الفريم بعد. جرّب بعد قليل.');
  const before = state.screen;
  state.screen = 'FRAME';
  const meId = sync.user?.userId;
  // فتحتَ الفريم: صاحبه يرى «شافه»، وإشعاره يصير مقروءًا على كل أجهزتك
  if (!given && frame.from_id !== meId) {
    sync.enqueue('majlis.receipt', { targetKind: 'frame', targetId: id, seen: true });
    const note = sync.rows('notifications', (n) => n.id === `${id}:${meId}` && !n.read)[0];
    if (note) sync.enqueue('notification.read', { id: note.id });
  }
  const toLabel = given ? '' : frame.broadcast ? 'للجميع' : frame.to_id === meId ? 'لك' : `إلى ${nameOf(frame.to_id)}`;
  // فوق الواجهة لا مكانها: المحادثة التي فُتح منها تبقى تحته كما هي، فالرجوع إليها لا يمر بصفحة أخرى
  const under = v35?.root?.isConnected ? v35 : null;
  const viewer = openFrameViewer(
    {
      engine,
      frames: framePages,
      over: Boolean(under),
      mount: under ? (node) => { under.root.inert = true; root.append(node); } : mount,
      exit: () => {
        if (!under) return void go({ name: 'v35' });
        under.root.inert = false;
        state.route = { name: 'v35' };
        state.screen = before;
        holdV35();
      },
      readChapter: (target) => screenSmartReader(target),
    },
    {
      frame,
      fromName: nameOf(frame.from_id),
      fromAvatar: sync.rows('profiles', (p) => p.user_id === frame.from_id)[0]?.avatar_key ?? null,
      toLabel,
    },
  );
  // من العارض إلى القارئ: الواجهة تحته تُغادَر معه، كما لو فُتح القارئ منها
  state.teardown = () => { viewer.destroy(); if (under) { under.root.inert = false; under.pause(); } };
  state.back = () => viewer.handleBack();
}

/**
 * واجهة v35: نسخة واحدة تعيش طول الجلسة.
 *
 * الخروج منها إلى الأصدقاء أو القارئ ثم الرجوع لا يعيد بناءها: الرئيسية
 * تبقى محمّلة، وصفحة العمل على الفصل الذي تركته، والتمرير في مكانه. وتُهدم
 * فقط عند تبديل الحساب، فمكتبة الحساب السابق لا تظهر للتالي.
 */
let v35 = null;

async function rebindSync({ baseUrl, serverId, localMode: nextLocalMode = false }) {
  if (sync?.user?.userId) {
    const prevKey = sync.localMode ? sync.user.userId : `${sync.serverId || DEFAULT_SERVER_ID}:${sync.user.userId}`;
    await saveSafetyPassportSnapshot(prevKey, sync).catch(() => {});
  }
  syncUnsub?.();
  sync.dispose();
  dropV35();
  if (!nextLocalMode && baseUrl) {
    setEndpoints({ sync: baseUrl });
    try {
      const origin = new URL(baseUrl).origin;
      await globalThis.VantaraDesktop?.setFirstPartyOrigin?.({ origin })?.catch?.(() => {});
    } catch {}
  }
  sync = createSync({
    baseUrl: nextLocalMode ? '' : baseUrl,
    serverId: nextLocalMode ? null : (serverId || DEFAULT_SERVER_ID),
    localMode: nextLocalMode,
  });
  // إعادة ربط إشعارات الجوال ومزامنة الإضافات بالخادم الجديد (أو إيقافهما في الوضع المحلي)
  phone = createPhoneNotify({
    plugin: globalThis.Capacitor?.Plugins?.PhoneNotify ?? null,
    endpoint: nextLocalMode ? '' : String(baseUrl || endpoints().sync || '').replace(/\/+$/, ''),
    authHeader: () => sync.authorizationHeader,
  });
  // القديم يتوقف أولًا: قائمة الخادم السابق وسؤاله لا يكملان بعد الانتقال
  extensionSync?.stop();
  extensionSync = !nextLocalMode && baseUrl ? bindExtensionSync() : null;
  syncUnsub = sync.onChange(handleSyncChange);
  await sync.ready;
  syncLoaded = true;
  refreshSourceEntitlement();
  return sync;
}

/** برهان الجهاز لخادم جديد: نفس مصدر الدخول (deviceProofForServer)، لا الاعتماد المشترك القديم. */
function getCurrentDeviceProof({ serverId, url } = {}) {
  return deviceProofForServer(serverId, url);
}

async function switchToAccountGate() {
  try {
    clearSwitchFlow();
    if (sync.localMode) {
      setResidency({ mode: RESIDENCY_MODES.LOCAL_GATE, serverId: null, accountId: null });
      dropV35();
      await go({ name: 'localGate' });
      return;
    }
    const activeSrvId = sync.serverId || getResidency().serverId || DEFAULT_SERVER_ID;
    if (!await sync.signOut()) throw new Error('session_storage_full');
    exitAccount(activeSrvId);
    if (localMode) leaveLocalMode();
    dropV35();
    await go({ name: 'gate' });
  } catch {
    showToast({ title: 'تعذّر حفظ تسجيل الخروج. تحقق من مساحة الجهاز وحاول مجددًا.' });
  }
}

async function handleExplicitServerExit() {
  try {
    clearSwitchFlow();
    if (!sync.localMode) await sync.signOut().catch(() => {});
    exitServer();
    if (localMode) leaveLocalMode();
    dropV35();
    await go({ name: 'welcome' });
  } catch {
    showToast({ title: 'تعذّر الخروج من الخادم.' });
  }
}

function dropV35() {
  v35?.destroy();
  v35 = null;
}

let localMode = false;
let onlineAgain = null;

function leaveLocalMode() {
  localMode = false;
  if (onlineAgain) window.removeEventListener('online', onlineAgain);
  onlineAgain = null;
  dropV35();
}

async function screenLocal() {
  if (sync.signedIn) return go({ name: 'home' });
  return go({ name: 'localGate' });
}

/**
 * الخادم الشخصي يتحدّث تلقائيًا إن تذكّر مالكه مفتاح Cloudflare على هذا الجهاز (screens/server-update.js)، مرة لكل
 * فتح للتطبيق وبعد أن تهدأ الرئيسية، بصمت. بلا مفتاح: لا شيء، والتحديث من «إدارة الخادم».
 */
let serverAutoUpdateAsked = false;
function maybeAutoUpdateServer() {
  if (serverAutoUpdateAsked || sync.localMode || !sync.user || !canManageDangerZone(sync)) return;
  const srv = getSavedServer(sync.serverId);
  if (!srv?.url) return;
  serverAutoUpdateAsked = true;
  setTimeout(() => void import('./screens/server-update.js').then((m) => m.autoUpdateServer(srv)).catch(() => {}), 8000);
}

function screenV35(page) {
  maybeAutoUpdateServer();
  state.screen = { detail: 'SERIES', majlis: 'FRIENDS', notifications: 'NOTIFICATIONS' }[page] ?? 'HOME';
  if (!v35) {
    v35 = mountV35(
      {
        sync,
        mount,
        go,
        version: appVersion(),
        friends: () => frameCapability().friends(),
        presence: () => sync.presence(),
        setWatching: (info) => {
          if (!info && !state.reading?.watching) return;
          const next = info
            ? { seriesId: info.ref, seriesTitle: info.title, chapterId: null, chapterLabel: info.episode == null ? 'فيلم' : `الحلقة ${info.episode}`, chapterNumber: info.episode ?? null, watching: true }
            : null;
          const same = next && state.reading?.watching && state.reading.seriesId === next.seriesId && state.reading.chapterNumber === next.chapterNumber;
          state.reading = next;
          discord.update();
          if (!same || Date.now() - (state.watchBeatAt ?? 0) > 20_000) {
            state.watchBeatAt = Date.now();
            void sync.beat(presencePayload());
          }
        },
        playerPresence: async () => ({ endpoint: endpoints().sync, ...(await sync.playerPresence()) }),
        frames: framePages,
        openReader: (target) => screenSmartReader(target),
        settings: {
          health: () => sync.health(),
          ago: (at) => relativeTime(at),
          retryQuarantined: () => sync.retryQuarantined(),
          syncNow: async () => {
            await sync.push({ force: true });
            await sync.pull();
            await sync.retryRecovery();
            await refreshPresence();
          },
          resync: () => sync.resync(),
          checkUpdate: () => checkUpdates({ force: true }),
          resetWeb: () => resetWeb(),
          apkVersion: async () => versionLine(await deviceInfo()),
          popups: () => popupSettings(sync.row('settings', sync.user?.userId)),
          setPopups: (next) => {
            sync.enqueue('settings.patch', { fields: popupPatch(next) });
            const userId = sync.user?.userId ?? null;
            void phone.ensure(sync.signedIn ? userId : null, next.phone !== false);
          },
          phone: () => phone,
          labels: NOTIFICATION_LABELS,
          endpoints: () => endpoints(),
          setEndpoints: (next) => setEndpoints(next),
        },
        switchAccount: () => void switchToAccountGate(),
        openServerAccountsGate: () => {
          startSwitchFlow({ keepActiveSession: true });
          void go({ name: sync.localMode ? 'localGate' : 'gate', returnToSession: true });
        },
        openSavedAccountsGate: () => {
          startSwitchFlow({ keepActiveSession: true });
          void go({ name: 'savedAccounts', returnToSession: true });
        },
        openServersGate: () => {
          startSwitchFlow({ keepActiveSession: true, direct: 'servers' });
          void go({ name: 'servers', returnToSession: true });
        },
        signOutAccount: () => void switchToAccountGate(),
        exitServer: () => void handleExplicitServerExit(),
        migrateServer: () => void startSafeServerMigration(),
      },
      { page },
    );
  } else {
    mount(v35.root);
    v35.resume(page);
  }
  holdV35();
}
/** الواجهة هي ما أمامه: مغادرتها ورجوعها لها. */
function holdV35() {
  state.teardown = () => v35?.pause();
  state.back = () => v35?.handleBack() ?? false;
}

/** القارئ الذكي فوق الواجهة: الخروج منه يرجع لصفحة العمل كما تُركت. */
function screenSmartReader(target) {
  state.screen = 'READER';
  const reader = openSmartReader(
    {
      sync,
      engine: target.engine ?? readerEngine,
      mount,
      exit: () => void go({ name: 'v35' }),
      friends: () => frameCapability().friends(),
      together: v35?.together ?? null,
      recommend: v35 ? (work, surface) => v35.recommend(work, surface) : null,
      sendFrame: (payload) => sync.enqueue('frame.send', payload),
      setReading: (info) => {
        state.reading = info ? { ...info, seriesId: target.seriesRef, chapterId: null } : null;
        discord.update();
        beatSoon();
      },
      immersive: systemReader.immersive, volumeKeys: systemReader.volumeKeys,
    },
    target,
  );
  state.teardown = () => reader.destroy();
  state.back = () => reader.handleBack();
}

const GATE_ROUTE_NAMES = new Set(['welcome', 'servers', 'localGate', 'savedAccounts', 'gate', 'safeExit']);

/**
 * سجل تنقل مستقل وغير تراكمي لكل عملية تبديل حساب أو خادم:
 * - كل تبديل يبدأ بسجل نظيف مستقل تمامًا (حتى لو تكرّر التبديل 100 مرة لا تتراكم شاشات قديمة).
 * - يحفظ سياق الحساب النشط (`activeSession`) ليتمكن زر «متابعة الحساب النشط» من إعادتك مباشرةً لجلستك.
 * - زر الرجوع لا يدخلك الرئيسية أبدًا؛ يعيدك خطوة واحدة للخلف داخل المسار الهرمي الحالي فقط:
 *   حسابات الخادم ← الخوادم ← الترحيب | الحسابات المحلية ← الترحيب | حساباتي ← الترحيب.
 * - `direct`: شاشة فُتحت من إعدادات حساب جلسته قائمة، والمستخدم لم يغادرها: الرجوع منها إلى الإعدادات (قرار 31 ديسمبر 2026)
 *   من طريق زر «ارجع إلى …» نفسه وبقفله. أول خطوة إلى أي شاشة أخرى تبدأ التبديل وتلغيه.
 */
let switchFlow = null;

function captureActiveSessionContext() {
  if (!sync?.signedIn || !sync.user?.userId) return null;
  const uid = sync.user.userId;
  const prof = sync.rows('profiles', (p) => p.user_id === uid)[0];
  const srvId = sync.localMode ? null : (sync.serverId || getResidency().serverId || DEFAULT_SERVER_ID);
  const savedSrv = srvId ? getSavedServer(srvId) : null;
  const srvUrl = sync.localMode ? '' : (savedSrv?.url || sync.baseUrl || endpoints().sync || '');
  return {
    localMode: Boolean(sync.localMode),
    serverId: srvId,
    serverUrl: srvUrl,
    userId: uid,
    displayName: prof?.display_name || sync.user.displayName || sync.user.username || 'حسابي',
    avatarKey: sync.localMode
      ? (prof?.avatar_key ?? sync.user.avatarKey ?? null)
      : resolveServerMediaUrl(prof?.avatar_key ?? sync.user.avatarKey ?? null, srvUrl),
  };
}

function startSwitchFlow({ keepActiveSession = true, fromSavedAccounts = false, direct = null } = {}) {
  switchFlow = {
    activeSession: keepActiveSession ? captureActiveSessionContext() : null,
    fromSavedAccounts: Boolean(fromSavedAccounts),
    direct,
  };
}

function clearSwitchFlow() {
  switchFlow = null;
}

/** كل انتقال يمر من هنا: خارج شاشات الدخول ينتهي المسار، وأول شاشة غير التي فُتحت من الإعدادات تبدأ التبديل. */
function noteSwitchRoute(name) {
  if (!GATE_ROUTE_NAMES.has(name)) clearSwitchFlow();
  else if (switchFlow?.direct && switchFlow.direct !== name) switchFlow = { ...switchFlow, direct: null };
}

function activeSwitchSession() {
  return switchFlow?.activeSession ?? null;
}

/**
 * الحساب الذي بدأ منه المسار ما زال هو القائم: لم يُربط خادم آخر ولم يُدخل حساب غيره. وحساب وُضع عليه رمز من جهاز آخر تسقط
 * جلسته ويبقى هو مقفلًا: قائم، ولا يُدخل إليه إلا برمزه (enterStanding).
 */
function sessionStands(ctx) {
  if (!ctx || !(sync.signedIn || sync.locked) || sync.user?.userId !== ctx.userId) return false;
  return ctx.localMode ? Boolean(sync.localMode) : !sync.localMode && (sync.serverId || DEFAULT_SERVER_ID) === ctx.serverId;
}
/** إلى التطبيق حيث كان. حساب صار مقفلًا يُسأل رمزه قبل أن يُرى منه شيء. */
async function enterStanding() {
  if (sync.locked) return showLock(() => void go({ name: 'v35' }));
  await go({ name: 'v35' });
}

async function resumeActiveSession() {
  const ctx = switchFlow?.activeSession;
  clearSwitchFlow();
  if (!ctx) {
    await go({ name: 'v35' });
    return;
  }
  if (sessionStands(ctx)) {
    await enterStanding();
    return;
  }
  if (ctx.localMode) {
    const localAcc = getLocalAccount(ctx.userId);
    if (localAcc) {
      await enterLocalAccountAndGoHome(localAcc);
      return;
    }
  } else if (ctx.serverUrl) {
    await rebindSync({ baseUrl: ctx.serverUrl, serverId: ctx.serverId, localMode: false });
    if (sync.signedIn && sync.user?.userId === ctx.userId) {
      setResidency({ mode: RESIDENCY_MODES.SERVER_ACCOUNT, serverId: ctx.serverId, accountId: ctx.userId });
      await enterStanding();
      return;
    }
  }
  await go({ name: 'welcome' });
}

/**
 * يُغلق أي نافذة منبثقة مفتوحة فوق شاشات التبديل أولًا (إنشاء حساب/انضمام/معالج Cloudflare/كلمة مرور/PIN).
 */
function dismissOpenGateModal() {
  // «اختر فانتاراك» فوق شاشة الحساب الذي دخله للتو: الرجوع تخطٍّ، لا عودة إلى الوجوه
  const chooser = document.querySelector('.vchoose');
  if (chooser) { chooser.querySelector('.vchoose__skip')?.click(); return true; }
  // «انتهت عضويتك» صفحة كاملة بصنف النوافذ نفسه (main): ليست نافذة فوق شيء، وإزالتها تترك شاشة سوداء
  const dialogs = [...document.querySelectorAll('.vacct:not(main), .vpin')];
  const top = dialogs.at(-1);
  if (!top) return false;
  // لوحة الرمز تعرف رجوعها (من مفتاح الاستعادة إلى الأرقام، أو الإلغاء، أو لا إلغاء): Escape نفسه. كانت الصفحة تحتها
  // ترجع واللوحة باقية فوقها. وقفل الحساب لا يُزال بالرجوع أبدًا (attachBackButton يعطيه حارس الخروج)
  if (top.classList.contains('vpin')) {
    if (!top.classList.contains('vpin--solid')) top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return true;
  }
  const closeBtn = top.querySelector('.vacct__close, [data-act="close"]');
  if (closeBtn) closeBtn.click();
  else top.remove();
  return true;
}

/**
 * الخطوة الواحدة للخلف داخل المسار الحالي فقط (لا تدخل الرئيسية أبدًا، ولا تعتمد على تاريخ تراكمي).
 */
function stepBackInSwitchPath(routeName) {
  if (dismissOpenGateModal()) return true;
  if (routeName === 'gate') {
    void go({ name: 'servers' });
    return true;
  }
  if (routeName === 'servers') {
    if (switchFlow?.direct === 'servers' && sessionStands(switchFlow.activeSession)) {
      void resumeActiveSession();
    } else if (switchFlow?.fromSavedAccounts) {
      switchFlow = { ...switchFlow, fromSavedAccounts: false };
      void go({ name: 'savedAccounts' });
    } else {
      void go({ name: 'welcome' });
    }
    return true;
  }
  if (routeName === 'localGate' || routeName === 'savedAccounts' || routeName === 'safeExit') {
    void go({ name: 'welcome' });
    return true;
  }
  return false;
}

function attachBackButton() {
  const app = globalThis.Capacitor?.Plugins?.App;
  if (!app?.addListener) return;
  const confirmExit = createExitGuard({
    notify: (lifetimeMs) => showToast({ title: 'اضغط رجوع مرة أخرى للخروج', lifetimeMs }),
  });
  app.addListener('backButton', () => {
    if (backFromUpdatePanel()) return;
    if (document.querySelector('.vpin--solid')) {
      if (confirmExit()) void app.exitApp?.();
      return;
    }
    if (dismissOpenGateModal()) return;
    if (state.back?.()) return;
    const { name } = state.route ?? {};
    if (name === 'welcome' || name === 'home' || name === 'v35' || name === 'local') {
      if (confirmExit()) void app.exitApp?.();
      return;
    }
    if (GATE_ROUTE_NAMES.has(name)) {
      if (stepBackInSwitchPath(name)) return;
      void app.exitApp?.();
      return;
    }
    void go({ name: 'v35' });
  });
}

/** أول مرة في عمر الجهاز: «اختر فانتاراك» ثم الرئيسية تحته بما اختاره. وغيرها الرئيسية مباشرة. */
async function goHomeFirstTime() {
  const chooser = choiceDue() ? await chooseLook({ section: readSection() }).catch(() => null) : null;
  try { await go({ name: 'home' }); } finally { chooser?.leave(); }
}

async function enterLocalAccountAndGoHome(acc) {
  clearSwitchFlow();
  await rebindSync({ baseUrl: '', serverId: null, localMode: true });
  await sync.enterLocalAccount(acc);
  setResidency({ mode: RESIDENCY_MODES.LOCAL_ACCOUNT, serverId: null, accountId: acc.userId });
  await goHomeFirstTime();
}

async function enterServerAccountAndGoHome(server, user) {
  clearSwitchFlow();
  const srvId = server?.id || sync.serverId || DEFAULT_SERVER_ID;
  const srvUrl = server?.url || endpoints().sync;
  const srvName = server?.name || sync.row('majlis_meta', 'main')?.name || 'خادم VANTARA';
  const rawSrvAvatar = server?.avatarKey ?? sync.row('majlis_meta', 'main')?.avatar_key ?? null;
  const srvAvatar = resolveServerMediaUrl(rawSrvAvatar, srvUrl);
  const prof = sync.rows('profiles', (p) => p.user_id === user.userId)[0];
  const userAvatar = resolveServerMediaUrl(prof?.avatar_key ?? user.avatarKey ?? null, srvUrl);
  saveServer({
    id: srvId,
    url: srvUrl,
    name: srvName,
    avatarKey: srvAvatar,
    membershipStatus: 'ACTIVE',
  });
  setResidency({ mode: RESIDENCY_MODES.SERVER_ACCOUNT, serverId: srvId, accountId: user.userId });
  addQuickAccount({
    serverId: srvId,
    userId: user.userId,
    username: user.username,
    displayName: prof?.display_name || user.displayName || user.username,
    avatarKey: userAvatar,
    serverName: srvName,
    serverAvatarKey: srvAvatar,
  });
  if (localMode) leaveLocalMode();
  startHeartbeat();
  void sync.pull();
  await goHomeFirstTime();
}

/**
 * ترحيل الخادم بأمان 100%:
 * 1) حفظ نسخة أمان تلقائية كاملة (VANTARA Passport v2) قبل أي خطوة.
 * 2) بناء الخادم الجديد عبر معالج Cloudflare.
 * 3) استعادة كامل بيانات المالك على الخادم الجديد.
 * 4) نشر عنوان الخادم الجديد (`migratedToUrl`) في الخادم القديم حتى ينتقل الأعضاء بضغطة واحدة، مع إبقاء الخادم القديم سليمًا كنسخة احتياطية.
 */
async function startSafeServerMigration() {
  if (sync.localMode || !sync.signedIn) return;
  const oldSync = sync;
  const oldServerId = sync.serverId || DEFAULT_SERVER_ID;
  const oldUserId = sync.user?.userId;
  const passport = await collectPassport({ sync }).catch(() => null);
  const safetySaved = oldUserId ? await saveSafetyPassportSnapshot(`${oldServerId}:${oldUserId}`, sync).catch(() => false) : false;
  if (!passport || !safetySaved) {
    showToast({ title: 'لم نبدأ نقل الخادم', body: 'تعذّر تجهيز نسخة أمان من بياناتك؛ احفظ «نسختي» من الإعدادات ثم أعد المحاولة' });
    return;
  }
  showToast({ title: 'حُفظت نسخة أمان من بياناتك ✓', body: 'الآن أنشئ الخادم الجديد وسيتم ترحيل بياناتك تلقائيًا' });
  openCreateServerWizard({
    getDeviceProof: getCurrentDeviceProof,
    onCompleted: async ({ server, ownerSpec, serverAvatarFile, scheduled }) => {
      await completeServerCreation({ server, ownerSpec, serverAvatarFile, scheduled, migrationPassport: passport, oldSync });
    },
  });
}

/** اختيارات المالك في معالج الإنشاء (lib/owner-setup.js): تُطبَّق بعد الدخول، أو تُؤجَّل لأول دخول إن تعذّر وقتها. */
const ownerSetup = createOwnerSetup({
  getSync: () => sync,
  saveServer,
  resolveMediaUrl: resolveServerMediaUrl,
  prepareAvatar: async (file) => (await import('./v35/media-encode.js')).prepareRoomAvatar(file),
  notify: showToast,
});
const applyOwnerSetup = (input) => ownerSetup.apply(input);
const takePendingOwnerSetup = (server, user) => ownerSetup.take(server, user);

async function completeServerCreation(created) {
  try {
    await openCreatedServer(created);
  } finally {
    // الخادم يعمل في كل حال، ومالكه يعرف ما ينقصه. نص طويل: يبقى أطول من التنبيه المعتاد
    if (created.scheduled === false) showToast({ title: 'خادمك يعمل بلا مهام مجدولة', body: SCHEDULE_REFUSED, lifetimeMs: 20_000 });
  }
}

async function openCreatedServer({ server, ownerSpec, serverAvatarFile = null, migrationPassport = null, oldSync = null }) {
  await rebindSync({ baseUrl: server.url, serverId: server.id, localMode: false });
  let accounts = [];
  for (let i = 0; i < 3; i += 1) {
    accounts = await sync.accounts().catch(() => []);
    if (accounts.length > 0) break;
    await new Promise((r) => setTimeout(r, 1200));
  }
  const ownerAcc = accounts.find((a) => a.username === ownerSpec?.username) || accounts[0];
  if (ownerAcc) {
    let signed = null;
    let signError = null;
    // الخادم الجديد قد يتأخر ثوانٍ على شبكة Cloudflare: محاولات قليلة قبل الحكم
    for (let i = 0; i < 3 && !signed; i += 1) {
      try {
        signed = await sync.signIn(ownerAcc.userId);
      } catch (error) {
        signError = error;
        if (i < 2) await new Promise((r) => setTimeout(r, 1200));
      }
    }
    if (!signed) {
      // لا يُرمى ما اختاره المالك (صورة الخادم وصورته ورمزه وكلمة سره) بصمت: يُطبَّق فور دخوله حسابه
      ownerSetup.defer({ serverId: server.id, userId: ownerAcc.userId, ownerSpec, serverAvatarFile });
      const code = String(signError?.code || signError?.status || signError?.message || 'unknown').slice(0, 40);
      showToast({ title: `أُنشئ خادم «${server.name}» ✓`, body: `تعذّر دخول حسابك الآن (${code}). صورتك ورمزك محفوظان على هذا الجهاز ويُطبَّقان فور دخولك.` });
      setResidency({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: server.id, accountId: null });
      await go({ name: 'gate', server });
      return;
    }
    const finalServer = await applyOwnerSetup({ server, ownerSpec, serverAvatarFile });
    if (migrationPassport) {
      // لا «اكتمل» قبل أن تصل البيانات فعلًا: الخادم القديم لا يُعلَن منقولًا إن لم تكتمل الاستعادة
      const moved = await restorePassport(migrationPassport, sync, { spaceKey: `${server.id}:${signed.userId}` }).catch((error) => ({ ok: false, error }));
      if (!moved.ok) {
        showToast({ title: 'أُنشئ الخادم لكن بياناتك لم تنتقل كاملة', body: String(moved.error?.message ?? 'رفض الخادم بعضها؛ الخادم القديم باقٍ كما هو، أعد النقل من «نسختي»') });
        return;
      }
      if (oldSync && typeof oldSync.updateServerMeta === 'function') {
        await oldSync.updateServerMeta({ migratedToUrl: server.url }).catch(() => {});
      }
      showToast({ title: 'اكتمل ترحيل الخادم وبياناتك ✓', body: 'يبقى الخادم القديم متاحًا كنسخة احتياطية ويُظهر عنوان الخادم الجديد لأعضائك' });
    }
    await enterServerAccountAndGoHome(finalServer, signed);
  } else {
    setResidency({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: server.id, accountId: null });
    await go({ name: 'gate', server });
  }
}

let entryHold = null;
function leaveEntry() {
  entryHold?.release();
  entryHold = null;
}

async function go(route) {
  noteSwitchRoute(route.name);
  state.route = route;
  state.back = null;
  // عالم الدخول واحد لكل شاشاته: يبقى ما دام الطريق بينها، ويُترك حين تُفتح الرئيسية (من يحرّكها يمسكه حتى تكتمل)
  if (GATE_ROUTE_NAMES.has(route.name)) entryHold ??= holdWorld(route.name === 'welcome' ? 'welcome' : 'gate', { network: true, over: false });
  if (GATE_ROUTE_NAMES.has(route.name)) entryHold.world.node.classList.remove('eworld--over'); // وإن كان فوق الرئيسية لصفحة أو قفل قبلها
  const activeSession = activeSwitchSession();
  // «ارجع إلى»: لحظة الدخول نفسها التي يدخل بها من اختار وجهه. كانت الرئيسية تظهر من خلال الجدار وهو يذوب
  const onResumeActive = activeSession ? async () => { const moment = playEntrance(); try { await moment.begun; await resumeActiveSession(); } catch (error) { moment.cancel(); throw error; } } : null;
  switch (route.name) {
    case 'welcome': {
      state.screen = 'GATE';
      if (switchFlow) switchFlow = { ...switchFlow, fromSavedAccounts: false };
      const known = [...listQuickAccounts(), ...listLocalAccounts()];
      if (!known.length && !listSavedServers().length && !activeSession) offerChoice();
      const node = screenWelcome({
        activeSession,
        onResumeActive,
        // لا خادم على الجهاز: قائمة فارغة لا تفيد، فيُفتح الانضمام فوقها مباشرة
        onServer: () => void go({ name: 'servers', open: listSavedServers().length ? null : 'join' }),
        onCreate: () => void go({ name: 'servers', open: 'create' }),
        faces: known,
        onFaces: () => void go({ name: 'savedAccounts' }),
        // لا حساب على الجهاز: صفحة إنشائه مباشرة، لا شاشة فارغة تطلب ضغطة أخرى
        onLocal: () => void go({ name: 'localGate', create: !listLocalAccounts().length }),
        onRestore: () => {
          // استعادة سريعة في حساب محلي جديد بضغطة واحدة
          const picker = document.createElement('input');
          picker.type = 'file';
          picker.accept = '.json,application/json';
          picker.onchange = async () => {
            const file = picker.files?.[0];
            if (!file) return;
            try {
              const raw = await file.text();
              // نسخة مشفّرة: كلمة المرور قبل إنشاء أي حساب، فلا يبقى حساب فارغ بعد إلغاء
              const doc = await parsePassport(raw).catch(async (error) => {
                if (error?.code !== 'PASSPORT_ENCRYPTED') throw error;
                const pass = globalThis.prompt?.('هذه النسخة مشفّرة. أدخل كلمة المرور:') ?? '';
                if (!pass) throw Object.assign(new Error('أُلغيت الاستعادة؛ لم يتغير شيء'), { code: 'CANCELLED' });
                return parsePassport(raw, pass);
              });
              const created = createLocalAccount({ displayName: 'نسختي المستعادة' });
              if (!created.ok) return;
              settleChoice(); // مظهره في نسخته
              await enterLocalAccountAndGoHome(created.account);
              const out = await restorePassport(doc, sync, { spaceKey: created.account.userId });
              showToast({ title: out.ok ? 'تمت استعادة نسختك ✓' : 'استُعيد جزء من نسختك', body: out.ok ? undefined : `وصل ${out.committed} من ${out.total}` });
            } catch (err) {
              showToast({ title: err?.message || 'تعذّرت قراءة ملف النسخة' });
            }
          };
          picker.click();
        },
      });
      mount(node);
      state.teardown = () => node.teardown?.();
      state.back = () => dismissOpenGateModal();
      return;
    }
    case 'servers': {
      state.screen = 'GATE';
      const backTarget = () => { stepBackInSwitchPath('servers'); };
      const openJoin = (initialUrl = '') => {
        openJoinServer({
          defaultDisplayName: activeSession?.displayName || sync.user?.displayName || '',
          initialUrl,
          onJoinedActive: async (srv) => {
            if (activeSession) {
              showToast({ title: `انضممت إلى «${srv.name}» ✓`, body: 'ادخله متى أردت' });
              await go({ name: 'servers' });
              return;
            }
            await rebindSync({ baseUrl: srv.url, serverId: srv.id, localMode: false });
            setResidency({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: srv.id, accountId: null });
            await go({ name: 'gate', server: srv });
          },
          onSavedPending: async (srv) => {
            showToast({ title: `أُرسل طلب انضمامك إلى «${srv.name}»`, body: 'حين يُقبل تجده هنا مفتوحًا' });
            await go({ name: 'servers' });
          },
        });
      };
      const openWizard = () => openCreateServerWizard({
        getDeviceProof: getCurrentDeviceProof,
        onCompleted: (payload) => completeServerCreation(payload),
      });
      const teardown = screenServersGate({
        mount,
        activeServerId: activeSession?.localMode ? null : (activeSession?.serverId || (sync.localMode ? null : (sync.serverId || getResidency().serverId))),
        activeSession,
        onResumeActive,
        onBack: backTarget,
        onRefreshGate: () => void go({ name: 'servers' }),
        onEnterServer: async (srv) => {
          await rebindSync({ baseUrl: srv.url, serverId: srv.id, localMode: false });
          setResidency({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: srv.id, accountId: null });
          await go({ name: 'gate', server: srv });
        },
        onJoinServer: (url = '') => openJoin(typeof url === 'string' ? url : ''),
        onCancelPending: async (srv) => {
          const out = await snapshotManager.cancelPending(srv.id);
          showToast({ title: out.ok ? 'تم إلغاء طلب الانضمام' : 'تعذّر إلغاء الطلب حاليًا' });
        },
        // «تحقق»: فحص واحد عند الطلب بدل الفحص الدوري
        onCheckPending: async () => {
          const decided = await snapshotManager.checkPending();
          if (decided.length) { if (state.route?.name === 'servers') void go({ name: 'servers' }); }
          else showToast({ title: 'لم يقرر مالك الخادم بعد' });
        },
        onFollowMigration: (srv) => openJoin(srv.migratedToUrl || ''),
        onCreateServer: openWizard,
      });
      if (route.open === 'join') openJoin();
      else if (route.open === 'create') openWizard();
      // فحص فوري للطلبات المعلّقة (PENDING -> ACTIVE) وتحديث اللقطات في الخلفية
      void snapshotManager.refreshServers({ force: false }).then((results) => {
        if (results.some((r) => r?.status === 'updated' || r?.status === 'ended')) afterSwap(() => { if (state.route?.name === 'servers') void go({ name: 'servers' }); });
      });
      // شاشة الانتظار: قرار المالك يظهر عند الرجوع إلى التطبيق أو بزر «تحقق»، بلا فحص دوري (server-snapshot.js: watchPending)
      const stopWatching = snapshotManager.watchPending({
        onResolved: () => afterSwap(() => { if (state.route?.name === 'servers') void go({ name: 'servers' }); }),
      });
      state.teardown = () => { stopWatching(); teardown?.(); };
      state.back = () => stepBackInSwitchPath('servers');
      return;
    }
    case 'localGate': {
      state.screen = 'GATE';
      const backTarget = () => { stepBackInSwitchPath('localGate'); };
      const teardown = screenLocalAccountsGate({
        mount,
        activeLocalUserId: activeSession?.localMode ? activeSession.userId : (sync.localMode ? sync.user?.userId : null),
        activeSession,
        onResumeActive,
        onBack: backTarget,
        create: Boolean(route.create),
        onRefreshGate: () => void go({ name: 'localGate' }),
        onSelectLocalAccount: (acc) => enterLocalAccountAndGoHome(acc),
      });
      state.teardown = teardown;
      state.back = () => stepBackInSwitchPath('localGate');
      return;
    }
    case 'savedAccounts': {
      state.screen = 'GATE';
      const backTarget = () => { stepBackInSwitchPath('savedAccounts'); };
      const teardown = screenSavedAccountsGate({
        mount,
        activeServerId: activeSession ? (activeSession.localMode ? null : activeSession.serverId) : (sync.localMode ? null : (sync.serverId || DEFAULT_SERVER_ID)),
        activeUserId: activeSession?.userId ?? sync.user?.userId ?? null,
        activeSession,
        onResumeActive,
        onBack: backTarget,
        onRefreshGate: () => void go({ name: 'savedAccounts' }),
        onAddAccountToQuickSwitch: () => {
          switchFlow = { ...(switchFlow ?? { activeSession }), fromSavedAccounts: true };
          void go({ name: 'servers' });
        },
        onSelectLocalAccount: (acc) => enterLocalAccountAndGoHome(acc),
        onSelectCloudAccount: async (item) => {
          const srv = getSavedServer(item.serverId);
          if (!srv) return;
          if (sync.localMode || sync.serverId !== srv.id) {
            await rebindSync({ baseUrl: srv.url, serverId: srv.id, localMode: false });
          }
          try {
            const signed = await sync.signIn(item.userId);
            await enterServerAccountAndGoHome(srv, signed);
          } catch {
            // إذا كان الحساب محميًا بـPIN أو كلمة مرور نفتح بوابة ذلك الخادم على نفس الحساب
            setResidency({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: srv.id, accountId: null });
            await go({ name: 'gate', server: srv });
          }
        },
      });
      state.teardown = teardown;
      state.back = () => stepBackInSwitchPath('savedAccounts');
      return;
    }
    case 'safeExit': {
      state.screen = 'GATE';
      const srv = getSavedServer(getResidency().serverId);
      const teardown = screenSafeExit({
        mount,
        serverName: srv?.name || 'الخادم',
        serverAvatarKey: srv?.avatarKey ?? null,
        sync,
        onContinueLocally: async () => {
          let collectError = null;
          const passport = sync.user?.userId ? await collectPassport({ sync }).catch((error) => { collectError = error; return null; }) : null;
          const localCreated = createLocalAccount({
            // الخادم يقبل اسمًا أطول من الحساب المحلي (32)
            displayName: [...(sync.user?.displayName || 'حسابي المحلي')].slice(0, 32).join('').trim() || 'حسابي المحلي',
            avatarKey: sync.rows('profiles', (p) => p.user_id === sync.user?.userId)[0]?.avatar_key ?? null,
          });
          // لا بديل صامتًا: كان يدخل أول حساب محلي على الجهاز، وقد يكون لغيره وبرمز، ويخلط فيه مكتبتك ثم يقول «مع كامل بياناتك»
          if (!localCreated.ok) {
            showToast({ title: 'لم تنتقل بعد، وبياناتك في مكانها', body: localCreated.error === 'local_account_limit_reached' ? `على هذا الجهاز ${localCreated.limit} حسابات محلية، وهو الحد. احذف واحدًا ثم أعد المحاولة` : localCreated.error === 'storage_full' ? 'ذاكرة التطبيق ممتلئة. افتح «التخزين» وأخلِ مساحة ثم أعد المحاولة' : 'تعذّر إنشاء حسابك على الجهاز. أعد المحاولة' });
            return;
          }
          const targetLocal = localCreated.account;
          await enterLocalAccountAndGoHome(targetLocal);
          const moved = passport ? await restorePassport(passport, sync, { spaceKey: targetLocal.userId }).catch((error) => ({ ok: false, error })) : null;
          showToast(moved?.ok
            ? { title: 'انتقلت للوضع المحلي مع كامل بياناتك ✓' }
            : { title: 'انتقلت للوضع المحلي، لكن بياناتك لم تنتقل كاملة', body: String((moved?.error ?? collectError)?.message ?? 'احفظ «نسختي» من الحساب السابق واستعدها هنا') });
        },
        onOpenServers: () => void go({ name: 'servers' }),
      });
      state.teardown = teardown;
      state.back = () => stepBackInSwitchPath('safeExit');
      return;
    }
    case 'gate': {
      state.screen = 'GATE';
      const activeSrv = route.server || getSavedServer(sync.serverId || getResidency().serverId);
      const teardown = await screenAccounts({
        sync,
        mount,
        activeSession,
        onResumeActive,
        onBack: () => { stepBackInSwitchPath('gate'); },
        onExitServer: () => void handleExplicitServerExit(),
        alive: () => state.route === route,
        onSignedIn: async (user) => enterServerAccountAndGoHome(await takePendingOwnerSetup(activeSrv, user), user),
        onLocal: () => go({ name: 'localGate' }),
      });
      state.teardown = teardown;
      state.back = () => stepBackInSwitchPath('gate');
      return;
    }
    case 'local':
      return screenLocal();
    case 'home':
      return screenV35('home');
    case 'library':
      return screenV35('library');
    case 'v35':
      // بلا صفحة: رجوعٌ إلى حيث كنت (المجلس، الإشعارات، صفحة العمل)
      return screenV35(route.page ?? (v35 ? null : 'home'));
    // «استكشاف» هو مدخل المصادر: من هنا تُقرأ المانجا والمانهوا مباشرة من
    // إضافات Keiyoushi عبر المحرّك المحلي، بلا خادم محتوى في الطريق. والمصادر
    // لا تظهر للقارئ: تُسأل كلها معًا وتُعرض نتائجها ككتالوج واحد.
    // `standalone` يعني: دخلنا من شاشة «اضبط عنوان الخادم» بلا حساب. عندها
    // يُخفى الشريط السفلي، فتبويباته تفتح شاشات تفترض حسابًا قائمًا.
    case 'explore':
    case 'discover':
      if (!route.standalone) return screenV35('discover');
    // falls through
    case 'sources':
      return screenCatalog({ ...screenDeps(), standalone: route.standalone });
    case 'work':
      return screenWork({
        ...screenDeps(),
        standalone: route.standalone,
        work: route.work,
      });
    case 'extReader':
      return screenExtReader({
        ...screenDeps(),
        sourceId: route.sourceId,
        manga: route.manga,
        chapter: route.chapter,
        work: route.work,
        back: route.back,
        standalone: route.standalone,
      });
    case 'frame':
      return screenFrameById(route.id, route.row);
    case 'friends':
    case 'majlis':
      return screenV35('majlis');
    case 'friend':
      screenV35(null);
      v35.openProfile(route.id);
      return;
    case 'notifications':
      return screenV35('notifications');
    case 'activity':
      screenV35(null);
      v35.openMajlis();
      return;
    case 'me':
      screenV35(null);
      v35.openProfile(sync.user?.userId);
      return;
    case 'recommendations':
      screenV35(null);
      v35.openMajlis('recs');
      return;
    case 'favorites':
    case 'readLater':
      return screenV35('library');
    case 'downloads':
      screenV35(null);
      v35.openDownloads();
      return;
    case 'settings':
      // بلا حساب (أول إقلاع أو عنوان خادم خاطئ) لا واجهة بعد: الشاشة البسيطة
      if (!sync.user) return screenSettings();
      return screenV35('settings');
    default:
      return screenV35('home');
  }
}


/**
 * الإعدادات.
 *
 * وجودها ليس تكميليًا: خادم المحتوى نفق منزلي وعنوانه يتغيّر، وبلا تعديله من
 * هنا يحتاج كل تغيير عنوان إصدار APK جديدًا وتثبيتًا على ثلاثة أجهزة.
 */
async function screenSettings() {
  state.screen = 'SETTINGS';
  const wrap = el('main', 'page');
  // الرجوع يعيد تشغيل منطق الإقلاع لا يقفز للرئيسية: قد لا يكون هناك عنوان
  // مضبوط أصلًا ولا جلسة، فالرئيسية حينها شاشة مكسورة لا وجهة
  wrap.append(topbar({ title: 'الإعدادات', back: () => void boot() }));
  const body = el('div', 'page__body');

  const current = endpoints();
  // The account-less first-run recovery screen still needs server setup.
  const mayConfigureServer = () => canManageDangerZone(sync) || (!sync.user && !syncConfigured());
  const form = el('form', 'form');

  const rows = [
    ['sync', 'خادم المزامنة (Cloudflare)', current.sync],
    ['api', 'خادم المحتوى (المكتبة والفصول)', current.api],
  ];
  const inputs = new Map();
  for (const [key, label, value] of rows) {
    const row = el('label', 'form__row');
    row.append(el('span', 'form__label', label));
    const input = el('input', 'form__input');
    input.value = value ?? '';
    input.placeholder = 'https://…';
    input.dir = 'ltr';
    row.append(input);
    inputs.set(key, input);
    form.append(row);
  }

  const save = el('button', 'btn', 'حفظ وإعادة التشغيل');
  save.type = 'submit';
  const note = el('p', 'form__note');
  form.append(save, note);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!mayConfigureServer()) return;
    setEndpoints({ sync: inputs.get('sync').value.trim(), api: inputs.get('api').value.trim() });
    note.textContent = 'حُفظ. جارٍ إعادة التشغيل…';
    // العنوانان يُقرآن مرة عند الإقلاع، فالتغيير يحتاج إعادة تحميل
    setTimeout(() => window.location.reload(), 400);
  });
  if (mayConfigureServer()) body.append(form);

  const facts = el('div', 'list');
  const version = appVersion();
  // حالة المزامنة أول سطر: «كتابات معلّقة: 12» وحدها لا تقول هل هي في الطريق
  // أم عالقة أم غير محفوظة أصلًا، وهذا الفرق هو كل ما يهمّ المستخدم
  const health = sync.health();
  const lines = [
    ['المزامنة', health.message],
    ['كتابات معلّقة', String(health.pending)],
    ...(health.quarantined > 0 ? [['عمليات معزولة', String(health.quarantined)]] : []),
    ['آخر كتابة وصلت', health.lastSuccessAt ? relativeTime(health.lastSuccessAt) : '—'],
    ['آخر سحب', health.lastSyncAt ? relativeTime(health.lastSyncAt) : '—'],
    ['النسخة', version ?? 'متصفح'],
    ['الحساب', sync.user?.username ?? '—'],
  ];
  for (const [label, value] of lines) {
    const row = el('div', 'list__row');
    const pill = el('span', 'pill', value);
    if (label === 'المزامنة' && health.state !== 'ok' && health.state !== 'syncing') {
      pill.classList.add('pill--warn');
    }
    row.append(el('span', null, label), pill);
    facts.append(row);
  }
  body.append(facts);

  if (health.quarantined > 0 && canManageDangerZone(sync)) {
    const retry = el('button', 'btn btn--ghost', 'إعادة محاولة المعزولات');
    retry.type = 'button';
    retry.addEventListener('click', () => {
      if (!canManageDangerZone(sync)) return;
      const count = sync.retryQuarantined();
      retry.disabled = true;
      retry.textContent = `أُعيدت ${count} عملية للطابور`;
    });
    body.append(retry);
  }

  // ── التنبيهات المنبثقة داخل التطبيق ──
  //
  // المفاتيح تتحكم في **المنبثق** وحده. الإشعار يبقى يصل الصندوق: من أطفأ
  // التنبيهات يريد ألا يُقطع عليه، لا أن يخسر توصية صديقه.
  const notifications = el('section', 'settings__block');
  notifications.append(el('h2', 'settings__title', 'التنبيهات داخل التطبيق'));
  notifications.append(
    el('p', 'settings__hint', 'الإطفاء يمنع التنبيه المنبثق فقط. الإشعارات تبقى في الصندوق.'),
  );

  const popups = popupSettings(sync.row('settings', sync.user?.userId));
  const applyPopups = (next) => {
    // شكل واحد للإعداد: `popupPatch` هو من يكتبه، فلا ينشأ شكلان
    sync.enqueue('settings.patch', { fields: popupPatch(next) });
  };

  const toggleRow = (label, checked, onChange) => {
    const row = el('label', 'switch');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = checked;
    box.addEventListener('change', () => onChange(box.checked));
    row.append(box, el('span', null, label));
    return row;
  };

  notifications.append(
    toggleRow('إظهار التنبيهات المنبثقة', popups.enabled, (enabled) => {
      applyPopups({ ...popups, enabled });
      void go({ name: 'settings' });
    }),
  );

  for (const [kind, label] of Object.entries(NOTIFICATION_LABELS)) {
    notifications.append(
      toggleRow(label, popups.kinds[kind] !== false, (on) => {
        applyPopups({ ...popups, kinds: { ...popups.kinds, [kind]: on } });
      }),
    );
  }
  body.append(notifications);

  if (canManageDangerZone(sync)) {
    const rebuild = el('button', 'btn btn--ghost', 'إعادة بناء البيانات المحلية');
    rebuild.type = 'button';
    rebuild.addEventListener('click', async () => {
      if (!canManageDangerZone(sync)) return;
      rebuild.disabled = true;
      rebuild.textContent = 'جارٍ إعادة البناء…';
      // الطابور لا يُمسّ: الكتابات غير المرسلة ليست جزءًا من المرآة
      await sync.resync();
      await go({ name: 'settings' });
    });
    body.append(rebuild);
  }

  const force = el('button', 'btn btn--ghost', 'مزامنة الآن');
  force.type = 'button';
  force.addEventListener('click', async () => {
    force.disabled = true;
    // ضغطة المستخدم تتجاوز التراجع الأُسّي: هو يعرف أن الشبكة عادت
    await sync.push({ force: true });
    await sync.pull();
    await refreshPresence();
    force.disabled = false;
    force.textContent = 'تمّت المزامنة';
  });
  body.append(force);

  wrap.append(body, bottomNav('home'));
  mount(wrap);
}

// ───────────────────────────── التحديث ─────────────────────────────

// ───────────────────────────── التحديث ─────────────────────────────
//
// السياسة المعتمدة للتحديثات:
// - 98% من التحديثات يدوية بالكامل: فحص التحديث وتنزيله وتطبيقه يبدأ من
//   «تحديث التطبيق» في الإعدادات فقط، ولا فحص ولا إزعاج تلقائي عند الإقلاع.
// - التحديث الإجباري = نادر جدًا (للقطوع الجذرية الحرجة فقط كاستثناء صريح).
let updatesStarted = false;

async function startUpdates() {
  if (updatesStarted) return;
  updatesStarted = true;
  // اعتماد صحة الواجهة يحافظ على الرجوع الآمن، بلا نافذة ولا تنزيل تلقائي.
  await reportHealthy();
  // بعد أن تهدأ الشاشة ويفرغ خيطها: هل نزل جديد؟ علامة «!» فقط (lib/update-mark.js)
  const ask = () => void askQuietly(newestVersion);
  setTimeout(() => (globalThis.requestIdleCallback ? globalThis.requestIdleCallback(ask, { timeout: 30_000 }) : ask()), 20_000);
}

/** رقم الجديد لهذه المنصة، أو null إن لا جديد، أو undefined إن لم يُعرف. المتصفح يحدّث نفسه. */
async function newestVersion() {
  if (supports('webUpdate')) return undefined;
  if (globalThis.VantaraDesktopUpdates) return globalThis.VantaraDesktopUpdates.peek?.();
  const found = await findUpdate({ force: true }).catch(() => undefined);
  return found === undefined || found === null ? undefined : found.apk?.version ?? found.web?.version ?? null;
}

/** `force`: من «تحديث التطبيق» في الإعدادات — الواجهة الجديدة تُطبَّق فورًا. */
async function checkUpdates({ force = false } = {}) {
  if (!force) return null;
  if (supports('webUpdate')) {
    const { checkForUpdates } = await import('./pwa/update.js');
    try {
      const status = await checkForUpdates(await navigator.serviceWorker?.getRegistration(), {
        onReady: showWebUpdate,
        // «جارٍ تنزيل» ثم صمت إلى الأبد إن انقطع التنزيل: النسخة الحالية باقية، والإعادة بيده
        onFailed: () => showToast({ title: 'لم يكتمل تنزيل التحديث', body: 'نسختك الحالية تعمل كما هي. تأكد من الاتصال وأعد «تحديث التطبيق»' }),
      });
      if (force && status === 'installing') showToast({ title: 'جارٍ تنزيل تحديث PWA', body: 'سيظهر زر التحديث بعد اكتمال التنزيل' });
      return status === 'current' ? null : { web: true, status };
    } catch (error) {
      if (force) throw error;
      return null;
    }
  }
  // لويندوز قناة مستقلة لا تعرض تحديث APK باعتباره مثبتًا للكمبيوتر.
  if (globalThis.VantaraDesktopUpdates) {
    // التحديث المتاح يظهر في بطاقة update-check (تنزيل بموافقة)؛ «محدثة» يعرضها زر الإعدادات.
    const result = await globalThis.VantaraDesktopUpdates.check({ force });
    noteUpdate(result.update?.version ?? null);
    return result.update ? { desktop: result.update } : null;
  }
  const found = await findUpdate({ force });
  if (!found) return null;
  noteUpdate(found.apk?.version ?? found.web?.version ?? null);
  if (found.web) {
    const staged = await stageWeb(found.web);
    if (force && !(staged && await activateStaged())) showToast({ title: 'تعذّر تنزيل تحديث الواجهة', body: 'لم يتغيّر شيء. تأكد من الاتصال والمساحة ثم أعد المحاولة' });
  } else if (force && found.device?.staged) {
    if (!await activateStaged()) showToast({ title: 'تعذّر تطبيق التحديث', body: 'أغلق التطبيق وافتحه من جديد' });
  }
  if (found.apk && (force || !dismissedRecently(found.apk))) showApkUpdate(found.apk);
  return found.web || found.apk || (force && found.device?.staged) ? found : null;
}

/**
 * «يوجد تحديث جديد» وزرّ «تثبيت». الاختياري يُؤجَّل يومًا بـ×؛ الإجباري
 * (`minimumSupportedVersionCode`) يغطي الشاشة حتى يُثبَّت.
 */
function showApkUpdate(apk) {
  if (apk?.required) {
    showForceUpdate({ apk, version: apk.version });
    return;
  }
  const panel = openUpdatePanel({
    version: apk.version, current: appVersion(), size: apk.size, notes: apk.changelog,
    onLater: () => dismiss(apk),
    start: async (ui) => {
      const out = await installApk(apk, {
        onProgress: (p, bytes) => ui.progress(p, bytes),
        onResult: (status, message) => {
          // سبب أندرويد الحرفي يظهر مع الرسالة: «تعارض» لا يعني دائمًا مفتاحًا مختلفًا
          const why = message ? ` (${message})` : '';
          if (status === 'cancelled') ui.idle('أُلغي التثبيت. اضغط «ثبّت» متى شئت', 'ثبّت');
          else if (status === 'storage') ui.idle(`المساحة لا تكفي. أفرغ مساحة وجرّب${why}`);
          else if (status === 'conflict') ui.idle(`أندرويد رفض التحديث لتعارض مع النسخة المثبتة${why}`);
          else if (status !== 'success') ui.idle(`لم يكتمل التثبيت${why}. جرّب من جديد`);
        },
      });
      if (out.needsPermission) {
        // أندرويد يسأل مرة: «السماح من هذا المصدر». الرجوع منه يكمل وحده
        ui.idle('فعّل «السماح من هذا المصدر» ثم ارجع', 'أكمل');
        const resume = async () => {
          if (document.visibilityState !== 'visible') return;
          document.removeEventListener('visibilitychange', resume);
          if ((await canInstall()) && panel.node.isConnected) panel.press();
        };
        document.addEventListener('visibilitychange', resume);
      } else if (out.error) ui.idle(APK_ERRORS[out.error] ?? `لم يكتمل التنزيل. جرّب من جديد (${String(out.error).slice(0, 80)})`);
      else ui.idle('نزل كامل. أكّد «تحديث» في شاشة أندرويد', 'ثبّت');
    },
  });
}
globalThis.__vantaraCheckUpdate = (opts) => checkUpdates(opts);
globalThis.__vantaraPreviewForceUpdate = (version = '0.0.232') => showForceUpdate({ version, preview: true });
globalThis.addEventListener?.('vantara:update-required', (event) => {
  const detail = event?.detail ?? {};
  showForceUpdate({
    version: detail.minVersion ?? detail.version ?? null,
    desktop: detail.desktop ?? null,
    apk: detail.apk ?? null,
    updateUrl: detail.updateUrl ?? undefined,
  });
});

// ───────────────────────────── الإقلاع ─────────────────────────────

// تطبيق أندرويد يحمل ملفاته على الجهاز ولا يحتاج العامل؛ تسجيله هناك يفشل في كل إقلاع («An unknown error occurred
// when fetching the script»، كشفته رحلة المحاكي 4 ديسمبر 2026). الويب وويندوز كما هما.
if ('serviceWorker' in navigator && globalThis.Capacitor?.getPlatform?.() !== 'android') {
  // الويب: أول تثبيت للعامل لا يعيد التحميل؛ التحديث يُطبَّق حين يطلبه الشخص فقط
  // (pwa/update.js). تسجيل العامل يبقي دعم التشغيل دون اتصال.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker
    .register('/sw.js')
    .catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (supports('webUpdate') && !hadController) return;
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
  if (supports('webUpdate')) void import('./pwa/update.js').then((m) => m.justUpdated() && unseenRelease() && setTimeout(showWhatsNew, 1500));
}

/** نتيجة الفحص اليدوي: تأكيد تطبيق نسخة PWA الجاهزة. */
function showWebUpdate(apply) {
  openUpdatePanel({ version: 'جاهز للتثبيت', current: appVersion() ?? RELEASE.version, action: 'حدّث وأعد الفتح', start: () => apply() });
}

/** «ما الجديد» مرة بعد تحديث طبّقه الشخص: المشترك + ما يخص منصته. */
function showWhatsNew() {
  const platform = supports('webUpdate') ? 'pwa' : 'apk';
  const [latest] = releaseNotesFor(platform);
  if (!latest || document.querySelector('.vupdate')) return;
  const bar = el('div', 'vupdate');
  bar.setAttribute('role', 'status');
  const card = el('div', 'vupdate__card');
  const copy = el('div', 'vupdate__copy');
  copy.append(el('strong', null, `${RELEASE.product} ${platform === 'pwa' ? 'PWA' : 'APK'} · ${appVersion() ?? latest.version}`));
  const list = el('ul', 'vupdate__notes');
  for (const item of latest.items) list.append(el('li', null, item.text));
  copy.append(list);
  const done = el('button', 'vupdate__later', '×');
  done.type = 'button';
  done.setAttribute('aria-label', 'إغلاق');
  done.addEventListener('click', () => bar.remove());
  card.append(copy, done);
  bar.append(card);
  document.body.append(bar);
}

/**
 * التنبيهات الجانبية للإشعارات الواصلة.
 *
 * الصندوق يستلم دائمًا؛ هذا المنبثق وحده. `notification.seen` يُرسل بعد العرض
 * فلا يتكرر التنبيه عند كل مزامنة، والعرض لا يُحتسب قراءة: العنصر يبقى غير
 * مقروء في الصندوق حتى يفتحه المستخدم.
 */
/** ما عُرض في هذه الجلسة. الحالة في D1 تتأخر دورة مزامنة، فلا نعيد العرض. */
const toastedIds = new Set();

/** إشعارات الجوال والتطبيق مغلق (Android فقط؛ lib/phone-notify.js). */
let phone = createPhoneNotify({
  plugin: globalThis.Capacitor?.Plugins?.PhoneNotify ?? null,
  endpoint: String(config.sync ?? '').replace(/\/+$/, ''),
  authHeader: () => sync.authorizationHeader,
});
function syncPhoneNotify() {
  const userId = sync.user?.userId ?? null;
  void phone.ensure(sync.signedIn ? userId : null, phoneWanted(userId ? sync.row('settings', userId) : null));
}

/** المتصفح في الخلفية: إشعار النظام، إن سمح به صاحبه وأبقى «إشعارات الجهاز». */
function browserNotify(row) {
  const viewerId = sync.user?.userId;
  if (!viewerId || toastedIds.has(row.id) || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!phoneWanted(sync.row('settings', viewerId))) return;
  const actorRow = sync.row('profiles', row.actor_id);
  const told = describeNotification(row, actorRow?.display_name ?? 'صديق', recommendationAbout(row, sync.rows));
  toastedIds.add(row.id);
  try {
    const shown = new Notification(told.title, { body: told.body, tag: row.id, icon: told.image ?? actorRow?.avatar_key ?? '/icons/icon-192.png' });
    shown.onclick = () => {
      globalThis.focus?.();
      openNotificationTarget(notificationLinkTarget(`${row.link ?? 'vantara://notifications'}`) , row.id);
      shown.close();
    };
    sync.enqueue('notification.seen', { id: row.id });
  } catch {
    toastedIds.delete(row.id);
  }
}

/** فتح ما يشير إليه الإشعار (من الجوال أو المتصفح)، وتعليمه مقروءًا. */
function openNotificationTarget(target, readId = target?.read) {
  if (!target) return;
  if (readId) sync.enqueue('notification.read', { id: readId });
  const open = target.open;
  if (open.name === 'together') {
    screenV35(null);
    const invite = sync.rows('together_invites', (x) => x.code === open.code)[0] ?? null;
    void v35?.together?.joinByCode?.(open.code, invite);
  } else if (open.name === 'series') {
    screenV35(null);
    v35?.openRef?.(open.ref);
  } else if (open.name === 'chat') {
    screenV35(null);
    v35?.openChat?.(open.conv, open.message);
  } else if (open.name === 'frame') void go({ name: 'frame', id: open.id });
  else if (open.name === 'majlis') void go({ name: 'majlis' });
  else void go({ name: 'notifications' });
}
// التطبيق كان مغلقًا وفُتح من الإشعار: الرابط يُقرأ بعد أن تقوم الواجهة
void globalThis.Capacitor?.Plugins?.App?.getLaunchUrl?.()?.then?.((launch) => {
  const target = notificationLinkTarget(launch?.url);
  if (target) setTimeout(() => sync.signedIn && openNotificationTarget(target), 1500);
})?.catch?.(() => {});
watchDetachedImages();
globalThis.Capacitor?.Plugins?.App?.addListener?.('appUrlOpen', (event) => {
  const target = notificationLinkTarget(event?.url);
  if (target) openNotificationTarget(target);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') phone.nudge();
});

function toastNewNotifications() {
  const viewerId = sync.user?.userId;
  if (!viewerId) return;
  const settings = popupSettings(sync.row('settings', viewerId));
  const rows = toastable(
    sync.rows('notifications', (row) => row.user_id === viewerId),
    { viewerId, settings },
  );

  // التطبيق في الخلفية: لا منبثق لا يراه أحد ثم يُعلَّم «معروضًا». في Android يعرضه الجوال
  // (فحص فوري)، وفي المتصفح إشعار النظام إن سمح به؛ وإلا يبقى لأول ما يرجع
  if (document.visibilityState !== 'visible') {
    if (phone.native) phone.nudge();
    else for (const row of rows) browserNotify(row);
    return;
  }
  const fresh = rows.filter((row) => !toastedIds.has(row.id));
  // أكثر من واحد دفعة (رجعت بعد غياب): تنبيه واحد يقول ما فيها ويفتح الصندوق
  if (fresh.length > 1) {
    const told = fresh.map((row) => describeNotification(row, sync.row('profiles', row.actor_id)?.display_name ?? 'صديق', recommendationAbout(row, sync.rows)));
    for (const row of fresh) { toastedIds.add(row.id); sync.enqueue('notification.seen', { id: row.id }); }
    const last = sync.row('profiles', fresh.at(-1).actor_id);
    showToast({ ...digestNotifications(told), avatar: last ? { src: last.avatar_key ?? null, name: last.display_name ?? '' } : null, onOpen: () => void go({ name: 'notifications' }) });
    return;
  }
  for (const row of rows) void toastOne(row);
}

async function toastOne(row) {
  // `notification.seen` كتابة تمرّ بالطابور: بين العرض ووصول `seen` في
  // السحب التالي قد تصل فروقات أخرى، فبلا هذا الحرس يظهر نفس التنبيه مرتين
  if (toastedIds.has(row.id)) return;
  toastedIds.add(row.id);
  // رسالة خاصة: محادثتها أمامك الآن فلا تنبيه فوقها، وإلا يُقال ما فيها (الخادم لا يعرفه، وهذا الجهاز يفتحه)
  const chat = row.kind === 'MESSAGE' ? notificationLinkTarget(row.link)?.open : null;
  const conv = chat?.name === 'chat' ? chat.conv : null;
  if (conv && v35?.showing?.(conv)) { sync.enqueue('notification.read', { id: row.id }); return; }
  const word = conv ? await v35?.lastWord?.(conv) : null;
  const actorRow = sync.row('profiles', row.actor_id);
  const actor = actorRow?.display_name ?? 'صديق';
  // نفس صياغة شاشة الإشعارات: «مشعل أرسل لك فريم» لا «إشعار جديد»
  const frameId = frameIdFromLink(row.link);
  const frame = frameId ? sync.row('frames', frameId) : null;
  const majlisKind = String(row.link ?? '').startsWith('vantara://majlis/') ? row.link.split('/')[3] : null;
  // صياغة واحدة للمنبثق والصندوق وإشعار الجوال (lib/notifications.js)
  const told = describeNotification(row, actor, recommendationAbout(row, sync.rows));
  const title = row.kind === 'FRAME' && frame?.broadcast ? `${actor} شارك فريمًا مع الجميع` : told.title;
  const body = word ?? told.body;
  // دعوة «مشاهدة معًا»: الضغط يدخل الغرفة لا صفحة العمل (بلاغ المالك)
  const togetherCode = togetherInvite(row, actor)?.code ?? null;
  showToast({
    title,
    body,
    avatar: row.actor_id ? { src: actorRow?.avatar_key ?? null, name: actor } : told.image ? { src: told.image, name: told.title } : null,
    onOpen: () => {
      sync.enqueue('notification.read', { id: row.id });
      if (togetherCode) {
        // الضغط يدخلك الغرفة نفسها (كبطاقة الدعوة في الإشعارات والمجلس)، لا صفحة العمل
        screenV35(null);
        const invite = sync.rows('together_invites', (x) => x.code === togetherCode)[0] ?? null;
        void v35?.together?.joinByCode?.(togetherCode, invite);
      } else if (frameId) void go({ name: 'frame', id: frameId });
      // الترشيح والرسالة في محادثتهما، كما يفتحهما صندوق الإشعارات
      else if (majlisKind || row.kind === 'MESSAGE' || row.kind === 'RECOMMENDATION') { screenV35(null); v35?.openNotice?.(row); }
      else if (row.series_ref) {
        screenV35(null);
        v35.openRef(row.series_ref, row.kind === 'NEW_UNIT' ? told.title : row.body ?? undefined);
      }
      else void go({ name: 'notifications' });
    },
  });
  // عُرض: لا يعود يظهر، ويبقى غير مقروء
  sync.enqueue('notification.seen', { id: row.id });
}

// قائمة الإضافات في حسابك (المرحلة 3، قرار المالك: تلقائية): ما تثبّته أو تحذفه يُكتب لحسابك، وجهازك الآخر يطابقه.
// الكود على الجهاز دائمًا؛ الحساب يحفظ القائمة فقط (lib/extension-sync.js). بلا حساب أو بلا محرك إضافات: لا شيء.
// ومستودع لا يعرفه هذا الجهاز ينتظر ضغطة واحدة (lib/extension-consent.js).
function bindExtensionSync() {
  const bound = startExtensionSync({ sync, target: () => engine.syncTarget?.() ?? null, onPending: (list) => showExtensionConsent(list, (repository, yes) => bound.decide(repository, yes)) });
  return bound;
}
let extensionSync = syncConfigured() ? bindExtensionSync() : null;
engine.onLocalExtensionChange?.((change) => void extensionSync?.onLocal(change));
// بعد أن تظهر الواجهة: لا يبطئ الإقلاع
if (extensionSync) setTimeout(() => void extensionSync?.reconcile(), 8000);

// الفروقات في الخلفية. لا تلمس الشاشة إلا عبر الترقيع الجزئي.
function handleSyncChange(tables) {
  if (tables.some((table) => table === 'settings' || table === 'session')) void extensionSync?.reconcile();
  if (tables.some((table) => table === 'accounts' || table === 'settings' || table === 'session')) refreshSourceEntitlement();
  // PIN أُضيف من جهاز آخر وانتهت الجلسة: قفل فوق الشاشة الحالية لا طرد منها
  if (tables.includes('session') && sync.locked && state.screen !== 'GATE') showLock();
  if (tables.includes('accounts')) followAccountState();
  if (tables.includes('notifications')) toastNewNotifications();
  if (tables.some((table) => table === 'session' || table === 'settings' || table === 'accounts')) syncPhoneNotify();
  if (tables.includes('session')) setTimeout(askNewPinAfterReset, 900);
}
syncUnsub = sync.onChange(handleSyncChange);

// لقطات كل الخوادم المحفوظة (هويتها وعضويتها): بحد أقصى مرة كل ساعة لكل خادم أثناء ظهور التطبيق فقط، وغير المتغير 304
const snapshotManager = createServerSnapshotManager();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void snapshotManager.refreshServers();
});
setInterval(() => {
  if (document.visibilityState === 'visible') void snapshotManager.refreshServers();
}, 10 * 60_000);

/** دخل بمفتاح الاستعادة فأُزيل الـPIN: يضع رقمًا جديدًا الآن (يقدر يؤجله من الإعدادات). */
function askNewPinAfterReset() {
  let cleared = null;
  try {
    cleared = sessionStorage.getItem('vantara.pinCleared');
  } catch {
    cleared = null;
  }
  if (!cleared || cleared !== sync.user?.userId || sync.locked || document.querySelector('.vpin')) return;
  try {
    sessionStorage.removeItem('vantara.pinCleared');
  } catch {
    // مرة واحدة على الأقل في هذه الجلسة
  }
  const profile = sync.rows('profiles', (p) => p.user_id === cleared)[0];
  const name = profile?.display_name || sync.user?.displayName || '';
  pinPad({
    mode: 'create',
    title: 'رقم جديد',
    subtitle: 'حُذف رقمك القديم. اختر رقمًا جديدًا لحسابك',
    avatar: profile?.avatar_key ?? null,
    initial: initialOf(name),
    cancelLabel: 'لاحقًا',
    submit: async (pin) => {
      const out = await sync.setPin(pin).catch(() => ({ ok: false }));
      return out?.ok ? { ok: true } : { error: 'other', message: 'تعذّر الحفظ. حاول من جديد' };
    },
    onDone: () => showToast({ title: 'تم', body: 'رقمك الجديد محفوظ' }),
  });
}
syncPhoneNotify();
// النبض هو من يكتشف الجديد (ومعه استعادة نسخة على الخادم: رقم أقل) ويسحبه؛ هذا السحب شبكة أمان لا أكثر
setInterval(() => {
  if (!sync.localMode && document.visibilityState === 'visible') void sync.pull();
}, 30 * 60_000);
// نبض تكيّفي: 4 ثوانٍ داخل المجلس/Together، و15 ثانية في بقية الشاشات، ويبطؤ حين لا يلمس أحد الشاشة
// (lib/request-pace.js)، وصفر طلبات في الخلفية
let lastPulseAt = 0;
let lastInputAt = Date.now();
const noteInput = () => {
  const wasIdle = Date.now() - lastInputAt >= IDLE_AFTER_MS;
  lastInputAt = Date.now();
  // عاد بعد غياب: الجديد يصله الآن لا في الدورة القادمة
  if (wasIdle && !sync.localMode && document.visibilityState === 'visible') void sync.pulse();
};
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(type, noteInput, { capture: true, passive: true });
setInterval(() => {
  if (sync.localMode || document.visibilityState !== 'visible') return;
  // كان يبحث عن أصناف حُذفت مع المجلس القديم، فبقيت المحادثة المفتوحة على 15 ثانية، ودقيقة بلا لمس (2 يناير 2027)
  const hot = state.screen === 'FRIENDS';
  const now = Date.now();
  const interval = pulseInterval({ hot, idleMs: now - lastInputAt });
  // نبضة حضور أعادت رقم المزامنة للتو تكفي عن هذه
  if (now - Math.max(lastPulseAt, sync.pulsedAt ?? 0) < interval - 250) return;
  lastPulseAt = now;
  void sync.pulse();
}, 4_000);
setInterval(() => {
  if (!sync.localMode && document.visibilityState === 'visible') void sync.push();
}, 15_000);

/**
 * حُذف حسابك أو انتهت عضويتك من جهاز آخر (الحالة تصل بالمزامنة): في المهلة شاشة
 * تقول ذلك وتختفي وحدها إن تراجع، وبعد انتهاء العضوية أو المسح النهائي ننتقل إلى
 * VANTARA Safe Exit مع إبقاء بياناتك الشخصية كاملة على جهازك.
 */
let pendingNotice = null;
let verifyingDeletion = false;
let leavingEndedMembership = false;
function followAccountState() {
  if (!sync.user || sync.localMode || sync.deletingHere || state.screen === 'GATE') return;
  if (sync.membershipEnded) {
    // المالك أنهى العضوية: نسخة Passport من المرآة المحلية أولًا (بلا شبكة)، ثم «الخروج الآمن» بخياراته
    if (leavingEndedMembership) return;
    leavingEndedMembership = true;
    const endedUserId = sync.user.userId;
    const endedServerId = sync.serverId || DEFAULT_SERVER_ID;
    void saveSafetyPassportSnapshot(`${endedServerId}:${endedUserId}`, sync).catch(() => {}).then(async () => {
      enterSafeExit(endedServerId, endedUserId);
      dropV35();
      await go({ name: 'safeExit' });
    }).finally(() => { leavingEndedMembership = false; });
    return;
  }
  const accountState = sync.accountState;
  if (accountState !== 'PENDING_DELETE') {
    pendingNotice?.remove();
    pendingNotice = null;
  }
  if (accountState === 'DELETED') {
    if (verifyingDeletion) return;
    verifyingDeletion = true;
    const affectedUserId = sync.user.userId;
    const affectedServerId = sync.serverId || DEFAULT_SERVER_ID;
    // The local mirror can contain a stale tombstone from a previously deleted
    // account. Never sign out or destroy unsent edits on that evidence alone.
    void sync.verifyDeletedAccount().then(async (result) => {
      if (result !== 'deleted' || sync.user?.userId !== affectedUserId || sync.deletingHere || sync.accountState !== 'DELETED') return;
      await saveSafetyPassportSnapshot(`${affectedServerId}:${affectedUserId}`, sync).catch(() => {});
      enterSafeExit(affectedServerId, affectedUserId);
      dropV35();
      await go({ name: 'safeExit' });
    }).catch(() => {
      // Offline is not deletion. Preserve the session and queued edits.
    }).finally(() => { verifyingDeletion = false; });
    return;
  }
  if (accountState === 'PENDING_DELETE' && !pendingNotice) {
    pendingNotice = el('div', 'vdel');
    pendingNotice.setAttribute('role', 'alertdialog');
    const box = el('div');
    box.append(el('h2', 'vdel__title', 'هذا الحساب يُحذف الآن'));
    box.append(el('p', 'vdel__text', 'بدأ حذفه من جهاز آخر. لو تراجع صاحبه يرجع كل شيء كما كان.'));
    const out = el('button', 'vdel__undo', 'تبديل الحساب');
    out.type = 'button';
    out.onclick = () => {
      pendingNotice?.remove();
      pendingNotice = null;
      void switchToAccountGate();
    };
    box.append(out);
    pendingNotice.append(box);
    document.body.append(pendingNotice);
  }
}

/**
 * قفل الحساب: عليه PIN وما أُدخل منذ فُتح التطبيق. الرمز قبل أي شاشة، وإذن
 * الجلسة يبقى على الجهاز حتى يبدّل الحساب أو يسجل الخروج. «تبديل الحساب»
 * مخرج دائم: لا أحد يُحبس خلف رمز لا يعرفه.
 */
let lockOpen = false;
function showLock(onUnlocked = () => {}) {
  if (lockOpen || !sync.user) return;
  lockOpen = true;
  const me = sync.user;
  const profile = sync.rows('profiles', (p) => p.user_id === me.userId)[0];
  const name = profile?.display_name || me.displayName || me.username || '';
  pinPad({
    mode: 'enter',
    digits: me.pinDigits,
    solid: true,
    title: name,
    subtitle: 'اكتب رمز الحساب',
    avatar: profile?.avatar_key ?? null,
    cancelLabel: 'تبديل الحساب',
    submit: async (pin) => {
      try {
        await sync.unlock(pin);
        return { ok: true };
      } catch (error) {
        if (error?.code === 'pin_wrong' || error?.code === 'pin_locked') return { error: error.code, retryAt: error.retryAt };
        if (!error?.status) return { error: 'network' };
        return { error: 'other', message: 'تعذّر فتح الحساب. اختر «تبديل الحساب»' };
      }
    },
    // نسي رمزه وعنده كلمة مرور: تكفيه هنا كما في شاشة الحسابات (screens/accounts.js)، بلا انتظار مفتاح من المالك
    forgotPassword: Boolean(me.hasPassword),
    // حساب على الجهاز وحده: لا خادم يعرف رمزه، فلا يُطلب مفتاح لا يوجد من يرسله
    ...(sync.localMode ? { forgotNote: LOCAL_PIN_LOST } : { forgot: async (key) => {
      const isKey = /^\s*vntr/i.test(key);
      try {
        await sync.signIn(me.userId, me.hasPassword && !isKey ? { forgotPin: true, password: key } : { resetKey: key });
        return { ok: true };
      } catch (error) {
        if (error?.code === 'password_wrong') return { message: 'كلمة المرور غير صحيحة' };
        if (error?.code === 'password_locked') return { message: 'محاولات كثيرة. انتظر قليلًا ثم حاول' };
        if (error?.code === 'reset_key_wrong') return { message: 'المفتاح غير صحيح أو انتهى أو استُعمل' };
        if (error?.code === 'account_suspended') return { message: 'هذا الحساب موقوف. كلّم المالك' };
        return { message: error?.status ? 'تعذّر الدخول. حاول من جديد' : 'لا اتصال. حاول من جديد' };
      }
    } }),
    onDone: () => {
      lockOpen = false;
      onUnlocked();
    },
    onCancel: () => {
      lockOpen = false;
      void switchToAccountGate();
    },
  });
}

async function boot() {
  // شاشة الدخول أو الرئيسية قد تنتظر الشبكة؛ واجهةٌ رسمت شيئًا وما زالت حيّة
  // سليمة، فلا يرجع عنها المراقب لأن الجوال بلا إنترنت
  setTimeout(() => {
    if (mountedOnce) void startUpdates();
  }, 6_000);
  attachBackButton();
  // Pair a clean APK before the account gate can issue /v1/session.
  // رابط قديم أو bridge native معطوب لا يجوز أن يمنع واجهة التطبيق من الإقلاع.
  await nativeLinksReady.catch(() => {});
  await hydrateLocalMediaAssets().catch(() => {});
  await sync.ready;

  // الترحيل الصامت للمستخدمين الحاليين (خادم Ngm): لا تظهر شاشة الترحيب أبدًا لمن لديه جلسة قائمة
  const migrated = migrateLegacyResidency({
    defaultSyncUrl: config.sync,
    session: sync.user ? { user: sync.user } : null,
    majlisMeta: sync.row('majlis_meta', 'main'),
  });
  const residency = migrated.residency;

  if (residency.mode === RESIDENCY_MODES.SAFE_EXIT) {
    await go({ name: 'safeExit' });
    void startUpdates();
    return;
  }

  if (residency.mode === RESIDENCY_MODES.UNSET) {
    // له حساب على هذا الجهاز: وجهه أمامه من أول إطار، بلا عرض ولا انتظار
    await go({ name: listQuickAccounts().length || listLocalAccounts().length ? 'savedAccounts' : 'welcome' });
    void startUpdates();
    return;
  }

  if (residency.mode === RESIDENCY_MODES.SERVERS_LIST) {
    await go({ name: 'servers' });
    void startUpdates();
    return;
  }

  if (residency.mode === RESIDENCY_MODES.LOCAL_GATE) {
    await go({ name: 'localGate' });
    void startUpdates();
    return;
  }

  if (residency.mode === RESIDENCY_MODES.LOCAL_ACCOUNT) {
    const acc = getLocalAccount(residency.accountId);
    if (!acc) {
      setResidency({ mode: RESIDENCY_MODES.LOCAL_GATE, serverId: null, accountId: null });
      await go({ name: 'localGate' });
      void startUpdates();
      return;
    }
    // رمزه وُعد أنه «يُطلب عند فتح التطبيق»: يُسأل قبل الدخول، كحساب الخادم
    if (acc.pinHash) await go({ name: 'localGate' });
    else await enterLocalAccountAndGoHome(acc);
    void startUpdates();
    return;
  }

  if (residency.mode === RESIDENCY_MODES.SERVER_GATE) {
    const srv = getSavedServer(residency.serverId);
    if (srv && (sync.localMode || sync.serverId !== srv.id)) {
      await rebindSync({ baseUrl: srv.url, serverId: srv.id, localMode: false });
    }
    await go({ name: 'gate', server: srv });
    void startUpdates();
    return;
  }

  // SERVER_ACCOUNT — الإقامة النشطة داخل الخادم
  const activeSrv = getSavedServer(residency.serverId);
  if (activeSrv && (sync.localMode || sync.serverId !== activeSrv.id)) {
    await rebindSync({ baseUrl: activeSrv.url, serverId: activeSrv.id, localMode: false });
  }
  if (!syncConfigured()) {
    await go({ name: 'settings' });
    void startUpdates();
    return;
  }

  if (sync.user && sync.locked) {
    // حساب محمي: لا رئيسية ولا نبض قبل الرمز، ولا يُطرد المستخدم لبوابة الحسابات بسبب انتهاء التوكن
    showLock(() => {
      startHeartbeat();
      void go({ name: 'home' });
      void sync.pull();
      void refreshPresence();
      void snapshotManager.refreshServers();
    });
    void startUpdates();
    return;
  }

  if (sync.signedIn || sync.user) {
    // جلسة قائمة (أو مرآة محلية حتى لو انتهى التوكن أو انقطع الإنترنت): نفتح الرئيسية فورًا
    startHeartbeat();
    await go({ name: 'home' });
    if (!sync.signedIn) {
      void sync.refreshSession().then(() => sync.pull()).catch(() => {});
    } else {
      void sync.pull();
    }
    void refreshPresence();
    void startUpdates();
    void snapshotManager.refreshServers();
    return;
  }

  await go({ name: 'gate', server: activeSrv });
  void startUpdates();
}

void boot();
// «وضع أول زائر» (Debug): طريق الرجوع على كل شاشة، من الترحيب نفسه
void mountVisitorMark();
