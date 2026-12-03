# VANTARA — Agent entry point

Read this first. For a normal task, open only the relevant row of [the routing map](docs/agent/ROUTING.md), the actual symbols, their immediate callers and tests. Do not load the entire repository or all historical audits.

## Non-negotiable
- Arabic for all owner-facing messages and reports; preserve technical identifiers.
- No merge to main, deployment, release, Cloudflare change or signing-policy change without explicit owner authorization.
- All original rules in [VANTARA-POLICY.md](VANTARA-POLICY.md) remain binding. Read the relevant section before editing, especially UI/motion/artwork, desktop layout, torrent, CI and release. No weakening of existing safety gates.
- Protect account/server isolation, permissions, local data and saved progress. No secrets or real user data in logs or commits.
- Preserve installed extensions, media engines, platform contracts and AGPL/NOTICE obligations. No redesign or refactor outside the requested scope.
- Latest verified code and tests outrank stale descriptions of implementation; owner decisions and security constraints still apply. Verify branch and SHA before work. If policy and code conflict, surface the conflict.
- For documentation-only requests, do not modify application code or runtime configuration.

## Low-context workflow
1. Confirm branch/SHA, check working tree and scope; preserve unrelated changes.
2. Select one subsystem from ROUTING; search exact symbol/error with rg, then read bounded line ranges and nearest tests. Expand only for evidence or integration dependencies.
3. Trace the real entry → owner → boundary → side effect. Avoid guessing from filenames or comments.
4. Reproduce failure with a focused test where feasible. Make the smallest complete root-cause fix; check neighboring contracts and negative cases.
5. Run focused tests, then mandatory applicable gates from policy. Before release, full required CI and device checks remain mandatory. Never claim success without evidence.
6. Report: cause + file:line, changed files, tests/results, unresolved risks. Short, factual. No repeated logs or full-file dumps.
7. If context is getting large, retain a compact checkpoint (SHA, goal, evidence, affected paths, decisions, tests and next step); do not restart discovery.

Do not read large files wholesale when targeted search is sufficient (notably v35/shell.js, app.js, sync.js, worker index.ts, desktop services.mjs, core.css). For cross-cutting security, migration or architectural audits, expand scope as evidence requires; token efficiency must not reduce coverage.

[Foundation plan](docs/agent/FOUNDATION.md) is a proposal, not authorization to move code or redesign screens.

## Specialized entry points
- UI/design: [design routing](docs/agent/DESIGN-ROUTING.md). For Windows or Android native work, use the matching platform row; Debug and Stable share the target architecture while channel isolation and authorized experimental flags remain explicit.
- Large-file cleanup, dead-code investigation, or channel parity: [audit and retirement gates](docs/agent/LARGE-FILES-AUDIT.md). Never infer dead code from file size or legacy naming.
