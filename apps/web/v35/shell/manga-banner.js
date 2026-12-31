// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { heroDots, heroSideButtons, mountHomeDepth, releaseHomeLooks } from '../home-look.js';
import { countLabel } from '../plural.js';
import { glyph } from '../icons.js';
import { copyLayers, createFlow, steadyLayers } from '../flow.js';
import { DUR, SWIPE, drag } from '../motion-system.js';

export function createMangaBanner(ctx) {
  const { STATUS_AR, el, genreAr, descriptorOf, libraryEntry, mountImage, openWork, sync, titleOf, toast } = ctx;
  // live: currentPage, q, root, state

  // ── البانر الدائري: حركة v35 كما هي، وتركيبٌ يناسب الأغلفة الطولية ──

  /**
   * «غلاف العدد»: صفحتان متقابلتان. الغلاف كاملًا واضحًا في صفحة، والكلام في
   * المقابلة برقم الصفحة كمجلة. لا ضباب ولا توهّج: أغلفة المصادر صغيرة، فتُعرض
   * بحجمها الصادق لا مكبّرة مشوّشة.
   */
  // ─── بانر المانجا: معرض الأغلفة ───
  // الغلاف المختار في الوسط بحجمه، والسابق يمينًا والتالي يسارًا (اتجاه القراءة)، وخلفها ضوء من
  // ألوان الغلاف نفسه. الضبابية تُخفي صغر أغلفة المصادر بدل أن تفضحها. السحب يمينًا يجلب التالي.
  // هندسة المعرض: لكل موضع (0 الوسط، 1 التالي…) إزاحة وحجم وشفافية، وما بينها يُحسب بالتدرج، فالسحب
  // يحرك الأغلفة مع الإصبع إطارًا بإطار، والإفلات يكمل إلى أقرب موضع. لا غلاف يختفي فجأة.
  const HERO_GEOMETRY = [
    { min: 1100, x: [0, 215, 400, 540], s: [1, 0.58, 0.46, 0.38], o: [1, 0.55, 0.3, 0] },
    { min: 700, x: [0, 180, 310, 420], s: [1, 0.58, 0.46, 0.38], o: [1, 0.55, 0.28, 0] },
    { min: 0, x: [0, 128, 214, 290], s: [1, 0.57, 0.46, 0.38], o: [1, 0.55, 0.3, 0] },
  ];

  const heroGeometry = () => HERO_GEOMETRY.find((g) => (globalThis.innerWidth ?? 390) >= g.min);

  const lerpAt = (arr, t) => {
    const k = Math.min(Math.floor(t), arr.length - 2);
    return arr[k] + (arr[k + 1] - arr[k]) * (Math.min(t, arr.length - 1) - k);
  };

  /** وضع الغلاف عند موضع متصل p؛ التالي (p>0) على اليسار كاتجاه القراءة. */
  const coverPose = (p) => {
    const g = heroGeometry(), a = Math.min(Math.abs(p), 3);
    return { x: -Math.sign(p) * lerpAt(g.x, a), s: lerpAt(g.s, a), o: lerpAt(g.o, a) };
  };
  const BASE = 'translate(-50%, -50%)';
  /** موضع كل غلاف من المختار، من نصف الدائرة إلى نصفها. */
  const placeOf = (i, at) => {
    const n = ctx.state.heroItems.length, d = (((i - at) % n) + n) % n;
    return d > n / 2 ? d - n : d;
  };
  const covers = () => [...ctx.q('heroTrack').children].filter((c) => c.dataset.i);

  function heroCoverNode(w, i) {
    const c = el('button', 'mg-cover');
    c.type = 'button';
    c.dataset.i = String(i);
    c.dataset.workId = String(w.id);
    c.setAttribute('aria-label', titleOf(w));
    void mountImage(c, w);
    c.onclick = () => {
      if (Number(c.dataset.pos) === 0) void openWork(w);
      else heroGoLogical(i);
    };
    return c;
  }

  /** «مكتبتي» من البنر: نفس فعل صفحة العمل وورقة البطاقة. */
  function toggleLibrary(w) {
    const d = descriptorOf(w);
    const had = Boolean(libraryEntry(d.seriesRef)?.row);
    if (had) sync.enqueue('library.remove', { seriesRef: d.seriesRef });
    else sync.enqueue('library.add', d);
    toast(had ? 'أزيل من مكتبتك' : 'أضيف إلى مكتبتك');
  }

  /** نوعه وحالته وعدد فصوله، بما يُعرف منها. */
  const factsOf = (w, { count = false } = {}) => [(w.genres || []).slice(0, 2).map(genreAr).join('، '), STATUS_AR[w.status], count && w.chapters ? countLabel(w.chapters, 'chapter') : null].filter(Boolean).join(' · ');
  /** سطر العمل وأزراره، لبنري المانجا كليهما. */
  function linesOf(w) {
    // «ما يقرؤه أصدقاؤك» يقول من يقرؤه: هو سبب ظهوره هنا
    const kicker = w._heroNote || factsOf(w);
    const acts = el('div', 'mg-acts');
    // الجوال: زر واحد بشكل الأقسام الثلاثة ومعه «مكتبتي» و«التفاصيل» (اعتماد المالك، 30 ديسمبر، يحل محل قرار النص بلا
    // حاوية). الشاشة العريضة كما كانت: «اقرأ الآن» نص وحده
    const read = el('button', 'mg-read');
    read.type = 'button';
    // قاعدة المالك (30 ديسمبر 2026): أيقونة المانجا قراءة، والتشغيل للأنمي والسينما وحدهما
    read.innerHTML = `${glyph('manga', { size: 18, solid: true })}<span>اقرأ الآن</span>`;
    read.onclick = () => void openWork(w); // بطاقة العمل أولًا كزر «شاهد» في الأنمي والسينما، لا الفصل مباشرة (المالك، 31 ديسمبر 2026)
    acts.append(read, ...heroSideButtons({ el, glyph, name: 'مكتبتي', isOn: () => libraryEntry(String(w.id))?.row, toggle: () => toggleLibrary(w), details: () => void openWork(w) }));
    return { kicker, acts };
  }

  /** كلام عمل وأزراره: يُبنى مرة ويبقى للحالي وجاريه، والقديم والجديد يمشيان معًا مع الأغلفة. */
  const copies = new Map();
  function copyOf(i) {
    const w = ctx.state.heroItems[i], kept = copies.get(i);
    if (kept?.w === w && kept.root.isConnected) return kept;
    kept?.root.remove();
    const name = el('h3', 'hero-name', titleOf(w));
    name.dir = 'auto';
    const { kicker, acts } = linesOf(w);
    const root = el('div', 'mg-lines'), copy = [kicker ? el('div', 'hero-kicker', kicker) : null, name].filter(Boolean);
    root.append(...copy, acts);
    const made = { w, root, copy, steady: [acts] };
    copies.set(i, made);
    hide(made, true);
    ctx.q('heroCopy').append(root);
    return made;
  }
  const hide = (c, off) => { for (const n of [...c.copy, ...c.steady]) n.classList.toggle('flow-off', off); c.root.inert = off; };

  function paintHeroAmbient(w) {
    const amb = ctx.q('heroAmb');
    const key = String(w.id);
    if (amb.dataset.key === key) return;
    amb.dataset.key = key;
    const layer = el('div', 'mg-amb-layer');
    amb.append(layer);
    // لا تظهر الطبقة قبل صورتها: كانت مكانها الفاتح يظهر أولًا ثم يغمق حين تصل الصورة.
    // الطبقات معتمة داخل حاوية بشفافية ثابتة، فالتبديل انتقال ألوان بالغمق نفسه لا إضاءة ثم إطفاء.
    const show = () => {
      if (!layer.isConnected || amb.dataset.key !== key) return;
      requestAnimationFrame(() => layer.classList.add('in'));
      const old = [...amb.children].filter((n) => n !== layer);
      setTimeout(() => old.forEach((n) => n.remove()), 1000);
    };
    void mountImage(layer, w).then((url) => {
      const img = layer.querySelector(':scope > img');
      if (!url || !img) return layer.remove();
      if (img.complete && img.naturalWidth) show();
      else img.decode?.().then(show, () => layer.remove()) ?? img.addEventListener('load', show, { once: true });
    }, () => layer.remove());
  }

  // ‹2› stateful statements in between stay in shell.js
  const flow = createFlow({
    layers: (a, b, side) => {
      const to = b ?? a, out = copyOf(a), into = b === null ? null : copyOf(b);
      ctx.q('heroCopy').classList.add('flowing');
      const move = covers().flatMap((c) => {
        const from = placeOf(Number(c.dataset.i), a), end = placeOf(Number(c.dataset.i), to), straight = from - (b === null ? 0 : side);
        const z = (t) => 10 - Math.round(Math.min(Math.abs(t < 0.5 ? from : end), 3) * 2);
        const gone = coverPose(from).o < 0.01 && coverPose(end).o < 0.01;
        // الذي يلفّ من طرف إلى طرف: يخفت في طرفه ثم يظهر في الآخر، فلا يطير عرض الشاشة
        const at = end === straight || b === null ? (t) => coverPose(from + (end - from) * t)
          : (t) => (t < 0.5 ? { ...coverPose(from - side * t), o: coverPose(from).o * (1 - 2 * t) } : { ...coverPose(end + side * (1 - t)), o: coverPose(end).o * (2 * t - 1) });
        return gone ? [] : [{ node: c, base: BASE, at, z }];
      });
      const width = globalThis.innerWidth ?? 390;
      return [...move, ...copyLayers(out.copy, into?.copy ?? [], side, Math.min(width, 900)), ...steadyLayers(out.steady, into?.steady), ...dots.layers(a, to)];
    },
    onTurn: (i) => { for (const [k, c] of copies) hide(c, k !== i); },
    onRest: (i) => {
      ctx.q('heroCopy').classList.remove('flowing');
      settleCovers();
      dots.set(i);
      const n = ctx.state.heroItems.length, keep = new Set([i, (i + 1) % n, (i - 1 + n) % n]);
      for (const k of keep) copyOf(k);
      for (const [k, c] of copies) { hide(c, k !== i); if (!keep.has(k)) { c.root.remove(); copies.delete(k); } }
    },
  });

  /** الأغلفة في مواضعها الثابتة حول المختار. */
  function settleCovers() {
    for (const c of covers()) {
      const d = placeOf(Number(c.dataset.i), ctx.state.heroIndex), p = coverPose(d);
      c.dataset.pos = String(d);
      c.tabIndex = d === 0 ? 0 : -1;
      c.setAttribute('aria-hidden', String(Math.abs(d) > 1));
      c.style.transform = `${BASE} translateX(${p.x.toFixed(1)}px) scale(${p.s.toFixed(4)})`;
      c.style.opacity = p.o.toFixed(3);
      c.style.zIndex = String(10 - Math.round(Math.min(Math.abs(d), 3) * 2));
      c.style.pointerEvents = Math.abs(d) > 2.2 ? 'none' : '';
    }
  }

  const dots = heroDots(el);

  function heroPosition(anim = true) {
    const items = ctx.state.heroItems;
    const n = items.length;
    if (!n) return;
    const i = ctx.state.heroIndex = ((ctx.state.heroIndex % n) + n) % n;
    if (anim && flow.at !== null && flow.at < n) {
      flow.go(i, Math.sign(placeOf(i, flow.at)) || 1, { duration: DUR.big });
    } else {
      // الهيكل أو قائمة سابقة تركت كلامًا غير كلامنا: لا يبقى تحت الجديد
      copies.clear();
      dots.resize(n);
      ctx.q('heroCopy').replaceChildren();
      ctx.q('heroCopy').classList.add('flow-lines');
      flow.set(i);
    }
    paintHeroAmbient(items[i]);
  }

  function heroNext() {
    if (!ctx.state.heroItems.length) return;
    ctx.state.heroIndex += 1;
    heroPosition(true);
  }

  function heroGoLogical(i) {
    ctx.state.heroIndex = i;
    heroPosition(true);
    restartHero();
  }

  function bindHero() {
    const hero = ctx.q('hero');
    if (hero.dataset.bound) return;
    hero.dataset.bound = '1';
    const stage = ctx.q('heroTrack');
    const step = () => heroGeometry().x[1];
    // السحب بتنفيذ نظام الحركة، كبنرات الأقسام الأخرى. الأغلفة وكلامها تتبع الإصبع نفسه: سحب مسافة غلاف يجلب التالي إلى الوسط
    let slop = 0;
    drag(hero, {
      start: () => { clearInterval(ctx.state.heroTimer); slop = 0; if (ctx.state.heroItems.length) flow.take(); },
      move: (dx) => {
        const n = ctx.state.heroItems.length;
        if (n < 2) return;
        slop ||= Math.sign(dx) * SWIPE.slop;
        const p = (dx - slop) / step(), side = Math.sign(p) || 1, whole = Math.min(3, Math.floor(Math.abs(p)));
        const from = (((ctx.state.heroIndex + side * whole) % n) + n) % n;
        flow.pose((from + side + n) % n, side, Math.min(1, Math.abs(p) - whole), from);
      },
      end: (turn, dx) => {
        if (!ctx.state.heroItems.length) return;
        // المسافة تحدد كم غلافًا، والنفضة القصيرة السريعة غلافًا واحدًا فقط: لا تخطٍّ لم يقصده الإصبع
        const shift = turn && Math.max(-3, Math.min(3, Math.round(dx / step()) || turn));
        ctx.state.heroIndex += shift;
        heroPosition(true);
      },
      rest: () => { if (!flow.moving && ctx.state.heroItems.length) flow.back(); restartHero(); },
    });
    ctx.q('heroDots')?.replaceWith?.(dots.node);
    // تغيّر عرض الشاشة يغيّر المسافات: تُعاد المواضع بلا حركة
    globalThis.addEventListener?.('resize', onResize, { passive: true });
    mountHomeDepth('manga', hero, () => ctx.currentPage() === 'home' && ctx.q('mangaHome')?.hidden === false);
  }

  const onResize = () => { if (ctx.state.heroItems.length && !flow.moving) settleCovers(); };
  /** القشرة تُدمَّر: مستمع المقاس يمسك البانر القديم. */
  function destroy() {
    globalThis.removeEventListener?.('resize', onResize);
    clearInterval(ctx.state.heroTimer);
    releaseHomeLooks();
  }

  /** قرار المالك (30 ديسمبر 2026): الأغلفة لا تلف وحدها أبدًا (كانت تلف وأنت تنزل)، تلف بلمستك فقط. */
  function restartHero() {
    clearInterval(ctx.state.heroTimer);
    ctx.state.heroTimer = null;
  }

  return { bindHero, destroy, heroCoverNode, heroPosition, factsOf, linesOf, restartHero };
}
