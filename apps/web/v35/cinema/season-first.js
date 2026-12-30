// نمط «الموسم أولًا» (المعرّف series): كل موسم عالم يُدخل إليه، لا بطاقة مرقّمة (المالك، 30 ديسمبر 2026).
//   المشهد   صورة الموسم المفتوح تملأ أعلى الصفحة وتذوب في الأسود: شعار العمل، و«الموسم N» كبيرًا، وفعل واحد يخصه.
//   الأبواب  رقم كل موسم آخر نافذة على صورته. رقم الموسم المفتوح أبيض: صورته حولك لا داخله.
//   الدخول   تضغط الرقم فيكبر حتى تصير صورته الصفحة كلها (enter)، وتجد نفسك في أول الموسم.
//   الحلقات  مشاهد: ما وقفت عنده أكبرها في مكانه من الترتيب، والقادم بتاريخه، وآخر الموسم باب الذي بعده.
// الصور من لقطات الحلقات نفسها. الشكل في season-world.css، والمدد والمنحنيات من motion-system.js.
import { DUR, EASE, SHIFT, reduced, run } from '../motion-system.js';
import { joinSwipe } from '../join.js';

/** فوق هذا العدد تضيق الشرطات عن أن تُقرأ: خط واحد متصل بدلها. */
const MAX_TICKS = 30;

export const seasonName = (n) => (n === 0 ? 'إضافات' : `الموسم ${n}`);
export const episodesAr = (n) => (n === 1 ? 'حلقة واحدة' : n === 2 ? 'حلقتان' : n % 100 >= 3 && n % 100 <= 10 ? `${n} حلقات` : `${n} حلقة`);

/**
 * صور الموسم بالترتيب: أول ثلاث لقطات منه، ثم خلفية العمل وملصقه. لقطة 780 تكفي رقمًا على الشاشة؛
 * الأصلية (1920×1080) للمشهد وحده (`sceneArt`)، ففكّها لعشرة مواسم معًا حمل بلا فرق يُرى.
 */
export function seasonArt(m, season) {
  const shots = season.episodes.map((e) => e.thumb ?? e.thumbHd).filter(Boolean).slice(0, 3);
  return [...new Set([...shots, m.background, m.poster].filter(Boolean))];
}

/**
 * صورة المشهد: موسم وحيد لا يُميَّز عن غيره، فمشهده خلفية العمل نفسها. وغيره لقطة الحلقة التي وقفت عندها (`at`)،
 * وإلا أول لقطاته، بأوضح نسخة.
 */
export function sceneArt(m, season, alone = false, at = null) {
  if (alone && m.background) return { src: m.background, sharp: null, rest: [m.poster].filter(Boolean) };
  const here = at == null ? null : season.episodes.find((e) => e.n === at);
  const [src, ...rest] = [...new Set([here?.thumb ?? here?.thumbHd, ...seasonArt(m, season)].filter(Boolean))];
  const first = season.episodes.find((e) => (e.thumb ?? e.thumbHd) === src);
  return { src: src ?? null, sharp: first?.thumbHd && first.thumbHd !== src ? first.thumbHd : null, rest };
}

/** حالة كل حلقة في الخط: شوهدت، أو وصلت لنصفها، أو لم تُعرض بعد. */
export const episodeState = (e, { seen, ratio, now }) => (seen ? 'seen' : ratio > 0 ? 'half' : e.released && e.released > now ? 'soon' : '');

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

export function createSeasonFirst(ctx) {
  const { el, epSeen, facts, image, play, remainingAr, resumePoint, seasonSeen, watchAll } = ctx;
  // live: button, state

  // سجل المشاهدة يُفك من التخزين في كل قراءة: رسم المواسم كلها يقرؤه مرة ويمرّره، لا أربع مرات لكل موسم
  const watchedOf = (m) => watchAll()[m.id]?.episodes ?? {};
  const progressOf = (m, season, map = watchedOf(m)) => {
    const record = (n) => map[`${season.n}:${n}`] ?? null;
    return { record, seen: (n) => epSeen(m, season.n, n, map), now: Date.now() };
  };
  /** مشهد الموسم كما هو الآن: يتقدم مع حلقاتك. */
  const artOf = (m, season, alone = false, map = watchedOf(m)) => { const next = seasonNext(season, progressOf(m, season, map)); return sceneArt(m, season, alone, next?.started && !next.again ? next.episode : null); };
  const yearOf = (season) => { const at = season.episodes.find((e) => e.released)?.released; return at ? new Date(at).getFullYear() : null; };
  const dayAr = (at) => new Date(at).toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn' });

  // ───── المشهد ─────
  /** لوح بصورة موسم. القديمة تبقى تحت الجديدة حتى تُفك، فلا يُرى فراغ. والنسخة الأوضح فوقها حين تصل. */
  function picture(plate, m, season, alone) {
    const { src, sharp, rest } = artOf(m, season, alone);
    // عمل بلا أي صورة: رقم الموسم مفرّغًا هو المشهد، لا فراغ أسود
    if (!src) plate.dataset.bare = alone ? '' : String(season.n || '+');
    if (!src || plate.dataset.src === src) return plate;
    plate.dataset.src = src;
    const layer = (url, opts) => {
      const img = image(url, 'cn-img', { eager: true, ...opts });
      img.dataset.want = url;
      img.addEventListener('load', () => {
        if (plate.dataset.src !== src) return img.remove();
        plate.parentElement?.querySelector('.cn-sw-haze')?.remove();
        while (img.previousSibling && img.previousSibling.dataset?.want !== src) img.previousSibling.remove();
      }, { once: true });
      plate.append(img);
      return img;
    };
    const base = layer(src, { fallback: rest, hero: alone });
    if (sharp) base.addEventListener('load', () => { if (plate.dataset.src === src) layer(sharp, {}); }, { once: true });
    return plate;
  }

  /** مشهد الموسم المفتوح في إطار البطل: لوح واحد، وجاره يلتصق به حين تسحب. */
  function scene(art, m, season, alone) {
    let box = art.querySelector(':scope > .cn-sw-scene');
    if (!box) { box = el('div', 'cn-sw-scene'); art.replaceChildren(box); }
    let plate = box.querySelector('.cn-sw-plate');
    if (!plate) { plate = el('div', 'cn-sw-plate'); box.append(plate); }
    return picture(plate, m, season, alone);
  }

  /**
   * سحب المشهد: الموسم المجاور ملتصق بحافة الذي تراه، يتبع إصبعك ويرجع إن تركته. الكلام يسبق الصورة بخطوة،
   * ورقم الموسم القادم في الأبواب يضيء كلما اقترب. `open` يبدّل الموسم بعد أن صار لوحه مكان الأول.
   */
  function swipe(page, m, seasons, currentOf, open) {
    const art = page.querySelector('.cn-detail-art'), words = page.querySelector('#cinemaSeason');
    if (!art || !words || seasons.length < 2) return () => {};
    const near = (dir) => seasons[seasons.findIndex((s) => s.n === currentOf()) + dir] ?? null;
    return joinSwipe({
      surface: page.querySelector('.cn-sw-touch'),
      current: () => art.querySelector('.cn-sw-plate'),
      width: () => art.clientWidth || 1,
      neighbour: (dir) => { const s = near(dir); if (!s) return null; const plate = picture(el('div', 'cn-sw-plate'), m, s, false); art.querySelector('.cn-sw-scene').append(plate); return plate; },
      discard: (plate) => plate.remove(),
      follow: (p) => {
        words.style.transform = p ? `translate3d(${(p * 90).toFixed(1)}px, 0, 0)` : '';
        words.style.opacity = p ? String(Math.max(0, 1 - Math.abs(p) * 2.2).toFixed(3)) : '';
        const next = p && near(Math.sign(p));
        for (const d of page.querySelectorAll('.cn-sf-season')) d.style.transform = next && d.dataset.season === String(next.n) ? `translate3d(0, ${(-10 * Math.abs(p)).toFixed(1)}px, 0) scale(${(1 + 0.12 * Math.abs(p)).toFixed(3)})` : '';
      },
      commit: (dir, plate) => {
        const s = near(dir);
        for (const old of [...art.querySelectorAll('.cn-sw-plate')]) if (old !== plate) old.remove();
        if (!s) return;
        open(s.n);
        run(words, [{ opacity: 0, transform: `translate3d(${-dir * SHIFT.swap * 3}px, 0, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
      },
    });
  }

  // ───── كلام المشهد ─────
  function copy() {
    const box = el('div', 'cn-sw-copy');
    box.id = 'cinemaSeason';
    box.append(el('h1', 'cn-sw-name'), el('p', 'cn-sw-facts'));
    return box;
  }

  const ticks = (m, season, p) => {
    const line = el('div', 'cn-sf-ticks');
    line.setAttribute('aria-hidden', 'true');
    if (season.episodes.length > MAX_TICKS) {
      line.classList.add('cn-sf-ticks--line');
      const fill = el('i');
      fill.style.transform = `scaleX(${(seasonSeen(m, season) / season.episodes.length).toFixed(4)})`;
      line.append(fill);
      return line;
    }
    for (const e of season.episodes) {
      const r = p.record(e.n);
      line.append(el('i', episodeState(e, { seen: p.seen(e.n), ratio: r?.duration ? r.position / r.duration : 0, now: p.now })));
    }
    return line;
  };

  /** الاسم والحقائق والفعل وما بقي: كلها للموسم المفتوح، وتُحدَّث مكانها. */
  function paint(page, m, season, alone) {
    const box = page.querySelector('#cinemaSeason'), main = page.querySelector('#cinemaPlay');
    if (!box || !main) return;
    const p = progressOf(m, season);
    const total = season.episodes.length, seen = seasonSeen(m, season);
    const next = seasonNext(season, p), soon = seasonSoon(season, p.now);
    const name = box.querySelector('.cn-sw-name');
    name.textContent = alone ? '' : seasonName(season.n);
    name.hidden = alone;
    const line = box.querySelector('.cn-sw-facts');
    const rating = m.rating ? facts({ rating: m.rating }).querySelector('.cn-imdb') : null;
    line.replaceChildren(...[yearOf(season) && el('span', null, String(yearOf(season))), el('span', null, episodesAr(total)), rating, soon && el('span', 'cn-sw-soon', `الحلقة ${soon.n} ${dayAr(soon.released)}`)].filter(Boolean));

    const label = !next ? 'لم يُعرض بعد' : next.again ? (alone ? 'أعد المشاهدة' : 'أعد الموسم') : next.started ? `تابع الحلقة ${next.episode}` : alone ? 'ابدأ المشاهدة' : season.n === 0 ? 'ابدأ الإضافات' : 'ابدأ الموسم';
    main.querySelector('span').textContent = label;
    main.disabled = !next;
    main.onclick = () => { const at = seasonNext(season, progressOf(m, season)); if (at) play(m, season.n, at.episode, at.position); };

    let reel = page.querySelector('.cn-sw-reel');
    if (!reel) { reel = el('div', 'cn-sw-reel'); main.after(reel); }
    const r = next && !next.again ? p.record(next.episode) : null;
    const left = r && next.position > 5000 ? remainingAr(r.position, r.duration) : null;
    const said = seen >= total ? 'شاهدته كاملًا' : seen ? `شاهدت ${seen} من ${total}` : null;
    const note = el('p', 'cn-eps-count');
    // اسم الحلقة التي في الزر، معزولًا فلا يقلب اتجاه السطر
    const title = next?.started && !next.again ? season.episodes.find((e) => e.n === next.episode)?.title : null;
    [title, left, said].filter(Boolean).forEach((x, i) => note.append(...(i ? [' · '] : []), el('bdi', null, x)));
    reel.replaceChildren(ticks(m, season, p), note);
  }

  // ───── الأبواب ─────
  /** رقم الموسم نافذة على صورته، تُطلب حين يقترب من الشاشة، ولا يظهر داخله شيء قبل أن تُفك. */
  const near = typeof IntersectionObserver === 'function' ? new IntersectionObserver((list) => { for (const x of list) if (x.isIntersecting) { near.unobserve(x.target); x.target._light?.(); } }, { rootMargin: '200px 300px' }) : null;
  function light(no, list) {
    const go = (i) => {
      if (!list[i]) return;
      const probe = new Image();
      probe.decoding = 'async';
      probe.onload = () => { no.style.backgroundImage = `url("${list[i]}")`; no.dataset.src = list[i]; no.classList.add('lit'); };
      probe.onerror = () => go(i + 1);
      probe.src = list[i];
    };
    no._light = () => { no._light = null; go(0); };
    if (near) near.observe(no); else no._light();
  }

  function door(m, season, choose, map) {
    const b = ctx.button('cn-sf-season', '', () => choose(season.n, b), seasonName(season.n));
    b.dataset.season = String(season.n);
    const no = el('b', `cn-sf-no${season.n === 0 ? ' cn-sf-no--word' : ''}`, season.n === 0 ? 'إضافات' : String(season.n));
    // الصورة نفسها التي ستملأ الصفحة حين تدخله
    const { src, rest } = artOf(m, season, false, map);
    light(no, [src, ...rest].filter(Boolean));
    b.append(no, el('span', 'cn-sf-sub'));
    // الصورة الواضحة تبدأ مع أول لمسة، فتكون جاهزة حين ينفتح الباب
    b.addEventListener('pointerdown', () => { const { sharp } = artOf(m, season); if (sharp) new Image().src = sharp; }, { passive: true });
    return b;
  }

  /** الأبواب تُبنى مرة وتُحدَّث مكانها: تبديل الموسم لا يعيد صورها ولا موضع تمريرها. */
  function rail(host, m, seasons, current, choose) {
    if (seasons.length < 2) return null;
    const key = `${m.id}:${seasons.map((s) => `${s.n}.${s.episodes.length}`).join()}`;
    const kept = host.querySelector(':scope > .cn-sf-rail');
    const box = kept?.dataset.key === key ? kept : el('nav', 'cn-sf-rail');
    const map = watchedOf(m);
    if (box !== kept) { box.dataset.key = key; box.dataset.many = seasons.length > 7 ? 'y' : 'n'; box.style.setProperty('--sw-count', String(seasons.length)); box.style.setProperty('--sw-weight', String(seasons.reduce((n, s) => n + (s.n === 0 ? 1.7 : 0.62 * String(s.n).length + 0.12), 0).toFixed(2))); box.setAttribute('aria-label', 'المواسم'); box.append(...seasons.map((s) => door(m, s, choose, map))); }
    const at = resumePoint(m);
    seasons.forEach((s, i) => {
      const p = progressOf(m, s, map);
      const card = box.children[i], seen = s.episodes.filter((e) => p.seen(e.n)).length, total = s.episodes.length;
      const here = at.resume && at.season === s.n && Boolean(seasonNext(s, p)?.started);
      card.classList.toggle('active', s.n === current.n);
      if (s.n === current.n) card.setAttribute('aria-current', 'true'); else card.removeAttribute('aria-current');
      card.classList.toggle('here', here);
      card.querySelector('.cn-sf-sub').textContent = seen >= total ? 'شاهدته' : seen ? `${seen} من ${total}` : here ? 'وقفت هنا' : episodesAr(total);
    });
    return box;
  }

  /** آخر الموسم: باب الذي بعده، بصورته كاملة. لا شيء بعد آخر موسم. */
  function onward(m, seasons, season, choose) {
    const next = season.n === 0 ? null : seasons.find((s) => s.n === season.n + 1);
    if (!next) return null;
    const b = ctx.button('cn-sw-onward', '', () => choose(next.n, b.querySelector('.cn-sw-onward-no')), `ادخل ${seasonName(next.n)}`);
    const pic = el('span', 'cn-sw-onward-art');
    const { src, sharp, rest } = artOf(m, next);
    if (src) pic.append(image(sharp ?? src, 'cn-img', { fallback: [src, ...rest] }));
    const words = el('span', 'cn-sw-onward-copy');
    words.append(el('small', null, 'التالي'), el('b', null, seasonName(next.n)), el('span', null, [yearOf(next), episodesAr(next.episodes.length)].filter(Boolean).join(' · ')));
    const no = el('span', 'cn-sw-onward-no', String(next.n));
    no.setAttribute('aria-hidden', 'true');
    no.dataset.src = src ?? '';
    b.append(pic, no, words);
    return b;
  }

  /** الباب المختار يأتي إلى الوسط داخل شريطه وحده: الصفحة لا تتحرك. */
  function center(box, smooth) {
    const card = box?.querySelector('.active');
    if (!card || !box.getBoundingClientRect) return;
    const a = card.getBoundingClientRect(), b = box.getBoundingClientRect();
    const by = a.left + a.width / 2 - (b.left + b.width / 2);
    if (Math.abs(by) > 2) box.scrollBy?.({ left: by, behavior: smooth ? 'smooth' : 'auto' });
  }

  // ───── الدخول ─────
  /**
   * الرقم يكبر حتى تصير صورته الصفحة: ستار يُظلم ما حوله، والرقم يعبر نحوك، والصورة تتفتح خلفه في مكان المشهد نفسه.
   * `swap` يبدّل الموسم والصفحة محجوبة (ويرفعها إلى أولها)، فلا يُرى رسم نصفه قديم. الحركة transform وopacity وحدهما.
   */
  function enter(page, from, swap) {
    const no = from?.classList?.contains('cn-sf-season') ? from.querySelector('.cn-sf-no') : from;
    const art = page.querySelector('.cn-detail-art');
    page.querySelector('.cn-sw-gate')?._end?.();
    if (!no?.animate || !no.dataset.src || !art || reduced()) { swap(); return; }
    const a = no.getBoundingClientRect(), hero = art.getBoundingClientRect();
    const gate = el('div', 'cn-sw-gate');
    gate.dataset.motionFixed = '';
    gate.setAttribute('aria-hidden', 'true');
    const dark = el('i', 'cn-sw-gate-dark'), full = el('i', 'cn-sw-gate-full'), big = el('b', `cn-sf-no lit${no.classList.contains('cn-sf-no--word') ? ' cn-sf-no--word' : ''}`, no.textContent);
    full.style.cssText = `left:${hero.left}px;width:${hero.width}px;height:${hero.height}px;background-image:url("${no.dataset.src}")`;
    gate.append(dark, full, big);
    page.append(gate);
    const x = hero.left + hero.width / 2 - (a.left + a.width / 2), y = hero.height * 0.42 - (a.top + a.height / 2);
    const grow = Math.max(3, (hero.width / Math.max(a.width, 60)) * 1.9);
    // يُرسم كبيرًا من البداية ويُصغَّر إلى مكانه: تكبير نص صغير يظهر مغبّشًا في منتصف الطريق
    const k = Math.min(4, grow), cs = getComputedStyle(no);
    big.style.cssText = `left:${a.left + a.width / 2 - (a.width * k) / 2}px;top:${a.top + a.height / 2 - (a.height * k) / 2}px;width:${a.width * k}px;height:${a.height * k}px;font-size:${parseFloat(cs.fontSize) * k}px;-webkit-text-stroke-width:${1.5 * k}px;background-image:url("${no.dataset.src}")`;
    let swapped = false, ended = false;
    const change = () => { if (swapped) return; swapped = true; swap(); };
    const end = () => { if (ended) return; ended = true; change(); gate.remove(); };
    gate._end = end;
    run(dark, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.exit, easing: EASE.move, onDone: change });
    dark.style.opacity = '1';
    run(big, [{ transform: `translate3d(0px, 0px, 0) scale(${(1 / k).toFixed(4)})`, opacity: 1 }, { opacity: 1, offset: 0.55 }, { transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${(grow / k).toFixed(3)})`, opacity: 0 }], { duration: DUR.expand, easing: EASE.move, onDone: () => { big.remove(); } });
    run(full, [{ opacity: 0, transform: 'scale(1.12)' }, { opacity: 0, transform: 'scale(1.1)', offset: 0.3 }, { opacity: 1, transform: 'none' }], { duration: DUR.expand, easing: EASE.move, onDone: () => run(gate, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.small, easing: EASE.move, onDone: end }) });
    full.style.opacity = '1';
    // صفحة أُخفيت أثناء الدخول لا تُنهي حركاتها: الستار لا يبقى فوقها
    setTimeout(end, DUR.expand + DUR.small + 400);
  }

  /** ما تجده بعد الدخول يصل خلف المشهد: الاسم أولًا ثم الحلقات. */
  function arrive(page) {
    const list = [page.querySelector('#cinemaSeason'), page.querySelector('#cinemaPlay'), page.querySelector('.cn-sw-reel'), page.querySelector('.cn-eps')];
    list.forEach((n, i) => run(n, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.swap}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, delay: DUR.small + i * SHIFT.stagger, fill: 'backwards' }));
  }

  return { arrive, artOf, center, copy, enter, onward, paint, progressOf, rail, scene, swipe };
}
