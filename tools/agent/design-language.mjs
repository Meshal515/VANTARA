#!/usr/bin/env node
// لغة التصميم الواحدة: يحوّل القيمة المكتوبة بيدها إلى رمزها في apps/web/v35/tokens.css، ويمنع الزيادة.
//   node tools/agent/design-language.mjs report          الجدول: كم قيمة مختلفة، وكم خارج الرموز، وأين
//   node tools/agent/design-language.mjs --fix [ملفات]    تحويل حتمي: تشغيله مرتين يعطي النتيجة نفسها
//   node tools/agent/design-language.mjs purple          كل بنفسجي فيما يُشحن: الويب وويندوز وأندرويد وبكسلات الصور
//   node tools/agent/design-language.mjs --check         يفشل إن زاد شيء على الميزانية (design-language.budget.json)
// القواعد هنا مكتوبة لا مخمّنة: السياق (نص، خلفية، حد، تدرّج، ظل) ثم الإضاءة ثم الشفافية. والاستثناءات في EXEMPT بأسبابها.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WEB = join(ROOT, 'apps/web');
const TOKENS = 'v35/tokens.css';
const BUDGET = join(ROOT, 'tools/agent/design-language.budget.json');
const SKIP_DIR = /(^|\/)(node_modules|server-bundle|vendor|test-support|data|fonts|avatars)(\/|$)/;

/** ما يبقى بيده، ولماذا. `sel` على المحدِّد، و`prop` على الخاصية، و`js` على سطر JS. لا يُضاف شيء بلا سبب. */
export const EXEMPT = [
  { file: /^v35\/tokens\.css$/, why: 'مكان الرموز نفسه' },
  { file: /^v35\/manga-home-phone\.css$/, why: 'رئيسية المانجا على الجوال مقفلة بقيمها المعتمدة (المالك: «الجوال لا تلمسها نهائيًا»)' },
  { file: /^old-webview/, why: 'صفحة مستقلة لنظام قديم لا يحمّل CSS التطبيق' },
  { file: /./, prop: /^(-webkit-)?mask/, why: 'القناع يقرأ الشفافية وحدها، ولونه لا يُرى' },
  { file: /^v35\/profile\.css$/, sel: /hue|rainbow|spectrum|pcp|picker/, prop: /background/, why: 'منتقي الألوان: طيف الألوان هو المحتوى' },
  { file: /./, sel: /\.brand(-section|-word|-lockup|-box)?\b(?!-dock)/, prop: /^(font|font-size|font-weight|line-height|letter-spacing|gap|margin|padding)/, why: 'كلمة VANTARA واسم القسم في رأس الرئيسية: شعار مرسوم لا نص، ومعتمد' },
  { file: /./, prop: /^--gutter$/, why: 'حافة الصفحة لكل عرض شاشة: رمز بنفسه، معتمد مع الرئيسيات' },
  { file: /^v35\/server-sheet\.css$/, sel: /an-pick$/, prop: /^--fs-/, why: 'ورقة السيرفرات على الكمبيوتر تُقرأ من أبعد: درجة أعلى من السلّم نفسه، بأرقامه' },
  { file: /./, value: /var\(--pf-/, prop: /^--/, why: 'بطاقات الملف: لونها يختاره صاحب الملف، والحرفي احتياطه' },
];

// ───────────────────────── قراءة CSS ─────────────────────────

/** كل تصريح بموضعه: { sel, at, prop, start, end } و[start,end) حدود القيمة. التعليقات والنصوص المقتبسة لا تُحلَّل. */
export function declarations(css) {
  const out = []; const stack = []; let i = 0; let from = 0; let paren = 0;
  const clean = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();
  const decl = (a, b) => {
    const text = css.slice(a, b); const bare = text.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
    const m = /^(\s*)([-_a-zA-Z][-\w]*)(\s*:)/.exec(bare); if (!m) return;
    const start = a + m[0].length; const rule = stack.at(-1); if (!rule || !stack.length) return;
    out.push({ sel: rule, at: stack.slice(0, -1).filter((s) => s.startsWith('@')).join(' '), prop: m[2], from: a + m[1].length, start, end: b, rule: stack.id });
  };
  let ids = 0; stack.id = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') { const e = css.indexOf('*/', i + 2); i = e < 0 ? css.length : e + 2; continue; }
    if (c === '"' || c === "'") { i += 1; while (i < css.length && css[i] !== c) i += css[i] === '\\' ? 2 : 1; i += 1; continue; }
    if (c === '(') paren += 1; else if (c === ')') paren = Math.max(0, paren - 1);
    else if (!paren && c === '{') { stack.push(clean(css.slice(from, i))); stack.id = ids += 1; from = i + 1; }
    else if (!paren && c === '}') { decl(from, i); stack.pop(); stack.id = ids += 1; from = i + 1; }
    else if (!paren && c === ';') { decl(from, i); from = i + 1; }
    i += 1;
  }
  return out;
}

// ───────────────────────── الألوان ─────────────────────────

const COLOR = /url\([^)]*\)|"[^"]*"|'[^']*'|#[0-9a-fA-F]{3,8}(?![\w-])|rgba?\(\s*[\d.]+%?[\s,]+[\d.]+%?[\s,]+[\d.]+%?\s*(?:[,/]\s*[\d.]+%?\s*)?\)|hsla?\(\s*(?:var\(--[\w-]+\)|[\d.]+(?:deg)?)[\s,]+[\d.]+%[\s,]+[\d.]+%\s*(?:[,/]\s*[\d.]+%?\s*)?\)|\b(?:white|black)\b(?![-\w(])/g;
export function parseColor(text) {
  const t = text.toLowerCase();
  if (t === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (t === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (t[0] === '#') {
    let h = t.slice(1); if (h.length < 5) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = [0, 2, 4, 6].map((k) => parseInt(h.slice(k, k + 2) || 'ff', 16));
    return { r: n[0], g: n[1], b: n[2], a: n[3] / 255 };
  }
  if (t.startsWith('hsl')) {
    // صبغة من متغيّر أو رقم (بلاطة التصنيف كانت بنفسجية قبل صورتها): تُقرأ رمادية بإضاءتها. اللون من العمل، لا من اسم التصنيف
    const n = t.replace(/var\([^)]*\)/, '0').match(/[\d.]+/g).map(Number); const g = (n[2] / 100) * 255;
    return { r: g, g, b: g, a: n[3] === undefined ? 1 : /%\s*\)$/.test(t) && n.length > 3 ? n[3] / 100 : n[3] };
  }
  const m = t.match(/[\d.]+%?/g); if (!m || m.length < 3 || !t.startsWith('rgb')) return null;
  const num = (v, max) => (v.endsWith('%') ? (parseFloat(v) / 100) * max : parseFloat(v));
  return { r: num(m[0], 255), g: num(m[1], 255), b: num(m[2], 255), a: m[3] === undefined ? 1 : num(m[3], 1) };
}
export function hueOf({ r, g, b }) {
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (!d) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const chroma = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
const light = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
/** بنفسجي: كل ما صبغته بين النيلي والوردي، ولو كان رماديًا مائلًا (أربع درجات فأكثر). */
export const isPurple = (c) => { const h = hueOf(c); return chroma(c) >= 4 && h >= 235 && h <= 325; };
const isNeutral = (c) => { const k = chroma(c); const h = hueOf(c); return k <= 27 || (light(c) < 0.3 && k <= 40) || (h >= 200 && h <= 325 && k <= 48 && light(c) > 0.3 && light(c) < 0.8) || (light(c) > 0.8 && k <= 45 && h >= 200 && h <= 325); };

const nearest = (list, v) => list.reduce((best, x) => (Math.abs(x[1] - v) < Math.abs(best[1] - v) ? x : best))[0];
const VEIL = [['--veil-1', 0.06], ['--veil-2', 0.1], ['--veil-3', 0.16], ['--veil-4', 0.28], ['--veil-5', 0.5]];
const SHADE = [['--shade-1', 0.3], ['--shade-2', 0.45], ['--shade-3', 0.6], ['--shade-4', 0.78], ['--shade-5', 0.9]];
const v = (name) => `var(${name})`;
const alpha = (a) => String(Math.round(a * 1000) / 1000);

const textToken = (l) => (l >= 0.88 ? '--text-1' : l >= 0.71 ? '--text-2' : l >= 0.61 ? '--text-3' : '--text-4');
/** سطح معتم: الأسود المصبوغ قديمًا (#08070c وأخواته) كان خلفية الصفحة نفسها، والمحايد سلّم. */
const surfaceToken = (c) => { const m = Math.max(c.r, c.g, c.b); return m <= 7 || (m <= 14 && chroma(c) >= 3) ? '--bg' : m <= 13 ? '--bg-raised' : m <= 21 ? '--surface-1' : m <= 30 ? '--surface-2' : '--surface-3'; };

const kindOf = (prop, value) => {
  if (/^--/.test(prop)) { if (/shadow|glow/.test(prop)) return 'shadow'; if (/text|ink|fg|muted|label|icon|^--on-|-on-/.test(prop)) return 'text'; if (/(^|-)(line|border|ring|stroke)(-|\d|$)/.test(prop)) return 'border'; return 'fill'; }
  if (/shadow$/.test(prop) || prop === 'filter' || prop === '-webkit-filter') return 'shadow';
  if (/^(color|fill|stroke|-webkit-text-fill-color|caret-color|accent-color|-webkit-text-stroke|text-decoration)/.test(prop)) return 'text';
  if (/^(border|outline|column-rule)/.test(prop)) return 'border';
  return 'fill';
};

/** المعنى من الصبغة: أحمر خطر، أخضر نجاح، أصفر تنبيه أو تقييم، أزرق كان لون الأنمي فصار اللون المختار. */
function meaning(c, kind) {
  const h = hueOf(c); const soft = c.a < 0.3;
  const pair = (name) => (soft && kind !== 'text' ? v(`${name}-soft`) : c.a < 0.95 ? `color-mix(in srgb, ${v(name)} ${Math.round(c.a * 100)}%, transparent)` : v(name));
  if (h >= 335 || h < 18) return kind === 'fill' && c.a >= 0.95 && light(c) < 0.42 ? v('--danger-solid') : pair('--danger');
  if (h < 42) return pair('--warning');
  if (h < 66) return kind !== 'fill' || c.a >= 0.5 ? v('--gold') : v('--warning-soft');
  if (h >= 95 && h < 180) return pair('--success');
  return null;
}
function accent(c, kind) {
  if (kind === 'text') return v(light(c) > 0.5 ? '--accent-text' : '--accent');
  if (c.a >= 0.6) return v(light(c) < 0.32 ? '--accent-press' : '--accent');
  return v(c.a <= 0.24 ? '--accent-soft' : '--accent-line');
}

/** قيمة واحدة إلى رمزها، أو null إن لم تكن لها قاعدة (تبقى وتُعَدّ). */
export function colorToken(c, { kind, gradient = false, ring = false, onPaint = false, press = false, thick = false, dim = false }) {
  const l = light(c); const neutral = isNeutral(c);
  if (kind === 'shadow' && !ring) {
    if (l < 0.35) return c.r || c.g || c.b ? `rgb(0 0 0 / ${alpha(c.a)})` : null; // ظل أسود: مكانه سلّم الظلال
    return neutral ? null : isPurple(c) || (hueOf(c) > 200 && hueOf(c) < 235) ? `rgb(0 0 0 / ${alpha(c.a)})` : meaning(c, 'border');
  }
  if (!neutral) {
    const h = hueOf(c);
    if (isPurple(c) || (h >= 200 && h < 235)) return l < 0.2 && kind === 'fill' ? v(surfaceToken({ r: l * 255, g: l * 255, b: l * 255 })) : accent(c, kind);
    return meaning(c, kind);
  }
  if (kind === 'text') {
    if (l < 0.3 && onPaint && c.a > 0.9 && l > 0.16) return v('--on-paint-2');
    if (l < 0.2 && !(dim && l > 0.1)) return c.a >= 0.9 ? v('--on-paint') : `rgb(10 10 10 / ${alpha(c.a)})`;
    if (onPaint && l < 0.8) return v('--on-paint-2'); // نص ثانوي فوق أبيض
    if (dim && l < 0.45) return v('--veil-4'); // نجمة لم تُملأ: علامة لا نص
    return v(textToken(c.a >= 0.95 ? l : l * c.a + (onPaint ? 0 : 0.04)));
  }
  if (kind === 'border' || ring) {
    if (c.a >= 0.9 && (l < 0.03 || (thick && l < 0.12))) return v('--bg'); // حلقة بلون الصفحة: تقصّ العنصر من خلفيته
    if (l < 0.3) return c.a >= 0.9 ? v('--line-strong') : v(nearest(SHADE, c.a));
    return c.a >= 0.85 ? v(l > 0.85 ? '--paint' : textToken(l)) : c.a <= 0.21 ? v('--line-strong') : v(nearest(VEIL, c.a));
  }
  if (gradient) {
    if (l < 0.3) return c.a >= 0.995 ? v(surfaceToken(c)) : `rgb(var(--ink) / ${alpha(c.a)})`;
    if (l > 0.75) return c.a >= 0.995 ? v('--paint') : `rgb(255 255 255 / ${alpha(c.a)})`;
    return c.a >= 0.995 ? v(textToken(l)) : null;
  }
  if (l < 0.3) {
    const m = Math.max(c.r, c.g, c.b);
    if (c.a >= 0.955) return v(m > 47 ? nearest(VEIL, l) : surfaceToken(c)); // رمادي أفتح من آخر سطح: علامة خاملة (نقطة، مسار مفتاح)
    return m > 14 ? `color-mix(in srgb, ${v(surfaceToken(c))} ${Math.round(c.a * 100)}%, transparent)` : v(nearest(SHADE, c.a)); // سطح شفاف يرفع، وأسود شفاف يعتّم
  }
  if (l > 0.8) return c.a >= 0.6 ? v(press && l < 0.93 ? '--paint-press' : '--paint') : v(nearest(VEIL, c.a));
  return c.a >= 0.9 ? v(textToken(l)) : v(nearest(VEIL, l * c.a));
}

/** ظل أسود ساقط إلى واحد من ثلاثة (أو الصاعد للأوراق السفلية). حلقات الحد والداخلي تبقى بمكانها. */
export function shadowTokens(value) {
  const parts = value.split(/,(?![^(]*\))/);
  let hit = false;
  const next = parts.map((part) => {
    const m = /^(\s*)(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+([\d.]+)(?:px)?(?:\s+(-?[\d.]+)(?:px)?)?\s+(\S.*?)(\s*(?:!important)?\s*)$/.exec(part);
    if (!m) return part;
    const [, lead, , y, blur, spread, color, tail] = m; const c = /^(#|rgba?\()/.test(color) ? parseColor(color) : null;
    if (!c || light(c) > 0.12 || Number(blur) < 4 || Number(spread ?? 0) > 0) return part;
    hit = true;
    return `${lead}var(${Number(y) < 0 ? '--shadow-up' : Number(blur) <= 12 ? '--shadow-1' : Number(blur) <= 32 ? '--shadow-2' : '--shadow-3'})${tail}`;
  });
  if (!hit) return value;
  const seen = new Set(); return next.filter((x) => { const k = x.trim(); if (/^var\(--shadow/.test(k) && seen.has(k)) return false; seen.add(k); return true; }).join(',');
}

// ───────────────────────── المقاسات: خط ووزن وسطر ومسافة وزاوية ─────────────────────────

const SIZE = [['--fs-badge', 11], ['--fs-caption', 12], ['--fs-meta', 13], ['--fs-body', 14], ['--fs-body-lg', 15], ['--fs-title-sm', 17], ['--fs-title', 21], ['--fs-title-lg', 26], ['--fs-display', 32], ['--fs-hero', 42]];
const SPACE = [2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64];
const near = (list, x) => list.reduce((b, k) => (Math.abs(Math.log(k[1] / x)) < Math.abs(Math.log(b[1] / x)) - 1e-9 ? k : b));
/** فوق 47 رقم مصوّر (ترتيب، موسم، عدّاد): رسم لا نص، يبقى بمقاسه. */
// 13.5 كانت سطر المعلومات: إلى 13 لا 14، فالسطر الواحد لا يفقد آخر كلمة فيه
const sizeToken = (px) => (px === 0 || px > 47 ? null : v(px === 13.5 ? '--fs-meta' : near(SIZE, Math.max(px, 11))[0]));
const weightToken = (w) => v(w < 575 ? '--fw-text' : w < 641 ? '--fw-label' : w < 775 ? '--fw-strong' : '--fw-title');
const lineToken = (n) => (n < 1.07 ? null : v(n < 1.29 ? '--lh-tight' : n < 1.44 ? '--lh-title' : n < 1.68 ? '--lh-body' : '--lh-read'));
/** المسافة إلى أقرب درجة. التعادل: أفقيًا للأضيق (لا نص يُقصّ)، ورأسيًا للأوسع (تتنفس). والسالب كموجبه، فيبقى الزوج متطابقًا. */
export function spaceToken(px, vertical = false) {
  const a = Math.abs(px); if (a < 1.5 || a > 66) return null;
  const best = SPACE.reduce((b, k) => { const d = Math.abs(k - a), e = Math.abs(b - a); return d < e || (d === e && vertical) ? k : b; });
  return px < 0 ? `calc(-1 * ${v(`--sp-${best}`)})` : v(`--sp-${best}`);
}
/** `pill`: نصف الارتفاع أو أكثر. `cinema`: ستة في السينما شخصيتها. */
export function radiusToken(px, { height = 0, cinema = false } = {}) {
  if (px === 0) return null;
  if (px >= 90 || (height > 20 && px * 2 >= height - 1)) return v('--r-pill');
  if (cinema && px >= 5 && px <= 7) return v('--r-cinema');
  return v(px <= 5 ? '--r-xs' : px < 10 ? '--r-sm' : px < 14 ? '--r-md' : px < 20 ? '--r-lg' : '--r-xl');
}
const CINEMA = /cinema|\.cn-|\.sw-|season-world/;
const PX = /(?<![\w.-])(-?\d*\.?\d+)px\b/g;
/**
 * مكوّن الزر بنصّ: كبسولة في كل شاشة خارج السينما (المالك والقائد، 31 ديسمبر: «وحّد زوايا الأزرار»). كل محدِّد في القاعدة يجب أن
 * يكون زرًا من القائمة، فلا تتحول بطاقة أو صف إلى كبسولة لأنها شاركت زرًا قاعدته.
 */
const BUTTON = /(\.(btn|vfu__btn|vacct__btn|profile-picker-btn|v7-plus|v7-btn|v7-simple-btn|v7-transfer-install|v7-export|v7-front|v7-rear|addon-button|an-btn|an-src-btn|an-pick-best|aw-play|aw-play--soon|sec-card__btn|sp-cta|mw-cta|mw-quick-btn|mw-selbtn|read-cta|load-more|rd-tl-retry|rd-tl-btn|ss-more-btn|tg-action|majlis-sheet-go|majlis-members-toggle|pp-retry|pp-url__go|pl-go|wl-cta|vs-pill-btn|cn-btn--block|dl-act|empty-act|text-btn--solid)(:not\([^)]*\)|:is\([^)]*\)|\[[^\]]*\])*|\.(profile-edit-actions|profile-crop-actions|profile-editor-v2__footer) button)$/;
const isButton = (sel, file) => !(CINEMA.test(file) || /cinema|\.sw-/.test(sel)) && splitSelectors(sel).every((x) => BUTTON.test(x.trim()) && (!/\.cn-/.test(x) || /data-unified/.test(x)));
const splitSelectors = (sel) => { const out = []; let depth = 0, from = 0; for (let i = 0; i < sel.length; i += 1) { if (sel[i] === '(') depth += 1; else if (sel[i] === ')') depth -= 1; else if (sel[i] === ',' && !depth) { out.push(sel.slice(from, i)); from = i + 1; } } out.push(sel.slice(from)); return out; };

/** مقاس في تصريح واحد. `rule`: بقية تصريحات القاعدة نفسها (الارتفاع، الاتجاه). */
export function scaleValue(d, value, rule, file) {
  const px = (text, fn) => (/calc\(|env\(|clamp\(|max\(|min\(/.test(text) && !/^font/.test(d.prop) ? text : text.replace(PX, (m, n) => fn(parseFloat(n)) ?? m));
  if (/calc\(|env\(/.test(value) && !/^(font|padding|margin|gap|row-gap|column-gap)/.test(d.prop)) return value; // حساب مرتبط بمقاسات أخرى: لا يُغيَّر طرف وحده
  if (d.prop === 'font-size') return /cqw|vw|vh|vmin|min\(|max\(|clamp/.test(value) ? px(value, sizeToken) : /^\s*0?\.75rem/.test(value) ? value.replace(/0?\.75rem/, v('--fs-caption')) : px(value, sizeToken);
  if (d.prop === 'font') return value.replace(/(?<![\w-])(\d{3}|bold)(?=\s)/, (m) => weightToken(m === 'bold' ? 700 : Number(m))).replace(/([\d.]+)px(\s*\/\s*)([\d.]+)(?![\d.]*px)/, (m, n, sl, l) => `${sizeToken(parseFloat(n)) ?? `${n}px`}${sl}${lineToken(parseFloat(l)) ?? l}`).replace(/(^|\s)([\d.]+)px(?=[\s/])/, (m, a, n) => `${a}${sizeToken(parseFloat(n)) ?? `${n}px`}`);
  if (d.prop === 'font-weight') return value.replace(/\b(\d{3}|bold)\b/, (m) => weightToken(m === 'bold' ? 700 : Number(m)));
  if (d.prop === 'line-height') return /px|%|em|var/.test(value) ? value : value.replace(/[\d.]+/, (m) => lineToken(parseFloat(m)) ?? m);
  if (d.prop === 'letter-spacing') return value.replace(/^(\s*)-?0?\.?\d*\.?\d+px/, (m, a) => (Math.abs(parseFloat(m)) <= 0.7 ? `${a}0` : m)); // تباعد يفك وصل العربي ولا يُرى في اللاتيني
  if (DOCK.test(d.sel)) return value;
  if (/radius$/.test(d.prop) && /\d\s*\/|\/\s*\d/.test(value)) return value; // زاوية بيضاوية محسوبة مع scale (dock): ليست درجة
  if (d.prop === 'border-radius' && isButton(d.sel, file) && !/50%|^\s*0/.test(value)) return value.replace(/^(\s*)[^!]*?(\s*(?:!important)?\s*)$/, `$1${v('--r-pill')}$2`);
  if (/^--/.test(d.prop) && /-r$/.test(d.prop) && /^\s*2[2-9]px\s*$/.test(value)) return ` ${v('--r-pill')}`; // زاوية زر البنر: نصف ارتفاعه
  if (/^border(-\w+){0,2}-radius$/.test(d.prop) || /^--[\w-]*(-r|radius)(-\w+)?$/.test(d.prop)) {
    const h = Math.max(...['height', ...(/input|field|area|box|bubble|msg|card|row|item|compos/.test(d.sel) ? [] : ['min-height']), 'width'].map((k) => { const m = /^\s*([\d.]+)px/.exec(rule.get(k) ?? ''); return m && (k !== 'width' || rule.get('height') === rule.get('width')) ? parseFloat(m[1]) : 0; }));
    return px(value, (n) => radiusToken(n, { height: h, cinema: CINEMA.test(file) || CINEMA.test(d.sel) }));
  }
  if (/^--[\w-]*(-g|gutter|gap|-pad|-row)$/.test(d.prop)) return px(value, (n) => spaceToken(n));
  const fixed = /^\s*[\d.]+px/.test(rule.get('height') ?? '');
  if (/^(padding|margin)(-|$)/.test(d.prop)) {
    const side = d.prop.replace(/^(padding|margin)-?/, '');
    if (side) { const vertical = /^(top|bottom|block)/.test(side) && !fixed; return px(value, (n) => spaceToken(n, vertical)); }
    const bang = /\s*!important\s*$/.exec(value)?.[0] ?? ''; const lead = /^\s*/.exec(value)[0]; const parts = value.slice(lead.length, value.length - bang.length).trim().split(/\s+(?![^(]*\))/);
    if (parts.length > 4 || /\/\*/.test(value)) return value;
    return lead + parts.map((part, i) => px(part, (n) => spaceToken(n, !fixed && (parts.length === 1 ? false : i % 2 === 0)))).join(' ') + bang;
  }
  if (/^(gap|row-gap|column-gap)$/.test(d.prop)) {
    const column = /column/.test(rule.get('flex-direction') ?? rule.get('flex-flow') ?? '') || (/grid/.test(rule.get('display') ?? '') && !/columns|flow/.test([...rule.keys()].join(' ')));
    const lead = /^\s*/.exec(value)[0]; const parts = value.slice(lead.length).split(/\s+(?![^(]*\))/);
    return lead + parts.map((part, i) => px(part, (n) => spaceToken(n, d.prop === 'row-gap' || (d.prop === 'gap' && (parts.length > 1 ? i === 0 : column))))).join(' ');
  }
  return value;
}

// ───────────────────────── الرموز المملوكة ─────────────────────────

const OWNED = new Set([...readFileSync(join(WEB, TOKENS), 'utf8').matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((m) => m[1]));
/** أسماء قديمة لرموز موجودة: تُكتب باسمها الواحد. */
const RENAME = {
  '--surface': '--surface-1', '--surface2': '--surface-2', '--surface3': '--surface-3', '--line2': '--line-strong', '--line-soft': '--line',
  '--text': '--text-1', '--text-dim': '--text-3', '--muted': '--text-3', '--muted2': '--text-4', '--purple': '--accent', '--purple2': '--accent-press', '--purpleSoft': '--accent-text', '--good': '--success', '--shadow': '--shadow-3',
};
/** لوحة تحت محدِّد خاص لكن معناها «كل النص أكبر هنا»: قيمها من السلّم نفسه بأرقامها. */
const PALETTE_SCOPE = /^(:root|html|\.v35|\.pwa-player|\.v35\.pe\b.*|html\[data-section='\w+'\])$|data-(section|home|tone)=|^\.v35 \.an-pick$|^\.v35, \.v35 \[data-tone\]/;

/** نص ثانوي داخل بطاقة بيضاء: لون الأب في قاعدة أخرى، فيُعرف من المحدِّد. */
const PAINT_CHILD = /--primary\b.*\bsmall|is-(on|picked) small|ms-tile--live \.ms-tile-line/;

/** الشريط السفلي معتمد، ومقاساته محسوبة مع حركته في dock.js (خانات، كبسولة تنكمش): لا تُلمس مسافاته ولا زواياه. */
const DOCK = /\.(dock|dock-[\w-]+|cap-[\w-]+|nav-pill|sec-opt[\w-]*)\b/;
const exempt = (file, d, value) => EXEMPT.find((x) => x.file.test(file) && !x.js && (!x.sel || x.sel.test(d.sel)) && (!x.prop || x.prop.test(d.prop)) && (!x.value || x.value.test(value)));

/** ما يُحوَّل في ملف CSS واحد. حتمي وثابت: transform(transform(x)) = transform(x). */
export function transformCss(css, file) {
  for (let i = 0; i < 5; i += 1) { const next = pass(css, file); if (next === css) break; css = next; }
  return css;
}
function pass(css, file) {
  const edits = []; const all = declarations(css);
  const paints = new Set(); // القواعد التي صارت خلفيتها اللون المختار: نصها --on-accent لا أبيض فوق أبيض
  const whites = new Set();
  const rules = new Map(); for (const d of all) { if (!rules.has(d.rule)) rules.set(d.rule, new Map()); rules.get(d.rule).set(d.prop, css.slice(d.start, d.end)); }
  const convert = (d) => {
    const value = css.slice(d.start, d.end); const kind0 = kindOf(d.prop, value);
    let depth = []; let out = ''; let last = 0;
    for (const m of value.matchAll(COLOR)) {
      const c = parseColor(m[0]); if (!c) continue;
      const before = value.slice(0, m.index).replace(/\/\*[\s\S]*?\*\//g, '');
      if (/\/\*(?!.*\*\/)/s.test(value.slice(0, m.index))) continue;
      const open = []; for (const t of before.matchAll(/([\w-]*)\(|\)/g)) t[0] === ')' ? open.pop() : open.push(t[1]);
      const gradient = open.some((f) => /gradient$/.test(f));
      const layer = before.split(/,(?![^(]*\))/).at(-1);
      const ring = kind0 === 'shadow' && d.prop !== 'text-shadow' && !open.includes('drop-shadow') && /^\s*(inset\s+)?0(px)?\s+0(px)?\s+0(px)?\s+[\d.]+px\s*$/.test(layer);
      const next = colorToken(c, { kind: kind0, gradient, ring, onPaint: whites.has(d.rule) || PAINT_CHILD.test(d.sel), dim: /star/.test(d.sel), press: /:(hover|active)/.test(d.sel), thick: /(^|\s)([2-9]|\d\d)(\.\d+)?px\b/.test(layer) });
      if (next === null || next === m[0]) continue;
      if (next === `var(${d.prop})`) continue; // لا يشير الرمز إلى نفسه
      out += value.slice(last, m.index) + next; last = m.index + m[0].length;
    }
    out += value.slice(last);
    return out;
  };
  for (const d of all) {
    if (/^@(font-face|property)/.test(d.sel)) continue;
    const value = css.slice(d.start, d.end);
    if (exempt(file, d, value)) continue;
    const owned = OWNED.has(d.prop) || RENAME[d.prop] || /^(accent-color|caret-color)$/.test(d.prop);
    if (owned && PALETTE_SCOPE.test(d.sel)) {
      // لوحة ثانية للرموز نفسها: تُحذف، والمصدر tokens.css. ما يقرأ لون الملف الشخصي (--pf-) أو يرث يبقى
      if (!/--pf-|inherit/.test(value) || RENAME[d.prop]) { edits.push({ remove: true, from: d.from, end: d.end }); continue; }
    }
    if (/^background(-color)?$/.test(d.prop)) {
      const c = [...value.matchAll(COLOR)].map((m) => parseColor(m[0])).filter(Boolean);
      if (/^\s*var\(--(accent|brand|purple|v7-accent|pp-accent)\b/.test(value)) paints.add(d.rule);
      if (/^\s*var\(--paint\)/.test(value)) whites.add(d.rule);
      if (!/gradient/.test(value) && c.length === 1 && c[0].a >= 0.6) { if (!isNeutral(c[0]) && (isPurple(c[0]) || (hueOf(c[0]) >= 200 && hueOf(c[0]) < 235)) && light(c[0]) > 0.2) paints.add(d.rule); else if (light(c[0]) > 0.8) whites.add(d.rule); }
      if (/gradient/.test(value) && c.length && c.every((x) => !isNeutral(x) && isPurple(x) && x.a > 0.9 && light(x) > 0.2)) paints.add(d.rule);
    }
  }
  for (const d of all) {
    if (/^@(font-face|property)/.test(d.sel) || edits.some((e) => e.from === d.from)) continue;
    const value = css.slice(d.start, d.end); if (exempt(file, d, value)) continue;
    // `font: 700 14px/1 inherit` باطل في CSS فكان يُهمل، ومع var() يصير font: unset: يُكتب مفصّلًا كما قُصد
    const short = d.prop === 'font' && /^\s*(\S+)\s+(\S+?)(?:\/(\S+))?\s+inherit\s*$/.exec(value);
    if (short) { edits.push({ from: d.from, end: d.end, text: `font-weight: ${short[1]}; font-size: ${short[2]}${short[3] ? `; line-height: ${short[3]}` : ''}` }); continue; }
    let next = convert(d);
    if (d.prop === 'box-shadow') next = shadowTokens(next);
    if (!/^@keyframes/.test(d.at) && !(OWNED.has(d.prop) && /^--/.test(d.prop))) next = scaleValue(d, next, rules.get(d.rule), file);
    if (d.prop === 'color' && paints.has(d.rule)) next = next.replace(/^(\s*)var\(--(text-1|on-paint)\)/, '$1var(--on-accent)');
    // الرمز المعروف لا يحتاج احتياطًا مكتوبًا بيده، والاسم القديم يصير اسمه الواحد
    next = next.replace(/var\(\s*(--[\w-]+)/g, (m, n) => (RENAME[n] ? `var(${RENAME[n]}` : m));
    next = next.replace(/var\((--[\w-]+)\s*,\s*(?:#[0-9a-fA-F]{3,8}|rgba?\([^()]*\)|var\(--[\w-]+\)|[\d.]+px)\s*\)/g, (m, n) => (OWNED.has(n) ? `var(${n})` : m));
    if (next !== value) edits.push({ from: d.start, end: d.end, text: next });
  }
  edits.sort((a, b) => b.from - a.from);
  let out = css;
  for (const e of edits) {
    if (!e.remove) { out = out.slice(0, e.from) + e.text + out.slice(e.end); continue; }
    // يُحذف التصريح وفاصلته وسطره الفارغ وتعليقه الذي على السطر نفسه
    let a = e.from; let b = e.end; if (out[b] === ';') b += 1;
    const rest = /^[ \t]*(\/\*[^\n]*?\*\/)?[ \t]*(?=\n)/.exec(out.slice(b)); const line = /(\n[ \t]*)$/.exec(out.slice(0, a));
    if (rest && line) { a -= line[1].length; b += rest[0].length; }
    else if (out[b] === ' ') b += 1;
    out = out.slice(0, a) + out.slice(b);
  }
  return dropEmpty(out);
}
/** قاعدة لم يبق فيها شيء (لوحة قسم كاملة) تُحذف. ما كان فارغًا قبلنا يبقى لصاحبه. */
function dropEmpty(css) {
  return css.replace(/(^|\n)([^\n{}@/]*(?:,\n[^\n{}@/]*)*)\{\s*\}(?=\n)/g, (m, nl, sel) => (PALETTE_SCOPE.test(sel.replace(/\s+/g, ' ').split(',')[0].trim()) ? '' : m));
}

// ───────────────────────── القياس ─────────────────────────

export function webFiles(ext) {
  const out = [];
  const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); const r = relative(WEB, p); if (SKIP_DIR.test(r)) continue; if (e.isDirectory()) walk(p); else if (r.endsWith(ext) && !/\.test\.js$/.test(r)) out.push(r); } };
  walk(WEB); return out.sort();
}
const isExemptLine = (file, line) => JS_EXEMPT.find((x) => x.file.test(file) && x.line.test(line));
export const JS_EXEMPT = [
  { file: /^v35\/appearance\.js$/, line: /\{ id: '\w+', name: '[^']+', hex:/, why: 'ألوان يختارها المستخدم بنفسه من المظهر' },
  { file: /^v35\/profile-(color|color-picker|theme)\.js$|^lib\/silk-palette\.js$/, line: /./, why: 'لون الملف الشخصي يختاره صاحبه' },
];

export function measure() {
  const colors = new Map(); const purple = []; const surfaces = new Map();
  const scales = { size: new Map(), weight: new Map(), radius: new Map(), space: new Map() };
  const note = (k, x, at) => { if (!scales[k].has(x)) scales[k].set(x, []); scales[k].get(x).push(at); };
  for (const file of webFiles('.css')) {
    const css = readFileSync(join(WEB, file), 'utf8');
    for (const d of declarations(css)) {
      const value = css.slice(d.start, d.end).replace(/\/\*[\s\S]*?\*\//g, ''); if (/^@(font-face|property)/.test(d.sel) || exempt(file, d, value)) continue;
      if (!/^@keyframes/.test(d.at) && file !== TOKENS) {
        const at = `${file}:${css.slice(0, d.start).split('\n').length}`; const plain = value.replace(/(calc|env|clamp|max|min)\((?:[^()]|\([^()]*(?:\([^()]*\))?[^()]*\))*\)/g, '');
        if (/^font(-size)?$/.test(d.prop)) for (const m of value.matchAll(PX)) if (Number(m[1]) && Number(m[1]) <= 47) note('size', m[0], at);
        if (d.prop === 'font-weight' || d.prop === 'font') for (const m of value.matchAll(/(?<![\w.-])\d{3}(?![\w.%])/g)) note('weight', m[0], at);
        if (/radius$/.test(d.prop) && !DOCK.test(d.sel) && !/\d\s*\/|\/\s*\d/.test(value)) for (const m of plain.matchAll(PX)) if (Number(m[1])) note('radius', m[0], at);
        if (/^(padding|margin|gap|row-gap|column-gap)/.test(d.prop) && !DOCK.test(d.sel)) for (const m of plain.matchAll(PX)) if (spaceToken(Number(m[1]))) note('space', m[0], at);
      }
      for (const m of value.matchAll(COLOR)) {
        const c = parseColor(m[0]); if (!c) continue; const line = css.slice(0, d.start).split('\n').length; const at = `${file}:${line}`;
        if (isPurple(c)) purple.push([m[0], at]);
        if (c.r + c.g + c.b === 0 && /shadow|filter/.test(d.prop)) continue; // ظل أسود: يُعَدّ مع الظلال
        if (/^rgba?\(\s*255[\s,]+255[\s,]+255/.test(m[0]) && /gradient/.test(value)) continue; // لمعة في تدرّج
        const k = m[0].toLowerCase().replace(/\s+/g, ''); if (!colors.has(k)) colors.set(k, []); colors.get(k).push(`${at} ${d.prop}`);
        if (/^background/.test(d.prop) && light(c) < 0.3 && c.a > 0.9) surfaces.set(k, [...(surfaces.get(k) ?? []), at]);
      }
    }
  }
  for (const file of [...webFiles('.js'), ...webFiles('.svg'), 'index.html']) {
    const lines = readFileSync(join(WEB, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/(^|\s)\/\/.*$/, '');
      for (const m of code.matchAll(/#[0-9a-fA-F]{3,8}(?![\w-])|rgba?\([^()]*\)/g)) { const c = parseColor(m[0]); if (!c || /^#\d+$/.test(m[0]) && m[0].length === 4 || !isPurple(c) || isExemptLine(file, line)) continue; purple.push([m[0], `${file}:${i + 1}`]); }
    });
  }
  return { colors, purple, surfaces, scales, counts: { sizes: scales.size.size, weights: scales.weight.size, radii: scales.radius.size, spaces: scales.space.size, colorsDistinct: colors.size, colorsUses: [...colors.values()].reduce((n, l) => n + l.length, 0), surfaces: surfaces.size, purple: purple.length } };
}

// ───────────────────────── أيقونات من مصدر واحد ─────────────────────────

/** رسم SVG خارج v35/icons.js، وسبب بقائه: شعار أو رسم يتحرك، لا رمز. لا يُضاف رمز: أضفه إلى docs/brand/icons ثم unify.py --write. */
export const DRAWN = [
  { file: 'v35/icons.js', why: 'العائلة نفسها' },
  { file: 'lib/engine-marks.js', why: 'شعارات محركات الإضافات' },
  { file: 'v35/addons-hub.js', why: 'إطار الشعارات نفسها', max: 1 },
  { file: 'screens/welcome.js', why: 'كلمة VANTARA', max: 1 },
  { file: 'v35/markup.js', why: 'كلمة VANTARA', max: 1 },
  { file: 'v35/moment/card.js', why: 'علامة «اللحظة»: مثلث يمتلئ مع الوقت', max: 1 },
  { file: 'desktop/overlay.js', why: 'زر يتحول من تشغيل إلى إيقاف', max: 1 },
  { file: 'v35/work-looks.js', why: 'خط متقطع يتمدد، لا رمز', max: 1 },
  { file: 'v35/settings/rights-page.js', why: 'شعارات الخدمات لأصحابها في «الحقوق والتراخيص» (Simple Icons)، ليست رموز فانتارا', max: 1 },
  { file: 'v35/latest-hub.js', why: 'سهم «الكل» في رئيسية المانجا على الجوال: مقفلة بأمر المالك', max: 1 },
];
export function drawnOutside() {
  const hits = [];
  for (const file of webFiles('.js')) {
    const code = readFileSync(join(WEB, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const n = (code.match(/<svg [^>]*viewBox/g) ?? []).length + (code.match(/createElementNS\([^)]*,\s*['"]path['"]\)/g) ?? []).length;
    const ok = DRAWN.find((x) => x.file === file); if (n > (ok ? ok.max ?? Infinity : 0)) hits.push(`${file}: ${n}`);
  }
  return hits;
}

// ───────────────────────── لا بنفسجي، في كل ما يُشحن ─────────────────────────

/** أمر المالك (31 ديسمبر 2026): «احذف اللون البنفسجي… أي لون بنفسجي». الويب وويندوز وKotlin وموارد أندرويد، والصور نفسها. */
const SHIPPED = ['apps/web', 'apps/desktop', 'apps/web-closed', 'android/app/src/main', 'android/app/src/debug', 'services/sync-worker/src', 'packages'];
const NOT_SHIPPED = /(^|\/)(node_modules|test|tests|test-support|fixtures|dist|build)(\/|$)|\.test\.|\.md$|-lock\./;
const TEXT_FILE = /\.(css|js|mjs|cjs|ts|html|svg|xml|kt|java|json|webmanifest)$/;
const IMAGE_FILE = /\.(png|webp|jpe?g|gif|avif|ico)$/i;
const IMAGES = join(ROOT, 'tools/agent/shipped-images.json');
/** بنفسجي بعيارين: صبغة 245 إلى 310 بتشبع فوق 12%، أو رمادي مائل إليها بأربع درجات فأكثر في CSS وJS (isPurple). */
export const isPurpleTone = (c) => { const mx = Math.max(c.r, c.g, c.b), d = chroma(c), h = hueOf(c); return d >= 4 && h >= 245 && h <= 310 && d / mx > 0.12; };
const okText = [
  { file: /apps\/web\/v35\/appearance\.js$/, line: /\{ id: '(manga|orchid|lavender|indigo)', name: '[^']+', hex:/, why: 'لون يختاره الشخص بنفسه من قائمة المظهر' },
  { file: /apps\/web\/v35\/profile\.css$/, line: /\.pc-hue \{/, why: 'شريط الطيف في منتقي الألوان: الطيف هو المحتوى' },
];
function shippedFiles(pattern) {
  const out = []; const walk = (dir) => { if (!existsSync(dir)) return; for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); const r = relative(ROOT, p).replaceAll('\\', '/'); if (NOT_SHIPPED.test(r)) continue; if (e.isDirectory()) walk(p); else if (pattern.test(r)) out.push(r); } };
  for (const d of SHIPPED) walk(join(ROOT, d)); return out.sort();
}
/** كل لون بنفسجي مكتوب في ملف يُشحن: hex وrgb وhsl وoklch و0xAARRGGBB، والاحتياط داخل var() منها. */
export function purpleText(files = shippedFiles(TEXT_FILE)) {
  const hits = [];
  for (const file of files) {
    const lines = readFileSync(join(ROOT, file), 'utf8').split('\n'); const xml = /\.xml$/.test(file);
    lines.forEach((line, i) => {
      if (line.length > 20000) return; // سطر بيانات مضغوطة
      if (okText.some((x) => x.file.test(file) && x.line.test(line))) return;
      const add = (text, c) => { if (c && isPurpleTone(c)) hits.push(`${file}:${i + 1} ${text}`); };
      for (const m of line.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g)) {
        if (/^\d{3,4}$/.test(m[1]) && !/(['"`]|:\s?)$/.test(line.slice(0, m.index))) continue; // رقم طلب (#323)
        add(m[0], parseColor(xml && m[1].length === 8 ? `#${m[1].slice(2)}` : m[0]));
      }
      for (const m of line.matchAll(/\b0x([0-9a-fA-F]{2})?([0-9a-fA-F]{6})\b/g)) if (/\.(kt|java)$/.test(file)) add(m[0], parseColor(`#${m[2]}`));
      for (const m of line.matchAll(/rgba?\([^()]*\)/g)) add(m[0], parseColor(m[0]));
      for (const m of line.matchAll(/hsla?\(\s*([^()\s,]+(?:\([^)]*\))?)[\s,]+([\d.]+)%/g)) { const h = parseFloat(m[1]); if (Number(m[2]) > 12 && (/^var/.test(m[1]) || (h >= 245 && h <= 310))) hits.push(`${file}:${i + 1} ${m[0]}…`); }
      for (const m of line.matchAll(/oklch\(\s*[\d.]+%?\s+([\d.]+)\s+([\d.]+)/g)) if (Number(m[1]) > 0.03 && Number(m[2]) >= 285 && Number(m[2]) <= 330) hits.push(`${file}:${i + 1} ${m[0]}…`);
      if (/^\s*--(hue|h):\s*(24[5-9]|2[5-9]\d|30\d|310)\b/.test(line)) hits.push(`${file}:${i + 1} ${line.trim()}`);
    });
  }
  return hits;
}
/**
 * الصور المشحونة: قائمة ببصمة كل صورة وحصة البنفسجي في بكسلاتها (تقيسها tools/agent/purple-pixels.py وتكتبها). صورة جديدة
 * أو متغيرة بلا قياس تُفشل الحارس. الأعمال (demo) تُقاس وتُستثنى: أغلفة، لا واجهة.
 */
export function purpleImages(max = 0.02) {
  const known = JSON.parse(readFileSync(IMAGES, 'utf8')); const bad = [];
  for (const file of shippedFiles(IMAGE_FILE)) {
    const sha = createHash('sha256').update(readFileSync(join(ROOT, file))).digest('hex').slice(0, 16); const k = known[file];
    if (!k || k.sha !== sha) bad.push(`${file}: لم تُقس (python3 tools/agent/purple-pixels.py --write)`);
    else if (k.purple > max && !/^apps\/web\/v35\/demo\//.test(file)) bad.push(`${file}: ${Math.round(k.purple * 100)}% بنفسجي`);
  }
  return bad;
}

const LABEL = { sizes: 'مقاسات خط خارج السلّم', weights: 'أوزان خط بأرقامها', radii: 'زوايا خارج السلّم', spaces: 'مسافات خارج السلّم', colorsDistinct: 'ألوان ثابتة مختلفة', colorsUses: 'استعمالاتها', surfaces: 'خلفيات داكنة مكتوبة بيدها', purple: 'بنفسجي' };
export function check() {
  const { counts } = measure(); const budget = existsSync(BUDGET) ? JSON.parse(readFileSync(BUDGET, 'utf8')) : {};
  return { counts, budget, over: Object.keys(counts).filter((k) => counts[k] > (budget[k] ?? 0)) };
}
export function fix(files = webFiles('.css')) {
  const changed = [];
  for (const file of files) { if (file === TOKENS) continue; const p = join(WEB, file); const css = readFileSync(p, 'utf8'); const next = transformCss(css, file); if (next !== css) { writeFileSync(p, next); changed.push(file); } }
  return changed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd = 'report', ...rest] = process.argv.slice(2);
  if (cmd === '--fix') {
    const changed = fix(rest.length ? rest.map((f) => relative(WEB, resolve(f))) : undefined);
    const { counts, budget } = check();
    // الميزانية تنقص وحدها ولا تزيد
    const next = Object.fromEntries(Object.entries(counts).map(([k, n]) => [k, Math.min(n, budget[k] ?? n)]));
    writeFileSync(BUDGET, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`تحوّل ${changed.length} ملفًا`, counts);
  } else if (cmd === 'purple') {
    const hits = [...purpleText(), ...purpleImages()]; for (const h of hits) console.log(h); console.log(`بنفسجي: ${hits.length}`); if (hits.length) process.exit(1);
  } else if (cmd === '--check') {
    const { counts, budget, over } = check();
    for (const k of over) console.error(`${LABEL[k]}: ${counts[k]} والميزانية ${budget[k] ?? 0}. القيمة من رمز في apps/web/${TOKENS}: شغّل node tools/agent/design-language.mjs --fix`);
    if (over.length) process.exit(1);
    console.log('لغة التصميم ضمن الميزانية', counts);
  } else {
    const m = measure(); for (const [k, n] of Object.entries(m.counts)) console.log(`${LABEL[k]}: ${n}`);
    if (rest.includes('--list')) { for (const [k, l] of [...m.colors].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(l.length).padStart(4)}  ${k}  ${l.slice(0, 5).join(' | ')}`); for (const [k, map] of Object.entries(m.scales)) { console.log(`${k}:`); for (const [x, l] of [...map].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(l.length).padStart(4)}  ${x}  ${l.slice(0, 5).join(' | ')}`); } console.log('بنفسجي:'); for (const [c, at] of m.purple) console.log(`  ${c} ${at}`); }
  }
}
