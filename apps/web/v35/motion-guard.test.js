import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// حارس نظام الحركة (docs/brand/motion/SYSTEM.ar.md): ما أُصلح لا يرجع، والجديد لا يكتب حركة خارج النظام.
// كل قائمة هنا «سقف» لا يرتفع: إصلاح عنصر منها يُفشل الاختبار حتى يُحذف من القائمة، فتنقص ولا تزيد.
const WEB = new URL('../', import.meta.url);
const v35 = readdirSync(new URL('./', import.meta.url)).filter((f) => f.endsWith('.css')).map((f) => `v35/${f}`);
const CSS = [...v35, 'styles.css', 'v35.css'];
const source = (f) => readFileSync(new URL(f, WEB), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = Object.fromEntries(CSS.map((f) => [f, source(f)]));
const rules = (text) => [...text.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.trim().replace(/\s+/g, ' '), body }));
const LAYOUT = /^(height|width|max-height|min-height|max-width|min-width|top|left|right|bottom|inset|inset-inline|inset-block|margin|margin-[a-z-]+|padding|padding-[a-z-]+|gap|flex|flex-basis|font-size|letter-spacing|line-height|grid-template-columns|grid-template-rows|all)$/;

// الاستثناءات المعروفة (السبب في SYSTEM.ar.md): أكورديون يحتاج ارتفاعه الحقيقي، أشرطة تقدّم تتغيّر نادرًا، مؤشرات
// صغيرة بأطراف مستديرة، والطيّ في الكمبيوتر (احتياطي حين لا تتوفر View Transitions). لا يُضاف إليها شيء.
const KNOWN_LAYOUT = new Set([
  'styles.css|.vfu__prog-fill|width',
  'v35.css|.v35 .group-members|margin,max-height',
  'v35.css|.v35 .majlis-members-strip|height,margin',
  'v35.css|.v35 .majlis-top-members|height,margin',
  'v35.css|.v35 .receipt-person span|max-width',
  'v35/core.css|.v35 .dock-sq|width',
  'v35/core.css|.v35 .progress-bar > i|width',
  'v35/core.css|.v35 .switch-input::after|left,width',
  'v35/core.css|.v35 .insights-bar|width',
  'v35/core.css|.v35 .tl-job__bar span|width',
  'v35/core.css|.v35 .ins-pav|left,top',
  'v35/core.css|.v35 .brand-dock .dock-cap|flex',
  "v35/glass.css|html[data-material='glass'] .v35 .dock-cap::before|inset",
  "v35/glass.css|html[data-material='glass'] .v35 .dock-cap::after|inset",
  "v35/glass.css|html[data-material='glass'] .v35 .g-seg|height,width",
  'v35/manga.css|.v35 .hero-dot|width',
  'v35/manga.css|.v35 #detail .mw-line i|width',
  "v35/manga.css|.v35 #detail[data-look='page'] .progress-bar > i|width",
  'v35/unified-view.css|.v35 .uv-hidx i|width',
  'v35/wide.css|.v35 .app|margin',
  'v35/wide.css|.v35 .drawer-backdrop|width',
  'v35/wide.css|.v35 .aw-bar|right',
]);
// المنحنيات والمدد المختلفة في CSS (4 ديسمبر 2026). تنقص مع التوحيد ولا تزيد: الجديد يأخذ رموز النظام.
const MAX_CURVES = 23;
const MAX_DURATIONS = 82;

describe('Motion System guard: what was fixed does not come back', () => {
  it('no new rule animates a size or a position (relayout every frame)', () => {
    const found = new Set();
    for (const [f, text] of Object.entries(css)) {
      for (const { sel, body } of rules(text)) {
        for (const [, t] of body.matchAll(/transition\s*:\s*([^;]+)/g)) {
          const bad = [...new Set(t.split(',').map((p) => p.trim().split(/\s+/)[0]).filter((p) => LAYOUT.test(p)))].sort();
          if (bad.length) found.add(`${f}|${sel}|${bad.join(',')}`);
        }
      }
    }
    const added = [...found].filter((k) => !KNOWN_LAYOUT.has(k));
    const fixed = [...KNOWN_LAYOUT].filter((k) => !found.has(k));
    expect(added, 'animate transform/opacity instead (SYSTEM.ar.md rule 2)').toEqual([]);
    expect(fixed, 'fixed: remove these from KNOWN_LAYOUT so they cannot come back').toEqual([]);
  });

  it('every keyframe animation is used, and no two are the same motion under different names', () => {
    const all = Object.values(css).join('\n');
    const js = readdirSync(new URL('./', import.meta.url), { recursive: true })
      .filter((f) => String(f).endsWith('.js') && !String(f).includes('.test.'))
      .map((f) => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')).join('\n');
    const defs = new Map();
    for (const [, name, body] of all.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) defs.set(name, body.replace(/\s+/g, ''));
    const unused = [...defs.keys()].filter((name) => {
      const uses = all.replace(new RegExp(`@keyframes\\s+${name}(?![\\w-])`, 'g'), '');
      const re = new RegExp(`(?<![\\w-])${name}(?![\\w-])`);
      return !re.test(uses) && !re.test(js);
    });
    expect(unused).toEqual([]);
    const byBody = new Map();
    for (const [name, body] of defs) byBody.set(body, [...(byBody.get(body) ?? []), name]);
    const dupes = [...byBody.values()].filter((names) => names.length > 1);
    expect(dupes, 'one motion, one name (v35-spin, v35-pulse in core.css)').toEqual([]);
  });

  it('the number of distinct curves and durations only goes down', () => {
    const curves = new Set(); const durations = new Set();
    for (const text of Object.values(css)) {
      for (const [b] of text.matchAll(/cubic-bezier\([^)]*\)/g)) curves.add(b.replace(/\s/g, ''));
      for (const [, t] of text.matchAll(/(?:transition|animation)(?:-duration)?\s*:\s*([^;}]+)/g)) {
        for (const [d] of t.matchAll(/(?<![\w.-])\d*\.?\d+m?s\b/g)) durations.add(d);
      }
    }
    expect(curves.size, 'use EASE / --ease tokens').toBeLessThanOrEqual(MAX_CURVES);
    expect(durations.size, 'use DUR tokens').toBeLessThanOrEqual(MAX_DURATIONS);
  });

  it('one motion engine: GSAP does not come back', () => {
    const files = readdirSync(WEB, { recursive: true }).map(String)
      .filter((f) => /\.(m?js|html)$/.test(f) && !f.includes('node_modules') && !f.includes('.test.'));
    const users = files.filter((f) => /from\s+['"][^'"]*gsap|import\(['"][^'"]*gsap|vendor\/gsap/.test(readFileSync(new URL(f, WEB), 'utf8')));
    expect(users).toEqual([]);
  });
});
