#!/usr/bin/env node
// حصر الحركة من الكود نفسه: كل موضع يشغّل حركة في الويب وويندوز وأندرويد، وإلى أي من الستة ينتمي (docs/brand/motion/SYSTEM.ar.md).
//   node tools/agent/motion-census.mjs                 الأعداد
//   node tools/agent/motion-census.mjs --table [صنف]   كل موضع بملفه وسطره
//   node tools/agent/motion-census.mjs --json
// الحارس apps/web/v35/motion-owner.test.js يقرأ منه: موضع بلا صنف يفشل، وما كُتبت حركته بيدها (`own`) سقف ينقص ولا يزيد. واستدعاء
// مفتاح من المحرك (pageIn، weave، reveal…) هو الطريق الصحيح، فلا سقف له.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** الأصناف. الستة ثم ما ليس انتقالًا: جواب اللمسة نفسها، وحلقة الانتظار أو الزينة، والمحرك الذي ينفّذ. */
export const KINDS = Object.freeze({
  open: '١ فتح صفحة', back: '٢ رجوع', section: '٣ الأقسام والشريط السفلي', inside: '٤ داخل الصفحة', sheet: '٥ ورقة أو نافذة', stage: '٦ المشغّل والقارئ',
  touch: 'جواب اللمسة', loop: 'حلقة', engine: 'المحرك نفسه',
});
const ENGINES = /^apps\/web\/v35\/(motion-system|page-motion|shared-element|flow|join|motion)\.js$/;
const SKIP = /(^|\/)(node_modules|server-bundle|vendor|test-support|data|fonts|avatars|build|demo|engine-tools|assets)(\/|$)/;
const TEST = /\.test\.|-smoke\.|\.d\.ts$/;

function walk(dir, ext, out = []) {
  if (!existsSync(join(ROOT, dir))) return out;
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (SKIP.test(p) || TEST.test(p)) continue;
    if (e.isDirectory()) walk(p, ext, out); else if (ext.test(p)) out.push(p);
  }
  return out;
}
/** التعليقات تصير فراغًا بطولها، فيبقى رقم السطر كما هو. */
const bare = (text, js) => {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  const s = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  return js ? s.replace(/(^|[\s;{}(),])\/\/[^\n]*/g, (m, a) => a + blank(m.slice(a.length))) : s;
};
const lineAt = (text, i) => text.slice(0, i).split('\n').length;

// ── أين نحن: المنطقة من اسم الملف، فالحركة في ملف المشغّل أو القارئ من السادس، وفي ملف الأوراق من الخامس ──
const STAGE_FILE = /(^|\/)(reader|player|overlay|frame-viewer|live-preview|subtitle|manga-page|translate-view)[\w-]*(\/|\.)|\/pwa\/player\/|\/desktop\/|\/v35\/moment\/|reader-|anime-player|\/player\/|together-player/;
const SHEET_FILE = /(^|\/)(server-sheet|update-panel|card-window|card-life|security-notice|pin-pad|preview-sheet|drawer|dialog|menu)[\w-]*(\/|\.)|saved-works|profile\/seal/;
const area = (file) => (STAGE_FILE.test(file) ? 'stage' : SHEET_FILE.test(file) ? 'sheet' : 'inside');

// ── JavaScript ──
const CALLS = {
  open: ['pageIn', 'pageMotionIn', 'layerIn', 'handoffSurface', 'veil', 'pressPage', 'swapStage'], back: ['pageOut', 'layerOut'], section: ['createLayers', 'glassDockLayers', 'dockIn', 'dockOut'],
  inside: ['settleIn', 'fadeIn', 'revealIn', 'stripIn', 'weave', 'swapImage', 'flipKeyed', 'bindTabMotion'],
};
/** أسماء عامة: تُعدّ حين تُستورد من نظام الحركة وحده. */
const IMPORTED = { run: null, reveal: null, fill: 'loop', hold: null, repaint: null, redraw: null, press: 'touch', progressFill: 'loop', pop: 'touch', swapViews: null };
const kindOfCall = new Map(Object.entries(CALLS).flatMap(([k, names]) => names.map((n) => [n, k])));

function js(file) {
  const text = bare(readFileSync(join(ROOT, file), 'utf8'), true), out = [];
  const engine = ENGINES.test(file), here = engine ? 'engine' : area(file);
  const add = (i, what, kind, own = true) => out.push({ file, line: lineAt(text, i), what, kind, own: own && kind !== 'engine', by: 'js' });
  const from = new Set([...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*\/(?:motion-system|motion|page-motion|shared-element|flow|join)\.js['"]/g)].flatMap(([, l]) => l.split(',').map((x) => x.trim().split(/\s+as\s+/).pop()).filter(Boolean)));
  const names = [...kindOfCall.keys(), ...Object.keys(IMPORTED).filter((n) => from.has(n))];
  for (const m of text.matchAll(new RegExp(`(?<![\\w.$]|function )(${names.join('|')})\\(`, 'g'))) {
    const n = m[1];
    if (engine || new RegExp(`function ${n}\\(`).test(text) && !from.has(n)) { if (engine) add(m.index, n, 'engine', false); continue; }
    const at = kindOfCall.get(n) ?? IMPORTED[n] ?? here;
    add(m.index, n, dockFile(file) && at === 'inside' ? 'section' : at, n === 'run');
  }
  for (const m of text.matchAll(/\.animate(?:\?\.)?\(/g)) add(m.index, '.animate', engine ? 'engine' : dockFile(file) ? 'section' : ADDONS.test(file) ? 'sheet' : LOOP_FILE.test(file) ? 'loop' : here);
  for (const m of text.matchAll(/\bstartViewTransition\(/g)) add(m.index, 'View Transitions', engine ? 'engine' : 'sheet'); // في المحرك (createSwap) كبقية أدواته، وخارجه حركة مكتوبة بيد
  for (const m of text.matchAll(/\b(?:createFlow|createJoint|createJoin)\(/g)) add(m.index, m[0].slice(0, -1), engine ? 'engine' : here === 'inside' ? 'touch' : here);
  for (const m of text.matchAll(/behavior:\s*[^,}]*'smooth'/g)) add(m.index, 'تمرير ناعم', here);
  return out;
}
const dockFile = (f) => /\/(dock|glass-lens|glass)\.js$|shell\/experience\.js$/.test(f);
const ADDONS = /\/addons-hub\.js$/; // بتصميم المالك (أمره، 5 ديسمبر 2026)
const LOOP_FILE = /entry-world|choose-look|logo-layer/;

// ── CSS ──
const PAINT = /^(color|background|background-color|border-color|box-shadow|outline-color|outline|filter|border|fill|stroke|stroke-dashoffset|text-decoration-color|accent-color|--[\w-]+)$/;
const SHEET_SEL = /sheet|drawer|toast|dialog|modal|scrim|backdrop|menu|popover|picker|panel|gate|banner-x|snack|notice|pin|confirm|\.cl-|update/i;
const SECTION_SEL = /\.dock|bottom-nav|\.rail|\.g-|brand-dock|layer-/;
const ART_SEL = /img|cover|art|poster|logo|loaded|fade|glow|bg|photo|pic|still|scene|avatar|thumb|amb|skel|shimmer/i;
const STATE = /:active|:hover|:focus|:checked|\[aria-|\[data-(state|on)|\.is-|\.on\b|\.active|button|btn|switch|tab|chip|toggle|input|select|slider|range|seg|knob|arrow|chev|icon|svg|summary|details|row|card|item|link|\ba\b/i;
/** آخر صنف في المحدِّد: هو العنصر نفسه. */
const leaf = (sel) => sel.replace(/:{1,2}[\w-]+(\([^()]*(\([^()]*\)[^()]*)*\))?/g, '').replace(/\[[^\]]*\]/g, '').trim().split(/[\s>+~]+/).pop()?.match(/[.#][\w-]+/g)?.[0] ?? '';
let touched = null;
/** عنصر له قاعدة ضغط أو مرور في أي ملف أسلوب: انتقال شكله جواب اللمسة. */
const touches = (sel) => {
  touched ??= new Set(walk('apps/web', /\.css$/).flatMap((f) => [...bare(readFileSync(join(ROOT, f), 'utf8'), false).matchAll(/([^{}@;]+)\{/g)].flatMap(([, l]) => l.split(',')).filter((x) => /:active|:hover|:focus/.test(x)).map((x) => leaf(x.slice(0, x.search(/:active|:hover|:focus/))))));
  return sel.split(',').some((x) => touched.has(leaf(x)));
};
/** ما لا يقوله اسمه: عنصر يتبدّل في مكانه، أو يتبع التمرير. يُضاف إليه بسبب، وإلا فشل الحارس. */
const NAMED = [
  [/bar-title|detail-top-title|aw-bar\b|cn-detail-bar|wl-dock|mw-cta|aw-hero::before|wt-p/, 'touch'], // يتبع التمرير
  [/progress|prog-fill|dl-bar|tl-job__bar|insights-bar|mw-line|hero-dot|ins-|\.ins\b|receipt|rank|day::after|kind::after/, 'inside'], // قيمة أو تحديد يتبدّل في مكانه
  [/\.app\b/, 'section'], // طيّ الشريط الجانبي (احتياطي View Transitions)
  [/vacct|vchoose|vverify|an-verify|group-members|majlis-members|majlis-top-members|tg-pop|trash-holder/, 'sheet'],
  [/mark-text|an-hc-stage|wl-mini|dw-face|look-frame|\.mo-|cn-sw-|cn-sp-|ls-sketch|tn-full|tg-face|uv-rc|uv-hi|an-er\b|tile__shot|v7-status/, 'inside'],
  [/v7-rotor/, 'loop'], [/reader__hud/, 'stage'],
];
function css(file) {
  const text = bare(readFileSync(join(ROOT, file), 'utf8'), false), out = [], here = area(file);
  const endless = new Set();
  const add = (i, what, kind, sel) => out.push({ file, line: lineAt(text, i), what, kind, own: true, sel, by: 'css' });
  for (const m of text.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    for (const d of m[2].matchAll(/(?<![\w-])(transition|animation|scroll-behavior)\s*:\s*([^;]+)/g)) {
      const [, prop, value] = d, at = m.index + m[1].length + 1 + d.index;
      if (/^(none|0s?)\b/.test(value.trim()) || (prop === 'scroll-behavior' && /auto/.test(value))) continue;
      if (prop === 'animation') { if (/infinite/.test(value)) { endless.add(value.trim().split(/\s+/)[0]); add(at, `animation ${value.trim().split(/\s+/)[0]}`, 'loop', sel); continue; } }
      const moves = prop === 'transition' ? value.split(/,(?![^(]*\))/).map((v) => v.trim().split(/\s+/)[0]) : [value.trim().split(/\s+/)[0]];
      const painted = prop === 'transition' && moves.every((p) => PAINT.test(p));
      const kind = here === 'stage' ? 'stage' : painted ? 'touch' : NAMED.find(([re]) => re.test(sel))?.[1] ?? (SECTION_SEL.test(sel) ? 'section' : here === 'sheet' || SHEET_SEL.test(sel) ? 'sheet' : ART_SEL.test(sel) ? 'inside' : touches(sel) || STATE.test(sel) ? 'touch' : prop === 'animation' ? 'inside' : null);
      add(at, `${prop} ${moves.join('+')}`, kind, sel);
    }
  }
  for (const m of text.matchAll(/@keyframes\s+([\w-]+)/g)) out.push({ file, line: lineAt(text, m.index), what: `@keyframes ${m[1]}`, kind: 'def', by: 'css' });
  return out;
}

// ── أندرويد وويندوز ──
const NATIVE = [
  [/overridePendingTransition\(|overrideActivityTransition\(/g, 'انتقال نشاط', 'stage'], [/setCustomAnimations\(/g, 'انتقال Fragment', null],
  [/\.animate\(\)(?!\.cancel)|\.animate\(\)(?=\s*\??\.alpha|\s*\??\.scale)/g, 'ViewPropertyAnimator', 'stage'], [/ValueAnimator\.of|ObjectAnimator\.of|AnimatorSet\(/g, 'Animator', 'stage'],
  [/TransitionManager\.|LayoutTransition\(/g, 'TransitionManager', null], [/setOnExitAnimationListener/g, 'خروج شاشة الإقلاع', 'open'],
  [/name="(?:android:)?(windowAnimationStyle|windowSplashScreenBackground|windowEnterAnimation|windowExitAnimation|activityOpenEnterAnimation)"/g, 'سمة نافذة', 'open'],
  [/ready-to-show/g, 'ظهور نافذة ويندوز', 'open'],
];
function native(file) {
  const raw = readFileSync(join(ROOT, file), 'utf8'), text = /\.xml$/.test(file) ? raw : bare(raw, true), out = [];
  for (const [re, what, kind] of NATIVE) for (const m of text.matchAll(re)) out.push({ file, line: lineAt(text, m.index), what, kind, own: true, by: 'native' });
  return out;
}

export function census() {
  const web = walk('apps/web', /\.(js|css)$/);
  return [
    ...web.filter((f) => f.endsWith('.js') && !/\/sw\.js$/.test(f)).flatMap(js), ...web.filter((f) => f.endsWith('.css')).flatMap(css),
    ...[...walk('android/app/src/main', /\.(kt|java|xml)$/), ...walk('apps/desktop', /\.cjs$/)].flatMap(native),
  ];
}
/** العدد لكل صنف (التعريفات `@keyframes` وحدها، فليست موضعًا يشغّل شيئًا). */
export const tally = (list) => { const n = {}; for (const x of list) n[x.kind ?? 'none'] = (n[x.kind ?? 'none'] ?? 0) + 1; return n; };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = census(), arg = process.argv[2];
  if (arg === '--json') console.log(JSON.stringify(list));
  else if (arg === '--table') for (const x of list.filter((r) => !process.argv[3] || (r.kind ?? 'none') === process.argv[3])) console.log(`${KINDS[x.kind] ?? x.kind ?? 'بلا صنف'} | ${relative('.', x.file)}:${x.line} | ${x.what}${x.sel ? ` | ${x.sel.slice(0, 90)}` : ''}`);
  else {
    const n = tally(list), sites = list.filter((x) => x.kind !== 'def');
    const own = tally(list.filter((x) => x.own));
    console.log(`مواضع تشغّل حركة: ${sites.length} في ${new Set(sites.map((x) => x.file)).size} ملفًا، منها ${sites.filter((x) => x.own).length} كُتبت بيدها | تعريفات @keyframes: ${n.def ?? 0}`);
    for (const [k, name] of Object.entries(KINDS)) console.log(`  ${name}: ${n[k] ?? 0} (بيدها ${own[k] ?? 0})`);
    if (n.none) console.log(`  بلا صنف: ${n.none}  (--table none)`);
  }
}
