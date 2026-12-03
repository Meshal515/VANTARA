# Task routing map — VANTARA

Baseline inspected: main@f2fa924c7d8ba090b3c237a3965919a1ae49f40e. Paths are entry points, not exhaustive dependencies. Verify on the active branch; use rg --files and rg -n before opening adjacent code. The current branch may differ. Never treat this map as a generated dependency graph.

| Task | Start here | Expand only when needed |
|---|---|---|
| App boot, navigation, account gate | apps/web/app.js | apps/web/v35/shell.js; platform bridges |
| Anime | apps/web/v35/anime.js | apps/web/lib/anime-engine.js; playback adapters |
| Cinema | apps/web/v35/cinema.js | apps/web/addons/runtime.js; platform playback |
| Manga catalogue and work view | apps/web/v35/works.js; apps/web/lib/catalog.js | apps/web/lib/extension-engine.js; apps/web/v35/shell.js (specific symbols) |
| Reader | apps/web/v35/reader.js | apps/web/lib/reader-engine.js; reading progress |
| Updates | apps/web/lib/latest-engine.js; apps/web/lib/latest-runner.js | apps/web/v35/updates-view.js; source policy, provider contracts and persistence |
| Addons | apps/web/addons/runtime.js; apps/web/addons/native-runtime.js | apps/web/addons/contracts.js; registry, adapters, extensions/runtime-core and runtime-android where present |
| Source policy | apps/web/lib/source-policy.js | apps/web/lib/adult-filter.js; source entitlement |
| Artwork | apps/web/lib/art.js; apps/web/v35/covers.js | manga-art rules, cache and image routes |
| Settings | apps/web/v35/settings-center.js | app.js / shell.js by exact symbol; config |
| UI movement / icons / styles | apps/web/v35/page-motion.js; depth.js; icons.js; core.css (same directory) | VANTARA-POLICY.md UI and desktop sections |
| Identity / sync / local state | apps/web/lib/sync.js; session-store.js; account-store.js; queue.js (same directory) | packages/domain/src/ownership.ts; server routes |
| Worker auth | services/sync-worker/src/secure-index.ts; accounts.ts; session.ts (same directory) | legacy index.ts, migrations, permission and identity tests |
| Worker data | services/sync-worker/src/index.ts | domain ownership, D1 migrations and client contract |
| Android native | android/app/src/main/kotlin/com/vantara/ | targeted Kotlin tests and Capacitor bridge; extensions |
| Windows native | apps/desktop/main.cjs; apps/desktop/src/services.mjs; apps/desktop/src/torrent-policy.mjs for engine args/order/file selection | IPC security, media host and native engine; tools/build-windows.mjs |
| PWA shell/cache | apps/web/sw.js; apps/web/pwa/platform.js | scope guard, cache manifest, web fetcher |
| CI/release | .github/workflows/; tools/repository-safety.test.mjs | tools/repository-compat/scope-guard.mjs; VANTARA-POLICY.md CI section |

## Test routing
- JS UI/engine: discover matching tests using rg --files apps/web; run pnpm exec vitest run <verified test paths>; expand to pnpm test:web when integration warrants.
- Worker: pnpm --filter @vantara/sync-worker typecheck and pnpm --filter @vantara/sync-worker test. Validate migrations, compatibility and negative auth/tenant tests as relevant.
- Desktop: pnpm --filter @vantara/desktop test; real Windows device/build for native playback changes.
- Android: inspect applicable Gradle test tasks and run targeted suite; actual APK/device checks for native behavior.
- Mandatory repository safety: pnpm test:safety. UI motion/style changes must also follow all UI gates in VANTARA-POLICY.md. Never bypass scope guard, SHELL/SHELL_DIGEST or release gates.
- Broader build/typecheck/lint/test and Deep CI as required by policy. Record exactly what ran and what did not.

## Evidence and state
Search exact route/event/function first. Inspect git diff and nearby tests before implementation. Read docs/FEATURE_STATUS.md only for status questions; docs/VANTARA_DATA_OWNERSHIP.md and packages/domain/src/ownership.ts for data changes. Historical docs are not proof of current runtime behavior. No full tree or generated caches in agent context unless justified.
