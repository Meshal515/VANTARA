/**
 * حياة البطاقات على الكمبيوتر والآيباد: ميل بعمق حقيقي مع المؤشر، ثم نافذة تنمو من الغلاف بعد وقفة.
 * لا لمعة فوق الصورة: كانت بيضاء بـ42% تتبع المؤشر فتبهت ألوان الغلاف، والميل وحده يعطي العمق (المالك، 31 ديسمبر 2026).
 *
 * كل شيء بتفويض واحد على جذر التطبيق: لا مستمع لكل بطاقة، فبطاقة تُضاف غدًا تأخذ السلوك كاملًا. نوع بطاقة جديد يُسجَّل
 * في CARDS مرة، أو يحمل data-card وdata-card-art. وهوية العمل من data-work (tagWork) أو cardWork(node, work).
 *
 * القواعد: transform وopacity وحدهما. الطبقات للبطاقة الحية وحدها وتُزال حين تستقر. الخمول بلا إطار واحد: الحلقة تعمل
 * ما دام النابض يتحرك فقط. والجوال خارج هذا كله (أضيق من 700px، أو لمس على شاشة قصيرة).
 */
import { DUR, EASE, reduced } from './motion-system.js';
import { createCardWindow } from './card-window.js';

/** عائلة البطاقات كلها: ‏[البطاقة، إطار صورتها]. */
export const CARDS = Object.freeze([
  ['[data-card]', '[data-card-art]'],
  ['.work-card', '.poster'], // المانجا بأشكالها، والمحمّل
  ['.an-card', '.an-poster'], ['.ah-cw', '.ah-cw-img'], ['.ah-row', '.ah-row-th'], ['.an-hc', '.an-hc-stage'],
  ['.cn-poster', '.cn-poster-art'], ['.cn-wide', '.cn-wide-art'], ['.cn-chart-row', '.cn-chart-art'],
  ['.uv-po', '.uv-art'], ['.uv-rv', '.uv-rv-art'], ['.uv-slot', '.uv-slot-art'],
  ['.ul-card', '.ul-art'], ['.ul-recent', '.ul-recent-art'],
  ['.up-card', '.up-art'], ['.us-po', '.us-art'], ['.dw-po', '.dw-art2'], ['.hr-wide', '.hr-wide-art'],
  ['.pf-card', '.pf-card-frame'], ['.mg-src__cover:not(.mg-src__cover--loading)', ':scope'],
]);
export const CARD = CARDS.map(([c]) => c).join(', ');
const DEAD = '[data-blocked], [aria-hidden="true"], [hidden], [inert]';
export const cardOf = (node) => { const c = node?.closest?.(CARD) ?? null; return c && !c.matches(DEAD) ? c : null; };
export const artOf = (card) => { for (const [c, a] of CARDS) if (card.matches(c)) { const n = a === ':scope' ? card : card.querySelector(a); if (n) return n; } return null; };

const works = new WeakMap();
/** يعطي البطاقة عملها كما تعرفه شاشتها (التقييم، السنة، التصنيفات…)، فلا تسأل النافذة الشبكة عمّا هو معروف. */
export const cardWork = (node, work) => { if (node && work) { works.set(node, work); markCard(node, work.ref); } return node; };
export const workOf = (node) => works.get(node) ?? null;

let marksOf = null;
/** من أين تُعرف حالة العمل (شوهد، على الجهاز): `(ref) => [اسم الرمز، وصفه] | null`، وكيف يُرسم رمزها. */
export const setCardMarks = (fn) => { marksOf = fn; };
const WORLD = { anime: 'anime', cinema: 'cinema' };
/** عالم البطاقة (زواياها)، ورمز حالتها حين يكتمل بناؤها. الرمز على البطاقة لا على صورتها: محمّل الصور يبدّل ما في الإطار. */
export function markCard(node, ref) {
  if (!node?.dataset || !ref) return node;
  node.dataset.world = WORLD[/^(\w+):/.exec(ref)?.[1]] ?? 'manga';
  const mark = marksOf?.(String(ref));
  if (mark) node.append(mark);
  return node;
}

let current = null;
/** الضغطة المطولة على هذه البطاقة تفتح نافذتها؟ الشاشات التي لها ضغطتها (ورقة الخيارات) تسأل قبل أن تفتحها. */
export const takesPress = (card) => current?.takes(card) ?? false;

// ───── الميل: نابض واحد لكل بطاقة حية ─────
/** المنظور والتقدّم والميل الأقصى. غلاف كبير يميل أقل: المسافة نفسها عند حافته. */
export const DEPTH = Object.freeze({ p: 900, z: 42, tilt: 11 });
const SPRING = Object.freeze({ k: 210, c: 28 });
const REST = Object.freeze({ prime: 110, wait: 900, press: 430, focus: 750 });
/**
 * وقفة الفأرة قبل أن تنفتح النافذة، باختيار صاحب الجهاز (look.cardWindow وlook.cardWait). كاملة كل مرة: كانت 330ms للأول و130ms
 * لجاره بعده، فمن أغلق نافذة ومشى بمؤشره انفتحت عليه التالية في لحظتها وغطت ما يريد (المالك، 31 ديسمبر 2026).
 * ‏`ms`: ‏null لا تنفتح بالوقوف. `press`: الزر الأيمن يفتحها، وبدونه يبقى لقائمة الشاشة.
 */
export const dwellOf = (mode, seconds) => ({ ms: mode === 'auto' ? Math.max(0.3, Number(seconds) || 1) * 1000 : null, press: mode !== 'off' });
/** صورة أصغر من هذا لا تميل، وأكبر من هذا لا تنفتح: مشهد «تابع» الكبير يقول كل شيء بنفسه. */
const SIZE = Object.freeze({ tilt: 84, open: 560 });

/** أين المؤشر من البطاقة: ‏-1 إلى 1 في كل محور. */
export const pointerAt = (r, x, y) => {
  const c = (v) => Math.max(-1, Math.min(1, v));
  return [c((x - r.x - r.w / 2) / (r.w / 2 || 1)), c((y - r.y - r.h / 2) / (r.h / 2 || 1))];
};
/** وضع البطاقة عند ميل ورفع. نفس صيغة boxTransform في shared-element.js: النافذة تبدأ من هذا الوضع بلا قفزة. */
export const tiltPose = ([nx, ny, lift], w) => {
  const gain = w < SIZE.tilt ? 0 : Math.min(1, 260 / w);
  return { ry: nx * DEPTH.tilt * gain, rx: -ny * DEPTH.tilt * gain, z: DEPTH.z * lift * Math.min(1, 240 / w), p: DEPTH.p };
};
export const tiltTransform = (q) => `perspective(${q.p}px) translate3d(0px, 0px, ${q.z.toFixed(2)}px) rotateY(${q.ry.toFixed(3)}deg) rotateX(${q.rx.toFixed(3)}deg)`;
/** خطوة نابض مخمّد لا يتجاوز هدفه. يرجع هل استقر. */
export function springStep(v, vel, to, dt) {
  let still = true;
  for (let i = 0; i < v.length; i += 1) {
    // خطوتان في الإطار: إطار متأخر لا يفجّر النابض
    for (let n = 0; n < 2; n += 1) {
      vel[i] += (SPRING.k * (to[i] - v[i]) - SPRING.c * vel[i]) * (dt / 2);
      v[i] += vel[i] * (dt / 2);
    }
    if (Math.abs(to[i] - v[i]) < 0.0015 && Math.abs(vel[i]) < 0.01) { v[i] = to[i]; vel[i] = 0; } else still = false;
  }
  return still;
}

/**
 * @param {HTMLElement} root جذر التطبيق
 * @param {{ describe: (card: HTMLElement) => object|null, el: Function, glyph: Function, bounds?: () => DOMRect }} deps
 *   `describe` تعرف العمل من بطاقته (shell/card-facts.js)، و`bounds` المساحة التي لا تخرج منها النافذة، و`mode` اختيار صاحب الجهاز
 *   الآن (dwellOf). ضغطة الآيباد المطولة تفتحها دائمًا: ليس لها هناك باب غيرها.
 */
export function installCardLife(root, { describe, el, glyph, bounds, mode = () => dwellOf('auto', 1), isReduced = reduced, win = globalThis }) {
  const doc = root.ownerDocument;
  const roomy = win.matchMedia?.('(min-width: 700px)');
  const tall = win.matchMedia?.('(min-height: 600px)');
  /** هل هذه الشاشة وهذا المؤشر لنا؟ فأرة أو لوحة تتبع: كل شاشة عريضة. لمس: العريضة الطويلة (آيباد، لا جوال مائل). */
  const ours = (type) => Boolean(roomy?.matches) && (type === 'mouse' || type === 'pen' || type === 'keys' || Boolean(tall?.matches));

  // ───── الحلقة ─────
  const live = new Map(); // صورة ← حالتها
  const pool = [];
  let frame = 0, last = 0, at = null, point = null, moved = false;

  function wake() { if (!frame) { last = 0; frame = win.requestAnimationFrame(tick); } }
  function tick(t) {
    frame = 0;
    if (moved) { moved = false; if (at?.card !== point.card) enter(point.card); if (at && point.card) [at.to[0], at.to[1]] = pointerAt(at.rect, point.x, point.y); }
    const dt = last ? Math.min(0.032, (t - last) / 1000) : 1 / 60;
    last = t;
    let busy = false;
    for (const s of live.values()) {
      if (s.going) continue;
      const still = springStep(s.v, s.vel, s.to, dt);
      paint(s);
      busy ||= !still;
    }
    if (busy || moved) frame = win.requestAnimationFrame(tick);
  }
  function paint(s) {
    const [nx, ny, lift] = s.v;
    s.art.style.transform = tiltTransform(tiltPose(s.v, s.rect.w));
    // ظل الغلاف يبقى على الصفحة ويمشي عكس الميل: هذا ما يُقرأ عمقًا
    s.glow.style.transform = `translate3d(${(-nx * 14).toFixed(1)}px, ${(lift * 10 - ny * 8).toFixed(1)}px, 0px)`;
    s.glow.style.opacity = lift.toFixed(3);
  }
  function rectOf(node) { const r = node.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  function lift(card) {
    const art = artOf(card);
    if (!art) return null;
    const known = live.get(art);
    if (known) { grab(known); known.to = [0, 0, 1]; const c = card.getBoundingClientRect(); known.rect = { ...known.rect, x: c.left + known.off.x, y: c.top + known.off.y }; return known; }
    const rect = rectOf(art), box = card.getBoundingClientRect();
    if (!rect.w) return null;
    const glow = pool.pop() ?? el('i', 'cl-glow');
    const off = { x: rect.x - box.left, y: rect.y - box.top };
    const s = { card, art, rect, off, glow, v: [0, 0, 0], vel: [0, 0, 0], to: [0, 0, 1] };
    Object.assign(s.glow.style, { left: `${off.x}px`, top: `${off.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
    card.classList.add('cl-on');
    art.classList.add('cl-art');
    if (art !== card) card.append(s.glow);
    live.set(art, s);
    return s;
  }
  const poseCss = (v, w) => tiltTransform(tiltPose(v, w));
  /**
   * الرجوع إلى الراحة حركة واحدة على المركّب: لا كود ولا حساب أسلوب في كل إطار لبطاقات غادرها المؤشر. البطاقة الحية وحدها
   * تتبعه بالنابض. ومن رجع إليها وهي في الطريق أكمل من وضعها الظاهر.
   */
  function settleDown(s) {
    if (s.going || !s.art.animate) { if (!s.art.animate) drop(s); return; }
    const o = { duration: DUR.enter, easing: EASE.enter, fill: 'both' };
    s.from = [...s.v];
    s.going = [
      s.art.animate([{ transform: poseCss(s.v, s.rect.w) }, { transform: poseCss([0, 0, 0], s.rect.w) }], o),
      s.glow.animate([{ opacity: s.v[2] }, { opacity: 0 }], o),
    ];
    s.going[0].onfinish = () => drop(s);
  }
  function grab(s) {
    if (!s.going) return;
    const left = 1 - (s.going[0].effect?.getComputedTiming?.().progress ?? 0);
    s.v = s.from.map((x) => x * left);
    s.vel = [0, 0, 0];
    s.going[0].onfinish = null;
    const going = s.going;
    s.going = null;
    paint(s);
    for (const a of going) a.cancel();
  }
  function drop(s) {
    if (s.going) { s.going[0].onfinish = null; for (const a of s.going) a.cancel(); s.going = null; }
    live.delete(s.art);
    s.art.style.transform = '';
    s.art.classList.remove('cl-art');
    s.card.classList.remove('cl-on');
    s.glow.remove();
    if (pool.length < 4) pool.push(s.glow);
  }
  function enter(card) {
    if (at) { settleDown(at); at = null; }
    // نافذته ما زالت تعود إليه: يرتفع بعد أن تستقر عليه. كان يرتفع تحتها، فتصغر النافذة ثم يظهر أكبر منها بـ11 بكسل في إطار واحد
    if (card && !isReduced() && !opened?.covers(card) && !landing.has(card)) at = lift(card);
    if (at) wake();
  }

  // ───── النافذة ─────
  const windows = createCardWindow({ root, doc, el, glyph, bounds, isReduced });
  const landing = new Set(); // بطاقات نوافذها تُغلق الآن
  let opened = null, timer = 0, primer = 0, anchor = null, since = 0, intent = null, muted = null;

  const settle = () => { clearTimeout(timer); clearTimeout(primer); timer = primer = 0; intent = null; };
  /** وقفة المؤشر: كل حركة أطول من شعرة تبدأ العدّ من جديد، فالعابر لا يفتح شيئًا. ومن يطيل البقاء لا ينتظر سكونًا تامًا. */
  function rest(card, x, y, now) {
    const wait = mode().ms;
    if (wait == null) return;
    if (muted === card) return; // أغلقها بنفسه: لا تعود حتى يترك البطاقة ويرجع
    muted = null;
    if (intent !== card) { settle(); intent = card; anchor = null; since = now; }
    if (anchor && Math.hypot(x - anchor.x, y - anchor.y) < 5) return;
    if (timer && anchor && now - since > 700 && Math.hypot(x - anchor.x, y - anchor.y) < 14) { anchor = { x, y }; return; }
    anchor = { x, y };
    clearTimeout(timer);
    clearTimeout(primer);
    primer = setTimeout(() => prime(card), REST.prime);
    timer = setTimeout(() => { timer = 0; void open(card); }, wait);
  }
  const primed = new WeakMap();
  /** يسأل عن العمل مرة: ما يُعرف الآن فورًا، ومشهده وشعاره حين يصلان. */
  function prime(card) {
    const kept = primed.get(card);
    if (kept && win.performance.now() - kept.at < 60_000) return kept;
    const info = describe(card);
    if (!info) return null;
    const got = { info, at: win.performance.now(), more: null, ready: null, rest: Promise.resolve(info.rest?.()).then((f) => { got.facts = f; return f; }, () => null), facts: null };
    got.ready = Promise.resolve(info.more?.()).then((m) => { got.more = m ?? {}; }, () => { got.more = {}; });
    primed.set(card, got);
    return got;
  }
  async function open(card, { focus = false, hold = false } = {}) {
    if (opened?.card === card) { if (focus) opened.focus(); return true; }
    const art = artOf(card);
    if (!art || art.getBoundingClientRect().width > SIZE.open) return false;
    const got = prime(card);
    if (!got) return false;
    intent = card;
    // المشهد يصل عادة مع نهاية الوقفة. من تأخر عنه تُفتح نافذته بغلافها وتبقى به: لا صورة تحل محل أخرى أمام العين
    if (!got.more) await Promise.race([got.ready, new Promise((r) => setTimeout(r, REST.wait))]);
    if ((intent !== card && !hold) || !card.isConnected || doc.hidden) return false;
    if (got.more?.adult) return false;
    // الحالة تُقرأ من جديد: عمل أُضيف أو حلقة شوهدت منذ آخر سؤال
    const info = describe(card) ?? got.info;
    const s = live.get(art);
    if (s) grab(s);
    const from = { ...(s?.rect ?? rectOf(art)), ...(s ? tiltPose(s.v, s.rect.w) : {}) };
    shut();
    const mine = windows.open(card, art, got.facts ? { ...info, facts: got.facts } : info, got.more ?? {}, from, {
      onClosed() { if (opened === mine) opened = null; landing.delete(card); if (point) { moved = true; wake(); } },
    });
    if (!mine) return false;
    // الغلاف الحقيقي يستقر تحت النافذة فورًا: هي الآن الغلاف
    if (s) { if (at === s) at = null; drop(s); }
    opened = mine;
    if (!got.facts) void got.rest.then((f) => { if (f) mine.facts(f); });
    if (focus) mine.focus();
    return true;
  }
  /** صاحبها أغلقها: التركيز يرجع إلى بطاقته، ولا تنفتح من جديد وهو واقف عليها. */
  function dismiss() {
    if (!opened) return;
    const card = opened.card, back = inWindow(doc.activeElement) || opened.pinned;
    settle(); muted = card; shut();
    if (back) card.focus?.({ preventScroll: true });
    settle();
  }
  function shut(o) { const w = opened; opened = null; if (w) { landing.add(w.card); w.close(o); } }

  // ───── المؤشر ─────
  const inWindow = (node) => Boolean(opened && node && opened.contains(node));
  let leaving = 0;
  function onMove(e) {
    if (e.pointerType === 'touch' || !ours(e.pointerType)) return;
    if (inWindow(e.target)) { clearTimeout(leaving); leaving = 0; if (at) { point = { card: null, x: 0, y: 0 }; moved = true; wake(); } return; }
    const card = cardOf(e.target);
    if (opened && !opened.pinned) {
      if (card === opened.card) { clearTimeout(leaving); leaving = 0; return; }
      // مهلة قصيرة: المؤشر الذي يقطع زاوية لا يغلقها
      leaving ||= setTimeout(() => { leaving = 0; shut(); }, 70);
    }
    point = { card, x: e.clientX, y: e.clientY };
    moved = true;
    if (card) rest(card, e.clientX, e.clientY, win.performance.now()); else { settle(); muted = null; }
    if (at || card) wake();
  }
  function onOut(e) {
    if (e.pointerType === 'touch' || e.relatedTarget) return; // خرج المؤشر من الصفحة كلها
    settle();
    point = { card: null, x: 0, y: 0 }; moved = true; wake();
    if (opened && !opened.pinned) shut();
  }

  // ───── اللمس: ضغطة مطولة تفتح النافذة نفسها، واللمسة تفتح العمل كما كانت ─────
  let press = 0, down = null, swallow = false;
  function onDown(e) {
    swallow = false;
    clearTimeout(press); press = 0;
    if (opened && !inWindow(e.target) && e.target !== doc.documentElement) {
      const outside = cardOf(e.target) !== opened.card || e.pointerType === 'touch';
      if (outside) { const pinned = opened.pinned; shut(); if (pinned && e.pointerType === 'touch') { swallow = true; return; } }
    }
    settle();
    if (at && e.pointerType !== 'touch') { at.to[2] = 0.1; wake(); }
    if (e.pointerType !== 'touch' || !ours('touch')) return;
    const card = inWindow(e.target) || !root.contains(e.target) ? null : cardOf(e.target);
    if (!card || e.target.closest?.('.cw-more')) return;
    down = { x: e.clientX, y: e.clientY };
    prime(card);
    press = setTimeout(async () => {
      press = 0;
      swallow = true;
      if (await open(card, { hold: true })) { opened.pinned = true; win.navigator?.vibrate?.(10); } else swallow = false;
    }, REST.press);
  }
  function onDrag(e) { if (press && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9) { clearTimeout(press); press = 0; } }
  const onUp = () => { clearTimeout(press); press = 0; if (at && at.to[2]) { at.to[2] = 1; wake(); } };
  function onClick(e) {
    // الرفع بعد الضغطة المطولة ليس لمسة، ولو وقع على النافذة التي فتحتها
    if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); return; }
    if (!inWindow(e.target) && cardOf(e.target)) { settle(); shut({ quick: true }); }
  }
  /** الزر الأيمن على بطاقة: نافذتها فورًا. وهي ما كانت الضغطة المطولة وقائمتها تعطيه، وفيها كل ما فيهما. */
  function onMenu(e) {
    const card = cardOf(e.target);
    if (!card || inWindow(e.target)) return;
    const type = e.pointerType || 'mouse';
    if (!ours(type === 'touch' ? 'touch' : 'mouse') || (type !== 'touch' && !mode().press)) return;
    e.preventDefault();
    if (type === 'touch') return;
    e.stopPropagation();
    settle();
    void open(card, { hold: true }).then((ok) => { if (ok) opened.pinned = true; });
  }

  // ───── لوحة المفاتيح: البطاقة المركّز عليها ترتفع كأن المؤشر عليها، وتنفتح بعد وقفة ─────
  let focused = null;
  function onFocus(e) {
    const card = cardOf(e.target);
    if (inWindow(e.target)) return;
    if (!card || e.target !== card || !ours('keys') || !(card.matches(':focus-visible') || root.dataset.keys)) { if (focused) unfocus(); return; }
    focused = card;
    point = null; moved = false;
    enter(card);
    dwell(card);
  }
  /** الوقوف بالتركيز. يبدأ من جديد مع كل تمرير: البطاقة تصل إلى وسط الشاشة أولًا ثم تنفتح. */
  function dwell(card) {
    settle();
    const { ms } = mode();
    if (muted === card || ms == null) return;
    intent = card;
    primer = setTimeout(() => prime(card), REST.prime);
    timer = setTimeout(() => { timer = 0; void open(card); }, Math.max(REST.focus, ms));
  }
  function unfocus() { focused = null; muted = null; settle(); enter(null); if (opened && !opened.pinned) shut(); }
  function onBlur(e) { if (focused && e.target === focused && !inWindow(e.relatedTarget)) unfocus(); }
  function onKey(e) {
    if (!opened) {
      if (e.key === 'Escape') settle();
      const card = cardOf(e.target);
      if (card === e.target && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && ours('keys')) {
        e.preventDefault(); e.stopPropagation(); settle();
        void open(card, { hold: true, focus: true }).then((ok) => { if (ok) opened.pinned = true; });
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      dismiss();
      return;
    }
    if (e.key === 'Tab') {
      const inside = inWindow(e.target), step = e.shiftKey ? -1 : 1;
      if (!inside && (e.target !== opened.card || e.shiftKey)) return;
      if (opened.step(inside ? step : 0)) { e.preventDefault(); return; }
      const card = opened.card;
      shut();
      if (inside) { card.focus?.({ preventScroll: true }); settle(); if (step < 0) e.preventDefault(); }
      return;
    }
    if (inWindow(e.target) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); e.stopPropagation(); opened.step(e.key === 'ArrowLeft' ? 1 : -1, true); }
  }
  function onScroll(e) {
    if (focused && !opened) dwell(focused); else settle();
    // تمرير الصفحة يحمل النافذة معها. تمرير صف أو قائمة داخلها يترك مكانها، فتعود إلى غلافها
    if (opened && e.target !== doc && !(e.target.contains?.(opened.node))) shut();
    // موضع الصورة من بطاقتها (لا ميل عليها): بلا إعادة تخطيط
    if (at) { const c = at.card.getBoundingClientRect(); at.rect = { ...at.rect, x: c.left + at.off.x, y: c.top + at.off.y }; }
  }
  const onHide = () => { if (doc.hidden) { settle(); shut({ quick: true }); } };
  const onResize = () => { settle(); shut({ quick: true }); for (const s of [...live.values()]) drop(s); at = null; };

  const passive = { passive: true }, early = { capture: true, passive: true };
  const wires = [
    [root, 'pointermove', onMove, passive], [root, 'pointerout', onOut, passive],
    [doc, 'pointerdown', onDown, early], [doc, 'pointermove', onDrag, passive], [doc, 'pointerup', onUp, passive], [doc, 'pointercancel', onUp, passive],
    [doc, 'click', onClick, true], [root, 'contextmenu', onMenu, true],
    [root, 'focusin', onFocus, undefined], [root, 'focusout', onBlur, undefined], [doc, 'keydown', onKey, true],
    [doc, 'scroll', onScroll, early], [doc, 'visibilitychange', onHide, undefined], [win, 'resize', onResize, passive],
  ];
  for (const [t, type, fn, o] of wires) t.addEventListener?.(type, fn, o);

  return (current = {
    /** نافذة هذه البطاقة تتولى الضغطة المطولة على هذه الشاشة؟ (الجوال تبقى له ورقته) */
    takes: (card) => ours('touch') && Boolean(card && describe(card)),
    open: (card, o) => open(card, { hold: true, ...o }).then((ok) => { if (ok) opened.pinned = true; return ok; }),
    close: shut, dismiss,
    get opened() { return opened; },
    /** كم بطاقة حية الآن، وهل الحلقة تعمل: للقياس. */
    state: () => ({ live: live.size, running: Boolean(frame), windows: windows.count() }),
    destroy() {
      settle(); clearTimeout(press); clearTimeout(leaving);
      if (frame) win.cancelAnimationFrame(frame);
      frame = 0;
      for (const [t, type, fn, o] of wires) t.removeEventListener?.(type, fn, o);
      for (const s of [...live.values()]) drop(s);
      windows.destroy();
      opened = null; at = null; pool.length = 0;
      if (current === this) current = null;
    },
  });
}
