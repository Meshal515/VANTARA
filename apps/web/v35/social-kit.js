/**
 * قطع الأصدقاء المشتركة: الأشخاص والأوقات والضغط المطوّل، بيد واحدة في كل شاشاتها.
 *
 * صلاحية المالك تأتي من الخادم (`accounts.badge`) دون عرض شارة في الأسماء.
 */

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
export function nameNode(kit, id, { cls, you = false }) {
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
// منسّق واحد لكل شكل: بناؤه مع كل رسالة كان نصف زمن رسم المحادثة
const CLOCK = new Intl.DateTimeFormat('ar', { hour: 'numeric', minute: '2-digit', numberingSystem: 'latn' });
const DAY = new Intl.DateTimeFormat('ar', { weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn' });
export const clockTime = (at) => CLOCK.format(new Date(at));
export function dayLabel(at, now = Date.now()) {
  const start = new Date(now).setHours(0, 0, 0, 0);
  if (at >= start) return 'اليوم';
  if (at >= start - 86_400_000) return 'أمس';
  return DAY.format(new Date(at));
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

/** حرف المجلس حين لا صورة له: أول حرف من اسمه بلا «ال». */
export function roomInitial(name) {
  const n = String(name || 'مجلس').trim().replace(/^ال/, '');
  return [...n][0] ?? 'م';
}
