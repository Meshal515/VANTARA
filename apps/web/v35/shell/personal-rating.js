// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { countLabel } from '../plural.js';
import { openShareSheet } from '../share.js';
import { removeWorkEverywhere } from '../../lib/removed-works.js';
import { refsOf } from '../../lib/manga-alias-store.js';
import { workOptionEntries } from '../work-menu.js';

export function createPersonalRating(ctx) {
  const { deleteWork, deps, descriptorOf, el, goBack, iAmOwner, inCollection, markRows, paintDetailMenu, sheetItem, sync, titleOf, toast, workFromRef } = ctx;
  // live: closeSheet, me, openSheet, pendingRating, q, state

  // ── التقييم الشخصي وأكملته: للأقسام الثلاثة (الجدولان واحدان، `series_ref` يميّز النوع) ──
  function userRating(ref) {
    const refs = refsOf(String(ref));
    const row = sync.rows('ratings', (r) => r.user_id === ctx.me() && refs.includes(r.series_ref))
      .sort((x, y) => (y.updated_at ?? 0) - (x.updated_at ?? 0))[0];
    return row?.score ? Math.round(row.score / 2) : 0;
  }

  // ‹2› stateful statements in between stay in shell.js
  const ratingOf = (ref) => (ctx.pendingRating?.ref === String(ref) ? ctx.pendingRating.stars : userRating(ref));

  /** وصف عمل للكتابة: من صفحة المانجا الحالية، أو من مرجع أنمي/سينما بعنوانه وغلافه. */
  const describeRef = ({ ref, title, cover }) => ({ seriesRef: ref, seriesTitle: title ?? null, coverUrl: cover ?? null, sourceId: null });

  /** التقييم نجوم خمس: لمسة واحدة تحفظ (الخادم يحفظ من 10). `target` اختياري لغير المانجا. */
  function renderRating(box, target = null) {
    const d = target ? describeRef(target) : ctx.state.current ? descriptorOf(ctx.state.current) : null;
    if (!d) return;
    const current = ratingOf(d.seriesRef);
    box.replaceChildren(
      ...[1, 2, 3, 4, 5].map((i) => {
        const b = el('button', i <= current ? 'on' : '');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(i === current));
        b.setAttribute('aria-label', `تقييمك ${i} من 5`);
        b.innerHTML = glyph('star', { filled: i <= current, size: 28 });
        b.onclick = () => {
          sync.enqueue('rating.set', { ...d, score: i * 2 });
          ctx.pendingRating = { ref: d.seriesRef, stars: i };
          toast(`قيّمته ${i} من 5`);
          renderRating(box, target);
          paintDetailMenu();
        };
        return b;
      }),
    );
    box.dataset.ref = d.seriesRef;
    if (target) box._target = target;
  }

  function openRatingSheet(target = null) {
    const title = target ? target.title : ctx.state.current ? titleOf(ctx.state.current) : null;
    if (!target && !ctx.state.current) return;
    ctx.openSheet((body) => {
      const h = el('h3', null, title ?? '');
      h.dir = 'auto';
      body.append(h, el('p', null, 'تقييمك لهذا العمل'));
      const box = el('div', 'rate mw-rate');
      box.setAttribute('role', 'radiogroup');
      box.setAttribute('aria-label', 'تقييمك');
      renderRating(box, target);
      body.append(box);
    });
  }

  /**
   * «خيارات أخرى» واحدة للأقسام الثلاثة (work-menu.js): التقييم، أكملته، الإبلاغ، والحذف للمانجا.
   * @param {{ ref: string, title: string, cover?: string|null }|null} target بلا هدف: عمل المانجا الحالي
   */
  function openWorkOptions(target = null) {
    const w = target ? workFromRef(target.ref, target.title, target.cover) : ctx.state.current;
    if (!w) return;
    const ref = target ? target.ref : String(w.id);
    const d = target ? describeRef(target) : descriptorOf(w);
    ctx.openSheet((body) => {
      const title = el('h3', null, target ? target.title : titleOf(w));
      title.dir = 'auto';
      title.style.marginBottom = '8px';
      body.append(title);
      const run = {
        rate: () => { ctx.closeSheet(); setTimeout(() => openRatingSheet(target), 0); },
        completed: () => {
          ctx.closeSheet();
          const member = !inCollection('completed', ref);
          sync.enqueue('completed.set', { ...d, member });
          toast(member ? 'في «المكتمل»' : 'أزيل من «المكتمل»');
          target?.onChange?.();
        },
        report: () => { ctx.closeSheet(); openReport(w); },
        // الأنمي والسينما (target): الحذف بمرجعها نفسه (`anime:<id>` / `cinema:<id>`)، والمانجا بمفاتيح العمل
        delete: () => {
          ctx.closeSheet();
          if (target) {
            const kind = String(target.ref).startsWith('cinema:') ? 'cinema' : String(target.ref).startsWith('anime:') ? 'anime' : 'manga';
            const id = String(target.ref).split(':').slice(1).join(':');
            if (!iAmOwner() || !removeWorkEverywhere(sync, { key: target.ref, kind, keys: [target.ref, id].filter(Boolean), title: target.title ?? null, cover: target.cover ?? null })) return;
            toast('حُذف العمل من التطبيق — تلقاه في الإعدادات › أرشيف الأعمال المحذوفة');
          } else deleteWork(w);
          goBack();
        },
      };
      for (const x of workOptionEntries({ rating: ratingOf(ref), completed: inCollection('completed', ref), canReport: Boolean(deps.report), canDelete: iAmOwner() })) {
        body.append(sheetItem(x.icon, x.label, run[x.id], { pressed: x.pressed, danger: x.danger }));
      }
    });
  }

  // ‹3› stateful statements in between stay in shell.js
  /** «من ← إلى»: للتعليم أو للإلغاء، بنفس الورقة. */
  function openChapterRange(w, read) {
    ctx.openSheet((body) => {
      body.append(el('h3', null, read ? 'علّم الفصول التي قرأتها' : 'ألغِ تعليم فصول'));
      const numbers = (w._chapters ?? []).map((r) => r.number).filter((n) => Number.isFinite(n) && n >= 0);
      const hint = el('p', null, numbers.length ? `فصول العمل من ${Math.min(...numbers)} إلى ${Math.max(...numbers)}` : '');
      hint.style.marginBottom = '8px';
      body.append(hint);
      const field = (label) => {
        const f = el('label', 'field');
        f.append(el('span', 'field-label', label));
        const input = el('input', 'field-input');
        input.type = 'number';
        input.inputMode = 'decimal';
        input.step = 'any';
        input.placeholder = 'رقم الفصل';
        f.append(input);
        return { f, input };
      };
      const from = field('من');
      const to = field('إلى');
      const save = el('button', `btn btn-block ${read ? 'btn-primary' : 'btn-secondary'}`, read ? 'علّمها مقروءة' : 'ألغِ تعليمها');
      save.type = 'button';
      save.onclick = () => {
        const start = Number(from.input.value);
        const end = Number(to.input.value);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
          toast('اكتب نطاقًا صحيحًا من فصل إلى فصل');
          return;
        }
        const rows = (w._chapters ?? []).filter((row) => Number.isFinite(row.number) && row.number >= start && row.number <= end);
        if (!rows.length) {
          toast('ما لقينا فصولًا داخل هذا النطاق');
          return;
        }
        const historyRow = rows.reduce((best, row) => (!best || row.number > best.number ? row : best), null);
        ctx.closeSheet();
        const n = markRows(w, rows, read, historyRow);
        toast(n ? `${read ? 'علّمت' : 'ألغيت تعليم'} ${countLabel(n, 'chapter')}` : read ? 'كلها مقروءة من قبل' : 'ما فيها فصل معلّم');
      };
      body.append(from.f, to.f, save);
      requestAnimationFrame(() => from.input.focus());
    });
  }

  // ‹4› stateful statements in between stay in shell.js
  /** مشاركة العمل (أو فصلٍ منه): الورقة المشتركة مع القارئ في `share.js`. */
  function openShare(w, chapter = null) {
    openShareSheet({
      sync,
      friends: deps.friends?.() ?? [],
      openSheet: ctx.openSheet,
      closeSheet: ctx.closeSheet,
      sheetBody: () => ctx.q('sheetBody'),
      toast,
      work: { ref: String(w.id), title: titleOf(w), cover: w.coverImage?.large ?? null },
      chapter,
    });
  }

  function everyoneFace(size = 58) {
    const s = el('span', 'avatar-letter share-everyone');
    s.innerHTML = glyph('users', { size: Math.round(size * 0.42) });
    s.style.cssText = `width:${size}px;height:${size}px;border-radius:99px;flex:none`;
    return s;
  }

  const REPORT_CHOICES = [
    ['DUPLICATE_WORK', 'العمل مكرر'],
    ['WRONG_CHAPTER_NUMBER', 'أرقام الفصول خطأ'],
    ['LOW_QUALITY', 'جودة الصور ضعيفة'],
    ['OTHER', 'شيء ثاني'],
  ];

  function openReport(w) {
    ctx.openSheet((body) => {
      body.append(el('h3', null, 'وش المشكلة؟'));
      for (const [kind, label] of REPORT_CHOICES) {
        body.append(
          sheetItem('flag', label, async () => {
            ctx.closeSheet();
            try {
              await deps.report({ kind, seriesRef: String(w.id), sourceId: w._work?.editions?.[0]?.sourceId ?? null });
              toast('وصل البلاغ، شكرًا');
            } catch {
              toast('ما قدرنا نرسل البلاغ الآن');
            }
          }),
        );
      }
    });
  }

  return { everyoneFace, openChapterRange, openShare, openWorkOptions, ratingOf, renderRating };
}
