// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { available, describe } from '../works.js';
import { countLabel } from '../plural.js';
import { isAnimeRef } from '../anime-account.js';
import { fetchAnimeDetail } from '../../lib/anime-meta.js';
import { weave } from '../motion-system.js';
import { createPreviewFacts } from './preview-facts.js';

export function createPreviewSheet(ctx) {
  const { STATUS_AR, clean, el, genreAr, mountImage, openAnimeRef, openCinemaRef, openWork, titleOf } = ctx;
  // live: closeSheet, openSheet

  // ── ورقة المعاينة ──
  // من المجلس والملف: لمسة على عملٍ تعرض غلافه ونبذته أولًا، ثم «افتح».
  // لمسةٌ بالغلط وأنت تمرّر لا تنقلك من مكانك.

  const kindOf = (id) => (isAnimeRef(id) ? 'أنمي' : String(id ?? '').startsWith('cinema:') ? 'سينما' : 'مانجا');
  const genresOf = (list) => (list ?? []).slice(0, 3).map(genreAr).join(' · ');
  async function loadFacts(work) {
    const id = String(work.id);
    if (isAnimeRef(id)) {
      const aid = Number(id.split(':')[1]);
      const d = Number.isFinite(aid) ? await fetchAnimeDetail(aid) : null;
      if (!d) throw new Error('unknown_work');
      return { line: ['أنمي', genresOf(d.genres), d.episodes ? countLabel(d.episodes, 'episode') : ''].filter(Boolean), text: d.description || 'لا توجد نبذة.' };
    }
    if (id.startsWith('cinema:')) {
      // النوعان معًا والاسم يحكم: «مسلسل أولًا» كان يعطي Fight Club «مسلسلًا 2002» (عمل آخر بالرقم نفسه)
      const { resolveWork } = await import('../../lib/cinema-meta.js');
      const { work: d } = await resolveWork(id.split(':')[1], { title: work.title?.english ?? work.title ?? null });
      if (!d) throw new Error('unknown_work');
      return { line: [d.type === 'series' ? 'مسلسل' : 'فيلم', d.year, genresOf(d.genres)].filter(Boolean).map(String), text: d.description || 'لا توجد نبذة.' };
    }
    const full = await describe(work);
    return { line: [STATUS_AR[full.status], genresOf(full.genres), full._chapterCount ? countLabel(full._chapterCount, 'chapter') : null].filter(Boolean), text: clean(full.description) || 'لا توجد نبذة من المصدر.' };
  }
  const facts = createPreviewFacts({ load: loadFacts });

  /** غلاف العمل واسمه وما يُعرف عنه. المعروف في الإطار الأول: ما حُفظ من قبل، وإلا نوعه والمكان الذي وصل إليه من رشّحه. */
  function face(work, chapter, alive) {
    const box = el('div', 'pv');
    const cover = el('div', 'pv-cover');
    void mountImage(cover, work);
    const copy = el('div', 'pv-copy');
    const title = el('h3', 'pv-title', titleOf(work));
    title.dir = 'auto';
    const meta = el('div', 'pv-meta', [kindOf(work.id), genresOf(work.genres), chapter?.label].filter(Boolean).join(' · '));
    const desc = el('p', 'pv-desc');
    const say = ({ line, text }) => { meta.textContent = line.join(' · '); desc.dir = 'auto'; desc.textContent = text; };
    const known = facts.peek(work);
    if (known) say(known); else desc.innerHTML = '<span class="skeleton-line"></span><span class="skeleton-line"></span>';
    copy.append(title, meta, desc);
    box.append(cover, copy);
    const fail = () => { if (alive()) weave(copy, () => { desc.textContent = 'تعذّر جلب النبذة الآن.'; }); };
    if (!isAnimeRef(work.id) && !String(work.id ?? '').startsWith('cinema:') && !available()) { if (!known) desc.textContent = ''; return box; }
    void facts.follow(work, (now) => { if (alive() && desc.textContent !== now.text) weave(copy, () => say(now)); else if (alive()) say(now); }).catch(fail);
    return box;
  }

  /** ورقة «افتح العمل» للأنمي والسينما: نفس ورقة المانجا بلون قسمها، فلا يُفتح عمل بلمسة خاطئة. */
  function previewVideo(work, section, { chapter = null } = {}) {
    let alive = true;
    const id = String(work.id);
    const openIt = () => (section === 'anime'
      ? openAnimeRef(id, { title: titleOf(work), cover: work.coverImage?.large ?? null, chapter })
      : openCinemaRef(id, { title: titleOf(work), cover: work.coverImage?.large ?? null }));
    ctx.openSheet((body) => {
      const box = face(work, chapter, () => alive);
      const actions = el('div', 'sheet-actions pv-actions');
      const open = el('button', 'btn btn-primary btn-block');
      open.type = 'button';
      const reads = section !== 'anime' && section !== 'cinema';
      open.innerHTML = glyph(reads ? 'manga' : 'play', reads ? { solid: true } : { filled: true });
      open.append(el('span', null, section === 'anime' ? 'افتح الأنمي' : 'افتح العمل'));
      open.onclick = () => { ctx.closeSheet(); openIt(); };
      actions.append(open);
      body.append(box, actions);
      return () => (alive = false);
    }, { tone: section });
  }

  function previewWork(work, { chapter = null } = {}) {
    if (isAnimeRef(work?.id)) return previewVideo(work, 'anime', { chapter });
    if (String(work?.id ?? '').startsWith('cinema:')) return previewVideo(work, 'cinema');
    let alive = true;
    ctx.openSheet((body) => {
      const box = face(work, chapter, () => alive);
      body.append(box);

      const actions = el('div', 'sheet-actions pv-actions');
      if (chapter && Number.isFinite(chapter.number)) {
        const read = el('button', 'btn btn-primary');
        read.type = 'button';
        read.innerHTML = glyph('book');
        read.append(el('span', null, `اقرأ ${chapter.label}`));
        read.onclick = () => {
          ctx.closeSheet();
          void openWork(work, { readNumber: chapter.number });
        };
        const page = el('button', 'btn btn-secondary', 'صفحة العمل');
        page.type = 'button';
        page.onclick = () => {
          ctx.closeSheet();
          void openWork(work);
        };
        actions.append(read, page);
      } else {
        const open = el('button', 'btn btn-primary btn-block');
        open.type = 'button';
        open.innerHTML = glyph('book');
        open.append(el('span', null, 'افتح العمل'));
        open.onclick = () => {
          ctx.closeSheet();
          void openWork(work);
        };
        actions.append(open);
      }
      body.append(actions);

      // نسخ العمل من مصادره: من فتحه من الورقة يصل بها، فلا يُبحث عنه من جديد
      if (available()) void describe(work).then((full) => { if (alive && full._work?.editions?.length && !work._work?.editions?.length) work = full; }).catch(() => {});
      return () => (alive = false);
    }, { tone: 'manga' });
  }

  return { previewWork, previewFacts: facts };
}
