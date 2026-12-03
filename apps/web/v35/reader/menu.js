// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { isChapterRead } from '../reading.js';
import { chapterLabel, saveSettings } from '../reader-core.js';
import { openShareSheet } from '../share.js';

export function createReaderMenu($ctx) {
  const { applySettings, attachTogether, closeSheet, ctx, deps, el, jumpTo, labelOf, openSheet, openSourceSheet, readerTogetherSection, ref, settings, sheetItem, sync, syncTranslateButtons, toast } = $ctx;
  // live: hub, keyOf, q, readingOwner, tg, tl

  // ───────────────────────── قائمة ⋮ ─────────────────────────

  function openMenu() {
    openSheet((body) => {
      const t = el('h3', null, chapterLabel(readerTogetherSection().state.row));
      t.dir = 'auto';
      t.style.marginBottom = '6px';
      body.append(t);
      body.append(sheetItem('sliders', 'إعدادات القارئ', openSettings));
      body.append(sheetItem('info', 'معلومات الفصل', openInfo));
      if ($ctx.tl.needs(readerTogetherSection().state.row) && $ctx.tl.enabled()) {
        body.append(
          sheetItem('translateAr', 'الترجمة العربية', () => {
            $ctx.tl.toggle(readerTogetherSection().segs, readerTogetherSection().state.seg);
            syncTranslateButtons();
            closeSheet();
          }, { pressed: $ctx.tl.isOn() }),
        );
      }
      body.append(sheetItem('layers', 'المصدر', openSourceSheet, { trail: readerTogetherSection().state.row.label ?? '' }));
      if (deps.friends) body.append(sheetItem('share', 'رشّح هذا الفصل', openShareChapter));
      if ($ctx.hub && !$ctx.tg) body.append(sheetItem('users', 'اقرأ مع أصدقائك', openTogetherInvite));
      if ($ctx.tg) body.append(sheetItem('users', 'غرفة القراءة', () => { closeSheet(); $ctx.hub.openPanel(); }));
      if (deps.report) body.append(sheetItem('flag', 'بلّغ عن مشكلة', openReport));
    });
  }

  function segmented(label, options, value, onPick) {
    const wrap = el('div', 'rd-setting');
    wrap.append(el('div', 'rd-setting-label', label));
    const seg = el('div', 'rd-seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', label);
    for (const [v, text, icon] of options) {
      const b = el('button', 'rd-seg-item');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(v === value));
      if (icon) b.innerHTML = glyph(icon, { size: 20 });
      b.append(el('span', null, text));
      b.onclick = () => onPick(v);
      seg.append(b);
    }
    wrap.append(seg);
    return wrap;
  }

  function toggleRow(label, hint, value, onChange) {
    const row = el('label', 'rd-switch-row');
    const texts = el('div');
    texts.append(el('span', null, label));
    if (hint) texts.append(el('small', null, hint));
    row.append(texts);
    const input = el('input');
    input.type = 'checkbox';
    input.className = 'switch-input';
    input.setAttribute('role', 'switch');
    input.checked = value;
    input.onchange = () => onChange(input.checked);
    row.append(input);
    return row;
  }

  function openSettings() {
    const change = (key, value) => {
      const before = settings.mode;
      settings[key] = value;
      saveSettings(settings);
      applySettings();
      if (key === 'mode' && before !== value && readerTogetherSection().state.slots.length) {
        const at = readerTogetherSection().state.current;
        requestAnimationFrame(() => jumpTo(at, false));
      }
      openSettings();
    };
    openSheet((body) => {
      body.append(el('h3', null, 'إعدادات القارئ'));
      body.append(
        segmented('طريقة القراءة', [['vertical', 'تمرير عمودي', 'scroll'], ['paged', 'صفحة صفحة', 'pages']], settings.mode, (v) => change('mode', v)),
      );
      if (settings.mode === 'paged') {
        body.append(segmented('ملاءمة الصفحة', [['width', 'العرض', 'fitWidth'], ['height', 'الشاشة', 'fitHeight']], settings.fit, (v) => change('fit', v)));
      }
      body.append(segmented('المسافة بين الصفحات', [[0, 'بلا'], [8, 'صغيرة'], [24, 'كبيرة']], settings.gap, (v) => change('gap', v)));
      body.append(toggleRow('التكبير بلمستين', 'لمستان سريعتان تكبّران الصفحة', settings.doubleTapZoom, (v) => change('doubleTapZoom', v)));
      body.append(toggleRow('التكبير بإصبعين', 'افتح إصبعيك على الصفحة لتكبيرها', settings.pinchZoom, (v) => change('pinchZoom', v)));
      body.append(
        segmented(
          'تجهيز الفصل التالي',
          [['smart', 'ذكي'], ['wifi', 'Wi‑Fi فقط'], ['always', 'دائمًا'], ['never', 'أوقف']],
          settings.prefetch,
          (v) => change('prefetch', v),
        ),
      );
      const hint = el('p', 'rd-setting-hint', 'الذكي يجهّز الفصل كاملًا على Wi‑Fi، وقائمة صفحاته فقط على بيانات الجوال أو مع توفير البيانات.');
      body.append(hint);
    });
  }

  function openInfo() {
    const r = readerTogetherSection().state.row;
    openSheet((body) => {
      const t = el('h3', null, chapterLabel(r));
      t.dir = 'auto';
      body.append(t);
      const grid = el('div', 'info-grid');
      grid.style.marginTop = '12px';
      const pairs = [
        ['العمل', ctx.title],
        ['المصدر', labelOf(r) || '—'],
        ['الصفحات', readerTogetherSection().state.pages.length ? String(readerTogetherSection().state.pages.length) : '—'],
        ['المترجم', r.chapter?.scanlator || '—'],
        ['تاريخ الرفع', r.chapter?.dateUpload ? new Date(r.chapter.dateUpload).toLocaleDateString('ar', { numberingSystem: 'latn' }) : '—'],
        ['حالتك', isChapterRead(sync, ref, $ctx.keyOf(r)) ? 'مقروء' : 'غير مقروء'],
      ];
      for (const [a, b] of pairs) {
        const d = el('div', 'info-box');
        const v = el('div', 'info-value', b);
        v.dir = 'auto';
        d.append(el('div', 'info-label', a), v);
        grid.append(d);
      }
      body.append(grid);
    });
  }

  /**
   * العمل الحي لا لقطته عند الفتح (#323 U-27): المصادر التي تصل بعد الضغطة تدخل التجاوز التلقائي
   * و«مصدر آخر». `ctx.getWork` من القشرة يعيد آخر نسخة من العمل نفسه.
   */
  const workNow = () => ctx.getWork?.() ?? ctx.work;

  // ‹2› stateful statements in between stay in reader.js
  function openTogetherInvite() {
    closeSheet();
    const row = readerTogetherSection().state.row;
    const n = Number(row?.number);
    if (!row || !Number.isFinite(n)) return toast('هالفصل ما له رقم، ما نقدر نقرأه معًا');
    $ctx.hub.openInvite({
      kind: 'manga',
      key: `manga:${ref}#${n}`,
      label: `${ctx.title} — ${chapterLabel(row)}`,
      seriesRef: ref,
      title: ctx.title,
      cover: $ctx.readingOwner.coverUrl,
      chapter: n,
    }, { onStarted: (session) => attachTogether(session) });
  }

  function openShareChapter() {
    openShareSheet({
      sync,
      friends: deps.friends?.() ?? [],
      openSheet,
      closeSheet,
      sheetBody: () => $ctx.q('rdSheetBody'),
      toast,
      work: { ref, title: ctx.title, cover: ctx.work?.coverImage?.large ?? readerTogetherSection().state.row.manga?.thumbnailUrl ?? null },
      chapter: {
        label: chapterLabel(readerTogetherSection().state.row),
        number: Number.isFinite(readerTogetherSection().state.row.number) && readerTogetherSection().state.row.number >= 0 ? readerTogetherSection().state.row.number : null,
      },
    });
  }

  const REPORTS = [
    ['CHAPTER_WONT_OPEN', 'الفصل ما يفتح'],
    ['MISSING_PAGE', 'صفحة ناقصة'],
    ['WRONG_ORDER', 'ترتيب الصفحات خطأ'],
    ['WRONG_CHAPTER', 'الفصل غلط'],
    ['LOW_QUALITY', 'جودة الصور ضعيفة'],
    ['OTHER', 'شيء ثاني'],
  ];

  function openReport() {
    openSheet((body) => {
      body.append(el('h3', null, 'وش المشكلة؟'));
      for (const [kind, label] of REPORTS) {
        body.append(
          sheetItem('flag', label, async () => {
            closeSheet();
            try {
              await deps.report({
                kind,
                seriesRef: ref,
                chapterRef: $ctx.keyOf(readerTogetherSection().state.row),
                sourceId: readerTogetherSection().state.row.sourceId,
                pageIndex: kind === 'MISSING_PAGE' || kind === 'LOW_QUALITY' ? readerTogetherSection().state.current : undefined,
              });
              toast('وصل البلاغ، شكرًا');
            } catch {
              toast('ما قدرنا نرسل البلاغ الآن');
            }
          }),
        );
      }
    });
  }

  return { openMenu, openTogetherInvite, workNow };
}
