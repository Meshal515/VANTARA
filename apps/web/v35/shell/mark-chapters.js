// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { isNewChapter, releaseBeat, rowsForMark, teamName } from '../manga-work.js';
import { glyph } from '../icons.js';
import { editionRows } from '../works.js';
import { chapterKeyOf, isChapterRead, mainChapters, markChapter } from '../reading.js';
import { countLabel } from '../plural.js';

export function createMarkChapters(ctx) {
  const { chapterNumberText, deps, el, latestChapter, markRows, plainChapterName, recordChapterView, refreshChaptersSoon, renderChapters, sync, titleOf, toast } = ctx;
  // live: closeSheet, currentPage, openSheet, q, state, together

  // ── «علّم فصول»: وضع تحديد فوق القائمة أو الشبكة في الأنماط الأربعة ──
  // لمسة الفصل تحدّده بدل أن تفتحه؛ والشريط السفلي: مقروء، غير مقروء، كل ما قبله، ما بينهما.
  // الحفظ بالآلية نفسها (chapter.markMany في الطابور، والطبقة المتفائلة تعرضه فورًا).

  function enterMarkMode() {
    const w = ctx.state.current;
    if (!w?._chapters?.length) return toast('انتظر لين تجهز الفصول');
    ctx.state.marking = { picked: new Map() };
    const page = ctx.q('detail');
    page.classList.add('mw-marking');
    // «المعرض»: الفصول في تبويبها
    const tab = ctx.q('detailTabs')?.querySelector('[data-tab="chapters"]');
    if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
    let bar = ctx.q('markBar');
    if (!bar) {
      bar = el('div', 'mw-selbar');
      bar.dataset.motionFixed = '';
      bar.id = 'markBar';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'علّم فصول');
      page.append(bar);
    }
    paintMarkBar();
    renderChapters(w);
    ctx.q('chapterPanel')?.scrollIntoView({ block: 'start', behavior: 'instant' });
    window.scrollBy({ top: -76, behavior: 'instant' });
  }

  function exitMarkMode() {
    if (!ctx.state.marking) return;
    ctx.state.marking = null;
    ctx.q('detail')?.classList.remove('mw-marking');
    ctx.q('markBar')?.remove();
    if (ctx.state.current?._chapters && ctx.currentPage() === 'detail') renderChapters(ctx.state.current);
  }

  function toggleMarkPick(w, r) {
    const key = chapterKeyOf(String(w.id), r);
    const picked = ctx.state.marking.picked;
    if (picked.has(key)) picked.delete(key);
    else picked.set(key, r);
    paintMarkBar();
    renderChapters(w);
  }

  function paintMarkBar() {
    const bar = ctx.q('markBar');
    const m = ctx.state.marking;
    if (!bar || !m) return;
    const w = ctx.state.current;
    const picked = [...m.picked.values()];
    const n = picked.length;
    const btn = (label, run, { primary = false, enabled = true } = {}) => {
      const b = el('button', `mw-selbtn${primary ? ' is-primary' : ''}`, label);
      b.type = 'button';
      b.disabled = !enabled;
      b.onclick = run;
      return b;
    };
    const head = el('div', 'mw-selhead');
    head.append(el('span', null, n ? `حدّدت ${countLabel(n, 'chapter')}` : 'المس الفصول لتحديدها'));
    const close = el('button', 'mw-selclose');
    close.type = 'button';
    close.innerHTML = glyph('close', { size: 20 });
    close.setAttribute('aria-label', 'أنهِ التحديد');
    close.onclick = exitMarkMode;
    head.append(close);
    const all = w?._chapters ?? [];
    const apply = (rows, read, done) => {
      if (!rows.length) return;
      const changed = markRows(w, rows, read, read ? latestChapter(rows) : null);
      exitMarkMode();
      toast(changed ? done(changed) : read ? 'كلها مقروءة من قبل' : 'لا فصل معلّم فيها');
    };
    const acts = el('div', 'mw-selacts');
    acts.append(
      btn('مقروء', () => apply(rowsForMark(all, picked), true, (c) => `علّمت ${countLabel(c, 'chapter')} مقروءة`), { primary: true, enabled: n > 0 }),
      btn('غير مقروء', () => apply(rowsForMark(all, picked), false, (c) => `ألغيت تعليم ${countLabel(c, 'chapter')}`), { enabled: n > 0 }),
      btn('كل ما قبله', () => apply(rowsForMark(all, picked, 'upTo'), true, (c) => `علّمت ${countLabel(c, 'chapter')} حتى الفصل ${chapterNumberText(picked[0])}`), { enabled: n === 1 }),
      btn('ما بينهما', () => {
        // يحدّد كل ما بين الفصلين، ثم تختار مقروء أو غير مقروء
        for (const r of rowsForMark(all, picked, 'between')) m.picked.set(chapterKeyOf(String(w.id), r), r);
        paintMarkBar();
        renderChapters(w);
      }, { enabled: n === 2 }),
    );
    bar.replaceChildren(head, acts);
  }

  /** علامة الفصل في نهاية صفّه: زرّ يعلّمه مقروءًا أو يلغيه، وشكله حالة الفصل. */
  function markButton(w, r, { isNext, onPaint }) {
    const ref = String(w.id);
    const eye = el('button', 'st');
    eye.type = 'button';
    const paint = (on) => {
      eye.classList.toggle('st--read', on);
      eye.setAttribute('aria-pressed', String(on));
      eye.innerHTML = on
        ? glyph('check', { size: 18 })
        : isNext
          ? '<span class="mw-here">وصلت هنا</span>'
          : isNewChapter(r, on)
            ? '<span class="mw-new">جديد</span>'
            : '<i class="mw-ring"></i>';
      const label = on ? 'مقروء — المس لإلغاء التعليم' : 'علّمه مقروءًا';
      eye.setAttribute('aria-label', label);
      eye.title = label;
      onPaint(on);
    };
    eye.onclick = (e) => {
      e.stopPropagation();
      const on = !isChapterRead(sync, ref, chapterKeyOf(ref, r));
      markChapter(sync, ref, r, on);
      if (on) recordChapterView(w, r);
      paint(on);
      // العلامة والتقدّم وزرّ «تابع» والشبكة تتبعها في الحال، في كل نمط
      refreshChaptersSoon(w);
    };
    return { eye, paint };
  }

  /** صف فصل كما في النموذج: الرقم كبيرًا، ثم «الفصل N» (أو عنوانه) وتاريخه، ثم حالته. */
  /** «ويبتوني»: «يصدر أسبوعيًا · القادم 8 أبريل» من تواريخ الفصول الصحيحة، للعمل المستمر وحده. */
  function paintReleaseBeat(w, rows) {
    const host = ctx.q('releaseBeat');
    if (!host) return;
    const done = [ctx.state.detailFacts?.status, w.status].some((x) => /FINISHED|CANCELLED|COMPLETED|ENDED|HIATUS|مكتمل|منته|متوقف/i.test(String(x ?? '')));
    const beat = done ? null : releaseBeat(mainChapters(rows).map((r) => Number(r.chapter?.dateUpload)));
    // المكان محجوز في كل حال (manga.css): الإخفاء بالظهور لا بالإزالة، فلا يتحرك ما تحته
    host.toggleAttribute('data-off', !beat);
    host.setAttribute('aria-hidden', beat ? 'false' : 'true');
    if (!beat) return host.replaceChildren();
    const when = beat.next ? new Date(beat.next).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long' }) : null;
    const every = beat.weekly ? 'أسبوعيًا' : `كل ${countLabel(beat.days, 'day')} تقريبًا`;
    host.replaceChildren(el('i'), el('span', null, `يصدر ${every}${when ? ` · القادم ${when}` : ''}`));
  }

  function chapterRow(w, r, isRead, isNext) {
    const row = el('div', `mw-ch${isNext ? ' here' : ''}`);
    const open = el('button', 'mw-ch-open');
    open.type = 'button';
    const num = el('span', 'n', chapterNumberText(r));
    num.dir = 'ltr';
    num.classList.toggle('long', num.textContent.length > 5);
    const name = r.chapter.name || '';
    const when = dateLabel(r.chapter.dateUpload);
    const t = el('span', 't');
    const b = el('b', null, plainChapterName(name) ? `الفصل ${chapterNumberText(r)}` : name);
    b.dir = 'auto';
    // بلا عنوان: الرقم الكبير هو الاسم، فيُرى معه التاريخ والفريق وحدهما (الاسم يبقى للقارئ الآلي)
    row.classList.toggle('plain', plainChapterName(name));
    t.append(b, el('span', null, [r.langLabel, when, teamName(r.chapter.scanlator)].filter(Boolean).join(' · ')));
    open.append(num, t);
    const picked = Boolean(ctx.state.marking?.picked.has(chapterKeyOf(String(w.id), r)));
    if (ctx.state.marking) {
      row.classList.toggle('picked', picked);
      open.setAttribute('aria-pressed', String(picked));
    }
    open.onclick = () => (ctx.state.marking ? toggleMarkPick(w, r) : openChapter(w, r));
    const { eye, paint } = markButton(w, r, { isNext, onPaint: (on) => row.classList.toggle('read', on) });
    paint(isRead);
    row.append(open, eye);
    // RB1: تغيّر التعليم من مزامنة يُرسم على الصف نفسه، لا بإعادة بناء القائمة تحت الإصبع
    row._chapterRow = r;
    row._paintRead = paint;
    return row;
  }

  /**
   * بلوك فصل في «من حيث وقفت» (قرار المالك، 10 نوفمبر): الرقم أعلى، وتحته وقت النشر، ودائرة ○ تعلّمه مقروءًا.
   * لمسة البلوك تفتح الفصل فقط؛ الدائرة وحدها تبدّل التعليم. أُزيلت الضغطة المطوّلة: كانت تعيد رسم الشبكة
   * والإصبع ما زال على الشاشة، فيقع رفعه على عنصر جديد ويبدو التعليم وكأنه أُلغي فورًا.
   */
  function chapterCell(w, r, isRead, isNext) {
    const ref = String(w.id);
    const cell = el('div', 'mw-cell');
    const picked = Boolean(ctx.state.marking?.picked.has(chapterKeyOf(ref, r)));
    const open = el('button', 'mw-cell-open');
    open.type = 'button';
    const num = el('b', 'mw-cell-n', chapterNumberText(r));
    num.dir = 'ltr';
    // فصل من نسخة غير عربية: لغته بدل التاريخ («إنجليزي»)، والعربي كما هو
    open.append(num, el('small', 'mw-cell-t', r.langLabel || dateLabel(r.chapter?.dateUpload) || ' '));
    const mark = el('button', 'mw-cell-mark');
    mark.type = 'button';
    let on = isRead;
    const paint = () => {
      cell.className = `mw-cell${isNext && !on ? ' here' : on ? ' read' : isNewChapter(r, on) ? ' new' : ''}${picked ? ' picked' : ''}`;
      mark.innerHTML = on ? glyph('check', { size: 14 }) : '<i></i>';
      mark.setAttribute('aria-pressed', String(on));
      mark.setAttribute('aria-label', on ? `ألغِ تعليم الفصل ${chapterNumberText(r)}` : `علّم الفصل ${chapterNumberText(r)} مقروءًا`);
      open.setAttribute('aria-label', `افتح الفصل ${chapterNumberText(r)}${on ? '، مقروء' : isNext ? '، وصلت هنا' : ''}`);
    };
    paint();
    open.onclick = () => (ctx.state.marking ? toggleMarkPick(w, r) : openChapter(w, r));
    mark.onclick = (e) => {
      e.stopPropagation();
      on = !on;
      markChapter(sync, ref, r, on);
      if (on) recordChapterView(w, r);
      paint();
      refreshChaptersSoon(w);
    };
    cell.append(open, mark);
    cell._chapterRow = r;
    cell._paintRead = (value) => { if (on !== value) { on = value; paint(); } };
    return cell;
  }

  // منسّق واحد لكل الصفوف: toLocaleDateString يصنع منسّقًا جديدًا لكل فصل، ثلث وقت بناء القائمة
  const DAY = new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short', numberingSystem: 'latn' }), DAY_YEAR = new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short', year: 'numeric', numberingSystem: 'latn' });
  function dateLabel(ms) {
    if (!ms) return '';
    const days = Math.floor((Date.now() - ms) / 86_400_000);
    if (days < 1) {
      // وقت النشر بالساعات في اليوم نفسه («قبل 10 ساعات»)
      const h = Math.floor((Date.now() - ms) / 3_600_000);
      if (h < 1) return 'قبل دقائق';
      return h === 1 ? 'قبل ساعة' : h === 2 ? 'قبل ساعتين' : h <= 10 ? `قبل ${h} ساعات` : `قبل ${h} ساعة`;
    }
    if (days < 2) return 'أمس';
    if (days < 7) return `قبل ${countLabel(days, 'day')}`;
    return (days > 330 ? DAY_YEAR : DAY).format(ms);
  }

  // ‹2› stateful statements in between stay in shell.js
  function openChapter(w, row, { inviteTogether = false } = {}) {
    // المصدر المختار يقرأ فصوله هو؛ الذكي يمرّ على الأفضل لكل فصل
    // آخر نسخة من العمل نفسه: المصادر تصل والقارئ مفتوح (#323 U-27)، والصف قد يكون رُسم قبلها
    const getWork = () => (ctx.state.current && String(ctx.state.current.id) === String(w.id) ? ctx.state.current : w);
    w = getWork();
    const rows = ctx.state.chapterSource ? editionRows(w, ctx.state.chapterSource) : w._chapters;
    const local = ctx.state.localManga && String(ctx.state.localManga.ref) === String(w.id) ? ctx.state.localManga : null;
    deps.openReader({ seriesRef: String(w.id), title: titleOf(w), work: w, getWork, rows, row, sourceLocked: Boolean(ctx.state.chapterSource) || Boolean(local), inviteTogether, ...(local ? { engine: local.engine, offline: true } : {}) });
  }

  /**
   * «اقرأ مع أصدقائك» من صفحة العمل: اختر الفصل (تابع / الأول / الأحدث / أي رقم)،
   * فيفتح القارئ عليه وتظهر ورقة الدعوة مباشرة (من تدعو، متزامنة أو منفصلة).
   * في المنفصلة كل واحد يقرأ بمصدره وفصله؛ في المتزامنة الكل على صفحة المضيف.
   */
  function readTogetherCurrent() {
    const w = ctx.state.current;
    if (!w) return;
    // حساب محلي: لا أصدقاء ولا خادم يجمع الغرفة. كان يختار الفصل ثم يقف أمام «اختر من تدعو» بلا أحد
    if (sync.localMode) return toast('القراءة مع الأصدقاء تحتاج حسابًا في خادم: الإعدادات، ثم «الحساب والأمان»، ثم «واجهة الخوادم»');
    const rows = (ctx.state.chapterSource ? editionRows(w, ctx.state.chapterSource) : w._chapters) ?? [];
    if (!rows.length) return toast('لم تصل الفصول بعد، لحظة');
    if (ctx.together.session) return toast('أنت في غرفة الآن؛ اطلع منها أولًا');
    const byNumber = [...rows].filter((r) => Number.isFinite(Number(r.number))).sort((a, b) => Number(a.number) - Number(b.number));
    const go = (row) => { ctx.closeSheet(); openChapter(w, row, { inviteTogether: true }); };
    ctx.openSheet((body) => {
      body.classList.add('rt-sheet');
      const head = el('div', 'rt-head');
      head.append(el('h3', null, 'اقرأ مع أصدقائك'), el('p', null, 'اختر الفصل، ثم من تدعو وطريقة القراءة'));
      body.append(head);
      const quick = el('div', 'rt-quick');
      const pick = (label, sub, row, primary = false) => {
        if (!row) return;
        const b = el('button', `rt-pick${primary ? ' is-primary' : ''}`);
        b.type = 'button';
        b.append(el('b', null, label), el('span', null, sub));
        b.onclick = () => go(row);
        quick.append(b);
      };
      const next = ctx.state.nextRow;
      pick('تابع', next ? `الفصل ${next.number}` : '', next, true);
      if (byNumber[0] && byNumber[0] !== next) pick('من البداية', `الفصل ${byNumber[0].number}`, byNumber[0]);
      const latest = byNumber.at(-1);
      if (latest && latest !== next) pick('الأحدث', `الفصل ${latest.number}`, latest);
      body.append(quick);
      // أي فصل: رقم مباشر، أو من الشبكة
      const form = el('form', 'rt-number');
      const input = el('input', 'search-input');
      input.type = 'number';
      input.inputMode = 'decimal';
      input.placeholder = 'رقم الفصل';
      input.setAttribute('aria-label', 'رقم الفصل');
      const goBtn = el('button', 'btn btn-primary', 'افتح');
      goBtn.type = 'submit';
      form.append(input, goBtn);
      form.onsubmit = (e) => {
        e.preventDefault();
        const n = Number(input.value);
        const row = byNumber.find((r) => Number(r.number) === n);
        if (!row) return toast(`لم نجد الفصل ${input.value}`);
        go(row);
      };
      body.append(form);
      const grid = el('div', 'rt-grid');
      for (const row of byNumber.slice().reverse()) {
        const b = el('button', `rt-ch${row === next ? ' is-next' : ''}`, String(row.number));
        b.type = 'button';
        b.onclick = () => go(row);
        grid.append(b);
      }
      body.append(grid);
    });
  }

  return { chapterCell, chapterRow, enterMarkMode, exitMarkMode, openChapter, paintReleaseBeat, readTogetherCurrent };
}
