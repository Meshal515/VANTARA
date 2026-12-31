/**
 * مكوّنات الدخول المشتركة: الوجه، والنافذة (صفحة أو ورقة)، ولحظة الدخول. اللغة واحدة في كل شاشات الدخول:
 *  - **الأشخاص دوائر، والخوادم مربعات ناعمة.** العين تعرف أين هي قبل أن تقرأ.
 *  - الفن خلف كل شاشة (entry-world.js) ولا ينقطع، واللوحة أسود وأبيض.
 *  - فعل أبيض واحد في كل شاشة، وسطر واحد يقول الخطوة القادمة.
 */
import { DUR, EASE, reduced, run, whenDone } from '../v35/motion-system.js';
import { glyph } from '../v35/icons.js';
import { coverWorld, currentWorld, holdWorld } from './entry-world.js';

export const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const button = (className, text, onClick) => {
  const b = el('button', className, text);
  b.type = 'button';
  if (onClick) b.onclick = onClick;
  return b;
};

/** رموز الدخول من عائلة التطبيق نفسها (v35/icons.js)، بمقاسات هذه الشاشات. */
const g = (name, size = 22) => glyph(name, { size, cls: 'eicon' });
export const ICON = Object.freeze({
  plus: g('plus'), plusBig: g('plus', 40), back: g('back'), close: g('close', 20), chevron: g('chevron', 18), lock: g('lock', 14), device: g('device', 16),
  server: g('server'), link: g('link'), person: g('user'), camera: g('camera', 18), save: g('download'), key: g('key'), friend: g('friends'), check: g('check', 18),
  external: g('external', 18), eye: g('eye', 20), eyeOff: g('eyeOff', 20), backspace: g('backspace', 30),
});

/** أول حرف من الاسم؛ و«ال» التعريف ليست منه: «العيال» ← ع. */
export const initialOf = (name) => [...String(name ?? '').trim().replace(/^ال(?=\S{2})/, '')][0]?.toUpperCase() || '؟';

/** وجه شخص (دائرة) أو خادم (مربع ناعم). بلا صورة، أو صورة لم تصل: الحرف الأول على رمادي محايد. */
export function faceNode({ avatarKey = null, name = '' } = {}, { place = false, className = '' } = {}) {
  const node = el('span', `eface${place ? ' eface--place' : ''}${className ? ` ${className}` : ''}`);
  const letter = () => node.replaceChildren(el('b', 'eface__letter', initialOf(name)));
  if (avatarKey) {
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.addEventListener('error', letter, { once: true });
    img.src = avatarKey;
    node.append(img);
  } else letter();
  return node;
}

/**
 * ضوء الصورة خلف صاحبها: نقطة لون صغيرة (24×24) من الصورة نفسها يكبّرها المتصفح ويغبّشها. صورة متحركة تُرسم مرة
 * واحدة، فلا غبش يُعاد كل إطار. وبلا صورة لا ضوء: الشاشة أسود وأبيض.
 */
export function createGlow() {
  const node = el('div', 'eglow');
  node.setAttribute('aria-hidden', 'true');
  let current = null;
  let shown = null;
  const drop = (old) => { if (!old) return; const a = run(old, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.enter, easing: EASE.move, onDone: () => old.remove() }); if (!a) old.remove(); };
  return {
    node,
    set(src) {
      if (src === current) return;
      current = src;
      const old = shown;
      shown = null;
      drop(old);
      if (!src || typeof Image !== 'function') return;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (current !== src || !node.isConnected) return;
        const c = el('canvas');
        c.width = c.height = 24;
        try { c.getContext('2d')?.drawImage(img, 0, 0, 24, 24); } catch { return; }
        node.append(c);
        shown = c;
        run(c, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.move, fill: 'backwards' });
      };
      img.src = src;
    },
  };
}

/** صف اختيار في ورقة: أيقونة، وعنوان، وسطر شرح، وسهم. */
export function choiceRow(icon, title, sub, onClick) {
  const b = button('vacct__choice', undefined, onClick);
  const ic = el('span', 'vacct__choice-ic');
  ic.innerHTML = icon;
  const body = el('span', 'vacct__choice-body');
  body.append(el('strong', null, title), el('small', null, sub));
  const chev = el('span', 'vacct__choice-chev');
  chev.innerHTML = ICON.chevron;
  b.append(ic, body, chev);
  return b;
}

/** عين الإظهار لحقل سري. */
export function revealToggle(input, name = 'كلمة المرور') {
  const b = button('vacct__pw-toggle');
  const paint = () => {
    const hidden = input.type === 'password';
    b.innerHTML = hidden ? ICON.eye : ICON.eyeOff;
    b.setAttribute('aria-label', `${hidden ? 'إظهار' : 'إخفاء'} ${name}`);
  };
  b.onclick = () => { input.type = input.type === 'password' ? 'text' : 'password'; paint(); };
  paint();
  return b;
}

/**
 * الورقة بطول ما فيها، والفن يملأ ما فوقها. حين يطول محتواها أو يقصر (خطوة تالية، رسالة خطأ) تنزلق حافتها إلى مكانها
 * الجديد ولا تقفز. ولوحة المفاتيح ترفعها مع الشاشة بلا حركة منّا. يرجع دالة الإيقاف.
 */
export function slideSheet(root, panel) {
  if (typeof ResizeObserver !== 'function') return () => {};
  let top = null;
  let height = 0;
  const observer = new ResizeObserver((entries) => {
    // قبل أول رسم: المحتوى أطول من الشاشة، فيقصر الشريط فوقه (.vacct--tight)
    if (!root.classList.contains('vacct--tight') && root.scrollHeight > root.clientHeight + 4) root.classList.add('vacct--tight');
    const now = panel.offsetTop - root.scrollTop;
    const by = top === null ? 0 : top - now;
    const grew = panel.offsetHeight !== height;
    top = now;
    height = panel.offsetHeight;
    if (!grew || Math.abs(by) < 2 || entries.some((e) => e.target === root)) return;
    run(panel, [{ transform: `translate3d(0, ${by}px, 0)` }, { transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
  });
  observer.observe(root);
  observer.observe(panel);
  return () => observer.disconnect();
}

/**
 * نافذة الدخول الموحّدة. `sheet`: ورقة من أسفل. `page`: الفن فوق وورقة الكتابة تحته، وعلى الكمبيوتر اللوحة الجانبية.
 * Escape يغلق، وTab يبقى داخلها، والتركيز يرجع لمن فتحها.
 */
export function openWindow({ kind = 'sheet', label, mount = document.body, tag = 'div', onClose = null, canClose = () => true, role = 'dialog', dismissOutside = kind === 'sheet' }) {
  const root = el('div', `vacct vacct--${kind}`);
  root.setAttribute('role', role);
  root.setAttribute('aria-modal', 'true');
  if (label) root.setAttribute('aria-label', label);
  const panel = el(tag, 'vacct__panel');
  root.append(panel);
  const opener = document.activeElement;
  // في الصفحة يقف الإغلاق على الشاشة لا على الورقة: لا يتحرك معها
  const close = button(kind === 'page' ? 'vacct__close vacct__close--page' : 'vacct__close');
  close.innerHTML = ICON.close;
  close.setAttribute('aria-label', 'إغلاق');
  if (kind === 'page') root.prepend(close);

  // صفحة الكتابة تقف في العالم نفسه: ما تحتها يختفي والفن يبقى ويقترب
  const uncover = kind === 'page' ? coverWorld('page') : null;
  let settle = null;
  let gone = false;
  function dismiss(now = false) {
    if (gone) return;
    gone = true;
    uncover?.();
    settle?.();
    root.classList.remove('vacct--in');
    // من فتحها يستعيد التركيز، إلا إن أُغلقت لتُفتح شاشة أخرى مكانه
    if (opener?.isConnected && root.contains?.(document.activeElement)) opener.focus?.({ preventScroll: true });
    if (now === true) root.remove();
    else setTimeout(() => root.remove(), DUR.exit);
  }
  const cancel = () => { if (gone || !canClose()) return; dismiss(); onClose?.(); };
  close.onclick = cancel;
  if (dismissOutside) root.addEventListener('click', (e) => { if (e.target === root) cancel(); });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (e.key !== 'Tab') return;
    const stops = [...root.querySelectorAll('button, input, a[href], [tabindex="0"]')].filter((n) => !n.disabled && n.offsetParent !== null);
    if (!stops.length) return;
    const at = stops.indexOf(document.activeElement);
    if (e.shiftKey ? at <= 0 : at === stops.length - 1) { e.preventDefault(); stops[e.shiftKey ? stops.length - 1 : 0].focus(); }
  });
  mount.append(root);
  if (kind === 'page') settle = slideSheet(root, panel);
  (globalThis.requestAnimationFrame ?? setTimeout)(() => root.classList.add('vacct--in'));
  return { root, panel, close, dismiss, cancel };
}

/** رأس الورقة: عنوان، وسطر واحد يقول الخطوة القادمة، وإغلاق. */
export function windowHead(title, subtitle, close, before = null) {
  const head = el('div', 'vacct__head');
  const text = el('div', 'vacct__head-text');
  text.append(el('h2', 'vacct__title', title));
  if (subtitle) text.append(el('p', 'vacct__subtitle', subtitle));
  if (before) head.append(before);
  head.append(text);
  if (close && !close.classList.contains('vacct__close--page')) head.append(close);
  return head;
}

const rectOf = (node) => { const r = node?.getBoundingClientRect?.(); return r && r.width ? r : null; };

/** أين يسكن وجهك في الرئيسية: «حسابي» في الشريط السفلي، أو أسفل الشريط الجانبي على الكمبيوتر. */
function homeOfFace() {
  for (const node of document.querySelectorAll('.v35 .dock-local-avatar, .v35 #drawerMe > :first-child')) {
    const r = node.getBoundingClientRect();
    if (r.width < 18 || r.width > 72 || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) continue;
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (at && (node.contains(at) || at.contains(node))) return r;
  }
  return null;
}

/**
 * لحظة الدخول: وجهك يتقدم إلى وسط الفن، والرئيسية تُبنى تحته، ثم يطير إلى مكانه فيها («حسابي»). لا انتظار مضاف: الستار
 * يُرفع حين تجهز الرئيسية (أو «اختر فانتاراك» في أول مرة)، وبعد مهلة قصوى مهما حدث. لا يلتقط لمسة. وتقليل الحركة يلغيه.
 * @param {{ avatarKey?: string|null, name?: string, background?: string }} who `background`: لون حرفه إن اختاره
 */
export function playEntrance(from, { avatarKey = null, name = '', background = '' } = {}, { ready = () => document.querySelector('#home.active, .vchoose.is-live'), limit = 5000 } = {}) {
  const start = rectOf(from);
  if (!start || reduced() || typeof from.animate !== 'function') return { cancel() {} };
  const veil = el('div', 'eveil');
  veil.setAttribute('aria-hidden', 'true');
  const back = el('div', 'eveil__back');
  const glow = createGlow();
  const face = faceNode({ avatarKey, name }, { className: 'eveil__face' });
  if (background) face.style.background = background;
  // الفن يعلو الرئيسية وهي تُبنى، ثم يذوب عنها
  const hold = holdWorld();
  hold.world.node.classList.add('eworld--over');
  hold.world.to('enter');
  veil.append(back, glow.node, face);
  document.body.append(veil);
  glow.set(avatarKey);
  const size = Math.min(innerWidth * 0.62, 300);
  Object.assign(face.style, { width: `${size}px`, height: `${size}px`, left: `${(innerWidth - size) / 2}px`, top: `${(innerHeight - size) / 2 - 24}px` });
  const s = start.width / size;
  const dx = start.left + start.width / 2 - innerWidth / 2;
  const dy = start.top + start.height / 2 - (innerHeight / 2 - 24);
  run(back, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.exit, easing: EASE.move, fill: 'backwards' });
  run(face, [{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }], { duration: DUR.expand, easing: EASE.enter, fill: 'backwards' });
  const born = performance.now();
  let ended = false;
  let timer = 0;
  const finish = () => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    hold.world.node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.big, easing: EASE.move, fill: 'forwards' });
    const seat = homeOfFace();
    for (const layer of [back, glow.node]) layer.animate([{ opacity: getComputedStyle(layer).opacity }, { opacity: 0 }], { duration: DUR.big, easing: EASE.move, fill: 'forwards' });
    const to = seat
      ? [{ transform: 'none' }, { transform: `translate(${seat.left + seat.width / 2 - innerWidth / 2}px, ${seat.top + seat.height / 2 - (innerHeight / 2 - 24)}px) scale(${seat.width / size})` }]
      : [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.32)', opacity: 0 }];
    const landing = face.animate(to, { duration: seat ? DUR.expand : DUR.big, easing: EASE.move, fill: 'forwards' });
    const clear = () => { veil.remove(); hold.release(); };
    whenDone(landing, clear);
    setTimeout(clear, DUR.expand + 400); // حركة أوقفها النظام لا تترك الستار
  };
  const look = () => {
    if (ended) return;
    const age = performance.now() - born;
    if ((age > DUR.expand + 80 && ready()) || age > limit) return finish();
    timer = setTimeout(look, 60);
  };
  look();
  return {
    cancel() {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      veil.remove();
      hold.world.node.classList.remove('eworld--over');
      hold.world.to(currentWorld() === hold.world ? 'gate' : 'welcome');
      hold.release();
    },
  };
}
