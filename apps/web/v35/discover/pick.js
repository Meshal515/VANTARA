/**
 * «اختر لي»: عجلة أغلفة بعمق، تدور من ضغطتك ثم تهدأ على عمل واحد فيُفتح مشهده. لا تعطيك ما في مكتبتك ولا ما خرج
 * لك قبل قليل. الحركة كلها إطارات محسوبة مرة قبل الدوران على transform وopacity، فتبقى سلسة والصفحة مشغولة.
 */
import { loadAnimeArt } from '../../lib/anime-art.js';
import { unique, worldOf } from '../../lib/discover-feed.js';
import { DUR, EASE, press, reduced, run } from '../motion-system.js';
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
export function reelFrames(index, turns = TURNS) {
  const out = [];
  for (let i = 0; i <= turns * 2; i++) out.push(reelPose(index - i / 2));
  return out;
}

export function createPick(ctx) {
  const { el, glyph, parts, q, feed, open, owned, inList, toggleList, haptic } = ctx;
  let world = 'all', mood = 'any', spinning = false, token = 0, items = [], landed = null, ui = null;
  const recent = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY) ?? '[]'); } catch { return []; } };

  const pool = () => {
    const mine = owned();
    const all = worldOf(feed(), world).pool.filter((x) => x.cover && (mood === 'any' || x.genres.includes(mood)));
    const skip = new Set(recent());
    const free = all.filter((x) => !mine.has(x.ref));
    const best = free.filter((x) => !skip.has(x.ref));
    return best.length >= 4 ? best : free.length >= 4 ? free : all;
  };
  const shuffle = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(ctx.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function paintReel(list, center) {
    items = list;
    ui.reel.replaceChildren(...list.map((x, i) => {
      const c = el('span', 'dw-reel-c');
      c.dataset.kind = x.kind;
      c.append(parts.pic(x.cover, '', { eager: true, fallback: x.small }));
      Object.assign(c.style, reelPose(i - center));
      return c;
    }));
  }
  function idle() {
    landed = null;
    const list = shuffle(pool()).slice(0, 7);
    paintReel(list, Math.min(3, list.length >> 1));
    ui.page.dataset.state = 'idle';
    ui.copy.replaceChildren(el('p', 'dw-pick-ask', 'وش مزاجك الليلة؟'));
    ui.go.querySelector('span').textContent = 'اختر لي';
    ui.go.disabled = list.length < 2;
    if (list[0]) scene(list[Math.min(3, list.length >> 1)], true);
    if (list.length < 2) ui.copy.replaceChildren(parts.note('ما بقي شيء بهذا المزاج', 'جرّب مزاجًا أو عالمًا آخر.'));
  }
  const scene = (x, dim, wide = x.kind === 'manga' ? null : x.wide) => {
    const s = el('div', `dw-pick-shot${dim ? ' is-dim' : ''}${wide ? '' : ' is-amb'}`);
    s.append(parts.pic(wide ?? x.small, '', { eager: true, fallback: x.small }));
    parts.crossfade(ui.back, s);
  };

  async function spin() {
    if (spinning) return;
    const from = pool();
    if (from.length < 2) return idle();
    spinning = true;
    const mine = ++token;
    const deck = shuffle(from);
    const chosen = deck[0];
    // الشريط: ما يمر أمامك، ثم المختار، ثم جاراه؛ يبدأ مما تراه الآن فلا يقفز
    const seen = items.slice(0, 7);
    const pass = [];
    for (let i = 0; pass.length < TURNS + SPAN + 1; i++) pass.push(deck[1 + (i % Math.max(1, deck.length - 1))] ?? deck[0]);
    const strip = unique(seen).length === 7 && !landed ? [...seen.slice(3), ...pass].slice(0, TURNS + SPAN + 1) : pass;
    strip[TURNS] = chosen;
    localStorage.setItem(LAST_KEY, JSON.stringify([chosen.ref, ...recent().filter((r) => r !== chosen.ref)].slice(0, 30)));
    const art = chosen.kind === 'anime' ? loadAnimeArt(chosen.n).catch(() => null) : Promise.resolve(null);
    ui.page.dataset.state = 'spin';
    ui.copy.replaceChildren(el('p', 'dw-pick-ask', 'لحظة…'));
    paintReel(strip, 0);
    haptic();
    const cards = [...ui.reel.children];
    // الغلاف المختار يُفك قبل أن تصل إليه العجلة: لا وصول إلى مربع فارغ
    const face = cards[TURNS].querySelector('img');
    await Promise.race([face?.decode?.().catch(() => {}), new Promise((r) => setTimeout(r, DUR.big))]);
    if (mine !== token) return;
    await new Promise((done) => {
      if (reduced()) return done();
      cards.forEach((c, i) => run(c, reelFrames(i), { duration: DUR.big * 6, easing: EASE.enter }));
      // آخر المنحنى لا تراه العين: المشهد يُفتح والعجلة تستقر، لا بعد سكون فارغ
      setTimeout(done, DUR.big * 4);
    });
    if (mine !== token) return;
    cards.forEach((c, i) => Object.assign(c.style, reelPose(i - TURNS)));
    land(chosen, cards[TURNS], await Promise.race([art, new Promise((r) => setTimeout(r, DUR.page, null))]));
    spinning = false;
  }

  function land(x, card, extra) {
    landed = x;
    ui.page.dataset.state = 'landed';
    ui.page.dataset.kind = x.kind;
    haptic();
    card.classList.add('is-chosen');
    press(card.querySelector('img') ?? card);
    scene(x, false, x.kind === 'manga' ? null : extra?.fanart ?? x.wide);
    const acts = el('div', 'dw-acts');
    const see = parts.btn('dw-btn dw-btn--go', null, () => open(x));
    see.innerHTML = `${glyph(x.kind === 'manga' ? 'book' : 'play', { size: 19, filled: x.kind !== 'manga' })}<span>${x.kind === 'manga' ? 'اقرأ' : 'شاهد'}</span>`;
    const save = parts.btn('dw-side', 'مكتبتي', () => { toggleList(x); paint(); });
    const paint = () => { const on = inList(x); save.innerHTML = glyph(on ? 'check' : 'plus', { size: 22 }); save.setAttribute('aria-pressed', String(on)); };
    paint();
    const again = parts.btn('dw-side', 'مرة ثانية', () => void spin());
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
    const pickWorld = (w) => { if (spinning) return; world = w; worlds.set(w); idle(); };
    const pickMood = (m) => { if (spinning) return; mood = m; moods.set(m); idle(); };
    const worlds = parts.names(WORLDS, world, pickWorld, { label: 'العالم' });
    const moods = parts.names(MOODS, mood, pickMood, { cls: 'dw-names--sm', label: 'المزاج' });
    const go = parts.btn('dw-btn dw-btn--go dw-pick-go', null, () => void spin());
    go.innerHTML = `${ctx.dice}<span>اختر لي</span>`;
    const foot = el('div', 'dw-pick-foot');
    foot.append(moods.nav, go);
    const bar = el('header', 'dw-pick-bar');
    bar.append(back, worlds.nav);
    page.replaceChildren(art, el('div', 'dw-shade'), bar, reel, copy, foot);
    ui = { page, back: art, reel, copy, go, worlds, moods };
  }

  return {
    open(w = 'all', { now = false } = {}) {
      if (!ui) build();
      token += 1; spinning = false;
      world = w;
      ui.worlds.set(w);
      ctx.showPage('discoverPick');
      idle();
      if (now) void spin();
    },
    spin,
    state: () => ({ world, mood, spinning, landed }),
  };
}
