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
import './pwa/boot.js';
import { runMigrations } from './lib/migrations.js';
import { supports } from './lib/capabilities.js';
import { RELEASE, releaseNotesFor } from './lib/release.js';
import { createPageLoader, createProgressSaver, createTapDetector, zoneOf } from './reader.js';
import { createSync, deviceProofForServer } from './lib/sync.js';
import { createOwnerSetup } from './lib/owner-setup.js';
import { siblingSafeDeviceId } from './lib/session-store.js';
import { requestContent } from './lib/content-api.js';
import { appVersion, endpoints, setEndpoints, syncConfigured } from './lib/config.js';
import {
  screenAccounts,
  screenLocalAccountsGate,
  screenSavedAccountsGate,
  screenServersGate,
} from './screens/accounts.js';
import { screenWelcome } from './screens/welcome.js';
import { openCreateServerWizard } from './screens/cloudflare-wizard.js';
import { openJoinServer } from './screens/join-server.js';
import { screenSafeExit } from './screens/safe-exit.js';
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
  migrateLegacyResidency,
  resolveServerMediaUrl,
  saveServer,
  setResidency,
} from './lib/residency.js';
import { createServerSnapshotManager } from './lib/server-snapshot.js';
import { collectPassport, parsePassport, restorePassport, saveSafetyPassportSnapshot } from './lib/backup.js';
import { canManageDangerZone } from './lib/identity.js';
import { pinPad } from './screens/pin-pad.js';
import { screenCatalog, screenExtReader, screenWork } from './screens/sources.js';
import { frameIdFromLink } from './lib/frame.js';
import { createPhoneNotify, notificationLinkTarget, phoneWanted } from './lib/phone-notify.js';
import './lib/extension-engine.js';
import { icon } from './lib/icons.js';
import { glyph } from './v35/icons.js';
import { buildCelebration, celebrationFor, markCelebrated } from './lib/celebrate.js';
import { mountV35 } from './v35/shell.js';
import { openSmartReader } from './v35/reader.js';
import { openFrameViewer } from './v35/frame-viewer.js';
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
import { showForceUpdate } from './lib/force-update.js';
import { showToast } from './lib/toast.js';
import { createExitGuard } from './lib/back-exit.js';
import { createSecurityNotice } from './screens/security-notice.js';
import { REPORT_KINDS, REPORT_KIND_LABELS, submitReport } from './lib/report.js';
import { assertChoiceContext, decide, readLocalChoices, setChoiceOwner, setChoiceWriter, setEntitlement, usedPackagesFrom, writeLocalChoices } from './lib/source-entitlement.js';
import { startExtensionSync } from './lib/extension-sync.js';
import { BEAT_MS, beatInterval, IDLE_AFTER_MS, pulseInterval } from './lib/request-pace.js';
import { createUsageMeter } from './lib/usage-meter.js';
import {
  NOTIFICATION_LABELS,
  popupPatch,
  popupSettings,
  togetherInvite,
  toastable,
  describeNotification,
  unreadCount,
} from './lib/notifications.js';

const $ = (selector, root = document) => root.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const root = $('#root');
// البيانات المحلية تُرحَّل لنسخة هذا الإصدار قبل أن يقرأها أي شيء (ومنها عنوان خادم الأجهزة القديمة)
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
function refreshSourceEntitlement() {
  const standalone = !syncConfigured();
  const userId = sync.user?.userId;
  setChoiceOwner(standalone ? 'standalone' : userId ? `account:${userId}` : null);
  setEntitlement(decide({
    standalone,
    account: userId ? sync.rows('accounts', (row) => row.user_id === userId)[0] ?? null : null,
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
  library: [],
  sources: new Map(),
  presence: [],
  screen: 'GATE',
  reading: null,
  /** رجوع الشاشة الحالية: يرجع `true` إن تصرّف (أغلق ورقة، رجع صفحة). */
  back: null,
};

let mountedOnce = false;
function mount(node) {
  mountedOnce = true;
  if (state.teardown) state.teardown();
  state.teardown = null;
  root.replaceChildren(node);
}

/**
 * كل نداء JSON لخادم المحتوى يمرّ من هنا.
 *
 * النقل في `lib/content-api.js`: الهوية في ترويسة `Authorization` لا في كوكي
 * عبر الأصول، وتجديد واحد عند 401. والكوكي يبقى fallback للويب حيث الأصل
 * مشترك. كان هذا النداء يعتمد على الكوكي وحده، فعلى الـAPK يرجع 401 صامتًا
 * لكل شيء.
 */
async function api(path, options = {}) {
  return requestContent({ baseUrl: config.api, sync, path, options });
}

/**
 * ترويسة الهوية للمسارات التي لا تمرّ من `api()`.
 *
 * حفظ التقدم وتوقيع الصور يحتاجان `keepalive` وشكلًا خاصًّا، فيتجاوزان النداء
 * المشترك — ويفقدان معه الهوية. تُمرَّر كدالة لا كقيمة: التوكن عمره خمس عشرة
 * دقيقة، فقيمة مُحتجزة عند الإقلاع تصبح منتهية بلا أن يلاحظ أحد.
 */
const identityHeader = () => sync.authorizationHeader ?? null;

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

function activityLine(person) {
  if (person.status === 'READING' && person.seriesTitle) {
    const chapter = person.chapterNumber ? ` · الفصل ${person.chapterNumber}` : '';
    return `يقرأ الآن · ${person.seriesTitle}${chapter}`;
  }
  if (person.status === 'ONLINE') return 'يتصفح التطبيق';
  if (person.status === 'IDLE') return 'خامل';
  if (!person.lastSeenAt) return 'غير متصل';
  const minutes = Math.floor((Date.now() - person.lastSeenAt) / 60_000);
  if (minutes < 60) return `آخر ظهور قبل ${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `آخر ظهور قبل ${hours} ساعة`;
  return `آخر ظهور قبل ${Math.floor(hours / 24)} يوم`;
}

function topbar({ title = 'VANTARA', back = null } = {}) {
  const bar = el('header', 'topbar');

  if (back) {
    const button = el('button', 'topbar__icon');
    button.type = 'button';
    button.setAttribute('aria-label', 'رجوع');
    button.append(icon('back'));
    button.addEventListener('click', back);
    bar.append(button);
  } else {
    const menu = el('button', 'topbar__icon');
    menu.type = 'button';
    menu.setAttribute('aria-label', 'القائمة');
    menu.append(icon('menu'));
    menu.addEventListener('click', openSidebar);
    bar.append(menu);
  }

  const brand = el('div', 'topbar__brand');
  brand.append(el('span', 'topbar__title', title));
  bar.append(brand);

  const actions = el('div', 'topbar__actions');
  const bell = el('button', 'topbar__icon');
  bell.type = 'button';
  bell.append(icon('bell'));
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
    glyph.append(icon(entry.icon, 21));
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

// ───────────────────────────── الرئيسية ─────────────────────────────

function coverFor(work) {
  if (work.coverUrl) return work.coverUrl;
  return `${config.api}/v1/img/series-thumb/${encodeURIComponent(work.id ?? work.series_ref)}?maxWidth=360`;
}

function workCard(work, onOpen) {
  const card = el('button', 'tile');
  card.type = 'button';
  const shot = el('div', 'tile__shot');
  const cover = el('img', 'tile__cover');
  cover.loading = 'lazy';
  cover.decoding = 'async';
  cover.alt = '';
  cover.src = coverFor(work);
  cover.addEventListener('error', () => shot.classList.add('tile__shot--blank'), { once: true });
  shot.append(cover);
  if ((work.unread ?? 0) > 0) shot.append(el('span', 'tile__badge', String(work.unread)));
  card.append(shot);
  card.append(el('div', 'tile__title', work.title ?? work.series_title ?? '—'));
  const meta = work.chapters ? `${work.chapters} فصل` : '';
  if (meta) card.append(el('div', 'tile__meta', meta));
  card.addEventListener('click', () => onOpen(work));
  return card;
}

function rail(title, works, { onMore } = {}) {
  const section = el('section', 'rail');
  const head = el('div', 'rail__head');
  head.append(el('h2', 'rail__title', title));
  if (onMore) {
    const more = el('button', 'rail__more', 'عرض الكل');
    more.type = 'button';
    more.addEventListener('click', onMore);
    head.append(more);
  }
  section.append(head);
  const strip = el('div', 'rail__strip');
  for (const work of works) strip.append(workCard(work, (chosen) => go({ name: 'series', id: chosen.id })));
  section.append(strip);
  return section;
}

function friendsStrip() {
  const section = el('section', 'rail');
  const head = el('div', 'rail__head');
  head.append(el('h2', 'rail__title', 'الأصدقاء الآن'));
  const more = el('button', 'rail__more', 'عرض الكل');
  more.type = 'button';
  more.addEventListener('click', () => void go({ name: 'friends' }));
  head.append(more);
  section.append(head);

  const strip = el('div', 'friends');
  strip.dataset.role = 'friends';
  section.append(strip);
  paintFriends(strip);
  return section;
}

/**
 * يرقّع شرائح الأصدقاء في مكانها.
 *
 * لا `replaceChildren` هنا: النبضة كل 25 ثانية تعني إعادة تحميل الصور وفقدان
 * التمرير الأفقي في كل مرة. العنصر يُنشأ مرة ويُحدَّث نصه بعد ذلك.
 */
function paintFriends(strip) {
  const list = friends();
  if (list.length === 0) {
    if (!strip.dataset.empty) {
      strip.replaceChildren(el('p', 'state', 'لا أحد متصل الآن.'));
      strip.dataset.empty = '1';
    }
    return;
  }
  // الحالة الفارغة تُزال صراحةً: حذف العلامة وحدها يُبقي النص جوار الشرائح
  if (strip.dataset.empty) {
    strip.replaceChildren();
    delete strip.dataset.empty;
  }

  const seen = new Set();
  for (const person of list) {
    seen.add(person.userId);
    let chip = strip.querySelector(`[data-user="${person.userId}"]`);
    if (!chip) {
      chip = el('button', 'friend');
      chip.type = 'button';
      chip.dataset.user = person.userId;
      const face = el('div', 'friend__face');
      face.append(avatarNode(person, 'avatar avatar--md'), el('span', 'dot'));
      const body = el('div', 'friend__body');
      body.append(el('div', 'friend__name'), el('div', 'friend__what'));
      chip.append(face, body);
      chip.addEventListener('click', () => void go({ name: 'friend', id: person.userId }));
      strip.append(chip);
    }
    // النص وحده يُحدَّث: الصورة تبقى كما هي فلا ترتعش
    chip.querySelector('.friend__name').textContent = person.displayName;
    chip.querySelector('.friend__what').textContent = activityLine(person);
    chip.querySelector('.dot').className = `dot dot--${String(person.status).toLowerCase()}`;
  }
  for (const chip of [...strip.querySelectorAll('[data-user]')]) {
    if (!seen.has(chip.dataset.user)) chip.remove();
  }
}

function refreshPresenceInPlace() {
  for (const strip of document.querySelectorAll('[data-role="friends"]')) paintFriends(strip);
}

async function refreshPresence() {
  const list = await sync.presence();
  if (list.length === 0) return;
  state.presence = list;
  refreshPresenceInPlace();
}

async function screenHome() {
  state.screen = 'HOME';
  const wrap = el('main', 'page');
  wrap.append(topbar());

  const body = el('div', 'page__body');

  const hero = el('section', 'hero');
  const heroArt = el('div', 'hero__art');
  hero.append(heroArt);
  const heroText = el('div', 'hero__text');
  heroText.append(el('h1', 'hero__title', 'وش ودك تقرأ؟'));
  heroText.append(el('p', 'hero__sub', 'ابحث في المصادر العربية كلها. النتائج تنضم لمكتبتك بلمسة.'));
  hero.append(heroText);

  const form = el('form', 'search');
  const input = el('input', 'search__input');
  input.type = 'search';
  input.placeholder = 'اسم مانجا أو مانهوا…';
  input.autocomplete = 'off';
  const submit = el('button', 'search__go', 'بحث');
  submit.type = 'submit';
  form.append(input, submit);
  hero.append(form);
  body.append(hero);

  const searchSection = el('section', 'rail hidden');
  const searchHost = el('div', 'results');
  searchSection.append(el('h2', 'rail__title', 'نتائج البحث'), searchHost);
  body.append(searchSection);

  body.append(friendsStrip());

  const libraryHost = el('div');
  body.append(libraryHost);

  wrap.append(body, bottomNav('home'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const q = input.value.trim();
    if (q.length < 2) return;
    searchSection.classList.remove('hidden');
    await renderSearch(searchHost, q);
  });

  mount(wrap);

  // من المرآة أولًا: الشاشة تظهر مأهولة قبل أي طلب
  if (state.library.length > 0) {
    libraryHost.replaceChildren(rail('مكتبتي', state.library, { onMore: () => go({ name: 'library' }) }));
  } else {
    const skeleton = el('div', 'rail__strip');
    for (let i = 0; i < 6; i += 1) skeleton.append(el('div', 'tile tile--ghost'));
    libraryHost.replaceChildren(skeleton);
  }

  const library = await api('/v1/library').catch(() => null);
  if (library) {
    state.library = library.content ?? [];
    libraryHost.replaceChildren(
      state.library.length > 0
        ? rail('مكتبتي', state.library, { onMore: () => go({ name: 'library' }) })
        : el('p', 'state', 'ابحث فوق وأضف أول عمل.'),
    );
  } else if (state.library.length === 0) {
    libraryHost.replaceChildren(
      el('p', 'state', 'خادم المحتوى غير متصل. الأصدقاء والنشاط يعملان.'),
    );
  }

  void refreshPresence();
}

// ───────────────────────────── البحث ─────────────────────────────

async function loadSourceMap() {
  if (state.sources.size > 0) return state.sources;
  try {
    const { content = [] } = await api('/v1/sources');
    for (const source of content) state.sources.set(source.id, source);
  } catch {
    // بلا خريطة مصادر: الترتيب يفقد تفضيل العربي ويبقى البحث عاملًا
  }
  return state.sources;
}

function normalizeTitle(value) {
  return String(value ?? '').trim().toLocaleLowerCase('ar').replace(/\s+/g, ' ');
}

async function renderSearch(host, q) {
  host.replaceChildren(el('div', 'state', 'جارٍ البحث في المصادر…'));
  try {
    await loadSourceMap();
    const result = await api(`/v1/search?q=${encodeURIComponent(q)}`);
    const groups = [...(result.content ?? [])];

    host.replaceChildren();
    if (groups.length === 0) {
      host.append(el('div', 'state', 'ما لقيت نتيجة من المصادر السليمة.'));
      return;
    }

    for (const group of groups.slice(0, 40)) {
      const box = el('article', 'result');
      const head = el('div', 'result__head');
      head.append(el('h3', 'result__title', group.title));
      if (group.inLibrary) head.append(el('span', 'pill pill--accent', 'في مكتبتك'));
      box.append(head);

      const providers = el('div', 'result__providers');
      for (const provider of group.providers.slice(0, 8)) {
        const source = state.sources.get(provider.source);
        const lang = source?.language ?? '';
        const row = el('button', 'provider');
        row.type = 'button';
        const label = el('span', null, provider.name || source?.name || 'مصدر');
        row.append(label);
        if (lang === 'ar') row.append(el('span', 'pill pill--accent', 'عربي'));
        else if (lang) row.append(el('span', 'pill', lang.toUpperCase()));
        row.addEventListener('click', async () => {
          if (row.disabled) return;
          row.disabled = true;
          label.textContent = group.inLibrary ? 'جارٍ الفتح…' : 'جارٍ الإضافة…';
          try {
            if (!group.inLibrary) {
              await api('/v1/library/source', {
                method: 'POST',
                body: { source: provider.source, sourceId: provider.sourceId },
              });
            }
            const library = await api('/v1/library');
            state.library = library.content ?? [];
            const wanted = normalizeTitle(group.title);
            const match =
              state.library.find((work) => normalizeTitle(work.title) === wanted) ??
              state.library.find(
                (work) =>
                  normalizeTitle(work.title).includes(wanted) ||
                  wanted.includes(normalizeTitle(work.title)),
              );
            if (match) {
              // المكتبة تُزامن كي تظهر عند الأصدقاء وفي بقية الأجهزة
              sync.enqueue('library.add', {
                seriesRef: match.id,
                seriesTitle: match.title,
                coverUrl: match.coverUrl ?? null,
                sourceId: provider.sourceId,
              });
              sync.enqueue('activity.add', {
                verb: 'LIBRARY_ADD',
                seriesRef: match.id,
                payload: { title: match.title },
              });
              await go({ name: 'series', id: match.id });
            } else await go({ name: 'home' });
          } catch {
            label.textContent = provider.name || 'تعذّرت الإضافة';
            row.disabled = false;
          }
        });
        providers.append(row);
      }
      box.append(providers);
      host.append(box);
    }
  } catch {
    host.replaceChildren(el('div', 'state state--error', 'تعذّر البحث الآن.'));
  }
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


// ───────────────────────────── العمل ─────────────────────────────

async function screenSeries(id) {
  state.screen = 'SERIES';
  const known = state.library.find((work) => work.id === id);
  const wrap = el('main', 'page');
  wrap.append(topbar({ title: known?.title ?? 'العمل', back: () => go({ name: 'home' }) }));
  const body = el('div', 'page__body');

  const head = el('section', 'work');
  const cover = el('img', 'work__cover');
  cover.alt = '';
  cover.decoding = 'async';
  if (known) cover.src = coverFor(known);
  const meta = el('div', 'work__meta');
  meta.append(el('h1', 'work__title', known?.title ?? '—'));
  const actions = el('div', 'work__actions');
  // الوصف يرافق كل عضوية: بلا العنوان والغلاف تعرض شاشة المفضلة معرّفًا خامًا،
  // لأن `collections` تحمل المرجع وحده
  //
  // `coverUrl` هو رابط المصدر إن وُجد، لا رابط البروكسي عندنا: `coverFor` يبني
  // رابط البروكسي من `config.api`، وتخزينه في D1 يخبز عنوان الـAPI في بيانات
  // مُزامَنة — فتُكسَر كل الأغلفة عند تغيير العنوان. المرجع يكفي لبنائه وقت العرض.
  const descriptor = () => ({
    seriesRef: id,
    seriesTitle: known?.title ?? null,
    coverUrl: known?.coverUrl ?? null,
  });

  const follow = el('button', 'btn', 'متابعة');
  follow.type = 'button';
  follow.addEventListener('click', () => {
    sync.enqueue('favorite.set', { ...descriptor(), member: true });
    sync.enqueue('activity.add', { verb: 'FAVORITED', seriesRef: id });
    follow.textContent = 'في المفضلة';
    follow.disabled = true;
  });
  const share = el('button', 'btn btn--ghost', 'مشاركة');
  share.type = 'button';
  share.addEventListener('click', () => openShare(id, known?.title));
  const later = el('button', 'btn btn--ghost', 'أقرأ لاحقًا');
  later.type = 'button';
  later.addEventListener('click', () => {
    sync.enqueue('readLater.set', { ...descriptor(), member: true });
    later.textContent = 'محفوظ';
    later.disabled = true;
  });
  actions.append(follow, share, later);
  meta.append(actions);
  head.append(cover, meta);
  body.append(head);

  const list = el('ul', 'chapters');
  body.append(list);
  wrap.append(body, bottomNav('library'));
  mount(wrap);

  list.append(el('li', 'state', 'جارٍ تحميل الفصول…'));

  let payload;
  try {
    payload = await api(`/v1/series/${encodeURIComponent(id)}/chapters`);
  } catch (error) {
    list.replaceChildren(
      el('li', 'state', error.status === 404 ? 'العمل غير موجود.' : 'تعذّر تحميل الفصول.'),
    );
    return;
  }

  // الأحدث أولًا في القائمة، والفهرس نفسه تصاعدي للقارئ
  const chapters = [...(payload.content ?? [])].sort((a, b) => b.number - a.number);
  const coverage = payload.coverage ?? null;

  list.replaceChildren();
  if (chapters.length === 0) {
    list.append(el('li', 'state', 'المصدر لا يعرض فصولًا لهذا العمل.'));
    return;
  }

  // الفراغ يُقال لا يُخفى: أرقام لم يعرضها أي مصدر تُذكر صراحةً، وإلا بدا
  // العمل ناقصًا بلا تفسير
  if (coverage && !coverage.complete) {
    const gap = coverage.missing.length;
    list.append(
      el(
        'li',
        'state',
        `${coverage.first}–${coverage.last} · ${gap} فصلًا غير متاح حاليًا`,
      ),
    );
  }

  for (const chapter of chapters) {
    const item = el('li');
    const button = el('button', 'chapter');
    button.type = 'button';
    const label = chapter.title ?? `الفصل ${chapter.number}`;
    button.append(el('span', 'chapter__name', label));

    // المستخدم يرى قرارًا بسيطًا فقط؛ سبب المصدر والفشل يبقى داخل الخادم.
    const actionLabel = chapter.read ? 'مقروء' : chapter.readable ? 'اقرأ' : 'غير متاح';
    const badge = el('span', 'pill', actionLabel);
    if (chapter.bookId) badge.className = 'pill pill--accent';
    button.append(badge);

    if (!chapter.readable) button.disabled = true;

    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        let bookId = chapter.bookId;
        if (!bookId) {
          badge.textContent = 'جارٍ التجهيز…';
          // fallback والتحقق من الجاهزية كلاهما داخل الخادم؛ العميل يطلب مرة واحدة.
          const result = await api(
            `/v1/series/${encodeURIComponent(id)}/chapters/${chapter.number}/fetch`,
            { method: 'POST', body: {} },
          );
          bookId = result?.bookId ?? null;
        }
        if (!bookId) throw new Error('missing book id');
        await go({
          name: 'reader',
          bookId,
          seriesId: id,
          title: label,
          seriesTitle: known?.title ?? label,
        });
      } catch {
        badge.textContent = 'أعد المحاولة';
        button.disabled = false;
      }
    });
    item.append(button);
    list.append(item);
  }
}

function openShare(seriesRef, seriesTitle) {
  const sheet = el('div', 'sheet');
  const panel = el('div', 'sheet__panel');
  panel.append(el('h2', 'sheet__title', 'مشاركة مع'));

  const note = el('input', 'form__input');
  note.placeholder = 'اكتب كلمة (اختياري)';

  const people = el('div', 'sheet__people');
  for (const person of friends()) {
    const button = el('button', 'sheet__person');
    button.type = 'button';
    button.append(avatarNode(person, 'avatar avatar--md'), el('span', null, person.displayName));
    button.addEventListener('click', () => {
      sync.enqueue('recommendation.send', {
        toId: person.userId,
        seriesRef,
        seriesTitle,
        message: note.value.trim() || null,
      });
      sheet.remove();
    });
    people.append(button);
  }
  if (friends().length === 0) people.append(el('p', 'state', 'لا أصدقاء بعد.'));

  panel.append(note, people);
  const cancel = el('button', 'btn btn--ghost', 'إلغاء');
  cancel.type = 'button';
  cancel.addEventListener('click', () => sheet.remove());
  panel.append(cancel);
  sheet.append(panel);
  sheet.addEventListener('click', (event) => {
    if (event.target === sheet) sheet.remove();
  });
  document.body.append(sheet);
}

// ───────────────────────────── القارئ ─────────────────────────────

async function screenReader({ bookId, seriesId, title, seriesTitle }) {
  state.screen = 'READER';
  const shell = el('main', 'reader');
  const hud = el('div', 'reader__hud reader__hud--hidden');
  const back = el('button', 'reader__back');
  back.type = 'button';
  back.append(icon('back', 20));
  back.addEventListener('click', () => go({ name: 'series', id: seriesId }));
  const hudTitle = el('div', 'reader__title', title ?? 'القارئ');
  const hudPage = el('div', 'reader__page', '');
  hud.append(back, hudTitle, hudPage);
  const flow = el('div', 'reader__flow');
  shell.append(hud, flow);
  mount(shell);

  const cleanupFns = [];
  const savers = new Map();
  const loaders = new Map();
  const chapterNodes = new Map();
  /** بداية القراءة لكل فصل، لفرض أرضية الوقت على «قراءة مكتملة». */
  const enteredAt = new Map();
  const counted = new Set();
  let catalogue = [];
  let cursor = 0;
  let loadingNext = false;
  let endObserver = null;
  let pageObserver = null;
  let currentBookId = bookId;

  const chapterLabel = (chapter) => chapter.title ?? `الفصل ${chapter.number ?? ''}`;

  /**
   * الفهرس من الخادم: دمج واحد مُختبر بدل دمج في كل عميل.
   *
   * `readable === false` تعني رقمًا لا يُفتح بأي نسخة، فيُسقط من تدفّق القراءة:
   * القارئ المتصل لا يجوز أن يتوقف عند فصل لا يستطيع فتحه.
   */
  const refreshCatalogue = async () => {
    const payload = await api(`/v1/series/${encodeURIComponent(seriesId)}/chapters`);
    catalogue = (payload.content ?? []).filter((entry) => entry.readable);
    const byId = catalogue.findIndex((entry) => entry.bookId === currentBookId);
    cursor = Math.max(0, byId);
  };

  /**
   * يضمن أن الفصل على القرص وجاهز للقراءة. إذا لم يكن محليًا يطلبه مرة واحدة؛
   * الخادم وحده يجرّب النسخ البديلة وينتظر حتى يثبت وجود bookId قابل للفتح.
   */
  const ensureLocal = async (entry) => {
    if (entry.bookId) return entry;

    const result = await api(
      `/v1/series/${encodeURIComponent(seriesId)}/chapters/${entry.number}/fetch`,
      { method: 'POST', body: {} },
    );
    const fetchedBookId = result?.bookId ?? null;
    if (!fetchedBookId) throw new Error('chapter_not_fetched');

    const found = { ...entry, bookId: fetchedBookId, state: 'ON_DISK', readable: true };
    const index = catalogue.findIndex((row) => row.number === entry.number);
    if (index >= 0) catalogue[index] = found;
    return found;
  };

  const getSaver = (id) => {
    if (!savers.has(id)) {
      savers.set(
        id,
        createProgressSaver({
          bookId: id,
          baseUrl: config.api,
          // هذا المسار يتجاوز `api()`، فالهوية تُمرَّر إليه صراحةً
          authorization: identityHeader,
          // الإقرار بعد قبول المالك فقط: بلا هذا تبقى كل صفوف المرآة معلّقة
          // فيصرّفها الإقلاع القادم بلا داعٍ، ومع الوقت يصير الصندوق بلا معنى
          onSaved: (page) => sync.enqueue('progress.confirm', { chapterKey: id, page }),
        }),
      );
    }
    return savers.get(id);
  };

  /**
   * يُسجّل تقدم الفصل ويحتسبه مقروءًا عند استحقاقه.
   *
   * الشرطان معًا: نسبة كافية ووقت فعلي. التمرير السريع إلى آخر صفحة يبلغ 100%
   * في ثانيتين، وذلك ليس قراءة. و`counted` يمنع إرسال العملية مرتين لنفس
   * الفصل في نفس الجلسة.
   */
  const trackProgress = (chapter, page, total) => {
    const ratio = total > 0 ? page / total : 0;
    sync.enqueue('progress.set', {
      chapterKey: chapter.bookId,
      seriesRef: seriesId,
      page,
      ratio,
    });
    if (ratio < 0.9 || counted.has(chapter.bookId)) return;
    const activeMs = Date.now() - (enteredAt.get(chapter.bookId) ?? Date.now());
    if (activeMs < 5000) return;
    counted.add(chapter.bookId);
    sync.enqueue('chapter.complete', {
      chapterKey: chapter.bookId,
      seriesRef: seriesId,
      chapterNumber: chapter.number,
      ratio,
      activeMs,
    });
    sync.enqueue('activity.add', {
      verb: 'CHAPTER_DONE',
      seriesRef: seriesId,
      payload: { chapter: chapter.number },
    });
  };

  const watchPages = () => {
    pageObserver?.disconnect();
    pageObserver = new IntersectionObserver(
      (entries) => {
        let best = null;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (!best || entry.intersectionRatio > best.intersectionRatio) best = entry;
        }
        if (!best) return;
        const image = best.target;
        const id = image.dataset.bookId;
        const page = Number(image.dataset.page);
        if (!id || !Number.isFinite(page)) return;
        currentBookId = id;
        getSaver(id).update(page);
        loaders.get(id)?.warmAfter(page);
        const section = image.closest('.reader-chapter');
        if (section?.dataset.chapterTitle) hudTitle.textContent = section.dataset.chapterTitle;
        hudPage.textContent = `${page}`;

        const chapter = catalogue.find((c) => c.bookId === id);
        if (chapter) {
          state.reading = {
            seriesId,
            seriesTitle: seriesTitle ?? title,
            chapterId: id,
            chapterLabel: chapterLabel(chapter),
            chapterNumber: chapter.number,
          };
          trackProgress(chapter, page, Number(section?.dataset.pageCount ?? 0));
        }
      },
      { threshold: [0.45, 0.65] },
    );
    for (const image of flow.querySelectorAll('.reader__image')) pageObserver.observe(image);
  };

  /**
   * صورة فشلت: جرّب رابطًا مختلفًا مرة واحدة قبل إعلان الخطأ.
   *
   * الصور تُحمَّل بـ`lazy`، فصفحات فصل طويل تُطلب بعد دقائق من بناء الفصل —
   * وقد انتهى رابطها الموقَّع. الفشل هنا ليس خطأ شبكة ولا جلسة ساقطة: تجديد
   * واحد يكفيه. وإن لم يتغيّر الرابط فالعلّة في الصفحة نفسها لا في التوقيع.
   */
  const retryImage = async (image, loader, frame) => {
    if (image.dataset.retried === '1') {
      frame.classList.add('reader__frame--error');
      return;
    }
    image.dataset.retried = '1';

    const before = image.src;
    await loader.renew();
    const next = loader.urlFor(Number(image.dataset.page));
    if (!next || new URL(next, location.href).href === before) {
      frame.classList.add('reader__frame--error');
      return;
    }

    image.addEventListener('load', () => frame.classList.remove('skeleton'), { once: true });
    image.addEventListener(
      'error',
      () => frame.classList.add('reader__frame--error'),
      { once: true },
    );
    image.src = next;
  };

  const appendChapter = async (rawChapter, { dividerFrom = null, restore = false } = {}) => {
    const chapter = await ensureLocal(rawChapter);
    if (chapterNodes.has(chapter.bookId)) return chapter;
    const pages = await api(`/v1/books/${encodeURIComponent(chapter.bookId)}/pages`);
    const pageNumbers = (pages.content ?? []).map((p) => p.number);
    const loader = createPageLoader({
      bookId: chapter.bookId,
      pageNumbers,
      prefetch: 2,
      maxWidth: 1100,
      baseUrl: config.api,
      authorization: identityHeader,
    });
    loaders.set(chapter.bookId, loader);
    enteredAt.set(chapter.bookId, Date.now());
    // التوقيع قبل بناء الصور: `<img src>` لا يحمل ترويسة، وكوكي الجلسة لا يعبر
    // الأصول — فمسار الصور المحمي بجلسة يرجع 401 لكل صفحة على الـAPK
    await loader.prepare();

    if (dividerFrom) {
      const divider = el('div', 'divider');
      divider.append(el('div', 'divider__done', `انتهى الفصل ${dividerFrom.number ?? ''}`));
      divider.append(el('div', 'divider__next', chapterLabel(chapter)));
      flow.append(divider);
      if (dividerFrom.bookId) {
        void api(`/v1/books/${encodeURIComponent(dividerFrom.bookId)}/progress`, {
          method: 'PUT',
          body: { completed: true },
        }).catch(() => {});
      }
    }

    const section = el('section', 'reader-chapter');
    section.dataset.bookId = chapter.bookId;
    section.dataset.chapterTitle = chapterLabel(chapter);
    section.dataset.pageCount = String((pages.content ?? []).length);
    for (const page of pages.content ?? []) {
      const frame = el('div', 'reader__frame skeleton');
      if (page.width && page.height) frame.style.aspectRatio = `${page.width} / ${page.height}`;
      const image = el('img', 'reader__image');
      image.alt = '';
      image.decoding = 'async';
      image.loading = 'lazy';
      image.dataset.page = String(page.number);
      image.dataset.bookId = chapter.bookId;
      image.src = loader.urlFor(page.number);
      image.addEventListener('load', () => frame.classList.remove('skeleton'), { once: true });
      image.addEventListener('error', () => void retryImage(image, loader, frame), { once: true });
      frame.append(image);
      section.append(frame);
    }
    flow.append(section);
    chapterNodes.set(chapter.bookId, section);
    watchPages();
    // التالي يُسخَّن الآن لا عند النهاية: بلا هذا يُحسّ توقّف عند كل حدّ فصل
    void prefetchNext();

    if (restore && pages.resumeAt) {
      requestAnimationFrame(() => {
        section.querySelector(`[data-page="${pages.resumeAt}"]`)?.scrollIntoView({ block: 'start' });
      });
    }
    return chapter;
  };

  /**
   * يسخّن الفصل التالي قبل الوصول إليه.
   *
   * قائمة صفحاته وأول صورتين فقط: الهدف إخفاء زمن الشبكة عند حدّ الفصل، لا
   * تنزيل فصل كامل لم يُطلب — وذلك يخنق اتصالًا منزليًا ويستهلك بيانات الجوال.
   *
   * لا يجلب من المصدر: التسخين لما هو على القرص أصلًا. الفصل غير المنزّل
   * يُجلب عند بلوغه، وجلبه مسبقًا يعني تنزيل عمل كامل بلا طلب.
   */
  const prefetchNext = async () => {
    const next = catalogue[cursor + 1];
    if (!next?.bookId || loaders.has(next.bookId)) return;
    try {
      const pages = await api(`/v1/books/${encodeURIComponent(next.bookId)}/pages`);
      const pageNumbers = (pages.content ?? []).map((page) => page.number);
      const loader = createPageLoader({
        bookId: next.bookId,
        pageNumbers,
        prefetch: 2,
        maxWidth: 1100,
        baseUrl: config.api,
        authorization: identityHeader,
      });
      loaders.set(next.bookId, loader);
      // التسخين برابط موقَّع أيضًا: صورة تُسخَّن برابط 401 تُكاش كفشل
      await loader.prepare();

      // الصفحة الأولى صراحةً: `warmAfter` يسخّن ما *بعد* الرقم المُعطى، وهي
      // بالضبط الصورة التي تظهر عند حدّ الفصل
      const first = pageNumbers[0];
      if (first !== undefined) {
        const image = new Image();
        image.decoding = 'async';
        image.src = loader.urlFor(first);
        loader.warmAfter(first);
      }
    } catch {
      // التسخين تحسين: فشله لا يُرى، والإضافة الفعلية تعيد المحاولة
    }
  };

  const setEndTrigger = () => {
    endObserver?.disconnect();
    flow.querySelector('.reader__sentinel')?.remove();
    const sentinel = el('div', 'reader__sentinel');
    flow.append(sentinel);
    endObserver = new IntersectionObserver(
      async (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || loadingNext) return;
        loadingNext = true;
        const previous = catalogue[cursor];
        const next = catalogue[cursor + 1];
        if (!next) {
          sentinel.className = 'reader__end';
          sentinel.textContent = 'وصلت إلى آخر فصل متاح';
          endObserver.disconnect();
          loadingNext = false;
          return;
        }
        sentinel.className = 'reader__sentinel reader__sentinel--loading';
        sentinel.textContent = `جارٍ تجهيز ${chapterLabel(next)}…`;
        try {
          const appended = await appendChapter(next, { dividerFrom: previous });
          cursor += 1;
          currentBookId = appended.bookId;
          setEndTrigger();
        } catch {
          sentinel.className = 'reader__retry';
          sentinel.replaceChildren(el('span', null, 'تعذّر تجهيز الفصل التالي'));
          const retry = el('button', 'btn btn--small', 'أعد المحاولة');
          retry.type = 'button';
          retry.addEventListener('click', () => {
            loadingNext = false;
            setEndTrigger();
          });
          sentinel.append(retry);
        } finally {
          loadingNext = false;
        }
      },
      { rootMargin: '1800px 0px 1800px 0px', threshold: 0 },
    );
    endObserver.observe(sentinel);
  };

  try {
    await refreshCatalogue();
    let start = catalogue[cursor];
    if (!start || start.bookId !== bookId) {
      const series = await api(`/v1/series/${encodeURIComponent(seriesId)}/chapters`);
      const direct = (series.content ?? []).find((c) => c.bookId === bookId);
      start = direct ?? start;
      if (direct && !catalogue.some((c) => c.bookId === direct.bookId)) {
        catalogue.push(direct);
        catalogue.sort((a, b) => a.number - b.number);
        cursor = catalogue.findIndex((c) => c.bookId === direct.bookId);
      }
    }
    if (!start) throw new Error('missing_start_chapter');
    const appended = await appendChapter(start, { restore: true });
    currentBookId = appended.bookId;
    hudTitle.textContent = chapterLabel(appended);
    setEndTrigger();
  } catch {
    flow.replaceChildren(el('div', 'reader__end', 'تعذّر تحميل الفصل.'));
  }

  const detector = createTapDetector({
    onTap: ({ y }) => {
      const zone = zoneOf(y, window.innerHeight);
      if (zone === 'chrome') hud.classList.toggle('reader__hud--hidden');
      else {
        window.scrollBy({
          top: zone === 'next' ? window.innerHeight * 0.82 : -window.innerHeight * 0.82,
          behavior: 'smooth',
        });
      }
    },
  });
  cleanupFns.push(detector.attach(shell));

  const onHidden = () => {
    if (document.visibilityState === 'hidden') for (const saver of savers.values()) saver.flush(true);
  };
  document.addEventListener('visibilitychange', onHidden);
  cleanupFns.push(() => document.removeEventListener('visibilitychange', onHidden));

  state.teardown = () => {
    for (const saver of savers.values()) saver.flush(true);
    pageObserver?.disconnect();
    endObserver?.disconnect();
    for (const fn of cleanupFns) fn();
    state.reading = null;
  };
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

/** الفريم من المرآة، أو بعد سحبٍ واحد إن لم يصل بعد (إشعارٌ سبق صفَّه). */
async function screenFrameById(id) {
  const find = () => sync.rows('frames', (row) => row.id === id)[0];
  let frame = find();
  if (!frame) {
    await sync.pull();
    frame = find();
  }
  if (!frame) return screenPlaceholder('فريم', 'الفريم ما وصل بعد — جرّب بعد شوي.');
  state.screen = 'FRAME';
  const meId = sync.user?.userId;
  // فتحتَ الفريم: صاحبه يرى «شافه»، وإشعاره يصير مقروءًا على كل أجهزتك
  if (frame.from_id !== meId) {
    sync.enqueue('majlis.receipt', { targetKind: 'frame', targetId: id, seen: true });
    const note = sync.rows('notifications', (n) => n.id === `${id}:${meId}` && !n.read)[0];
    if (note) sync.enqueue('notification.read', { id: note.id });
  }
  const toLabel = frame.broadcast ? 'للجميع' : frame.to_id === meId ? 'لك' : `إلى ${nameOf(frame.to_id)}`;
  const viewer = openFrameViewer(
    {
      engine,
      mount,
      exit: () => void go({ name: 'v35' }),
      readChapter: (target) => screenSmartReader(target),
      immersive: (on) => void globalThis.Capacitor?.Plugins?.SystemUi?.immersive?.({ on }).catch?.(() => {}),
    },
    {
      frame,
      fromName: nameOf(frame.from_id),
      fromAvatar: sync.rows('profiles', (p) => p.user_id === frame.from_id)[0]?.avatar_key ?? null,
      toLabel,
    },
  );
  state.teardown = () => viewer.destroy();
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
  extensionSync = !nextLocalMode && baseUrl
    ? startExtensionSync({ sync, target: () => engine.syncTarget?.() ?? null })
    : null;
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
          if (!same || Date.now() - (state.watchBeatAt ?? 0) > 20_000) {
            state.watchBeatAt = Date.now();
            void sync.beat(presencePayload());
          }
        },
        playerPresence: async () => ({ endpoint: endpoints().sync, ...(await sync.playerPresence()) }),
        pageImage: async (sourceId, page) => (await engine.pageImage(sourceId, page)).src,
        report: (input) => submitReport({ api, ...input, context: { screen: 'SERIES' } }),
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
          reportKinds: REPORT_KINDS.map((k) => [k, REPORT_KIND_LABELS[k] ?? k]),
          reportProblem: (kind, description) => {
            const health = sync.health();
            return submitReport({
              api,
              kind,
              description,
              context: {
                appVersion: appVersion(),
                screen: 'settings',
                health,
                lastError: health.lastError,
                online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
                viewport: `${window.innerWidth}x${window.innerHeight}`,
                endpoint: endpoints().api,
              },
            });
          },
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
          startSwitchFlow({ keepActiveSession: true });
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
      api,
      mount,
      exit: () => void go({ name: 'v35' }),
      friends: () => frameCapability().friends(),
      together: v35?.together ?? null,
      sendFrame: (payload) => sync.enqueue('frame.send', payload),
      report: (input) => submitReport({ api, ...input, context: { screen: 'READER' } }),
      setReading: (info) => {
        state.reading = info ? { ...info, seriesId: target.seriesRef, chapterId: null } : null;
        beatSoon();
      },
      immersive: (on) => void globalThis.Capacitor?.Plugins?.SystemUi?.immersive?.({ on }).catch?.(() => {}),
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

function startSwitchFlow({ keepActiveSession = true, fromSavedAccounts = false } = {}) {
  switchFlow = {
    activeSession: keepActiveSession ? captureActiveSessionContext() : null,
    fromSavedAccounts: Boolean(fromSavedAccounts),
  };
}

function clearSwitchFlow() {
  switchFlow = null;
}

function activeSwitchSession() {
  return switchFlow?.activeSession ?? null;
}

async function resumeActiveSession() {
  const ctx = switchFlow?.activeSession;
  clearSwitchFlow();
  if (!ctx) {
    await go({ name: 'v35' });
    return;
  }
  const sameLocal = ctx.localMode && sync.localMode && sync.user?.userId === ctx.userId;
  const sameCloud = !ctx.localMode && !sync.localMode && (sync.serverId || DEFAULT_SERVER_ID) === ctx.serverId && sync.user?.userId === ctx.userId && sync.signedIn;
  if (sameLocal || sameCloud) {
    await go({ name: 'v35' });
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
      await go({ name: 'v35' });
      return;
    }
  }
  await go({ name: 'welcome' });
}

/**
 * يُغلق أي نافذة منبثقة مفتوحة فوق شاشات التبديل أولًا (إنشاء حساب/انضمام/معالج Cloudflare/كلمة مرور/PIN).
 */
function dismissOpenGateModal() {
  const dialogs = [...document.querySelectorAll('.vacct, .vpin')];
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
    if (switchFlow?.fromSavedAccounts) {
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
    notify: (lifetimeMs) => showToast({ title: 'اضغط رجوع مرة ثانية للخروج', lifetimeMs }),
  });
  app.addListener('backButton', () => {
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

async function enterLocalAccountAndGoHome(acc) {
  clearSwitchFlow();
  await rebindSync({ baseUrl: '', serverId: null, localMode: true });
  await sync.enterLocalAccount(acc);
  setResidency({ mode: RESIDENCY_MODES.LOCAL_ACCOUNT, serverId: null, accountId: acc.userId });
  await go({ name: 'home' });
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
  await go({ name: 'home' });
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
    onCompleted: async ({ server, ownerSpec, serverAvatarFile }) => {
      await completeServerCreation({ server, ownerSpec, serverAvatarFile, migrationPassport: passport, oldSync });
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

async function completeServerCreation({ server, ownerSpec, serverAvatarFile = null, migrationPassport = null, oldSync = null }) {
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

async function go(route) {
  if (!GATE_ROUTE_NAMES.has(route.name)) {
    clearSwitchFlow();
  }
  state.route = route;
  state.back = null;
  const activeSession = activeSwitchSession();
  const onResumeActive = activeSession ? () => resumeActiveSession() : null;
  switch (route.name) {
    case 'welcome': {
      state.screen = 'GATE';
      if (switchFlow) switchFlow = { ...switchFlow, fromSavedAccounts: false };
      const node = screenWelcome({
        activeSession,
        onResumeActive,
        onServer: () => void go({ name: 'servers' }),
        onLocal: () => void go({ name: 'localGate' }),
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
              showToast({ title: `انضممت إلى «${srv.name}» ✓`, body: 'اختر «دخول الخادم» متى أردت الانتقال إليه' });
              await go({ name: 'servers' });
              return;
            }
            await rebindSync({ baseUrl: srv.url, serverId: srv.id, localMode: false });
            setResidency({ mode: RESIDENCY_MODES.SERVER_GATE, serverId: srv.id, accountId: null });
            await go({ name: 'gate', server: srv });
          },
          onSavedPending: async (srv) => {
            showToast({ title: `أُرسل طلب انضمامك إلى «${srv.name}»`, body: 'ستتغير الحالة فور موافقة الخادم' });
            await go({ name: 'servers' });
          },
        });
      };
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
        onCreateServer: () => {
          openCreateServerWizard({
            getDeviceProof: getCurrentDeviceProof,
            onCompleted: (payload) => completeServerCreation(payload),
          });
        },
      });
      // فحص فوري للطلبات المعلّقة (PENDING -> ACTIVE) وتحديث اللقطات في الخلفية
      void snapshotManager.refreshServers({ force: false }).then((results) => {
        if (state.route?.name === 'servers' && results.some((r) => r?.status === 'updated' || r?.status === 'ended')) {
          void go({ name: 'servers' });
        }
      });
      // شاشة الانتظار: قرار المالك يظهر عند الرجوع إلى التطبيق أو بزر «تحقق»، بلا فحص دوري (server-snapshot.js: watchPending)
      const stopWatching = snapshotManager.watchPending({
        onResolved: () => { if (state.route?.name === 'servers') void go({ name: 'servers' }); },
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
        sync,
        onContinueLocally: async () => {
          let collectError = null;
          const passport = sync.user?.userId ? await collectPassport({ sync }).catch((error) => { collectError = error; return null; }) : null;
          const localCreated = createLocalAccount({
            displayName: sync.user?.displayName || 'حسابي المحلي',
            avatarKey: sync.rows('profiles', (p) => p.user_id === sync.user?.userId)[0]?.avatar_key ?? null,
          });
          const targetLocal = localCreated.ok ? localCreated.account : listLocalAccounts()[0];
          if (!targetLocal) return void go({ name: 'localGate' });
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
      return screenFrameById(route.id);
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
    case 'series':
      return screenSeries(route.id);
    case 'reader':
      return screenReader(route);
    case 'recommendations':
      screenV35(null);
      v35.openMajlis('recs');
      return;
    case 'favorites':
      return screenPlaceholder('المفضلة', 'لا مفضلة بعد.');
    case 'readLater':
      return screenPlaceholder('أقرأ لاحقًا', 'القائمة فارغة.');
    case 'downloads':
      return screenPlaceholder('التنزيلات', 'لا تنزيلات بعد.');
    case 'settings':
      // بلا حساب (أول إقلاع أو عنوان خادم خاطئ) لا واجهة بعد: الشاشة البسيطة
      if (!sync.user) return screenSettings();
      return screenV35('settings');
    default:
      return screenHome();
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

  // ── أبلغ عن مشكلة ──
  //
  // بيته هنا بقصد: هذه الشاشة تعرض أصلًا نفس حقائق التشخيص التي يحملها
  // البلاغ، فمن يرى «المزامنة عالقة» يبلّغ من مكانه بلا شرحٍ يكتبه.
  //
  // وما يُرفق **قائمة سماح** في `clientSnapshot`: لا توكن، ولا اعتماد جهاز،
  // ولا رابطًا بمعاملاته — رابط الصفحة موقَّع ويفتحها بلا جلسة.
  const problem = el('section', 'settings__block');
  problem.append(el('h2', 'settings__title', 'أبلغ عن مشكلة'));
  problem.append(
    el('p', 'settings__hint', 'يُرفق حالة التطبيق وحدها: لا توكنات ولا روابط موقَّعة.'),
  );

  const problemForm = el('form', 'form');
  const kindRow = el('label', 'form__row');
  kindRow.append(el('span', 'form__label', 'نوع المشكلة'));
  const kindSelect = el('select', 'form__input');
  for (const kind of REPORT_KINDS) {
    const option = el('option', null, REPORT_KIND_LABELS[kind] ?? kind);
    option.value = kind;
    kindSelect.append(option);
  }
  kindRow.append(kindSelect);

  const noteRow = el('label', 'form__row');
  noteRow.append(el('span', 'form__label', 'وش صار؟ (اختياري)'));
  const noteInput = el('textarea', 'form__input');
  noteInput.rows = 3;
  noteInput.maxLength = 2000;
  noteRow.append(noteInput);

  const send = el('button', 'btn btn--ghost', 'إرسال البلاغ');
  send.type = 'submit';
  problemForm.append(kindRow, noteRow, send);

  problemForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    send.disabled = true;
    send.textContent = 'جارٍ الإرسال…';
    try {
      await submitReport({
        api,
        kind: kindSelect.value,
        description: noteInput.value.trim(),
        context: {
          appVersion: version,
          screen: 'settings',
          health: state,
          lastError: health.lastError,
          online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          endpoint: current.api,
        },
      });
      send.textContent = 'وصل البلاغ ✅';
      noteInput.value = '';
    } catch (error) {
      // الفشل يُقال: بلاغٌ يبدو مُرسلًا ولم يصل أسوأ من زرٍّ لا يعمل
      send.disabled = false;
      send.textContent = 'إرسال البلاغ';
      showToast(
        error?.status === 0 || error?.code === 'unknown_kind'
          ? 'تعذّر الإرسال. حاول بعد قليل.'
          : `تعذّر الإرسال (${error?.code ?? error?.status ?? 'خطأ'})`,
      );
    }
  });
  problem.append(problemForm);
  body.append(problem);

  wrap.append(body, bottomNav('home'));
  mount(wrap);
}

// ─────────────────── تصريف صندوق تقدم القراءة ───────────────────

/** أكثر ما يُصرَّف في إقلاع واحد. الباقي يُصرَّف في الإقلاع القادم. */
const DRAIN_LIMIT = 25;

/**
 * يدفع التقدم الذي لم يستلمه مالكه بعد.
 *
 * مالك التقدم هو Uchiyomi، ومرآته في D1 صندوق صادر. كتابة القارئ تصل المرآة
 * أولًا لأنها عملية طابور، ثم تُكتب عند المالك؛ فإذا فشلت الثانية — شبكة، أو
 * الـAPI ساقط، أو جلسة محتوى منتهية — بقي التقدم في المرآة بلا إقرار. بلا هذا
 * التصريف يفتح القارئ الفصل من الصفحة الأولى بينما الصفحة 30 محفوظة عندنا،
 * والإحصائيات تقول إن الفصل قُرئ.
 *
 * الدفع لا يُرجع المالك للخلف أبدًا: نقرأ قيمته أولًا ولا نكتب إلا ما هو أعلى
 * منها — نفس قاعدة `reconcileProgress` في طبقة المجال.
 */
async function drainProgressOutbox() {
  const pending = await sync.pendingProgress().catch(() => null);
  const rows = (pending?.content ?? []).slice(0, DRAIN_LIMIT);

  for (const row of rows) {
    if (!row?.chapterKey) continue;
    const key = encodeURIComponent(row.chapterKey);
    const mirrorPage = Number(row.page ?? 0);

    const owner = await api(`/v1/books/${key}/progress`).catch((error) => error);
    if (owner instanceof Error) {
      // 404 يعني أن المالك لا يعرف هذا الفصل أصلًا — حُذف أو تغيّر معرّفه. إبقاؤه
      // معلّقًا إلى الأبد يعني طلبًا ضائعًا في كل إقلاع بلا أمل، فنُخرجه من
      // الصندوق بقيمته كما هي. غير ذلك عطل مؤقت: يبقى معلّقًا ويُعاد لاحقًا.
      if (owner.status === 404) sync.enqueue('progress.confirm', { chapterKey: row.chapterKey, page: mirrorPage });
      continue;
    }
    const ownerPage = Number(owner.page ?? 0);

    if (mirrorPage > ownerPage) {
      const written = await api(`/v1/books/${key}/progress`, {
        method: 'PUT',
        body: { page: mirrorPage },
      })
        .then(() => true)
        .catch(() => false);
      if (!written) continue;
    }

    // الإقرار بأعلى القيمتين: إن كان المالك أبعد فهو المرجع، والمرآة تتبعه
    sync.enqueue('progress.confirm', {
      chapterKey: row.chapterKey,
      page: Math.max(mirrorPage, ownerPage),
    });
  }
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
  // اعتماد صحة الواجهة يحافظ على الرجوع الآمن، بلا فحص أو تنبيه تلقائي.
  await reportHealthy();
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
        onFailed: () => showToast({ title: 'لم يكتمل تنزيل التحديث', body: 'نسختك الحالية تعمل كما هي. تأكد من النت وأعد «تحديث التطبيق»' }),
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
    return result.update ? { desktop: result.update } : null;
  }
  const found = await findUpdate({ force });
  if (!found) return null;
  if (found.web) {
    const staged = await stageWeb(found.web);
    if (force && !(staged && await activateStaged())) showToast({ title: 'تعذّر تنزيل تحديث الواجهة', body: 'لم يتغيّر شيء. تأكد من النت والمساحة ثم أعد المحاولة' });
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
  if (document.querySelector('.vupdate')) return;
  const bar = el('div', 'vupdate');
  bar.setAttribute('role', 'status');
  const card = el('div', 'vupdate__card');
  const copy = el('div', 'vupdate__copy');
  copy.append(el('strong', null, apk.required ? 'تحديث مطلوب' : 'يوجد تحديث جديد'));
  const sub = el('span', null, `الإصدار ${apk.version}`);
  copy.append(sub);
  if (apk.changelog?.length) {
    const list = el('ul', 'vupdate__notes');
    for (const line of apk.changelog.slice(0, 4)) list.append(el('li', null, line));
    copy.append(list);
  }
  const go = el('button', 'vupdate__go', 'تثبيت');
  go.type = 'button';
  const idle = (message) => {
    if (message) sub.textContent = message;
    go.disabled = false;
    go.textContent = 'تثبيت';
  };
  go.addEventListener('click', async () => {
    go.disabled = true;
    go.textContent = '0%';
    const out = await installApk(apk, {
      onProgress: (p) => {
        go.textContent = `${Math.round(p * 100)}%`;
      },
      onResult: (status, message) => {
        // سبب أندرويد الحرفي يظهر مع الرسالة: «تعارض» لا يعني دائمًا مفتاحًا مختلفًا
        const why = message ? ` (${message})` : '';
        if (status === 'cancelled') idle('ألغيت التثبيت. اضغط «تثبيت» متى ما بغيت');
        else if (status === 'storage') idle(`المساحة ما تكفي. فضّ مساحة وجرّب${why}`);
        else if (status === 'conflict') idle(`أندرويد رفض التحديث لتعارض مع النسخة المثبتة${why}`);
        else if (status !== 'success') idle(`ما اكتمل التثبيت${why}. جرّب مرة ثانية`);
      },
    });
    if (out.needsPermission) {
      // أندرويد يسأل مرة: «السماح من هذا المصدر». الرجوع منه يكمل وحده
      idle('فعّل «السماح من هذا المصدر» ثم ارجع');
      const resume = async () => {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', resume);
        if ((await canInstall()) && bar.isConnected) go.click();
      };
      document.addEventListener('visibilitychange', resume);
    } else if (out.error) {
      idle(APK_ERRORS[out.error] ?? `ما اكتمل التنزيل. جرّب مرة ثانية (${String(out.error).slice(0, 80)})`);
    } else {
      sub.textContent = 'أكّد «تحديث» في شاشة أندرويد';
      go.textContent = 'تثبيت';
    }
  });
  card.append(copy, go);
  if (!apk.required) {
    const later = el('button', 'vupdate__later', '×');
    later.type = 'button';
    later.setAttribute('aria-label', 'لاحقًا');
    later.addEventListener('click', () => {
      dismiss(apk);
      bar.remove();
    });
    card.append(later);
  }
  bar.append(card);
  document.body.append(bar);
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
  if (supports('webUpdate')) void import('./pwa/update.js').then((m) => m.justUpdated() && setTimeout(() => !document.querySelector('.vcele') && !celebrationFor('pwa') && showWhatsNew(), 1500));
}

/** نتيجة الفحص اليدوي: تأكيد تطبيق نسخة PWA الجاهزة. */
function showWebUpdate(apply) {
  if (document.querySelector('.vupdate')) return;
  const bar = el('div', 'vupdate');
  bar.setAttribute('role', 'status');
  const card = el('div', 'vupdate__card');
  const copy = el('div', 'vupdate__copy');
  copy.append(el('strong', null, 'تحديث PWA جديد جاهز'));
  copy.append(el('span', null, `نسختك الحالية: ${appVersion() ?? RELEASE.version}. اضغط تحديث؛ سيظهر الإصدار الجديد وتفاصيله بعد إعادة التحميل`));
  const go = el('button', 'vupdate__go', 'تحديث');
  go.type = 'button';
  go.addEventListener('click', () => {
    go.disabled = true;
    go.textContent = '…';
    apply();
  });
  const later = el('button', 'vupdate__later', '×');
  later.type = 'button';
  later.setAttribute('aria-label', 'لاحقًا');
  later.addEventListener('click', () => bar.remove());
  card.append(copy, go, later);
  bar.append(card);
  document.body.append(bar);
}

/**
 * احتفال التحديث الكبير (lib/celebrate.js): مرة واحدة بعد الدخول لكل إصدار موسوم. هادئ وفخم:
 * الشعار بتوهج لون القسم، والعنوان، والجديد يدخل بندًا بندًا، وزر واحد.
 */
function maybeCelebrate() {
  if (!sync.signedIn || document.querySelector('.vcele')) return;
  // ويندوز والمتصفح: بنود الكمبيوتر والويب؛ الأندرويد: بنوده
  const platform = globalThis.VantaraDesktop || supports('webUpdate') ? 'pwa' : 'apk';
  const release = celebrationFor(platform);
  if (release) showCelebration(release);
}

function showCelebration(release) {
  const { layer, button } = buildCelebration(document, release, glyph);
  const previousBack = state.back;
  const close = () => {
    markCelebrated(release.version);
    state.back = previousBack;
    document.removeEventListener('keydown', onKey);
    layer.classList.add('vcele--out');
    setTimeout(() => layer.remove(), 260);
  };
  const onKey = (event) => event.key === 'Escape' && close();
  button.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  state.back = () => (close(), true);
  document.body.append(layer);
  button.focus({ preventScroll: true });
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
  const told = describeNotification(row, actorRow?.display_name ?? 'صديق');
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
  } else if (open.name === 'frame') void go({ name: 'frame', id: open.id });
  else if (open.name === 'majlis') void go({ name: 'majlis' });
  else void go({ name: 'notifications' });
}
// التطبيق كان مغلقًا وفُتح من الإشعار: الرابط يُقرأ بعد أن تقوم الواجهة
void globalThis.Capacitor?.Plugins?.App?.getLaunchUrl?.()?.then?.((launch) => {
  const target = notificationLinkTarget(launch?.url);
  if (target) setTimeout(() => sync.signedIn && openNotificationTarget(target), 1500);
})?.catch?.(() => {});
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
  for (const row of rows) {
    // `notification.seen` كتابة تمرّ بالطابور: بين العرض ووصول `seen` في
    // السحب التالي قد تصل فروقات أخرى، فبلا هذا الحرس يظهر نفس التنبيه مرتين
    if (toastedIds.has(row.id)) continue;
    toastedIds.add(row.id);
    const actorRow = sync.row('profiles', row.actor_id);
    const actor = actorRow?.display_name ?? 'صديق';
    // نفس صياغة شاشة الإشعارات: «مشعل أرسل لك فريم» لا «إشعار جديد»
    const frameId = frameIdFromLink(row.link);
    const frame = frameId ? sync.row('frames', frameId) : null;
    const majlisKind = String(row.link ?? '').startsWith('vantara://majlis/') ? row.link.split('/')[3] : null;
    // صياغة واحدة للمنبثق والصندوق وإشعار الجوال (lib/notifications.js)
    const told = describeNotification(row, actor);
    const title = row.kind === 'FRAME' && frame?.broadcast ? `${actor} شارك فريمًا مع الجميع` : told.title;
    const body = told.body;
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
        else if (majlisKind || row.kind === 'MESSAGE') void go({ name: 'majlis' });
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
}

// قائمة الإضافات في حسابك (المرحلة 3، قرار المالك: تلقائية): ما تثبّته أو تحذفه يُكتب لحسابك، وجهازك الآخر يطابقه.
// الكود على الجهاز دائمًا؛ الحساب يحفظ القائمة فقط (lib/extension-sync.js). بلا حساب أو بلا محرك إضافات: لا شيء.
let extensionSync = syncConfigured() ? startExtensionSync({ sync, target: () => engine.syncTarget?.() ?? null }) : null;
if (extensionSync) {
  engine.onLocalExtensionChange?.((change) => void extensionSync.onLocal(change));
  // بعد أن تظهر الواجهة: لا يبطئ الإقلاع
  setTimeout(() => void extensionSync?.reconcile(), 8000);
}

// الفروقات في الخلفية. لا تلمس الشاشة إلا عبر الترقيع الجزئي.
function handleSyncChange(tables) {
  if (tables.some((table) => table === 'settings' || table === 'session')) void extensionSync?.reconcile();
  if (tables.some((table) => table === 'accounts' || table === 'settings' || table === 'session')) refreshSourceEntitlement();
  // PIN أُضيف من جهاز آخر وانتهت الجلسة: قفل فوق الشاشة الحالية لا طرد منها
  if (tables.includes('session') && sync.locked && state.screen !== 'GATE') showLock();
  if (tables.includes('accounts')) followAccountState();
  if (tables.includes('profiles') || tables.includes('presence')) refreshPresenceInPlace();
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
    subtitle: 'انشال رقمك القديم. اختر رقمًا جديدًا لحسابك',
    avatar: profile?.avatar_key ?? null,
    initial: [...name][0] || '؟',
    cancelLabel: 'لاحقًا',
    submit: async (pin) => {
      const out = await sync.setPin(pin).catch(() => ({ ok: false }));
      return out?.ok ? { ok: true } : { error: 'other', message: 'تعذّر الحفظ. حاول مرة ثانية' };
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
  const page = document.querySelector('#root [data-page]')?.getAttribute('data-page')
    || document.querySelector('#root')?.dataset?.page
    || '';
  const hot = page === 'majlis' || page === 'together' || Boolean(document.querySelector('.v35-majlis, .v35-together, .tg-room'));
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
    initial: [...name][0] || '؟',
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
    forgot: async (key) => {
      const isKey = /^\s*vntr/i.test(key);
      try {
        await sync.signIn(me.userId, me.hasPassword && !isKey ? { forgotPin: true, password: key } : { resetKey: key });
        return { ok: true };
      } catch (error) {
        if (error?.code === 'password_wrong') return { message: 'كلمة المرور غير صحيحة' };
        if (error?.code === 'password_locked') return { message: 'محاولات كثيرة. انتظر قليلًا ثم حاول' };
        if (error?.code === 'reset_key_wrong') return { message: 'المفتاح غير صحيح أو انتهى أو استُعمل' };
        if (error?.code === 'account_suspended') return { message: 'هذا الحساب موقوف. كلّم المالك' };
        return { message: error?.status ? 'تعذّر الدخول. حاول مرة ثانية' : 'ما فيه اتصال. حاول مرة ثانية' };
      }
    },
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
    await go({ name: 'welcome' });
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
    await enterLocalAccountAndGoHome(acc);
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
      void drainProgressOutbox();
      void snapshotManager.refreshServers();
    });
    void startUpdates();
    return;
  }

  if (sync.signedIn || sync.user) {
    // جلسة قائمة (أو مرآة محلية حتى لو انتهى التوكن أو انقطع الإنترنت): نفتح الرئيسية فورًا
    startHeartbeat();
    await go({ name: 'home' });
    setTimeout(maybeCelebrate, 1200);
    if (!sync.signedIn) {
      void sync.refreshSession().then(() => sync.pull()).catch(() => {});
    } else {
      void sync.pull();
    }
    void refreshPresence();
    void startUpdates();
    void drainProgressOutbox();
    void snapshotManager.refreshServers();
    return;
  }

  await go({ name: 'gate', server: activeSrv });
  void startUpdates();
}

void boot();
