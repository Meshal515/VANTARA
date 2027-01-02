/**
 * مشهد «اكتشف» الافتتاحي: عمل واحد يملأ الشاشة، وتقلّبه أنت (سحب، أو الشريط المصوّر على الكمبيوتر، أو الأسهم).
 * لا يلف وحده (قرار المالك). الأنمي والسينما مشهد عريض، والمانجا كتاب واقف أمام ضوئه: لكل قسم شخصيته.
 *
 * الحركة هي حركة بنرات الرئيسية نفسها (flow.js): المالك، 31 ديسمبر 2026: «نريد انتقالات سلسة موحدة، فاكتشف هبت لها انتقالات،
 * ليش؟». كانت للمشهد نافذة ثلاثية الأبعاد وحدها، وكل قلبة تبني طبقات بعرض الشاشة فوق طبقات، فنفدت ذاكرة الرسوم على جواله
 * وظهرت الصفحة قطعًا سوداء. الآن العمل وجاراه فقط، تُبنى مرة، وضوء الكتاب صورة صغيرة مموّهة لا مرشّح حي.
 */
import { foldStory } from '../story.js';
import { loadAnimeArt } from '../../lib/anime-art.js';
import { knownRatio, ratioOf } from '../shared-element.js';
import { createWorkFlow } from '../flow.js';
import { heroDots } from '../home-look.js';
import { DUR, EASE, reduced, run } from '../motion-system.js';
import { KIND, shownCover } from './parts.js';
import { healImage } from '../../lib/image-heal.js';

const WIDE = '(min-width: 700px)';
/** كم يعتّم عملٌ لم تُرسم صورته ما خلفه: كما في ‎.dw-shot.is-waiting‎ (discover-world.css). */
const VEIL = 0.62;
const wide = () => Boolean(globalThis.matchMedia?.(WIDE).matches);

export function createScene(ctx) {
  const { el, glyph, parts, open, inList, toggleList } = ctx;
  const host = el('section', 'dw-scene');
  host.setAttribute('aria-roledescription', 'carousel');
  host.setAttribute('aria-label', 'أعمال مختارة');
  const art = el('div', 'dw-scene-art');
  const lift = el('div', 'dw-lift');
  const copy = el('div', 'dw-copy');
  const texts = el('div', 'dw-texts flow-lines');
  texts.setAttribute('aria-live', 'polite');
  const film = el('div', 'dw-film');
  const ring = el('i', 'dw-ring');
  const dots = heroDots(el);
  lift.append(copy, dots.node);
  host.append(art, el('div', 'dw-shade'), el('div', 'dw-shade dw-shade--cine'), lift, film);

  let list = [], shown = null, token = 0, timer = 0;
  function cancelPending() { clearTimeout(timer); token++; }
  const at = () => Math.max(0, list.findIndex((x) => x.ref === shown?.ref));
  const workOf = (ref) => list.find((x) => x.ref === ref) ?? (shown?.ref === ref ? shown : null);

  // ───── الأزرار: ثابتة في مكانها، ويتبدّل وجهها مع نوع العمل ─────
  const acts = el('div', 'dw-acts');
  const go = parts.btn('dw-btn dw-btn--go', null, () => open(shown, null));
  const face = (cls, icon, label) => { const f = el('span', `dw-face ${cls}`); f.innerHTML = `${icon}<span>${label}</span>`; return f; };
  go.append(face('dw-face--play', glyph('play', { size: 19, filled: true }), 'شاهد'), face('dw-face--read', glyph('book', { size: 19 }), 'اقرأ'));
  const save = parts.btn('dw-side', 'مكتبتي', () => { toggleList(shown); paintSave(); });
  const dice = parts.btn('dw-side', 'اختر لي عملًا', () => ctx.openPick());
  dice.innerHTML = ctx.dice;
  acts.append(go, save, dice);
  copy.append(texts);
  function paintSave() { const on = inList(shown); save.innerHTML = glyph(on ? 'check' : 'plus', { size: 22 }); save.setAttribute('aria-pressed', String(on)); }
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
    for (const src of [imageOf(x, null).src, x.cover, x.small]) if (src && knownRatio(src)) return { extra: null, image: { ...imageOf(x, null), src }, rough: true };
    // لم تُحمَّل منه صورة بعد (شبكة بطيئة): الاسم والأزرار الآن، وصورته تصل فوق ما قبلها. كان هيكلًا بلا كلمة حتى تنزل الكبيرة كاملة
    return { extra: null, image: imageOf(x, null), rough: true };
  };

  function textOf(x, extra) {
    const why = x.kind === 'cinema' ? (x.type === 'series' ? 'مسلسل رائج' : 'فيلم رائج') : `رائج في ال${KIND[x.kind]}`;
    const n = el('div', 'dw-text');
    n.dataset.ref = x.ref;
    const about = parts.text('p', 'dw-about clamped', x.text);
    n.append(el('p', 'dw-why', why), parts.mark(x, x.logo ?? extra?.logo ?? null), parts.facts(x), about);
    foldStory(about);
    return n;
  }

  // ───── الشريط المصوّر (الكمبيوتر) ─────
  const frames = () => [...film.querySelectorAll('.dw-frame')];
  const ringAt = (i) => { const f = frames()[i]; return f ? `translate3d(${f.offsetLeft}px, ${f.offsetTop - 6}px, 0px) scale(1.06)` : null; };
  function markFrame(i, { walk = true } = {}) {
    if (!wide()) return; // الشريط للكمبيوتر: قياس إطاره المخفي على الجوال كان يعيد تخطيط الصفحة مع كل قلبة
    frames().forEach((b, n) => { b.classList.toggle('on', n === i); b.setAttribute('aria-current', String(n === i)); });
    const f = frames()[i], was = ring.style.transform;
    if (!f) return;
    const transform = ringAt(i), width = f.offsetWidth, height = f.offsetHeight;
    ring.dataset.kind = list[i].kind;
    Object.assign(ring.style, { width: `${width}px`, height: `${height}px`, transform });
    if (walk && was && was !== transform && width && !reduced()) run(ring, [{ transform: was }, { transform }], { duration: DUR.big, easing: EASE.move, fill: 'none' });
  }
  // لا ننشئ صور شريط الكمبيوتر ولا نطلبها على الهاتف. يتبع تغيّر العرض عند التدوير.
  const screen = globalThis.matchMedia?.(WIDE);
  screen?.addEventListener?.('change', paintFilm);
  function paintFilm() {
    if (!wide()) { film.replaceChildren(); return; }
    film.replaceChildren(...list.map((x) => {
      const b = parts.btn('dw-frame', x.title, () => { if (x.ref !== shown?.ref) show(x, list.indexOf(x) > at() ? 1 : -1); });
      b.dataset.kind = x.kind;
      b.dataset.join = `film:${x.ref}`;
      const box = el('span', 'dw-frame-art');
      box.append(parts.pic(x.wide ?? x.cover, '', { eager: true, fallback: x.cover, at: x.wide ? null : '50% 20%' }));
      b.append(box);
      return b;
    }), ring);
    markFrame(at(), { walk: false });
  }

  // ───── العمل: صورته وكلامه يُبنيان مرة، ويبقيان ما دام هو أو جاره على الشاشة ─────
  /** صورة تصل وصاحبها على الشاشة: تذوب فوق ما تحتها. */
  const dissolve = (pic, onDone) => run(pic, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'none', onDone });
  /** المشهد يملأ. والمانجا كتاب واقف أمام ضوء غلافه. */
  function pictureOf(x, image) {
    const layer = el('div', `dw-shot ${x.kind === 'manga' ? 'is-book' : 'is-full'}`);
    const pic = Object.assign(el('img', x.kind === 'manga' ? 'dw-book' : 'dw-full'), { alt: '', decoding: 'async', referrerPolicy: 'no-referrer', src: shownCover(image.src) });
    pic.style.objectPosition = `${image.x * 100}% ${image.y * 100}%`;
    // رابط فشل: بديله، ثم يُطلب من جديد وحده (lib/image-heal.js). كانت تبقى سوداء تحت الاسم حتى يُقفل التطبيق
    const others = [x.cover, x.small, x.official].filter((s) => s && s !== image.src);
    // قبل فكّ صورته: ما قبله يُرى معتمًا تحته، لا سواد ولا صورة كاملة لعمل آخر فوقها اسم ليس لها. وصورة وصلت وهو على الشاشة تظهر ذوبانًا
    layer.classList.add('is-waiting');
    let reveal;
    const seen = new Promise((ok) => {
      reveal = (soft = true) => {
        if (!layer.classList.contains('is-waiting')) return ok();
        const late = soft && layer.isConnected && shown?.ref === x.ref && !reduced();
        if (!late) layer.classList.remove('is-waiting');
        else {
          // ما خلفه يغيب مع ظهور صورته: كان يُقطع بعدها في إطار واحد
          const dark = layer.insertBefore(el('i', 'dw-dark'), layer.firstChild);
          pic.style.opacity = '1'; dissolve(dark);
          dissolve(pic, () => { layer.classList.remove('is-waiting'); pic.style.opacity = ''; dark.remove(); });
        }
        ok();
      };
      const drawn = async () => {
        try { await pic.decode?.(); } catch { /* قد تكون الصورة رُسمت قبل نداء decode */ }
        if (pic.naturalWidth) reveal();
      };
      pic.addEventListener('load', drawn, { once: true });
      pic.addEventListener('error', () => { const next = others.shift(); if (next) { pic.src = next; return; } ok(); healImage(pic, [image.src, x.cover]); });
      if (pic.complete && pic.naturalWidth) drawn();
    });
    if (x.kind === 'manga') layer.append(parts.light(x.small ?? x.cover));
    layer.append(pic);
    return { layer, pic, seen, reveal };
  }
  function build(ref) {
    const x = workOf(ref), data = prepare(x).value ?? quick(x);
    const { layer, pic, seen, reveal } = pictureOf(x, data.image), root = textOf(x, data.extra);
    // ظهر بما عندنا، وفنه يصل بعده: يتضح في مكانه
    if (data.rough) void prepare(x).then((d) => {
      if (!layer.isConnected || d.image.src === data.image.src) return;
      const fine = Object.assign(pic.cloneNode(), { src: d.image.src });
      fine.style.objectPosition = `${d.image.x * 100}% ${d.image.y * 100}%`;
      void (fine.decode?.() ?? Promise.resolve()).then(() => { if (layer.isConnected) { pic.after(fine); fine.style.opacity = ''; reveal(false); dissolve(fine, () => pic.remove()); } }, () => {});
    });
    return { art: layer, root, copy: [...root.children], steady: [], shown: seen, covers: () => (layer.classList.contains('is-waiting') ? VEIL : 1) };
  }
  const byRef = { layers: (a, b) => dots.layers(...[a, b].map((r) => Math.max(0, list.findIndex((x) => x.ref === r)))), set: (r) => dots.set(Math.max(0, list.findIndex((x) => x.ref === r))) };
  const flow = createWorkFlow({
    stage: host, pictures: art, lines: texts, build, dots: byRef,
    next: (ref, side) => { const i = list.findIndex((x) => x.ref === ref); return list.length > 1 && i >= 0 ? list[(i + side + list.length) % list.length].ref : null; },
    // اكتمال بيانات العمل لا يعني أن WebView فكّ صورته. لا نسحب عنوانًا فوق صورة عمل آخر.
    ready: (ref) => flow.drawn(ref),
    onGrab: () => { if (flow.at !== null && list.some((x) => x.ref === flow.at)) cancelPending(); },
    onAim: (ref) => aim(workOf(ref)),
    onLate: (ref, side) => show(workOf(ref), side),
    onRest: (ref) => {
      const i = list.findIndex((x) => x.ref === ref);
      if (i < 0 || list.length < 2) return;
      for (const k of [1, -1]) flow.warm(list[(i + k + list.length) % list.length].ref);
    },
  });
  function aim(x) { if (!x) return; cancelPending(); shown = x; paintKind(x); markFrame(at()); }

  /** الصورة المحضّرة تدخل فورًا. البطء لا يحجب الاسم والأزرار عن صاحب الشبكة الضعيفة. */
  function show(x, side = 1) {
    if (!x) return;
    cancelPending();
    const mine = token, first = flow.at === null;
    const start = () => {
      if (mine !== token || !list.includes(x)) return;
      cancelPending();
      if (first) {
        shown = x; paintKind(x); markFrame(at(), { walk: false });
        if (!acts.isConnected) copy.append(acts);
        copy.classList.remove('is-boot');
        flow.set(x.ref);
        if (!reduced()) run(host, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, fill: 'none' });
      } else flow.go(x.ref, side, { duration: DUR.big });
    };
    if (!first && flow.drawn(x.ref)) return start();
    const pending = first ? prepare(x) : flow.warm(x.ref);
    timer = setTimeout(start, first ? DUR.big * 3 : DUR.tap);
    void pending.then(start, start);
  }
  const step = (d) => { if (list.length > 1) show(list[(at() + d + list.length) % list.length], d); };
  host.tabIndex = -1;
  host.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') step(1); else if (e.key === 'ArrowRight') step(-1); });

  return {
    host, step,
    destroy() { cancelPending(); screen?.removeEventListener?.('change', paintFilm); },
    /** هيكل النص والأزرار في مكانها حتى يصل أول عمل. */
    boot(on) { if (list.length) return; copy.classList.toggle('is-boot', on); if (on) copy.replaceChildren(...['dw-b1', 'dw-b2', 'dw-b3', 'dw-b4'].map((c) => el('i', c))); else copy.replaceChildren(texts); },
    current: () => shown,
    /** صورة عمل قد يأتي بعد ضغطة (أول عالم آخر): تُحمّل الآن فيدخل بها. */
    warm(x) { if (x) void prepare(x); },
    /** `dir`: جهة العالم المختار في شريطه (التالي +1). */
    set(items, dir = 1) {
      if (items.map((x) => x.ref).join() === list.map((x) => x.ref).join()) return;
      const first = !list.length, stay = items.find((x) => x.ref === shown?.ref);
      list = items;
      // مصغّرة كل عمل من الآن: من قلّب أسرع من وصول الصور الكبيرة دخل عليه عمل معتم بلا كتابه نصف ثانية (مقطع المالك، 1 يناير 2027)
      for (const x of items) if (x.small) void ratioOf(x.small);
      if (first && !texts.isConnected) copy.replaceChildren(texts);
      dots.resize(items.length);
      paintFilm();
      // العمل الظاهر موجود في الوجهة: يبقى في مكانه. وإلا يُقلب إلى أول ما فيها من جهة العالم المختار
      if (stay) { shown = stay; cancelPending(); if (flow.at === stay.ref) flow.set(stay.ref); return; }
      show(items[0], dir);
    },
    refresh() { if (shown && acts.isConnected) paintSave(); },
  };
}
