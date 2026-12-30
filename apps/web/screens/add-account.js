/**
 * VANTARA — حساب جديد: وجهك أولًا، ثم اسمك. صفحة واحدة لثلاث حالات: (1) حساب في خادم، (2) حساب على هذا الجهاز،
 * (3) حساب المالك حين ينشئ خادمه.
 *
 * - الوجه كبير ويتغير مع كل اختيار: صورة من الجهاز، أو وجه جاهز، أو حرفك على لون.
 * - اسم المستخدم يُقترح من الاسم، ويُفحص وأنت تكتب.
 * - الحماية اختيارية: الحقل لا يظهر إلا بعد تفعيلها.
 */

import { encodeStatic, prepareRoomAvatar, TARGETS } from '../v35/media-encode.js';
import { createLocalAccount } from '../lib/residency.js';
import { applySecrets } from '../lib/owner-setup.js';
import { putLocalMedia } from '../lib/local-media.js';
import { ICON, el, createGlow, openWindow, playEntrance, revealToggle, windowHead } from './entry-ui.js';
import { DUR, EASE, run } from '../v35/motion-system.js';

/** ألوان الحرف: خمسة تُميَّز من نظرة، وأولها الرمادي المحايد. */
const PRESETS = [
  ['#4d4d4d', '#1c1c1c'],
  ['#b5492f', '#4f1c10'],
  ['#c39334', '#543b0d'],
  ['#2f8571', '#0f332a'],
  ['#3a6cb4', '#122a50'],
];
const PRESET_NAMES = ['رمادي', 'طوبي', 'ذهبي', 'أخضر', 'أزرق'];

/** بورتريهات VANTARA المدمجة الجاهزة للاختيار بلمسة واحدة وبلا شبكة. */
const PORTRAITS = [
  '/avatars/meshal.webp',
  '/avatars/d7m.webp',
  '/avatars/man.webp',
];

const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

/** اقتراح اسم المستخدم من الاسم الظاهر: «سارة» ← sara. اقتراح يُعدَّل، لا قاعدة لفظ. */
const LATIN = { ا: 'a', أ: 'a', إ: 'i', آ: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'th', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', ة: 'a', و: 'w', ؤ: 'o', ي: 'y', ى: 'a', ئ: 'e', ء: '' };
export function suggestUsername(name, taken = new Set()) {
  const base = [...String(name ?? '').trim().toLowerCase()].map((c) => LATIN[c] ?? c).join('').replace(/\s+/g, '_').replace(/[^a-z0-9_.]/g, '').replace(/a{2,}/g, 'a').slice(0, 16);
  if (base.length < 2) return '';
  const seed = base.length < 3 ? `${base}_1` : base;
  if (!taken.has(seed)) return seed;
  for (let i = 2; i < 100; i += 1) if (!taken.has(`${seed}${i}`)) return `${seed}${i}`;
  return '';
}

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
 *   mode?: 'server' | 'member' | 'local' | 'bootstrap-owner',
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
  title = mode === 'local' ? 'حساب على هذا الجهاز' : mode === 'bootstrap-owner' ? 'حسابك في خادمك' : 'حساب جديد',
  submitLabel = mode === 'bootstrap-owner' ? 'التالي' : 'أنشئ حسابي',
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

  const w = openWindow({
    kind: 'page',
    label: title,
    mount,
    tag: 'form',
    canClose: () => !busy,
    onClose: () => { closed = true; if (photoUrl) URL.revokeObjectURL(photoUrl); onClose?.(); },
  });
  const { panel } = w;
  panel.noValidate = true;

  const head = windowHead(title, isLocal ? 'لا يحتاج خادمًا ولا إيميل. يبقى على هذا الجهاز.' : 'هكذا يراك أصحابك. تقدر تغيّره بعدين.', w.close);

  // ── وجهك: كبير، ويتغير مع كل اختيار ──
  const hero = el('div', 'vacct__hero');
  const glow = createGlow();
  const faceWrap = el('div', 'vacct__face-wrap');
  const face = el('button', 'vacct__face');
  face.type = 'button';
  face.setAttribute('aria-label', 'اختر صورة من جهازك');
  const faceContent = el('span', 'vacct__initial');
  face.append(faceContent);

  const camBadge = el('span', 'vacct__cam');
  camBadge.setAttribute('aria-hidden', 'true');
  camBadge.innerHTML = ICON.camera;
  faceWrap.append(glow.node, face, camBadge);

  const file = el('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.hidden = true;

  const pickerRow = el('div', 'vacct__swatches');
  pickerRow.setAttribute('role', 'radiogroup');
  pickerRow.setAttribute('aria-label', 'وجهك');

  const portraitButtons = PORTRAITS.map((src, idx) => {
    const b = el('button', 'vacct__swatch vacct__swatch--portrait');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', `وجه جاهز ${idx + 1}`);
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
    b.setAttribute('aria-label', `حرفك على ${PRESET_NAMES[idx]}`);
    b.onclick = () => {
      avatarKind = 'preset';
      preset = idx;
      photo = null;
      paintFace();
    };
    return b;
  });

  const uploadPill = el('button', 'vacct__swatch vacct__swatch--upload');
  uploadPill.type = 'button';
  uploadPill.setAttribute('aria-label', 'صورة من جهازي');
  uploadPill.innerHTML = ICON.camera;

  // سطر للصور وسطر لألوان الحرف: اختياران مختلفان
  pickerRow.append(uploadPill, ...portraitButtons, el('span', 'vacct__swatch-break'), ...swatchButtons);
  hero.append(faceWrap, file, pickerRow);

  // ── حقول الهوية الأساسية ──
  const fieldsBox = el('div', 'vacct__fields');

  const nameField = el('label', 'vacct__field');
  const nameHead = el('div', 'vacct__field-head');
  nameHead.append(el('span', 'vacct__label', 'اسمك'));
  const name = el('input', 'vacct__input');
  name.maxLength = 32;
  name.autocomplete = 'off';
  name.placeholder = 'الاسم الذي يعرفك به أصحابك';
  name.dir = 'auto';
  nameField.append(nameHead, name);
  fieldsBox.append(nameField);

  const userField = el('label', 'vacct__field');
  const userHead = el('div', 'vacct__field-head');
  const userStatus = el('span', 'vacct__status', 'بالإنجليزي');
  userHead.append(el('span', 'vacct__label', 'اسم المستخدم'), userStatus);
  const userWrap = el('div', 'vacct__user');
  const username = el('input', 'vacct__input vacct__input--user');
  username.maxLength = 20;
  username.autocomplete = 'off';
  username.autocapitalize = 'none';
  username.spellcheck = false;
  username.dir = 'ltr';
  username.placeholder = 'name';
  userWrap.append(el('span', 'vacct__at', '@'), username);
  userField.append(userHead, userWrap);
  if (!isLocal) fieldsBox.append(userField);

  // ── الحماية الاختيارية بالإفصاح التدريجي (Progressive Disclosure) ──
  const secGroup = el('div', 'vacct__security');
  const secLabel = el('div', 'vacct__sec-title', 'الحماية · اختيارية');
  secGroup.append(secLabel);

  // 1) كلمة المرور (لحسابات الخادم فقط)
  const pwCard = el('div', 'vacct__sec-item');
  const pwToggleRow = el('label', 'vacct__sec-row');
  const pwCopy = el('div', 'vacct__sec-copy');
  pwCopy.append(
    el('strong', null, 'كلمة المرور'),
    el('small', null, 'تُطلب مرة على كل جهاز جديد'),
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
  pwInputWrap.append(pwInput, revealToggle(pwInput));
  pwDrawer.append(pwInputWrap);
  pwCard.append(pwToggleRow, pwDrawer);
  if (!isLocal) secGroup.append(pwCard);

  // 2) رمز PIN (لجميع الحسابات: سحابية ومحلية)
  const pinCard = el('div', 'vacct__sec-item');
  const pinToggleRow = el('label', 'vacct__sec-row');
  const pinCopy = el('div', 'vacct__sec-copy');
  pinCopy.append(
    el('strong', null, 'رمز PIN'),
    el('small', null, 'أرقام تُطلب عند فتح التطبيق'),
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

  const foot = el('div', 'vacct__foot');
  foot.append(error, create);
  const form = el('div', 'vacct__main');
  form.append(fieldsBox, secGroup, foot);
  panel.append(head, hero, form);
  // لوحة المفاتيح على الجوال تغطي الوجوه قبل أن تُرى: التركيز وحده على الكمبيوتر
  if (globalThis.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches) setTimeout(() => name.focus?.(), DUR.exit);

  let painted = null;
  function paintFace() {
    const look = `${avatarKind}:${avatarKind === 'photo' ? photoUrl : avatarKind === 'portrait' ? portraitIdx : preset}`;
    if (painted !== null && painted !== look) run(face, [{ transform: 'scale(0.9)' }, { transform: 'none' }], { duration: DUR.enter, easing: EASE.spring });
    painted = look;
    glow.set(avatarKind === 'photo' ? photoUrl : avatarKind === 'portrait' ? PORTRAITS[portraitIdx] : null);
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
        faceContent.innerHTML = ICON.person;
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
        userStatus.textContent = 'بالإنجليزي';
        userStatus.className = 'vacct__status';
      } else if (!USERNAME_RE.test(u)) {
        okUser = false;
        userStatus.textContent = u.length < 3 ? '3 أحرف على الأقل' : 'حروف إنجليزية وأرقام و _ . فقط';
        userStatus.className = 'vacct__status vacct__status--bad';
      } else if (takenSet.has(u)) {
        okUser = false;
        userStatus.textContent = 'مأخوذ في هذا الخادم';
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
  let ownUsername = false;
  name.oninput = () => {
    paintFace();
    if (!isLocal && !ownUsername) username.value = suggestUsername(name.value, takenSet);
    validate();
  };
  username.oninput = () => {
    const clean = username.value.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_.]/g, '');
    if (clean !== username.value) username.value = clean;
    ownUsername = clean.length > 0;
    error.textContent = '';
    validate();
  };

  function dismiss() {
    closed = true;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    glow.set(null);
    w.dismiss();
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

  let goIn = null;
  /** الوجه الذي صنعه الآن هو من يدخل: يطير من هذه الصفحة إلى الرئيسية. */
  function goInside() {
    const look = avatarKind === 'portrait' ? { avatarKey: PORTRAITS[portraitIdx] } : avatarKind === 'photo' && photo ? { avatarKey: URL.createObjectURL(photo) } : { background: face.style.background };
    const moment = playEntrance(face, { ...look, name: name.value });
    if (look.avatarKey?.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(look.avatarKey), 20_000);
    dismiss();
    return moment;
  }

  async function submitCreate() {
    create.disabled = true;
    create.textContent = 'لحظة…';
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
          ? 'على هذا الجهاز 10 حسابات، وهو الحد.'
          : 'تحقق من الاسم وحاول مجددًا.';
        return;
      }
      const moment = goInside();
      try { await onCreated(res.account); } catch (error) { moment.cancel(); throw error; }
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
    // «member»: عضو قُبل للتو ينشئ حسابه الوحيد من هذا القبول؛ «server»: المالك ينشئ حسابًا
    const input = { username: cleanUser, displayName: cleanName, ...(chosenPortrait ? { avatarKey: chosenPortrait } : {}) };
    const out = await (mode === 'member' ? sync.createMemberAccount(input) : sync.createAccount(input))
      .catch(() => ({ ok: false, data: { error: 'network' } }));
    if (closed) return;
    if (!out.ok) {
      busy = false;
      create.textContent = submitLabel;
      const code = out.data?.error;
      if (code === 'username_taken') takenSet.add(cleanUser);
      validate();
      error.textContent =
        code === 'username_taken' ? 'اسم المستخدم مأخوذ في هذا الخادم. اختر اسمًا آخر.'
          : code === 'limit_reached' ? 'الخادم ممتلئ: 10 حسابات. اطلب من المالك أن يؤرشف حسابًا لا يُستعمل.'
            : code === 'account_allowance_used' ? 'أنشأت حسابك من قبل. ارجع واختر وجهك.'
            : code === 'owner_only' || code === 'unauthorized' || code === 'not_member'
              ? 'إنشاء الحسابات في هذا الخادم لمالكه فقط. للانضمام أرسل طلبًا من «الخوادم»، وبعد قبوله تنشئ حسابك بنفسك.'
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
      const failed = await applySecrets(sync, {
        password: wantPassword && pwInput.value.length >= 6 ? pwInput.value : null,
        pin: wantPin && pinInput.value.length === pinDigits ? pinInput.value : null,
      });
      if (failed.length) {
        // الحساب يعمل بلا الحماية التي اختارها: يعرف قبل أن يدخل، لا بعد أن يظنه محميًا
        goIn = async () => { dismiss(); await onCreated(user); };
        busy = false;
        create.disabled = false;
        create.textContent = 'متابعة';
        error.textContent = `أُنشئ حسابك، وتعذّر ضبط: ${failed.join('، ')}. اضبطها بعد الدخول من الإعدادات.`;
        return;
      }

      const moment = goInside();
      try { await onCreated(user); } catch (error) { moment.cancel(); throw error; }
    } catch {
      if (closed) return;
      busy = false;
      create.textContent = submitLabel;
      validate();
      error.textContent = 'أُنشئ حسابك. ارجع واختر وجهك لتدخل.';
    }
  }

  panel.onsubmit = async (e) => {
    e.preventDefault();
    if (goIn) return void await goIn();
    if (!validate() || busy) return;
    busy = true;
    await submitCreate();
  };

  paintFace();
  validate();
  return { close: dismiss };
}

export { hashLocalPin };
