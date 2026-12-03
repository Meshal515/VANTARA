# Design task routing

Read only for UI/design tasks. Verify paths and symbols on active branch. All UI rules and tests in VANTARA-POLICY.md remain binding.

Owner references: Anime overall screen/layout; Cinema work cards; Manga liveliness. Preserve visual identity while unifying reusable elements. No new framework or global redesign implied.

| Task | First entry |
|---|---|
| Anime screens | apps/web/v35/anime/<section>.js (work-page, home, …), anime.css; anime.js only wires sections |
| Cinema cards and screens | apps/web/v35/cinema/<section>.js, cinema.css; inspect cards.css and actual card renderers |
| Manga and shared navigation | apps/web/v35/shell/<section>.js (cards, home, work-page, library, drawer-nav, section-switcher …), works.js, manga.css |
| Reader | apps/web/v35/reader/<section>.js, reader.css |
| Settings | apps/web/v35/settings-center.js; v35/shell/account-security.js, owner-panel.js; unauthenticated settings in app.js |
| Downloads | apps/web/v35/downloads/<section>.js |
| Icons | apps/web/v35/icons.js; check existing lib/icons.js before consolidating |
| Motion | apps/web/v35/page-motion.js, depth.js; follow policy |
| Artwork | apps/web/lib/art.js; apps/web/v35/covers.js |
| Global style | apps/web/index.html stylesheet order; v35/core.css, styles.css and v35.css |
| Windows native/IPC/player | apps/desktop/main.cjs, src/services.mjs; apps/web/desktop/ for renderer bridges |
| Android native/bridge/player | android/app/src/main/kotlin/com/vantara/; capacitor.config.ts |
| Channel parity | android-debug.yml, android-stable.yml, apps/desktop/channel.cjs; LARGE-FILES-AUDIT.md |

Find the section with `rg -n "<keyword>" docs/agent/MAP.md`. Before editing, identify the component owner and exact selectors. Read UI motion/artwork and desktop rules in VANTARA-POLICY.md. Capture before/after visual and behavior evidence for the changed surfaces, responsive and RTL states. Use required motion/scroll/clip/safety tests; device verification remains necessary. Do not modify engines to implement a cosmetic change.