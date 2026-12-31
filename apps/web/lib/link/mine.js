/** حسابك كما تراه المزامنة: عمل واحد لكل مرجع، بمعرّف الخدمة حين يكون مؤكدًا. ما لا معرّف مؤكد له يُعدّ ولا يُخمَّن. */
import { canonicalRefOf, officialIdMap, refsOf } from '../manga-alias-store.js';
import { shortRef } from '../../v35/reading.js';

const ANIME = /^anime:(\d+)$/, CINEMA = /^cinema:(tt\d+)(?::\d+)?$/;
export const sectionFor = (ref) => (ref.startsWith('anime:') ? 'anime' : ref.startsWith('cinema:') ? 'cinema' : 'manga');
/** مرجع العمل الواحد في المزامنة، أو `null` لعمل من إضافة بلا هوية عامة. */
export function workRef(ref) {
  const r = String(ref ?? '');
  if (ANIME.test(r)) return r;
  const film = CINEMA.exec(r);
  if (film) return `cinema:${film[1]}`;
  return r.startsWith('ext:') ? canonicalRefOf(r) : null;
}
export function idsOf(ref, official = officialIdMap()) {
  if (ref.startsWith('anime:')) return { anilist: Number(ref.slice(6)) };
  if (ref.startsWith('cinema:')) return { imdb: ref.slice(7) };
  for (const r of refsOf(ref)) { const id = official.get(r.slice(4)); if (id) return { anilist: id }; }
  return null;
}

/** مفتاح الوحدة رقم `n` كما يكتبه التطبيق نفسه (reading.js، anime-account.js). */
export const unitKey = (ref, n) => (ref.startsWith('ext:') ? `${shortRef(ref)}#n:${n}`.slice(0, 200) : `${ref}#ep:${n}`);

/** @returns {{ works: Map<string, object>, unknown: number }} */
export function readMine(sync, { sections, official = officialIdMap() }) {
  const me = sync.user?.userId, works = new Map(), lost = new Set();
  const own = (table) => sync.rows(table, (r) => r.user_id === me);
  const at = (raw) => {
    const ref = workRef(raw);
    if (!ref || !sections.includes(sectionFor(ref))) return null;
    if (works.has(ref)) return works.get(ref);
    const ids = idsOf(ref, official);
    if (!ids) { lost.add(ref); return null; }
    const w = { ref, ids, title: null, cover: null, library: null, done: null, score: 0, progress: 0, marks: new Map() };
    if (ids.imdb) w.episodes = [];
    works.set(ref, w);
    return w;
  };
  for (const r of own('library')) {
    const w = at(r.series_ref);
    if (!w) continue;
    // مرجعان لعمل واحد: يكفي أن يكون أحدهما في المكتبة
    if (!r.removed) w.library = 'in'; else w.library ??= 'out';
    w.title ??= r.series_title ?? null; w.cover ??= r.cover_url ?? null;
  }
  for (const r of own('completions')) { const w = at(r.series_ref); if (w) { if (r.member) w.done = 'in'; else w.done ??= 'out'; } }
  for (const r of own('ratings')) { const w = at(r.series_ref); if (w && Number(r.score) > 0) w.score = Number(r.score); }
  for (const r of own('chapter_marks')) {
    const w = at(r.series_ref);
    if (!w) continue;
    const raw = String(r.chapter_key), read = Boolean(r.read);
    // العمل بأكثر من مرجع: علاماته كلها بمفتاح مرجعه الواحد، والأحدث يفوز
    const key = w.ref.startsWith('ext:') ? `${shortRef(w.ref)}#${raw.slice(raw.lastIndexOf('#') + 1)}`.slice(0, 200) : raw;
    const when = Number(r.updated_at) || 0, before = w.marks.get(key);
    if (!before || when >= before.at) w.marks.set(key, { read, at: when });
    if (!read) continue;
    if (w.episodes) {
      const unit = /#ep:(\d+):(\d+)$/.exec(key);
      if (unit) w.episodes.push({ key, season: Number(unit[1]), number: Number(unit[2]), at: Number(r.updated_at) || 0 });
    } else {
      const n = Math.floor(Number(/#(?:ep|n):(\d+(?:\.\d+)?)$/.exec(key)?.[1]));
      if (n > w.progress) w.progress = n;
    }
  }
  return { works, unknown: lost.size };
}
