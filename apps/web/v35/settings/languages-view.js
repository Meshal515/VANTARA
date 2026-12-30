/**
 * معاينة «اللغات»: ملف فيه ما في أكثر الملفات (الروسية أولًا)، وما سيعمل منه بترتيبك الآن. الاختيار من الدالة التي يختار
 * بها المشغّل نفسها، فما تراه هنا هو ما تسمعه.
 */
import { autoSubtitles, chooseAudio } from '../../lib/track-choice.js';
import { playerTune } from '../../lib/tune/player.js';
import { language } from '../../lib/languages.js';
import { DUR, SHIFT, run } from '../motion-system.js';

const SAMPLE = { anime: { country: 'JP', tracks: ['ru', 'ja', 'en', 'ar'] }, cinema: { country: 'South Korea', tracks: ['ru', 'ko', 'en', 'ar'] } };
const LINE = {
  ar: 'لن أستسلم الآن.', en: 'I won’t give up now.', ja: 'まだ諦めない。', ko: '아직 포기하지 않아.', zh: '我还不会放弃。', fr: 'Je n’abandonne pas.', es: 'No me rendiré ahora.', tr: 'Şimdi pes etmem.', de: 'Ich gebe nicht auf.',
  it: 'Non mi arrendo ora.', pt: 'Não vou desistir agora.', ru: 'Я не сдамся.', hi: 'मैं हार नहीं मानूँगा।', fa: 'الان تسلیم نمی‌شوم.', ur: 'میں ہار نہیں مانوں گا۔', id: 'Aku takkan menyerah.',
};

export function languagesView({ el, art, tab }) {
  const node = el('section', 'tn-view tn-scene');
  node.setAttribute('aria-live', 'polite');
  const pic = el('span', 'tn-pic');
  const top = el('div', 'tn-file');
  const line = el('p', 'tn-line');
  node.append(pic, top, line);
  let was = '';
  function update(fresh = false) {
    const section = tab(), sample = SAMPLE[section];
    // المعاينة لعملها المثال وحده، بلا عمل بعينه
    const tune = playerTune({ section, country: sample.country });
    const tracks = sample.tracks.map((id, i) => ({ id, lang: id, isDefault: i === 0 }));
    const { id: on, why } = chooseAudio(tracks, tune.audio);
    const ask = why === 'outside' && tune.audio.ask;
    const sub = autoSubtitles(tracks.find((t) => t.id === on), tune.subs)[0]?.id ?? null;
    const now = `${section}|${on}|${ask}|${sub}`;
    if (now === was && !fresh) return;
    const moved = was && now !== was;
    was = now;
    const src = art?.(section, 'wide');
    if (src && pic.dataset.src !== src) { pic.dataset.src = src; const img = Object.assign(new Image(), { src, alt: '', decoding: 'async' }); pic.replaceChildren(img); }
    node.classList.toggle('is-bare', !src);
    top.replaceChildren(el('small', null, ask ? 'لا لغة من قائمتك هنا، فيسألك' : 'ملف بهذه الأصوات، ويعمل منها'), ...tracks.map((t) => el('span', !ask && t.id === on ? 'is-on' : null, language(t.id).name)));
    line.textContent = sub ? LINE[sub] ?? language(sub).native : '';
    line.hidden = !sub;
    line.dir = 'auto';
    node.setAttribute('aria-label', ask ? 'يسألك أي صوت تريد' : `الصوت ${language(on).name}${sub ? `، والترجمة ${language(sub).name}` : '، بلا ترجمة'}`);
    if (moved) for (const n of [top.querySelector('.is-on'), line]) run(n, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, fill: 'backwards' });
  }
  update();
  return { node, update };
}
