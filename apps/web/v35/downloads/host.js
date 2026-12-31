/**
 * ما تعرفه القشرة عن أعمال المستخدم وتحتاجه «التحميلات»: أين وقف في حلقة أو فيلم على الجهاز، وماذا أنهى في الأقسام الثلاثة،
 * وما في مكتبته ليُحمَّل. قراءة فقط.
 */
import { sectionOfRef } from '../anime-account.js';

export function createDownloadsHost({ anime, cinema, chapterRead, episodeSeen, shelves, openWork }) {
  const idOf = (item) => String(item.work.ref).split(':')[1] ?? '';
  /** سجل المشاهدة على هذا الجهاز لهذه الحلقة: { position, duration, done }. الفيلم حلقته 1 بلا موسم، أو 0 في سجل قديم. */
  function record(item) {
    if (item.kind === 'manga') return null;
    const { number: n, season } = item.unit;
    if (item.section === 'anime') return anime().watchOf?.(idOf(item))?.episodes?.[n ?? 1] ?? null;
    const all = cinema().watchOf?.(idOf(item))?.episodes;
    return item.kind === 'movie' ? all?.['0:1'] ?? all?.['0:0'] ?? null : all?.[`${season ?? 0}:${n}`] ?? null;
  }
  return {
    /** مقروء أو مشاهَد. السينما كانت خارج «احذف ما شاهدته» كلها. */
    consumed(item) {
      if (item.kind === 'manga') return chapterRead(item.work.ref, item.unit.key);
      if (record(item)?.done) return true;
      return item.section === 'anime' && String(item.work.ref).startsWith('anime:') && episodeSeen(idOf(item), item.unit.number ?? 1);
    },
    /** يكمل من حيث وقف، وما أنهاه يبدأ من أوله. */
    resumeAt(item) {
      const e = record(item);
      return e && !e.done && e.position > 0 ? e.position : 0;
    },
    /** ما يُحمَّل غالبًا: ما يتابعه الآن، ثم مكتبته. بلا غلاف لا يُقترح. */
    suggest() {
      const { recent = [], following = [], all = [] } = shelves() ?? {}, seen = new Set();
      return [...recent, ...following, ...all].filter((w) => w.cover && w.title && !seen.has(w.ref) && seen.add(w.ref));
    },
    openOnline: (w) => openWork({ ref: w.ref, title: w.title, cover: w.cover, section: w.section ?? sectionOfRef(w.ref) }),
  };
}
