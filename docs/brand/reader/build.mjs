// القارئ 02 (قيد المراجعة): الترويسة والأسفل من الكود الحقيقي وبـCSS التطبيق نفسه بلا تعديل.
// المتغير الوحيد: الأوراق (البطاقات) بشكل محسّن، بنفس محتواها وترتيبها وسلوكها في reader.js.
// التشغيل: node docs/brand/reader/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const { glyph, iconButton } = await import('../../../apps/web/v35/icons.js');
const art = JSON.parse(readFileSync(new URL('./art.json', import.meta.url))).data.Page.media;
const PAGES = [art[1].coverImage.extraLarge, art[1].bannerImage, art[0].coverImage.extraLarge, art[3].coverImage.extraLarge, art[2].coverImage.extraLarge];

const top = `<header class="rd-top">${iconButton('back', 'رجوع', { act: 'exit' })}
  <button class="rd-titles rd-titles--chapters" type="button"><strong dir="auto">Solo Leveling</strong><span dir="auto">الفصل 120</span></button>
  <button class="rd-tl-btn" type="button" aria-pressed="false">${glyph('translateAr', { size: 20 })}<span>ترجمة</span></button>
  ${iconButton('camera', 'فريم', { act: 'frame', cls: 'icon-btn rd-camera' })}${iconButton('more', 'خيارات', { act: 'menu' })}</header>`;
const bottom = `<footer class="rd-bottom">${iconButton('skipPrev', 'الفصل السابق', { cls: 'icon-btn rd-prev' })}
  <div class="rd-progress"><span>12 / 38</span><div class="progress-bar rd-scrub" role="slider"><i style="width:31%"></i><b class="rd-knob" style="inset-inline-start:31%"></b></div></div>
  ${iconButton('skipNext', 'الفصل التالي', { cls: 'icon-btn rd-next' })}</footer>`;

// ── الأوراق بنفس عناصر reader.js ──
const item = (icon, label, { pressed, trail } = {}) => `<button class="sheet-item">${glyph(icon)}<span>${label}</span>${trail ? `<span class="value" style="margin-inline-start:auto;color:var(--text-3);font-size:var(--fs-meta)">${trail}</span>` : ''}${pressed ? `<span class="trail">${glyph('check', { size: 20 })}</span>` : ''}</button>`;
const seg = (label, opts, v) => `<div class="rd-setting"><div class="rd-setting-label">${label}</div><div class="rd-seg" role="radiogroup">${opts.map(([k, t, i]) => `<button class="rd-seg-item" role="radio" aria-checked="${k === v}">${i ? glyph(i, { size: 20 }) : ''}<span>${t}</span></button>`).join('')}</div></div>`;
const tog = (label, hint, on) => `<label class="rd-switch-row"><div><span>${label}</span><small>${hint}</small></div><input type="checkbox" class="switch-input" role="switch"${on ? ' checked' : ''}></label>`;

const NAMES = ['البوابة الحمراء', 'الصياد الأخير', 'نهاية الصمت', 'ظل الملك', 'العودة', 'مستوى جديد', 'الاختبار', 'الوعد'];
const chapters = `<div class="rd-chapter-sheet"><div class="rd-chapter-sheet__head"><h3>الفصول</h3><span>201</span></div><div class="rd-chapter-sheet__list">${
  [123, 122, 121, 120, 119, 118, 117, 116].map((n, i) => `<button class="rd-chapter-choice${n === 120 ? ' is-current' : ''}${n < 120 ? ' is-read' : ''}"><span class="rd-chapter-choice__number">الفصل ${n}</span>${n < 120 ? `<span class="rd-chapter-read">${glyph('check', { size: 16 })}</span>` : ''}${[121, 120, 119].includes(n) ? `<span class="rd-chapter-local">${glyph('downloaded', { size: 16 })}</span>` : ''}<span class="rd-chapter-choice__title">${NAMES[i]}</span></button>`).join('')}</div></div>`;
const menu = `<h3 style="margin-bottom:6px">الفصل 120</h3>${item('sliders', 'إعدادات القارئ')}${item('info', 'معلومات الفصل')}${item('translateAr', 'الترجمة العربية')}${item('layers', 'المصدر')}${item('share', 'رشّح هذا الفصل')}${item('users', 'اقرأ مع أصدقائك')}${item('flag', 'بلّغ عن مشكلة')}`;
const settings = `<h3>إعدادات القارئ</h3>${seg('طريقة القراءة', [['v', 'تمرير عمودي', 'scroll'], ['p', 'صفحة صفحة', 'pages']], 'v')}${seg('المسافة بين الصفحات', [[0, 'بلا'], [8, 'صغيرة'], [24, 'كبيرة']], 0)}${tog('التكبير بلمستين', 'لمستان سريعتان تكبّران الصفحة', true)}${tog('التكبير بإصبعين', 'افتح إصبعيك على الصفحة لتكبيرها', true)}${seg('تجهيز الفصل التالي', [['s', 'ذكي'], ['w', 'Wi‑Fi فقط'], ['a', 'دائمًا'], ['n', 'أوقف']], 's')}<p class="rd-setting-hint">الذكي يجهّز الفصل كاملًا على Wi‑Fi، وقائمة صفحاته فقط على بيانات الجوال أو مع توفير البيانات.</p>`;
const translate = `<h3>الترجمة العربية</h3>${item('spark', 'ذكية', { pressed: true, trail: 'الأدق، تاخذ ثواني أكثر' })}${item('flame', 'سريعة', { trail: 'أسرع، وأحيانًا تغلط' })}${item('eye', 'اعرض الأصل')}`;
const source = `<h3>المصدر</h3><p style="margin-bottom:8px">نفس الفصل عند مصادر ثانية. التبديل يكمّل من نفس الصفحة.</p>${item('layers', 'Asura', { pressed: true })}${item('layers', 'Team X')}${item('layers', 'Flame')}`;
const info = `<h3>الفصل 120</h3><div class="info-grid" style="margin-top:12px">${[['العمل', 'Solo Leveling'], ['المصدر', 'Asura'], ['الصفحات', '38'], ['المترجم', 'فريق الترجمة'], ['تاريخ الرفع', '2026/12/01'], ['حالتك', 'غير مقروء']].map(([k, v]) => `<div><small>${k}</small><b dir="auto">${v}</b></div>`).join('')}</div>`;

const pages = `<div class="pgs">${[0, 1, 2, 3, 4].map((i) => `<img src="${PAGES[i]}" alt="">`).join('')}</div>`;
const frame = (sheetHtml, improved, kind = 'phone') => `<div class="frm ${kind}"><div class="v35 rd rd--chrome${improved ? ' vx' : ''}">${pages}${top}${bottom}${sheetHtml ? `<div class="sheet-backdrop show"><div class="sheet${sheetHtml === chapters ? ' rd-chapter-sheet-host' : ''}">${improved ? '<i class="vx-grip"></i>' : '<div class="sheet-handle"></div>'}${sheetHtml}</div></div>` : ''}</div></div>`;

const SHEETS = [['الفصول', chapters], ['⋮ خيارات الفصل', menu], ['إعدادات القارئ', settings], ['الترجمة العربية', translate], ['المصدر', source], ['معلومات الفصل', info]];
const pair = (t, s) => `<section class="pair"><h2>${t}</h2><div class="two"><figure><figcaption>الحالي</figcaption>${frame(s, false)}</figure><figure><figcaption>المحسّن</figcaption>${frame(s, true)}</figure></div></section>`;

const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — القارئ</title>
<link rel="stylesheet" href="../../../apps/web/v35/core.css"><link rel="stylesheet" href="../../../apps/web/v35/reader.css">
<style>${readFileSync(new URL('./reader2.css', import.meta.url), 'utf8')}</style></head><body><main class="doc">
<h1>القارئ: نموذج 02 <em class="st">قيد المراجعة</em></h1>
<p>الترويسة والأسفل كما في التطبيق بالضبط، من كود reader.js وCSS التطبيق نفسه بلا تعديل. التحسين في الأوراق فقط، بنفس محتواها وترتيبها وسلوكها. الانتقال إلى الفصل التالي يبقى تلقائيًا مع التمرير كما هو.</p>
<section class="pair"><h2>القراءة والأدوات ظاهرة (بلا تغيير)</h2><div class="two"><figure><figcaption>كما هو</figcaption>${frame('', false)}</figure></div></section>
${SHEETS.map(([t, s]) => pair(t, s)).join('')}
<section class="pair"><h2>الكمبيوتر: الورقة نافذة في الوسط كما في wide.css</h2><div class="two">${frame(chapters, true, 'pc')}</div></section>
</main></body></html>`;
writeFileSync(new URL('./index.html', import.meta.url), html);
console.log('ok');
