/**
 * «اختر لي»: عجلة أغلفة بعمق، تدور من ضغطتك ثم تهدأ على عمل واحد فيُفتح مشهده. لا تعطيك ما في مكتبتك ولا ما خرج
 * لك قبل قليل. الحركة كلها إطارات محسوبة مرة قبل الدوران على transform وopacity، فتبقى سلسة والصفحة مشغولة.
 */
import { loadAnimeArt } from '../../lib/anime-art.js';
import { unique, worldOf } from '../../lib/discover-feed.js';
import { createJoint, knownRatio, ratioOf, rectIn, track } from '../shared-element.js';
import { DUR, EASE, SHIFT, press, reduced, run } from '../motion-system.js';
import { WORLDS } from './parts.js';

const MOODS = [['any', 'أي شيء'], ['Action', 'حماس'], ['Comedy', 'ضحك'], ['Mystery', 'لغز'], ['Romance', 'رومانسية'], ['Horror', 'رعب'], ['Fantasy', 'خيال']];
const LAST_KEY = 'vantara.discover.picks.v1';
const TURNS = 18;
const SPAN = 3;

/** موضع غلاف يبعد `p` خطوات عن الوسط: الأوسط أمامك، وما حوله ينعطف ويبتعد. */
export function reelPose(p) {
  const near = Math.max(-1, Math.min(1, p));
  const far = Math.abs(p);
  const x = near * 74 + (p - near) * 46; // نسبة من عرض الغلاف
  return { transform: `translate3d(${x.toFixed(1)}%, 0, ${(-Math.min(far, 1) * 190 - Math.max(0, far - 1) * 70).toFixed(0)}px) rotateY(${(-near * 48).toFixed(1)}deg)`, opacity: far >= SPAN ? 0 : far > SPAN - 1 ? SPAN - far : 1 };
}
/** إطارات غلاف طوال الدوران: متساوية في المسافة، والمنحنى (دخول ناعم) على الحركة كلها فتهدأ العجلة وحدها. */
export function reelFrames(index, turns = TURNS, start = 0) {
  const out = [];
  for (let i = 0; i <= turns * 2; i++) out.push(reelPose(index - start - i / 2));
  return out;
}

export function createPick(ctx) {
  const { el, glyph, parts, q, feed, open, owned, inList, toggleList, haptic, routes } = ctx;
  let world = 'all', mood = 'any', spinning = false, token = 0, items = [], landed = null, ui = null;
  let lately = null; // ما وقف عنده في هذه الجلسة، ولو لم يُحفظ
  const recent = () => { if (lately) return lately; try { return JSON.parse(localStorage.getItem(LAST_KEY) ?? '[]'); } catch { return []; } };

  const pool = () => {
    const mine = owned();
    const all = worldOf(feed(), world).pool.filter((x) => x.cover && (mood === 'any' || x.genres.includes(mood)));
    const skip = new Set(recent());
    const free = all.filter((x) => !mine.has(x.ref));
    const best = free.filter((x) => !skip.has(x.ref));
    return best.length >= 4 ? best : free.length >= 4 ? free : all;
  };
  const shuffle = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(ctx.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  let center = 0;
  /** `keep`: بطاقات ظاهرة الآن تبقى هي نفسها في أول الشريط، فلا يُعاد رسم غلاف تراه العين. */
  function paintReel(list, mid, keep = []) {
    items = list; center = mid;
    ui.reel.replaceChildren(...list.map((x, i) => {
      const c = keep[i] ?? el('span', 'dw-reel-c');
      c.classList.remove('is-chosen');
      c.dataset.join = `reel:${i - mid}`;
      c.dataset.joinArt = '';
      c.dataset.kind = x.kind;
      if (!keep[i]) c.append(parts.pic(x.cover, '', { eager: true, fallback: x.small }));
      Object.assign(c.style, reelPose(i - mid));
      return c;
    }));
  }
  /** السحبة التالية: تُختار ويُجهَّز غلافها وفنها قبل أن تدور العجلة، فلا وقفة بين وصول البطاقات ودورانها. */
  let next = null;
  function draw() {
    const from = pool();
    if (from.length < 2) return null;
    const deck = shuffle(from), chosen = deck[0], img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.src = chosen.cover;
    return { deck, chosen, face: img.decode?.().catch(() => {}), art: chosen.kind === 'anime' ? loadAnimeArt(chosen.n).catch(() => null) : Promise.resolve(null) };
  }
  function idle(given = null, { turn = false } = {}) {
    landed = null;
    const list = given ?? shuffle(pool()).slice(0, 7), mid = Math.min(3, list.length >> 1);
    if (turn) parts.join(ui.reel, () => paintReel(list, mid)); else paintReel(list, mid);
    ui.page.dataset.state = 'idle';
    ui.copy.replaceChildren(el('p', 'dw-pick-ask', 'ما مزاجك الليلة؟'));
    ui.go.querySelector('span').textContent = 'اختر لي';
    ui.go.disabled = list.length < 2;
    if (list[mid]) dim(list[mid]);
    if (list.length < 2) ui.copy.replaceChildren(parts.note('لم يبقَ شيء بهذا المزاج', 'جرّب مزاجًا أو عالمًا آخر.'));
  }
  // ───── الخلفية: ضوء هادئ وأنت تختار، ثم الغلاف المختار نفسه يتمدد حتى يصير المشهد ─────
  let win = null;
  const dim = (x) => { const l = ui.glow.turn(x.small ?? x.cover); track(l, { ms: DUR.big, onEnd: () => ui.glow.settle(true) }); };
  function closeScene() {
    if (!win) return;
    const w = win, card = ui.reel.children[center];
    win = null;
    // المشهد يعود غلافًا في العجلة قبل أن تدور
    const to = card ? { ...rectIn(card, ui.back), r: 12 } : null;
    if (!to || !landed) return w.destroy();
    const spec = { ...w.spec, image: w.spec.image, place: (n) => { n.className = 'jt dw-jt is-full'; }, rest: to };
    w.go(spec, { turn: -14, lift: 80, ms: DUR.big, onEnd: () => w.destroy(), link: () => [[w.node.querySelector('.jt-clip'), [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.6 }, { opacity: 0, offset: 1 }]]] });
  }
  async function openScene(x, card, src) {
    dim(x);
    if (x.kind === 'manga' || !src) return;
    const mine = token, a = knownRatio(src) ?? await ratioOf(src);
    if (!a || mine !== token || landed !== x) return;
    const from = { ...rectIn(card, ui.back), r: 12 };
    win = createJoint(ui.back, { className: 'dw-jt' });
    win.show({ id: 'card', image: { src: x.cover, a: card.offsetWidth / card.offsetHeight, x: 0.5, y: 0.5 }, place: (n) => { n.className = 'jt dw-jt is-full'; }, rest: from });
    win.go({ id: x.ref, image: { src, a, x: 0.5, y: 0.3 }, place: (n) => { n.className = 'jt dw-jt is-full'; }, rest: { r: 0, bleed: 40 } }, { from, turn: 14, lift: 80 });
  }

  /** ما وقف عنده مؤخرًا لا يعود قريبًا. تخزين ممتلئ لا يوقف العجلة: كانت هذه الكتابة ترمي فيبقى الزر «يدور» بلا حركة. */
  function remember(ref) { lately = [ref, ...recent().filter((r) => r !== ref)].slice(0, 30); try { localStorage.setItem(LAST_KEY, JSON.stringify(lately)); } catch { /* تبقى لهذه الجلسة */ } }
  async function spin() {
    if (spinning) return;
    const mine = token + 1;
    try { await turn(); } catch (e) { console.warn('pick', e); if (token === mine) idle(); } finally { if (token === mine) spinning = false; }
  }
  async function turn() {
    const plan = next ?? draw();
    next = null;
    if (!plan) return idle();
    spinning = true;
    const mine = ++token;
    const { deck, chosen, art, face } = plan;
    // الشريط يبدأ مما تراه الآن في مكانه (السبعة حول الوسط)، ثم ما يمر أمامك، ثم المختار وجاراه: لا قفزة في أوله
    const first = Math.max(0, center - 3), seen = items.slice(first, center + 4), mid = Math.min(3, center);
    const same = [...ui.reel.children].slice(first, center + 4);
    const strip = [...seen];
    for (let i = 0; strip.length < mid + TURNS + SPAN + 1; i++) strip.push(deck[1 + (i % Math.max(1, deck.length - 1))] ?? deck[0]);
    const stop = mid + TURNS;
    strip[stop] = chosen;
    remember(chosen.ref);
    ui.page.dataset.state = 'spin';
    ui.copy.replaceChildren(el('p', 'dw-pick-ask', 'لحظة…'));
    closeScene();
    landed = null;
    paintReel(strip, mid, same);
    haptic();
    const cards = [...ui.reel.children];
    // الغلاف المختار يُفك قبل أن تصل إليه العجلة: لا وصول إلى مربع فارغ
    await Promise.race([face, new Promise((r) => setTimeout(r, DUR.big))]);
    if (mine !== token) return;
    await new Promise((done) => {
      if (reduced()) return done();
      cards.forEach((c, i) => run(c, reelFrames(i, TURNS, mid), { duration: DUR.big * 6, easing: EASE.enter }));
      // آخر المنحنى لا تراه العين: المشهد يُفتح والعجلة تستقر، لا بعد سكون فارغ
      setTimeout(done, DUR.big * 4);
    });
    if (mine !== token) return;
    cards.forEach((c, i) => Object.assign(c.style, reelPose(i - stop)));
    center = stop;
    land(chosen, cards[stop], await Promise.race([art, new Promise((r) => setTimeout(r, DUR.page, null))]));
    spinning = false;
  }

  function land(x, card, extra) {
    landed = x;
    ui.page.dataset.state = 'landed';
    ui.page.dataset.kind = x.kind;
    haptic();
    card.classList.add('is-chosen');
    press(card.querySelector('img') ?? card);
    void openScene(x, card, x.kind === 'manga' ? null : extra?.fanart ?? x.wide);
    const acts = el('div', 'dw-acts');
    const see = parts.btn('dw-btn dw-btn--go', null, () => open(x, win?.node ?? card));
    see.innerHTML = `${glyph(x.kind === 'manga' ? 'book' : 'play', { size: 19, filled: x.kind !== 'manga' })}<span>${x.kind === 'manga' ? 'اقرأ' : 'شاهد'}</span>`;
    const save = parts.btn('dw-side', 'مكتبتي', () => { toggleList(x); paint(); });
    const paint = () => { const on = inList(x); save.innerHTML = glyph(on ? 'check' : 'plus', { size: 22 }); save.setAttribute('aria-pressed', String(on)); };
    paint();
    const again = parts.btn('dw-side', 'من جديد', () => void spin());
    again.innerHTML = ctx.dice;
    acts.append(see, save, again);
    ui.copy.replaceChildren(parts.mark(x, x.logo ?? extra?.logo ?? null), parts.facts(x), parts.text('p', 'dw-about', x.text), acts);
    [...ui.copy.children].forEach((n, i) => run(n, [{ opacity: 0, transform: 'translate3d(0, 14px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.page, easing: EASE.enter, delay: i * 45, fill: 'backwards' }));
  }

  function build() {
    const page = q('discoverPick');
    const back = parts.btn('dw-back', 'رجوع', ctx.back);
    back.innerHTML = glyph('back', { size: 24 });
    const art = el('div', 'dw-pick-back');
    const reel = el('div', 'dw-reel');
    const copy = el('div', 'dw-pick-copy');
    copy.setAttribute('aria-live', 'polite');
    const pickWorld = (w) => { if (spinning) return; next = null; world = w; worlds.set(w); closeScene(); idle(null, { turn: true }); };
    const pickMood = (m) => { if (spinning) return; next = null; mood = m; moods.set(m); closeScene(); idle(null, { turn: true }); };
    const worlds = parts.names(WORLDS, world, pickWorld, { label: 'العالم' });
    const moods = parts.names(MOODS, mood, pickMood, { cls: 'dw-names--sm', label: 'المزاج' });
    const go = parts.btn('dw-btn dw-btn--go dw-pick-go', null, () => void spin());
    go.innerHTML = `${ctx.dice}<span>اختر لي</span>`;
    const foot = el('div', 'dw-pick-foot');
    foot.append(moods.nav, go);
    const bar = el('header', 'dw-pick-bar');
    bar.append(back, worlds.nav);
    const glow = parts.glow();
    art.append(glow.node);
    page.replaceChildren(art, el('div', 'dw-shade'), bar, reel, copy, foot);
    ui = { page, back: art, glow, reel, copy, foot, go, worlds, moods };
  }

  return {
    /** `fan`: مروحة الصفحة الرئيسية. أغلفتها السبعة نفسها تنفرد إلى العجلة، ثم تدور. والرجوع يجمعها. */
    open(w = 'all', { now = false, fan = null } = {}) {
      if (!ui) build();
      token += 1; spinning = false;
      win?.destroy(); win = null;
      world = w; mood = fan ? 'any' : mood;
      ui.worlds.set(w); ui.moods.set(mood);
      next = now ? draw() : null;
      const mine = token, cards = fan ? [...fan.children] : [];
      const seen = cards.length === 7 && cards.some((c) => { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
      const starts = seen && !reduced() ? cards.map((c) => { const r = c.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: c.offsetWidth, rz: new DOMMatrix(getComputedStyle(c).transform) }; }) : null;
      const angle = (m) => (Math.atan2(m.b, m.a) * 180) / Math.PI;
      const begin = () => { if (now && mine === token) void spin(); };
      if (starts) routes.go('discoverPick', {
        land() {
          const box = ui.reel.getBoundingClientRect(), all = [...ui.reel.children];
          const late = (y) => [{ opacity: 0, transform: `translate3d(0px, ${y}px, 0px)`, offset: 0 }, { opacity: 0, transform: `translate3d(0px, ${y}px, 0px)`, offset: 0.5 }, { opacity: 1, transform: 'translate3d(0px, 0px, 0px)', offset: 1 }];
          track([...all.map((c, i) => {
            const s = starts[i], to = reelPose(i - center);
            const dx = s.cx - (box.left + box.width / 2), dy = s.cy - (box.top + box.height / 2), k = s.w / c.offsetWidth;
            const far = Math.abs(i - center) * 0.05;
            const from = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0px) rotateZ(${angle(s.rz).toFixed(2)}deg) scale(${k.toFixed(4)})`;
            return [c, [{ transform: from, opacity: 1, offset: 0 }, { transform: from, opacity: 1, offset: far }, { transform: to.transform, opacity: to.opacity, offset: 1 }]];
          }), [ui.copy, late(18)], [ui.foot, late(34)]], { onEnd: begin });
        },
        home: {
          leave() { const c = ui.reel.children[center], i = c?.querySelector('img'); return c && i?.naturalWidth ? { p: { ...rectIn(c, document.documentElement), y: c.getBoundingClientRect().top, x: c.getBoundingClientRect().left, r: 12 }, image: { src: i.currentSrc || i.src, a: i.naturalWidth / i.naturalHeight, x: 0.5, y: 0.5 } } : null; },
          land(got) { const c = fan.children[3], i = c?.querySelector('img'); if (!c?.isConnected || !got) return; routes.carry(got.p, c, { images: [got.image, ...(i?.naturalWidth && i.src !== got.image.src ? [{ src: i.src, a: i.naturalWidth / i.naturalHeight, x: 0.5, y: 0.5 }] : [])], turn: 24, lift: 90 }); },
        },
      });
      idle(starts ? fan.items : null);
      ctx.showPage('discoverPick');
      if (!starts) begin();
    },
    spin,
    state: () => ({ world, mood, spinning, landed }),
  };
}
