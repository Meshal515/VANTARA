/**
 * قطع الاجتماع المشتركة: الأصدقاء والمجلس يرسمان الأشخاص والأوقات بنفس اليد.
 *
 * صلاحية المالك تأتي من الخادم (`accounts.badge`) دون عرض شارة في الأسماء.
 */

import { cancel, run, DUR, EASE, SHIFT, reduced as motionReduced } from './motion-system.js';

export const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
export const parse = (text, fallback) => {
  try {
    return JSON.parse(text ?? '') ?? fallback;
  } catch {
    return fallback;
  }
};
/**
 * حركة الاجتماع عبر نظام الحركة المركزي (motion-system.js) بلا GSAP. نفس الأسماء التي تستدعيها الشاشات
 * (fromTo / to / timeline / killTweensOf)، والمدد والمنحنيات من النظام لا من الشاشة: صعود الدخول، ضغط الزر،
 * تبديل الرمز، وانزلاق المؤشر. `null` = الحالة النهائية فورًا (تقليل الحركة).
 */
const list = (t) => (t == null ? [] : (typeof t.length === 'number' && !t.tagName ? [...t] : [t])).filter(Boolean);
const compat = Object.freeze({
  fromTo(targets, from) {
    const y = Number(from?.y) || SHIFT.reveal;
    list(targets).slice(0, 40).forEach((el, i) => run(el, [{ transform: `translate3d(0, ${y}px, 0)` }, { transform: 'none' }],
      { duration: DUR.enter, easing: EASE.enter, delay: Math.min(i, SHIFT.staggerMax) * SHIFT.stagger, fill: 'backwards' }));
    return compat;
  },
  to(targets, vars = {}) {
    for (const el of list(targets)) {
      if (vars.x !== undefined || vars.width !== undefined) {
        // المؤشر: العرض يُكتب فورًا والانتقال بـtransform وحده (لا حركة على width)
        if (vars.width !== undefined) el.style.width = `${vars.width}px`;
        const x = vars.x ?? 0;
        run(el, [{}, { transform: `translateX(${x}px)` }], { duration: DUR.enter, easing: EASE.enter, fill: 'forwards', onDone: () => { el.style.transform = `translateX(${x}px)`; } });
      } else if (vars.scale !== undefined) {
        const s = Number(vars.scale);
        run(el, [{}, { transform: s === 1 ? 'none' : `scale(${s})` }], { duration: s < 1 ? DUR.tap : DUR.small, easing: s < 1 ? EASE.exit : EASE.spring, fill: s === 1 ? 'none' : 'forwards', onDone: vars.onComplete });
      } else vars.onComplete?.();
    }
    return compat;
  },
  /** تسلسل: تصغير ← (onComplete) ← رجوع. */
  timeline() {
    const steps = [];
    const chain = {
      to(el, vars) { steps.push([el, vars]); if (steps.length === 1) queueMicrotask(next); return chain; },
    };
    const next = () => { const step = steps.shift(); if (!step) return; const [el, vars] = step; compat.to(el, { ...vars, onComplete: () => { vars.onComplete?.(); next(); } }); };
    return chain;
  },
  killTweensOf(targets) { for (const el of list(targets)) cancel(el); return compat; },
  set() { return compat; },
});
export const motion = () => (motionReduced() ? null : compat);

/** الأشخاص من المرآة: الاسم، الصورة، وصلاحية المالك. */
export function people(sync) {
  const me = () => sync.user?.userId;
  const profile = (id) => sync.rows('profiles', (p) => p.user_id === id)[0];
  const account = (id) => sync.rows('accounts', (a) => a.user_id === id)[0];
  const nameOf = (id) => profile(id)?.display_name || account(id)?.username || 'صديق';
  return {
    me,
    nameOf,
    isOwner: (id) => account(id)?.badge === 'owner',
    personOf: (id) => ({ userId: id, displayName: nameOf(id), avatarKey: profile(id)?.avatar_key ?? null }),
    friendIds: () =>
      sync
        .rows('accounts', () => true)
        .map((a) => a.user_id)
        .filter((id) => id !== me()),
    memberIds: () => sync.rows('accounts', () => true).map((a) => a.user_id),
  };
}

/** الاسم فقط. `you`: «أنت» مكان اسمك. */
export function nameNode(kit, id, { cls = 'sx-name', you = false } = {}) {
  const wrap = el('span', `${cls}-wrap`);
  wrap.append(el('bdi', cls, you && id === kit.me() ? 'أنت' : kit.nameOf(id)));
  return wrap;
}

/** «12 د»، «3 س»، «أمس»: قصيرة، للأطراف لا للجمل. */
export function shortAgo(at, now = Date.now()) {
  if (!at) return '';
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return `${minutes} د`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} س`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'أمس';
  if (days < 7) return `${days} ي`;
  return new Date(at).toLocaleDateString('ar', { day: 'numeric', month: 'short', numberingSystem: 'latn' });
}
export const clockTime = (at) => new Date(at).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit', numberingSystem: 'latn' });
export function dayLabel(at, now = Date.now()) {
  const start = new Date(now).setHours(0, 0, 0, 0);
  if (at >= start) return 'اليوم';
  if (at >= start - 86_400_000) return 'أمس';
  return new Date(at).toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn' });
}

/** قسم ما يتابعه الشخص الآن: من مرجع عمله، وإلا من شاشته. */
export function presenceSection(p) {
  const ref = String(p?.seriesRef ?? '');
  if (ref.startsWith('cinema:')) return 'cinema';
  if (ref.startsWith('anime:') || p?.screen === 'ANIME') return 'anime';
  return 'manga';
}

/** حالة الحضور بكلمة: يقرأ/يشاهد/متصل/خامل/منذ. */
export function presenceState(p) {
  const status = p?.status ?? 'OFFLINE';
  const watching = p?.screen === 'ANIME' || /^(anime|cinema):/.test(String(p?.seriesRef ?? ''));
  if (status === 'READING') return { tone: 'live', verb: watching ? 'يشاهد' : 'يقرأ', watching };
  if (status === 'ONLINE') return { tone: 'on', verb: 'متصل' };
  if (status === 'IDLE') return { tone: 'idle', verb: 'خامل' };
  return { tone: 'off', verb: p?.lastSeenAt ? shortAgo(p.lastSeenAt) : '' };
}

/** لمسة: انكماش قصير ورجوع بلا ارتداد مبالغ. */
export function pressable(node, scale = 0.97) {
  node.addEventListener('pointerdown', () => motion()?.to(node, { scale, duration: 0.1, ease: 'power2.out' }));
  const up = () => motion()?.to(node, { scale: 1, duration: 0.28, ease: 'power3.out' });
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', up);
  node.addEventListener('pointerleave', up);
  return node;
}

/**
 * ضغطة مطوّلة (تلغي اللمسة العادية بعدها)، والتمرير يلغيها. زر الفأرة الأيمن
 * يفتحها أيضًا.
 */
export function onLongPress(node, run, ms = 420) {
  let t = null;
  let start = null;
  node.addEventListener('pointerdown', (e) => {
    delete node.dataset.longPressed;
    start = { x: e.clientX, y: e.clientY };
    t = setTimeout(() => {
      t = null;
      node.dataset.longPressed = '1';
      navigator.vibrate?.(10);
      run();
    }, ms);
  });
  const cancel = () => {
    clearTimeout(t);
    t = null;
  };
  node.addEventListener('pointermove', (e) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel();
  });
  node.addEventListener('pointerup', cancel);
  node.addEventListener('pointercancel', cancel);
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    cancel();
    if (node.dataset.longPressed) return;
    node.dataset.longPressed = '1';
    run();
  });
  node.addEventListener(
    'click',
    (e) => {
      if (!node.dataset.longPressed) return;
      delete node.dataset.longPressed;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
}

/** ورقة إجراءات حديثة: صفوف كبيرة، والخطِر أحمر وفي الآخر. */
export function actionList(items, close) {
  const list = el('div', 'sx-actions');
  for (const it of items.filter(Boolean)) {
    const b = el('button', `sx-action${it.danger ? ' sx-action--danger' : ''}`);
    b.type = 'button';
    b.innerHTML = it.icon;
    b.append(el('span', null, it.label));
    b.onclick = () => {
      close();
      it.run();
    };
    list.append(b);
  }
  motion()?.fromTo(list.children, { y: 6 }, { y: 0, duration: 0.24, ease: 'power2.out', stagger: 0.03, clearProps: 'all' });
  return list;
}

/** حرف المجلس حين لا صورة له: أول حرف من اسمه بلا «ال». */
export function roomInitial(name) {
  const n = String(name || 'مجلس').trim().replace(/^ال/, '');
  return [...n][0] ?? 'م';
}
