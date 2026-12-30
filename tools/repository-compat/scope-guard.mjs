/** Pin the current Debug baseline and admit only the explicitly reviewed integration seams. */
import {execFileSync} from 'node:child_process';
// Recovery sprint inherits the inspected Nov 1 Debug video-engine branch.
// This pin is not a claim that its live-provider or player gates passed.
const base='7a266dac8492471948931d3a4e1f600836b44b06';
const lines=execFileSync('git',['-c','core.quotePath=false','diff','--name-status','--no-renames',base],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
const prefixes=['extensions/runtime-core/','extensions/runtime-android/','tools/repository-compat/','docs/repository-compat/','docs/addons/',
  // Owner-requested logo source files (26 Nov 2026): design assets only, not used by any app build.
  'docs/brand/logo/'];
// Owner's server-delivery and installation journey regressions. Exact seams;
// no broad legacy allowance and no change to the pinned protection baseline.
const deliverySeams=[
  'android/app/src/main/kotlin/com/vantara/anime/stream/Prepared.kt',
  'android/app/src/test/java/com/vantara/anime/CinemaFastPathTest.kt',
  'android/app/src/test/java/com/vantara/plugins/NativeIconPngStoreTest.kt',
  'android/app/src/androidTest/java/com/vantara/anime/LiveDeliveryUiDeviceTest.kt',
  'apps/web/v35/anime-picker-lifecycle.test.js',
  'apps/web/v35/cinema-picker-lifecycle.test.js',
  'apps/web/v35/server-sheet-lifecycle.test.js','apps/web/v35/work-unrunnable-sources.test.js','apps/web/v35/page-visibility.test.js','apps/web/desktop/lobby.test.js',
  'apps/web/v35/shell-addon-navigation.test.js',
  '.github/workflows/addon-delivery-ui-qa.yml',
];
// Owner-authorized handoff verification: run the existing native playback gate on Debug too.
const seams=new Set(['apps/web/lib/config.js','apps/web/v35/appearance.js','apps/web/v35/appearance.test.js','apps/web/v35/settings-center.js','apps/web/v35/settings-glass-stable.test.js','tools/build-windows.mjs','.github/workflows/android-debug.yml','.github/workflows/web-debug.yml','apps/web/v35/source-ids.test.js','apps/web/lib/source-report.js','apps/web/lib/source-report.test.js','apps/web/v35/covers.js','apps/web/v35/covers.test.js','apps/web/lib/manga-evidence.js','services/sync-worker/src/source-reports.ts','services/sync-worker/src/source-reports.integration.test.ts','android/app/src/main/kotlin/com/vantara/plugins/CoverReferers.kt','android/app/src/test/java/com/vantara/plugins/CoverReferersTest.kt','apps/web/lib/work-identity.js','apps/web/lib/work-identity.test.js','apps/web/lib/work-evidence.js','apps/web/lib/work-evidence.test.js','apps/web/v35/work-identity-pipeline.test.js','apps/web/lib/catalog.js','apps/web/v35/update-chapter-loading.test.js','apps/web/lib/extension-sync.js','apps/web/lib/extension-sync.test.js','apps/web/v35/work-sources-discovery.test.js','android/app/src/main/kotlin/com/vantara/plugins/BuiltinMigration.kt','android/app/src/test/java/com/vantara/plugins/BuiltinMigrationTest.kt','apps/web/lib/builtin-migration.test.js','android/app/src/main/kotlin/com/vantara/plugins/LegacySourceIds.kt','android/app/src/test/java/com/vantara/plugins/LegacySourceIdsTest.kt','apps/desktop/cf-bridge.cjs','apps/desktop/cf-bridge.test.cjs','apps/desktop/engine-tools/VantaraExtensionJar.java','apps/desktop/engine-tools/vantara-extension-jar.jar','apps/desktop/engine-tools/vantara-extension-jar.json','apps/desktop/engine-tool.test.cjs','tools/build-engine-tool.mjs','android/app/src/test/java/com/vantara/anime/player/SidecarSubtitleTest.kt','android/app/src/main/kotlin/com/vantara/anime/player/SidecarSubtitle.kt','apps/web/desktop/first-party.test.js','apps/web/desktop/first-party.js','apps/desktop/first-party.test.cjs','apps/desktop/first-party.cjs','apps/web/lib/backup.test.js','apps/web/lib/backup.js','apps/desktop/test-fixtures/signed-rsa-v2.apk','apps/desktop/test-fixtures/signed-rsa-v2-update.apk','apps/desktop/test-fixtures/signed-ec-v3.apk','apps/desktop/suwayomi-smoke.cjs','apps/desktop/suwayomi-runtime.test.cjs','apps/desktop/suwayomi-runtime.cjs','apps/desktop/suwayomi-engine.test.cjs','apps/desktop/suwayomi-engine.cjs','apps/desktop/manga-repo.test.cjs','apps/desktop/manga-repo.cjs','apps/desktop/apk-signature.test.cjs','apps/desktop/apk-signature.cjs',"tools/build-bridge.mjs","apps/web/pwa/platform.js","apps/web/pwa/net/fetcher.js","apps/web/pwa/net/endpoint.test.js","apps/web/pwa/net/endpoint.js","apps/web/bridge/vantara-bridge.js","apps/web/lib/extensions-transfer.test.js","apps/web/lib/extensions-transfer.js","android/app/src/main/res/xml/file_paths.xml","android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherImages.kt","apps/web/desktop/addon-storage.test.js","docs/audits/STORAGE_ARCHITECTURE_PLAN.md","apps/web/lib/storage-relief.test.js","apps/web/lib/storage-relief.js","services/sync-worker/src/playback-positions.integration.test.ts","services/sync-worker/migrations/0052_playback_positions.sql","packages/domain/src/ownership.ts","packages/domain/src/ownership.test.ts","docs/VANTARA_DATA_OWNERSHIP.md","apps/web/lib/watch-position.test.js","apps/web/lib/watch-position.js","apps/web/lib/follow-time.test.js","apps/web/lib/follow-time.js","services/sync-worker/src/together-persist.test.ts","docs/audits/ZERO_BUILTIN_MIGRATION_PLAN.md","docs/audits/CLOUDFLARE_OPTIONAL_PLAN.md","apps/web/v35/home-refresh.test.js","android/app/src/test/java/eu/kanade/tachiyomi/network/SourceHostDnsTest.kt","android/app/src/test/java/dev/vantara/spike/SourceCompatRepairsTest.kt","android/app/src/test/java/com/vantara/plugins/MangaSelfUpdateTest.kt","android/app/src/main/kotlin/com/vantara/plugins/MangaSelfUpdate.kt","services/sync-worker/src/translation-batch.ts","services/sync-worker/src/translation-batch.integration.test.ts","services/sync-worker/src/collectors.ts","apps/web/v35/majlis-chat.js","apps/web/v35/card-reconcile.test.js","android/app/src/main/kotlin/eu/kanade/tachiyomi/network/HostRouting.kt","android/app/src/test/java/com/vantara/downloads/DownloadNoticeTest.kt","android/app/src/main/kotlin/com/vantara/downloads/DownloadNotice.kt","android/app/src/test/java/com/vantara/anime/SeekRecoveryTest.kt","android/app/src/main/kotlin/com/vantara/anime/player/SeekRecovery.kt","apps/web/pwa/bridges/manga.js","apps/web/pwa/bridges/manga-addon.test.js","apps/web/lib/chapter-store.test.js","apps/web/lib/chapter-store.js","android/app/src/test/java/com/vantara/plugins/SourceOwnershipTest.kt","android/app/src/test/java/com/vantara/plugins/ExtensionStateFileTest.kt","android/app/src/main/kotlin/com/vantara/plugins/FillerSources.kt","android/app/src/main/kotlin/com/vantara/plugins/ExtensionStateFile.kt","services/sync-worker/src/updates.integration.test.ts","apps/web/v35/works.test.js","apps/web/lib/update-engine.test.js","apps/web/lib/update-engine.js","apps/web/v35/rafiq.js","apps/web/lib/anime-genre-art.js","apps/web/lib/anilist.test.js","apps/web/lib/anilist.js",".github/workflows/windows-stable-companion.yml","services/sync-worker/src/secure-index.ts","services/sync-worker/src/secure-index.test.ts","services/sync-worker/src/admin.ts","services/sync-worker/src/admin.integration.test.ts","services/sync-worker/migrations/0051_admin_controls.sql","apps/web/screens/pin-pad.js","apps/web/screens/pin-forgot.test.js","apps/web/account.css","apps/web/lib/release.js","apps/web/lib/celebrate.test.js","apps/web/lib/celebrate.js","services/sync-worker/src/notify-device.ts","services/sync-worker/migrations/0050_notify_devices.sql","apps/web/lib/phone-notify.test.js","apps/web/lib/phone-notify.js","apps/web/lib/notifications.d.ts","apps/web/lib/notifications-text.test.js","android/app/src/main/res/drawable-xxxhdpi/ic_stat_vantara.png","android/app/src/main/res/drawable-xxhdpi/ic_stat_vantara.png","android/app/src/main/res/drawable-xhdpi/ic_stat_vantara.png","android/app/src/main/res/drawable-mdpi/ic_stat_vantara.png","android/app/src/main/res/drawable-hdpi/ic_stat_vantara.png","android/app/src/main/kotlin/com/vantara/notify/PhoneNotifier.kt","android/app/src/main/kotlin/com/vantara/notify/NotifyWorker.kt","android/app/src/main/kotlin/com/vantara/notify/NotifyPlugin.kt","services/sync-worker/src/updates.ts","services/sync-worker/src/notify-messages-units.integration.test.ts","packages/domain/src/notifications.ts","services/sync-worker/src/removed-works.integration.test.ts","services/sync-worker/migrations/0049_removed_works.sql","packages/domain/src/sync.ts","docs/VANTARA_TOGETHER.md","apps/web/v35/profile.css","apps/web/v35/accent-contrast.test.js","apps/web/lib/removed-works.test.js","apps/web/lib/removed-works.js","apps/web/lib/queue.js","apps/web/lib/episode-align.test.js","apps/web/lib/episode-align.js","apps/web/lib/cinema-match.test.js","apps/web/lib/cinema-match.js","apps/web/lib/adult-filter.js","android/app/src/test/java/com/vantara/anime/EpisodeAlignTest.kt","android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherSync.kt","android/app/src/main/kotlin/com/vantara/anime/episodes/EpisodeAlign.kt","apps/web/pwa/sources/engines/mangadex.test.js","apps/web/pwa/sources/engines/mangadex.js","android/app/src/test/java/com/vantara/anime/player/together/LobbyDimTest.kt","android/app/src/main/kotlin/com/vantara/anime/player/together/LobbyDim.kt","docs/audits/DOWNLOADS_AUDIT_2026-11-15.md","apps/web/lib/cinema-meta.test.js","apps/web/lib/cinema-identity.js","android/app/src/test/java/com/vantara/anime/player/SubtitleLabelsTest.kt","android/app/src/main/kotlin/com/vantara/anime/player/SubtitleLabels.kt","android/app/src/main/kotlin/com/vantara/addons/NativeAddonCandidates.kt",".github/workflows/addon-runtime.yml","apps/web/v35/server-sheet-add-source.test.js","apps/web/lib/source-entitlement.test.js","apps/web/lib/source-entitlement.js","apps/web/lib/extension-engine-entitlement.test.js","apps/web/v35/works.js","apps/web/lib/extension-engine.js","apps/web/app.js",".github/workflows/android-debug.yml","android/settings.gradle","android/app/build.gradle","android/app/src/main/kotlin/com/vantara/anime/AnimeEngine.kt","android/app/src/main/kotlin/com/vantara/anime/episodes/EpisodeResolver.kt","android/app/src/main/kotlin/com/vantara/anime/RuntimeSourceBinding.kt","android/app/src/main/kotlin/com/vantara/anime/bridge/AnimeEnginePlugin.kt","android/app/src/main/kotlin/com/vantara/anime/registry/Manifest.kt","apps/web/addons/cloudstream-runtime.js","apps/web/addons/cloudstream-runtime.test.js","apps/web/addons/native-catalog.js","apps/web/addons/runtime.js","apps/web/pwa/boot.js","android/app/src/test/java/eu/kanade/tachiyomi/network/HttpsUpgradeTest.kt","spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/HttpsUpgradeInterceptor.kt","android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/HttpsUpgradeInterceptor.kt","android/app/src/test/java/eu/kanade/tachiyomi/network/UncaughtLinkageTest.kt","spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/SourceCompatRepairs.kt","spike/extension-engine/app/build.gradle.kts","spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/UncaughtExceptionInterceptor.kt","android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/UncaughtExceptionInterceptor.kt","android/app/src/main/kotlin/dev/vantara/spike/SourceCompatRepairs.kt",".github/workflows/apk-sources-live.yml","spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt","android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt","apps/web/v35/work-looks.test.js","apps/web/v35/anime-hero-race.test.js","apps/web/v35/addon-profile-boot.test.js","android/app/src/test/java/com/vantara/plugins/ExtensionFailureTest.kt","android/app/src/main/kotlin/com/vantara/plugins/ExtensionFailure.kt","apps/web/lib/host-breaker.js","apps/web/lib/host-breaker.test.js","apps/web/lib/plugin-vault.js","apps/web/lib/plugin-vault.test.js","apps/web/lib/plugin-failure.js","apps/web/lib/plugin-failure.test.js","apps/web/pwa/sources/registry.js","apps/web/pwa/sources/plugin-persistence.test.js","apps/web/pwa/runtime.js","apps/web/desktop/runtime.js","apps/web/addons/registry.js","apps/web/addons/transport.js","apps/web/addons/persistent-addons.test.js","apps/web/addons/adapters/stremio.js","services/sync-worker/wrangler.toml","services/web-fetcher/wrangler.toml","spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/HostCircuitBreaker.kt","android/app/src/test/java/eu/kanade/tachiyomi/network/HostBreakerTest.kt","android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/HostCircuitBreaker.kt","spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/NetworkHelper.kt","android/app/src/main/kotlin/eu/kanade/tachiyomi/network/NetworkHelper.kt","android/app/src/main/kotlin/com/vantara/plugins/NativeExtensionIcons.kt","spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/FileExtensionLoader.kt","android/app/src/test/java/com/vantara/plugins/UserExtensionVaultTest.kt","android/app/src/test/java/com/vantara/plugins/RepoIndexTest.kt","android/app/src/main/kotlin/dev/vantara/spike/FileExtensionLoader.kt","android/app/src/main/kotlin/com/vantara/plugins/UserExtensions.kt",".github/workflows/web-debug.yml","apps/web/lib/route-validity.test.js","apps/web/lib/route-validity.js","apps/web/v35/cinema.test.js","apps/web/v35/cinema-playback.test.js","apps/web/v35/anime-playback.test.js","apps/web/lib/source-states.js","apps/web/lib/route-failure.test.js","apps/web/desktop/player.test.js","android/app/src/test/java/com/vantara/plugins/BuiltinSourceRefreshTest.kt","android/app/src/main/kotlin/com/vantara/plugins/BuiltinSourceRefresh.kt","android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt","android/app/src/test/java/com/vantara/anime/RockResolutionTest.kt","android/app/src/test/java/com/vantara/anime/RateAndResolveTest.kt","android/app/src/test/java/com/vantara/anime/ManifestFileTest.kt","tools/repository-safety.test.mjs","apps/web/pwa/sources/engines/index.js","apps/web/pwa/sources/defs.json","apps/web/anime/sources.json","apps/web/styles.css","apps/web/v35/together.css","apps/web/v35/majlis.css","apps/web/v35/rafiq.css","apps/web/v35/social.css","apps/web/v35/reader.css","apps/web/lib/anime-meta.test.js","apps/web/lib/anime-meta.js","apps/web/v35/work-looks.js","apps/web/v35/appearance.test.js","apps/web/v35/appearance.js","apps/web/v35/core.css","apps/web/v35/cinema.js","apps/web/lib/together/art.js","apps/web/lib/cinema-meta.js","apps/web/lib/anime-art.test.js","apps/web/lib/anime-art.js","apps/web/v35/icons.js","apps/web/v35/addons-v7.css","apps/web/lib/start-memory.js","apps/web/v35/cinema-releases.test.js","apps/web/v35/server-sheet.test.js","apps/web/v35/server-sheet.js","apps/web/v35/server-sheet.css","apps/web/v35/anime-depth.test.js","apps/web/v35/anime-depth.js","apps/web/v35/collapse-hero.test.js","apps/web/v35/collapse-hero.js","apps/web/v35/cinema.css","apps/web/v35/anime.js","apps/web/v35/anime.css","apps/web/v35/anime-work.test.js","apps/web/addons/runtime.test.js","apps/web/addons/native-catalog.test.js","apps/web/addons/native-runtime.js","apps/web/addons/native-runtime.test.js","apps/web/lib/anime-engine.js","apps/web/v35/addons-v7.js","apps/web/v35/addons-v7.test.js","apps/web/v35/shell.js","apps/web/addons/work-view.js","apps/web/addons/work-view.test.js","android/app/src/main/kotlin/com/vantara/verification/VerificationActivity.kt","apps/web/lib/source-verification.js","apps/web/lib/source-verification.test.js","apps/web/v35/anime.js","apps/web/v35/anime-verification-silent.test.js","apps/web/sw.js","tools/android-debug/webview-proof.mjs","tools/native-fingerprint.mjs",".github/workflows/spike-extension-engine.yml","android/.gitignore","tools/bundle-extensions.mjs",".github/workflows/debug-journeys.yml","tools/android-debug/journeys.mjs","tools/android-debug/journeys.sh","apps/web/v35/addons.css","apps/web/v35/source-mode.js","apps/web/v35/source-home.js","apps/web/v35/source-home.test.js","apps/web/lib/anime-engine-native-addons.test.js","apps/api/src/lib/sessions.atomic.test.ts","apps/web/pwa/player/player.test.js","apps/web/lib/together/lobby.test.js","android/app/src/test/java/com/vantara/anime/NextEpisodeWarmupTest.kt","android/app/src/main/kotlin/com/vantara/anime/player/NextEpisodeWarmup.kt","apps/web/desktop/boot.js","apps/web/desktop/boot.test.js","apps/web/desktop/source-fetcher.js"]);
// دمج فرع ويندوز و«مشاهدة معًا» في Debug (بإذن المالك، 14 نوفمبر): الملفات المراجعة بأسمائها، لا مجلدات كاملة.
// ويندوز (desktop وسير windows-debug)، والغرفة (together)، ومحدّث الجوال، وأدوات قياسها. مختبرة: الويب 2691/2691 والسلامة 55/55.
for (const path of [".github/workflows/apk-room-shots.yml", ".github/workflows/windows-debug.yml", ".github/workflows/windows-torrent-ab.yml", ".gitignore", "android/app/src/androidTest/java/com/vantara/anime/player/TogetherRoomScreensDeviceTest.kt", "android/app/src/androidTest/java/com/vantara/anime/player/SeekPreviewScreensDeviceTest.kt", "android/app/src/main/kotlin/com/vantara/anime/player/SeekPreview.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentDataSource.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentEngine.kt", "android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherClient.kt", "android/app/src/main/kotlin/com/vantara/plugins/AppUpdatePlugin.kt", "android/app/src/debug/res/values/ic_launcher_background.xml","apps/desktop/assets/vantara-debug.ico", "apps/desktop/assets/vantara-debug.png", "apps/desktop/channel.cjs", "apps/desktop/channel.test.cjs", "apps/desktop/main.cjs", "apps/desktop/overlay-preload.cjs", "apps/desktop/player-overlay.cjs", "apps/desktop/preload.cjs", "apps/desktop/preload.test.cjs", "apps/desktop/src/services.mjs", "apps/desktop/src/services.test.mjs", "apps/desktop/torrent-smoke.cjs", "apps/desktop/update-smoke.cjs", "apps/desktop/update-smoke.test.cjs", "apps/desktop/updater.cjs", "apps/desktop/updater.test.cjs", "apps/desktop/video-smoke.cjs", "apps/desktop/window-zoom.cjs", "apps/desktop/window-zoom.test.cjs", "apps/desktop/windows.nsi", "apps/web/desktop/engine.js", "apps/web/desktop/engine.test.js", "apps/web/desktop/lobby.js", "apps/web/desktop/overlay.css", "apps/web/desktop/player.css", "apps/web/desktop/player.js", "apps/web/desktop/together-player.js", "apps/web/desktop/together-player.test.js", "apps/web/desktop/update-check.js", "apps/web/desktop/update-check.test.js", "apps/web/lib/notifications.js", "apps/web/lib/notifications.test.js", "apps/web/lib/together/lobby.js", "apps/web/lib/together/room.js", "apps/web/lib/together/room.test.js", "apps/web/lib/updater.js", "apps/web/lib/updater.test.js", "apps/web/pwa/player/player.css", "apps/web/pwa/player/together-lobby.test.js", "apps/web/pwa/player/together-player.js", "apps/web/pwa/player/together-player.test.js", "apps/web/v35/desktop-browse.css", "apps/web/v35/desktop-work.css", "apps/web/v35/together-invite-flow.test.js", "apps/web/v35/together-regression.test.js", "apps/web/v35/together.js", "apps/web/v35/work-detail-fallback.test.js", "docs/audits/TOGETHER_AUDIT_2026-11-14.md", "docs/handoff/WINDOWS_DEBUG_HANDOFF.md", "services/sync-worker/src/together-core.test.ts", "services/sync-worker/src/together-core.ts", "tools/build-windows-debug-icon.py", "tools/build-windows.mjs", "tools/desktop-audit/.gitignore", "tools/desktop-audit/audit-full.cjs", "tools/desktop-audit/audit-work.cjs", "tools/desktop-audit/audit.cjs", "tools/desktop-audit/banner-ab.cjs", "tools/desktop-audit/banner.cjs", "tools/desktop-audit/cnplay.cjs", "tools/desktop-audit/compose-full.cjs", "tools/desktop-audit/compose.cjs", "tools/desktop-audit/crawl.cjs", "tools/desktop-audit/desktop-harness.cjs", "tools/desktop-audit/dump-work.cjs", "tools/desktop-audit/dumpsel.cjs", "tools/desktop-audit/eval-work.cjs", "tools/desktop-audit/frames.py", "tools/desktop-audit/gallery.cjs", "tools/desktop-audit/homes.cjs", "tools/desktop-audit/loading-shots.cjs", "tools/desktop-audit/make-manga-fixture.sh", "tools/desktop-audit/manga-probe.cjs", "tools/desktop-audit/play-art.cjs", "tools/desktop-audit/player-shots.cjs", "tools/desktop-audit/probe-nav.cjs", "tools/desktop-audit/probe-settings.cjs", "tools/desktop-audit/quad.py", "tools/desktop-audit/review-shot.cjs", "tools/desktop-audit/runhomes.sh", "tools/desktop-audit/scroll-frames.cjs", "tools/desktop-audit/sizes.cjs", "tools/desktop-audit/stitch.py", "tools/desktop-audit/strips.py", "tools/desktop-audit/summarize.py", "tools/desktop-audit/tile.py", "tools/desktop-audit/tour.cjs", "tools/desktop-audit/unified.cjs", "tools/together/latency-bench.mjs", "tools/together/lobby-flicker.cjs", "tools/together/mockups/room-mockup.html", "tools/together/windows-player-browser.cjs", "tools/torrent-host/CMakeLists.txt", "tools/torrent-host/host.test.mjs", "tools/torrent-host/loopback-bench.mjs", "tools/torrent-host/swarm-ab.mjs", "tools/torrent-host/torrent-file.mjs", "tools/torrent-host/torrent-file.test.mjs", "tools/torrent-host/vantara-torrent.cpp", "tools/verify-windows-install.ps1", "tools/verify-windows-runtime.ps1", "tools/verify-windows-update.ps1"]) seams.add(path);
for(const path of deliverySeams)seams.add(path);
// جولة 27 نوفمبر بأمر المالك (P0 هوية الفصول، البحث، فصل الإضافات، تحقق Cloudflare، آخر التحديثات المرحلة 1): ملفات بأسمائها.
for(const path of ['apps/web/v35/feed-snapshot.js','apps/web/v35/feed-snapshot.test.js','apps/web/lib/update-decision.js','apps/web/lib/update-decision.d.ts','apps/web/lib/update-decision.test.js','docs/design/addons-v1.2.6/README.ar.md','docs/design/addons-v1.2.6/concept.js','docs/plans/2026-11-26-local-latest-updates.ar.md','docs/plans/MASTER_PLAN_20261127.ar.md','docs/plans/REPORT_20261127_NIGHT.ar.md','docs/repository-compat/BUNDLED_SOURCE_SEPARATION.md'])seams.add(path);
// آخر التحديثات المحلي، المرحلة 2 (27 نوفمبر): المخزن الدائم بعقد واحد (IndexedDB وSQLite ويندوز وأندرويد) وقناته في ويندوز
for(const path of ['apps/web/lib/latest-store.js','apps/web/lib/latest-store.test.js','apps/desktop/latest-store.cjs','apps/desktop/main.cjs','apps/desktop/preload.cjs','docs/plans/2026-11-26-local-latest-updates.ar.md','docs/plans/2026-11-27-latest-updates-execution.ar.md','android/app/src/main/kotlin/com/vantara/plugins/LatestStorePlugin.kt','android/app/src/test/java/com/vantara/plugins/LatestRulesTest.kt','android/app/src/main/java/com/vantara/app/MainActivity.java','android/app/build.gradle','apps/web/lib/latest-migrate.js','apps/web/lib/latest-migrate.test.js','apps/web/v35/shell.js','apps/web/addons/latest-providers.js','apps/web/addons/latest-providers.test.js','apps/web/lib/latest-engine.js','apps/web/lib/latest-engine.test.js','apps/web/lib/latest-runner.js','apps/web/lib/latest-runner.test.js','apps/web/lib/update-engine.js','apps/web/lib/update-engine-local.test.js','apps/web/lib/latest-threads.js','apps/web/lib/latest-threads.test.js','services/sync-worker/src/latest-threads.ts','services/sync-worker/src/latest-threads.integration.test.ts','services/sync-worker/migrations/0053_latest_threads.sql','services/sync-worker/src/index.ts','services/sync-worker/src/accounts.ts','packages/domain/src/ownership.ts','docs/VANTARA_DATA_OWNERSHIP.md'])seams.add(path);
// مدير الإضافات v1.2.6 (27 نوفمبر): ترتيب المستخدم في السجل يحدد ترتيب المصادر بعد المفضّلة
for(const path of ['apps/web/addons/registry.js','apps/web/addons/registry.test.js','apps/web/v35/addons-hub.js','apps/web/v35/addons-hub.test.js'])seams.add(path);
// Owner-approved white VANTARA identity (27 Nov 2026): app icons regenerated by tools/build-icons.mjs from docs/brand/logo. Exact files only.
for(const path of ["android/app/src/debug/res/mipmap-hdpi/ic_launcher.png", "android/app/src/debug/res/mipmap-hdpi/ic_launcher_foreground.png", "android/app/src/debug/res/mipmap-hdpi/ic_launcher_round.png", "android/app/src/debug/res/mipmap-mdpi/ic_launcher.png", "android/app/src/debug/res/mipmap-mdpi/ic_launcher_foreground.png", "android/app/src/debug/res/mipmap-mdpi/ic_launcher_round.png", "android/app/src/debug/res/mipmap-xhdpi/ic_launcher.png", "android/app/src/debug/res/mipmap-xhdpi/ic_launcher_foreground.png", "android/app/src/debug/res/mipmap-xhdpi/ic_launcher_round.png", "android/app/src/debug/res/mipmap-xxhdpi/ic_launcher.png", "android/app/src/debug/res/mipmap-xxhdpi/ic_launcher_foreground.png", "android/app/src/debug/res/mipmap-xxhdpi/ic_launcher_round.png", "android/app/src/debug/res/mipmap-xxxhdpi/ic_launcher.png", "android/app/src/debug/res/mipmap-xxxhdpi/ic_launcher_foreground.png", "android/app/src/debug/res/mipmap-xxxhdpi/ic_launcher_round.png", "android/app/src/main/res/drawable-land-hdpi/splash.png", "android/app/src/main/res/drawable-land-mdpi/splash.png", "android/app/src/main/res/drawable-land-xhdpi/splash.png", "android/app/src/main/res/drawable-land-xxhdpi/splash.png", "android/app/src/main/res/drawable-land-xxxhdpi/splash.png", "android/app/src/main/res/drawable-port-hdpi/splash.png", "android/app/src/main/res/drawable-port-mdpi/splash.png", "android/app/src/main/res/drawable-port-xhdpi/splash.png", "android/app/src/main/res/drawable-port-xxhdpi/splash.png", "android/app/src/main/res/drawable-port-xxxhdpi/splash.png", "android/app/src/main/res/drawable/splash.png", "android/app/src/main/res/mipmap-hdpi/ic_launcher.png", "android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png", "android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png", "android/app/src/main/res/mipmap-mdpi/ic_launcher.png", "android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png", "android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png", "android/app/src/main/res/mipmap-xhdpi/ic_launcher.png", "android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png", "android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png", "android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png", "android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png", "android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png", "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png", "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png", "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png", "apps/desktop/assets/vantara-debug.ico", "apps/desktop/assets/vantara-debug.png", "apps/desktop/assets/vantara.ico", "apps/web/icons/apple-touch-icon.png", "apps/web/icons/favicon-32.png", "apps/web/icons/icon-192.png", "apps/web/icons/icon-512.png", "apps/web/icons/logo-mark.png", "apps/web/icons/maskable-192.png", "apps/web/icons/maskable-512.png", "apps/web/icons/pwa-apple-touch-icon.png", "apps/web/icons/pwa-favicon-32.png", "apps/web/icons/pwa-icon-192.png", "apps/web/icons/pwa-icon-512.png", "apps/web/icons/pwa-maskable-192.png", "apps/web/icons/pwa-maskable-512.png", "apps/web/sw.js", "tools/build-icons.mjs"])seams.add(path);
// Owner-authorized source page (13 Nov 2026): one source page with the official work identity. Exact files only.
for(const path of ['apps/web/v35/source-identity.js','apps/web/v35/source-identity.test.js','apps/web/v35/source-mode.test.js'])seams.add(path);
// VantaraList (27 نوفمبر): خطة هوية المانجا الموحدة وقياس تغطيتها
for(const path of ['docs/plans/2026-11-27-vantaralist.ar.md','docs/plans/2026-11-27-vantaralist-teamx-coverage.json'])seams.add(path);
// Owner-authorized discovery fixes, reviewed and tested in b8253ccf. Exact files only.
const discoveryGroupOneSeams=[
  "android/app/src/main/kotlin/com/vantara/anime/AnimeEngine.kt",
  "android/app/src/main/kotlin/com/vantara/anime/DiscoveryFailure.kt",
  "android/app/src/main/kotlin/com/vantara/anime/SearchPages.kt",
  "android/app/src/main/kotlin/com/vantara/anime/bridge/AnimeEnginePlugin.kt",
  "android/app/src/main/kotlin/com/vantara/anime/catalog/CatalogCrawler.kt",
  "android/app/src/main/kotlin/com/vantara/anime/episodes/EpisodeResolver.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlaybackWork.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt",
  "android/app/src/test/java/com/vantara/anime/CatalogCrawlerTest.kt",
  "android/app/src/test/java/com/vantara/anime/DiscoveryFailureTest.kt",
  "android/app/src/test/java/com/vantara/anime/EpisodeCacheGenerationTest.kt",
  "android/app/src/test/java/com/vantara/anime/SearchPagesTest.kt",
  "android/app/src/test/java/com/vantara/anime/player/PlaybackWorkTest.kt",
  "apps/web/addons/native-preparation.js",
  "apps/web/addons/native-preparation.test.js",
  "apps/web/lib/anime-engine.js",
  "apps/web/lib/anime-engine.test.js",
  "apps/web/lib/anime-title.js",
  "apps/web/lib/discovery-diagnostics.js",
  "apps/web/lib/discovery-diagnostics.test.js",
  "apps/web/sw.js",
  "apps/web/v35/anime-account.js",
  "apps/web/v35/anime-account.test.js",
  "apps/web/v35/anime-picker-lifecycle.test.js",
  "apps/web/v35/anime-playback.test.js",
  "apps/web/v35/anime-work.test.js",
  "apps/web/v35/anime.js",
  "apps/web/v35/work-looks.js",
  "apps/web/v35/work-looks.test.js",
  "docs/addons/DISCOVERY_GROUP1_20261103.ar.md"
];
for(const path of discoveryGroupOneSeams)seams.add(path);


// Owner-authorized focused diagnostics visibility and floating-card visual corrections.
const visualUiSeams = [
  "apps/web/v35/cinema-picker-lifecycle.test.js",
  "apps/web/desktop/overlay.js",
  "apps/web/desktop/overlay.test.js",
  "apps/web/pwa/player/player.js",
  ".github/workflows/runtime-app-debug.yml",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt",
  "android/app/src/main/kotlin/com/vantara/plugins/DiagnosticVisibility.kt",
  "android/app/src/main/kotlin/com/vantara/plugins/SystemUiPlugin.kt",
  "android/app/src/test/java/com/vantara/plugins/DiagnosticVisibilityTest.kt",
  "apps/web/lib/diagnostics-ui.js",
  "apps/web/lib/diagnostics-ui.test.js",
  "apps/web/sw.js",
  "apps/web/v35/addons-v7.js",
  "apps/web/v35/addons-v7.test.js",
  "apps/web/v35/addons-view.js",
  "apps/web/v35/addons-view.test.js",
  "apps/web/v35/anime-work.test.js",
  "apps/web/v35/anime.css",
  "apps/web/v35/anime.js",
  "apps/web/v35/cinema.js",
  "apps/web/v35/icons.js",
  "apps/web/v35/logo-layer.js",
  "apps/web/v35/logo-layer.test.js",
  "apps/web/v35/server-sheet.js",
  "apps/web/v35/sheet-lifecycle.js",
  "apps/web/v35/sheet-lifecycle.test.js",
  "apps/web/v35/shell.js",
  "apps/web/v35/work-looks.js",
  "docs/superpowers/plans/2026-11-03-visual-diagnostics.md",
  "docs/superpowers/specs/2026-11-03-visual-diagnostics-design.md",
  "tools/repository-compat/visual-ui.mjs"
];
for (const path of visualUiSeams) seams.add(path);

// Owner-requested anime detail behavioral parity and PC logo repair, Nov 4.
// Exact frontend seams only; no engine, data-schema or release allowance.
const animeDetailSeams = [
  'apps/web/index.html',
  'apps/web/lib/together/art.test.js',
  'apps/web/v35/anime-episodes.js',
  'apps/web/v35/anime-episodes.test.js',
  'apps/web/v35/anime-episode-controls.js',
  'apps/web/v35/anime-episode-controls.test.js',
  'apps/web/v35/anime-episodes.css',
  'apps/web/v35/anime-functional-parity.test.js',
  'apps/web/v35/anime-hero-scheduler.test.js',
  'apps/web/v35/work-dom.js',
  'apps/web/v35/work-dom.test.js',
  'docs/plans/2026-11-04-anime-detail-behavior.md',
  'docs/addons/ANIME_DETAIL_20261104.ar.md',
];
for (const path of animeDetailSeams) seams.add(path);


seams.add('extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/AndroidRuntimeClient.java');
seams.add('extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/BrokerHostTransport.java');
seams.add('android/app/src/test/java/com/vantara/anime/SilentSourceReasonTest.kt');
seams.add('extensions/runtime-android/cloudstream/src/test/kotlin/dev/vantara/runtime/cloudstream/BrokerResponsesTest.kt');
seams.add('extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/BrokerResponses.kt');
seams.add('android/app/src/main/kotlin/com/vantara/verification/VerificationPlugin.kt');
seams.add('android/app/src/main/kotlin/com/vantara/verification/VerificationCoordinator.kt');
seams.add('android/app/src/test/java/com/vantara/anime/AniyomiGenreTabsTest.kt');
seams.add('extensions/runtime-android/cloudstream/build.gradle');
seams.add('extensions/runtime-android/DEPENDENCIES.md');
seams.add('extensions/runtime-android/settings.gradle');
seams.add('package.json');
seams.add('TRADEMARKS.md');
seams.add('NOTICE.md');
seams.add('LICENSE');
seams.add('CLAUDE.md');
seams.add('README.md');
seams.add('CONTRIBUTING.md');
seams.add('extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/RuntimeProtocol.java');
seams.add('extensions/runtime-android/http/src/main/java/dev/vantara/runtime/http/HttpBroker.java');
// اعتماد المصادر حتى «أعطال فانتارا = صفر» (6 نوفمبر 2026، موافقة المالك على النشر في Debug):
// تحقق Cloudflare على المضيف المتحدّي، وانتقال دومين Aniyomi، وProtoBuf للإضافات، ونظام الاعتماد
// وأدواته ووثائقه، و«فتح» يفتح المصدر مباشرة، وسبب عدم التوفر في سطر السيرفر؛ كلها باختباراتها.
// لا تورنت ولا Stremio ولا مشغّل. التفاصيل: docs/addons/HANDOFF_ENGINE_20261106.ar.md
const certificationSeams = [
  'android/app/src/main/kotlin/com/vantara/anime/net/AnimeHostRouter.kt',
  'android/app/src/main/kotlin/com/vantara/anime/net/Domains.kt',
  'android/app/src/main/kotlin/com/vantara/verification/VerificationActivity.kt',
  'android/app/src/main/kotlin/com/vantara/verification/VerificationPolicy.kt',
  'android/app/src/test/java/com/vantara/verification/VerificationPolicyTest.kt',
  'android/app/src/test/java/com/vantara/anime/net/DomainInterceptorTest.kt',
  'android/app/src/test/java/com/vantara/plugins/ExtensionInjektTest.kt',
  'extensions/runtime-android/integration/src/androidTest/kotlin/com/vantara/runtime/SourceCertificationTest.kt',
  '.github/workflows/source-certification.yml',
  'tools/repository-compat/addon_preflight.mjs',
  'tools/repository-compat/certification-sources.txt',
  'tools/repository-compat/run_source_certification.sh',
  'tools/repository-compat/summarize_certification.mjs',
  'tools/repository-compat/summarize_certification.test.mjs',
  'docs/addons/ENGINE_COMPAT_20261105.ar.md',
  'docs/addons/HANDOFF_CERTIFICATION_20261105.ar.md',
  'docs/addons/HANDOFF_ENGINE_20261106.ar.md',
  'apps/web/addons/native-catalog.js',
  'apps/web/addons/native-catalog.test.js',
  'apps/web/v35/server-sheet.css',
  'apps/web/v35/server-sheet.test.js',
  'apps/web/v35/cinema-releases.test.js',
  // شبكة محجوبة (جوال المالك في السعودية): DoH أولًا وتجزئة SNI لمواقع إضافات CloudStream وسيرفرات فيديوها
  // كما في مسار المصادر المدمجة؛ عميل الوسائط يغيّر سلوكه للمضيفات المعلَّمة فقط (ستريميو كما هو).
  'android/app/src/main/kotlin/com/vantara/addons/NativeAddonMediaNetwork.kt',
  'android/app/src/main/kotlin/com/vantara/anime/net/AnimeDns.kt',
  'android/app/src/main/kotlin/com/vantara/anime/net/SniFragment.kt',
  'extensions/runtime-android/integration/src/test/kotlin/com/vantara/anime/net/CensoredNetworkTest.kt',
  // سيرفرات بلا مستخرج في عامل CloudStream تُحل بآلية فانتارا نفسها (EmbedResolver: مستخرجات، قارئ عام،
  // متصفح مخفي) بدل «لا رابط فيديو»: العامل يعيدها كاملة بمراجعها، والمحوّل يحلّها في التطبيق.
  'extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/CloudStreamProvider.kt',
  'extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/extractors/VantaraExtractors.kt',
  'extensions/runtime-android/cloudstream/src/test/kotlin/dev/vantara/runtime/cloudstream/ExtractorFixtureTest.kt',
  'extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/WorkerState.kt',
  'extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/LinkCollector.kt',
  'extensions/runtime-android/cloudstream/src/test/kotlin/dev/vantara/runtime/cloudstream/LinkCollectorTest.kt',
  'extensions/runtime-android/cloudstream/src/main/kotlin/com/lagradost/cloudstream3/utils/ExtractorApi.kt',
];
for (const path of certificationSeams) seams.add(path);
// الشريط العائم ومبدّل الأقسام وانتقال الطبقات (موافقة المالك على النشر في Debug)؛ للجوال فقط
const floatingNavSeams = [
  'apps/web/v35/dock.js',
  'apps/web/v35/dock.test.js',
  'apps/web/v35/core.css',
  'apps/web/v35/markup.js',
  'apps/web/v35/wide.css',
  'apps/web/v35/cinema-home-layout.test.js',
];
for (const path of floatingNavSeams) seams.add(path);
seams.add('extensions/runtime-android/http/src/test/java/dev/vantara/runtime/http/HttpBrokerTest.java');
seams.add('extensions/runtime-android/integration/src/androidTest/kotlin/com/vantara/runtime/RuntimePostPromotionRecoveryDeviceTest.kt');
seams.add('extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimeHost.kt');
seams.add('extensions/runtime-android/integration/src/test/kotlin/com/vantara/runtime/RuntimeRecoveryGateTest.kt');
seams.add('tools/repository-compat/scope-guard.mjs');
// Test-only manifest: match VANTARA app largeHeap on Android 10 IPC stress tests; runtime engine remains protected.
seams.add('extensions/runtime-android/harness/src/main/AndroidManifest.xml');
seams.add('android/app/src/main/kotlin/com/vantara/anime/loader/AnimeExtensionLoader.kt');
seams.add('android/app/src/test/java/com/vantara/plugins/BoundedRepositoryBodyTest.kt');
seams.add('android/app/src/main/kotlin/com/vantara/anime/bridge/AniyomiUpdateGate.kt');
seams.add('android/app/src/main/kotlin/com/vantara/anime/bridge/AniyomiCandidateMedia.kt');
seams.add('android/app/src/main/kotlin/com/vantara/anime/stream/MediaEvidenceProbe.kt');
seams.add('android/app/src/test/java/com/vantara/anime/bridge/AniyomiUpdateJourneyTest.kt');
seams.add('android/app/src/test/java/com/vantara/anime/bridge/AniyomiCandidateMediaTest.kt');
seams.add('extensions/runtime-android/integration/src/androidTest/kotlin/com/vantara/runtime/LiveRepositorySweepTest.kt');
seams.add('extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimeSourceAdapter.kt');
seams.add('extensions/runtime-android/integration/src/test/kotlin/com/vantara/runtime/RuntimeSourceAdapterTest.kt');
seams.add('tools/repository-compat/run_live_video.sh');
seams.add('tools/repository-compat/summarize_live_sweep.mjs');
seams.add('tools/repository-compat/summarize_live_sweep.test.mjs');
seams.add('.github/workflows/video-compat-cohort.yml');
// Owner-approved Debug QA maintenance: optional artifact uploads may not fail a successful runtime test.
// This explicit file remains subject to every other repository scope guard.
seams.add('.github/workflows/runtime-android.yml');
seams.add('android/app/src/main/kotlin/com/vantara/anime/loader/AnimeVersionPolicy.kt');
seams.add('android/app/src/test/java/com/vantara/anime/AnimeVersionPolicyTest.kt');
// Regression coverage for general search: cooling CloudStream sources remain searchable after healthy sources.
seams.add('android/app/src/test/java/com/vantara/anime/SearchOrderTest.kt');
// Aniyomi torrent extensions (Torrentio Anime) return magnet links: native tickets via the torrent engine's public API.
seams.add('android/app/src/main/kotlin/com/vantara/anime/stream/MagnetLinks.kt');
seams.add('android/app/src/test/java/com/vantara/anime/MagnetLinksTest.kt');
// Measurement plan phase 0: original CloudStream as an isolated CI-only reference (never in the app).
seams.add('.github/workflows/reference-cloudstream.yml');
for (const f of ['ReferenceProbe.kt', 'ReferenceRunTest.kt', 'patch.py', 'plan.txt', 'probe_links.py', 'run_reference.sh', 'test_probe_links.py', 'compare.py', 'test_compare.py', 'run_vantara_compare.sh']) seams.add(`tools/reference/cloudstream/${f}`);
// Phase 1 (small): VANTARA's side of the comparison, same .cs3 and episodes as the reference (androidTest only).
seams.add('extensions/runtime-android/integration/src/androidTest/kotlin/com/vantara/runtime/ReferenceCompareTest.kt');
// Additive nullable Route.type so the sheet renders any adapter's torrent tickets as torrent rows.
seams.add('android/app/src/main/kotlin/com/vantara/anime/stream/Routes.kt');
seams.add('android/app/src/androidTest/java/com/vantara/anime/InstalledVideoRestartDeviceTest.kt');
// Owner's Nov 1 screenshots: optional legacy manga catalogue and direct protobuf repository URLs.
seams.add('android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt');
seams.add('android/app/src/main/kotlin/com/vantara/plugins/UserExtensions.kt');
seams.add('android/app/src/test/java/com/vantara/plugins/RepoIndexTest.kt');
seams.add('android/app/src/test/java/com/vantara/plugins/UserRepositoryRemovalTest.kt');
seams.add('android/app/src/test/java/com/vantara/plugins/MangaRepositoryLifecycleTest.kt');
seams.add('apps/web/lib/sync.test.js');
// Explicit source-choice durability: strict enqueue failures must not publish an unsaved overlay.
seams.add('apps/web/lib/sync.js');
// Exact CloudStream host ABI evidenced by the published Mehdi Anime4Up v4 package.
seams.add('extensions/runtime-android/cloudstream/src/main/kotlin/com/lagradost/cloudstream3/Models.kt');
seams.add('extensions/runtime-android/cloudstream/src/main/kotlin/com/lagradost/cloudstream3/utils/ExtractorApi.kt');
seams.add('extensions/runtime-android/cloudstream/src/main/kotlin/com/lagradost/nicehttp/NiceResponse.kt');
seams.add('extensions/runtime-android/cloudstream/src/test/kotlin/dev/vantara/runtime/cloudstream/ObservedAbiTest.kt');
seams.add('android/app/src/androidTest/java/com/vantara/plugins/OptionalMangaRepositoriesDeviceTest.kt');
seams.add('.github/workflows/manga-repository-management-qa.yml');
// Nov 1: emulator-only decoder performance tolerance in the real playback integration test.
// The unchanged real-device frame budget and mandatory playback/seek assertions remain enforced.
seams.add('extensions/runtime-android/integration/src/androidTest/kotlin/com/vantara/runtime/RuntimeAppIntegrationTest.kt');
// Nov 1: bounded video-engine recovery, real quality heights and opt-in device evidence.
seams.add('android/app/src/main/kotlin/com/vantara/anime/registry/UserAnime.kt');
seams.add('android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt');
seams.add('android/app/src/main/kotlin/com/vantara/anime/player/RouteGroups.kt');
// ألوان المشغّل فقط (لون الواجهة المختار على الأسطح والأزرار، 9 نوفمبر): لا منطق تشغيل
seams.add('android/app/src/main/kotlin/com/vantara/anime/player/Ui.kt');
seams.add('android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherPlayer.kt');
seams.add('android/app/src/test/java/com/vantara/anime/AnimeRepositoryLifecycleTest.kt');
seams.add('android/app/src/test/java/com/vantara/anime/AnimeSourcePublicationTest.kt');
seams.add('android/app/src/test/java/com/vantara/anime/VideoQualityTest.kt');
seams.add('android/app/src/androidTest/java/com/vantara/anime/AniyomiVideoJourneyDeviceTest.kt');
seams.add('android/app/src/androidTest/java/com/vantara/anime/DebugVideoPlaybackProbe.kt');
seams.add('.github/workflows/aniyomi-real-qa.yml');
seams.add('.github/workflows/debug-cloudstream-bridge-qa.yml');
seams.add('.github/workflows/engine-predebug-qa.yml');
seams.add('.github/workflows/video-auto-recovery-qa.yml');
seams.add('.github/workflows/video-cinema-live-qa.yml');
seams.add('.github/workflows/video-player-decoded-frame-qa.yml');
seams.add('.github/workflows/video-repository-live-qa.yml');
// Owner-authorized playback phase two: exact reviewed media/transport regressions and integration seams.
const playbackPhaseTwoSeams = [
  "android/app/src/androidTest/assets/player-audio/README.md",
  "android/app/src/androidTest/assets/player-audio/alternate.m4a",
  "android/app/src/androidTest/assets/player-audio/primary.mp4",
  "android/app/src/androidTest/assets/player-formats/README.md",
  "android/app/src/androidTest/assets/player-formats/dash/chunk-0-001.m4s",
  "android/app/src/androidTest/assets/player-formats/dash/chunk-0-002.m4s",
  "android/app/src/androidTest/assets/player-formats/dash/chunk-0-003.m4s",
  "android/app/src/androidTest/assets/player-formats/dash/chunk-0-004.m4s",
  "android/app/src/androidTest/assets/player-formats/dash/chunk-0-005.m4s",
  "android/app/src/androidTest/assets/player-formats/dash/init-0.m4s",
  "android/app/src/androidTest/assets/player-formats/dash/manifest.mpd",
  "android/app/src/androidTest/assets/player-formats/hls/manifest.m3u8",
  "android/app/src/androidTest/assets/player-formats/hls/segment-00.ts",
  "android/app/src/androidTest/assets/player-formats/hls/segment-01.ts",
  "android/app/src/androidTest/assets/player-formats/hls/segment-02.ts",
  "android/app/src/androidTest/assets/player-formats/hls/segment-03.ts",
  "android/app/src/androidTest/assets/player-formats/hls/segment-04.ts",
  "android/app/src/androidTest/java/com/vantara/addons/NativeAddonHttpPlaybackDeviceTest.kt",
  "android/app/src/androidTest/java/com/vantara/addons/PreparedHttpPlaybackDeviceTest.kt",
  "android/app/src/androidTest/java/com/vantara/anime/player/CandidateExternalAudioDeviceTest.kt",
  "android/app/src/androidTest/java/com/vantara/anime/player/PlayerStartupDeviceTest.kt",
  "android/app/src/main/kotlin/com/vantara/anime/AnimeEngine.kt",
  "android/app/src/main/kotlin/com/vantara/anime/adapters/Adapters.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/CandidateMediaSources.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/ExternalAudioFallbackPolicy.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/ExternalAudioPlan.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlaybackBudgets.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlaybackDiagnostics.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlaybackStartup.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/StartupReveal.kt",
  "android/app/src/main/kotlin/com/vantara/anime/stream/Prepared.kt",
  "android/app/src/main/kotlin/com/vantara/anime/stream/StreamProbe.kt",
  "android/app/src/main/kotlin/com/vantara/anime/stream/Streams.kt",
  "android/app/src/test/java/com/vantara/anime/CinemaFastPathTest.kt",
  "android/app/src/test/java/com/vantara/anime/LazyVideoResolutionTest.kt",
  "android/app/src/test/java/com/vantara/anime/player/ExternalAudioFallbackPolicyTest.kt",
  "android/app/src/test/java/com/vantara/anime/player/ExternalAudioPlanTest.kt",
  "android/app/src/test/java/com/vantara/anime/player/PlaybackDiagnosticsTest.kt",
  "android/app/src/test/java/com/vantara/anime/player/PlaybackStartupTest.kt",
  "android/app/src/test/java/com/vantara/anime/player/StartupRevealTest.kt",
  "android/app/src/test/java/com/vantara/anime/stream/CandidatePreparationTimingTest.kt",
  "android/app/src/test/java/com/vantara/anime/stream/StreamProbeTest.kt",
  "extensions/runtime-android/cloudstream/src/main/kotlin/com/lagradost/nicehttp/Requests.kt",
  "extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/NetworkBridge.kt",
  "extensions/runtime-android/cloudstream/src/test/kotlin/dev/vantara/runtime/cloudstream/NetworkBridgeConcurrencyTest.kt",
  "extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/RuntimePipeCapacity.java",
  "extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/RuntimePipes.java",
  "extensions/runtime-android/executor/src/test/java/dev/vantara/runtime/android/RuntimePipeCapacityTest.java",
  "extensions/runtime-android/executor/src/test/java/dev/vantara/runtime/android/RuntimePipesQueueTest.java",
  "extensions/runtime-android/harness/src/androidTest/java/dev/vantara/runtime/android/PipeIngressTest.java",
  "tools/repository-compat/run_app_integration.sh"
];
for (const path of playbackPhaseTwoSeams) seams.add(path);
// Owner decision (30 Oct 2026): every built-in anime/cinema source is removed. Deletions are admitted only
// for these exact paths/prefixes; anything else deleted still fails the guard.
// فصل Stable بأمر المالك (16 نوفمبر 2026): لا نسخة مانجا مضمّنة في أي قناة. الهويات تبقى مثبّتة في GeneratedSources.kt
// وFillerSources.kt، والحساب الموجود يحتفظ بمصادره (تُنزَّل موقّعة من Keiyoushi)، والحساب الجديد يبدأ بصفر.
const removedPrefixes=['android/app/src/main/assets/anime-extensions/','android/app/src/release/assets/extensions/','android/app/src/main/assets/extensions/'];
const removed=new Set(['tools/bundle-anime-extensions.mjs','apps/web/pwa/sources/engines/akwam.js','apps/web/pwa/sources/engines/akwam.test.js','apps/web/pwa/sources/engines/arabseed.js','apps/web/pwa/sources/engines/egydead.js','apps/web/pwa/sources/engines/egydead.test.js','apps/web/pwa/sources/engines/okanime.js','apps/web/pwa/sources/engines/ristoanime.js','apps/web/pwa/sources/engines/ristoanime.test.js','apps/web/pwa/sources/engines/shahiid.js','apps/web/pwa/sources/engines/tuktuk.js','apps/web/pwa/sources/engines/witanime.js','apps/web/pwa/sources/engines/witanime-errors.test.js','apps/web/pwa/sources/engines/video-common.js','apps/web/pwa/sources/engines/source-redirects.test.js',
'android/app/src/main/kotlin/com/vantara/anime/adapters/ArabSeedSite.kt','android/app/src/main/kotlin/com/vantara/anime/adapters/RistoAnimeSite.kt','android/app/src/main/kotlin/com/vantara/anime/adapters/ShahiidSite.kt','android/app/src/main/kotlin/com/vantara/anime/adapters/EgyDeadSite.kt','android/app/src/main/kotlin/com/vantara/anime/adapters/WitAnimeSite.kt','android/app/src/main/kotlin/com/vantara/anime/adapters/AkwamSite.kt','android/app/src/main/kotlin/com/vantara/anime/adapters/TukTukSite.kt',
'android/app/src/test/java/com/vantara/anime/AkwamSiteTest.kt','android/app/src/test/java/com/vantara/anime/ArabSeedSiteTest.kt','android/app/src/test/java/com/vantara/anime/EgyDeadSiteTest.kt','android/app/src/test/java/com/vantara/anime/RistoAnimeSiteTest.kt','android/app/src/test/java/com/vantara/anime/ShahiidSiteTest.kt','android/app/src/test/java/com/vantara/anime/TukTukSiteTest.kt','android/app/src/test/java/com/vantara/anime/WitAnimeSiteTest.kt','android/app/src/test/java/com/vantara/anime/NativeSourcesLiveTest.kt','android/app/src/test/java/com/vantara/anime/RockLiveTest.kt']);
// Owner-authorized (13 Nov 2026): the overlapping source-home view is replaced by the single source page.
for(const path of ['apps/web/v35/source-home.js','apps/web/v35/source-home.test.js'])removed.add(path);
// Owner decision (31 Oct 2026): Debug is separated from the bundled manga sources. Each bundled APK may only
// MOVE to the Stable-only source set (src/release) byte-for-byte; a bare deletion still fails the guard.
const movedFrom='android/app/src/main/assets/extensions/',movedTo='android/app/src/release/assets/extensions/';
const sameBlob=(a,b)=>{try{return execFileSync('git',['hash-object',b],{encoding:'utf8'}).trim()===execFileSync('git',['rev-parse',`${base}:${a}`],{encoding:'utf8'}).trim();}catch{return false;}};
const moved=(status,path)=>(status==='D'&&path.startsWith(movedFrom)&&sameBlob(path,movedTo+path.slice(movedFrom.length)))||(status==='A'&&path.startsWith(movedTo)&&sameBlob(movedFrom+path.slice(movedTo.length),path));
// Owner-requested work-page styles (manga) and live-sweep dispatch inputs (all sources, report only).
for(const path of ['apps/web/v35/manga.css','apps/web/v35/markup.js','.github/workflows/video-repository-live-qa.yml','.github/workflows/video-cinema-live-qa.yml','.github/workflows/aniyomi-real-qa.yml','.github/workflows/source-certification.yml'])seams.add(path);
// The general search's parallel slot: a slow Aniyomi source frees its slot instead of being cancelled at 12 s.
for (const path of ['android/app/src/main/kotlin/com/vantara/anime/SearchSlots.kt', 'android/app/src/test/java/com/vantara/anime/SearchSlotsTest.kt']) seams.add(path);
// Debug diagnostics: main-thread blocks and blocking GC for the reader's stall report (never installed in Stable).
for (const path of ['android/app/src/main/kotlin/com/vantara/plugins/MainThreadWatch.kt', 'android/app/src/test/java/com/vantara/plugins/MainThreadBlocksTest.kt']) seams.add(path);
// Reading time is written off the main thread: its fsync there froze the reader's momentum every 5 s.
for (const path of ['android/app/src/main/kotlin/com/vantara/usage/UsagePlugin.kt', 'android/app/src/main/kotlin/com/vantara/usage/UsageWriter.kt', 'android/app/src/test/java/com/vantara/anime/UsageWriterTest.kt']) seams.add(path);
// Project skills for agents working in this repository (text only).
for (const path of ['.claude/skills/vantara-engineering/SKILL.md', '.claude/skills/vantara-ui-ux/SKILL.md']) seams.add(path);
// Emulators start with animations disabled; WebView phases restore them before measuring section motion.
for (const path of ['tools/android-debug/upgrade-check.sh', 'tools/repository-compat/run_app_integration.sh', 'tools/repository-compat/section-motion-proof.mjs']) seams.add(path);
// Manga reader fixes (owner report: kicked out on the next chapter, iPhone scroll jumps, zoom off the fingers).
for (const path of ['apps/web/v35/reader-anchor.test.js', 'apps/web/v35/reader-page-fallback.test.js', 'apps/web/v35/reader-zoom.js', 'apps/web/v35/reader-zoom.test.js', 'apps/web/v35/reader.js', 'apps/web/v35/reader.css', 'apps/web/v35/reader-stalls.js', 'apps/web/v35/reader-stalls.test.js']) seams.add(path);
// Reader stalls in the Debug APK: the whole account mirror crossed Capacitor's bridge, parsed on the main thread mid-scroll.
for (const path of ['apps/web/lib/account-store.js', 'apps/web/lib/account-store.test.js']) seams.add(path);
// Manga home redesign (owner-approved mockup): the wide AniList banner for the «finished» pick.
for (const path of ['apps/web/lib/manga-meta.js']) seams.add(path);
// Inner page motion (owner request): shared work cover and sub-page fade; section switching untouched.
for (const path of ['apps/web/v35/motion.js', 'apps/web/v35/motion.test.js', 'apps/web/v35/page-motion.js', 'apps/web/v35/page-motion.test.js', 'apps/web/v35/core.css']) seams.add(path);
// Anime home redesign (owner-approved mockup): today banner, continue watching, weekly schedule.
for (const path of ['apps/web/v35/anime-today.js', 'apps/web/v35/anime-today.test.js', 'apps/web/v35/anime.js', 'apps/web/v35/anime.css', 'apps/web/v35/manga.css', 'apps/web/v35/shell.js', 'apps/web/v35/markup.js']) seams.add(path);
// Library open blocked ~0.5s: the alias table was re-prepared for every canonical index (pure memoization, same results).
for (const path of ['apps/web/lib/catalog.js']) seams.add(path);
// Unified work identity (owner priority: one work = one card across sources and sections), with a pinned real-title benchmark.
for (const path of ['apps/web/lib/manga-alias-store.js', 'apps/web/lib/manga-alias-store.test.js', 'apps/web/lib/manga-identity.test.js', 'apps/web/lib/manga-identity-bench.test.js', 'apps/web/lib/fixtures/manga-identity-bench.json', 'apps/web/lib/fixtures/manga-identity-sim.js', 'apps/web/v35/manga-one-card.test.js', 'apps/web/lib/manga-meta.test.js', 'apps/web/v35/friends-reading.js', 'apps/web/v35/friends-reading.test.js', 'apps/web/v35/feed-snapshot.test.js', 'apps/web/v35/anime-discover.js', 'apps/web/lib/unified-identity.js', 'apps/web/lib/unified-identity.test.js', 'apps/web/lib/unified-identity-bench.test.js', 'apps/web/lib/fixtures/unified-identity-bench.json', 'apps/web/lib/anime-imdb.js', 'apps/web/lib/anime-imdb.test.js', 'apps/web/lib/manga-cover.js', 'apps/web/lib/manga-cover.test.js', 'tools/identity-bench/fetch-unified.mjs']) seams.add(path);
// Settings center (owner spec): category pages, «المظهر والتخصيص» with real previews, the central experience
// structure (three valid states) and the unified home. Previews are regenerated by tools/ui-previews.
for (const path of ['apps/web/index.html', 'apps/web/sw.js', 'apps/web/v35/appearance.js', 'apps/web/v35/appearance.test.js', 'apps/web/v35/experience.js', 'apps/web/v35/experience.test.js', 'apps/web/v35/experience.css', 'apps/web/v35/settings-center.js', 'apps/web/v35/settings-center.test.js', 'apps/web/v35/look-previews.js', 'apps/web/v35/look-previews.test.js', 'apps/web/v35/unified-home.js', 'apps/web/v35/unified-home.test.js', 'apps/web/v35/wide.css', 'tools/ui-previews/generate-look-previews.mjs', 'tools/ui-previews/fixture.json']) seams.add(path);
for (const section of ['manga', 'anime', 'cinema']) for (const vp of ['phone', 'ipad', 'pc']) {
  seams.add(`apps/web/v35/looks/home-${section}-${vp}.webp`);
  for (const style of { manga: ['page', 'gallery', 'profile', 'resume'], anime: ['core', 'platform', 'card', 'screen', 'episode'], cinema: ['current'] }[section]) seams.add(`apps/web/v35/looks/work-${section}-${style}-${vp}.webp`);
}
// Manga work page: the four owner-approved styles (page, gallery, profile, resume), chapter marking and load stability.
for (const path of ['apps/web/v35/manga-work.js', 'apps/web/v35/manga-work.test.js', 'apps/web/v35/wide.css', 'apps/web/sw.js', 'apps/web/v35/sheet-lifecycle.js', 'apps/web/v35/sheet-lifecycle.test.js']) seams.add(path);
// Anime/cinema work pages (owner decisions): cinema toolbar, episode marking in every look, stable hero and today banner.
for (const path of ['apps/web/v35/episode-marks.js', 'apps/web/v35/episode-marks.test.js', 'apps/web/v35/cinema.js', 'apps/web/v35/cinema.css', 'apps/web/v35/work-looks.js', 'apps/web/v35/work-looks.test.js', 'apps/web/v35/anime-today.js', 'apps/web/v35/anime-today.test.js', 'apps/web/v35/hero-pick.js', 'apps/web/v35/hero-pick.test.js']) seams.add(path);
// Owner-approved unified home (no containers, silk hero, sections in their place) and its unified preview.
for (const path of ['apps/web/v35/unified-view.js', 'apps/web/v35/unified-view.css', 'apps/web/v35/unified-view.test.js', 'apps/web/v35/looks/home-unified-phone.webp', 'apps/web/v35/looks/home-unified-ipad.webp', 'apps/web/v35/looks/home-unified-pc.webp']) seams.add(path);
// Owner report: the player stayed blue whatever section colour was chosen. Ui.kt only gains an optional accent override (colours, no playback logic).
seams.add('android/app/src/main/kotlin/com/vantara/anime/player/Ui.kt');
seams.add('apps/web/pwa/player/player.js');
// Owner design round: follow-time stats as ring charts (≤5 people per ring), preview sheet for anime/cinema.
for (const path of ['apps/web/v35/insights.js', 'apps/web/v35/insights.test.js', 'apps/web/v35/reader.js', 'apps/web/v35/reader.css']) seams.add(path);
// Owner: a locked member's total time stays visible (works stay private); hiding a work from stats is server-side and permanent.
for (const path of ['services/sync-worker/src/index.ts', 'services/sync-worker/src/insights.integration.test.ts', 'services/sync-worker/migrations/0048_insight_hidden.sql', 'apps/web/lib/sync.js']) seams.add(path);
seams.add('docs/VANTARA_HANDOFF_20261108.ar.md');
// جولة 9 نوفمبر: حذف توحيد الشاشات، الأصدقاء الموحد، قائمة ⋮ الموحدة، المكتبات الموحدة، جدول البث، الشريط
for (const path of ['apps/web/index.html', 'apps/web/v35/experience.css', 'apps/web/v35/experience.js', 'apps/web/v35/experience.test.js', 'apps/web/v35/friends.js', 'apps/web/v35/friends.test.js', 'apps/web/v35/library-model.js', 'apps/web/v35/library-model.test.js', 'apps/web/v35/majlis.js', 'apps/web/v35/markup.js', 'apps/web/v35/settings-center.js', 'apps/web/v35/settings-center.test.js', 'apps/web/v35/unified-library.css', 'apps/web/v35/unified-library.js', 'apps/web/v35/unified-view.css', 'apps/web/v35/unified-view.js', 'apps/web/v35/work-menu.js', 'apps/web/v35/work-menu.test.js','apps/web/v35/sticky-bars.test.js','apps/web/v35/reader-scrub.test.js','apps/web/v35/cards.css','apps/web/v35/unified-discover.js','apps/web/v35/unified-discover.css','apps/web/v35/storage-quota.test.js','apps/web/lib/together/art.js','apps/web/lib/silk.js','apps/web/v35/anime-today.js','services/sync-worker/src/accounts.ts','apps/web/v35/unified-search.js','apps/web/v35/unified-search.css','apps/web/v35/unified-search.test.js','apps/web/v35/insights-morph.test.js','apps/web/v35/core.css','apps/web/v35/cinema-looks.test.js','apps/web/lib/manga-facts.js','apps/web/lib/manga-facts.test.js','apps/web/v35/manga-banner.test.js','apps/web/v35/manga-depth.test.js','apps/web/v35/looks/work-cinema-premiere-phone.webp','apps/web/v35/looks/work-cinema-premiere-ipad.webp','apps/web/v35/looks/work-cinema-premiere-pc.webp','apps/web/v35/looks/work-cinema-poster-phone.webp','apps/web/v35/looks/work-cinema-poster-ipad.webp','apps/web/v35/looks/work-cinema-poster-pc.webp','apps/web/v35/looks/work-cinema-marquee-phone.webp','apps/web/v35/looks/work-cinema-marquee-ipad.webp','apps/web/v35/looks/work-cinema-marquee-pc.webp']) seams.add(path);
// Agent skills, agents and their vendored sources (.claude/) are contributor tooling, never shipped in the app.
// #323 (أوامر المالك 12 نوفمبر): إصلاحات التدقيق، أنماط ويبتوني و«المسلسل أولًا»، محرك العمق المشترك depth.js
// (حلّ محل anime-depth.js)، حذف «مباشر»، وأدوات الفحص والتصميم. مسارات محددة بالاسم، لا سماح عام.
for (const path of [".github/workflows/audit-emulator.yml", ".github/workflows/design-capture.yml", ".github/workflows/vendor-agent-skills.yml", "android/app/src/main/kotlin/com/vantara/plugins/ChapterNumbers.kt", "android/app/src/test/java/com/vantara/plugins/ChapterNumbersTest.kt", "apps/web/lib/catalog.test.js", "apps/web/v35/anime-episodes-art.test.js", "apps/web/v35/depth.js", "apps/web/v35/depth.test.js", "apps/web/v35/looks/work-cinema-series-ipad.webp", "apps/web/v35/looks/work-cinema-series-pc.webp", "apps/web/v35/looks/work-cinema-series-phone.webp", "apps/web/v35/looks/work-manga-webtoon-ipad.webp", "apps/web/v35/looks/work-manga-webtoon-pc.webp", "apps/web/v35/looks/work-manga-webtoon-phone.webp", "apps/web/v35/reader-progress-writes.test.js", "apps/web/v35/reading.js", "apps/web/v35/reading.test.js", "services/sync-worker/src/accounts.integration.test.ts", "services/sync-worker/src/collectors.integration.test.ts", "tools/vendor_agent_skills.py"]) seams.add(path);
for (const path of ["apps/web/v35/anime-depth.js", "apps/web/v35/anime-depth.test.js"]) removed.add(path);
// #323 (12 نوفمبر، أمر المالك): قرار فن العمل الواحد (الغلاف والبنر) لكل الشاشات. ملفان بالاسم.
for (const path of ["apps/web/lib/art.js", "apps/web/lib/art.test.js", "apps/web/v35/covers.js", "apps/web/v35/covers.test.js", "apps/web/v35/updates-view.js", "apps/web/v35/updates-view.mount.test.js", "apps/web/v35/unified-look.css"]) seams.add(path);
// #323 (مراجعة الحلول وإكمال غير المحلول، 12 نوفمبر): ملفات جديدة بأسمائها فقط.
for (const path of ["services/sync-worker/src/progress-touch.integration.test.ts", "apps/web/pwa/image-cache-lru.test.js", "apps/web/addons/anime-mapping.js", "apps/web/addons/anime-mapping.test.js", "apps/web/addons/subtitles.js", "apps/web/v35/anime-discover.test.js", "apps/web/v35/section-lifecycle.test.js", "apps/web/v35/reader-page-lists.test.js"]) seams.add(path);
// أغلفة المانجا وبنراتها من المصدر الرئيسي (قرار المالك، 12 نوفمبر)
for (const path of ["apps/web/lib/manga-art.js", "apps/web/lib/manga-art.test.js", "apps/web/lib/kitsu-art.js", "apps/web/lib/kitsu-art.test.js"]) seams.add(path);
// قواعد الحركة والأغلفة للوكلاء في CLAUDE.md (طلب المالك، 13 نوفمبر)
seams.add("CLAUDE.md");
// عزل المصدر المحدد في الأنمي والسينما والمانجا (طلب المالك، 14 نوفمبر): اختبارات منع التراجع بأسمائها
for (const path of ["apps/web/lib/anime-engine-source-scope.test.js", "apps/web/v35/anime-source-scope.test.js", "apps/web/v35/manga-source-scope.test.js", "docs/addons/SOURCE_SCOPE_20261114.ar.md"]) seams.add(path);
// تحقق CloudStream بمسار شبكة المحرك (DoH وتجزئة SNI) وسببه الحقيقي في الواجهة (طلب المالك، 14 نوفمبر)
for (const path of ["android/app/src/main/kotlin/com/vantara/verification/VerificationTunnel.kt", "android/app/src/test/java/com/vantara/verification/VerificationTunnelTest.kt", "android/app/src/main/kotlin/com/vantara/verification/VerificationActivity.kt", "extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimePlugin.kt", "apps/web/lib/source-verification.test.js"]) seams.add(path);
// ورقة السيرفرات بلا قفز: ترتيب ثابت، وقائمتا الجودة والمصدر متجاورتان (طلب المالك، 14 نوفمبر)
for (const path of ["apps/web/v35/cinema-playback.test.js", "apps/web/v35/server-sheet.css"]) seams.add(path);
// البحث العام في CloudStream: عادل بين المصادر، والتشغيل قبل البحث (طلب المالك، 14 نوفمبر)
for (const path of ["extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimeHost.kt", "extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/AndroidRuntimeClient.java", "extensions/runtime-android/integration/src/test/kotlin/com/vantara/runtime/RuntimeSourceAdapterTest.kt", "android/app/src/main/kotlin/com/vantara/anime/adapters/Adapters.kt"]) seams.add(path);
// متصفح CloudStream المخفي (WebViewResolver) للإضافات وعالم المكتبة الأصلية عبر متصفح فانتارا (طلب المالك، 15 نوفمبر)
for (const path of ["extensions/runtime-android/api/src/main/java/dev/vantara/runtime/api/RuntimeHttpAccess.java", "extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/RuntimeWorkerService.java", "extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/RuntimeProtocol.java", "extensions/runtime-android/executor/src/main/java/dev/vantara/runtime/android/AndroidRuntimeClient.java", "extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/CloudStreamProvider.kt", "extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/LibraryWorld.kt", "extensions/runtime-android/cloudstream/src/main/kotlin/dev/vantara/runtime/cloudstream/WorkerState.kt", "extensions/runtime-android/cloudstream/src/main/kotlin/com/lagradost/cloudstream3/network/WebViewResolver.kt", "extensions/runtime-android/cloudstream/src/test/kotlin/dev/vantara/runtime/cloudstream/WebViewResolverCompatTest.kt", "extensions/runtime-android/cs3world/build.gradle", "extensions/runtime-android/cs3world/src/main/java/dev/vantara/runtime/cs3world/Bridge.java", "extensions/runtime-android/cs3world/src/main/java/com/lagradost/cloudstream3/network/WebViewResolver.java", "extensions/runtime-android/cs3world/src/test/java/dev/vantara/runtime/cs3world/WorldBrowserTest.java", "extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimeHost.kt", "extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimePlugin.kt", "extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimeBrowser.kt", "extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/HiddenPageBrowser.kt", "extensions/runtime-android/integration/src/test/kotlin/com/vantara/runtime/RuntimeBrowserTest.kt"]) seams.add(path);
// مشاهدة معًا: المضيف السابق يعود لغرفته، ومعلومات الغرفة للمدعوين، وهوية العضو من حسابه (طلب المالك، 15 نوفمبر)
for (const path of ["services/sync-worker/src/together.ts", "services/sync-worker/src/together-core.ts", "services/sync-worker/src/together-core.test.ts", "services/sync-worker/src/together-route.test.ts", "apps/web/v35/together.js"]) seams.add(path);
// مصادر المانجا للويب وويندوز: هوية التطبيق لـMangaDex، ونطاق MangaStarz الجديد (طلب المالك، 15 نوفمبر)
for (const path of ["services/web-fetcher/src/index.ts", "services/web-fetcher/src/index.test.ts", "apps/desktop/src/services.mjs", "apps/desktop/src/services.test.mjs", "tools/pwa/live-fetcher.mjs", "apps/web/pwa/sources/defs.json", "apps/web/pwa/sources/allow.json"]) seams.add(path);
// المسح الحي للمستودع كاملًا في تشغيل واحد، واختبار مشاهدة معًا الحي على البروتوكول 2 (طلب المالك، 15 نوفمبر)
for (const path of [".github/workflows/runtime-live-sweep.yml", "services/sync-worker/tools/together-e2e.mjs"]) seams.add(path);
// ملفات Akwam على downet.net بروابط http: مسموح لهذا المضيف وحده (سياسة المالك 6 نوفمبر، المسح الحي 15 نوفمبر)
seams.add("android/app/src/main/res/xml/network_security_config.xml");
// مشاهدة معًا في الجوال: نبضة الاتصال بقواعد الويب، وحارس المقبس القديم، ونوع العمل في «الحلقة التالية» (طلب المالك، 15 نوفمبر)
for (const path of ["android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherClient.kt", "android/app/src/test/java/com/vantara/anime/player/together/TogetherConnectionTest.kt"]) seams.add(path);
// تقريرا تدقيق الإضافات ومشاهدة معًا (طلب المالك، 15 نوفمبر)
for (const path of ["docs/audits/TOGETHER_AUDIT_2026-11-15.md", "docs/audits/ADDONS_AUDIT_2026-11-15.md"]) seams.add(path);
// مصادر المانجا في ويندوز كالـAPK: متصفح Chromium مخفي يحل صفحات تحقق المواقع، وهوية متصفح حقيقية (طلب المالك، 15 نوفمبر)
// اختبار سياسة التورنت (ذيل الملف بالحجم، 26 نوفمبر)
seams.add("android/app/src/test/java/com/vantara/addons/torrent/TorrentPolicyTest.kt");
// eea70b7 على فرع Debug (26 نوفمبر): خلفية نافذة تحديد النص شفافة في سمتي الإقلاع والتشغيل
seams.add("android/app/src/main/res/values/styles.xml");
// تشخيص بدء ويندوز (26 نوفمبر): قيمة prewarmed في التتبع الآمن، وإعادة لقطة التتبع للوحة المشغّل بعد preparing
for (const path of ["apps/desktop/src/startup-trace.mjs", "apps/desktop/src/startup-trace.test.mjs"]) seams.add(path);
for (const path of ["apps/desktop/source-browser.cjs", "apps/desktop/source-browser.test.cjs", "apps/desktop/source-smoke.cjs", "apps/desktop/main.cjs", "apps/desktop/src/services.mjs", "apps/desktop/src/services.test.mjs", "apps/web/desktop/source-fetcher.js", ".github/workflows/windows-debug.yml"]) seams.add(path);
// فصول Madara المقسومة صفحات (?t=N): Berserk في مانجا العاشق 386 لا 50 (طلب المالك، 15 نوفمبر)
for (const path of ["apps/web/pwa/sources/engines/madara.js", "apps/web/pwa/sources/engines/madara.test.js"]) seams.add(path);
// نظام التحميلات (عمل الوكيل الآخر، 15 نوفمبر): ملفات لم تُسجَّل فأوقفت فحص الويب وبناء Debug
for (const path of ["tools/android-debug/downloads-journey.mjs", "apps/web/v35/downloads.js", "apps/web/v35/downloads.css", "apps/web/lib/downloads/video-driver.js", "apps/web/lib/downloads/units.js", "apps/web/lib/downloads/store.js", "apps/web/lib/downloads/smart.js", "apps/web/lib/downloads/model.js", "apps/web/lib/downloads/manga-driver.js", "apps/web/lib/downloads/manager.js", "apps/web/lib/downloads/local-reader.js", "apps/web/lib/downloads/index.js", "apps/web/lib/downloads/downloads.test.js", "apps/web/lib/downloads/art.js", "android/app/src/test/java/com/vantara/downloads/DownloadRunnerTest.kt", "android/app/src/test/java/com/vantara/anime/player/together/TogetherStartTest.kt", "android/app/src/main/kotlin/com/vantara/downloads/Transfers.kt", "android/app/src/main/kotlin/com/vantara/downloads/HlsPlaylist.kt", "android/app/src/main/kotlin/com/vantara/downloads/DownloadsPlugin.kt", "android/app/src/main/kotlin/com/vantara/downloads/DownloadService.kt", "android/app/src/main/kotlin/com/vantara/downloads/DownloadRunner.kt", "android/app/src/main/kotlin/com/vantara/downloads/DownloadJob.kt", "android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherStart.kt", "android/app/src/main/java/com/vantara/app/MainActivity.java", "android/app/src/main/AndroidManifest.xml", ".github/workflows/apk-downloads-shots.yml" ]) seams.add(path);
for (const path of ["apps/web/screens/accounts.js", "apps/web/screens/accounts-login.test.js"]) seams.add(path); // «من يتابع؟»: الدخول بلا إنترنت إلى ما على الجهاز، وثبات القائمة والمسافات
// تدقيق تنزيل المانجا الجذري: جدولة صور القارئ لكل محرك، والقارئ يقرأ المحمّل أينما فُتح، ومحرك تنزيل بأسباب
// حقيقية وبدائل وسلامة صور، ومسح حي بإضافات حقيقية على المحاكي (طلب المالك، 15 نوفمبر)
for (const path of ["apps/web/v35/reader.js", "apps/web/v35/reader-core.js", "apps/web/lib/reader-engine.js", "apps/web/lib/downloads/offline-engine.js", "apps/web/lib/downloads/manga-pipeline.test.js", "tools/android-debug/manga-downloads-sweep.mjs", ".github/workflows/apk-manga-downloads-live.yml", "docs/audits/MANGA_DOWNLOADS_AUDIT_2026-11-15.md", "android/app/src/main/kotlin/dev/vantara/spike/ImagePayloadPolicy.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/ImagePayloadPolicy.kt", "android/app/src/test/java/com/vantara/plugins/ImagePayloadPolicyAppTest.kt", "android/app/src/main/kotlin/com/vantara/plugins/StoragePlugin.kt", "android/app/src/test/java/com/vantara/plugins/StoragePluginTest.kt", "android/app/src/main/kotlin/com/vantara/anime/player/MediaCache.kt", "apps/web/v35/storage-view.js", "apps/web/v35/storage-view.test.js", "tools/ui-qa/downloads-shots.mjs"]) seams.add(path);
// تدقيق Stable 0.0.222 (16 نوفمبر): إصلاح البنود العالية بأمر المالك. الملفات بأسمائها.
for (const path of [".github/workflows/android-stable-candidate.yml", ".github/workflows/android-stable.yml", "android/app/build.gradle", "android/app/src/main/kotlin/com/vantara/addons/NativeAddonCandidates.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentEngine.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentPolicy.kt", "android/app/src/main/kotlin/com/vantara/anime/AnimeEngine.kt", "android/app/src/main/kotlin/com/vantara/anime/bridge/AnimeEnginePlugin.kt", "android/app/src/main/kotlin/com/vantara/anime/bridge/AniyomiUpdateGate.kt", "android/app/src/main/kotlin/com/vantara/anime/net/Domains.kt", "android/app/src/main/kotlin/com/vantara/anime/stream/MagnetLinks.kt", "android/app/src/main/kotlin/com/vantara/anime/stream/Prepared.kt", "android/app/src/main/kotlin/com/vantara/downloads/DownloadService.kt", "android/app/src/main/kotlin/com/vantara/downloads/DownloadsPlugin.kt", "android/app/src/main/kotlin/com/vantara/downloads/HlsPlaylist.kt", "android/app/src/main/kotlin/com/vantara/plugins/CoverReferers.kt", "android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt", "android/app/src/main/kotlin/com/vantara/plugins/ExtensionFailure.kt", "android/app/src/main/kotlin/com/vantara/plugins/UpdatePreflight.kt", "android/app/src/main/kotlin/com/vantara/plugins/translation/TranslationPlugin.kt", "android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.all.mangadex.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.all.mangafire.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.ariatoon.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.azora.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.comicverse.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.dilar.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.hijala.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.hizomanga.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.manga3asq.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.mangadar.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.mangalek.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.mangaspark.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.mangastarz.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.mangaswat.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.mangatales.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.mangatime.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.ar.teamx.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.en.asurascans.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.en.mangahere.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.en.mangakakalot.apk", "android/app/src/release/assets/extensions/eu.kanade.tachiyomi.extension.en.weebcentral.apk", "android/app/src/test/java/com/vantara/addons/torrent/TorrentEpisodeSelectTest.kt", "android/app/src/test/java/com/vantara/anime/bridge/AniyomiUpdateGateTest.kt", "android/app/src/test/java/com/vantara/anime/net/DomainLearningTest.kt", "android/app/src/test/java/com/vantara/downloads/HlsLocalPlaylistTest.kt", "android/app/src/test/java/com/vantara/plugins/CoverReferersTest.kt", "android/app/src/test/java/com/vantara/plugins/UpdatePreflightTest.kt", "apps/web/lib/adult-filter.js", "apps/web/lib/adult-filter.test.js", "apps/web/lib/downloads/downloads.test.js", "apps/web/lib/downloads/local-reader.js", "apps/web/lib/downloads/video-driver.js", "apps/web/lib/extension-engine.js", "apps/web/lib/route-family.js", "apps/web/lib/route-family.test.js", "apps/web/lib/translate.js", "apps/web/lib/translation-native.js", "apps/web/sw.js", "apps/web/v35/addons-v7.js", "apps/web/v35/addons-v7.test.js", "apps/web/v35/core.css", "apps/web/v35/cover-waiters.test.js", "apps/web/v35/downloads.js", "apps/web/v35/filler-search.test.js", "apps/web/v35/shell.js", "apps/web/v35/update-cover-source.test.js", "apps/web/v35/updates-view.js", "apps/web/v35/user-english-sources.test.js", "apps/web/v35/work-discovery-src1.test.js", "apps/web/v35/works.js", "docs/FEATURE_STATUS.md", "extensions/runtime-android/http/src/main/java/dev/vantara/runtime/http/FileCookieVaults.java", "extensions/runtime-android/http/src/test/java/dev/vantara/runtime/http/FileCookieVaultsTest.java", "extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimeHost.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt", "tools/repository-safety.test.mjs"]) seams.add(path);
// المرحلة الثالثة (16 نوفمبر، بأمر المالك): صور المانجا في الويب مباشرة أولًا والجالب احتياطي، بطريق محفوظ لكل مضيف.
for (const path of ["apps/web/sw.js", "apps/web/pwa/image-direct-route.test.js", "apps/web/pwa/image-cache-lru.test.js"]) seams.add(path);
// تراجع Debug 0.0.3192 (16 نوفمبر): الحل الصامت لتحدي Cloudflare مرة لكل مضيف، ولا للصور ولا وراء حل جارٍ.
for (const path of ["android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareRequestPolicy.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareRequestPolicy.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt", "android/app/src/test/java/com/vantara/verification/CloudflareRequestPolicyTest.kt"]) seams.add(path);
// قاعدة المالك للأغلفة (16 نوفمبر): أول غلاف مقبول يصل يفوز ولا يتبدل إلا بحذف مصدره.
for (const path of ["apps/web/lib/art.js", "apps/web/lib/art.test.js", "apps/web/lib/kitsu-art.test.js", "apps/web/v35/shell.js", "android/app/src/main/kotlin/com/vantara/plugins/CoverReferers.kt", "android/app/src/test/java/com/vantara/plugins/CoverReferersTest.kt", "android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt"]) seams.add(path);
// بلاغ المالك (16 نوفمبر): إعادة الغلاف في الخلفية، ولا قفز صامت لفصل بعيد، ومهلة لقائمة صفحات الفصل.
for (const path of ["apps/web/v35/reader.js", "apps/web/v35/reader-core.js", "apps/web/v35/reader-next-skip.test.js", "apps/web/v35/cover-waiters.test.js"]) seams.add(path);
// JS1 (تدقيق §17) وتجمّد طابور الترجمة بعملين للفصل نفسه (16 نوفمبر).
for (const path of ["apps/web/lib/translate-jobs.js", "apps/web/lib/translate-jobs.test.js", "android/app/src/main/kotlin/com/vantara/plugins/translation/TranslationJobService.kt", "android/app/src/main/kotlin/com/vantara/plugins/translation/TranslationPlugin.kt"]) seams.add(path);
// «تعذّر جلب آخر التحديثات» بعد الرجوع للتطبيق (صورة المالك 16 نوفمبر): الاستعادة وحدها.
for (const path of ["apps/web/v35/updates-view.js", "apps/web/v35/updates-view.mount.test.js"]) seams.add(path);
// RT2 (تدقيق §17): الترجمة المصغّرة المؤقتة ليست معطوبة، وإعادة صفحة معطوبة مرة في الجلسة.
for (const path of ["apps/web/lib/translate.js", "apps/web/lib/translate.test.js", "apps/web/v35/reader-translate.js", "apps/web/v35/reader-swap.test.js"]) seams.add(path);
// قرار المالك في الحذف (16 نوفمبر): قاعدة واحدة تشيل العمل المحذوف من كل الشاشات إلا الأرشيف، فورًا وبسلاسة.
for (const path of ["apps/web/lib/removed-works.js", "apps/web/lib/removed-gate.test.js", "apps/web/v35/anime.js", "apps/web/v35/anime-today.js", "apps/web/v35/cinema.js", "apps/web/v35/downloads.js", "apps/web/v35/profile.js", "apps/web/v35/unified-view.js", "apps/web/v35/updates-view.js", "apps/web/v35/together.js", "apps/web/v35/shell.js"]) seams.add(path);
// خطة المانجا، المرحلة 1 (بإذن المالك، 19 نوفمبر): القراءة عبر كل مراجع العمل (RD6 وCV4 وSY3) وسجل الجرد والخطة. الملفات بأسمائها.
for (const path of ["docs/audits/MANGA_REGISTER.md", "docs/audits/MANGA_REMEDIATION_PLAN.md", "docs/audits/VANTARA_MANGA_FULL_AUDIT.md", "docs/audits/VANTARA_ANIME_FULL_AUDIT.md", "docs/audits/MANGA_FIX_HANDOFF.md", "docs/audits/WATCH_TOGETHER_VISION.md", "apps/web/v35/together-room-fixes.test.js", "apps/web/v35/together.js", "apps/web/v35/cinema.js", "apps/web/v35/anime.js", "apps/web/pwa/player/together-player.test.js", "apps/web/pwa/player/together-player.js", "apps/web/desktop/together-player.test.js", "apps/web/desktop/together-player.js", "apps/web/desktop/player.js", "apps/web/desktop/overlay.js", "apps/web/desktop/lobby.test.js", "apps/web/desktop/lobby.js", "android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherPlayer.kt", "android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt", "android/app/src/androidTest/java/com/vantara/anime/player/TogetherRoomScreensDeviceTest.kt", ".github/workflows/apk-room-shots.yml", "apps/web/v35/reading.js", "apps/web/v35/reading-refs.test.js", "apps/web/v35/reader.js", "apps/web/v35/shell.js", "apps/web/lib/art.js", "apps/web/sw.js", "tools/repository-compat/scope-guard.mjs"]) seams.add(path);
for (const path of ["apps/web/v35/source-latest.js", "apps/web/v35/source-latest.test.js", "services/sync-worker/src/index.ts", "services/sync-worker/src/source-latest.integration.test.ts", "tools/repository-compat/manga-work-ui.mjs"]) seams.add(path);
for (const path of ["apps/web/v35/glass.js", "apps/web/v35/glass-lens.js", "apps/web/v35/glass.css", "apps/web/v35/glass.test.js", "tools/ui-qa/glass-t0.mjs", "tools/ui-qa/glass-v9-match.mjs", "tools/ui-qa/glass-cover.mjs", "tools/ui-qa/glass-pages.mjs", "tools/ui-qa/glass-align.mjs", "tools/ui-qa/glass-tabmove.mjs", "tools/ui-qa/glass-touch.mjs", "android/app/src/androidTest/java/com/vantara/anime/player/GlassPlayerScreensDeviceTest.kt", "docs/audits/GLASS_UI_PLACEMENT.md", "docs/audits/glass/vantara-dock-glass.html", "docs/audits/MANGA_REGISTER.md", "docs/audits/MANGA_REMEDIATION_PLAN.md", "docs/audits/VANTARA_MANGA_FULL_AUDIT.md", "docs/audits/VANTARA_ANIME_FULL_AUDIT.md", "docs/audits/MANGA_FIX_HANDOFF.md", "docs/audits/WATCH_TOGETHER_VISION.md", "apps/web/v35/together-room-fixes.test.js", "apps/web/v35/together.js", "apps/web/v35/cinema.js", "apps/web/v35/anime.js", "apps/web/pwa/player/together-player.test.js", "apps/web/pwa/player/together-player.js", "apps/web/desktop/together-player.test.js", "apps/web/desktop/together-player.js", "apps/web/desktop/player.js", "apps/web/desktop/overlay.js", "apps/web/desktop/lobby.test.js", "apps/web/desktop/lobby.js", "android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherPlayer.kt", "android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt", "android/app/src/androidTest/java/com/vantara/anime/player/TogetherRoomScreensDeviceTest.kt", ".github/workflows/apk-room-shots.yml", "apps/web/v35/reading.js", "apps/web/v35/reading-refs.test.js", "apps/web/v35/reader.js", "apps/web/v35/shell.js", "apps/web/lib/art.js", "apps/web/sw.js", "tools/repository-compat/scope-guard.mjs"]) seams.add(path);
// سياسة المصادر وفلتر المحتوى (قرار المالك، 22 نوفمبر): عربي آمن يبني المكتبة، أجنبي آمن للبحث، مختلط للإثراء فقط.
for (const path of ["apps/web/lib/source-policy.js", "apps/web/lib/source-policy.d.ts", "apps/web/lib/source-policy.test.js", "apps/web/lib/source-policy-feed.test.js", "apps/web/lib/manga-verdict.js", "apps/web/lib/adult-filter.d.ts", "apps/web/lib/manga-meta.js", "apps/web/lib/update-engine.js", "apps/web/pwa/sources/defs.json", "apps/web/v35/manga-one-card.test.js", "apps/web/v35/updates-feed.test.js", "apps/web/v35/updates-view.test.js", "apps/web/v35/work-identity-pipeline.test.js", "apps/web/v35/work-sources-discovery.test.js", "services/sync-worker/src/collectors.integration.test.ts", "services/sync-worker/src/manga-sites.test.ts", "services/sync-worker/src/updates.ts", "services/sync-worker/src/updates.integration.test.ts", "apps/web/lib/catalog.js", "apps/web/lib/manga-alias-store.js", "apps/web/lib/fixtures/manga-identity-sim.js", "apps/web/lib/manga-identity-bench.test.js"]) seams.add(path);
// أنظمة المانجا الأربعة (22 نوفمبر): البحث بأي اسم، رقم النسخة في الهوية، نسخ الإضافات في البطاقة العامة، Cloudflare بلا حلقة.
for (const path of ["apps/web/lib/edition-official.test.js", "apps/web/v35/manga-search-bench.test.js", "apps/web/v35/search-names.test.js", "apps/web/v35/spy-family-discovery.test.js", "apps/web/lib/work-evidence.js", "apps/web/lib/manga-evidence.js", "apps/web/lib/manga-meta.js", "apps/web/lib/fixtures/manga-identity-sim.js", "apps/web/lib/manga-identity-bench.test.js", "apps/web/lib/catalog.js", "apps/web/v35/works.js", "apps/web/v35/shell.js", "android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareRequestPolicy.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareRequestPolicy.kt", "android/app/src/test/java/com/vantara/verification/CloudflareRequestPolicyTest.kt", "android/app/src/main/kotlin/com/vantara/verification/VerificationActivity.kt", "android/app/src/main/kotlin/com/vantara/verification/VerificationPlugin.kt", "android/app/src/main/kotlin/com/vantara/verification/VerificationPolicy.kt", "android/app/src/test/java/com/vantara/verification/VerificationPolicyTest.kt"]) seams.add(path);
// نسخ إضافات المانجا التي اكتشفها الجهاز في البطاقة العامة.
for (const path of ['apps/web/v35/work-local-editions.test.js', 'apps/web/v35/work-ref.js']) seams.add(path);
// جولة المحرك والتدقيق (بإذن المالك، 25–26 نوفمبر 2026): المواعيد بالفرق في أندرويد، وأداة قياس libtorrent
// وتعديلاته القابلة للتبديل، وإصلاحات UX المثبتة باختبار أحمر ثم أخضر (UX05/06/10/11/13). الملفات بأسمائها.
for (const path of ["android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentEngine.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentPolicy.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/MkvHead.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/ReadChunk.kt", "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentDataSource.kt", "android/app/src/test/java/com/vantara/addons/torrent/TorrentReadChunkTest.kt", "android/app/src/test/java/com/vantara/addons/torrent/MkvHeadTest.kt", "android/app/src/test/java/com/vantara/addons/torrent/TorrentStartupTest.kt", "android/app/src/androidTest/java/com/vantara/addons/torrent/TorrentThroughputDeviceTest.kt", "android/app/src/androidTest/java/com/vantara/addons/torrent/TorrentSeekDeviceTest.kt", "tools/libtorrent-patches/README.md", "tools/libtorrent-patches/0001-vantara-stall-cap.patch", "tools/libtorrent-patches/0002-vantara-urgent-hedge.patch", "tools/libtorrent-patches/0003-vantara-fresh-queue.patch", "tools/libtorrent-patches/stall-bench.cpp", "tools/libtorrent-patches/swarm-bench.cpp", "tools/libtorrent-patches/swarm-proxy.py", "tools/libtorrent-patches/results-swarm-focus.jsonl", "tools/libtorrent-patches/results-matrix1.jsonl", "tools/libtorrent-patches/results-matrix2.jsonl", "tools/libtorrent-patches/results-matrix3.jsonl", ".github/workflows/android-libtorrent.yml", ".github/workflows/windows-libtorrent.yml", "tools/libtorrent-patches/vcpkg-overlay/libtorrent/portfile.cmake", "tools/libtorrent-patches/vcpkg-overlay/libtorrent/vcpkg.json", "android/app/build.gradle", "android/app/src/main/kotlin/com/vantara/anime/player/PlaybackDiagnostics.kt", "android/app/libtorrent-natives.lock", ".github/workflows/android-debug.yml", ".github/workflows/apk-mkv-regression.yml", "tools/torrent-host/CMakeLists.txt", "apps/web/v35/server-sheet.js", "apps/web/v35/server-sheet.css", "apps/web/v35/server-sheet.test.js", "apps/web/v35/addons-v7.js", "apps/web/v35/addons-v7.css", "apps/web/v35/addons-v7.test.js", "apps/web/v35/addon-profile-boot.test.js", "apps/web/pwa/sources/registry.js", "apps/web/pwa/sources/plugin-persistence.test.js", "tools/torrent-host/vantara-torrent.cpp", "docs/performance/TORRENT_ENGINE_INVESTIGATION_20261126.ar.md", "docs/audits/FINDINGS_LEDGER_20261126.ar.md"]) seams.add(path);
// أول صورة بلا انتظار فهرس MKV (27 نوفمبر): حارس القفز يعيد تجهيز المصدر بالفهرس عند أول قفزة
for (const path of ["android/app/src/main/kotlin/com/vantara/anime/player/SeekGuardPlayer.kt"]) seams.add(path);
// الخيار B (قرار المالك 26 نوفمبر): أداة إثبات أن كتلة block_finished_alert مقروءة من القرص ومطابقة لحظة إعلانها
seams.add("tools/libtorrent-patches/block-probe.cpp");
// جدولة الكتل بموضع القارئ (0004، بإذن المالك 27 نوفمبر): التعديل، ودالتا JNI داخل libjlibtorrent، وأداة القياس، والربط في أندرويد
for (const path of ["tools/libtorrent-patches/0004-vantara-read-hints.patch", "tools/libtorrent-patches/vantara-jni.cpp", "tools/libtorrent-patches/hint-bench.cpp", "tools/libtorrent-patches/hint-bench.mjs", "android/app/src/main/kotlin/com/vantara/addons/torrent/NativeReadHint.kt"]) seams.add(path);
// موضع بدء التورنت تحت 5 ث بدءٌ من الأول (تشخيص المالك على Debug 3410، 27 نوفمبر)
seams.add("android/app/src/test/java/com/vantara/anime/player/PlaybackSeekBudgetTest.kt");
// DeepTrace «تقرير الذهب» (المحلل المشترك واختباره)
for (const path of ["apps/web/lib/deeptrace.js", "apps/web/lib/deeptrace.test.js", "android/app/src/main/kotlin/com/vantara/anime/player/GoldReport.kt", "android/app/src/test/java/com/vantara/anime/player/GoldReportTest.kt", "tools/torrent-host/deeptrace-session.mjs", "tools/ui-qa/server-sheet-anchor.mjs"]) seams.add(path);
// جولة الإضافات في Debug: قراءة شعار Stremio وتحديث حالة المصدر من الطلب الفعلي.
for (const path of [
  "apps/web/addons/manifest.js",
  "apps/web/addons/manifest.test.js",
  "apps/web/addons/source-pulse.js",
]) seams.add(path);
// Final pass (28 نوفمبر): خيط Capacitor المشترك (نسخة الحساب ووقت المتابعة وإغلاق الجلسة)، وعلامات الضغطة الحقيقية حتى
// المشغّل، وتشخيص DeepTrace (إسناد الحاوية والنقل، نطاق الجلسة، التسخين المجدول ≠ الجاهز). لا سلوك محرك ولا تسخين
for (const path of [
  "android/app/src/main/kotlin/com/vantara/plugins/AccountBackupPlugin.kt",
  "android/app/src/main/kotlin/com/vantara/usage/UsagePlugin.kt",
  "android/app/src/main/kotlin/com/vantara/anime/bridge/AnimeEnginePlugin.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlaybackDiagnostics.kt",
  "android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt",
  "android/app/src/test/java/com/vantara/anime/player/PlaybackDiagnosticsTest.kt",
  "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentEngine.kt",
  "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentPolicy.kt",
  "apps/web/lib/anime-engine.js",
  "apps/web/lib/anime-engine.test.js",
  "apps/web/lib/anime-imdb.js",
  "apps/web/lib/anime-imdb.test.js",
  "apps/web/lib/capacitor-thread.test.js",
  "apps/web/lib/route-validity.test.js",
  "apps/web/v35/anime.js",
  "apps/web/v35/cinema.js",
  "apps/web/v35/server-sheet.js",
  "apps/web/v35/server-sheet.test.js",
  "apps/web/sw.js",
  // التحقق: نقل الجلسة كما في Mihon (حذف القديم، نطاق الموقع)، ولا «تم» قبل قبول الموقع الطلب نفسه
  "android/app/src/main/kotlin/com/vantara/verification/VerificationActivity.kt",
  "android/app/src/main/kotlin/com/vantara/verification/VerificationPlugin.kt",
  "android/app/src/main/kotlin/com/vantara/verification/VerificationPolicy.kt",
  "android/app/src/main/kotlin/com/vantara/verification/VerificationAcceptance.kt",
  "android/app/src/main/kotlin/dev/vantara/spike/UserAgentMetadataAlign.kt",
  "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/UserAgentMetadataAlign.kt",
  "android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt",
  "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt",
  "tools/repository-safety.test.mjs",
  "apps/web/v35/addons-hub.js",
  "apps/web/lib/engine-marks.js",
  // سياسة CI المعتمدة من المالك (28 نوفمبر، #412) بموافقته الصريحة على التسجيل
  ".github/workflows/ci.yml",
  ".github/workflows/deep-ci.yml",
  "apps/web/lib/verification-regression.test.js",
  "apps/web/lib/latest-threads.js",
  "apps/web/lib/latest-threads.test.js",
  "apps/web/lib/latest-runner.js",
  "apps/web/lib/latest-runner.test.js",
  "apps/web/v35/shell.js",
  "services/sync-worker/migrations/0054_latest_backup_events.sql",
  "services/sync-worker/src/latest-threads.ts",
  "services/sync-worker/src/latest-threads.integration.test.ts",
  "services/sync-worker/src/index.ts",
  "services/sync-worker/src/accounts.ts",
  "packages/domain/src/ownership.ts",
  "docs/VANTARA_DATA_OWNERSHIP.md",
  "apps/web/lib/route-family.js",
  "apps/web/v35/server-sheet.css",
  "android/app/src/test/java/com/vantara/verification/VerificationSessionTest.kt",
  "extensions/runtime-android/integration/src/main/kotlin/com/vantara/runtime/RuntimeHost.kt",
  "apps/web/lib/source-verification.js",
  "apps/web/lib/source-verification.test.js",
  "apps/desktop/source-browser.cjs",
  "apps/desktop/source-browser.test.cjs",
]) seams.add(path);
// اختبارات دورة التحقق وتشخيصها، دون تغيير نطاق حماية الشبكة.
for (const path of ["apps/web/lib/source-verification-ledger.test.js","apps/web/lib/source-verification-replay.test.js","android/app/src/test/java/com/vantara/verification/VerificationLifecycleRegressionTest.kt","android/app/src/main/kotlin/com/vantara/verification/VerificationTrace.kt","android/app/src/test/java/com/vantara/verification/VerificationTraceTest.kt"]) seams.add(path);
// Owner-approved Debug diagnostics: reviewed exact test and study paths; no additional runtime permission.
seams.add("android/app/src/test/java/com/vantara/verification/MihonParityProbeTest.kt");
seams.add("docs/audits/MIHON_NETWORK_PARITY_STUDY.md");
// إصلاحات Debug وقراءات D1 (طلب المالك، 13 ديسمبر).
for (const path of ["android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherSync.kt", "android/app/src/test/java/com/vantara/anime/player/together/TogetherSyncTest.kt"]) seams.add(path);
for (const path of ["apps/web/lib/back-exit.js", "apps/web/lib/back-exit.test.js", "apps/web/lib/request-pace.js", "apps/web/lib/request-pace.test.js", "apps/web/lib/together/sync.js", "apps/web/lib/together/sync.test.js", "apps/web/v35/drawer-settled.test.js", "apps/web/v35/reader-arrows.test.js", "apps/web/v35/reader-stuck-tools.test.js", "apps/web/v35/reader-hung-page.test.js", "apps/web/v35/tap-gesture.js", "services/sync-worker/migrations/0069_sync_rev_paths.sql"]) seams.add(path);
// مشغّل أندرويد بتصميمه المعتمد ومعاينة شريط الوقت، واختيار حساب Cloudflare (طلب المالك، 13 ديسمبر).
for (const path of ["android/app/src/androidTest/java/com/vantara/anime/player/PlayerScreensDeviceTest.kt", "android/app/src/main/kotlin/com/vantara/anime/player/PlayPauseMorph.kt", "android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt", "android/app/src/main/kotlin/com/vantara/anime/player/PlayerPlan.kt", "android/app/src/main/kotlin/com/vantara/anime/player/PlayerViews.kt", "android/app/src/main/kotlin/com/vantara/anime/player/PreviewPlan.kt", "android/app/src/main/kotlin/com/vantara/anime/player/SeekPreview.kt", "android/app/src/main/kotlin/com/vantara/anime/player/TimeBar.kt", "android/app/src/main/kotlin/com/vantara/anime/player/Ui.kt", "android/app/src/test/java/com/vantara/anime/player/PlayerPlanTest.kt", "android/app/src/test/java/com/vantara/anime/player/PreviewPlanTest.kt", "apps/web/lib/server-update.js", "apps/web/screens/cloudflare-wizard.js", "apps/web/screens/wizard-resume.test.js", "apps/web/lib/sync-session-storage.test.js", "apps/web/lib/sync.js", "apps/web/sw.js", "apps/web/v35/cinema.css", "apps/web/v35/profile.js", "android/app/src/main/kotlin/com/vantara/anime/player/Ui.kt", "tools/apk-journeys/run.mjs"]) seams.add(path);
// أوراق المشغّل الثابتة (ترجمة وسيرفرات وحلقات) وصفحة المساحة داخل الإعدادات (طلب المالك، 13 ديسمبر).
for (const path of ["android/app/src/main/kotlin/com/vantara/anime/player/EpisodeRanges.kt", "android/app/src/test/java/com/vantara/anime/player/EpisodeRangesTest.kt", "android/app/src/androidTest/java/com/vantara/anime/player/TogetherRoomScreensDeviceTest.kt", "apps/web/v35/downloads.js", "apps/web/v35/experience.css", "apps/web/v35/shell.js", "apps/web/v35/storage-view.js", "apps/web/v35/storage-view.test.js"]) seams.add(path);
const reviewedPrefixes=["docs/audit/ux-2026-11-12/", "docs/design/2026-11-12/", "tools/ui-qa/"];
// Owner-authorized VANTARA ZERO client optimizations & Debug forced update, 29 November.
for (const path of ['apps/web/lib/force-update.js','apps/web/lib/force-update.test.js','apps/web/lib/sync.js','apps/web/lib/source-policy-feed.test.js','apps/web/v35/latest-sweep.test.js','apps/web/v35/updates-view.js']) seams.add(path);
// Owner-authorized Server Residency, Local-First, Quick Switcher, Passport v2 & UI Redesign, 30 November.
for (const path of ['apps/web/account.css','apps/web/app.js','apps/web/icons/logo-folded.png','apps/web/lib/backup.js','apps/web/lib/identity.js','apps/web/lib/passport-v2.test.js','apps/web/lib/residency-persistence.test.js','apps/web/lib/residency.js','apps/web/lib/server-snapshot.js','apps/web/lib/server-snapshot.test.js','apps/web/lib/session-pin-stability.test.js','apps/web/lib/session-store.js','apps/web/screens/accounts.js','apps/web/screens/add-account.js','apps/web/screens/cloudflare-wizard.js','apps/web/screens/gate-carousel.js','apps/web/screens/join-server.js','apps/web/screens/safe-exit.js','apps/web/screens/welcome.js','apps/web/screens/wizard-resume.test.js','apps/web/server-bundle/migrations.sql','apps/web/server-bundle/worker.mjs','apps/web/sw.js','apps/web/v35/addons-hub.js','apps/web/v35/core.css','apps/web/v35/quick-switcher.js','apps/web/v35/shell.js','services/sync-worker/migrations/0055_collector_policy.sql','services/sync-worker/migrations/0056_d1_zero_read_optimization.sql','services/sync-worker/migrations/0057_personal_server_residency_and_trust.sql','services/sync-worker/src/accounts.ts','services/sync-worker/src/admin.ts','services/sync-worker/src/collector-policy.ts','services/sync-worker/src/collectors.ts','services/sync-worker/src/residency.integration.test.ts','services/sync-worker/src/residency.ts','services/sync-worker/src/secure-index.ts','services/sync-worker/src/types.ts','services/sync-worker/src/version-gate.ts','tools/build-server-bundle.mjs']) seams.add(path);
// Owner-authorized VANTARA ZERO D1 Audit, Group B MULTI_PROFILE/PinGrantVault, Plan VANTARA 600 & Native Latest Hub, 1 December.
for (const path of ['android/app/src/main/AndroidManifest.xml','android/app/src/main/kotlin/com/vantara/verification/VantaraProfiles.kt','android/app/src/main/kotlin/eu/kanade/tachiyomi/network/AndroidCookieJar.kt','android/app/src/main/kotlin/eu/kanade/tachiyomi/network/NetworkHelper.kt','apps/web/addons/latest-providers.js','apps/web/addons/source-pulse.js','apps/web/lib/adult-filter.js','apps/web/lib/catalog.js','apps/web/lib/extension-engine.js','apps/web/lib/extensions-transfer.js','apps/web/lib/latest-engine-adaptive.test.js','apps/web/lib/latest-engine.js','apps/web/lib/source-policy.js','apps/web/lib/source-policy.test.js','apps/web/lib/sync-accounts.test.js','apps/web/lib/update-engine.js','apps/web/v35/cards.css','apps/web/v35/latest-hub.js','apps/web/v35/profile.js','services/sync-worker/migrations/0058_d1_zero_complete_indexes.sql','spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/NetworkHelper.kt']) seams.add(path);
// Owner-authorized Atomic Latest Updates reconstruction + cover geometry lock + Android Cloudflare MULTI_PROFILE persistence + Great Stabilization (28 fixes), 1 December.
for (const path of ['android/app/src/main/kotlin/com/vantara/verification/VerificationPlugin.kt','android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/BrowserVerificationInterceptor.kt','apps/web/lib/great-stabilization.integration.test.js','apps/web/lib/latest-atomic-pipeline.test.js','apps/web/v35/image-loading.js','spike/extension-engine/app/src/main/kotlin/com/vantara/verification/VantaraProfiles.kt','spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/AndroidCookieJar.kt','spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/BrowserVerificationInterceptor.kt']) seams.add(path);
// Owner-authorized Personal Servers 10/10 + Native Cloudflare API Bridge + Safe Migration + Local Media Vault + UI Overhaul, 1 December.
for (const path of ['DESIGN.md','PRODUCT.md','android/app/src/main/kotlin/com/vantara/plugins/CloudflareApiPlugin.kt','apps/web/lib/local-media.js','apps/web/lib/residency-ten-of-ten.test.js','apps/web/styles.css','apps/web/v35/settings-center.js','services/sync-worker/migrations/0059_server_migration_url.sql']) seams.add(path);
// FOUNDATION seams (owner, 3 Dec 2026): mechanical module extraction; exact paths only.
for(const path of ['.github/workflows/apk-journeys.yml','.github/workflows/motion-stress.yml','.github/workflows/repository-compat.yml','.github/workflows/web-fetcher.yml','AGENTS.md','GEMINI.md','NOTICE.md','VANTARA-POLICY.md','android/app/src/androidTest/java/com/vantara/addons/torrent/TorrentPlaybackDeviceTest.kt','android/app/src/androidTest/java/com/vantara/plugins/translation/ClosedAppServicesDeviceTest.kt','android/app/src/main/kotlin/com/vantara/addons/AddonEnginePlugin.kt','android/app/src/main/kotlin/com/vantara/addons/NativeAddonNetwork.kt','android/app/src/main/kotlin/com/vantara/addons/torrent/LatestSample.kt','android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentEngine.kt','android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentMemory.kt','android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentPolicy.kt','android/app/src/main/kotlin/com/vantara/anime/bridge/AnimeEnginePlugin.kt','android/app/src/main/kotlin/com/vantara/anime/bridge/StreamSearches.kt','android/app/src/main/kotlin/com/vantara/anime/hosts/Embeds.kt','android/app/src/main/kotlin/com/vantara/anime/player/Events.kt','android/app/src/main/kotlin/com/vantara/anime/player/PlaybackBuffering.kt','android/app/src/main/kotlin/com/vantara/anime/player/PlayerActivity.kt','android/app/src/main/kotlin/com/vantara/anime/player/PlayerRules.kt','android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherClient.kt','android/app/src/main/kotlin/com/vantara/anime/player/together/TogetherPlayer.kt','android/app/src/main/kotlin/com/vantara/anime/registry/SourceIdentity.kt','android/app/src/main/kotlin/com/vantara/downloads/DownloadRules.kt','android/app/src/main/kotlin/com/vantara/plugins/SitePageRequests.kt','android/app/src/main/kotlin/com/vantara/plugins/SystemUiPlugin.kt','android/app/src/main/kotlin/com/vantara/plugins/translation/ModelStore.kt','android/app/src/main/kotlin/com/vantara/plugins/update/BundleFiles.kt','android/app/src/main/kotlin/com/vantara/usage/UsageJournal.kt','android/app/src/main/kotlin/com/vantara/usage/UsageStore.kt','android/app/src/main/kotlin/com/vantara/usage/WatchJournal.kt','android/app/src/main/kotlin/com/vantara/verification/SourceSessions.kt','android/app/src/main/kotlin/com/vantara/verification/VerificationNetwork.kt','android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/TextResponseLimit.kt','android/app/src/test/java/com/vantara/addons/RemoteAddonBudgetTest.kt','android/app/src/test/java/com/vantara/addons/RemoteAddonTest.kt','android/app/src/test/java/com/vantara/addons/torrent/LatestSampleTest.kt','android/app/src/test/java/com/vantara/addons/torrent/TorrentMemoryTest.kt','android/app/src/test/java/com/vantara/anime/AnimeVaultPruneTest.kt','android/app/src/test/java/com/vantara/anime/DirectMediaServerTest.kt','android/app/src/test/java/com/vantara/anime/PlaybackBufferingTest.kt','android/app/src/test/java/com/vantara/anime/SourceIdentityTest.kt','android/app/src/test/java/com/vantara/anime/StreamSearchesTest.kt','android/app/src/test/java/com/vantara/anime/UsageJournalTest.kt','android/app/src/test/java/com/vantara/anime/WatchJournalTest.kt','android/app/src/test/java/com/vantara/anime/player/PlayerRulesTest.kt','android/app/src/test/java/com/vantara/anime/player/together/TogetherCloseTest.kt','android/app/src/test/java/com/vantara/downloads/DownloadRulesTest.kt','android/app/src/test/java/com/vantara/notify/BoundedReadTest.kt','android/app/src/test/java/com/vantara/notify/NotifyStoreTest.kt','android/app/src/test/java/com/vantara/plugins/AccountBackupNameTest.kt','android/app/src/test/java/com/vantara/plugins/CoverShrinkTest.kt','android/app/src/test/java/com/vantara/plugins/StorageTrimTest.kt','android/app/src/test/java/com/vantara/plugins/translation/ModelDownloadTest.kt','android/app/src/test/java/com/vantara/plugins/update/BundleFilesTest.kt','android/app/src/test/java/com/vantara/verification/SiteVerificationFlowTest.kt','android/app/src/test/java/com/vantara/verification/SourceSessionsTest.kt','android/app/src/test/java/com/vantara/verification/VerificationStaleResultTest.kt','android/app/src/test/java/dev/vantara/spike/ExtensionInstantiationTest.kt','android/app/src/test/java/eu/kanade/tachiyomi/network/TextResponseLimitTest.kt','apps/desktop/main.cjs','apps/desktop/main.test.cjs','apps/desktop/preload.cjs','apps/desktop/public-fetch.cjs','apps/desktop/public-fetch.test.cjs','apps/desktop/security.cjs','apps/desktop/src/resume-points.mjs','apps/desktop/src/resume-points.test.mjs','apps/desktop/src/services.mjs','apps/desktop/src/services.test.mjs','apps/desktop/src/torrent-cache.mjs','apps/desktop/src/torrent-policy.mjs','apps/desktop/src/torrent-policy.test.mjs','apps/desktop/src/torrent-window.mjs','apps/desktop/src/torrent-window.test.mjs','apps/desktop/suwayomi-runtime.cjs','apps/desktop/suwayomi-runtime.test.cjs','apps/desktop/video-host.cjs','apps/desktop/video-host.test.cjs','apps/web/addons/native-transport.js','apps/web/addons/native-transport.test.js','apps/web/app.js','apps/web/bridge/vantara-bridge.js','apps/web/desktop/engine.js','apps/web/desktop/engine.test.js','apps/web/lib/addon-rows.js','apps/web/lib/addon-rows.test.js','apps/web/lib/anime-engine-addons-down.test.js','apps/web/lib/anime-engine.js','apps/web/lib/anime-meta.js','apps/web/lib/art.js','apps/web/lib/audit-playback-20261223.test.js','apps/web/lib/audit-sync-20261223.test.js','apps/web/lib/back-exit.js','apps/web/lib/backup.js','apps/web/lib/backup.test.js','apps/web/lib/capabilities.js','apps/web/lib/capabilities.test.js','apps/web/lib/cinema-match.js','apps/web/lib/content-api.js','apps/web/lib/detached-images.js','apps/web/lib/detached-images.test.js','apps/web/lib/extension-consent.js','apps/web/lib/extensions-transfer.js','apps/web/lib/extensions-transfer.test.js','apps/web/lib/failure.test.js','apps/web/lib/follow-time.js','apps/web/lib/follow-time.test.js','apps/web/lib/force-update.js','apps/web/lib/gate-policy.js','apps/web/lib/gate-policy.test.js','apps/web/lib/idb-store-keep.test.js','apps/web/lib/idb-store.js','apps/web/lib/journeys.test.js','apps/web/lib/latest-runner.js','apps/web/lib/latest-shared.test.js','apps/web/lib/latest-threads.js','apps/web/lib/migrations.js','apps/web/lib/native-listeners.js','apps/web/lib/native-listeners.test.js','apps/web/lib/optimistic.js','apps/web/lib/owner-setup.js','apps/web/lib/owner-setup.test.js','apps/web/lib/passport-file.js','apps/web/lib/passport-file.test.js','apps/web/lib/passport-roundtrip.test.js','apps/web/lib/passport-v2.test.js','apps/web/lib/perf-monitor.js','apps/web/lib/phone-notify.js','apps/web/lib/queue.js','apps/web/lib/queue.test.js','apps/web/lib/release.js','apps/web/lib/request-pace.js','apps/web/lib/residency-persistence.test.js','apps/web/lib/residency-ten-of-ten.test.js','apps/web/lib/residency.js','apps/web/lib/server-api.js','apps/web/lib/server-life.test.js','apps/web/lib/server-snapshot.js','apps/web/lib/server-storage.js','apps/web/lib/server-update.js','apps/web/lib/server-update.test.js','apps/web/lib/server-upgrade.test.js','apps/web/lib/server-ux-diagnosis.test.js','apps/web/lib/session-store.js','apps/web/lib/silk-palette.test.js','apps/web/lib/silk-store.test.js','apps/web/lib/silk.js','apps/web/lib/stay-signed-in.test.js','apps/web/lib/sync-durability.test.js','apps/web/lib/sync-session-ownership.test.js','apps/web/lib/sync-transport.integration.test.js','apps/web/lib/sync.js','apps/web/lib/sync.test.js','apps/web/lib/sync/account-lifecycle.js','apps/web/lib/sync/local-read.js','apps/web/lib/sync/session.js','apps/web/lib/sync/write.js','apps/web/lib/together/art.js','apps/web/lib/together/room.js','apps/web/lib/translate-cache.test.js','apps/web/lib/translate-learn.js','apps/web/lib/translate-learn.test.js','apps/web/lib/translate-perf.js','apps/web/lib/translate-perf.test.js','apps/web/lib/usage-meter.js','apps/web/lib/usage-meter.test.js','apps/web/lib/watch-position.js','apps/web/lib/watch-position.test.js','apps/web/lib/watch-recovery.js','apps/web/lib/watch-recovery.test.js','apps/web/lib/watched-ranges.js','apps/web/manual-updates.test.js','apps/web/pwa/bridges/anime-resolution.test.js','apps/web/pwa/bridges/anime.js','apps/web/pwa/runtime.js','apps/web/pwa/sources/dates.js','apps/web/pwa/update.js','apps/web/pwa/update.test.js','apps/web/reader.js','apps/web/screens/accounts-return.test.js','apps/web/screens/accounts.js','apps/web/screens/cloudflare-wizard.js','apps/web/screens/join-server.js','apps/web/screens/join-server.test.js','apps/web/screens/safe-exit.js','apps/web/screens/security-notice.js','apps/web/screens/security-notice.test.js','apps/web/screens/server-update.js','apps/web/screens/wizard-resume.test.js','apps/web/server-bundle/migrations.sql','apps/web/server-bundle/version.json','apps/web/server-bundle/worker.mjs','apps/web/server-creation-notice.test.js','apps/web/styles.css','apps/web/test-support/feature-source.js','apps/web/test-support/real-sync.js','apps/web/v35.css','apps/web/v35/account-switch-teardown.test.js','apps/web/v35/addon-navigation.js','apps/web/v35/addons-v7.js','apps/web/v35/addons-view.js','apps/web/v35/anime-discover.js','apps/web/v35/anime-discover.test.js','apps/web/v35/anime-hero-no-art.test.js','apps/web/v35/anime-today.js','apps/web/v35/anime.css','apps/web/v35/anime.js','apps/web/v35/anime/bits.js','apps/web/v35/anime/cards.js','apps/web/v35/anime/episodes.js','apps/web/v35/anime/home.js','apps/web/v35/anime/library.js','apps/web/v35/anime/my-list.js','apps/web/v35/anime/playback.js','apps/web/v35/anime/sources.js','apps/web/v35/anime/work-page.js','apps/web/v35/appearance.js','apps/web/v35/appearance.test.js','apps/web/v35/card-reconcile.js','apps/web/v35/cinema-looks.test.js','apps/web/v35/cinema.css','apps/web/v35/cinema.js','apps/web/v35/cinema/account.js','apps/web/v35/cinema/addon-rows-view.js','apps/web/v35/cinema/addon-rows-view.test.js','apps/web/v35/cinema/bits.js','apps/web/v35/cinema/cards.js','apps/web/v35/cinema/discover.js','apps/web/v35/cinema/genre-art.test.js','apps/web/v35/cinema/header-tools.js','apps/web/v35/cinema/hero.js','apps/web/v35/cinema/home.js','apps/web/v35/cinema/playback.js','apps/web/v35/cinema/prewarm.js','apps/web/v35/cinema/season-first.js','apps/web/v35/cinema/season-first.test.js','apps/web/v35/cinema/source-perf.js','apps/web/v35/cinema/sources.js','apps/web/v35/cinema/storage.js','apps/web/v35/cinema/story.js','apps/web/v35/cinema/update-probes.js','apps/web/v35/cinema/watched.js','apps/web/v35/core.css','apps/web/v35/covers.js','apps/web/v35/desktop-work.css','apps/web/v35/dock-compact-motion.test.js','apps/web/v35/downloads.js','apps/web/v35/downloads/active.js','apps/web/v35/downloads/delete.js','apps/web/v35/downloads/details.js','apps/web/v35/downloads/manage.js','apps/web/v35/downloads/on-device.js','apps/web/v35/downloads/page.js','apps/web/v35/downloads/work-link.js','apps/web/v35/field-fixes-20261207.test.js','apps/web/v35/friends.js','apps/web/v35/glass.css','apps/web/v35/home-banners.test.js','apps/web/v35/honest-states.test.js','apps/web/v35/human-sources.js','apps/web/v35/latest-binding.test.js','apps/web/v35/latest-hub.js','apps/web/v35/majlis-refresh.test.js','apps/web/v35/majlis.js','apps/web/v35/manga-work.js','apps/web/v35/manga.css','apps/web/v35/motion-guard.test.js','apps/web/v35/motion-system.js','apps/web/v35/motion-system.test.js','apps/web/v35/own-cover.test.js','apps/web/v35/presence-pace.js','apps/web/v35/presence-pace.test.js','apps/web/v35/problem-report.js','apps/web/v35/problem-report.test.js','apps/web/v35/profile-editor.js','apps/web/v35/reader-hung-page.test.js','apps/web/v35/reader-page-once.test.js','apps/web/v35/reader-translate.test.js','apps/web/v35/reader-usage-pace.test.js','apps/web/v35/reader.js','apps/web/v35/reader/actions.js','apps/web/v35/reader/chapter.js','apps/web/v35/reader/frame.js','apps/web/v35/reader/menu.js','apps/web/v35/reader/scroll-progress.js','apps/web/v35/reader/scroll-stalls.js','apps/web/v35/reader/together.js','apps/web/v35/reader/toolbar.js','apps/web/v35/reader/touch.js','apps/web/v35/reader/zoom.js','apps/web/v35/section-sleep.test.js','apps/web/v35/server-sheet.js','apps/web/v35/settings-center.js','apps/web/v35/settings-center.test.js','apps/web/v35/shell.js','apps/web/v35/shell/account-security.js','apps/web/v35/shell/cards.js','apps/web/v35/shell/chapter-translation.js','apps/web/v35/shell/collections.js','apps/web/v35/shell/drawer-nav.js','apps/web/v35/shell/experience.js','apps/web/v35/shell/home.js','apps/web/v35/shell/library-rating.js','apps/web/v35/shell/library.js','apps/web/v35/shell/manga-banner.js','apps/web/v35/shell/mark-chapters.js','apps/web/v35/shell/notifications.js','apps/web/v35/shell/owner-panel.js','apps/web/v35/shell/personal-rating.js','apps/web/v35/shell/preview-sheet.js','apps/web/v35/shell/saved-updates.js','apps/web/v35/shell/saved-updates.test.js','apps/web/v35/shell/saved-works.js','apps/web/v35/shell/section-switcher.js','apps/web/v35/shell/server-manage.js','apps/web/v35/shell/sheets.js','apps/web/v35/shell/social.js','apps/web/v35/shell/updates.js','apps/web/v35/shell/work-bar.js','apps/web/v35/shell/work-gallery.js','apps/web/v35/shell/work-page.js','apps/web/v35/shell/work-verify.js','apps/web/v35/social-kit.js','apps/web/v35/source-challenge.test.js','apps/web/v35/source-identity.js','apps/web/v35/source-identity.test.js','apps/web/v35/together-regression.test.js','apps/web/v35/together.js','apps/web/v35/unified-view.css','apps/web/v35/unified-view.js','apps/web/v35/updates-feed.test.js','apps/web/v35/updates-view.js','apps/web/v35/updates-view.mount.test.js','apps/web/v35/usage-ledger.js','apps/web/v35/watch-usage-pace.test.js','apps/web/v35/web-findings-medium.test.js','apps/web/v35/web-findings-rest.test.js','apps/web/v35/work-insights.js','apps/web/v35/work-looks.js','apps/web/v35/work-page-tidy.test.js','apps/web/v35/works.js','apps/web/v35/zero-lag-20261207.test.js','docs/ARCHIVED_SERVICES.md','docs/TRANSLATION_PIPELINE.md','docs/VANTARA_FAILURE_MATRIX.md','docs/VANTARA_MASTER_PLAN.md','docs/agent/DESIGN-ROUTING.md','docs/agent/FOUNDATION.md','docs/agent/LARGE-FILES-AUDIT.md','docs/agent/MAP.md','docs/agent/ROUTING.md','docs/brand/INVENTORY.ar.md','docs/brand/PLAN.ar.md','docs/brand/motion/AUDIT.ar.md','docs/brand/motion/SYSTEM.ar.md','packages/domain/src/collections.test.ts','packages/domain/src/collections.ts','packages/domain/src/domain.test.ts','packages/domain/src/frames.test.ts','packages/domain/src/index.ts','packages/domain/src/notifications.test.ts','packages/domain/src/presence.ts','packages/domain/src/social.test.ts','packages/domain/src/social.ts','packages/domain/src/spoilers.test.ts','packages/domain/src/spoilers.ts','packages/domain/src/week.test.ts','packages/domain/src/week.ts','pnpm-lock.yaml','services/sync-worker/migrations/0063_device_label.sql','services/sync-worker/migrations/0064_security_events.sql','services/sync-worker/migrations/0065_signal_sender_device.sql','services/sync-worker/migrations/0068_latest_backup_delta_cursor.sql','services/sync-worker/migrations/0070_latest_shared_log.sql','services/sync-worker/migrations/0071_owner_proof.sql','services/sync-worker/src/accounts.ts','services/sync-worker/src/activity-cost.integration.test.ts','services/sync-worker/src/admin.ts','services/sync-worker/src/audit-20261222.integration.test.ts','services/sync-worker/src/authz-matrix.integration.test.ts','services/sync-worker/src/catch-up.integration.test.ts','services/sync-worker/src/cinema.ts','services/sync-worker/src/collectors.ts','services/sync-worker/src/context.test.ts','services/sync-worker/src/db-errors.ts','services/sync-worker/src/db-outage.integration.test.ts','services/sync-worker/src/identity-invariants.test.ts','services/sync-worker/src/index.ts','services/sync-worker/src/latest-threads.integration.test.ts','services/sync-worker/src/latest-threads.ts','services/sync-worker/src/member-return.ts','services/sync-worker/src/notify-device.ts','services/sync-worker/src/ops-never-block.integration.test.ts','services/sync-worker/src/ops.test.ts','services/sync-worker/src/owner-proof.integration.test.ts','services/sync-worker/src/owner-proof.ts','services/sync-worker/src/post-deploy-adopted.integration.test.ts','services/sync-worker/src/rafiq.ts','services/sync-worker/src/residency.ts','services/sync-worker/src/restore-dates.integration.test.ts','services/sync-worker/src/routes-uncovered.integration.test.ts','services/sync-worker/src/scheduled.integration.test.ts','services/sync-worker/src/secure-index.ts','services/sync-worker/src/security-events.ts','services/sync-worker/src/server-bundle.test.ts','services/sync-worker/src/server-recovery.integration.test.ts','services/sync-worker/src/server-upgrade.integration.test.ts','services/sync-worker/src/together-core.ts','services/sync-worker/src/together.ts','services/web-fetcher/src/audit-20261222.test.ts','services/web-fetcher/src/index.ts','tools/agent/apply-recipe.mjs','tools/agent/dead-code.mjs','tools/agent/map.mjs','tools/agent/module-split.mjs','tools/agent/recipes/foundation.json','tools/agent/shell-sync.mjs','tools/agent/verify-split.mjs','tools/apk-journeys/addons-stage.mjs','tools/apk-journeys/design-stage.mjs','tools/apk-journeys/frame-probe.mjs','tools/apk-journeys/heap-retainers.mjs','tools/apk-journeys/latest-stage.mjs','tools/apk-journeys/report-stage.mjs','tools/apk-journeys/run.mjs','tools/apk-journeys/switch-stage.mjs','tools/apk-journeys/visible.mjs','tools/apk-journeys/watch-stage.mjs','tools/build-server-bundle.mjs','tools/cloudflare-meter.mjs','tools/libtorrent-patches/priority-probe.cpp','tools/libtorrent-patches/vcpkg-overlay/libtorrent/0005-vantara-priority-accounting.patch','tools/torrent-host/host.test.mjs','tools/torrent-host/vantara-torrent.cpp','tools/ui-qa/cold-gate.mjs','tools/ui-qa/frames.mjs','tools/ui-qa/motion-gate.mjs','tools/ui-qa/motion-stress.mjs','tools/ui-qa/rig.mjs','tools/ui-qa/seen.mjs','vitest.config.ts']) seams.add(path);
// REBIRTH seams (owner decision 5, 3 Dec 2026): join/return model, per-server device keys, latest-engine root causes, on-device digest; exact paths only.
for(const path of ['apps/web/lib/config.test.js','apps/web/lib/latest-engine-rootcause.test.js','apps/web/lib/digest.js','apps/web/lib/digest.test.js','apps/web/screens/accounts-return.test.js','apps/web/screens/join-server.test.js','services/sync-worker/migrations/0060_join_identity.sql','services/sync-worker/migrations/0061_member_return.sql','services/sync-worker/src/identity-invariants.test.ts','services/sync-worker/src/member-return.ts']) seams.add(path);
// main files merged into Debug (owner, 4 Dec 2026): already shipped on Stable; exact paths only.
for(const path of ['.github/workflows/android-release.yml','.github/workflows/bump-min-version.yml','.github/workflows/sync-worker.yml','docs/plans/94-percent-reduction.ar.md','extensions/runtime-android/integration/src/androidTest/kotlin/com/vantara/runtime/PublishedRepoRegistrationTest.kt','services/sync-worker/src/collector-policy.test.ts','services/sync-worker/src/version-gate.test.ts']) seams.add(path);
// REBIRTH test seams (owner, 3 Dec 2026): tests that asserted the closed holes (S-01/S-03/S-06/S-09) rewritten to the secure behavior, plus D1 plan tests.
for(const path of ['apps/web/lib/identity.test.js','apps/web/screens/add-account.test.js','services/sync-worker/src/client-auth.test.ts','services/sync-worker/src/d1-read-paths.test.ts','services/sync-worker/src/majlis-chat.integration.test.ts','services/sync-worker/src/privacy.integration.test.ts','services/sync-worker/verify.mjs']) seams.add(path);
// REBIRTH removals (owner, 3 Dec 2026): the retired device-approval system's own test.
for(const path of ['services/sync-worker/src/device-approval.integration.test.ts']) removed.add(path);
// VANTARA Motion System (owner, 4 Dec 2026): one motion engine; GSAP replaced by motion-system.js.
for(const path of ['apps/web/vendor/gsap.esm.js','apps/web/vendor/gsap.LICENSE.md']) removed.add(path);
// CLEANUP batch 1 removals (owner, 4 Dec 2026): one-off QA/probe/preview workflows (74 → 20) and the retired spike prototype; exact paths only.
for(const path of [".github/workflows/addon-delivery-ui-qa.yml", ".github/workflows/android-release-login-verify.yml", ".github/workflows/aniyomi-real-qa.yml", ".github/workflows/apk-downloads-shots.yml", ".github/workflows/apk-loading-stage.yml", ".github/workflows/apk-manga-downloads-live.yml", ".github/workflows/apk-mkv-regression.yml", ".github/workflows/apk-player-shots.yml", ".github/workflows/apk-room-shots.yml", ".github/workflows/apk-sources-live.yml", ".github/workflows/apk-torrent-swarm.yml", ".github/workflows/apk-torrent-throughput.yml", ".github/workflows/approve-device.yml", ".github/workflows/audit-emulator.yml", ".github/workflows/debug-cloudstream-bridge-qa.yml", ".github/workflows/debug-journeys.yml", ".github/workflows/debug-shell-cache-qa.yml", ".github/workflows/design-capture.yml", ".github/workflows/engine-predebug-qa.yml", ".github/workflows/manga-repository-management-qa.yml", ".github/workflows/pwa-edge-trace.yml", ".github/workflows/reference-cloudstream.yml", ".github/workflows/runtime-live-sweep.yml", ".github/workflows/source-certification.yml", ".github/workflows/spike-extension-engine.yml", ".github/workflows/torrent-ab-probe.yml", ".github/workflows/torrent-engines-probe.yml", ".github/workflows/translation-models.yml", ".github/workflows/translation-runtime.yml", ".github/workflows/vendor-agent-skills.yml", ".github/workflows/video-auto-recovery-qa.yml", ".github/workflows/video-cinema-live-qa.yml", ".github/workflows/video-compat-cohort.yml", ".github/workflows/video-player-decoded-frame-qa.yml", ".github/workflows/video-registration-matrix-qa.yml", ".github/workflows/video-repository-live-qa.yml", ".github/workflows/windows-0318-release.yml", ".github/workflows/windows-195-preview.yml", ".github/workflows/windows-current-release.yml", ".github/workflows/windows-current-verify.yml", ".github/workflows/windows-installer-check.yml", ".github/workflows/windows-playback-targeted.yml", ".github/workflows/windows-player-review.yml", ".github/workflows/windows-preview.yml", ".github/workflows/windows-preview7-release.yml", ".github/workflows/windows-preview8-release.yml", ".github/workflows/windows-subtitle-0317-release.yml", ".github/workflows/windows-torrent-0316-release.yml", ".github/workflows/windows-torrent-ab.yml", ".github/workflows/windows-torrent-benchmark-integration.yml", ".github/workflows/windows-torrent-probe.yml", ".github/workflows/windows-torrent-recovery-preview.yml", ".github/workflows/windows-unified-preview.yml", "spike/RESULTS.md", "spike/SPIKE.md", "spike/docker-compose.uchiyomi.yml", "spike/extension-engine/NOTICE", "spike/extension-engine/app/build.gradle.kts", "spike/extension-engine/app/src/main/AndroidManifest.xml", "spike/extension-engine/app/src/main/kotlin/com/vantara/verification/VantaraProfiles.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/ArabicSourceLoading.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/ArabicSourceSelection.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/BatchConsent.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/BatchContentLabel.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/BoundedPayloadReader.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueCrawlCheckpointStore.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueCrawlRunner.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueCrawlService.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueCrawlServiceContract.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueCrawlStateStore.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueCrawlUiPolicy.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueFilterPolicy.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CatalogueListingResolver.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/ChromeUserAgent.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/CloudflareInteractionPolicy.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/DilarCryptoCompat.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/FileExtensionLoader.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/GeneratedSources.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/HttpStopPolicy.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/ImagePayloadPolicy.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/MainActivity.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/ProbeCheckpointStore.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/ProbeResiliencePolicy.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/RxAwait.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/SourceCompatRepairs.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/SourceProbe.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/Sources.kt", "spike/extension-engine/app/src/main/kotlin/dev/vantara/spike/UserAgentMetadataAlign.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/AppInfo.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/AndroidCookieJar.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/HostRouting.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/JavaScriptEngine.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/NetworkHelper.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/OkHttpExtensions.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/Requests.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/BrowserVerificationInterceptor.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareRequestPolicy.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/HostCircuitBreaker.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/HttpsUpgradeInterceptor.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/UncaughtExceptionInterceptor.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/UserAgentInterceptor.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/WebViewActivityHolder.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/CatalogueSource.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/ConfigurableSource.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/Source.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/SourceFactory.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/UnmeteredSource.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/Filter.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/FilterList.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/MangasPage.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/Page.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/SChapter.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/SManga.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/SMangaUpdate.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/model/UpdateStrategy.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/source/online/HttpSource.kt", "spike/extension-engine/app/src/main/kotlin/eu/kanade/tachiyomi/util/JsoupExtensions.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/ArabicSourceSelectionTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/BatchContentLabelTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/BoundedPayloadReaderTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueCrawlCheckpointStoreTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueCrawlManifestTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueCrawlRunnerTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueCrawlServiceContractTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueCrawlStateStoreTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueCrawlUiPolicyTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueFilterPolicyTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CatalogueListingResolverTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CataloguePageFailurePolicyTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/ChromeUserAgentTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/CloudflareInteractionPolicyTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/DilarCryptoCompatTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/HttpSourceImageContractTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/HttpStopPolicyTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/ImagePayloadPolicyTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/ProbeCheckpointStoreTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/ProbeResiliencePolicyTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/ProbeValueDescriptionTest.kt", "spike/extension-engine/app/src/test/kotlin/dev/vantara/spike/SourceCompatRepairsTest.kt", "spike/extension-engine/app/src/test/kotlin/eu/kanade/tachiyomi/network/interceptor/BrowserVerificationInterceptorTest.kt", "spike/extension-engine/build.gradle.kts", "spike/extension-engine/gradle.properties", "spike/extension-engine/settings.gradle.kts", "spike/extension-engine/tools/generate_arabic_sources.py", "spike/extension-engine/tools/test_generate_arabic_sources.py", "spike/out/ARABIC_SOURCES.md", "spike/out/arabic-source-verdicts-round2.json", "spike/out/arabic-source-verdicts.json", "spike/out/arabic-typeset-basic-vs-raqm.png", "spike/probes/01-source-verdict.js", "spike/probes/02-search-vs-popular.js", "spike/probes/03-image-validation.js", "spike/probes/04-arabic-typeset.py", "spike/probes/05-probe-all-arabic.js", "spike/probes/06-catalog-confidence-audit.js", "spike/uchiyomi-openapi-v0.34.yaml"]) removed.add(path);
// Owner lockout and join fixes (owner, 4 Dec 2026): version headers on every server call (content-api, reader),
// SVG server/room images (media-encode), server identity table (0062), and the real client-vs-Worker journeys guard.
for(const path of ['apps/web/lib/content-api.js','apps/web/reader.js','apps/web/v35/media-encode.js','apps/web/v35/media-encode.test.js','apps/web/lib/journeys.test.js','services/sync-worker/migrations/0062_server_profile.sql']) seams.add(path);
// CLEANUP batch 1 (owner, 4 Dec 2026): historical docs with no reference from code, tests, workflows or kept docs, moved to the private archive; exact paths only.
for(const path of ["docs/ADDONS_ACCEPTANCE_STATUS_20261028.md", "docs/ADDONS_SCREENSHOT_REGRESSIONS_20261028.md", "docs/ADDONS_V7_DEBUG_VALIDATION_20261027.md", "docs/ADDONS_V7_HANDOFF_20261027.md", "docs/DEBUG_UPDATES.md", "docs/HANDOFF_2026-10-15.md", "docs/RELEASES.md", "docs/TOGETHER-NATIVE-VERIFICATION.md", "docs/TOGETHER-VERIFICATION.md", "docs/TORRENT_STARTUP_HANDOFF.md", "docs/UPDATES.md", "docs/VANTARA_HANDOFF_20261108.ar.md", "docs/WINDOWS_COMPATIBILITY_TRACKER.md", "docs/addons/ANDROID_DELIVERY_HANDOFF.ar.md", "docs/addons/ANDROID_VIDEO_HANDOFF_20261101.ar.md", "docs/addons/ANIME_DETAIL_20261104.ar.md", "docs/addons/COVERAGE.md", "docs/addons/DISCOVERY_GROUP1_20261103.ar.md", "docs/addons/ENGINE_COMPAT_20261105.ar.md", "docs/addons/ENGINE_DIAGNOSIS_20261029.md", "docs/addons/HANDOFF_CERTIFICATION_20261105.ar.md", "docs/addons/HANDOFF_ENGINE_20261031.md", "docs/addons/HANDOFF_ENGINE_20261106.ar.md", "docs/addons/IMPLEMENTATION-REPORT.md", "docs/addons/PLAN.md", "docs/addons/PLAYBACK_GROUP2_20261103.ar.md", "docs/addons/REQUIREMENTS.md", "docs/addons/RESEARCH.md", "docs/addons/REVIEW-REPORT.md", "docs/addons/SOURCE_SCOPE_20261114.ar.md", "docs/addons/SPEC.md", "docs/addons/STATUS.md", "docs/addons/UI-REPORT.md", "docs/addons/VISUAL_DIAGNOSTICS_20261103.ar.md", "docs/addons/WORK_MOTION_HANDOFF_20261108.ar.md", "docs/addons/chapter-availability-2026-10-25.md", "docs/addons/evidence/20261101/anime-58c6.md", "docs/addons/evidence/20261101/anime-65a6.md", "docs/addons/evidence/20261101/aniyomi-58c6.txt", "docs/addons/evidence/20261101/aniyomi-65a6.txt", "docs/addons/evidence/20261101/cinema-58c6.md", "docs/addons/evidence/20261101/cinema-65a6.md", "docs/addons/evidence/20261101/frames-58c6.txt", "docs/addons/evidence/20261101/local-junit-summary.json", "docs/addons/evidence/20261101/native-source-observations-65a6.json", "docs/addons/evidence/20261101/optional-manga-203c-result.json", "docs/addons/evidence/20261101/optional-manga-and-lifecycle-native-junit.json", "docs/addons/evidence/20261101/optional-manga-fc6c-result.json", "docs/addons/evidence/20261101/parallel-closure-app-junit.json", "docs/addons/evidence/20261101/parallel-closure-cloudstream-junit.json", "docs/addons/evidence/android-delivery-20261102.json", "docs/addons/fixes/2026-10-09-claude-integration/README.md", "docs/addons/fixes/2026-10-09-claude-integration/hub-desktop.png", "docs/addons/fixes/2026-10-09-claude-integration/hub-mobile.png", "docs/addons/fixes/2026-10-09-claude-integration/picker-mobile.png", "docs/addons/fixes/2026-10-09-claude-integration/source-desktop.png", "docs/addons/fixes/2026-10-09-claude-integration/source-mobile.png", "docs/addons/fixes/2026-10-09-picker/README.md", "docs/addons/fixes/2026-10-09-picker/desktop.png", "docs/addons/fixes/2026-10-09-picker/mobile.png", "docs/addons/proofs/catalog-frame.png", "docs/addons/proofs/catalog-ready.png", "docs/addons/proofs/chapter-availability-20261025/arabic-provider-search.json", "docs/addons/proofs/chapter-availability-20261025/live-teamx-verification.json", "docs/addons/proofs/comprehensive-audit-2026-10-15/provider-probes.json", "docs/addons/proofs/manager-desktop.png", "docs/addons/proofs/manager-mobile.png", "docs/addons/proofs/source-audit.json", "docs/addons/proofs/subsense-20261020/README.md", "docs/addons/proofs/subsense-20261020/title-android-parser-after.json", "docs/addons/proofs/subsense-20261020/title-android-parser-summary.json", "docs/addons/proofs/subsense-20261020/title-ass-structure-summary.json", "docs/addons/proofs/subsense-20261020/title-downloads-summary.json", "docs/addons/proofs/subsense-20261020/title-native-live-after.json", "docs/addons/proofs/subsense-20261020/title-web-parser-after.json", "docs/addons/proofs/subsense-20261020/title-web-parser-summary.json", "docs/addons/proofs/subtitle-live-on-frame.png", "docs/addons/proofs/subtitle-source-sheet.png", "docs/addons/proofs/ui/anime-picker-after-1366.png", "docs/addons/proofs/ui/anime-picker-after-1920.png", "docs/addons/proofs/ui/anime-picker-after-390.png", "docs/addons/proofs/ui/anime-top-picker.png", "docs/addons/proofs/ui/anime-work-menu.png", "docs/addons/proofs/ui/cinema-top-picker.png", "docs/addons/proofs/ui/cinema-work-menu.png", "docs/addons/proofs/ui/picker-after-1366.png", "docs/addons/proofs/ui/picker-after-1920.png", "docs/addons/proofs/ui/picker-after-390.png", "docs/addons/proofs/ui/picker-before-1366.png", "docs/addons/proofs/ui/picker-before-1920.png", "docs/addons/proofs/ui/picker-before-390.png", "docs/addons/proofs/ui/profile-after-1366.png", "docs/addons/proofs/ui/profile-after-1920.png", "docs/addons/proofs/ui/profile-after-390.png", "docs/addons/proofs/ui/profile-before-1366.png", "docs/addons/proofs/ui/profile-before-1920.png", "docs/addons/proofs/ui/profile-before-390.png", "docs/addons/proofs/ui/subtitle-adjust-desktop.png", "docs/addons/proofs/ui/subtitle-adjust-mobile-negative.png", "docs/addons/proofs/ui/subtitle-adjust-mobile-positive.png", "docs/addons/proofs/ui/subtitle-adjust-mobile-zero.png", "docs/addons/proofs/ui/subtitle-selection-after-mobile.png", "docs/addons/proofs/ui/subtitle-selection-before.png", "docs/addons/proofs/ui/subtitle-selection-long-mobile.png", "docs/addons/proofs/ui/subtitle-size-100.png", "docs/addons/proofs/ui/subtitle-size-250.png", "docs/addons/proofs/ui/subtitle-size-75.png", "docs/addons/rebuild/DESIGN.md", "docs/addons/rebuild/NATIVE-BOUNDARY-AUDIT.md", "docs/addons/rebuild/REPORT.md", "docs/addons/rebuild/STREMIO-2026-10-09-RESEARCH.md", "docs/addons/rebuild/STREMIO-RESEARCH.md", "docs/addons/rebuild/UX-AUDIT.md", "docs/addons/rebuild/native-torrent/ARTIFACTS.json", "docs/addons/rebuild/native-torrent/evidence-84055a4/native-http.json", "docs/addons/rebuild/native-torrent/evidence-84055a4/native-torrent.json", "docs/addons/rebuild/native-torrent/evidence-84055a4/runtime.json", "docs/addons/rebuild/screenshots/after-bundle-preview-mobile.png", "docs/addons/rebuild/screenshots/after-details-mobile.png", "docs/addons/rebuild/screenshots/after-explore-1366.png", "docs/addons/rebuild/screenshots/after-explore-1920.png", "docs/addons/rebuild/screenshots/after-explore-mobile.png", "docs/addons/rebuild/screenshots/after-installed-1366.png", "docs/addons/rebuild/screenshots/after-installed-mobile.png", "docs/addons/rebuild/screenshots/after-library-1366.png", "docs/addons/rebuild/screenshots/after-live-preview-mobile.png", "docs/addons/rebuild/screenshots/after-source-1366.png", "docs/addons/rebuild/screenshots/after-source-mobile.png", "docs/addons/rebuild/screenshots/before-desktop.png", "docs/addons/rebuild/screenshots/before-duplicate-error.png", "docs/addons/rebuild/screenshots/before-mobile.png", "docs/addons/rebuild/screenshots/before-preview-mobile.png", "docs/audit/ux-2026-11-12/README.md", "docs/audit/ux-2026-11-12/TECH_DEBT.md", "docs/audit/ux-2026-11-12/android/audit-addons.mjs", "docs/audit/ux-2026-11-12/android/audit.mjs", "docs/audit/ux-2026-11-12/android/audit.sh", "docs/audit/ux-2026-11-12/scripts/debt/dups.mjs", "docs/audit/ux-2026-11-12/scripts/debt/graph.mjs", "docs/audit/ux-2026-11-12/scripts/debt/s29-dock.mjs", "docs/audit/ux-2026-11-12/scripts/debt/s31-motion-base.mjs", "docs/audit/ux-2026-11-12/scripts/debt/s32-profile.mjs", "docs/audit/ux-2026-11-12/scripts/harness.mjs", "docs/audit/ux-2026-11-12/scripts/s01-boot.mjs", "docs/audit/ux-2026-11-12/scripts/s02-movie.mjs", "docs/audit/ux-2026-11-12/scripts/s03-scroll.mjs", "docs/audit/ux-2026-11-12/scripts/s04-slow.mjs", "docs/audit/ux-2026-11-12/scripts/s05-switch.mjs", "docs/audit/ux-2026-11-12/scripts/s06-frames.mjs", "docs/audit/ux-2026-11-12/scripts/s07-offline.mjs", "docs/audit/ux-2026-11-12/scripts/s08-stress.mjs", "docs/audit/ux-2026-11-12/scripts/s09-dock.mjs", "docs/audit/ux-2026-11-12/scripts/s10-workcls.mjs", "docs/audit/ux-2026-11-12/scripts/s11-sweep.mjs", "docs/audit/ux-2026-11-12/scripts/s12-deep.mjs", "docs/audit/ux-2026-11-12/scripts/s13-social.mjs", "docs/audits/ADDONS_AUDIT_2026-11-15.md", "docs/audits/DOWNLOADS_AUDIT_2026-11-15.md", "docs/audits/FINDINGS_LEDGER_20261126.ar.md", "docs/audits/MANGA_DOWNLOADS_AUDIT_2026-11-15.md", "docs/audits/MIHON_NETWORK_PARITY_STUDY.md", "docs/audits/STORAGE_ARCHITECTURE_PLAN.md", "docs/audits/TOGETHER_AUDIT_2026-11-14.md", "docs/audits/TOGETHER_AUDIT_2026-11-15.md", "docs/audits/VANTARA_ANIME_FULL_AUDIT.md", "docs/audits/WATCH_TOGETHER_VISION.md", "docs/audits/engine-compatibility-review-2026-10-31.md", "docs/audits/engine-file-manifest-2026-10-31.json", "docs/audits/video-repo-debug-2026-11-01.md", "docs/design/2026-11-12/README.md", "docs/design/2026-11-12/addons.html", "docs/design/2026-11-12/boards/board-addons.png", "docs/design/2026-11-12/boards/board-cinema.png", "docs/design/2026-11-12/boards/board-manga-real.png", "docs/design/2026-11-12/boards/board-manga.png", "docs/design/2026-11-12/boards/board-unified-legend.png", "docs/design/2026-11-12/boards/board-webtoon.png", "docs/design/2026-11-12/capture/capture-manga.mjs", "docs/design/2026-11-12/capture/capture.sh", "docs/design/2026-11-12/cinema.html", "docs/design/2026-11-12/manga.html", "docs/design/2026-11-12/mock.css", "docs/design/2026-11-12/real/cinema-board.mjs", "docs/design/2026-11-12/real/legend.css", "docs/design/2026-11-12/real/manga-board.mjs", "docs/design/2026-11-12/real/manga-looks.css", "docs/design/2026-11-12/real/snap.mjs", "docs/design/2026-11-12/real/unified-board.mjs", "docs/design/2026-11-12/real/unified-look.css", "docs/design/2026-11-12/real/webtoon-board.mjs", "docs/design/2026-11-12/real/webtoon.css", "docs/design/2026-11-12/render.mjs", "docs/design/2026-11-12/unified.html", "docs/diagnostics/SYNC-RECOVERY-2026-10-09.ar.md", "docs/diagnostics/THE-ROCK-2026-10-03-results.json", "docs/diagnostics/THE-ROCK-2026-10-03.md", "docs/diagnostics/stable-login-2026-10-26.md", "docs/handoff/WINDOWS_DEBUG_HANDOFF.md", "docs/performance/torrent-startup-benchmark.md", "docs/performance/windows-public-startup-path-audit-2026-10-19.md", "docs/plans/2026-10-25-chapter-availability.md", "docs/plans/2026-10-26-stable-login.md", "docs/plans/2026-11-04-anime-detail-behavior.md", "docs/plans/2026-11-27-vantaralist-teamx-coverage.json", "docs/plans/2026-11-27-vantaralist.ar.md", "docs/plans/94-percent-reduction.ar.md", "docs/plans/MASTER_PLAN_20261127.ar.md", "docs/plans/REPORT_20261127_NIGHT.ar.md", "docs/superpowers/plans/2026-09-18-b2-review-fixes.md", "docs/superpowers/plans/2026-09-18-b8-social-recommendations.md", "docs/superpowers/plans/2026-09-21-background-catalogue-crawl.md", "docs/superpowers/plans/2026-09-30-profile-design-polish.md", "docs/superpowers/plans/2026-10-04-addon-fabric-rebuild.md", "docs/superpowers/plans/2026-10-05-translation-100s-independent.md", "docs/superpowers/plans/2026-10-05-translation-v2-lettering-performance.md", "docs/superpowers/plans/2026-10-09-addon-playback-compatibility.md", "docs/superpowers/plans/2026-10-17-manga-performance-investigation.md", "docs/superpowers/plans/2026-10-28-repository-compat-runtime.md", "docs/superpowers/plans/2026-10-28-vantara-runtime-worker.md", "docs/superpowers/plans/2026-11-03-visual-diagnostics.md", "docs/superpowers/specs/2026-09-17-b2-unified-identity-design.md", "docs/superpowers/specs/2026-09-18-b8-social-recommendations-design.md", "docs/superpowers/specs/2026-09-21-background-catalogue-crawl-design.md", "docs/superpowers/specs/2026-10-05-translation-v2-lettering-performance-design.md", "docs/superpowers/specs/2026-11-03-visual-diagnostics-design.md", "docs/translation-v2/BRANCH-COMPARISON.ar.md", "docs/translation-v2/INDEPENDENT-100S-VALIDATION.md", "docs/translation-v2/S23-RUNTIME-CAPACITY.md", "docs/translation-v2/THREE-ANCHOR-INTEGRATION.ar.md", "docs/translation-v2/VALIDATION.md", "docs/translation-v2/evidence/THREE-ANCHOR-VALIDATION.md", "docs/translation-v2/evidence/f248-visual/AUDIT.md", "docs/translation-v2/evidence/f248-visual/evidence.json", "docs/translation-v2/evidence/f248-visual/instrumentation.txt", "docs/translation-v2/evidence/f248-visual/rendered-flat.png", "docs/translation-v2/evidence/f248-visual/rendered-real-magician.png", "docs/translation-v3-investigation-20261017/REPORT.ar.md", "docs/translation-v3-investigation-20261017/corpus-jvm.tsv", "docs/translation-v3-investigation-20261017/corpus-manifest.json", "docs/translation-v3-investigation-20261017/engines-jvm.tsv", "feed-live-audit-20261015.json", "VANTARA_MEDIA_PLAN.md", "CAPACITOR_EXTENSION_BRIDGE.md"]) removed.add(path);
// CLEANUP batch 1 (owner, 4 Dec 2026): docs whose links pointed at archived files now name the archive instead.
for(const path of ['docs/BLUEPRINT.md','docs/DECISIONS.md','docs/README.md','docs/UPSTREAMS.md','docs/VANTARA_EXTENSIONS.md']) seams.add(path);
// FOUNDATION removals (owner, 3 Dec 2026): proven-dead files; exact paths only.
for(const path of ['.env.example','.github/workflows/frontend-reference-qa.yml','apps/api/package.json','apps/api/src/admin-authorization.test.ts','apps/api/src/app.logging.test.ts','apps/api/src/app.test.ts','apps/api/src/app.ts','apps/api/src/auth-logout-all.test.ts','apps/api/src/cors.test.ts','apps/api/src/discovery.test.ts','apps/api/src/failure.test.ts','apps/api/src/jobs/index.ts','apps/api/src/lib/chapter-fallback.test.ts','apps/api/src/lib/config.ts','apps/api/src/lib/context.identity.test.ts','apps/api/src/lib/context.relink.test.ts','apps/api/src/lib/context.ts','apps/api/src/lib/cors.ts','apps/api/src/lib/crypto.ts','apps/api/src/lib/images.ts','apps/api/src/lib/sessions.atomic.test.ts','apps/api/src/lib/sessions.ts','apps/api/src/media.test.ts','apps/api/src/route-surface.test.ts','apps/api/src/routes/admin.ts','apps/api/src/routes/auth.ts','apps/api/src/routes/catalog.ts','apps/api/src/routes/discovery.ts','apps/api/src/routes/library.ts','apps/api/src/routes/media.ts','apps/api/src/routes/reports.ts','apps/api/src/routes/source-contract.test.ts','apps/api/src/routes/sources.ts','apps/api/src/routes/translate.ts','apps/api/src/server.ts','apps/api/tsconfig.json','apps/web/lib/content-api.js','apps/web/lib/content-api.test.js','apps/web/lib/passport-v2.test.js','apps/web/lib/report.js','apps/web/lib/report.test.js','apps/web/lib/tasks.js','apps/web/lib/tasks.test.js','apps/web/reader.js','apps/web/reader.test.js','apps/web/vendor/hls.light.min.js','docs/DEPLOY.md','infra/api.Dockerfile','infra/backup-postgres.sh','infra/docker-compose.ci.yml','infra/docker-compose.nobuild.yml','infra/docker-compose.yml','infra/postgres-init/10-create-uchiyomi.sh','infra/restore-postgres.sh','infra/test-db-bootstrap.sh','infra/worker.Dockerfile','packages/db/migrations/0001_init.sql','packages/db/migrations/0002_translation.sql','packages/db/migrations/0003_probe_history.sql','packages/db/migrations/0004_identity_links.sql','packages/db/migrations/0005_correlation.sql','packages/db/migrations/0006_drop_retired_social.sql','packages/db/migrations/0007_identity_token_expiry.sql','packages/db/migrations/0008_token_mint_reconciliation.sql','packages/db/package.json','packages/db/src/bootstrap.test.ts','packages/db/src/index.test.ts','packages/db/src/index.ts','packages/db/src/migrate.ts','packages/db/tsconfig.json','packages/domain/src/chapters.test.ts','packages/domain/src/chapters.ts','packages/domain/src/diagnostics.ts','packages/domain/src/downloads.test.ts','packages/domain/src/downloads.ts','packages/domain/src/identities.ts','packages/domain/src/media-token.test.ts','packages/domain/src/media-token.ts','packages/domain/src/read-together.test.ts','packages/domain/src/read-together.ts','packages/domain/src/source-verdict.ts','packages/domain/src/top-works.test.ts','packages/domain/src/top-works.ts','packages/uchiyomi/package.json','packages/uchiyomi/src/client.test.ts','packages/uchiyomi/src/client.ts','packages/uchiyomi/src/index.ts','packages/uchiyomi/src/types.ts','packages/uchiyomi/tsconfig.json','services/translation-worker/README.md','services/translation-worker/fonts/BalooBhaijaan2-OFL.txt','services/translation-worker/fonts/BalooBhaijaan2.ttf','services/translation-worker/pyproject.toml','services/translation-worker/requirements-dev.txt','services/translation-worker/requirements.txt','services/translation-worker/tests/__init__.py','services/translation-worker/tests/pages/p10_breaker1.jpg','services/translation-worker/tests/pages/p11_breaker2.jpg','services/translation-worker/tests/pages/p1_magician.jpg','services/translation-worker/tests/pages/p2_skeleton.jpg','services/translation-worker/tests/pages/p3_village.jpg','services/translation-worker/tests/pages/p4_stamina.jpg','services/translation-worker/tests/pages/p5_rain.jpg','services/translation-worker/tests/pages/p6_smoke.jpg','services/translation-worker/tests/pages/p7_captions.jpg','services/translation-worker/tests/pages/p8_darklord.jpg','services/translation-worker/tests/pages/p9_sfx.jpg','services/translation-worker/tests/test_arabic.py','services/translation-worker/tests/test_regression_pages.py','services/translation-worker/tests/test_server.py','services/translation-worker/tests/test_textless_skip.py','services/translation-worker/tools/ctd_seg_only.py','services/translation-worker/vantara_worker/__init__.py','services/translation-worker/vantara_worker/arabic.py','services/translation-worker/vantara_worker/clean.py','services/translation-worker/vantara_worker/cli.py','services/translation-worker/vantara_worker/layout.py','services/translation-worker/vantara_worker/models.py','services/translation-worker/vantara_worker/ocr.py','services/translation-worker/vantara_worker/pipeline.py','services/translation-worker/vantara_worker/regions.py','services/translation-worker/vantara_worker/server.py','services/translation-worker/vantara_worker/translate_client.py','services/translation-worker/vantara_worker/vision/__init__.py','services/translation-worker/vantara_worker/vision/bubbles.py','services/translation-worker/vantara_worker/vision/common.py','services/translation-worker/vantara_worker/vision/detect.py','services/translation-worker/vantara_worker/vision/glyphs.py','services/translation-worker/vantara_worker/vision/inpaint.py']) removed.add(path);
// Owner-authorized 94% collector-only reduction, 28 November.
for (const path of ['services/sync-worker/migrations/0055_collector_policy.sql','services/sync-worker/src/collector-policy.ts','services/sync-worker/src/collector-policy.test.ts','services/sync-worker/src/collectors.ts','services/sync-worker/src/collectors.integration.test.ts','services/sync-worker/src/admin.ts','services/sync-worker/src/admin.integration.test.ts','services/sync-worker/src/secure-index.ts','apps/web/lib/update-engine.js','apps/web/lib/update-engine-local.test.js','apps/web/v35/shell.js','apps/web/sw.js','docs/plans/94-percent-reduction.ar.md']) seams.add(path);
// Owner-authorized VANTARA ZERO D1 read optimization & Stable cutoff, 29 November.
for (const path of ['services/sync-worker/migrations/0056_d1_zero_read_optimization.sql','services/sync-worker/src/d1-read-paths.test.ts','services/sync-worker/src/manga-sites.test.ts','services/sync-worker/src/types.ts','services/sync-worker/src/version-gate.ts','services/sync-worker/src/version-gate.test.ts','apps/web/lib/force-update.js','apps/web/lib/force-update.test.js','apps/web/lib/sync.js','apps/web/lib/source-policy-feed.test.js','apps/web/v35/latest-sweep.test.js','apps/web/v35/updates-view.js']) seams.add(path);
// Owner-approved Beta documentation baseline (5 Dec 2026): exact documentation paths only.
for(const path of ["USAGE_POLICY.md","docs/ARCHITECTURE.md","docs/BACKEND_FREEZE.md","docs/DEPLOY.md","docs/DEVELOPMENT.md","docs/PRODUCT_VISION.md","docs/PWA.md","docs/REPOSITORY_REVIEW.md","docs/SELF_HOSTING_AND_UPDATES.md","docs/SOURCES_TRANSITION.md","docs/UNIFIED_UPDATES.md","docs/VANTARA_ROADMAP.md","docs/VANTARA_SOCIAL_SYSTEM.md","docs/VANTARA_TRANSPORT.md","docs/WINDOWS_PREVIEW.md"]) seams.add(path);
// Owner-authorized isolated frontend browser QA; exact path, no broader permissions.
seams.add('.github/workflows/frontend-reference-qa.yml');
// Inherited from owner-designated backend baseline 5ddf5e5; restore the exact registration from its storage work.
seams.add('apps/web/lib/server-storage.js');
// Owner-requested Debug design batch, 4 December: exact player implementation and design-evidence paths only.
for (const path of [".github/workflows/player-shots.yml","android/app/src/androidTest/java/com/vantara/anime/player/PlayerScreensDeviceTest.kt","android/app/src/main/kotlin/com/vantara/anime/player/PlayPauseMorph.kt","android/app/src/test/java/com/vantara/anime/player/PlayPauseShapeTest.kt"]) seams.add(path);
// Design evidence is new documentation only; no directory-wide allowance or changes to the protected baseline.
const designEvidence = new Set([
  "docs/brand/DECISIONS.ar.md",
  "docs/brand/STATUS.ar.md",
  "docs/brand/appearance/build.py",
  "docs/brand/appearance/extra.css",
  "docs/brand/appearance/index.html",
  "docs/brand/appearance/review-01-desktop.png",
  "docs/brand/appearance/review-01-names.png",
  "docs/brand/appearance/review-01-phone.png",
  "docs/brand/icons/CATALOG.ar.md",
  "docs/brand/icons/build.py",
  "docs/brand/icons/family.json",
  "docs/brand/icons/family.py",
  "docs/brand/icons/index.html",
  "docs/brand/icons/owner-discover.png",
  "docs/brand/icons/owner-friends.png",
  "docs/brand/icons/owner-library.png",
  "docs/brand/icons/owner-sections.png",
  "docs/brand/icons/owner-traced.json",
  "docs/brand/icons/page.py",
  "docs/brand/icons/paths.json",
  "docs/brand/icons/review-03.png",
  "docs/brand/icons/review-nav.html",
  "docs/brand/icons/review-nav.png",
  "docs/brand/icons/review-solid.html",
  "docs/brand/icons/review-solid.png",
  "docs/brand/icons/review.py",
  "docs/brand/icons/seek.json",
  "docs/brand/icons/seek.py",
  "docs/brand/icons/solid-app.json",
  "docs/brand/icons/solid_app.py",
  "docs/brand/icons/svg/addons.svg",
  "docs/brand/icons/svg/anime.svg",
  "docs/brand/icons/svg/audio.svg",
  "docs/brand/icons/svg/bookmark.svg",
  "docs/brand/icons/svg/camera.svg",
  "docs/brand/icons/svg/cc.svg",
  "docs/brand/icons/svg/chart.svg",
  "docs/brand/icons/svg/check.svg",
  "docs/brand/icons/svg/cinema.svg",
  "docs/brand/icons/svg/clock.svg",
  "docs/brand/icons/svg/download.svg",
  "docs/brand/icons/svg/episodes.svg",
  "docs/brand/icons/svg/fit.svg",
  "docs/brand/icons/svg/friends.svg",
  "docs/brand/icons/svg/grid.svg",
  "docs/brand/icons/svg/history.svg",
  "docs/brand/icons/svg/info.svg",
  "docs/brand/icons/svg/library.svg",
  "docs/brand/icons/svg/lock.svg",
  "docs/brand/icons/svg/manga.svg",
  "docs/brand/icons/svg/more.svg",
  "docs/brand/icons/svg/nexttrack.svg",
  "docs/brand/icons/svg/pages.svg",
  "docs/brand/icons/svg/palette.svg",
  "docs/brand/icons/svg/pause.svg",
  "docs/brand/icons/svg/pip.svg",
  "docs/brand/icons/svg/playtri.svg",
  "docs/brand/icons/svg/seekback.svg",
  "docs/brand/icons/svg/seekfwd.svg",
  "docs/brand/icons/svg/server.svg",
  "docs/brand/icons/svg/shield.svg",
  "docs/brand/icons/svg/sliders.svg",
  "docs/brand/icons/svg/spark.svg",
  "docs/brand/icons/svg/speed.svg",
  "docs/brand/icons/svg/sync.svg",
  "docs/brand/icons/svg/trash.svg",
  "docs/brand/icons/svg/user.svg",
  "docs/brand/icons/svg/volume.svg",
  "docs/brand/icons/trace.py",
  "docs/brand/letters/batch-01.html",
  "docs/brand/letters/batch-01.png",
  "docs/brand/letters/glyphs.py",
  "docs/brand/letters/specimen.py",
  "docs/brand/library/al.json",
  "docs/brand/library/build.py",
  "docs/brand/library/cin-movie.json",
  "docs/brand/library/cin-series.json",
  "docs/brand/library/index.html",
  "docs/brand/library/library.css",
  "docs/brand/library/review-06-desktop-recent.png",
  "docs/brand/library/review-06-phone.png",
  "docs/brand/motion/MOTION.ar.md",
  "docs/brand/motion/before-new.png",
  "docs/brand/motion/before-old.png",
  "docs/brand/motion/before-scrolled-pc.png",
  "docs/brand/motion/before-scrolled-phone.png",
  "docs/brand/motion/before-section-pc.png",
  "docs/brand/motion/before-section-phone.png",
  "docs/brand/motion/build.py",
  "docs/brand/motion/capture.mjs",
  "docs/brand/motion/frames/panel-000.png",
  "docs/brand/motion/frames/panel-072.png",
  "docs/brand/motion/frames/panel-144.png",
  "docs/brand/motion/frames/panel-240.png",
  "docs/brand/motion/frames/panel-360.png",
  "docs/brand/motion/frames/panel-480.png",
  "docs/brand/motion/frames/player-idle-000.png",
  "docs/brand/motion/frames/player-idle-054.png",
  "docs/brand/motion/frames/player-idle-108.png",
  "docs/brand/motion/frames/player-idle-180.png",
  "docs/brand/motion/frames/player-idle-270.png",
  "docs/brand/motion/frames/player-idle-360.png",
  "docs/brand/motion/frames/section-000.png",
  "docs/brand/motion/frames/section-072.png",
  "docs/brand/motion/frames/section-144.png",
  "docs/brand/motion/frames/section-240.png",
  "docs/brand/motion/frames/section-360.png",
  "docs/brand/motion/frames/section-480.png",
  "docs/brand/motion/frames/seek-000.png",
  "docs/brand/motion/frames/seek-072.png",
  "docs/brand/motion/frames/seek-144.png",
  "docs/brand/motion/frames/seek-240.png",
  "docs/brand/motion/frames/seek-360.png",
  "docs/brand/motion/frames/seek-480.png",
  "docs/brand/motion/frames/timeline-000.png",
  "docs/brand/motion/frames/timeline-045.png",
  "docs/brand/motion/frames/timeline-090.png",
  "docs/brand/motion/frames/timeline-150.png",
  "docs/brand/motion/frames/timeline-225.png",
  "docs/brand/motion/frames/timeline-300.png",
  "docs/brand/motion/index.html",
  "docs/brand/motion/motion.css",
  "docs/brand/motion/motion.js",
  "docs/brand/motion/sheet-panel.png",
  "docs/brand/motion/sheet-player-idle.png",
  "docs/brand/motion/sheet-section.png",
  "docs/brand/motion/sheet-seek.png",
  "docs/brand/motion/sheet-timeline.png",
  "docs/brand/navbar/build.py",
  "docs/brand/navbar/index.html",
  "docs/brand/navbar/review-01.png",
  "docs/brand/navbar/review-02.png",
  "docs/brand/navbar/review-03.png",
  "docs/brand/player/build.py",
  "docs/brand/player/eps.json",
  "docs/brand/player/feedback/seek-arrow-owner.jpg",
  "docs/brand/player/index.html",
  "docs/brand/player/player.css",
  "docs/brand/player/review-05-pc.png",
  "docs/brand/player/review-05-phone.png",
  "docs/brand/player/review-seek.png",
  "docs/brand/player/seek-options.html",
  "docs/brand/player/seek_page.py",
  "docs/brand/profile/build.py",
  "docs/brand/profile/index.html",
  "docs/brand/profile/profile.css",
  "docs/brand/profile/review-02-desktop.png",
  "docs/brand/profile/review-02-phone.png",
  "docs/brand/profile/works.json",
  "docs/brand/reader/art.json",
  "docs/brand/reader/build.py",
  "docs/brand/reader/index.html",
  "docs/brand/reader/reader.css",
  "docs/brand/reader/real.json",
  "docs/brand/reader/real.mjs",
  "docs/brand/reader/review-03-pc.png",
  "docs/brand/reader/review-03-phone.png",
  "docs/brand/settings/AUDIT.ar.md",
  "docs/brand/settings/build.py",
  "docs/brand/settings/current/00-main.png",
  "docs/brand/settings/current/01-appearance.png",
  "docs/brand/settings/current/02-accounts.png",
  "docs/brand/settings/current/03-playback.png",
  "docs/brand/settings/current/05-privacy.png",
  "docs/brand/settings/current/06-sync.png",
  "docs/brand/settings/current/07-advanced.png",
  "docs/brand/settings/index.html",
  "docs/brand/settings/review-02-desktop-advanced.png",
  "docs/brand/settings/review-02-desktop-alerts.png",
  "docs/brand/settings/review-02-desktop-appearance.png",
  "docs/brand/settings/review-02-desktop-privacy.png",
  "docs/brand/settings/review-02-desktop-storage.png",
  "docs/brand/settings/review-02-phone-a.png",
  "docs/brand/settings/review-02-phone-b.png",
  "docs/brand/settings/style.css",
  "docs/brand/sidebar/build.py",
  "docs/brand/sidebar/index.html",
  "docs/brand/sidebar/review-01.png",
  "docs/brand/sidebar/review-02-detail.png",
  "docs/brand/sidebar/review-02.png",
  "docs/brand/sidebar/review-03-detail.png",
  "docs/brand/sidebar/review-03-phone.png",
  "docs/brand/sidebar/review-03-states.png",
  "docs/brand/sidebar/review-03.png",
  "docs/brand/system/ENGINEERING.ar.md",
  "docs/brand/system/SECTION_SWITCH.ar.md",
  "docs/brand/system/construction-sheet.html",
  "docs/brand/system/icons-test-01.html",
  "docs/brand/system/icons-test-02.html",
  "docs/brand/system/type-gen-02.py",
  "docs/brand/system/type-test-01.html",
  "docs/brand/system/type-test-01.png",
  "docs/brand/system/type-test-02.html",
  "docs/brand/system/type-test-02.png",
  "docs/brand/system/type-test-02.tpl.html",
  "docs/brand/wordmark/README.md",
  "docs/brand/wordmark/build.py",
  "docs/brand/wordmark/index.html",
  "docs/brand/wordmark/page.py",
  "docs/brand/wordmark/paths.json",
  "docs/brand/wordmark/review-01.png",
  "docs/brand/wordmark/source.png",
  "docs/brand/wordmark/vantara-wordmark-ar.svg",
  "docs/brand/wordmark/vantara-wordmark-black.svg",
  "docs/brand/wordmark/vantara-wordmark-en.svg",
  "docs/brand/wordmark/vantara-wordmark-option-b.svg",
  "docs/brand/wordmark/vantara-wordmark.svg",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/01-الشعار.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/02-الأيقونات.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/03-الشريط-الجانبي.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/04-مفتاح-الأقسام.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/05-الشريط-الجانبي-الجوال.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/06-شريط-الجوال.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/07-الإعدادات-الجوال-1.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/08-الإعدادات-الجوال-2.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/09-الإعدادات-الكمبيوتر-الإشعارات.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/10-الإعدادات-الكمبيوتر-المظهر.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/11-الإعدادات-الكمبيوتر-التخزين.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/12-الإعدادات-الكمبيوتر-الخصوصية.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/13-الإعدادات-الكمبيوتر-المتقدم.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/14-منتقي-صفحة-العمل-الجوال.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/15-منتقي-صفحة-العمل-الكمبيوتر.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/16-أسماء-الأنماط.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/17-الملف-الشخصي-الجوال.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/18-الملف-الشخصي-الكمبيوتر.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/19-مكتبتي-آخر-المشاهدات-الجوال.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/20-مكتبتي-آخر-المشاهدات-الكمبيوتر.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/21-المشغل-الجوال.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/22-المشغل-الكمبيوتر.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/23-القارئ-الجوال.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/24-القارئ-الكمبيوتر.png",
  "docs/brand/الواجهة-الأحدث-تحتاج-مراجعة/README.ar.md",
]);
// Inside-out stabilization seams (6 Dec 2026): backend/privacy/native/web hardening & behavioral tests (zero torrent edits).
for (const path of [
  "android/app/src/main/kotlin/com/vantara/addons/RemoteAddonClient.kt",
  "android/app/src/main/kotlin/com/vantara/addons/SubtitleProviders.kt",
  "android/app/src/main/kotlin/com/vantara/anime/hosts/WebViewSniffer.kt",
  "android/app/src/main/kotlin/com/vantara/plugins/CoverShrink.kt",
  "android/app/src/main/kotlin/com/vantara/usage/WatchedRanges.kt",
  "android/app/src/test/java/com/vantara/addons/Batch3EngineeringLoopTest.kt",
  "android/app/src/test/java/com/vantara/addons/Batch4EngineeringLoopTest.kt",
  "android/app/src/test/java/com/vantara/addons/Phase3NativeHardeningTest.kt",
  "android/app/src/test/java/com/vantara/anime/player/Batch5EngineeringLoopTest.kt",
  "android/app/src/test/java/com/vantara/verification/Unit1EngineeringLoopTest.kt",
  "apps/desktop/security.cjs",
  "apps/desktop/security.test.cjs",
  "apps/web/lib/batch-c-stabilization.test.js",
  "apps/web/lib/batch7-engineering-loop.test.js",
  "apps/web/lib/final-stabilization.test.js",
  "apps/web/lib/phase2-engines.test.js",
  "apps/web/lib/phase3-stabilization.test.js",
  "apps/web/lib/unit2-engineering-loop.test.js",
  "apps/web/lib/unit3-engineering-loop.test.js",
  "apps/web/pwa/bridges/anime.js",
  "apps/web/pwa/player/subtitles.js",
  "apps/web/v35/batch8-engineering-loop.test.js",
  "apps/web/v35/owner-5issues-20261207.test.js",
  "services/sync-worker/migrations/0066_notify_device_id.sql",
  "services/sync-worker/migrations/0067_privacy_policy.sql",
  "services/sync-worker/src/batch2-core-invariants.integration.test.ts",
  "services/sync-worker/src/cinema.integration.test.ts",
  "services/sync-worker/src/cinema.ts",
  "services/sync-worker/src/media.integration.test.ts",
  "services/sync-worker/src/privacy-policy.ts",
  "services/sync-worker/src/unified-privacy.integration.test.ts",
]) seams.add(path);
// Owner-authorized restored cover regression, 8 Dec 2026: exact test path only.
seams.add('apps/web/v35/cover-backfill.test.js');
// PERF1–PERF3 (owner diagnosis order, 7 Dec 2026): off-screen skeleton pulse, off-screen hero rotation, profile contrast thrash; exact paths only.
for (const path of ['apps/web/v35/plural.js', 'apps/web/screens/prelogin-look.test.js', 'apps/web/v35/server-manage.test.js', 'tools/apk-journeys/server-stage.mjs', 'services/sync-worker/src/write-cost.integration.test.ts','apps/web/v35/image-loading.test.js','apps/web/v35/profile-contrast.js','apps/web/v35/profile-contrast.test.js','apps/web/v35/shell/manga-banner-offscreen.test.js']) seams.add(path);
for(const row of lines){if(moved(...row.split('\t')))continue;const [status,path]=row.split('\t');if(path.startsWith('.claude/'))continue;if(status==='A'&&designEvidence.has(path))continue;if(reviewedPrefixes.some(p=>path.startsWith(p))&&status!=='D')continue;if(seams.has(path)&&['A','M'].includes(status))continue;if(status==='D'&&(removed.has(path)||removedPrefixes.some(p=>path.startsWith(p))))continue;if(status!=='A'||!(prefixes.some(p=>path.startsWith(p))||path==='.github/workflows/repository-compat.yml'||path==='.github/workflows/runtime-android.yml'||path==='.github/workflows/runtime-app-debug.yml'||path==='.github/workflows/runtime-live-sweep.yml'||path==='docs/superpowers/plans/2026-10-28-vantara-runtime-worker.md'||path==='docs/superpowers/plans/2026-10-28-repository-compat-runtime.md'))throw Error('Forbidden legacy/scope change: '+row);}
console.log(`Scope verified: ${lines.length} isolated additions and enumerated Debug integration seams; torrent, subtitles and accounts protected; player changes limited to enumerated video seams against ${base}`);

// Trigger signed Android Debug publish after removing 0056 migration
