import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// حارس صاحب الحركة (المالك، 31 ديسمبر 2026: «نريد انتقالات سلسة موحدة… كل واحد يوم يعدل يهبط انتقاله من عنده»).
// انتقال الصفحة والعمل والتصنيف والرجوع في page-motion.js وحده، ومحركات الحركة خمسة ملفات. ما كان خارجها يوم كُتب الحارس
// معدود سقفًا: إن زاد فشل الاختبار، وإن نقص فشل حتى يُنزل السقف معه، فلا يرجع.
const V35 = new URL('./', import.meta.url);
const ENGINES = new Set(['motion-system.js', 'page-motion.js', 'shared-element.js', 'flow.js', 'join.js']);
const files = readdirSync(V35, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => !f.includes('.test.') && !f.startsWith('test-support/'));
const source = (f) => readFileSync(new URL(f, V35), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const count = (list, re) => Object.fromEntries(list.map((f) => [f, (source(f).match(re) ?? []).length]).filter(([, n]) => n));

/** `.animate(` خارج المحركات. addons-hub بتصميم المالك (أمره، 5 ديسمبر)، وdock وinsights وlogo-layer وcard-life حركة داخل عنصرها. */
const ANIMATE = { 'addons-hub.js': 14, 'card-life.js': 3, 'dock.js': 4, 'hero-expand.js': 1, 'insights.js': 2, 'logo-layer.js': 1, 'server-sheet.js': 1, 'shell/experience.js': 1 };
const KEYFRAMES = {
  'addons.css': 2, 'anime.css': 2, 'core.css': 10, 'downloads.css': 2, 'experience.css': 4, 'home-stage.css': 1, 'messages.css': 1,
  'profile.css': 1, 'rafiq.css': 1, 'server-sheet.css': 6, 'together.css': 1, 'wide.css': 3,
};

describe('no file writes its own page transition', () => {
  it('`.animate(` lives in the five engines; every other count is a ceiling that only goes down', () => {
    expect(count(files.filter((f) => f.endsWith('.js') && !ENGINES.has(f)), /\.animate(?:\?\.)?\(/g), 'use run / reveal / weave (motion-system.js), createFlow (flow.js), or pageIn / pageOut (page-motion.js)').toEqual(ANIMATE);
  });
  it('`@keyframes`: the same ceiling per style file', () => {
    expect(count(files.filter((f) => f.endsWith('.css')), /@keyframes\b/g), 'use the shared motions; a new one needs an entry in SYSTEM.ar.md').toEqual(KEYFRAMES);
  });
  it('no style animates or transitions a page, a layer page or the veil', () => {
    const PAGE = /(?:^|[\s>+~])(?:\.v35-page-host|\.page(?![\w])|\.uv-page|\.page-(?:in|out|over|under|veil)|#(?:home|detail|anime|cinema|discover|discoverList|discoverPick|search|library|profile|settings|settingsPane|majlis))(?:[.:[][^\s>+~]*)?$/;
    const bad = [];
    for (const f of files.filter((n) => n.endsWith('.css'))) {
      for (const [, sel, body] of source(f).matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
        if (!/(?:^|[;\s])(?:transition|animation)(?:-name|-property)?\s*:\s*(?!none)/.test(body)) continue;
        for (const s of sel.split(',')) if (PAGE.test(s.trim())) bad.push(`${f}: ${s.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('only the shell and the layers above it (unified, a conversation, the frame viewer) start a page transition, and nothing flies between two pages', () => {
    const users = files.filter((f) => f.endsWith('.js') && /\bpage-motion\.js['"]/.test(source(f)) && /\b(?:pageIn|pageOut|layerIn|layerOut|handoffSurface)\b/.test(source(f)));
    expect(users.filter((f) => f !== 'page-motion.js').sort()).toEqual(['frame-viewer.js', 'messages/hub.js', 'messages/thread.js', 'shell.js', 'unified-discover.js', 'unified-search.js', 'unified-view.js']);
    // لقطة الحلقة كانت تطير وتكبر إلى ورقة التشغيل وترجع. الورقة تُفتح بحركة الأوراق وحدها («بدل ما يكبر الغلاف»)
    const through = files.filter((f) => f.endsWith('.js') && f !== 'join.js' && /\bjoin(?:Through|Still)\b/.test(source(f)));
    expect(through, 'the season number was the one exception; the shelf replaced it (31 December 2026)').toEqual([]);
    const joints = files.filter((f) => f.endsWith('.js') && f !== 'shared-element.js' && /\bcreateJoint\b|\bcreateFlight\b/.test(source(f)));
    expect(joints, 'the card window on desktop and tablet is the only one, inside its own page').toEqual(['card-window.js']);
  });
});
