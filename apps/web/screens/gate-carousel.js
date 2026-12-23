/**
 * VANTARA — المحرك المشترك الموحّد لواجهة «من يتابع؟» (Silk + 3D Physics Carousel).
 *
 * مكون واحد فقط يُشغّل الواجهات الأربع دون أي تكرار:
 * 1) حسابات الخادم الحالي (`screenAccounts`)
 * 2) اختيار الخوادم (`screenServersGate`)
 * 3) الحسابات المحلية المستقلة (`screenLocalAccountsGate`)
 * 4) حساباتي المحفوظة للتبديل بين الخوادم والمحلي (`screenSavedAccountsGate`)
 */

import { cachedSilkPalette, createSilk, followImage, silkPaletteForSrc } from '../lib/silk.js';
import { logoColorFromPalette, rgb01ToHex, silkPaletteFor } from '../lib/silk-palette.js';

export const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const PLUS_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>';

export const PLUS_LARGE_SVG =
  '<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.7" ' +
  'stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>';

export const BACK_RTL_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>';

export const LOCK_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"></rect>' +
  '<path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>';

export const DEVICE_BADGE_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M11 17.5h2"/></svg>';

export function readableSrc(src) {
  try {
    const u = new URL(src, location.href);
    return u.origin === location.origin || u.pathname.startsWith('/v1/media/') || src.startsWith('data:');
  } catch {
    return false;
  }
}

export function immediatePalette(item) {
  return cachedSilkPalette(item?.avatarKey) ?? silkPaletteFor({
    userId: item?.id || item?.userId || 'vantara',
    displayName: item?.displayName || item?.name || 'V',
    color: item?.color ?? null,
  });
}

/**
 * يبني هيكل «من يتابع؟» الكامل (الحرير + الشعار المتلوّن + السحب ثلاثي الأبعاد + الأزرار العلوية والسفلية).
 */
export function mountGateCarousel({
  mount,
  question = 'من يتابع؟',
  ariaLabel = 'اختر',
  items = [],
  startAt = 0,
  emptyTitle = '',
  emptySubtitle = '',
  onEmptyPlus = null,
  emptyActions = [],
  onAdd = null,
  addLabel = 'إضافة',
  onBack = null,
  backLabel = 'رجوع',
  decorateCard = null,
  renderSelected,
  onChoose,
  subActions = [],
  activeSession = null,
  onResumeActive = null,
}) {
  const gate = el('main', 'gate');
  const backdrop = el('div', 'gate__backdrop');
  const canvas = el('canvas', 'gate__canvas');
  backdrop.append(canvas);
  backdrop.setAttribute('aria-hidden', 'true');
  const shade = el('div', 'gate__shade');
  shade.setAttribute('aria-hidden', 'true');

  const inner = el('section', 'gate__inner');
  const brand = el('header', 'gate__brand');
  brand.setAttribute('aria-label', 'VANTARA');
  const logo = el('div', 'gate__logo-mark');
  logo.setAttribute('aria-hidden', 'true');
  const questionEl = el('h1', 'gate__question', question);
  brand.append(logo, questionEl);

  const flow = el('div', 'gate-flow');
  flow.tabIndex = 0;
  flow.setAttribute('role', 'listbox');
  flow.setAttribute('aria-label', ariaLabel);
  const stage = el('div', 'gate-flow__stage');
  flow.append(stage);

  const caption = el('div', 'gate__caption');
  const nameEl = el('h2', 'gate__name', '');
  const statusEl = el('p', 'gate__status', '');
  const extraCaptionEl = el('div', 'gate__extra');
  caption.append(nameEl, statusEl, extraCaptionEl);

  const enter = el('button', 'gate__enter');
  enter.type = 'button';
  const message = el('p', 'gate__message');
  const hint = el('div', 'gate__hint', items.length > 1 ? 'اسحب يمينًا أو يسارًا للتبديل' : '');
  if (items.length <= 1) hint.hidden = true;

  const subBar = el('div', 'gate__subactions');
  if (!subActions.length) subBar.hidden = true;
  for (const act of subActions) {
    const b = el('button', `gate__subbtn${act.danger ? ' gate__subbtn--danger' : ''}`, act.label);
    b.type = 'button';
    b.onclick = () => act.run?.(items[currentIndex] ?? null);
    subBar.append(b);
  }

  let resumeBtn = null;
  if (activeSession && typeof onResumeActive === 'function') {
    resumeBtn = el('button', 'gate__resume');
    resumeBtn.type = 'button';
    const av = el('span', 'gate__resume-av');
    if (activeSession.avatarKey) {
      const img = el('img');
      img.src = activeSession.avatarKey;
      img.alt = '';
      img.onerror = () => {
        img.remove();
        av.textContent = [...String(activeSession.displayName || 'ح')][0] || 'ح';
      };
      av.append(img);
    } else {
      av.textContent = [...String(activeSession.displayName || 'ح')][0] || 'ح';
    }
    const label = el('span', 'gate__resume-label', `متابعة الحساب النشط · ${activeSession.displayName || 'حسابي'}`);
    resumeBtn.append(av, label);
    resumeBtn.onclick = () => void onResumeActive();
  }

  inner.append(brand, flow, caption, enter, message, hint, subBar);
  if (resumeBtn) inner.append(resumeBtn);
  gate.append(backdrop, shade, inner);

  if (onBack) {
    const backBtn = el('button', 'gate__back');
    backBtn.type = 'button';
    backBtn.setAttribute('aria-label', backLabel);
    backBtn.innerHTML = BACK_RTL_SVG;
    backBtn.onclick = () => onBack();
    gate.append(backBtn);
  }

  let addBtn = null;
  if (onAdd && items.length > 0) {
    addBtn = el('button', 'gate__add');
    addBtn.type = 'button';
    addBtn.setAttribute('aria-label', addLabel);
    addBtn.innerHTML = PLUS_SVG;
    addBtn.onclick = () => onAdd();
    gate.append(addBtn);
  }

  mount(gate);

  const initialPalette = items.length > 0
    ? immediatePalette(items[Math.max(0, Math.min(startAt, items.length - 1))])
    : silkPaletteFor({ userId: 'vantara-empty', displayName: 'V' });
  const silk = createSilk(canvas, initialPalette);
  const tint = (palette) => {
    silk.setPalette(palette);
    gate.style.setProperty('--gate-logo', logoColorFromPalette(palette));
  };
  tint(initialPalette);

  // الحالة الفارغة: علامة + كبيرة في المنتصف كما هو معتمد
  if (items.length === 0) {
    flow.replaceWith(
      (() => {
        const emptyWrap = el('div', 'gate__empty-stage');
        if (onEmptyPlus) {
          const bigPlus = el('button', 'gate-empty-plus');
          bigPlus.type = 'button';
          bigPlus.setAttribute('aria-label', addLabel);
          bigPlus.innerHTML = PLUS_LARGE_SVG;
          bigPlus.onclick = () => onEmptyPlus();
          emptyWrap.append(bigPlus);
        }
        return emptyWrap;
      })(),
    );
    nameEl.textContent = emptyTitle;
    statusEl.textContent = emptySubtitle;
    enter.hidden = true;
    hint.hidden = true;
    if (emptyActions.length) {
      const row = el('div', 'gate__choices');
      for (const [i, act] of emptyActions.entries()) {
        const b = el('button', `gate__enter${i ? ' gate__enter--quiet' : ''}`, act.label);
        b.type = 'button';
        b.onclick = () => act.run?.();
        row.append(b);
      }
      caption.after(row);
    }
    return {
      gate,
      enter,
      message,
      hint,
      nameEl,
      statusEl,
      extraCaptionEl,
      getCurrent: () => null,
      teardown: () => silk.destroy(),
    };
  }

  // ── بناء البطاقات الدائرية ثلاثية الأبعاد ──
  const followers = [];
  let currentIndex = -1;
  const faces = items.map((item, index) => {
    const card = el('div', 'gate-card');
    card.dataset.index = String(index);
    card.setAttribute('role', 'option');
    const face = el('div', 'gate-card__face');
    const labelText = item.displayName || item.name || '؟';
    const fallbackFace = () => {
      const p = immediatePalette(item);
      const initial = el('div', 'gate-card__avatar', [...String(labelText)][0] || '؟');
      initial.style.background =
        `linear-gradient(150deg,${rgb01ToHex(p[3])},${rgb01ToHex(p[2])} 56%,${rgb01ToHex(p[1])})`;
      face.replaceChildren(initial);
    };
    if (item.avatarKey) {
      const img = el('img', 'gate-card__avatar');
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.addEventListener('error', fallbackFace, { once: true });
      if (readableSrc(item.avatarKey)) img.crossOrigin = 'anonymous';
      img.src = item.avatarKey;
      if (img.crossOrigin) {
        followers.push(
          followImage(img, (palette) => {
            if (items[currentIndex] === item) tint(palette);
          }),
        );
      }
      void silkPaletteForSrc(item.avatarKey).then((palette) => {
        if (palette && items[currentIndex] === item) tint(palette);
      });
      face.append(img);
    } else {
      fallbackFace();
    }
    card.append(face);
    decorateCard?.(card, item, index);
    stage.append(card);
    return card;
  });

  // ── الفيزياء والحركة (مطابقة 100% لـ v35) ──
  const count = items.length;
  let pos = Math.max(0, Math.min(startAt, count - 1));
  let target = pos;
  let raf = null;
  let drag = null;
  let width = 150;

  const wrappedOffset = (i, v) => {
    if (count <= 2) return i - v;
    let o = (((i - v) % count) + count) % count;
    if (o > count / 2) o -= count;
    return o;
  };
  const clampLinear = (v) => Math.max(0, Math.min(count - 1, v));
  const indexAt = (v) => (count <= 2 ? clampLinear(Math.round(v)) : ((Math.round(v) % count) + count) % count);

  function paint() {
    const pitch = width * 1.04;
    faces.forEach((card, i) => {
      const o = wrappedOffset(i, pos);
      const d = Math.abs(o);
      const r = Math.pow(d, 0.58);
      const tilt = Math.min(38 * r, 68) * Math.sign(o);
      const scale = Math.max(0.68, 1 - 0.12 * d);
      card.style.transform =
        `translate(-50%,-50%) translateX(${o * pitch}px) translateZ(${-0.42 * width * r}px) ` +
        `rotateY(${-tilt}deg) scale(${scale})`;
      const edge = count <= 2 ? 1 : Math.min(1, Math.max(0, (count / 2 - d) / 0.5));
      card.style.opacity = String(Math.max(0, 1 - 0.16 * d) * edge);
      card.style.zIndex = String(100 - Math.round(d * 10));
      card.classList.toggle('gate-card--center', d < 0.5);
      card.setAttribute('aria-selected', d < 0.5 ? 'true' : 'false');
    });
  }

  function updateSelected(force = false) {
    const i = indexAt(pos);
    if (!force && i === currentIndex) return;
    currentIndex = i;
    const item = items[i];
    tint(immediatePalette(item));
    renderSelected?.(item, {
      index: i,
      nameEl,
      statusEl,
      extraCaptionEl,
      enter,
      message,
      subBar,
    });
  }

  function settle(to) {
    if (raf !== null) cancelAnimationFrame(raf);
    target = count <= 2 ? clampLinear(Math.round(to)) : to;
    const step = () => {
      const rem = target - pos;
      if (Math.abs(rem) < 0.0004) {
        pos = target;
        paint();
        updateSelected(true);
        raf = null;
        return;
      }
      pos += rem * 0.16;
      paint();
      updateSelected();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  const nudge = (by) => settle(count <= 2 ? clampLinear(Math.round(target) + by) : Math.round(target) + by);

  function measure() {
    const first = faces[0];
    if (!first) return;
    width = first.offsetWidth || 150;
    paint();
  }

  flow.addEventListener('pointerdown', (e) => {
    if (raf !== null) {
      cancelAnimationFrame(raf);
      raf = null;
    }
    flow.setPointerCapture?.(e.pointerId);
    target = pos;
    drag = { id: e.pointerId, x: e.clientX, pos, v: 0, t: performance.now(), moved: 0 };
  });
  flow.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const pitch = width * 1.04;
    const now = performance.now();
    const before = pos;
    const dx = e.clientX - drag.x;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
    let nextPos = drag.pos - dx / pitch;
    if (count === 1) {
      nextPos = Math.max(-0.14, Math.min(0.14, nextPos * 0.25));
    } else if (count === 2) {
      // حدود مطاطية ناعمة عند الحافتين بدون قفز دائري
      if (nextPos < 0) nextPos *= 0.28;
      else if (nextPos > 1) nextPos = 1 + (nextPos - 1) * 0.28;
    }
    pos = nextPos;
    drag.v = ((pos - before) / Math.max(now - drag.t, 1)) * 1000;
    drag.t = now;
    paint();
    updateSelected();
  });
  const endDrag = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const wasDrag = drag.moved > 6;
    const carried = count <= 2
      ? Math.max(-0.6, Math.min(0.6, drag.v * 0.14))
      : Math.max(-2, Math.min(2, drag.v * 0.18));
    drag = null;
    if (!wasDrag) {
      const clickedCard = e.target.closest?.('.gate-card');
      if (clickedCard?.classList.contains('gate-card--center')) {
        settle(Math.round(pos));
        void onChoose?.(items[currentIndex]);
        return;
      }
      if (clickedCard && clickedCard.dataset.index != null) {
        const idx = Number(clickedCard.dataset.index);
        if (Number.isInteger(idx) && idx >= 0 && idx < count) {
          settle(count <= 2 ? idx : Math.round(pos) + wrappedOffset(idx, Math.round(pos)));
          return;
        }
      }
    }
    settle(Math.round(pos + carried));
  };
  flow.addEventListener('pointerup', endDrag);
  flow.addEventListener('pointercancel', endDrag);
  flow.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') nudge(1);
    else if (e.key === 'ArrowRight') nudge(-1);
    else if (e.key === 'Enter' || e.key === ' ') void onChoose?.(items[currentIndex]);
    else return;
    e.preventDefault();
  });

  enter.addEventListener('click', () => void onChoose?.(items[currentIndex]));

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  resizeObserver?.observe(stage);

  measure();
  updateSelected(true);

  return {
    gate,
    enter,
    message,
    hint,
    nameEl,
    statusEl,
    extraCaptionEl,
    addBtn,
    getCurrent: () => items[currentIndex] ?? null,
    refreshSelection: () => updateSelected(true),
    teardown: () => {
      if (raf !== null) cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      for (const stop of followers) stop();
      silk.destroy();
    },
  };
}
