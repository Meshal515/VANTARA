// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { isChapterRead } from '../reading.js';
import { chapterLabel } from '../reader-core.js';
import { prefState, resetPref } from '../../lib/prefs.js';
import { READER_IDS, READ_BACKGROUNDS, READ_PREFS, WORK_READ, readerSettings, setReader } from '../../lib/tune/reading.js';
import { openReport } from '../problem-report.js';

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
      if (deps.recommend) body.append(sheetItem('send', 'رشّح هذا الفصل', openShareChapter));
      if ($ctx.hub && !$ctx.tg) body.append(sheetItem('users', 'اقرأ مع أصدقائك', openTogetherInvite));
      if ($ctx.tg) body.append(sheetItem('users', 'غرفة القراءة', () => { closeSheet(); $ctx.hub.openPanel(); }));
      body.append(sheetItem('flag', 'أبلغ عن مشكلة', () => openReport({ sync, openSheet, closeSheet, el, toast, screen: `القارئ: ${[ctx.title, chapterLabel(readerTogetherSection().state.row)].filter(Boolean).join(' · ')}` })));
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

  /** لهذا العمل أو لكل الأعمال: يبدأ بالعمل حين له ضبط يخصه. */
  let scope = null;
  const ownWork = () => WORK_READ.some((id) => prefState(id, { work: $ctx.settingsWork }).from === 'work');
  function change(key, value) {
    const before = settings.mode;
    setReader(key, value, scope === 'work' ? { work: $ctx.settingsWork, title: ctx.title } : {});
    // ضبط يخص العمل يغلب العام: من اختار «كل الأعمال» يريد أن يراه هنا أيضًا
    if (scope === 'all') for (const id of WORK_READ) if (id === READER_IDS[key]) resetPref(id, { work: $ctx.settingsWork });
    Object.assign(settings, readerSettings($ctx.settingsWork));
    applySettings();
    if (key === 'mode' && before !== value && readerTogetherSection().state.slots.length) {
      const at = readerTogetherSection().state.current;
      requestAnimationFrame(() => jumpTo(at, false));
    }
  }
  /** ما يغيّر الصفحة التي أمامك. ما هو عادة (التكبير، وأزرار الصوت، والفصل التالي) في الإعدادات › القراءة وحدها. */
  function openSettings() {
    scope ??= ownWork() ? 'work' : 'all';
    const paged = settings.mode === 'paged', big = innerWidth >= 700;
    const pick = (key, label, icons = {}) => segmented(label, READ_PREFS.find((d) => d.id === READER_IDS[key]).options.map((o) => [key === 'gap' ? Number(o.id) : o.id, o.name, icons[o.id]]), settings[key], (v) => { change(key, v); openSettings(); });
    openSheet((body) => {
      body.append(el('h3', null, 'إعدادات القراءة'));
      body.append(segmented('أين يسري', [['work', 'هذا العمل'], ['all', 'كل الأعمال']], scope, (v) => { scope = v; openSettings(); }));
      body.append(pick('mode', 'طريقة القراءة', { vertical: 'scroll', paged: 'pages' }));
      if (paged) body.append(pick('dir', 'اتجاه الصفحات'), pick('fit', 'مقاس الصفحة', { width: 'fitWidth', height: 'fitHeight' }));
      if (paged && big) body.append(toggleRow('صفحتان معًا', 'والشاشة بالعرض. الغلاف وحده.', settings.double, (v) => change('double', v)));
      if (!paged) body.append(pick('gap', 'المسافة بين الصفحات'));
      if (!paged && big) body.append(pick('width', 'عرض الصفحات'));
      const colors = el('div', 'rd-setting'), row = el('div', 'tn-colors');
      row.setAttribute('role', 'radiogroup');
      row.setAttribute('aria-label', 'ما حول الصفحة');
      for (const c of READ_BACKGROUNDS) {
        const b = el('button', `tn-color${c.id === settings.bg ? ' is-on' : ''}`);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(c.id === settings.bg));
        b.setAttribute('aria-label', c.name);
        b.style.setProperty('--sw', c.hex);
        b.onclick = () => { change('bg', c.id); openSettings(); };
        row.append(b);
      }
      colors.append(el('div', 'rd-setting-label', 'ما حول الصفحة'), row);
      const light = el('label', 'rd-setting rd-light');
      const input = Object.assign(el('input'), { type: 'range', min: 25, max: 100, step: 5, value: settings.dim });
      input.setAttribute('aria-label', 'السطوع داخل القارئ');
      input.oninput = () => change('dim', Number(input.value));
      light.append(el('span', 'rd-setting-label', 'السطوع'), input);
      body.append(colors, light, el('p', 'rd-setting-hint', 'التكبير واللمس وأزرار الصوت وتجهيز الفصل التالي في الإعدادات، «القراءة».'));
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
    if (!row || !Number.isFinite(n)) return toast('لا رقم لهذا الفصل، فلا تمكن قراءته معًا');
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

  /** من القارئ: الفصل الذي أمامك هو المكان. الورقة نفسها من صفحة العمل، على سطح القارئ. */
  function openShareChapter() {
    const row = readerTogetherSection().state.row;
    deps.recommend({
      ref, title: ctx.title, cover: ctx.work?.coverImage?.large ?? row.manga?.thumbnailUrl ?? null,
      at: { label: chapterLabel(row), number: Number.isFinite(row.number) && row.number >= 0 ? row.number : null },
    }, { openSheet, closeSheet, toast });
  }

  return { openMenu, openTogetherInvite, workNow };
}
