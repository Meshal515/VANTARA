// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { chapterGroups, groupIndexOf, TABBED_LOOKS, teamName } from '../manga-work.js';
import { glyph } from '../icons.js';
import { displayName, editionRows, resetSources } from '../works.js';
import { setTranslation, translationOn } from '../reader-translate.js';
import engine from '../../lib/extension-engine.js';
import { chapterKeyOf, continueChapter, isChapterRead, mainChapters, sameChapterKey, startChapter } from '../reading.js';
import { normalizeTitle } from '../../lib/catalog.js';
import { modelsStatus, notificationPermission } from '../../lib/translation-native.js';
import { BLOCK_TEXT, createJob, foreignSources, estimateMinutes, finishedText, pickChapters, progressOf, readPace } from '../../lib/translate-jobs.js';
import { isEnglishRow, isForeignRow } from '../../lib/translate-learn.js';
import { countLabel } from '../plural.js';
import { refsOf, splitRefs } from '../../lib/manga-alias-store.js';
import { agoAr } from '../updates-view.js';

/**
 * سطر زر القراءة: الفصل ومصدره. والمصادر تُجمع واحدًا بعد واحد، فالمصدر يُكتب مرة حين يُحسم: كان يتبدل تحت الإصبع خمس مرات في
 * ثلاث ثوانٍ (مقطع المالك، 31 ديسمبر 2026، 0:50).
 */
export const readLine = (chapter, source, settled) => [chapter, settled ? source : ''].filter(Boolean).join(' · ');

export function createChapterTranslation(ctx) {
  const { el, lookIs, openWork, renderChapters, renderTranslateToggle, sheetItem, sync, titleOf, toast, workFromRef } = ctx;
  // live: closeSheet, openSheet, q, state, translationJobs, workVerify

  // ───────────────── ترجمة الفصول مقدمًا ─────────────────
  // زر الترجمة في صفحة العمل: الترجمة أثناء القراءة، أو تجهيز فصول كاملة في
  // الخلفية (الطابور في lib/translate-jobs.js، والإشعار من خدمة أندرويد).

  const chaptersWord = (n) => (n === 1 ? 'فصل واحد' : n === 2 ? 'فصلين' : `${n} فصول`);

  const pagesWord = (n) => (n === 1 ? 'صفحة واحدة' : n === 2 ? 'صفحتين' : `${n} صفحة`);

  /** بطاقة مهمة: التقدّم، والحالة، وإيقاف/استئناف/إلغاء. */
  function jobCard(job) {
    const card = el('div', 'tl-job');
    const p = progressOf(job);
    const head = el('div', 'tl-job__head');
    head.append(el('strong', null, job.title));
    const first = job.chapters[0]?.number;
    const last = job.chapters[job.chapters.length - 1]?.number;
    head.append(el('small', null, `${first === last ? `الفصل ${first}` : `الفصول ${first}–${last}`} · ${job.mode === 'fast' ? 'أسرع' : 'أعلى جودة'}`));
    const bar = el('div', 'tl-job__bar');
    const fill = el('span');
    fill.style.width = `${Math.round((job.status === 'done' && !p.failed && !p.unreachable ? 1 : p.ratio) * 100)}%`;
    bar.append(fill);
    const state_ =
      job.status === 'done'
        ? p.failed || p.unreachable
          ? finishedText(job)
          : `اكتملت: ${chaptersWord(job.chapters.length)} جاهزة للقراءة`
        : job.status === 'paused'
          ? job.reason
            ? BLOCK_TEXT[job.reason] ?? 'متوقفة'
            : `متوقفة · ${p.done}/${p.total || '…'} صفحة`
          : p.total
            ? `${p.done}/${p.total} صفحة · ${chaptersWord(p.chaptersDone)} من ${job.chapters.length}${p.unknown ? ' (نحسب الباقي)' : ''}`
            : 'نجهّز الفصول…';
    const actions = el('div', 'tl-job__actions');
    const act = (label, run, cls = 'btn btn-secondary') => {
      const b = el('button', cls, label);
      b.type = 'button';
      b.onclick = run;
      actions.append(b);
    };
    if (job.status === 'running') act('إيقاف مؤقت', () => ctx.translationJobs.pause(job.id));
    if (job.status === 'paused') act('استئناف', () => ctx.translationJobs.resume(job.id), 'btn btn-primary');
    if (job.status !== 'done') act('إلغاء', () => ctx.translationJobs.cancel(job.id));
    else act('إزالة من القائمة', () => ctx.translationJobs.cancel(job.id));
    card.append(head, bar, el('p', 'tl-job__state', state_), actions);
    return card;
  }

  // ‹2› stateful statements in between stay in shell.js
  /**
   * «ترجم فصولًا مقدمًا»: المصدر (بأي لغة غير العربية)، من فصل إلى فصل، عدد الصفحات
   * والحصة والوقت المتوقع، والوضع (أعلى جودة / أسرع)، ثم ابدأ.
   */
  function openTranslateAhead(w, preset = null) {
    const ref = String(w.id);
    const sources = (w._sources ?? []).filter(isForeignRow).sort((a, b) => isEnglishRow(b) - isEnglishRow(a));
    // لغة واحدة لكل المصادر: لا داعي لتكرارها على كل زر
    const tongues = new Set(sources.map((x) => x.lang)).size;
    let alive = true;
    ctx.openSheet((body) => {
      body.append(el('h3', null, 'ترجم فصولًا مقدمًا'));
      if (!sources.length) {
        body.append(el('p', null, 'كل فصول هذا العمل عربية. لا شيء يحتاج ترجمة.'));
        return () => (alive = false);
      }
      const intro = el('p', 'tl-ahead__note', 'اختر الفصول، واقرأ شيئًا آخر. تعود فتجدها جاهزة بلا انتظار.');
      body.append(intro);

      let sourceId = sources[0].sourceId;
      let mode = 'quality';
      const rowsOf = (sid) => editionRows(w, sid);
      const range = (sid) => foreignSources(rowsOf(sid))[0] ?? { min: 0, max: 0, count: 0 };

      // المصدر
      body.append(el('div', 'field-label tl-ahead__label', 'المصدر'));
      const srcSeg = el('div', 'segmented tl-ahead__sources');
      body.append(srcSeg);

      // من / إلى
      const field = (label) => {
        const f = el('label', 'field');
        f.append(el('span', 'field-label', label));
        const input = el('input', 'field-input');
        input.type = 'number';
        input.inputMode = 'decimal';
        input.step = 'any';
        f.append(input);
        return { f, input };
      };
      const from = field('من الفصل');
      const to = field('إلى الفصل');
      const pair = el('div', 'tl-ahead__range');
      pair.append(from.f, to.f);
      body.append(pair);

      // الوضع
      body.append(el('div', 'field-label tl-ahead__label', 'الوضع'));
      const modeSeg = el('div', 'segmented');
      const modeNote = el('p', 'tl-ahead__note');
      for (const [value, label] of [['quality', 'أعلى جودة'], ['fast', 'أسرع']]) {
        const b = el('button', null, label);
        b.type = 'button';
        b.onclick = () => {
          mode = value;
          paintMode();
          void recount();
        };
        modeSeg.append(b);
      }
      const paintMode = () => {
        for (const b of modeSeg.children) b.setAttribute('aria-pressed', String(b.textContent === (mode === 'fast' ? 'أسرع' : 'أعلى جودة')));
        modeNote.textContent =
          mode === 'fast'
            ? 'نفس لونا بدون تفكير: أسرع، وأحيانًا أخطاء أكثر. زين لفصول الأكشن قليلة الكلام.'
            : 'لونا بكامل تركيزها: أدق ترجمة، وتأخذ وقتًا أطول قليلًا.';
      };
      body.append(modeSeg, modeNote);

      // الملخص: الفصول، الصفحات، الحصة، الوقت
      const summary = el('div', 'tl-ahead__summary');
      body.append(summary);
      const keep = el('p', 'tl-ahead__note', 'يمكنك إطفاء الشاشة واستعمال تطبيقات أخرى، لكن لا تغلق VANTARA من قائمة التطبيقات. يظهر لك إشعار بالتقدّم، وإن انقطع شيء يكمل من الصفحة نفسها.');
      body.append(keep);
      const start = el('button', 'btn btn-block btn-primary', 'ابدأ الترجمة');
      start.type = 'button';
      body.append(start);

      const counts = {};
      let usage = null;
      let counting = 0;
      void sync
        .translation('/v1/translate/usage')
        .then((res) => {
          if (res.status === 200) usage = res.body;
          paintSummary();
        })
        .catch(() => {});

      const chosen = () => pickChapters(rowsOf(sourceId), sourceId, from.input.value, to.input.value);
      function paintSummary() {
        if (!alive) return;
        const rows = chosen();
        summary.replaceChildren();
        if (!rows.length) {
          summary.append(el('p', null, 'لا فصول في هذا النطاق عند هذا المصدر.'));
          start.disabled = true;
          return;
        }
        start.disabled = false;
        const known = rows.filter((r) => Number.isFinite(counts[chapterKeyOf(ref, r)]));
        const pages = known.reduce((n, r) => n + counts[chapterKeyOf(ref, r)], 0);
        const allKnown = known.length === rows.length;
        const approx = allKnown ? pages : known.length ? Math.round((pages / known.length) * rows.length) : null;
        summary.append(el('strong', null, `${chaptersWord(rows.length)} · ${approx === null ? 'نحسب الصفحات…' : `${allKnown ? '' : 'تقريبًا '}${pagesWord(approx)}`}`));
        if (usage?.limit) {
          const chapterLimit = usage.chapterLimit ?? 100;
          const chaptersUsed = usage.chapters ?? 0;
          summary.append(
            el('small', null, `حصتك هذا الأسبوع: ${usage.used} من ${usage.limit} صفحة · ${chaptersUsed} من ${chapterLimit} فصل. تتوقف حين تتجاوز الاثنين فقط، والفصل الذي بدأته يكتمل. الصفحات المترجمة من قبل لا تُحسب.`),
          );
          const pagesOver = approx !== null && usage.used + approx > usage.limit;
          const chaptersOver = chaptersUsed + rows.length > chapterLimit;
          if (pagesOver && chaptersOver) summary.append(el('small', 'tl-ahead__warn', 'الحصة لا تكفي كل هذه الفصول: يترجم حتى يصل الحد ويتوقف، ويكمل من الصفحة نفسها بعد تجددها الخميس.'));
          if (usage.budgetUsd && usage.spentUsd >= usage.budgetUsd * 0.8) {
            summary.append(el('small', 'tl-ahead__warn', `الترجمة قريبة من سقف الشهر للتطبيق كله (${Math.round(usage.spentUsd * 3.75)} من ${Math.round(usage.budgetUsd * 3.75)} ريال).`));
          }
        }
        const pace = readPace()[mode];
        const minutes = approx === null ? null : estimateMinutes(approx, pace);
        summary.append(el('small', null, minutes === null ? 'الوقت المتوقع يتضح بعد أول صفحات تترجمها.' : `الوقت المتوقع: حوالي ${minutes < 60 ? `${minutes} دقيقة` : `${Math.round(minutes / 6) / 10} ساعة`}.`));
      }

      /** عدد صفحات الفصول المختارة، أربعة فصول معًا، والملخص يتحدّث أولًا بأول. */
      async function recount() {
        const ticket = ++counting;
        paintSummary();
        const queue = chosen().filter((r) => !Number.isFinite(counts[chapterKeyOf(ref, r)])).slice(0, 200);
        const worker = async () => {
          while (alive && ticket === counting && queue.length) {
            const r = queue.shift();
            try {
              const list = await engine.pages(r.sourceId, r.chapter);
              counts[chapterKeyOf(ref, r)] = list?.length ?? 0;
            } catch {
              // يُحسب وقت الترجمة
            }
            paintSummary();
          }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
      }

      function paintSources() {
        srcSeg.replaceChildren();
        for (const x of sources) {
          const b = el('button', null, tongues > 1 ? x.label : x.label.split(' · ')[0]);
          b.type = 'button';
          b.setAttribute('aria-pressed', String(x.sourceId === sourceId));
          b.onclick = () => {
            sourceId = x.sourceId;
            paintSources();
            setRange();
          };
          srcSeg.append(b);
        }
      }
      function setRange() {
        const r = range(sourceId);
        // من أول فصل ما قرأته عند هالمصدر، عشرة فصول
        const unread = rowsOf(sourceId)
          .filter((row) => Number.isFinite(row.number) && row.number >= 0 && !isChapterRead(sync, ref, chapterKeyOf(ref, row)))
          .sort((a, b) => a.number - b.number)[0];
        const lo = unread?.number ?? r.min;
        const ordered = rowsOf(sourceId).map((row) => row.number).filter((n) => Number.isFinite(n) && n >= lo).sort((a, b) => a - b);
        from.input.value = String(lo);
        to.input.value = String(ordered[Math.min(ordered.length - 1, 9)] ?? r.max);
        // رفيق حدّد النطاق (بعد آخر فصل عربي إلى آخر إنجليزي): يبدأ منه، وتقدر تعدّله
        if (preset && preset.to >= r.min && preset.from <= r.max) {
          from.input.value = String(Math.max(r.min, preset.from));
          to.input.value = String(Math.min(r.max, preset.to));
          preset = null;
        }
        from.input.min = to.input.min = String(r.min);
        from.input.max = to.input.max = String(r.max);
        void recount();
      }
      let debounce = 0;
      for (const input of [from.input, to.input]) {
        input.oninput = () => {
          clearTimeout(debounce);
          debounce = setTimeout(() => void recount(), 350);
        };
      }

      start.onclick = async () => {
        const rows = chosen();
        if (!rows.length) return;
        const models = await modelsStatus().catch(() => null);
        if (!models?.installed) {
          toast('حمّل ملفات الترجمة أول: الإعدادات ← الترجمة');
          return;
        }
        await notificationPermission();
        const label = sources.find((x) => x.sourceId === sourceId)?.label ?? sourceId;
        const pageCounts = {};
        for (const r of rows) {
          const key = chapterKeyOf(ref, r);
          if (Number.isFinite(counts[key])) pageCounts[key] = counts[key];
        }
        ctx.translationJobs.add(createJob({ ref, title: titleOf(w), sourceId, sourceLabel: label, mode, rows, keyOf: (r) => chapterKeyOf(ref, r), pageCounts }));
        // الفصول المجهّزة تُعرض عربية في القارئ حتى في وضع «عند الطلب»
        if (!translationOn(ref)) setTranslation(ref, true);
        renderTranslateToggle(w);
        ctx.closeSheet();
        toast(`بدأت ترجمة ${chaptersWord(rows.length)} في الخلفية. بيطلع لك إشعار بالتقدّم`);
      };

      paintSources();
      paintMode();
      setRange();
      return () => {
        alive = false;
        counting += 1;
      };
    });
  }

  // ‹3› stateful statements in between stay in shell.js
  function chapterMessage(text) {
    ctx.q('chapterPanel').replaceChildren(el('div', 'no-data', text));
  }

  function renderChaptersLoading() {
    const count = ctx.q('chapterCount');
    if (count) count.textContent = ' ';
    // كل ما سيظهر مع الفصول يحجز مكانه الآن بهيكل بشكله (لا شيء يدفع غيره حين تصل)
    const src = ctx.q('sourcesBlock');
    src.hidden = false;
    ctx.q('sourceRow').replaceChildren(...[96, 84, 92].map((wpx) => {
      const chip = el('span', 'source-chip skeleton-inline');
      chip.style.width = `${wpx}px`;
      return chip;
    }));
    const progress = ctx.q('detailProgress');
    if (progress) {
      progress.hidden = false;
      ctx.q('progressFill').style.width = '0%';
      ctx.q('progressText').textContent = ' ';
      ctx.q('progressNote').textContent = '';
    }
    const ranges = ctx.q('chapterRanges');
    if (ranges) {
      ranges.hidden = false;
      ranges.replaceChildren(...[0, 1, 2, 3].map(() => el('span', 'mw-range-skel skeleton-inline')));
    }
    // الهيكل بعدد ما سيأتي: نطاق كامل (50) في الشبكة إن عُرف أن الفصول أكثر، وإلا عددها
    const grid = lookIs('resume');
    const known = Number(ctx.state.current?.chapters) || 0;
    const cells = known ? Math.min(50, known) : 30;
    const list = el('div', grid ? 'mw-grid' : 'mw-chs');
    list.setAttribute('aria-busy', 'true');
    for (let i = 0; i < (grid ? cells : 8); i++) {
      if (grid) list.append(el('span', 'mw-cell skeleton'));
      else {
        const row = el('div', 'mw-ch mw-ch--skel');
        row.innerHTML = '<span class="mw-ch-open"><span class="n"></span><span class="t"><span class="skeleton-line" style="width:40%;margin:0"></span><span class="skeleton-line" style="width:24%"></span></span></span>';
        list.append(row);
      }
    }
    ctx.q('chapterPanel').replaceChildren(list);
    setReadCta(undefined);
  }

  const chapterNumberText = (r) => (Number.isFinite(r?.number) && r.number >= 0 ? String(Math.round(r.number * 10) / 10) : '—');

  /** اسمٌ لا يزيد على الرقم («الفصل 48»، «Chapter 48») لا يُكرَّر: يُكتب «الفصل 48» بالعربي. */
  // اسم فصل بلا معنى زائد: رقم وحده، أو اسم العمل نفسه ثم الرقم («Raising villains the right way - 1»، بلاغ المالك):
  // يُعرض «الفصل 1» بدل تكرار اسم العمل الطويل في الزر وفي صفوف الفصول
  const titleWords = (t) => String(t ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  const plainChapterName = (name) => {
    if (!name || /^\s*(?:الفصل|فصل|chapter|ch\.?|ep\.?)?\s*#?\s*[\d.]+\s*$/i.test(name)) return true;
    const rest = titleWords(name);
    const w = ctx.state.current;
    const titles = [w?.title?.english, w?.title?.romaji, w?.title?.native, w?._work?.title, ...(w?.synonyms ?? [])].map(titleWords).filter((t) => t.length > 2);
    return titles.some((t) => rest.startsWith(t) && /^(?:(?:الفصل|فصل|chapter|ch|ep)\s*)?[\d.\s]*$/i.test(rest.slice(t.length).trim()));
  };

  /**
   * زرّ القراءة: «ابدأ» لمن لم يقرأ، «تابع» لمن قرأ، ومعه الفصل الذي سيُفتح ومصدره («الفصل 143 · Team X»).
   * `undefined` = الفصول تُجمع، `null` = لا فصول. «من حيث وقفت» يكتب رقم الفصل كبيرًا فوقه.
   */
  function setReadCta(next, { started = false } = {}) {
    const btn = ctx.q('readCta');
    const label = ctx.q('readCtaLabel');
    const sub = ctx.q('readCtaSub');
    if (!btn) return;
    ctx.state.storedResume = null;
    btn.disabled = !next;
    // أثناء الجلب (next === undefined) سطر الفصل يحجز مكانه بهيكل ظاهر بعرضه، فيبقى الاسم والسطر متوسطين في الزر
    // ولا يتحرك الاسم حين يصل الفصل. كانت مسافة غير مرئية فيبدو الاسم مرفوعًا عن الوسط (VI2). بلا فصل: السطر يُطوى
    // (:empty في manga.css) فيتوسط الاسم وحده، وارتفاع الزر ثابت.
    const pending = next === undefined;
    sub.replaceChildren();
    const resume = lookIs('resume');
    if (pending) {
      label.textContent = 'جارٍ جمع الفصول';
      const bar = el('span', 'cta-skel');
      bar.setAttribute('aria-hidden', 'true');
      sub.append(bar);
    } else if (next === null) {
      label.textContent = 'لا فصول متاحة';
      // لا فصول ولا نبذة وصلت: هيكل القصة يبقى يلمع بلا نهاية، فيُطوى حتى تصل
      const story = ctx.q('summaryBlock');
      if (story && ctx.state.current?.description === undefined) story.hidden = true;
      if (ctx.q('sourceRow')?.querySelector('.skeleton-inline')) ctx.q('sourcesBlock').hidden = true;
      if (ctx.q('chapterRanges')?.querySelector('.skeleton-inline')) ctx.q('chapterRanges').hidden = true;
    }
    else {
      label.textContent = resume ? (started ? 'تابع الآن' : 'ابدأ الآن') : started ? 'تابع القراءة' : 'ابدأ القراءة';
      const name = next.chapter?.name || '';
      const from = teamName(next.chapter?.scanlator) || (ctx.state.current?._sources ?? []).find((x) => x.sourceId === next.sourceId)?.label || '';
      // الزر قصير وواضح: «الفصل N · المصدر» دائمًا متى عُرف الرقم؛ اسم الفصل الكامل مكانه قائمة الفصول (بلاغ المالك)
      const known = Number.isFinite(next.number) && next.number >= 0;
      sub.textContent = readLine(known || plainChapterName(name) ? `الفصل ${chapterNumberText(next)}` : name, from, ctx.state.sourcesSettled !== false || Boolean(ctx.state.chapterSource));
    }
    if (resume) setResumeHead(next, started);
  }

  /**
   * رأس «من حيث وقفت»: لا يعلن استئنافًا ولا رقمًا قبل معرفة الفصول والتقدم (VI3). أثناء الجلب هيكل محايد
   * (data-pending: النص شفاف بمقاسه فلا يتحرك شيء حين يصل)، ثم الحالة الصحيحة مرة واحدة.
   */
  function setResumeHead(next, started) {
    const num = ctx.q('resumeNum');
    const kick = ctx.q('resumeKick');
    const what = ctx.q('resumeLabel');
    const box = num?.closest('.mw-resume');
    if (!num || !kick || !what || !box) return;
    const pending = next === undefined;
    box.toggleAttribute('data-pending', pending);
    for (const n of [num, kick, what]) n.toggleAttribute('aria-hidden', pending);
    if (pending) {
      num.textContent = '00';
      kick.textContent = 'ابدأ من أول فصل';
      what.textContent = 'الفصل الأول';
    } else if (next === null) {
      num.textContent = '—';
      kick.textContent = started ? 'تابع من حيث وقفت' : 'لم تبدأ بعد';
      what.textContent = 'لا فصول متاحة';
    } else {
      num.textContent = chapterNumberText(next);
      kick.textContent = started ? 'تابع من حيث وقفت' : 'ابدأ من أول فصل';
      what.textContent = started ? 'الفصل التالي' : 'الفصل الأول';
    }
  }

  // ‹4› stateful statements in between stay in shell.js
  function openSourcesSheet(w, sources, failed, pick) {
    ctx.openSheet((body) => {
      body.append(el('h3', null, 'المصادر المتوفرة'));
      const note = el('p', null, 'القارئ الذكي يجمع فصول كل المصادر ويختار لكل فصل أوثق نسخة. اختر مصدرًا لتقرأ فصوله كما هي عنده.');
      note.style.marginBottom = '8px';
      body.append(note);
      const row = (icon, label, count, value) => {
        const b = sheetItem(icon, label, () => {
          ctx.closeSheet();
          pick(value);
        }, { pressed: ctx.state.chapterSource === value });
        if (count !== null) {
          const c = el('span', 'value', countLabel(count, 'chapter'));
          c.style.cssText = 'margin-inline-start:auto;color:var(--text-3);font-size:var(--fs-meta)';
          b.querySelector('.trail')?.before(c) ?? b.append(c);
        }
        return b;
      };
      body.append(row('spark', 'القارئ الذكي', w._chapters?.length ?? 0, null));
      for (const x of sources) body.append(row('layers', x.label, x.count, x.sourceId));
      // فك دمج خاطئ (ID4): نسخة دخلت البطاقة باسم آخر تُفصل عنها. لا شيء يُحذف: علاماتها ومواضعها باقية بمرجعها
      const cardKey = w._work?.key;
      const merged = (w._editions ?? []).map((e) => ({ e, own: normalizeTitle(e.manga?.title) })).filter(({ own }) => cardKey && own && own !== cardKey);
      for (const { e, own } of [...new Map(merged.map((m) => [m.own, m])).values()]) {
        body.append(sheetItem('alert', `«${e.manga.title}» (${displayName(e.label, e.sourceId)}) ليس نفس العمل`, () => {
          ctx.closeSheet();
          if (!splitRefs(`ext:${own}`, `ext:${cardKey}`)) return;
          resetSources();
          toast(`فُصل «${e.manga.title}» عن هذا العمل. علاماته وتقدّمه باقية معه`);
          void openWork(workFromRef(`ext:${cardKey}`, titleOf(w), w._work?.thumbnailUrl));
        }));
      }
      for (const f of failed) {
        const b = el(f.needsVerification ? 'button' : 'div', 'sheet-item');
        if (f.needsVerification) { b.type = 'button'; b.onclick = () => { ctx.closeSheet(); void ctx.workVerify.verifyWorkSource(f); }; }
        b.innerHTML = glyph('alert');
        b.querySelector('.icon').style.color = 'var(--warning)';
        b.append(el('span', null, displayName(f.label, f.sourceId)));
        const c = el('span', null, f.needsVerification ? 'يطلب تحققًا · تحقّق' : f.reason ?? 'لم يرد في الوقت');
        c.style.cssText = 'margin-inline-start:auto;color:var(--text-3);font-size:var(--fs-meta)';
        b.append(c);
        if (!f.needsVerification) b.style.opacity = '.7';
        body.append(b);
      }
    });
  }

  function visibleRows(w) {
    const rows = ctx.state.chapterSource ? editionRows(w, ctx.state.chapterSource) : w._chapters ?? [];
    return ctx.state.chapterNewestFirst ? rows : [...rows].reverse();
  }

  /**
   * الفصل الذي يُكمَل منه: صف التقدم الأحدث لهذا العمل. لم ينتهِ (< 98%) →
   * هو نفسه؛ انتهى → الذي يليه بالترتيب. الفصول من المصدر المعروض نفسه، فلا
   * يُبدَّل المصدر على المستخدم.
   */
  function continueRow(ref, base) {
    const userId = sync.user?.userId;
    const refs = refsOf(ref);
    const rows = sync.rows('progress', (r) => r.user_id === userId && refs.includes(r.series_ref));
    if (!rows.length || !base.length) return null;
    // الترتيب من الأقدم للأحدث؛ مفتاح الفصل بمرجع صفّه نفسه (القديم إن كان منه)
    const ordered = [...base].sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
    return continueChapter(rows, ordered, (row, chapter) => sameChapterKey(row.chapter_key, chapterKeyOf(row.series_ref, chapter)));
  }

  /**
   * آخر فصل وصلت له من تقدمك المحفوظ وحده (التقدم وعلامات القراءة في مرآة حسابك)، بلا حاجة للمصدر. المكتبة والتقدم
   * ملكك: مصدر محجوب أو معطّل أو محذوف لا يخفيهما (بلاغ المالك: «الفصل صفر» وكل المصادر «تحتاج تحققًا»).
   */
  function lastReadChapter(ref) {
    const userId = sync.user?.userId;
    const refs = refsOf(ref);
    let best = null;
    for (const table of ['progress', 'chapter_marks']) {
      for (const r of sync.rows(table, (x) => x.user_id === userId && refs.includes(x.series_ref) && (table === 'progress' || Number(x.read) === 1))) {
        const n = Number(/#n:(-?\d+(?:\.\d+)?)$/.exec(String(r.chapter_key ?? ''))?.[1]);
        if (Number.isFinite(n) && n >= 0 && (best === null || n > best.number || (n === best.number && Number(r.updated_at) > best.at))) best = { number: n, at: Number(r.updated_at) || 0, page: Number(r.page) || 0 };
      }
    }
    return best;
  }

  /**
   * لا فصول الآن (المصادر محجوبة أو غير متاحة): زر «تابع» يبقى بآخر فصل من تقدمك، ولمسه يقول لماذا لا يُفتح ويعرض
   * التحقق أو إعادة المحاولة. لا «لا فصول متاحة» وتقدّمك محفوظ.
   */
  function setStoredCta(w, { verify = null } = {}) {
    const last = lastReadChapter(String(w.id));
    if (!last) { setReadCta(null); ctx.state.storedResume = null; return; }
    setReadCta(null);
    const btn = ctx.q('readCta'), label = ctx.q('readCtaLabel'), sub = ctx.q('readCtaSub');
    if (!btn) return;
    btn.disabled = false;
    label.textContent = 'تابع القراءة';
    sub.textContent = `الفصل ${last.number} · المصدر غير متاح الآن`;
    ctx.state.storedResume = { ref: String(w.id), number: last.number, verify };
  }

  /** آخر مرة قرأت فيها هذا العمل (آخر تقدم محفوظ). */
  function lastReadAt(ref) {
    const userId = sync.user?.userId;
    const refs = refsOf(ref);
    return sync.rows('progress', (r) => r.user_id === userId && refs.includes(r.series_ref)).reduce((t, r) => Math.max(t, Number(r.updated_at) || 0), 0);
  }

  /** شريط التقدّم وسطره بصياغة النمط: «قرأت 142 من 201» ومعه آخر قراءة، أو ما بقي. */
  function paintProgress(w, readCount, total) {
    const box = ctx.q('detailProgress');
    if (!box) return;
    // لم يبدأ بعد: خط فارغ وجملة «لم تبدأ بعد» لا يقولان شيئًا لا يقوله الزر. «من حيث وقفت» تقدمه جزء من بطاقته
    box.hidden = !readCount && !lookIs('resume');
    ctx.q('readCta')?.style.setProperty('--read', (readCount / total).toFixed(4));
    ctx.q('readCta')?.classList.toggle('has-read', readCount > 0);
    ctx.q('progressFill').style.width = `${Math.round((readCount / total) * 100)}%`;
    const left = total - readCount;
    const did = readCount ? `قرأت ${readCount} من ${total}` : 'لم تبدأ بعد';
    let note = '';
    let text = did;
    if (TABBED_LOOKS.includes(ctx.state.detailLook)) text = readCount && left ? `${did} · باقي ${countLabel(left, 'chapter')}` : did;
    else if (lookIs('resume')) note = left ? `باقي ${countLabel(left, 'chapter')}` : 'قرأته كله';
    else {
      const at = readCount ? lastReadAt(String(w.id)) : 0;
      note = at ? `آخر قراءة ${agoAr(at)}` : '';
    }
    ctx.q('progressText').textContent = text;
    ctx.q('progressNote').textContent = note;
  }

  /** نطاقات كل 50 («الملف» و«من حيث وقفت»): الأحدث أولًا مع ترتيب الفصول، ويُفتح على المختار أو الافتراضي. */
  function paintRanges(w, rows, next) {
    const host = ctx.q('chapterRanges');
    if (!host) return { groups: [], at: 0 };
    const groups = chapterGroups(rows.map((r) => Number(r.number)));
    host.hidden = groups.length < 2;
    if (groups.length < 2) {
      host.replaceChildren();
      return { groups: [], at: 0 };
    }
    // «من حيث وقفت» يفتح على نطاق فصلك؛ «الملف» على أول نطاق في الترتيب (الأحدث)
    const fallback = lookIs('resume') && next ? groupIndexOf(groups, Number(next.number)) : ctx.state.chapterNewestFirst ? groups.length - 1 : 0;
    const at = ctx.state.chapterRange !== null && ctx.state.chapterRange < groups.length ? ctx.state.chapterRange : fallback;
    const order = groups.map((_g, i) => i);
    if (ctx.state.chapterNewestFirst) order.reverse();
    host.replaceChildren(
      ...order.map((i) => {
        const [a, b] = groups[i];
        const btn = el('button', i === at ? 'on' : '');
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(i === at));
        const label = el('bdi', null, `${a}–${b}`);
        label.dir = 'ltr';
        btn.append(label);
        btn.onclick = () => {
          ctx.state.chapterRange = i;
          renderChapters(w);
        };
        return btn;
      }),
    );
    return { groups, at };
  }

  // ‹5› stateful statements in between stay in shell.js
  /**
   * RB1: وصل تغيير في chapter_marks (مزامنة من جهاز آخر، أو تعليم هنا) والقائمة ظاهرة: كان يعيد بناء القائمة كلها
   * (panel.replaceChildren) والإصبع عليها. الآن يُحدَّث التعليم على الصفوف المعروضة نفسها ومعه العداد والزر، ولا
   * يُعاد البناء إلا إن تغيّر «الفصل التالي» (علامة «وصلت هنا» تنتقل) أو لم تُرسم القائمة لهذا العمل بعد.
   */
  function patchChapterMarks(w) {
    const ref = String(w.id);
    const all = w._chapters ?? [];
    const nodes = [...(ctx.q('chapterPanel')?.querySelectorAll('.mw-ch, .mw-cell') ?? [])].filter((n) => n._paintRead);
    if (!all.length || !nodes.length || ctx.state.chaptersPainted?.ref !== ref) return renderChapters(w);
    const read = (r) => isChapterRead(sync, ref, chapterKeyOf(ref, r));
    const base = ctx.state.chapterSource ? editionRows(w, ctx.state.chapterSource) : all;
    const next = continueRow(ref, base) ?? startChapter(base, read) ?? all[0];
    if (chapterKeyOf(ref, next) !== ctx.state.chaptersPainted.nextKey) return renderChapters(w);
    const counted = mainChapters(all);
    const readCount = counted.filter(read).length;
    ctx.state.nextRow = next;
    setReadCta(next, { started: readCount > 0 });
    paintProgress(w, readCount, counted.length);
    for (const node of nodes) node._paintRead(read(node._chapterRow));
  }

  return { chapterMessage, chapterNumberText, continueRow, jobCard, openSourcesSheet, openTranslateAhead, paintProgress, paintRanges, patchChapterMarks, plainChapterName, renderChaptersLoading, setReadCta, setStoredCta, visibleRows };
}
