# Large-file triage and channel parity

Scope: inspected main@f2fa924c7d8ba090b3c237a3965919a1ae49f40e; revalidate on the actual target branch. This is sampled source inspection, not a complete reachability audit. No production change or deletion is authorized by this document.

## Status after FOUNDATION stage 2 (3 Dec 2026, Stable branch; Debug branches split the same way from their own code)
Mechanical, proven-identical extraction (`tools/agent/verify-split.mjs`): every section re-inlines to the original code line for line.
| Root | Before | After (root) | Sections |
|---|---:|---:|---|
| apps/web/v35/shell.js | 8509 | 4316 | 23 modules in v35/shell/ (5602 lines, largest cards.js 667) |
| apps/web/v35/anime.js | 3398 | 1858 | 9 in v35/anime/ (largest work-page.js 1100: one tightly coupled section) |
| apps/web/v35/cinema.js | 3062 | 1428 | 15 in v35/cinema/ |
| apps/web/v35/reader.js | 2095 | 1017 | 10 in v35/reader/ |
| apps/web/v35/downloads.js | 1489 | 1050 | 7 in v35/downloads/ |
| apps/web/lib/sync.js | 1942 | 1799 | 4 in lib/sync/ (the rest is stateful session wiring; not moved) |
What stays in a root is stateful statements that must keep their order, wiring, and functions whose identity is shared (event listeners, values passed out). Not yet split: app.js, works.js, worker index.ts, desktop services.mjs, CSS, Kotlin — each needs its own proof method (route tables, cascade order, native build) and is not mechanical by the same tool.

## Priority files (baseline before stage 2)
| File | Lines | First seam |
|---|---:|---|
| apps/web/v35/shell.js | 8584 | composition, home, work, library, search, settings, social, updates |
| apps/web/v35/anime.css | 4054 | component styles, preserve cascade |
| apps/web/v35/core.css | 3873 | tokens, layout, primitives |
| services/sync-worker/src/index.ts | 3547 | routes, operation handlers, SQL |
| apps/web/v35/anime.js | 3411 | home, work, episodes, playback UI |
| apps/web/v35/cinema.js | 3070 | home, work, seasons, sources |
| apps/web/app.js | 2653 | boot, route dispatch, account lifecycle, older screens |
| apps/web/v35/cinema.css | 2207 | component styles |
| apps/web/v35/manga.css | 2193 | component styles |
| apps/web/v35/works.js | 2129 | catalogue, identity, chapter discovery |
| apps/web/v35/reader.js | 2096 | loading, gestures, progress, reading together |
| apps/web/lib/sync.js | 1956 | session, transport, queue, mirror |
| apps/desktop/src/services.mjs | 1541 | proxy, torrent, playback, subtitles |

## Observed legacy seams — NOT proven dead
- app.js:1671–1774 routes to older series/reader, standalone source screens, unauthenticated settings, placeholders and default home. Boot at 2570 onward calls the router. Inventory incoming routes, deep links, accountless use and recovery before retirement. Windows full-boot.js and Capacitor both consume app.js.
- shell.js:768–786 mountLegacy remains a reachable artwork fallback.
- shell.js:257–310 and 8200–8211, lib/update-engine.js:33–42, services/sync-worker/src/collector-policy.ts:9–33: legacy collection is conditional on mode (hybrid, manga-local, exclusive). Check supported migrations and all channel configurations before retirement.
- secure-index.ts:616 and 650–657 delegates to legacy index.ts, whose router at 3380 onward handles sync, operations and other current endpoints. Do not delete legacy worker; migrate its routes behind explicit auth contracts and test.
- sync.js:243 onward reads legacy account state and cache owner; protect upgrades and account isolation, do not remove persistence keys by name.
- desktop/src/services.mjs:894–896 includes libtorrent-to-rqbit fallback. Verify supported fallback configurations before changing.
- index.html loads numerous global CSS sheets; audit cascade, generated class names, state variants, responsive rules and runtime coverage; CSS coverage alone cannot establish dead code.

## Required retirement proof
1. Inventory tracked production files, build inclusion and entry points for every supported platform/channel, including dynamic imports, DOM event handlers, CSS, IPC, native bridges, service worker manifests, server routes/crons and migrations.
2. Classify each candidate as live, conditional, migration/compatibility, duplicate, proven unreachable, or unknown. Unknown is not deletable.
3. For duplicate code, establish semantic equivalence and one owner; for migration code, define supported upgrade window and prove data preservation.
4. Keep deletion and extraction separate. For extraction preserve public exports, path/asset contracts, CSS order, events, state and lifecycle; use temporary compatibility facades only with a removal criterion.
5. Record candidate evidence, callers, affected tests, rollback, before/after LOC and read volume. Run actual targeted tests plus applicable mandatory safety, platform and CI gates. Do not claim percentage dead until measured. Avoid whole-file reads when bounded symbol ranges suffice.

## One architecture, two channels
Owner direction: Debug and Stable share application/module layout and public engine contracts on Android and Windows. Channel differences should be explicit configuration: app ID, signing, isolated user data, update channel, logging, authorized experimental feature flags.
Observed on baseline: android-debug.yml lines 62–64 selects CloudStream runtime by branch whereas android-stable.yml sets it true. JDK versions also differ (17 vs 21 in inspected steps). Investigate effective build matrix before unifying; no change to signing or release gates. Desktop channel.cjs already describes separate identity, manifest and build metadata. Do not remove profile isolation.
- Use a shared capability manifest and parity tests; explicitly document any permitted experimental divergence.
- Verify native module packaging, feature flags, update channel and production security independently; one source layout does not mean same binaries or profiles.

## Sequence
Inventory and evidence → retire proven unused paths → extract high-value shell seams → engine/extension package boundaries → shared design system → screen reconstruction. Do not combine functional changes, mechanical moves and visual redesign in one patch.