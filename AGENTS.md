# VANTARA — Agent entry point

Read this first, then only what the task needs. All original rules stay binding in [VANTARA-POLICY.md](VANTARA-POLICY.md): read the section for the area you touch (UI/motion/artwork, desktop layout, torrent, CI/release).

## Non-negotiable
- Arabic for every owner-facing message and report; technical identifiers stay as they are.
- No merge to main, deployment, release, Cloudflare change or signing-policy change without the owner's explicit order.
- Protect account/server isolation, permissions, local data and saved progress. No secrets or real user data in logs or commits.
- Preserve installed extensions, media engines, platform contracts and AGPL/NOTICE obligations. Never weaken a safety gate or edit a test to hide a failure. No redesign or refactor outside the requested scope.
- Stable, Android Debug and Windows Debug keep their own implementations. Apply the same organization to each channel from its own code; never copy one channel over another.
- Latest explicit owner decisions supersede earlier plans or descriptions; code, tests and actual release artifacts establish what is implemented or deployed. Never mistake a new decision for a shipped feature. Verify branch and SHA before work; if policy and code conflict, say so. Historical documents must not override current scope. See [documentation index](docs/README.md).
- Documentation-only requests never change application code or runtime configuration.

## Owner-approved Debug exception — 4 December 2026
- ChatGPT, working on the isolated frontend branch `ccr-frontend-brand-20261204` and the authorized Debug channel, may push implementation commits before running the full local gates when its execution environment cannot run them. Run the required checks through GitHub Actions after push; report their actual results, fix failures, and never bypass a release gate or treat an unverified build as published.
- This exception is limited to the timing of checks for ChatGPT on Debug. Stable/main retains the full pre-push requirements and requires separate explicit owner authorization; no Stable publication, main merge, production backend changes, or changes to the backend agent's reserved files are authorized by this exception.

## Find the owner in two steps
1. `rg -n "<keyword>" docs/agent/MAP.md` — one line per production file: purpose, exports, tests. Read the directory heading you need, never the whole map.
2. Open that module and its listed tests. Use `rg -n` for the exact symbol before reading ranges.

Task-to-area routing: [docs/agent/ROUTING.md](docs/agent/ROUTING.md). UI tasks: [DESIGN-ROUTING.md](docs/agent/DESIGN-ROUTING.md).

## System model (know this before reading code)
- **One client, three shells.** `apps/web` is the whole app. Android wraps it in a Capacitor WebView (`android/`, native Kotlin for player, torrent, addons and the update installer); Windows in Electron (`apps/desktop`); the browser build is tracking only (no playback or reading).
- **Every server is the same server.** A VANTARA server is the Cloudflare Worker + D1 in `services/sync-worker` (gateway `secure-index.ts` in front of legacy `index.ts`, migrations in `migrations/`). People create theirs from the app (`screens/cloudflare-wizard.js` deploys `apps/web/server-bundle/`, built by `tools/build-server-bundle.mjs`); the original server `ngm-main` is deployed by CI (`sync-worker.yml`). Target: no server is special. Session and sync data use one key layout for every server (`…:<serverId>`, `srv:<serverId>:<account>`); `lib/server-storage.js` is the only file that knows the original server's old global keys and adopts them once (copy, never move, so rolling back loses nothing; sign-out is mirrored there so it cannot return). The app ships with no server: `endpoints().sync` is only the server the user chose (`rebindSync` saves it); client migration 2 saves the original URL for devices that used it while it was the default. Danger Zone is the server-issued owner badge on every server. Remaining `ngm-main` special cases (built-in identities in `lib/identity.js`, the Windows main-process origin in `apps/desktop`, server residency defaults) are debt, not design.
- **Identity is per server.** Device id `vantara.device.id` (Android: ANDROID_ID; builds other than `com.vantara.app` get a package-derived id, `SystemUiPlugin.deviceId` + `siblingSafeDeviceId`). Device credential per server `vantara.device.credential:<serverId>`; the server keeps one hash per (device, account) in `trusted_devices`. Entry: `/v1/server/prejoin` → `/v1/membership/request` → owner approves → «كنت هنا من قبل» + PIN/password. The old shared credential is migrated once (`session-store.js` freeze/rotate, `/v1/device/rotate`).
- **Version gate.** `version-gate.ts` answers 426 to any call without `x-vantara-*` headers except the listed entry paths. Every client call to a server carries `clientVersionHeaders()` (`lib/config.js`); a test scans all `/v1/` fetches.
- **Channels.** Push to `main` → VANTARA CI → worker deploy → Stable APK. Debug channel = pushes to `feat/addons-v7-native-manager-20261027`. Stable (`com.vantara.app`) and Debug (`com.vantara.app.debug`) share one signing key and can live on one phone.
- **Local first.** Library, progress and latest updates live on the device (latest engine stores, `account-store.js`, `queue.js`); the server syncs. Ownership rules: `packages/domain/src/ownership.ts`. Personal servers must stay inside the Cloudflare free tier.

## Tests prove what the user gets, not what the code did
- A test asserts the outcome a person sees or uses. «The image loaded» is not proof: the image must be visible (opacity above 0, non-zero size, decoded, not covered: `document.elementFromPoint` at its centre returns it or its child). «The request succeeded» is not proof: the account opens, the server shows the change, the screen leaves «بانتظار الموافقة».
- Reproduce the real state before fixing: the device's stored keys, the server rows, both builds on one phone, an old version's leftovers. A test of an imagined state proves nothing.
- Every fix ships with a test that fails on the old code and passes on the new; run both and say so. Never change a test to make it pass; if behaviour changed on purpose, say what and why in the commit.
- Chromium and unit tests do not prove Android WebView or a real device. Say what was not verified.
- **Every APK change extends the Android emulator journeys in the same push (owner rule, 4 Dec 2026).** `.github/workflows/runtime-android.yml` runs the real APK in the real Android WebView on GitHub's emulator. A change to what the APK does (screens, sync, sign-in, covers, player, native code) adds or updates the emulator journey that proves it, measured as the user sees it (on screen, in time). No APK change is complete, and none goes to Stable, without its emulator journey passing.

## Root causes already found (do not rediscover)
| Symptom | Root cause | Fixed in |
|---|---|---|
| «هذا الجهاز غير معتمد» on a phone with Stable and Debug | Same signing key → same ANDROID_ID → one device id, two credentials; the server keeps one per (device, account), so each app evicted the other | `SystemUiPlugin.deviceId`, `siblingSafeDeviceId` |
| «تعذّر الوصول إلى هذا الخادم» while joining | Join screen called without version headers → 426, shown as a network error | `clientVersionHeaders` on every call; gate allows join paths |
| Owner locked out after the per-server credential split | A server without a session record got a fresh credential instead of the trusted shared one | Atomic credential migration (`/v1/device/rotate`) |
| Join approved but the phone stays «بانتظار الموافقة» | Pending requests were checked for inactive servers only; the joined server was the active one. A lost one-time member token also left it stuck | `refreshServers` covers every saved server; `watchPending` on the waiting screen; token recovery by the same device |
| Server image never shows (letter instead) | The majlis stores media by bare hash; clients used it as a relative URL | `serverMediaRef` (server) and `resolveServerMediaUrl` (client) map a hash to `/v1/media/<hash>` |
| Changing the majlis image changes the server image | Server identity lived in the majlis row (`majlis_meta`) | `server_profile` table (0062), `readServerIdentity` |
| A local account silently loses its oldest data | Its only store was the sync queue (MAX_QUEUE 500, oldest trimmed); kinds without a projection were never applied | `commitLocal` folds projected ops into the saved mirror; projections for `progress.set`, `position.set`, `work.describe` |
| Passport «saved» but no file in Files; restore «done» with writes pending | Export wrote a cache file and opened the share sheet; restore judged success by queue size | `lib/passport-file.js` (SAF / save dialog, read back + SHA-256), `sync.opState` per write, mandatory IndexedDB safety copy |
| Restored items all dated «today» | Restore sent `viewedAt` where the server reads `at`; library/progress had no original-time field | `at` on every restored write, clamped by `pastOrNow` on the server and in `optimistic.js` |
| A personal server stays on the version it was created with | The bundle was deployed once at creation and never updated | In-app server update: `lib/server-update.js`, offered to the owner in settings |
| Old Android WebView (Chromium ≤113) grows heavier with use | A detached lazy image never completes and keeps its whole card alive; a cancelled animation whose `.finished` was read does too; removed Capacitor listeners stay referenced | `lib/detached-images.js`, `whenDone`/`releaseMotion` in `motion-system.js`, `lib/native-listeners.js` |
| A secret passed to a native plugin appears in the Debug device log | Capacitor prints every plugin call's arguments from Java, so switching off the JavaScript log is not enough | `loggingBehavior: 'none'` in `capacitor.config.ts` |
| English left under the Arabic translation | Pages not finished at once went to a second, older native engine | One native path; the finished page is read again and no English word may remain |
| A «two phones» test loses progress now and then | Both phones shared one `localStorage` in the test process | Per-device globals in `test-support/real-sync.js` |
| D1 reads far over the free tier | Polling and scans on hot paths | D1 read audit workflow and read-path tests |

Guard: `apps/web/lib/journeys.test.js` runs the real client against the real Worker (SQLite, version gate on) and fails on every row above; extend it when a new journey breaks.

Lesson behind all of them: reproduce from the real state (server rows, device storage, both builds on one phone) before fixing; a test of an imagined state proves nothing.

## Motion System (owner, 4 Dec 2026)
One implementation per kind of motion; screens opt in by key and never write a duration, curve or animation of their own. Reference: [docs/brand/motion/SYSTEM.ar.md](docs/brand/motion/SYSTEM.ar.md). Code: `apps/web/v35/motion-system.js` (`DUR`, `EASE`, `SHIFT`, `run`, `reveal`, `press`, `fill`, `installTabMotion`, `TAB_SELECTOR`).
- Animate `transform` and `opacity` only. A size change is a layer scaled with `transform`, with an elliptical `border-radius` that rounds out after the scale.
- Never write and remove an **inherited** property on a large container during a motion: `visibility`, `pointer-events`, custom properties `--x`, `color`. Each one recalculates every element below. Use a `::after` shield instead of `pointer-events:none`, `opacity` instead of `visibility`, `@property … inherits:false` plus an explicit `inherit` where read, and skip writes of an unchanged value.
- Hidden content that comes back (home page behind a work, sections behind the switcher) sleeps with `content-visibility: hidden`, never `display: none`, which throws away its styles and layout.
- New tab kinds: add the class to `TAB_SELECTOR` or give the element `role="tab"`.
- Proof: `node tools/ui-qa/motion-stress.mjs` (50 section switches, 50 work open/close with interruptions, idle, cold/warm boot). It judges what the user sees: effective opacity ≥ 0.5, decoded, not covered, and the screen pixels where the art is look like the art. Gates that sample "visible" pages must treat `content-visibility: hidden` as not painted.

## Structure you must keep
- Giant closures are composition roots: `v35/shell.js` (mountV35), `v35/anime.js`, `v35/cinema.js`, `v35/reader.js`, `v35/downloads.js`, `lib/sync.js`. Their sections live beside them in `v35/shell/`, `v35/anime/`, `v35/cinema/`, `v35/reader/`, `v35/downloads/`, `lib/sync/` as `createX(ctx)` modules. **Edit the section module, not the closure.** New feature code goes into a section (or a new one), never into the root.
- In a root, a block starting `// Moved to <section> (…)` plus its one-line wrappers is generated: do not hand-edit it, and keep `// ‹n› …` order markers. Tests read source text through `apps/web/test-support/feature-source.js`, which relies on that format.
- Inside a section, names in `const { … } = ctx` are fixed at creation; names listed after `// live:` are read as `ctx.name` because the root may reassign them. Keep that distinction when adding code.
- Every new web file: add it to `SHELL` in `apps/web/sw.js`, refresh `SHELL_DIGEST`, and record it in `tools/repository-compat/scope-guard.mjs` — `node tools/agent/shell-sync.mjs --add /v35/new.js@/v35/sibling.js --guard <paths>` does all three. Then `node tools/agent/map.mjs`.

## Tools (tools/agent/)
| Need | Command |
|---|---|
| See a file's top-level declarations and their dependencies | `node tools/agent/module-split.mjs analyze <file>` |
| Move a closure section into a module (safe, or refused with reasons) | add a step to `recipes/foundation.json`, run `node tools/agent/apply-recipe.mjs <recipe>` |
| Prove a split changed no code | `node tools/agent/verify-split.mjs <git-ref> <files…>` |
| Provably dead imports/declarations | `node tools/agent/dead-code.mjs <dirs> [--fix]` |
| Regenerate / check the map | `node tools/agent/map.mjs [--check]` |

## Workflow
1. Confirm branch, SHA and a clean tree. Pick one area from the map.
2. Trace entry → owner → boundary → side effect with exact symbols. Reproduce with a focused test where feasible.
3. Smallest complete root-cause fix. Check neighbouring contracts and negative cases.
4. Run focused tests, then the gates the policy requires: `pnpm test:safety`, `pnpm test:web` and `pnpm test:map` (the map check; it needs dependencies installed, so CI runs it inside `pnpm test`); UI/motion changes also run the Playwright gates (`VANTARA_PLAYWRIGHT_MODULE=/path/playwright/index.mjs NO_WEBGL=1`). Chromium results do not prove Android WebView behavior: say so.
5. Report in Arabic: cause with file:line, changed files, tests and results, what was not verified. No full-file dumps.
6. On long tasks keep a compact checkpoint (SHA, goal, evidence, paths, decisions, next step) instead of rediscovering.

For cross-cutting security, migration or architecture audits, widen the scope as the evidence requires: saving tokens must never reduce coverage.

Finished plans, audits and session records live in the private archive, not here: a document in this repository describes what works now.
