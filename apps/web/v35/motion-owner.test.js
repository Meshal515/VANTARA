import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KINDS, census, tally } from '../../../tools/agent/motion-census.mjs';

// حارس صاحب الحركة (المالك، 31 ديسمبر 2026: «نريد انتقالات سلسة موحدة… كل واحد يوم يعدل يهبط انتقاله من عنده»).
// انتقال الصفحة والعمل والتصنيف والرجوع في page-motion.js وحده، ومحركات الحركة خمسة ملفات. ما كان خارجها يوم كُتب الحارس
// معدود سقفًا: إن زاد فشل الاختبار، وإن نقص فشل حتى يُنزل السقف معه، فلا يرجع.
const V35 = new URL('./', import.meta.url);
const ENGINES = new Set(['motion-system.js', 'page-motion.js', 'shared-element.js', 'flow.js', 'join.js']);
const files = readdirSync(V35, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => !f.includes('.test.') && !f.startsWith('test-support/'));
const source = (f) => readFileSync(new URL(f, V35), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const count = (list, re) => Object.fromEntries(list.map((f) => [f, (source(f).match(re) ?? []).length]).filter(([, n]) => n));

/** `.animate(` خارج المحركات. addons-hub بتصميم المالك (أمره، 5 ديسمبر)، وdock وlogo-layer وcard-life حركة داخل عنصرها. */
const ANIMATE = { 'addons-hub.js': 14, 'card-life.js': 2, 'dock.js': 4, 'hero-expand.js': 1, 'logo-layer.js': 1, 'server-sheet.js': 1 };
const KEYFRAMES = {
  'addons.css': 2, 'anime.css': 2, 'core.css': 5, 'downloads.css': 2, 'home-stage.css': 1, 'messages.css': 1,
  'rafiq.css': 1, 'server-sheet.css': 6, 'together.css': 1, 'wide.css': 3,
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
  it('only the shell and the layers above it (unified, a conversation, the frame viewer, the profile editor) start a page transition, and nothing flies between two pages', () => {
    const users = files.filter((f) => f.endsWith('.js') && /\bpage-motion\.js['"]/.test(source(f)) && /\b(?:pageIn|pageOut|layerIn|layerOut|handoffSurface)\b/.test(source(f)));
    expect(users.filter((f) => f !== 'page-motion.js').sort()).toEqual(['frame-viewer.js', 'messages/hub.js', 'messages/thread.js', 'profile-editor.js', 'shell.js', 'unified-discover.js', 'unified-search.js', 'unified-view.js']);
    // لقطة الحلقة كانت تطير وتكبر إلى ورقة التشغيل وترجع. الورقة تُفتح بحركة الأوراق وحدها («بدل ما يكبر الغلاف»)
    const through = files.filter((f) => f.endsWith('.js') && f !== 'join.js' && /\bjoin(?:Through|Still)\b/.test(source(f)));
    expect(through, 'the season number was the one exception; the shelf replaced it (31 December 2026)').toEqual([]);
    const joints = files.filter((f) => f.endsWith('.js') && f !== 'shared-element.js' && /\bcreateJoint\b|\bcreateFlight\b/.test(source(f)));
    expect(joints, 'the card window on desktop and tablet is the only one, inside its own page').toEqual(['card-window.js']);
  });
});

// ستة انتقالات لا غير (المالك، 31 ديسمبر 2026: «يخلون انتقالة واحدة نظيفة للتطبيق كله»). الحصر من الكود نفسه (tools/agent/motion-census.mjs):
// كل موضع يشغّل حركة في الويب وويندوز وأندرويد له صنف من الستة، أو هو جواب لمسة أو حلقة. وما كُتبت حركته بيدها سقف ينقص ولا يزيد؛
// واستدعاء مفتاح من المحرك هو الطريق الصحيح، فلا سقف له، ولا لجواب اللمسة على زر جديد.
describe('six transitions, and nothing outside them', () => {
  const CEILING = { inside: 193, loop: 32, open: 3, section: 37, sheet: 108, stage: 99 };
  const list = census();
  it('every place that starts a motion belongs to one of the six, answers a touch, or is a loop', () => {
    expect(list.filter((x) => !x.kind).map((x) => `${x.file}:${x.line} ${x.what}${x.sel ? ` ${x.sel}` : ''}`), 'which of the six is it? then use its engine (SYSTEM.ar.md)').toEqual([]);
  });
  it('a motion written by hand is a ceiling per transition that only goes down', () => {
    const now = tally(list.filter((x) => x.own && x.kind !== 'touch')), over = Object.entries(now).filter(([k, n]) => n > (CEILING[k] ?? 0)).map(([k, n]) => `${KINDS[k] ?? k}: ${n} > ${CEILING[k] ?? 0}`);
    const freed = Object.entries(CEILING).filter(([k, n]) => (now[k] ?? 0) < n).map(([k, n]) => `${k}: ${n} → ${now[k] ?? 0}`);
    expect(over, 'node tools/agent/motion-census.mjs --table shows them').toEqual([]);
    expect(freed, 'lower the ceiling so it cannot come back').toEqual([]);
  });
  it('a page that enters or leaves is the only thing that moves: its bar and its drawer go with it, and what is inside it stays still', () => {
    const css = readFileSync(new URL('core.css', V35), 'utf8');
    expect(css).toMatch(/\.page-in :is\([^)]*\.dw-n[^)]*#detailGlow[^)]*\) \{ transition: none !important; \}/);
    const shell = source('shell.js');
    expect(shell).toMatch(/underDrawer = from !== id && closeDrawer\(\{ withPage: true \}\);/);
    expect(shell).toMatch(/if \(!leavingBar\) markNav\(id\);/);
  });
});
