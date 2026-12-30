import { joinTabs } from './join.js';
import { createAddonNavigation } from './addon-navigation.js';
export { createAddonNavigation, promptSourceWorkType } from './addon-navigation.js';
import { diagnosticsUi } from '../lib/diagnostics-ui.js';
import '../lib/perf-monitor.js';
import { anilistFetch } from '../lib/anilist.js';
import { collectFollowTime } from '../lib/follow-time.js';
import { collectWatched } from '../lib/watch-recovery.js';
/**
 * واجهة VANTARA — الرئيسية، صفحة العمل، المكتبة، الاستكشاف، الدرج.
 *
 * هوية v35 كما هي (البانر الدائري، الاختصارات، الشرائط، الدرج)، ومصدر
 * الحقيقة منّا:
 *
 *   - الأعمال من مصادرنا عبر المحرّك (`works.js`)، مدموجةً عبر المصادر.
 *   - المكتبة والمفضلة و«أقرأ لاحقًا» والتقييم وعين الفصل في حسابك عبر
 *     المزامنة — تظهر على أجهزتك كلها ويراها أصدقاؤك.
 *
 * والشاشات التي لم تُنقل بعد (الإشعارات، ملفي…) تُفتح عبر `deps.go`.
 */

import { createNativeCatalog } from '../addons/native-catalog.js';
import { createSourceVerification } from '../lib/source-verification.js';
import { createWorkVerify } from './shell/work-verify.js';
import { openReport } from './problem-report.js';
import { SHELL_HTML } from './markup.js';
import { createSheetController } from './sheet-lifecycle.js';
import { createDownloadsUI } from './downloads.js';
import { capabilities as downloadCapabilities } from '../lib/downloads/index.js';
import { getAddonRuntime } from '../addons/runtime.js';
import { supportedCapabilities } from '../addons/assessment.js';
import { entitlement } from '../lib/source-entitlement.js';
import { restoreSourceWork } from '../addons/work-view.js';
import { chapterFact, genreNames, matchChapters, monthOf, rowsInGroup } from './manga-work.js';
import { glyph } from './icons.js';
import { CHECK_STEPS, available, browse, browseLive, cachedSpan, chapterSpan, checkAllSources, displayName, editionRows, loadWork, loadWorkOnce, prewarm, resetSources, isAdult, seriesRefOf, createSavedWorks, setSharedLatest, canonicalEventWorks, mergeWorkPages, matchingWork, withUpdateSources, requestedChapterRow, sourceCountOf } from './works.js';
import { readKv, writeKv } from '../lib/chapter-store.js';
import { warmChapter } from './reader.js';
import { readerEngine } from '../lib/reader-engine.js';
import { endWorkSession, translationOn } from './reader-translate.js';
import engine from '../lib/extension-engine.js';
import { chapterKeyOf, clearChapterMarks, isChapterRead, mainChapters, markChapters, startChapter } from './reading.js';
import { countMainChapters } from '../lib/catalog.js';
import { announceCover, coverCandidates, knownCover, onCoverKnown, rememberCover } from './covers.js';
import { readTranslateSettings, setTranslationLocked, translationLocked } from '../lib/translate-settings.js';
import { diagnoseCleaning, jobFinished, jobProgress, jobStop } from '../lib/translation-native.js';
import { clearPerf, formatReport, readPerf, summarize } from '../lib/translate-perf.js';
import { BLOCK_TEXT, createJobRunner } from '../lib/translate-jobs.js';
import { cachedPage } from '../lib/translate.js';
import { countLabel } from './plural.js';
import { createMessages } from './messages/hub.js';
import { shellMoments } from './moment/wire.js';
import { createReceipts } from './messages/receipts.js';
import { resolveArt } from '../lib/together/art.js';
import { prepareRoomAvatar } from './media-encode.js';
import { appVersion, buildChannel, endpoints } from '../lib/config.js';
import { deviceKey } from '../lib/translate-key.js';
import { WHY, clearLeft, leftReport, readLeft } from '../lib/translate-review.js';
import { displayTitle, mergeEditions, serverEditions } from './work-ref.js';
import { createProfile } from './profile.js';
import { createTogether } from './together.js';
import { SECTIONS, readSection, writeSection as storeSection } from './sections.js';
import { addToAnimeList, createAnime, readWatch } from './anime.js';
import { createCinema } from './cinema.js';
import { createAnimeAccount, isAnimeRef, isMediaRef } from './anime-account.js';
import { createRafiq } from './rafiq.js';
import { moment as engineMoment, momentRange, momentStart } from '../lib/anime-engine.js';
import { fetchMangaGenre, fetchMangaPopular } from '../lib/manga-meta.js';
import { createArtStore } from '../lib/art.js';
import { hiddenWorks, restoreWork, setHiddenUser } from '../lib/adult-filter.js';
import { installRemovedGate, isRemovedAny, removedChanged, restoreRemovedWork, setRemovedSource } from '../lib/removed-works.js';
import './motion.js';
import { afterMotion, motionActive, bindTabMotion, finishPageMotion, handoffSurface, pageMotionState, pageIn as pageMotionIn, pageOut, dockIn, dockOut, readyGate, settleIn, veil } from './page-motion.js';
import { haptic } from './dock.js';
import { syncGlass } from './glass.js';
import { canManageDangerZone } from '../lib/identity.js';
import { pinPad } from '../screens/pin-pad.js';
import { imageLoadingNode } from './image-loading.js';
import { copyableText, editableText } from './text-actions.js';
import { recentStore } from '../lib/recent-searches.js';
import { createSourceLatest } from './source-latest.js';
import { DUR, SHIFT, releaseMotion, run } from './motion-system.js';
import { readSavedUpdates, saveUpdates } from './shell/saved-updates.js';
import { connectLocalMangaObserver, connectLocalTimeline, connectUpdates, observeMangaChapters, legacyUpdatesAllowed, setLegacyUpdateMode } from '../lib/update-engine.js';
import { openLatestStore } from '../lib/latest-store.js';
import { migrateLatest, mirrorServer } from '../lib/latest-migrate.js';
import { startLatestRunner } from '../lib/latest-runner.js';
import { noteRefAliases, refsOf } from '../lib/manga-alias-store.js';
import { connectSourceReports } from '../lib/source-report.js';
import { latestGroups, mountTimeline } from './updates-view.js';
import { isEnrichOnlySource } from '../lib/source-policy.js';
import { onChapters } from '../lib/extension-engine.js';
import { createInsights } from './insights.js';
import { currentPlatform, supports } from '../lib/capabilities.js';
import { bridgeConfig, clearBridge, setBridge, testBridge } from '../pwa/platform.js';
import { parsePassport, restorePassport, summary as backupSummary } from '../lib/backup.js';
import { MAX_QUICK_SWITCH_ACCOUNTS, addQuickAccount, getSavedServer, listQuickAccounts, removeQuickAccount, resolveServerMediaUrl, saveServer } from '../lib/residency.js';
import { RELEASE, releaseNotesFor } from '../lib/release.js';
import { refreshHomeLooks } from './home-look.js';
import { applyAppearance, applyMotion, applyShellAppearance, homeStyleOf, migrateAppearance, patchAppearance, readAppearance, shellOLED, stylesOf, toneCss, unifiedLookOn, workStyleOf } from './appearance.js';
import { STUDIOS, categoryOf, isStudio, visibleCategories } from './settings-center.js';
import { createTune } from './shell/tune.js';
import { mountExtras } from './extras/index.js';
import { tuneIndex, tuneLine } from './settings/tune.js';
import { friendMirror, pointTo, renderSettingsHome, renderSettingsWelcome } from './settings/overview.js';
import { aboutHead, accountHead, alertsHead, storageHead, syncHead, translationHead } from './settings/heads.js';
import { mirrorOf, ownArt, ownWorks } from './settings/own-art.js';
import { scopeTag } from './settings/scope.js';
import { discordAvailable, readDiscord, writeDiscord } from '../lib/discord-presence.js';
import { imdbBackdrop } from '../lib/official-art.js';
import { devicePresenceOn, setDevicePresence } from '../lib/device-presence.js';
import { offerCatalogs } from './settings/home-studio.js';
import { releaseLivePreview } from './live-preview/index.js';
import { catalogChoices } from '../lib/addon-rows.js';
import { adoptLayout, homePlan, layoutPayload, layoutScope, layoutTouched, markJoined, setLayoutScope } from '../lib/home-layout.js';
import { anilistIdOf } from '../lib/addon-anime.js';
import { storagePlugin } from './storage-view.js';
import { collectItems, loadIdentity, unifiedFeed } from './unified-home.js';
import { createUnifiedView } from './unified-view.js';
import { workMenuEntries } from './work-menu.js';
import { libraryShelves } from './library-model.js';
import { createUnifiedLibrary } from './unified-library.js';
import { createUnifiedSearch } from './unified-search.js';
import { createCinemaPager, createUnifiedDiscover } from './unified-discover.js';
import { createDiscoverShell } from './shell/discover.js';
import { createCardFacts } from './shell/card-facts.js';
import { installCardLife, setCardMarks } from './card-life.js';
import { installCardPaths } from './card-paths.js';
import { trimArtCache } from '../lib/together/art.js';
import { createSheets } from './shell/sheets.js';
import { createSavedWorksSection } from './shell/saved-works.js';
import { createCards } from './shell/cards.js';
import { createHome } from './shell/home.js';
import { createMangaBanner } from './shell/manga-banner.js';
import { createWorkPage } from './shell/work-page.js';
import { createChapterTranslation } from './shell/chapter-translation.js';
import { createMarkChapters } from './shell/mark-chapters.js';
import { createPreviewSheet } from './shell/preview-sheet.js';
import { createLibraryRating } from './shell/library-rating.js';
import { createWorkBar } from './shell/work-bar.js';
import { createWorkGallery } from './shell/work-gallery.js';
import { createPersonalRating } from './shell/personal-rating.js';
import { createLibrary } from './shell/library.js';
import { createCollections } from './shell/collections.js';
import { createUpdates } from './shell/updates.js';
import { createNotifications } from './shell/notifications.js';
import { createDrawerNav } from './shell/drawer-nav.js';
import { createAccountSecurity } from './shell/account-security.js';
import { createSocial } from './shell/social.js';
import { createServerManage, manageError, settle } from './shell/server-manage.js';
import { createOwnerPanel } from './shell/owner-panel.js';
import { createSectionSwitcher } from './shell/section-switcher.js';
import { createExperience } from './shell/experience.js';

const AR_GENRE = {
  Action: 'أكشن', Adventure: 'مغامرة', Fantasy: 'فانتازيا', Drama: 'دراما', Comedy: 'كوميديا', Romance: 'رومانسي',
  Supernatural: 'قوى خارقة', 'Sci-Fi': 'خيال علمي', Mystery: 'غموض', Thriller: 'إثارة', Horror: 'رعب', Sports: 'رياضة',
  Psychological: 'نفسي', Mecha: 'ميكا', Music: 'موسيقى', 'Slice of Life': 'حياة يومية', Isekai: 'إيسيكاي',
  Historical: 'تاريخي', Superhero: 'أبطال خارقون', Tragedy: 'مأساة', Medical: 'طبي', Philosophical: 'فلسفي',
  Crime: 'جريمة', 'Magical Girls': 'فتيات سحريات', Wuxia: 'ووشيا', Ecchi: 'إيتشي', 'Mahou Shoujo': 'فتيات سحريات',
};
const STATUS_AR = { FINISHED: 'مكتمل', RELEASING: 'مستمر', HIATUS: 'متوقف مؤقتًا', CANCELLED: 'ملغي', NOT_YET_RELEASED: 'لم يبدأ' };
/**
 * التصنيفات وأسماؤها في المصادر. كل مصدر يسمّي تصنيفه بطريقته، فتُرسل
 * الصيغ كلها ويطابقها المحرّك بعد التطبيع (`GenreFilterPolicy`).
 * `hue` لون البلاطة: ثابت لكل تصنيف فتُعرف بلونها قبل اسمها.
 */
const GENRES = [
  { ar: 'أكشن', en: 'Action', hue: 8, names: ['أكشن', 'اكشن', 'Action'] },
  { ar: 'مغامرة', en: 'Adventure', hue: 28, names: ['مغامرة', 'مغامرات', 'Adventure'] },
  { ar: 'فانتازيا', en: 'Fantasy', hue: 265, names: ['فانتازيا', 'فنتازيا', 'خيال', 'Fantasy'] },
  { ar: 'رومانسي', en: 'Romance', hue: 335, names: ['رومانسي', 'رومانسية', 'رومانس', 'Romance'] },
  { ar: 'كوميديا', en: 'Comedy', hue: 45, names: ['كوميديا', 'كوميدي', 'Comedy'] },
  { ar: 'دراما', en: 'Drama', hue: 215, names: ['دراما', 'Drama'] },
  { ar: 'غموض', en: 'Mystery', hue: 190, names: ['غموض', 'Mystery'] },
  { ar: 'رعب', en: 'Horror', hue: 355, names: ['رعب', 'Horror'] },
  { ar: 'نفسي', en: 'Psychological', hue: 290, names: ['نفسي', 'نفسية', 'Psychological'] },
  { ar: 'خيال علمي', en: 'Sci-Fi', hue: 175, names: ['خيال علمي', 'Sci-Fi', 'Science Fiction', 'SciFi'] },
  { ar: 'قوى خارقة', en: 'Supernatural', hue: 245, names: ['قوى خارقة', 'خارق للطبيعة', 'خوارق', 'Supernatural'] },
  { ar: 'إثارة', en: 'Thriller', hue: 0, names: ['إثارة', 'اثارة', 'تشويق', 'Thriller'] },
  { ar: 'رياضة', en: 'Sports', hue: 140, names: ['رياضة', 'رياضي', 'Sports', 'Sport'] },
  { ar: 'حياة يومية', en: 'Slice of Life', hue: 95, names: ['حياة يومية', 'شريحة من الحياة', 'Slice of Life'] },
  { ar: 'إيسيكاي', en: 'Isekai', hue: 205, names: ['إيسيكاي', 'ايسيكاي', 'عالم آخر', 'Isekai'] },
  { ar: 'فنون قتالية', en: 'Martial Arts', hue: 18, names: ['فنون قتالية', 'فنون القتال', 'Martial Arts'] },
  { ar: 'تاريخي', en: 'Historical', hue: 38, names: ['تاريخي', 'تاريخ', 'Historical'] },
  { ar: 'مدرسي', en: 'School Life', hue: 225, names: ['مدرسي', 'حياة مدرسية', 'مدرسة', 'School Life', 'School'] },
];

/** كم فصلًا يُرسم أول مرة. عمل بألف فصل لا يرسم ألف صف قبل أن يظهر شيء. */
const CHAPTER_BATCH = 60;

const drawerGroups = [
  ['', [['الرئيسية', 'home', 'home'], ['مكتبتي', 'library', 'library'], ['اكتشف', 'discover', 'compass'], ['التحميلات', 'downloads', 'downloads']]],
  // قرار المالك (4 ديسمبر 2026): الإشعارات والتوصيات و«شاهد لاحقًا» شيلت من الشريط الجانبي (الإشعارات من الجرس في الرأس)
  ['الاجتماع', [['الأصدقاء', 'friends', 'users']]],
  ['قوائمي', [['الموجز', 'digest', 'spark'], ['المفضلة', 'favorites', 'heart'], ['آخر المشاهدات', 'history', 'history'], ['إحصائيات المتابعة', 'insights', 'chart']]],
  ['', [['الإضافات', 'addons', 'puzzle'], ['الإعدادات', 'settings', 'settings'], ['تبديل الحساب', 'switchAccount', 'switchUser']]],
];

const WORKS_KEY = 'vantara.v35.works';

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') ?? fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // الحصة ممتلئة: ذاكرة مساعدة لا مصدر حقيقة
  }
}

const clean = (s) => (s || '').replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').trim();
// المرجع الداخلي (`ext:…`) لا يصل للشاشة أبدًا، ولو غاب كل اسم آخر
const titleOf = (w) => displayTitle(w?.id, w?.title?.english, w?.title?.romaji, typeof w?.title === 'string' ? w.title : null);
const unique = (arr) => [...new Set(arr.filter(Boolean))];
const uniqueById = (items) => {
  const seen = new Set();
  return items.filter((x) => x && x.id && !seen.has(x.id) && seen.add(x.id));
};
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const genreAr = (g) => AR_GENRE[g] || g;
const initialOf = (text) => [...String(text || '؟').trim()][0]?.toUpperCase() ?? '؟';



/**
 * @param {{ sync: any, mount: (node: Element) => void, go: (route: object) => Promise<void>,
 *           openReader: (route: object) => void, switchAccount: () => void, version: string,
 *           friends?: () => Array<{userId: string, displayName: string, avatarKey: string|null}>,
 *           report?: (input: object) => Promise<unknown> }} deps
 */
export function mountV35(deps, { page = 'home' } = {}) {
  void diagnosticsUi.initialize();
  const { sync } = deps;
  const sharedLatest = createSourceLatest(sync);
  let collectorMode = null, collectorBusy = false, collectorUpdatedAt = 0;
  let latestMigrationReady = false, latestDebugStore = null;
  // Only confirmed server state is displayed; no local-only switch masquerading as a stopped Worker.
  function applyCollectorPolicy(data) {
    if (!setLegacyUpdateMode(data?.mode)) return false;
    collectorMode = data.mode;
    collectorUpdatedAt = Number(data.updatedAt) || 0;
    setSharedLatest(legacyUpdatesAllowed('manga') ? sharedLatest : null);
    return true;
  }
  setSharedLatest(sharedLatest);
  const loadCollectorPolicy = async () => {
    const result = await sync.translation('/v1/latest/collector-policy').catch(() => null);
    if (result?.status === 200) return applyCollectorPolicy(result.body);
    return false;
  };
  void Promise.resolve(sync.ready).then(loadCollectorPolicy).catch(() => {});
  // Update Engine: كل فصل يراه أي مسار يُبلَّغ، والخادم يقرّر ما الجديد
  connectUpdates((path, opts) => sync.translation(path, opts));
  connectSourceReports((path, opts) => sync.translation(path, opts));
  let latestRunnerRef = null;
  let activeLatestAccount = null;
  let unsubLatestAccount = null;
  let mangaSourcesSection = null;
  let mangaSourcesCtrl = null;
  // A4 + A3 + #19: فتح SQLite المحلي فور الإقلاع (0ms تأخير) مع عزل كامل لدورة Latest Runner لكل حساب؛
  // تبديل الحساب أو الخروج يوقف الدورة الجارية فورًا ويعيد ربط مخزن الحساب الجديد دون أي تسرب بين الحسابات.
  const latestAccountKey = () => (sync.localMode ? `local:${sync.user?.userId ?? 'default'}` : `${sync.serverId || 'default'}:${sync.user?.userId ?? 'local'}`);
  function stopLatestSubsystem() {
    const prev = latestRunnerRef;
    latestRunnerRef = null;
    try { prev?.stop?.(); } catch {}
    connectLocalMangaObserver(null);
  }
  function bindLatestSubsystem({ force = false } = {}) {
    const nextKey = latestAccountKey();
    if (!force && nextKey === activeLatestAccount && latestRunnerRef) return;
    stopLatestSubsystem();
    activeLatestAccount = nextKey;
    let store;
    try { store = openLatestStore({ account: nextKey }); } catch { return; }
    latestDebugStore = store;
    const send = (path, opts) => (sync.localMode ? Promise.resolve(null) : sync.translation(path, opts));
    let announce = () => {};
    connectLocalTimeline({ store, ready: () => true, first: 'manga', mirror: (section) => mirrorServer({ store, send, section, onEvents: (events) => announce(events) }) });
    const runner = startLatestRunner({
      store,
      ready: () => true,
      send: sync.localMode ? null : send,
      onCoverFound: ({ work, cover }) => {
        if (!work || !cover) return;
        rememberCover(String(work), cover);
        announceCover(String(work), cover);
      },
    });
    latestRunnerRef = runner;
    announce = runner.announce;
    let latestRefreshTimer = null, latestRefreshedAt = 0;
    // موعد واحد لا يُؤجَّل بكل دفعة: المصادر تبلّغ تباعًا، وكان كل خبر يعيد العدّ فلا تتحدث الرئيسية حتى تسكت كلها
    const scheduleLatestHomeRefresh = () => {
      if (latestRunnerRef !== runner || latestRefreshTimer) return;
      latestRefreshTimer = setTimeout(() => {
        latestRefreshTimer = null;
        if (latestRunnerRef !== runner) return;
        const activePage = q(currentPage());
        if (handsDown > 0 || Date.now() - handsAt < 700) {
          scheduleLatestHomeRefresh();
          return;
        }
        if (motionActive(activePage)) {
          afterMotion(activePage, () => { if (latestRunnerRef === runner) void refreshHomeUpdates({ force: true }); });
          return;
        }
        latestRefreshedAt = Date.now();
        void refreshHomeUpdates({ force: true });
      }, Date.now() - latestRefreshedAt > 5_000 ? 120 : 800); // أول خبر بعد سكون يظهر فورًا، والمتلاحق يُجمع
    };
    runner.onEvents(() => { scheduleLatestHomeRefresh(); });
    runner.onProgress((p) => { if (p?.done) scheduleLatestHomeRefresh(); });
    connectLocalMangaObserver((payload) => {
      if (latestRunnerRef === runner) return runner.observe(payload);
      return Promise.resolve([]);
    });
    if (mangaSourcesCtrl) {
      try { mangaSourcesCtrl.destroy?.(); } catch {}
      mangaSourcesCtrl = null;
      mangaSourcesSection = null;
    }
    void Promise.resolve(sync.ready).catch(() => {}).then(() => {
      if (activeLatestAccount !== nextKey || latestRunnerRef !== runner) return;
      if (sync.localMode) { latestMigrationReady = true; return; }
      // جديد الأعضاء أولًا، ثم تاريخ الخادم: الهجرة تكتب صفحات طويلة على الجسر نفسه
      void Promise.resolve(runner.pullNow?.()).catch(() => {}).then(() => (latestRunnerRef === runner ? migrateLatest({ store, send, onEvents: runner.announce }) : {})).then((st) => {
        if (activeLatestAccount === nextKey) latestMigrationReady = st.done === true;
      }).catch(() => { /* تكمل في التشغيل التالي من حيث وقفت */ });
    });
  }
  bindLatestSubsystem({ force: true });
  let latestSignedIn = Boolean(sync.signedIn);
  unsubLatestAccount = sync.onChange?.((tables) => {
    if (Array.isArray(tables) && tables.includes('session')) {
      const nextKey = latestAccountKey();
      if (nextKey !== activeLatestAccount) {
        bindLatestSubsystem({ force: true });
        void refreshHomeUpdates({ force: true });
      } else if (sync.signedIn && !latestSignedIn) void latestRunnerRef?.pullNow?.(); // فُتح القفل: ما رُفض قبله يُسحب الآن
      latestSignedIn = Boolean(sync.signedIn);
    }
  }) ?? null;
  onChapters(observeMangaChapters);
  // أجهزة امتلأ تخزينها بكاش الصور (قبل سقفه) تتحرر من أول إقلاع، فتُحفظ الإعدادات من جديد
  try { trimArtCache(); } catch { /* اختياري */ }
  migrateAppearance();
  // ما سُجّل خارج جذر القشرة (النافذة، المستند، نواقل الوحدات) يُفكّ في destroy: مستمع واحد باقٍ يمسك القشرة القديمة كلها
  // في الذاكرة بعد تبديل الحساب ويبقى يعمل عليها
  const teardown = [];
  const listen = (target, type, fn, options) => { target?.addEventListener?.(type, fn, options); teardown.push(() => target?.removeEventListener?.(type, fn, options)); };
  // مؤقتات القشرة: عمل مؤجّل (تجهيز الأقسام، التسخين، المسح) لا يعمل على قشرة خرج منها الحساب
  const pendingTimers = new Set();
  let destroyed = false;
  const later = (fn, ms) => { if (destroyed) return 0; const t = setTimeout(() => { pendingTimers.delete(t); fn(); }, ms); pendingTimers.add(t); return t; };
  teardown.push(() => { destroyed = true; for (const t of pendingTimers) clearTimeout(t); pendingTimers.clear(); });
  const root = el('div', 'v35');
  bindTabMotion(root);
  if (globalThis.Capacitor?.getPlatform?.() === 'android') root.classList.add('native-android');
  root.innerHTML = SHELL_HTML;
  const sourceVerification = createSourceVerification();
  // SY2: تخزين الجهاز ممتلئ فلم يُحفظ سجل الدمج أو قرار غلاف: يُقال مرة في الجلسة بدل أن يضيع بصمت
  let storageFullSaid = false;
  const onStorageFull = () => { if (storageFullSaid) return; storageFullSaid = true; setTimeout(() => toast('ذاكرة التطبيق الصغيرة ممتلئة حتى بعد تفريغ الكاش؛ بعض ما يتعلمه عن أعمالك قد لا يبقى بعد إعادة الفتح. بياناتك المزامنة بأمان', 8000), 0); };
  globalThis.addEventListener?.('vantara:storage-full', onStorageFull);
  // ES1: ملف إعدادات الإضافات كان تالفًا فحُفظ جانبًا وأقلع التطبيق بلا إضافات المستخدم بدل أن ينهار
  const onExtensionsRecovered = () => setTimeout(() => toast('ملف إعدادات الإضافات كان تالفًا فحفظناه جانبًا. أضف مستودعاتك وإضافاتك من جديد من صفحة الإضافات', 7000), 0);
  globalThis.addEventListener?.('vantara:extensions-recovered', onExtensionsRecovered);

  // Startup invariant: the shell must mount before any optional native bridge work.
  // Follow-time is telemetry/accounting; a missing, stale, or temporarily broken
  // Capacitor plugin must never strand the app on the static splash screen.
  deps.mount(root);
  let followTimeClosed = false;
  // Optional Debug family binds its private store to the already selected profile.
  // Shell mounting remains synchronous; unavailable bridges never block startup.
  if(globalThis.Capacitor?.Plugins?.VantaraRuntime)queueMicrotask(()=>{
    void getAddonRuntime().then(async addons=>{
      // الجلسة تُقرأ من التخزين بعد الإقلاع؛ الربط قبلها يفتح مخزن «local» الفارغ فتختفي إضافات
      // CloudStream المثبتة في الحساب من الأقسام حتى تُفتح صفحة الإضافات.
      await addons.ready;await sync.ready?.catch?.(()=>{});if(followTimeClosed)return;
      await addons.registry.setProfile(sync.user?.userId ?? 'local');
      if(!followTimeClosed)await addons.reloadSources?.();
    }).catch(()=>{});
  });
  let stopFollowTime = () => {};
  queueMicrotask(() => {
    if (followTimeClosed) return;
    try {
      stopFollowTime = collectFollowTime(sync);
    } catch {
      // The collector is best-effort. Its durable native journal can retry later.
    }
  });
  const q = (id) => root.querySelector(`#${id}`);
  /**
   * القسم المحفوظ للمستخدم (المبدّل). في «توحيد المحتوى» لا مبدّل: فتح فيلم أو أنمي يلبس الصفحة هوية قسمها
   * (applySection) ولا يغيّر القسم الذي اختاره صاحبه، وإلا وجد نفسه في السينما حين يطفئ الموحد (#323 U-12).
   */
  const writeSection = (id) => { if (root.dataset.content !== 'unified') storeSection(id); };
  // الشريط الجانبي للشاشات العريضة يُرسم بعد اكتمال الإقلاع (يقرأ رفيق والحساب)
  const wideScreen = globalThis.matchMedia?.('(min-width: 1024px)');
  let railReady = false;

  const state = {
    home: { trending: [], featured: [], recent: [], popular: [] },
    current: null,
    nextRow: null,
    stack: [],
    catalog: [],
    catalogPage: 0,
    catalogHasNext: true,
    discoverQuery: '',
    collection: { kind: 'catalogue', page: 0, hasNext: true, items: [] },
    searchTimer: null,
    eyeTimer: null,
    heroItems: [],
    heroPhysicalIndex: 1,
    heroTimer: null,
    libraryFilter: 'all',
    chapterSource: null,
    chapterNewestFirst: true,
    chapterShown: CHAPTER_BATCH,
  };

  // ───────────────────────── الرسائل والأوراق ─────────────────────────

  function toast(msg, ms = 2200) {
    const t = q('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._x);
    t._x = setTimeout(() => t.classList.remove('show'), ms);
  }

  // ورقة واحدة مشتركة: الإغلاق يُعطّل شجرة اللمس كاملة، لا خلفيتها فقط.
  const sheetController = createSheetController(q('sheet'), q('sheetBody'));
  const openSheet = sheetController.open;
  const closeSheet = sheetController.close;
  function sheetItem(icon, label, run, { pressed, danger } = {}) {
    const b = el('button', `sheet-item${danger ? ' sheet-item--danger' : ''}`);
    b.type = 'button';
    b.innerHTML = glyph(icon);
    b.append(el('span', null, label));
    if (pressed !== undefined) {
      b.setAttribute('aria-pressed', String(pressed));
      if (pressed) b.insertAdjacentHTML('beforeend', `<span class="trail">${glyph('check', { size: 20 })}</span>`);
    }
    b.onclick = run;
    return b;
  }

  // Moved to shell/sheets.js (1 declarations; 11 stateful statements stay here in order). Created lazily.
  var sheetsSection$;
  function sheetsSection() {
    return (sheetsSection$ ??= createSheets({
      get openSheet() { return openSheet; },
      get el() { return el; },
      get sheetItem() { return sheetItem; },
      get toast() { return toast; },
      get closeSheet() { return closeSheet; },
    }));
  }
  function openTextActions() { return sheetsSection().openTextActions.apply(this, arguments); }
  let textPress = null;
  const cancelTextPress = () => { if (textPress) clearTimeout(textPress.timer); textPress = null; };
  root.addEventListener('pointerdown', (event) => {
    cancelTextPress();
    const value = copyableText(event.target);
    if (!value) return;
    const press = { x: event.clientX, y: event.clientY, value, timer: null };
    press.timer = setTimeout(() => {
      if (textPress !== press) return;
      openTextActions(value);
      textPress = null;
    }, 500);
    textPress = press;
  });
  root.addEventListener('pointermove', (event) => {
    if (textPress && Math.hypot(event.clientX - textPress.x, event.clientY - textPress.y) > 8) cancelTextPress();
  });
  for (const kind of ['pointerup', 'pointercancel']) root.addEventListener(kind, cancelTextPress);
  root.addEventListener('contextmenu', (event) => {
    if (editableText(event.target)) return;
    event.preventDefault();
    cancelTextPress();
    const value = copyableText(event.target);
    if (!value) return; // بطاقة العمل تعالج ضغطتها المطوّلة بنفسها.
    event.stopPropagation();
    if (!q('sheet').classList.contains('show')) openTextActions(value);
  }, true);

  // Moved to shell/saved-works.js (13 declarations; 12 stateful statements stay here in order). Created lazily.
  var savedWorksSectionSection$;
  function savedWorksSectionSection() {
    return (savedWorksSectionSection$ ??= createSavedWorksSection({
      get sync() { return sync; },
      get savedWorks() { return savedWorks; },
      get titleOf() { return titleOf; },
      get me() { return me; },
      get workFromRef() { return workFromRef; },
    }));
  }
  function descriptorOf() { return savedWorksSectionSection().descriptorOf.apply(this, arguments); }
  function historyWorks() { return savedWorksSectionSection().historyWorks.apply(this, arguments); }
  function iAmOwner() { return savedWorksSectionSection().iAmOwner.apply(this, arguments); }
  function inCollection() { return savedWorksSectionSection().inCollection.apply(this, arguments); }
  function libraryEntry() { return savedWorksSectionSection().libraryEntry.apply(this, arguments); }
  function libraryRows() { return savedWorksSectionSection().libraryRows.apply(this, arguments); }
  function qualifiesOwnView() { return savedWorksSectionSection().qualifiesOwnView.apply(this, arguments); }
  function recordChapterView() { return savedWorksSectionSection().recordChapterView.apply(this, arguments); }
  function rememberWork() { return savedWorksSectionSection().rememberWork.apply(this, arguments); }
  function removeView() { return savedWorksSectionSection().removeView.apply(this, arguments); }
  function serverWork() { return savedWorksSectionSection().serverWork.apply(this, arguments); }
  function viewRows() { return savedWorksSectionSection().viewRows.apply(this, arguments); }
  // يُقرأ مرة ويبقى في الذاكرة (SY4)
  const savedWorks = createSavedWorks({ key: WORKS_KEY });
  // ‹2› shell/saved-works.js: declarations that were here moved with the section above
  function workFromRef(ref, fallbackTitle, cover) {
    const saved = savedWorks.get(ref);
    const row = serverWork(ref);
    const title = displayTitle(ref, row?.title, saved?.title, fallbackTitle);
    // الغلاف الموحّد (الخادم) أولًا، ثم ما عرفه هذا الجهاز: نفس الغلاف في كل الشاشات
    const thumbnailUrl = row?.cover_url ?? saved?.thumbnailUrl ?? cover ?? null;
    // نسخ الجهاز أولًا (تحمل تفاصيل آخر فتح)، ثم ما عرفه غيره عبر الخادم
    const editions = mergeEditions(saved?.editions, serverEditions(row));
    const base = { key: saved?.key ?? String(ref ?? '').replace(/^ext:/, ''), title, thumbnailUrl, editions };
    return {
      id: ref,
      title: { english: title },
      genres: [],
      status: null,
      coverImage: { large: thumbnailUrl, extraLarge: cover || thumbnailUrl },
      bannerImage: thumbnailUrl || cover || null,
      staff: { edges: [] },
      _work: base,
    };
  }

  const me = () => sync.user?.userId;
  setHiddenUser(me);
  // «حذف العمل» من التطبيق كله: بصمات الأعمال المحذوفة (بلا أسماء) من المزامنة، تُخفي العمل في كل مكان
  setRemovedSource(() => sync.rows('removed_work_tokens', () => true), sync.localMode ? 'local' : sync.serverId);
  // قاعدة الحذف الواحدة: أي بطاقة لعمل محذوف تُشال من أي شاشة (إلا الأرشيف)، الآن وفي كل رسم لاحق
  teardown.push(installRemovedGate(root));
  // ‹3› shell/saved-works.js: declarations that were here moved with the section above

  // ترجمة الفصول مقدمًا: الطابور المحفوظ (lib/translate-jobs.js)، يُنشأ مبكرًا فكل من يسأله يجده
  const translationJobs = createJobRunner({ sync, engine, native: { jobProgress, jobFinished, jobStop } });
  const jobStatus = new Map(translationJobs.jobs().map((j) => [j.id, j.status]));
  let jobSheetRefresh = null;
  teardown.push(() => translationJobs.dispose());
  translationJobs.subscribe((list) => {
    for (const j of list) {
      const was = jobStatus.get(j.id);
      if (was && was !== j.status) {
        if (j.status === 'done') toast(`جاهزة للقراءة: ${j.title} ✓`);
        else if (j.status === 'paused' && j.reason) toast(BLOCK_TEXT[j.reason] ?? 'توقفت الترجمة');
      }
      jobStatus.set(j.id, j.status);
    }
    jobSheetRefresh?.();
    if (state.current) renderTranslateToggle(state.current);
    refreshSettings();
  });
  // بعد الدخول: ما كان شغّالًا يكمل من حيث وقف (الحساب يحتاج لحظة ليجهز)
  (function resumeJobsWhenSignedIn(tries = 0) {
    if (!supports('translation')) return;
    if (sync.user) return void translationJobs.resumeAll();
    if (tries < 60) setTimeout(() => resumeJobsWhenSignedIn(tries + 1), 5000);
  })();
  // ‹4› shell/saved-works.js: declarations that were here moved with the section above
  function libraryWorks(filter = 'all') {
    const refs = new Set([
      ...libraryRows().map((r) => r.series_ref),
      ...sync.rows('collections', (r) => r.user_id === me() && r.member && !isMediaRef(r.series_ref)).map((r) => r.series_ref),
      ...sync.rows('completions', (r) => r.user_id === me() && r.member && !isMediaRef(r.series_ref)).map((r) => r.series_ref),
    ]);
    const cards = [...refs]
      .map((ref) => {
        const row = libraryRows().find((r) => r.series_ref === ref);
        const col = sync.rows('collections', (r) => r.user_id === me() && r.series_ref === ref)[0];
        const work = sync.rows('works', (w) => w.series_ref === ref)[0];
        return {
          entry: libraryEntry(ref),
          work: workFromRef(ref, row?.series_title ?? col?.series_title ?? work?.title, row?.cover_url ?? col?.cover_url ?? work?.cover_url),
        };
      })
      .filter(({ entry }) => {
        if (!entry) return false;
        if (filter === 'reading') return Boolean(entry.row);
        if (filter === 'later') return entry.later;
        if (filter === 'favorite') return entry.favorite;
        if (filter === 'completed') return entry.completed;
        return true;
      })
      .map(({ work }) => work);
    return mergeWorkPages(cards);
  }
  // ‹5› shell/saved-works.js: declarations that were here moved with the section above
  // Moved to shell/cards.js (55 declarations; 10 stateful statements stay here in order). Created lazily.
  var cardsSection$;
  function cardsSection() {
    return (cardsSection$ ??= createCards({
      get avatarNode() { return avatarNode; },
      get initialOf() { return initialOf; },
      get nearObserver() { return nearObserver; },
      get sync() { return sync; },
      get art() { return art; },
      get titleOf() { return titleOf; },
      get mountImage() { return mountImage; },
      get rememberWork() { return rememberWork; },
      get dexTried() { return dexTried; },
      get DEX_RETRY_MS() { return DEX_RETRY_MS; },
      get iAmOwner() { return iAmOwner; },
      get toast() { return toast; },
      get root() { return root; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get sheetItem() { return sheetItem; },
      get libraryEntry() { return libraryEntry; },
      get closeSheet() { return closeSheet; },
      get descriptorOf() { return descriptorOf; },
      get inCollection() { return inCollection; },
      get openWork() { return openWork; },
      get genreAr() { return genreAr; },
      get playableSources() { return playableSources; },
      get addSource() { return addSource; },
    }));
  }
  function card() { return cardsSection().card.apply(this, arguments); }
  function artFor() { return cardsSection().artFor.apply(this, arguments); }
  function decideArt() { return cardsSection().decideArt.apply(this, arguments); }
  function deleteWork() { return cardsSection().deleteWork.apply(this, arguments); }
  function emptyState() { return cardsSection().emptyState.apply(this, arguments); }
  function idOf() { return cardsSection().idOf.apply(this, arguments); }
  function isFramedCoverHost() { return cardsSection().isFramedCoverHost.apply(this, arguments); }
  function mountLegacy() { return cardsSection().mountLegacy.apply(this, arguments); }
  function nearViewport() { return cardsSection().nearViewport.apply(this, arguments); }
  function paintDecided() { return cardsSection().paintDecided.apply(this, arguments); }
  function ratingFor() { return cardsSection().ratingFor.apply(this, arguments); }
  function renderGrid() { return cardsSection().renderGrid.apply(this, arguments); }
  function renderStrip() { return cardsSection().renderStrip.apply(this, arguments); }
  function showAddMangaSource() { return cardsSection().showAddMangaSource.apply(this, arguments); }
  function skeletonCards() { return cardsSection().skeletonCards.apply(this, arguments); }
  const nearObserver =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              if (!e.isIntersecting) continue;
              nearObserver.unobserve(e.target);
              cardsSection().nearWaiters.get(e.target)?.();
              cardsSection().nearWaiters.delete(e.target);
            }
          },
          { rootMargin: '600px 600px' },
        );
  // ‹2› shell/cards.js: declarations that were here moved with the section above
  /**
   * قرار فن العمل الواحد (lib/art.js): كل شاشة تقرأ غلاف العمل من هنا، والبطاقة تحسمه أول ما تقترب من الشاشة
   * فتجده صفحة العمل محسومًا بأبعاده (يظهر بنسبته من أول إطار، والغلاف نفسه في الخارج والداخل). كانت ثلاث
   * قواعد (البطاقات: أول رابط يتحمّل، وصفحة العمل: بالقياس، والفهرس: بشكل الرابط) وأربع ذاكرات.
   */
  // المرحلة 1 (CV4): قرار غلاف العمل يُقرأ من كل مراجعه (refsOf)، فلا يتبدل الغلاف حين يتغيّر مفتاح البطاقة
  const art = createArtStore({ refsOf });
  // اسم ثانٍ للمخزن حيث يظلّل معامل «art» (قرار الفن) الاسم الأول
  const artStore = art;
  // حُذف مصدر: أغلفته المحسومة تُنسى فتُحسم من غيره (قاعدة المالك: الغلاف ثابت إلا بحذف مصدره)
  // قائمة فارغة لا تُصدَّق (لم تكتمل بعد، أو المحرك غير متاح): لا يُنسى شيء
  void engine.sources().then((list) => { if (Array.isArray(list) && list.length) art.forgetSources(new Set(list.map((x) => x.id))); }).catch(() => {});
  // ‹3› shell/cards.js: declarations that were here moved with the section above

  async function mountImage(container, work, opts = {}) {
    const token = String(Math.random());
    container.dataset.imageToken = token;
    const fill = isFramedCoverHost(container);
    const canonical = work?.id ? sync.rows('works', (x) => x.series_ref === String(work.id))[0]?.cover_url ?? null : null;
    // القرار المحسوم للعمل (من أي شاشة حسمته): يظهر فورًا بنسبته، بلا هيكل ولا انتظار
    const fallBack = () => { if (container.dataset.imageToken === token) void mountLegacy(container, work, opts, token, canonical); };
    const decided = art.get(idOf(work));
    if (decided) return paintDecided(container, work, decided, { position: opts.position, onFail: fallBack });
    // لم يُحسم بعد: هيكل بمقاسه حتى يُحسم، ثم يظهر الغلاف النهائي مرة (لا غلاف مؤقت يُستبدل)
    if (idOf(work) && !idOf(work).startsWith('anime:') && !idOf(work).startsWith('cinema:')) {
      container.replaceChildren(imageLoadingNode(document, { fill }));
      await nearViewport(container);
      if (container.dataset.imageToken !== token) return null;
      const d = await decideArt(work);
      if (container.dataset.imageToken !== token) return null;
      if (d) return paintDecided(container, work, d, { position: opts.position, fade: true, onFail: fallBack });
    }
    return mountLegacy(container, work, opts, token, canonical);
  }
  // ‹4› shell/cards.js: declarations that were here moved with the section above
  const stopCoverKnown = onCoverKnown((workId, url) => {
    for (const [container, work] of cardsSection().waitingCovers) {
      if (!container.isConnected) {
        cardsSection().waitingCovers.delete(container);
        continue;
      }
      if (String(work.id) !== workId) continue;
      cardsSection().waitingCovers.delete(container);
      void mountImage(container, { ...work, coverImage: { ...(work.coverImage ?? {}), extraLarge: url, large: url } });
    }
  });
  teardown.push(stopCoverKnown, () => nearObserver?.disconnect());
  // ‹5› shell/cards.js: declarations that were here moved with the section above
  const DEX_RETRY_MS = 14 * 86_400_000;
  const dexTried = (() => { try { return JSON.parse(localStorage.getItem(cardsSection().DEX_TRIED_KEY) ?? '{}') ?? {}; } catch { return {}; } })();
  // ‹6› shell/cards.js: declarations that were here moved with the section above

  const workVerify = createWorkVerify({
    emptyState, openWork, q, refreshDetailMeta, rememberWork, renderChapters, renderSources, setStoredCta, sourceVerification, state, toast,
    get currentPage() { return currentPage; },
  });
  teardown.push(workVerify.destroy);
  /**
   * عدد المصادر التي تشغّل أو تقرأ في هذا القسم لحسابك، أو null إن لم يُعرف بعد (فلا نقول «أضف مصدرًا»
   * لحساب موجود لم يصل صفّه من المزامنة). نموذج Stremio: الكتالوج يعرض كل عمل، والمشاهدة/القراءة من
   * مصادر يضيفها المستخدم.
   */
  async function playableSources(section) {
    // الحساب المحلي («بلا خادم») لا صفّ له يُنتظر: مصادره هي ما على الجهاز، فيُقال له «أضف مصدرًا»
    if (entitlement().state === 'unknown' && !entitlement().standalone) return null;
    if (section === 'manga') {
      const list = await engine.sources().catch(() => null);
      // إضافة غير عربية ثبّتها المستخدم تقرأ فعلًا: تُعدّ، فلا يُقال «أضف مصدرًا» وهي موجودة (UE10)
      return list ? list.length : null;
    }
    const addons = await getAddonRuntime().catch(() => null);
    if (!addons) return null;
    await addons.ready;
    const runtimeName = addons.runtimeName ?? addons.registry.runtimeName ?? 'pwa';
    const kinds = section === 'cinema' ? ['movie', 'series'] : ['anime', 'movie', 'series'];
    return addons.registry.list().filter((a) => a.enabled !== false
      && (a.contentTypes ?? []).some((t) => kinds.includes(t))
      && (a.bundled ? (a.capabilities ?? []).includes('streams') : supportedCapabilities(a, runtimeName).includes('streams'))).length;
  }
  function addSource() {
    void openAddons();
  }
  // ‹7› shell/cards.js: declarations that were here moved with the section above
  // Moved to shell/home.js (25 declarations; 9 stateful statements stay here in order). Created lazily.
  var homeSection$;
  function homeSection() {
    return (homeSection$ ??= createHome({
      get el() { return el; },
      get openCollection() { return openCollection; },
      get renderStrip() { return renderStrip; },
      get sync() { return sync; },
      get deps() { return deps; },
      get me() { return me; },
      get workFromRef() { return workFromRef; },
      get state() { return state; },
      get renderHero() { return renderHero; },
      get latestPartial() { return latestPartial; }, set latestPartial(v) { latestPartial = v; },
      get renderGrid() { return renderGrid; },
      get q() { return q; },
      get mangaSourcesSection() { return mangaSourcesSection; }, set mangaSourcesSection(v) { mangaSourcesSection = v; },
      get mangaSourcesCtrl() { return mangaSourcesCtrl; }, set mangaSourcesCtrl(v) { mangaSourcesCtrl = v; },
      get latestRunnerRef() { return latestRunnerRef; },
      get sourceVerification() { return sourceVerification; },
      get mountImage() { return mountImage; },
      get workOfEvent() { return workOfEvent; },
      get openWork() { return openWork; },
      get openNativeAddonSource() { return openNativeAddonSource; },
      get currentPage() { return currentPage; },
      get root() { return root; },
      get uniqueById() { return uniqueById; },
      get GENRES() { return GENRES; },
      get historyWorks() { return historyWorks; },
      get libraryWorks() { return libraryWorks; },
      get handsDown() { return handsDown; },
      get handsAt() { return handsAt; },
      get titleOf() { return titleOf; },
      get genreAr() { return genreAr; },
      get skeletonCards() { return skeletonCards; },
      get renderHeroFallback() { return renderHeroFallback; },
      get emptyState() { return emptyState; },
      get refreshHomeUpdates() { return refreshHomeUpdates; },
      get showAddMangaSource() { return showAddMangaSource; },
      get homeCheckedAt() { return homeCheckedAt; }, set homeCheckedAt(v) { homeCheckedAt = v; },
    }));
  }
  function globalPopular() { return homeSection().globalPopular.apply(this, arguments); }
  function latestFirstPage() { return homeSection().latestFirstPage.apply(this, arguments); }
  function loadHome() { return homeSection().loadHome.apply(this, arguments); }
  function orderedSafeMangaSources() { return homeSection().orderedSafeMangaSources.apply(this, arguments); }
  function recentFromLatest() { return homeSection().recentFromLatest.apply(this, arguments); }
  function refreshFriendsHero() { return homeSection().refreshFriendsHero.apply(this, arguments); }
  function renderHome() { return homeSection().renderHome.apply(this, arguments); }
  function repaintHomeWhenIdle() { return homeSection().repaintHomeWhenIdle.apply(this, arguments); }
  let homeCheckedAt = 0;
  // ‹2› shell/home.js: declarations that were here moved with the section above
  let latestPartial = null;
  // ‹3› shell/home.js: declarations that were here moved with the section above
  // آخر لمس أو تمرير (طوابع فقط، لا تحريك): ما يصل من المزامنة ينتظر سكون اليد قبل أن يمس ما تحتها
  let handsAt = 0;
  let handsDown = 0;
  const noteHands = () => { handsAt = Date.now(); };
  listen(document, 'pointerdown', () => { handsDown += 1; noteHands(); }, { passive: true, capture: true });
  for (const type of ['pointerup', 'pointercancel']) listen(document, type, () => { handsDown = Math.max(0, handsDown - 1); noteHands(); }, { passive: true, capture: true });
  listen(document, 'scroll', noteHands, { passive: true, capture: true });
  listen(document, 'wheel', noteHands, { passive: true, capture: true });
  // ‹4› shell/home.js: declarations that were here moved with the section above
  // Moved to shell/manga-banner.js (13 declarations; 2 stateful statements stay here in order). Created lazily.
  var mangaBannerSection$;
  function mangaBannerSection() {
    return (mangaBannerSection$ ??= createMangaBanner({
      get descriptorOf() { return descriptorOf; },
      get libraryEntry() { return libraryEntry; },
      get sync() { return sync; },
      get toast() { return toast; },
      get el() { return el; },
      get titleOf() { return titleOf; },
      get mountImage() { return mountImage; },
      get state() { return state; },
      get openWork() { return openWork; },
      get q() { return q; },
      get genreAr() { return genreAr; },
      get STATUS_AR() { return STATUS_AR; },
      get currentPage() { return currentPage; },
      get root() { return root; },
    }));
  }
  function bindHero() { return mangaBannerSection().bindHero.apply(this, arguments); }
  function heroCoverNode() { return mangaBannerSection().heroCoverNode.apply(this, arguments); }
  function heroPosition() { return mangaBannerSection().heroPosition.apply(this, arguments); }
  function restartHero() { return mangaBannerSection().restartHero.apply(this, arguments); }
  function renderHero() {
    const items = state.heroItems;
    if (!items.length) return renderHeroFallback();
    q('hero').classList.remove('mg-hero--empty');
    q('heroTrack').replaceChildren(...items.map((w, i) => heroCoverNode(w, i)));
    q('heroDots')?.replaceChildren();
    state.heroIndex = Math.min(state.heroIndex ?? 0, items.length - 1);
    heroPosition(false);
    bindHero();
    restartHero();
  }
  function renderHeroFallback() {
    state.heroItems = [];
    q('hero').classList.add('mg-hero--empty');
    q('heroTrack').replaceChildren();
    q('heroAmb').replaceChildren();
    delete q('heroAmb').dataset.key;
    const copy = q('heroCopy');
    copy.classList.remove('flow-lines');
    copy.replaceChildren(el('div', 'hero-kicker', 'مانجا · مانهوا · مانها'), el('h3', 'hero-name', 'VANTARA'));
    q('heroDots')?.replaceChildren();
  }
  // ‹2› shell/manga-banner.js: declarations that were here moved with the section above

  // ───────────────────────── صفحة العمل ─────────────────────────

  let mangaWorkOpen = 0;
  async function openWork(work, { readNumber = null, readLanguage = null, expectedChapter = null, autoRead = false, local = null } = {}) {
    // كيان داخلي (فحص/اختبار) لا يُفتح كعمل أبدًا
    if (/^__/.test(String(work?.id ?? ''))) return;
    // عملٌ فُتح من نتائج بحث مكتوب: هذا ما قصدته، فيُحفظ في «آخر ما بحثت عنه»
    if (currentPage() === 'search' && searchTerm) rememberSearch(searchTerm);
    // أنمي (ترشيح، إشعار، حضور…): صفحته في قسم الأنمي، لا صفحة مانجا بنفس العنوان
    // محذوف من التطبيق (المالك): لا يُفتح من أي مكان — رابط، إشعار، مكتبة، سجل — بلا ذكر لسبب
    if (isRemovedAny([String(work?.id ?? ''), work?._work?.key, ...(work?._work?.keys ?? [])].filter(Boolean))) return toast('هذا العمل غير متاح');
    if (isAnimeRef(String(work?.id ?? ''))) return openAnimeRef(String(work.id), { title: titleOf(work), cover: work.coverImage?.large ?? null });
    if (String(work?.id ?? '').startsWith('cinema:')) return openCinemaRef(String(work.id), { title: titleOf(work), cover: work.coverImage?.large ?? null });
    const opening = ++mangaWorkOpen;
    const isCurrentWork = () => opening === mangaWorkOpen && state.current?.id === work.id;
    // بطاقةٌ بُنيت قبل وصول وصف العمل من الخادم: يُعاد بناؤها بما عُرف منذ ذلك
    // «على الجهاز»: الصفحة نفسها ببياناتها المحفوظة، والفصول المحمّلة وحدها تُقرأ من الجهاز
    state.localManga = local;
    if (local) return openLocalManga(work, local);
    if (!work._work?.editions?.length && String(work.id).startsWith('ext:')) {
      work = workFromRef(String(work.id), titleOf(work), work.coverImage?.large);
    }
    if (state.current && String(state.current.id) !== String(work.id)) endWorkSession(String(state.current.id));
    state.current = work;
    state.nextRow = null;
    state.chapterSource = null;
    state.chapterNewestFirst = true;
    state.chapterShown = CHAPTER_BATCH;
    state.chapterRange = null;
    if (work._work?.editions?.length) rememberWork(work);
    showPage('detail');
    mountDetail();
    renderDetail(work);
    renderChaptersLoading();
    if (!work._work?.editions?.length) {
      // عملٌ من المكتبة على جهاز آخر: نُسخه لم تُحفظ هنا، فيُبحث عنه بعنوانه
      try {
        const { items } = await browse({ query: titleOf(work), keepWestern: true });
        const found = matchingWork(items, work);
        if (found && state.current === work) {
          // المرجع يبقى مرجعك: مكتبتك وتقدّمك مربوطان به لا بمفتاح النتيجة
          const kept = { ...found, id: work.id, _work: { ...found._work, key: work._work.key } };
          // مرجع «الأكثر قراءة» (اسم AniList) ومرجع المصادر عمل واحد: المكتبة والتقدّم يُقرآن من الاثنين
          if (String(found.id) !== String(work.id)) noteRefAliases([[String(work.id), String(found.id)]]);
          work = kept;
          state.current = kept;
          rememberWork(kept);
        }
      } catch {
        // يبقى العمل بلا نُسخ ويقول ذلك أدناه
      }
    }
    if (state.current !== work) return;
    if (!work._work?.editions?.length) {
      if (await showAddMangaSource(q('chapterPanel'))) { setReadCta(null); return; }
      if (state.current !== work) return;
      emptyState(q('chapterPanel'), {
        icon: 'search',
        title: 'تعذّر الوصول إلى المصادر الآن',
        text: 'نحاول من جديد بعد لحظة، أو المسها الآن.',
        action: { label: 'أعد المحاولة', icon: 'refresh', run: () => void openWork(work, { readNumber, readLanguage, expectedChapter }) },
      });
      setReadCta(null);
      return;
    }
    // VANTARA: الفصول المحفوظة فورًا، وكل مصدر يردّ يضيف ما عنده بصمت
    let wanted = readNumber;
    const tryWanted = (w, final) => {
      if (wanted === null) return;
      const row = requestedChapterRow(w,wanted,{arabicOnly:readLanguage==='ar'});
      if (row) {
        wanted = null;
        openChapter(w, row);
      } else if (final) {
        const number=wanted;wanted = null;
        toast(readLanguage==='ar'?`الفصل ${number} غير متاح في المصادر العربية حاليًا؛ قد يكون مقفلًا عند المصدر`:'هذا الفصل غير متوفر في مصادرنا الآن');
      }
    };
    let deferredWork = null;
    const show = (full, { settled }) => {
      if (!isCurrentWork()) return;
      if (!full._chapters?.length && !settled) return;
      // والقارئ مفتوح: تُحفظ النسخة الأحدث (يقرؤها القارئ بـgetWork) بلا رسم الصفحة التي خلفه
      if (currentPage() === 'reader') { state.current = full; return; }
      // الصفحة تتحرك (تدخل أو تغادر): تُرسم الفصول حين تنتهي الحركة، لا في منتصفها (page-motion.js: afterMotion)
      const page = q('detail');
      if (motionActive(page)) {
        const alreadyQueued = deferredWork !== null;
        deferredWork = { full, settled };
        if (!alreadyQueued) afterMotion(page, () => {
          const latest = deferredWork;
          deferredWork = null;
          if (currentPage() === 'detail') show(latest.full, { settled: latest.settled });
        });
        return;
      }
      // غادرها المستخدم: تُحفظ النسخة الأحدث بلا رسم صفحة لا تُرى
      if (currentPage() !== 'detail') { state.current = full; return; }
      const first = !state.current?._chapters;
      state.current = full;
      // غلافٌ عرفته التفاصيل تجرّبه البطاقات التي بقيت بلا غلاف، حالًا لا بعد الرجوع
      if (full._work?.thumbnailUrl) announceCover(String(full.id), full._work.thumbnailUrl);
      if (first || full._work?.thumbnailUrl !== work._work?.thumbnailUrl) renderDetail(full);
      else refreshDetailMeta(full);
      renderSources(full);
      renderChapters(full);
      tryWanted(full, settled);
      // «اقرأ الآن» من الرئيسية: ما يفعله زر القراءة هنا تمامًا (تابع من حيث وقفت، أو ابدأ)، مرة واحدة
      if (autoRead && state.nextRow && currentPage() === 'detail') { autoRead = false; readNow(); }
      if(settled&&expectedChapter!==null&&!requestedChapterRow(full,expectedChapter,{arabicOnly:true}))toast(`الفصل ${expectedChapter} غير متاح للقراءة في المصادر العربية التي أجابت`);
    };
    try {
      const full = await loadWork(work, { onUpdate: show, requestedChapter: expectedChapter??readNumber, arabicOnly: readLanguage==='ar', pinnedSource: work._pinnedSource ?? null, fresh: true });
      if (!isCurrentWork()) return;
      // ما عُرف من نسخ وغلاف يُحفظ للبطاقات وللأجهزة الأخرى
      rememberWork(full);
      if (!full._chapters?.length) workVerify.paintNoChapters(work, full);
    } catch {
      if (state.current?.id !== work.id) return;
      emptyState(q('chapterPanel'), {
        icon: 'offline',
        error: true,
        title: 'تعذّر جلب الفصول',
        text: 'المصادر لم تردّ الآن.',
        action: { label: 'أعد المحاولة', icon: 'refresh', run: () => void openWork(work) },
      });
      setStoredCta(work);
    }
  }
  // Moved to shell/work-page.js (14 declarations; 5 stateful statements stay here in order). Created lazily.
  var workPageSection$;
  function workPageSection() {
    return (workPageSection$ ??= createWorkPage({
      get state() { return state; },
      get CHAPTER_BATCH() { return CHAPTER_BATCH; },
      get showPage() { return showPage; },
      get currentPage() { return currentPage; },
      get renderSources() { return renderSources; },
      get renderChapters() { return renderChapters; },
      get q() { return q; },
      get unbindMangaDepth() { return unbindMangaDepth; }, set unbindMangaDepth(v) { unbindMangaDepth = v; },
      get closeDetailMenu() { return closeDetailMenu; },
      get desktopPointer() { return desktopPointer; },
      get artFor() { return artFor; },
      get bindDetailTabs() { return bindDetailTabs; },
      get paintDetailTools() { return paintDetailTools; },
      get el() { return el; },
      get titleOf() { return titleOf; },
      get sync() { return sync; },
      get renderInfo() { return renderInfo; },
      get STATUS_AR() { return STATUS_AR; },
      get ratingFor() { return ratingFor; },
      get genreAr() { return genreAr; },
      get clean() { return clean; },
      get unique() { return unique; },
      get workShown() { return workShown; },
      get artStore() { return artStore; },
      get mountImage() { return mountImage; },
      get workReady() { return workReady; },
      get art() { return art; },
      get decideArt() { return decideArt; },
      get refreshLibraryDetail() { return refreshLibraryDetail; },
      get paintSimilarTab() { return paintSimilarTab; },
      get openProfile() { return openProfile; },
      get paintDetailMenu() { return paintDetailMenu; },
      get toast() { return toast; },
    }));
  }
  function lookIs() { return workPageSection().lookIs.apply(this, arguments); }
  function mountDetail() { return workPageSection().mountDetail.apply(this, arguments); }
  function openLocalManga() { return workPageSection().openLocalManga.apply(this, arguments); }
  function paintStats() { return workPageSection().paintStats.apply(this, arguments); }
  function refreshDetailMeta() { return workPageSection().refreshDetailMeta.apply(this, arguments); }
  function renderDetail() { return workPageSection().renderDetail.apply(this, arguments); }
  function renderTranslateToggle() { return workPageSection().renderTranslateToggle.apply(this, arguments); }
  function statusOf() { return workPageSection().statusOf.apply(this, arguments); }
  function toggleReadingTranslation() { return workPageSection().toggleReadingTranslation.apply(this, arguments); }
  function translateAvailable() { return workPageSection().translateAvailable.apply(this, arguments); }
  /**
   * هيكل صفحة العمل بالنمط المختار في الإعدادات (manga-work.js). يُبنى عند كل فتح عمل؛ التحديثات بعده
   * (وصول الفصول، المكتبة، التقييم) تملأ العناصر نفسها بلا إعادة بناء.
   */
  let unbindMangaDepth = () => {};
  const desktopPointer = globalThis.matchMedia?.('(min-width: 1024px) and (hover: hover) and (pointer: fine)') ?? null;
  // ‹2› shell/work-page.js: declarations that were here moved with the section above
  function toggleSummary() {
    const d = q('description');
    const clamped = d.classList.toggle('clamped');
    q('moreToggle').textContent = clamped ? 'المزيد' : 'أقل';
  }
  // ‹3› shell/work-page.js: declarations that were here moved with the section above
  // Moved to shell/chapter-translation.js (20 declarations; 7 stateful statements stay here in order). Created lazily.
  var chapterTranslationSection$;
  function chapterTranslationSection() {
    return (chapterTranslationSection$ ??= createChapterTranslation({
      get el() { return el; },
      get translationJobs() { return translationJobs; },
      get openSheet() { return openSheet; },
      get sync() { return sync; },
      get toast() { return toast; },
      get titleOf() { return titleOf; },
      get renderTranslateToggle() { return renderTranslateToggle; },
      get closeSheet() { return closeSheet; },
      get q() { return q; },
      get lookIs() { return lookIs; },
      get state() { return state; },
      get sheetItem() { return sheetItem; },
      get openWork() { return openWork; },
      get workFromRef() { return workFromRef; },
      get renderChapters() { return renderChapters; },
      get workVerify() { return workVerify; },
    }));
  }
  function chapterMessage() { return chapterTranslationSection().chapterMessage.apply(this, arguments); }
  function chapterNumberText() { return chapterTranslationSection().chapterNumberText.apply(this, arguments); }
  function continueRow() { return chapterTranslationSection().continueRow.apply(this, arguments); }
  function jobCard() { return chapterTranslationSection().jobCard.apply(this, arguments); }
  function openSourcesSheet() { return chapterTranslationSection().openSourcesSheet.apply(this, arguments); }
  function openTranslateAhead() { return chapterTranslationSection().openTranslateAhead.apply(this, arguments); }
  function paintProgress() { return chapterTranslationSection().paintProgress.apply(this, arguments); }
  function paintRanges() { return chapterTranslationSection().paintRanges.apply(this, arguments); }
  function patchChapterMarks() { return chapterTranslationSection().patchChapterMarks.apply(this, arguments); }
  function plainChapterName() { return chapterTranslationSection().plainChapterName.apply(this, arguments); }
  function renderChaptersLoading() { return chapterTranslationSection().renderChaptersLoading.apply(this, arguments); }
  function setReadCta() { return chapterTranslationSection().setReadCta.apply(this, arguments); }
  function setStoredCta() { return chapterTranslationSection().setStoredCta.apply(this, arguments); }
  function visibleRows() { return chapterTranslationSection().visibleRows.apply(this, arguments); }

  function openTranslateMenu() {
    const w = state.current;
    if (!w) return;
    const ref = String(w.id);
    const build = (body) => {
      body.append(el('h3', null, 'الترجمة العربية'));
      const on = translationOn(ref);
      body.append(
        sheetItem('translateAr', 'الترجمة أثناء القراءة', () => {
          toggleReadingTranslation(w);
          body.replaceChildren(el('div', 'sheet-handle'));
          build(body);
        }, { pressed: on }),
      );
      body.append(sheetItem('download', 'ترجم فصولًا مقدمًا', () => openTranslateAhead(w)));
      const list = translationJobs.forWork(ref);
      if (list.length) {
        body.append(el('div', 'settings-group-label', 'فصول تُترجم لهذا العمل'));
        for (const job of list) body.append(jobCard(job));
      }
    };
    openSheet((body) => {
      build(body);
      jobSheetRefresh = () => {
        body.replaceChildren(el('div', 'sheet-handle'));
        build(body);
      };
      return () => {
        jobSheetRefresh = null;
      };
    });
  }
  const toggleTranslateCurrent = openTranslateMenu;

  /**
   * الإعدادات ← أداء الترجمة: من سجل جوالك (لا تقديرات): الوسيط لصفحة بلا نص
   * وبنص، وأثقل المراحل، والفصول الأخيرة؛ وفحص التبييض
   * على صفحة ترجمتها؛ ونسخ التقرير كاملًا.
   */
  function openPerfSheet() {
    if (!diagnosticsUi.visible()) return;
    let cleaning = null;
    const sec = (ms) => (ms === null || ms === undefined ? '—' : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} ث`);
    const build = (body) => {
      body.dataset.diagnosticSheet = '';
      body.append(el('h3', null, 'أداء الترجمة'));
      const entries = readPerf();
      const s = summarize(entries);
      if (!s.pages) body.append(el('p', null, 'لا قياس بعد. ترجم صفحات وعد إلى هنا.'));
      for (const [label, g] of [['صفحة بلا نص', s.textless], ['صفحة فيها حوار', s.text]]) {
        if (!g.pages) continue;
        body.append(el('p', null, `${label}: ${sec(g.median)} (وسيط ${g.pages} صفحة)`));
        const top = Object.entries(g.stages)
          .filter(([k]) => !['total'].includes(k))
          .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
          .slice(0, 8);
        const list = el('ul', 'perf-list');
        for (const [k, v] of top) list.append(el('li', null, `${k}: ${sec(v)}`));
        body.append(list);
      }
      for (const c of s.chapters.slice(-3)) body.append(el('p', null, `فصل ${c.chapterKey.split('#').pop()}: ${c.pages} صفحة في ${sec(c.wallMs)}`));
      if (s.errors || s.repairs) {
        const failures = Object.entries(s.errorCodes ?? {}).map(([k, v]) => `${k}×${v}`).join(' · ');
        body.append(el('p', null, `محاولات منفصلة عن السرعة: فشل ${s.errors} · إصلاح ${s.repairs}${failures ? ` · ${failures}` : ''}`));
      }
      if (cleaning?.perf) {
        const k = cleaning.perf.counts ?? {};
        const mask = k.eraseMaskPixels ?? 0;
        const changed = k.eraseChangedPixels ?? 0;
        const pct = mask ? Math.round((changed / mask) * 100) : 0;
        body.append(el('p', null, `اختبار التبييض المحلي: ${cleaning.cleanedRegions ?? 0} منطقة · القناع ${mask} بكسل · تغيّر فعلًا ${changed} (${pct}%) · تعبئة ${k.fillChangedPixels ?? 0} · LaMa ${k.inpaintChangedPixels ?? 0}`));
        body.append(el('p', null, 'ملفات النماذج اجتازت SHA-256 قبل تشغيل هذا الفحص؛ نجاح الزر يعني أننا لا نختبر ملف وزن ناقصًا أو متبدّلًا.'));
        if ((k.inpaint ?? 0) > 0 && (k.inpaintChangedPixels ?? 0) === 0) body.append(el('p', null, '⚠️ LaMa استُدعي ولم يغيّر أي بكسل — هذه إشارة مباشرة لمشكلة في الترميم/النموذج.'));
        if ((k.fill ?? 0) > 0 && (k.fillChangedPixels ?? 0) === 0) body.append(el('p', null, '⚠️ مسار التعبئة اشتغل لكن لم يغيّر أي بكسل.'));
        if (cleaning.path) {
          const img = document.createElement('img');
          const convert = globalThis.Capacitor?.convertFileSrc;
          img.src = convert ? convert(cleaning.path) : cleaning.path;
          img.alt = 'ناتج التبييض قبل رسم العربية';
          img.style.cssText = 'display:block;width:100%;max-height:52vh;object-fit:contain;border-radius:12px;margin:10px 0;background:#111';
          body.append(img, el('p', null, '↑ هذه الصفحة بعد التبييض فقط وقبل رسم العربي. إذا بقي الإنجليزي هنا فالعلة محلية في الكشف/القناع/Cleaner/LaMa، وليست Luna.'));
          if (cleaning.width !== cleaning.fullWidth || cleaning.height !== cleaning.fullHeight) body.append(el('p', null, `ملاحظة: التشخيص على دقة التحليل ${cleaning.width}×${cleaning.height}، والأصل ${cleaning.fullWidth}×${cleaning.fullHeight}.`));
        }
      }
      const cleanProbe = el('button', 'btn btn-secondary btn-block', 'اختبر التبييض فعليًا');
      cleanProbe.type = 'button';
      cleanProbe.onclick = async () => {
        const candidates = readPerf().filter((e) => e.path && e.hash && e.translated > 0).slice(-30);
        const page = [...candidates].reverse().find((e) => (e.native?.render?.counts?.inpaint ?? 0) > 0) ?? candidates.at(-1);
        if (!page) return toast('ترجم صفحة فيها حوار أولًا');
        const saved = await cachedPage(page.hash, page.cacheKey);
        const regions = (saved?.regions ?? []).filter((r) => typeof r.arabic === 'string' && r.arabic.trim()).map((r) => ({ id: r.id, arabic: r.arabic.trim() }));
        if (!regions.length) return toast('لا ترجمة محفوظة لهذه الصفحة');
        const leave = (saved?.regions ?? []).filter((r) => ['sfx', 'credit', 'sign'].includes(r.kind)).map((r) => r.id);
        cleanProbe.disabled = true;
        cleanProbe.textContent = 'نفحص النماذج والتبييض…';
        cleaning = await diagnoseCleaning({ path: page.path, regions, leave, chapterKey: page.chapterKey, pageIndex: page.pageIndex }).catch(() => null);
        if (!cleaning) toast('فشل تشخيص التبييض — انسخ التقرير بعد تجربة صفحة ثانية');
        refresh();
      };
      body.append(cleanProbe);
      // ما بقي أجنبيًا، بصورته: للنظر هنا فقط، والتقرير المنسوخ نص بلا صور
      const left = el('div', 'tl-left');
      body.append(left);
      void readLeft().then((list) => {
        const seen = list.filter((e) => e.crop).slice(-12).reverse();
        if (seen.length) left.append(el('h4', null, 'كلام بقي أجنبيًا أو أُصلح'), ...seen.map((e) => { const item = el('figure'); const img = document.createElement('img'); img.src = e.crop; img.alt = e.source || 'مقصوصة'; item.append(img, el('figcaption', null, `ص ${e.pageIndex + 1} · ${WHY[e.why] ?? e.why}${e.arabic ? ` · ${e.arabic}` : ''}`)); return item; }));
      });
      body.append(el('p', null, 'الفحص أعلاه يعيد تشغيل نماذج أندرويد المحلية ويوقف الصورة بعد المسح وقبل العربي؛ هذا هو الاختبار المباشر للتبييض.'));
      const copy = el('button', 'btn btn-secondary btn-block');
      copy.type = 'button';
      copy.innerHTML = `${glyph('share')}<span>انسخ التقرير</span>`;
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(formatReport(readPerf(), cleaning, { version: appVersion(), key: (await deviceKey())?.set ? 'device' : 'server' }) + leftReport(await readLeft()));
          toast('انسخ. ألصقه لي');
        } catch {
          toast('تعذّر النسخ');
        }
      };
      body.append(copy);
      const clear = el('button', 'btn btn-secondary btn-block', 'امسح السجل');
      clear.type = 'button';
      clear.onclick = () => {
        clearPerf();
        void clearLeft();
        cleaning = null;
        refresh();
      };
      body.append(clear);
    };
    let sheetBody = null;
    const refresh = () => {
      if (!sheetBody) return;
      sheetBody.replaceChildren(el('div', 'sheet-handle'));
      build(sheetBody);
    };
    openSheet((body) => {
      sheetBody = body;
      build(body);
      return () => {
        sheetBody = null;
      };
    });
  }

  /** الإعدادات ← قائمة الترجمة: كل المهام، بتقدّمها وأزرارها. */
  function openJobsSheet() {
    const build = (body) => {
      body.append(el('h3', null, 'قائمة الترجمة'));
      const list = translationJobs.jobs();
      if (!list.length) {
        body.append(el('p', null, 'لا فصول تُترجم الآن. افتح أي عمل واضغط زر الترجمة ← «ترجم فصولًا مقدمًا».'));
        return;
      }
      for (const job of list) body.append(jobCard(job));
      if (list.some((j) => j.status === 'done')) {
        const clear = el('button', 'btn btn-block btn-secondary', 'إزالة المكتملة من القائمة');
        clear.type = 'button';
        clear.onclick = () => translationJobs.clearFinished();
        body.append(clear);
      }
    };
    openSheet((body) => {
      build(body);
      jobSheetRefresh = () => {
        body.replaceChildren(el('div', 'sheet-handle'));
        build(body);
      };
      return () => {
        jobSheetRefresh = null;
      };
    });
  }
  // ‹2› shell/chapter-translation.js: declarations that were here moved with the section above
  function renderInfo(w) {
    renderTranslateToggle(w);
    const role = (needle) =>
      unique((w.staff?.edges || []).filter((e) => (e.role || '').toLowerCase().includes(needle)).map((e) => e.node?.name?.full)).join('، ');
    const pairs = [
      ['المؤلف', role('story')],
      ['الرسام', role('art')],
      ['الحالة', STATUS_AR[statusOf(w)]],
      ['الفصول', w._chapters ? chapterFact(w._chapters.length, countMainChapters(w._chapters)) : null],
      ['المصادر', (w._sources ?? w._work?.editions ?? []).map((s) => s.label).join('، ')],
      ['التصنيفات', genreNames((w.genres || []).map(genreAr)).join('، ')],
    ].filter(([, v]) => v);
    const grid = q('infoGrid');
    grid.replaceChildren(
      ...pairs.map(([a, b]) => {
        const d = el('div', 'info-box');
        d.append(el('div', 'info-label', a), el('div', 'info-value', b));
        return d;
      }),
    );
    // خانة وحيدة في شبكة من عمودين تترك نصفها فارغًا
    if (pairs.length % 2) grid.append(el('div', 'info-box'));
    grid.hidden = pairs.length === 0;
  }
  // ‹3› shell/chapter-translation.js: declarations that were here moved with the section above

  /**
   * المصدر تحت زرّ القراءة: «القارئ الذكي» أولًا (يدمج أفضل نسخة لكل فصل ولا
   * يفرض مصدرًا بعينه)، ثم مصدران، والباقي في ورقة «كل المصادر».
   *
   * المصدران الظاهران: المختار إن كان أحد المصادر، ثم الأكثر فصولًا.
   */
  const LANG_TURN = (s) => (s.lang === 'ar' ? 0 : s.lang === 'en' ? 1 : 2);
  function renderSources(w) {
    // العربي أولًا دائمًا، ثم الأكثر فصولًا؛ غير العربي بعده بوسم لغته، والإنجليزي أوله
    const sources = [...(w._sources ?? [])].sort((a, b) => LANG_TURN(a) - LANG_TURN(b) || b.count - a.count);
    const failed = w._failedSources ?? [];
    const total = sourceCountOf(w);
    q('sourcesBlock').hidden = total < 2;
    const pick = (value) => {
      state.chapterSource = value;
      state.chapterShown = CHAPTER_BATCH;
      renderSources(w);
      renderChapters(w);
    };
    const chip = (label, count, value, extra = '') => {
      const b = el('button', `source-chip${extra}`);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(state.chapterSource === value));
      b.setAttribute('aria-pressed', String(state.chapterSource === value));
      b.append(el('span', null, label));
      if (count !== null) b.append(el('b', null, String(count)));
      b.onclick = () => pick(value);
      return b;
    };
    const smart = chip('القارئ الذكي', null, null, ' source-chip--smart');
    smart.insertAdjacentHTML('afterbegin', glyph('spark'));
    const selected = sources.find((x) => x.sourceId === state.chapterSource);
    const shown = selected ? [selected, ...sources.filter((x) => x !== selected)].slice(0, 2) : sources.slice(0, 2);
    const chips = [smart, ...shown.map((x) => chip(x.label, x.count, x.sourceId))];
    const hiddenCount = total - shown.length;
    if (hiddenCount > 0 || failed.length) {
      const all = el('button', 'source-chip source-chip--all');
      all.type = 'button';
      all.innerHTML = glyph('layers');
      all.append(el('span', null, 'كل المصادر'), el('b', null, String(total)));
      all.setAttribute('aria-label', `كل المصادر المتوفرة لهذا العمل: ${countLabel(total, 'source')}`);
      all.onclick = () => openSourcesSheet(w, sources, failed, pick);
      chips.push(all);
    }
    q('sourceRow').replaceChildren(...chips);
  }
  // ‹4› shell/chapter-translation.js: declarations that were here moved with the section above

  function renderChapters(w) {
    const all = w._chapters ?? [];
    if (!all.length) {
      const count = q('chapterCount');
      if (count) count.textContent = '';
      chapterMessage('المصادر لم تُرجع فصولًا لهذا العمل.');
      setReadCta(null);
      return;
    }
    const ref = String(w.id);
    const read = (r) => isChapterRead(sync, ref, chapterKeyOf(ref, r));
    // «قرأت X من Y» بنفس عدّ الرأس (#323 U-23): الفصول الصحيحة فقط (الجانبية 128.1 والصفوف بلا رقم
    // تُعرض ولا تُعدّ)، وإلا ظهر «386 فصلًا» في الرأس و«قرأت 50 من 453» تحته. عمل بلا أرقام يُعدّ بصفوفه.
    const counted = mainChapters(all);
    const readCount = counted.filter(read).length;
    const base = state.chapterSource ? editionRows(w, state.chapterSource) : all;
    // «تابع» = آخر فصل كنت فيه فعلًا (آخر تقدم محفوظ)، ولو لم تُعلَّم الفصول قبله
    // مقروءة؛ أنهيته؟ فالذي بعده. ولا تقدم؟ فأول فصل غير مقروء من الأقدم.
    const next = continueRow(ref, base) ?? startChapter(base, read) ?? all[0];
    state.nextRow = next;
    setReadCta(next, { started: readCount > 0 });
    // الفصل الذي سيفتحه «ابدأ/تابع» يُجهَّز الآن، لا بعد الضغطة
    const warmKey = next ? `${next.sourceId}|${next.chapter?.url}|${next.chapter?.memo ?? ''}` : null;
    if (warmKey && warmKey !== state.warmKey && available()) {
      state.warmKey = warmKey;
      clearTimeout(state.warmTimer);
      state.warmTimer = setTimeout(() => warmChapter(readerEngine, next), 600);
    }
    paintProgress(w, readCount, counted.length);
    paintStats(w);

    const rows = visibleRows(w);
    // العدد فصولٌ صحيحة فقط؛ الجانبية (128.1) تُعرض في القائمة ولا تُعدّ
    const main = countMainChapters(rows);
    q('chapterCount').textContent = main < rows.length ? `${countLabel(main, 'chapter')} · +${rows.length - main} جانبي` : countLabel(main, 'chapter');
    const sort = q('chapterSort')?.querySelector('span');
    if (sort) sort.textContent = state.chapterNewestFirst ? 'الأحدث أولًا' : 'الأقدم أولًا';
    const nextKey = chapterKeyOf(ref, next);
    state.chaptersPainted = { ref, nextKey };
    const parts = [];
    for(const source of w._lockedSources??[]){
      const note=el('p','chapter-locked-note');
      note.innerHTML=glyph('lock');
      note.append(el('span',null,`في ${source.label} فصول مقفلة حتى الفصل ${source.lockedMax}`));
      parts.push(note);
    }
    const ranged = lookIs('profile') || lookIs('resume');
    const { groups, at } = ranged ? paintRanges(w, rows, next) : { groups: [], at: 0 };
    // البحث يشمل كل الصفوف لا الدفعة المعروضة: الفصل 300 من 2000 يظهر فورًا
    const pool = state.chapterQuery ? matchChapters(rows, state.chapterQuery) : rows;
    if (state.chapterQuery && !pool.length) parts.push(el('p', 'mw-find-empty', 'لا فصل بهذا الرقم أو الاسم'));
    const shown = ranged ? rowsInGroup(rows, groups, at) : pool.slice(0, state.chapterShown);
    if (lookIs('webtoon')) paintReleaseBeat(w, rows);
    const fragment = document.createDocumentFragment();
    if (lookIs('resume')) {
      const grid = el('div', 'mw-grid');
      for (const r of shown) fragment.append(chapterCell(w, r, read(r), chapterKeyOf(ref, r) === nextKey));
      grid.append(fragment);
      parts.push(grid);
    } else {
      const list = el('div', 'mw-chs');
      // «ويبتوني»: الفصول خط زمني، والشهر محطة عليه بعدد فصوله المعروضة
      const timeline = lookIs('webtoon');
      let month = null, head = null, inMonth = 0;
      const closeMonth = () => { if (head) head.append(el('small', null, countLabel(inMonth, 'chapter'))); };
      for (const r of shown) {
        if (timeline) {
          const m = monthOf(r.chapter?.dateUpload);
          if (m && m !== month) { closeMonth(); head = el('div', 'wt-month', m); fragment.append(head); month = m; inMonth = 0; }
          inMonth++;
        }
        const row = chapterRow(w, r, read(r), chapterKeyOf(ref, r) === nextKey);
        if (timeline && Date.now() - Number(r.chapter?.dateUpload) < 14 * 86_400_000) {
          // «جديد» مرة واحدة: علامة الصف نفسها، وهنا نقطة الخط الزمني المضيئة
          row.classList.add('wt-new');
        }
        fragment.append(row);
      }
      if (timeline) closeMonth();
      list.append(fragment);
      parts.push(list);
    }
    const rest = ranged ? 0 : pool.length - state.chapterShown;
    if (rest > 0) {
      const more = el('button', 'btn btn-secondary chapter-more', `اعرض ${countLabel(rest, 'chapter')} أخرى`);
      more.type = 'button';
      more.onclick = () => {
        state.chapterShown += 400;
        renderChapters(w);
      };
      parts.push(more);
    }
    const panel = q('chapterPanel');
    // أول فصول تحل محل الهيكل والصفحة ظاهرة: تظهر في مكانه بتلاشٍ واحد، لا دفعة
    const fromSkeleton = Boolean(panel.querySelector(':scope > [aria-busy="true"]'));
    panel.replaceChildren(...parts);
    if (fromSkeleton && currentPage() === 'detail') settleIn(panel);
  }
  // ‹5› shell/chapter-translation.js: declarations that were here moved with the section above
  // Moved to shell/mark-chapters.js (11 declarations; 2 stateful statements stay here in order). Created lazily.
  var markChaptersSection$;
  function markChaptersSection() {
    return (markChaptersSection$ ??= createMarkChapters({
      get state() { return state; },
      get toast() { return toast; },
      get q() { return q; },
      get el() { return el; },
      get renderChapters() { return renderChapters; },
      get currentPage() { return currentPage; },
      get markRows() { return markRows; },
      get latestChapter() { return latestChapter; },
      get chapterNumberText() { return chapterNumberText; },
      get sync() { return sync; },
      get recordChapterView() { return recordChapterView; },
      get refreshChaptersSoon() { return refreshChaptersSoon; },
      get plainChapterName() { return plainChapterName; },
      get deps() { return deps; },
      get titleOf() { return titleOf; },
      get together() { return together; },
      get closeSheet() { return closeSheet; },
      get openSheet() { return openSheet; },
    }));
  }
  function chapterCell() { return markChaptersSection().chapterCell.apply(this, arguments); }
  function chapterRow() { return markChaptersSection().chapterRow.apply(this, arguments); }
  function enterMarkMode() { return markChaptersSection().enterMarkMode.apply(this, arguments); }
  function exitMarkMode() { return markChaptersSection().exitMarkMode.apply(this, arguments); }
  function openChapter() { return markChaptersSection().openChapter.apply(this, arguments); }
  function paintReleaseBeat() { return markChaptersSection().paintReleaseBeat.apply(this, arguments); }
  function readTogetherCurrent() { return markChaptersSection().readTogetherCurrent.apply(this, arguments); }
  function flipChapterOrder() {
    if (!state.current?._chapters) return;
    state.chapterNewestFirst = !state.chapterNewestFirst;
    toast(state.chapterNewestFirst ? 'الأحدث أولًا' : 'الأقدم أولًا');
    renderChapters(state.current);
  }
  function readNow() {
    if (state.current && state.nextRow) return openChapter(state.current, state.nextRow);
    const stored = state.storedResume;
    if (!state.current || !stored || stored.ref !== String(state.current.id)) return;
    const w = state.current;
    if (stored.verify) { toast(`الفصل ${stored.number} محفوظ في تقدمك، ومصدره يطلب تحققًا قبل فتحه`); void stored.verify(); }
    else { toast(`الفصل ${stored.number} محفوظ في تقدمك، لكن مصادره لا ترد الآن. نعيد المحاولة`); void openWork(w); }
  }
  // ‹2› shell/mark-chapters.js: declarations that were here moved with the section above

  // ── الأنمي من المجلس والملف ──
  // مرجع الأنمي `anime:<AniList id>`: يفتح صفحة الأنمي في قسمه، واللحظة
  // المرسلة («الحلقة 12 · 12:10–12:20») تفتح ورقة سيرفراتها من ثانيتها.

  function openAnimeRef(ref, { title = null, cover = null, chapter = null, play = false } = {}) {
    const rawId = ref.slice('anime:'.length);
    const id = rawId.startsWith('addon-') ? rawId : Number(rawId);
    if (!rawId.startsWith('addon-') && (!Number.isFinite(id) || id <= 0)) { resumeRejectedUnifiedOrigin(); return toast('تعذّر فتح هذا الأنمي'); }
    closeSheet();
    if (root.dataset.section !== 'anime') {
      writeSection('anime');
      applySection('anime');
      showHome('anime');
    }
    const episode = chapter && Number.isFinite(chapter.number) ? chapter.number : null;
    const position = chapter ? momentStart(chapter.label) : null;
    // لحظة من المجلس: «شاهد اللقطة» يشغّل مداها وحده
    const clip = chapter ? momentRange(chapter.label) : null;
    void anime.openAnime({ id, title: title ?? 'أنمي', poster: cover, posterSmall: cover }, { episode, position, clip, play });
  }

  // مرجع السينما `cinema:<IMDb>` (فيلم) أو `cinema:<IMDb>:<موسم>` (مسلسل)
  function openCinemaRef(ref, { title = null, cover = null, playAt = null, type = null } = {}) {
    const [, id, season] = ref.split(':');
    if (!/^tt\d+$/.test(id ?? '') && !id?.startsWith('addon-')) { resumeRejectedUnifiedOrigin(); return toast('تعذّر فتح هذا العمل'); }
    closeSheet();
    if (root.dataset.section !== 'cinema') {
      writeSection('cinema');
      applySection('cinema');
      showHome('cinema');
    }
    // النوع: الممرَّر، أو الموسم في المرجع، وإلا يبقى مجهولًا فيحسمه prefetch في السينما (مسلسل أولًا ثم فيلم،
    // مع ما عرفه الجهاز). كان كل مرجع بلا موسم يُفتح «فيلمًا» فيُعطي Cinemeta مسلسلًا ناقصًا بلا حلقات
    // وبزر «شاهد الفيلم» (من الرئيسية الموحدة والإحصائيات والترشيحات)
    const known = id.startsWith('addon-') ? null : type ?? (season ? 'series' : null);
    void cinema.openWork({ id, type: known, title: title ?? '', poster: cover }, { playAt });
  }

  // Moved to shell/preview-sheet.js (2 declarations; 0 stateful statements stay here in order). Created lazily.
  var previewSheetSection$;
  function previewSheetSection() {
    return (previewSheetSection$ ??= createPreviewSheet({
      get openAnimeRef() { return openAnimeRef; },
      get titleOf() { return titleOf; },
      get openCinemaRef() { return openCinemaRef; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get mountImage() { return mountImage; },
      get closeSheet() { return closeSheet; },
      get genreAr() { return genreAr; },
      get openWork() { return openWork; },
      get STATUS_AR() { return STATUS_AR; },
      get clean() { return clean; },
    }));
  }
  function previewWork() { return previewSheetSection().previewWork.apply(this, arguments); }

  // ── المكتبة والتقييم (في حسابك) ──

  function toggleLibraryCurrent() {
    if (!state.current) return;
    const d = descriptorOf(state.current);
    if (libraryEntry(d.seriesRef)?.row) {
      sync.enqueue('library.remove', { seriesRef: d.seriesRef });
      toast('أزيل من مكتبتك');
    } else {
      sync.enqueue('library.add', d);
      toast('أضيف إلى مكتبتك');
    }
    afterLibraryChange();
  }
  function toggleLaterCurrent() {
    if (!state.current) return;
    const d = descriptorOf(state.current);
    const member = !inCollection('read_later', d.seriesRef);
    sync.enqueue('readLater.set', { ...d, member });
    toast(member ? 'في «أقرأ لاحقًا»' : 'أزيل من «أقرأ لاحقًا»');
    afterLibraryChange();
  }
  function toggleFavoriteCurrent() {
    if (!state.current) return;
    const d = descriptorOf(state.current);
    const member = !inCollection('favorite', d.seriesRef);
    sync.enqueue('favorite.set', { ...d, member });
    toast(member ? 'أضيف إلى المفضلة' : 'أزيل من المفضلة');
    afterLibraryChange();
  }
  // Moved to shell/library-rating.js (10 declarations; 4 stateful statements stay here in order). Created lazily.
  var libraryRatingSection$;
  function libraryRatingSection() {
    return (libraryRatingSection$ ??= createLibraryRating({
      get sync() { return sync; },
      get me() { return me; },
      get state() { return state; },
      get descriptorOf() { return descriptorOf; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get closeSheet() { return closeSheet; },
      get toast() { return toast; },
      get sheetItem() { return sheetItem; },
      get workFromRef() { return workFromRef; },
      get libraryWorks() { return libraryWorks; },
      get historyWorks() { return historyWorks; },
      get titleOf() { return titleOf; },
      get mountImage() { return mountImage; },
      get profile() { return profile; },
      get refreshLibraryDetail() { return refreshLibraryDetail; },
    }));
  }
  function afterLibraryChange() { return libraryRatingSection().afterLibraryChange.apply(this, arguments); }
  function chooseProfileTop() { return libraryRatingSection().chooseProfileTop.apply(this, arguments); }
  function openTopPicker() { return libraryRatingSection().openTopPicker.apply(this, arguments); }
  function removeFromTop() { return libraryRatingSection().removeFromTop.apply(this, arguments); }
  function toggleTopCurrent() { return libraryRatingSection().toggleTopCurrent.apply(this, arguments); }
  function topSlots() { return libraryRatingSection().topSlots.apply(this, arguments); }
  function topTitle() { return libraryRatingSection().topTitle.apply(this, arguments); }
  function refreshLibraryDetail() {
    if (!state.current) return;
    const e = libraryEntry(String(state.current.id));
    // صف الأفعال تحت «اقرأ» (أو الدائرتان بجانبه): الحالة في الرمز الممتلئ ولون الزر
    const paint = (id, icon, on, label, onLabel, offHint) => {
      const btn = q(id);
      if (!btn) return;
      btn.setAttribute('aria-pressed', String(on));
      const square = btn.classList.contains('mw-square');
      btn.innerHTML = square ? glyph(icon, { filled: on }) : `${glyph(icon, { filled: on, size: 18 })}<span>${on ? onLabel : label}</span>`;
      btn.title = on ? `${onLabel} — المس للإزالة` : offHint;
      btn.setAttribute('aria-label', btn.title);
    };
    paint('libraryBtn', 'library', !!e?.row, 'أتابعها', 'في مكتبتي', 'أضف إلى «أتابعها»');
    paint('laterBtn', 'clock', !!e?.later, 'لاحقًا', 'لاحقًا', 'أقرأ لاحقًا');
    paintDetailTools();
  }

  // ── شريط صفحة العمل: نفس شريط صفحة الأنمي (رجوع وحده، وكبسولة: المفضلة، رشّح، المزيد) ──

  /** المفضلة ورشّح رمزان بلا كلام، و«المزيد» نقاط ثلاث تفتح دوائر بأسمائها تحتها. */
  function paintDetailTools() {
    const tools = q('detailTools');
    if (!tools) return;
    const fav = state.current ? Boolean(libraryEntry(String(state.current.id))?.favorite) : false;
    const tool = (icon, label, act, { pressed, filled = false } = {}) => {
      const b = el('button', 'aw-tool');
      b.type = 'button';
      b.innerHTML = glyph(icon, { size: 21, filled });
      b.setAttribute('aria-label', label);
      b.title = label;
      if (act) b.dataset.act = act;
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(Boolean(pressed)));
      return b;
    };
    const heart = tool('heart', fav ? 'في المفضلة' : 'المفضلة', 'toggleFavoriteCurrent', { pressed: fav, filled: fav });
    heart.id = 'favBtn';
    const more = tool('more', 'المزيد');
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', String(q('detailMenu')?.classList.contains('open') ?? false));
    more.onclick = () => toggleDetailMenu();
    // القراءة الجماعية تبدأ من صفحة العمل. زرّها مرة واحدة: بجانب «تابع القراءة»، وفي الشريط للنمط الذي ليس فيه («الملف»)
    const together = q('togetherBtn') ? [] : [tool('users', 'اقرأ مع أصدقائك', 'readTogetherCurrent')];
    tools.replaceChildren(heart, tool('send', 'رشّح', 'shareCurrent'), ...together, more);
    paintDetailMenu();
  }
  /**
   * «المزيد»: قراءتي السابقة، والترجمة العربية (لعمل فيه فصول إنجليزية)، والتقييم، وخيارات العمل
   * (أفضل 5، أكملته، بلّغ، حذف)؛ ومعها ما لا يتسع له صف أزرار النمط (لاحقًا، مع أصدقائك).
   */
  function paintDetailMenu() {
    const menu = q('detailMenu');
    const w = state.current;
    if (!menu || !w) return;
    const entry = (icon, label, run, { pressed = false } = {}) => {
      const b = el('button', 'aw-menu-item');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.innerHTML = `<span class="aw-menu-dot">${glyph(icon, { size: 20, filled: pressed && icon !== 'check' })}</span><span class="aw-menu-label">${label}</span>`;
      if (pressed) b.setAttribute('aria-pressed', 'true');
      b.onclick = () => {
        closeDetailMenu();
        run();
      };
      return b;
    };
    const e = libraryEntry(String(w.id));
    const ref = String(w.id);
    // الترتيب والأسماء من work-menu.js (واحدة للأقسام الثلاثة)
    const readCount = (w._chapters ?? []).filter((r) => isChapterRead(sync, ref, chapterKeyOf(ref, r))).length;
    const run = {
      library: toggleLibraryCurrent,
      later: toggleLaterCurrent,
      mark: () => enterMarkMode(),
      previous: markPreviousReading,
      top: () => toggleTopCurrent(),
      translate: openTranslateMenu,
      options: openWorkMenu,
      download: () => (state.localManga?.ref === String(w.id) ? experienceSection().downloadsDeps.manage(String(w.id)) : openMangaDownload(w)),
    };
    const spec = workMenuEntries('manga', {
      download: downloadCapabilities().manga ? { onDevice: downloadsUI.count(ref) } : null,
      library: Boolean(e?.row),
      later: Boolean(e?.later),
      top: inCollection('top', ref),
      previous: readCount > 0,
      translate: translateAvailable(w) ? { available: true, on: translationOn(ref) } : null,
    });
    const rows = spec.map((x) => entry(x.icon, x.label, run[x.id], { pressed: x.pressed }));
    rows.forEach((r, i) => r.style.setProperty('--i', String(i)));
    menu.replaceChildren(...rows);
  }
  // Moved to shell/work-bar.js (2 declarations; 4 stateful statements stay here in order). Created lazily.
  var workBarSection$;
  function workBarSection() {
    return (workBarSection$ ??= createWorkBar({
      get state() { return state; },
      get toast() { return toast; },
      get titleOf() { return titleOf; },
      get downloadsDeps() { return experienceSection().downloadsDeps; },
      get q() { return q; },
      get closeDetailMenu() { return closeDetailMenu; },
      get detailMenuAway() { return detailMenuAway; }, set detailMenuAway(v) { detailMenuAway = v; },
    }));
  }
  function openMangaDownload() { return workBarSection().openMangaDownload.apply(this, arguments); }
  function toggleDetailMenu() { return workBarSection().toggleDetailMenu.apply(this, arguments); }
  let detailMenuAway = null;
  function closeDetailMenu() {
    q('detailMenu')?.classList.remove('open');
    q('detailScrim')?.classList.remove('open');
    q('detailTools')?.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
    if (detailMenuAway) {
      document.removeEventListener('pointerdown', detailMenuAway, true);
      document.removeEventListener('keydown', detailMenuAway, true);
      detailMenuAway = null;
    }
  }

  // ── «المعرض»: تبويبات الفصول وعن العمل ومشابهة ──

  function bindDetailTabs() {
    const bar = q('detailTabs');
    if (!bar) return;
    bar.addEventListener('click', (e) => {
      const tab = e.target.closest('[role="tab"]');
      if (!tab) return;
      for (const t of bar.querySelectorAll('[role="tab"]')) t.setAttribute('aria-selected', String(t === tab));
      for (const p of q('detail').querySelectorAll('.mw-tab')) p.hidden = p.dataset.panel !== tab.dataset.tab;
      if (tab.dataset.tab === 'similar') paintSimilar();
    });
    // الألواح موصولة (join.js): تُسحب بالإصبع، و«مشابهة» تُملأ قبل أن تدخل
    bar.addEventListener('join:fill', () => paintSimilar());
    joinTabs(bar.parentElement);
  }
  // Moved to shell/work-gallery.js (4 declarations; 2 stateful statements stay here in order). Created lazily.
  var workGallerySection$;
  function workGallerySection() {
    return (workGallerySection$ ??= createWorkGallery({
      get state() { return state; },
      get q() { return q; },
      get paintSimilarTab() { return paintSimilarTab; },
      get uniqueById() { return uniqueById; },
      get card() { return card; },
    }));
  }
  function paintSimilar() { return workGallerySection().paintSimilar.apply(this, arguments); }
  function similarWorks() { return workGallerySection().similarWorks.apply(this, arguments); }
  function paintSimilarTab(w) {
    const tab = q('similarTab'), section = q('similarSection');
    if (tab) tab.hidden = !similarWorks(w).length;
    if (section && String(state.current?.id) === String(w.id)) { section.hidden = !similarWorks(w).length; if (!section.hidden) paintSimilar(); }
  }

  // Moved to shell/personal-rating.js (11 declarations; 9 stateful statements stay here in order). Created lazily.
  var personalRatingSection$;
  function personalRatingSection() {
    return (personalRatingSection$ ??= createPersonalRating({
      get sync() { return sync; },
      get me() { return me; },
      get pendingRating() { return pendingRating; }, set pendingRating(v) { pendingRating = v; },
      get state() { return state; },
      get descriptorOf() { return descriptorOf; },
      get el() { return el; },
      get toast() { return toast; },
      get paintDetailMenu() { return paintDetailMenu; },
      get titleOf() { return titleOf; },
      get openSheet() { return openSheet; },
      get workFromRef() { return workFromRef; },
      get closeSheet() { return closeSheet; },
      get inCollection() { return inCollection; },
      get iAmOwner() { return iAmOwner; },
      get deleteWork() { return deleteWork; },
      get goBack() { return goBack; },
      get deps() { return deps; },
      get sheetItem() { return sheetItem; },
      get markRows() { return markRows; },
      get q() { return q; },
      get recommend() { return recommendWork; },
    }));
  }
  function openChapterRange() { return personalRatingSection().openChapterRange.apply(this, arguments); }
  function openShare() { return personalRatingSection().openShare.apply(this, arguments); }
  function openWorkOptions() { return personalRatingSection().openWorkOptions.apply(this, arguments); }
  function ratingOf() { return personalRatingSection().ratingOf.apply(this, arguments); }
  function renderRating() { return personalRatingSection().renderRating.apply(this, arguments); }
  let pendingRating = null;
  // ‹2› shell/personal-rating.js: declarations that were here moved with the section above
  const openWorkMenu = () => openWorkOptions(null);
  // أفضل 5 للأنمي والسينما: نفس الخانات الخمس، بمرجع القسم
  function openMediaWorkMenu({ ref, title, cover }) {
    openTopPicker(workFromRef(ref, title, cover));
  }
  /** حالة العمل في الجداول المشتركة: لقوائم ⋮ في الأنمي والسينما. */
  const mediaState = (ref) => ({ top: inCollection('top', ref), completed: inCollection('completed', ref), rating: ratingOf(ref) });
  function avatarNode(person, size = 44) {
    const resolved = person.avatarKey ? resolveServerMediaUrl(person.avatarKey, sync.baseUrl) : null;
    if (resolved && !resolved.startsWith('idb-media://')) {
      const img = el('img');
      img.src = resolved;
      img.alt = '';
      img.style.cssText = `width:${size}px;height:${size}px;border-radius:99px;object-fit:cover;flex:none`;
      return img;
    }
    const s = el('span', 'avatar-letter', initialOf(person.displayName));
    s.style.cssText = `width:${size}px;height:${size}px;border-radius:99px;flex:none`;
    return s;
  }
  function latestChapter(rows) {
    return rows.reduce((best, row) => {
      if (!best) return row;
      const a = Number(best.number);
      const b = Number(row.number);
      if (!Number.isFinite(a)) return row;
      return Number.isFinite(b) && b > a ? row : best;
    }, null);
  }
  /** بعد أي تعليم: الصفحة كلها تتحدث في الحال (القائمة أو الشبكة، التقدّم، زرّ «تابع»). */
  function refreshChaptersSoon(w) {
    clearTimeout(state.eyeTimer);
    if (state.current?.id === w.id && state.current._chapters && currentPage() === 'detail') renderChapters(state.current);
  }
  /** تعليم (أو إلغاء) دفعة فصول: عملية واحدة، والصفحة تتحدث حالًا. */
  function markRows(w, rows, read, historyRow = null) {
    const changed = markChapters(sync, String(w.id), rows, read);
    if (read && historyRow) recordChapterView(w, historyRow);
    refreshChaptersSoon(w);
    return changed;
  }
  // ‹3› shell/personal-rating.js: declarations that were here moved with the section above
  function markPreviousReading() {
    const w = state.current;
    const rows = w?._chapters ?? [];
    if (!w || !rows.length) {
      toast('انتظر لين تجهز الفصول');
      return;
    }
    const ref = String(w.id);
    const readCount = rows.filter((r) => isChapterRead(sync, ref, chapterKeyOf(ref, r))).length;
    openSheet((body) => {
      body.append(el('h3', null, 'قراءتك لهذا العمل'));
      const note = el('p', null, readCount ? `علّمت ${countLabel(readCount, 'chapter')} من ${rows.length}.` : 'هل قرأته من قبل؟ علّم ما قرأته ويظهر في سجلّك.');
      note.style.marginBottom = '8px';
      body.append(note);
      body.append(
        sheetItem('check', 'نعم، كله', () => {
          closeSheet();
          const n = markRows(w, rows, true, latestChapter(rows));
          toast(n ? `علّمت ${countLabel(n, 'chapter')} مقروءة` : 'كلها مقروءة من قبل');
        }),
        sheetItem('eye', 'من فصل إلى فصل', () => openChapterRange(w, true)),
      );
      if (readCount) {
        body.append(el('div', 'settings-group-label', 'إلغاء'));
        body.append(
          sheetItem('close', 'ألغِ تعليم فصول (من ← إلى)', () => openChapterRange(w, false), { danger: true }),
          sheetItem('trash', 'ألغِ تعليم كل الفصول', () => {
            closeSheet();
            const n = clearChapterMarks(sync, ref);
            refreshChaptersSoon(w);
            toast(n ? `ألغيت تعليم ${countLabel(n, 'chapter')}` : 'لا فصل معلّم');
          }, { danger: true }),
        );
      }
    });
  }
  // ‹4› shell/personal-rating.js: declarations that were here moved with the section above
  // Moved to shell/library.js (21 declarations; 10 stateful statements stay here in order). Created lazily.
  var librarySection$;
  function librarySection() {
    return (librarySection$ ??= createLibrary({
      get timeAgo() { return timeAgo; },
      get me() { return me; },
      get viewRows() { return viewRows; },
      get emptyState() { return emptyState; },
      get el() { return el; },
      get workFromRef() { return workFromRef; },
      get mountImage() { return mountImage; },
      get titleOf() { return titleOf; },
      get openWork() { return openWork; },
      get removeView() { return removeView; },
      get sync() { return sync; },
      get unifiedLibrary() { return unifiedLibrary; },
      get q() { return q; },
      get AR_GENRE() { return AR_GENRE; },
      get unifiedData() { return experienceSection().unifiedData; },
      get uniqueById() { return uniqueById; },
      get state() { return state; },
      get unifiedDiscover() { return unifiedDiscover; },
      get unifiedView() { return unifiedView; },
      get unifiedSearch() { return unifiedSearch; },
      get unifiedReturn() { return unifiedReturn; }, set unifiedReturn(v) { unifiedReturn = v; },
      get root() { return root; },
      get currentPage() { return currentPage; },
      get openAnimeRef() { return openAnimeRef; },
      get openCinemaRef() { return openCinemaRef; },
      get writeSection() { return writeSection; },
      get applySection() { return applySection; },
      get GENRES() { return GENRES; },
      get genreArtUsed() { return genreArtUsed; },
      get genrePins() { return genrePins; },
      get libraryWorks() { return libraryWorks; },
      get libraryEntry() { return libraryEntry; },
      get navTo() { return navTo; },
      get renderGrid() { return renderGrid; },
    }));
  }
  function genreCover() { return librarySection().genreCover.apply(this, arguments); }
  function genreHue() { return librarySection().genreHue.apply(this, arguments); }
  function genreLabel() { return librarySection().genreLabel.apply(this, arguments); }
  function mixedTrending() { return librarySection().mixedTrending.apply(this, arguments); }
  function openUnifiedResult() { return librarySection().openUnifiedResult.apply(this, arguments); }
  function pinGenre() { return librarySection().pinGenre.apply(this, arguments); }
  function renderHistoryList() { return librarySection().renderHistoryList.apply(this, arguments); }
  function renderLibrary() { return librarySection().renderLibrary.apply(this, arguments); }
  function renderUnifiedLibrary() { return librarySection().renderUnifiedLibrary.apply(this, arguments); }
  function resumeRejectedUnifiedOrigin() { return librarySection().resumeRejectedUnifiedOrigin.apply(this, arguments); }
  function suspendUnifiedOrigin() { return librarySection().suspendUnifiedOrigin.apply(this, arguments); }
  function unifiedCard() { return librarySection().unifiedCard.apply(this, arguments); }
  function unifiedSurfaces() { return librarySection().unifiedSurfaces.apply(this, arguments); }

  // المكتبة الموحدة (التصميم الرابع): الجداول المشتركة نفسها، فلا ترحيل ولا نسخ
  const unifiedLibrary = createUnifiedLibrary({
    el, glyph,
    shelves: () => libraryShelves(sync, me(), { qualifiesView: (v) => isMediaRef(v.series_ref) || qualifiesOwnView(v) }),
    open: (item) => openUnified(item),
    discover: () => navTo('discover'),
    coverInto: (node, item) => { void mountImage(node, workFromRef(String(item.ref), item.title, item.cover)); return true; },
    itemMenu: (item) => openRecentMenu({ ...item, ref: item.view?.series_ref ?? item.ref }),
  });
  // ‹2› shell/library.js: declarations that were here moved with the section above
  let unifiedReturn = null;
  // ‹3› shell/library.js: declarations that were here moved with the section above
  const genrePins = (() => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem(librarySection().GENRE_PIN_KEY) ?? '{}') ?? {})); } catch { return new Map(); } })();
  const genreArtUsed = new Set(genrePins.values());
  // ‹4› shell/library.js: declarations that were here moved with the section above
  function genreArt(type, en) {
    const key = `${type}:${en}`;
    if (genrePins.has(key)) return Promise.resolve(genrePins.get(key));
    const cached = librarySection().genreArtCache.get(key);
    if (cached?.promise) return cached.promise;
    if (cached?.retryAt > Date.now()) return Promise.resolve(null);
    {
      const pick = (list, field) => {
        for (const x of list ?? []) { const src = x?.[field]; if (src && !genreArtUsed.has(src)) { genreArtUsed.add(src); return src; } }
        return null;
      };
      const entry = {};
      entry.promise = (async () => {
        if (type === 'anime') {
          const { searchAnime } = await import('../lib/anime-meta.js');
          return pick((await searchAnime({ genre: en }))?.items, 'banner');
        }
        if (type === 'cinema') {
          const { catalog } = await import('../lib/cinema-meta.js');
          return pick(await catalog('movie', 'top', { genre: en }), 'background');
        }
        // المانجا: أشهر مانجا التصنيف في AniList ببنرها العريض (وإلا غلافها). ما ليس تصنيفًا عندهم وسمٌ
        const ANILIST_GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
        const TAGS = { Isekai: 'Isekai', 'Martial Arts': 'Martial Arts', Historical: 'Historical', 'School Life': 'School' };
        const byGenre = ANILIST_GENRES.includes(en);
        const res = await anilistFetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            query: `query ($v: String) { Page(perPage: 12) { media(type: MANGA, isAdult: false, genre_not_in: ["Ecchi"], sort: POPULARITY_DESC, ${byGenre ? 'genre: $v' : 'tag: $v'}) { bannerImage coverImage { large } } } }`,
            variables: { v: byGenre ? en : (TAGS[en] ?? en) },
          }),
        });
        const media = (await res.json())?.data?.Page?.media ?? [];
        return pick(media.map((m) => ({ src: m.bannerImage })), 'src') ?? pick(media.map((m) => ({ src: m.coverImage?.large })), 'src');
      })().then((src) => pinGenre(key, src), () => null).then((src) => {
        if (librarySection().genreArtCache.get(key) === entry) {
          if (src) librarySection().genreArtCache.delete(key);
          else { entry.promise = null; entry.retryAt = Date.now() + 30_000; }
        }
        return src;
      });
      librarySection().genreArtCache.set(key, entry);
      return entry.promise;
    }
  }
  // «اكتشف» الواحد (shell/discover.js). null حين يُطلب الشكل السابق للمقارنة: الشاشات القديمة باقية بكودها
  var discoverShell$;
  function discoverShell() {
    return (discoverShell$ ??= createDiscoverShell({
      get el() { return el; }, get glyph() { return glyph; }, get q() { return q; }, get root() { return root; }, get sync() { return sync; }, get me() { return me; },
      get showPage() { return showPage; }, get currentPage() { return currentPage; }, get goBack() { return goBack; }, get openSheet() { return openSheet; }, get closeSheet() { return closeSheet; },
      get openAnimeRef() { return openAnimeRef; }, get openCinemaRef() { return openCinemaRef; }, get openWork() { return openWork; }, get timelineOptions() { return timelineOptions; }, get latestRunnerRef() { return latestRunnerRef; },
      get writeSection() { return writeSection; }, get applySection() { return applySection; }, get titleOf() { return titleOf; }, get genreLabel() { return librarySection().genreLabel; }, get state() { return state; },
      get unifiedData() { return experienceSection().unifiedData; }, get refreshMovieUpdates() { return refreshMovieUpdates; }, get toast() { return toast; },
    }));
  }
  let cinemaPager = null;
  const unifiedDiscover = createUnifiedDiscover({
    el, glyph,
    genreArt,
    mount: (node) => root.append(node),
    genres: (type) => (type === 'anime' ? librarySection().ANIME_GENRES : type === 'cinema' ? librarySection().CINEMA_GENRES : GENRES.map((g) => g.en))
      .map(((used) => (en) => ({ id: en, label: genreLabel(en), hue: genreHue(en), cover: genrePins.get(`${type}:${en}`) ?? pinGenre(`${type}:${en}`, genreCover(type, en, used)) }))(new Set())),
    results: async (type, genre, page = 1) => {
      if (type === 'anime') {
        const { searchAnime } = await import('../lib/anime-meta.js');
        return searchAnime({ ...(genre ? { genre } : {}), page });
      }
      if (type === 'manga') {
        const result = await (genre ? fetchMangaGenre(genre, { page }) : fetchMangaPopular({ page }));
        return { items: result.items, hasNext: result.hasNextPage };
      }
      // صفحات تالية للسينما أيضًا (#311 D-026): كانت الدفعة الأولى وحدها
      const { catalog } = await import('../lib/cinema-meta.js');
      cinemaPager ??= createCinemaPager(catalog);
      return cinemaPager(genre ?? '', page);
    },
    card: (it, type) => unifiedCard(it, type),
    open: (it, type) => openUnifiedResult(it, type),
    openMangaGenre: (en) => {
      if (root.dataset.section !== 'manga') { writeSection('manga'); applySection('manga'); }
      if (!en) return void openCollection('catalogue');
      const g = GENRES.find((x) => x.en === en);
      if (g) void openGenre(g);
    },
    openSearch: () => unifiedSearch.open(),
    trending: () => mixedTrending('all'),
  });
  const unifiedSearch = createUnifiedSearch({
    el, glyph,
    recent: recentStore('vantara.unified.recent.v1'),
    // التصنيفات: تفتح اكتشاف القسم بالتصنيف (الكل ← الأنمي، أوسعها تصنيفًا)
    genres: (filter) => ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Mystery', 'Horror', 'Sci-Fi', 'Psychological'].map((g) => ({
      label: AR_GENRE[g] ?? g,
      open: () => {
        unifiedSearch.close();
        const section = filter === 'all' ? 'anime' : filter;
        if (section === 'anime') return void anime.openDiscover({ genre: g });
        browseSection(section);
      },
    })),
    // الرائج الآن منوّع: أنمي، مانجا، مسلسل، فيلم بالتناوب، ويتبع الفلتر
    trending: (filter) => mixedTrending(filter),
    mount: (node) => root.append(node),
    engines: {
      anime: (term) => import('../lib/anime-meta.js').then(({ searchAnime }) => searchAnime({ search: term })).then((r) => r?.items ?? []),
      manga: (term, { onPartial, isCurrent } = {}) => (
        available()
          ? browseLive({ query: term }, ({ items }) => { if (items?.length) onPartial?.(items); }, { shouldContinue: isCurrent ?? (() => true) }).then((r) => r?.items ?? [])
          : Promise.resolve([])
      ),
      cinema: (term) => import('../lib/cinema-meta.js').then(({ search }) => search(term)),
    },
    card: (it, group) => unifiedCard(it, group),
    open: (it, group) => openUnifiedResult(it, group),
  });
  let libraryRepaint = 0;
  /** «مكتبتي» الظاهرة: الموحدة في توحيد المحتوى، وإلا مكتبة القسم بتصميمه. */
  function renderActiveLibrary() {
    if (root.dataset.content === 'unified') return renderUnifiedLibrary();
    const section = root.dataset.section;
    if (section === 'anime') anime.renderLibrary();
    else if (section === 'cinema') cinema.renderLibrary();
    else renderLibrary();
  }
  // ‹5› shell/library.js: declarations that were here moved with the section above
  // Moved to shell/collections.js (1 declarations; 1 stateful statements stay here in order). Created lazily.
  var collectionsSection$;
  function collectionsSection() {
    return (collectionsSection$ ??= createCollections({
    }));
  }
  async function openCollection(kind) {
    if (kind === 'history') {
      state.libraryFilter = 'history';
      navTo('library');
      return;
    }
    if (kind === 'libraryReading') {
      state.libraryFilter = 'reading';
      navTo('library');
      return;
    }
    if (kind === 'recent') return openUpdates('manga');
    q('collectionGrid').classList.remove('up-feed');
    const c = collectionsSection().COLLECTIONS[kind] || collectionsSection().COLLECTIONS.trending;
    const initial = kind === 'sourcesNow'
      ? recentFromLatest(latestPartial?.items ?? [], state.home.recent)
      : kind === 'trending' ? state.home.trending : [];
    state.collection = { kind: c.kind, page: 0, hasNext: true, items: [...initial], genre: null };
    q('collectionTitle').textContent = c.title;
    if (initial.length) renderGrid(q('collectionGrid'), initial);
    else q('collectionGrid').replaceChildren(...skeletonCards(9));
    q('collectionMore').hidden = true;
    showPage('collection');
    if (c.kind === 'latestListing') void latestFirstPage();
    await loadMoreCollection();
  }
  // Moved to shell/updates.js (17 declarations; 9 stateful statements stay here in order). Created lazily.
  var updatesSection$;
  function updatesSection() {
    return (updatesSection$ ??= createUpdates({
      get state() { return state; },
      get q() { return q; },
      get showPage() { return showPage; },
      get currentPage() { return currentPage; },
      get root() { return root; },
      get latestRunnerRef() { return latestRunnerRef; },
      get orderedSafeMangaSources() { return orderedSafeMangaSources; },
      get el() { return el; },
      get mountImage() { return mountImage; },
      get workOfEvent() { return workOfEvent; },
      get workFromRef() { return workFromRef; },
      get savedWorks() { return savedWorks; },
      get emptyState() { return emptyState; },
      get openAnimeRef() { return openAnimeRef; },
      get openCinemaRef() { return openCinemaRef; },
      get openWork() { return openWork; },
      get globalPopular() { return globalPopular; },
      get latestFirstPage() { return latestFirstPage; },
      get uniqueById() { return uniqueById; },
      get renderGrid() { return renderGrid; },
      get toast() { return toast; },
      get skeletonCards() { return skeletonCards; },
      get showAddMangaSource() { return showAddMangaSource; },
      get searches() { return searches; },
      get writeJson() { return writeJson; },
      get openCategories() { return openCategories; },
      get GENRES() { return GENRES; },
      get titleOf() { return titleOf; },
      get genreAr() { return genreAr; },
      get searchTerm() { return searchTerm; }, set searchTerm(v) { searchTerm = v; },
      get discoverShell() { return discoverShell; },
    }));
  }
  function debouncedSearch() { return updatesSection().debouncedSearch.apply(this, arguments); }
  function discoverSearch() { return updatesSection().discoverSearch.apply(this, arguments); }
  function genreCovers() { return updatesSection().genreCovers.apply(this, arguments); }
  function loadMoreCollection() { return updatesSection().loadMoreCollection.apply(this, arguments); }
  function loadMoreDiscover() { return updatesSection().loadMoreDiscover.apply(this, arguments); }
  function openGenre() { return updatesSection().openGenre.apply(this, arguments); }
  function openUpdates() { return updatesSection().openUpdates.apply(this, arguments); }
  function rememberSearch() { return updatesSection().rememberSearch.apply(this, arguments); }
  function searchFor() { return updatesSection().searchFor.apply(this, arguments); }
  function showSearchIdle() { return updatesSection().showSearchIdle.apply(this, arguments); }
  function timelineOptions() { return updatesSection().timelineOptions.apply(this, arguments); }
  /** عمل مانجا من حدث: من الحساب إن عُرف، وإلا من مصادر الحدث نفسها. */
  function workOfEvent(g) {
    const resolvedCover = g.cover || knownCover(String(g.work ?? '')) || null;
    const base = withUpdateSources(workFromRef(g.work, g.title, resolvedCover), { ...g, cover: resolvedCover });
    // غلاف الحدث مرشّحٌ دائمًا بعد غلاف العمل: غلافٌ محفوظ قديم لا يُسقط البطاقة إلى حرف
    if (resolvedCover && base.bannerImage !== resolvedCover && !coverCandidates(base).some((c) => c.url === resolvedCover)) base.bannerImage = resolvedCover;
    return { ...base, _coverSource: g.coverSource ?? base._coverSource ?? null, _latestChapter: { chapterNumber: g.high }, _updateAt: g.at, _updatePublishedAt: g.publishedAt, _newCount: g.events?.length ?? 1 };
  }
  // ‹2› shell/updates.js: declarations that were here moved with the section above
  /** شريط الرئيسية: آخر التحديثات من مصدر الحقيقة الموحّد (SQLite / محرك VANTARA 600). */
  let updatesAskedAt = 0;
  let updatesAccount = null;
  /** حساب جديد في القشرة (الإقلاع، أو خادم آخر): ما عُرض له آخر مرة يحل فورًا، ولا يبقى ما عُرض لغيره. */
  function adoptSavedUpdates() {
    const account = latestAccountKey();
    if (updatesAccount === account) return false;
    updatesAccount = account;
    state.home.updates = readSavedUpdates(account).map(workOfEvent);
    return true;
  }
  /** أعمال المستخدم كما في رئيسياته الآن: صور الإعدادات ومعاينة «رئيسيتي» منها (settings/own-art.js). */
  const myViews = () => sync.rows('work_views', (r) => r.user_id === me() && !r.removed);
  const myWorks = () => ownWorks({ manga: state.home, anime: anime.homeData(), cinema: cinema.homeData(), views: myViews() });
  /** «رئيسيتي» على «كل أجهزتي»: ما تغيّر هنا يُرسل مع الحساب، ولا شيء حين يكون لهذا الجهاز وحده. */
  function pushHomeLayout() {
    const account = sync.user?.userId ?? null;
    if (sync.localMode || !account || layoutScope(account) !== 'account') return;
    markJoined(account);
    setMySettings({ homeLayout: layoutPayload(account) });
  }
  /** ترتيب الحساب يصل هذا الجهاز؛ وحساب بلا ترتيب يأخذ ترتيب أول جهاز خصّصه. لا شيء على جهاز اختار «هذا الجهاز». */
  function followHomeLayout() {
    const account = sync.user?.userId ?? null;
    if (sync.localMode || !account) return;
    const row = sync.rows('settings', (r) => r.user_id === account)[0];
    const remote = mySettings().homeLayout;
    if (!remote) { if (row && layoutTouched(account)) pushHomeLayout(); return; }
    const { changed, push } = adoptLayout(account, remote);
    if (changed) refreshHomeRows();
    if (push) pushHomeLayout();
  }
  /** ترتيب «رئيسيتي» أو أسماؤه أو أشكاله تغيّرت: رئيسية كل قسم رُسم تُرتَّب من جديد. */
  function refreshHomeRows() {
    refreshFriendsHero();
    renderHome();
    anime.refreshHome();
    cinema.refreshHome();
    if (root.dataset.content === 'unified') unifiedView.refresh();
  }
  async function refreshHomeUpdates({ force = false } = {}) {
    if (adoptSavedUpdates() && currentPage() === 'home' && root.dataset.content !== 'unified' && root.dataset.section === 'manga') renderHome();
    if (!force && Date.now() - updatesAskedAt < 120_000) return;
    updatesAskedAt = Date.now();
    if (mangaSourcesCtrl && root.dataset.section === 'manga') void mangaSourcesCtrl.syncSources();
    const account = updatesAccount;
    const groups = await latestGroups('manga', 14, canonicalEventWorks).catch(() => null);
    if (!groups?.length || latestAccountKey() !== account) return;
    saveUpdates(account, groups);
    state.home.updates = groups.map(workOfEvent);
    if (currentPage() === 'home' && root.dataset.content === 'unified') unifiedView.refreshUpdates();
    else if (currentPage() === 'home' && root.dataset.section === 'manga') renderHome();
  }
  // ‹3› shell/updates.js: declarations that were here moved with the section above
  function openCategories() {
    if (discoverShell()) return discoverShell().enter('manga');
    showPage('categories');
    const used = new Set();
    q('categoryGrid').replaceChildren(
      ...GENRES.map((g) => {
        const b = el('button', 'category');
        b.type = 'button';
        b.style.setProperty('--hue', String(g.hue));
        b.append(el('strong', null, g.ar));
        const art = el('span', 'category-art');
        for (const w of genreCovers(g, used)) {
          const img = el('img');
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.onerror = () => img.remove();
          img.src = w.coverImage.large;
          art.append(img);
        }
        b.append(art);
        b.onclick = () => void openGenre(g);
        return b;
      }),
    );
  }
  // ‹4› shell/updates.js: declarations that were here moved with the section above
  function clearDiscoverSearch() {
    q('discoverSearch').value = '';
    discoverSearch('');
    q('discoverSearch').focus();
  }
  // ‹5› shell/updates.js: declarations that were here moved with the section above
  const searches = recentStore(updatesSection().SEARCHES_KEY);
  // ‹6› shell/updates.js: declarations that were here moved with the section above
  // focus: false من زر «بحث» في الشريط السفلي: لا تفتح لوحة المفاتيح تلقائيًا (قرار المالك)؛ زر البحث في الرأس يكتب فورًا
  function openSearch({ focus = true } = {}) {
    // توحيد المحتوى: بحث واحد في الأنواع الثلاثة (unified-search.js)
    if (discoverShell()) return discoverShell().search({ focus });
    if (root.dataset.content === 'unified') return unifiedSearch.open('', { focus });
    if (root.dataset.section === 'anime' || root.dataset.section === 'cinema') {
      const host = root.dataset.section === 'anime' ? 'animeDiscover' : 'cinemaDiscover';
      showPage('discover');
      if (focus) setTimeout(() => q(host)?.querySelector('input')?.focus(), 60);
      return;
    }
    showPage('search');
    if (!q('searchInput').value.trim()) showSearchIdle(true);
    if (focus) setTimeout(() => q('searchInput')?.focus(), 60);
  }
  function clearSearch() {
    q('searchInput').value = '';
    debouncedSearch('');
    q('searchInput').focus();
  }
  let searchTerm = '';
  // ‹7› shell/updates.js: declarations that were here moved with the section above
  // Moved to shell/notifications.js (5 declarations; 4 stateful statements stay here in order). Created lazily.
  var notificationsSection$;
  function notificationsSection() {
    return (notificationsSection$ ??= createNotifications({
      get sync() { return sync; },
      get deps() { return deps; },
      get openWork() { return openWork; },
      get workFromRef() { return workFromRef; },
      get room() { return room; },
      get together() { return together; },
      get currentPage() { return currentPage; },
      get state() { return state; },
      get openSheet() { return openSheet; },
      get closeSheet() { return closeSheet; },
      get el() { return el; },
      get toast() { return toast; },
    }));
  }
  function nameOf() { return notificationsSection().nameOf.apply(this, arguments); }
  function notificationCopy() { return notificationsSection().notificationCopy.apply(this, arguments); }
  function notificationsVisible() { return notificationsSection().notificationsVisible.apply(this, arguments); }
  function personOf() { return notificationsSection().personOf.apply(this, arguments); }
  function timeAgo(ms) {
    const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
    if (minutes < 1) return 'الآن';
    if (minutes < 60) return minutes === 1 ? 'قبل دقيقة' : minutes === 2 ? 'قبل دقيقتين' : `قبل ${minutes} ${minutes <= 10 ? 'دقائق' : 'دقيقة'}`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours === 1 ? 'قبل ساعة' : hours === 2 ? 'قبل ساعتين' : `قبل ${hours} ${hours <= 10 ? 'ساعات' : 'ساعة'}`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'أمس';
    if (days < 7) return days === 2 ? 'قبل يومين' : `قبل ${days} أيام`;
    return new Date(ms).toLocaleDateString('ar', { day: 'numeric', month: 'long', numberingSystem: 'latn' });
  }
  // ‹2› shell/notifications.js: declarations that were here moved with the section above
  /** الإشعارات في قسمها من الأصدقاء، وفي صفحتها المستقلة: المكوّن نفسه (messages/notices.js). */
  function renderNotifications() {
    const unread = room.notices.render(currentPage() === 'majlis' ? q('socialNotifs') : q('notificationsBody'));
    root.querySelector('[data-act="readAllNotifications"]').hidden = !unread;
  }
  function readAllNotifications() {
    for (const r of sync.rows('notifications', (x) => x.user_id === me() && !x.read)) sync.enqueue('notification.read', { id: r.id });
    toast('علّمتها كلها مقروءة');
    setTimeout(renderNotifications, 400);
  }

  // Moved to shell/drawer-nav.js (9 declarations; 10 stateful statements stay here in order). Created lazily.
  var drawerNavSection$;
  function drawerNavSection() {
    return (drawerNavSection$ ??= createDrawerNav({
      get sync() { return sync; },
      get me() { return me; },
      get q() { return q; },
      get el() { return el; },
      get avatarNode() { return avatarNode; },
      get deps() { return deps; },
      get currentPage() { return currentPage; },
      get drawerGroups() { return drawerGroups; },
      get syncLocalBottomNav() { return syncLocalBottomNav; },
      get root() { return root; },
      get closeDrawer() { return closeDrawer; },
      get selectSection() { return selectSection; },
      get mediaUrl() { return mediaUrl; },
      get railReady() { return railReady; },
      get wideScreen() { return wideScreen; },
      get navTo() { return navTo; },
      get state() { return state; },
      get downloadsUI() { return downloadsUI; },
      get showPage() { return showPage; },
      get confirmSwitchAccount() { return confirmSwitchAccount; },
      get openSocial() { return openSocial; },
      get openRoom() { return openRoom; },
      get openProfile() { return openProfile; },
      get addonNavigation() { return addonNavigation; },
      get addonHubView() { return addonHubView; }, set addonHubView(v) { addonHubView = v; },
      get addonHubState() { return addonHubState; }, set addonHubState(v) { addonHubState = v; },
      get addonHubContext() { return addonHubContext; }, set addonHubContext(v) { addonHubContext = v; },
      get sourceView() { return sourceView; }, set sourceView(v) { sourceView = v; },
      get sourceSnapshot() { return sourceSnapshot; }, set sourceSnapshot(v) { sourceSnapshot = v; },
      get addonSourcePending() { return addonSourcePending; }, set addonSourcePending(v) { addonSourcePending = v; },
      get addonViewGeneration() { return addonViewGeneration; }, set addonViewGeneration(v) { addonViewGeneration = v; },
      get sourceVerification() { return sourceVerification; },
      get mangaSourcesCtrl() { return mangaSourcesCtrl; },
      get mountImage() { return mountImage; },
      get openNativeAddonSource() { return openNativeAddonSource; },
      get goBack() { return goBack; },
      get openSheet() { return openSheet; },
      get closeSheet() { return closeSheet; },
      get sheetItem() { return sheetItem; },
      get applySection() { return applySection; },
      get openWork() { return openWork; },
      get workFromRef() { return workFromRef; },
      get libraryRows() { return libraryRows; },
      get latestStore() { return latestDebugStore; },
      get anime() { return anime; },
      get cinema() { return cinema; },
      get toast() { return toast; },
    }));
  }
  function addonSourceError() { return drawerNavSection().addonSourceError.apply(this, arguments); }
  function buildDrawer() { return drawerNavSection().buildDrawer.apply(this, arguments); }
  function closeAddonSource() { return drawerNavSection().closeAddonSource.apply(this, arguments); }
  function drawerNavigate() { return drawerNavSection().drawerNavigate.apply(this, arguments); }
  function openAddonSource() { return drawerNavSection().openAddonSource.apply(this, arguments); }
  function openAddons() { return drawerNavSection().openAddons.apply(this, arguments); }
  function paintRail() { return drawerNavSection().paintRail.apply(this, arguments); }
  function unreadNotifications() { return drawerNavSection().unreadNotifications.apply(this, arguments); }
  function openDrawer() {
    // رفيق ما تأكد بعد: نسأل الآن ونعيد بناء القائمة إن ظهر

    buildDrawer();
    q('drawerBackdrop').classList.add('open');
  }
  // ‹2› shell/drawer-nav.js: declarations that were here moved with the section above
  root.classList.toggle('rail-collapsed', (() => {
    try {
      return localStorage.getItem(drawerNavSection().RAIL_KEY) === '1';
    } catch {
      return false;
    }
  })());
  function toggleRail() {
    const collapsed = !root.classList.contains('rail-collapsed');
    // انتقال عرض واحد: الشريط يضيق والمحتوى (والفصول بعمودين) يتمدد معه بنعومة
    const swap = () => root.classList.toggle('rail-collapsed', collapsed);
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !reduce) {
      root.classList.add('rail-moving');
      const html = document.documentElement, rail = q('drawerBackdrop');
      const before = rail.getBoundingClientRect().width;
      html.dataset.rail = collapsed ? 'closing' : 'opening';
      const turn = () => {
        swap();
        // كم تحركت حافة المحتوى: الصفحة الجديدة تبدأ من مكان القديمة (الشريط يمين، فالاتساع يدفعها يسارًا)
        html.style.setProperty('--rail-shift', `${Math.round(rail.getBoundingClientRect().width - before)}px`);
      };
      document.startViewTransition(turn).finished.finally(() => { root.classList.remove('rail-moving'); delete html.dataset.rail; html.style.removeProperty('--rail-shift'); });
    } else swap();
    try {
      localStorage.setItem(drawerNavSection().RAIL_KEY, collapsed ? '1' : '0');
    } catch {
      // تفضيل عرض فقط
    }
  }
  /** الشعار: في الشريط المطويّ يفتحه، وفي المفتوح يرجع للرئيسية. */
  function railLogo() {
    if (root.classList.contains('rail-collapsed')) return toggleRail();
    navTo('home');
  }
  listen(wideScreen, 'change', () => {
    closeDrawer();
    paintRail();
  });
  function closeDrawer() {
    if (!q('drawerBackdrop').classList.contains('open')) return false;
    q('drawerBackdrop').classList.remove('open');
    return true;
  }
  // ‹3› shell/drawer-nav.js: declarations that were here moved with the section above
  let sourceView = null, addonHubView = null, sourceSnapshot = null, addonViewGeneration = 0;
  let addonHubState = null, addonHubContext = null, addonSourcePending = false;
  const addonNavigation = createAddonNavigation();
  // ‹4› shell/drawer-nav.js: declarations that were here moved with the section above
  async function openNativeAddonSource(record, sourceId, initialState = {}) {
    closeAddonSource();
    if (isEnrichOnlySource({ ...record, id: sourceId ?? record?.id ?? record?.pkg })) {
      showPage('utility');
      q('utilityTitle').textContent = record?.name ?? 'للإثراء فقط';
      const box = el('div', 'addons-load-failed');
      box.append(
        el('p', 'work-title', 'للإثراء فقط'),
        el('p', 'work-meta', 'هذا المصدر مصنّف MIXED — يُستخدم تلقائيًا لإثراء وإكمال فصول الأعمال الموجودة من مصادر آمنة فقط، ولا يُتصفّح مباشرة.'),
      );
      q('utilityBody').replaceChildren(box);
      return;
    }
    const generation=++addonViewGeneration, lookup=addonNavigation.begin();
    const profile=sync.user?.userId??'local';
    const active=()=>generation===addonViewGeneration && currentPage()==='utility' && (sync.user?.userId??'local')===profile;
    addonSourcePending=true;showPage('utility');
    q('utilityTitle').textContent=record.name??'المصدر';
    q('utilityBody').replaceChildren(el('p','work-meta','جارٍ فتح المصدر…'));
    try{
      const result=await lookup.wait(signal=>createNativeCatalog(record,{sourceId,signal}),'SOURCE_DISCOVERY_TIMEOUT');
      if(!active())return;
      if(result.status==='select-source'){
        const list=el('div','addon-source-choices');
        for(const source of result.sources){const b=el('button','addon-button',source.name);b.disabled=source.enabled===false;b.onclick=()=>{void openNativeAddonSource(record,source.sourceId,initialState);};list.append(b);}
        q('utilityBody').replaceChildren(list);return;
      }
      if(result.status!=='ready')throw new Error(result.reason??'محرك المصدر غير متاح على هذه المنصة');
      const addons=await lookup.wait(()=>getAddonRuntime(),'ADDON_RUNTIME_TIMEOUT');
      await lookup.wait(()=>addons.ready,'ADDON_READY_TIMEOUT');
      if(!active())return;
      await lookup.wait(()=>addons.registry.setProfile(profile),'ADDON_PROFILE_TIMEOUT');
      await lookup.wait(signal=>addons.reloadSources?.({signal}),'ADDON_RELOAD_TIMEOUT');
      if(!active())return;
      const canonical=addons.registry.list().find(addon=>addon.sourceId===result.sourceId);
      if(!canonical)throw new Error('المصدر مثبت، لكن المحرك لم يربطه بكتالوج صالح بعد. أعد فتح الإضافات.');
      await openAddonSource({...canonical,name:result.addon.name,homepage:result.addon.homepage??canonical.homepage,iconUrl:result.addon.iconUrl??canonical.iconUrl},initialState,{adapter:result.adapter,lookup,generation});
    }catch(error){if(active() && error?.name!=='AbortError')addonSourceError(error,()=>openNativeAddonSource(record,sourceId,initialState));}
    finally{lookup.finish();}
  }
  // ‹5› shell/drawer-nav.js: declarations that were here moved with the section above
  // Moved to shell/account-security.js (7 declarations; 16 stateful statements stay here in order). Created lazily.
  var accountSecuritySection$;
  function accountSecuritySection() {
    return (accountSecuritySection$ ??= createAccountSecurity({
      get sync() { return sync; },
      get me() { return me; },
      get el() { return el; },
      get deps() { return deps; },
      get toast() { return toast; },
      get scrollRestoreCleanup() { return scrollRestoreCleanup; }, set scrollRestoreCleanup(v) { scrollRestoreCleanup = v; },
      get scrollRestore() { return scrollRestore; }, set scrollRestore(v) { scrollRestore = v; },
    }));
  }
  function askCurrentPin() { return accountSecuritySection().askCurrentPin.apply(this, arguments); }
  function padResult() { return accountSecuritySection().padResult.apply(this, arguments); }
  function pinFace() { return accountSecuritySection().pinFace.apply(this, arguments); }
  function restoreScroll() { return accountSecuritySection().restoreScroll.apply(this, arguments); }
  function showDeleting() { return accountSecuritySection().showDeleting.apply(this, arguments); }

  function createPin() {
    pinPad({
      mode: 'create',
      title: 'رمز PIN لحسابك',
      ...pinFace(),
      submit: async (pin) => padResult(await sync.setPin(pin)),
      onDone: () => {
        toast('أصبح حسابك محميًا برمز');
        renderSettings();
      },
    });
  }
  // ‹2› shell/account-security.js: declarations that were here moved with the section above

  function managePin() {
    openSheet((body) => {
      body.append(el('h3', null, 'رمز PIN'));
      body.append(el('p', null, `حسابك محمي برمز من ${sync.user?.pinDigits} أرقام. يُطلب كل ما فُتح التطبيق على حسابك.`));
      const actions = el('div', 'sheet-actions');
      const remove = el('button', 'btn btn-secondary', 'إزالة الرمز');
      remove.type = 'button';
      remove.onclick = () => {
        closeSheet();
        pinPad({
          mode: 'enter',
          digits: sync.user?.pinDigits,
          title: 'إزالة الرمز',
          subtitle: 'اكتب رمزك الحالي',
          ...pinFace(),
          submit: async (pin) => padResult(await sync.removePin(pin)),
          onDone: () => {
            toast('أُزيل الرمز');
            renderSettings();
          },
        });
      };
      const change = el('button', 'btn btn-primary', 'تغيير الرمز');
      change.type = 'button';
      change.onclick = () => {
        closeSheet();
        askCurrentPin('تغيير الرمز', (current) =>
          pinPad({
            mode: 'create',
            title: 'الرمز الجديد',
            ...pinFace(),
            submit: async (pin) => padResult(await sync.setPin(pin, current)),
            onDone: () => {
              toast('تغيّر الرمز');
              renderSettings();
            },
          }),
        );
      };
      actions.append(remove, change);
      body.append(actions);
    });
  }

  function confirmDeleteAccount() {
    doubleConfirm({
      title: 'حذف الحساب نهائيًا؟',
      text: 'يُحذف حسابك من هذا الخادم بكل ما فيه: مكتبتك، تقدّمك، تقييماتك، رسائلك، وصورك.',
      step1Label: 'متابعة الحذف',
      finalTitle: 'تأكيد نهائي — لا يمكن التراجع بعد المهلة',
      finalText: 'سيبدأ عدّ تنازلي لمدة 10 ثوانٍ للتراجع، وبعده يُمسح حسابك بالكامل من الخادم.',
      finalLabel: 'تأكيد حذف الحساب',
      run: async () => {
        const executeDelete = async (creds = {}) => {
          const out = await sync.deleteAccount(creds).catch(() => ({ ok: false }));
          if (out.ok) {
            showDeleting(Number(out.data?.graceMs) || 10_000);
            return out;
          }
          if (out.data?.error === 'password_wrong' || out.data?.error === 'password_required') {
            toast('كلمة المرور غير صحيحة');
          } else if (out.data?.error === 'pin_wrong' || out.data?.error === 'pin_required') {
            toast('رمز الـPIN غير صحيح');
          } else {
            toast('تعذّر الحذف. تحقّق من الاتصال وحاول مجددًا');
          }
          return out;
        };

        let verifiedPassword;
        if (sync.user?.hasPassword) {
          const proof = await promptAuthProof('تأكيد كلمة المرور', 'أدخل كلمة مرور حسابك لتأكيد الحذف النهائي', { passwordOnly: true });
          if (!proof?.password) return;
          verifiedPassword = proof.password;
        }

        if (sync.user?.pinDigits) {
          let graceMs = 10_000;
          pinPad({
            mode: 'enter',
            digits: sync.user.pinDigits,
            title: 'تأكيد الحذف',
            subtitle: 'أدخل رمز الـPIN لتأكيد حذف الحساب',
            ...pinFace(),
            submit: async (pin) => {
              const out = await sync.deleteAccount({ pin, ...(verifiedPassword ? { password: verifiedPassword } : {}) });
              if (out.ok) graceMs = Number(out.data?.graceMs) || 10_000;
              return padResult(out);
            },
            onDone: () => showDeleting(graceMs),
          });
          return;
        }

        await executeDelete(verifiedPassword ? { password: verifiedPassword } : {});
      },
    });
  }
  // ‹3› shell/account-security.js: declarations that were here moved with the section above

  function confirmSwitchAccount() {
    openSheet((body) => {
      body.append(el('h3', null, 'تبديل الحساب'));
      body.append(el('p', null, 'اختر وجهة التبديل. قراءتك وتقدّمك محفوظان تلقائيًا في حسابك.'));

      const list = el('div', 'settings-list');
      list.style.marginTop = '14px';

      const makeOption = (iconName, title, sub, run) => {
        const b = el('button', 'setting');
        b.type = 'button';
        b.style.cssText = 'width:100%;text-align:start';
        b.innerHTML = glyph(iconName);
        const copy = el('div');
        copy.append(el('strong', null, title), el('small', 'settings-note', sub));
        b.append(copy);
        b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev' }));
        b.onclick = () => {
          closeSheet();
          run();
        };
        return b;
      };

      const isLocal = Boolean(sync.localMode);
      list.append(
        makeOption(
          'users',
          isLocal ? 'الحسابات المحلية' : 'حسابات الخادم',
          isLocal ? 'افتح شاشة «من يتابع؟» للحسابات المحلية على جهازك' : 'افتح شاشة «من يتابع؟» لحسابات هذا الخادم',
          () => (deps.openServerAccountsGate ? deps.openServerAccountsGate() : deps.switchAccount()),
        ),
        makeOption(
          'switchUser',
          'تبديل بين حساباتي',
          'حساباتك المحفوظة عبر جميع الخوادم والحسابات المحلية',
          () => (deps.openSavedAccountsGate ? deps.openSavedAccountsGate() : deps.switchAccount()),
        ),
      );

      const row = el('div', 'sheet-actions');
      const cancel = el('button', 'btn btn-secondary btn-block', 'إلغاء');
      cancel.type = 'button';
      cancel.onclick = () => closeSheet();
      row.append(cancel);
      body.append(list, row);
    });
  }
  // ‹4› shell/account-security.js: declarations that were here moved with the section above
  const currentPage = () => root.querySelector('.page.active')?.id ?? 'home';
  // ‹5› shell/account-security.js: declarations that were here moved with the section above
  let scrollRestore = 0;
  let scrollRestoreCleanup = null;
  // ‹6› shell/account-security.js: declarations that were here moved with the section above
  let pageMotionRequest = 0;
  /** القسم يعلن أن أساس صفحة العمل جاهز (البيانات والغلاف المحسوم): يبدأ الانتقال الآن لا عند المهلة. */
  function workReady() {
    state.workGate?.ready();
  }
  /** الانتقال بدأ قبل أن يكتمل أساس الصفحة (المهلة): ما يصل الآن يظهر بتلاشٍ في مكانه (settleIn). */
  const workShown = () => !state.workGate || state.workGate.opened;
  const WORK_PAGES = new Set(['detail', 'anime', 'cinema']);
  function showPage(id, { push = true, sectionSwitch = false, sourceScroll = null } = {}) {
    // الإشعارات صارت قسمًا في «الاجتماع»
    if (id === 'notifications') {
      state.socialTab = 'notifications';
      id = 'majlis';
    }
    const from = currentPage();
    if (from !== id) discoverShell$?.leaving?.(from, id, push); // الوصل بين الصفحات: البداية تُقرأ وهي ما زالت ظاهرة
    // An overlay owns the visual transition; do not animate Home beneath the old subpage.
    const unifiedHandoff = Boolean(unifiedReturn && WORK_PAGES.has(id) && from !== id);
    const unifiedRestore = Boolean(unifiedReturn && !push && id === unifiedReturn.page && WORK_PAGES.has(from));
    if (unifiedReturn && push && accountSecuritySection().MAIN_PAGES.includes(id) && id !== from) {
      unifiedSurfaces()[unifiedReturn.kind]?.discardSuspended?.();
      unifiedReturn = null;
    }
    const visual = pageMotionState(q(from));
    // الوجهة قد تكون في منتصف حركتها (رجوع يقاطع فتحًا): تكمل من حيث هي ظاهرة الآن
    const destVisual = from !== id ? pageMotionState(q(id)) : null;
    sourceScroll ??= visual?.scrollTop ?? window.scrollY;
    if (from !== id) accountSecuritySection().scrollOf.set(from, sourceScroll);
    if(from === "utility" && id !== "utility"){sourceView?.pause?.();addonNavigation.cancel();}
    if(accountSecuritySection().MAIN_PAGES.includes(id)){addonViewGeneration++;closeAddonSource();}
    // خرجت من صفحة العمل: ينتهي تفعيل «عند الطلب» له (الفصل ليس صفحة هنا؛ الرجوع منه يبقيك فيها)
    if (from === 'detail' && id !== 'detail' && state.current) endWorkSession(String(state.current.id));
    if (accountSecuritySection().MAIN_PAGES.includes(id)) state.stack = [];
    else if (push && from !== id) state.stack.push(from);
    // الإعدادات من الشريط وأنت داخل قسم منها: تبدأ من رأسها، والرجوع منها يعيدك لما قبل الإعدادات لا لقسم قديم
    if (id === 'settings') state.stack = state.stack.filter((p) => p !== 'settings' && p !== 'settingsPane');
    // تلاشٍ مع حركة: الخارجة للخارج والداخلة للداخل، والرجوع عكسه. تبديل القسم الرئيسي له حركته، فيُنهي الجاري
    const request = ++pageMotionRequest;
    // المؤشر يُقاس ويتحرك قبل أي كتابة في الصفحات: القياس بعدها كان يفرض تخطيطًا ثانيًا للصفحة كلها
    // (56ms على جوال متوسط في المقياس) قبل أن تبدأ حركة الشريط، فيتقطّع الشريط مع كل انتقال
    const dockPage = p => accountSecuritySection().MAIN_PAGES.includes(p) || p === 'search' || (p === 'profile' && root.dataset.ownProfile === 'true');
    const dockFirst = from !== id && dockPage(from) && dockPage(id) && !q('bottomNav').hidden;
    if (dockFirst) dockCtl?.activate(id);
    const outgoing = from !== id && !sectionSwitch && !unifiedHandoff ? q(from) : null;
    finishPageMotion();
    // دخول صفحة عمل: الانتقال كله (خروج السابقة ودخولها) ينتظر جاهزية أساسها أو المهلة، فلا تُرى نصف مبنية
    state.workGate?.ready();
    const gate = WORK_PAGES.has(id) && from !== id && push && !sectionSwitch && !unifiedRestore ? readyGate() : null;
    state.workGate = gate;
    // رجوع إلى طبقة الموحد: العمل يغادر بالعقد نفسه (لا يُمسَك معتمًا)، والرئيسية تحت الطبقة محجوبة حتى تكتمل
    if (outgoing) pageOut(outgoing, { depth: WORK_PAGES.has(from), visual, scrollTop: sourceScroll, gate: gate?.promise });
    if (unifiedRestore) veil(q(id));
    root.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === id));
    const nav = q('bottomNav');
    if (dockPage(id)) {
      const entering = nav.hidden && from !== id;
      nav.hidden = false;
      if (entering) dockIn(nav);
    } else if (!nav.hidden && !nav.inert) {
      dockOut(nav, { onComplete: () => { if (!dockPage(currentPage())) nav.hidden = true; } });
    }
    playDockMotion();
    if (!dockPage(id)) dockCtl?.close({ focus: false, instant: true });
    if (id !== 'home') layers?.finish();
    dockCtl?.repaint();
    root.querySelectorAll('.nav').forEach((n) => {
      const on = n.dataset.page === (id === 'discover' && root.dataset.discover !== 'world' ? 'search' : id);
      n.classList.toggle('active', on);
      if (on) n.setAttribute('aria-current', 'page');
      else n.removeAttribute('aria-current');
    });
    if (!dockFirst) dockCtl?.activate(id); // الدائرة تنتقل للوجهة الجديدة
    q('detailTop').classList.remove('collapsed');
    if (id !== 'detail') {
      closeDetailMenu();
      exitMarkMode();
    }
    if (from === 'anime' && id !== 'anime') anime.leaveDetail();
    if (from === 'downloads' && id !== 'downloads') downloadsUI.leave();
    // العودة للتحميلات (رجوع من صفحة عمل محلي): الاشتراك يعود قبل أول إطار، وإلا تجمّد التقدّم والحالة على آخر رسم
    else if (id === 'downloads' && from !== 'downloads') downloadsUI.resume();
    const inAnime = root.dataset.section === 'anime';
    const inCinema = root.dataset.section === 'cinema';
    // خلل «إعادة رسم الشريط السفلي» (8 نوفمبر): رسم الصفحة الثقيلة (40–110ms على جوال متوسط) كان يجري في
    // الإطار نفسه الذي تبدأ فيه حركة مؤشر الشريط، فتضيع إطاراتها الأولى ويبدو الشريط كأنه يُعاد رسمه.
    // بين وجهات الشريط: المؤشر يُسلَّم للمؤلِّف أولًا، والرسم بعد أول إطار (والصفحة الداخلة في أول تلاشيها).
    const dockHop = from !== id && accountSecuritySection().MAIN_PAGES.includes(from) && accountSecuritySection().MAIN_PAGES.includes(id) && typeof requestAnimationFrame === 'function';
    const workExit = Boolean(outgoing && WORK_PAGES.has(from) && from !== id && motionActive(outgoing));
    const afterDock = (fn) => {
      if (workExit) {
        afterMotion(outgoing, () => { if (request === pageMotionRequest && currentPage() === id) fn(); });
        return;
      }
      if (!dockHop) return fn();
      requestAnimationFrame(() => setTimeout(() => { if (request === pageMotionRequest && currentPage() === id) fn(); }, 0));
    };
    if (id === 'library') afterDock(renderActiveLibrary);
    if (id === 'discover') afterDock(() => {
      if (discoverShell()) return discoverShell().show();
      if (root.dataset.content === 'unified') return unifiedDiscover.render(q('unifiedDiscover'));
      if (inAnime) anime.showDiscover();
      // رجوع إلى قائمة السينما: تبقى كما تُركت (كان showList يعيد بناء الشبكة من الصفر فتضيع العناصر والموضع)
      else if (inCinema) { if (push || !q('cinemaDiscover')?.childElementCount) cinema.showDiscover(); }
      else if (!state.catalog.length) void loadMoreDiscover();
    });
    if (id === 'rafiq' && supports('rafiq')) void rafiq.show();
    // الرئيسية الموحدة لا تُبنى من جديد عند الرجوع إلا إن تغيّرت بياناتها (كانت تُبنى كل مرة: تضيع مواضع
    // الشرائط وتُفكّ الصور من جديد، فيبدو التطبيق كأنه يعيد التحميل)
    if (id === 'home' && from !== 'home' && root.dataset.content === 'unified') afterDock(() => renderAllHome({ ifChanged: true }));
    if (id === 'home' && root.dataset.section === 'manga' && !sectionSwitch && root.dataset.content !== 'unified') {
      afterDock(() => {
        if (from !== 'home') {
          for (const snapshot of homeSection().homeSnapshots.values()) snapshot.refresh();
          if (!state.heroItems.length) refreshFriendsHero();
          renderHome({ ifChanged: true });
        }
        void refreshHomeUpdates();
      });
    }
    // رفيق بلا شريط سفلي: لا مساحة محجوزة له تحت خانة الكتابة
    root.querySelector('.app')?.classList.toggle('app--chat', id === 'rafiq');
    if (id !== 'settings' && id !== 'settingsPane') releaseLivePreview();
    if (id === 'settings' || id === 'settingsPane') {
      usageAsked = false; // الصرف يُقرأ من جديد كل مرة تفتح الإعدادات
      renderSettings();
    }
    if (id === 'insights') void insights.show();

    if (id !== 'notifications' && (id !== 'majlis' || state.socialTab !== 'notifications')) room.notices.leave();
    if (id === 'majlis') {
      try {
        renderSocial();
      } catch (error) {
        console.error('تعذّر رسم الاجتماع', error);
        q('friendsBody').hidden = false;
        q('majlisBody').hidden = true;
        q('socialNotifs').hidden = true;
        emptyState(q('friendsBody'), { icon: 'offline', error: true, title: 'تعذّر عرض الاجتماع', text: 'أعد فتح القسم للمحاولة.', action: { label: 'أعد المحاولة', icon: 'refresh', run: () => renderSocial() } });
      }
      // وصلتَ للمجلس = رأيت التفاعلات على رسائلك فيه
      for (const n of sync.rows('notifications', (x) => x.user_id === me() && !x.read && x.kind === 'REACTION' && String(x.link ?? '').startsWith('vantara://majlis/'))) {
        sync.enqueue('notification.read', { id: n.id });
      }
    } else {
      // صفحة أخرى فُتحت (إشعار، رابط): المحادثة لا تبقى معلّقة فوقها
      room.hide();
    }
    if (id !== 'profile') profile?.hide();
    paintRail();
    // رجوع: إلى حيث كان. انتقال جديد: من الأعلى. والتبويبات الرئيسية (NV1) ترجع لموضعها أيضًا حين تعود إليها بالتبويب نفسه
    if ((!push || accountSecuritySection().MAIN_PAGES.includes(id)) && from !== id && accountSecuritySection().scrollOf.has(id)) restoreScroll(accountSecuritySection().scrollOf.get(id));
    else { scrollRestore++; scrollRestoreCleanup?.(); window.scrollTo({ top: 0, behavior: 'instant' }); }
    if(id === 'utility')sourceView?.resume?.();
    // Renderers build the work synchronously after showPage; measure its real cover once afterwards.
    if (!sectionSwitch && !unifiedRestore && (from !== id || (push && !accountSecuritySection().MAIN_PAGES.includes(id)))) {
      const enter = () => {
        if (request === pageMotionRequest && currentPage() === id) pageMotionIn(q(id), { depth: WORK_PAGES.has(id), gate: gate?.promise, from: destVisual });
      };
      if (WORK_PAGES.has(id)) queueMicrotask(enter);
      else enter();
    }
    if (from !== id) discoverShell$?.arrived?.();
    if (unifiedHandoff) {
      const handoff = unifiedReturn;
      // The work page is already active underneath an opaque origin modal.
      // Fade the EXISTING origin instead of removing it on the next frame.
      queueMicrotask(() => {
        if (unifiedReturn !== handoff || currentPage() !== id) return;
        const surface = unifiedSurfaces()[handoff.kind];
        handoffSurface(surface?.motionNode?.(), {
          gate: gate?.promise,
          onComplete: () => {
            if (unifiedReturn === handoff) surface?.hideSuspended?.();
          },
        });
      });
    }
  }
  function syncLocalBottomNav(profile = null, name = '') {
    const btn = q('bottomNav')?.querySelector?.('[data-arg="settings"]');
    if (!btn) return;
    const prof = profile ?? sync.rows('profiles', (p) => p.user_id === me())[0];
    const displayName = name || prof?.display_name || sync.user?.displayName || 'حسابي';
    const rawAvatar = prof?.avatar_key || sync.user?.avatarKey || null;
    const avatarSrc = resolveServerMediaUrl(rawAvatar, sync.baseUrl);
    btn.setAttribute('aria-label', 'حسابي: ' + displayName);
    btn.title = displayName;
    const pill = btn.querySelector('.nav-pill') ?? btn;
    const navLabel = btn.querySelector('.nav-label');
    if (navLabel) navLabel.textContent = 'حسابي';
    let pic = pill.querySelector('.dock-local-avatar');
    if (!pic) {
      const svg = pill.querySelector('svg');
      pic = el('span', 'dock-local-avatar');
      if (svg) svg.replaceWith(pic);
      else pill.prepend(pic);
    }
    if (avatarSrc && !avatarSrc.startsWith('idb-media://')) {
      const existingImg = pic.querySelector('img');
      if (!existingImg || existingImg.getAttribute('src') !== avatarSrc) {
        const img = el('img');
        img.src = avatarSrc;
        img.alt = '';
        img.onerror = () => { pic.textContent = [...String(displayName)][0] || 'ح'; };
        pic.replaceChildren(img);
      }
    } else {
      pic.textContent = [...String(displayName)][0] || 'ح';
    }
  }
  function navTo(id) {
    if (id === 'search') return openSearch({ focus: false });
    if (id === 'profile') return openProfile(me());
    if (sync.localMode && (id === 'majlis' || id === 'friends' || id === 'notifications')) {
      return openProfile(me());
    }
    if (id === 'notifications') return openSocial('notifications');
    if (id === 'friends') return openSocial('friends');
    showPage(id);
  }
  function openMajlis(only) {
    if (only === 'recs') return openSocial('recs');
    openRoom();
  }
  /** المجلس محادثة فوق صفحة الأصدقاء: الرجوع منه يرجعك لبابه. */
  function openRoom(focus) {
    if (currentPage() !== 'majlis' || state.socialTab !== 'friends') openSocial('friends');
    room.open(focus);
  }

  // Moved to shell/social.js (11 declarations; 11 stateful statements stay here in order). Created lazily.
  var socialSection$;
  function socialSection() {
    return (socialSection$ ??= createSocial({
      get q() { return q; },
      get emptyState() { return emptyState; },
      get state() { return state; },
      get unreadNotifications() { return unreadNotifications; },
      get el() { return el; },
      get room() { return room; },
      get renderNotifications() { return renderNotifications; },
      get renderSettings() { return renderSettings; },
      get usageAsked() { return usageAsked; }, set usageAsked(v) { usageAsked = v; },
      get sync() { return sync; },
      get onSettings() { return onSettings; },
      get openPerfSheet() { return openPerfSheet; },
      get translationJobs() { return translationJobs; },
      get openJobsSheet() { return openJobsSheet; },
      get currentPage() { return currentPage; },
      get toast() { return toast; },
      get me() { return me; },
      get closeSheet() { return closeSheet; },
      get openSheet() { return openSheet; },
    }));
  }
  function doubleConfirm() { return socialSection().doubleConfirm.apply(this, arguments); }
  function mySettings() { return socialSection().mySettings.apply(this, arguments); }
  function renderSocial() { return socialSection().renderSocial.apply(this, arguments); }
  function renderTranslationSettings() { return socialSection().renderTranslationSettings.apply(this, arguments); }
  function setMySettings() { return socialSection().setMySettings.apply(this, arguments); }
  function openSocial(tab = state.socialTab ?? 'friends') {
    state.socialTab = tab;
    if (currentPage() !== 'majlis') showPage('majlis');
    else renderSocial();
  }
  // ‹2› shell/social.js: declarations that were here moved with the section above

  /** رجوع داخل الواجهة. يرجع `false` إن لم يبقَ شيء يُرجَع إليه. */
  function goBack() {
    // داخل الإضافات: الرجوع خطوة واحدة (صفحة إضافة ← المتجر، مصدر ← المتجر) قبل مغادرة الإضافات كلها
    if (currentPage() === 'utility') {
      if (addonHubView?.back?.()) return true;
      if (sourceView || addonSourcePending) { void openAddons(); return true; }
    }
    if (currentPage() === 'settingsPane' && state.settingsPaneStack?.length) {
      state.settingsPane = state.settingsPaneStack.pop();
      renderSettings();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return true;
    }
    // الكمبيوتر: الاستوديو يأخذ مكان قائمة الفئات، فالرجوع منه إليها
    if (wideSettings() && (isStudio(state.settingsWide) || SUB_OF[state.settingsWide])) { state.settingsWide = SUB_OF[state.settingsWide] ?? null; renderSettings(); return true; }
    const prev = state.stack.pop();
    if (prev) {
      showPage(prev, { push: false });
      if (unifiedReturn && prev === unifiedReturn.page && root.dataset.content === 'unified') {
        const surface = unifiedSurfaces()[unifiedReturn.kind];
        // showPage holds the outgoing work opaque while this origin fades in.
        surface?.resume?.();
        handoffSurface(surface?.motionNode?.(), {enter:true});
        unifiedReturn = null;
      }
      if (prev === 'detail' && state.current?._chapters) renderChapters(state.current);
      return true;
    }
    if (currentPage() !== 'home') {
      showPage('home');
      return true;
    }
    return false;
  }

  // الإعدادات لكل واحد من العيال: ما يفهمه أي أحد فوق، والتقني تحت «النظام»
  // مطويًّا، وما قد يفصل التطبيق عن الخادم في «منطقة الخطر» بتأكيد صريح.
  // الشاشة القديمة تبقى لحالة واحدة: لا حساب بعد (أول إقلاع)، ولا واجهة أصلًا.
  teardown.push(diagnosticsUi.subscribe(() => {
    refreshSettings();
    if (!diagnosticsUi.visible() && root.querySelector('[data-diagnostic-sheet]')) closeSheet();
  }));
  let apkVersion = null;
  let apkVersionAsked = false;
  // ‹3› shell/social.js: declarations that were here moved with the section above
  let usageAsked = false;
  // ‹4› shell/social.js: declarations that were here moved with the section above

  // ‹5› shell/social.js: declarations that were here moved with the section above

  /** سجل التحديثات: المشترك + ما يخص هذه المنصة (lib/release.js). */
  function openWhatsNew() {
    const KIND = { new: 'جديد', fix: 'إصلاح', improve: 'تحسين' };
    openSheet((body) => {
      body.append(el('h3', null, 'ما الجديد'));
      const platform = currentPlatform();
      body.append(el('p', 'an-note', `الإصدار المثبت: ${platform === 'pwa' ? 'PWA' : 'APK'} · ${deps.version || RELEASE.version}`));
      if (platform === 'pwa') body.append(el('p', 'an-note', 'تحديث PWA مستقل عن رقم APK. يصلك على الجوال والكمبيوتر؛ زر «تحديث التطبيق» يفحص نسخة الويب، وتطبيق التحديث يعيد تحميلها.'));
      for (const release of releaseNotesFor(currentPlatform())) {
        body.append(el('div', 'settings-group-label settings-sublabel', `${RELEASE.product} ${release.version} · ${release.date}`));
        const list = el('ul', 'whats-new');
        for (const item of release.items) {
          const li = el('li');
          li.append(el('span', `whats-new__kind whats-new__kind--${item.kind}`, KIND[item.kind] ?? ''), el('span', null, item.text));
          list.append(li);
        }
        body.append(list);
      }
    });
  }

  function openHiddenArchive() {
    openSheet((body) => {
      body.dataset.archive = '';
      const paint = () => {
        body.replaceChildren(el('h3', null, 'أرشيف الأعمال المحذوفة'));
        // المحذوف من التطبيق كله (المالك): يصل من الخادم لحسابه وحده، والإعادة تُرجعه للجميع
        const removed = iAmOwner() ? sync.rows('removed_works', (r) => Number(r.active) === 1).sort((a, b) => (b.removed_at ?? 0) - (a.removed_at ?? 0)) : [];
        for (const r of removed) {
          const line = el('div', 'hidden-work');
          line.style.cssText = 'display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)';
          if (r.cover) { const img = el('img'); img.src = r.cover; img.alt = ''; img.style.cssText = 'width:44px;height:62px;border-radius:8px;object-fit:cover;flex:none'; line.append(img); }
          const t = el('div'); t.style.flex = '1';
          const name = el('strong', null, r.title || 'عمل'); name.dir = 'auto';
          t.append(name, el('small', 'settings-note', { manga: 'مانجا', anime: 'أنمي', cinema: 'سينما' }[r.kind] ?? ''));
          const back = el('button', 'btn btn-secondary', 'إعادة العمل'); back.type = 'button';
          back.onclick = () => { restoreRemovedWork(sync, r.key); toast('رجع العمل للجميع'); setTimeout(() => { paint(); renderSettings(); }, 400); };
          line.append(t, back);
          body.append(line);
        }
        const list = hiddenWorks();
        if (!list.length && !removed.length) { body.append(el('p', 'settings-note', 'لم تحذف أي عمل.')); return; }
        for (const h of list) {
          const line = el('div', 'hidden-work');
          line.style.cssText = 'display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)';
          if (h.cover) { const img = el('img'); img.src = h.cover; img.alt = ''; img.style.cssText = 'width:44px;height:62px;border-radius:8px;object-fit:cover;flex:none'; line.append(img); }
          const t = el('strong', null, h.title || 'عمل'); t.dir = 'auto'; t.style.flex = '1';
          const back = el('button', 'btn btn-secondary', 'إعادة العمل'); back.type = 'button';
          back.onclick = () => { restoreWork(h.id); toast('رجع العمل'); paint(); renderSettings(); };
          line.append(t, back);
          body.append(line);
        }
      };
      paint();
    }, { tone: 'manga' });
  }
  // ‹6› shell/social.js: declarations that were here moved with the section above
  // Moved to shell/owner-panel.js (17 declarations; 11 stateful statements stay here in order). Created lazily.
  var ownerPanelSection$;
  function ownerPanelSection() {
    return (ownerPanelSection$ ??= createOwnerPanel({
      get wideSettingsPick() { return wideSettingsPick; },
      get timeAgo() { return timeAgo; },
      get el() { return el; },
      get sync() { return sync; },
      get iAmOwner() { return iAmOwner; },
      get openSheet() { return openSheet; },
      get toast() { return toast; },
      get closeSheet() { return closeSheet; },
      get doubleConfirm() { return doubleConfirm; },
      get openAddons() { return openAddons; },
      get currentPage() { return currentPage; },
      get state() { return state; },
      get renderSettings() { return renderSettings; },
      get showPage() { return showPage; },
      get deps() { return deps; },
      get unreadNotifications() { return unreadNotifications; },
      get root() { return root; },
      get paintRail() { return paintRail; },
    }));
  }
  function confirmDanger() { return ownerPanelSection().confirmDanger.apply(this, arguments); }
  function exportBackup() { return ownerPanelSection().exportBackup.apply(this, arguments); }
  function hostOf() { return ownerPanelSection().hostOf.apply(this, arguments); }
  function makePasswordField() { return ownerPanelSection().makePasswordField.apply(this, arguments); }
  function openAdminPanel() { return ownerPanelSection().openAdminPanel.apply(this, arguments); }
  function openSettingsPane() { return ownerPanelSection().openSettingsPane.apply(this, arguments); }
  function paintNotifyDots() { return ownerPanelSection().paintNotifyDots.apply(this, arguments); }
  function passwordStrength() { return ownerPanelSection().passwordStrength.apply(this, arguments); }
  function promptAuthProof() { return ownerPanelSection().promptAuthProof.apply(this, arguments); }
  const onSettings = () => ['settings', 'settingsPane'].includes(currentPage());
  const tune = createTune({ el, glyph, toast, sync, setMySettings, openSheet, closeSheet, section: () => root.dataset.section, art: () => ownArt(myWorks()) });
  teardown.push(() => tune.destroy());
  // الكمبيوتر (التصميم المعتمد): لوحتان في صفحة واحدة، الفئات يمينًا ومحتوى المختارة يسارًا. الجوال كما هو: صفحة لكل فئة
  const wideSettings = () => Boolean(wideScreen?.matches) && currentPage() === 'settings';
  const shownCategories = () => visibleCategories({ localMode: Boolean(sync.localMode), translation: Boolean(deps.settings) && supports('translation') });
  const SUB_OF = { serverManage: 'accounts', trust: 'accounts' };
  let wideShown = null;
  function wideSettingsPick(id) {
    // «إدارة الخادم» و«الاسترداد والثقة» داخل «الحساب والأمان»: في العمود نفسه، فلا تختفي القائمة
    if (!wideScreen?.matches || !(shownCategories().some((c) => c.id === id) || SUB_OF[id])) return false;
    state.settingsWide = id;
    if (currentPage() !== 'settings') showPage('settings');
    else renderSettings();
    q('settingsBody')?.querySelector('.settings-wide-main')?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0, behavior: 'instant' });
    return true;
  }
  /**
   * تحديث من الخلفية (تقدم ترجمة، تشخيص، رقم نسخة): لا يعيد رسم «إدارة الخادم»، ففيها اسم يُكتب وصورة تُختار، وإعادة
   * الرسم كانت تمسحهما وتغلق لوحة المفاتيح. ولا شيء من هذه الأخبار يخصها.
   */
  function refreshSettings() {
    if (!onSettings()) return;
    const pane = wideSettings() ? state.settingsWide : currentPage() === 'settingsPane' && state.settingsPane;
    // والاستوديو (المظهر ورئيسيتي) يحدّث نفسه: إعادة رسمه تهدم معاينته الحية
    if (['serverManage', 'appearance', 'myHome'].includes(pane) || tune.isTune(pane)) return;
    // من يكتب في بحث الإعدادات لا تُمسح كتابته بخبر من الخلفية
    if (globalThis.document?.activeElement?.closest?.('.sg-search')) return;
    renderSettings();
  }
  /** ما وصل إليه المستخدم من البحث: يُبرز في فئته بعد رسمها. */
  let settingsPoint = null;
  function openSetting(id, title = null) {
    settingsPoint = title;
    openSettingsPane(id);
    const at = settingsPoint;
    settingsPoint = null;
    if (!at) return;
    const host = wideSettings() ? q('settingsBody')?.querySelector('.settings-wide-main, .ls') : q('settingsPaneBody');
    requestAnimationFrame(() => { if (host) pointTo(host, at, (n) => run(n, [{ opacity: 0.35 }, { opacity: 1 }], { duration: DUR.big })); });
  }
  function renderSettings() {
    releaseLivePreview();
    if (!wideSettings()) return renderSettingsInto(currentPage() === 'settingsPane' ? categoryOf(state.settingsPane)?.id ?? null : null, null);
    const host = q('settingsBody');
    if (!host) return;
    const visible = shownCategories();
    if (state.settingsWide === 'addons' || !(visible.some((c) => c.id === state.settingsWide) || categoryOf(state.settingsWide))) state.settingsWide = null;
    host.classList.add('settings-wide');
    host.classList.toggle('is-studio', isStudio(state.settingsWide));
    q('settings')?.querySelector('.page-top h1')?.replaceChildren(isStudio(state.settingsWide) ? categoryOf(state.settingsWide).title : 'الإعدادات');
    if (isStudio(state.settingsWide)) {
      host.replaceChildren();
      renderSettingsInto(state.settingsWide, host, { wide: true });
      return;
    }
    // العمودان يبقيان بين إعادات الرسم: مفتاح يُقلب لا يعيد دخول الصفحة، والقائمة لا تقفز إلى أعلاها
    let side = host.querySelector(':scope > .settings-wide-side');
    let main = host.querySelector(':scope > .settings-wide-main');
    if (!side || !main) { side = el('div', 'settings-wide-side'); main = el('div', 'settings-wide-main'); host.replaceChildren(side, main); wideShown = null; }
    const keep = side.scrollTop;
    const enter = () => { if (wideShown !== (state.settingsWide ?? '')) run(main, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, fill: 'backwards' }); wideShown = state.settingsWide ?? ''; };
    main.replaceChildren();
    const { doors } = renderSettingsInto(null, side, { wide: true });
    side.scrollTop = keep;
    if (!state.settingsWide) {
      const health = deps.settings?.health?.();
      const lines = settingsLines(health);
      const now = visible.filter((c) => ['sync', 'accounts', 'privacy', 'about'].includes(c.id) && lines[c.id]).map((c) => ({ ...c, line: lines[c.id], warn: c.id === 'sync' && health && health.state !== 'ok' && health.state !== 'syncing' }));
      enter();
      return renderSettingsWelcome(main, { el, glyph, doors, quick: quickSettings(), now, open: openSetting });
    }
    const cat = categoryOf(state.settingsWide);
    const content = el('div', 'settings-wide-content');
    renderSettingsInto(cat.id, content, { wide: true });
    const head = el('div', 'settings-wide-head');
    if (SUB_OF[cat.id]) {
      const up = el('button', 'sg-up', categoryOf(SUB_OF[cat.id]).title);
      up.type = 'button';
      up.insertAdjacentHTML('afterbegin', glyph('back', { size: 18 }));
      up.onclick = () => wideSettingsPick(SUB_OF[cat.id]);
      head.append(up);
    }
    head.append(el('h2', null, cat.title));
    if (cat.sub) head.append(el('p', null, cat.sub));
    main.replaceChildren(head, content);
    enter();
  }
  /** حالة كل فئة الآن بدل وصفها: ما ضُبط يُعرف من القائمة. ما لا حالة له يبقى وصفه. */
  function settingsLines(health) {
    const a = readAppearance();
    const section = root.dataset.section;
    const privacy = sync.localMode ? null : mySettings();
    const popups = deps.settings?.popups?.();
    const pin = Boolean(sync.user?.pinDigits), password = Boolean(sync.user?.hasPassword);
    const lines = {
      appearance: `${a.unifiedLook ? 'النمط الموحد' : stylesOf(section).find((s) => s.id === workStyleOf(section, a))?.name} · ${shellOLED() ? 'أسود صافٍ' : 'خلفية داكنة'}`,
      about: `الإصدار ${deps.version || RELEASE.version}`,
      accounts: sync.localMode ? 'الحسابات المحلية والخوادم ونسختي' : pin && password ? 'رمز PIN وكلمة المرور مفعّلان' : pin ? 'رمز PIN مفعّل، وكلمة المرور غير مفعّلة' : password ? 'كلمة المرور مفعّلة، بلا رمز PIN' : 'بلا رمز PIN ولا كلمة مرور',
    };
    lines.languages = tuneLine('languages');
    lines.extras = tuneLine('extras');
    if (sync.localMode) lines.advanced = 'أدوات Debug والواجهة الأصلية';
    if (popups) lines.alerts = popups.enabled ? 'تظهر داخل التطبيق' : 'مطفأة داخل التطبيق';
    if (privacy) lines.privacy = privacy.privateAll === true ? 'الخصوصية الشاملة مفعّلة' : privacy.shareCurrent === false ? 'ما تتابعه الآن مخفي' : 'أصدقاؤك يرون ما تتابعه';
    if (!sync.localMode && health) lines.sync = health.message;
    return lines;
  }
  /** كل خيار في كل فئة، من الصفحات نفسها وهي مرسومة خارج الشاشة: خيار جديد يُبحث عنه بلا قائمة تُحدَّث باليد. */
  function settingsIndex() {
    const out = [];
    for (const c of shownCategories()) {
      if (tune.isTune(c.id)) { out.push(...tuneIndex(c.id)); continue; }
      if (c.id === 'addons' || c.id === 'storage' || isStudio(c.id)) continue;
      const box = el('div');
      try { renderSettingsInto(c.id, box, { wide: true }); } catch { continue; }
      for (const r of box.querySelectorAll('.setting')) out.push({ cat: c.id, title: r.querySelector('strong')?.textContent ?? '', text: r.querySelector('small')?.textContent ?? '' });
    }
    for (const [title, text] of [['النمط', 'صفحة العمل شكل المانجا الأنمي السينما كلاسيكي المعرض الملف ويبتوني المحور المنصة'], ['البنر', 'السينمائي الهادي المتوسع الرئيسية'], ['اللون', 'لون القسم أبيض ذهبي أزرق أحمر ألوان'], ['الخلفية', 'أسود صافٍ داكن OLED زجاجي'], ['الحركة', 'أنيميشن تقليل'], ['التوحيد', 'توحيد المحتوى النمط الموحد']]) out.push({ cat: 'appearance', title, text });
    for (const [title, text] of [['ترتيب صفوف الرئيسية', 'اسحب رتب'], ['إخفاء صف من الرئيسية', 'أظهر'], ['كتالوجات الإضافات', 'Stremio صفوف أفلام مسلسلات'], ['مصدر البنر', 'كتالوج'], ['اسم الصف وشكله', 'أغلفة عريض مرقم']]) out.push({ cat: 'myHome', title, text });
    return out;
  }
  /** الكمبيوتر، قبل اختيار فئة: ما يُبدَّل كثيرًا بلمسة. المفاتيح نفسها في فئاتها. */
  function quickSettings() {
    const make = (icon, title, sub, checked, change) => {
      const d = el('label', 'setting');
      d.innerHTML = glyph(icon, { solid: true });
      const t = el('div');
      t.append(el('strong', null, title), el('small', null, sub));
      const input = Object.assign(el('input', 'switch-input'), { type: 'checkbox', checked, onchange: () => { change(input.checked); renderSettings(); } });
      input.setAttribute('role', 'switch');
      d.append(t, input);
      return d;
    };
    const popups = deps.settings?.popups?.();
    const privacy = sync.localMode ? null : mySettings();
    return [
      make('moon', 'أسود صافٍ', 'الشاشة سوداء تمامًا', shellOLED(), (on) => { patchAppearance(() => ({ pureBlack: on })); applySection(root.dataset.section); }),
      make('spark', 'الحركة الكاملة', 'عمق وانتقالات', readAppearance().motion !== false, (on) => { patchAppearance(() => ({ motion: on })); applySection(root.dataset.section); }),
      popups ? make('bell', 'التنبيهات داخل التطبيق', 'لحظة وصولها', popups.enabled, (enabled) => deps.settings.setPopups({ ...deps.settings.popups(), enabled })) : null,
      privacy ? make('eye', 'الخصوصية الشاملة', 'أخفِ كل نشاطك عن الأصدقاء', privacy.privateAll === true, (on) => setMySettings({ privateAll: on })) : null,
    ].filter(Boolean);
  }
  // إضافة جديدة: كتالوجاتها تُعرض للاختيار بعد أن تنهي شاشة الإضافات رسالتها
  const onAddonInstalled = (e) => {
    void (async () => {
      const runtime = await getAddonRuntime();
      // كتالوج الأنمي لرئيسية الأنمي، والباقي للسينما: لا يُعرض مرتين
      const list = runtime.registry.list();
      const anime = catalogChoices(list, 'anime').map((c) => ({ ...c, section: 'anime' }));
      const known = new Set(anime.map((c) => c.key));
      const choices = [...anime, ...catalogChoices(list).filter((c) => !known.has(c.key))].filter((c) => c.addonKey === e.detail?.key);
      if (!choices.length || !root.isConnected) return;
      offerCatalogs({ el, glyph, openSheet, closeSheet, toast, account: sync.user?.userId ?? null, choices, onChange: () => { refreshHomeRows(); pushHomeLayout(); }, openStudio: () => openSettingsPane('myHome') });
    })().catch(() => {});
  };
  globalThis.addEventListener?.('vantara:addon-installed', onAddonInstalled);
  teardown.push(() => { globalThis.removeEventListener?.('vantara:addon-installed', onAddonInstalled); releaseLivePreview(); });
  function renderSettingsInto(pane, target, { wide = false } = {}) {
    const body = target ?? q(pane ? 'settingsPaneBody' : 'settingsBody');
    if (!body) return;
    body.replaceChildren();
    if (!target) body.classList?.remove('settings-wide');
    if (pane && !target) q('settingsPaneTitle').textContent = categoryOf(pane).title;
    const on = (id) => pane === id;
    const api = deps.settings;
    // عنوان المجموعة: كلمة لاتينية صغيرة فوق العنوان العربي، كأقسام الرئيسية
    const EYEBROWS = { 'المظهر': 'APPEARANCE', 'الحساب': 'ACCOUNT', 'الخصوصية': 'PRIVACY', 'التنبيهات': 'ALERTS', 'الترجمة': 'TRANSLATION', 'ملفات الترجمة على الجوال': 'MODELS', 'المساعدة': 'HELP', 'عن التطبيق': 'ABOUT', 'منطقة الخطر': 'DANGER', 'هوية الخادم': 'SERVER', 'الاسترداد والثقة': 'TRUST' };
    const group = (label, rows, { note, cls, scope } = {}) => {
      const cleanRows = rows.filter(Boolean);
      if (!cleanRows.length) return null;
      if (label) {
        const head = el('div', `settings-group-label${cls ? ` ${cls}-label` : ''}${EYEBROWS[label] ? '' : ' settings-sublabel'}`);
        if (EYEBROWS[label]) {
          const eb = el('span', 'settings-eyebrow', EYEBROWS[label]);
          eb.dir = 'ltr';
          head.append(eb);
        }
        head.append(el('span', 'settings-title', label));
        if (scope) head.append(scopeTag({ el, glyph }, scope, { localMode: Boolean(sync.localMode) }));
        body.append(head);
      }
      const list = el('div', `settings-list${cls ? ` ${cls}` : ''}`);
      list.append(...cleanRows);
      body.append(list);
      if (note) body.append(el('p', 'settings-note', note));
      return list;
    };
    if (!apkVersionAsked && api?.apkVersion) {
      apkVersionAsked = true;
      api
        .apkVersion()
        .then((version) => {
          apkVersion = version;
          if (version && version !== deps.version) refreshSettings();
        })
        .catch(() => {});
    }
    const row = (icon, title, sub, { value, run, tone, danger } = {}) => {
      const d = el(run ? 'button' : 'div', `setting${danger ? ' setting--danger' : ''}`);
      if (run) {
        d.type = 'button';
        d.onclick = run;
      }
      d.innerHTML = glyph(icon);
      const t = el('div');
      t.append(el('strong', null, title));
      if (sub) t.append(el('small', null, sub));
      d.append(t);
      if (value) {
        const v = el('span', `value${tone ? ` value--${tone}` : ''}`, value);
        v.dir = 'auto';
        d.append(v);
      }
      if (run) d.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev' }));
      return d;
    };
    // «طلبات الانضمام» ومعه عدد المنتظرين متى ردّ الخادم: المالك يعرف بلا أن يفتحها
    const requestsRow = (sub) => {
      const line = row('users', 'طلبات الانضمام', sub, { value: ' ', tone: 'ok', run: () => serverManageSection().openMembershipRequestsSheet({ onChange: show }) });
      const count = line.querySelector('.value');
      function show(n) { count.textContent = n ? String(n) : ''; count.hidden = !n; }
      show(0);
      void serverManageSection().pendingCount().then(show);
      return line;
    };
    const toggle = (icon, title, sub, checked, onChange) => {
      const d = el('label', 'setting');
      d.innerHTML = glyph(icon);
      const t = el('div');
      t.append(el('strong', null, title));
      if (sub) t.append(el('small', null, sub));
      const input = el('input');
      input.type = 'checkbox';
      input.className = 'switch-input';
      input.setAttribute('role', 'switch');
      input.checked = checked;
      input.onchange = () => onChange(input.checked);
      d.append(t, input);
      return d;
    };

    // الصفحة الرئيسية (settings/overview.js): بحث في كل الخيارات، ثم «المظهر» و«رئيسيتي»، ثم الفئات بحالتها الآن
    if (!pane) {
      const profile = sync.rows('profiles', (p) => p.user_id === me())[0];
      const name = profile?.display_name || sync.user?.displayName || sync.user?.username || 'حسابي';
      const health = api?.health?.();
      return renderSettingsHome(body, {
        el, glyph, wide, section: root.dataset.section, art: ownArt(myWorks()), current: wide ? SUB_OF[state.settingsWide] ?? state.settingsWide : null, categories: shownCategories(),
        me: { node: avatarNode({ avatarKey: profile?.avatar_key ?? sync.user?.avatarKey, displayName: name }, 52), name, line: sync.localMode ? 'حساب محلي على هذا الجهاز' : sync.user?.username ? `@${sync.user.username}` : 'ملفّك الشخصي', open: () => openProfile(me()) },
        lines: settingsLines(health), warn: new Set(!sync.localMode && health && health.state !== 'ok' && health.state !== 'syncing' ? ['sync'] : []),
        open: openSetting, owner: !sync.localMode && iAmOwner() ? () => void openAdminPanel() : null, index: settingsIndex,
        version: `${RELEASE.product} ${globalThis.VantaraDesktop?.version ?? (deps.version || RELEASE.version)}`,
      });
    }
    if (on('alerts') && !api) {
      body.append(el('p', 'settings-empty', 'الإشعارات تُضبط في تطبيق أندرويد وويندوز.'));
      return;
    }
    // التحميلات والتخزين: في تطبيق أندرويد الصفحة المعتمدة كاملة (storage-view.js)، وغيره مدخل التحميلات
    if (on('storage')) {
      if (storagePlugin()) {
        void downloadsUI.mountStorage(body, {
          videoDownloads: () => downloadsUI.open(),
          translationModels: () => openSettingsPane('playback'),
          extensions: () => openSettingsPane('addons'),
        });
        return;
      }
      body.append(storageHead({ el }));
      group('على جهازك', [
        row('downloads', 'التحميلات', 'الحلقات والأفلام والفصول المحمّلة', { run: () => downloadsUI.open() }),
      ], { note: 'تفاصيل المساحة وحذف المؤقت في تطبيق أندرويد.' });
      return;
    }

    // صفحات الضبط من تعريفات prefs (settings/tune.js): تحفظ وتحدّث نفسها
    if (tune.isTune(pane)) return void tune.render(body, pane, { wide });
    // «المظهر» و«رئيسيتي»: استوديو بمعاينة حية (settings/)، يحفظ ويحدّث معاينته بنفسه بلا إعادة رسم الصفحة
    if (isStudio(pane)) {
      STUDIOS[pane](body, {
        el, glyph, toast, patchAppearance, wide, section: root.dataset.section, account: sync.user?.userId ?? null, getRuntime: deps.addonRuntime ?? getAddonRuntime,
        // المظهر يغيّر الألوان فقط؛ البنية وحدها تعيد التجربة (الشريط والرئيسية)
        apply: (kind) => (kind === 'structure' ? applyExperience() : applySection(root.dataset.section)),
        works: myWorks, loadWorks: (id) => (id === 'anime' ? anime.loadHome() : id === 'cinema' ? cinema.loadHome() : loadHome()),
        onChange: () => { refreshHomeRows(); pushHomeLayout(); },
        scope: sync.localMode ? null : {
          get: () => layoutScope(sync.user?.userId ?? null),
          set: (next) => {
            const account = sync.user?.userId ?? null;
            if (!setLayoutScope(account, next)) return { ok: false };
            if (next !== 'account') return { ok: true };
            // للحساب ترتيب من جهاز آخر: يُؤخذ. وإلا فترتيب هذا الجهاز هو ترتيب الحساب
            const remote = mySettings().homeLayout;
            markJoined(account);
            const { changed } = adoptLayout(account, remote);
            if (changed) refreshHomeRows(); else if (!remote) pushHomeLayout();
            return { ok: true, adopted: changed };
          },
        },
      });
      return;
    }

    if (on('accounts')) {
      const activeServerId = sync.serverId || 'ngm-main';
      const quickList = listQuickAccounts();
      const mine = sync.rows('profiles', (p) => p.user_id === me())[0];
      const myName = mine?.display_name || sync.user?.displayName || sync.user?.username || 'حسابي';
      body.append(accountHead({ el, name: myName, handle: sync.localMode ? 'حساب محلي على هذا الجهاز' : sync.user?.username ? `@${sync.user.username}` : 'ملفّك الشخصي', avatar: avatarNode({ avatarKey: mine?.avatar_key ?? sync.user?.avatarKey, displayName: myName }, 76), server: sync.localMode ? null : getSavedServer(activeServerId)?.name ?? sync.rows('majlis_meta', (m) => m.id === 'main')[0]?.name ?? null, open: () => openProfile(me()) }));
      const isPinnedQuick = !sync.localMode && Boolean(sync.user?.userId) && quickList.some((a) => a.serverId === activeServerId && a.userId === sync.user.userId);
      // قفل الحساب وكلمة المرور والاسترداد: كانت بعد «return» هذه الصفحة فلا تُرسم أبدًا، ولا مدخل آخر لـVANTARA Trust
      const digits = sync.user?.pinDigits;
      const hasPw = Boolean(sync.user?.hasPassword);
      group('حماية الحساب والاسترداد', [
        sync.setPin
          ? row('lock', 'رمز PIN اليومي', digits ? `${digits} أرقام — يُطلب عند فتح الحساب` : 'قفل رقمي سريع عند فتح الحساب', {
              value: digits ? 'مفعّل' : 'غير مفعّل',
              tone: digits ? 'ok' : undefined,
              run: digits ? managePin : createPin,
            })
          : null,
        !sync.localMode && sync.setPassword
          ? row('shield', 'كلمة المرور', 'تحمي ملكية الحساب والأجهزة الجديدة والإجراءات الحساسة', {
              value: hasPw ? 'مفعّلة' : 'غير مفعّلة',
              tone: hasPw ? 'ok' : undefined,
              run: openPasswordSheet,
            })
          : null,
        !sync.localMode && sync.listTrust
          ? row('users', 'الاسترداد والثقة (VANTARA Trust)', 'أعضاء تثق بهم لاسترداد حسابك دون تدخل المالك', {
              run: () => openSettingsPane('trust'),
            })
          : null,
      ], { scope: 'account' });

      group('التنقل والحسابات', [
        row('switchUser', 'تبديل الحساب', sync.localMode ? 'الحسابات المحلية على هذا الجهاز' : 'حسابات الخادم أو «تبديل بين حساباتي»', { run: confirmSwitchAccount }),
        deps.openServersGate
          ? row('globe', 'واجهة الخوادم', sync.localMode ? 'انضم إلى خادم أو أنشئ خادمك' : 'بدّل الخادم أو أضف خادمًا جديدًا', {
              run: () => deps.openServersGate(),
            })
          : null,
        !sync.localMode && sync.user?.userId
          ? row(
              'heart',
              isPinnedQuick ? 'إزالة من «تبديل بين حساباتي»' : 'إضافة إلى «تبديل بين حساباتي»',
              isPinnedQuick ? 'يزيل الاختصار فقط دون المساس بالحساب' : `وصول سريع (${quickList.length}/${MAX_QUICK_SWITCH_ACCOUNTS})`,
              {
                run: () => {
                  if (isPinnedQuick) {
                    removeQuickAccount(activeServerId, sync.user.userId);
                    toast('أُزيل من التبديل السريع');
                  } else {
                    const prof = sync.rows('profiles', (p) => p.user_id === me())[0];
                    const savedSrv = getSavedServer(activeServerId);
                    const srvUrl = savedSrv?.url || sync.baseUrl || null;
                    const srvMeta = sync.rows('majlis_meta', (m) => m.id === 'main')[0];
                    const srvName = savedSrv?.name || srvMeta?.name || 'خادم VANTARA';
                    const srvAvatar = resolveServerMediaUrl(savedSrv?.avatarKey ?? srvMeta?.avatar_key ?? null, srvUrl);
                    const res = addQuickAccount({
                      serverId: activeServerId,
                      userId: sync.user.userId,
                      username: sync.user.username,
                      displayName: prof?.display_name || sync.user.displayName || sync.user.username,
                      avatarKey: resolveServerMediaUrl(prof?.avatar_key ?? sync.user.avatarKey ?? null, srvUrl),
                      serverName: srvName,
                      serverAvatarKey: srvAvatar,
                    });
                    if (!res.ok) toast(`الحد الأقصى ${MAX_QUICK_SWITCH_ACCOUNTS} حسابات سحابية`);
                    else toast('أُضيف إلى «تبديل بين حساباتي» ✓');
                  }
                  renderSettings();
                },
              },
            )
          : null,
      ], { scope: 'device' });

      if (!sync.localMode) {
        const isOwnerNow = canManageDangerZone(sync);
        group('إدارة الخادم والأجهزة', [
          isOwnerNow && sync.updateServerMeta
            ? row('server', 'إدارة الخادم', 'الاسم والصورة، الدعوات، الأعضاء، والترحيل', {
                run: () => openSettingsPane('serverManage'),
              })
            : null,
          isOwnerNow && sync.pendingMembershipRequests
            ? requestsRow('مراجعة وقبول أو رفض الأعضاء الجدد')
            : null,
        ], { scope: 'server' });
      }

      group('نسختي (VANTARA Passport)', [
        row('download', 'تصدير نسختي', 'ملف محمول عادي أو مشفّر بكلمة مرور', { run: openExportPassportSheet }),
        row('upload', 'استعادة من ملف', 'يدعم النسخ العادية والمشفّرة', { run: openRestoreSheet }),
      ]);

      group('الخروج والحذف', [
        deps.signOutAccount
          ? row('logout', 'الخروج من الحساب', sync.localMode ? 'العودة إلى الحسابات المحلية' : 'العودة إلى حسابات هذا الخادم', {
              run: () => deps.signOutAccount(),
            })
          : null,
        !sync.localMode && deps.exitServer
          ? row('logout', 'الخروج من الخادم', 'العودة للترحيب مع بقاء الخادم محفوظًا', {
              run: () => doubleConfirm({
                title: 'الخروج من الخادم؟',
                text: 'ستعود إلى شاشة الترحيب، وسيبقى الخادم واعتماد جهازك محفوظَين.',
                step1Label: 'متابعة الخروج',
                finalTitle: 'تأكيد الخروج من الخادم',
                finalText: 'سيُغلق مسارك الحالي وتعود لشاشة الترحيب دون حذف بياناتك.',
                finalLabel: 'اخرج الآن',
                run: () => deps.exitServer(),
              }),
            })
          : null,
        !sync.localMode && sync.deleteAccount
          ? row('trash', 'حذف الحساب نهائيًا', 'يمسح الحساب من الخادم بعد مهلة 10 ثوانٍ للتراجع', { danger: true, run: confirmDeleteAccount })
          : null,
      ]);
      return;
    }

    // صفحة «إدارة الخادم» المستقلة (خارج الأوراق المزدحمة)
    if (on('serverManage')) {
      if (sync.localMode || !canManageDangerZone(sync)) {
        body.append(el('p', 'settings-empty', 'إدارة الخادم متاحة لمالك الخادم النشط فقط.'));
        return;
      }
      const activeServerId = sync.serverId || 'ngm-main';
      const savedSrv = getSavedServer(activeServerId);
      const srvUrl = (savedSrv?.url || sync.baseUrl || '').replace(/\/+$/, '');
      const meta = sync.rows('majlis_meta', (m) => m.id === 'main')[0];
      // هوية الخادم أولًا (لقطة الخادم)، ثم المجلس لخادم قديم لم تُفصل فيه الهويتان
      const currentName = savedSrv?.name || meta?.name || 'خادم VANTARA';
      const currentAvatar = resolveServerMediaUrl(savedSrv?.avatarKey ?? meta?.avatar_key ?? null, srvUrl);
      let currentPolicy = ['invite_auto', 'closed'].includes(savedSrv?.joinPolicy) ? savedSrv.joinPolicy : 'owner_only';
      let chosenAvatarFile = null;
      let previewObjUrl = null;

      const idHead = el('div', 'settings-group-label');
      const idEb = el('span', 'settings-eyebrow', 'SERVER');
      idEb.dir = 'ltr';
      idHead.append(idEb, el('span', 'settings-title', 'هوية الخادم'), scopeTag({ el, glyph }, 'server'));
      body.append(idHead);

      const idBox = el('div', 'vs-sheet');
      const avatarRow = el('div', 'vs-avatar-row');
      const avPick = el('button', 'vs-avatar-pick');
      avPick.type = 'button';
      avPick.setAttribute('aria-label', 'تغيير صورة الخادم');
      const renderSrvPic = (src, label) => {
        avPick.replaceChildren();
        if (src) {
          const im = el('img');
          im.src = src;
          im.alt = '';
          im.onerror = () => { avPick.textContent = [...String(label)][0] || 'V'; };
          avPick.append(im);
        } else {
          avPick.append(el('span', 'vs-avatar-ch', [...String(label)][0] || 'V'));
        }
        const cam = el('span', 'vs-avatar-cam');
        cam.innerHTML = glyph('camera');
        avPick.append(cam);
      };
      renderSrvPic(currentAvatar, currentName);

      const avInput = el('input');
      avInput.type = 'file';
      avInput.accept = 'image/*';
      avInput.hidden = true;
      avPick.onclick = () => avInput.click();
      avInput.onchange = () => {
        const f = avInput.files?.[0];
        if (!f) return;
        chosenAvatarFile = f;
        if (previewObjUrl) URL.revokeObjectURL(previewObjUrl);
        previewObjUrl = URL.createObjectURL(f);
        renderSrvPic(previewObjUrl, nameInput.value || currentName);
      };

      const nameWrap = el('label', 'vs-avatar-fields');
      nameWrap.append(el('span', 'field-label', 'اسم الخادم'));
      const nameInput = el('input', 'vs-field-input');
      nameInput.maxLength = 40;
      nameInput.dir = 'auto';
      nameInput.value = currentName;
      nameInput.placeholder = 'اكتب اسم الخادم';
      nameWrap.append(nameInput);
      avatarRow.append(avPick, avInput, nameWrap);

      const policyWrap = el('div', 'vs-avatar-fields');
      policyWrap.append(el('span', 'field-label', 'سياسة انضمام الأعضاء'));
      const seg = el('div', 'vs-seg');
      seg.setAttribute('role', 'radiogroup');
      const optOwner = el('button', null, 'بموافقة المالك');
      const optAuto = el('button', null, 'الرابط يكفي');
      // «مقفول»: لا انضمام جديد، والأعضاء الحاليون كما هم
      const optClosed = el('button', null, 'مقفول');
      optOwner.type = 'button';
      optAuto.type = 'button';
      optClosed.type = 'button';
      const syncSeg = () => {
        optOwner.setAttribute('aria-pressed', String(currentPolicy === 'owner_only'));
        optAuto.setAttribute('aria-pressed', String(currentPolicy === 'invite_auto'));
        optClosed.setAttribute('aria-pressed', String(currentPolicy === 'closed'));
        policyNote.textContent = {
          owner_only: 'كل طلب انضمام ينتظر موافقتك، ولو معه رابط دعوة.',
          invite_auto: 'من معه رابط دعوة صالح يدخل مباشرة. غيره، ومن أوقفته أو أزلته، ينتظر موافقتك.',
          closed: 'لا ينضم أحد جديد. الأعضاء الحاليون كما هم.',
        }[currentPolicy];
      };
      // يُحفظ بالضغطة نفسها: كان ينتظر «حفظ التعديلات»، فمن اختار «مقفول» وخرج ظنّ خادمه مقفولًا وهو مفتوح
      const pickPolicy = async (next) => {
        if (next === currentPolicy) return;
        const before = currentPolicy;
        currentPolicy = next;
        syncSeg();
        for (const b of seg.children) b.disabled = true;
        const out = await settle(sync.updateServerMeta({ joinPolicy: next }));
        for (const b of seg.children) b.disabled = false;
        if (out.ok) saveServer({ id: activeServerId, url: srvUrl, joinPolicy: next });
        else { currentPolicy = before; syncSeg(); }
        toast(out.ok ? 'حُفظت سياسة الانضمام ✓' : out.status === 404 ? 'تغيير سياسة الانضمام يحتاج تحديث الخادم' : manageError(out, 'تعذّر حفظ سياسة الانضمام'));
      };
      optOwner.onclick = () => void pickPolicy('owner_only');
      optAuto.onclick = () => void pickPolicy('invite_auto');
      optClosed.onclick = () => void pickPolicy('closed');
      seg.append(optOwner, optAuto, optClosed);
      const policyNote = el('p', 'settings-note vs-policy-note');
      policyWrap.append(seg, policyNote);
      syncSeg();

      const saveBtn = el('button', 'btn btn-primary btn-block', 'حفظ الاسم والصورة');
      saveBtn.type = 'button';
      saveBtn.onclick = async () => {
        const cleanName = nameInput.value.trim();
        if (!cleanName) { toast('اكتب اسمًا للخادم'); return; }
        saveBtn.disabled = true;
        saveBtn.textContent = 'جارٍ الحفظ…';
        try {
          let uploadedAvatar;
          let uploadedHash;
          if (chosenAvatarFile) {
            const prepared = await prepareRoomAvatar(chosenAvatarFile);
            const up = await sync.uploadMedia(prepared).catch((error) => ({ status: error?.status }));
            if (!up?.url) {
              const st = up?.status;
              if (st === 413) throw new Error('حجم الصورة أكبر من الحد المسموح');
              if (st === 415) throw new Error('صيغة الصورة غير مدعومة');
              throw new Error('تعذّر رفع صورة الخادم');
            }
            uploadedAvatar = up.url;
            uploadedHash = up.hash;
          }
          const out = await settle(sync.updateServerMeta({
            name: cleanName,
            ...(uploadedAvatar !== undefined ? { avatarKey: uploadedAvatar } : {}),
          }));
          const finalAvatarKey = out.data?.avatarKey ?? uploadedAvatar ?? savedSrv?.avatarKey ?? null;
          if (!out.ok) {
            if (out.status !== 404) throw new Error(manageError(out, 'تعذّر حفظ الاسم والصورة. حاول مجددًا'));
            // خادم قديم قبل نشر /v1/server/meta: نحدّث هوية المجلس عبر المزامنة ثم ندفع فورًا بـsync.push
            sync.enqueue('majlis.meta', {
              name: cleanName,
              ...(uploadedHash ? { avatarKey: uploadedHash } : {}),
            });
            await sync.push({ force: true }).catch(() => {});
          }
          const resolvedAv = resolveServerMediaUrl(finalAvatarKey, srvUrl);
          saveServer({
            id: activeServerId,
            url: srvUrl,
            name: cleanName,
            avatarKey: resolvedAv,
            joinPolicy: currentPolicy,
            membershipStatus: 'ACTIVE',
          });
          chosenAvatarFile = null;
          if (previewObjUrl) { URL.revokeObjectURL(previewObjUrl); previewObjUrl = null; }
          toast('حُفظ اسم الخادم وصورته ✓');
          void sync.pull();
        } catch (err) {
          // رسائل المتصفح الإنجليزية («Failed to fetch») لا تُعرض
          toast(/[\u0600-\u06FF]/.test(err?.message ?? '') ? err.message : 'تعذّر حفظ الاسم والصورة. حاول مجددًا');
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = 'حفظ الاسم والصورة';
        }
      };

      idBox.append(avatarRow, policyWrap, saveBtn);
      body.append(idBox);

      const membersCount = sync.rows('accounts', (a) => a.user_id !== me() && a.lifecycle === 'ACTIVE').length;
      group('الدعوات والانضمام', [
        row('share', 'روابط الدعوة والمشاركة', 'إنشاء ونسخ وإلغاء روابط الدعوة', { run: () => serverManageSection().openServerInvitesSheet() }),
        sync.pendingMembershipRequests
          ? requestsRow('قبول أو رفض الأعضاء المنتظرين')
          : null,
      ]);

      group('الأعضاء والملكية', [
        // قائمة واحدة للأعضاء وكل إجراءاتهم: كانتا شاشتين بنصّين متعارضين عن الحذف
        row('users', 'أعضاء الخادم', 'الأجهزة والإيقاف واستعادة الرمز والأرشفة والحذف', { value: String(membersCount), run: () => void openAdminPanel() }),
        // اقتراح لا شرط (قرار المالك): بلا كلمة مرور يدير الخادم أي جهاز دخل حسابك
        sync.user?.hasPassword ? null : row('shield', 'احمِ ملكيتك بكلمة مرور', 'اختياري. تُكتب مرة واحدة على كل جهاز جديد', { run: openPasswordSheet }),
      ]);

      // الخادم الشخصي يُحدَّث من هنا (الأصلي ينشره CI): screens/server-update.js
      if (savedSrv?.url && /^https:\/\/vantara-sync-[a-z0-9]+\./.test(savedSrv.url)) {
        group('تحديث الخادم', [
          row('refresh', 'تحديث الخادم', 'آخر الإصلاحات بلا توقف ولا مساس بالبيانات', {
            run: () => void import('../screens/server-update.js').then((m) => m.openServerUpdate({ server: savedSrv, onUpdated: () => toast('تحدّث خادمك ✓') })),
          }),
        ]);
      }

      if (deps.migrateServer) {
        group('ترحيل الخادم', [
          row('server', 'ترحيل الخادم إلى خادم جديد', 'ينشئ خادمًا جديدًا وينسخ بياناتك مع إشعار الأعضاء بالعنوان الجديد', {
            run: () => doubleConfirm({
              title: 'ترحيل الخادم إلى خادم جديد؟',
              text: 'سيُحفظ لك ملف «نسختي» أولًا ثم يُفتح معالج إنشاء خادم جديد ويُبلّغ أعضاؤك بالعنوان الجديد دون حذف الخادم القديم.',
              step1Label: 'متابعة الترحيل',
              finalTitle: 'بدء الترحيل الآن',
              finalText: 'تأكّد من جاهزية حساب Cloudflare قبل البدء بنقل الخادم.',
              finalLabel: 'ابدأ الترحيل',
              run: () => deps.migrateServer(),
            }),
          }),
        ], { note: 'يبقى الخادم القديم يعمل حتى ينتقل أعضاؤك ونسختك بالكامل.' });
      }
      return;
    }

    // صفحة «الاسترداد والثقة (VANTARA Trust)» المستقلة
    if (on('trust')) {
      if (sync.localMode || !sync.listTrust) {
        body.append(el('p', 'settings-empty', 'نظام الثقة متاح داخل الخوادم السحابية فقط.'));
        return;
      }
      body.append(el('p', 'settings-note', 'اختر أعضاء تثق بهم لإصدار رمز استرداد لمرة واحدة إذا فقدت كلمة المرور أو الـPIN. مالك الخادم لا يملك استردادًا تلقائيًا إلا إن منحته الثقة بنفسك.'));
      const host = el('div');
      host.append(el('p', 'vs-empty', 'نجلب علاقات الثقة…'));
      body.append(host);

      const renderTrust = async () => {
        let data = null;
        try {
          data = await sync.listTrust();
        } catch (err) {
          host.replaceChildren();
          const msg = err?.status === 404
            ? 'هذا الخادم يعمل على نسخة قديمة لا تدعم نظام الاسترداد والثقة (VANTARA Trust) بعد. سيعمل تلقائيًا بعد تحديث الخادم أو على أي خادم شخصي جديد.'
            : 'تعذّر جلب علاقات الثقة — تحقّق من الاتصال بالخادم.';
          host.append(el('p', 'vs-empty', msg));
          return;
        }
        host.replaceChildren();
        const trustedIds = new Set((data?.trustedByMe ?? []).map((x) => x.userId));
        const allPeers = sync.rows('accounts', (a) => a.user_id !== me() && a.lifecycle === 'ACTIVE');

        // 1) الأعضاء الذين أثق بهم
        const h1 = el('div', 'settings-group-label settings-sublabel');
        h1.append(el('span', 'settings-title', 'الأعضاء الذين أثق بهم'));
        host.append(h1);
        const list1 = el('div', 'vs-list');
        if (!allPeers.length) {
          list1.append(el('p', 'vs-empty', 'لا يوجد أعضاء آخرون في هذا الخادم بعد.'));
        } else {
          for (const peer of allPeers) {
            const prof = sync.rows('profiles', (p) => p.user_id === peer.user_id)[0];
            const peerName = prof?.display_name || peer.username;
            const isTrusted = trustedIds.has(peer.user_id);
            const item = el('div', 'vs-row');
            const copy = el('div', 'vs-row-copy');
            copy.append(
              el('strong', null, peerName),
              el('small', null, isTrusted ? `@${peer.username} · موثوق للاسترداد` : `@${peer.username}`),
            );
            const actBtn = el('button', `vs-pill-btn${isTrusted ? ' vs-pill-btn--danger' : ' vs-pill-btn--primary'}`, isTrusted ? 'إلغاء الثقة' : 'منح الثقة');
            actBtn.type = 'button';
            actBtn.onclick = async () => {
              if (isTrusted) {
                doubleConfirm({
                  title: `إلغاء الثقة عن ${peerName}؟`,
                  text: 'لن يتمكن من إصدار رموز استرداد لحسابك، وسيُبطل أي رمز معلق فورًا.',
                  step1Label: 'متابعة',
                  finalTitle: 'تأكيد إلغاء الثقة',
                  finalText: `سيُزال ${peerName} من قائمة الموثوقين لديك.`,
                  finalLabel: 'إلغاء الثقة',
                  run: async () => {
                    const r = await sync.removeTrustedMember(peer.user_id);
                    toast(r?.ok ? `أُلغيت الثقة عن ${peerName}` : 'تعذّر إلغاء الثقة حاليًا');
                  },
                  onDone: () => void renderTrust(),
                });
                return;
              }
              actBtn.disabled = true;
              let out = await sync.addTrustedMember({ trustedUserId: peer.user_id });
              if (!out.ok && (out.status === 401 || out.status === 403)) {
                const proof = await promptAuthProof('تأكيد الهوية', `أكّد هويتك لمنح ${peerName} صلاحية الاسترداد`);
                if (!proof) { actBtn.disabled = false; return; }
                out = await sync.addTrustedMember({ trustedUserId: peer.user_id, ...proof });
              }
              if (!out.ok) {
                actBtn.disabled = false;
                if (out.status === 404) toast('هذا الخادم لا يدعم نظام الثقة بعد');
                else if (out.status === 429) toast('تم قفل المحاولات مؤقتًا — حاول لاحقًا');
                else if (out.status === 401 || out.status === 403) toast('كلمة المرور أو رمز الـPIN غير صحيح');
                else toast('تعذّر حفظ الثقة — تحقّق من الاتصال');
                return;
              }
              toast(`أُضيف ${peerName} كعضو موثوق ✓`);
              await renderTrust();
            };
            item.append(avatarNode({ avatarKey: prof?.avatar_key, displayName: peerName }, 40), copy, actBtn);
            list1.append(item);
          }
        }
        host.append(list1);

        // 2) الأعضاء الذين يثقون بي
        const h2 = el('div', 'settings-group-label settings-sublabel');
        h2.append(el('span', 'settings-title', 'الأعضاء الذين يثقون بي'));
        host.append(h2);
        const list2 = el('div', 'vs-list');
        const trustingMe = data?.trustingMe ?? [];
        if (!trustingMe.length) {
          list2.append(el('p', 'vs-empty', 'لم يمنحك أي عضو صلاحية الاسترداد بعد.'));
        } else {
          for (const friend of trustingMe) {
            const prof = sync.rows('profiles', (p) => p.user_id === friend.userId)[0];
            const item = el('div', 'vs-row');
            const copy = el('div', 'vs-row-copy');
            copy.append(
              el('strong', null, friend.displayName),
              el('small', null, 'إصدار رمز استرداد لمرة واحدة (15 دقيقة)'),
            );
            const issueBtn = el('button', 'vs-pill-btn vs-pill-btn--primary', 'إصدار رمز');
            issueBtn.type = 'button';
            issueBtn.onclick = async () => {
              issueBtn.disabled = true;
              let out = await sync.issueTrustCode({ ownerUserId: friend.userId });
              if (!out.ok && (out.status === 401 || out.status === 403)) {
                const proof = await promptAuthProof('تأكيد الهوية', `أكّد هويتك لإصدار رمز استرداد لـ ${friend.displayName}`);
                if (!proof) { issueBtn.disabled = false; return; }
                out = await sync.issueTrustCode({ ownerUserId: friend.userId, ...proof });
              }
              issueBtn.disabled = false;
              if (!out.ok || !out.data?.code) {
                if (out.status === 404) toast('هذا الخادم لا يدعم نظام الثقة بعد');
                else if (out.status === 429) toast('تم قفل المحاولات مؤقتًا — حاول لاحقًا');
                else toast('تعذّر إصدار الرمز — تحقّق من هويتك');
                return;
              }
              openSheet((sbody) => {
                const sw = el('div', 'vs-sheet');
                const sh = el('div', 'vs-head');
                sh.append(
                  el('span', 'vs-badge vs-badge--ok', 'صالح لمدة 15 دقيقة · لمرة واحدة'),
                  el('h3', null, `رمز استرداد ${friend.displayName}`),
                  el('p', null, 'أرسل هذا الرمز لصديقك عبر قناة موثوقة ليستعيد حسابه.'),
                );
                const card = el('div', 'vs-code-card vs-code-card--lg');
                card.append(el('code', null, out.data.code));
                const copyBtn = el('button', 'btn btn-primary btn-block', 'نسخ الرمز');
                copyBtn.type = 'button';
                copyBtn.onclick = async () => {
                  try { await navigator.clipboard.writeText(out.data.code); toast('نُسخ الرمز ✓'); }
                  catch { toast(out.data.code); }
                };
                sw.append(sh, card, copyBtn);
                sbody.append(sw);
              });
            };
            item.append(avatarNode({ avatarKey: prof?.avatar_key, displayName: friend.displayName }, 40), copy, issueBtn);
            list2.append(item);
          }
        }
        host.append(list2);
      };
      void renderTrust();
      return;
    }

    // الخصوصية (قرار المالك، 4 ديسمبر 2026): بطاقة أمان فخمة أعلى الصفحة. المحلي: «أضف PIN» فقط.
    // الخادم: «أضف كلمة مرور» و«أضف PIN»، وتحذير صريح متى كان الحساب بلا رمز أمان (لا إجبار).
    if (on('privacy') && sync.setPin) {
      const pinOn = Boolean(sync.user?.pinDigits);
      const pwOn = Boolean(sync.user?.hasPassword);
      const server = !sync.localMode && sync.setPassword;
      const bare = server ? !pinOn && !pwOn : !pinOn;
      const card = el('div', `sec-card${bare ? ' sec-card--bare' : ''}`);
      const head = el('div', 'sec-card__head');
      head.innerHTML = glyph(bare ? 'shield' : 'lock');
      const words = el('div');
      words.append(el('strong', null, bare ? 'حسابك بلا رمز أمان!' : 'حسابك محمي'));
      words.append(el('small', null, bare
        ? (server ? 'أي جهاز معتمد يفتح حسابك بلا سؤال. أضف كلمة مرور للأجهزة الجديدة، وPIN لكل دخول.' : 'أي شخص يمسك جهازك يفتح حسابك. أضف PIN يُطلب عند كل دخول.')
        : [pwOn ? 'كلمة المرور مفعّلة' : null, pinOn ? `PIN من ${sync.user.pinDigits} أرقام` : null].filter(Boolean).join(' · ')));
      head.append(words);
      card.append(head);
      const acts = el('div', 'sec-card__acts');
      const act = (label, run, primary) => { const b = el('button', `sec-card__btn${primary ? ' is-primary' : ''}`, label); b.type = 'button'; b.onclick = run; acts.append(b); };
      if (server) act(pwOn ? 'كلمة المرور' : 'أضف كلمة مرور', openPasswordSheet, !pwOn);
      act(pinOn ? 'إدارة PIN' : 'أضف PIN', pinOn ? managePin : createPin, !pinOn);
      card.append(acts);
      body.append(card);
    }
    const privacy = mySettings();
    const allPrivate = privacy.privateAll === true;
    if (on('privacy') && !sync.localMode) {
      const mine = sync.rows('profiles', (p) => p.user_id === me())[0];
      const shownName = mine?.display_name || sync.user?.displayName || sync.user?.username || 'أنت';
      body.append(friendMirror({ el, privacy, name: shownName, avatar: avatarNode({ avatarKey: mine?.avatar_key ?? sync.user?.avatarKey, displayName: shownName }, 52), mine: mirrorOf({ views: myViews(), library: sync.rows('library', (r) => r.user_id === me() && !r.removed), collections: sync.rows('collections', (r) => r.user_id === me()), works: sync.rows('works') }) }));
    }
    // الحضور صف واحد للحساب كله: جهاز مُطفأ لا يرسل شيئًا، فلا يمسح ما يرسله جهازك الآخر (lib/device-presence.js)
    if (on('privacy') && !sync.localMode) group('نشاطك من هنا', [
      toggle('activity', 'شارك نشاطي من هذا الجهاز', devicePresenceOn() ? 'أصدقاؤك يرون أنك متصل وما تتابعه حين تستعمل هذا الجهاز' : 'لا يظهر اتصالك ولا ما تتابعه من هذا الجهاز. أجهزتك الأخرى كما هي', devicePresenceOn(), (next) => {
        if (!setDevicePresence(next)) toast('الجهاز رفض الحفظ، فلم يتغيّر شيء.');
        globalThis.dispatchEvent?.(new CustomEvent('vantara:discord'));
        renderSettings();
      }),
    ], { scope: 'device' });
    // Discord (lib/discord-presence.js): يظهر حيث يعمل فقط، وبعد تسجيل رقم التطبيق
    if (on('privacy') && discordAvailable()) {
      const prefs = readDiscord();
      const save = (change) => { if (!writeDiscord(change)) toast('الجهاز رفض الحفظ، فلم يتغيّر شيء.'); globalThis.dispatchEvent?.(new CustomEvent('vantara:discord')); renderSettings(); };
      group('Discord', [
        toggle('activity', 'اعرض نشاطي على Discord', prefs.on ? 'ما تشاهده أو تقرؤه الآن يظهر في ملفك، لكل من يرى ملفك هناك' : 'لا يُرسل شيء إلى Discord', prefs.on, (on) => save({ on })),
        prefs.on ? toggle('eye', 'مع اسم العمل وغلافه', prefs.titles ? 'الاسم والحلقة أو الفصل' : 'يظهر أنك في فانتارا فقط، بلا اسم', prefs.titles, (titles) => save({ titles })) : null,
      ], { scope: 'device', note: 'يحتاج تطبيق Discord مفتوحًا على هذا الجهاز. «الخصوصية الشاملة» و«شارك نشاطي من هذا الجهاز» يوقفانه أيضًا.' });
    }
    if (on('privacy') && !sync.localMode) group(
      'ما يراه أصدقاؤك',
      [
        toggle(
          'lock',
          'الخصوصية الشاملة',
          allPrivate
            ? 'كل نشاطك وقوائمك ومكتبتك وإحصائياتك مخفية عن الأصدقاء؛ خياراتك السابقة محفوظة وتعود عند إيقافه'
            : 'إخفاء كل نشاطك وقوائمك ومكتبتك عن الأصدقاء بزر واحد مع حفظ اختياراتك السابقة',
          allPrivate,
          (on) => {
            setMySettings({ privateAll: on });
            renderSettings();
          },
        ),
        ...(!allPrivate ? [
          toggle('heart', 'إظهار المفضلة', privacy.shareFavorites === false ? 'مفضلتك لك وحدك' : 'تظهر في ملفّك عند أصدقائك', privacy.shareFavorites !== false, (on) => {
            setMySettings({ shareFavorites: on });
            renderSettings();
          }),
          toggle('clock', 'إظهار القراءة والمشاهدة لاحقًا', privacy.shareReadLater === false ? 'قائمة لاحقًا لك وحدك' : 'تظهر في ملفّك عند أصدقائك', privacy.shareReadLater !== false, (on) => {
            setMySettings({ shareReadLater: on });
            renderSettings();
          }),
          toggle('library', 'إظهار المكتبة', privacy.shareLibrary === false ? 'مكتبتك لك وحدك' : 'الأعمال التي تتابعها تظهر في ملفّك', privacy.shareLibrary !== false, (on) => {
            setMySettings({ shareLibrary: on });
            renderSettings();
          }),
          toggle('layers', 'إظهار المجموعات الشخصية', privacy.shareCollections === false ? 'مجموعاتك لك وحدك' : 'المجموعات الشخصية تظهر للأصدقاء', privacy.shareCollections !== false, (on) => {
            setMySettings({ shareCollections: on });
            renderSettings();
          }),
          toggle('star', 'إظهار أفضل 5', privacy.shareTop === false ? 'قائمة أفضل 5 لك وحدك' : 'تظهر في أعلى ملفّك عند أصدقائك', privacy.shareTop !== false, (on) => {
            setMySettings({ shareTop: on });
            renderSettings();
          }),
          toggle('activity', 'إظهار نشاطي وتقييماتي', privacy.shareActivity === false ? 'نشاطك وتقييماتك لك وحدك' : 'نشاطك وتقييماتك تظهر للأصدقاء', privacy.shareActivity !== false, (on) => {
            setMySettings({ shareActivity: on });
            renderSettings();
          }),
          toggle('activity', 'إحصائيات المتابعة', 'مدتك وتقدّمك في صفحة العمل', privacy.shareInsights === true, (on) => {
            setMySettings({ shareInsights: on });
            renderSettings();
          }),
          ...(privacy.shareInsights === true ? [
            toggle('clock', 'إظهار مدة المتابعة', null, privacy.shareInsightTime !== false, (on) => {
              setMySettings({ shareInsightTime: on }); renderSettings();
            }),
            toggle('check', 'إظهار التقدم', 'الفصول والحلقات المكتملة', privacy.shareInsightProgress !== false, (on) => {
              setMySettings({ shareInsightProgress: on }); renderSettings();
            }),
          ] : []),
          toggle(
            'eye',
            'عرض ماذا أشاهد الآن',
            privacy.shareCurrent === false
              ? `يشوفون «يقرأ» أو «يشاهد» بدون العمل${privacy.showRecentViews === false ? '' : '، وآخر مشاهداتك توصلهم بعد ساعة'}`
              : 'العمل اللي تقرأه أو تشاهده الحين',
            privacy.shareCurrent !== false,
            (on) => {
              setMySettings({ shareCurrent: on });
              renderSettings();
            },
          ),
          toggle(
            'clock',
            'إظهار آخر المشاهدات في ملفي',
            privacy.showRecentViews === false
              ? 'سجلّك لك وحدك؛ يُسحب من أجهزة الأصدقاء بعد مزامنتها'
              : 'تظهر في ملفّك عند أصدقائك',
            privacy.showRecentViews !== false,
            async (on) => {
              try {
                if (!(await sync.privacyCapability()).recentViewsRevocable) throw new Error('privacy_not_ready');
                setMySettings({ showRecentViews: on });
                renderSettings();
              } catch {
                toast('حماية السجل تنتظر تحديث الخادم؛ حاول بعد قليل');
                renderSettings();
              }
            },
          ),
          toggle(
            'check',
            'إظهار إنهاء الفصول والحلقات',
            privacy.shareCompletions === false ? 'ما يوصلهم «خلّص الفصل»، وتقدّمك محفوظ لك' : '«خلّص الفصل 72» و«أنهى الحلقة 8»',
            privacy.shareCompletions !== false,
            (on) => {
              setMySettings({ shareCompletions: on });
              renderSettings();
            },
          ),
        ] : []),
      ],
      { scope: 'account', note: allPrivate
        ? 'الخصوصية الشاملة مفعّلة: لا يرسل الخادم بياناتك الخاصة للأصدقاء وتُسحب من أجهزتهم عند مزامنتها، بينما يبقى تقدمك ومزامنتك بين أجهزتك كما هي.'
        : privacy.showRecentViews === false
          ? 'آخر المشاهدات مخفية عن الأصدقاء؛ وكل خيار خصوصية يُطبّق من الخادم ويُسحب من أجهزة الأصدقاء عند مزامنتها.'
          : 'لو أخفيت العمل، عندك ساعة تحذفه من «آخر المشاهدات» قبل ما يوصلهم.' },
    );
    if (on('privacy') && !sync.localMode) group('ما تراه أنت', [
      row('activity', 'نشاط أصدقائك في القراءة', 'في «آخر ما صار». يخصّك وحدك', {
        value: privacy.feedReading === 'hide' ? 'إخفاء لدي' : 'إظهار لدي',
        run: () => {
          setMySettings({ feedReading: privacy.feedReading === 'hide' ? 'show' : 'hide' });
          renderSettings();
        },
      }),
    ], { scope: 'account' });

    if (api) {
      const popups = api.popups();
      const phone = api.phone?.() ?? null;
      const setKind = (kind, on) => {
        const cur = api.popups();
        api.setPopups({ ...cur, kinds: { ...cur.kinds, [kind]: on } });
        renderSettings();
      };
      const others = Object.keys(api.labels).filter((k) => k !== 'MESSAGE' && k !== 'NEW_UNIT');
      const othersOn = others.filter((k) => popups.kinds[k] !== false).length;
      if (on('alerts')) body.append(alertsHead({ el, popups, phone: Boolean(phone?.native && !sync.localMode), pic: ownArt(myWorks())('anime', 'wide') }));
      if (on('alerts')) group(
        'ما يصلك',
        [
          phone?.native && !sync.localMode
            ? toggle('bell', 'إشعارات الجوال', 'تجيك والتطبيق مقفل، خلال ربع ساعة تقريبًا', popups.phone, (next) => {
              api.setPopups({ ...api.popups(), phone: next });
              if (next) void phone.requestPermission();
              renderSettings();
            })
            : null,
          phone?.native && !sync.localMode && popups.phone
            ? toggle('lock', 'المحتوى على شاشة القفل', 'مطفأ: يظهر «رسالة جديدة» بلا اسم ولا نص', popups.lockPreview, (next) => {
              api.setPopups({ ...api.popups(), lockPreview: next });
              renderSettings();
            })
            : null,
          toggle('spark', 'التنبيهات داخل التطبيق', 'منبثقة لحظة وصولها والتطبيق مفتوح', popups.enabled, (enabled) => {
            api.setPopups({ ...api.popups(), enabled });
            renderSettings();
          }),
          !sync.localMode
            ? toggle('send', 'رسائل المجلس', 'لما أحد يكتب في المجلس', popups.kinds.MESSAGE !== false, (v) => setKind('MESSAGE', v))
            : null,
          toggle('book', 'جديد المفضلة', 'فصل أو حلقة جديدة لعمل في مفضلتك', popups.kinds.NEW_UNIT !== false, (v) => setKind('NEW_UNIT', v)),
          !sync.localMode
            ? row('sliders', 'باقي الأنواع', 'الترشيحات والدعوات والتفاعلات', { value: othersOn === others.length ? 'الكل' : `${othersOn} من ${others.length}`, run: openPopupKinds })
            : null,
        ],
        { scope: 'account', note: sync.localMode ? 'تنبيهات محلية داخل التطبيق فقط على هذا الجهاز.' : 'اللي تطفيه ما يوصلك منبثقًا ولا على الجوال، ويبقى في صفحة الإشعارات.' },
      );
      if (on('alerts') && phone?.native && !sync.localMode) group('على هذا الجوال', [row('settings', 'الصوت والاهتزاز', 'من إعدادات الجوال، لكل نوع وحده', { run: () => phone.openSettings() })], { scope: 'device' });
      // الـPWA بلا ترجمة مانجا (قرار المالك): لا إعداد يفعّلها، فلا زرّ في أي مكان
      if (on('playback') && supports('translation')) {
        if (!translationLocked()) body.append(translationHead({ el, on: readTranslateSettings().enabled, pic: ownArt(myWorks())('manga', 'wide') }));
        renderTranslationSettings(group, row, toggle);
      }
    }

    if (on('playback') && !(api && supports('translation'))) {
      body.append(el('p', 'settings-empty', 'لا خيارات للتشغيل أو الترجمة على هذه المنصة بعد. جودة التشغيل والسيرفر تُختار من المشغّل نفسه.'));
    }
    // الويب وحده: المحتوى لا يمر عبر خادم فانتارا (قرار المالك 20 نوفمبر). جسر المستخدم في حسابه، أو مباشر
    if (on('advanced') && currentPlatform() === 'pwa') {
      const bridge = bridgeConfig();
      group('قراءة المصادر في الويب', [
        row('server', 'جسرك الخاص', bridge ? 'مضبوط: المصادر تُقرأ عبر حسابك على Cloudflare' : 'غير مضبوط: المصادر التي تسمح تُقرأ مباشرة، وغيرها يحتاجه', { value: bridge ? hostOf(bridge.url) : null, run: openBridgeSheet }),
      ], { scope: 'device', note: 'الجوال وويندوز لا يحتاجانه: يقرآن من جهازك مباشرة.' });
    }
    if (on('advanced') && diagnosticsUi.available()) group('أدوات Debug', [
      toggle('activity', 'إظهار التشخيصات', 'أدوات الفحص على هذا الجهاز فقط', diagnosticsUi.visible(), async visible => {
        await diagnosticsUi.setVisible(visible);
        renderSettings();
      }),
    ], { scope: 'device' });

    if (on('advanced') && iAmOwner()) {
      const labels = { hybrid: 'هجين مخفّض', 'manga-local': 'مانجا محلية', exclusive: 'محلي حصري' };
      const changeMode = async mode => {
        if (collectorBusy || collectorMode === mode || (mode === 'exclusive' && !diagnosticsUi.available())) return;
        if (mode !== 'hybrid' && !latestMigrationReady) { toast('لم تكتمل هجرة آخر التحديثات على هذا الجهاز؛ لا توقف المجمّعات الآن'); return; }
        collectorBusy = true;
        try {
          const result = await sync.adminCall('collector-policy', { mode });
          if (!result?.ok || !applyCollectorPolicy(result.data)) { toast('تعذّر تأكيد وضع الخادم؛ لم يُعرض كتغيير ناجح'); return; }
          toast('تم تأكيد وضع الخادم: ' + labels[collectorMode]);
        } catch { toast('تعذّر الاتصال بالخادم'); }
        finally { collectorBusy = false; refreshSettings(); }
      };
      const confirmMode = mode => openSheet(body => {
        body.append(el('h3', null, '94% انخفاض — ' + labels[mode]), el('p', null, 'هذا يغيّر مجمّعات الخادم المشترك لجميع الحسابات. السجل التاريخي والخيطان والمزامنة يبقون. في الوضع الحصري قد تنقص تغطية الأنمي والسينما.'));
        const actions = el('div', 'sheet-actions');
        const no = el('button', 'btn btn-secondary', 'إلغاء'); no.type = 'button'; no.onclick = closeSheet;
        const yes = el('button', 'btn btn-primary', 'تأكيد'); yes.type = 'button';
        yes.onclick = async () => { yes.disabled = true; closeSheet(); await changeMode(mode); };
        actions.append(no, yes); body.append(actions);
      });
      const showCollectorEvidence = () => openSheet(body => {
        body.append(el('h3', null, 'تشخيص 94% انخفاض'));
        const results = el('div'); results.append(el('p', 'work-meta', 'جارٍ قراءة الحالة…')); body.append(results);
        void (async () => {
          const confirmed = await loadCollectorPolicy();
          const [health, local] = await Promise.all([
            sync.translation('/health?collectors=1').catch(() => null),
            latestDebugStore?.stats().catch(() => null) ?? Promise.resolve(null)
          ]);
          results.replaceChildren(el('p', 'work-meta', 'وضع الخادم: ' + (confirmed ? labels[collectorMode] : 'غير مؤكد')),
            el('p', 'work-meta', 'آخر تغيير: ' + (collectorUpdatedAt ? new Date(collectorUpdatedAt).toLocaleString('ar-SA') : 'غير مسجل')),
            el('p', 'work-meta', 'هجرة الجهاز: ' + (latestMigrationReady ? 'مكتملة' : 'لم تكتمل')),
            el('p', 'work-meta', 'عدد أحداث المخزن المحلي (يشمل التاريخ المستعاد): ' + (local?.events ?? 'غير متاح')));
          const rows = health?.status === 200 && Array.isArray(health.body?.collectors) ? health.body.collectors : null;
          if (!rows) { results.append(el('p', 'work-meta', 'حالة تنفيذ المجمّعات غير متاحة')); return; }
          for (const row of rows) {
            const line = el('div', 'setting'); const t = el('div');
            t.append(el('strong', null, String(row.source)), el('small', null, 'آخر محاولة: ' + (row.last_attempt_at ? new Date(row.last_attempt_at).toLocaleString('ar-SA') : 'لا توجد') + ' · آخر نجاح: ' + (row.last_success_at ? new Date(row.last_success_at).toLocaleString('ar-SA') : 'لا يوجد')));
            line.append(t, el('span', 'value', row.failing ? 'آخر محاولة فشلت' : 'لا خطأ مسجل')); results.append(line);
          }
        })().catch(() => { results.replaceChildren(el('p', 'work-meta', 'تعذّر قراءة التشخيص')); });
      });
      group('94% انخفاض', [
        row('activity', 'حالة المجمّعات', 'حالة الخادم وآخر محاولة لكل مجمّع', { value: labels[collectorMode] ?? 'غير مؤكدة', run: showCollectorEvidence }),
        row('refresh', 'هجين مخفّض', 'المانجا القديمة + الأنمي 30د، المسلسلات 120د، الأفلام 360د', { run: () => confirmMode('hybrid') }),
        row('activity', 'مانجا محلية', 'إطفاء مجمّعات المانجا، والإبقاء على البيانات العالمية', { run: () => confirmMode('manga-local') }),
        ...(diagnosticsUi.available() ? [row('shield', 'محلي حصري', 'إيقاف جميع مجمّعات المحتوى القديمة؛ الخيطان والمزامنة يعملان', { run: () => confirmMode('exclusive') })] : []),
      ], { scope: 'server', note: '94.1% انخفاض نظري في دورات المصادر العالمية فقط، وليس قياسًا لاستهلاك الحساب. الوضع الحصري قد يخفض تغطية الأنمي والسينما. لا يحذف التاريخ. يلزم تحديث الخادم.' });
    }

    // ويندوز: قناة Debug/Stable مستقلة؛ الفحص والتنزيل يدويان بالكامل (desktop/update-check.js)
    const desktopUpdates = globalThis.VantaraDesktopUpdates?.installed ? globalThis.VantaraDesktopUpdates : null;
    // أدوات Debug التي كانت تحت «عن التطبيق»: مكانها «المتقدم» مع بقية أدوات الفحص
    if (on('advanced')) group('', [
      // محرك السينما غير محرك المانجا: صفّه يظهر متى وُجد هو
      diagnosticsUi.visible() && globalThis.Capacitor?.Plugins?.AnimeEngine
        ? row('activity', 'أداء مصادر السينما', 'أول تشغيل صالح لكل مصدر وسيرفر', { run: () => cinema.openSourcesDebug() })
        : null,
      diagnosticsUi.available()
        ? row('refresh', 'معاينة شاشة التحديث الإجباري', 'Debug فقط', { run: () => globalThis.__vantaraPreviewForceUpdate?.('0.0.232') })
        : null,
    ]);
    if (on('about')) body.append(aboutHead({ el, version: deps.version || RELEASE.version, channel: buildChannel() === 'debug' ? 'Debug' : null, pic: ownArt(myWorks())('cinema', 'wide') }));
    if (on('about')) group('المساعدة', [row('flag', 'أبلغ عن مشكلة', 'اكتب ما صار بكلامك', { run: () => openReport({ sync, openSheet, closeSheet, el, toast, screen: 'الإعدادات' }) })]);
    if (on('about')) group('عن التطبيق', [
      // بعد تحديث واجهة يسبق رقمُها رقمَ الـAPK؛ كلاهما يظهر لمن يسأل
      row('info', 'الإصدار', currentPlatform() === 'pwa' ? 'نسخة PWA المثبتة على هذا الجهاز' : apkVersion && apkVersion !== deps.version ? `أندرويد ${apkVersion}` : null, { value: deps.version || RELEASE.version }),
      row('spark', 'ما الجديد', `${RELEASE.product} ${globalThis.VantaraDesktop?.version ?? RELEASE.version}`, { run: openWhatsNew }),
      api?.checkUpdate
        ? row('refresh', desktopUpdates ? 'البحث عن تحديثات' : 'تحديث التطبيق', desktopUpdates ? desktopUpdates.installed() : 'يبحث عن نسخة أحدث', {
            run: async () => {
              toast('نبحث عن تحديث…');
              try {
                const found = await api.checkUpdate();
                if (!found) toast(desktopUpdates ? `عندك آخر نسخة · ${desktopUpdates.installed()}` : 'عندك آخر نسخة');
              } catch {
                toast('تعذّر التحقق من التحديث — أعد المحاولة');
              }
            },
          })
        : null,
    ]);


    if (!api || !pane) return;
    const health = api.health();
    const bad = health.state !== 'ok' && health.state !== 'syncing';
    // This code contains no account details. Make a failed recovery actionable:
    // the previous screen only said "recovery incomplete" for every cause.
    const recoveryCode = health.lastError?.code
      || (health.lastError?.status ? `HTTP ${health.lastError.status}` : 'غير محدد');
    if (on('sync') && !sync.localMode) body.append(syncHead({ el, glyph, message: health.message, when: health.lastSyncAt ? api.ago(health.lastSyncAt) : null, bad, run: async () => {
      toast('جارٍ المزامنة…');
      await api.syncNow().catch(() => {});
      // Settled writes are not the same as a verified complete local mirror.
      const after = api.health();
      toast(after.state === 'ok' ? 'اكتملت المزامنة' : after.message);
      renderSettings();
    } }));
    if (on('sync') && !sync.localMode && bad && diagnosticsUi.visible()) group('', [row('refresh', 'رمز تشخيص المزامنة', 'لا يحتوي معلومات حسابك السرية', { value: recoveryCode, tone: 'warn' })]);
    // «نسختي» (المرحلة 1 من خطة Cloudflare الاختيارية): كل ما يخصك في ملف على جهازك، يُستعاد على أي جهاز أو خادم
    if (on('sync') && (sync.signedIn || sync.localMode)) group('نسختي', [
      row('download', 'صدّر نسختي', 'مكتبتك وتقدمك وقوائمك وإعداداتك وإضافاتك في ملف', { run: openExportPassportSheet }),
      row('upload', 'استعد من ملف', 'يضيف ما ينقص حسابك ولا يغيّر الأحدث', { run: openRestoreSheet }),
    ], { note: 'الملف لا يحوي كلمة مرورك ولا جلساتك. احتفظ به: يُستعاد ولو تغيّر الخادم أو توقف.' });
    // الأرشيف للمالك وحده (ومن بقي عنده إخفاء محلي قديم): غيره لا يعرف أن أعمالًا حُذفت
    const archived = (iAmOwner() ? sync.rows('removed_works', (r) => Number(r.active) === 1).length : 0) + hiddenWorks().length;
    if (on('sync') && ((!sync.localMode && iAmOwner()) || hiddenWorks().length)) group('المحتوى', [row('trash', 'أرشيف الأعمال المحذوفة', 'المحذوف من التطبيق — أعده متى شئت', { value: archived ? String(archived) : null, run: openHiddenArchive })], { scope: 'server' });
    if (on('sync') && !sync.localMode) body.append(el('p', 'settings-note', 'مكتبتك وتقدّمك يُحفظان في حسابك ويصلان أجهزتك بالمزامنة.'));
    if (!on('advanced')) return;
    if (api.resetWeb && available()) {
      // التحديثات تتراجع وحدها عن واجهة معطوبة؛ هذا للحالة التي لا يراها الكود
      group('الواجهة والمصادر', [
        row('refresh', 'الرجوع للواجهة الأصلية', 'يلغي تحديثات الواجهة ويرجع للنسخة المدمجة في التطبيق', {
          run: async () => {
            toast('نرجع للواجهة الأصلية…');
            await api.resetWeb().catch(() => {});
          },
        }),
      ]);
    }

    if (diagnosticsUi.visible() && available()) {
      group('', [row('layers', 'فحص المصادر', 'يجرّب كل مصدر: القائمة، البحث، الفصول، الصفحات، الصور، والأغلفة', { run: openSourceCheck })]);
    }
    // «المصادر» كانت تبويبًا في مكتبة الأنمي وليست مجموعة أعمال: مكانها هنا
    if (anime.sourcesAvailable?.()) group('', [row('activity', 'صحة مصادر الأنمي', 'نجاح كل مصدر وآخر نجاح أو فشل', { run: () => anime.openSourcesHealth() })]);

    // Not a general account setting: hide ALL dangerous actions for friends.
    if (canManageDangerZone(sync)) {
      group(
        'منطقة الخطر',
        [
          row('server', 'عنوان الخادم', 'غلط فيه يفصل التطبيق عن حساباتكم', { value: hostOf(api.endpoints().sync), danger: true, run: () => confirmDanger('serverUrl') }),
          row('layers', 'أعد بناء البيانات المحلية', 'يمسح ما على الجهاز ويجيبه من الخادم من جديد', { danger: true, run: () => confirmDanger('rebuild') }),
          health.quarantined
            ? row('alert', 'عمليات رفضها الخادم', null, { value: String(health.quarantined), danger: true, run: () => confirmDanger('retry') })
            : null,
        ],
        { cls: 'danger-zone', scope: 'device', note: 'متاحة لحساب المالك فقط. كل إجراء يسألك قبل ما يسوي شي.' },
      );
    }
  }

  /** فحص المصادر الستة عشر على هذا الجهاز وشبكته، خطوةً خطوة. */
  function openSourceCheck() {
    if (!diagnosticsUi.visible()) return;
    const rows = new Map();
    const report = [];
    openSheet((body) => {
      body.dataset.diagnosticSheet = '';
      body.append(el('h3', null, 'فحص المصادر'));
      const note = el('p', null, 'يجرّب كل مصدر كما يستعمله القارئ. ياخذ دقيقة تقريبًا.');
      note.style.marginBottom = '10px';
      body.append(note);
      const list = el('div', 'check-list');
      body.append(list);
      const copy = el('button', 'btn btn-secondary btn-block');
      copy.type = 'button';
      copy.innerHTML = `${glyph('share')}<span>انسخ النتيجة</span>`;
      copy.disabled = true;
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(report.join('\n'));
          toast('انسخت. ألصقها لي');
        } catch {
          toast('تعذّر النسخ');
        }
      };
      copy.style.marginTop = '12px';
      body.append(copy);
      const rowOf = (source) => {
        if (rows.has(source.id)) return rows.get(source.id);
        const r = el('div', 'check-row');
        const head = el('div', 'check-head');
        const state = el('span', 'check-state');
        state.append(el('i', 'spinner'));
        head.append(el('strong', null, source.label), state);
        const steps = el('div', 'check-steps');
        r.append(head, steps);
        list.append(r);
        const entry = { r, state, steps, fails: 0, done: 0 };
        rows.set(source.id, entry);
        return entry;
      };
      void checkAllSources(
        (source) => rowOf(source),
        (source, key, res) => {
          const e = rowOf(source);
          e.done += 1;
          if (!res.ok) e.fails += 1;
          const label = CHECK_STEPS.find(([k]) => k === key)?.[1] ?? key;
          const chip = el('span', `check-step check-step--${res.ok ? 'ok' : 'bad'}`, `${res.ok ? '✓' : '✗'} ${label}`);
          chip.title = res.ok ? `${res.detail ?? ''} · ${res.ms}ms` : res.error;
          e.steps.append(chip);
          if (!res.ok) e.steps.append(el('small', 'check-why', `${label}: ${res.error}`));
          report.push(`${source.label} | ${label} | ${res.ok ? 'OK' : 'FAIL'} | ${res.ms}ms | ${res.ok ? res.detail ?? '' : res.error}`);
        },
      ).then(({ list: all }) => {
        for (const s of all) {
          const e = rowOf(s);
          e.state.replaceChildren(el('span', e.fails ? 'check-bad' : 'check-ok', e.fails ? `${e.fails} خلل` : 'سليم'));
        }
        copy.disabled = false;
      });
    });
  }

  function openPopupKinds() {
    const api = deps.settings;
    openSheet((body) => {
      body.append(el('h3', null, 'باقي الأنواع'));
      const list = el('div', 'settings-list');
      list.style.marginTop = '12px';
      for (const [kind, label] of Object.entries(api.labels)) {
        if (kind === 'MESSAGE' || kind === 'NEW_UNIT') continue;
        const d = el('label', 'setting');
        d.innerHTML = glyph(notificationsSection().KIND_ICON[kind] ?? 'bell');
        const t = el('div');
        t.append(el('strong', null, label));
        const input = el('input');
        input.type = 'checkbox';
        input.className = 'switch-input';
        input.setAttribute('role', 'switch');
        input.checked = api.popups().kinds[kind] !== false;
        input.onchange = () => {
          const cur = api.popups();
          api.setPopups({ ...cur, kinds: { ...cur.kinds, [kind]: input.checked } });
        };
        d.append(t, input);
        list.append(d);
      }
      body.append(list);
      return () => renderSettings();
    });
  }
  // ‹2› shell/owner-panel.js: declarations that were here moved with the section above
  function openExportPassportSheet() {
    openSheet((body) => {
      const form = el('form', 'vs-sheet');
      form.noValidate = true;
      const head = el('div', 'vs-head');
      head.append(
        el('h3', null, 'تصدير نسختي'),
        el('p', null, 'تشمل مكتبتك وتقدّم الفصول والمشاهدات والتقييمات والإعدادات والإضافات. يمكنك حفظها عادية أو مشفّرة.'),
      );
      const pw = makePasswordField('كلمة مرور التشفير (اختياري)', {
        placeholder: 'اتركها فارغة للتصدير بدون تشفير',
        autocomplete: 'new-password',
      });
      const go = el('button', 'btn btn-primary btn-block', 'حفظ الملف على جهازي');
      go.type = 'submit';
      // الحفظ والمشاركة طريقان: الحفظ ملف دائم يتحقق منه، والمشاركة إرسال لتطبيق آخر فقط
      const share = el('button', 'btn btn-ghost btn-block', 'مشاركة الملف');
      share.type = 'button';
      share.hidden = globalThis.Capacitor?.getPlatform?.() !== 'android';
      const passOk = () => {
        const pass = pw.input.value;
        if (pass && pass.length < 8) { toast('اختر كلمة مرور من 8 أحرف على الأقل أو اتركها فارغة'); return null; }
        return pass;
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const pass = passOk();
        if (pass === null) return;
        closeSheet();
        await exportBackup(pass);
      };
      share.onclick = async () => {
        const pass = passOk();
        if (pass === null) return;
        closeSheet();
        await exportBackup(pass, { share: true });
      };
      form.append(head, pw.field, go, share);
      body.append(form);
    });
  }
  function openRestoreSheet() {
    openSheet((body) => {
      const wrap = el('div', 'vs-sheet');
      const head = el('div', 'vs-head');
      head.append(
        el('h3', null, 'استعادة من ملف'),
        el('p', null, 'اختر ملف «نسختي» (عاديًا أو مشفّرًا). نضيف لحسابك ما ينقصه فقط دون الرجوع بالتقدم.'),
      );
      const status = el('p', 'settings-note');
      status.setAttribute('role', 'status');
      const pw = makePasswordField('كلمة مرور فك التشفير', {
        placeholder: 'أدخل كلمة مرور النسخة المشفّرة',
        autocomplete: 'current-password',
      });
      pw.field.hidden = true;
      const unlockBtn = el('button', 'btn btn-primary btn-block', 'فك التشفير والمعاينة');
      unlockBtn.type = 'button';
      unlockBtn.hidden = true;

      const input = el('input');
      input.type = 'file'; input.accept = 'application/json,.json'; input.hidden = true;
      const pick = el('button', 'btn btn-primary btn-block', 'اختر الملف');
      pick.type = 'button';
      pick.onclick = () => input.click();

      let rawFileText = '';
      const presentParsed = (doc) => {
        pw.field.hidden = true;
        unlockBtn.hidden = true;
        const n = backupSummary(doc);
        const when = doc.exportedAt ? new Date(doc.exportedAt).toLocaleDateString('ar', { day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn' }) : null;
        const warnings = [
          doc.report?.integrity === 'unverified_legacy' && 'نسخة قديمة بلا بصمة سلامة',
          n.dropped > 0 && `${n.dropped} صفًّا تالفًا في الملف لن يُستعاد`,
          n.extensionsMissing && '«إضافاتي» ليست في هذه النسخة',
        ].filter(Boolean);
        status.textContent = [when && `نسخة ${when}`, `${n.library} في المكتبة`, `${n.lists} في القوائم`, `${n.chapters} فصلًا`, `${n.positions} موضع مشاهدة`, ...warnings].filter(Boolean).join(' · ');
        pick.hidden = true;
        const go = el('button', 'btn btn-primary btn-block', 'استعد الآن');
        go.type = 'button';
        go.onclick = async () => {
          go.disabled = true;
          try {
            const spaceKey = sync.localMode ? sync.user?.userId : `${sync.serverId || 'ngm-main'}:${sync.user?.userId}`;
            const out = await restorePassport(doc, sync, { spaceKey, onProgress: ({ done, total }) => { status.textContent = total ? `نستعيد… ${done} من ${total}` : 'حسابك فيه كل ما في النسخة أصلًا.'; } });
            const rejected = Object.values(out.rejected).reduce((a, b) => a + b, 0);
            const lines = [
              out.total === 0 ? 'حسابك فيه كل ما في النسخة أصلًا؛ لم يتغير شيء.' : `وصل حسابك ${out.committed} من ${out.total}.`,
              rejected > 0 && `رفض الخادم ${rejected} منها.`,
              out.kept.removedByYou > 0 && `لم نُرجع ${out.kept.removedByYou} عنصرًا حذفته بعد هذه النسخة.`,
            ];
            // «إضافاتي» تُطبّق من صفحة الإضافات بمراجعتها المعتادة (لا تثبيت صامت لمستودعات من ملف)
            if (out.extensionsAvailable) {
              try {
                localStorage.setItem('vantara.localAddonsTransfer.v1', JSON.stringify(doc.extensions));
                lines.push('إضافاتك جاهزة: افتح «الإضافات» واختر «طبّق الإضافات المحفوظة هنا».');
              } catch { lines.push('تعذّر تجهيز «إضافاتي» للتطبيق؛ استوردها من ملف النسخة في صفحة الإضافات.'); }
            }
            status.textContent = lines.filter(Boolean).join(' ');
            go.remove();
            renderSettings();
          } catch (error) {
            status.textContent = String(error?.message ?? 'تعذّرت الاستعادة');
            go.disabled = false;
          }
        };
        wrap.append(go);
      };

      unlockBtn.onclick = async () => {
        try {
          const doc = await parsePassport(rawFileText, pw.input.value);
          presentParsed(doc);
        } catch (error) {
          status.textContent = error.message;
        }
      };

      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        rawFileText = await file.text();
        try {
          const doc = await parsePassport(rawFileText);
          presentParsed(doc);
        } catch (error) {
          if (error?.code === 'PASSPORT_ENCRYPTED') {
            pick.hidden = true;
            pw.field.hidden = false;
            unlockBtn.hidden = false;
            status.textContent = 'هذا الملف مشفّر؛ أدخل كلمة المرور لفك قفله.';
            return;
          }
          status.textContent = error.message;
        }
      };
      wrap.append(head, status, pw.field, unlockBtn, pick, input);
      body.append(wrap);
    });
  }
  // ‹3› shell/owner-panel.js: declarations that were here moved with the section above

  function openPasswordSheet() {
    openSheet((body) => {
      const hasPw = Boolean(sync.user?.hasPassword);
      const hasPin = Boolean(sync.user?.pinDigits);
      let mode = 'change'; // 'change' | 'remove'

      const form = el('form', 'vs-sheet');
      form.noValidate = true;
      const head = el('div', 'vs-head');
      head.append(
        el('span', `vs-badge${hasPw ? ' vs-badge--ok' : ''}`, hasPw ? 'مفعّلة' : 'غير مفعّلة'),
        el('h3', null, hasPw ? 'إدارة كلمة المرور' : 'تعيين كلمة مرور للحساب'),
        el('p', null, 'تحمي ملكية حسابك والأجهزة الجديدة والإجراءات الحساسة، ومستقلة تمامًا عن رمز الـPIN.'),
      );
      form.append(head);

      const modeHost = el('div');
      const fieldsHost = el('div', 'vs-sheet');
      const cur = makePasswordField('كلمة المرور الحالية', { placeholder: 'أدخل كلمة المرور الحالية', autocomplete: 'current-password' });
      const pinCheck = makePasswordField(`رمز الـPIN الحالي (${sync.user?.pinDigits || 4} أرقام)`, {
        placeholder: '••••',
        autocomplete: 'one-time-code',
        inputmode: 'numeric',
      });
      const next = makePasswordField('كلمة المرور الجديدة (6 أحرف فأكثر)', { placeholder: '••••••••', autocomplete: 'new-password' });
      const confirm = makePasswordField('تأكيد كلمة المرور الجديدة', { placeholder: 'أعد كتابة كلمة المرور', autocomplete: 'new-password' });

      const meter = el('div', 'vs-pw-meter');
      meter.append(el('i'), el('i'), el('i'));
      const meterHint = el('span', 'vs-pw-hint');
      const syncMeter = () => {
        const s = passwordStrength(next.input.value);
        meter.dataset.level = String(s.level);
        meterHint.textContent = s.text;
      };
      next.input.oninput = syncMeter;

      // وضعها لا يُخرج أحدًا؛ إخراج بقية الأجهزة باختيارك وحدك
      const others = el('label', 'setting');
      others.innerHTML = glyph('shield');
      const othersText = el('div');
      othersText.append(el('strong', null, 'أخرج بقية أجهزتي'), el('small', null, 'تدخل من جديد بكلمة المرور'));
      const othersInput = el('input');
      othersInput.type = 'checkbox';
      othersInput.className = 'switch-input';
      othersInput.setAttribute('role', 'switch');
      others.append(othersText, othersInput);

      const submitBtn = el('button', 'btn btn-primary btn-block', hasPw ? 'تحديث كلمة المرور' : 'حفظ كلمة المرور');
      submitBtn.type = 'submit';

      const renderFields = () => {
        fieldsHost.replaceChildren();
        if (hasPw && mode === 'remove') {
          fieldsHost.append(cur.field);
          submitBtn.className = 'btn btn-danger btn-block';
          submitBtn.textContent = 'إزالة كلمة المرور';
        } else {
          if (hasPw) fieldsHost.append(cur.field);
          else if (hasPin) fieldsHost.append(pinCheck.field);
          fieldsHost.append(next.field, meter, meterHint, confirm.field, others);
          submitBtn.className = 'btn btn-primary btn-block';
          submitBtn.textContent = hasPw ? 'تحديث كلمة المرور' : 'حفظ كلمة المرور';
        }
      };

      if (hasPw) {
        const seg = el('div', 'vs-seg');
        const bChange = el('button', null, 'تغيير');
        const bRemove = el('button', null, 'إزالة');
        bChange.type = 'button';
        bRemove.type = 'button';
        const syncMode = () => {
          bChange.setAttribute('aria-pressed', String(mode === 'change'));
          bRemove.setAttribute('aria-pressed', String(mode === 'remove'));
          renderFields();
        };
        bChange.onclick = () => { mode = 'change'; syncMode(); };
        bRemove.onclick = () => { mode = 'remove'; syncMode(); };
        seg.append(bChange, bRemove);
        modeHost.append(seg);
        syncMode();
      } else {
        renderFields();
      }

      form.onsubmit = async (e) => {
        e.preventDefault();
        if (hasPw && mode === 'remove') {
          const curVal = cur.input.value;
          if (!curVal) { toast('أدخل كلمة المرور الحالية أولًا'); return; }
          doubleConfirm({
            title: 'إزالة كلمة المرور؟',
            text: 'لن تُطلب كلمة مرور عند الدخول من جهاز جديد أو الإجراءات الحساسة.',
            step1Label: 'متابعة الإزالة',
            finalTitle: 'تأكيد إزالة كلمة المرور',
            finalText: 'يمكنك تعيين كلمة مرور جديدة في أي وقت لاحقًا.',
            finalLabel: 'أزل كلمة المرور',
            run: async () => {
              const out = await sync.removePassword(curVal).catch(() => ({ ok: false }));
              if (out.ok) { toast('أُزيلت كلمة المرور'); renderSettings(); }
              else toast(out.data?.error === 'password_wrong' ? 'كلمة المرور الحالية غير صحيحة' : 'تعذّرت الإزالة');
            },
          });
          return;
        }
        const nextVal = next.input.value;
        if (nextVal.length < 6) { toast('كلمة المرور 6 أحرف على الأقل'); return; }
        if (nextVal !== confirm.input.value) { toast('كلمتا المرور غير متطابقتين'); return; }
        if (hasPw && !cur.input.value) { toast('أدخل كلمة المرور الحالية'); return; }
        if (!hasPw && hasPin && !pinCheck.input.value.trim()) { toast('أدخل رمز الـPIN الحالي للتحقق'); return; }

        submitBtn.disabled = true;
        submitBtn.textContent = 'جارٍ الحفظ…';
        try {
          const out = await sync.setPassword(
            nextVal,
            hasPw ? cur.input.value : undefined,
            !hasPw && hasPin ? pinCheck.input.value.trim() : undefined,
            { signOutOthers: othersInput.checked },
          );
          if (out.ok) {
            closeSheet();
            toast('حُفظت كلمة المرور ✓');
            renderSettings();
          } else if (out.status === 404) {
            toast('هذا الخادم لا يدعم كلمة المرور بعد — استخدم رمز PIN أو خادمًا شخصيًا محدّثًا');
          } else if (out.status === 429) {
            toast('تم قفل المحاولات مؤقتًا — حاول لاحقًا');
          } else if (out.data?.error === 'password_wrong') {
            toast('كلمة المرور الحالية غير صحيحة');
          } else if (out.data?.error === 'pin_wrong' || out.data?.error === 'pin_required') {
            toast('رمز الـPIN الحالي غير صحيح');
          } else {
            toast('تعذّر الحفظ — تحقّق من الاتصال');
          }
        } catch {
          toast('تعذّر الحفظ — تحقّق من الاتصال');
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = hasPw ? 'تحديث كلمة المرور' : 'حفظ كلمة المرور';
        }
      };

      form.append(modeHost, fieldsHost, submitBtn);
      body.append(form);
    });
  }
  // ‹4› shell/owner-panel.js: declarations that were here moved with the section above

  // روابط الدعوة وطلبات الانضمام: shell/server-manage.js. الأعضاء: openAdminPanel (shell/owner-panel.js)
  var serverManageSection$;
  function serverManageSection() {
    return (serverManageSection$ ??= createServerManage({
      avatarNode, doubleConfirm, el, openSheet, sync, toast,
      canManage: () => canManageDangerZone(sync),
      serverUrl: () => (getSavedServer(sync.serverId || 'ngm-main')?.url || sync.baseUrl || '').replace(/\/+$/, ''),
    }));
  }
  function openBridgeSheet() {
    const current = bridgeConfig();
    openSheet((body) => {
      body.append(el('h3', null, 'جسرك الخاص'));
      body.append(el('p', null, 'الويب لا يقرأ المصادر عبر خادم فانتارا. انشر جسرًا صغيرًا مجانيًا في حسابك على Cloudflare فتُقرأ كل المصادر عبر حسابك أنت.'));
      const steps = el('ol', 'bridge-steps');
      for (const t of [
        'حمّل ملف الجسر من الزر أدناه.',
        'في Cloudflare: Workers ← أنشئ Worker ← ألصق الملف كاملًا ← انشر.',
        'في إعدادات الـWorker: أضف سرًّا باسم VANTARA_BRIDGE_KEY بقيمة طويلة (24 حرفًا فأكثر).',
        'ألصق رابط الـWorker والمفتاح هنا، ثم «افحص واحفظ».',
      ]) steps.append(el('li', null, t));
      body.append(steps);
      const download = el('button', 'btn btn-secondary btn-block', 'حمّل ملف الجسر');
      download.type = 'button';
      download.onclick = () => {
        const a = el('a');
        a.href = '/bridge/vantara-bridge.js';
        a.download = 'vantara-bridge.js';
        document.body.append(a);
        a.click();
        a.remove();
      };
      body.append(download);
      const field = (label, value, { secret = false } = {}) => {
        const wrap = el('label', 'field');
        wrap.append(el('span', 'field-label', label));
        const input = el('input', 'field-input');
        input.value = value ?? '';
        input.dir = 'ltr';
        input.autocomplete = 'off';
        input.spellcheck = false;
        if (secret) input.type = 'password';
        else { input.placeholder = 'https://….workers.dev'; input.inputMode = 'url'; }
        wrap.append(input);
        body.append(wrap);
        return input;
      };
      const urlInput = field('رابط الجسر', current?.url);
      const keyInput = field('المفتاح (VANTARA_BRIDGE_KEY)', current?.key, { secret: true });
      const status = el('p', 'settings-note');
      status.setAttribute('role', 'status');
      const save = el('button', 'btn btn-primary btn-block', 'افحص واحفظ');
      save.type = 'button';
      save.onclick = async () => {
        save.disabled = true;
        status.textContent = 'نفحص الجسر…';
        const result = await testBridge({ url: urlInput.value, key: keyInput.value });
        if (!result.ok) { status.textContent = result.reason; save.disabled = false; return; }
        try { setBridge({ url: urlInput.value, key: keyInput.value }); } catch (e) { status.textContent = e.message; save.disabled = false; return; }
        status.textContent = 'الجسر يعمل وحُفظ. المصادر تُقرأ عبر حسابك الآن.';
        resetSources();
        save.disabled = false;
        renderSettings();
      };
      body.append(status, save);
      if (current) {
        const remove = el('button', 'btn btn-ghost btn-block', 'أزل الجسر');
        remove.type = 'button';
        remove.onclick = () => { clearBridge(); resetSources(); closeSheet(); renderSettings(); toast('أُزيل الجسر: المصادر التي تسمح تُقرأ مباشرة'); };
        body.append(remove);
      }
    });
  }
  // ‹5› shell/owner-panel.js: declarations that were here moved with the section above

  // ───────────────────────── الأفعال المفوَّضة ─────────────────────────

  // ───────────────────────── مبدّل الأقسام ─────────────────────────
  // المبدّل في قلب الشريط العائم، والانتقال طبقات (dock.js). يُنشآن عند أول استعمال
  // لأن رئيسيات الأقسام تُبنى بعد القشرة.
  //
  // السلاسة أولًا: الحركة تُسلَّم للمركّب قبل أي عمل ثقيل، والأقسام تُجهَّز (تُبنى وتُخطَّط
  // وهي مخفية) لحظة فتح المبدّل أو لمسه، وتحديث محتوى القسم يجري بعد انتهاء الحركة.
  let dockCtl = null;
  let layers = null;
  // Moved to shell/section-switcher.js (15 declarations; 6 stateful statements stay here in order). Created lazily.
  var sectionSwitcherSection$;
  function sectionSwitcherSection() {
    return (sectionSwitcherSection$ ??= createSectionSwitcher({
      get q() { return q; },
      get layers() { return layers; }, set layers(v) { layers = v; },
      get root() { return root; },
      get applySection() { return applySection; },
      get anime() { return anime; },
      get cinema() { return cinema; },
      get homeSection() { return homeSection; },
      get refreshFriendsHero() { return refreshFriendsHero; },
      get renderHome() { return renderHome; },
      get restartHero() { return restartHero; },
      get currentPage() { return currentPage; },
      get dockCtl() { return dockCtl; }, set dockCtl(v) { dockCtl = v; },
      get navTo() { return navTo; },
      get selectSection() { return selectSection; },
      get writeSection() { return writeSection; },
      get renderAllHome() { return renderAllHome; },
    }));
  }
  function beginSection() { return sectionSwitcherSection().beginSection.apply(this, arguments); }
  function dock() { return sectionSwitcherSection().dock.apply(this, arguments); }
  function idle() { return sectionSwitcherSection().idle.apply(this, arguments); }
  function renderSection() { return sectionSwitcherSection().renderSection.apply(this, arguments); }
  function sectionLayers() { return sectionSwitcherSection().sectionLayers.apply(this, arguments); }
  function sectionsOpen() { return sectionSwitcherSection().sectionsOpen.apply(this, arguments); }
  function setSectionsOpen() { return sectionSwitcherSection().setSectionsOpen.apply(this, arguments); }
  function showHome() { return sectionSwitcherSection().showHome.apply(this, arguments); }
  // لوحة المفاتيح: إخفاء فوري وسلس للشريط السفلي عبر data-kb-hidden دون ظهوره ولو لإطار واحد فوق اللوحة عند الفتح أو الإغلاق
  const kbDockCtrl = createKeyboardDockController({
    getNav: () => q('bottomNav'),
    root,
    win: globalThis,
    doc: document,
  });
  kbDockCtrl.sync();
  // ‹2› shell/section-switcher.js: declarations that were here moved with the section above

  /** يلبس التطبيق هوية القسم: المتغيّرات، اسم القسم تحت الشعار، ولون شريط النظام. */
  function applySection(id, { keepLabel = false } = {}) {
    const s = SECTIONS[id] ?? SECTIONS.manga;
    root.dataset.section = s.id;
    dockCtl?.setSection(s.id);
    // تغيير من خارج المبدّل (فتح عمل من إضافة) يُعلم الطبقات؛ دخول القسم بالمبدّل يحرّكها هي
    if (!keepLabel) layers?.sync(s.id);
    // نوافذ خارج جذر التطبيق (التنبيهات، الأوراق المعلّقة على body) ترث لون القسم من <html>
    document.documentElement.dataset.section = s.id;
    // أثناء الانتقال يتبدّل الاسم مع الحركة (createCrossfade)، لا قبلها
    if (!keepLabel || !layers?.moving) q('brandSectionName').textContent = root.dataset.content === 'unified' ? 'ALL' : s.word;
    // لون القسم المختار (أو المصمّم) وصبغة خلفيته على الجذر و<html> معًا
    const black = applyShellAppearance([root, document.documentElement]);
    // شكل بنر الرئيسية على الجوال (home-look.css): الصفوف تُركَّب من جديد حين يتغيّر وحده
    const motionWas = document.documentElement.dataset.motion;
    applyMotion();
    const homeStyle = homeStyleOf();
    if (root.dataset.homeStyle !== homeStyle || document.documentElement.dataset.motion !== motionWas) { root.dataset.homeStyle = homeStyle; refreshHomeLooks(); }
    // المادة: «الحالي» بلا أي سمة، وGlass سمة على <html> بمستوى الجهاز (glass.js). الشريط ينشئ عدسته أو يزيلها
    syncGlass({ doc: document });
    dockCtl?.refreshMaterial?.();
    // وكل صفحة قسم بلونها هي (المصمّم أو ما اختاره المستخدم لها)، لا بلون القسم الحالي
    for (const [section, home] of Object.entries(sectionSwitcherSection().HOMES)) { const view = q(home); if (view) applyAppearance(section, [view]); }
    if (q('allHome')) applyAppearance('unified', [q('allHome')]);
    // الأوراق والنوافذ بنغمة قسم (data-tone) تلبس اللون المختار أيضًا، لا الأزرق أو الأحمر المصمّم
    let toneTag = document.getElementById('look-tones');
    if (!toneTag) {
      toneTag = document.createElement('style');
      toneTag.id = 'look-tones';
      document.head.append(toneTag);
    }
    // النص نفسه لا يُعاد كتابته: إعادة كتابة ورقة أسلوب تبطل أسلوب كل عنصر في الصفحة (نظام الحركة M01)
    const tones = toneCss(undefined, { unified: root.dataset.content === 'unified' });
    if (toneTag.textContent !== tones) toneTag.textContent = tones;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', black ?? s.theme);
    document.documentElement.style.background = black ?? 'var(--bg)';
    paintRail();
  }
  const pickSection = (_e, t) => selectSection(t.dataset.arg);
  /** اختر قسمًا: الصفحة الظاهرة هي الطبقة الحالية، والوجهة دائمًا رئيسية القسم. */
  function selectSection(id) {
    if (!SECTIONS[id]?.ready) {
      toast(`VANTARA ${SECTIONS[id]?.word ?? ''} قريبًا`);
      return;
    }
    if (!layers?.moving && root.dataset.section === id) return setSectionsOpen(false); // لمس الحالي يُغلق فقط
    // التحديد ينتقل لاختيارك عند اللمسة نفسها، قبل أي عمل: كان يبقى على القسم القديم حتى ينتهي تجهيز الطبقات
    // (أطول على الجوال)، فيبدو أن الاختيار لم يُسجَّل (بلاغ المالك)
    dockCtl?.setSection(id);
    writeSection(id);
    if (currentPage() !== 'home') {
      const leave = root.querySelector('.page.active');
      const y = window.scrollY;
      setSectionsOpen(false);
      layers?.finish();
      beginSection(id, motion => motion.go(id, { outgoing: leave, scrollY: y }));
      showHome(id);
      showPage('home', { sectionSwitch: true, sourceScroll: y });
      // Freeze the destination header/hero layout before the first rendered frame.
      // Applying the section identity one frame later moved the manga cover visibly.
      applySection(id, { keepLabel: true });
      haptic();
      return;
    }
    // الطبقات تبدأ أولًا، والشريط يُغلق معها لا قبلها
    beginSection(id, (motion) => motion.go(id));
    setSectionsOpen(false);
    haptic();
  }
  // ‹3› shell/section-switcher.js: declarations that were here moved with the section above
  // Moved to shell/experience.js (20 declarations; 68 stateful statements stay here in order). Created lazily.
  var experienceSection$;
  function experienceSection() {
    return (experienceSection$ ??= createExperience({
      get q() { return q; },
      get dockCtl() { return dockCtl; },
      get currentPage() { return currentPage; },
      get root() { return root; },
      get applySection() { return applySection; },
      get showHome() { return showHome; },
      get sectionSwitcherSection() { return sectionSwitcherSection; },
      get renderSection() { return renderSection; },
      get sync() { return sync; },
      get me() { return me; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get sheetItem() { return sheetItem; },
      get closeSheet() { return closeSheet; },
      get toast() { return toast; },
      get renderAllHome() { return renderAllHome; },
      get suspendUnifiedOrigin() { return suspendUnifiedOrigin; },
      get openAnimeRef() { return openAnimeRef; },
      get openCinemaRef() { return openCinemaRef; },
      get writeSection() { return writeSection; },
      get openWork() { return openWork; },
      get workFromRef() { return workFromRef; },
      get navTo() { return navTo; },
      get unifiedView() { return unifiedView; },
      get unifiedDiscover() { return unifiedDiscover; },
      get together() { return together; },
      get updatesAskedAt() { return updatesAskedAt; }, set updatesAskedAt(v) { updatesAskedAt = v; },
      get refreshHomeUpdates() { return refreshHomeUpdates; },
      get editor() { return editor; }, set editor(v) { editor = v; },
      get profile() { return profile; },
      get libraryWorks() { return libraryWorks; },
      get titleOf() { return titleOf; },
      get syncLocalBottomNav() { return syncLocalBottomNav; },
      get downloadsUI() { return downloadsUI; },
    }));
  }
  function applyExperience() { return experienceSection().applyExperience.apply(this, arguments); }
  function browseSection() { return experienceSection().browseSection.apply(this, arguments); }
  function editProfile() { return experienceSection().editProfile.apply(this, arguments); }
  function loadUnifiedData() { return experienceSection().loadUnifiedData.apply(this, arguments); }
  function openRecentMenu() { return experienceSection().openRecentMenu.apply(this, arguments); }
  function openTogetherMedia() { return experienceSection().openTogetherMedia.apply(this, arguments); }
  function openUnified() { return experienceSection().openUnified.apply(this, arguments); }
  function playDockMotion() { return experienceSection().playDockMotion.apply(this, arguments); }
  function refreshMovieUpdates() { return experienceSection().refreshMovieUpdates.apply(this, arguments); }
  function resolveManga() { return experienceSection().resolveManga.apply(this, arguments); }
  function sweepLatest() { return experienceSection().sweepLatest.apply(this, arguments); }

  // الرئيسية المشتركة: كل العناصر تمر من unifiedFeed (منع التكرار عبر الأقسام)، والنوع يحدد صفحة التفاصيل
  let identityAsked = false;
  // ‹2› shell/experience.js: declarations that were here moved with the section above
  const mangaView = (w) => w && !isAdult(w) ? {
    title: titleOf(w), cover: w.coverImage?.extraLarge || w.coverImage?.large || w._work?.thumbnailUrl || null,
    color: w.coverImage?.color ?? null, genres: w.genres ?? [], score: w.averageScore ? w.averageScore / 10 : null,
    chapters: w.chapters ?? null, _latestChapter: w._latestChapter ?? null, _updateAt: w._updateAt ?? null,
    _updatePublishedAt: w._updatePublishedAt ?? 0, _newCount: w._newCount ?? 1, raw: w,
  } : null;
  const openManga = (w) => {
    suspendUnifiedOrigin();
    if (root.dataset.section !== 'manga') { writeSection('manga'); applySection('manga'); }
    void openWork(w.raw ?? w);
  };
  let artMod = null;
  void import('../lib/anime-art.js').then((m) => { artMod = m; }).catch(() => {});
  const unifiedView = createUnifiedView({
    el, glyph, genreAr: (g) => AR_GENRE[g] ?? g,
    reducedMotion: () => document.documentElement.dataset.motion === 'off' || matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    data: {
      plan: () => homePlan('unified', sync.user?.userId ?? null),
      addons: { account: () => sync.user?.userId ?? null, getRuntime: deps.addonRuntime ?? getAddonRuntime },
      continue: () => unifiedFeed(collectItems((t, pick) => sync.rows(t, pick), { userId: me(), cinemaTypes: readJson('vantara.cinema.types.v2', {}) })),
      animeHome: () => experienceSection().unifiedData.anime,
      cinema: () => experienceSection().unifiedData.cinema,
      seriesUpdates: () => experienceSection().unifiedData.series,
      movieUpdates: () => experienceSection().unifiedData.movieUpdates,
      animeUpdates: () => experienceSection().unifiedData.animeUpdates,
      refreshUpdates: () => refreshMovieUpdates({ force: true }),
      mangaUpdates: () => (state.home.updates ?? []).map(mangaView).filter(Boolean),
      // ألسنة الأقسام في «آخر التحديثات» الموحد: الخط الزمني نفسه بتحميل الأقدم (#323 O-2)
      timeline: (host, tab) => {
        const [section, include] = tab === 'series' ? ['cinema', (g) => g.kind !== 'movie'] : tab === 'movie' ? ['cinema', (g) => g.kind === 'movie'] : [tab, undefined];
        mountTimeline(host, timelineOptions(section, () => host.isConnected, include));
      },
      animeLogo: (id) => experienceSection().unifiedData.logos.get(id) ?? null,
      // «قائمتي» من البنر: صف المكتبة نفسه في الأقسام الثلاثة
      list: {
        name: () => 'مكتبتي',
        has: (ref) => sync.rows('library', (r) => r.user_id === me() && !r.removed && r.series_ref === ref).length > 0,
        toggle: (x) => {
          const had = sync.rows('library', (r) => r.user_id === me() && !r.removed && r.series_ref === x.ref)[0];
          if (had) sync.enqueue('library.remove', { seriesRef: x.ref });
          else sync.enqueue('library.add', { seriesRef: x.ref, seriesTitle: x.title, coverUrl: x.cover, sourceId: null });
          toast(had ? 'أُزيل من مكتبتك' : 'أُضيف إلى مكتبتك');
        },
      },
      // أغلفة المانجا بمحمّل الصور نفسه في قسم المانجا (ترويسات المصدر، البدائل، الغلاف الموحّد)
      cover: (node, x) => {
        const w = x?.raw ?? (x?.ref ? workFromRef(String(x.ref), x.title, x.cover) : x?.coverImage ? x : null);
        if (!w) return false;
        void mountImage(node, w);
        return true;
      },
      // جدول البث: لقطة الحلقة لما لا بنر له (نفس سلسلة صور صفحة العمل)، والكتابة كسولة
      animeArt: (id) => import('../lib/anime-art.js').then(({ loadAnimeArt }) => loadAnimeArt(id)),
      episodeStill: (...a) => artMod?.episodeStill(...a) ?? null,
      mangaRecent: () => (state.home.recent ?? []).map(mangaView).filter(Boolean),
      mangaPopular: () => uniqueById([...(state.home.trending ?? []), ...(state.home.popular ?? [])]).map(mangaView).filter(Boolean),
    },
    open: {
      item: (it) => openUnified(it),
      manga: openManga,
      anime: (x) => { suspendUnifiedOrigin(); return openAnimeRef(`anime:${x.id}`, { title: x.title, cover: x.poster }); },
      cinema: (x) => { suspendUnifiedOrigin(); return openCinemaRef(`cinema:${x.id}`, { title: x.title, cover: x.poster, type: x.type ?? null }); },
      // عمل من إضافة أنمي: صفحته بمعرّف AniList حين يُربط
      addon: async (x) => { const id = await anilistIdOf(x); if (!id) return toast('لم نجد صفحة هذا العمل. جرّب البحث باسمه.'); suspendUnifiedOrigin(); return openAnimeRef(`anime:${id}`, { title: x.title, cover: x.poster }); },
      browse: (id) => browseSection(id),
      // «عرض الكل» لآخر المشاهدات: السجل كاملًا في المكتبة الموحدة
      recent: () => { unifiedLibrary.state.tab = 'recent'; navTo('library'); },
      itemMenu: (it) => openRecentMenu(it),
      // التصنيفات وكل الأعمال: صفحة الاكتشاف (للتوحيد اكتشاف قسمه الحالي إلى أن يُبنى الاكتشاف الموحد)
      categories: () => navTo('discover'),
      discover: () => unifiedDiscover.openAll(),
    },
  });
  // ‹3› shell/experience.js: declarations that were here moved with the section above

  let unifiedMounted = false;
  function renderAllHome({ ifChanged = false } = {}) {
    const host = q('allHome');
    if (!host) return;
    if (!identityAsked) {
      identityAsked = true;
      void loadIdentity().then((found) => { if (found && root.dataset.content === 'unified') renderAllHome(); });
    }
    loadUnifiedData();
    void refreshHomeUpdates();
    void refreshMovieUpdates();
    if (!unifiedMounted || !host.firstChild) { unifiedView.mount(host); unifiedMounted = true; } else unifiedView.refresh({ ifChanged });
  }

  const insights = createInsights({ sync, host: q('insightsBody'), mountImage, openWork, previewWork: (w) => previewWork(w), workFromRef, toast });

  const actions = {
    openDownloads: () => void downloadsUI.open(),
    toggleSections: () => dock().consumeDrag() || dock().toggle(),
    toggleRail,
    railLogo,
    pickSection,
    shareAnime: () => anime.shareCurrent(),
    backFromDetail: () => goBack(),
    goBack: () => goBack(),
    closeDrawer,
    drawerBackdropClick: (e) => {
      if (e.target === q('drawerBackdrop')) closeDrawer();
    },
    drawerNavigate: (_e, t) => drawerNavigate(t.dataset.arg),
    rafiqMemory: () => void rafiq.memory(),
    rafiqNew: () => void rafiq.fresh(),
    rafiqHistory: () => rafiq.history(),
    sheetBackdrop: (e) => {
      if (e.target === q('sheet')) closeSheet();
    },
    loadMoreCollection: () => void loadMoreCollection(),
    loadMoreDiscover: () => void loadMoreDiscover(),
    clearDiscoverSearch,
    clearSearch,
    navTo: (_e, t) => navTo(t.dataset.arg),
    openCategories,
    openCollection: (_e, t) => void openCollection(t.dataset.arg),
    openDrawer,
    openSearch,
    openUtility: (_e, t) => void deps.go({ name: t.dataset.arg }),
    openWorkMenu,
    shareCurrent: () => state.current && openShare(state.current),
    readTogetherCurrent: () => readTogetherCurrent(),
    markPreviousReading,
    toggleTranslateCurrent,
    readNow,
    flipChapterOrder,
    toggleSummary,
    toggleFavoriteCurrent,
    toggleLaterCurrent,
    toggleLibraryCurrent,
    readAllNotifications,
  };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !root.contains(t)) return;
    const run = actions[t.dataset.act];
    if (run) run(e, t);
  });
  root.addEventListener('input', (e) => {
    const t = e.target.closest('[data-input]');
    if (t?.dataset.input === 'debouncedSearch') debouncedSearch(t.value);
    if (t?.dataset.input === 'discoverSearch') discoverSearch(t.value);
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.contains(q('searchInput'))) rememberSearch(q('searchInput').value);
    // «بحث» في لوحة المفاتيح يخفيها: النتائج تحتها لا فوقها
    e.target.querySelector('input')?.blur();
  });
  root.addEventListener('change', (e) => {
    if (e.target.closest('[data-change="renderLibrary"]')) renderLibrary();
  });

  // ترويسة صفحة العمل تكتسي خلفية عند التمرير، وعنوان العمل يظهر فيها
  const onScroll = () => {
    // كما في نموذج المالك: الشريط يصير صلبًا مع الاسم بعد 220px
    if (currentPage() === 'detail') q('detailTop').classList.toggle('collapsed', window.scrollY > 220);
    // Glass: حالة تصغير الشريط بالاتجاه (صنف وانتقال CSS، لا حركة إطار بإطار). الحالي لا يتغير
    dockCtl?.scrolled?.(window.scrollY);
  };
  // مراقب الأداء أنزل مستوى الزجاج على هذا الجهاز: الشريط يتبع (قد يرجع للحالي)
  listen(window, 'vantara:glass-tier', () => dockCtl?.refreshMaterial?.());
  window.addEventListener('scroll', onScroll, { passive: true });

  const onKey = (e) => {
    // القارئ ولوحة الرمز فوق القشرة يعالجان رجوعهما: بلا هذا يرجع Esc خطوتين
    if (e.key === 'Escape' && !document.querySelector('.rd, .fv, .vpin')) handleBack();
  };
  document.addEventListener('keydown', onKey);
  const unsubscribe = sync.onChange?.((tables) => {
    // DL2: وصول حذف (أو إعادة) من جهاز آخر يُطبَّق على كل الشاشات الظاهرة فورًا
    if (tables?.includes?.('removed_work_tokens') || tables?.has?.('removed_work_tokens')) removedChanged();
    if (tables.includes('settings') || tables.includes('session')) tune.refresh();
    if (tables.includes('settings')) { followHomeLayout(); globalThis.dispatchEvent?.(new CustomEvent('vantara:discord')); }
    if (tables.includes('work_views') || tables.includes('progress')) {
      // RB2: قراءة صديق (work_views) لا تعيد رسم الرئيسية في الحال والإصبع عليها: تُجمع في رسم واحد بعد سكون اللمس
      if (currentPage() === 'home' && tables.includes('work_views')) repaintHomeWhenIdle();
    }
    // المكتبة الظاهرة تتحدّث فورًا (كانت تبقى قديمة حتى تُفتح من جديد)، بإطار واحد مهما تتابعت الكتابات
    if (currentPage() === 'library' && tables.some((t) => ['library', 'collections', 'completions', 'work_views', 'ratings'].includes(t))) {
      if (!libraryRepaint) libraryRepaint = requestAnimationFrame(() => { libraryRepaint = 0; if (currentPage() === 'library') renderActiveLibrary(); });
    }
    if (tables.some((t) => ['library', 'collections', 'completions'].includes(t))) {
      refreshLibraryDetail();
      if (currentPage() === 'home') renderHome();
    }
    if (tables.includes('ratings')) {
      pendingRating = null;
      paintDetailMenu();
      const rate = root.querySelector('.mw-rate') ?? document.querySelector('.mw-rate');
      if (rate) renderRating(rate, rate._target ?? null);
    }
    if (tables.includes('chapter_marks') && currentPage() === 'detail' && state.current?._chapters) patchChapterMarks(state.current);
    receipts.onChange(tables);
    room.onChange(tables);
    profile.onChange(tables);
    if (tables.includes('profiles')) syncLocalBottomNav();
    if (tables.includes('notifications')) {
      paintNotifyDots();
      if (notificationsVisible()) renderNotifications();
    }
  });

  /** زرّ الرجوع (أندرويد وEsc): الورقة ثم الدرج ثم الصفحة السابقة. */
  function handleBack() {
    if (editor?.open) return editor.handleBack();
    if (unifiedSearch.close()) return true;
    if (unifiedDiscover.back()) return true;
    if (unifiedView.back()) return true;
    if (sectionsOpen()) return setSectionsOpen(false) ?? true;
    // الورقة فوق المحادثة تُغلق أولًا، ثم المحادثة نفسها (لبابها في الأصدقاء)
    if (closeSheet() || closeDrawer() || room.close()) return true;
    // صفحة العمل: قائمة «المزيد» ثم وضع «علّم فصول» يُغلقان قبل الرجوع
    if (currentPage() === 'detail' && q('detailMenu')?.classList.contains('open')) return closeDetailMenu() ?? true;
    if (currentPage() === 'detail' && state.marking) return exitMarkMode() ?? true;
    return goBack();
  }

  // VANTARA Together: ادعُ بالأفاتارات، والبطاقة في المجلس، والجلسة يربطها المشغّل والقارئ
  const together = createTogether({
    sync,
    baseUrl: () => endpoints().sync,
    friends: () => deps.friends?.() ?? [],
    avatarNode,
    openSheet,
    closeSheet,
    toast,
    openMedia: (media) => openTogetherMedia(media),
  });
  // ‹4› shell/experience.js: declarations that were here moved with the section above

  const receipts = createReceipts({ sync });
  const animeScenes = new Map();
  const room = createMessages({
    sync,
    store: deps.messages,
    host: q('friendsBody'),
    page: q('majlis'),
    activityHost: q('majlisBody'),
    goChats: () => { if (currentPage() !== 'majlis' || state.socialTab !== 'friends') openSocial('friends'); },
    tab: () => (currentPage() === 'majlis' ? state.socialTab : null),
    resolveMedia: (key) => resolveServerMediaUrl(key, sync.baseUrl),
    // «اللحظة»: تتجهز وتعمل في مكانها (moment/). كسول: قسما الأنمي والسينما يُبنيان بعد المحادثات
    get moments() { return moments(); },
    placeMoment: (rect) => void engineMoment('Place', rect),
    addSource: (section) => addSource(section),
    roomStatus: (code) => together.status(code),
    joinRoom: (row) => together.joinByCode(row.code, row),
    describeNotice: notificationCopy,
    noticeIcon: (kind) => notificationsSection().KIND_ICON[kind] ?? 'bell',
    noticesVisible: () => notificationsVisible(),
    get invite() { return iAmOwner() ? () => openSettingsPane('serverManage') : null; },
    // ما صار بترشيحك: صفوف مشاهدة صديقك ومكتبته بعد وقت الترشيح، كما شاركها هو
    outcome: (ref, users, since) => users.map((userId) => {
      const started = sync.rows('work_views', (v) => v.user_id === userId && v.series_ref === ref && !v.removed && (v.viewed_at ?? 0) > since).length > 0;
      const added = sync.rows('library', (l) => l.user_id === userId && l.series_ref === ref && !l.removed && (l.added_at ?? l.updated_at ?? 0) > since).length > 0;
      return started || added ? { userId, started } : null;
    }).filter(Boolean),
    together,
    mount: root,
    // المحادثة المفتوحة بجانب القائمة تبقى حية على الكمبيوتر وأنت في «النشاط» أو «الإشعارات»
    active: () => currentPage() === 'majlis' && (state.socialTab === 'friends' || room.wide()),
    openAt: (w, work) => {
      const at = w.at;
      const ref = String(w.ref ?? '');
      if (ref.startsWith('anime:')) return openAnimeRef(ref, { title: w.title, cover: w.cover, chapter: at ? { number: at.number, label: at.clock ? `· ${at.clock} –` : at.label } : null, play: Boolean(at) });
      if (ref.startsWith('cinema:')) {
        // لحظة من المشغّل: مداها في عنوانها، والموسم في المرجع
        const clip = momentRange(at?.label), position = momentStart(at?.label), season = Number(ref.split(':')[2]) || null;
        return openCinemaRef(ref, { title: w.title, cover: w.cover, playAt: position != null ? { season, episode: at.number ?? 1, position, clip } : at?.playAt ?? null });
      }
      return void openWork(work, Number.isFinite(at?.number) ? { readNumber: at.number } : {});
    },
// المشهد العريض: ما حسمته صور التطبيق، وخلفية السينما بمعرّفها، ومشهد الأنمي من مصدر شاشة الغرف (يُسأل مرة)
    wideArt: (w) => {
      const ref = String(w.ref ?? '');
      const a = art.get(ref);
      if (a?.wide) return a.banner;
      if (/^cinema:tt\d+/.test(ref)) return imdbBackdrop(ref.split(':')[1]);
      if (!/^anime:\d+$/.test(ref)) return null;
      return () => { if (!animeScenes.has(ref)) animeScenes.set(ref, resolveArt({ kind: 'anime', seriesRef: ref, title: w.title, episode: 1 }).then((x) => x?.banner ?? null).catch(() => null)); return animeScenes.get(ref); };
    },
    knownWork: (ref) => { const w = sync.rows('works', (x) => x.series_ref === ref)[0]; return w ? { title: w.title, cover: w.cover_url } : null; },
    placeOf: (ref) => { const v = sync.rows('work_views', (x) => x.user_id === me() && x.series_ref === ref && !x.removed)[0]; return v?.chapter_label || v?.chapter_number != null ? { label: v.chapter_label || `${ref.startsWith('anime:') ? 'الحلقة' : 'الفصل'} ${v.chapter_number}`, number: v.chapter_number ?? null } : null; },
    avatarNode,
    mountImage,
    workFromRef,
    preview: (w, opts) => previewWork(w, opts),
    openFrame: (id) => void deps.go({ name: 'frame', id }),
    openProfile: (userId) => openProfile(userId),
    openSheet,
    closeSheet,
    toast,
    presence: () => deps.presence?.() ?? Promise.resolve([]),
    mediaUrl,
    pageImage: available() ? deps.pageImage : null,
    markSeen: receipts.markSeen,
    library: roomLibrary,
    encodeAvatar,
  });
  var moments$;
  function moments() {
    return (moments$ ??= shellMoments({ anime: () => anime, cinema: () => cinema, sources: (section) => playableSources(section), openAt: (m) => (m.section === 'anime' ? openAnimeRef(m.ref, { title: m.title, cover: m.cover, chapter: { number: m.episode, label: m.label }, play: true }) : openCinemaRef(m.ref, { title: m.title, cover: m.cover, playAt: { season: m.season, episode: m.episode, position: m.startMs, clip: m.kind === 'clip' ? { startMs: m.startMs, endMs: m.endMs } : null } })) }));
  }
  /** «رشّح» من أي مكان: صفحات العمل الثلاث والقارئ. معه مكانك فيه إن كنت بدأته. */
  function recommendWork(work, surface) {
    const at = work.at ?? room.placeOf(work.ref);
    const wide = art.get(String(work.ref));
    room.recommend({ wide: wide?.wide ? wide.banner : null, ...work, at }, surface ? { surface } : {});
  }
  /** رابط ملف في خادم الوسائط (صورة المجلس، الرسائل الصوتية). */
  function mediaUrl(hash) {
    return `${endpoints().sync}/v1/media/${hash}`;
  }
  /** ما يُرشَّح من المحادثة: مكتبتك في المانجا والأنمي، بمراجعها الحقيقية. */
  function roomLibrary() {
    const seen = new Set();
    const out = [];
    const add = (w) => {
      if (!w.ref || seen.has(w.ref)) return;
      seen.add(w.ref);
      out.push(w);
    };
    for (const w of libraryWorks('all')) add({ ref: String(w.id), title: titleOf(w), cover: w.coverImage?.large ?? null, anime: false });
    for (const kind of ['library', 'read_later', 'favorite', 'completed']) {
      for (const m of animeAccount.shelf(kind)) add({ ref: `anime:${m.id}`, title: m.title, cover: m.poster, anime: true });
    }
    // السينما: «قائمتي» و«المفضلة» من الحساب بمرجع `cinema:`
    for (const r of [...sync.rows('library', (x) => x.user_id === me() && !x.removed), ...sync.rows('collections', (x) => x.user_id === me() && x.member)]) {
      if (String(r.series_ref).startsWith('cinema:')) add({ ref: r.series_ref, title: r.series_title ?? sync.rows('works', (w) => w.series_ref === r.series_ref)[0]?.title ?? 'عمل', cover: r.cover_url ?? null, anime: true, section: 'cinema' });
    }
    return out;
  }
  /** صورة المجلس: GIF يبقى متحركًا، والثابتة تُقص وتُضغط. */
  async function encodeAvatar(file) {
    return prepareRoomAvatar(file);
  }
  // الترجمة لمن فُتحت له وحده (قيد التطوير للبقية): الخادم يقول، والجهاز يخفي كل أزرارها
  const checkTranslationAccess = () =>
    sync
      .translation('/v1/translate/usage')
      .then((res) => {
        if (res.status === 200 && typeof res.body?.allowed === 'boolean') setTranslationLocked(!res.body.allowed);
        else if (res.status === 403 && res.body?.error === 'translation_locked') setTranslationLocked(true);
        else return;
        refreshSettings();
      })
      .catch(() => {});
  later(checkTranslationAccess, 1500);
  // ما وصل هذا الجهاز قبل فتح الشاشة: المرسل يرى «وصله» الآن لا عند أول مجلس
  later(() => {
    receipts.delivered();
  }, 0);
  // التسخين مؤجل إلى سكون الرئيسية، ولا يزاحم البحث.
  later(() => {
    const idle = () => !destroyed && !document.hidden && currentPage() === 'home' && root.dataset.section === 'manga';
    if (!available() || !idle()) return;
    const seen = new Set();
    const works = [...libraryWorks('all'), ...historyWorks().slice(0, 12)].filter((w) => !seen.has(w.id) && seen.add(w.id));
    void prewarm(works, { onDone: (full) => rememberWork(full), shouldContinue: idle });
  }, 30_000);
  // ‹5› shell/experience.js: declarations that were here moved with the section above
  later(() => void sweepLatest(), 15_000);
  // لا مؤقت ثانٍ هنا (PF3): نبضة refreshChapters الواحدة تشغّل المسح بعد تحديث الرئيسية أو وحده.

  const profile = createProfile({
    sync,
    host: q('profileBody'),
    // بطاقة الأرقام تتبع القسم: المانجا فصول، والأنمي حلقات
    section: () => root.dataset.section,
    presence: () => deps.presence?.() ?? Promise.resolve([]),
    avatarNode,
    mountImage,
    workFromRef,
    openWork: (w) => previewWork(w),
    openSheet,
    back: () => goBack(),
    edit: (start) => editProfile(start),
    icons: room.icons, workCard: room.workCard, canMessage: room.canDirect, message: (id) => room.openWith(id), recommendTo: (id) => room.recommendTo(id), roomWith: (id) => room.roomWith(id),
    libraryWorks,
    chooseTop: (position) => chooseProfileTop(position),
    topSlots: () => topSlots().map((r) => (r ? workFromRef(r.series_ref, topTitle(r)) : null)),
    toast: (text) => toast(text),
    removeFromTop: (ref) => removeFromTop(ref),
    openHistory: () => {
      state.libraryFilter = 'history';
      navTo('library');
    },
  });
  let editor = null;
  // ‹6› shell/experience.js: declarations that were here moved with the section above
  function openProfile(userId = me()) {
    root.dataset.ownProfile = String(userId === me());
    showPage('profile');
    void profile.show(userId);
  }

  async function restoreAddonWork(ref, fallback) {
    const addons = await getAddonRuntime();
    await addons.ready;
    return restoreSourceWork(ref, { addons, title: fallback.title, cover: fallback.poster ?? fallback.cover });
  }
  // «التحميلات»: الصفحة وورقة البدء ومدخلها في ترويسة مكتبتي (downloads.js)
  const downloadsUI = createDownloadsUI({
    root, q, el, toast, openSheet, closeSheet, currentPage,
    // «حذف المقروء/المشاهَد»: من علامات حسابك نفسها (مفتاح فصل المانجا هو مفتاح التنزيل)
    consumed: (item) => {
      if (item.kind === 'manga') return isChapterRead(sync, item.work.ref, item.unit.key);
      if (item.section === 'anime' && String(item.work.ref).startsWith('anime:')) return Boolean(animeAccount.isSeen(String(item.work.ref).slice(6), item.unit.number ?? 1));
      return false;
    },
    showPage: (id) => showPage(id),
    goBack: () => goBack(),
    openReader: (target) => deps.openReader(target),
    // «على الجهاز»: صفحة العمل الأصلية نفسها في قسمها، بالمحمّل وحده
    openLocalWork: ({ ref, section, snapshot, local }) => {
      if (root.dataset.section !== section && root.dataset.content !== 'unified') {
        writeSection(section);
        applySection(section);
        showHome(section);
      }
      if (section === 'anime') return void anime.openAnime(snapshot, { local });
      if (section === 'cinema') return void cinema.openWork(snapshot, { local });
      return void openWork(snapshot, { local });
    },
    openOnline: ({ ref, title, cover }) => {
      if (ref.startsWith('anime:')) return openAnimeRef(ref, { title, cover });
      if (ref.startsWith('cinema:')) return openCinemaRef(ref, { title, cover });
      if (root.dataset.section !== 'manga') {
        writeSection('manga');
        applySection('manga');
        showHome('manga');
      }
      void openWork(workFromRef(ref, title, cover));
    },
  });
  // ‹7› shell/experience.js: declarations that were here moved with the section above
  const animeAccount = createAnimeAccount(sync);
  discoverShell(); // يعلّم الجذر أن «اكتشف» واحد من أول رسم (المداخل المكررة تختفي)، ولا يقرأ ولا يطلب شيئًا
  const anime = createAnime({
    openWorld: (kind, spec) => discoverShell()?.openFrom(kind, spec),
    downloads: experienceSection().downloadsDeps,
    root, q, el, toast, openSheet, closeSheet, showPage, workReady, workShown, settleIn, motionActive, afterMotion, unifiedLook: () => unifiedLookOn(), goBack: () => goBack(), currentPage, genreAr, readKv, writeKv,
    playableSources, addSource, momentTargets: () => room.targets(), recommend: (to, payload) => room.deliver(to, payload),
    // بنر «اليوم» يُجهَّز في وقت الخمول بعد فتح التطبيق، فيكون جاهزًا من أول دخول لقسم الأنمي
    warmToday: true,
    openUpdates: (section) => openUpdates(section),
    addonRuntime: deps.addonRuntime,
    // عمل برقم IMDb في كتالوج أنمي: صفحته في السينما
    openCinema: (m) => openCinemaRef(`cinema:${m.id}`, { title: m.title, cover: m.poster, type: m.type ?? null }),
    sync,
    openWorkMenu: openMediaWorkMenu,
    openWorkOptions: (target) => openWorkOptions(target),
    mediaState,
    // «من نفس العالم»: مانجا العمل تُفتح في قسم المانجا ببحث عن اسمها في مصادر المستخدم
    openMangaTitle: (title) => {
      writeSection('manga');
      applySection('manga');
      buildDrawer();
      openSearch();
      searchFor(title);
    },
    restoreSourceWork: restoreAddonWork,
    openProfile,
    friends: () => deps.friends?.() ?? [],
    together: () => together,
    // الحضور: أصدقاؤك يرون «يشاهد: … الحلقة 12» في المجلس
    setWatching: (info) => deps.setWatching?.(info),
    playerPresence: () => deps.playerPresence?.(),
    // ترشيح الأنمي: نفس ورقة المانجا، بمرجع `anime:<id>` يفتحه المجلس في قسم الأنمي
    share: (work) => recommendWork(work),
    room: sync.localMode ? null : (work) => room.openRoom({ ...work, at: work.at ?? room.placeOf(work.ref) }),
  });
  // السينما: نفس هيكل الأنمي، ببياناتها ومصادرها
  const cinema = createCinema({
    openWorld: (kind, spec) => discoverShell()?.openFrom(kind, spec),
    downloads: experienceSection().downloadsDeps, addonRuntime: deps.addonRuntime,
    root, q, el, toast, openSheet, closeSheet, showPage, workReady, workShown, settleIn, motionActive, afterMotion, unifiedLook: () => unifiedLookOn(), currentPage, readKv, writeKv, sync,
    playableSources, addSource, momentTargets: () => room.targets(), recommend: (to, payload) => room.deliver(to, payload),
    openWorkMenu: openMediaWorkMenu,
    openWorkOptions: (target) => openWorkOptions(target),
    mediaState,
    restoreSourceWork: restoreAddonWork,
    together: () => together,
    // ترشيح فيلم أو مسلسل: نفس ورقة المانجا والأنمي، بمرجع `cinema:` يفتحه المجلس في قسمه
    share: (work) => recommendWork(work),
    room: sync.localMode ? null : (work) => room.openRoom({ ...work, at: work.at ?? room.placeOf(work.ref) }),
    openUpdates: (section) => openUpdates(section),
    setWatching: (info) => deps.setWatching?.(info),
    playerPresence: () => deps.playerPresence?.(),
  });
  // حياة البطاقات على الكمبيوتر والآيباد (card-life.js): الميل والنافذة لكل بطاقة في كل قسم، بتفويض واحد على الجذر
  const cardFacts = createCardFacts({
    el, glyph, sync, toast, titleOf, genreAr, descriptorOf, workFromRef, ratingFor, artFor, me: () => me(),
    get anime() { return anime; }, get cinema() { return cinema; },
    openWork: (w, o) => { if (root.dataset.content === 'unified') suspendUnifiedOrigin(); if (root.dataset.section !== 'manga') { writeSection('manga'); applySection('manga'); } return openWork(w, o); },
    playAnime: (ref, o) => { if (root.dataset.content === 'unified') suspendUnifiedOrigin(); return openAnimeRef(ref, o); },
    playCinema: (ref, o) => { if (root.dataset.content === 'unified') suspendUnifiedOrigin(); return openCinemaRef(ref, o); },
    options: (_who, card) => (card._work ? () => cardsSection().openCardActions(card._work) : null),
    count: (ref) => downloadsUI.count(ref),
  });
  setCardMarks(cardFacts.mark);
  const cardLife = installCardLife(root, { describe: cardFacts.describe, el, glyph, bounds: () => root.querySelector('.app').getBoundingClientRect() });
  const cardPaths = installCardPaths(root, { el, glyph, life: cardLife, back: () => handleBack() });
  teardown.push(() => { cardPaths.destroy(); cardLife.destroy(); });
  // المزايا المضافة (extras/): كل واحدة ملف ومفتاح في الإعدادات، ولا يعرفها شيء غير هذا السطر
  teardown.push(mountExtras({ root, works: { anime: () => anime.openNow(), cinema: () => cinema.openNow() } }));
  // ما شوهد والواجهة ميتة خلف المشغّل الأصلي: يُسترجع عند الإقلاع والرجوع ومع كل حساب
  teardown.push(collectWatched(sync, { anime: anime.watchRecovery, cinema: cinema.watchRecovery }));
  // «رفيق»: مساعد التوصيات. البطاقة تفتح العمل الحقيقي: الأنمي بمعرّفه، والمانجا
  // بعنوانها في مصادرنا العربية (وإلا صفحة البحث بالعنوان)
  const rafiq = createRafiq({
    sync,
    host: q('rafiqBody'),
    el,
    toast,
    openSheet,
    closeSheet,
    genreAr,
    readWatch: () => readWatch(sync.user?.userId ?? null),
    section: () => (root.dataset.section === 'anime' ? 'anime' : 'manga'),
    openAnime: (card) => openAnimeRef(card.workId, { title: card.title, cover: card.cover }),
    openManga: async (card) => {
      const found = await resolveManga(card);
      if (found) {
        void openWork(found);
        return String(found.id);
      }
      toast('لم نجده باسمه نفسه في مصادرنا. هذه نتائج البحث');
      showPage('search');
      searchFor(card.title);
      return null;
    },
    // مكتبتك وآخر ما فتحت: وين وصل العربي والإنجليزي، من المحفوظ بلا شبكة
    gaps: async () => {
      const seen = new Set();
      const works = [...libraryWorks('all'), ...historyWorks().slice(0, 40)].filter((w) => String(w.id).startsWith('ext:') && !seen.has(w.id) && seen.add(w.id)).slice(0, 80);
      const out = [];
      for (const w of works) {
        const span = await cachedSpan(w.id);
        if (span && (span.ar || span.en)) out.push({ ref: String(w.id), title: titleOf(w), ...span });
      }
      return out;
    },
    // عمل ما جُمعت فصوله: يُبحث عنه ويُجمع من كل المصادر، ثم نرجع وين وصل كل لسان
    checkChapters: async (card) => {
      const w = await resolveManga(card);
      if (!w) return null;
      const full = await loadWorkOnce(w, {});
      return { ref: String(full.id), ...chapterSpan(full._editions) };
    },
    translationOpen: () => !translationLocked(),
    // «أضف» من بطاقة رفيق: نفس عمليات المكتبة في صفحة العمل (لا نظام موازٍ)
    addManga: async (card, where) => {
      const w = await resolveManga(card);
      if (!w) return false;
      const d = descriptorOf(w);
      if (where === 'later') {
        sync.enqueue('readLater.set', { ...d, member: true });
        return 'في «أقرأ لاحقًا»';
      }
      if (!libraryEntry(d.seriesRef)?.row) sync.enqueue('library.add', d);
      afterLibraryChange();
      return 'أضيف لمكتبتك';
    },
    // الأنمي في حسابك (أتابعها / شاهد لاحقًا)، وقائمة الجهاز لمن لم يسجّل
    addAnime: (card, where = 'library') => {
      const id = Number(String(card.workId).slice('anime:'.length));
      if (!Number.isFinite(id)) return false;
      const m = { id, title: card.title, poster: card.cover, posterSmall: card.cover, banner: card.banner, color: card.color, score: card.score, status: card.status, episodes: card.count };
      if (!sync.user?.userId) return addToAnimeList(m);
      if (where === 'later') animeAccount.setCollection('read_later', m, true);
      else if (!animeAccount.inLibrary(id)) animeAccount.setLibrary(m, true);
      return true;
    },
    translateAhead: async (card, range) => {
      const w = await resolveManga(card);
      if (!w) return toast('لم نجد العمل في مصادرنا');
      const full = await loadWorkOnce(w, {});
      openTranslateAhead(full, range);
    },
  });
  // ‹8› shell/experience.js: declarations that were here moved with the section above
  // الـPWA بلا رفيق (قرار المالك): لا سؤال للخادم ولا أثر في القائمة
  if (supports('rafiq')) later(() => void rafiq.check(), 2500);

  const startSection = readSection();
  applySection(startSection);
  applyExperience();
  syncLocalBottomNav();
  showHome(startSection);
  dock().activate(currentPage());
  sectionSwitcherSection().warmed.add(startSection);
  // الأقسام الثلاثة جاهزة قبل أول تبديل: تُرسم تدريجيًا قسمًا واحدًا في كل شريحة فراغ حين يكون المستخدم ساكنًا
  const prewarmQuiet = () => (
    currentPage() === 'home'
    && !dockCtl?.isOpen()
    && !layers?.moving
    && root.dataset.content !== 'unified'
    && handsDown === 0
    && (Date.now() - handsAt >= 1200)
    && !motionActive(q('home'))
  );
  const prewarmQueue = ['manga', 'anime', 'cinema'].filter((id) => !sectionSwitcherSection().warmed.has(id));
  const runNextPrewarm = () => {
    if (destroyed) return;
    if (root.dataset.content === 'unified') return;
    if (!prewarmQuiet()) {
      later(() => idle(runNextPrewarm), 1200);
      return;
    }
    const nextId = prewarmQueue.shift();
    if (nextId) {
      if (!sectionSwitcherSection().warmed.has(nextId)) renderSection(nextId);
      later(() => idle(runNextPrewarm), 250);
      return;
    }
    // Built is not laid out: a hidden section gets its first style and layout in a quiet idle slot
    // so the first switch stays smooth without interrupting active scrolling or transitions.
    idle(() => {
      if (destroyed) return;
      if (!prewarmQuiet()) { later(() => idle(runNextPrewarm), 1200); return; }
      const motion = sectionLayers();
      motion.prepare();
      void q('home')?.offsetHeight;
    });
  };
  later(() => idle(runNextPrewarm), 2500);
  if (root.dataset.content !== 'unified') {
    if (startSection === 'anime') anime.show();
    if (startSection === 'cinema') cinema.show();
  } else sectionSwitcherSection().warmed.delete(startSection); // يُرسم عند أول دخول له لا في الإقلاع الموحد

  paintNotifyDots();
  refreshFriendsHero();
  if (!state.heroItems.length) renderHeroFallback();
  adoptSavedUpdates();
  renderHome();
  void refreshHomeUpdates();
  void loadHome();
  // PF1: كانت الرئيسية الظاهرة تعيد طلب «آخر التحديثات» من كل المصادر كل 60 ث (60 جولة في الساعة). الآن كل 10 دقائق،
  // ونبضة واحدة تجمعها مع مسح الفصول (PF3) فلا يعمل مؤقتان مستقلان على المصادر نفسها؛ و«آخر التحديثات» يبقى طازجًا
  // بفتحها (latestFirstPage) وبالنبض والخادم.
  const HOME_REFRESH_MS = 10 * 60_000;
  const refreshChapters = () => {
    if (document.hidden) return;
    if (currentPage() === 'home' && root.dataset.section === 'manga' && Date.now() - homeCheckedAt >= HOME_REFRESH_MS) {
      void loadHome().finally(() => void sweepLatest());
    } else void sweepLatest();
  };
  const chapterRefreshTimer = setInterval(refreshChapters, 60_000);
  document.addEventListener('visibilitychange', refreshChapters);
  railReady = true;
  showPage(page);
  followHomeLayout();

  // الرجوع من القارئ أو الأصدقاء يعيد الصفحة كما تُركت، بتمريرها
  let savedScroll = 0;
  return {
    root,
    together,
    showPage,
    openWork,
    /** عمل من مرجعه وحده (إشعار، رابط): صفحته في الواجهة لا الشاشة القديمة. */
    openRef: (ref, title, cover) => void openWork(workFromRef(ref, title, cover)),
    // أنمي أو سينما من مرجعه (المعاينة الحية في live-preview تفتح صفحة العمل بها)
    openAnimeRef,
    openCinemaRef,
    openMajlis,
    recommend: recommendWork,
    openProfile,
    /** المعاينة الحية (live-preview): المظهر على القائم، ورئيسية القسم بترتيب «رئيسيتي» الجديد. */
    look: { apply: () => applySection(root.dataset.section), home: refreshHomeRows },
    /** «على جهازي»: صفحة التحميلات مباشرة (الدخول بلا إنترنت من البوابة). */
    openDownloads: (tab) => downloadsUI.open(tab),
    handleBack,
    pause() {
      scrollRestore++; scrollRestoreCleanup?.();
      savedScroll = window.scrollY;
      room.hide();
      clearInterval(state.heroTimer);
      closeDrawer();
      closeSheet();
      closeDetailMenu();
    },
    resume(target) {
      const current = currentPage();
      if (target && target !== current && target !== 'detail') {
        showPage(target);
      } else {
        if (current === 'detail' && state.current?._chapters) renderChapters(state.current);
        paintNotifyDots();
        requestAnimationFrame(() => window.scrollTo({ top: savedScroll, behavior: 'instant' }));
      }
      if (state.heroItems.length) restartHero();
      if (currentPage() === 'majlis') renderSocial();
      refreshChapters();
    },
    destroy() {
      scrollRestore++; scrollRestoreCleanup?.();
      unbindMangaDepth();
      ++pageMotionRequest;
      finishPageMotion();
      try { unsubLatestAccount?.(); } catch {}
      stopLatestSubsystem();
      try { mangaSourcesCtrl?.destroy?.(); } catch {}
      mangaSourcesCtrl = null;
      sourceVerification.close();
      globalThis.removeEventListener?.('vantara:storage-full', onStorageFull);
      globalThis.removeEventListener?.('vantara:extensions-recovered', onExtensionsRecovered);
      addonViewGeneration++;closeAddonSource();
      followTimeClosed = true;
      try { stopFollowTime(); } catch {}
      room.hide();
      clearInterval(state.heroTimer);
      clearInterval(chapterRefreshTimer);
      sheetController.destroy();
      if (discoverShell$) discoverShell$.destroy();
      kbDockCtrl.destroy();
      dockCtl?.destroy?.();
      mangaBannerSection$?.destroy();
      profile.destroy?.();
      downloadsUI.destroy?.();
      for (const off of teardown.splice(0)) { try { off?.(); } catch { /* فكّ واحد لا يمنع الباقي */ } }
      document.removeEventListener('visibilitychange', refreshChapters);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
      // مستمعات القسمين الدائمة (#311 D-011، D-013)
      moments$?.destroy();
      cinema.destroy?.();
      anime.destroy?.();
      unsubscribe?.();
      releaseMotion(root);
    },
  };
}

/**
 * Keyboard/IME dock visibility controller:
 * - Hides the bottom dock immediately (0ms) via `data-kb-hidden="true"` (transform+opacity only, no inherited CSS custom property writes).
 * - Never reveals on `focusout` while viewport height is still shrunk or native IME is still dismissing; waits for full restore + 90ms settle grace.
 * - A shorter screen counts as a keyboard only inside a keyboard episode, measured from the height just before it
 *   opened: leaving an immersive reader brings the system bars back and shrinks the page with no keyboard at all.
 * - A keyboard dismissed while its field keeps focus (Android Back) gives the bar back.
 * - Cleans up all listeners, timers, and `window.__vantaraIme` on `destroy()`.
 */
export function createKeyboardDockController({ getNav, root, win = globalThis, doc = document, revealDelayMs = 90 } = {}) {
  let rest = { w: 0, h: 0 }; // الارتفاع قبل فتح الكيبورد؛ يتحدّث ما دامت لا توجد نوبة كيبورد
  let nativeImeVisible = false;
  let dismissed = false; // أُغلق الكيبورد والحقل ما زال محددًا
  let shrankWhileOpen = false;
  let revealTimer = 0;
  let focusOutTimer = 0;
  let lastHidden = null;

  const isCoarse = () => Boolean(win.matchMedia?.('(pointer: coarse)')?.matches || win.Capacitor?.getPlatform?.() === 'android');
  const isInputFocused = () => {
    const active = doc?.activeElement;
    return isCoarse() && Boolean(active?.matches?.('input, textarea, [contenteditable="true"]'));
  };
  const visibleHeight = () => {
    const ih = win.innerHeight || 0;
    const vvh = win.visualViewport?.height || ih;
    return Math.min(ih, vvh);
  };
  const applyKb = (hidden) => {
    if (lastHidden === hidden) return;
    const nav = getNav?.();
    if (!nav) return;
    lastHidden = hidden;
    if (hidden) nav.dataset.kbHidden = 'true';
    else delete nav.dataset.kbHidden;
  };
  const sync = () => {
    const w = win.innerWidth || 0;
    const h = visibleHeight();
    const focused = isInputFocused();
    const episode = lastHidden === true || focused || nativeImeVisible;
    if (w !== rest.w || h > rest.h || !episode) rest = { w, h };
    const delta = Math.max(0, rest.h - h);
    const shrunk = isCoarse() && delta > 80;
    if (focused && shrunk) shrankWhileOpen = true;
    // بلا إشارة أصلية: عاد الارتفاع كاملًا بعد أن قصر، فالكيبورد أُغلق
    if (focused && shrankWhileOpen && delta <= 40 && !nativeImeVisible) dismissed = true;
    if (shrunk) dismissed = false;
    const kbOpen = nativeImeVisible || shrunk || (focused && !dismissed);
    if (kbOpen) {
      clearTimeout(revealTimer);
      revealTimer = 0;
      applyKb(true);
      return;
    }
    if (lastHidden !== true) {
      applyKb(false);
      return;
    }
    if (!revealTimer) {
      revealTimer = setTimeout(() => {
        revealTimer = 0;
        const nowDelta = Math.max(0, rest.h - visibleHeight());
        if (!nativeImeVisible && !(isInputFocused() && !dismissed) && !(isCoarse() && nowDelta > 40)) {
          applyKb(false);
          shrankWhileOpen = false;
        }
      }, revealDelayMs);
    }
  };
  const onFocusIn = () => {
    dismissed = false;
    shrankWhileOpen = false;
    sync();
  };
  const onFocusOut = () => {
    clearTimeout(focusOutTimer);
    focusOutTimer = setTimeout(sync, 30);
  };
  const onVisibility = () => {
    if (!doc?.hidden) {
      const nowDelta = Math.max(0, rest.h - visibleHeight());
      if (!isInputFocused() && !(isCoarse() && nowDelta > 40)) {
        nativeImeVisible = false;
      }
      sync();
    }
  };
  const imeHandler = (visible) => {
    if (nativeImeVisible && !visible) dismissed = true;
    if (visible) dismissed = false;
    nativeImeVisible = Boolean(visible);
    sync();
  };

  win.__vantaraIme = imeHandler;
  win.addEventListener?.('resize', sync, { passive: true });
  win.visualViewport?.addEventListener?.('resize', sync, { passive: true });
  root?.addEventListener?.('focusin', onFocusIn);
  root?.addEventListener?.('focusout', onFocusOut);
  doc?.addEventListener?.('visibilitychange', onVisibility);

  return {
    sync,
    destroy() {
      clearTimeout(revealTimer);
      clearTimeout(focusOutTimer);
      revealTimer = 0;
      focusOutTimer = 0;
      if (win.__vantaraIme === imeHandler) delete win.__vantaraIme;
      win.removeEventListener?.('resize', sync);
      win.visualViewport?.removeEventListener?.('resize', sync);
      root?.removeEventListener?.('focusin', onFocusIn);
      root?.removeEventListener?.('focusout', onFocusOut);
      doc?.removeEventListener?.('visibilitychange', onVisibility);
    },
  };
}

export { seriesRefOf };
