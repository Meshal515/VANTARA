/** معاينات الضبط: ما سيعمل فعلًا، بالدوال التي يختار بها المشغّل نفسها. صورة من أعمال الشخص، والقيمة فوقها. */
import { autoSubtitles, chooseAudio } from '../../lib/track-choice.js';
import { playerTune } from '../../lib/tune/player.js';
import { language } from '../../lib/languages.js';
import { pref } from '../../lib/prefs.js';
import { bestRoute } from '../../lib/route-validity.js';
import { describe, qualityLabel } from '../server-sheet.js';
import { letterBubble, letterSvg, lettersReady, loadFace, moodReady } from '../../lib/lettering.js';
import { basePack, voicedPack } from '../../lib/tune/lettering.js';
import { READ_BACKGROUNDS, readerSettings } from '../../lib/tune/reading.js';
import { DUR, SHIFT, run } from '../motion-system.js';

const SAMPLE = { anime: { country: 'JP', tracks: ['ru', 'ja', 'en', 'ar'] }, cinema: { country: 'South Korea', tracks: ['ru', 'ko', 'en', 'ar'] } };
const LINE = {
  ar: 'لن أستسلم الآن.', en: 'I won’t give up now.', ja: 'まだ諦めない。', ko: '아직 포기하지 않아.', zh: '我还不会放弃。', fr: 'Je n’abandonne pas.', es: 'No me rendiré ahora.', tr: 'Şimdi pes etmem.', de: 'Ich gebe nicht auf.',
  it: 'Non mi arrendo ora.', pt: 'Não vou desistir agora.', ru: 'Я не сдамся.', hi: 'मैं हार नहीं मानूँगा।', fa: 'الان تسلیم نمی‌شوم.', ur: 'میں ہار نہیں مانوں گا۔', id: 'Aku takkan menyerah.',
};
/** جملة تُسمع بصوتها: [النص، النبرة، نوع الفقاعة، دورها]. */
const BUBBLE = { speech: ['سأعود قبل الغروب، لا تنتظروني.', 'calm', 'speech', 'speech'], thought: ['لماذا أشعر أنني رأيته من قبل؟', undefined, 'thought', 'speech'], narration: ['بعد ثلاث سنوات، في العاصمة.', undefined, 'narration', 'narration'], shout: ['ابتعدوا عنه الآن!', 'shout', 'speech', 'speech'], rage: ['لن أسامحك أبدًا!', 'rage', 'speech', 'speech'], whisper: ['لا ترفع صوتك.', 'whisper', 'speech', 'speech'], fun: ['من أكل نصيبي؟', 'playful', 'speech', 'speech'], dread: ['لا أحد يقف في وجهي.', 'lord', 'speech', 'speech'] };
const DEVICE_FACE = 'system-ui, sans-serif';
/**
 * قائمة خطوط كاملة لخط ترجمة، ويُحمَّل عند أول حاجة. كانت تنتهي بـ`inherit`، وهي كلمة لا تُقبل داخل قائمة: يرمي المتصفح السطر كله
 * بصمت فلا يتغير الخط مهما اختير (المالك، 31 ديسمبر 2026).
 */
export function fontOf(id) { if (id === 'device' || id === 'pack') return DEVICE_FACE; const { family } = loadFace(id); return `"${family}", ${DEVICE_FACE}`; }

/** اسم الخيار بشكله: الخط بخطه. */
export function faceOf(def, o, name) { if (def.look === 'font' && o.id !== 'device' && o.id !== 'pack') name.style.fontFamily = fontOf(o.id); }
/** «شكل الترجمة» قيمته شكلها نفسه. */
faceOf.sample = (el) => {
  const v = el('span', 'value tn-sample', 'هكذا');
  Object.assign(v.style, { fontFamily: fontOf(pref('subs.font')), color: `#${pref('subs.color')}`, fontWeight: pref('subs.bold') ? '700' : '400' });
  return v;
};

let ruler = null;
/** حجم حرف الترجمة ببكسل الصفحة كما يرسمه المشغّل: أندرويد 18 نقطة، وويندوز 40 من 720 تشمل ارتفاع السطر كله (libass). */
export function subtitlePx({ desktop, height, size, face }) {
  if (!desktop) return 18 * (size / 100);
  ruler ??= document.createElement('canvas').getContext?.('2d') ?? null;
  let tall = 1.35;
  if (ruler) { ruler.font = `100px ${face}`; const m = ruler.measureText('لا'); tall = ((m.fontBoundingBoxAscent ?? 0) + (m.fontBoundingBoxDescent ?? 0)) / 100 || tall; }
  return (height * (40 / 720) * (size / 100)) / tall;
}

function scene(el, cls = '') {
  const node = el('section', `tn-scene ${cls}`.trim());
  const pic = el('span', 'tn-pic');
  node.append(pic);
  return { node, picture(src) {
    node.classList.toggle('is-bare', !src);
    if (!src || pic.dataset.src === src) return;
    pic.dataset.src = src;
    pic.replaceChildren(Object.assign(new Image(), { src, alt: '', decoding: 'async' }));
  } };
}
const swap = (n) => run(n, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, fill: 'backwards' });

const VIEWS = {
  /** فقاعة يرسمها خطّاط الترجمة نفسه (lib/lettering.js) بخط الصوت وحجمه وثقله الآن. */
  bubble({ el, row }) {
    const node = el('section', 'tn-scene tn-bubble');
    const [text, mood, kind, role] = BUBBLE[row.voice] ?? BUBBLE.speech;
    let was = '', turn = 0;
    return { node, update() {
      const pack = voicedPack(basePack() ?? 'murim');
      if (pack === was) return;
      was = pack;
      const mine = ++turn;
      void Promise.all([lettersReady(pack), moodReady(pack, mood, kind)]).catch(() => {}).then(() => {
        if (mine !== turn) return;
        const W = 720, H = 300, style = { role, size: 58, fill: '#111111', stroke: null, glow: null, slant: 0, rotate: 0, weight: 700, paper: '#ffffff', flat: true, rows: { top: 40, step: 4, cx: W / 2, cy: H / 2, half: Array.from({ length: 55 }, (_, i) => Math.round(300 * Math.sqrt(Math.max(0.05, 1 - (((i + 0.5) / 55) * 2 - 1) ** 2)))) } };
        const plan = letterBubble({ style }, text, { pageWidth: 1080, pack, mood, kind });
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), shape = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
        svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', text);
        for (const [k, v] of Object.entries({ cx: W / 2, cy: H / 2, rx: 340, ry: 136, fill: '#ffffff' })) shape.setAttribute(k, String(v));
        svg.append(shape, ...(plan ? [letterSvg(plan, 'preview')] : []));
        node.replaceChildren(svg);
        if (mine > 1) swap(svg);
      });
    } };
  },
  /** صفحتان من أعماله كما سيراهما: اتجاههما ومسافتهما وما حولهما وسطوعهما. */
  reading({ el, art }) {
    const node = el('section', 'tn-scene tn-read'), pages = el('div', 'tn-pages');
    node.append(pages);
    const cards = [1, 2].map((n) => { const p = el('span', 'tn-page'); p.append(el('b', null, String(n))); return p; });
    pages.append(...cards);
    let was = '';
    return { node, update() {
      const v = readerSettings(), src = art?.('manga', 'cover') ?? null, now = JSON.stringify([v.mode, v.dir, v.double]);
      node.style.setProperty('--rd-bg', READ_BACKGROUNDS.find((b) => b.id === v.bg)?.hex ?? '#000');
      node.style.setProperty('--rd-dim', String(1 - v.dim / 100));
      node.style.setProperty('--page-gap', `${v.gap}px`);
      node.dataset.mode = v.mode; node.dataset.dir = v.dir; node.dataset.fit = v.fit;
      // عرض الصفحة من عرض شاشتك: كان الخيار بلا أثر هنا
      node.style.setProperty('--page-w', v.width === 'full' ? '100%' : `${Math.min(100, (Number(v.width) / (globalThis.innerWidth || 390)) * 100).toFixed(1)}%`);
      if (src) for (const c of cards) if (!c.querySelector('img')) c.prepend(Object.assign(new Image(), { src, alt: '', decoding: 'async' }));
      if (was && was !== now) swap(pages);
      was = now;
    } };
  },
  /** ملف فيه ما في أكثر الملفات (الروسية أولًا)، وما يعمل منه بترتيبك. */
  voices({ el, art, section, row }) {
    const at = row.section ?? (section === 'cinema' ? 'cinema' : 'anime');
    const { node, picture } = scene(el);
    const file = el('div', 'tn-file'), line = el('div', 'tn-line');
    node.append(file, line);
    let was = '';
    return { node, update() {
      const sample = SAMPLE[at], tune = playerTune({ section: at, country: sample.country });
      const tracks = sample.tracks.map((id, i) => ({ id, lang: id, isDefault: i === 0 }));
      const { id: on, why } = chooseAudio(tracks, tune.audio), ask = why === 'outside' && tune.audio.ask;
      const sub = autoSubtitles(tracks.find((t) => t.id === on), tune.subs)[0]?.id ?? null, now = `${on}|${ask}|${sub}`;
      if (now === was) return;
      const moved = Boolean(was);
      was = now;
      picture(art?.(at, 'wide'));
      file.replaceChildren(...tracks.map((t) => el('span', !ask && t.id === on ? 'is-on' : null, language(t.id).name)));
      line.textContent = sub ? LINE[sub] ?? language(sub).native : '';
      line.hidden = !sub;
      line.dir = 'auto';
      node.setAttribute('aria-label', ask ? 'يسألك أي صوت تريد' : `يعمل ${language(on).name}${sub ? `، والترجمة ${language(sub).name}` : '، بلا ترجمة'}`);
      if (moved) for (const n of [file.querySelector('.is-on'), line]) if (n) swap(n);
    } };
  },
  /**
   * قطعة من الشاشة وأنت تشاهد، بحجمها الحقيقي (1:1): الحرف هنا بمقاس الحرف في المشغّل على هذا الجهاز. كانت الشاشة كلها مصغّرة
   * والحرف ضعف نسبته، فما يُختار هنا يُرى هناك أصغر. الأرقام من المشغّلين: `SubtitleView.kt` و`subtitleStyle` في player-tune.mjs.
   */
  subtitle({ el, art, section, row }) {
    const { node, picture } = scene(el, 'tn-screen'), stage = el('div', 'tn-full'), line = el('div', 'tn-cue');
    line.append('وصلنا أخيرًا.', el('br'), 'لا تلتفت خلفك.');
    stage.append(node.firstChild, line);
    node.append(stage);
    node.setAttribute('aria-label', 'الترجمة كما ستظهر في المشغّل، بحجمها الحقيقي');
    const w = () => globalThis.innerWidth || 390, h = () => globalThis.innerHeight || 844;
    const desktop = Boolean(globalThis.VantaraDesktop);
    let drawn = 0;
    const draw = () => {
      const long = Math.max(w(), h()), short = Math.min(w(), h());
      const px = subtitlePx({ desktop, height: short, size: pref('subs.size'), face: fontOf(pref('subs.font')) }), at = (pref('subs.pos') / 100) * short;
      Object.assign(stage.style, { width: `${long}px`, height: `${short}px` });
      const edge = pref('subs.edge'), k = desktop ? short / 720 : 1, box = pref('subs.box');
      Object.assign(line.style, {
        fontFamily: fontOf(pref('subs.font')), fontSize: `${px.toFixed(2)}px`, color: `#${pref('subs.color')}`, fontWeight: pref('subs.bold') ? '700' : '400', bottom: `${at.toFixed(1)}px`,
        webkitTextStroke: edge === 'outline' ? `${(desktop ? 6.4 * k : 3.2).toFixed(1)}px #000` : '', textShadow: edge === 'shadow' ? '0 1px 4px #000' : 'none',
      });
      line.dataset.box = box;
      // ارتفاع فوق حافة القطعة: ننزل بالمشهد حتى يبقى السطر أمام العين
      const room = node.clientHeight || 0, top = at + line.offsetHeight + 12;
      stage.style.transform = `translate3d(-50%, ${room && top > room ? Math.round(top - room) : 0}px, 0)`;
    };
    return { node, update() {
      picture(art?.(row?.section ?? (section === 'cinema' ? 'cinema' : 'anime'), 'wide'));
      draw();
      // الخط يصل بعد لحظة أول مرة، ومقاسه يُقاس به
      const mine = ++drawn;
      void globalThis.document?.fonts?.load?.(`20px ${fontOf(pref('subs.font'))}`, 'لا').then(() => { if (mine === drawn && node.isConnected) draw(); }, () => {});
      (globalThis.requestAnimationFrame ?? setTimeout)(() => { if (mine === drawn && node.isConnected) draw(); });
    } };
  },
  /** أربعة سيرفرات معروفة، والأفضل لك منها بالترتيب الذي في ورقة السيرفرات. */
  servers({ el }) {
    const node = el('section', 'tn-servers');
    const base = { state: 'READY', sourceId: 'x' };
    const routes = [
      { ...base, id: 'a', name: 'مباشر', quality: 720, probed: true, probeMs: 700, type: 'direct' },
      { ...base, id: 'b', name: 'مباشر', quality: 1080, probed: true, probeMs: 3200, type: 'direct' },
      { ...base, id: 'c', name: 'تورنت', quality: 1080, type: 'torrent', infoHash: 'c', runtimeReady: true, seeders: 900, label: 'x 1080p H264 💾 1.4 GB' },
      { ...base, id: 'd', name: 'تورنت', quality: 2160, type: 'torrent', infoHash: 'd', runtimeReady: true, seeders: 260, label: 'x 2160p HEVC 💾 7 GB' },
    ];
    let was = null;
    return { node, update() {
      const best = bestRoute(routes, (r) => describe(r))?.id ?? null;
      if (best === was) return;
      const moved = was !== null;
      was = best;
      node.replaceChildren(...routes.map((r) => { const n = el('div', r.id === best ? 'is-on' : null); n.append(el('strong', null, qualityLabel(r.quality)), el('small', null, `${r.name}، ${r.id === 'a' ? 'فوري' : r.id === 'b' ? 'سريع' : r.id === 'c' ? 'سريع' : 'أبطأ'}`)); return n; }));
      node.setAttribute('aria-label', `الأفضل لك ${routes.find((r) => r.id === best)?.quality ?? ''}`);
      if (moved) swap(node.querySelector('.is-on'));
    } };
  },
};
export function createPreview(kind, ctx) { const v = VIEWS[kind](ctx); v.node.classList.add('tn-view'); v.update(); return v; }
