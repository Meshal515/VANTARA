/**
 * Service worker — قشرة التطبيق فقط.
 *
 * قاعدة واحدة تحكم ما يُخزَّن: **لا شيء من `/v1/` يُكاش.**
 *
 * السبب ليس البساطة. استجابات `/v1/` مصادَق عليها وشخصية: المكتبة والتقدم
 * والحضور وصور الصفحات. تخزينها في الـcache يعني:
 *   - بقاءها على الجهاز بعد تسجيل الخروج، خارج الكوكي الذي أُبطل.
 *   - عرض مكتبة مستخدم لمستخدم آخر على جهاز مشترك.
 *   - تقدم قديم يُقرأ كأنه حالي، وهو أسوأ من عدم وجوده.
 *
 * والقراءة دون اتصال موجودة أصلًا في Uchiyomi (`/api/offline/plan` +
 * `/api/downloads`)، فلا داعي لبناء نسخة ثانية منها هنا بمخاطرها.
 *
 * ما يُكاش: القشرة الثابتة — HTML وJS وCSS والخط والأيقونات. وهذا ما يجعل
 * الإقلاع فوريًا ويجعل التطبيق يفتح على شاشة مفهومة بلا اتصال.
 */

/**
 * بصمة محتوى القشرة كلها، ومنها يُشتقّ اسم الكاش.
 *
 * كان هذا رقمًا يُرفع باليد، وكان التعليق يقول «أي تعديل على ملفات القشرة
 * يحتاج رقمًا جديدًا هنا». ونُسي مرة واحدة فكلّف إصدارًا كاملًا: القشرة
 * تُخدم من الكاش قبل الشبكة، والاسم نفسه يعني أن `activate` لا يحذف شيئًا،
 * فبقي APK جديد يعرض جافاسكربت النسخة السابقة — الكتالوج الموحّد داخل
 * الحزمة، والقارئ يرى قائمة المصادر القديمة كما هي. كودٌ صحيح لا يصل الشاشة.
 *
 * فالاسم الآن مشتقٌّ من المحتوى لا من عزيمة أحد. و`tools/repository-safety.test.mjs`
 * يحسب البصمة من بايتات ملفات `SHELL` ويفشل إن خالفت المكتوب هنا، فتعديلُ
 * ملف قشرةٍ بلا تحديثها يكسر البناء — وهو بالضبط وقت إبطال الكاش.
 */
const SHELL_DIGEST = '36d22dc4ebac0485d4ce8da94ee6cd05f5ea6185c0bc312a2d0df048aacb1ea5';

const VERSION = `vantara-shell-${SHELL_DIGEST.slice(0, 16)}`;

/**
 * هل نحن داخل الـAPK؟
 *
 * Capacitor يقدّم الصفحة من `https://localhost` عبر خادم محلي يقرأ ملفات
 * الحزمة من قرص الجهاز. فالأصول هناك **ليست على الشبكة**: قراءتها فورية، وهي
 * دائمًا التي شُحنت مع هذا الإصدار.
 *
 * وتخزينها في كاش الـservice worker لا يشتري سرعةً ولا عملًا دون اتصال —
 * الملفات في الحزمة على الحالين — ويشتري عطلًا واحدًا: حزمةٌ جديدة تُثبَّت فوق
 * قديمة، والكاش باقٍ في تخزين الـWebView لأنه لا يُمسح بتحديث التطبيق، فيبقى
 * يخدم جافاسكربت الإصدار السابق. كودٌ صحيح داخل الحزمة لا يصل الشاشة أبدًا،
 * ولا علاج إلا مسح بيانات التطبيق. حدث هذا فعلًا وكلّف إصدارًا كاملًا.
 *
 * فلا اعتراض هنا إطلاقًا، و`activate` يمسح كل كاشٍ يجده — ومنه ما خلّفته نسخة
 * أقدم من هذا الملف. وبهذا يصل تحديث الـAPK إلى الشاشة من أول إقلاع، وهو
 * الغرض من توقيع الإصدارات بمفتاح ثابت: تُثبَّت فوق سابقتها ولا تُحذف.
 *
 * والكاش يبقى على الويب كما كان: هناك الأصول على الشبكة فعلًا، والقشرة
 * المخزَّنة هي الفرق بين إقلاعٍ فوري وشاشةٍ بيضاء.
 */
const BUNDLED = self.location.hostname === 'localhost';

/**
 * كاشات الـPWA الدائمة: صور المصادر (أغلفة وصفحات) وإعداد الجالب. لا تُمسح مع
 * تغيّر القشرة، ولا تُنشأ داخل الـAPK أصلًا (`BUNDLED` يرجع قبلها).
 */
const IMAGE_CACHE = 'vantara-img-v1';
const PWA_CONFIG_CACHE = 'vantara-pwa-config';
const KEEP = [IMAGE_CACHE, PWA_CONFIG_CACHE];

// كل ملف هنا يجب أن يكون مخزَّنًا **قبل** أول رسم. وحارس في
// `tools/repository-safety.test.mjs` يفشل إن استورد `app.js` وحدةً ناقصة من
// هذه القائمة: وحدة منسيّة تعني أن الإقلاع ينتظر الشبكة من حيث لا ندري.
const SHELL = [
  '/lib/force-update.js',
  '/lib/source-verification.js',
  '/lib/source-report.js',
  '/lib/runtime-capacity.js',
  '/lib/plugin-vault.js',
  '/lib/plugin-failure.js',
  '/lib/host-breaker.js',
  '/lib/route-family.js',
  '/lib/engine-marks.js',
  '/lib/route-validity.js',
  '/lib/deeptrace.js',
  '/addons/native-catalog.js',
  '/v35/reader-scroll.js',
  '/v35/reader-zoom.js',
  '/v35/reader-stalls.js',
  '/pwa/player/together-player.js',
  '/pwa/player/together-lobby.js',
  '/pwa/player/skip-times.js',
  '/icons/pwa-icon-192.png',
  '/icons/pwa-icon-512.png',
  '/icons/pwa-maskable-192.png',
  '/icons/pwa-maskable-512.png',
  '/icons/pwa-apple-touch-icon.png',
  '/icons/pwa-favicon-32.png',
  '/icons/logo-folded.png',
  '/',
  '/app.js',
  '/styles.css',
  '/update-panel.css',
  '/lib/sync.js',
  '/lib/native-listeners.js',
  '/lib/detached-images.js',
  '/lib/sync/local-read.js',
  '/lib/sync/account-lifecycle.js',
  '/lib/sync/write.js',
  '/lib/sync/session.js',
  '/lib/sync/conversations.js',
  '/lib/account-store.js',
  '/lib/device-presence.js',
  '/lib/discord-presence.js',
  '/lib/session-store.js',
  '/lib/server-storage.js',
  '/lib/optimistic.js',
  '/lib/updater.js',
  '/lib/update-panel.js',
  '/lib/translate.js',
  '/lib/translate-review.js',
  '/lib/translation-repair-admission.js',
  '/lib/translate-batch.js',
  '/lib/translate-settings.js',
  '/lib/translate-learn.js',
  '/lib/translate-jobs.js',
  '/lib/translate-key.js',
  '/lib/translate-line.js',
  '/lib/translate-perf.js',
  '/lib/translation-native.js',
  '/lib/chapter-store.js',
  '/lib/config.js',
  '/lib/request-number.js',
  '/lib/entry-art.js',
  '/lib/server-api.js',
  '/lib/silk.js',
  '/lib/silk-palette.js',
  '/lib/gate-policy.js',
  '/lib/frame.js',
  '/lib/notifications.js',
  '/lib/phone-notify.js',
  '/lib/anilist.js',
  '/lib/discover-feed.js',
  '/lib/queue.js',
  '/lib/netpolicy.js',
  '/lib/toast.js',
  '/lib/back-exit.js',
  '/lib/request-pace.js',
  '/lib/usage-meter.js',
  '/screens/accounts.js',
  '/screens/gate-carousel.js',
  '/screens/entry-ui.js',
  '/screens/entry-world.js',
  '/screens/welcome.js',
  '/screens/choose-look.js',
  '/screens/cloudflare-wizard.js',
  '/screens/join-server.js',
  '/screens/server-update.js',
  '/screens/safe-exit.js',
  '/screens/security-notice.js',
  '/screens/pin-pad.js',
  '/screens/add-account.js',
  '/screens/sources.js',
  '/screens/server-card.js',
  '/lib/residency.js',
  '/lib/owner-setup.js',
  '/lib/local-media.js',
  '/lib/server-snapshot.js',
  '/lib/server-update.js',
  '/lib/secret-store.js',
  '/v35/quick-switcher.js',
  '/lib/extension-engine.js',
  '/lib/source-entitlement.js',
  '/lib/catalog.js',
  '/lib/chapter-access.js',
  '/lib/manga-aliases.js',
  '/lib/manga-alias-store.js',
  '/lib/work-identity.js',
  '/lib/work-evidence.js',
  '/lib/manga-cover.js',
  '/lib/unified-identity.js',
  '/lib/manga-twins.js',
  '/lib/adult-filter.js',
  '/lib/addon-rows.js',
  '/lib/addon-anime.js',
  '/lib/home-layout.js',
  '/lib/source-policy.js',
  '/lib/manga-verdict.js',
  '/lib/removed-works.js',
  '/lib/manga-evidence.js',
  '/data/manga-aliases.json',
  '/lib/manga-meta.js',
  '/lib/manga-art.js',
  '/lib/kitsu-art.js',
  '/lib/art.js',
  '/v35/card-reconcile.js',
  '/v35/image-loading.js',
  '/v35/text-actions.js',
  '/v35/source-latest.js',
  '/v35/depth.js',
  '/v35/home-look.js',
  '/v35/home-stage.js',
  '/v35/home-rows.js',
  '/v35/hero-expand.js',
  '/v35/flow.js',
  '/v35/join.js',
  '/v35/insights.js',
  '/v35/work-insights.js',
  '/v35.css',
  '/v35/core.css',
  '/addons/adapters/bundled.js',
  '/addons/adapters/remote.js',
  '/addons/adapters/stremio.js',
  '/addons/cache.js',
  '/addons/assessment.js',
  '/addons/import.js',
  '/addons/stremio-model.js',
  '/addons/contracts.js',
  '/addons/health.js',
  '/addons/identity.js',
  '/addons/manifest.js',
  '/addons/media.js',
  '/addons/native-runtime.js',
  '/addons/cloudstream-runtime.js',
  '/addons/native-preparation.js',
  '/addons/anime-mapping.js',
  '/addons/native-transport.js',
  '/addons/registry.js',
  '/addons/runtime.js',
  '/addons/scheduler.js',
  '/addons/streams.js',
  '/addons/release-info.js',
  '/addons/source-pulse.js',
  '/addons/subtitles.js',
  '/addons/transport.js',
  '/addons/video.js',
  '/addons/work-view.js',
  '/pwa/player/subtitles.js',
  '/pwa/player/subtitle-adjustments.js',
  '/pwa/sources/hls-variants.js',
  '/v35/addons-view.js',
  '/v35/addons-repos.js',
  '/v35/addons-sites.js',
  '/v35/source-mode.js',
  '/v35/source-identity.js',
  '/vendor/hls.min.js',
  '/v35/shell.js',
  '/v35/shell/experience.js',
  '/v35/shell/section-switcher.js',
  '/v35/shell/owner-panel.js',
  '/v35/shell/server-manage.js',
  '/v35/shell/social.js',
  '/v35/shell/account-security.js',
  '/v35/shell/drawer-nav.js',
  '/v35/shell/discover.js',
  '/v35/shell/notifications.js',
  '/v35/shell/updates.js',
  '/v35/shell/translation-key.js',
  '/v35/shell/saved-updates.js',
  '/v35/shell/collections.js',
  '/v35/shell/library.js',
  '/v35/shell/personal-rating.js',
  '/v35/shell/work-gallery.js',
  '/v35/shell/work-bar.js',
  '/v35/shell/library-rating.js',
  '/v35/shell/preview-sheet.js',
  '/v35/shell/mark-chapters.js',
  '/v35/shell/chapter-translation.js',
  '/v35/shell/work-page.js',
  '/v35/shell/work-verify.js',
  '/v35/shell/manga-banner.js',
  '/v35/shell/home.js',
  '/v35/shell/cards.js',
  '/v35/shell/saved-works.js',
  '/v35/shell/sheets.js',
  '/v35/shell/tune.js',
  '/v35/shell/card-facts.js',
  '/v35/shell/links.js',
  '/v35/shell/preview-facts.js',
  '/v35/shell/manga-scene.js',
  '/v35/shell/english.js',
  '/v35/addon-navigation.js',
  '/v35/sheet-lifecycle.js',
  '/v35/markup.js',
  '/v35/icons.js',
  '/v35/presence-pace.js',
  '/v35/usage-ledger.js',
  '/v35/plural.js',
  '/v35/works.js',
  '/v35/work-ref.js',
  '/v35/covers.js',
  '/v35/emoji.js',
  '/v35/reading.js',
  '/v35/reader.js',
  '/v35/reader/actions.js',
  '/v35/reader/scroll-stalls.js',
  '/v35/reader/menu.js',
  '/v35/reader/frame.js',
  '/v35/reader/zoom.js',
  '/v35/reader/touch.js',
  '/v35/reader/scroll-progress.js',
  '/v35/reader/chapter.js',
  '/v35/reader/toolbar.js',
  '/v35/reader/together.js',
  '/v35/tap-gesture.js',
  '/v35/reader-core.js',
  '/v35/reader-translate.js',
  '/v35/reader-bubbles.js',
  '/v35/reader-cover-worker.js',
  '/v35/reader-cover.js',
  '/v35/reader.css',
  '/v35/friends-reading.js',
  '/v35/feed-snapshot.js',
  '/v35/social-kit.js',
  '/v35/voice.js',
  '/v35/frame-viewer.js',
  '/v35/profile.js',
  '/v35/messages/bits.js',
  '/v35/messages/store.js',
  '/v35/messages/local-store.js',
  '/v35/messages/timeline.js',
  '/v35/messages/receipts.js',
  '/v35/messages/activity.js',
  '/v35/messages/notices.js',
  '/v35/messages/info.js',
  '/v35/messages/send.js',
  '/v35/messages/thread.js',
  '/v35/messages/hub.js',
  '/v35/messages/sealed-store.js',
  '/v35/messages/sealed-ui.js',
  '/v35/moment/wire.js',
  '/v35/moment/quiet.js',
  '/v35/moment/stars.js',
  '/v35/moment/card.js',
  '/v35/moment/moments.js',
  '/v35/profile-theme.js',
  '/v35/profile-top.js',
  '/v35/problem-report.js',
  '/v35/profile-color.js',
  '/v35/profile-color-picker.js',
  '/v35/profile-contrast.js',
  '/v35/profile-appearance.js',
  '/v35/profile-editor.js',
  '/v35/media-encode.js',
  '/vendor/gifenc.js',
  '/lib/identity.js',
  '/avatars/meshal.webp',
  '/avatars/d7m.webp',
  '/avatars/man.webp',
  '/v35/profile.css',
  '/v35/together.js',
  '/v35/together.css',
  '/lib/together/room.js',
  '/lib/together/sync.js',
  '/lib/together/art.js',
  '/lib/together/follow.js',
  '/v35/majlis.css',
  '/v35/messages.css',
  '/v35/anime.css',
  '/v35/cinema.css',
  '/v35/home-look.css',
  '/v35/home-stage.css',
  '/v35/work-polish.css',
  '/v35/discover-world.css',
  '/v35/season-world.css',
  '/v35/home-rows.css',
  '/v35/settings-look.css',
  '/v35/server-sheet.css',
  '/v35/server-sheet.js',
  '/v35/manga.css',
  '/v35/anime.js',
  '/v35/anime/library.js',
  '/v35/anime/known-details.js',
  '/v35/anime/playback.js',
  '/v35/anime/sources.js',
  '/v35/anime/episodes.js',
  '/v35/anime/work-page.js',
  '/v35/anime/my-list.js',
  '/v35/anime/home.js',
  '/v35/anime/cards.js',
  '/v35/anime/bits.js',
  '/v35/anime-today.js',
  '/v35/anime-episodes.js',
  '/v35/anime-episode-controls.js',
  '/v35/anime-episodes.css',
  '/v35/work-dom.js',
  '/v35/episode-marks.js',
  '/v35/cinema.js',
  '/v35/cinema/discover.js',
  '/v35/cinema/playback.js',
  '/v35/cinema/header-tools.js',
  '/v35/cinema/source-perf.js',
  '/v35/cinema/update-probes.js',
  '/v35/cinema/prewarm.js',
  '/v35/cinema/sources.js',
  '/v35/cinema/home.js',
  '/v35/cinema/hero.js',
  '/v35/cinema/cards.js',
  '/v35/cinema/bits.js',
  '/v35/cinema/story.js',
  '/v35/cinema/addon-rows-view.js',
  '/v35/cinema/season-first.js',
  '/v35/cinema/watched.js',
  '/v35/cinema/account.js',
  '/v35/cinema/storage.js',
  '/v35/watch-menu.js',
  '/lib/together/offset-controls.js',
  '/v35/collapse-hero.js',
  '/v35/appearance.js',
  '/v35/experience.js',
  '/v35/settings-center.js',
  '/v35/live-preview/index.js',
  '/v35/live-preview/demo-works.js',
  '/v35/live-preview/realm.js',
  '/v35/settings/home-studio.js',
  '/v35/settings/appearance-studio.js',
  '/v35/settings/own-art.js',
  '/v35/settings/overview.js',
  '/v35/settings/scope.js',
  '/v35/settings/heads.js',
  '/v35/settings/sketch.js',
  '/v35/settings/kit.js',
  '/v35/settings/language-picker.js',
  '/v35/settings/sortable.js',
  '/v35/settings/tune.js',
  '/v35/settings/pages.js',
  '/v35/settings/previews.js',
  '/v35/settings/rows.js',
  '/v35/settings/server-page.js',
  '/v35/settings/trust-page.js',
  '/v35/settings/catalog-picker.js',
  '/v35/settings/source-settings.js',
  '/v35/settings/set-editor.js',
  '/v35/settings/rights-marks.js',
  '/v35/settings/rights-page.js',
  '/v35/unified-home.js',
  '/v35/work-looks.js',
  '/v35/manga-work.js',
  '/v35/logo-layer.js',
  '/v35/anime-discover.js',
  '/v35/anime-account.js',
  '/v35/wide.css',
  '/v35/experience.css',
  '/v35/unified-view.css',
  '/v35/unified-look.css',
  '/v35/desktop-browse.css',
  '/v35/desktop-work.css',
  '/v35/glass.css',
  '/v35/glass.js',
  '/v35/glass-lens.js',
  '/v35/unified-view.js',
  '/v35/unified-library.css',
  '/v35/insights.css',
  '/v35/unified-library.js',
  '/v35/unified-search.css',
  '/v35/cards.css',
  '/v35/unified-discover.css',
  '/v35/unified-discover.js',
  '/v35/unified-search.js',
  '/v35/library-model.js',
  '/v35/work-menu.js',
  '/v35/human-sources.js',
  '/v35/downloads.js',
  '/v35/downloads/manage.js',
  '/v35/downloads/details.js',
  '/v35/downloads/delete.js',
  '/v35/downloads/work-link.js',
  '/v35/downloads/on-device.js',
  '/v35/downloads/active.js',
  '/v35/downloads/page.js',
  '/v35/downloads/host.js',
  '/v35/downloads/tracks.js',
  '/v35/downloads/words.js',
  '/v35/downloads/work-sheet.js',
  '/v35/storage-view.js',
  '/v35/downloads.css',
  '/lib/downloads/index.js',
  '/lib/downloads/manager.js',
  '/lib/downloads/model.js',
  '/lib/downloads/units.js',
  '/lib/downloads/smart.js',
  '/lib/downloads/store.js',
  '/lib/downloads/manga-driver.js',
  '/lib/downloads/video-driver.js',
  '/lib/downloads/art.js',
  '/lib/downloads/local-reader.js',
  '/lib/downloads/offline-engine.js',
  '/lib/reader-engine.js',
  '/v35/addons.css',
  '/v35/addons-v7.css',
  '/v35/addons-v7.js',
  '/v35/addons-hub.js',
  '/account.css',
  '/v35/side-dock.js',
  '/v35/sections.js',
  '/v35/updates-view.js',
  '/v35/latest-hub.js',
  '/v35/motion.js',
  '/v35/motion-system.js',
  '/v35/rail-motion.js',
  '/v35/page-motion.js',
  '/v35/dock.js',
  '/v35/discover/world.js',
  '/v35/discover/summit.js',
  '/v35/discover/search.js',
  '/v35/discover/scene.js',
  '/v35/discover/pick.js',
  '/v35/discover/parts.js',
  '/v35/discover/news.js',
  '/v35/discover/browse.js',
  '/v35/discover/english.js',
  '/v35/shared-element.js',
  '/v35/home-catalogs.js',
  '/v35/card-life.js',
  '/v35/card-paths.js',
  '/v35/card-window.js',
  '/v35/logo-mark.js',
  '/v35/story.js',
  '/v35/clip-text.js',
  '/v35/sure.js',
  '/v35/arrival.js',
  '/v35/insights-model.js',
  '/v35/insights-person.js',
  '/v35/live-listing.js',
  '/v35/visitor.js',
  '/v35/english-only.js',
  '/v35/profile/seal.js',
  '/v35/profile/shelves.js',
  '/v35/extras/filler.js',
  '/v35/extras/index.js',
  '/v35/extras/left.js',
  '/v35/extras/pages.js',
  '/v35/extras/shield.js',
  '/lib/anime-meta.js',
  '/lib/anime-engine.js',
  '/lib/moment-time.js',
  '/lib/moment.js',
  '/lib/anime-title.js',
  '/lib/discovery-diagnostics.js',
  '/lib/diagnostics-ui.js',
  '/lib/perf-monitor.js',
  '/lib/anime-imdb.js',
  '/lib/anime-art.js',
  '/lib/official-art.js',
  '/lib/same-frame.js',
  '/lib/watched-ranges.js',
  '/lib/start-memory.js',
  '/lib/anime-genre-art.js',
  '/lib/recent-searches.js',
  '/lib/cinema-meta.js',
  '/lib/cinema-match.js',
  '/lib/cinema-fast.js',
  '/lib/cinema-identity.js',
  '/lib/source-states.js',
  '/lib/update-engine.js',
  '/lib/update-decision.js',
  '/lib/latest-store.js',
  '/lib/lettering-packs.js',
  '/lib/lettering.js',
  '/lib/luna-core.js',
  '/lib/luna-device.js',
  '/lib/digest.js',
  '/lib/latest-migrate.js',
  '/lib/latest-engine.js',
  '/lib/latest-runner.js',
  '/lib/latest-threads.js',
  '/addons/latest-providers.js',
  '/lib/follow-time.js',
  '/lib/watch-position.js',
  '/lib/watch-recovery.js',
  '/lib/storage-relief.js',
  '/lib/extensions-transfer.js',
  '/lib/extension-sync.js',
  '/lib/extension-consent.js',
  '/lib/backup.js',
  '/lib/passport-file.js',
  '/lib/release.js',
  '/lib/capabilities.js',
  '/lib/migrations.js',
  '/anime/sources.json',
  '/manifest.webmanifest',
  '/fonts/NotoSansArabic.var.woff2',
  '/fonts/VantaraDisplay.woff2',
  '/fonts/Inter-Latin.var.woff2',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  // قناع شعار «من يتابع؟»: بدونه يظهر مربّعٌ ملوّن مكان الشعار دون اتصال
  '/icons/logo-mark.png',
  // الـPWA (pwa/): جسور الويب ومحركات المصادر والكاش. تُستورد في المتصفح وحده،
  // وتُخزَّن هنا ليفتح التطبيق دون اتصال على آخر ما رآه.
  '/pwa/boot.js',
  '/pwa/bridges/anime.js',
  '/pwa/bridges/manga.js',
  '/pwa/cache/images.js',
  '/pwa/cache/store.js',
  '/lib/idb-store.js',
  '/lib/account-prefs.js',
  '/lib/languages.js',
  '/lib/prefs.js',
  '/lib/track-choice.js',
  '/lib/catalog-art.js',
  '/lib/home-catalogs.js',
  '/lib/roomy-storage.js',
  '/lib/work-logos.js',
  '/lib/anilist-shelf.js',
  '/lib/frame-pages.js',
  '/lib/deadline.js',
  '/lib/image-heal.js',
  '/lib/addon-pages.js',
  '/lib/catalog-sets.js',
  '/lib/insight-privacy.js',
  '/lib/dex-fetch.js',
  '/lib/manga-kinds.js',
  '/lib/qr.js',
  '/lib/servers-look.js',
  '/lib/credits.js',
  '/lib/cover-band.js',
  '/lib/manga-wide.js',
  '/lib/nudity-gate.js',
  '/lib/nudity-list.js',
  '/lib/near-names.js',
  '/lib/second-index.js',
  '/lib/freeze-log.js',
  '/lib/json-parts.js',
  '/lib/conversations.js',
  '/lib/message-crypto.js',
  '/lib/message-keys.js',
  '/lib/update-mark.js',
  '/lib/spotless.js',
  '/lib/letter-hand.js',
  '/lib/reach.js',
  '/lib/link/clients.js',
  '/lib/link/index.js',
  '/lib/link/mine.js',
  '/lib/link/plan.js',
  '/lib/link/services.js',
  '/lib/tune/index.js',
  '/lib/tune/languages.js',
  '/lib/tune/player.js',
  '/lib/tune/extras.js',
  '/lib/tune/watching.js',
  '/lib/tune/downloads.js',
  '/lib/tune/look.js',
  '/lib/tune/reading.js',
  '/lib/tune/lettering.js',
  '/lib/tune/torrent.js',
  '/pwa/net/endpoint.js',
  '/pwa/net/fetcher.js',
  '/pwa/platform.js',
  '/pwa/player/player.css',
  '/pwa/player/player.js',
  '/pwa/runtime.js',
  '/pwa/sources/contract.js',
  '/pwa/sources/crypto.js',
  '/pwa/sources/dates.js',
  '/pwa/sources/defs.json',
  '/pwa/sources/allow.json',
  '/pwa/sources/dom.js',
  '/pwa/sources/engines/index.js',
  '/pwa/sources/engines/madara.js',
  '/pwa/sources/engines/iken.js',
  '/pwa/sources/engines/mangadex.js',
  '/pwa/sources/engines/mangaswat.js',
  '/pwa/sources/engines/mangathemesia.js',
  '/pwa/sources/engines/teamx.js',
  '/pwa/sources/engines/zeistmanga.js',
  '/pwa/sources/hosts.js',
  '/pwa/sources/registry.js',
  '/pwa/sources/detect.js',
  '/pwa/update.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (!BUNDLED) {
        const cache = await caches.open(VERSION);
        // addAll ذرّية: ملف واحد يفشل ⇒ لا تثبيت، وهذا مقصود حتى لا تبقى
        // قشرة نصف مخزّنة تُخدم لاحقًا
        await cache.addAll(SHELL);
      }
      // الـAPK: يتفعّل فورًا كما كان. الويب: ينتظر حتى يضغط الشخص «تحديث»
      // (رسالة skip-waiting) أو يُغلق التطبيق — لا تحديث يكسر جلسة مفتوحة.
      if (BUNDLED) await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      // داخل الـAPK يُمسح كل شيء، ومنه ما خزّنته نسخة أقدم من هذا الملف —
      // وهذا ما يفكّ جهازًا عالقًا على واجهة قديمة بلا مسح بيانات التطبيق.
      const doomed = BUNDLED ? names : names.filter((name) => name !== VERSION && !KEEP.includes(name));
      await Promise.all(doomed.map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

/** رسالة من الصفحة لتفعيل نسخة جديدة فورًا بدل انتظار إغلاق كل التبويبات. */
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') void self.skipWaiting();
});

const isShellRequest = (url) =>
  SHELL.includes(url.pathname) ||
  url.pathname.startsWith('/icons/') ||
  url.pathname.startsWith('/fonts/') ||
  url.pathname.startsWith('/lib/') ||
  url.pathname.startsWith('/pwa/') ||
  url.pathname.startsWith('/screens/');

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // أصل آخر: لا شأن لنا به
  if (url.origin !== self.location.origin) return;

  // داخل الـAPK لا اعتراض: الطلب يذهب إلى خادم Capacitor المحلي فيقرأ ملف
  // الحزمة الحالي. وهذا وحده يضمن أن تحديث الـAPK يصل الشاشة.
  if (BUNDLED) return;

  // كل ما هو مصادَق عليه يمر إلى الشبكة ولا يُلمس
  if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/health')) return;

  // صور المصادر في الـPWA: من الكاش أولًا، وإلا مباشرة من المصدر، والجالب احتياطي فقط
  if (url.pathname === '/__img') {
    event.respondWith(sourceImage(url));
    return;
  }

  // التنقّل: **الكاش أولًا**.
  //
  // كان هذا المسار شبكة أولًا ليصل التحديث فورًا، وثمنه أن كل إقلاع بارد
  // ينتظر الشبكة قبل أول بكسل — على شبكة جوال متذبذبة تعني شاشة بيضاء
  // ثوانيَ، وهي أول ما يحكم به المستخدم على التطبيق.
  //
  // العامل الجديد ينزّل القشرة كاملة في كاش منفصل. لا نكتب ملفات النسخة
  // الجديدة في كاش العامل القديم قبل تطبيق التحديث.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        const cached = await cache.match('/');

        if (cached) return cached;
        const fromNetwork = fetch(request)
          .then((response) => {
            if (response.ok) void cache.put('/', response.clone());
            return response;
          })
          .catch(() => undefined);

        // أول زيارة في حياة الجهاز: لا قشرة مخزَّنة بعد، فالشبكة هي الطريق
        return (await fromNetwork) ?? Response.error();
      })(),
    );
    return;
  }

  if (!isShellRequest(url)) return;

  // القشرة المثبتة ثابتة؛ العامل الجديد ينزّل التحديث في كاش منفصل.
  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      const cached = await cache.match(request);

      if (cached) return cached;
      const revalidate = fetch(request)
        .then((response) => {
          if (response.ok) void cache.put(request, response.clone());
          return response;
        })
        .catch(() => undefined);

      return (await revalidate) ?? Response.error();
    })(),
  );
});

// ───────────────────── صور المصادر (PWA فقط) ─────────────────────
//
// الواجهة تضع `<img src="/__img?u=…&r=…">` (pwa/cache/images.js). هنا:
//   - موجودة في كاش الصور ⇒ تُرد فورًا، بلا شبكة (وتعمل دون اتصال).
//   - غير موجودة ⇒ مباشرة من المصدر إن ثبت طريق مضيفها، وإلا عبر الجالب (انظر «الجلب المباشر أولًا»).
//   - الكاش محدود: أكثر من MAX_IMAGES أو تجاوز نصف حصة الموقع ⇒ يُحذف الأقل استعمالًا.
// المفتاح رابط الصورة الأصلي وحده (بلا الإذن ولا المرجع)، فتجديد الإذن لا يفرغه.

const MAX_IMAGES = 2500;
let lastTrim = 0;

async function pwaConfig() {
  const cache = await caches.open(PWA_CONFIG_CACHE);
  const hit = await cache.match('/__pwa/config');
  if (!hit) return null;
  try {
    return await hit.json();
  } catch {
    return null;
  }
}

async function sourceImage(url) {
  const source = url.searchParams.get('u') ?? '';
  const key = new Request(`/__img?u=${encodeURIComponent(source)}`);
  const cache = await caches.open(IMAGE_CACHE);
  const hit = await cache.match(key);
  if (hit) {
    // LRU تقريبي (#323 U-18): القراءة لا تغيّر ترتيب keys()، فالغلاف المفتوح كل يوم كان يُكنس قبل غلاف رأيته
    // مرة. إعادة حفظه تنقله لآخر الترتيب؛ مرة في اليوم على الأكثر لكل صورة (لا كتابة مع كل عرض).
    if (Date.now() - (Number(hit.headers.get(USED_HEADER)) || 0) > TOUCH_MS) void touchImage(cache, key, hit.clone());
    return hit;
  }
  if (!/^https?:\/\//.test(source)) return new Response(null, { status: 503 });

  const config = await pwaConfig();
  const referer = url.searchParams.get('r');
  const host = new URL(source).host;
  const edge = () => edgeImage(source, referer, config);

  // طريق المضيف: مباشر أولًا ما دام مثبتًا، والجالب احتياطي فقط
  const routes = await imageRoutes();
  let route = routes.get(host);
  if (!route || (route.via === 'edge' && Date.now() - route.at > EDGE_RETRY_MS)) {
    const pending = probes.get(host);
    if (pending) route = await pending; // طلبات المضيف نفسه تنتظر قرارًا واحدًا لا تكرره
    else {
      const probe = proveDirect(source, edge);
      probes.set(host, probe.then(({ via }) => routes.get(host) ?? { via }));
      try {
        const out = await probe;
        if (out.via) await setRoute(host, out.via);
        if (out.image) return store(cache, key, out.image);
        return out.raw ?? new Response(null, { status: 504 });
      } finally {
        probes.delete(host);
      }
    }
  }

  if (route?.via === 'direct') {
    const direct = await directImage(source);
    if (direct) return store(cache, key, direct);
    // المباشر سقط لهذا المضيف: الجالب، ويُخفض المضيف إن نجح الجالب وحده (بلا اتصال يسقط الاثنان فلا يتغير شيء)
    const out = await edge();
    if (out.image) {
      await setRoute(host, 'edge');
      return store(cache, key, out.image);
    }
    return out.raw ?? new Response(null, { status: 504 });
  }
  const out = await edge();
  return out.image ? store(cache, key, out.image) : (out.raw ?? new Response(null, { status: 504 }));
}

// ───── الجلب المباشر أولًا (المرحلة الثالثة، 16 نوفمبر) ─────
//
// كانت كل صورة مانجا في الويب تمر بالجالب (Cloudflare Worker). الآن لكل مضيف صور طريق محفوظ:
//   - أول صورة من مضيف مجهول تُجلب مباشرة **وعبر الجالب معًا**، ويُعتمد المباشر فقط إن أعاد البايتات
//     نفسها. مضيف يحمي صوره يعيد للمتصفح صورة بديلة سليمة الترويسة (hotlink placeholder)، فنجاح
//     الاستجابة وحده ليس دليلًا. والمستخدم يرى صورة الجالب في هذه المرة، فلا يرى بديلًا خاطئًا أبدًا.
//   - المضيف المثبت مباشرًا يُجلب مباشرة وحده. ويسقط إلى الجالب إن فشل وينخفض طريقه.
//   - المضيف الذي يرفض (CORS أو 403 أو بايتات مختلفة) يبقى على الجالب، ويُعاد اختباره بعد EDGE_RETRY_MS.
//   - الطريق محفوظ في كاش الإعداد، فلا تتكرر المحاولة مع كل صفحة ولا بعد إعادة فتح التطبيق.
// الصورة «تُعرض فعلًا» = نوعها image/ وحجمها غير صفر، وتُفك فعلًا (createImageBitmap) حيث يتاح ذلك.

const ROUTES_KEY = '/__pwa/img-routes';
const EDGE_RETRY_MS = 3 * 86_400_000;
const DIRECT_TIMEOUT_MS = 8000;
const probes = new Map();
let routeMap = null;

async function imageRoutes() {
  if (routeMap) return routeMap;
  routeMap = new Map();
  try {
    const hit = await (await caches.open(PWA_CONFIG_CACHE)).match(ROUTES_KEY);
    const saved = hit ? await hit.json() : null;
    for (const [host, route] of Object.entries(saved ?? {})) {
      if ((route?.via === 'direct' || route?.via === 'edge') && Number.isFinite(route.at)) routeMap.set(host, route);
    }
  } catch {
    // كاش تالف أو محجوب: نبدأ من جديد، والجالب يبقى يعمل
  }
  return routeMap;
}

async function setRoute(host, via) {
  const routes = await imageRoutes();
  if (routes.get(host)?.via === via && via === 'direct') return;
  routes.set(host, { via, at: Date.now() });
  try {
    await (await caches.open(PWA_CONFIG_CACHE)).put(ROUTES_KEY, new Response(JSON.stringify(Object.fromEntries(routes)), { headers: { 'content-type': 'application/json' } }));
  } catch {
    // يبقى في الذاكرة لهذه الجلسة
  }
}

async function readImage(response) {
  const type = response?.headers.get('content-type') ?? '';
  if (!response?.ok || !type.startsWith('image/')) return null;
  const blob = await response.blob();
  if (!blob.size) return null;
  if (typeof self.createImageBitmap === 'function') {
    try {
      (await self.createImageBitmap(blob)).close?.();
    } catch {
      return null; // بايتات لا تُفك: ليست صورة تُعرض
    }
  }
  return { blob, type };
}

async function directImage(source) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), DIRECT_TIMEOUT_MS);
  try {
    return await readImage(await fetch(source, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: abort.signal }));
  } catch {
    return null; // CORS أو شبكة أو مهلة: لا مباشر لهذه الصورة
  } finally {
    clearTimeout(timer);
  }
}

async function edgeImage(source, referer, config) {
  if (!config?.fetchBase || !config?.grant) return { image: null, raw: new Response(null, { status: 503 }) };
  const remote = new URL('/v1/media', config.fetchBase);
  remote.searchParams.set('u', source);
  if (referer) remote.searchParams.set('r', referer);
  remote.searchParams.set('g', config.grant);
  let response;
  try {
    response = await fetch(remote.toString(), { mode: 'cors', credentials: 'omit' });
  } catch {
    return { image: null, raw: new Response(null, { status: 504 }) };
  }
  const image = await readImage(response.clone()).catch(() => null);
  return { image, raw: image ? null : response };
}

async function sameBytes(a, b) {
  if (a.size !== b.size) return false;
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return false;
  return true;
}

/** أول صورة من مضيف: المباشر والجالب معًا، ويُعتمد المباشر إن طابق الجالب بايتًا ببايت. */
async function proveDirect(source, edge) {
  const [direct, viaEdge] = await Promise.all([directImage(source), edge()]);
  if (!viaEdge.image) {
    // الجالب غير متاح (بلا إذن أو ساقط): الصورة المباشرة تُعرض، ولا يُحفظ طريق لم يُثبت
    return direct ? { image: direct, via: null } : { image: null, raw: viaEdge.raw, via: null };
  }
  const proven = Boolean(direct) && (await sameBytes(direct.blob, viaEdge.image.blob));
  return { image: viaEdge.image, via: proven ? 'direct' : 'edge' };
}

async function store(cache, key, { blob, type }) {
  const stored = new Response(blob, { status: 200, headers: { 'content-type': type, 'cache-control': 'max-age=31536000', [USED_HEADER]: String(Date.now()) } });
  try {
    await cache.put(key, stored.clone());
  } catch {
    // القرص ممتلئ: نكنس بقوة، والصورة تُعرض على كل حال
    lastTrim = 0;
  }
  void trimImages();
  return stored;
}

const USED_HEADER = 'x-vantara-used';
const TOUCH_MS = 86_400_000;
async function touchImage(cache, key, response) {
  try {
    const body = await response.blob();
    const type = response.headers.get('content-type') ?? 'image/jpeg';
    await cache.put(key, new Response(body, { status: 200, headers: { 'content-type': type, 'cache-control': 'max-age=31536000', [USED_HEADER]: String(Date.now()) } }));
  } catch {
    // القرص ممتلئ أو الكاش أُغلق: يبقى في موضعه
  }
}

/** يحذف الأقل استعمالًا (ترتيب keys() بعد touchImage) حتى يرجع الكاش تحت الحد (مرة كل دقيقة على الأكثر). */
async function trimImages() {
  const now = Date.now();
  if (now - lastTrim < 60_000) return;
  lastTrim = now;
  const cache = await caches.open(IMAGE_CACHE);
  const keys = await cache.keys();
  let excess = keys.length - MAX_IMAGES;
  try {
    const { usage = 0, quota = 0 } = (await self.navigator.storage?.estimate?.()) ?? {};
    // فوق نصف الحصة: نحرر خُمس الصور أيضًا
    if (quota && usage > quota / 2) excess = Math.max(excess, Math.ceil(keys.length / 5));
  } catch {
    // بلا تقدير: العدد وحده يحكم
  }
  // keys() بترتيب الإدخال، وtouchImage يعيد إدخال ما يُقرأ: الأول هو الأقل استعمالًا
  for (const request of keys.slice(0, Math.max(0, excess))) await cache.delete(request);
}
