/**
 * «اختر لي»: عجلة أغلفة بعمق، تدور من ضغطتك ثم تهدأ على عمل واحد فيُفتح مشهده. لا تعطيك ما في مكتبتك ولا ما خرج
 * لك قبل قليل. الحركة كلها إطارات محسوبة مرة قبل الدوران على transform وopacity، فتبقى سلسة والصفحة مشغولة.
 */
import { loadAnimeArt } from '../../lib/anime-art.js';
import { worldOf } from '../../lib/discover-feed.js';
import { track } from '../shared-element.js';
import { DUR, EASE, press, reduced, run, weave } from '../motion-system.js';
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
  const { el, glyph, parts, q, feed, open, owned, inList, toggleList, haptic } = ctx;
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

  /** كلام الصفحة: القديم يذوب في مكانه والجديد يظهر معه. وقبل أن تُفتح الصفحة يُكتب كما هو. */
  const say = (...nodes) => { const put = () => ui.copy.replaceChildren(...nodes); if (ctx.currentPage() === 'discoverPick') weave(ui.copy, put); else put(); };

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
      if (!keep[i]) c.append(parts.pic(x.cover, '', { eager: true, fallback: x.small, official: x.official }));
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
    ui.go.querySelector('span').textContent = 'اختر لي';
    ui.go.disabled = list.length < 2;
    if (list[mid]) dim(list[mid]);
    if (list.length >= 2) say(el('p', 'dw-pick-ask', 'ما مزاجك الليلة؟')); else say(parts.note('لم يبقَ شيء بهذا المزاج', 'جرّب مزاجًا أو عالمًا آخر.'));
  }
  // ───── الخلفية: ضوء هادئ وأنت تختار، ثم مشهد العمل المختار يظهر فوقه ─────
  const dim = (x) => { const l = ui.glow.turn(x.small ?? x.cover); track(l, { ms: DUR.big, onEnd: () => ui.glow.settle(true) }); };
  const closeScene = () => ui.scene.set(null);
  function openScene(x, src) { dim(x); if (x.kind !== 'manga' && src) ui.scene.set(src); }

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
    say(el('p', 'dw-pick-ask', 'لحظة…'));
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
    openScene(x, x.kind === 'manga' ? null : extra?.fanart ?? x.wide);
    const acts = el('div', 'dw-acts');
    const see = parts.btn('dw-btn dw-btn--go', null, () => open(x));
    see.innerHTML = `${glyph(x.kind === 'manga' ? 'book' : 'play', { size: 19, filled: x.kind !== 'manga' })}<span>${x.kind === 'manga' ? 'اقرأ' : 'شاهد'}</span>`;
    const save = parts.btn('dw-side', 'مكتبتي', () => { toggleList(x); paint(); });
    const paint = () => { const on = inList(x); save.innerHTML = glyph(on ? 'check' : 'plus', { size: 22 }); save.setAttribute('aria-pressed', String(on)); };
    paint();
    const again = parts.btn('dw-side', 'من جديد', () => void spin());
    again.innerHTML = ctx.dice;
    acts.append(see, save, again);
    say(parts.mark(x, x.logo ?? extra?.logo ?? null), parts.facts(x), parts.text('p', 'dw-about', x.text), acts);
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
    const wide = el('div', 'dw-pick-scene');
    art.append(glow.node, wide);
    page.replaceChildren(art, el('div', 'dw-shade'), bar, reel, copy, foot);
    ui = { page, scene: parts.still(wide), glow, reel, copy, foot, go, worlds, moods };
  }

  return {
    /** `fan`: مروحة الصفحة الرئيسية. أغلفتها السبعة هي أول العجلة، والعجلة تدور بعد أن تصل الصفحة لا معها. */
    open(w = 'all', { now = false, fan = null } = {}) {
      if (!ui) build();
      token += 1; spinning = false;
      closeScene();
      world = w; mood = fan ? 'any' : mood;
      ui.worlds.set(w); ui.moods.set(mood);
      next = now ? draw() : null;
      const mine = token;
      idle(fan?.items ?? null);
      ctx.showPage('discoverPick');
      if (now) setTimeout(() => { if (mine === token && ctx.currentPage() === 'discoverPick') void spin(); }, reduced() ? 0 : DUR.page);
    },
    spin,
    state: () => ({ world, mood, spinning, landed }),
  };
}
