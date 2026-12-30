// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { available, describe } from '../works.js';
import { countLabel } from '../plural.js';
import { isAnimeRef } from '../anime-account.js';
import { fetchAnimeDetail } from '../../lib/anime-meta.js';

export function createPreviewSheet(ctx) {
  const { STATUS_AR, clean, el, genreAr, mountImage, openAnimeRef, openCinemaRef, openWork, titleOf } = ctx;
  // live: closeSheet, openSheet

  // ── ورقة المعاينة ──
  // من المجلس والملف: لمسة على عملٍ تعرض غلافه ونبذته أولًا، ثم «افتح».
  // لمسةٌ بالغلط وأنت تمرّر لا تنقلك من مكانك.

  /** ورقة «افتح العمل» للأنمي والسينما: نفس ورقة المانجا بلون قسمها، فلا يُفتح عمل بلمسة خاطئة. */
  function previewVideo(work, section, { chapter = null } = {}) {
    let alive = true;
    const id = String(work.id);
    const openIt = () => (section === 'anime'
      ? openAnimeRef(id, { title: titleOf(work), cover: work.coverImage?.large ?? null, chapter })
      : openCinemaRef(id, { title: titleOf(work), cover: work.coverImage?.large ?? null }));
    ctx.openSheet((body) => {
      const box = el('div', 'pv');
      const cover = el('div', 'pv-cover');
      void mountImage(cover, work);
      const copy = el('div', 'pv-copy');
      const title = el('h3', 'pv-title', titleOf(work));
      title.dir = 'auto';
      const meta = el('div', 'pv-meta');
      const desc = el('p', 'pv-desc');
      desc.innerHTML = '<span class="skeleton-line"></span><span class="skeleton-line"></span>';
      copy.append(title, meta, desc);
      box.append(cover, copy);
      const actions = el('div', 'sheet-actions pv-actions');
      const open = el('button', 'btn btn-primary btn-block');
      open.type = 'button';
      const reads = section !== 'anime' && section !== 'cinema';
      open.innerHTML = glyph(reads ? 'manga' : 'play', reads ? { solid: true } : { filled: true });
      open.append(el('span', null, section === 'anime' ? 'افتح الأنمي' : 'افتح العمل'));
      open.onclick = () => { ctx.closeSheet(); openIt(); };
      actions.append(open);
      body.append(box, actions);
      const done = (bits, text) => {
        if (!alive) return;
        meta.textContent = bits.filter(Boolean).join(' · ');
        desc.textContent = text || 'لا توجد نبذة.';
        desc.dir = 'auto';
      };
      const fail = () => { if (alive) desc.textContent = 'ما قدرنا نجيب النبذة الحين.'; };
      if (section === 'anime') {
        const aid = Number(id.split(':')[1]);
        if (Number.isFinite(aid)) void fetchAnimeDetail(aid).then((d) => done(['أنمي', (d?.genres ?? []).slice(0, 3).map(genreAr).join(' · '), d?.episodes ? `${d.episodes} حلقة` : ''], d?.description)).catch(fail);
        else fail();
      } else {
        const [, imdb] = id.split(':');
        // النوعان معًا والاسم يحكم: «مسلسل أولًا» كان يعطي Fight Club «مسلسلًا 2002» (عمل آخر بالرقم نفسه)
        void import('../../lib/cinema-meta.js').then(async ({ resolveWork }) => {
          const { work: d } = await resolveWork(imdb, { title: work?.title ?? null }).catch(() => ({ work: null }));
          if (d) return done([d.type === 'series' ? 'مسلسل' : 'فيلم', d.year, (d.genres ?? []).slice(0, 3).map(genreAr).join(' · ')], d.description);
          fail();
        }).catch(fail);
      }
      return () => (alive = false);
    }, { tone: section });
  }

  function previewWork(work, { chapter = null } = {}) {
    if (isAnimeRef(work?.id)) return previewVideo(work, 'anime', { chapter });
    if (String(work?.id ?? '').startsWith('cinema:')) return previewVideo(work, 'cinema');
    let alive = true;
    ctx.openSheet((body) => {
      const box = el('div', 'pv');
      const cover = el('div', 'pv-cover');
      void mountImage(cover, work);
      const copy = el('div', 'pv-copy');
      const title = el('h3', 'pv-title', titleOf(work));
      title.dir = 'auto';
      const meta = el('div', 'pv-meta');
      const desc = el('p', 'pv-desc');
      desc.innerHTML = '<span class="skeleton-line"></span><span class="skeleton-line"></span>';
      copy.append(title, meta, desc);
      box.append(cover, copy);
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

      if (!available()) {
        desc.textContent = '';
        return () => (alive = false);
      }
      describe(work)
        .then((full) => {
          if (!alive) return;
          const bits = [STATUS_AR[full.status], (full.genres || []).slice(0, 3).map(genreAr).join(' · '), full._chapterCount ? countLabel(full._chapterCount, 'chapter') : null].filter(Boolean);
          meta.textContent = bits.join(' · ');
          const text = clean(full.description);
          desc.textContent = text || 'لا توجد نبذة من المصدر.';
          desc.dir = 'auto';
          if (full._work?.editions?.length && !work._work?.editions?.length) work = full;
        })
        .catch(() => {
          if (alive) desc.textContent = 'ما قدرنا نجيب النبذة الحين.';
        });
      return () => (alive = false);
    }, { tone: 'manga' });
  }

  return { previewWork };
}
