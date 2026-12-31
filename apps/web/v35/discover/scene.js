/**
 * مشهد «اكتشف» الافتتاحي: عمل واحد يملأ الشاشة، وتقلّبه أنت (سحب، أو الشريط المصوّر على الكمبيوتر، أو الأسهم).
 * لا يلف وحده (قرار المالك). الأنمي والسينما مشهد عريض، والمانجا كتاب واقف أمام ضوئه: لكل قسم شخصيته.
 *
 * البنر نافذة واحدة (shared-element.js) لا صورًا تُبدَّل: المشهد ينطوي حتى يصير الكتاب، والكتاب يُفتح حتى يملأ الشاشة، والكتاب
 * يُقلب على الذي يليه، والمصغّرة المضغوطة هي التي تكبر إلى البنر. والسحب يمسك التحوّل نفسه بالإصبع.
 */
import { foldStory } from '../story.js';
import { loadAnimeArt } from '../../lib/anime-art.js';
import { createJoint, knownRatio, ratioOf, rectIn, track } from '../shared-element.js';
import { DUR, drag, reduced } from '../motion-system.js';
import { KIND } from './parts.js';

const WIDE = '(min-width: 700px)';
const wide = () => Boolean(globalThis.matchMedia?.(WIDE).matches);
/** زوايا المشهد تستدير وهو ينطوي وتخرج من القص حين يمتلئ: يتجاوز حدوده بهذا القدر وهو مخفي. */
const FULL = { r: 0, bleed: 40 };
const book = () => ({ r: 9, ry: wide() ? 16 : -13, p: wide() ? 1200 : 900, shadow: 1, gloss: 1 });
/** النقاط: بُعد ما بينها، وزيادة المختارة. */
const GAP = 12, LONG = 14;
const dotX = (k, at) => -(k * GAP + (k > at ? LONG : 0));

export function createScene(ctx) {
  const { el, glyph, parts, open, inList, toggleList } = ctx;
  const host = el('section', 'dw-scene');
  host.setAttribute('aria-roledescription', 'carousel');
  host.setAttribute('aria-label', 'أعمال مختارة');
  const art = el('div', 'dw-scene-art');
  const stage = el('div', 'dw-win');
  const glow = parts.glow();
  art.append(glow.node, stage);
  const lift = el('div', 'dw-lift');
  const copy = el('div', 'dw-copy');
  const texts = el('div', 'dw-texts');
  texts.setAttribute('aria-live', 'polite');
  const dots = el('div', 'dw-dots');
  dots.setAttribute('aria-hidden', 'true');
  const film = el('div', 'dw-film');
  const ring = el('i', 'dw-ring');
  lift.append(copy, dots);
  host.append(art, el('div', 'dw-shade'), el('div', 'dw-shade dw-shade--cine'), lift, film);

  let list = [], at = 0, shown = null, token = 0, main = null, held = null;
  const joints = new Set();

  // ───── الأزرار: ثابتة في مكانها، ويتبدّل وجهها مع نوع العمل ─────
  const acts = el('div', 'dw-acts');
  const go = parts.btn('dw-btn dw-btn--go', null, () => open(list[at], main?.node));
  const face = (cls, icon, label) => { const f = el('span', `dw-face ${cls}`); f.innerHTML = `${icon}<span>${label}</span>`; return f; };
  go.append(face('dw-face--play', glyph('play', { size: 19, filled: true }), 'شاهد'), face('dw-face--read', glyph('book', { size: 19 }), 'اقرأ'));
  const save = parts.btn('dw-side', 'مكتبتي', () => { toggleList(list[at]); paintSave(); });
  const dice = parts.btn('dw-side', 'اختر لي عملًا', () => ctx.openPick());
  dice.innerHTML = ctx.dice;
  acts.append(go, save, dice);
  copy.append(texts);
  function paintSave() { const on = inList(list[at]); save.innerHTML = glyph(on ? 'check' : 'plus', { size: 22 }); save.setAttribute('aria-pressed', String(on)); }
  function paintKind(x) {
    host.dataset.kind = x.kind;
    go.setAttribute('aria-label', x.kind === 'manga' ? 'اقرأ' : 'شاهد');
    go.querySelector('.dw-face--play').setAttribute('aria-hidden', String(x.kind === 'manga'));
    go.querySelector('.dw-face--read').setAttribute('aria-hidden', String(x.kind !== 'manga'));
    paintSave();
  }

  // ───── ما يحتاجه كل عمل قبل أن يتحرك: فنه ونسبة صورته ─────
  const ready = new Map();
  const imageOf = (x, extra) => {
    if (x.kind === 'manga') return { src: x.cover, x: 0.5, y: 0.5 };
    if (!wide() && x.kind === 'cinema') return { src: x.cover, x: 0.5, y: 0 };
    const src = extra?.fanart ?? x.wide ?? x.cover;
    return { src, x: 0.5, y: src === x.cover ? 0 : wide() ? 0.22 : 0.3 };
  };
  /** فن الأنمي (مشهد وشعار) من المسار نفسه الذي تستعمله الرئيسية وصفحة العمل، ومخبّأ فيه. */
  function prepare(x) {
    const key = `${x.ref}|${wide()}`;
    let job = ready.get(key);
    if (job) return job;
    job = (async () => {
      const extra = x.kind === 'anime' ? await loadAnimeArt(x.n).catch(() => null) : null;
      let image = imageOf(x, extra);
      let a = await ratioOf(image.src);
      if (!a) { image = { ...image, src: x.small ?? x.cover }; a = (await ratioOf(image.src)) ?? 0.7; }
      job.value = { extra, image: { ...image, a } };
      return job.value;
    })();
    ready.set(key, job);
    return job;
  }
  /** ما عندنا الآن بلا انتظار: صورة المصغّرة أو الغلاف، ثم يتضح في مكانه. */
  const quick = (x) => {
    for (const src of [x.wide, x.cover, x.small]) if (src && knownRatio(src)) return { extra: null, image: { ...imageOf(x, null), src, a: knownRatio(src) }, rough: true };
    return null;
  };

  const specOf = (x, image) => ({
    id: x.ref, image,
    place: (n) => { n.className = `jt dw-jt ${x.kind === 'manga' ? 'is-book' : 'is-full'}`; },
    get rest() { return x.kind === 'manga' ? book() : FULL; },
  });
  const newJoint = () => { const j = createJoint(stage, { className: 'dw-jt' }); joints.add(j); return j; };
  const drop = (j) => { joints.delete(j); j.destroy(); };

  function textOf(x, extra) {
    const why = x.kind === 'cinema' ? (x.type === 'series' ? 'مسلسل رائج' : 'فيلم رائج') : `رائج في ال${KIND[x.kind]}`;
    const n = el('div', 'dw-text');
    n.dataset.ref = x.ref;
    const about = parts.text('p', 'dw-about clamped', x.text);
    n.append(el('p', 'dw-why', why), parts.mark(x, x.logo ?? extra?.logo ?? null), parts.facts(x), about);
    foldStory(about);
    return n;
  }

  // ───── النقاط والشريط المصوّر ─────
  let pill = null;
  function paintDots() {
    const n = list.length > 1 ? list.length : 0;
    pill = el('b');
    dots.replaceChildren(...Array.from({ length: n }, () => el('i')), pill);
    dots.style.width = n ? `${(n - 1) * GAP + 20}px` : '0';
    placeDots(at);
  }
  const placeDots = (i) => { [...dots.querySelectorAll('i')].forEach((d, k) => { d.style.transform = `translateX(${dotX(k, i)}px)`; }); if (pill) pill.style.transform = `translateX(${dotX(i, i)}px)`; };
  const dotFrames = (a, b) => (pill ? [
    ...[...dots.querySelectorAll('i')].map((d, k) => [d, [{ transform: `translateX(${dotX(k, a)}px)` }, { transform: `translateX(${dotX(k, b)}px)` }]]),
    [pill, [{ transform: `translateX(${dotX(a, a)}px)` }, { transform: `translateX(${dotX(b, b)}px)` }]],
  ] : []);
  const frames = () => [...film.querySelectorAll('.dw-frame')];
  const ringAt = (i) => { const f = frames()[i]; return f ? `translate3d(${f.offsetLeft}px, ${f.offsetTop - 6}px, 0px) scale(1.06)` : null; };
  function markFrame(i) {
    frames().forEach((b, n) => { b.classList.toggle('on', n === i); b.setAttribute('aria-current', String(n === i)); });
    const f = frames()[i];
    if (!f) return;
    ring.dataset.kind = list[i].kind;
    Object.assign(ring.style, { width: `${f.offsetWidth}px`, height: `${f.offsetHeight}px`, transform: ringAt(i) });
  }
  function paintFilm() {
    film.replaceChildren(...list.map((x, i) => {
      const b = parts.btn(`dw-frame${i === at ? ' on' : ''}`, x.title, () => pickFrame(list.indexOf(x)));
      b.dataset.kind = x.kind;
      b.dataset.join = `film:${x.ref}`;
      const box = el('span', 'dw-frame-art');
      box.append(parts.pic(x.wide ?? x.cover, '', { eager: true, fallback: x.cover, at: x.wide ? null : '50% 20%' }));
      b.append(box);
      void ratioOf(x.wide ?? x.cover);
      return b;
    }), ring);
    markFrame(at);
  }
  const thumbPose = (i) => { const f = frames()[i]?.querySelector('.dw-frame-art'); return f?.offsetParent && f.getBoundingClientRect().width ? { ...rectIn(f, stage), r: 10, shadow: 0, gloss: 0 } : null; };

  // ───── الانتقال ─────
  /**
   * من العمل الظاهر إلى `x` في موضعه `i`. `dir` جهة القراءة (التالي +1 يدخل من اليسار). `thumb`: المصغّرة المضغوطة تكبر
   * إلى البنر والظاهر يعود إلى مصغّرته. `hold`: الحركة بيد الإصبع.
   */
  function travel(x, i, dir, data, { thumb = false, hold = false } = {}) {
    const from = at, was = shown;
    const start = thumb ? thumbPose(i) : null;
    const states = parts.stackStates(texts);
    const text = textOf(x, data.extra);
    const spec = specOf(x, data.image);
    const kinds = `${was.kind === 'manga' ? 'book' : 'full'}-${x.kind === 'manga' ? 'book' : 'full'}`;
    const link = () => [
      ...parts.stackSwap(texts, text, states, { dir }),
      ...dotFrames(from, i),
      ...(ringAt(i) ? [[ring, [{ transform: ringAt(from) ?? ringAt(i) }, { transform: ringAt(i) }]]] : []),
      ...glow.turn(x.small ?? x.cover),
    ];
    const settle = (on) => {
      held = null;
      parts.stackKeep(texts, on ? text : null);
      glow.settle(on);
      if (!on) { at = from; shown = was; markFrame(from); placeDots(from); return; }
      placeDots(at);
      for (const j of [...joints]) if (j !== main && !j.moving) drop(j);
      if (data.rough) void prepare(x).then((d) => { if (shown === x && main) { main.refine(d.image); if (d.extra?.logo && !x.logo) parts.logoIn(texts, d.extra.logo, x); } });
    };
    if (!hold) { at = i; shown = x; paintKind(x); markFrame(i); }
    if (start && !reduced()) {
      const old = main, home = thumbPose(from);
      main = newJoint();
      // العائد إلى مصغّرته: يصغر ويغوص خلف القادم، ويختفي في مكانه من الشريط
      if (old && home) old.go({ id: 'home', image: old.spec.image, place: (n) => { n.className = 'jt dw-jt is-full'; }, rest: { ...home, r: 10 } }, { turn: -dir * 16, lift: 120, onEnd: () => drop(old) });
      else if (old) drop(old);
      main.go(spec, { from: start, turn: dir * 20, lift: 40, link, onEnd: settle });
      return main.track;
    }
    main ??= newJoint();
    return main.go(spec, {
      held: hold, link, onEnd: settle,
      ...(kinds === 'book-book' ? { flip: true, turn: dir, lift: 160 }
        : kinds === 'full-full' ? { turn: dir * 34, dip: 0.2, lift: 90 }
          : { turn: dir * 26, tip: 5, lift: 60 }),
    });
  }

  /** `dir`: اتجاه القراءة. */
  function show(i, dir = 0, o = {}) {
    const n = (i + list.length) % list.length, x = list[n], mine = ++token;
    const job = prepare(x);
    const start = (data) => {
      if (mine !== token || !list.includes(x)) return;
      if (!main) {
        at = n; shown = x; paintKind(x); markFrame(n); placeDots(n);
        main = newJoint();
        main.show(specOf(x, data.image));
        glow.set(x.small ?? x.cover);
        texts.replaceChildren(textOf(x, data.extra));
        if (!acts.isConnected) copy.append(acts);
        copy.classList.remove('is-boot');
        if (!reduced()) host.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big });
      } else travel(x, list.indexOf(x), dir, data, o);
      for (const k of [1, -1]) { const y = list[(n + k + list.length) % list.length]; if (y) void prepare(y); }
    };
    if (job.value) return start(job.value);
    // أول رسم ينتظر فنه لحظة أطول؛ والتقليب لا ينتظر الشبكة: يبدأ بما عندنا ويتضح في مكانه
    const wait = main ? DUR.tap : DUR.big * 3;
    void Promise.race([job, new Promise((r) => setTimeout(r, wait, null))]).then((d) => {
      const data = d ?? quick(x);
      if (data) return start(data);
      void job.then(start);
    });
  }
  /** عمل موجود في العالمين يبقى، لكن التبديل يُرى: النافذة تلتفت إلى الجهة التي اخترتها وتستقر، والنص أقرب منها فيسبقها. */
  function nod(dir) {
    if (!main || main.moving || reduced()) return;
    const t = texts.lastElementChild, sway = Array.from({ length: 13 }, (_, i) => ({ offset: i / 12, transform: `translate3d(${(dir * 16 * Math.sin((Math.PI * i) / 12)).toFixed(1)}px, 0px, 0px)` }));
    main.go(main.spec, { turn: dir * 15, dip: 0.08, lift: 70, link: () => (t ? [[t, sway]] : []) });
  }
  const pickFrame = (i) => { if (i >= 0 && i !== at) show(i, i > at ? 1 : -1, { thumb: true }); };
  const step = (d) => { if (list.length > 1) show(at + d, d); };

  // ───── السحب: الإصبع يمسك التحوّل ويعكسه ─────
  let away = 0;
  drag(host, {
    start() { if (main?.moving && !held) main.track.pause(); },
    move(dx) {
      if (list.length < 2 || !main) return;
      const dir = dx > 0 ? 1 : -1;
      if (held && away !== dir) { const h = held; held = null; h.seek(0); h.release(false); h.resume(); return; }
      if (!held) {
        const i = (at + dir + list.length) % list.length;
        const data = prepare(list[i]).value ?? quick(list[i]);
        if (!data) return;
        away = dir; token += 1;
        held = travel(list[i], i, dir, data, { hold: true });
        if (held) held.to = i;
      }
      held?.seek(Math.abs(dx) / (host.offsetWidth * (wide() ? 0.4 : 0.72)));
    },
    end(step1) {
      const h = held;
      if (!h) { if (step1 && !main?.moving) step(step1); return; }
      const on = step1 === away;
      held = null;
      if (on) { at = h.to; shown = list[at]; paintKind(shown); markFrame(at); }
      h.release(on);
    },
    rest() { if (main?.moving && !held) main.track.resume(); },
  });
  host.tabIndex = -1;
  host.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') step(1); else if (e.key === 'ArrowRight') step(-1); });

  return {
    host, step,
    /** هيكل النص والأزرار في مكانها حتى يصل أول عمل. */
    boot(on) { if (list.length) return; copy.classList.toggle('is-boot', on); if (on) copy.replaceChildren(...['dw-b1', 'dw-b2', 'dw-b3', 'dw-b4'].map((c) => el('i', c))); else copy.replaceChildren(texts); },
    current: () => list[at] ?? null,
    /** عنصر النافذة نفسه: مصدر الوصل إلى صفحة العمل. */
    window: () => main?.node ?? null,
    /** `dir`: جهة العالم المختار في شريطه (التالي +1). */
    set(items, dir = 1) {
      const now = items.map((x) => x.ref).join();
      if (now === list.map((x) => x.ref).join()) return;
      if (!list.length) { list = items; at = 0; if (!texts.isConnected) copy.replaceChildren(texts); paintFilm(); paintDots(); return show(0); }
      // العمل الظاهر موجود في الوجهة: يبقى في مكانه، ومصغّرته تمشي إلى موضعها الجديد. وإلا يتحوّل إلى أول ما فيها
      const stay = items.findIndex((x) => x.ref === shown?.ref);
      const was = ringAt(at);
      list = items; at = Math.max(0, stay);
      parts.join(film, paintFilm, { rise: 26 });
      paintDots();
      // إطار المختارة يمشي معها إن بقيت، ويظهر معها إن كانت جديدة: لا إطار فارغ ينتظر مصغّرته
      if (ringAt(at)) track([[ring, stay >= 0 && was ? [{ transform: was }, { transform: ringAt(at) }] : [{ opacity: 0, offset: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 1 }]]]);
      if (stay >= 0) { shown = items[stay]; token += 1; return nod(dir); }
      show(0, dir);
    },
    refresh() { if (list[at] && texts.isConnected && acts.isConnected) paintSave(); },
  };

}
