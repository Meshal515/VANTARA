# VANTARA — Agent entry point

Read this first, then only what the task needs. All original rules stay binding in [VANTARA-POLICY.md](VANTARA-POLICY.md): read the section for the area you touch (UI/motion/artwork, desktop layout, torrent, CI/release).

## Non-negotiable
- Arabic for every owner-facing message and report; technical identifiers stay as they are.
- No merge to main, deployment, release, Cloudflare change or signing-policy change without the owner's explicit order.
- Protect account/server isolation, permissions, local data and saved progress. No secrets or real user data in logs or commits.
- Preserve installed extensions, media engines, platform contracts and AGPL/NOTICE obligations. Never weaken a safety gate or edit a test to hide a failure. No redesign or refactor outside the requested scope.
- Stable, Android Debug and Windows Debug keep their own implementations. Apply the same organization to each channel from its own code; never copy one channel over another.
- Latest verified code and tests outrank old descriptions. Verify branch and SHA before work; if policy and code conflict, say so.
- Documentation-only requests never change application code or runtime configuration.

## Find the owner in two steps
1. `rg -n "<keyword>" docs/agent/MAP.md` — one line per production file: purpose, exports, tests. Read the directory heading you need, never the whole map.
2. Open that module and its listed tests. Use `rg -n` for the exact symbol before reading ranges.

Task-to-area routing: [docs/agent/ROUTING.md](docs/agent/ROUTING.md). UI tasks: [DESIGN-ROUTING.md](docs/agent/DESIGN-ROUTING.md).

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

Large-file and channel-parity rules: [docs/agent/LARGE-FILES-AUDIT.md](docs/agent/LARGE-FILES-AUDIT.md). Roadmap (not an authorization): [docs/agent/FOUNDATION.md](docs/agent/FOUNDATION.md).
