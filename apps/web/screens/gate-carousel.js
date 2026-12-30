/**
 * VANTARA — صف الوجوه: المحرك الواحد لشاشات الاختيار الأربع (حسابات الخادم، الخوادم، حسابات الجهاز، حساباتي).
 *
 * صاحب الدور في الوسط كبيرًا، والبقية إلى جانبيه أصغر وأهدأ، والسحب أو الأسهم يبدّل. الفن فوقهم على الجوال، وبجانب لوحتهم
 * على الكمبيوتر (entry-world.js). «+» وجه في الصف نفسه لا زر في الزاوية.
 */

import { DUR, EASE, reduced, run } from '../v35/motion-system.js';
import { ICON, button, el, faceNode, playEntrance } from './entry-ui.js';
import { currentWorld, topIn } from './entry-world.js';

export { el } from './entry-ui.js';
export const LOCK_SVG = ICON.lock;
export const DEVICE_BADGE_SVG = ICON.device;

const wideQuery = () => globalThis.matchMedia?.('(min-width: 700px)')?.matches ?? false;
/** اللوحة الجانبية (الكمبيوتر): الشرط نفسه في account.css. */
const sideQuery = () => globalThis.matchMedia?.('(min-width: 1000px), (min-width: 700px) and (orientation: landscape)')?.matches ?? false;

/** حجم الوجه وموضعه حسب بعده عن الوسط (بوحدة عرض الوجه الأوسط). كسور البعد تُستكمل بين القيمتين. */
const LINE = Object.freeze({
  phone: { size: [1, 0.46, 0.36, 0.3, 0.3, 0.3], at: [0, 0.86, 1.4, 1.8, 2.2, 2.6] },
  wide: { size: [1, 0.52, 0.42, 0.36, 0.3, 0.3], at: [0, 0.93, 1.52, 2.05, 2.5, 2.9] },
});
const along = (table, d) => {
  const i = Math.min(table.length - 1, Math.floor(d));
  const next = Math.min(table.length - 1, i + 1);
  return table[i] + (table[next] - table[i]) * Math.min(1, d - i);
};

export function mountGateCarousel({
  mount,
  question = 'من يتابع؟',
  note = '',
  context = null, // { name, avatarKey }: الخادم الذي أنت فيه، فوق السؤال
  place = false, // الصف خوادم (مربعات) لا أشخاص (دوائر)
  ariaLabel = 'اختر',
  items = [],
  startAt = 0,
  emptyTitle = '',
  emptySubtitle = '',
  onEmptyPlus = null,
  emptyItem = null, // وجه الحالة الفارغة حين يكون معروفًا (الخادم الذي لا يردّ مثلًا)
  emptyActions = [],
  onAdd = null,
  addLabel = 'إضافة',
  addName = addLabel,
  addNote = '',
  onBack = null,
  backLabel = 'رجوع',
  decorateCard = null,
  renderSelected,
  onChoose,
  subActions = [],
  activeSession = null,
  onResumeActive = null,
}) {
  const gate = el('main', `gate${place ? ' gate--places' : ''}`);
  // من أين جاء: من الترحيب تنزلق اللوحة كلها، وبين شاشتي وجوه يتبدل ما فيها فقط
  const world = currentWorld();
  const arrived = world?.state === 'welcome';

  // ── الشريط العلوي: رجوع، والعودة لحسابك المفتوح ──
  const top = el('header', 'gate__top');
  if (onBack) {
    const back = button('gate__back', undefined, () => onBack());
    back.setAttribute('aria-label', backLabel);
    back.innerHTML = ICON.back;
    top.append(back);
  } else top.append(el('span'));
  let resumeBtn = null;
  if (activeSession && typeof onResumeActive === 'function') {
    resumeBtn = button('gate__resume', undefined, () => void onResumeActive());
    const name = activeSession.displayName || 'حسابي';
    const text = el('span', 'gate__resume-label', `ارجع إلى ${name}`);
    text.dir = 'auto';
    resumeBtn.append(text, faceNode({ avatarKey: activeSession.avatarKey, name }, { className: 'gate__resume-av' }));
    top.append(resumeBtn);
  }

  const brand = el('header', 'gate__brand');
  if (context?.name) {
    const chip = el('p', 'gate__context');
    const label = el('span', null, context.name);
    label.dir = 'auto';
    chip.append(faceNode(context, { place: true }), label);
    brand.append(chip);
  }
  const questionEl = el('h1', 'gate__question', question);
  brand.append(questionEl);
  if (note) brand.append(el('p', 'gate__note', note));

  const flow = el('div', 'gate-flow');
  flow.tabIndex = 0;
  flow.setAttribute('role', 'listbox');
  flow.setAttribute('aria-label', ariaLabel);
  const stage = el('div', 'gate-flow__stage');
  flow.append(stage);

  const caption = el('div', 'gate__caption');
  const nameEl = el('h2', 'gate__name', '');
  nameEl.dir = 'auto';
  const statusEl = el('p', 'gate__status', '');
  const extraCaptionEl = el('div', 'gate__extra');
  caption.append(nameEl, statusEl, extraCaptionEl);

  const enter = button('gate__enter');
  const message = el('p', 'gate__message');
  message.setAttribute('role', 'status');
  const strip = el('div', 'gate__strip');
  strip.hidden = true;
  strip.setAttribute('aria-hidden', 'true'); // اختصار للأصابع: القائمة نفسها هي صف الوجوه

  const subBar = el('div', 'gate__subactions');
  if (!subActions.length) subBar.hidden = true;
  for (const act of subActions) {
    subBar.append(button(`gate__subbtn${act.danger ? ' gate__subbtn--danger' : ''}`, act.label, () => act.run?.(ring[currentIndex]?.ghost ? null : ring[currentIndex] ?? null)));
  }

  // الأفعال في متناول الإبهام: مجموعة واحدة أسفل الشاشة على الجوال، وتحت الوجه على الكمبيوتر
  const inner = el('section', 'gate__inner');
  inner.append(brand, flow, caption, strip, enter, message, subBar);
  gate.append(top, inner);

  // وجه «+» في نهاية الصف: ليس حسابًا، لكنه مكان لحساب
  const ring = onAdd && items.length > 0 ? [...items, { ghost: true }] : items;
  let currentIndex = -1;

  mount(gate);
  // الفن يذوب عند أول سطر في هذه الشاشة، ويتبعه حين يطول ما تحته أو يقصر
  world?.to('gate');
  if (world && typeof ResizeObserver === 'function') {
    const watch = new ResizeObserver(() => {
      if (!gate.isConnected) return watch.disconnect();
      world.horizon(topIn(brand.firstElementChild, gate), { of: 'gate' });
    });
    watch.observe(caption);
    watch.observe(gate);
  }
  if (arrived) {
    const side = sideQuery();
    run(gate, [{ opacity: side ? 1 : 0, transform: side ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 48px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.expand, easing: EASE.enter, fill: 'backwards' });
  }

  // ── لا أحد بعد: مكان فارغ ينتظر صاحبه، وزر أبيض واحد ──
  if (items.length === 0) {
    gate.classList.add('gate--empty');
    const empty = el('div', 'gate__empty-stage');
    if (onEmptyPlus) {
      const plus = button('gate-empty-plus', undefined, () => onEmptyPlus());
      plus.setAttribute('aria-label', addLabel);
      plus.innerHTML = ICON.plusBig;
      empty.append(plus);
    } else if (emptyItem) {
      empty.append(faceNode({ avatarKey: emptyItem.avatarKey, name: emptyItem.name }, { place, className: 'eface--away' }));
    }
    flow.replaceWith(empty);
    nameEl.textContent = emptyTitle;
    nameEl.classList.add('gate__name--text');
    statusEl.textContent = emptySubtitle;
    enter.hidden = true;
    if (emptyActions.length) {
      const row = el('div', 'gate__choices');
      emptyActions.forEach((act, i) => row.append(button(`gate__enter${i ? ' gate__enter--quiet' : ''}`, act.label, () => act.run?.())));
      strip.replaceWith(row);
    }
    run(empty, [{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: DUR.big, easing: EASE.enter, fill: 'backwards' });
    return {
      gate, enter, message, nameEl, statusEl, extraCaptionEl,
      getCurrent: () => null,
      busy() {},
      faceOf: () => null,
      entrance: () => ({ cancel() {} }),
      teardown() {},
    };
  }

  // ── الوجوه ──
  const nameOf = (item) => item.displayName || item.name || '؟';
  const faces = ring.map((item, index) => {
    const card = el('div', `gate-card${item.ghost ? ' gate-card--ghost' : ''}`);
    card.dataset.index = String(index);
    card.setAttribute('role', 'option');
    card.setAttribute('aria-label', item.ghost ? addLabel : nameOf(item));
    const face = el('div', 'gate-card__face');
    if (item.ghost) face.innerHTML = ICON.plusBig;
    else face.append(faceNode({ avatarKey: item.avatarKey, name: nameOf(item) }, { place }));
    const label = el('span', 'gate-card__name', item.ghost ? addName : nameOf(item));
    label.dir = 'auto';
    card.append(face, label);
    if (!item.ghost) decorateCard?.(card, item, index);
    stage.append(card);
    return card;
  });

  const parts = faces.map((card) => ({ face: card.querySelector('.gate-card__face'), label: card.querySelector('.gate-card__name') }));

  // شريط مصغّر للقفز المباشر حين لا تسع الشاشة الجميع (الجوال، من أربعة فأكثر)
  const jumps = items.length > 3 ? ring.map((item, i) => {
    const b = button('gate__jump', undefined, () => settle(Math.round(pos) + wrapped(i, Math.round(pos))));
    b.tabIndex = -1;
    if (item.ghost) { b.classList.add('gate__jump--ghost'); b.innerHTML = ICON.plus; } else b.append(faceNode({ avatarKey: item.avatarKey, name: nameOf(item) }, { place }));
    return b;
  }) : [];
  if (jumps.length) { strip.hidden = false; strip.append(...jumps); }

  // ── الحركة: موضع واحد متصل، والوجوه كلها تُرسم منه ──
  const count = ring.length;
  const linear = count <= 2; // اثنان لا يدوران: لكل واحد جهته
  let pos = Math.max(0, Math.min(startAt, count - 1));
  let target = pos;
  let raf = null;
  let drag = null;
  let width = 208;
  let wide = wideQuery();
  let spread = 1;

  function wrapped(i, v) {
    if (linear) return i - v;
    let o = (((i - v) % count) + count) % count;
    if (o > count / 2) o -= count;
    return o;
  }
  const clamp = (v) => Math.max(0, Math.min(count - 1, v));
  const indexAt = (v) => (linear ? clamp(Math.round(v)) : ((Math.round(v) % count) + count) % count);
  const pitch = () => width * LINE[wide ? 'wide' : 'phone'].at[1];

  function paint() {
    const line = LINE[wide ? 'wide' : 'phone'];
    faces.forEach((card, i) => {
      const o = wrapped(i, pos);
      const d = Math.abs(o);
      const scale = along(line.size, d);
      // التالي على اليسار: الصف يُقرأ كما تُقرأ العربية
      const x = -Math.sign(o) * along(line.at, d) * width * spread;
      card.style.transform = `translate3d(calc(-50% + ${x.toFixed(2)}px), -50%, 0) scale(${scale.toFixed(4)})`;
      const edge = linear ? 1 : Math.min(1, Math.max(0, (count / 2 - d) / 0.5 + (count % 2 ? 0.5 : 0)));
      const { face, label } = parts[i];
      face.style.opacity = String((1 - Math.min(1, d) * 0.5).toFixed(3)); // الجار أهدأ من صاحب الدور
      if (wide) { // الاسم تحت الجار بمقاسه الحقيقي مهما صغر وجهه، ويختفي حين يصير في الوسط (اسمه الكبير تحته)
        label.style.opacity = String(Math.max(0, Math.min(1, d * 2 - 1)).toFixed(3));
        label.style.transform = `translate(-50%, 0) scale(${(1 / scale).toFixed(3)})`;
      }
      card.style.opacity = String(edge.toFixed(3));
      card.style.zIndex = String(100 - Math.round(d * 10));
      card.classList.toggle('gate-card--center', d < 0.5);
      card.setAttribute('aria-selected', d < 0.5 ? 'true' : 'false');
    });
  }

  const ui = () => ({ index: currentIndex, nameEl, statusEl, extraCaptionEl, enter, message, subBar });
  function updateSelected(force = false) {
    const i = indexAt(pos);
    if (!force && i === currentIndex) return;
    const changed = i !== currentIndex;
    const first = currentIndex === -1;
    currentIndex = i;
    const item = ring[i];
    if (changed) {
      jumps.forEach((b, j) => b.classList.toggle('gate__jump--on', j === i));
      const on = jumps[i];
      if (on && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: first || reduced() ? 'auto' : 'smooth' });
    }
    if (item.ghost) {
      nameEl.textContent = addName;
      statusEl.textContent = addNote;
      statusEl.classList.remove('gate__status--live');
      extraCaptionEl.replaceChildren();
      message.textContent = '';
      message.classList.remove('gate__message--error');
      enter.disabled = false;
      enter.classList.remove('gate__enter--locked');
      enter.innerHTML = `<span>${addLabel}</span>`;
      enter.setAttribute('aria-label', addLabel);
      subBar.hidden = true;
    } else {
      subBar.hidden = !subActions.length;
      renderSelected?.(item, ui());
    }
    // «ارجع إلى حسابي» لا يُعرض مرتين: حين يكون هو المختار فزره الأبيض يكفي
    if (resumeBtn) resumeBtn.hidden = !item.ghost && item.userId === activeSession.userId && (item.serverId ?? activeSession.serverId ?? null) === (activeSession.serverId ?? null);
    if (changed && !first) run(caption, [{ opacity: 0.2, transform: 'translate3d(0, 6px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.small, easing: EASE.enter, fill: 'backwards' });
  }

  function settle(to) {
    if (raf !== null) cancelAnimationFrame(raf);
    target = linear ? clamp(Math.round(to)) : to;
    if (reduced()) { pos = target; paint(); updateSelected(true); raf = null; return; }
    let last = 0;
    const step = (now) => {
      // الزمن لا عدد الإطارات: السرعة نفسها على 60 و120 هرتز
      const dt = last ? Math.min(48, now - last) : 16.7;
      last = now;
      const rem = target - pos;
      if (Math.abs(rem) < 0.0006) {
        pos = target;
        paint();
        updateSelected();
        raf = null;
        return;
      }
      pos += rem * (1 - Math.pow(0.84, dt / 16.7));
      paint();
      updateSelected();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  const nudge = (by) => settle(linear ? clamp(Math.round(target) + by) : Math.round(target) + by);

  function choose() {
    const item = ring[currentIndex];
    if (item?.ghost) return void onAdd?.();
    void onChoose?.(item);
  }

  function measure() {
    wide = wideQuery();
    width = faces[0]?.offsetWidth || 208;
    paint();
  }

  flow.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
    flow.setPointerCapture?.(e.pointerId);
    target = pos;
    const card = e.target.closest?.('.gate-card');
    drag = { id: e.pointerId, x: e.clientX, pos, v: 0, t: performance.now(), moved: 0, card };
  });
  flow.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const now = performance.now();
    const before = pos;
    const dx = e.clientX - drag.x;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
    let next = drag.pos + dx / pitch();
    if (count === 1) next = Math.max(-0.14, Math.min(0.14, next * 0.25));
    else if (linear) { // حافة مطاطية بلا قفز
      if (next < 0) next *= 0.28;
      else if (next > 1) next = 1 + (next - 1) * 0.28;
    }
    pos = next;
    drag.v = ((pos - before) / Math.max(now - drag.t, 1)) * 1000;
    drag.t = now;
    paint();
    updateSelected();
  });
  const endDrag = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const { moved, v, card } = drag;
    const still = performance.now() - drag.t > 90; // توقف الإصبع قبل الرفع: لا اندفاع
    drag = null;
    if (moved <= 6 && e.type !== 'pointercancel') {
      if (card?.classList.contains('gate-card--center')) { settle(Math.round(pos)); choose(); return; }
      const idx = Number(card?.dataset.index);
      if (card && Number.isInteger(idx)) { settle(linear ? idx : Math.round(pos) + wrapped(idx, Math.round(pos))); return; }
    }
    const carried = still ? 0 : linear ? Math.max(-0.6, Math.min(0.6, v * 0.14)) : Math.max(-2, Math.min(2, v * 0.18));
    settle(Math.round(pos + carried));
  };
  flow.addEventListener('pointerup', endDrag);
  flow.addEventListener('pointercancel', endDrag);
  flow.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') nudge(1);
    else if (e.key === 'ArrowRight') nudge(-1);
    else if (e.key === 'Enter' || e.key === ' ') choose();
    else return;
    e.preventDefault();
  });
  enter.onclick = choose;

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  resizeObserver?.observe(stage);

  measure();
  updateSelected(true);
  // على الكمبيوتر الأسهم تعمل من أول لحظة
  if (wide) flow.focus?.({ preventScroll: true });

  // دخول الشاشة: الوجوه تخرج من الوسط إلى أماكنها
  let introFrame = null;
  if (!reduced() && count > 1 && typeof stage.animate === 'function') {
    const began = performance.now();
    const grow = (now) => {
      const t = Math.min(1, Math.max(0, (now - began) / DUR.expand));
      spread = 0.55 + 0.45 * (1 - Math.pow(1 - t, 4));
      paint();
      introFrame = t < 1 ? requestAnimationFrame(grow) : null;
    };
    spread = 0.55;
    introFrame = requestAnimationFrame(grow);
  }
  run(stage, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'backwards' });
  [brand, caption, enter].forEach((n, i) => run(n, [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, delay: 40 * i, fill: 'backwards' }));

  const faceOf = () => parts[currentIndex]?.face ?? null;
  return {
    gate, enter, message, nameEl, statusEl, extraCaptionEl,
    getCurrent: () => (ring[currentIndex]?.ghost ? null : ring[currentIndex] ?? null),
    refreshSelection: () => updateSelected(true),
    /** حلقة تدور حول الوجه نفسه ما دام الخادم يرد. */
    busy: (on) => gate.classList.toggle('gate--busy', Boolean(on)),
    faceOf,
    /** لحظة الدخول من الوجه المختار (أو من [from]: وجه لوحة الرمز). */
    entrance: (from = faceOf()) => {
      const item = ring[currentIndex];
      return playEntrance(from, { avatarKey: item?.avatarKey, name: nameOf(item ?? {}) });
    },
    teardown: () => {
      if (raf !== null) cancelAnimationFrame(raf);
      if (introFrame !== null) cancelAnimationFrame(introFrame);
      resizeObserver?.disconnect();
    },
  };
}
