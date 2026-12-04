# VANTARA FOUNDATION — roadmap

Status: Stage 0 and the first part of Stage 2 are done on isolated review branches (Stable, Android Debug, Windows Debug, each from its own code): six closures split into section modules, generated map with a stale check, dead-code tooling. Stages 3–5 remain proposals. No redesign, merge or deploy is authorized by this file.

## Owner's visual reference
- Anime: reference for overall screen quality and layout.
- Cinema: reference for work cards.
- Manga: reference for liveliness and interaction.
- Combine those strengths without copying the weakest details or destroying existing behavior. Capture current screenshots and baseline performance before later visual work; no new palette or framework assumed.

## Stage 0 — agent context
One shared entry point, subsystem routing, original policy retained intact, brief model-specific entry files. Validate branch diff. Measure context and tool calls on repeatable tasks; no unsupported token saving percentage.

## Stage 1 — boundaries and inventory
Generate a real tracked-file/module graph locally (JS static/dynamic imports, Kotlin/Gradle, Electron IPC, worker routes, build manifests). Report unknown dynamic edges rather than guessing. Classify code, generated artifacts, vendor, fixtures and archival docs. Identify shared state, cycles, duplicate authority and hot paths. Establish baseline tests and device metrics. Propose deterministic maps with stale-map checks; do not add build dependencies without justification.

## Stage 2 — mechanical extraction, one seam per PR
Done (3 Dec): shell.js, anime.js, cinema.js, reader.js, downloads.js, lib/sync.js → `createX(ctx)` section modules by `tools/agent/apply-recipe.mjs recipes/foundation.json`, proven by `verify-split.mjs`; tests read reconstructed source via `test-support/feature-source.js` with unchanged assertions. Next candidates follow below.
Start with shell.js (home, work, library, navigation, social, settings), then app.js and reader. Preserve routes, DOM/CSS contracts, public APIs, state ownership and behavior. Keep compatibility facades until all callers migrate; no giant move or UI change simultaneously. Split worker index/secure-index and sync client by security boundaries only with contract and isolation tests. Desktop services split resource proxy, torrent, playback session, subtitles and diagnostics by explicit ownership; no engine replacement.

## Stage 3 — internal packages
Proposed package families, not existing paths:
- engines: catalogue, identity, latest, artwork, reader, playback, torrent and sync; use appropriate native build modules for Kotlin/C++ and JS workspace packages only where supported.
- extensions: contracts, registry/runtime, Stremio, CloudStream, Aniyomi/Mihon adapters; external manifests may have independent release.
- core: domain contracts, storage interfaces, network policies, platform ports. Keep client and server auth enforcement distinct.
- features: Anime, Cinema, Manga, library, settings, accounts, social and updates compose engines via public APIs.
Dependency direction: UI → features → engine/extension public contracts → core; composition roots wire platform implementations. Core must not import UI. No engine-to-UI or private cross-package imports. Use explicit exceptions and check them in CI; no generic shared junk drawer.
Preserve web packaging, native bridges, cache and integrity checks. Don't force a new bundler or replace tested engines without evidence.

## Stage 4 — design system
Extract existing design tokens, one icon family, motion, artwork/card primitive, overlays, spacing and typography. Reuse best references above. Measure before/after on Android and Windows. Keep Anime/Manga/Cinema section identity and accessibility; design-system changes need existing UI verification gates.

## Stage 5 — UI rebuild and performance
One screen at a time, behavior/contract and visual regression tests. Track startup to first usable frame, frame-time percentiles, dropped frames, scroll stability, memory after navigation, requests per action and recovery. Record device/build/content conditions. Preserve local-first, identity, source filters and session isolation. No false promises of 120 FPS or zero requests.

## Acceptance gates
- Narrow task can locate the owner and tests without whole-file reads of unrelated systems.
- Reproducible task benchmark records input/output tokens if provider exposes them, tool calls, read volume, elapsed time, pass/fail; compare same model, effort, task and branch baseline. Caching/plan limits may differ.
- No new dependency cycles, unsafe imports, broken build/cache manifests or unexplained behavior changes.
- Mandatory safety, CI and target-platform verification pass before stable release; owner authorization remains required.


## Channel preservation (owner decision, 3 Dec)
Stable, Android Debug and Windows Debug retain their own implementations and current features. Apply equivalent organizational seams independently to each source baseline, not by copying one channel's implementation over another. Record any intentional differences; never merge channels just to standardize folders. The first verified seam is apps/desktop/src/torrent-policy.mjs (54 lines of original implementation moved unchanged, public exports retained; focused Node tests 3/3). Web-specific code remains unchanged by this desktop-only extraction.
