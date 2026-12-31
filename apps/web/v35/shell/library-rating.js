// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { displayTitle } from '../work-ref.js';

export function createLibraryRating(ctx) {
  const { descriptorOf, el, historyWorks, libraryWorks, mountImage, refreshLibraryDetail, sheetItem, sync, titleOf, toast, workFromRef } = ctx;
  // live: closeSheet, me, openSheet, profile, state

  /** أفضل 5: قائمة قصيرة مرتبة. حين تمتلئ تختار ما يخرج بدل أن يُرفض الطلب. */
  const TOP_MAX = 5;

  function topRows() {
    return sync
      .rows('collections', (r) => r.user_id === ctx.me() && r.kind === 'top' && r.member)
      .sort((a, b) => (a.position ?? 99) - (b.position ?? 99) || a.updated_at - b.updated_at);
  }

  /**
   * «أفضل 5» خانات ثابتة من 1 إلى 5. خانة كل عمل موضعه المحفوظ؛ ما حُفظ قديمًا
   * بلا موضع صالح (أو بموضع مكرّر) يأخذ أول خانة فارغة بترتيبه.
   * @returns {Array<object|null>} خمس خانات
   */
  function topSlots() {
    const slots = [null, null, null, null, null];
    const loose = [];
    for (const row of topRows()) {
      const p = Number(row.position);
      if (Number.isInteger(p) && p >= 1 && p <= TOP_MAX && !slots[p - 1]) slots[p - 1] = row;
      else loose.push(row);
    }
    for (const row of loose) {
      const free = slots.indexOf(null);
      if (free < 0) break;
      slots[free] = row;
    }
    return slots;
  }

  const topTitle = (row) => displayTitle(row.series_ref, sync.rows('works', (w) => w.series_ref === row.series_ref)[0]?.title);

  /**
   * يضع عملًا في خانة يختارها صاحبه. الخانة المشغولة: عملها يبادل مكانه إن
   * كان هذا في خانة أخرى، أو يخرج إن كان جديدًا. لا عمل في خانتين أبدًا.
   */
  function placeInTop(d, slot) {
    const slots = topSlots();
    const from = slots.findIndex((r) => r?.series_ref === d.seriesRef);
    const occupant = slots[slot - 1];
    if (from === slot - 1) return;
    if (occupant && occupant.series_ref !== d.seriesRef) {
      if (from >= 0) sync.enqueue('top.set', { seriesRef: occupant.series_ref, member: true, position: from + 1 });
      else sync.enqueue('top.set', { seriesRef: occupant.series_ref, member: false });
    }
    sync.enqueue('top.set', { ...d, member: true, position: slot });
    // الخانات الأخرى تُثبَّت بمواضعها: قائمة قديمة بلا مواضع تصير صريحة مرة واحدة
    slots.forEach((r, i) => {
      if (!r || r.series_ref === d.seriesRef || r === occupant || Number(r.position) === i + 1) return;
      sync.enqueue('top.set', { seriesRef: r.series_ref, member: true, position: i + 1 });
    });
  }

  function removeFromTop(ref) {
    sync.enqueue('top.set', { seriesRef: ref, member: false });
  }

  /** «أضف إلى أفضل 5»: ورقة بخمس خانات، والمستخدم يختار الرقم. */
  function openTopPicker(w = ctx.state.current) {
    if (!w) return;
    const d = descriptorOf(w);
    ctx.openSheet((body) => {
      const slots = topSlots();
      const here = slots.findIndex((r) => r?.series_ref === d.seriesRef);
      body.append(el('h3', null, here >= 0 ? `في أفضل 5 — رقم ${here + 1}` : 'أضف إلى أفضل 5'));
      const note = el('p', null, 'اختر رقمه. الخانة المشغولة يخرج عملها أو يتبادلان المكان.');
      note.style.marginBottom = '8px';
      body.append(note);
      const list = el('div', 'top-slots');
      slots.forEach((row, i) => {
        const b = el('button', `top-slot${i === here ? ' top-slot--here' : ''}${row ? '' : ' top-slot--empty'}`);
        b.type = 'button';
        b.append(el('span', `top-slot-no${i === 0 ? ' top-slot-no--gold' : ''}`, String(i + 1)));
        const t = el('bdi', 'top-slot-title', row ? topTitle(row) : 'فارغة');
        b.append(t);
        if (row && i !== here) b.append(el('span', 'top-slot-hint', here >= 0 ? 'يبادل' : 'يخرج'));
        b.onclick = () => {
          ctx.closeSheet();
          placeInTop(d, i + 1);
          toast(`أصبح رقم ${i + 1} في أفضل 5`);
          afterLibraryChange();
        };
        list.append(b);
      });
      body.append(list);
      if (here >= 0) {
        body.append(
          sheetItem('trash', 'أزله من أفضل 5', () => {
            ctx.closeSheet();
            removeFromTop(d.seriesRef);
            toast('أُزيل من أفضل 5');
            afterLibraryChange();
          }, { danger: true }),
        );
      }
    });
  }

  /** Pick a work directly for a profile place, using locally known works. */
  function chooseProfileTop(position) {
    ctx.openSheet((body) => {
      body.classList.add('pf-top-picker');
      body.append(el('h3', null, `اختر عملًا للمركز ${position}`));
      const input = el('input', 'pf-top-search');
      input.type = 'search';
      input.placeholder = 'ابحث في أعمالك';
      input.setAttribute('aria-label', 'ابحث عن عمل لأفضل 5');
      const list = el('div', 'pf-top-choices');
      const byRef = new Map();
      for (const row of sync.rows('works')) byRef.set(row.series_ref, workFromRef(row.series_ref, row.title, row.cover_url));
      for (const w of [...libraryWorks('all'), ...historyWorks()]) byRef.set(String(w.id), w);
      const paint = () => {
        list.replaceChildren();
        const term = input.value.trim().toLocaleLowerCase();
        const works = [...byRef.values()].filter((w) => titleOf(w).toLocaleLowerCase().includes(term)).slice(0, 60);
        for (const work of works) {
          const button = el('button', 'pf-top-choice');
          button.type = 'button';
          const cover = el('span', 'pf-top-choice-cover');
          void mountImage(cover, work);
          button.append(cover, el('bdi', null, titleOf(work)));
          button.onclick = () => {
            ctx.closeSheet();
            placeInTop(descriptorOf(work), position);
            toast(`أصبح رقم ${position} في أفضل 5`);
            void ctx.profile.show(ctx.me());
          };
          list.append(button);
        }
        if (!works.length) list.append(el('p', null, 'لم نجد عملًا. افتح صفحة العمل وأضفه إلى أفضل 5.'));
      };
      input.oninput = paint;
      body.append(input, list);
      paint();
      return () => { input.oninput = null; };
    });
  }

  const toggleTopCurrent = () => openTopPicker(ctx.state.current);

  function afterLibraryChange() {
    refreshLibraryDetail();
    // الطابور يكتب في المرآة مع الدفع؛ onChange يعيد الرسم حين يعود
    setTimeout(refreshLibraryDetail, 700);
  }

  return { afterLibraryChange, chooseProfileTop, openTopPicker, removeFromTop, toggleTopCurrent, topSlots, topTitle };
}
