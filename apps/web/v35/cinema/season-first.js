// نمط «الموسم أولًا» (المعرّف series): المواسم علب على رف (اختيار المالك من ثمانية تصورات، 31 ديسمبر 2026).
//   الرف     كعب لكل موسم باسمه مكتوبًا بطوله، والموسم المفتوح علبة عريضة بينها بصورته كاملة.
//   التبديل  تضغط كعبًا فينفتح مكانه وينغلق الأول: النافذة تتسع والصورة خلفها ثابتة المقاس، فلا يتمدد وجه (turn).
//   الزر     فعل واحد للموسم المفتوح، تحت الرف. والحلقات بعده كما هي.
// الصور من لقطات الحلقات نفسها. الشكل في season-world.css، والمدد والمنحنيات من motion-system.js.
import { DUR, EASE, SHIFT, drag, reduced, run } from '../motion-system.js';
import { sharpFrame } from '../../lib/same-frame.js';

const ORDER = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر', 'الثامن عشر', 'التاسع عشر', 'العشرون'];
/** اسم الموسم على علبته: «الموسم الثالث»، وبعد العشرين رقمه. */
export const seasonTitle = (n) => (n === 0 ? 'إضافات' : `الموسم ${ORDER[n - 1] ?? n}`);
export const episodesAr = (n) => (n === 1 ? 'حلقة واحدة' : n === 2 ? 'حلقتان' : n % 100 >= 3 && n % 100 <= 10 ? `${n} حلقات` : `${n} حلقة`);

/**
 * صور الموسم بالترتيب: أول ثلاث لقطات منه، ثم خلفية العمل وملصقه. لقطة 780 تكفي رقمًا على الشاشة؛
 * والأوضح منها للمشهد وحده (`picture`)، ففكّها لعشرة مواسم معًا حمل بلا فرق يُرى.
 */
export function seasonArt(m, season) {
  const shots = season.episodes.map((e) => e.thumb).filter(Boolean).slice(0, 3);
  return [...new Set([...shots, m.background, m.poster].filter(Boolean))];
}

/** صورة العلبة: موسم وحيد لا يُميَّز عن غيره، فصورته خلفية العمل نفسها. وغيره لقطة الحلقة التي وقفت عندها (`at`)، وإلا أول لقطاته. */
export function sceneArt(m, season, alone = false, at = null) {
  if (alone && m.background) return { src: m.background, rest: [m.poster].filter(Boolean) };
  const here = at == null ? null : season.episodes.find((e) => e.n === at);
  const [src, ...rest] = [...new Set([here?.thumb, ...seasonArt(m, season)].filter(Boolean))];
  return { src: src ?? null, rest };
}

/** الحلقة التي يكمل منها هذا الموسم: التي وقفت فيها، وإلا أول ما لم يُشاهد مما عُرض، وإلا أول حلقة. */
export function seasonNext(season, { seen, record, now }) {
  const aired = season.episodes.filter((e) => !(e.released && e.released > now));
  const at = aired.find((e) => !seen(e.n) && (record(e.n)?.position ?? 0) > 5000) ?? aired.find((e) => !seen(e.n)) ?? aired[0];
  if (!at) return null;
  const started = aired.some((e) => seen(e.n)) || (record(at.n)?.position ?? 0) > 5000;
  return { episode: at.n, position: seen(at.n) ? 0 : record(at.n)?.position ?? 0, again: aired.every((e) => seen(e.n)), started };
}

/** أول حلقة لم تُعرض بعد في هذا الموسم. */
export const seasonSoon = (season, now) => season.episodes.filter((e) => e.released && e.released > now).sort((a, b) => a.released - b.released)[0] ?? null;

/** نقاط الحركة: خطية بين كل اثنتين، وقريبة بما يكفي ليبقى مقلوب العرض صحيحًا بينها. */
const STEPS = 40;
/** منحنى الصفحات (0.4, 0, 0.2, 1) محسوبًا: الصورة تعاكس نافذتها في كل نقطة، فلا يصلح لهما منحنى المتصفح. */
export function pageCurve(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 24; i += 1) { const x = 3 * (1 - u) ** 2 * u * 0.4 + 3 * (1 - u) * u * u * 0.2 + u ** 3; if (x < t) lo = u; else hi = u; u = (lo + hi) / 2; }
  return 3 * (1 - u) * u * u + u ** 3;
}
/**
 * علبة من مستطيل إلى مستطيل (`a` ← `b`، يمينها ويسارها): النافذة تتحرك وتتسع، والصورة في وسطها بمقياس معاكس فتبقى بمقاسها،
 * والكلام يمشي مع حافتها اليمنى. transform وحده.
 */
export function spineFrames(a, b, steps = STEPS) {
  const out = { box: [], pic: [], words: [] };
  for (let i = 0; i <= steps; i += 1) {
    const t = pageCurve(i / steps), left = a.left + (b.left - a.left) * t, width = a.width + (b.width - a.width) * t, s = width / b.width;
    out.box.push({ transform: `translate3d(${(left - b.left).toFixed(2)}px, 0, 0) scaleX(${s.toFixed(5)})` });
    out.pic.push({ transform: `scaleX(${(1 / s).toFixed(5)})` });
    out.words.push({ transform: `translate3d(${(left + width - b.left - b.width).toFixed(2)}px, 0, 0)` });
  }
  return out;
}

export function createSeasonFirst(ctx) {
  const { cachedOverview, el, epSeen, facts, image, play, seasonsAr, watchAll } = ctx;
  // live: button, state

  // سجل المشاهدة يُفك من التخزين في كل قراءة: رسم المواسم كلها يقرؤه مرة ويمرّره، لا أربع مرات لكل موسم
  const watchedOf = (m) => watchAll()[m.id]?.episodes ?? {};
  const progressOf = (m, season, map = watchedOf(m)) => {
    const record = (n) => map[`${season.n}:${n}`] ?? null;
    return { record, seen: (n) => epSeen(m, season.n, n, map), now: Date.now() };
  };
  /** صورة الموسم كما هو الآن: تتقدم مع حلقاتك. */
  const artOf = (m, season, alone = false, map = watchedOf(m)) => { const next = seasonNext(season, progressOf(m, season, map)); return sceneArt(m, season, alone, next?.started && !next.again ? next.episode : null); };
  const yearOf = (season) => { const at = season.episodes.find((e) => e.released)?.released; return at ? new Date(at).getFullYear() : null; };
  const dayAr = (at) => new Date(at).toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn' });

  /** رأس الصفحة فوق الرف: شعار العمل، وبجانبه تقييمه وأنواعه. */
  function head(m, mark) {
    const box = el('header', 'cn-sp-head'), side = el('div', 'cn-sp-facts');
    const rating = m.rating ? facts({ rating: m.rating }).querySelector('.cn-imdb') : null;
    const seasons = (m.seasons ?? []).filter((s) => s.n !== 0).length;
    const line = el('p', 'cn-sp-line');
    line.append(...[rating, m.year && el('span', 'cn-sp-more', String(m.year)), seasons > 0 && el('span', 'cn-sp-more', seasonsAr(seasons)), m.genres?.length ? el('span', null, m.genres.slice(0, 2).map(ctx.genreAr).join(' · ')) : null].filter(Boolean));
    side.append(line);
    // الكمبيوتر: ما بجانب الشعار متسع، وفيه القصة بسطرين بدل فراغ (المالك، 31 ديسمبر 2026). والجوال قصته في «عن المسلسل»
    if (m.description) {
      const ar = cachedOverview(m.id, m.description), story = el('p', `cn-sp-story${ar ? '' : ' cn-pending'}`, ar ?? m.description);
      story.dataset.overview = m.id;
      story.dir = ar ? 'rtl' : 'ltr';
      side.append(story);
    }
    box.append(mark, side);
    return box;
  }

  // ───── الرف ─────
  /** صورة العلبة. القديمة تبقى تحت الجديدة حتى تُفك، فلا يُرى فراغ. والنسخة الأوضح للمفتوحة وحدها. */
  function picture(spine, { src, rest }, open) {
    const pic = spine.querySelector('.cn-sp-pic');
    const layer = (url, opts) => {
      const img = image(url, 'cn-img', opts);
      img.dataset.want = url;
      img.addEventListener('load', () => { while (img.previousSibling) img.previousSibling.remove(); }, { once: true });
      pic.append(img);
      return img;
    };
    if (src && pic.dataset.src !== src) { pic.dataset.src = src; delete pic.dataset.sharp; layer(src, { eager: open, fallback: rest }); }
    if (!src || !open || pic.dataset.sharp) return;
    pic.dataset.sharp = '1';
    void sharpFrame(src).then((sharp) => { if (sharp && pic.dataset.src === src) layer(sharp, { eager: true }); });
  }

  function spine(season, choose) {
    const b = ctx.button('cn-sp', '', () => choose(season.n), seasonTitle(season.n));
    b.dataset.season = String(season.n);
    const box = el('span', 'cn-sp-box'), words = el('span', 'cn-sp-words'), open = el('span', 'cn-sp-open');
    box.append(el('span', 'cn-sp-pic'), el('span', 'cn-sp-dim'));
    open.append(el('b', null, seasonTitle(season.n)), el('small'));
    words.append(el('span', 'cn-sp-side', seasonTitle(season.n)), open);
    b.append(box, words);
    // الصورة الواضحة تبدأ مع أول لمسة، فتكون جاهزة حين تنفتح
    b.addEventListener('pointerdown', () => { const src = b.querySelector('.cn-sp-pic').dataset.src; if (src) void sharpFrame(src).then((sharp) => { if (sharp) new Image().src = sharp; }); }, { passive: true });
    return b;
  }

  /** الرف يُبنى مرة ويُحدَّث مكانه: تبديل الموسم لا يعيد صوره ولا موضع تمريره. */
  function shelf(m, seasons, choose) {
    const box = el('nav', 'cn-sp-shelf');
    box.id = 'cinemaSeason';
    box.setAttribute('aria-label', 'المواسم');
    box.dataset.alone = seasons.length < 2 ? 'y' : 'n';
    // أكثر مما يسعه العرض: الرف يُمرَّر والعلبة المفتوحة تبقى عريضة
    box.dataset.many = seasons.length > 6 ? 'y' : 'n';
    box.dataset.tight = seasons.length === 6 ? 'y' : 'n';
    box.style.setProperty('--sp-count', String(seasons.length));
    box.append(...seasons.map((s) => spine(s, choose)));
    if (seasons.length > 1 && seasons.length <= 6) {
      const at = () => seasons.findIndex((s) => String(s.n) === box.querySelector('.active')?.dataset.season);
      drag(box, { end: (step) => { const next = step && seasons[at() + step]; if (next) choose(next.n); } });
    }
    return box;
  }

  /** قبل أن تُعرف المواسم: الرف بمقاسه وفيه ملصق البطاقة التي ضغطتها. */
  function waiting(m) {
    const box = el('div', 'cn-sp-shelf cn-sp-wait');
    box.setAttribute('aria-busy', 'true');
    if (m.poster) box.append(image(m.poster, 'cn-img', { eager: true }));
    return box;
  }

  /** ما على العلب الآن: المفتوحة، وما شاهدته من كل موسم. */
  function dress(box, m, seasons, current) {
    const map = watchedOf(m), alone = seasons.length < 2;
    seasons.forEach((s, i) => {
      const b = box.children[i], open = s.n === current.n, p = progressOf(m, s, map);
      const seen = s.episodes.filter((e) => p.seen(e.n)).length, total = s.episodes.length;
      b.classList.toggle('active', open);
      b.classList.toggle('done', seen >= total);
      if (open) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      b.querySelector('.cn-sp-open b').hidden = alone;
      b.querySelector('.cn-sp-open small').textContent = [seen >= total ? 'شاهدته كاملًا' : seen ? `شاهدت ${seen} من ${total}` : episodesAr(total), yearOf(s)].filter(Boolean).join(' · ');
      picture(b, artOf(m, s, alone, map), open);
    });
  }

  /** `change` يبدّل العلبة المفتوحة، وهذه تحرّك كل علبة من مكانها الظاهر الآن إلى مكانها الجديد. مقاطعتها تكمل من حيث وصلت. */
  function turn(box, change) {
    const list = [...box.children], shown = list.map((b) => b.querySelector('.cn-sp-box').getBoundingClientRect());
    change();
    if (reduced()) return;
    const rest = list.map((b) => b.getBoundingClientRect()), mine = box._turn = {};
    box.classList.add('turning');
    const over = () => { if (box._turn === mine) box.classList.remove('turning'); };
    list.forEach((b, i) => {
      const a = shown[i], z = rest[i];
      if (!z.width || (Math.abs(a.left - z.left) < 0.5 && Math.abs(a.width - z.width) < 0.5)) return;
      const f = spineFrames(a, z), time = { duration: DUR.page, easing: 'linear', fill: 'none' };
      run(b.querySelector('.cn-sp-box'), f.box, { ...time, onDone: over });
      run(b.querySelector('.cn-sp-pic'), f.pic, time);
      run(b.querySelector('.cn-sp-words'), f.words, time);
    });
  }

  /** الرف وزر المشاهدة كما هو الموسم المفتوح الآن. */
  function paint(page, m, seasons, season) {
    const box = page.querySelector('#cinemaSeason'), main = page.querySelector('#cinemaPlay');
    if (!box || !main) return;
    dress(box, m, seasons, season);
    const alone = seasons.length < 2, next = seasonNext(season, progressOf(m, season)), soon = seasonSoon(season, Date.now());
    main.querySelector('span').textContent = !next ? 'لم يُعرض بعد' : next.again ? (alone ? 'أعد المشاهدة' : 'أعد الموسم') : next.started ? `تابع الحلقة ${next.episode}` : alone ? 'ابدأ المشاهدة' : 'ابدأ الموسم';
    main.disabled = !next;
    main.onclick = () => { const at = seasonNext(season, progressOf(m, season)); if (at) play(m, season.n, at.episode, at.position); };
    let line = page.querySelector('.cn-sp-soon');
    if (!line) { line = el('p', 'cn-sp-soon'); main.after(line); }
    line.textContent = soon ? `الحلقة ${soon.n} ${dayAr(soon.released)}` : '';
    line.hidden = !soon;
  }

  /** العلبة المفتوحة تأتي إلى الوسط داخل رفها وحده: الصفحة لا تتحرك. */
  function center(box, smooth) {
    const card = box?.querySelector('.active');
    if (box?.dataset.many !== 'y' || !card?.getBoundingClientRect) return;
    const a = card.getBoundingClientRect(), b = box.getBoundingClientRect(), by = a.left + a.width / 2 - (b.left + b.width / 2);
    if (Math.abs(by) > 2) box.scrollBy?.({ left: by, behavior: smooth ? 'smooth' : 'auto' });
  }

  /** آخر الموسم: علبة الذي بعده بصورتها. لا شيء بعد آخر موسم. */
  function onward(m, seasons, season, choose) {
    const next = season.n === 0 ? null : seasons.find((s) => s.n === season.n + 1);
    if (!next) return null;
    const b = ctx.button('cn-sw-onward', '', () => choose(next.n, true), `افتح ${seasonTitle(next.n)}`);
    const pic = el('span', 'cn-sw-onward-art'), { src, rest } = artOf(m, next);
    if (src) pic.append(image(src, 'cn-img', { fallback: rest }));
    const words = el('span', 'cn-sw-onward-copy');
    words.append(el('small', null, 'التالي'), el('b', null, seasonTitle(next.n)), el('span', null, [yearOf(next), episodesAr(next.episodes.length)].filter(Boolean).join(' · ')));
    b.append(pic, words);
    return b;
  }

  /** من آخر الحلقات إلى أول الموسم التالي: الصفحة تخفت، تتبدل وترجع إلى أولها وهي مخفية، ثم تظهر. الترويسة ثابتة خارجها. */
  function leap(page, swap) {
    const body = page.querySelector('.cn-detail-body');
    const show = () => { swap(); run(body, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.swap}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' }); };
    if (!body?.animate || reduced()) return swap();
    run(body, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.small, easing: EASE.exit, onDone: show });
  }

  return { artOf, center, head, leap, onward, paint, progressOf, shelf, turn, waiting };
}
