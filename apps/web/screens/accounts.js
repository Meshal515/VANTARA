/**
 * VANTARA — شاشات الاختيار الأربع على صف الوجوه الواحد (`gate-carousel.js`):
 * 1) `screenAccounts` — حسابات الخادم الذي دخلته
 * 2) `screenServersGate` — الخوادم المحفوظة، وانتظار الموافقة
 * 3) `screenLocalAccountsGate` — حسابات هذا الجهاز
 * 4) `screenSavedAccountsGate` — «حساباتي»: من كل الخوادم ومن الجهاز
 */

import { rememberGateAccount, rememberedGateAccount } from '../lib/gate-policy.js';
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
import { DEVICE_BADGE_SVG, LOCK_SVG, el, mountGateCarousel } from './gate-carousel.js';
import { ICON, button, choiceRow, faceNode, initialOf, openWindow, revealToggle, windowHead } from './entry-ui.js';
import { DUR, EASE, run } from '../v35/motion-system.js';
import { countLabel } from '../v35/plural.js';
import { requestNumber } from '../lib/request-number.js';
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

/** تأكيد بخطوتين للإجراءات الحساسة: الأولى تشرح الأثر، والثانية تنفّذ. */
function openDoubleConfirmModal({
  title,
  summary,
  step1Label = 'متابعة',
  finalTitle = 'تأكيد نهائي',
  finalSummary,
  finalLabel = 'تأكيد نهائي',
  onConfirm,
}) {
  let step = 1;
  let guardTimer = 0;
  let running = false;
  const w = openWindow({ label: title, role: 'alertdialog', canClose: () => !running, onClose: () => clearTimeout(guardTimer) });

  const render = () => {
    clearTimeout(guardTimer);
    const cancelBtn = button('vacct__btn-ghost', step === 1 ? 'إلغاء' : 'تراجع', () => {
      if (step === 1) return w.cancel();
      step = 1;
      return render();
    });
    const goBtn = button(step === 1 ? 'vacct__btn-danger' : 'vacct__btn-danger vacct__btn-danger--final', step === 1 ? step1Label : finalLabel);
    if (step === 1) {
      goBtn.onclick = () => { step = 2; render(); };
    } else {
      // الزر في موضع ما قبله: لحظة قبل أن يقبل، فلا تنفّذ ضغطتان متلاحقتان
      goBtn.disabled = true;
      guardTimer = setTimeout(() => { goBtn.disabled = false; }, 450);
      goBtn.onclick = async () => {
        running = true;
        goBtn.disabled = true;
        cancelBtn.disabled = true;
        goBtn.textContent = 'لحظة…';
        try {
          await onConfirm?.();
        } finally {
          w.dismiss();
        }
      };
    }
    const actions = el('div', 'vacct__actions-row');
    actions.append(goBtn, cancelBtn);
    w.panel.replaceChildren(windowHead(step === 1 ? title : finalTitle, step === 1 ? summary : (finalSummary || summary)), actions);
    cancelBtn.focus?.({ preventScroll: true });
  };
  render();
}

function agoLabel(timestamp) {
  if (!timestamp) return 'لم يدخل بعد';
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return 'كان هنا قبل لحظات';
  if (minutes < 60) return `آخر ظهور قبل ${countLabel(minutes, 'minute')}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `آخر ظهور قبل ${countLabel(hours, 'hour')}`;
  return `آخر ظهور قبل ${countLabel(Math.floor(hours / 24), 'day')}`;
}

/** كيف يُفتح الحساب على جهاز جديد: يُعرف قبل الضغط لا بعده. */
const PROTECTION = { password: 'يطلب كلمة مروره', pin: 'يطلب رمزه' };

function statusLine(account) {
  if (account.archived) return 'مؤرشف · يرجع حين تدخله';
  if (account.newHere) return PROTECTION[account.protection] ?? 'يفتح مباشرة';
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

/**
 * كلمة مرور الحساب، مرة واحدة على كل جهاز جديد. من نسيها لا يقف هنا: «نسيتها» تفتح طرقه الحقيقية كلها،
 * وكل طريق يقول ما يحتاجه قبل أن يُضغط.
 */
function openPasswordDialog({ account, sync, carriedPin = null, onSuccess, onNeedPin, onCancel }) {
  let lockTimer = 0;
  let trustMode = false;
  const w = openWindow({
    label: `كلمة مرور ${account.displayName}`,
    tag: 'form',
    onClose: () => { clearInterval(lockTimer); onCancel?.(); },
  });
  w.panel.noValidate = true;
  const dismiss = () => { clearInterval(lockTimer); w.dismiss(); };

  const head = windowHead(account.displayName, 'اكتب كلمة مرور حسابك. مرة واحدة على هذا الجهاز.', w.close, faceNode({ avatarKey: account.avatarKey, name: account.displayName }, { className: 'vacct__user-av' }));
  const subtitle = head.querySelector('.vacct__subtitle');

  const field = el('label', 'vacct__field');
  const fieldLabel = el('span', 'vacct__label', 'كلمة المرور');
  const wrap = el('div', 'vacct__pw-field');
  const input = el('input', 'vacct__input');
  input.type = 'password';
  input.dir = 'ltr';
  input.autocomplete = 'current-password';
  const eye = revealToggle(input);
  wrap.append(input, eye);
  field.append(fieldLabel, wrap);

  const errorEl = el('p', 'vacct__error');
  errorEl.setAttribute('role', 'alert');
  const submit = el('button', 'vacct__create', 'ادخل');
  submit.type = 'submit';
  const forgot = button('vacct__text', 'نسيتها');

  const startLockCountdown = (retryAt) => {
    clearInterval(lockTimer);
    const update = () => {
      const secs = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      if (secs <= 0) {
        clearInterval(lockTimer);
        submit.disabled = false;
        submit.textContent = 'ادخل';
        errorEl.textContent = '';
        return;
      }
      submit.disabled = true;
      submit.textContent = `بعد ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      errorEl.textContent = 'محاولات كثيرة. انتظر حتى ينتهي العدّ.';
    };
    update();
    lockTimer = setInterval(update, 1000);
  };

  // الطرق الأخرى: لا خيار هنا لا يعمل على خادم اليوم
  const ways = el('div', 'vacct__ways');
  const setMode = (mode) => {
    clearInterval(lockTimer);
    trustMode = mode === 'code';
    const choosing = mode === 'ways';
    ways.hidden = !choosing;
    for (const node of [field, submit, errorEl]) node.hidden = choosing;
    submit.disabled = false;
    submit.textContent = 'ادخل';
    errorEl.textContent = '';
    input.value = '';
    input.type = trustMode ? 'text' : 'password';
    input.autocomplete = trustMode ? 'one-time-code' : 'current-password';
    input.placeholder = trustMode ? 'XXXXX-XXXXX' : '';
    eye.hidden = trustMode;
    fieldLabel.textContent = trustMode ? 'الرمز الذي أرسله صديقك' : 'كلمة المرور';
    subtitle.textContent = choosing
      ? 'اختر ما تملكه منها.'
      : trustMode ? 'يصدره لك عضو اخترته سابقًا في «الاسترداد عبر الموثوقين».' : 'اكتب كلمة مرور حسابك. مرة واحدة على هذا الجهاز.';
    forgot.textContent = mode === 'password' ? 'نسيتها' : 'تذكرتها، أكتب كلمة المرور';
    if (!choosing) input.focus?.();
  };
  forgot.onclick = () => setMode(ways.hidden && !trustMode ? 'ways' : 'password');
  ways.append(choiceRow(ICON.friend, 'رمز من صديق أثق به', 'عضو اخترته من قبل يصدر لك رمزًا لمرة واحدة', () => setMode('code')));
  const server = listSavedServers().find((s) => s.id === sync.serverId);
  if (server) {
    ways.append(choiceRow(ICON.key, 'أنا مالك هذا الخادم', 'ترجع برمز PIN، أو من حساب Cloudflare الذي أنشأته به', () => {
      dismiss();
      void openOwnerRecoveryFor(server, async () => onSuccess(await sync.signIn(account.userId)), onCancel);
    }));
  }
  ways.append(el('p', 'vacct__hint', 'ولا واحدة منها؟ بياناتك باقية في حسابك على جهازك الداخل، والدخول من هنا يحتاج كلمة المرور.'));

  w.panel.onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled || submit.hidden) return;
    const val = trustMode ? input.value.trim() : input.value;
    if (!val) {
      errorEl.textContent = trustMode ? 'اكتب الرمز أولًا.' : 'اكتب كلمة المرور أولًا.';
      input.focus?.();
      return;
    }
    submit.disabled = true;
    submit.textContent = 'نتحقق…';
    errorEl.textContent = '';
    try {
      const user = trustMode
        ? (await sync.recoverWithTrust({ username: account.username, code: val })).user
        : await sync.signIn(account.userId, carriedPin ? { password: val, pin: carriedPin } : { password: val });
      dismiss();
      await onSuccess(user);
    } catch (err) {
      submit.textContent = 'ادخل';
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
          ? 'محاولات كثيرة. انتظر قليلًا ثم حاول.'
          : err?.code === 'recovery_invalid'
            ? 'الرمز غير صحيح أو انتهى وقته.'
            : err?.code === 'not_member'
              ? NOT_MEMBER_YET
              : 'تعذّر الوصول إلى الخادم. تأكد من الاتصال وحاول من جديد.';
      input.select?.();
    }
  };

  w.panel.append(head, field, ways, errorEl, submit, forgot);
  setMode('password');
  setTimeout(() => input.focus?.(), 60);
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. شاشة حسابات الخادم الحالي («من يتابع؟»)
// ═════════════════════════════════════════════════════════════════════════════

/** نافذة استرجاع ملكية الخادم (تُحمّل عند الحاجة فقط): برهان الجهاز من مصدر الدخول نفسه لهذا الخادم. */
export async function openOwnerRecoveryFor(server, onRecovered, onClose = undefined) {
  const [{ openOwnerRecovery }, { deviceProofForServer }] = await Promise.all([
    import('./cloudflare-wizard.js'),
    import('../lib/sync.js'),
  ]);
  return openOwnerRecovery({
    server,
    deviceProof: ({ serverId, url }) => deviceProofForServer(serverId, url),
    onRecovered,
    onClose,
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
  alive = () => true,
}) {
  /** يعيد رسم الشاشة نفسها بعد أن دخل الجهاز الخادم. */
  function notInServer(server, reason) {
    let teardown = () => {};
    const reopen = async () => {
      teardown();
      teardown = (await screenAccounts({ sync, mount, onSignedIn, onLocal, onBack, onExitServer, activeSession, onResumeActive })) ?? (() => {});
    };
    teardown = mountGateCarousel({
      mount,
      question: server.name,
      place: true,
      items: [],
      emptyItem: server,
      emptyTitle: reason === 'membership_ended' ? 'مالك الخادم أنهى عضوية هذا الجهاز' : 'هذا الجهاز ليس داخل هذا الخادم',
      emptySubtitle: 'اطلب الانضمام، ثم اختر حسابك بعد القبول. حسابك وما على جهازك محفوظان.',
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

  /** خادم يرد سريعًا لا يُرى له انتظار؛ والبطيء يُقال إنه بطيء، ومعه باب إلى ما على الجهاز. */
  function openingScreen() {
    const saved = listSavedServers().find((s) => s.id === sync.serverId) ?? { name: 'الخادم' };
    let shown = null, over = false;
    const timers = [setTimeout(() => {
      if (over || !alive()) return;
      shown = mountGateCarousel({ mount, question: saved.name, place: true, items: [], emptyItem: saved, emptyTitle: 'نفتح الخادم…', emptySubtitle: 'لحظة ويظهر من فيه.', onBack, backLabel: 'الخوادم', activeSession, onResumeActive });
      shown.busy?.(true);
    }, 300), setTimeout(() => {
      if (over || !shown || !alive()) return;
      shown.message.textContent = 'الاتصال بطيء. ما زلنا ننتظر الخادم.';
      if (!onLocal) return;
      shown.enter.hidden = false;
      shown.enter.innerHTML = '<span>افتح ما على جهازي</span>';
      shown.enter.disabled = false;
      shown.enter.onclick = () => void onLocal();
    }, 6000)];
    return { done() {
      over = true;
      timers.forEach(clearTimeout);
      // الوجوه وصلت بعد أن رأى «نفتح الخادم…»: ما يحل محلها يظهر بتلاشٍ، لا يقفز مكانها
      if (shown) queueMicrotask(() => { const inner = document.querySelector('.gate .gate__inner'); if (inner) run(inner, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.page, easing: EASE.move, fill: 'backwards' }); });
      shown?.teardown?.();
      shown = null;
      return () => {};
    } };
  }

  // جلب القائمة أولًا؛ عند عدم الاتصال نعرض رسالة هادئة مع خيار محلي أو رجوع
  let accounts = [];
  // الخادم باسمه ووجهه أمامه ما دام لم يرد، ومعه الرجوع: كانت الشاشة تنتظر الشبكة قبل أن ترسم شيئًا، فعلى 4G بطيء يرى
  // جدار الأغلفة وحده بلا كلمة ولا زر (المالك، 31 ديسمبر 2026)
  const waiting = openingScreen();
  try {
    accounts = await sync.accounts();
    if (!alive()) return waiting.done();
  } catch (error) {
    if (!alive()) return waiting.done();
    waiting.done();
    if (onLocal && unreachable(error)) {
      void onLocal();
      return () => {};
    }
    // الخادم يعمل ولا يعرف هذا الجهاز (أُخرج، أو ضاع رمز عضويته): ليس انقطاعًا، وله بابان للرجوع
    const server = error?.message === 'http_401' ? listSavedServers().find((s) => s.id === sync.serverId) : null;
    if (server) return notInServer(server, error.code);
    const saved = listSavedServers().find((s) => s.id === sync.serverId) ?? null;
    let teardown = () => {};
    const fallback = mountGateCarousel({
      mount,
      question: saved?.name ?? 'الخادم',
      place: true,
      items: [],
      emptyItem: saved ?? { name: 'خادم' },
      emptyTitle: 'الخادم لا يرد الآن',
      emptySubtitle: 'حساباته محفوظة عنده. جرّب بعد قليل، أو افتح ما على جهازك.',
      onBack,
      activeSession,
      onResumeActive,
    });
    teardown = fallback.teardown;
    fallback.message.classList.add('gate__message--error');
    fallback.message.textContent = 'تعذّر الوصول إلى الخادم.';
    if (onLocal) {
      fallback.enter.hidden = false;
      fallback.enter.innerHTML = '<span>افتح ما على جهازي</span>';
      fallback.enter.onclick = () => void onLocal();
    }
    const again = button('gate__subbtn', 'حاول من جديد', async () => {
      again.disabled = true;
      again.textContent = 'نحاول…';
      teardown();
      teardown = (await screenAccounts({ sync, mount, onSignedIn, onLocal, onBack, onExitServer, activeSession, onResumeActive })) ?? (() => {});
    });
    fallback.message.after(again);
    return () => teardown();
  }

  // جهاز قُبل في الخادم ولم يدخل حسابًا بعد (قرار المالك، 5 ديسمبر 2026): «أنشئ حسابك» فوق، وتحته حسابات الخادم.
  // الحساب يُفتح بأقوى رمز عليه، وبلا رمز مباشرة. القائمة من الخادم مع نوع حماية كل حساب، والمؤرشف منها.
  const member = typeof sync.memberAccounts === 'function' ? await sync.memberAccounts().catch(() => null) : null;
  waiting.done();
  if (!alive()) return () => {};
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
      newHere: true,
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
        summary: 'ترجع إلى شاشة البداية. الخادم وحسابك يبقيان محفوظين على هذا الجهاز.',
        step1Label: 'اخرج',
        finalTitle: 'متأكد من الخروج؟',
        finalSummary: 'التطبيق لن يفتح هذا الخادم وحده في المرة القادمة، حتى تختاره أنت.',
        finalLabel: 'نعم، اخرج',
        onConfirm: () => onExitServer(),
      }),
    });
  }

  const here = listSavedServers().find((s) => s.id === sync.serverId) ?? null;
  const carousel = mountGateCarousel({
    mount,
    question: newcomer ? 'ادخل حسابك' : 'من يتابع؟',
    note: newcomer ? (canCreateOwn ? 'لك حساب هنا من جهاز آخر؟ اختر وجهك.' : 'اختر وجهك.') : '',
    context: here,
    ariaLabel: 'اختر حسابك',
    items: accounts,
    startAt,
    emptyTitle: 'لا أحد هنا بعد',
    emptySubtitle: 'أول حساب في هذا الخادم حسابك.',
    onEmptyPlus: openCreator,
    emptyActions: [{ label: 'أنشئ حسابك', run: openCreator }],
    onAdd: newcomer ? (canCreateOwn ? openCreator : null) : accounts.length < sync.accountsLimit ? openCreator : null,
    addLabel: newcomer ? 'أنشئ حسابي' : 'أضف حسابًا',
    addName: newcomer ? 'أنا جديد هنا' : 'حساب جديد',
    addNote: Number.isFinite(sync.accountsLimit) ? `${accounts.filter((a) => !a.archived).length} من ${sync.accountsLimit} مقاعد مشغولة` : '',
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
      ui.nameEl.textContent = account.displayName;
      ui.statusEl.textContent = statusLine(account);
      ui.statusEl.classList.toggle('gate__status--live', Boolean(account.active));
      ui.enter.disabled = busy;
      ui.enter.innerHTML = '<span>متابعة</span>';
      ui.enter.setAttribute('aria-label', `متابعة بحساب ${account.displayName}`);
      ui.message.classList.remove('gate__message--error');
      // معلومة لا قفل (قرار المالك، 5 ديسمبر 2026): الحساب نفسه يُفتح على جهازين معًا
      ui.message.textContent = account.active && account.userId !== remembered ? 'مستخدم الآن على جهاز آخر. يفتح على الجهازين معًا.' : '';
    },
    onChoose: (account) => chooseAccount(account),
  });

  // من قُبل للتو نوعان: من له حساب هنا (الوجوه أمامه)، ومن هو جديد. الثاني زره ظاهر تحت الأول وأهدأ منه: كان فوق
  // الوجوه وأبيض وحده، فظنه صاحب الحساب طريقه (تجربة المالك، 30 ديسمبر 2026)
  if (canCreateOwn && accounts.length) {
    carousel.message.after(button('gate__create', 'أنشئ حسابك', openCreator));
    // قال «أنا جديد هنا» قبل القبول: لا يُسأل مرتين
    if (here?.joinIntent === 'new') openCreator();
  }

  const setBusy = (on) => {
    busy = on;
    carousel.enter.disabled = on;
    carousel.busy(on);
  };

  async function openSignedIn(account, user) {
    authenticated = { accountId: account.userId, user };
    rememberGateAccount(account.userId);
    const moment = carousel.entrance();
    try {
      await onSignedIn(user);
    } catch {
      moment.cancel();
      setBusy(false);
      carousel.message.classList.add('gate__message--error');
      carousel.message.textContent = 'تم تسجيل الدخول، لكن تعذّر فتح الرئيسية. اضغط متابعة لإعادة المحاولة.';
      if (!carousel.gate.isConnected) mount(carousel.gate);
    }
  }

  async function chooseAccount(account) {
    if (!account || busy) return;
    setBusy(true);
    carousel.message.classList.remove('gate__message--error');
    carousel.message.textContent = '';
    if (authenticated?.accountId === account.userId && sync.signedIn && sync.user?.userId === account.userId && !sync.locked) {
      return openSignedIn(account, authenticated.user);
    }
    authenticated = null;
    if (account.pinDigits && !account.hasPassword) { carousel.busy(false); return askPin(account); }
    try {
      const user = await sync.signIn(account.userId);
      await openSignedIn(account, user);
    } catch (error) {
      failed(account, error);
    }
  }

  function failed(account, error, carriedPin = null) {
    setBusy(false);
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
        onCancel: () => setBusy(false),
      });
    }
    if (error?.code === 'pin_required') {
      account.pinDigits = error.digits ?? 4;
      return askPin(account);
    }
    carousel.message.classList.add('gate__message--error');
    if (error?.code === 'limit_reached') {
      carousel.message.textContent = 'الخادم ممتلئ (10 حسابات). اطلب من المالك أن يؤرشف حسابًا لا يُستعمل، ثم ادخل.';
      return;
    }
    if (error?.code === 'account_suspended') {
      carousel.message.textContent = 'المالك أوقف هذا الحساب. كلّمه يرجّعه.';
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
        const recover = button('gate__link', 'أنا مالك الخادم');
        recover.onclick = () => void openOwnerRecoveryFor(server, async () => {
          setBusy(true);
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
        ? 'لا اتصال بالخادم. تأكد من اتصالك وحاول من جديد.'
        : 'تعذّر الدخول. حاول مرة أخرى.';
  }

  function askPin(account) {
    let signed = null;
    let deferred = null;
    let lastPin = null;
    const pad = pinPad({
      mode: 'enter',
      digits: account.pinDigits,
      title: account.displayName,
      subtitle: 'اكتب رمز الحساب',
      avatar: account.avatarKey || null,
      initial: initialOf(account.displayName),
      from: carousel.faceOf(),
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
          if (networkFailure(error)) return { message: 'لا اتصال. حاول من جديد' };
          deferred = error;
          return { ok: true };
        }
      },
      onDone: async () => {
        if (deferred) return failed(account, deferred, lastPin);
        await openSignedIn(account, signed);
      },
      onCancel: () => setBusy(false),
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
  const w = openWindow({ label: `أعضاء ${server.name}` });
  const list = el('div', 'vacct__member-list');
  for (const m of members) {
    const row = el('div', 'vacct__member-row');
    const name = el('strong', null, m.displayName);
    name.dir = 'auto';
    row.append(faceNode({ avatarKey: m.avatarKey, name: m.displayName }), name);
    list.append(row);
  }
  w.panel.append(windowHead(`أعضاء ${server.name}`, countLabel(server.memberCount || members.length, 'member'), w.close), list);
  w.close.focus?.({ preventScroll: true });
}

function openServerAddChoice({ onJoinServer, onCreateServer }) {
  const w = openWindow({ label: 'إضافة خادم' });
  const go = (run) => () => { w.dismiss(); run?.(); };
  w.panel.append(
    windowHead('إضافة خادم', 'الخادم مكان يجمعك بأصحابك، وبحسابك على أجهزتك كلها.', w.close),
    choiceRow(ICON.link, 'ادخل خادمًا موجودًا', 'خادم صاحبك، أو خادمك أنت من جهاز ثانٍ. يحتاج رابطه', go(onJoinServer)),
    choiceRow(ICON.server, 'أنشئ خادمًا جديدًا', 'مجاني ولك وحدك، على حسابك في Cloudflare. يتسع لعشرة', go(onCreateServer)),
  );
}

/** رمز صديق على جهاز لم يقبله مالك الخادم بعد: الرمز باقٍ، والخطوة التالية واضحة. */
const NOT_MEMBER_YET = 'هذا الجهاز لم يدخل الخادم بعد. اطلب الانضمام، وبعد قبول المالك استعمل الرمز نفسه.';

/** ما حدث لطلب انضمام لم يُقبل، بكلام صاحبه. */
const REQUEST_OUTCOME = {
  REJECTED: 'لم يقبل مالك الخادم طلبك',
  EXPIRED: 'انتهت مهلة طلبك قبل أن يقرر المالك',
  CANCELLED: 'ألغيت طلبك',
};

/** شاشة الانتظار: ما الذي يحدث، وعند من، والرقم الذي يطابقه. */
function waitingCard(srv) {
  const card = el('div', 'gate__wait');
  const number = requestNumber(srv.requestId);
  if (number) {
    const box = el('div', 'gate__wait-number');
    box.append(el('small', null, 'رقم طلبك'), el('b', null, number));
    card.append(box);
  }
  const copy = el('p', 'gate__wait-text');
  copy.append('الخادم لك؟ اقبله من جهازك الداخل: ', el('b', null, 'الإعدادات'), ' ثم ', el('b', null, 'إدارة الخادم'), ' ثم ', el('b', null, 'طلبات الانضمام'), '. وإن كان لصاحبك فأخبره أنك أرسلت.');
  card.append(copy);
  return card;
}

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
  let act = null;
  let acting = false;

  const subActions = servers.length > 0
    ? [
        ...(onCancelPending
          ? [
              {
                label: 'إلغاء الطلب',
                run: (srv) => {
                  if (!srv || srv.membershipStatus !== 'PENDING') return;
                  openDoubleConfirmModal({
                    title: `إلغاء طلبك إلى «${srv.name}»؟`,
                    summary: 'يُسحب الطلب فلا يراه المالك.',
                    step1Label: 'ألغِ الطلب',
                    finalTitle: 'متأكد من الإلغاء؟',
                    finalSummary: 'يمكنك إرسال طلب جديد متى شئت بالرابط نفسه.',
                    finalLabel: 'نعم، ألغِ الطلب',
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
          label: 'إزالة من هذا الجهاز',
          danger: true,
          run: (srv) => {
            if (!srv) return;
            openDoubleConfirmModal({
              title: `إزالة «${srv.name}» من هذا الجهاز؟`,
              summary: 'يختفي من القائمة هنا فقط. الخادم نفسه وحسابات أعضائه لا يمسها شيء.',
              step1Label: 'أزله',
              finalTitle: 'متأكد من الإزالة؟',
              finalSummary: `«${srv.name}» يرجع إلى هنا برابطه متى أردت.`,
              finalLabel: 'نعم، أزله',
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
    place: true,
    ariaLabel: 'اختر الخادم',
    items: servers,
    startAt,
    emptyTitle: 'لا خادم على هذا الجهاز',
    emptySubtitle: 'الخادم مكان يجمعك بأصحابك، وبحسابك على أجهزتك كلها.',
    onEmptyPlus: triggerAdd,
    emptyActions: [
      { label: 'الانضمام لخادم', run: () => onJoinServer?.() },
      { label: 'إنشاء خادم', run: () => onCreateServer?.() },
    ],
    onAdd: canAddMore ? triggerAdd : null,
    addLabel: 'أضف خادمًا',
    addName: 'خادم آخر',
    addNote: 'ادخل خادمًا برابطه، أو أنشئ خادمك',
    onBack,
    backLabel: 'رجوع',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, srv) {
      if (srv.membershipStatus === 'PENDING') card.append(el('span', 'gate-card__pulse'));
      else if (srv.membershipStatus === 'ACTIVE' && srv.online !== false) card.append(el('span', 'gate-card__live'));
    },
    renderSelected(srv, ui) {
      const pending = srv.membershipStatus === 'PENDING';
      const ended = srv.membershipStatus === 'ENDED';
      const active = srv.membershipStatus === 'ACTIVE';
      const away = srv.stale || srv.online === false;
      ui.nameEl.textContent = srv.name;
      // طلب لم يُقبل غير عضوية انتهت: من رُفض طلبه لم يكن عضوًا قط
      ui.statusEl.textContent = pending
        ? 'طلبك عند مالك الخادم'
        : ended
          ? REQUEST_OUTCOME[srv.requestOutcome] ?? 'انتهت عضويتك في هذا الخادم'
          : srv.migratedToUrl
            ? 'انتقل هذا الخادم إلى عنوان جديد'
            : away ? 'لا يرد الآن · ما على جهازك يفتح' : srv.id === activeServerId ? 'أنت فيه الآن' : 'متصل';
      ui.statusEl.classList.toggle('gate__status--live', active && !away && !srv.migratedToUrl);

      ui.extraCaptionEl.replaceChildren();
      if (pending) ui.extraCaptionEl.append(waitingCard(srv));
      const preview = Array.isArray(srv.membersPreview) ? srv.membersPreview : [];
      const total = Number(srv.memberCount || preview.length) || 0;
      if (active && total > 0) {
        const strip = button('gate-members', undefined, () => openMembersPopover(srv));
        const stack = el('span', 'gate-members__stack');
        for (const m of preview.slice(0, 4)) stack.append(faceNode({ avatarKey: m.avatarKey, name: m.displayName }, { className: 'gate-members__mini' }));
        strip.append(stack, el('span', 'gate-members__count', countLabel(total, 'member')));
        if (preview.length) strip.setAttribute('aria-label', `عرض الأعضاء: ${countLabel(total, 'member')}`);
        else strip.disabled = true;
        ui.extraCaptionEl.append(strip);
      }
      if (srv.migratedToUrl && onFollowMigration && active) {
        ui.extraCaptionEl.append(button('gate__subbtn', 'ادخل القديم', () => onEnterServer?.(srv)));
      }

      const cancelBtn = ui.subBar.querySelector('button:not(.gate__subbtn--danger)');
      if (cancelBtn) cancelBtn.hidden = !pending;

      // زر أبيض واحد، وهو دائمًا الخطوة الممكنة الآن
      const [label, run] = pending
        ? ['تحقق من الموافقة', onCheckPending && (() => onCheckPending(srv))]
        : ended
          ? ['أرسل طلبًا جديدًا', onJoinServer && (() => onJoinServer(srv.url))]
          : srv.migratedToUrl && onFollowMigration
            ? ['انتقل إلى الخادم الجديد', () => onFollowMigration(srv)]
            : ['دخول الخادم', () => onEnterServer?.(srv)];
      act = run || null;
      ui.enter.disabled = !run;
      ui.enter.classList.toggle('gate__enter--locked', !run);
      ui.enter.replaceChildren(el('span', null, label));
      ui.enter.setAttribute('aria-label', `${label} · ${srv.name}`);
    },
    onChoose: async () => {
      if (!act || acting) return;
      acting = true;
      carousel.busy(true);
      carousel.enter.disabled = true;
      try { await act(); } finally {
        acting = false;
        if (carousel.gate.isConnected) { carousel.busy(false); carousel.enter.disabled = false; }
      }
    },
  });

  return carousel.teardown;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. شاشة الحسابات المحلية المستقلة (`screenLocalAccountsGate`)
// ═════════════════════════════════════════════════════════════════════════════

/** رمز حساب على الجهاز وحده: لا خادم يعرفه ولا أحد يرسل مفتاحًا، فلا نعد بما لا يوجد. */
export const LOCAL_PIN_LOST = 'هذا الحساب على جهازك وحده، ولا أحد غيرك يعرف رمزه، فلا طريق لاستعادته. عندك نسخة احتياطية؟ استعدها من شاشة البداية في حساب جديد، وترجع مكتبتك وتقدمك.';

/** لحظة الدخول ثم الدخول نفسه؛ إن فشل زال الستار وبقيت الشاشة. */
async function enterWith(carousel, run) {
  const moment = carousel.entrance();
  try { return await run(); } catch (error) { moment.cancel(); throw error; }
}

export function screenLocalAccountsGate({
  mount,
  activeLocalUserId = null,
  onSelectLocalAccount,
  onBack = null,
  onRefreshGate = null,
  create = false, // جاء ليُنشئ أول حساب: تُفتح صفحته فوقها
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
    note: locals.length ? 'حسابات هذا الجهاز' : '',
    emptyTitle: 'حسابك على هذا الجهاز',
    emptySubtitle: 'بلا خادم ولا تسجيل. مكتبتك وتقدمك هنا، ويمكنك الانضمام إلى خادم لاحقًا.',
    onEmptyPlus: openLocalCreator,
    emptyActions: [{ label: 'أنشئ حسابك', run: openLocalCreator }],
    onAdd: canAdd ? openLocalCreator : null,
    addLabel: 'أضف حسابًا',
    addName: 'حساب جديد',
    addNote: 'على هذا الجهاز وحده',
    onBack,
    backLabel: 'رجوع',
    activeSession,
    onResumeActive,
    decorateCard(card, acc) {
      if (acc.pinDigits) {
        const pin = el('span', 'gate-card__pin');
        pin.innerHTML = LOCK_SVG;
        card.append(pin);
      }
    },
    renderSelected(acc, ui) {
      ui.nameEl.textContent = acc.displayName;
      const current = acc.userId === activeLocalUserId;
      ui.statusEl.textContent = current ? 'حسابك المفتوح الآن' : acc.pinDigits ? 'يطلب رمزه' : 'على هذا الجهاز وحده';
      ui.enter.disabled = false;
      ui.enter.innerHTML = current && typeof onResumeActive === 'function' ? '<span>ارجع إلى حسابك</span>' : '<span>متابعة</span>';
    },
    onChoose: async (acc) => {
      if (!acc) return;
      if (acc.userId === activeLocalUserId && typeof onResumeActive === 'function') {
        await enterWith(carousel, () => onResumeActive());
        return;
      }
      if (acc.pinDigits && acc.pinHash) {
        const pad = pinPad({
          mode: 'enter',
          digits: acc.pinDigits,
          title: acc.displayName,
          subtitle: 'اكتب رمز الحساب',
          avatar: acc.avatarKey || null,
          initial: initialOf(acc.displayName),
          from: carousel.faceOf(),
          forgotNote: LOCAL_PIN_LOST,
          submit: (pin) => verifyLocalPinWithLockout(acc.userId, pin, acc.pinHash),
          onDone: () => void enterWith(carousel, () => onSelectLocalAccount?.(acc)),
        });
        return;
      }
      await enterWith(carousel, () => onSelectLocalAccount?.(acc));
    },
  });

  void onRefreshGate;
  if (create && !locals.length) openLocalCreator();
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
          title: `إزالة «${item.displayName}» من حساباتي؟`,
          summary: `يختفي من هذه القائمة فقط. الحساب نفسه باقٍ في «${item.serverName}».`,
          step1Label: 'أزله',
          finalTitle: 'متأكد من الإزالة؟',
          finalSummary: 'يرجع إلى القائمة وحده حين تدخله من خادمه.',
          finalLabel: 'نعم، أزله',
          onConfirm: () => {
            removeQuickAccount(item.serverId, item.userId);
            onRefreshGate?.();
          },
        });
      },
    },
  ];

  // لا حساب مفتوح الآن (رجع إلى التطبيق بعد خروج): يدخل بوجهه، ولا يُقال له «بدّل»
  const signedOut = !allItems.some((item) => item.isCurrent);
  const carousel = mountGateCarousel({
    mount,
    question: signedOut ? 'من يتابع؟' : 'حساباتي',
    ariaLabel: 'بدّل بين حساباتي',
    items: allItems,
    startAt,
    emptyTitle: 'لا حسابات محفوظة هنا',
    emptySubtitle: 'كل حساب تدخله من خادمه يُحفظ هنا، فتبدّل إليه بضغطة.',
    onEmptyPlus: onAddAccountToQuickSwitch,
    emptyActions: [{ label: 'أضف حسابًا', run: () => onAddAccountToQuickSwitch?.() }],
    onAdd: canAddMore ? onAddAccountToQuickSwitch : null,
    addLabel: 'أضف حسابًا',
    addName: 'حساب آخر',
    addNote: 'من خادم محفوظ أو جديد',
    onBack,
    backLabel: 'رجوع',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, item) {
      // أين هذا الحساب: خادمه (مربع) أو هذا الجهاز
      const badge = item.kind === 'local' ? el('span', 'gate-card__sub-badge gate-card__sub-badge--device') : faceNode({ avatarKey: item.serverAvatarKey, name: item.serverName || 'خ' }, { place: true, className: 'gate-card__sub-badge' });
      if (item.kind === 'local') badge.innerHTML = DEVICE_BADGE_SVG;
      card.append(badge);
    },
    renderSelected(item, ui) {
      ui.nameEl.textContent = item.displayName;
      const where = item.kind === 'local' ? 'على هذا الجهاز' : item.serverName;
      ui.statusEl.textContent = item.isCurrent
        ? `${where} · مفتوح الآن`
        : item.kind === 'cloud' && item.membershipStatus === 'ENDED' ? `${where} · انتهت العضوية` : where;
      ui.enter.disabled = item.kind === 'cloud' && item.membershipStatus === 'ENDED';
      ui.enter.innerHTML = `<span>${item.isCurrent ? 'ارجع إلى حسابك' : signedOut ? 'ادخل' : 'بدّل إليه'}</span>`;
      // زر «إزالة من القائمة» يظهر فقط للحسابات السحابية المضافة للاختصار (لا يحذف الحساب الحقيقي!)
      ui.subBar.hidden = item.kind !== 'cloud';
    },
    onChoose: async (item) => {
      if (!item) return;
      if (item.isCurrent && typeof onResumeActive === 'function') {
        await enterWith(carousel, () => onResumeActive());
        return;
      }
      if (item.kind === 'local') {
        if (item.pinDigits && item.pinHash) {
          const pad = pinPad({
            mode: 'enter',
            digits: item.pinDigits,
            title: item.displayName,
            subtitle: 'اكتب رمز الحساب',
            avatar: item.avatarKey || null,
            initial: initialOf(item.displayName),
            from: carousel.faceOf(),
            forgotNote: LOCAL_PIN_LOST,
            submit: (pin) => verifyLocalPinWithLockout(item.userId, pin, item.pinHash),
            onDone: () => void enterWith(carousel, () => onSelectLocalAccount?.(item)),
          });
          return;
        }
        await enterWith(carousel, () => onSelectLocalAccount?.(item));
      } else {
        // قد يحتاج رمزًا في خادمه: لا لحظة دخول قبل أن يُفتح فعلًا (app.js يأخذه إلى حسابات الخادم إن احتاج)
        carousel.busy(true);
        carousel.enter.disabled = true;
        try { await onSelectCloudAccount?.(item); } finally {
          if (carousel.gate.isConnected) { carousel.busy(false); carousel.enter.disabled = false; }
        }
      }
    },
  });

  return carousel.teardown;
}

export { addQuickAccount };
