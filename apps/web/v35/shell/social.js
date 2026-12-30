// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { diagnosticsUi } from '../../lib/diagnostics-ui.js';
import { glyph } from '../icons.js';
import { readTranslateSettings, setTranslationLocked, translationLocked, writeTranslateSettings } from '../../lib/translate-settings.js';
import { downloadModels, formatBytes, modelsStatus, nativeTranslationAvailable, removeModels } from '../../lib/translation-native.js';
import { readPerf, summarize } from '../../lib/translate-perf.js';
import { deviceKey, deviceKeySet } from '../../lib/translate-key.js';
import { createTranslationKey } from './translation-key.js';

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
  function keyRow(row) {
    if (!translationKey.available()) return null;
    if (!keyAsked) { keyAsked = true; void deviceKey().then((k) => { if (k?.set && ctx.onSettings()) renderSettings(); }); }
    const where = deviceKeySet() ? 'هذا الجهاز' : translateUsage?.mine ? 'خادمك' : null;
    return row('lock', 'مفتاح الترجمة', where ? 'مكانه، ومن يستخدمه، وكم صُرف' : 'الصق مفتاح OpenAI لتعمل الترجمة', { value: where, tone: where ? 'ok' : undefined, run: translationKey.open });
  }

  // ‹4› stateful statements in between stay in shell.js
  function renderTranslationSettings(group, row, toggle) {
    const s = readTranslateSettings();
    if (translationLocked()) {
      const locked = el('div', 'setting');
      locked.innerHTML = glyph('lock');
      const t = el('div');
      t.append(el('strong', null, 'الترجمة العربية'));
      t.append(el('small', null, 'مالك الخادم ما فتحها لك. تقدر تطلبها منه'));
      locked.append(t);
      return group('الترجمة', [locked, keyRow(row)].filter(Boolean), { scope: 'device' });
    }
    const rows = [
      toggle('translateAr', 'الترجمة العربية', 'تترجم الفصول اللي مو عربية، من أي لغة، إلى العربية', s.enabled, (enabled) => {
        writeTranslateSettings({ enabled });
        renderSettings();
      }),
    ];
    if (s.enabled) {
      const modeRow = el('div', 'setting');
      modeRow.innerHTML = glyph('sliders');
      const t = el('div');
      t.append(el('strong', null, 'متى تُترجم'));
      t.append(el('small', null, s.mode === 'auto' ? 'تلقائيًا حين تفتح فصلًا مو عربي' : 'حين تضغط «ترجم» في القارئ، وتستمر حتى تخرج من العمل'));
      const seg = el('div', 'segmented');
      for (const [value, label] of [['auto', 'تلقائي'], ['manual', 'عند الطلب']]) {
        const b = el('button', null, label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(s.mode === value));
        b.onclick = () => {
          writeTranslateSettings({ mode: value });
          renderSettings();
        };
        seg.append(b);
      }
      modeRow.append(t, seg);
      rows.push(modeRow);

      const speedRow = el('div', 'setting');
      speedRow.innerHTML = glyph('spark');
      const st = el('div');
      st.append(el('strong', null, 'نوع الترجمة'));
      st.append(el('small', null, s.speed === 'fast' ? 'سريعة: أسرع، وأحيانًا تغلط أو تخلط مين يتكلم' : 'ذكية: الأدق، تاخذ ثواني أكثر لكل صفحة'));
      const speedSeg = el('div', 'segmented');
      for (const [value, label] of [['smart', 'ذكية'], ['fast', 'سريعة']]) {
        const b = el('button', null, label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(s.speed === value));
        b.onclick = () => {
          writeTranslateSettings({ speed: value });
          renderSettings();
        };
        speedSeg.append(b);
      }
      speedRow.append(st, speedSeg);
      rows.push(speedRow);
      rows.push(toggle('translateReview', 'يراجع ما فاته', 'حين يفرغ الجوال يترجم الكلام اللي فاته في صفحتك، وقد يزيد الكلفة قليلًا', s.review, (review) => {
        writeTranslateSettings({ review });
        renderSettings();
      }));
    }
    // ما ليس اختيارًا على هذا الجهاز: الصرف للخادم كله، والمفتاح قد يكون هنا أو على الخادم (ورقته تقول أين)
    const extra = [];
    if (s.enabled) {
      // الصرف الفعلي (من توكنات كل ردّ) وحصتك هذا الأسبوع: للمراقبة
      if (!ctx.usageAsked) {
        ctx.usageAsked = true;
        void sync
          .translation('/v1/translate/usage')
          .then((res) => {
            if (res.status !== 200) return;
            translateUsage = res.body;
            if (ctx.onSettings()) renderSettings();
          })
          .catch(() => {});
      }
      if (translateUsage?.budgetUsd) {
        const sar = (usd) => (usd * 3.75).toFixed(usd * 3.75 < 10 ? 1 : 0);
        extra.push(
          row('activity', 'صرف الترجمة هالشهر', `للتطبيق كله من السقف ${sar(translateUsage.budgetUsd)} ريال. حصتك هالأسبوع: ${translateUsage.used} صفحة و${translateUsage.chapters ?? 0} فصل`, {
            value: `${sar(translateUsage.spentUsd ?? 0)} ريال`,
            tone: (translateUsage.spentUsd ?? 0) >= translateUsage.budgetUsd * 0.8 ? 'warn' : undefined,
          }),
        );
      }
      const perf = summarize(readPerf());
      if (diagnosticsUi.visible()) extra.push(
        row('activity', 'أداء الترجمة', 'زمن كل مرحلة على جوالك، لكل صفحة وفصل، ونسخ التقرير', {
          value: perf.text.median ? `${(perf.text.median / 1000).toFixed(1)} ث/صفحة` : null,
          run: openPerfSheet,
        }),
      );
      const all = ctx.translationJobs.jobs();
      const runningCount = all.filter((j) => j.status === 'running').length;
      extra.push(
        row('download', 'قائمة الترجمة', 'الفصول اللي تُترجم مقدمًا: إيقاف، استئناف، إلغاء', {
          value: runningCount ? `${runningCount} شغّالة` : all.length ? String(all.length) : null,
          tone: runningCount ? 'ok' : undefined,
          run: openJobsSheet,
        }),
      );
    }
    if (s.enabled) { const key = keyRow(row); if (key) extra.push(key); }
    const note = s.enabled ? 'الصفحات المترجمة تُحفظ عندك: ما تُرجم مرة ما يُعاد تحميله ولا ترجمته. زر «ترجم» في القارئ يسألك ذكية أو سريعة، وهذا الاختيار يكون محددًا مسبقًا. تجهيز فصول مقدمًا من زر الترجمة في صفحة العمل.' : null;
    group('الترجمة', rows, { note, scope: 'device' });
    group('المفتاح والصرف', extra);

    if (!s.enabled) return;
    if (!nativeTranslationAvailable()) {
      group('', [row('info', 'ملفات الترجمة', 'الترجمة على الجهاز متاحة في تطبيق أندرويد', {})]);
      return;
    }
    if (!modelsInfo) {
      void modelsStatus().then((info) => {
        modelsInfo = info;
        if (ctx.onSettings()) renderSettings();
      });
      group('', [row('download', 'ملفات الترجمة', 'جارٍ فحص الملفات…', {})]);
      return;
    }
    const m = modelsInfo;
    const list = [];
    if (modelsBusy) {
      list.push(row('download', 'جارٍ تحميل ملفات الترجمة', `${formatBytes(modelsBusy.received)} من ${formatBytes(modelsBusy.total)}`, {}));
    } else if (!m.installed) {
      list.push(
        row('download', 'تحميل ملفات الترجمة', `مرة واحدة، ${formatBytes(m.expectedBytes)}. بعدها الترجمة تشتغل على الجهاز بلا خادم.`, {
          run: () => void runModelsDownload(),
        }),
      );
    } else {
      list.push(row('check', 'ملفات الترجمة منزّلة', `الإصدار ${m.version ?? '—'}`, { value: formatBytes(m.bytes) }));
      if (m.latestVersion && m.latestVersion !== m.version) {
        list.push(row('refresh', 'تحديث ملفات الترجمة', `نزل إصدار أحدث (${m.latestVersion})`, { run: () => void runModelsDownload() }));
      }
      list.push(
        row('trash', 'حذف ملفات الترجمة', `يحرّر ${formatBytes(m.bytes)}؛ الصفحات المترجمة المحفوظة تبقى`, {
          danger: true,
          run: async () => {
            await removeModels().catch(() => {});
            modelsInfo = null;
            renderSettings();
          },
        }),
      );
    }
    group('ملفات الترجمة على الجوال', list);
  }

  async function runModelsDownload() {
    if (modelsBusy) return;
    modelsBusy = { received: 0, total: modelsInfo?.expectedBytes ?? 0 };
    renderSettings();
    try {
      await downloadModels(({ received, total }) => {
        modelsBusy = { received, total };
        const sub = ctx.q(ctx.currentPage() === 'settingsPane' ? 'settingsPaneBody' : 'settingsBody')?.querySelector('.setting small');
        if (sub && ctx.onSettings()) renderSettings();
      });
      toast('ملفات الترجمة جاهزة');
    } catch {
      toast('ما اكتمل التحميل — جرّب مرة ثانية');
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
    sync.enqueue('settings.patch', { fields });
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
            ctx.closeSheet();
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

  return { doubleConfirm, mySettings, renderSocial, renderTranslationSettings, setMySettings };
}
