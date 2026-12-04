# Task routing — VANTARA

Entry areas, not exhaustive dependencies. Exact files, exports and tests: `rg -n "<keyword>" docs/agent/MAP.md`. Paths are shared by Stable, Android Debug and Windows Debug; a channel may lack a file (the map on that branch is the truth).

| Task | Start here | Expand only when needed |
|---|---|---|
| Boot, account gate, older screens | `apps/web/app.js` | `apps/web/screens/`; platform bridges |
| Manga home, work page, library, updates, notifications, owner panel | `apps/web/v35/shell/<section>.js` | `v35/shell.js` only for wiring; `v35/works.js`, `lib/catalog.js` |
| Anime | `apps/web/v35/anime/<section>.js` | `lib/anime-engine.js`, `lib/anime-meta.js`, playback adapters |
| Cinema | `apps/web/v35/cinema/<section>.js` | `addons/runtime.js`, `lib/cinema-meta.js` |
| Reader | `apps/web/v35/reader/<section>.js` | `lib/reader-engine.js`, reading progress |
| Downloads UI | `apps/web/v35/downloads/<section>.js` | `lib/downloads/` engine |
| Sync, session, local mirror | `apps/web/lib/sync/<section>.js` | `lib/sync.js` wiring, `session-store.js`, `account-store.js`, `queue.js`; `packages/domain/src/ownership.ts` |
| Latest updates engine | `apps/web/lib/latest-engine.js`, `latest-runner.js` | `v35/updates-view.js`, `v35/shell/updates.js`, source policy |
| Addons | `apps/web/addons/runtime.js`, `native-runtime.js`, `contracts.js` | `v35/addons-hub.js`, `extensions/runtime-core`, `extensions/runtime-android` |
| Source policy | `apps/web/lib/source-policy.js` | `adult-filter.js`, `source-entitlement.js` |
| Artwork | `apps/web/lib/art.js`, `v35/covers.js` | `lib/manga-art.js`, `v35/shell/cards.js` |
| Settings | `apps/web/v35/settings-center.js` | `v35/shell/account-security.js`, `v35/shell/owner-panel.js` |
| Motion, icons, styles | `apps/web/v35/page-motion.js`, `depth.js`, `icons.js`, `core.css` | VANTARA-POLICY.md UI and desktop sections |
| Worker auth | `services/sync-worker/src/secure-index.ts`, `accounts.ts`, `session.ts` | legacy `index.ts`, migrations, permission and identity tests |
| Worker data | `services/sync-worker/src/index.ts` | domain ownership, D1 migrations, client contract |
| Android native | `android/app/src/main/kotlin/com/vantara/` | targeted Kotlin tests, Capacitor bridge, `extensions/` |
| Windows native | `apps/desktop/main.cjs`, `src/services.mjs`, `src/torrent-policy.mjs` | IPC security, media host, `tools/build-windows.mjs` |
| PWA shell/cache | `apps/web/sw.js`, `pwa/platform.js` | scope guard, `tools/agent/shell-sync.mjs` |
| CI/release | `.github/workflows/`, `tools/repository-safety.test.mjs` | `tools/repository-compat/scope-guard.mjs`, policy CI section |

## Tests
- Web: tests are listed per file in MAP.md (`— tests:`). Run `pnpm exec vitest run <paths>`; `pnpm test:web` before finishing.
- Worker: `pnpm --filter @vantara/sync-worker typecheck` and `test`. Desktop: `pnpm --filter @vantara/desktop test`.
- Always `pnpm test:safety`. UI/motion: the Playwright gates in the policy. Record what ran and what did not.

## Evidence
Search the exact route/event/function first. `docs/FEATURE_STATUS.md` only for status questions; `docs/VANTARA_DATA_OWNERSHIP.md` and `packages/domain/src/ownership.ts` for data changes. Historical docs are not proof of current behavior.
