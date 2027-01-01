// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { pinPad } from '../../screens/pin-pad.js';

export function createAccountSecurity(ctx) {
  const { deps, el, sync, toast } = ctx;
  // live: me, scrollRestore, scrollRestoreCleanup

  // ───────────────────────── PIN وحذف الحساب ─────────────────────────

  /** ردّ الخادم بلغة لوحة PIN. */
  const padResult = (out) => {
    if (out.ok) return { ok: true };
    const error = out.data?.error ?? 'other';
    const message = error === 'bad_pin' ? 'الرمز أرقام فقط: 4 أو 6' : error === 'pin_wrong' ? 'رمز غير صحيح' : error === 'pin_locked' ? undefined : error === 'owner_password_required' ? 'اكتب كلمة مرورك أولًا ثم حاول' : 'تعذّر الحفظ. حاول من جديد';
    return { error, retryAt: out.data?.retryAt ?? null, message };
  };

  const pinFace = () => {
    const profile = sync.rows('profiles', (p) => p.user_id === ctx.me())[0];
    const name = profile?.display_name || sync.user?.displayName || '';
    return { avatar: profile?.avatar_key ?? null, initial: [...name][0] || '؟' };
  };

  // ‹2› stateful statements in between stay in shell.js
  /** الرمز الحالي أولًا (يُحسب من محاولات القفل كأي إدخال)، ثم الجديد. */
  function askCurrentPin(title, then) {
    pinPad({
      mode: 'enter',
      digits: sync.user?.pinDigits,
      title,
      subtitle: 'اكتب رمزك الحالي',
      ...pinFace(),
      submit: async (pin) => {
        try {
          await sync.unlock(pin);
          setTimeout(() => then(pin), 200);
          return { ok: true };
        } catch (error) {
          if (error?.code === 'pin_wrong' || error?.code === 'pin_locked') return { error: error.code, retryAt: error.retryAt };
          return { error: error?.status ? 'other' : 'network', message: 'تعذّر التحقق. حاول من جديد' };
        }
      },
    });
  }

  // ‹3› stateful statements in between stay in shell.js
  /**
   * «جارٍ حذف الحساب من السيرفر»: الحساب على الخادم PENDING_DELETE — لا شيء
   * مُسح بعد ولا اسمه تحرر. عشر ثوانٍ وزر تراجع يعيده ACTIVE فورًا؛ بعدها فقط
   * يبدأ المسح النهائي. ولو أُغلق التطبيق في المنتصف يكمله الخادم وحده.
   */
  function showDeleting(graceMs = 10_000) {
    const SECONDS = Math.max(1, Math.round(graceMs / 1000));
    const wrap = el('div', 'vdel');
    wrap.setAttribute('role', 'alertdialog');
    wrap.setAttribute('aria-modal', 'true');
    const box = el('div');
    const ring = el('div', 'vdel__ring');
    const count = el('div', 'vdel__count', String(SECONDS));
    const title = el('h2', 'vdel__title', 'جارٍ حذف الحساب من السيرفر');
    const text = el('p', 'vdel__text', 'يمكنك التراجع قبل أن ينتهي العدّ.');
    const undo = el('button', 'vdel__undo', 'تراجع');
    undo.type = 'button';
    box.append(ring, count, title, text, undo);
    wrap.append(box);
    document.body.append(wrap);
    const start = performance.now();
    let raf = 0;
    let done = false;
    const tick = () => {
      const left = Math.max(0, SECONDS * 1000 - (performance.now() - start));
      ring.style.setProperty('--p', String(left / (SECONDS * 1000)));
      count.textContent = String(Math.ceil(left / 1000));
      if (left <= 0) return void finish();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    async function finish() {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      undo.hidden = true;
      title.textContent = 'نحذف حسابك…';
      text.textContent = '';
      await sync.commitDeletion().catch(() => {});
      leave();
    }
    const leave = () => { wrap.remove(); deps.switchAccount(); };
    undo.onclick = async () => {
      if (done) return;
      cancelAnimationFrame(raf);
      undo.disabled = true;
      undo.textContent = 'نرجّع حسابك…';
      // قال «تراجع»: لا شيء بعدها يحذف حسابه من هذا الجهاز. كان خطأ شبكة واحد يذهب إلى الحذف النهائي وبقيت ثوانٍ من المهلة
      done = true;
      for (;;) {
        const out = await sync.restoreAccount().catch(() => ({ ok: false }));
        if (out.ok && out.data?.restored) { wrap.remove(); toast('رجع حسابك كما كان'); return; }
        // الخادم أجاب أن المهلة انتهت: لا شيء يُسترجع
        if (out.ok || (out.status >= 400 && out.status < 500 && out.status !== 408 && out.status !== 429)) break;
        // الخادم يقبل التراجع بعد العشر بهامش للشبكة، وهو من يقول انتهت
        const left = SECONDS * 1000 + 20_000 - (performance.now() - start);
        text.textContent = 'الاتصال متعثر، نعيد المحاولة…';
        if (left <= 0) {
          undo.disabled = false;
          undo.textContent = 'أعد المحاولة';
          text.textContent = 'لم نصل إلى الخادم. إن لم يصله التراجع قريبًا أكمل الحذف، فأعد المحاولة فور عودة الاتصال.';
          done = false;
          return;
        }
        await new Promise((r) => setTimeout(r, 900));
      }
      title.textContent = 'انتهت مهلة التراجع';
      text.textContent = 'حُذف الحساب قبل أن يصل طلب التراجع.';
      undo.hidden = true;
      setTimeout(leave, 2500);
    };
  }

  // ‹4› stateful statements in between stay in shell.js
  const MAIN_PAGES = ['home', 'library', 'discover', 'majlis'];

  // ‹5› stateful statements in between stay in shell.js
  // موضع التمرير لكل صفحة غادرها المستخدم إلى أخرى: الرجوع يعيده حيث كان (الصفحة نفسها باقية
  // في الذاكرة بعناصرها المحمّلة وفلاترها؛ كان showPage يصعد للأعلى دائمًا فيضيع المكان)
  const scrollOf = new Map();

  // ‹6› stateful statements in between stay in shell.js
  const HANDS = ['touchstart', 'pointerdown', 'wheel', 'keydown'];
  function restoreScroll(top) {
    ctx.scrollRestoreCleanup?.();
    const run = ++ctx.scrollRestore;
    window.scrollTo({ top, behavior: 'instant' });
    // صفحة تُرسم بعد الإظهار (المكتبة، الرئيسية): نعيد المحاولة حين يكتمل طولها، ما لم يلمس المستخدم
    let touched = false;
    const timers = [];
    const cleanup = () => {
      for (const type of HANDS) removeEventListener(type, stop, true);
      for (const timer of timers) if (typeof timer?.disconnect === 'function') timer.disconnect(); else clearTimeout(timer);
      if (ctx.scrollRestoreCleanup === cleanup) ctx.scrollRestoreCleanup = null;
    };
    const stop = () => { touched = true; cleanup(); };
    ctx.scrollRestoreCleanup = cleanup;
    // ضغطة الماوس والمفاتيح يد أيضًا: كانت الاستعادة تكمل بعدها على الكمبيوتر، فيُدخل القسم المختار من نصفه (1 يناير 2027)
    for (const type of HANDS) addEventListener(type, stop, { once: true, passive: true, capture: true });
    // NV2: الاستعادة حين يكتمل طول الصفحة لا بعد 400ms ثابتة: محتوى يصل متأخرًا (الشبكة، الصور) كان يتركك في الأعلى.
    // تتبع تغيّر الطول حتى تبلغ الموضع أو 3 ثوانٍ، وتتوقف فور لمسة أو عجلة من المستخدم
    // و`last`: الصفحة لن تطول أكثر. إن رجعت أقصر مما كانت (سطر اختفى) فأقرب موضع لها، لا حيث قصّها الطول الأول
    const settle = (last = false) => {
      if (run !== ctx.scrollRestore || touched) return cleanup();
      const goal = Math.min(top, Math.max(0, document.documentElement.scrollHeight - innerHeight));
      if (Math.abs(window.scrollY - goal) >= 2 && (last === true || goal >= top - 48)) window.scrollTo({ top: goal, behavior: 'instant' });
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(settle) : null;
    ro?.observe(document.documentElement);
    if (ro) timers.push({ disconnect: () => ro.disconnect() });
    for (const wait of [0, 120, 400, 1000, 3000]) timers.push(setTimeout(() => {
      settle(wait >= 1000);
      if (wait === 3000) cleanup();
    }, wait));
  }

  return { MAIN_PAGES, askCurrentPin, padResult, pinFace, restoreScroll, scrollOf, showDeleting };
}
