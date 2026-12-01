/**
 * VANTARA — إنشاء حساب جديد (إعادة بناء تصميمية كاملة بهوية Obsidian & «من يتابع؟»).
 *
 * مبادئ التصميم:
 * - شاشة واحدة متماسكة وسريعة بهوية زجاجية داكنة متناغمة مع «من يتابع؟».
 * - معاينة حية فورية للصورة الشخصية (صورة من الجهاز، أو بورتريه VANTARA، أو حرف على تدرّج Obsidian هادئ).
 * - تحقق حي وفوري من توفر اسم المستخدم الإنجليزي الفريد داخل الخادم (`^[a-z0-9_.]{3,20}$`).
 * - إفصاح تدريجي (Progressive Disclosure) لوسائل الحماية الاختيارية:
 *   لا تظهر حقول كلمة المرور أو الـPIN إلا عند تفعيلها، مع شرح مختصر جدًا لكل وسيلة.
 * - تتكيف بسلاسة مع: (1) حساب خادم، (2) حساب محلي مستقل، (3) حساب المالك الأول عند إنشاء خادم.
 */

import { encodeStatic, prepareRoomAvatar, TARGETS } from '../v35/media-encode.js';
import { createLocalAccount } from '../lib/residency.js';
import { putLocalMedia } from '../lib/local-media.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/** تدرّجات Obsidian الهادئة المتناغمة مع VANTARA (بعيدًا عن الألوان الفاقعة). */
const PRESETS = [
  ['#2b2248', '#120e20'],
  ['#1d2f47', '#0c1522'],
  ['#3b1d26', '#180b10'],
  ['#193632', '#0b1917'],
  ['#352d20', '#17130d'],
];

/** بورتريهات VANTARA المدمجة الجاهزة للاختيار بلمسة واحدة وبلا شبكة. */
const PORTRAITS = [
  '/avatars/meshal.webp',
  '/avatars/d7m.webp',
  '/avatars/man.webp',
];

const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

const USER_SILHOUETTE_SVG =
  '<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M5.5 19.5c1.6-3.1 4-4.6 6.5-4.6s4.9 1.5 6.5 4.6"/></svg>';

const CAMERA_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3.2"/></svg>';

/** صورة جاهزة: الحرف الأول على تدرّج Obsidian، 512px webp. */
async function presetBlob(colors, name) {
  const { w, budget } = TARGETS.avatar;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = w;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, w, w);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(1, colors[1]);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, w);
  const shine = g.createRadialGradient(w * 0.3, w * 0.22, 0, w * 0.3, w * 0.22, w * 0.8);
  shine.addColorStop(0, 'rgba(255,255,255,.16)');
  shine.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = shine;
  g.fillRect(0, 0, w, w);
  g.fillStyle = 'rgba(245,245,247,.95)';
  g.font = `700 ${Math.round(w * 0.42)}px "Vantara Sans", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText([...String(name || 'V').trim()][0]?.toUpperCase() || 'V', w / 2, w / 2 + w * 0.02);
  return encodeStatic(canvas, budget);
}

/** صورة من الجهاز: تكشف GIF/WebP المتحركة بالبايتات السحرية وتحافظ على حركتها وتضغطها بأمان. */
async function photoBlob(file) {
  if (!file) return null;
  try {
    return await prepareRoomAvatar(file);
  } catch {
    const { w, budget } = TARGETS.avatar;
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = w;
    canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, w, w);
    bitmap.close?.();
    return encodeStatic(canvas, budget);
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    if (!blob || typeof FileReader === 'undefined') return resolve(null);
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

const LOCAL_PIN_ITERATIONS = 100_000;

async function pbkdf2PinHex(pin, saltBytes) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: LOCAL_PIN_ITERATIONS },
    key,
    256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashLocalPin(pin) {
  if (!pin) return null;
  if (!globalThis.crypto?.subtle) {
    throw Object.assign(new Error('crypto_unavailable'), { code: 'crypto_unavailable' });
  }
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const saltHex = [...salt].map((b) => b.toString(16).padStart(2, '0')).join('');
  const derived = await pbkdf2PinHex(String(pin), salt);
  return `pbkdf2$${saltHex}$${derived}`;
}

export async function verifyLocalPin(pin, storedHash) {
  if (!pin || !storedHash || !globalThis.crypto?.subtle) return false;
  if (storedHash.startsWith('pbkdf2$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const saltHex = parts[1];
    const expected = parts[2];
    const saltBytes = new Uint8Array((saltHex.match(/.{1,2}/g) ?? []).map((h) => parseInt(h, 16)));
    const actual = await pbkdf2PinHex(String(pin), saltBytes);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i += 1) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  }
  // توافق رجعي مع الحسابات المحلية المنشأة قبل PBKDF2
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`vantara-local-pin:${pin}`));
  const legacyHex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return legacyHex === storedHash;
}

/**
 * @param {{
 *   sync?: any,
 *   mode?: 'server' | 'local' | 'bootstrap-owner',
 *   existingAccounts?: Array<{ username?: string }>,
 *   title?: string,
 *   submitLabel?: string,
 *   mount?: HTMLElement,
 *   onCreated: (result: any) => Promise<void>|void,
 *   onClose?: () => void,
 * }} deps
 */
export function openAddAccount({
  sync = null,
  mode = sync?.localMode ? 'local' : 'server',
  existingAccounts = null,
  title = mode === 'local' ? 'حساب محلي جديد' : mode === 'bootstrap-owner' ? 'حساب مالك الخادم' : 'حساب جديد',
  submitLabel = mode === 'bootstrap-owner' ? 'إنشاء حساب المالك والمتابعة' : 'إنشاء الحساب',
  mount = document.body,
  onCreated,
  onClose,
}) {
  const isLocal = mode === 'local';
  let avatarKind = 'preset'; // 'preset' | 'portrait' | 'photo'
  let preset = 0;
  let portraitIdx = 0;
  let photo = null;
  let photoUrl = null;
  let wantPassword = false;
  let wantPin = false;
  let pinDigits = 4;
  let busy = false;
  let closed = false;
  let approvalTimer = null;
  let approvalVersion = 0;

  // مجموعة أسماء المستخدمين الموجودة للتحقق الحي الفوري
  const takenSet = new Set(
    (existingAccounts ?? [])
      .map((a) => String(a?.username ?? '').trim().toLowerCase())
      .filter(Boolean),
  );
  if (!isLocal && !existingAccounts && typeof sync?.accounts === 'function') {
    Promise.resolve(sync.accounts())
      .then((list) => {
        if (closed || !Array.isArray(list)) return;
        for (const acc of list) {
          if (acc?.username) takenSet.add(String(acc.username).trim().toLowerCase());
        }
        validate();
      })
      .catch(() => {});
  }

  const root = el('div', 'vacct');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', title);

  const panel = el('form', 'vacct__panel');
  panel.noValidate = true;

  // ── الترويسة ──
  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', title),
    el('p', 'vacct__subtitle', isLocal ? 'مستقل تمامًا على هذا الجهاز دون خادم' : 'اختر صورتك واسمك، وأضف الحماية إن رغبت'),
  );
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'إغلاق');
  head.append(headText, close);

  // ── المسرح البصري للأفاتار والمعاينة الحية ──
  const hero = el('div', 'vacct__hero');
  const faceWrap = el('div', 'vacct__face-wrap');
  const face = el('button', 'vacct__face');
  face.type = 'button';
  face.setAttribute('aria-label', 'اختر صورة شخصية');
  const faceContent = el('span', 'vacct__initial');
  face.append(faceContent);

  const camBadge = el('button', 'vacct__cam');
  camBadge.type = 'button';
  camBadge.setAttribute('aria-label', 'رفع صورة من جهازك');
  camBadge.innerHTML = CAMERA_SVG;
  faceWrap.append(face, camBadge);

  const file = el('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.hidden = true;

  const pickerRow = el('div', 'vacct__swatches');
  pickerRow.setAttribute('role', 'radiogroup');
  pickerRow.setAttribute('aria-label', 'مظهر الصورة الشخصية');

  const portraitButtons = PORTRAITS.map((src, idx) => {
    const b = el('button', 'vacct__swatch vacct__swatch--portrait');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', `أفاتار جاهز ${idx + 1}`);
    const img = el('img');
    img.src = src;
    img.alt = '';
    b.append(img);
    b.onclick = () => {
      avatarKind = 'portrait';
      portraitIdx = idx;
      photo = null;
      paintFace();
    };
    return b;
  });

  const swatchButtons = PRESETS.map((colors, idx) => {
    const b = el('button', 'vacct__swatch');
    b.type = 'button';
    b.style.background = `linear-gradient(150deg, ${colors[0]}, ${colors[1]})`;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', `تدرج ${idx + 1}`);
    b.onclick = () => {
      avatarKind = 'preset';
      preset = idx;
      photo = null;
      paintFace();
    };
    return b;
  });

  const uploadPill = el('button', 'vacct__upload-pill', 'صورة من جهازي');
  uploadPill.type = 'button';

  pickerRow.append(...portraitButtons, ...swatchButtons);
  hero.append(faceWrap, file, pickerRow, uploadPill);

  // ── حقول الهوية الأساسية ──
  const fieldsBox = el('div', 'vacct__fields');

  const nameField = el('label', 'vacct__field');
  const nameHead = el('div', 'vacct__field-head');
  nameHead.append(el('span', 'vacct__label', 'الاسم الظاهر'));
  const name = el('input', 'vacct__input');
  name.maxLength = 32;
  name.autocomplete = 'off';
  name.placeholder = 'مثال: مشعل';
  name.dir = 'auto';
  nameField.append(nameHead, name);
  fieldsBox.append(nameField);

  const userField = el('label', 'vacct__field');
  const userHead = el('div', 'vacct__field-head');
  const userStatus = el('span', 'vacct__status', '3–20 حرفًا إنجليزيًا');
  userHead.append(el('span', 'vacct__label', 'اسم المستخدم'), userStatus);
  const userWrap = el('div', 'vacct__user');
  const username = el('input', 'vacct__input vacct__input--user');
  username.maxLength = 20;
  username.autocomplete = 'off';
  username.autocapitalize = 'none';
  username.spellcheck = false;
  username.dir = 'ltr';
  username.placeholder = 'username';
  userWrap.append(el('span', 'vacct__at', '@'), username);
  userField.append(userHead, userWrap);
  if (!isLocal) fieldsBox.append(userField);

  // ── الحماية الاختيارية بالإفصاح التدريجي (Progressive Disclosure) ──
  const secGroup = el('div', 'vacct__security');
  const secLabel = el('div', 'vacct__sec-title', 'حماية الحساب · اختياري');
  secGroup.append(secLabel);

  // 1) كلمة المرور (لحسابات الخادم فقط)
  const pwCard = el('div', 'vacct__sec-item');
  const pwToggleRow = el('label', 'vacct__sec-row');
  const pwCopy = el('div', 'vacct__sec-copy');
  pwCopy.append(
    el('strong', null, 'كلمة المرور'),
    el('small', null, 'تحمي ملكية الحساب والدخول من الأجهزة الجديدة'),
  );
  const pwCheck = el('input', 'switch-input');
  pwCheck.type = 'checkbox';
  pwCheck.setAttribute('role', 'switch');
  pwToggleRow.append(pwCopy, pwCheck);

  const pwDrawer = el('div', 'vacct__sec-drawer');
  pwDrawer.hidden = true;
  const pwInputWrap = el('div', 'vacct__pw-wrap');
  const pwInput = el('input', 'vacct__sec-input');
  pwInput.type = 'password';
  pwInput.dir = 'auto';
  pwInput.maxLength = 128;
  pwInput.autocomplete = 'new-password';
  pwInput.placeholder = '6 أحرف على الأقل';
  const pwReveal = el('button', 'vacct__pw-eye', 'إظهار');
  pwReveal.type = 'button';
  pwReveal.onclick = () => {
    const show = pwInput.type === 'password';
    pwInput.type = show ? 'text' : 'password';
    pwReveal.textContent = show ? 'إخفاء' : 'إظهار';
  };
  pwInputWrap.append(pwInput, pwReveal);
  pwDrawer.append(pwInputWrap);
  pwCard.append(pwToggleRow, pwDrawer);
  if (!isLocal) secGroup.append(pwCard);

  // 2) رمز PIN (لجميع الحسابات: سحابية ومحلية)
  const pinCard = el('div', 'vacct__sec-item');
  const pinToggleRow = el('label', 'vacct__sec-row');
  const pinCopy = el('div', 'vacct__sec-copy');
  pinCopy.append(
    el('strong', null, 'رمز PIN سريع'),
    el('small', null, 'قفل يومي خفيف بالأرقام عند فتح الحساب'),
  );
  const pinCheck = el('input', 'switch-input');
  pinCheck.type = 'checkbox';
  pinCheck.setAttribute('role', 'switch');
  pinToggleRow.append(pinCopy, pinCheck);

  const pinDrawer = el('div', 'vacct__sec-drawer');
  pinDrawer.hidden = true;
  const pinLenRow = el('div', 'vacct__pin-lens');
  const len4Btn = el('button', 'vacct__pin-len vacct__pin-len--on', '4 أرقام');
  len4Btn.type = 'button';
  const len6Btn = el('button', 'vacct__pin-len', '6 أرقام');
  len6Btn.type = 'button';
  pinLenRow.append(len4Btn, len6Btn);

  const pinInput = el('input', 'vacct__sec-input vacct__sec-input--pin');
  pinInput.type = 'password';
  pinInput.inputMode = 'numeric';
  pinInput.dir = 'ltr';
  pinInput.maxLength = 4;
  pinInput.placeholder = '••••';
  pinDrawer.append(pinLenRow, pinInput);
  pinCard.append(pinToggleRow, pinDrawer);
  secGroup.append(pinCard);

  const setPinLen = (len) => {
    pinDigits = len;
    pinInput.maxLength = len;
    pinInput.value = pinInput.value.slice(0, len);
    pinInput.placeholder = '•'.repeat(len);
    len4Btn.classList.toggle('vacct__pin-len--on', len === 4);
    len6Btn.classList.toggle('vacct__pin-len--on', len === 6);
    validate();
  };
  len4Btn.onclick = () => setPinLen(4);
  len6Btn.onclick = () => setPinLen(6);

  pwCheck.onchange = () => {
    wantPassword = pwCheck.checked;
    pwDrawer.hidden = !wantPassword;
    if (wantPassword) setTimeout(() => pwInput.focus?.(), 40);
    validate();
  };
  pinCheck.onchange = () => {
    wantPin = pinCheck.checked;
    pinDrawer.hidden = !wantPin;
    if (wantPin) setTimeout(() => pinInput.focus?.(), 40);
    validate();
  };
  pwInput.oninput = () => validate();
  pinInput.oninput = () => {
    const digitsOnly = pinInput.value.replace(/\D/g, '').slice(0, pinDigits);
    if (digitsOnly !== pinInput.value) pinInput.value = digitsOnly;
    validate();
  };

  const error = el('p', 'vacct__error');
  error.setAttribute('role', 'alert');
  const create = el('button', 'vacct__create', submitLabel);
  create.type = 'submit';

  panel.append(head, hero, fieldsBox, secGroup, error, create);
  root.append(panel);
  mount.append(root);
  requestAnimationFrame(() => root.classList.add('vacct--in'));
  setTimeout(() => name.focus?.(), 220);

  function paintFace() {
    const trimmed = name.value.trim();
    const firstChar = [...trimmed][0]?.toUpperCase() || '';
    if (avatarKind === 'photo' && photoUrl && photo) {
      face.style.background = `center / cover no-repeat url("${photoUrl}")`;
      faceContent.innerHTML = '';
      faceContent.hidden = true;
    } else if (avatarKind === 'portrait') {
      face.style.background = `center / cover no-repeat url("${PORTRAITS[portraitIdx]}")`;
      faceContent.innerHTML = '';
      faceContent.hidden = true;
    } else {
      const c = PRESETS[preset];
      face.style.background = `linear-gradient(150deg, ${c[0]}, ${c[1]})`;
      faceContent.hidden = false;
      if (firstChar) {
        faceContent.textContent = firstChar;
      } else {
        faceContent.innerHTML = USER_SILHOUETTE_SVG;
      }
    }
    portraitButtons.forEach((b, i) => b.setAttribute('aria-checked', String(avatarKind === 'portrait' && i === portraitIdx)));
    swatchButtons.forEach((b, i) => b.setAttribute('aria-checked', String(avatarKind === 'preset' && i === preset)));
  }

  function validate() {
    const okName = name.value.trim().length > 0;
    let okUser = true;
    if (!isLocal) {
      const u = username.value.trim().toLowerCase();
      if (!u) {
        okUser = false;
        userStatus.textContent = '3–20 حرفًا إنجليزيًا';
        userStatus.className = 'vacct__status';
      } else if (!USERNAME_RE.test(u)) {
        okUser = false;
        userStatus.textContent = u.length < 3 ? 'قصير (3 أحرف على الأقل)' : 'حروف إنجليزية وأرقام و _ . فقط';
        userStatus.className = 'vacct__status vacct__status--bad';
      } else if (takenSet.has(u)) {
        okUser = false;
        userStatus.textContent = 'مستخدم بالفعل في الخادم';
        userStatus.className = 'vacct__status vacct__status--bad';
      } else {
        okUser = true;
        userStatus.textContent = 'متاح ✓';
        userStatus.className = 'vacct__status vacct__status--ok';
      }
    }
    const okPw = !wantPassword || pwInput.value.length >= 6;
    const okPin = !wantPin || /^\d+$/.test(pinInput.value) && pinInput.value.length === pinDigits;
    const allOk = okName && okUser && okPw && okPin;
    create.disabled = busy || !allOk;
    return allOk;
  }

  const pick = () => file.click();
  face.onclick = pick;
  camBadge.onclick = pick;
  uploadPill.onclick = pick;
  file.onchange = () => {
    const f = file.files?.[0];
    if (!f) return;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photo = f;
    photoUrl = URL.createObjectURL(f);
    avatarKind = 'photo';
    paintFace();
  };
  name.oninput = () => {
    paintFace();
    validate();
  };
  username.oninput = () => {
    const clean = username.value.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_.]/g, '');
    if (clean !== username.value) username.value = clean;
    error.textContent = '';
    validate();
  };

  function dismiss() {
    closed = true;
    approvalVersion += 1;
    if (approvalTimer !== null) clearTimeout(approvalTimer);
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    root.classList.remove('vacct--in');
    setTimeout(() => root.remove(), 200);
  }
  close.onclick = () => {
    dismiss();
    onClose?.();
  };
  root.addEventListener('click', (e) => {
    if (e.target === root && !busy) {
      dismiss();
      onClose?.();
    }
  });

  async function showDeviceApproval() {
    approvalVersion += 1;
    const version = approvalVersion;
    if (approvalTimer !== null) clearTimeout(approvalTimer);

    const old = panel.querySelector('.vacct__approval');
    old?.remove();
    const approval = el('div', 'vacct__approval');
    approval.setAttribute('role', 'status');
    const approvalTitle = el('h3', 'vacct__approval-title', 'اعتماد الجهاز الجديد');
    const instructions = el(
      'p',
      'vacct__hint',
      'من جهاز سبق اعتماده داخل الخادم: الإعدادات ← الحسابات والخوادم ← اعتماد جوال جديد، وأدخل الرمز التالي.',
    );
    const codeEl = el('button', 'vacct__approval-code', 'جارٍ تجهيز الرمز…');
    codeEl.type = 'button';
    codeEl.setAttribute('aria-label', 'انسخ رمز اعتماد الجهاز');
    const status = el('p', 'vacct__hint', 'نطلب رمزًا لهذا الجهاز…');
    const retry = el('button', 'vacct__upload-pill', 'طلب رمز جديد');
    retry.type = 'button';
    retry.hidden = true;
    retry.onclick = () => void showDeviceApproval();
    approval.append(approvalTitle, instructions, codeEl, status, retry);
    panel.insertBefore(approval, error);
    create.textContent = 'ننتظر اعتماد الجهاز…';
    create.disabled = true;
    error.textContent = '';

    let request;
    try {
      request = await sync.requestDevice();
    } catch {
      if (closed || version !== approvalVersion) return;
      status.textContent = 'تعذّر تجهيز رمز الاعتماد. تأكد من الاتصال وحاول مجددًا.';
      retry.hidden = false;
      return;
    }
    if (closed || version !== approvalVersion) return;
    const { code, expiresAt } = request;
    codeEl.textContent = code;
    codeEl.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        status.textContent = 'تم نسخ الرمز ✓ بانتظار الاعتماد…';
      } catch {
        status.textContent = 'انسخ الرمز الظاهر وأدخله على جهاز معتمد.';
      }
    };
    status.textContent = 'بانتظار اعتماد الجهاز…';
    const poll = async () => {
      if (closed || version !== approvalVersion || !approval.isConnected) return;
      if (Date.now() >= expiresAt) {
        status.textContent = 'انتهت صلاحية الرمز. اطلب رمزًا جديدًا.';
        retry.hidden = false;
        return;
      }
      try {
        const { paired } = await sync.claimDevice();
        if (closed || version !== approvalVersion) return;
        if (paired) {
          status.textContent = 'تم اعتماد الجهاز ✓ نكمل إنشاء الحساب…';
          approval.remove();
          await submitCreate();
          return;
        }
      } catch {
        if (closed || version !== approvalVersion) return;
        status.textContent = 'بانتظار الموافقة أو عودة الاتصال…';
      }
      approvalTimer = setTimeout(poll, 4000);
    };
    approvalTimer = setTimeout(poll, 4000);
  }

  async function resolveAvatarForLocalOrBootstrap() {
    if (avatarKind === 'portrait') return PORTRAITS[portraitIdx];
    try {
      const blob = avatarKind === 'photo' && photo ? await photoBlob(photo) : await presetBlob(PRESETS[preset], name.value);
      if (!blob) return null;
      if (mode === 'local') {
        const stored = await putLocalMedia(blob);
        return stored.ref;
      }
      return await blobToDataUrl(blob);
    } catch {
      return null;
    }
  }

  async function submitCreate() {
    create.disabled = true;
    create.textContent = 'نجهّز حسابك…';
    error.textContent = '';

    // 1) وضع إنشاء الحساب المحلي المستقل (صفر شبكة)
    if (mode === 'local') {
      const avatarKey = await resolveAvatarForLocalOrBootstrap();
      const pinHash = wantPin ? await hashLocalPin(pinInput.value) : null;
      const res = createLocalAccount({
        displayName: name.value.trim(),
        avatarKey,
        color: PRESETS[preset][0],
        pinDigits: wantPin ? pinDigits : null,
        pinHash,
      });
      if (!res.ok) {
        busy = false;
        create.textContent = submitLabel;
        validate();
        error.textContent = res.error === 'local_account_limit_reached'
          ? 'وصلت للحد الأقصى: 10 حسابات محلية.'
          : 'تحقق من الاسم وحاول مجددًا.';
        return;
      }
      dismiss();
      await onCreated(res.account);
      return;
    }

    // 2) وضع إنشاء حساب المالك الأول أثناء معالج إنشاء الخادم
    if (mode === 'bootstrap-owner') {
      const avatarDataUrl = await resolveAvatarForLocalOrBootstrap();
      dismiss();
      await onCreated({
        displayName: name.value.trim(),
        username: username.value.trim().toLowerCase(),
        avatarKey: avatarKind === 'portrait' ? PORTRAITS[portraitIdx] : null,
        avatarBlobFactory: async () => (avatarKind === 'photo' && photo ? photoBlob(photo) : avatarKind === 'preset' ? presetBlob(PRESETS[preset], name.value) : null),
        avatarPreview: avatarDataUrl,
        password: wantPassword ? pwInput.value : null,
        pin: wantPin ? pinInput.value : null,
      });
      return;
    }

    // 3) وضع إنشاء حساب داخل خادم
    const cleanUser = username.value.trim().toLowerCase();
    const cleanName = name.value.trim();
    const chosenPortrait = avatarKind === 'portrait' ? PORTRAITS[portraitIdx] : null;
    const out = await sync
      .createAccount({
        username: cleanUser,
        displayName: cleanName,
        ...(chosenPortrait ? { avatarKey: chosenPortrait } : {}),
      })
      .catch(() => ({ ok: false, data: { error: 'network' } }));
    if (closed) return;
    if (!out.ok) {
      if (out.status === 401 && out.data?.error === 'unauthorized' && sync.requestDevice && sync.claimDevice) {
        await showDeviceApproval();
        return;
      }
      busy = false;
      create.textContent = submitLabel;
      const code = out.data?.error;
      if (code === 'username_taken') takenSet.add(cleanUser);
      validate();
      error.textContent =
        code === 'username_taken' ? 'اسم المستخدم مأخوذ في هذا الخادم. اختر اسمًا آخر.'
          : code === 'limit_reached' ? 'وصل الخادم للحد الأقصى: 10 حسابات.'
            : code === 'bad_username' ? 'اسم المستخدم غير صالح.'
              : code === 'network' ? 'لا يوجد اتصال بالخادم. حاول مرة ثانية.'
                : 'تعذّر إنشاء الحساب. حاول مرة ثانية.';
      return;
    }
    try {
      create.textContent = 'ندخلك…';
      const user = await sync.signIn(out.data.account.userId);
      if (closed) return;

      // رفع الصورة المخصصة أو التدرج (أما البورتريه الجاهز فقد حُفظ مساره المحلي النظيف مباشرة)
      if (avatarKind !== 'portrait') {
        try {
          const blob = avatarKind === 'photo' && photo ? await photoBlob(photo) : await presetBlob(PRESETS[preset], name.value);
          const url = (await sync.uploadMedia(blob)).url;
          sync.enqueue('profile.patch', { fields: { avatarKey: url } });
        } catch {
          // فشل رفع الصورة لا يمنع الدخول أبدًا
        }
      } else {
        sync.enqueue('profile.patch', { fields: { avatarKey: chosenPortrait } });
      }

      // تطبيق وسائل الحماية الاختيارية إن فعّلها المستخدم
      if (wantPassword && pwInput.value.length >= 6 && typeof sync.setPassword === 'function') {
        await sync.setPassword(pwInput.value).catch(() => {});
      }
      if (wantPin && pinInput.value.length === pinDigits && typeof sync.setPin === 'function') {
        await sync.setPin(pinInput.value).catch(() => {});
      }

      dismiss();
      await onCreated(user);
    } catch {
      if (closed) return;
      busy = false;
      create.textContent = submitLabel;
      validate();
      error.textContent = 'أُنشئ الحساب بنجاح، اختره الآن من الشاشة للدخول.';
    }
  }

  panel.onsubmit = async (e) => {
    e.preventDefault();
    if (!validate() || busy) return;
    busy = true;
    await submitCreate();
  };

  paintFace();
  validate();
  return { close: dismiss };
}

export { hashLocalPin };
