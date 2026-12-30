// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { getAddonRuntime } from '../../addons/runtime.js';
import { glyph } from '../icons.js';
import engine from '../../lib/extension-engine.js';
import { countLabel } from '../plural.js';
import { repositories as animeRepositories } from '../../lib/anime-engine.js';
import { canManageDangerZone } from '../../lib/identity.js';
import { currentPlatform } from '../../lib/capabilities.js';
import { collectPassport, encryptPassport, fileName as backupFileName, serialize as serializeBackup, summary as backupSummary } from '../../lib/backup.js';
import { describeSave, savePassportFile, sharePassportFile } from '../../lib/passport-file.js';
import { resolveServerMediaUrl } from '../../lib/residency.js';
import { collectExtensions } from '../../lib/extensions-transfer.js';
import { serverFetch } from '../../lib/server-api.js';
import { manageError, settle, timeLeft } from './server-manage.js';

export function createOwnerPanel(ctx) {
  const { deps, doubleConfirm, el, iAmOwner, openAddons, paintRail, renderSettings, showPage, sync, timeAgo, toast, unreadNotifications } = ctx;
  // live: closeSheet, currentPage, openSheet, root, state

  // ───────────────────────── لوحة المالك ─────────────────────────
  // الحسابات وأجهزتها ومفاتيح استعادة الـPIN والإيقاف وإنهاء العضوية والحذف.
  const ago = (ms) => (ms ? timeAgo(ms) : 'ما دخل بعد');

  function adminFace(a, size = 44) {
    const face = el('span', 'vs-admin-face');
    if (size !== 44) face.style.setProperty('--sz', `${size}px`);
    if (a.avatarKey) {
      const img = el('img');
      img.src = resolveServerMediaUrl(a.avatarKey, sync.baseUrl) || a.avatarKey;
      img.alt = '';
      img.onerror = () => {
        img.remove();
        face.textContent = [...String(a.displayName || '؟')][0];
      };
      face.append(img);
    } else face.textContent = [...String(a.displayName || '؟')][0];
    return face;
  }

  const MEMBER_LIMIT = 10;
  /** يشغل مقعدًا من العشرة كما يعدّها الخادم (accounts.ts: SEAT_SQL). */
  const takesSeat = (a) => a.lifecycle === 'ACTIVE' || (a.lifecycle === 'PENDING_DELETE' && !a.archivedAt);

  function adminStatus(a) {
    if (a.owner) return 'مالك الخادم';
    if (a.lifecycle === 'PENDING_DELETE') return a.purgeAfter ? `يُحذف بعد ${timeLeft(a.purgeAfter)}` : 'يُحذف قريبًا';
    if (a.lifecycle === 'ARCHIVED') return 'مؤرشف · خارج حد العشرة';
    const parts = [a.suspended ? 'موقوف' : a.lastSeen ? `آخر ظهور ${ago(a.lastSeen)}` : ago(0), a.devices ? countLabel(a.devices, 'device') : 'بلا أجهزة'];
    if (a.keyExpires) parts.push('لديه مفتاح استعادة');
    return parts.join(' · ');
  }

  /**
   * «أعضاء الخادم»: قائمة واحدة، والعضو يُفتح داخل الورقة نفسها وله رجوع. بعد أي إجراء تُجلب الحال من الخادم، فلا
   * يبقى على الشاشة وضع قديم. openId: يفتح على عضو بعينه (بعد تأكيد أغلق الورقة).
   */
  async function openAdminPanel({ openId = null } = {}) {
    if (!iAmOwner()) return;
    ctx.openSheet((body) => {
      let closed = false;
      const wrap = el('div', 'vs-sheet');
      body.append(wrap);

      const load = async (memberId = null) => {
        if (!wrap.childNodes.length) {
          const head = el('div', 'vs-head');
          head.append(el('h3', null, 'أعضاء الخادم'), el('p', null, 'نحمّل الأعضاء…'));
          wrap.append(head);
        }
        const out = await settle(sync.adminCall('accounts'));
        if (closed) return;
        if (!out.ok || !Array.isArray(out.data?.accounts)) {
          const head = el('div', 'vs-head');
          head.append(el('h3', null, 'أعضاء الخادم'), el('p', null, out.status ? manageError(out, 'تعذّر تحميل الأعضاء من الخادم.') : 'لا يوجد اتصال بالخادم.'));
          const retry = el('button', 'btn btn-secondary btn-block', 'حاول مجددًا');
          retry.type = 'button';
          retry.onclick = () => { retry.disabled = true; void load(memberId); };
          wrap.replaceChildren(head, retry);
          return;
        }
        const accounts = out.data.accounts;
        const member = memberId && accounts.find((a) => a.userId === memberId && !a.owner);
        if (member) paintMember(member);
        else paintList(accounts);
      };

      function paintList(accounts) {
        const head = el('div', 'vs-head');
        head.append(el('h3', null, 'أعضاء الخادم'), el('p', null, `${accounts.filter(takesSeat).length} من ${MEMBER_LIMIT} أعضاء. اضغط العضو لإدارة أجهزته ورمزه وعضويته.`));
        const list = el('div', 'vs-list');
        for (const a of accounts) {
          const line = el(a.owner ? 'div' : 'button', 'vs-row');
          const copy = el('div', 'vs-row-copy');
          const name = el('strong', null, a.displayName);
          name.dir = 'auto';
          copy.append(name, el('small', null, adminStatus(a)));
          line.append(adminFace(a), copy);
          if (!a.owner) {
            line.type = 'button';
            line.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev' }));
            line.onclick = () => { paintMember(a); body.scrollTop = 0; };
          }
          list.append(line);
        }
        wrap.replaceChildren(head, list);
        if (accounts.every((a) => a.owner)) wrap.append(el('p', 'vs-empty', 'لا يوجد أعضاء آخرون بعد. أنشئ رابط دعوة من «الدعوات والانضمام».'));
      }

      function paintMember(a) {
        const back = el('button', 'vs-pill-btn vs-admin-back', 'كل الأعضاء');
        back.type = 'button';
        back.onclick = () => void load();
        const head = el('div', 'vs-admin-head');
        const who = el('div', 'vs-row-copy');
        const name = el('strong', null, a.displayName);
        name.dir = 'auto';
        const handle = el('small');
        handle.append(el('bdi', null, `@${a.username}`));
        who.append(name, handle, el('small', null, adminStatus(a)));
        head.append(adminFace(a, 50), who, back);
        const keyBox = el('div');
        const list = el('div', 'vs-list');

        /** إجراء مباشر: القائمة تُقفل حتى يردّ الخادم، والنجاح وحده يُعلن. 409 = تغيّرت الحال من جهاز آخر. */
        const act = async (call, done, fail) => {
          for (const b of list.children) b.disabled = true;
          const out = await settle(call());
          for (const b of list.children) b.disabled = false;
          if (out.ok) { if (done) toast(done); return out.data ?? {}; }
          toast(fail?.(out) ?? (out.status === 409 ? 'تغيّرت حال هذا الحساب. حدّثناها لك' : manageError(out)));
          if (out.status === 409 && !closed) await load(a.userId);
          return null;
        };
        const admin = (path, payload = {}) => () => sync.adminCall(path, { userId: a.userId, ...payload });
        /** إجراء بتأكيد مزدوج: التأكيد ورقة مستقلة، فبعده تُفتح القائمة بحالها الجديد. */
        const confirmed = (copy, call, done, { stay = false } = {}) => () => doubleConfirm({
          ...copy,
          run: async () => {
            const out = await settle(call());
            toast(out.ok ? done : out.status === 409 ? 'تغيّرت حال هذا الحساب. حدّثناها لك' : manageError(out));
            if (out.ok) void Promise.resolve(sync.pull?.()).catch(() => {});
          },
          onDone: () => void openAdminPanel({ openId: stay ? a.userId : null }),
        });
        const item = (icon, title, sub, run, danger = false) => {
          const b = el('button', `vs-row${danger ? ' vs-row--danger' : ''}`);
          b.type = 'button';
          b.innerHTML = glyph(icon);
          const t = el('div', 'vs-row-copy');
          t.append(el('strong', null, title), el('small', null, sub));
          b.append(t);
          b.onclick = run;
          list.append(b);
        };

        if (a.lifecycle === 'PENDING_DELETE') {
          item('refresh', 'تراجع عن الحذف', `يرجع الحساب ببياناته كلها. ${adminStatus(a)}`, async () => {
            const ok = await act(admin('undelete'), `رجع ${a.displayName} ✓`, (out) => (out.data?.error === 'grace_over' ? 'انتهت مهلة التراجع' : null));
            if (ok) await load(a.userId);
          });
        } else {
          item('lock', 'مفتاح استعادة الـPIN', 'لمرة واحدة، صالح 24 ساعة، يعيد به العضو تعيين رمزه', async () => {
            const data = await act(admin('pin-key'));
            if (!data?.key) return;
            const card = el('div', 'vs-code-card vs-code-card--lg');
            const code = el('code', null, data.key);
            code.dir = 'ltr';
            const copy = el('button', 'btn btn-primary btn-block', 'نسخ المفتاح');
            copy.type = 'button';
            copy.onclick = async () => {
              try { await navigator.clipboard.writeText(data.key); toast('نُسخ المفتاح'); }
              catch { toast('انسخ المفتاح يدويًا'); }
            };
            card.append(code, copy);
            keyBox.replaceChildren(card, el('p', 'settings-note', 'انسخه الآن: لا يظهر مجددًا بعد إغلاق هذه الورقة.'));
            // تحت قائمة الإجراءات: على الجوال كان يظهر أسفل الشاشة فلا يُرى
            keyBox.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
          });
          item(a.suspended ? 'check' : 'pause', a.suspended ? 'إرجاع الحساب' : 'إيقاف الحساب مؤقتًا', a.suspended ? 'يستعيد العضو قدرته على الدخول' : 'يمنع الدخول وتبقى بياناته محفوظة', async () => {
            if (await act(admin('suspend', { on: !a.suspended }), a.suspended ? 'رجع الحساب ✓' : 'أُوقف الحساب مؤقتًا')) await load(a.userId);
          });
          if (a.lifecycle === 'ACTIVE') {
            item('hourglass', 'أرشفة', 'لحساب لم يُستعمل منذ 30 يومًا: يخرج من حد العشرة وتبقى بياناته', async () => {
              const ok = await act(() => sync.archiveAccount(a.userId), `أُرشف ${a.displayName} ✓`, (out) => (out.data?.error === 'recently_active'
                ? `استُعمل مؤخرًا. تقدر تؤرشفه بعد ${timeLeft(out.data.archivableAt)}` : null));
              if (ok) await load(a.userId);
            });
          }
          item('logout', 'إخراج من كل الأجهزة', 'يلغي جلساته، ويحتاج اعتمادًا جديدًا ليدخل', confirmed({
            title: `إخراج ${a.displayName} من كل أجهزته؟`,
            text: 'ستُفصل جميع أجهزته الحالية ويحتاج إلى اعتماد جديد للدخول.',
            step1Label: 'متابعة الإخراج',
            finalTitle: 'تأكيد الإخراج من كل الأجهزة',
            finalText: `سيُفصل ${a.displayName} فورًا من كافة الأجهزة الموثوقة.`,
            finalLabel: 'إخراج الآن',
          }, admin('signout'), 'أُخرج من كل أجهزته', { stay: true }));
          item('shield', 'إنهاء العضوية', 'تُفصل أجهزته فورًا، ويُحذف حسابه بعد ساعة تقدر تتراجع فيها', confirmed({
            title: `إنهاء عضوية ${a.displayName}؟`,
            text: 'تُفصل أجهزته من الخادم فورًا، ويُحذف حسابه بعد ساعة تقدر تتراجع فيها من هذه القائمة.',
            step1Label: 'متابعة الإنهاء',
            finalTitle: 'تأكيد نهائي لإنهاء العضوية',
            finalText: `لن يدخل ${a.displayName} هذا الخادم مجددًا إلا بموافقة جديدة.`,
            finalLabel: 'إنهاء العضوية',
          }, () => sync.endMemberMembership(a.userId), `أُنهيت عضوية ${a.displayName}`), true);
          item('trash', 'حذف الحساب', 'يُحذف بكل بياناته بعد ساعة، وتقدر تتراجع خلالها', confirmed({
            title: `حذف حساب ${a.displayName}؟`,
            text: 'يُحذف الحساب ومكتبته وتقدمه ورسائله من الخادم بعد ساعة، وتقدر تتراجع خلالها من هذه القائمة.',
            step1Label: 'متابعة الحذف',
            finalTitle: 'تأكيد الحذف',
            finalText: `يُحذف @${a.username} بعد ساعة إن لم تتراجع.`,
            finalLabel: 'حذف بعد ساعة',
          }, admin('delete'), `يُحذف ${a.displayName} بعد ساعة`), true);
        }
        wrap.replaceChildren(head, list, keyBox);
      }

      void load(openId);
      return () => { closed = true; };
    }, { tone: 'manga' });
  }

  /** فئة الإعدادات المفتوحة: صفحتها بنظام الصفحات نفسه (تلاشٍ ورجوع)، والرئيسية قائمة الفئات. */
  function openSettingsPane(id) {
    if (id === 'addons') return void openAddons();
    // الكمبيوتر: الفئة تُفتح في اللوحة اليسرى من صفحة الإعدادات نفسها
    if (ctx.wideSettingsPick?.(id)) return;
    if (ctx.currentPage() === 'settingsPane' && ctx.state.settingsPane && ctx.state.settingsPane !== id) {
      ctx.state.settingsPaneStack = ctx.state.settingsPaneStack || [];
      ctx.state.settingsPaneStack.push(ctx.state.settingsPane);
      ctx.state.settingsPane = id;
      renderSettings();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    ctx.state.settingsPaneStack = [];
    ctx.state.settingsPane = id;
    showPage('settingsPane');
  }

  // ‹2› stateful statements in between stay in shell.js
  /** كل ما في منطقة الخطر يمرّ بتأكيد مزدوج واضح قبل أن يفعل شيئًا. */
  function confirmDanger(what) {
    // Recheck even for stale buttons/sheets after switching accounts.
    if (!canManageDangerZone(sync)) return;
    const api = deps.settings;
    const copy = {
      serverUrl: {
        title: 'تغيير عنوان الخادم؟',
        text: 'أي عنوان غير صحيح يفصل التطبيق عن حساباتكم ومزامنتكم. لا تغيّره إلا عند الضرورة.',
        step1Label: 'متابعة التغيير',
        finalTitle: 'تأكيد فتح إعداد العنوان',
        finalText: 'تأكّد من وجود عنوان خادم VANTARA صحيح قبل التعديل.',
        finalLabel: 'افتح الإعداد',
        run: () => openServerSheet(),
      },
      rebuild: {
        title: 'إعادة بناء البيانات المحلية؟',
        text: 'يمسح النسخة المحلية على هذا الجهاز ويعيد جلب كل البيانات من الخادم (يحتاج اتصالًا).',
        step1Label: 'متابعة إعادة البناء',
        finalTitle: 'تأكيد نهائي — مسح النسخة المحلية',
        finalText: 'ستُمسح البيانات المخزنة على هذا الجهاز ثم تُسحب مجددًا من الخادم.',
        finalLabel: 'أعد البناء الآن',
        run: async () => {
          toast('جارٍ إعادة البناء…');
          await api.resync().catch(() => {});
          toast('اكتملت إعادة البناء ✓');
          renderSettings();
        },
      },
      retry: {
        title: 'إعادة محاولة العمليات المرفوضة؟',
        text: 'يُعيد العمليات التي رفضها الخادم إلى الطابور لمحاولة إرسالها مجددًا.',
        step1Label: 'متابعة',
        finalTitle: 'تأكيد إعادة المحاولة',
        finalText: 'سيُعاد إرسال العمليات المرفوضة إلى الخادم الآن.',
        finalLabel: 'أعد المحاولة',
        run: () => {
          const n = api.retryQuarantined();
          toast(`أُعيدت ${countLabel(n, 'op')} للطابور`);
          renderSettings();
        },
      },
    }[what];
    if (!copy) return;
    doubleConfirm({
      ...copy,
      run: async () => {
        if (!canManageDangerZone(sync)) return;
        await copy.run();
      },
    });
  }

  function hostOf(url) {
    if (!url) return 'غير مضبوط';
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }

  /**
   * «جسرك الخاص»: جالب ينشره المستخدم في حساب Cloudflare الخاص به (apps/web/bridge/vantara-bridge.js)، فتمر صفحات
   * المصادر وصورها عبر حسابه هو لا عبر خادم فانتارا. الفحص قبل الحفظ يثبت أن الرابط جسر يعمل وأن المفتاح سره.
   */
  /** «إضافاتي» داخل النسخة، وحال جمعها: فشل الجمع يُذكر في الملف وللمستخدم، لا نسخة ناقصة تبدو كاملة. */
  async function extensionsSnapshot() {
    try {
      const addons = await getAddonRuntime(); await addons.ready;
      const stores = [
        { id: 'manga', api: engine.repositories?.() ?? null },
        { id: 'anime', api: animeRepositories() },
        { id: 'cloudstream', api: (await addons.cloudstreamRepositories?.()) ?? null },
      ].filter((x) => x.api);
      const extensions = await collectExtensions({ stores, registry: addons.registry, sites: engine.sites?.() ?? null, platform: currentPlatform() });
      const problems = extensions.problems ?? [];
      return { extensions, status: problems.length ? { included: true, partial: problems.map((p) => p.group) } : { included: true } };
    } catch (error) {
      return { extensions: null, status: { included: false, reason: String(error?.message ?? 'collect_failed').slice(0, 160) } };
    }
  }

  /** النسخة إلى ملف دائم يتحقق منه (lib/passport-file.js)، أو مشاركة صريحة. لا «جاهزة» قبل ملف مطابق فعلًا. */
  async function exportBackup(passphrase = '', { share = false } = {}) {
    toast('نجهّز نسختك…');
    try {
      const { extensions, status } = await extensionsSnapshot();
      const passport = await collectPassport({ sync, extensions, extensionsStatus: status, platform: currentPlatform(), appVersion: globalThis.VantaraDesktop?.version ?? null });
      const count = backupSummary({ ...passport, report: null });
      const outDoc = passphrase ? await encryptPassport(passport, passphrase) : passport;
      const file = { name: backupFileName(), content: serializeBackup(outDoc), title: 'نسختي من فانتارا' };
      const result = share ? await sharePassportFile(file) : await savePassportFile(file);
      const what = `${count.library} في المكتبة، و${count.chapters} فصلًا${passphrase ? '، مشفّرة' : ''}`;
      const missing = !status.included ? ' — تنبيه: «إضافاتي» لم تُضمّن في هذه النسخة' : status.partial ? ' — تنبيه: بعض «إضافاتي» لم تُجمع كاملة' : '';
      toast(result.status === 'saved' ? `${describeSave(result)} (${what})${missing}` : `${describeSave(result)}${missing}`);
      return result;
    } catch (error) {
      toast(String(error?.message ?? 'تعذّر تجهيز النسخة'));
      return { status: 'failed' };
    }
  }

  // ‹3› stateful statements in between stay in shell.js
  function makePasswordField(labelText, { placeholder = '••••••••', autocomplete = 'current-password', inputmode } = {}) {
    const field = el('label', 'field');
    field.append(el('span', 'field-label', labelText));
    const wrap = el('div', 'vs-pw-wrap');
    const input = el('input', 'vs-field-input');
    input.type = 'password';
    input.dir = 'ltr';
    input.autocomplete = autocomplete;
    input.placeholder = placeholder;
    if (inputmode) input.inputMode = inputmode;
    const eye = el('button', 'vs-pw-eye');
    eye.type = 'button';
    eye.setAttribute('aria-label', 'إظهار كلمة المرور');
    eye.innerHTML = glyph('eye');
    eye.onclick = () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      eye.innerHTML = glyph(show ? 'eyeOff' : 'eye');
    };
    wrap.append(input, eye);
    field.append(wrap);
    return { field, input };
  }

  function passwordStrength(val) {
    if (!val) return { level: 0, text: '' };
    if (val.length < 6) return { level: 1, text: 'قصيرة جدًا — 6 أحرف على الأقل' };
    let score = 1;
    if (val.length >= 10) score++;
    if (/[A-Z]/.test(val) && /[a-z]/.test(val) && /\d/.test(val)) score++;
    else if (/[^A-Za-z0-9\s]/.test(val) && val.length >= 8) score++;
    if (score >= 3) return { level: 3, text: 'قوية' };
    if (score === 2) return { level: 2, text: 'متوسطة — يفضّل إضافة أرقام أو رموز' };
    return { level: 1, text: 'مقبولة — زِد الطول لأمان أعلى' };
  }

  // ‹4› stateful statements in between stay in shell.js
  function promptAuthProof(title, subtitle, { passwordOnly = false } = {}) {
    return new Promise((resolve) => {
      const overlay = el('div', 'vacct vacct--in');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      const form = el('form', 'vacct__panel');
      form.noValidate = true;
      const head = el('div', 'vacct__head');
      const ht = el('div', 'vacct__head-text');
      ht.append(el('h2', 'vacct__title', title), el('p', 'vacct__subtitle', subtitle));
      const x = el('button', 'vacct__close', '✕');
      x.type = 'button';
      x.setAttribute('aria-label', 'إغلاق');
      head.append(ht, x);

      const usePinOrPw = !passwordOnly && Boolean(sync.user?.pinDigits);
      const pwField = el('label', 'vacct__field');
      pwField.append(el('span', 'vacct__label', usePinOrPw ? 'كلمة المرور أو رمز الـPIN' : 'كلمة المرور'));
      const pwWrap = el('div', 'vacct__pw-field');
      const inp = el('input', 'vacct__input');
      inp.type = 'password';
      inp.dir = 'ltr';
      inp.placeholder = usePinOrPw ? 'أدخل كلمة المرور أو الـPIN' : 'أدخل كلمة المرور';
      const eye = el('button', 'vacct__pw-eye');
      eye.type = 'button';
      eye.setAttribute('aria-label', 'إظهار');
      eye.innerHTML = glyph('eye');
      eye.onclick = () => {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        eye.setAttribute('aria-label', show ? 'إخفاء' : 'إظهار');
        eye.innerHTML = glyph(show ? 'eyeOff' : 'eye');
      };
      pwWrap.append(inp, eye);
      pwField.append(pwWrap);

      const submit = el('button', 'vacct__create', 'تأكيد والمتابعة');
      submit.type = 'submit';
      const done = (val) => { overlay.remove(); resolve(val); };
      x.onclick = () => done(null);
      overlay.onclick = (e) => { if (e.target === overlay) done(null); };
      form.onsubmit = (e) => {
        e.preventDefault();
        const raw = inp.value;
        if (!raw) return;
        if (passwordOnly) { done({ password: raw }); return; }
        const trimmed = raw.trim();
        const looksLikePin = /^\d{4,6}$/.test(trimmed);
        done(looksLikePin ? { pin: trimmed, password: raw } : { password: raw });
      };
      form.append(head, pwField, submit);
      overlay.append(form);
      document.body.append(overlay);
      setTimeout(() => inp.focus?.(), 60);
    });
  }

  // إدارة خادم عليه كلمة مرور، من جهاز كان داخلًا قبل وضعها: تُكتب مرة واحدة ولا تُطلب بعدها (sync.js: proveOwner)
  sync.setOwnerPrompt?.(async (verify) => {
    let hint = 'اكتبها مرة واحدة على هذا الجهاز، ولا نطلبها بعدها.';
    for (;;) {
      const proof = await promptAuthProof('كلمة مرور المالك', hint, { passwordOnly: true });
      if (!proof?.password) return false;
      const out = await settle(verify(proof.password));
      if (out.ok) return true;
      const error = out.data?.error;
      hint = error === 'password_wrong' ? 'كلمة المرور غير صحيحة. حاول مرة ثانية.'
        : error === 'password_locked' ? 'محاولات كثيرة. انتظر قليلًا ثم حاول.' : 'تعذّر التحقق الآن. تأكد من النت وحاول.';
    }
  });

  // ‹5› stateful statements in between stay in shell.js
  function openServerSheet() {
    if (!canManageDangerZone(sync)) return;
    const api = deps.settings;
    const ep = api.endpoints();
    ctx.openSheet((body) => {
      body.append(el('h3', null, 'عناوين الخادم'));
      body.append(el('p', null, 'التطبيق يُعاد تشغيله بعد الحفظ: العناوين تُقرأ عند الإقلاع.'));
      const field = (label, value) => {
        const wrap = el('label', 'field');
        wrap.append(el('span', 'field-label', label));
        const input = el('input', 'field-input');
        input.value = value ?? '';
        input.placeholder = 'https://…';
        input.dir = 'ltr';
        input.inputMode = 'url';
        input.autocomplete = 'off';
        wrap.append(input);
        body.append(wrap);
        return input;
      };
      const syncInput = field('خادم المزامنة (Cloudflare)', ep.sync);
      const apiInput = field('خادم المحتوى', ep.api);
      const save = el('button', 'btn btn-primary btn-block', 'احفظ وأعد التشغيل');
      save.type = 'button';
      const status = el('p', 'settings-note');
      save.onclick = async () => {
        if (!canManageDangerZone(sync)) return;
        const valid = (v) => !v || /^https:\/\/[^\s]+$/i.test(v);
        const next = { sync: syncInput.value.trim().replace(/\/+$/, ''), api: apiInput.value.trim().replace(/\/+$/, '') };
        if (!next.sync) return void (status.textContent = 'عنوان خادم المزامنة مطلوب.');
        if (!valid(next.sync) || !valid(next.api)) return void (status.textContent = 'العنوان لازم يبدأ بـ https://');
        // لا يُحفظ عنوان لا يردّ: غلطة كتابة واحدة كانت تفصل الجهاز عن حساباته
        save.disabled = true;
        save.textContent = 'نتأكد من الخادم…';
        const reachable = async (url, path, check) => {
          try {
            const r = await serverFetch(url, path, { cache: 'no-store' });
            return r.ok && check(await r.json().catch(() => null));
          } catch {
            return false;
          }
        };
        const syncOk = await reachable(next.sync, '/health', (j) => j?.ok === true);
        // خادم المحتوى قد لا يرسل CORS لهذا المسار: يكفي أنه يردّ أصلًا
        const apiOk = !next.api || (await fetch(`${next.api}/healthz`, { mode: 'no-cors', cache: 'no-store' }).then(() => true, () => false));
        if (!syncOk || !apiOk) {
          save.disabled = false;
          save.textContent = 'احفظ وأعد التشغيل';
          status.textContent = !syncOk ? 'خادم المزامنة ما ردّ. ما حفظنا شي، والعنوان القديم باقي.' : 'خادم المحتوى ما ردّ. ما حفظنا شي.';
          return;
        }
        if (!canManageDangerZone(sync)) return;
        api.setEndpoints(next);
        save.textContent = 'حُفظ. جارٍ إعادة التشغيل…';
        setTimeout(() => window.location.reload(), 400);
      };
      body.append(save, status);
    });
  }

  function openProblemSheet() {
    const api = deps.settings;
    ctx.openSheet((body) => {
      body.append(el('h3', null, 'بلّغ عن مشكلة'));
      body.append(el('p', null, 'اختر نوعها واكتب اللي صار إن حبيت.'));
      let kind = api.reportKinds[0]?.[0];
      const chips = el('div', 'report-kinds');
      for (const [value, label] of api.reportKinds) {
        const c = el('button', 'chip-btn', label);
        c.type = 'button';
        c.setAttribute('aria-pressed', String(value === kind));
        c.onclick = () => {
          kind = value;
          chips.querySelectorAll('.chip-btn').forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
        };
        chips.append(c);
      }
      const note = el('textarea', 'search-input share-note');
      note.rows = 3;
      note.maxLength = 2000;
      note.placeholder = 'وش صار؟ (اختياري)';
      const send = el('button', 'btn btn-primary btn-block', 'أرسل البلاغ');
      send.type = 'button';
      send.onclick = async () => {
        send.disabled = true;
        send.textContent = 'جارٍ الإرسال…';
        try {
          await api.reportProblem(kind, note.value.trim());
          ctx.closeSheet();
          toast('وصل البلاغ، شكرًا');
        } catch (error) {
          send.disabled = false;
          send.textContent = 'أرسل البلاغ';
          toast(error?.status === 0 ? 'تعذّر الإرسال. حاول بعد شوي.' : 'تعذّر الإرسال. خادم المحتوى غير متاح.');
        }
      };
      body.append(chips, note, send);
    });
  }

  function paintNotifyDots() {
    const unread = unreadNotifications();
    ctx.root.querySelectorAll('.notify-dot, .social-tab-dot').forEach((d) => (d.hidden = unread === 0));
    ctx.root.querySelectorAll('.has-dot').forEach((b) => b.setAttribute('aria-label', unread ? `الإشعارات، ${countLabel(unread, 'new')}` : 'الإشعارات'));
    paintRail();
  }

  return { confirmDanger, exportBackup, hostOf, makePasswordField, openAdminPanel, openProblemSheet, openSettingsPane, paintNotifyDots, passwordStrength, promptAuthProof };
}
