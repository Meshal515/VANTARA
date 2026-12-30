/**
 * بانل التحديث الواحد: أندرويد والويب وويندوز (المالك، 30 ديسمبر: «بانل احترافي فيه التحديث وش فيه، فيه زر تحديث، فيه إلغاء»).
 *
 * يُفتح فوق الشاشة التي أنت فيها ولا ينقلك منها. «حدّث الآن» يصير هو نفسه شريط التقدم، ثم الخطوة التالية. «إلغاء» يغلقه،
 * وأثناء التنزيل «أخفِه»: التنزيل يكمل والبانل يرجع وحده حين يحتاجك. لا يعرف كيف يُنزَّل التحديث: `start(ui)` من القناة نفسها.
 * التحديث الإجباري الحقيقي (إصدار لا يعمل مع الخادم) شاشته force-update.js، لا هذا.
 */
const MB = 1_048_576;
const mb = (n) => (n > 0 ? `${Math.max(1, Math.round(n / MB))} ميجا` : null);

/** سرعة التنزيل الآن: من آخر ثلاث ثوان، فلا تقفز مع كل دفعة ولا تبقى على أول ثانية. */
export function speedMeter(windowMs = 3_000) {
  const seen = [];
  return (bytes, now = Date.now()) => {
    if (seen.length && bytes < seen.at(-1)[1]) seen.length = 0; // بدأ من جديد
    seen.push([now, bytes]);
    while (seen.length > 2 && now - seen[1][0] >= windowMs) seen.shift();
    const [t0, b0] = seen[0];
    return now - t0 >= 400 && bytes > b0 ? ((bytes - b0) * 1000) / (now - t0) : 0;
  };
}

/** «26 من 63 ميجا»، «8.4 ميجا/ث»، «باقي 5 ث». ما لا يُعرف لا يُكتب. */
export function progressFacts(received, total, bps) {
  const left = bps > 0 && total > received ? Math.ceil((total - received) / bps) : 0;
  return {
    size: total > 0 ? `${Math.floor(received / MB)} من ${Math.max(1, Math.round(total / MB))} ميجا` : null,
    speed: bps > 0 ? (bps >= 0.1 * MB ? `${(bps / MB).toFixed(1)} ميجا/ث` : `${Math.max(1, Math.round(bps / 1024))} كيلو/ث`) : null,
    left: left > 0 ? (left >= 60 ? `باقي ${Math.ceil(left / 60)} د` : `باقي ${left} ث`) : null,
  };
}

/** «العنوان: شرحه» سطران، وما لا شرح له سطر واحد. */
export function noteParts(line) {
  const text = String(line ?? '').trim();
  const at = text.indexOf(':');
  return at > 1 && at < 40 && at < text.length - 2 ? { title: text.slice(0, at).trim(), body: text.slice(at + 1).trim() } : { title: text, body: null };
}

let open = null;

/** زر الرجوع: يغلق البانل الظاهر كما يفعل «إلغاء» (وأثناء التنزيل «أخفِه»). */
export function backFromUpdatePanel() {
  if (!open?.visible) return false;
  open.dismiss();
  return true;
}

export function openUpdatePanel({ version, current = null, size = 0, notes = [], action = 'حدّث الآن', start, onLater = () => {}, onClose = () => {}, doc = globalThis.document }) {
  if (open?.version === version) { open.show(); return open; }
  open?.close();
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const root = el('div', 'vup');
  const panel = el('section', 'vup__panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'vupTitle');
  const head = el('header', 'vup__head');
  const mark = el('span', 'vup__mark');
  const logo = el('img');
  logo.src = '/icons/logo-mark.png';
  logo.alt = '';
  mark.append(logo);
  const title = el('h2', 'vup__title', 'فيه تحديث جديد');
  title.id = 'vupTitle';
  const facts = el('p', 'vup__facts');
  for (const f of [version, current && current !== version ? `نسختك ${current}` : null, mb(size)].filter(Boolean)) facts.append(el('bdi', null, f));
  const names = el('div', 'vup__names');
  names.append(title, facts);
  head.append(mark, names);

  const list = el('ul', 'vup__notes');
  for (const { title: t, body } of notes.map(noteParts).filter((n) => n.title)) {
    const li = el('li');
    li.append(el('b', null, t));
    if (body) li.append(el('span', null, body));
    list.append(li);
  }
  const say = el('p', 'vup__say');
  say.setAttribute('role', 'status');
  say.hidden = true;
  // أثناء التنزيل: كم نزل من كم، وسرعة النت الآن، وكم باقي
  const stats = el('dl', 'vup__stats');
  stats.hidden = true;
  const cell = (name) => { const box = el('div'); const v = el('dd', null, '…'); box.append(el('dt', null, name), v); stats.append(box); return v; };
  const cells = { size: cell('نزل'), speed: cell('السرعة'), left: cell('الوقت') };
  let meter = speedMeter();

  const go = el('button', 'vup__go');
  go.type = 'button';
  const fill = el('i', 'vup__fill');
  const label = el('span', 'vup__label', action);
  go.append(fill, label);
  const later = el('button', 'vup__later', 'إلغاء');
  later.type = 'button';
  panel.append(head);
  if (list.childElementCount) panel.append(el('h3', 'vup__what', 'وش الجديد'), list);
  panel.append(say, stats, go, later);
  root.append(panel);

  const before = doc.activeElement;
  let busy = false;
  let closed = false;
  const set = (on, text) => {
    busy = on;
    go.classList.toggle('is-busy', on);
    go.disabled = on;
    label.textContent = text;
    later.textContent = on ? 'أخفِه' : 'إلغاء';
    stats.hidden = !on || !(size > 0); // بلا حجم معروف (الويب) لا أرقام تُعرض
  };
  const hide = () => { root.classList.remove('is-in'); root.setAttribute('inert', ''); };
  const show = () => { root.removeAttribute('inert'); requestAnimationFrame(() => { root.classList.add('is-in'); go.focus?.({ preventScroll: true }); }); };
  const close = () => {
    if (closed) return;
    closed = true;
    if (open === api) open = null;
    doc.removeEventListener('keydown', onKey, true);
    hide();
    setTimeout(() => root.remove(), 320);
    before?.focus?.({ preventScroll: true });
    onClose();
  };
  const dismiss = () => { if (busy) return hide(); onLater(); close(); };
  const onKey = (e) => { if (e.key === 'Escape' && root.classList.contains('is-in')) { e.stopPropagation(); dismiss(); } };
  /** ما تقوله القناة أثناء عملها. */
  const ui = {
    progress(ratio, { received = null, total = size } = {}) {
      const p = Math.max(0, Math.min(1, Number(ratio) || 0));
      const done = received ?? p * total;
      const facts = progressFacts(done, total, meter(done));
      cells.size.textContent = facts.size ?? '…';
      cells.speed.textContent = facts.speed ?? '…';
      cells.left.textContent = p >= 1 ? 'اكتمل' : facts.left ?? '…';
      fill.style.transform = `scaleX(${p})`;
      label.textContent = p >= 1 ? 'نتحقق منه…' : `${Math.round(p * 100)}٪`;
    },
    /** توقف أو فشل: السبب، والزر يعود للمحاولة. */
    idle(message = null, text = action) { fill.style.transform = 'scaleX(0)'; say.hidden = !message; say.textContent = message ?? ''; set(false, text); show(); },
    /** الخطوة التالية خارج التطبيق (شاشة أندرويد، إعادة التشغيل). */
    next(message, text, run) { say.hidden = !message; say.textContent = message ?? ''; fill.style.transform = 'scaleX(0)'; set(false, text); go.onclick = run; show(); },
    close,
  };
  const press = () => { say.hidden = true; meter = speedMeter(); for (const c of Object.values(cells)) c.textContent = '…'; set(true, size > 0 ? '0٪' : 'لحظة…'); void Promise.resolve().then(() => start(ui)).catch(() => ui.idle('ما اكتمل التحديث. جرّب مرة ثانية')); };
  go.onclick = press;
  later.onclick = dismiss;
  root.addEventListener('click', (e) => { if (e.target === root) dismiss(); });
  doc.addEventListener('keydown', onKey, true);
  doc.body.append(root);
  const api = { version, show, hide, close, dismiss, press: () => go.click(), node: root, ui, get visible() { return root.classList.contains('is-in'); } };
  open = api;
  show();
  return api;
}
