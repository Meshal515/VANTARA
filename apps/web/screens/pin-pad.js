/**
 * لوحة الرمز: وجه صاحب الحساب، ونقاط، ومفاتيح كبيرة على أسود. تعمل قبل الدخول وداخل التطبيق (الإعدادات، والقفل عند
 * الفتح).
 *
 *   enter    إدخال رمز موجود: `submit(pin)` يرجع { ok } أو { error, retryAt }.
 *   create   رمز جديد: اختيار 4 أو 6 أرقام، إدخال، تأكيد، ثم `submit(pin)`.
 *
 * الأرقام فقط، والإرسال تلقائي عند اكتمال الخانات. الخطأ اهتزاز ونبضة، والقفل عدّاد تنازلي والمفاتيح معطّلة حتى ينتهي.
 * الأفعال الثانوية (الإلغاء، «نسيت الرقم؟») في سطر واحد أسفل المفاتيح، لا بينها.
 */

import { DUR, EASE, run } from '../v35/motion-system.js';
import { initialOf, slideSheet } from './entry-ui.js';
import { coverWorld, currentWorld } from './entry-world.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const BACKSPACE =
  '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.2 5.5h9.3A2.5 2.5 0 0 1 21 8v8a2.5 2.5 0 0 1-2.5 2.5H9.2a2.5 2.5 0 0 1-1.9-.9l-4.1-4.8a1.2 1.2 0 0 1 0-1.6l4.1-4.8a2.5 2.5 0 0 1 1.9-.9Z"/><path d="m16.8 9.6-4.8 4.8M12 9.6l4.8 4.8"/></svg>';

const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * @param {{
 *   mode?: 'enter'|'create', digits?: 4|6, title: string, subtitle?: string,
 *   avatar?: string|null, initial?: string, cancelLabel?: string|null, solid?: boolean,
 *   submit: (pin: string) => Promise<{ ok?: boolean, error?: string, retryAt?: number|null }>,
 *   onCancel?: () => void, onDone?: () => void, mount?: HTMLElement,
 *   forgotPassword?: boolean, // للحساب كلمة مرور: تُكتب هنا بدل مفتاح المالك
 *   forgot?: (key: string) => Promise<{ ok?: boolean, message?: string }>,
 *   forgotNote?: string, // لا طريق استعادة لهذا الحساب: «نسيت الرقم؟» تقول ذلك ولا تطلب مفتاحًا لا يوجد
 *   from?: Element|null, // الوجه الذي ضُغط: يطير منه إلى مكانه هنا
 * }} opts
 */
export function pinPad(opts) {
  const mount = opts.mount ?? document.body;
  let digits = opts.digits === 6 ? 6 : 4;
  let mode = opts.mode ?? 'enter';
  let step = mode === 'create' ? 'choose' : 'enter';
  let first = '';
  let value = '';
  let busy = false;
  let lockTimer = 0;

  // في الدخول وعند القفل: اللوحة تقف في عالم الدخول. وداخل الإعدادات تبقى فوق الصفحة التي فتحتها
  const uncover = opts.solid || currentWorld() ? coverWorld('page', { instant: Boolean(opts.solid) }) : null;
  const root = el('div', `vpin${opts.solid ? ' vpin--solid' : ''}${uncover ? ' vpin--world' : ''}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vpin__panel');

  const initial = opts.initial || initialOf(opts.title);
  const face = el('div', 'vpin__face');
  if (opts.avatar) {
    const img = el('img');
    img.alt = '';
    img.src = opts.avatar;
    img.addEventListener('error', () => face.replaceChildren(el('span', 'vpin__initial', initial)), { once: true });
    face.append(img);
  } else face.append(el('span', 'vpin__initial', initial));
  const origin = opts.from?.getBoundingClientRect?.();

  const title = el('h2', 'vpin__title', opts.title);
  const subtitle = el('p', 'vpin__subtitle', opts.subtitle ?? '');
  const lengths = el('div', 'vpin__lengths');
  lengths.setAttribute('role', 'radiogroup');
  lengths.setAttribute('aria-label', 'طول الرمز');
  const dots = el('div', 'vpin__dots');
  dots.setAttribute('aria-live', 'polite');
  const note = el('p', 'vpin__note', '');
  note.setAttribute('role', 'status');
  const pad = el('div', 'vpin__pad');

  const keys = [];
  // الحذف يسار الصفر تحت الـ7 (المالك، 31 ديسمبر 2026)
  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', ''])) {
    if (!k) { pad.append(el('span')); continue; }
    const b = el('button', 'vpin__key');
    b.type = 'button';
    if (k === 'back') {
      b.className = 'vpin__key vpin__key--text';
      b.innerHTML = BACKSPACE;
      b.setAttribute('aria-label', 'احذف رقمًا');
      b.onclick = () => erase();
    } else {
      b.textContent = k;
      b.dataset.digit = k;
      b.onclick = () => press(k);
    }
    keys.push(b);
    pad.append(b);
  }

  // السطر الثاني: الإلغاء (أو «تبديل الحساب») و«نسيت الرقم؟»، متباعدان
  const foot = el('div', 'vpin__foot');
  if (opts.cancelLabel !== null) {
    const cancelBtn = el('button', 'vpin__cancel', opts.cancelLabel ?? 'إلغاء');
    cancelBtn.type = 'button';
    cancelBtn.onclick = () => cancel();
    foot.append(cancelBtn);
  }

  // «نسيت الرقم؟»: كلمة المرور، أو مفتاح استعادة من المالك (يرسله لك؛ لا يعرف رقمك ولا يراه أحد)
  let keyMode = false;
  const forgotLink = el('button', 'vpin__forgot', 'نسيت الرقم؟');
  forgotLink.type = 'button';
  const keyBox = el('div', 'vpin__keybox');
  keyBox.hidden = true;
  const keyInput = el('input', 'vpin__keyinput');
  keyInput.type = opts.forgotPassword ? 'password' : 'text';
  keyInput.dir = 'ltr';
  keyInput.autocomplete = 'off';
  keyInput.spellcheck = false;
  keyInput.placeholder = opts.forgotPassword ? '' : 'VNTR-XXXX-XXXX-XXXX-XXXX';
  const keyName = opts.forgotPassword ? 'كلمة المرور أو مفتاح الاستعادة' : 'مفتاح الاستعادة';
  keyInput.setAttribute('aria-label', keyName);
  const keyRow = el('div', 'vpin__keyrow');
  const keyBack = el('button', 'vpin__keybtn vpin__keybtn--ghost', 'رجوع');
  keyBack.type = 'button';
  const keyDone = el('button', 'vpin__keybtn', 'تم');
  keyDone.type = 'button';
  const infoOnly = !opts.forgot && Boolean(opts.forgotNote);
  if (infoOnly) {
    keyBack.classList.remove('vpin__keybtn--ghost');
    keyBack.textContent = 'رجوع للرقم';
    keyRow.append(keyBack);
    keyBox.append(el('p', 'vpin__keyhelp', opts.forgotNote), keyRow);
  } else {
    keyRow.append(keyDone, keyBack);
    keyBox.append(el('p', 'vpin__keyhelp', opts.forgotPassword
      ? 'اكتب كلمة مرورك، أو الصق مفتاح الاستعادة اللي أرسله لك المالك. بعد الدخول تحط رقمًا جديدًا.'
      : 'اطلب مفتاح استعادة من مالك الخادم والصقه هنا. بعد الدخول تحط رقمًا جديدًا.'), keyInput, keyRow);
  }
  const setKeyMode = (on) => {
    keyMode = on;
    keyBox.hidden = !on;
    for (const part of [dots, pad, foot, forgotLink]) part.hidden = on;
    lengths.hidden = true;
    root.classList.toggle('vpin--key', on);
    subtitle.textContent = on ? (infoOnly ? 'نسيت الرقم' : keyName) : opts.subtitle ?? '';
    note.textContent = '';
    note.classList.remove('vpin__note--error');
    if (on) setTimeout(() => (infoOnly ? keyBack : keyInput).focus(), 60);
    run(on ? keyBox : pad, [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
  };
  forgotLink.onclick = () => setKeyMode(true);
  keyBack.onclick = () => setKeyMode(false);
  const submitKey = async () => {
    const key = keyInput.value.trim();
    if (!key || busy) return;
    busy = true;
    keyDone.disabled = true;
    let out;
    try {
      out = await opts.forgot(key);
    } catch {
      out = { message: 'ما فيه اتصال. حاول مرة ثانية' };
    }
    busy = false;
    keyDone.disabled = false;
    if (out?.ok) {
      root.classList.add('vpin--done');
      setTimeout(() => close(), 160);
      opts.onDone?.();
      return;
    }
    note.classList.add('vpin__note--error');
    note.textContent = out?.message ?? 'المفتاح غير صحيح أو انتهى';
  };
  keyDone.onclick = () => void submitKey();
  keyInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void submitKey();
  });

  const canForget = (opts.forgot || opts.forgotNote) && mode === 'enter';
  if (canForget) foot.append(forgotLink);
  panel.append(face, title, subtitle, lengths, dots, note, pad, foot, ...(canForget ? [keyBox] : []));
  root.append(panel);
  mount.append(root);
  requestAnimationFrame(() => root.classList.add('vpin--in'));
  // الورقة ترتفع من أسفل، والوجه الذي ضُغط يطير إلى حافتها: المنحنى والمدة واحد، فيُطرح ارتفاعها من طريقه
  const rise = uncover && panel.offsetTop > 0 ? 96 : 0;
  const motion = { duration: DUR.big, easing: EASE.enter, fill: 'backwards' };
  if (rise) run(panel, [{ transform: `translate3d(0, ${rise}px, 0)` }, { transform: 'none' }], motion);
  if (origin?.width) {
    const at = face.getBoundingClientRect();
    const y = panel.offsetTop + face.offsetTop - root.scrollTop;
    if (at.width) run(face, [{ transform: `translate(${origin.left + origin.width / 2 - at.left - at.width / 2}px, ${origin.top + origin.height / 2 - y - face.offsetHeight / 2 - rise}px) scale(${origin.width / at.width})` }, { transform: 'none' }], motion);
  }
  const settle = uncover ? slideSheet(root, panel) : null;

  function paintDots() {
    dots.replaceChildren(
      ...Array.from({ length: digits }, (_, i) => {
        const d = el('i', i < value.length ? 'vpin__dot vpin__dot--on' : 'vpin__dot');
        return d;
      }),
    );
    dots.setAttribute('aria-label', `${value.length} من ${digits}`);
    // بلا رقم مكتوب: زر الحذف باهت في مكانه، لا يختفي
    pad.classList.toggle('vpin__pad--empty', !value.length);
  }

  function paintLengths() {
    lengths.hidden = step !== 'choose' && step !== 'create';
    lengths.replaceChildren(
      ...[4, 6].map((n) => {
        const b = el('button', `vpin__len${digits === n ? ' vpin__len--on' : ''}`, `${n} أرقام`);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(digits === n));
        b.onclick = () => {
          digits = n;
          value = '';
          paintLengths();
          paintDots();
        };
        return b;
      }),
    );
  }

  function setStep(next) {
    step = next;
    value = '';
    if (mode === 'create') {
      if (step === 'choose' || step === 'create') {
        subtitle.textContent = opts.subtitle ?? 'اختر طول الرمز ثم اكتبه';
        step = 'create';
      } else if (step === 'confirm') subtitle.textContent = 'اكتبه مرة ثانية للتأكيد';
    }
    paintLengths();
    paintDots();
  }

  const setKeysDisabled = (on) => keys.forEach((k) => k.dataset.digit !== undefined && (k.disabled = on));

  function shake(message) {
    note.textContent = message;
    note.classList.add('vpin__note--error');
    panel.classList.remove('vpin__panel--shake');
    void panel.offsetWidth;
    panel.classList.add('vpin__panel--shake');
    try {
      navigator.vibrate?.(40);
    } catch {
      // لا اهتزاز: الحركة تكفي
    }
    value = '';
    paintDots();
  }

  function lockUntil(retryAt) {
    clearInterval(lockTimer);
    setKeysDisabled(true);
    value = '';
    paintDots();
    note.classList.add('vpin__note--error');
    const tick = () => {
      const left = retryAt - Date.now();
      if (left <= 0) {
        clearInterval(lockTimer);
        setKeysDisabled(false);
        note.classList.remove('vpin__note--error');
        note.textContent = 'جرّب الآن';
        return;
      }
      note.textContent = `محاولات كثيرة. جرّب بعد ${clock(left)}`;
    };
    tick();
    lockTimer = setInterval(tick, 500);
  }

  async function complete() {
    if (mode === 'create') {
      if (step === 'create') {
        first = value;
        setStep('confirm');
        return;
      }
      if (value !== first) {
        setStep('create');
        shake('الرمزان غير متطابقين. ابدأ من جديد');
        return;
      }
    }
    busy = true;
    setKeysDisabled(true);
    note.classList.remove('vpin__note--error');
    note.textContent = '';
    let out;
    try {
      out = await opts.submit(value);
    } catch {
      out = { error: 'network' };
    }
    busy = false;
    if (out?.ok) {
      root.classList.add('vpin--done');
      setTimeout(() => close(), 160);
      opts.onDone?.();
      return;
    }
    setKeysDisabled(false);
    if (out?.error === 'pin_locked' && out.retryAt) return lockUntil(out.retryAt);
    if (out?.error === 'network') return shake('ما فيه اتصال. حاول مرة ثانية');
    if (mode === 'create') {
      setStep('create');
      return shake(out?.message ?? 'تعذّر الحفظ. حاول مرة ثانية');
    }
    shake(out?.message ?? 'رمز غير صحيح');
  }

  function press(d) {
    if (busy || value.length >= digits) return;
    value += d;
    note.textContent = '';
    note.classList.remove('vpin__note--error');
    paintDots();
    if (value.length === digits) setTimeout(() => void complete(), 90);
  }
  function erase() {
    if (busy || !value) return;
    value = value.slice(0, -1);
    paintDots();
  }
  function cancel() {
    if (opts.cancelLabel === null) return;
    close();
    opts.onCancel?.();
  }

  function onKey(e) {
    // مفتاح الاستعادة يُكتب في حقله: الأرقام لا تذهب للوحة
    if (keyMode) {
      if (e.key === 'Escape') {
        setKeyMode(false);
        e.preventDefault();
      }
      return;
    }
    if (/^[0-9٠-٩]$/.test(e.key)) press(String('0123456789٠١٢٣٤٥٦٧٨٩'.indexOf(e.key) % 10));
    else if (e.key === 'Backspace') erase();
    else if (e.key === 'Escape') cancel();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  document.addEventListener('keydown', onKey, true);

  function close() {
    clearInterval(lockTimer);
    document.removeEventListener('keydown', onKey, true);
    uncover?.();
    settle?.();
    root.classList.remove('vpin--in');
    setTimeout(() => root.remove(), 220);
  }

  setStep(step);
  return { close, lockUntil, face };
}
