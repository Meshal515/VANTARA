// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { heroSideButtons, mountHomeDepth, releaseHomeLooks } from '../home-look.js';
import { glyph } from '../icons.js';
import { drag } from '../motion-system.js';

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

  /** يضع الغلاف عند موضع متصل p؛ التالي (p>0) على اليسار كاتجاه القراءة. */
  function placeCover(c, p, animate) {
    const g = heroGeometry();
    const a = Math.min(Math.abs(p), 3);
    const x = -Math.sign(p) * lerpAt(g.x, a);
    const prev = Number(c.dataset.p ?? p);
    c.dataset.p = String(p);
    // الذي يلفّ من طرف إلى طرف يمرّ وهو خارج الشاشة: بلا حركة، فلا يطير عرضها
    const jump = Math.abs(prev - p) > 2.5;
    c.style.transition = animate && !jump ? '' : 'none';
    c.style.transform = `translate(-50%, -50%) translateX(${x.toFixed(1)}px) scale(${lerpAt(g.s, a).toFixed(4)})`;
    c.style.opacity = lerpAt(g.o, a).toFixed(3);
    c.style.zIndex = String(10 - Math.round(a * 2));
    c.style.pointerEvents = a > 2.2 ? 'none' : '';
    if (jump && animate) { void c.offsetWidth; c.style.transition = ''; }
  }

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

  function paintHeroCopy(w, animate) {
    const copy = ctx.q('heroCopy');
    const kicker = [(w.genres || []).slice(0, 2).map(genreAr).join('، '), STATUS_AR[w.status]].filter(Boolean).join(' · ');
    const name = el('h3', 'hero-name', titleOf(w));
    name.dir = 'auto';
    const acts = el('div', 'mg-acts');
    // الجوال: زر واحد بشكل الأقسام الثلاثة ومعه «مكتبتي» و«التفاصيل» (اعتماد المالك، 30 ديسمبر، يحل محل قرار النص بلا
    // حاوية). الشاشة العريضة كما كانت: «اقرأ الآن» نص وحده
    const read = el('button', 'mg-read');
    read.type = 'button';
    // قاعدة المالك (30 ديسمبر 2026): أيقونة المانجا قراءة، والتشغيل للأنمي والسينما وحدهما
    read.innerHTML = `${glyph('manga', { size: 18, solid: true })}<span>اقرأ الآن</span>`;
    read.onclick = () => void openWork(w, { autoRead: true });
    acts.append(read, ...heroSideButtons({ el, glyph, name: 'مكتبتي', isOn: () => libraryEntry(String(w.id))?.row, toggle: () => toggleLibrary(w), details: () => void openWork(w) }));
    const lines = [kicker ? el('div', 'hero-kicker', kicker) : null, name, acts].filter(Boolean);
    const swap = () => {
      copy.replaceChildren(...lines);
      copy.classList.remove('mg-swapping');
    };
    clearTimeout(ctx.state.heroCopyTimer);
    if (!animate || !copy.childElementCount) return swap();
    // الكلام يتلاشى ثم يظهر الجديد مكانه: لا قفزة نص ولا سطور تتطاير
    copy.classList.add('mg-swapping');
    ctx.state.heroCopyTimer = setTimeout(swap, 140);
  }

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
  /** المواضع حول المختار مع إزاحة السحب الجارية (offset بوحدة «غلاف واحد»). */
  function layoutHero(offset, animate) {
    const n = ctx.state.heroItems.length;
    if (!n) return;
    for (const c of ctx.q('heroTrack').children) {
      if (!c.dataset.i) continue;
      let d = (Number(c.dataset.i) - ctx.state.heroIndex + n) % n;
      if (d > n / 2) d -= n;
      c.dataset.pos = String(d);
      c.tabIndex = d === 0 ? 0 : -1;
      c.setAttribute('aria-hidden', String(Math.abs(d) > 1));
      placeCover(c, d - offset, animate);
    }
  }

  function heroPosition(anim = true) {
    const items = ctx.state.heroItems;
    const n = items.length;
    if (!n) return;
    ctx.state.heroIndex = ((ctx.state.heroIndex % n) + n) % n;
    layoutHero(0, anim);
    paintHeroCopy(items[ctx.state.heroIndex], anim);
    paintHeroAmbient(items[ctx.state.heroIndex]);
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
    // السحب بتنفيذ نظام الحركة، كبنرات الأقسام الأخرى. الأغلفة تتبع الإصبع نفسه: سحب مسافة غلاف يجلب التالي إلى الوسط
    drag(stage, {
      start: () => clearInterval(ctx.state.heroTimer),
      move: (dx) => { hero.classList.add('dragging'); layoutHero(dx / step(), false); },
      end: (turn, dx) => {
        hero.classList.remove('dragging');
        if (!ctx.state.heroItems.length) return;
        // المسافة تحدد كم غلافًا، والنفضة القصيرة السريعة غلافًا واحدًا فقط: لا تخطٍّ لم يقصده الإصبع
        const shift = turn && Math.max(-3, Math.min(3, Math.round(dx / step()) || turn));
        ctx.state.heroIndex += shift;
        if (shift) heroPosition(true);
        else layoutHero(0, true);
      },
      rest: restartHero,
    });
    stage.addEventListener('dragstart', (e) => e.preventDefault());
    // PERF2: البانر خارج الشاشة (مرّرت تحته) لا يلفّ: كل لفة تعيد الأنماط وترتيب الطبقات إطارات متتالية
    // أثناء تمريرك، ولا أحد يراها. يرجع يلفّ حين يظهر.
    if (typeof IntersectionObserver === 'function') {
      heroWatch = new IntersectionObserver((entries) => { for (const e of entries) ctx.state.heroOffscreen = !e.isIntersecting; });
      heroWatch.observe(hero);
    }
    // تغيّر عرض الشاشة يغيّر المسافات: تُعاد المواضع بلا حركة
    globalThis.addEventListener?.('resize', onResize, { passive: true });
    mountHomeDepth('manga', hero, () => ctx.currentPage() === 'home' && !ctx.q('mangaHome').hidden);
  }

  let heroWatch = null;
  const onResize = () => layoutHero(0, false);
  /** القشرة تُدمَّر: المراقب ومستمع المقاس يمسكان البانر القديم. */
  function destroy() {
    heroWatch?.disconnect();
    heroWatch = null;
    globalThis.removeEventListener?.('resize', onResize);
    clearInterval(ctx.state.heroTimer);
    releaseHomeLooks();
  }

  function restartHero() {
    clearInterval(ctx.state.heroTimer);
    // يلفّ والرئيسية أمامك فقط: لا حركة في صفحة مخفية ولا والتطبيق في الخلفية
    if (ctx.state.heroItems.length > 1) ctx.state.heroTimer = setInterval(() => ctx.currentPage() === 'home' && ctx.root.dataset.section === 'manga' && !document.hidden && !ctx.state.heroOffscreen && heroNext(), 5200);
  }

  return { bindHero, destroy, heroCoverNode, heroPosition, restartHero };
}
