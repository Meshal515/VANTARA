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
const BUBBLE = { speech: ['سأعود قبل الغروب، لا تنتظروني.', 'calm', 'speech', 'speech'], thought: ['لماذا أشعر أنني رأيته من قبل؟', undefined, 'thought', 'speech'], narration: ['بعد ثلاث سنوات، في العاصمة.', undefined, 'narration', 'narration'], shout: ['ابتعدوا عنه الآن!', 'shout', 'speech', 'speech'], rage: ['لن أسامحك أبدًا!', 'rage', 'speech', 'speech'], whisper: ['لا ترفع صوتك.', 'whisper', 'speech', 'speech'], fun: ['من أكل نصيبي؟', 'playful', 'speech', 'speech'], dread: ['اركعوا أمام ملككم.', 'lord', 'speech', 'speech'] };
/** عائلة CSS لخط ترجمة، ويُحمَّل عند أول حاجة. */
export function fontOf(id) { if (id === 'device' || id === 'pack') return ''; const { family } = loadFace(id); return `"${family}", `; }

/** اسم الخيار بشكله: الخط بخطه. */
export function faceOf(def, o, name) { if (def.look === 'font') name.style.fontFamily = `${fontOf(o.id)}var(--font, inherit)`; }
/** «شكل الترجمة» قيمته شكلها نفسه. */
faceOf.sample = (el) => {
  const v = el('span', 'value tn-sample', 'هكذا');
  Object.assign(v.style, { fontFamily: `${fontOf(pref('subs.font'))}inherit`, color: `#${pref('subs.color')}`, fontWeight: pref('subs.bold') ? '800' : '500' });
  return v;
};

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
      node.dataset.mode = v.mode; node.dataset.dir = v.dir; node.dataset.fit = v.fit; node.dataset.width = v.width;
      if (src) for (const c of cards) if (!c.querySelector('img')) c.prepend(Object.assign(new Image(), { src, alt: '', decoding: 'async' }));
      if (was && was !== now) swap(pages);
      was = now;
    } };
  },
  /** ملف فيه ما في أكثر الملفات (الروسية أولًا)، وما يعمل منه بترتيبك. */
  voices({ el, art, section, row }) {
    const at = row.section ?? (section === 'cinema' ? 'cinema' : 'anime');
    const { node, picture } = scene(el);
    const file = el('div', 'tn-file'), line = el('p', 'tn-line');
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
  /** الترجمة فوق مشهد بنسبة الفيديو نفسها: خطها وحجمها ولونها وحدها وارتفاعها كما سيرسمها المشغّل. */
  subtitle({ el, art, section }) {
    const { node, picture } = scene(el, 'tn-screen');
    const line = el('p', 'tn-cue');
    line.append(el('span', null, 'وصلنا أخيرًا.'), el('br'), el('span', null, 'لا تلتفت خلفك.'));
    node.append(line);
    node.setAttribute('aria-label', 'الترجمة بشكلها الآن');
    return { node, update() {
      const box = pref('subs.box'), edge = pref('subs.edge');
      picture(art?.(section === 'cinema' ? 'cinema' : 'anime', 'wide'));
      node.style.setProperty('--cue-size', String(pref('subs.size') / 100));
      node.style.setProperty('--cue-rise', `${pref('subs.pos')}%`);
      Object.assign(line.style, { fontFamily: `${fontOf(pref('subs.font'))}inherit`, color: `#${pref('subs.color')}`, fontWeight: pref('subs.bold') ? '700' : '400' });
      line.dataset.box = box;
      line.dataset.edge = edge;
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
