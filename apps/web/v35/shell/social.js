// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { withInsightAudience } from '../../lib/insight-privacy.js';
import { packs } from '../../lib/lettering.js';
import { basePack } from '../../lib/tune/lettering.js';
import { diagnosticsUi } from '../../lib/diagnostics-ui.js';
import { readTranslateSettings, setTranslationLocked, translationLocked, writeTranslateSettings } from '../../lib/translate-settings.js';
import { downloadModels, formatBytes, modelsStatus, nativeTranslationAvailable, removeModels } from '../../lib/translation-native.js';
import { readPerf, summarize } from '../../lib/translate-perf.js';
import { deviceKey, deviceKeySet } from '../../lib/translate-key.js';
import { createTranslationKey } from './translation-key.js';
import { supports } from '../../lib/capabilities.js';
import { canManageDangerZone } from '../../lib/identity.js';

export function createSocial(ctx) {
  const { el, emptyState, openJobsSheet, openPerfSheet, renderNotifications, renderSettings, sync, toast, unreadNotifications } = ctx;
  // live: closeSheet, currentPage, friends, majlis, me, onSettings, openSheet, q, state, translationJobs, usageAsked

  // ───────────────────────── الاجتماع ─────────────────────────
  // ثلاثة أقسام بأسمائها: المحادثات (والمجلس مجموعة الخادم فيها)، والنشاط (الترشيحات وما أنهاه
  // أصدقاؤك)، والإشعارات. على الكمبيوتر تتبدل في العمود الأول وتبقى المحادثة المفتوحة بجانبها.

  const SOCIAL_TABS = [
    ['friends', 'المحادثات'],
    ['activity', 'النشاط'],
    ['notifications', 'الإشعارات'],
  ];

  // ‹2› stateful statements in between stay in shell.js
  function renderSocial() {
    try {
      renderSocialContent();
    } catch (error) {
      console.error('تعذّر رسم الاجتماع', error);
      ctx.q('friendsBody').hidden = false;
      ctx.q('majlisBody').hidden = true;
      ctx.q('socialNotifs').hidden = true;
      emptyState(ctx.q('friendsBody'), { icon: 'offline', error: true, title: 'تعذّر عرض الاجتماع', text: 'حدث خلل في المحتوى.', action: { label: 'أعد المحاولة', icon: 'refresh', run: renderSocial } });
    }
  }

  function renderSocialContent() {
    // «التوصيات» من القائمة أو من رابط قديم: صارت مصفاة في «النشاط»
    const recs = ctx.state.socialTab === 'recs';
    if (recs) ctx.state.socialTab = 'activity';
    const tab = (ctx.state.socialTab ??= 'friends');
    ctx.q('majlis').dataset.tab = tab;
    const unread = unreadNotifications();
    ctx.q('socialTabs').replaceChildren(
      ...SOCIAL_TABS.map(([k, label]) => {
        const b = el('button', `social-tab${k === tab ? ' active' : ''}`, label);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(k === tab));
        if (k === 'notifications' && unread) b.append(el('span', 'social-tab-dot'));
        b.onclick = () => {
          if (ctx.state.socialTab === k) return;
          ctx.state.socialTab = k;
          renderSocial();
          window.scrollTo({ top: 0, behavior: 'instant' });
        };
        return b;
      }),
    );
    ctx.q('friendsBody').hidden = tab !== 'friends' && !ctx.room.wide();
    ctx.q('majlisBody').hidden = tab !== 'activity';
    ctx.q('socialNotifs').hidden = tab !== 'notifications';
    if (tab === 'friends') {
      ctx.room.show();
      if (!ctx.q('friendsBody').childElementCount) throw new Error('Friends screen rendered empty');
    } else if (tab === 'notifications') {
      if (ctx.room.wide()) ctx.room.show();
      else ctx.room.hide();
      renderNotifications();
    } else {
      if (ctx.room.wide()) ctx.room.show();
      else ctx.room.hide();
      ctx.room.activity.show(recs ? 'recs' : undefined);
    }
  }

  // ‹3› stateful statements in between stay in shell.js
  /**
   * إعدادات > الترجمة.
   *
   *   - تشغيل/إيقاف: مغلقة افتراضيًا. مغلقة = لا زرّ ترجمة في أي مكان.
   *   - تلقائي / عند الطلب.
   *   - ملفات الترجمة على الجوال: تحميل (بالحجم) / حذف / تحديث إن نزل إصدار أحدث.
   *   - ملاحظة: الصفحات المترجمة تُحفظ عندك، فلا تُعاد ترجمتها.
   */
  let modelsInfo = null;

  let modelsBusy = null; // { received, total } أثناء التحميل

  let translateUsage = null;

  /** مفتاح الترجمة: ورقته، وصفّه في الإعدادات. تغيّره يفتح ما أقفله غيابه ويسأل الخادم من جديد. */
  const translationKey = createTranslationKey({ el, sync, toast, get openSheet() { return ctx.openSheet; }, onChange: () => {
    setTranslationLocked(false);
    ctx.usageAsked = false;
    translateUsage = null;
    if (ctx.onSettings()) renderSettings();
  } });
  let keyAsked = false;
  /** المالك يجده في «إدارة الخادم»، وغيره في «القراءة»: مكان واحد لكل شخص. */
  function keyRow(row) {
    if (!translationKey.available()) return null;
    if (!keyAsked) { keyAsked = true; void deviceKey().then((k) => { if (k?.set && ctx.onSettings()) renderSettings(); }); }
    const where = deviceKeySet() ? 'هذا الجهاز' : translateUsage?.mine ? 'خادمك' : null;
    return row('مفتاح الترجمة', { value: where ?? 'بلا', tone: where ? null : 'warn', run: () => translationKey.open(), about: 'OpenAI السقف والصرف ومن يستخدمه' });
  }

  // ‹4› stateful statements in between stay in shell.js
  const MODES = [{ id: 'auto', name: 'تلقائيًا', note: 'حين تفتح فصلًا ليس بالعربية.' }, { id: 'manual', name: 'حين أطلبها', note: 'من زر «ترجم» في القارئ، وتستمر حتى تخرج من العمل.' }];
  const KINDS = [{ id: 'smart', name: 'ذكية', note: 'الأدق، وتأخذ ثواني أكثر لكل صفحة.' }, { id: 'fast', name: 'سريعة', note: 'أسرع، وقد تخطئ في من يتكلم.' }];
  /** ترجمة الفصول في «القراءة»: تشغيلها، ومتى، ونوعها، وما يعمل منها الآن، وملفاتها على الجوال. */
  function renderTranslationSettings(body, { group, row, toggle, choice }) {
    if (!supports('translation')) return;
    const s = readTranslateSettings(), owner = !sync.localMode && canManageDangerZone(sync);
    const key = owner ? null : keyRow(row);
    const save = (change) => { writeTranslateSettings(change); renderSettings(); };
    if (translationLocked()) return void group('ترجمة الفصول', [row('الترجمة العربية', { value: 'مقفلة', about: 'مالك الخادم لم يفتحها لك' }), key], { scope: 'device' });
    // الصرف الفعلي (من توكنات كل ردّ) وحصتك هذا الأسبوع: للمراقبة
    if (s.enabled && !ctx.usageAsked) {
      ctx.usageAsked = true;
      void sync.translation('/v1/translate/usage').then((res) => { if (res.status !== 200) return; translateUsage = res.body; if (ctx.onSettings()) renderSettings(); }).catch(() => {});
    }
    const jobs = s.enabled ? ctx.translationJobs.jobs() : [], running = jobs.filter((j) => j.status === 'running').length;
    const sar = (usd) => (usd * 3.75).toFixed(usd * 3.75 < 10 ? 1 : 0), u = translateUsage;
    group('ترجمة الفصول', [
      toggle('ترجم إلى العربية', s.enabled, (enabled) => save({ enabled }), { about: 'الترجمة العربية: الفصول التي ليست بالعربية، من أي لغة' }),
      s.enabled ? choice('متى', { options: MODES, value: s.mode, pick: (mode) => save({ mode }), about: 'تلقائي عند الطلب' }) : null,
      s.enabled ? choice('النوع', { options: KINDS, value: s.speed, pick: (speed) => save({ speed }), about: 'ذكية سريعة' }) : null,
      s.enabled ? row('الخط والنبرات', { value: basePack() ? packs.find((p) => p.id === basePack())?.name : 'لكل عمل', run: () => ctx.openSettingsPane('letters'), about: 'خط الترجمة الغضب الصراخ الهمس الحجم' }) : null,
      s.enabled ? toggle('المراجعة الذاتية', s.review, (review) => save({ review }), { note: 'حين يفرغ الجوال يراجع صفحتك ويترجم ما فاته، وقد يزيد الصرف قليلًا.' }) : null,
      key,
    ], { scope: 'device' });
    if (!s.enabled) return;
    const perf = diagnosticsUi.visible() ? summarize(readPerf()) : null;
    group(null, [
      row('الفصول التي تُترجم', { value: running ? `${running} الآن` : jobs.length ? String(jobs.length) : 'لا شيء', run: openJobsSheet, about: 'قائمة الترجمة إيقاف استئناف إلغاء' }),
      u?.budgetUsd ? row('صرف هذا الشهر', { value: `${sar(u.spentUsd ?? 0)} من ${sar(u.budgetUsd)} ريال`, tone: (u.spentUsd ?? 0) >= u.budgetUsd * 0.8 ? 'warn' : null }) : null,
      filesRow(row),
      perf ? row('أداء الترجمة', { value: perf.text.median ? `${(perf.text.median / 1000).toFixed(1)} ث للصفحة` : null, run: openPerfSheet }) : null,
    ], { scope: 'device' });
  }
  /** ملفات الترجمة على الجوال: حالها بكلمة، وتحميلها أو تحديثها أو حذفها من ورقتها. */
  function filesRow(row) {
    if (!nativeTranslationAvailable()) return null;
    if (!modelsInfo && !modelsBusy) { void modelsStatus().then((info) => { modelsInfo = info; if (ctx.onSettings()) renderSettings(); }); return row('ملفات الترجمة', { value: 'نفحصها…' }); }
    if (modelsBusy) return row('ملفات الترجمة', { value: `${formatBytes(modelsBusy.received)} من ${formatBytes(modelsBusy.total)}` });
    const m = modelsInfo, newer = m.installed && m.latestVersion && m.latestVersion !== m.version;
    return row('ملفات الترجمة', { value: !m.installed ? 'غير محمّلة' : newer ? 'نزل إصدار أحدث' : formatBytes(m.bytes), tone: m.installed && !newer ? null : 'warn', about: 'تحميل تحديث حذف نماذج الجوال', run: () => ctx.openSheet((sheet) => {
      const box = el('div', 'st-sheet'), act = (label, cls, run) => { const b = el('button', `btn ${cls} btn-block`, label); b.type = 'button'; b.onclick = () => { ctx.closeSheet(); void run(); }; return b; };
      box.append(el('h2', null, 'ملفات الترجمة'), el('p', 'st-note', m.installed ? `${formatBytes(m.bytes)} على جوالك. حذفها لا يمس الصفحات المترجمة المحفوظة.` : `تُحمَّل مرة واحدة، ${formatBytes(m.expectedBytes)}، ثم يعمل فحص الصفحات على جوالك.`));
      if (!m.installed || newer) box.append(act(m.installed ? 'حدّثها' : 'حمّلها', 'btn-primary', runModelsDownload));
      if (m.installed) box.append(act('احذفها', 'btn-secondary', async () => { await removeModels().catch(() => {}); modelsInfo = null; renderSettings(); }));
      sheet.append(box);
    }) });
  }

  async function runModelsDownload() {
    if (modelsBusy) return;
    modelsBusy = { received: 0, total: modelsInfo?.expectedBytes ?? 0 };
    renderSettings();
    try {
      await downloadModels(({ received, total }) => {
        modelsBusy = { received, total };
        if (ctx.onSettings()) renderSettings();
      });
      toast('ملفات الترجمة جاهزة');
    } catch {
      toast('لم يكتمل التحميل. جرّب من جديد');
    } finally {
      modelsBusy = null;
      modelsInfo = null;
      if (ctx.onSettings()) renderSettings();
    }
  }

  // ‹5› stateful statements in between stay in shell.js
  /** إعداداتك المتزامنة (`settings.data`): الخصوصية ومصفاة «آخر ما صار». */
  function mySettings() {
    try {
      return JSON.parse(sync.row('settings', ctx.me())?.data ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  function setMySettings(fields) {
    sync.enqueue('settings.patch', { fields: withInsightAudience(fields) });
  }

  // ‹6› stateful statements in between stay in shell.js
  /** تأكيد مزدوج (خطوتان مستقلتان + حماية 450ms من الضغط المزدوج العابر) لأي إجراء حساس أو غير قابل للتراجع. */
  function doubleConfirm({
    title,
    text,
    step1Label = 'متابعة',
    finalTitle = 'تأكيد نهائي',
    finalText,
    finalLabel = 'تأكيد نهائي',
    run,
    onDone = null,
  }) {
    let guardTimer = 0;
    const renderStep = (body, step) => {
      clearTimeout(guardTimer);
      body.replaceChildren();
      const wrap = el('div', 'vs-sheet');
      const head = el('div', 'vs-head');
      head.append(
        el('span', 'vs-badge', step === 1 ? 'تأكيد 1 من 2' : 'تأكيد 2 من 2 · نهائي'),
        el('h3', null, step === 1 ? title : finalTitle),
        el('p', null, step === 1 ? text : (finalText || text)),
      );
      const actions = el('div', 'sheet-actions');
      const cancel = el('button', 'btn btn-secondary', step === 1 ? 'إلغاء' : 'تراجع');
      cancel.type = 'button';
      cancel.onclick = () => {
        if (step === 2) renderStep(body, 1);
        else ctx.closeSheet();
      };
      const go = el('button', step === 1 ? 'btn btn-danger' : 'btn btn-danger btn-danger--final', step === 1 ? step1Label : finalLabel);
      go.type = 'button';
      if (step === 1) {
        go.onclick = () => renderStep(body, 2);
        actions.append(cancel, go);
      } else {
        go.disabled = true;
        guardTimer = setTimeout(() => { go.disabled = false; }, 450);
        go.onclick = async () => {
          go.disabled = true;
          cancel.disabled = true;
          go.textContent = 'جارٍ التنفيذ…';
          try {
            await run?.();
          } catch {
            // إجراء رمى (انقطاع غالبًا): كانت الورقة تُغلق كأنه تم
            toast('تعذّر تنفيذ الإجراء. تحقّق من الاتصال وحاول مجددًا');
          } finally {
            // إجراء فتح ورقته بنفسه (عنوان الخادم): كانت تُغلق في لحظتها كأن شيئًا لم يحدث
            if (wrap.isConnected) ctx.closeSheet();
            onDone?.();
          }
        };
        actions.append(cancel, go);
      }
      wrap.append(head, actions);
      body.append(wrap);
    };
    ctx.openSheet((body) => {
      renderStep(body, 1);
      return () => clearTimeout(guardTimer);
    });
  }

  return { doubleConfirm, keyRow, mySettings, renderSocial, renderTranslationSettings, setMySettings };
}
