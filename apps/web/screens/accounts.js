/**
 * VANTARA — واجهات «من يتابع؟» الأربع المبنية على المحرك المشترك الواحد (`gate-carousel.js`):
 * 1) `screenAccounts` — حسابات الخادم الحالي
 * 2) `screenServersGate` — اختيار الخوادم (مع Snapshot المحلي و +N للأعضاء)
 * 3) `screenLocalAccountsGate` — الحسابات المحلية المستقلة
 * 4) `screenSavedAccountsGate` — «تبديل بين حساباتي» (السحابية عبر الخوادم + المحلية برمز الجهاز)
 */

import { gateEntry, rememberGateAccount, rememberedGateAccount } from '../lib/gate-policy.js';
import {
  MAX_LOCAL_ACCOUNTS,
  MAX_QUICK_SWITCH_ACCOUNTS,
  MAX_SAVED_SERVERS,
  addQuickAccount,
  listLocalAccounts,
  listQuickAccounts,
  listSavedServers,
  removeQuickAccount,
  removeServerFromDevice,
} from '../lib/residency.js';
import { openAddAccount, verifyLocalPin } from './add-account.js';
import {
  DEVICE_BADGE_SVG,
  LOCK_SVG,
  el,
  mountGateCarousel,
} from './gate-carousel.js';
import { pinPad } from './pin-pad.js';

const localPinAttempts = new Map();

async function verifyLocalPinWithLockout(userId, pin, storedHash) {
  const now = Date.now();
  const state = localPinAttempts.get(userId) ?? { failed: 0, lockedUntil: 0 };
  if (state.lockedUntil > now) {
    return { error: 'pin_locked', retryAt: state.lockedUntil };
  }
  const ok = await verifyLocalPin(pin, storedHash);
  if (ok) {
    localPinAttempts.delete(userId);
    return { ok: true };
  }
  const nextFailed = state.failed + 1;
  const lockMs = nextFailed % 5 === 0 ? Math.min(15 * 60_000, 30_000 * 2 ** (Math.floor(nextFailed / 5) - 1)) : 0;
  const lockedUntil = lockMs > 0 ? now + lockMs : state.lockedUntil;
  localPinAttempts.set(userId, { failed: nextFailed, lockedUntil });
  return lockMs > 0 ? { error: 'pin_locked', retryAt: lockedUntil } : { error: 'pin_wrong' };
}

/** نافذة تأكيد مزدوج (خطوتان مستقلتان) للإجراءات الحساسة في بوابات Obsidian. */
function openDoubleConfirmModal({
  title,
  summary,
  step1Label = 'متابعة',
  finalTitle = 'تأكيد نهائي',
  finalSummary,
  finalLabel = 'تأكيد نهائي',
  onConfirm,
}) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'alertdialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  let step = 1;
  let guardTimer = 0;

  const closeModal = () => {
    clearTimeout(guardTimer);
    root.remove();
  };

  const render = () => {
    panel.replaceChildren();
    const stepPill = el('span', 'vacct__step-pill', step === 1 ? 'تأكيد 1 من 2' : 'تأكيد 2 من 2 · نهائي');
    const head = el('div', 'vacct__head');
    const ht = el('div', 'vacct__head-text');
    ht.append(
      el('h2', 'vacct__title', step === 1 ? title : finalTitle),
      el('p', 'vacct__subtitle', step === 1 ? summary : (finalSummary || summary)),
    );
    const x = el('button', 'vacct__close', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'إغلاق');
    x.onclick = closeModal;
    head.append(ht, x);

    const actions = el('div', 'vacct__actions-row');
    const cancelBtn = el('button', 'vacct__btn-ghost', step === 1 ? 'إلغاء' : 'تراجع');
    cancelBtn.type = 'button';
    cancelBtn.onclick = () => {
      if (step === 2) {
        step = 1;
        render();
      } else {
        closeModal();
      }
    };

    const goBtn = el('button', step === 1 ? 'vacct__btn-danger' : 'vacct__btn-danger vacct__btn-danger--final', step === 1 ? step1Label : finalLabel);
    goBtn.type = 'button';
    if (step === 1) {
      goBtn.onclick = () => {
        step = 2;
        render();
      };
      actions.append(cancelBtn, goBtn);
    } else {
      // حماية من الضغط المزدوج العابر على نفس الموضع
      goBtn.disabled = true;
      guardTimer = setTimeout(() => { goBtn.disabled = false; }, 450);
      goBtn.onclick = async () => {
        goBtn.disabled = true;
        cancelBtn.disabled = true;
        goBtn.textContent = 'جارٍ التنفيذ…';
        try {
          await onConfirm?.();
        } finally {
          closeModal();
        }
      };
      actions.append(cancelBtn, goBtn);
    }

    panel.append(stepPill, head, actions);
  };

  root.addEventListener('click', (e) => {
    if (e.target === root) closeModal();
  });
  root.append(panel);
  document.body.append(root);
  render();
}

function agoLabel(timestamp) {
  if (!timestamp) return 'لم يدخل بعد';
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return 'قبل لحظات';
  if (minutes < 60) return `آخر ظهور قبل ${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `آخر ظهور قبل ${hours} ساعة`;
  return `آخر ظهور قبل ${Math.floor(hours / 24)} يوم`;
}

function statusLine(account) {
  if (account.archived) return 'مؤرشف · يرجع حين تدخله';
  if (account.status === 'READING') return 'يقرأ الآن';
  if (account.status === 'ONLINE') return 'متصل الآن';
  if (account.status === 'IDLE') return 'خامل';
  return agoLabel(account.lastSeenAt);
}

function storageFailure(error) {
  return error?.code === 'device_storage_unavailable' || error?.code === 'session_storage_full' || error?.name === 'QuotaExceededError' || error?.name === 'SecurityError';
}

function networkFailure(error) {
  return error?.stage === 'session_transport' || error?.name === 'AbortError' || error?.name === 'TimeoutError';
}

export function unreachable(error, online = typeof navigator === 'undefined' ? true : navigator.onLine !== false) {
  if (!online) return true;
  return !/^http_\d+$/.test(String(error?.message ?? ''));
}

const EYE_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 12S6.2 5.8 12 5.8s9.2 6.2 9.2 6.2-3.4 6.2-9.2 6.2S2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.7"/></svg>';
const EYE_OFF_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 3.5l17 17"/><path d="M10.4 6.1A9.8 9.8 0 0 1 12 5.8c5.8 0 9.2 6.2 9.2 6.2a16.4 16.4 0 0 1-3.3 4.1"/><path d="M6.4 8A16.5 16.5 0 0 0 2.8 12s3.4 6.2 9.2 6.2c1.4 0 2.7-.3 3.9-.9"/></svg>';
const CHEVRON_RTL_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>';

/** نافذة كلمة المرور أو مفتاح استرداد VANTARA Trust مع صورة الحساب، عين الإظهار، وعداد القفل المؤقت. */
function openPasswordDialog({ account, sync, carriedPin = null, onSuccess, onNeedPin, onCancel }) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('form', 'vacct__panel');
  panel.noValidate = true;

  const head = el('div', 'vacct__head');
  const userHead = el('div', 'vacct__user-head');
  const av = el('div', 'vacct__user-av');
  if (account.avatarKey) {
    const img = el('img');
    img.src = account.avatarKey;
    img.alt = '';
    img.onerror = () => {
      img.remove();
      av.textContent = [...String(account.displayName || '؟')][0] || '؟';
    };
    av.append(img);
  } else {
    av.textContent = [...String(account.displayName || '؟')][0] || '؟';
  }
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', account.displayName),
    el('p', 'vacct__subtitle', 'أدخل كلمة مرور الحساب لتوثيق هذا الجهاز'),
  );
  userHead.append(av, headText);
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'إغلاق');
  head.append(userHead, close);

  const field = el('label', 'vacct__field');
  const fieldLabel = el('span', 'vacct__label', 'كلمة المرور');
  const pwWrap = el('div', 'vacct__pw-field');
  const input = el('input', 'vacct__input');
  input.type = 'password';
  input.dir = 'ltr';
  input.autocomplete = 'current-password';
  input.placeholder = '••••••••';
  const eyeBtn = el('button', 'vacct__pw-toggle');
  eyeBtn.type = 'button';
  eyeBtn.setAttribute('aria-label', 'إظهار أو إخفاء كلمة المرور');
  eyeBtn.innerHTML = EYE_SVG;
  eyeBtn.onclick = () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eyeBtn.innerHTML = show ? EYE_OFF_SVG : EYE_SVG;
  };
  pwWrap.append(input, eyeBtn);
  field.append(fieldLabel, pwWrap);

  let trustMode = false;
  let lockTimer = 0;
  const trustToggle = el('button', 'gate__subbtn', 'نسيت كلمة المرور؟ استرداد عبر عضو موثوق');
  trustToggle.type = 'button';

  const errorEl = el('p', 'vacct__error');
  const submit = el('button', 'vacct__create', 'متابعة');
  submit.type = 'submit';

  const dismiss = () => {
    clearInterval(lockTimer);
    root.remove();
  };
  const startLockCountdown = (retryAt) => {
    clearInterval(lockTimer);
    const update = () => {
      const secs = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      if (secs <= 0) {
        clearInterval(lockTimer);
        submit.disabled = false;
        errorEl.textContent = '';
        return;
      }
      submit.disabled = true;
      errorEl.textContent = `تم قفل المحاولات مؤقتًا. أعد المحاولة بعد ${secs} ثانية.`;
    };
    update();
    lockTimer = setInterval(update, 1000);
  };

  close.onclick = () => {
    dismiss();
    onCancel?.();
  };
  trustToggle.onclick = () => {
    trustMode = !trustMode;
    clearInterval(lockTimer);
    submit.disabled = false;
    errorEl.textContent = '';
    input.value = '';
    if (trustMode) {
      input.type = 'text';
      input.autocomplete = 'one-time-code';
      input.placeholder = 'XXXXX-XXXXX';
      eyeBtn.hidden = true;
      fieldLabel.textContent = 'رمز الاسترداد من عضو تثق به';
      trustToggle.textContent = 'العودة لإدخال كلمة المرور';
    } else {
      input.type = 'password';
      input.autocomplete = 'current-password';
      input.placeholder = '••••••••';
      eyeBtn.hidden = false;
      eyeBtn.innerHTML = EYE_SVG;
      fieldLabel.textContent = 'كلمة المرور';
      trustToggle.textContent = 'نسيت كلمة المرور؟ استرداد عبر عضو موثوق';
    }
    input.focus?.();
  };

  panel.onsubmit = async (e) => {
    e.preventDefault();
    const val = trustMode ? input.value.trim() : input.value;
    if (!val) {
      errorEl.textContent = trustMode ? 'أدخل رمز الاسترداد.' : 'أدخل كلمة المرور.';
      input.focus?.();
      return;
    }
    submit.disabled = true;
    submit.textContent = 'جارٍ التحقق…';
    errorEl.textContent = '';
    try {
      if (trustMode) {
        const res = await sync.recoverWithTrust({ username: account.username, code: val });
        dismiss();
        await onSuccess(res.user);
      } else {
        const creds = carriedPin ? { password: val, pin: carriedPin } : { password: val };
        const user = await sync.signIn(account.userId, creds);
        dismiss();
        await onSuccess(user);
      }
    } catch (err) {
      submit.textContent = 'متابعة';
      if (err?.code === 'pin_required') {
        dismiss();
        onNeedPin?.(err.digits ?? account.pinDigits ?? 4);
        return;
      }
      if ((err?.code === 'password_locked' || err?.code === 'recovery_locked') && err?.retryAt) {
        startLockCountdown(Number(err.retryAt));
        return;
      }
      submit.disabled = false;
      errorEl.textContent = err?.code === 'password_wrong'
        ? 'كلمة المرور غير صحيحة.'
        : err?.code === 'password_locked' || err?.code === 'recovery_locked'
          ? 'تم قفل المحاولات مؤقتًا. انتظر قليلًا.'
          : err?.code === 'recovery_invalid'
            ? 'رمز الاسترداد غير صحيح أو منتهي الصلاحية.'
            : err?.code === 'not_member'
              ? NOT_MEMBER_YET
              : 'تعذّر التحقق. تأكد من الاتصال وحاول مجددًا.';
    }
  };

  panel.append(head, field, trustToggle, errorEl, submit);
  root.append(panel);
  document.body.append(root);
  setTimeout(() => input.focus?.(), 60);
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. شاشة حسابات الخادم الحالي («من يتابع؟»)
// ═════════════════════════════════════════════════════════════════════════════

/** نافذة استرجاع ملكية الخادم (تُحمّل عند الحاجة فقط): برهان الجهاز من مصدر الدخول نفسه لهذا الخادم. */
export async function openOwnerRecoveryFor(server, onRecovered) {
  const [{ openOwnerRecovery }, { deviceProofForServer }] = await Promise.all([
    import('./cloudflare-wizard.js'),
    import('../lib/sync.js'),
  ]);
  return openOwnerRecovery({
    server,
    deviceProof: ({ serverId, url }) => deviceProofForServer(serverId, url),
    onRecovered,
  });
}

export async function screenAccounts({
  sync,
  mount,
  onSignedIn,
  onLocal = null,
  onBack = null,
  onExitServer = null,
  activeSession = null,
  onResumeActive = null,
}) {
  /** يعيد رسم الشاشة نفسها بعد أن دخل الجهاز الخادم. */
  function notInServer(server) {
    let teardown = () => {};
    const reopen = async () => {
      teardown();
      teardown = (await screenAccounts({ sync, mount, onSignedIn, onLocal, onBack, onExitServer, activeSession, onResumeActive })) ?? (() => {});
    };
    teardown = mountGateCarousel({
      mount,
      question: 'من يتابع؟',
      items: [],
      emptyTitle: 'هذا الجهاز ليس داخل هذا الخادم',
      emptySubtitle: 'اطلب الانضمام، وبعد قبول المالك ادخل حسابك. ما على جهازك محفوظ.',
      emptyActions: [
        {
          label: 'اطلب الانضمام',
          run: async () => {
            const { openJoinServer } = await import('./join-server.js');
            openJoinServer({ initialUrl: server.url, onJoinedActive: reopen, onSavedPending: () => onBack?.() });
          },
        },
        { label: 'أنا مالك الخادم', run: () => openOwnerRecoveryFor(server, reopen) },
      ],
      onBack,
      activeSession,
      onResumeActive,
    }).teardown;
    return () => teardown();
  }

  // جلب القائمة أولًا؛ عند عدم الاتصال نعرض رسالة هادئة مع خيار محلي أو رجوع
  let accounts = [];
  try {
    accounts = await sync.accounts();
  } catch (error) {
    if (onLocal && unreachable(error)) {
      void onLocal();
      return () => {};
    }
    // الخادم يعمل ولا يعرف هذا الجهاز (أُخرج، أو ضاع رمز عضويته): ليس انقطاعًا، وله بابان للرجوع
    const server = error?.message === 'http_401' ? listSavedServers().find((s) => s.id === sync.serverId) : null;
    if (server) return notInServer(server);
    const fallback = mountGateCarousel({
      mount,
      question: 'من يتابع؟',
      items: [],
      emptyTitle: 'تعذّر الوصول إلى الخادم',
      emptySubtitle: 'تحقّق من الاتصال بالإنترنت أو انتقل لوضعك المحلي.',
      onBack,
      activeSession,
      onResumeActive,
    });
    fallback.message.textContent = 'تعذّر الوصول إلى الخادم.';
    if (onLocal) {
      fallback.enter.hidden = false;
      fallback.enter.innerHTML = '<span>المتابعة محليًا</span>';
      fallback.enter.onclick = () => void onLocal();
    }
    return fallback.teardown;
  }

  // جهاز قُبل في الخادم ولم يدخل حسابًا بعد (قرار المالك، 5 ديسمبر 2026): «أنشئ حسابك» فوق، وتحته حسابات الخادم.
  // الحساب يُفتح بأقوى رمز عليه، وبلا رمز مباشرة. القائمة من الخادم مع نوع حماية كل حساب، والمؤرشف منها.
  const member = typeof sync.memberAccounts === 'function' ? await sync.memberAccounts().catch(() => null) : null;
  const newcomer = Boolean(member && !member.me?.userId);
  const canCreateOwn = newcomer && member.me.allowance > 0;
  if (newcomer) {
    accounts = member.accounts.map((a) => ({
      userId: a.userId,
      username: a.username,
      displayName: a.displayName,
      avatarKey: a.avatarKey ?? null,
      archived: Boolean(a.archived),
      hasPassword: a.protection === 'password',
      protection: a.protection ?? null,
    }));
  }

  const remembered = rememberedGateAccount();
  const startAt = Math.max(0, accounts.findIndex((a) => a.userId === remembered));
  let busy = false;
  let authenticated = null;

  const openCreator = () => {
    if (busy) return;
    openAddAccount({
      sync,
      mode: canCreateOwn ? 'member' : 'server',
      existingAccounts: accounts,
      onCreated: async (user) => {
        rememberGateAccount(user.userId);
        await onSignedIn(user);
      },
    });
  };

  const subActions = [];
  if (onExitServer) {
    subActions.push({
      label: 'الخروج من الخادم',
      run: () => openDoubleConfirmModal({
        title: 'الخروج من الخادم؟',
        summary: 'ستعود إلى شاشة الترحيب مع بقاء الخادم وحسابك واعتماد جهازك محفوظة على هذا الجهاز.',
        step1Label: 'متابعة الخروج',
        finalTitle: 'تأكيد الخروج من الخادم',
        finalSummary: 'لن يدخل التطبيق هذا الخادم تلقائيًا في الفتح القادم حتى تختاره مجددًا.',
        finalLabel: 'تأكيد الخروج',
        onConfirm: () => onExitServer(),
      }),
    });
  }

  const carousel = mountGateCarousel({
    mount,
    question: newcomer ? 'ادخل حسابك' : 'من يتابع؟',
    ariaLabel: 'اختر حسابك',
    items: accounts,
    startAt,
    emptyTitle: 'لا توجد حسابات بعد',
    emptySubtitle: 'اضغط على + لإنشاء أول حساب في هذا الخادم',
    onEmptyPlus: openCreator,
    onAdd: newcomer ? (canCreateOwn ? openCreator : null) : accounts.length < sync.accountsLimit ? openCreator : null,
    addLabel: 'إضافة حساب',
    onBack,
    backLabel: 'الخوادم',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, account) {
      if (account.active) card.append(el('span', 'gate-card__live'));
      if (account.pinDigits) {
        const pin = el('span', 'gate-card__pin');
        pin.innerHTML = LOCK_SVG;
        pin.setAttribute('aria-label', 'محمي برمز');
        card.append(pin);
      }
    },
    renderSelected(account, ui) {
      const { locked } = gateEntry(account, remembered);
      ui.nameEl.textContent = account.displayName;
      ui.statusEl.textContent = statusLine(account);
      ui.statusEl.classList.toggle('gate__status--live', Boolean(account.active));
      ui.enter.disabled = locked || busy;
      ui.enter.classList.toggle('gate__enter--locked', locked);
      ui.enter.innerHTML = locked
        ? `<span class="gate__enter-lock">${LOCK_SVG}</span><span>متابعة</span>`
        : '<span>متابعة</span>';
      ui.enter.setAttribute('aria-label', locked ? `حساب ${account.displayName} مستخدم الآن` : `متابعة بحساب ${account.displayName}`);
      ui.message.classList.remove('gate__message--error');
      ui.message.textContent = locked ? 'مستخدم الآن على جهاز آخر.' : '';
    },
    onChoose: (account) => chooseAccount(account),
  });

  if (canCreateOwn) {
    const create = el('button', 'gate__enter gate__create', 'أنشئ حسابك');
    create.type = 'button';
    create.onclick = openCreator;
    carousel.gate.querySelector('.gate__brand')?.after(create);
  }

  async function openSignedIn(account, user) {
    authenticated = { accountId: account.userId, user };
    rememberGateAccount(account.userId);
    try {
      await onSignedIn(user);
    } catch {
      busy = false;
      carousel.enter.disabled = false;
      carousel.message.classList.add('gate__message--error');
      carousel.message.textContent = 'تم تسجيل الدخول، لكن تعذّر فتح الرئيسية. اضغط متابعة لإعادة المحاولة.';
      if (!carousel.gate.isConnected) mount(carousel.gate);
    }
  }

  async function chooseAccount(account) {
    if (!account || busy || gateEntry(account, remembered).locked) return;
    busy = true;
    carousel.enter.disabled = true;
    carousel.message.classList.remove('gate__message--error');
    carousel.message.textContent = '';
    if (authenticated?.accountId === account.userId && sync.signedIn && sync.user?.userId === account.userId && !sync.locked) {
      return openSignedIn(account, authenticated.user);
    }
    authenticated = null;
    if (account.pinDigits && !account.hasPassword) return askPin(account);
    try {
      const user = await sync.signIn(account.userId);
      await openSignedIn(account, user);
    } catch (error) {
      failed(account, error);
    }
  }

  function failed(account, error, carriedPin = null) {
    busy = false;
    carousel.enter.disabled = false;
    if (error?.code === 'password_required') {
      busy = true;
      carousel.enter.disabled = true;
      return openPasswordDialog({
        account,
        sync,
        carriedPin,
        onSuccess: (user) => openSignedIn(account, user),
        onNeedPin: (digits) => {
          account.pinDigits = digits;
          askPin(account);
        },
        onCancel: () => {
          busy = false;
          carousel.enter.disabled = false;
        },
      });
    }
    if (error?.code === 'pin_required') {
      account.pinDigits = error.digits ?? 4;
      return askPin(account);
    }
    carousel.message.classList.add('gate__message--error');
    if (error?.code === 'limit_reached') {
      carousel.message.textContent = 'الخادم ممتلئ (10 حسابات نشطة). اطلب من المالك أرشفة حساب غير مستخدم ثم ادخل حسابك.';
      return;
    }
    if (error?.code === 'account_suspended') {
      carousel.message.textContent = 'هذا الحساب موقوف من المالك. كلّمه يرجّعه.';
      return;
    }
    if (error?.code === 'device_revoked') {
      carousel.message.textContent = 'صاحب هذا الحساب أخرج هذا الجهاز منه.';
      return;
    }
    if (error?.code === 'membership_ended') {
      carousel.message.textContent = 'مالك الخادم أنهى عضوية هذا الحساب.';
      return;
    }
    if (error?.code === 'account_deleted') {
      carousel.message.textContent = 'هذا الحساب حُذف من الخادم.';
      return;
    }
    if (error?.code === 'claim_required') {
      // خادم شخصي على نسخة أقدم من نموذج الانضمام الحالي
      carousel.message.textContent = 'هذا الخادم على نسخة قديمة لا تفتح الحساب بلا رمز. حدّث الخادم، أو ادخل حسابًا عليه كلمة مرور أو رمز.';
      return;
    }
    if (error?.code === 'device_untrusted') {
      // الخادم لا يعرف هذا الجهاز (انمسحت بيانات التطبيق، أو أخرجه المالك): ينضم من جديد ويفتح حسابه
      carousel.message.textContent = 'هذا الجهاز ليس داخل هذا الخادم. انضم له من «الخوادم»، وبعد القبول ادخل حسابك.';
      // مالك الخادم لا يقبل نفسه: يرجع بمفتاح Cloudflare الذي أنشأ به الخادم
      const server = listSavedServers().find((s) => s.id === sync.serverId);
      if (server) {
        const recover = el('button', 'gate__link', 'أنا مالك الخادم');
        recover.type = 'button';
        recover.onclick = () => void openOwnerRecoveryFor(server, async () => {
          busy = true;
          carousel.enter.disabled = true;
          try {
            await openSignedIn(account, await sync.signIn(account.userId));
          } catch (signError) {
            failed(account, signError);
          }
        });
        carousel.message.append(' ', recover);
      }
      return;
    }
    carousel.message.textContent = storageFailure(error)
      ? 'تعذّر حفظ الدخول في التخزين المحلي. بياناتك محفوظة؛ لا تمسح بيانات التطبيق.'
      : networkFailure(error)
        ? 'ما فيه اتصال بالخادم. تأكد من النت وحاول مرة ثانية.'
        : 'تعذّر الدخول. حاول مرة أخرى.';
  }

  function askPin(account) {
    let signed = null;
    let deferred = null;
    let lastPin = null;
    pinPad({
      mode: 'enter',
      digits: account.pinDigits,
      title: account.displayName,
      subtitle: 'اكتب رمز الحساب',
      avatar: account.avatarKey || null,
      initial: [...String(account.displayName || '؟')][0],
      submit: async (pin) => {
        lastPin = pin;
        try {
          signed = await sync.signIn(account.userId, { pin });
          return { ok: true };
        } catch (error) {
          if (error?.code === 'pin_wrong' || error?.code === 'pin_locked') return { error: error.code, retryAt: error.retryAt };
          if (storageFailure(error)) return { error: 'other', message: 'تعذّر حفظ الدخول في التخزين المحلي. بياناتك محفوظة.' };
          if (networkFailure(error)) return { error: 'network' };
          deferred = error;
          return { ok: true };
        }
      },
      forgotPassword: Boolean(account.hasPassword),
      forgot: async (key) => {
        try {
          // مفتاح المالك (VNTR) ورمز الصديق (XXXXX-XXXXX) لهما شكلهما؛ ما سواهما كلمة مرور الحساب
          if (account.hasPassword && !/^\s*vntr/i.test(key) && !/^[a-z2-9]{5}-[a-z2-9]{5}$/i.test(key)) {
            signed = await sync.signIn(account.userId, { forgotPin: true, password: key });
            return { ok: true };
          }
          if (typeof sync.recoverWithTrust === 'function' && key.includes('-') && key.replace(/-/g, '').length === 10) {
            const out = await sync.recoverWithTrust({ username: account.username, code: key });
            signed = out.user;
            return { ok: true };
          }
          signed = await sync.signIn(account.userId, { resetKey: key });
          return { ok: true };
        } catch (error) {
          if (error?.code === 'reset_key_wrong' || error?.code === 'recovery_invalid') {
            // استُعمل في محاولة انقطع ردّها: الرمز زال فعلًا فيدخل. وإن كان الرمز باقيًا فالمفتاح خاطئ
            signed = await sync.signIn(account.userId).catch(() => null);
            return signed ? { ok: true } : { message: 'المفتاح غير صحيح أو انتهى أو استُعمل' };
          }
          if (error?.code === 'password_wrong') return { message: 'كلمة المرور غير صحيحة' };
          if (error?.code === 'password_locked') return { message: 'محاولات كثيرة. انتظر قليلًا ثم حاول' };
          if (error?.code === 'not_member') return { message: NOT_MEMBER_YET };
          if (error?.code === 'account_suspended') return { message: 'هذا الحساب موقوف. كلّم المالك' };
          if (networkFailure(error)) return { message: 'ما فيه اتصال. حاول مرة ثانية' };
          deferred = error;
          return { ok: true };
        }
      },
      onDone: async () => {
        if (deferred) return failed(account, deferred, lastPin);
        await openSignedIn(account, signed);
      },
      onCancel: () => {
        busy = false;
        carousel.enter.disabled = false;
      },
    });
  }

  return () => {
    carousel.teardown();
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. واجهة اختيار الخوادم (`screenServersGate` — نفس محرك «من يتابع؟»)
// ═════════════════════════════════════════════════════════════════════════════

function openMembersPopover(server) {
  const members = Array.isArray(server?.membersPreview) ? server.membersPreview : [];
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', `أعضاء ${server.name}`),
    el('p', 'vacct__subtitle', `${server.memberCount || members.length} أعضاء مصرح بعرضهم`),
  );
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.onclick = () => root.remove();
  head.append(headText, close);

  const list = el('div', 'vacct__member-list');
  for (const m of members) {
    const row = el('div', 'vacct__member-row');
    const av = el('div', 'gate-members__mini');
    av.style.cssText = 'width:34px;height:34px;margin:0;flex:none';
    if (m.avatarKey) {
      const img = el('img');
      img.src = m.avatarKey;
      img.alt = '';
      img.onerror = () => {
        img.remove();
        av.textContent = [...String(m.displayName || '؟')][0] || '؟';
      };
      av.append(img);
    } else {
      av.textContent = [...String(m.displayName || '؟')][0] || '؟';
    }
    row.append(av, el('strong', null, m.displayName));
    list.append(row);
  }
  panel.append(head, list);
  root.append(panel);
  root.addEventListener('click', (e) => {
    if (e.target === root) root.remove();
  });
  document.body.append(root);
}

function openServerAddChoice({ onJoinServer, onCreateServer }) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', 'إضافة خادم'),
    el('p', 'vacct__subtitle', 'انضم إلى خادم صديقك أو أنشئ خادمك المجاني الخاص'),
  );
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'إغلاق');
  close.onclick = () => root.remove();
  head.append(headText, close);

  const makeChoice = (iconSvg, title, sub, onClick, accent = false) => {
    const b = el('button', 'vacct__choice');
    b.type = 'button';
    const ic = el('span', `vacct__choice-ic${accent ? ' vacct__choice-ic--accent' : ''}`);
    ic.innerHTML = iconSvg;
    const body = el('span', 'vacct__choice-body');
    body.append(el('strong', null, title), el('small', null, sub));
    const chev = el('span', 'vacct__choice-chev');
    chev.innerHTML = CHEVRON_RTL_SVG;
    b.append(ic, body, chev);
    b.onclick = () => {
      root.remove();
      onClick?.();
    };
    return b;
  };

  const JOIN_IC =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7.1-7.1l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7.1 7.1l1.2-1.2"/></svg>';
  const CREATE_IC =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4.5" width="16" height="6" rx="1.5"/><rect x="4" y="13.5" width="16" height="6" rx="1.5"/><path d="M8 7.5h.01M8 16.5h.01"/></svg>';

  const joinBtn = makeChoice(
    JOIN_IC,
    'الانضمام إلى خادم',
    'لصق رابط الدعوة أو مسح رمز QR',
    onJoinServer,
  );

  const createBtn = makeChoice(
    CREATE_IC,
    'إنشاء خادم جديد',
    'خادم شخصي مجاني على Cloudflare خطوة بخطوة',
    onCreateServer,
    true,
  );

  panel.append(head, createBtn, joinBtn);
  root.append(panel);
  root.addEventListener('click', (e) => {
    if (e.target === root) root.remove();
  });
  document.body.append(root);
}

/** رمز صديق على جهاز لم يقبله مالك الخادم بعد: الرمز باقٍ، والخطوة التالية واضحة. */
const NOT_MEMBER_YET = 'هذا الجهاز لم يدخل الخادم بعد. اطلب الانضمام، وبعد قبول المالك استعمل الرمز نفسه.';

/** ما حدث لطلب انضمام لم يُقبل، بكلام صاحبه. */
const REQUEST_OUTCOME = {
  REJECTED: { status: 'لم يقبل مالك الخادم طلبك', button: 'لم يُقبل الطلب' },
  EXPIRED: { status: 'انتهت مهلة طلبك قبل أن يقرر المالك', button: 'انتهت مهلة الطلب' },
};

export function screenServersGate({
  mount,
  activeServerId = null,
  onEnterServer,
  onJoinServer,
  onCreateServer,
  onCancelPending = null,
  onCheckPending = null,
  onFollowMigration = null,
  onBack = null,
  onRefreshGate = null,
  activeSession = null,
  onResumeActive = null,
}) {
  const servers = listSavedServers();
  const startAt = Math.max(0, servers.findIndex((s) => s.id === activeServerId));
  const canAddMore = servers.length < MAX_SAVED_SERVERS;
  const triggerAdd = () => openServerAddChoice({ onJoinServer, onCreateServer });

  const subActions = servers.length > 0
    ? [
        ...(onCancelPending
          ? [
              {
                label: 'إلغاء طلب الانضمام',
                run: (srv) => {
                  if (!srv || srv.membershipStatus !== 'PENDING') return;
                  openDoubleConfirmModal({
                    title: `إلغاء طلب الانضمام إلى «${srv.name}»؟`,
                    summary: 'سيُلغى طلب انضمامك المعلّق ويُزال هذا الخادم من قائمة الجهاز.',
                    step1Label: 'متابعة الإلغاء',
                    finalTitle: 'تأكيد إلغاء الطلب',
                    finalSummary: 'ستحتاج إلى رابط دعوة جديد إذا أردت التقديم مجددًا.',
                    finalLabel: 'إلغاء الطلب نهائيًا',
                    onConfirm: async () => {
                      await onCancelPending(srv);
                      onRefreshGate?.();
                    },
                  });
                },
              },
            ]
          : []),
        {
          label: 'إزالة الخادم من الجهاز',
          danger: true,
          run: (srv) => {
            if (!srv) return;
            openDoubleConfirmModal({
              title: `إزالة «${srv.name}» من هذا الجهاز؟`,
              summary: 'يزيل اختصار الخادم وجلسته من هذا الجهاز فقط دون حذف الخادم نفسه أو حسابات الأعضاء على Cloudflare.',
              step1Label: 'متابعة الإزالة',
              finalTitle: 'تأكيد إزالة الخادم من الجهاز',
              finalSummary: `لن يظهر «${srv.name}» في قائمة الخوادم حتى تعيد إضافته برابطه أو بدعوة.`,
              finalLabel: 'إزالة من الجهاز',
              onConfirm: () => {
                removeServerFromDevice(srv.id);
                onRefreshGate?.();
              },
            });
          },
        },
      ]
    : [];

  const carousel = mountGateCarousel({
    mount,
    question: 'الخوادم',
    ariaLabel: 'اختر الخادم',
    items: servers,
    startAt,
    emptyTitle: 'لا توجد خوادم محفوظة',
    emptySubtitle: 'انضم إلى خادم صديقك، أو أنشئ خادمك المجاني',
    onEmptyPlus: triggerAdd,
    emptyActions: [
      { label: 'الانضمام لخادم', run: () => onJoinServer?.() },
      { label: 'إنشاء خادم', run: () => onCreateServer?.() },
    ],
    onAdd: canAddMore ? triggerAdd : null,
    addLabel: 'إضافة خادم',
    onBack,
    backLabel: 'رجوع',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, srv) {
      if (srv.membershipStatus === 'ACTIVE' && srv.online !== false) {
        card.append(el('span', 'gate-card__live'));
      }
      if (srv.id === activeServerId) {
        card.append(el('span', 'gate-card__current-tag', 'النشط'));
      }
    },
    renderSelected(srv, ui) {
      ui.nameEl.textContent = srv.name;
      // طلب لم يُقبل غير عضوية انتهت: من رُفض طلبه لم يكن عضوًا قط
      const outcome = srv.membershipStatus === 'ENDED' ? REQUEST_OUTCOME[srv.requestOutcome] ?? null : null;
      const statusText =
        srv.membershipStatus === 'PENDING'
          ? 'بانتظار موافقة الخادم'
          : outcome
            ? outcome.status
          : srv.membershipStatus === 'ENDED'
            ? 'انتهت العضوية في هذا الخادم'
            : srv.migratedToUrl
              ? 'انتقل هذا الخادم إلى عنوان جديد'
              : srv.stale || srv.online === false
                ? 'محفوظ محليًا · بلا اتصال حاليًا'
                : 'متصل';
      ui.statusEl.textContent = statusText;
      ui.statusEl.classList.toggle('gate__status--live', srv.membershipStatus === 'ACTIVE' && srv.online !== false && !srv.migratedToUrl);

      // شريط مصغرات الأعضاء + إشعار ترحيل الخادم إن وُجد
      ui.extraCaptionEl.replaceChildren();
      if (srv.migratedToUrl && onFollowMigration) {
        const migBtn = el('button', 'gate__subbtn', 'الانتقال للخادم الجديد ←');
        migBtn.type = 'button';
        migBtn.style.marginBottom = '8px';
        migBtn.onclick = () => void onFollowMigration(srv);
        ui.extraCaptionEl.append(migBtn);
      }
      // طلب لم يُقبل أو عضوية انتهت: طلب جديد بالعنوان نفسه، والقرار للمالك من جديد
      if (srv.membershipStatus === 'ENDED' && onJoinServer) {
        const again = el('button', 'gate__subbtn', 'أرسل طلبًا جديدًا');
        again.type = 'button';
        again.onclick = () => onJoinServer(srv.url);
        ui.extraCaptionEl.append(again);
      }
      // الطلب المعلّق يُفحص عند الطلب: لا فحص دوري يستهلك قراءات الخادم
      if (srv.membershipStatus === 'PENDING' && onCheckPending) {
        const checkBtn = el('button', 'gate__subbtn', 'تحقق من الموافقة');
        checkBtn.type = 'button';
        checkBtn.onclick = async () => {
          if (checkBtn.disabled) return;
          checkBtn.disabled = true;
          checkBtn.textContent = 'نتحقق…';
          try { await onCheckPending(srv); } finally {
            if (checkBtn.isConnected) { checkBtn.disabled = false; checkBtn.textContent = 'تحقق من الموافقة'; }
          }
        };
        ui.extraCaptionEl.append(checkBtn);
      }
      const preview = Array.isArray(srv.membersPreview) ? srv.membersPreview : [];
      const total = Number(srv.memberCount || preview.length) || 0;
      if (srv.membershipStatus === 'ACTIVE' && (preview.length > 0 || total > 0)) {
        const strip = el('div', 'gate-members');
        const stack = el('div', 'gate-members__stack');
        for (const m of preview.slice(0, 2)) {
          const mini = el('span', 'gate-members__mini');
          if (m.avatarKey) {
            const img = el('img');
            img.src = m.avatarKey;
            img.alt = '';
            img.onerror = () => {
              img.remove();
              mini.textContent = [...String(m.displayName || '؟')][0] || '؟';
            };
            mini.append(img);
          } else {
            mini.textContent = [...String(m.displayName || '؟')][0] || '؟';
          }
          stack.append(mini);
        }
        const remaining = Math.max(0, total - Math.min(2, preview.length));
        if (remaining > 0) {
          const moreBtn = el('button', 'gate-members__more', `+${remaining}`);
          moreBtn.type = 'button';
          moreBtn.setAttribute('aria-label', `عرض كل الأعضاء (${total})`);
          moreBtn.onclick = () => openMembersPopover(srv);
          stack.append(moreBtn);
        }
        strip.append(stack, el('span', 'gate-members__count', `${total} أعضاء`));
        ui.extraCaptionEl.append(strip);
      }

      // إظهار زر «إلغاء طلب الانضمام» فقط للخوادم المعلّقة
      const cancelBtn = ui.subBar.querySelector('button:not(.gate__subbtn--danger)');
      if (cancelBtn) cancelBtn.hidden = srv.membershipStatus !== 'PENDING';

      const canEnter = srv.membershipStatus === 'ACTIVE';
      ui.enter.disabled = !canEnter;
      ui.enter.classList.toggle('gate__enter--locked', !canEnter);
      ui.enter.innerHTML = canEnter ? '<span>دخول الخادم</span>' : `<span>${srv.membershipStatus === 'PENDING' ? 'بانتظار الموافقة' : outcome ? outcome.button : 'انتهت العضوية'}</span>`;
    },
    onChoose: (srv) => {
      if (srv?.membershipStatus === 'ACTIVE') onEnterServer?.(srv);
    },
  });

  return carousel.teardown;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. شاشة الحسابات المحلية المستقلة (`screenLocalAccountsGate`)
// ═════════════════════════════════════════════════════════════════════════════

export function screenLocalAccountsGate({
  mount,
  activeLocalUserId = null,
  onSelectLocalAccount,
  onBack = null,
  onRefreshGate = null,
  activeSession = null,
  onResumeActive = null,
}) {
  const locals = listLocalAccounts();
  const startAt = Math.max(0, locals.findIndex((a) => a.userId === activeLocalUserId));
  const canAdd = locals.length < MAX_LOCAL_ACCOUNTS;

  const openLocalCreator = () => {
    openAddAccount({
      mode: 'local',
      onCreated: async (account) => {
        await onSelectLocalAccount?.(account);
      },
    });
  };

  const carousel = mountGateCarousel({
    mount,
    question: 'من يتابع؟',
    ariaLabel: 'اختر حسابك المحلي',
    items: locals,
    startAt,
    emptyTitle: 'لا توجد حسابات محلية بعد',
    emptySubtitle: 'اضغط على + لإنشاء حساب محلي مستقل على جهازك',
    onEmptyPlus: openLocalCreator,
    onAdd: canAdd ? openLocalCreator : null,
    addLabel: 'إضافة حساب محلي',
    onBack,
    backLabel: 'رجوع',
    activeSession,
    onResumeActive,
    decorateCard(card, acc) {
      if (acc.userId === activeLocalUserId) {
        card.append(el('span', 'gate-card__current-tag', 'الحالي'));
      }
      if (acc.pinDigits) {
        const pin = el('span', 'gate-card__pin');
        pin.innerHTML = LOCK_SVG;
        card.append(pin);
      }
    },
    renderSelected(acc, ui) {
      ui.nameEl.textContent = acc.displayName;
      ui.statusEl.textContent = 'محليًا · على هذا الجهاز';
      ui.enter.disabled = false;
      ui.enter.innerHTML = acc.userId === activeLocalUserId ? '<span>متابعة الحساب النشط</span>' : '<span>متابعة</span>';
    },
    onChoose: async (acc) => {
      if (!acc) return;
      if (acc.userId === activeLocalUserId && typeof onResumeActive === 'function') {
        await onResumeActive();
        return;
      }
      if (acc.pinDigits && acc.pinHash) {
        pinPad({
          mode: 'enter',
          digits: acc.pinDigits,
          title: acc.displayName,
          subtitle: 'اكتب رمز الحساب المحلي',
          avatar: acc.avatarKey || null,
          initial: [...String(acc.displayName || '؟')][0],
          submit: (pin) => verifyLocalPinWithLockout(acc.userId, pin, acc.pinHash),
          onDone: () => void onSelectLocalAccount?.(acc),
        });
        return;
      }
      await onSelectLocalAccount?.(acc);
    },
  });

  void onRefreshGate;
  return carousel.teardown;
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. «تبديل بين حساباتي» (`screenSavedAccountsGate` — السحابية + المحلية في «من يتابع؟»)
// ═════════════════════════════════════════════════════════════════════════════

export function screenSavedAccountsGate({
  mount,
  activeServerId = null,
  activeUserId = null,
  onSelectCloudAccount,
  onSelectLocalAccount,
  onAddAccountToQuickSwitch = null,
  onBack = null,
  onRefreshGate = null,
  activeSession = null,
  onResumeActive = null,
}) {
  const cloudItems = listQuickAccounts().map((acc) => ({
    ...acc,
    kind: 'cloud',
    isCurrent: acc.serverId === activeServerId && acc.userId === activeUserId,
  }));
  const localItems = listLocalAccounts().map((acc) => ({
    ...acc,
    kind: 'local',
    serverName: 'محليًا',
    isCurrent: !activeServerId && acc.userId === activeUserId,
  }));
  const allItems = [...cloudItems, ...localItems];
  const startAt = Math.max(0, allItems.findIndex((x) => x.isCurrent));
  const canAddMore = cloudItems.length < MAX_QUICK_SWITCH_ACCOUNTS || localItems.length < MAX_LOCAL_ACCOUNTS;

  const subActions = [
    {
      label: 'إزالة من القائمة',
      run: (item) => {
        if (!item || item.kind !== 'cloud') return;
        openDoubleConfirmModal({
          title: `إزالة «${item.displayName}» من التبديل السريع؟`,
          summary: 'يزيل هذا الاختصار من قائمة «حساباتي» فقط ولا يحذف الحساب الحقيقي على الخادم.',
          step1Label: 'متابعة الإزالة',
          finalTitle: 'تأكيد إزالة الاختصار',
          finalSummary: 'يمكنك إعادة إضافته متى شئت من الإعدادات ← الحسابات والخوادم.',
          finalLabel: 'إزالة الاختصار',
          onConfirm: () => {
            removeQuickAccount(item.serverId, item.userId);
            onRefreshGate?.();
          },
        });
      },
    },
  ];

  const carousel = mountGateCarousel({
    mount,
    question: 'حساباتي',
    ariaLabel: 'تبديل بين حساباتي',
    items: allItems,
    startAt,
    emptyTitle: 'لا توجد حسابات محفوظة للتبديل السريع',
    emptySubtitle: 'اضغط على + لإضافة حساب من خوادمك أو إنشاء حساب محلي',
    onEmptyPlus: onAddAccountToQuickSwitch,
    onAdd: canAddMore ? onAddAccountToQuickSwitch : null,
    addLabel: 'إضافة حساب للتبديل السريع',
    onBack,
    backLabel: 'رجوع',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, item) {
      if (item.isCurrent) {
        card.append(el('span', 'gate-card__current-tag', 'الحالي'));
      }
      // شارة صغيرة متناسقة: أفاتار الخادم للحساب السحابي، أو رمز الجهاز للحساب المحلي!
      const subBadge = el('span', 'gate-card__sub-badge');
      if (item.kind === 'local') {
        subBadge.innerHTML = DEVICE_BADGE_SVG;
        subBadge.title = 'حساب محلي';
      } else if (item.serverAvatarKey) {
        const img = el('img');
        img.src = item.serverAvatarKey;
        img.alt = item.serverName || '';
        img.onerror = () => {
          img.remove();
          subBadge.textContent = [...String(item.serverName || 'خ')][0] || 'خ';
        };
        subBadge.append(img);
      } else {
        subBadge.textContent = [...String(item.serverName || 'خ')][0] || 'خ';
      }
      card.append(subBadge);
    },
    renderSelected(item, ui) {
      ui.nameEl.textContent = item.displayName;
      ui.statusEl.textContent = item.kind === 'local'
        ? 'محليًا'
        : item.membershipStatus === 'ENDED'
          ? `${item.serverName} · انتهت العضوية`
          : item.serverName;
      ui.enter.disabled = item.kind === 'cloud' && item.membershipStatus === 'ENDED';
      ui.enter.innerHTML = item.isCurrent ? '<span>متابعة الحساب النشط</span>' : '<span>التبديل لهذا الحساب</span>';
      // زر «إزالة من القائمة» يظهر فقط للحسابات السحابية المضافة للاختصار (لا يحذف الحساب الحقيقي!)
      ui.subBar.hidden = item.kind !== 'cloud';
    },
    onChoose: async (item) => {
      if (!item) return;
      if (item.isCurrent && typeof onResumeActive === 'function') {
        await onResumeActive();
        return;
      }
      if (item.kind === 'local') {
        if (item.pinDigits && item.pinHash) {
          pinPad({
            mode: 'enter',
            digits: item.pinDigits,
            title: item.displayName,
            subtitle: 'اكتب رمز الحساب المحلي',
            avatar: item.avatarKey || null,
            initial: [...String(item.displayName || '؟')][0],
            submit: (pin) => verifyLocalPinWithLockout(item.userId, pin, item.pinHash),
            onDone: () => void onSelectLocalAccount?.(item),
          });
          return;
        }
        await onSelectLocalAccount?.(item);
      } else {
        await onSelectCloudAccount?.(item);
      }
    },
  });

  return carousel.teardown;
}

export { addQuickAccount };
