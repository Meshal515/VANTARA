import { diagnosticsUi } from '../lib/diagnostics-ui.js';
import { goldReport } from '../lib/deeptrace.js';
import { syncGlass } from '../v35/glass.js';
import { glyph, seekGlyph } from '../v35/icons.js';
import { createMomentStudio } from './overlay-moment.js';
import { createSpeedWheel } from './overlay-speed.js';
import { windowButtons } from './window-bar.js';
import { DUR, EASE } from '../v35/motion-system.js';
import { languageName, languageOf } from '../lib/languages.js';
import { SUBTITLE_COLORS, SUBTITLE_FONTS } from '../lib/tune/watching.js';

// Glass (خيار المظهر): نافذة الأدوات صفحة مستقلة، فتقرأ الاختيار نفسه وتتبعه إن تغيّر من النافذة الرئيسية.
// لا قراءة لخلفية هنا (الفيديو في نافذة mpv)، فالقواعد في player.css «مظهر زجاجي» بلا backdrop-filter.
if (globalThis.document) {
  syncGlass({ doc: globalThis.document });
  globalThis.addEventListener?.('storage', (e) => { if (!e.key || e.key === 'vantara.appearance.v1') syncGlass({ doc: globalThis.document }); });
}
/**
 * طبقة أدوات مشغل ويندوز — نفس تصميم مشغل الـAPK (PlayerActivity.kt) ونفس عناصر مشغل الويب
 * (pwa/player/player.js): تدرّج أعلى بالرجوع والعنوان والحلقة وملء الصورة وملء الشاشة والمزيد،
 * وتدرّج أسفل بالوقت وشريط التقدّم، ثم صف: [الصوت، التالية، الحلقات، السيرفرات] ·
 * [−10، تشغيل دائري، +10] · [الجودة، الترجمة، السرعة، ملء الشاشة]. الأوراق من الأسفل.
 *
 * هذه الصفحة عرض فقط: تُرسم من «الحالة» التي يرسلها player.js، وكل لمسة أمرٌ يعود إليه.
 * لا تشغيل هنا ولا شبكة؛ الفيديو نافذة mpv الأصلية تحت هذه النافذة الشفافة.
 */

const HIDE_AFTER_MS = 3000;
// قرار المالك: وقت الإيقاف تختفي الأدوات بعد 5 ث بلا حركة (لترى اللقطة صافية)، ومعها زر «إخفاء الأدوات» فوري
const PAUSED_HIDE_AFTER_MS = 5000;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/**
 * زر التشغيل والإيقاف يتحوّل شكلًا (طلب المالك، 4 ديسمبر 2026): المثلث نصفان يصيران عمودي الإيقاف بانتقال CSS
 * على خاصية d، بنفس هندسة PlayPauseShape في مشغّل أندرويد ومدته (280ms). يُرسم مرة وتتبدّل حالته فقط.
 */
export const PLAY_MORPH = Object.freeze({
  play: ['M8 5.5 L13.5 8.75 L13.5 15.25 L8 18.5 Z', 'M13.5 8.75 L19 12 L19 12 L13.5 15.25 Z'],
  pause: ['M6.5 5 L10 5 L10 19 L6.5 19 Z', 'M14 5 L17.5 5 L17.5 19 L14 19 Z'],
});
const playMorphSvg = () =>
  `<svg class="pp-morph" viewBox="0 0 24 24" width="24" height="24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true">` +
  `<path class="pp-morph-a" d="${PLAY_MORPH.play[0]}"/><path class="pp-morph-b" d="${PLAY_MORPH.play[1]}"/></svg>`;

// أيقونات المشغّل الصلبة المعتمدة (docs/brand/icons: دفعة المشغّل 05، وسهما التقديم «ب»، والصلبة المعتمدة 4 ديسمبر).
// نفس الأسماء والترتيب؛ الذي تغيّر الرسم وحده (قرار المالك).
const g = (name) => glyph(name, { size: 24, cls: 'pp-glyph', solid: true });
export const ICON = {
  back: g('back'), play: g('play'), pause: g('pause'), rewind: seekGlyph('seekBack'), forward: seekGlyph('seekFwd'), more: g('more'), episodes: g('episodes'), servers: g('server'),
  speed: g('speed'), next: g('skipNext'), moment: g('moment'), check: g('check'), hide: g('eyeOff'), full: g('full'), fullExit: g('fullExit'), crop: g('crop'),
  volume: g('volume'), mute: g('mute'), audio: g('audio'), subtitles: g('subtitles'), network: g('chart'), send: g('send'), users: g('friends'), sleep: g('moon'),
};

export const clock = (ms) => {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const badgeOf = (q) => (!q ? 'HD' : q >= 2000 ? '4K' : q >= 1000 ? 'FHD' : q >= 700 ? 'HD' : `${q}p`);

/** يبني الطبقة داخل doc ويعيد {update(state), root}. send(message) يرسل الأوامر لـplayer.js. */
/**
 * نص تشخيص البدء في ويندوز (مثل لوحة أندرويد): من الضغط حتى أول صورة، وهل كان مُسخَّنًا، ومراحل المحرك
 * والمشغّل بزمنها. `net` من player.js: { tapAt, openAt, stages, trace: [{ stage, ms, mode, waitMs }] }.
 * مراحل المحرك تُقاس من اختيار المصدر في عملية الخدمات (ساعة واحدة)، وما قبله «قبل الضغط» (التسخين).
 */
// DeepTrace: ما يقوله المحرك عن Metadata وعن سبب كل انتظار، بأسماء مفهومة (المدد بالمللي ثانية من إضافة التورنت)
const META_LABELS = [['peerKnownMs', 'أول مشارك معروف'], ['peerConnectedMs', 'أول اتصال'], ['trackerReplyMs', 'رد متتبع'], ['dhtReplyMs', 'رد DHT'], ['metadataMs', 'Metadata'], ['firstBlockMs', 'أول كتلة']];
const WAIT_LABELS = [['noPeerKnownMs', 'لا مشارك معروف'], ['noPeerConnectedMs', 'لا مشارك متصل'], ['chokedMs', 'كل المشاركين يخنقون'], ['notRequestedMs', 'لم تُطلب الكتلة'], ['requestedMs', 'طُلبت ولم تصل'], ['diskWriteMs', 'كتابة القرص'], ['verifyMs', 'التحقق'], ['earlyGapMs', 'فجوة قبل الموضع'], ['pieceReadMs', 'قراءة القرص'], ['unsampledMs', 'لم يُقس'], ['unknownMs', 'غير معروف']];
function detailText(e) {
  const d = e.detail ?? {};
  if (e.stage === 'engine-metadata') {
    const marks = META_LABELS.filter(([k]) => Number.isFinite(d[k])).map(([k, label]) => `${label} ${d[k]}ms`);
    const counts = [Number.isFinite(d.trackerReplies) ? `متتبع ${d.trackerReplies} رد/${d.trackerPeers ?? 0} مشارك` : null, Number.isFinite(d.dhtReplies) ? `DHT ${d.dhtReplies}/${d.dhtPeers ?? 0}` : null, d.trackerErrors ? `أخطاء متتبع ${d.trackerErrors}` : null];
    return [...marks, ...counts].filter(Boolean).join('، ');
  }
  if (e.stage === 'range-wait') {
    const parts = WAIT_LABELS.filter(([k]) => d[k] > 0).sort((a, b) => d[b[0]] - d[a[0]]).map(([k, label]) => `${label} ${d[k]}ms`);
    return `طلب ${d.requestId} القطعة ${d.piece}: ${d.totalMs}ms = ${parts.join(' + ') || '—'}`;
  }
  return null;
}

export function diagnosticText(net = {}) {
  const st = net.stages ?? {}, trace = net.trace ?? [];
  const s = (ms) => `${(ms / 1000).toFixed(2)} ث`;
  const tap = Number.isFinite(net.tapAt) && Number.isFinite(net.openAt) ? net.openAt - net.tapAt : null;
  const fromTap = (k) => (st[k] != null ? s((tap ?? 0) + st[k]) : '—');
  const anchor = trace.find((e) => e.stage === 'source-selected');
  const mode = anchor?.mode === 'prewarmed' ? 'مُسخَّن (بدأ قبل الضغط)' : anchor ? 'بارد (بلا تسخين)' : 'غير معروف';
  const app = net.app ?? {};
  const build = trace.find((e) => e.stage === 'engine-build')?.detail;
  const lines = [
    'VANTARA ويندوز · تشخيص البدء',
    // بصمة البناء: لا يُفترض أن آخر كود في الفرع هو المثبّت على الجهاز
    `البناء: ${app.version ?? '—'} · ${app.channel ?? '—'} · ${app.build ?? '—'} · ${app.sourceSha ? app.sourceSha.slice(0, 12) : '—'}`,
    build ? `المحرك المحمَّل: رقع libtorrent ${build.patched ? 'نعم' : 'لا'} (سقف التعليق ${build.stallCapMs}ms، التحوّط ${build.hedgeMs}ms) · تلميح القراءة ${build.readHints ? 'نعم' : 'لا'} · قراءة مبكرة ${build.earlyReadMb}MB · إعادة اتصال ${build.reconnectS} ث · قطع حرجة ${build.criticalPieces}` : 'المحرك المحمَّل: غير معروف (rqbit أو قبل التشغيل)',
    `البدء: ${mode}`,
    `من الضغط حتى بدء الخدمة: ${tap != null ? s(tap) : '—'}`,
    `من الضغط حتى بدء المشغّل: ${fromTap('player-start')} · حتى جاهزية المشغّل (IPC): ${fromTap('player-ipc-ready')}`,
    // ما يثبته كل سطر: أول إطار مفكوك = playback-restart من mpv مع أبعاد فيديو صالحة؛ تقدّم التشغيل = أول تقدّم لـtime-pos
    // بعدها بلا إيقاف ولا تخزين. عرض الإطار على السطح لا يقيسه mpv عبر IPC هنا: يُقال «غير مقاسة» ولا يُقدَّر
    `حتى أول إطار مفكوك: ${fromTap('ready')} · حتى تقدّم التشغيل: ${fromTap('playback-advancing')}`,
    'أول صورة معروضة على الشاشة: غير مقاسة',
  ];
  if (anchor) {
    lines.push('مراحل المحرك (من اختيار المصدر):');
    for (const e of trace) {
      const rel = e.ms - anchor.ms;
      const extra = [e.mode && e.stage !== 'source-selected' ? e.mode : null, Number.isFinite(e.waitMs) ? `انتظار ${Math.round(e.waitMs)}ms` : null, detailText(e)].filter(Boolean).join(' · ');
      lines.push(`  ${e.stage}  ${rel < 0 ? `قبل الضغط ${s(-rel)}` : `+${s(rel)}`}${extra ? `  (${extra})` : ''}`);
    }
  }
  // تقرير الذهب أولًا (المسار الحرج والاختناق وسببه ومكانه وثقته)، ثم المراحل الخام كاملة للمراجعة
  return [goldReport({ tapMs: tap, trace, app }), '', '[التفاصيل الخام]', ...lines].join('\n');
}

export function createOverlayView(doc, send, { timers = globalThis } = {}) {
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const iconButton = (name, label, onClick, cls = '') => {
    const b = el('button', `pp-icon ${cls}`.trim());
    b.type = 'button'; b.innerHTML = ICON[name]; b.setAttribute('aria-label', label); b.title = label;
    b.dataset.action = name;
    b.onclick = (e) => { e.stopPropagation(); onClick(); };
    return b;
  };
  // أداة باسمها في الصف السفلي (docs/brand/player): الأيقونة ثم كلمتها، وتبيضّ ما دامت ورقتها مفتوحة
  const act = (name, text, label, onClick, cls = '') => {
    const b = iconButton(name, label, onClick, cls);
    b.className = `pp-act ${cls}`.trim(); b.dir = 'rtl';
    b.append(el('span', null, text));
    return b;
  };
  let state = {};
  const cmd = (name, value) => { void Promise.resolve(send(value === undefined ? { name } : { name, value })).catch(() => {}); };

  // v35: أنماط ورقة السيرفرات المشتركة مربوطة به (مشغل الويب يضيفه كذلك في غرفة الأصدقاء)
  const root = el('div', 'pwa-player');
  root.dir = 'ltr';
  const gestures = el('div', 'pp-gestures');
  const spinner = el('div', 'pp-spinner'); spinner.innerHTML = '<i></i>';
  // ── شاشة التحميل كما في الـAPK (LoadingStage.kt): بنر العمل معتّمًا وفوقه شعاره شفافًا يمتلئ لونًا من اليسار
  // بقدر ما بلغه التحميل فعلًا (مراحل المحرك من player.js) مع زحف زمني لا يتجاوز الثلث. بلا شعار: الاسم بعد
  // نصف ثانية. توقف أثناء المشاهدة: تعتيم فوق آخر إطار والشعار كاملًا يومض. ──
  const stage = el('div', 'pp-stage'); stage.hidden = true; stage.setAttribute('aria-hidden', 'true');
  const stageBg = el('img', 'pp-stage__bg'); stageBg.alt = ''; stageBg.decoding = 'async';
  const stageMark = el('div', 'pp-stage__mark'); stageMark.hidden = true;
  const logoGhost = el('img', 'pp-stage__logo'), logoFill = el('img', 'pp-stage__logo pp-stage__fill');
  logoGhost.alt = logoFill.alt = ''; stageMark.append(logoGhost, logoFill);
  const stageName = el('strong', 'pp-stage__name'); stageName.dir = 'auto'; stageName.hidden = true;
  stage.append(stageBg, el('i', 'pp-stage__scrim'), stageMark, stageName);
  const retry = el('button','pp-retry','إعادة المحاولة');retry.type='button';retry.hidden=true;retry.onclick=()=>cmd('retry');
  const status = el('div', 'pp-status'); status.setAttribute('role', 'status');

  // ── الأعلى ──
  const controls = el('div', 'pp-controls'); controls.dir = 'ltr';
  // الشريط العلوي عربي: الرجوع والعنوان يمينًا، والأزرار يسارًا (كمشغل الجوال)
  const top = el('div', 'pp-top'); top.dir = 'rtl';
  const titles = el('div', 'pp-titles'); titles.dir = 'rtl';
  const titleEl = el('strong'), subEl = el('small');
  titleEl.dir = 'auto'; subEl.dir = 'auto'; // «الحلقة 3» لا تنقلب خلف عنوان إنجليزي
  titles.append(titleEl, subEl);
  let peopleKey = '';
  const peopleButton = el('button', 'pp-people pp-desk');
  peopleButton.type = 'button'; peopleButton.hidden = true;
  peopleButton.setAttribute('aria-label', 'أعضاء غرفة المشاهدة');
  peopleButton.onclick = () => openRoom();
  const fullTop = iconButton('full', 'ملء الشاشة (F أو F11)', () => cmd('fullscreen'));
  const hideBtn = iconButton('hide', 'إخفاء الأدوات (H)', () => hideControls()); hideBtn.hidden = true;
  const topTools = el('div', 'pp-tools');
  // «اللحظة»: فريم أو مقطع لصديق، من موضعك الآن. تظهر حين يوجد من يستلمها، وتغيب داخل الغرفة (القفز فيها يحرّك الجميع)
  const momentBtn = iconButton('moment', 'أرسل هذه اللحظة', () => studio.open('clip')); momentBtn.hidden = true;
  topTools.append(hideBtn, momentBtn, iconButton('users', 'شاهد مع أصدقائك', () => openRoom()), fullTop, iconButton('more', 'المزيد', () => showMore()));
  // نافذة بلا حافة ويندوز: أزرارها آخر الشريط (الركن)، وفراغ الشريط يسحبها. في ملء الشاشة لا نافذة تُمسك
  const frame = windowButtons(doc, (action) => cmd('window', action)); frame.box.hidden = true;
  top.append(iconButton('back', 'رجوع', () => cmd('close')), titles, topTools, frame.box);
  let held = false;
  top.addEventListener('pointerdown', (e) => { if (e.button || frame.box.hidden || e.target.closest?.('button')) return; held = true; top.setPointerCapture?.(e.pointerId); cmd('window', 'drag-start'); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) top.addEventListener(type, () => { if (held) { held = false; cmd('window', 'drag-end'); } });

  // ── الأسفل ──
  const bottom = el('div', 'pp-bottom');
  const timeNow = el('span', 'pp-time', '0:00'), timeTotal = el('span', 'pp-time', '0:00');
  const bar = el('div', 'pp-bar'); bar.setAttribute('role', 'slider'); bar.setAttribute('aria-label', 'التقدّم'); bar.tabIndex = 0; bar.dataset.control = 'seek';
  // ثلاث طبقات: الجاهز على القرص (باهت)، ثم ما حمّله المشغّل في الذاكرة، ثم المشاهَد
  const track = el('div', 'pp-track'), disk = el('i', 'pp-disk'), buffered = el('i', 'pp-buffered'), played = el('i', 'pp-played'), thumb = el('b', 'pp-thumb');
  track.append(disk, buffered, played);
  const hoverTip = el('span', 'pp-hover'); hoverTip.hidden = true;
  // صورة مصغرة فوق المؤشر عند المرور أو السحب (كـCloudStream بطريقتنا): مربع يظهر بتلاشٍ وتكبير ناعم، والصورة من
  // المحرك لكل 10 ث (player.js ← services.previewFrame)، والوقت تحتها. بلا صورة بعد: الوقت وحده في المربع.
  const preview = el('div', 'pp-preview'); preview.setAttribute('aria-hidden', 'true');
  const previewImg = el('img', 'pp-preview__img'); previewImg.alt = ''; previewImg.decoding = 'async';
  const previewTime = el('span', 'pp-preview__time');
  preview.append(previewImg, previewTime);
  bar.append(track, thumb, hoverTip, preview);

  const row = el('div', 'pp-row');
  const left = el('div', 'pp-group');
  const volume = el('div', 'pp-volume pp-desk');
  const volBtn = iconButton('volume', 'كتم الصوت (M)', () => cmd('volume', (state.volume ?? 100) > 0 ? 0 : (state.lastVolume ?? 100)));
  const volRange = el('input', 'pp-volume__range');
  Object.assign(volRange, { type: 'range', min: '0', max: '100', step: '1' });
  volRange.setAttribute('aria-label', 'مستوى الصوت');
  volRange.addEventListener('input', () => cmd('volume', Number(volRange.value)));
  volRange.addEventListener('pointerdown', (e) => e.stopPropagation());
  volume.append(volBtn, volRange);
  const nextBtn = act('next', 'التالية', 'الحلقة التالية', () => cmd('episode', Number(state.episode) + 1));
  const episodesBtn = act('episodes', 'الحلقات', 'الحلقات', () => showEpisodes());
  left.append(act('servers', 'السيرفرات', 'السيرفرات', () => showServers()), episodesBtn, nextBtn, volume);
  const center = el('div', 'pp-group pp-center');
  const playBtn = el('button', 'pp-play'); playBtn.type = 'button'; playBtn.dataset.action = 'pause';
  playBtn.innerHTML = playMorphSvg();
  const morphA = playBtn.querySelector('.pp-morph-a'), morphB = playBtn.querySelector('.pp-morph-b');
  playBtn.onclick = (e) => { e.stopPropagation(); cmd('pause', !state.paused); };
  // مدة القفزة من الإعدادات › المشاهدة، ورقمها داخل السهم
  const jump = () => state.play?.skip ?? 10;
  const backBtn = iconButton('rewind', 'رجوع 10 ثوانٍ', () => cmd('seek-by', -jump() * 1000), 'pp-icon--big'), aheadBtn = iconButton('forward', 'تقديم 10 ثوانٍ', () => cmd('seek-by', jump() * 1000), 'pp-icon--big');
  center.append(backBtn, playBtn, aheadBtn);
  const paintJump = () => {
    for (const [b, name] of [[backBtn, 'رجوع'], [aheadBtn, 'تقديم']]) {
      const t = b.querySelector('text'), label = `${name} ${jump()} ${jump() > 10 ? 'ثانية' : 'ثوانٍ'}`;
      if (!t || t.textContent === String(jump())) continue;
      t.textContent = String(jump()); b.setAttribute('aria-label', label); b.title = label;
    }
  };
  const right = el('div', 'pp-group');
  const qualityBtn = el('button', 'pp-act'), qualityBadge = el('b', 'pp-act__badge', 'HD');
  qualityBtn.type = 'button'; qualityBtn.dir = 'rtl'; qualityBtn.dataset.action = 'quality'; qualityBtn.setAttribute('aria-label', 'الجودة');
  qualityBtn.append(qualityBadge, el('span', null, 'الجودة'));
  qualityBtn.onclick = (e) => { e.stopPropagation(); showQuality(); };
  const audioBtn = act('audio', 'المسارات', 'مسارات الصوت', () => showAudio(), 'pp-desk'); audioBtn.hidden = true;
  right.append(qualityBtn, act('subtitles', 'الترجمة', 'الترجمة (C)', () => showSubtitles(), 'pp-desk'), audioBtn, act('speed', 'السرعة', 'السرعة', () => showSpeed()));
  row.append(left, center, right);
  const line = el('div', 'pp-line'); line.append(timeNow, bar, timeTotal);
  bottom.append(line, row);
  controls.append(el('div', 'pp-shade pp-shade--top'), el('div', 'pp-shade pp-shade--bottom'), top, bottom);

  const skipBtn = el('button', 'pp-skip'); skipBtn.type = 'button'; skipBtn.hidden = true;
  skipBtn.onclick = (e) => { e.stopPropagation(); cmd('skip'); };
  const sheetScrim = el('div', 'pp-scrim'); sheetScrim.hidden = true;
  const sheet = el('div', 'pp-sheet'); sheet.dir = 'rtl'; sheet.hidden = true;
  sheetScrim.onclick = () => closeSheet();
  // صور الأصحاب فوق mpv في طبقة ويندوز؛ تظهر وتختفي مع الأدوات (قرار المالك، overlay.css).
  root.append(stage, retry,gestures, spinner, status, controls, peopleButton, skipBtn, sheetScrim, sheet);
  doc.body.append(root);

  // ── الظهور والاختفاء ──
  let hideTimer = 0, overControls = false;
  function showControls(stay = false) {
    root.classList.add('pp--shown');
    timers.clearTimeout(hideTimer);
    if (!stay && state.ready) hideTimer = timers.setTimeout(() => { if (!overControls && sheet.hidden) root.classList.remove('pp--shown'); }, state.paused ? PAUSED_HIDE_AFTER_MS : HIDE_AFTER_MS);
  }
  const hideControls = () => { timers.clearTimeout(hideTimer); root.classList.remove('pp--shown'); };
  // حركة حقيقية فقط: Chromium يطلق mousemove وهميًا بعد كل إعادة رسم (الوقت يتغير كل ربع ثانية)،
  // فكان عدّاد الإخفاء يُعاد للصفر إلى الأبد والأدوات لا تختفي.
  let lastX = null, lastY = null;
  root.addEventListener('mousemove', (e) => {
    if (e.screenX === lastX && e.screenY === lastY) return;
    lastX = e.screenX; lastY = e.screenY;
    showControls();
  });
  // خروج المؤشر من النافذة: الأدوات تختفي بعد المهلة كما في Stremio
  doc.addEventListener('mouseleave', () => { overControls = false; showControls(); });
  for (const zone of [top, bottom]) {
    zone.addEventListener('mouseenter', () => { overControls = true; showControls(true); });
    zone.addEventListener('mouseleave', () => { overControls = false; showControls(); });
  }
  // الماوس: نقرة = تشغيل/إيقاف، نقرتان = ملء الشاشة (مثل مشغل الويب على الكمبيوتر)
  let clickTimer = 0;
  gestures.addEventListener('click', (e) => {
    if (!sheet.hidden || e.detail > 1) return;
    timers.clearTimeout(clickTimer);
    clickTimer = timers.setTimeout(() => cmd('pause', !state.paused), 220);
  });
  gestures.addEventListener('dblclick', () => { timers.clearTimeout(clickTimer); cmd('fullscreen'); });
  gestures.addEventListener('wheel', (e) => {
    if (!sheet.hidden || !e.deltaY) return;
    e.preventDefault();
    cmd('volume', Math.max(0, Math.min(100, (state.volume ?? 100) + (e.deltaY < 0 ? 5 : -5))));
  }, { passive: false });

  // ── شريط التقدّم ──
  let dragging = false, dragMs = null;
  const msAt = (x) => { const r = track.getBoundingClientRect(); const p = Math.max(0, Math.min(1, (x - r.left) / (r.width || 1))); return Math.round(p * (state.duration || 0)); };
  bar.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (!state.duration) return; dragging = true; bar.classList.add('pp-bar--drag'); bar.setPointerCapture?.(e.pointerId); dragMs = msAt(e.clientX); paintTime(); showControls(true); });
  let previewWant = null, previewTimer = 0;
  function showPreview(ms) {
    const r = track.getBoundingClientRect(), w = 220;
    const x = Math.max(w / 2, Math.min((r.width || 1) - w / 2, (ms / state.duration) * (r.width || 1)));
    preview.style.left = `${x}px`;
    previewTime.textContent = clock(ms);
    const bucket = Math.round(ms / 10000) * 10000;
    const ready = state.thumb?.ms === bucket && state.thumb?.src;
    if (ready && previewImg.src !== state.thumb.src) previewImg.src = state.thumb.src;
    preview.classList.toggle('has-img', !!ready);
    preview.classList.add('is-on');
    hoverTip.hidden = true;
    if (bucket !== previewWant) {
      previewWant = bucket;
      timers.clearTimeout(previewTimer);
      previewTimer = timers.setTimeout(() => cmd('thumb', bucket), 120);
    }
  }
  const hidePreview = () => { preview.classList.remove('is-on'); timers.clearTimeout(previewTimer); previewWant = null; };
  bar.addEventListener('pointermove', (e) => {
    if (dragging) { dragMs = msAt(e.clientX); paintTime(); }
    if (!state.duration) return;
    showPreview(dragging && dragMs != null ? dragMs : msAt(e.clientX));
  });
  const endDrag = () => {
    if (!dragging) return; dragging = false; bar.classList.remove('pp-bar--drag');
    if (dragMs != null) {
      if (Math.abs(dragMs - (state.position ?? 0)) >= FAR_SEEK_MS) { farSeek = { at: Date.now(), done: state.seekDone ?? 0 }; paintStage(); }
      cmd('seek', dragMs);
    }
    hidePreview(); showControls();
  };
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);
  bar.addEventListener('pointerleave', () => { hoverTip.hidden = true; if (!dragging) hidePreview(); });

  // المقدمة والنهاية مقطوعتان من الشريط بفراغين (مرجع المالك): قناع واحد على المسار، فلا تُرسم فوقه علامات
  let cutKey = '';
  function cutTrack(d) {
    const cuts = d ? (state.cuts ?? []).filter((ms) => ms > d * 0.004 && ms < d * 0.996).sort((a, b) => a - b) : [], key = JSON.stringify([d, cuts]);
    if (key === cutKey) return;
    cutKey = key;
    const stops = cuts.flatMap((ms) => { const at = `${((ms / d) * 100).toFixed(3)}%`; return [`#000 calc(${at} - 2px)`, `transparent calc(${at} - 2px)`, `transparent calc(${at} + 2px)`, `#000 calc(${at} + 2px)`]; });
    track.style.maskImage = stops.length ? `linear-gradient(to right, #000 0, ${stops.join(', ')}, #000 100%)` : 'none';
  }
  function paintTime() {
    const d = Number(state.duration) || 0, t = dragging && dragMs != null ? dragMs : Number(state.position) || 0;
    timeNow.textContent = clock(t); timeTotal.textContent = d ? `-${clock(Math.max(0, d - t))}` : clock(0);
    cutTrack(d);
    const p = d ? Math.min(1, t / d) : 0;
    played.style.width = `${p * 100}%`; thumb.style.left = `${p * 100}%`;
    buffered.style.width = `${d && state.bufferedMs ? Math.min(1, state.bufferedMs / d) * 100 : 0}%`;
    disk.style.width = `${d && state.diskMs ? Math.min(1, state.diskMs / d) * 100 : 0}%`;
    bar.setAttribute('aria-valuenow', String(Math.round(p * 100)));
  }

  // ── اللوحات المنبثقة (Popover) بتصميم أوراق الـAPK ومقاس الكمبيوتر ──
  let openKind = null, anchorButton = null, keyboardNav = false;
  doc.addEventListener('keydown', () => { keyboardNav = true; }, true);
  doc.addEventListener('pointerdown', () => { keyboardNav = false; }, true);
  // لوحات «المزيد» الفرعية (التخطي والشبكة) تنبثق من زرّه نفسه كما تُفتح من ورقته في الـAPK
  const anchorFor = (kind) => kind === 'quality' ? qualityBtn : root.querySelector(`[data-action="${['skips', 'network', 'recommend', 'sleep'].includes(kind) ? 'more' : kind === 'room' ? 'users' : kind}"]`);
  function positionSheet() {
    if (sheet.hidden || !anchorButton) return;
    const bounds = root.getBoundingClientRect?.() ?? {left:0,top:0}, anchor = anchorButton.getBoundingClientRect?.() ?? {top:690,right:1000};
    const width = bounds.width || doc.defaultView?.innerWidth || 1024;
    const height = bounds.height || doc.defaultView.innerHeight || 768;
    // كل ورقة في أقصى اليمين (قرار المالك، 4 ديسمبر 2026): مكان واحد تعرفه العين، وزرها الأبيض يقول من فتحها
    const edge = width >= 900 ? 40 : 12, gap = 12;
    sheet.style.right = `${edge}px`;
    const fromTop = ['more', 'skips', 'network', 'recommend', 'room', 'sleep'].includes(openKind);
    const near = fromTop ? Math.max(gap, (anchor.bottom ?? anchor.top) - bounds.top + gap) : Math.max(gap, height - (anchor.top - bounds.top) + gap);
    sheet.style.top = fromTop ? `${near}px` : 'auto'; sheet.style.bottom = fromTop ? 'auto' : `${near}px`;
    // الطويلة تقف تحت العنوان ولا تغطيه
    sheet.style.maxHeight = `${Math.max(80, height - near - (fromTop || height < 560 ? gap * 2 : 96))}px`;
  }
  doc.defaultView?.addEventListener('resize', positionSheet);
  const releaseDiagnostics = diagnosticsUi.subscribe(() => {
    if (!sheet.hidden && openKind === 'more') showMore();
  });
  doc.defaultView?.addEventListener('pagehide', releaseDiagnostics, { once: true });
  function openSheet(kind, title, subtitle, build, modifier = '') {
    if (anchorButton) anchorButton.setAttribute('aria-expanded', 'false');
    openKind = kind;
    anchorButton = anchorFor(kind);
    anchorButton?.setAttribute('aria-expanded', 'true');
    anchorButton?.setAttribute('aria-haspopup', 'dialog');
    sheet.dataset.kind = kind;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', title);
    sheet.className = `pp-sheet${modifier ? ` ${modifier}` : ''}`;
    sheet.replaceChildren(el('i', 'pp-sheet__grip'));
    const head = el('div', 'pp-sheet__head');
    head.append(el('strong', null, title));
    if (subtitle) head.append(el('small', null, subtitle));
    const body = el('div', 'pp-sheet__body');
    sheet.append(head, body);
    build(body);
    sheet.hidden = false; sheetScrim.hidden = false;
    showControls(true);
    root.classList.add('pp--sheet');
    positionSheet();
    // التركيز داخل اللوحة للوحة المفاتيح فقط: مع الفأرة كان إطار التركيز يظهر على أول صف بلا سبب
    if (keyboardNav) sheet.querySelector('button')?.focus();
    return body;
  }
  function closeSheet() {
    if (openKind === 'servers') cmd('servers-close');
    if (openKind === 'audio' && state.askAudio) cmd('audio-asked');
    anchorButton?.setAttribute('aria-expanded', 'false');
    const restoreFocus = anchorButton; anchorButton = null;
    openKind = null; serverUi = null; offsetOut = null; networkBody = null; roomBody = null;
    root.classList.remove('pp--sheet');
    sheet.hidden = true; sheetScrim.hidden = true;
    if (keyboardNav) restoreFocus?.focus(); else doc.activeElement?.blur?.();
    showControls();
  }
  const sheetRow = (label, sub, { on = false, onClick = null, lead = null } = {}) => {
    const b = el(onClick ? 'button' : 'div', `pp-row-item${on ? ' is-on' : ''}`);
    if (onClick) { b.type = 'button'; b.onclick = () => onClick(); }
    // أيقونة البداية كـglyphView في PlayerActivity.kt (22dp بلون TEXT_2)
    if (lead && ICON[lead]) { const i = el('span', 'pp-row-item__lead'); i.innerHTML = ICON[lead]; b.append(i); }
    const t = el('span', 'pp-row-item__text');
    t.append(el('strong', null, label));
    if (sub) t.append(el('small', null, sub));
    b.append(t);
    if (on) b.insertAdjacentHTML('beforeend', `<span class="pp-row-item__check">${ICON.check}</span>`);
    return b;
  };
  const sectionLabel = (text) => el('div', 'pp-section', text);
  /** خيارات بأسمائها في سطر: المختار أبيض أكبر، والبقية رمادية. `look` يزيّن اسم الخيار (خطه أو لونه). */
  const words = (items, onPick, { big = false, look = null } = {}) => {
    const row = el('div', `pp-words${big ? ' pp-words--big' : ''}`);
    for (const [label, on, value] of items) {
      const b = el('button', on ? 'is-on' : '', label); b.type = 'button'; b.setAttribute('aria-pressed', String(Boolean(on)));
      look?.(b, value);
      b.onclick = () => onPick(value);
      row.append(b);
    }
    return row;
  };
  const block = (title, ...nodes) => { const b = el('section', 'pp-block'); b.append(el('h3', null, title), ...nodes); return b; };
  const stepper = (label, value, onStep) => {
    const row = el('div', 'pp-step');
    const out = el('output', null, value);
    const controls = el('div'); controls.dir = 'ltr';
    const minus = el('button', null, '−'), plus = el('button', null, '+');
    minus.type = plus.type = 'button';
    minus.onclick = () => onStep(-1); plus.onclick = () => onStep(1);
    controls.append(minus, out, plus);
    row.append(el('span', null, label), controls);
    return row;
  };

  // ورقة السيرفرات بأسلوب الـAPK (routeRow في PlayerActivity.kt): «شغّل الأفضل»، ثم صفوف
  // مجمّعة بالجودة: اسم المصدر، سطر التفاصيل، نقطة الحالة، وشارة «يعمل الآن».
  let serverUi = null;
  const bucket = (q) => (!q ? null : q >= 2000 ? 2160 : q >= 1000 ? 1080 : q >= 700 ? 720 : q >= 460 ? 480 : 360);
  function showServers() {
    const body = openSheet('servers', 'السيرفرات', null, () => {}, 'pp-sheet--routes');
    serverUi = { body };
    paintServers();
    cmd('servers-open');
  }
  function paintServers() {
    if (!serverUi) return;
    const body = serverUi.body, routes = state.routes ?? [];
    const keep = body.scrollTop;
    body.replaceChildren();
    const best = el('button', 'pp-pill-btn pp-pill-btn--primary pp-pill-btn--wide');
    best.type = 'button'; best.innerHTML = `${glyph('play', { size: 16, solid: true })}<span>شغّل الأفضل</span>`;
    best.onclick = () => { closeSheet(); cmd('best'); };
    const shown = (state_) => routes.filter((r) => r.state === state_).sort((a, b) => (Number(b.quality) || 0) - (Number(a.quality) || 0));
    body.append(best);
    const row = (r) => {
      const current = (r.candidates ?? []).includes(state.candidate) || r.id === state.candidate;
      const playable = !current && r.state === 'READY';
      const b = el(playable ? 'button' : 'div', `pp-route${current ? ' is-current' : ''}`);
      if (playable) { b.type = 'button'; b.onclick = () => { closeSheet(); cmd('pick', r.id); }; }
      const text = el('span', 'pp-route__text');
      const name = el('strong', null, r.sourceName ?? r.code ?? 'مصدر'); name.dir = 'auto';
      const detail = el('small', null, [bucket(r.quality) ? `${bucket(r.quality)}p` : null, r.variant === 'DUB' ? 'مدبلج' : null, r.server && r.server !== r.sourceName ? r.server : null, r.label, current ? (state.ready ? 'يعمل الآن' : 'يبدأ…') : null].filter(Boolean).join(' · ')); detail.dir = 'rtl';
      text.append(name, detail);
      b.append(el('i', `pp-dot pp-tile--${r.state === 'READY' ? 'ok' : r.state === 'RESOLVING' ? 'warn' : 'off'}${r.state === 'RESOLVING' || (current && !state.ready) ? ' pp-dot--pulse' : ''}`), text);
      if (current) b.insertAdjacentHTML('beforeend', `<span class="pp-row-item__check">${ICON.check}</span>`);
      if (r.reason) b.title = r.reason;
      return b;
    };
    const ready = shown('READY'), coming = shown('RESOLVING'), dead = shown('UNAVAILABLE');
    for (const [label, list] of [['جاهز', ready], ['يتجهّز', coming], [`غير متاح (${dead.length})`, dead]]) if (list.length) body.append(sectionLabel(label), ...list.map(row));
    if (!ready.length && !coming.length) body.append(el('p', 'pp-note', state.routesDone ? 'لم يجهز أي سيرفر لهذه الحلقة' : 'يتجهّز…'));
    body.scrollTop = keep;
  }
  function showEpisodes() {
    const total = Number(state.total) || 0;
    if (state.movie || total <= 1) return;
    // الأعمال الطويلة على دفعات من مئة، كالجوال: ألف صف دفعة واحدة يعلّق الفتح
    const parts = Array.from({ length: Math.ceil(total / 100) }, (_, k) => [k * 100 + 1, Math.min(total, (k + 1) * 100)]);
    let part = Math.max(0, parts.findIndex(([a, b]) => Number(state.episode) >= a && Number(state.episode) <= b));
    const paint = (body) => {
      body.replaceChildren();
      if (parts.length > 1) body.append(words(parts.map(([a, b], k) => [`${a}–${b}`, k === part, k]), (k) => { part = k; paint(body); body.scrollTop = 0; }));
      const list = el('div', 'pp-eps');
      for (let n = parts[part][0]; n <= parts[part][1]; n += 1) list.append(episodeRow(n));
      body.append(list);
      timers.requestAnimationFrame?.(() => list.querySelector('.is-on')?.scrollIntoView?.({ block: 'center' }));
    };
    episodesPaint = paint;
    episodesBody = openSheet('episodes', 'الحلقات', null, paint);
    cmd('episodes-open');
  }
  let episodesBody = null, episodesPaint = null;
  function episodeRow(n) {
    const on = n === Number(state.episode), info = state.episodeArt?.[n] ?? null;
    const b = el('button', `pp-ep${on ? ' is-on' : ''}`);
    b.type = 'button'; b.disabled = state.canChangeEpisode === false; b.setAttribute('aria-label', `الحلقة ${n}`);
    const pic = el('span', 'pp-ep__pic');
    if (safeArt(info?.image)) { const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.onerror = () => img.remove(); img.src = info.image; pic.append(img); }
    const text = el('span', 'pp-ep__text');
    text.append(el('b', null, String(n)));
    const name = el('strong', null, info?.title || `الحلقة ${n}`); name.dir = 'auto'; text.append(name);
    if (on) text.append(el('small', null, 'تشاهدها الآن'));
    b.append(pic, text);
    b.onclick = () => { closeSheet(); if (!on) cmd('episode', n); };
    return b;
  }
  function showQuality() {
    openSheet('quality', 'الجودة', state.serverCode ?? null, (body) => {
      const list = state.sources ?? [];
      if (!list.length) body.append(sheetRow(state.qualityLabel || 'جودة السيرفر', 'الجودة الوحيدة في هذا السيرفر', { on: true }));
      for (const s of list) body.append(sheetRow(s.label, null, { on: s.id === state.candidate, onClick: s.id === state.candidate ? null : () => { closeSheet(); cmd('source', s.id); } }));
    });
  }
  // الترجمة (docs/brand/player): «اختيار الترجمة» لغات في عمود ومساراتها في عمود، و«الضبط» بخياراته كلها بأسمائها في أسطر
  let subtitleTab = 'tracks', subtitleLang = null, subtitleDraft = '', subtitleLink = false;
  /** «لهذا العمل» أو «دائمًا»: أين يُحفظ ما يُختار هنا. القيمة نفسها التي في الإعدادات › اللغات. */
  let tuneScope = 'work';
  const scopeWords = (repaint) => block('يُحفظ', words([['لهذا العمل', tuneScope === 'work', 'work'], ['دائمًا', tuneScope === 'always', 'always']], (v) => { tuneScope = v; repaint(); }));
  const languageTitle = (t) => languageName(languageOf(t.lang)) ?? (t.lang || 'غير معروفة');
  function paintTracks(body, repaint) {
    const tracks = state.subtitles ?? [], chosen = tracks.find((t) => t.selected), groups = new Map();
    for (const t of tracks) { const k = languageTitle(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
    if (!groups.has(subtitleLang)) subtitleLang = chosen ? languageTitle(chosen) : [...groups.keys()][0] ?? null;
    const two = el('div', 'pp-two'), langs = el('div', 'pp-langs'), list = el('div', 'pp-tracks');
    for (const [name, own] of groups) {
      const b = el('button', name === subtitleLang ? 'is-on' : ''); b.type = 'button';
      b.append(el('span', null, name), el('em', null, String(own.length)));
      b.onclick = () => { subtitleLang = name; repaint(); };
      langs.append(b);
    }
    const off = el('button', `pp-langs__off${chosen ? '' : ' is-on'}`, 'إيقاف'); off.type = 'button'; off.setAttribute('aria-pressed', String(!chosen));
    off.onclick = () => cmd('subtitle-off', { scope: tuneScope });
    langs.append(off);
    for (const t of groups.get(subtitleLang) ?? []) list.append(sheetRow(t.label || subtitleLang, null, { on: !!t.selected, onClick: () => cmd('subtitle-select', { id: t.id, scope: tuneScope }) }));
    if (!tracks.length) list.append(el('p', 'pp-note', 'نبحث عن ترجمات لهذه الحلقة… تظهر هنا فور وصولها.'));
    two.append(langs, list); body.append(two);
    // ترجمة إضافية برابط HTTPS: سطر يفتح خانته حين تُطلب
    if (!subtitleLink) { const add = el('button', 'pp-more', 'أضف ترجمة برابط'); add.type = 'button'; add.onclick = () => { subtitleLink = true; repaint(); body.querySelector('input')?.focus?.(); }; body.append(add); }
    else {
      const form = el('form', 'pp-url'); form.dir = 'rtl';
      const input = el('input'); Object.assign(input, { type: 'url', placeholder: 'رابط ملف ترجمة https://…', value: subtitleDraft, spellcheck: false });
      input.dir = 'ltr'; input.setAttribute('aria-label', 'رابط ترجمة إضافية');
      input.oninput = () => { subtitleDraft = input.value; };
      const go = el('button', 'pp-url__go', 'تحميل'); go.type = 'submit';
      form.onsubmit = (e) => { e.preventDefault(); const url = input.value.trim(); if (!/^https:\/\/\S+$/i.test(url)) { input.setCustomValidity?.('الرابط يبدأ بـ https://'); input.reportValidity?.(); return; } input.setCustomValidity?.(''); cmd('subtitle-load', url); subtitleDraft = ''; input.value = ''; };
      form.append(input, go); body.append(form);
    }
    if (state.tuneWork) body.append(scopeWords(repaint));
  }
  function paintAdjust(body) {
    const delay = state.subtitleDelay ?? 0, near = el('div', 'pp-words pp-words--step');
    const nudge = (label, by) => { const b = el('button', null, label); b.type = 'button'; b.onclick = () => cmd('subtitle-delay', delay + by); return b; };
    const now = el('output', null, `${delay > 0 ? '+' : delay < 0 ? '−' : ''}${Math.abs(delay / 1000).toFixed(1)} ث`); now.dir = 'rtl';
    near.append(nudge('أبكر 0.5', -500), nudge('أبكر 0.1', -100), now, nudge('أتأخر 0.1', 100), nudge('أتأخر 0.5', 500));
    if (delay) { const reset = el('button', 'pp-words__end', 'تصفير التوقيت'); reset.type = 'button'; reset.onclick = () => cmd('subtitle-delay', 0); near.append(reset); }
    body.append(block('التوقيت', near, el('small', 'pp-sub-hint', 'الترجمة تظهر بعد الكلام ← «أبكر». تسبقه ← «أتأخر».')));
    // الشكل نفسه الذي في الإعدادات › المشاهدة: كل ضغطة تظهر على الفيديو، وتبقى
    const shape = state.play?.subs;
    if (!shape) return;
    const set = (id, value) => cmd('set', { id: `subs.${id}`, value });
    const pick = (title, id, options, look = null) => block(title, words(options.map((o) => [o.name, shape[id] === o.id, o.id]), (v) => set(id, v), { look }));
    const step = (title, id, by, low, high, less, more) => {
      const row = el('div', 'pp-words pp-words--step'), press = (label, d) => { const b = el('button', null, label); b.type = 'button'; b.onclick = () => set(id, Math.min(high, Math.max(low, shape[id] + d * by))); return b; };
      row.append(press(less, -1), el('output', null, `${shape[id]}%`), press(more, 1));
      return block(title, row);
    };
    const pair = el('div', 'pp-pair');
    pair.append(step('الحجم', 'size', 10, 60, 200, 'أصغر', 'أكبر'), step('الارتفاع', 'pos', 4, 1, 61, 'أنزل', 'ارفع'));
    body.append(pair,
      // كل خط باسمه مكتوبًا به، وكل لون بنقطته: تعرفه قبل أن تختاره
      pick('الخط', 'font', SUBTITLE_FONTS, (b, id) => { b.dataset.font = id; }),
      pick('اللون', 'color', SUBTITLE_COLORS, (b, id) => { const dot = el('i', 'pp-swatch'); dot.style.background = `#${id}`; b.prepend(dot); }),
      pick('الحد', 'edge', [{ id: 'shadow', name: 'ظل' }, { id: 'outline', name: 'حد أسود' }, { id: 'none', name: 'بلا' }]),
      pick('الخلفية', 'box', [{ id: 'none', name: 'بلا' }, { id: 'soft', name: 'خفيفة' }, { id: 'dark', name: 'داكنة' }, { id: 'solid', name: 'سوداء' }]),
      pick('ترجمات الأنمي المزخرفة', 'force', [{ id: false, name: 'بشكل الملف' }, { id: true, name: 'بشكلي' }]));
  }
  function showSubtitles() {
    subtitleLang = null; subtitleLink = false;
    const paint = (body) => {
      const focusIndex = [...body.querySelectorAll('button')].indexOf(doc.activeElement), keep = body.scrollTop, repaint = () => paint(body);
      body.replaceChildren(words([['اختيار الترجمة', subtitleTab === 'tracks', 'tracks'], ['الضبط', subtitleTab === 'adjust', 'adjust']], (t) => { subtitleTab = t; body.scrollTop = 0; repaint(); }, { big: true }));
      if (subtitleTab === 'tracks') paintTracks(body, repaint); else paintAdjust(body);
      body.scrollTop = keep;
      if (focusIndex >= 0) body.querySelectorAll('button')[focusIndex]?.focus();
      positionSheet();
    };
    subtitlesBody = openSheet('subtitles', 'الترجمة', null, paint, 'pp-sheet--subtitles');
    subtitlesPaint = paint;
  }
  let subtitlesBody = null, subtitlesPaint = null, offsetOut = null;
  function showAudio() {
    const asking = state.askAudio === true;
    const paint = (body) => {
      body.replaceChildren();
      for (const t of state.audio ?? []) {
        const lang = languageName(languageOf(t.lang)), own = t.label && t.label !== t.lang ? t.label : null;
        body.append(sheetRow(lang ?? own ?? 'صوت', lang && own !== lang ? own : null, { on: !!t.selected, onClick: () => { cmd('audio-select', { id: t.id, scope: tuneScope }); closeSheet(); } }));
      }
      if (asking) body.append(sheetRow('سيرفر آخر', 'قد يكون فيه صوتك', { onClick: () => { closeSheet(); showServers(); } }));
      else if (state.tuneWork && (state.audio ?? []).length > 1) body.append(scopeWords(() => paint(body)));
    };
    openSheet('audio', asking ? 'لا صوت من قائمتك هنا' : 'المسارات', asking ? 'اختر ما يعمل لهذا العمل، أو جرّب سيرفرًا آخر' : null, paint);
  }
  function showSpeed() {
    openSheet('speed', 'السرعة', state.synced ? 'السرعة تتبع مزامنة الغرفة' : null, (body) => {
      body.append(createSpeedWheel(el, { values: SPEEDS, value: state.speed ?? 1, disabled: state.synced === true, onPick: (v) => cmd('speed', v), view: timers }));
      if (!state.synced) body.append(el('p', 'pp-wheel__hint', 'اسحب للأعلى أو للأسفل'));
    });
  }
  // كل سطر في «المزيد» يفتح خياراته وحدها، والاختيار يرجع إليه وقيمته عليه. ما يخص الحلقة القادمة هو ضبط الإعدادات نفسه
  const NAPS = ['0', 'end', '30', '60', '90'];
  const napName = (id) => ({ 0: 'بلا', end: state.movie ? 'نهاية الفيلم' : 'نهاية الحلقة', 30: 'بعد 30 دقيقة', 60: 'بعد ساعة', 90: 'بعد ساعة ونصف' })[id] ?? 'بلا';
  const SKIP_WISH = [['ask', 'زر'], ['auto', 'وحدها'], ['off', 'لا']];
  const skipWish = () => { const p = state.play; return p && (p.intro !== 'ask' || p.outro !== 'ask') ? ['intro', 'outro'].map((k) => `${k === 'intro' ? 'المقدمة' : 'النهاية'}: ${SKIP_WISH.find(([v]) => v === p[k])?.[1] ?? 'زر'}`).join(' · ') : state.skipStatus; };
  const setPlay = (id, value) => { state.play = { ...state.play, [id]: id === 'next' ? Number(value) : value }; cmd('set', { id: `play.${id}`, value }); };
  function showSleep() {
    openSheet('sleep', 'مؤقت النوم', 'لهذه المرة', (body) => { for (const id of NAPS) body.append(sheetRow(napName(id), null, { on: (state.sleep?.choice ?? '0') === id, onClick: () => { cmd('sleep', id); state.sleep = { choice: id, left: Number(id) || null }; showMore(); } })); });
  }
  // «المزيد» بترتيب الـAPK (PlayerActivity.showMore): التخطي ثم الشبكة. ملء الصورة وغرفة الأصدقاء لهما زرّان
  // في الشريط العلوي فلا يتكرران، و«الإعدادات المتقدمة» حُذفت: الترجمة الإضافية صارت في لوحة الترجمة.
  function showMore() {
    openSheet('more', 'المزيد', null, (body) => {
      if (state.skipStatus) body.append(sheetRow('تخطي المقدمة والنهاية', skipWish(), { lead: 'next', onClick: () => showSkips() }));
      body.append(sheetRow('الشبكة', netSummary(), { lead: 'servers', onClick: () => showNetwork() }));
      // PlayerActivity.showMore: «رشّح الحلقة لصديق» ← «الجميع» ثم الأصدقاء، وتصله في المجلس
      if (state.canMoment) body.append(sheetRow(state.movie ? 'رشّح الفيلم لصديق' : 'رشّح الحلقة لصديق', 'بنجومك وكلمتك، لمن تختار', { lead: 'send', onClick: () => { closeSheet(); studio.open('whole'); } }));
      else if (state.canRecommend) body.append(sheetRow(state.movie ? 'رشّح الفيلم لصديق' : 'رشّح الحلقة لصديق', 'تصله في المجلس ويفتحها من عندك', { lead: 'send', onClick: () => showRecommend() }));
      body.append(sheetRow('ملء الصورة', state.fit === 'fill' ? 'تملأ الشاشة بقصّ الحواف' : 'الصورة كاملة بلا قصّ', { lead: 'crop', onClick: () => { const fit = state.fit === 'fill' ? 'fit' : 'fill'; state.fit = fit; cmd('fit', fit); showMore(); } }));
      if (!state.together) body.append(sheetRow('مؤقت النوم', state.sleep?.left ? `بقي ${state.sleep.left} دقيقة` : napName(state.sleep?.choice ?? '0'), { lead: 'sleep', onClick: () => showSleep() }));
      if (!state.movie && state.play && Number(state.total) > 1) body.append(block('الحلقة التالية تلقائيًا', words([0, 3, 5, 10, 15, 30].map((n) => [n ? `${n} ث` : 'إيقاف', state.play.next === n, n]), (n) => { setPlay('next', String(n)); showMore(); })));
      if (state.together) {
        body.append(sectionLabel('مع أصدقائك'));
        const paintOffset = () => `${(state.videoOffsetMs ?? 0) > 0 ? '+' : (state.videoOffsetMs ?? 0) < 0 ? '−' : ''}${Math.abs((state.videoOffsetMs ?? 0) / 1000).toFixed(1)} ث`;
        const row = stepper('ديلاي فيديوي', paintOffset(), (d) => { cmd('video-offset', (state.videoOffsetMs ?? 0) + d * 500); });
        offsetOut = row.querySelector('output');
        body.append(row, el('small', 'pp-sub-hint', 'مصدرك متقدم عن أصحابك؟ زِد (+). متأخر؟ نقّص (−).'));
      }
    });
  }
  // لوحة الغرفة كـTogetherPlayer.openPanel في الـAPK: صف لكل عضو (صورته ونقطة حالته، اسمه، حالته ومصدره، وموضعه
  // ووسومه: المضيف/نسخة مختلفة/فرق)، ثم من لم يدخل بعد، ثم ديلاي فيديوي، ثم تحويل الوضع للمضيف، ثم الخروج.
  // في غرفة: الزر يفتح اللوحة هنا والفيديو ظاهر خلفها؛ بلا غرفة: دعوة الأصدقاء كما هي.
  let roomBody = null;
  const STATE_TEXT = { ready: 'جاهز', preparing: 'يجهّز', buffering: 'ينتظر البيانات', failed: 'تعذّر', playing: 'يشاهد', paused: 'متوقف' };
  function openRoom() { if (state.room) showRoom(); else cmd('room'); }
  function roomFace(p, cls) {
    const face = el('span', `pp-room__face ${cls}`);
    face.append(el('span', 'pp-room__letter', Array.from(String(p.name || '؟'))[0] || '؟'));
    if (typeof p.avatarKey === 'string' && /^(?:https?:\/\/|data:image\/)/i.test(p.avatarKey)) {
      const img = el('img', 'pp-room__img'); img.alt = ''; img.loading = 'lazy'; img.onerror = () => img.remove(); img.src = p.avatarKey; face.append(img);
    }
    return face;
  }
  function paintRoom(body) {
    const r = state.room; if (!r) { closeSheet(); return; }
    const synced = r.mode === 'sync';
    const head = sheet.querySelector('.pp-sheet__head');
    if (head) { head.querySelector('strong').textContent = synced ? 'مشاهدة معًا · متزامنة' : 'مشاهدة معًا · منفصلة'; }
    body.replaceChildren();
    const live = el('p', 'pp-room__live', `${r.members.length} في الغرفة · ${r.status === 'live' ? 'متصل' : r.status === 'reconnecting' ? 'يعيد الاتصال…' : 'يتصل…'}`);
    live.dataset.on = String(r.status === 'live');
    body.append(live);
    for (const m of r.members) {
      const row = el('div', 'pp-room__row');
      const who = el('div', 'pp-room__who');
      const face = roomFace(m, `is-${m.state}`); face.append(el('i', 'pp-room__dot'));
      const names = el('div', 'pp-room__names');
      names.append(el('strong', null, m.me ? 'أنت' : m.name), el('small', `pp-room__state is-${m.state}`, [STATE_TEXT[m.state] ?? 'في الغرفة', m.source].filter(Boolean).join(' · ')));
      who.append(face, names);
      const where = el('div', 'pp-room__where');
      const pos = el('b', null, m.posMs == null ? '—' : clock(m.posMs)); pos.dataset.pos = m.userId; where.append(pos);
      const tags = el('span', 'pp-room__tags');
      if (m.host) tags.append(el('em', 'is-host', 'المضيف'));
      if (m.sameVersion === false) tags.append(el('em', 'is-warn', 'نسخة مختلفة'));
      if (synced && !m.host && m.driftMs != null) { const d = el('em', null, `فرق ${Math.abs(m.driftMs)}ms`); d.dataset.drift = m.userId; tags.append(d); }
      if (tags.childElementCount) where.append(tags);
      row.append(who, where);
      body.append(row);
    }
    for (const p of r.pending) {
      const row = el('div', 'pp-room__row is-pending');
      const who = el('div', 'pp-room__who');
      who.append(roomFace(p, 'is-pending'), el('span', 'pp-room__wait', `${p.name} · لم يدخل بعد`));
      row.append(who); body.append(row);
    }
    if (synced) {
      const v = state.videoOffsetMs ?? 0;
      const step = stepper('ديلاي فيديوي', `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v / 1000).toFixed(1)} ث`, (d) => cmd('video-offset', (state.videoOffsetMs ?? 0) + d * 500));
      step.classList.add('pp-room__offset');
      body.append(step, el('small', 'pp-sub-hint', 'مصدرك متقدم عن أصحابك؟ زِد (+). متأخر؟ نقّص (−).'));
    }
    const actions = el('div', 'pp-room__actions');
    if (r.host) {
      const mode = el('button', 'pp-room__btn'); mode.type = 'button'; mode.textContent = synced ? 'حوّلها منفصلة' : 'حوّلها متزامنة';
      mode.onclick = () => cmd('room-mode', synced ? 'free' : 'sync'); actions.append(mode);
    }
    const leave = el('button', 'pp-room__btn is-leave'); leave.type = 'button'; leave.textContent = 'اطلع من الغرفة';
    leave.onclick = () => { closeSheet(); cmd('room-leave'); };
    actions.append(leave); body.append(actions);
  }
  function showRoom() {
    roomBody = openSheet('room', 'مشاهدة معًا', state.room?.label || null, (body) => paintRoom(body), 'pp-sheet--room');
  }
  // PlayerActivity.pickFriend: «الجميع» (المجلس) أولًا ثم الأصدقاء؛ الاختيار يرسل فورًا ويؤكد برسالة قصيرة
  function showRecommend() {
    openSheet('recommend', state.movie ? 'رشّح الفيلم' : `رشّح الحلقة ${state.episode ?? ''}`, 'تصله في المجلس ويفتحها من عندك', (body) => {
      const send = (id, name) => { closeSheet(); cmd('recommend', id); toast(id ? `انرسلت لـ ${name}` : 'انرسلت للمجلس'); };
      body.append(sheetRow('الجميع', 'كل أصدقائك في المجلس', { lead: 'users', onClick: () => send(null, 'الجميع') }));
      for (const f of state.friends ?? []) {
        const row = sheetRow(f.displayName, null, { onClick: () => send(f.userId, f.displayName) });
        const face = el('span', 'pp-row-item__face', Array.from(f.displayName || '؟')[0]);
        row.prepend(face);
        body.append(row);
      }
      if (!(state.friends ?? []).length) body.append(el('p', 'pp-note', 'لا أصدقاء لك بعد. «الجميع» يرسلها إلى المجلس.'));
    });
  }
  // رسالة قصيرة فوق الأدوات (Toast كالـAPK message())
  const toastEl = el('div', 'pp-toast'); toastEl.setAttribute('role', 'status'); toastEl.hidden = true; root.append(toastEl);
  let toastTimer = 0;
  function toast(text) { toastEl.textContent = text; toastEl.hidden = false; timers.clearTimeout(toastTimer); toastTimer = timers.setTimeout(() => { toastEl.hidden = true; }, 2600); }
  const studio = createMomentStudio({ doc, root, cmd, timers, state: () => state, toast, icons: ICON, onClose: () => showControls() });
  // «انتهى المقطع»: آخر إطار يبقى ويهدأ، والفعلان عليه. لا عدّ تنازليًا للحلقة التالية (المقطع وسط الحلقة)
  const clipEnd = el('div', 'pp-clipend'); clipEnd.dir = 'rtl'; clipEnd.hidden = true;
  const clipAct = (cls, label, name) => { const b = el('button', cls, label); b.type = 'button'; b.onclick = (e) => { e.stopPropagation(); clipEnd.hidden = true; cmd(name); }; return b; };
  const clipOn = clipAct('pp-clipend__main', 'أكمل الحلقة', 'clip-on');
  clipEnd.append(clipOn, clipAct('pp-clipend__again', 'أعد المقطع', 'clip-again')); root.append(clipEnd);
  // PlayerActivity.showSkips
  function showSkips() {
    openSheet('skips', 'تخطي المقدمة والنهاية', null, (body) => {
      if (state.play) for (const [id, title] of [['intro', 'المقدمة'], ['outro', 'النهاية']]) body.append(block(title, words(SKIP_WISH.map(([v, name]) => [name, state.play[id] === v, v]), (v) => { setPlay(id, v); showSkips(); })));
      body.append(sheetRow('توقيت هذه الحلقة', state.skipStatus ?? '—'));
      body.append(sheetRow('إعادة جلب التوقيت', state.skipPending ? 'جارٍ الجلب…' : 'جرّب مجددًا بعد عودة الاتصال', { onClick: state.skipPending ? null : () => { cmd('skip-refetch'); } }));
    });
  }

  // ── قياس الشبكة كالـAPK (showNetwork + netSummary + metricRow) من أحداث المشغل والمحرك الحقيقية ──
  // ظهورها ضبط في الإعدادات، ويتبدل من هنا
  const chipOn = () => state.play?.net === true;
  const setChip = (on) => { state.play = { ...state.play, net: on }; cmd('set', { id: 'play.net', value: on }); };
  const mbps = (bps) => (Number.isFinite(bps) ? `${(bps * 8 / 1e6).toFixed(1)} Mbps` : '— Mbps');
  const secs = (ms) => (Number.isFinite(ms) ? (ms / 1000).toFixed(1) : '—');
  function netFacts() {
    const n = state.net ?? {}, st = n.stages ?? {};
    const torrent = Number.isFinite(n.peers) || st['engine-start'] != null;
    // التورنت: من بدء المحرك إلى بدء تنزيل الملف. غيره: من فتح الجلسة إلى أول إطار
    const prep = torrent ? (st.downloading != null && st['engine-start'] != null ? st.downloading - st['engine-start'] : null) : st.ready ?? null;
    const aheadS = Number.isFinite(n.aheadMs) ? Math.floor(n.aheadMs / 1000) : null;
    return { n, st, torrent, prep, aheadS };
  }
  function netSummary() {
    const { n, torrent, prep, aheadS } = netFacts();
    const iso = (t) => `\u2066${t}\u2069`; // عزل LTR: «1800 ms» و«13.5 Mbps» لا تتبعثر داخل سطر عربي
    return `${iso(prep != null ? `${prep} ms` : '— ms')} · ${iso(mbps(n.inputBps))} · ${aheadS ?? 0} ث${torrent && Number.isFinite(n.peers) ? ` · ${n.peers} مشارك` : ''}`;
  }
  const metricRow = (name, value, tone = 'text', wide = false) => {
    const r = el('div', `pp-metric pp-metric--${tone}${wide ? ' pp-metric--wide' : ''}`);
    const v = el('b', null, value); v.dir = wide ? 'rtl' : 'ltr';
    r.append(el('span', null, name), v);
    return r;
  };
  function paintNetwork(body) {
    const { n, st, torrent, prep, aheadS } = netFacts();
    body.replaceChildren();
    const warmed = (n.trace ?? []).some((e) => e.stage === 'source-selected' && e.mode === 'prewarmed');
    body.append(metricRow(torrent ? 'تجهيز التورنت' : 'زمن البدء', prep != null ? `${prep} ms` : warmed ? 'مُسخَّن قبل الضغط' : 'لم يُقس بعد', prep == null ? (warmed ? 'ok' : 'mute') : prep < 300 ? 'ok' : prep < 800 ? 'warn' : 'bad'));
    body.append(metricRow('السرعة الآن', mbps(n.inputBps)));
    body.append(metricRow('جاهز أمامك', aheadS != null ? `${aheadS} ثانية` : '—', aheadS == null ? 'mute' : aheadS >= 15 ? 'ok' : aheadS >= 5 ? 'warn' : 'bad'));
    if (torrent && Number.isFinite(n.diskAheadMs)) { const m = Math.floor(n.diskAheadMs / 60000), s = Math.floor(n.diskAheadMs / 1000) % 60; body.append(metricRow('جاهز على القرص', m ? `${m} د ${s} ث` : `${s} ثانية`, 'soft')); }
    if (Number.isFinite(n.videoHeight)) body.append(metricRow('الفيديو', `${n.videoHeight}p${Number.isFinite(n.videoBps) && n.videoBps > 0 ? ` · ${(n.videoBps / 1e6).toFixed(1)} Mbps` : ''}`, 'soft'));
    if (torrent) {
      body.append(metricRow('مشاركون متصلون', Number.isFinite(n.peers) ? `${n.peers}${Number.isFinite(n.seeds) ? ` (زارعون ${n.seeds})` : ''}` : '—', n.peers > 0 ? 'ok' : 'bad'));
      const need = Number.isFinite(n.videoBps) && n.videoBps > 0 ? n.videoBps / 8 : null;
      const tone = !Number.isFinite(n.torrentBps) ? 'mute' : need == null ? 'text' : n.torrentBps >= need * 1.5 ? 'ok' : n.torrentBps >= need ? 'warn' : 'bad';
      body.append(metricRow('تحميل التورنت', mbps(n.torrentBps), tone));
      if (need != null) body.append(metricRow('يحتاج الفيديو', mbps(need), 'soft'));
    }
    const at = (k) => (st[k] != null ? `+${secs(st[k])}` : '—');
    const line = [`تجهيز ${secs(st['player-load'] ?? st['player-start'])}`, torrent ? `المحرك ${at('engine-ready')}` : null, torrent ? `تحميل ${at('downloading')}` : null, `المشغّل ${at('player-start')}`, `إطار ${at('ready')}`].filter(Boolean).join(' · ') + ' ث';
    body.append(metricRow('تسلسل البدء', line, 'soft', true));
    // تشخيص كامل كالـAPK: من الضغط، ومُسخَّن أو بارد، ومراحل المحرك بزمنها؛ يُنسخ ويُرسل
    const text = diagnosticText(n);
    body.append(metricRow('البدء', text.split('\n')[1].replace('البدء: ', ''), 'soft', true));
    const copy = sheetRow('نسخ التشخيص', 'للإرسال: المراحل بزمنها من الضغط حتى أول صورة', { onClick: () => {
      Promise.resolve(globalThis.navigator?.clipboard?.writeText(text)).then(() => { copy.querySelector('small')?.replaceChildren('نُسخ'); }, () => { copy.querySelector('small')?.replaceChildren('تعذّر النسخ'); });
    } });
    body.append(copy);
    if (state.serverCode) body.append(metricRow('السيرفر', state.serverCode, 'mute'));
    body.append(sheetRow('إظهار القياس فوق الفيديو', 'زمن الاستجابة · السرعة · الجاهز', { on: chipOn(), onClick: () => {
      setChip(!chipOn());
      paintChip(); paintNetwork(body);
    } }));
  }
  let networkBody = null;
  function showNetwork() {
    networkBody = openSheet('network', 'الشبكة', 'قياس حي من طلبات هذا الفيديو نفسها', (body) => paintNetwork(body), 'pp-sheet--network');
  }
  // ── الحلقة التالية تلقائيًا (PlayerActivity.onEnded): بطاقة أسفل اليسار بعدّ تنازلي، «شغّل الآن» و«إلغاء» ──
  const nextCard = el('div', 'pp-next'); nextCard.dir = 'rtl'; nextCard.hidden = true; nextCard.setAttribute('role', 'status');
  const nextKicker = el('small', null, 'الحلقة التالية'), nextTitle = el('strong'), nextCount = el('span');
  const nextRow = el('div', 'pp-next__row');
  const nextNow = el('button', 'pp-next__btn pp-next__btn--primary', 'شغّل الآن'), nextCancel = el('button', 'pp-next__btn', 'إلغاء');
  nextNow.type = nextCancel.type = 'button';
  nextRow.append(nextNow, nextCancel);
  const nextText = el('span', 'pp-next__text'), nextPic = el('span', 'pp-next__pic');
  nextKicker.append(' خلال ', nextCount);
  nextText.append(nextKicker, nextTitle, nextRow); nextCard.append(nextText, nextPic);
  root.append(nextCard);
  let nextTimer = 0, knownDuration = 0, nextEligible = false;
  const stopNext = () => { timers.clearInterval?.(nextTimer); nextTimer = 0; nextCard.hidden = true; };
  const playNext = (n) => { stopNext(); cmd('episode', n); };
  nextNow.onclick = (e) => { e.stopPropagation(); playNext(Number(state.episode) + 1); };
  nextCancel.onclick = (e) => { e.stopPropagation(); stopNext(); };
  function startNext() {
    showControls(true);
    const seconds = state.play?.next ?? 10, n = Number(state.episode) + 1;
    // الغرفة يتحكم بها المضيف، والفيلم والحلقة الأخيرة بلا تالية
    if (seconds <= 0 || state.sleep?.done || state.together || state.movie || !(Number(state.total) >= n) || state.canChangeEpisode === false) return;
    let left = seconds;
    const info = state.episodeArt?.[n] ?? null, src = safeArt(info?.image);
    nextTitle.replaceChildren(`الحلقة ${n}`); if (info?.title) { const name = el('bdi', null, info.title); nextTitle.append(' · ', name); }
    nextPic.hidden = !src; nextPic.replaceChildren(); if (src) { const img = el('img'); img.alt = ''; img.onerror = () => { nextPic.hidden = true; }; img.src = src; nextPic.append(img); }
    const tick = () => { if (left <= 0) return playNext(n); nextCount.textContent = String(left); left--; };
    nextCard.hidden = false; tick();
    timers.clearInterval?.(nextTimer); nextTimer = timers.setInterval?.(tick, 1000) ?? 0;
  }

  // شريحة القياس فوق الفيديو (netChip في الـAPK): تبقى ظاهرة أثناء المشاهدة متى فُعّلت
  const netChip = el('div', 'pp-netchip'); netChip.dir = 'rtl'; netChip.hidden = true; netChip.setAttribute('aria-hidden', 'true');
  root.append(netChip);
  function paintChip() {
    netChip.hidden = !chipOn() || !!state.status?.error;
    if (!netChip.hidden) netChip.textContent = netSummary();
  }

  // ── لوحة المفاتيح: كلها تعود لـplayer.js (نفس اختصارات النافذة الرئيسية) ──
  doc.addEventListener('keydown', (e) => {
    // F11 belongs to the focused transparent Electron child window, not the main renderer.
    if (e.key === 'F11') { e.preventDefault(); showControls(); cmd('fullscreen'); return; }
    // «اللحظة» مفتوحة: Escape يرجعك إلى الفيديو، وبقية اختصارات المشغّل لا تعمل فوقها
    if (studio.active) { if (e.key === 'Escape') { e.preventDefault(); studio.close(); } return; }
    if (e.key === 'Escape' && !sheet.hidden) { e.preventDefault(); closeSheet(); return; }
    if (!sheet.hidden) {
      if (e.key === 'Tab') {
        const buttons = [...sheet.querySelectorAll('button:not([disabled]), input, [tabindex="0"]')];
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
      if (e.key === ' ' && e.target?.tagName === 'BUTTON') return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName ?? '')) return;
    if (sheet.hidden && ['c', 'C'].includes(e.key)) { e.preventDefault(); showSubtitles(); return; }
    if (sheet.hidden && ['h', 'H'].includes(e.key)) { e.preventDefault(); if (root.classList.contains('pp--shown')) hideControls(); else showControls(); return; }
    if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'f', 'F', 'Escape', 'm', 'M'].includes(e.key)) { e.preventDefault(); showControls(); cmd('key', e.key); }
  });

  const safeArt = (url) => (typeof url === 'string' && /^https:\/\//i.test(url) ? url : null);
  let stageMode = null, stageStart = 0, stageProgress = 0, stageEpoch = null, stageLogo = null, stageBgSrc = null;
  let stageTick = 0, stageNameTimer = 0, stageShowTimer = 0, stageHideTimer = 0;
  // WS1 (طلب المالك، 19 نوفمبر): قفزة كبيرة (دقيقة فأكثر) تُظهر شاشة الإطار والشعار فورًا كما عند فتح الفيديو، بدل بقاء
  // الإطار القديم ثوانيَ بلا علامة حتى ينفد كاش mpv. تختفي حين يعلن المشغّل وصول الموضع الجديد (seekDone).
  const FAR_SEEK_MS = 60000;
  let farSeek = null;
  const farSeekActive = () => farSeek != null && Date.now() - farSeek.at < 120000;
  const paintFill = () => {
    const p = stageMode === 'startup' ? stageProgress : 1;
    logoFill.style.clipPath = `inset(0 ${Math.round((1 - p) * 1000) / 10}% 0 0)`;
    stageName.style.opacity = stageMode === 'startup' ? String(0.35 + 0.65 * p) : '';
  };
  const advanceStage = () => {
    if (stageMode !== 'startup') return;
    const creep = Math.min(1 / 3, ((Date.now() - stageStart) / 15000) / 3);
    const next = Math.min(0.97, Math.max(stageProgress, Number(state.loadProgress) || 0, creep));
    if (next > stageProgress) { stageProgress = next; paintFill(); }
  };
  function paintArt() {
    const art = state.art ?? {}, bg = safeArt(art.backdrop), logo = safeArt(art.logo);
    if (bg !== stageBgSrc) {
      stageBgSrc = bg; stage.classList.remove('pp-stage--bg');
      if (bg) { stageBg.onload = () => { if (stageBgSrc === bg) stage.classList.add('pp-stage--bg'); }; stageBg.src = bg; } else stageBg.removeAttribute('src');
    }
    if (logo !== stageLogo) {
      stageLogo = logo; stageMark.hidden = true;
      if (logo) {
        logoFill.onload = () => { if (stageLogo !== logo) return; stageMark.hidden = false; stageName.hidden = true; timers.clearTimeout(stageNameTimer); };
        logoFill.onerror = () => { if (stageLogo === logo) { stageLogo = null; stageMark.hidden = true; if (stageMode) stageName.hidden = false; } };
        logoGhost.src = logoFill.src = logo;
      }
    }
    stageName.textContent = state.title ?? '';
    stage.setAttribute('aria-label', state.title ?? '');
  }
  function showStage(mode) {
    timers.clearTimeout(stageHideTimer);
    if (stageMode === mode && !stage.hidden) return;
    stageMode = mode;
    if (mode === 'startup') { stageStart = Date.now(); stageProgress = 0; }
    stage.className = `pp-stage pp-stage--${mode}${stageBgSrc && stage.classList.contains('pp-stage--bg') ? ' pp-stage--bg' : ''}`;
    stage.hidden = false;
    // الاسم بديل الشعار فقط إن لم يصل خلال نصف ثانية، فلا يومض نص ثم يُستبدل بالشعار
    timers.clearTimeout(stageNameTimer);
    if (stageMark.hidden) { stageName.hidden = true; stageNameTimer = timers.setTimeout(() => { if (stageMark.hidden && stageMode) stageName.hidden = false; }, 500); }
    timers.clearInterval?.(stageTick);
    if (mode === 'startup') stageTick = timers.setInterval?.(advanceStage, 200) ?? 0;
    paintFill();
  }
  function finishStage() {
    timers.clearInterval?.(stageTick); timers.clearTimeout(stageShowTimer); stageShowTimer = 0;
    if (!stageMode) return;
    // 100%: يكتمل الشعار ثم تتلاشى الشاشة عن الفيديو خلال ~300ms
    stageProgress = 1; paintFill();
    stage.classList.add('pp-stage--out');
    stageMode = null;
    stageHideTimer = timers.setTimeout(() => { if (!stageMode) { stage.hidden = true; stage.classList.remove('pp-stage--out'); } }, 300);
  }
  function paintStage() {
    paintArt();
    const failed = !!state.status?.error;
    const startup = !state.ready && !failed;
    const far = farSeekActive();
    const stalled = !!state.ready && ((!!state.buffering && !state.paused) || far) && !failed;
    if (startup) {
      timers.clearTimeout(stageShowTimer); stageShowTimer = 0;
      if (stageEpoch !== state.loadEpoch && stageMode === 'startup') { stageStart = Date.now(); stageProgress = 0; }
      stageEpoch = state.loadEpoch;
      showStage('startup'); advanceStage();
    } else if (stalled) {
      // أثناء المشاهدة بعد مهلة قصيرة فقط، فلا يومض الشعار مع كل توقف لحظي
      // القفزة البعيدة بعد 200ms (قفزة داخل المحمَّل تنتهي قبلها فلا تومض الشاشة)، والتوقف العادي بعد 450ms
      if (stageMode !== 'stalled' && !stageShowTimer) stageShowTimer = timers.setTimeout(() => { stageShowTimer = 0; if (state.ready && ((state.buffering && !state.paused) || farSeekActive())) showStage('stalled'); }, far ? 200 : 450);
      else if (stageMode === 'startup') finishStage();
    } else {
      timers.clearTimeout(stageShowTimer); stageShowTimer = 0;
      if (failed) { timers.clearInterval?.(stageTick); stageMode = null; stage.hidden = true; }
      else finishStage();
    }
    spinner.hidden = spinner.hidden || !stage.hidden;
  }

  function update(next) {
    const previous = state;
    state = { ...state, ...next };
    if (state.volume > 0) state.lastVolume = state.volume;
    root.dataset.tone = state.tone === 'cinema' ? 'cinema' : 'anime';
    titleEl.textContent = state.title ?? '';
    subEl.textContent = state.subtitle ?? '';
    const shape = state.paused || !state.ready ? 'play' : 'pause';
    if (playBtn.dataset.shape !== shape) {
      playBtn.dataset.shape = shape;
      morphA?.setAttribute('d', PLAY_MORPH[shape][0]);
      morphB?.setAttribute('d', PLAY_MORPH[shape][1]);
    }
    playBtn.setAttribute('aria-label', state.paused || !state.ready ? 'تشغيل' : 'إيقاف مؤقت');
    spinner.hidden = !(state.buffering || !state.ready) || !!state.status?.error;
    root.classList.toggle('pp--loading', !state.ready);
    status.textContent = state.status?.text ?? '';
    status.dataset.error = String(!!state.status?.error);retry.hidden=!state.status?.error;
    // Keep avatars visible in the native overlay: the main window is underneath mpv.
    const people=(Array.isArray(state.people)?state.people:[])
      .filter(p=>p&&p.userId).sort((a,b)=>Number(!!b.host)-Number(!!a.host));
    peopleButton.hidden=people.length===0;
    const faces=people.slice(0,3).map(p=>{
      const face=el('span', 'pp-person'+(p.state==='failed'?' is-failed':p.state==='preparing'||p.state==='buffering'?' is-busy':' is-ready'));
      face.title=`${p.name} · ${p.state==='ready'?'جاهز':p.state==='preparing'?'يجهّز':p.state==='buffering'?'ينتظر البيانات':p.state==='failed'?'تعذّر':p.state==='playing'?'يشاهد':'في الغرفة'}`;
      const letter=el('span','pp-person__letter',Array.from(String(p.name||'؟'))[0]||'؟');
      face.append(letter);
      if(typeof p.avatarKey==='string' && /^(?:https?:\/\/|data:image\/)/i.test(p.avatarKey)){
        const img=el('img','pp-person__img');img.alt='';img.loading='lazy';
        img.onerror=()=>img.remove();img.src=p.avatarKey;face.append(img);
      }
      return face;
    });
    if(people.length>3)faces.push(el('span','pp-person-more',`+${people.length-3}`));
    const key=JSON.stringify(people.map(p=>[p.userId,p.name,p.avatarKey,p.state,p.host]));
    if(key!==peopleKey){peopleKey=key;peopleButton.replaceChildren(...faces);}
    peopleButton.setAttribute('aria-label',`في الغرفة ${people.length} · عرض المشاركين`);
    momentBtn.hidden = !state.canMoment;
    studio.update(state, previous);
    const ended = Boolean(state.ready && state.ended && state.clip && Math.abs((state.position ?? 0) - state.clip.end) < 2000);
    if (ended !== !clipEnd.hidden) { clipEnd.hidden = !ended; clipOn.textContent = state.movie ? 'أكمل الفيلم' : 'أكمل الحلقة'; if (ended) { hideControls(); clipEnd.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.exit, easing: EASE.move }); } }
    audioBtn.hidden=!(state.audio??[]).length;
    paintJump();
    if (state.askAudio && !previous.askAudio) showAudio();
    nextBtn.hidden = state.movie || !(Number(state.total) > Number(state.episode));
    nextBtn.disabled = state.canChangeEpisode === false;
    qualityBadge.textContent = state.qualityLabel || badgeOf(state.quality);
    episodesBtn.hidden = state.movie || !(Number(state.total) > 1);
    volRange.value = String(state.volume ?? 100);
    volRange.style.background = `linear-gradient(to right, var(--paint) ${state.volume ?? 100}%, var(--veil-4) 0)`;
    volBtn.innerHTML = (state.volume ?? 100) > 0 ? ICON.volume : ICON.mute;
    frame.box.hidden = state.frame == null || state.fullscreen === true; if (!frame.box.hidden) frame.show(state.frame.maximized === true);
    fullTop.innerHTML = state.fullscreen ? ICON.fullExit : ICON.full;
    if (state.skip) { skipBtn.hidden = false; skipBtn.textContent = state.skip; } else skipBtn.hidden = true;
    if (farSeek && (state.seekDone ?? 0) !== farSeek.done) farSeek = null;
    paintTime();
    paintStage();
    if (offsetOut && openKind === 'more') { const v = state.videoOffsetMs ?? 0; offsetOut.textContent = `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v / 1000).toFixed(1)} ث`; }
    if (openKind === 'servers' && JSON.stringify([previous.routes,previous.routesDone,previous.candidate,previous.ready]) !== JSON.stringify([state.routes,state.routesDone,state.candidate,state.ready])) paintServers();
    if (openKind === 'episodes' && episodesBody && JSON.stringify(previous.episodeArt) !== JSON.stringify(state.episodeArt)) { const at = episodesBody.scrollTop; episodesPaint(episodesBody); episodesBody.scrollTop = at; }
    paintChip();
    if (state.loadEpoch !== previous.loadEpoch) hidePreview();
    if (preview.classList.contains('is-on') && state.thumb !== previous.thumb && state.thumb?.ms === previewWant && state.thumb?.src) { previewImg.src = state.thumb.src; preview.classList.add('has-img'); }
    if (state.loadEpoch !== previous.loadEpoch || state.episode !== previous.episode) {
      knownDuration = 0;
      nextEligible = false;
      stopNext();
    }
    if (state.ready && !state.ended && !state.status?.error && Number.isFinite(state.duration)) {
      knownDuration = Math.max(knownDuration, state.duration);
    }
    // قد يبلغ mpv عن EOF بعد انقطاع المصدر. قارنه بمدة رُصدت قبل النهاية.
    const remaining = knownDuration - state.position;
    const confirmedEnd = state.ready && state.ended && !state.buffering && !state.status?.error
      && knownDuration > 0 && remaining >= -1000 && remaining <= 2000
      && Math.abs(state.duration - knownDuration) <= 2000;
    if (confirmedEnd && !nextEligible) startNext();
    else if (!confirmedEnd && nextEligible) stopNext();
    nextEligible = confirmedEnd;
    if (openKind === 'room' && roomBody) {
      // الموضع والفرق يتغيران مع كل تقرير: يُحدَّثان في مكانهما، ولا يُعاد بناء اللوحة (والزر تحت الفأرة) إلا إن تغيّر ما فيها
      const shape = (s) => JSON.stringify([s.room && { ...s.room, members: s.room.members.map(({ posMs, driftMs, ...m }) => ({ ...m, drift: driftMs != null })) }, s.videoOffsetMs]);
      if (shape(previous) !== shape(state)) paintRoom(roomBody);
      else {
        const byId = new Map((state.room?.members ?? []).map((m) => [m.userId, m]));
        for (const n of roomBody.querySelectorAll('[data-pos]')) { const m = byId.get(n.dataset.pos); if (m) n.textContent = m.posMs == null ? '—' : clock(m.posMs); }
        for (const n of roomBody.querySelectorAll('[data-drift]')) { const m = byId.get(n.dataset.drift); if (m?.driftMs != null) n.textContent = `فرق ${Math.abs(m.driftMs)}ms`; }
      }
    }
    if (openKind === 'network' && networkBody && JSON.stringify([previous.net, previous.serverCode]) !== JSON.stringify([state.net, state.serverCode])) paintNetwork(networkBody);
    if (openKind === 'skips' && (previous.skipStatus !== state.skipStatus || previous.skipPending !== state.skipPending)) showSkips();
    if (openKind === 'subtitles' && subtitlesBody && (JSON.stringify(previous.subtitles) !== JSON.stringify(state.subtitles) || previous.subtitleDelay !== state.subtitleDelay || JSON.stringify(previous.play) !== JSON.stringify(state.play) || previous.subtitleSize !== state.subtitleSize || previous.subtitlePosition !== state.subtitlePosition || previous.subtitleBackground !== state.subtitleBackground)) subtitlesPaint(subtitlesBody);
    // بدأ التشغيل أو استؤنف: يبدأ عدّاد الإخفاء (كان لا يبدأ إلا بعد إيقاف ثم تشغيل)
    hideBtn.hidden = !(state.ready && state.paused);
    if (!state.ready) { if (!root.classList.contains('pp--shown') || previous.ready !== state.ready) showControls(true); }
    else if (state.paused) { if (previous.paused !== state.paused || previous.ready !== state.ready) showControls(); }
    else if (previous.paused || !previous.ready) showControls();
  }
  showControls(true);
  return { root, update, closeSheet, open: { servers: showServers, episodes: showEpisodes, quality: showQuality, subtitles: showSubtitles, audio: showAudio, speed: showSpeed, more: showMore, skips: showSkips, network: showNetwork, recommend: () => showRecommend(), room: () => showRoom() } };
}

// تشغيل حقيقي داخل نافذة الطبقة (overlay-preload.cjs يعرّف VantaraOverlay)
const api = globalThis.VantaraOverlay;
if (api && globalThis.document?.body) {
  const view = createOverlayView(document, (message) => api.send(message));
  api.onState((message) => {
    if (message?.reset) view.closeSheet();
    view.update(message);
  });
  globalThis.VantaraOverlayView = view;
}
