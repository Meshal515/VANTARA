// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { localCinemaResume } from '../../lib/downloads/model.js';
import { applyLocalMarks, cinemaEpisodeKey, cinemaLocalKey, changedKeys, seenFrom } from '../episode-marks.js';

export function createCinemaWatched(ctx) {
  const { currentUser, descriptor, markAccount, me, refOf, rememberType, rows, slim, userKey, watchAll, writeJson } = ctx;
  // live: state, sync, types

  // ───────────── «شوهدت» للحلقات ─────────────
  // سجل الجهاز (watch) نفسه للتقدم، وعلامة الحساب في chapter_marks بمفتاح cinema:<id>#ep:<s>:<n>
  // تصل لكل الأجهزة. صف الحساب إن وُجد هو المرجع (يشمل الإلغاء)، وإلا سجل الجهاز.
  const accountMark = (key) => {
    if (!me()) return null;
    const hit = typeof ctx.sync?.row === 'function' ? ctx.sync.row('chapter_marks', `${me()}/${key}`) : null;
    return hit ?? rows('chapter_marks', (r) => r.chapter_key === key)[0] ?? null;
  };

  const epSeen = (m, season, n, local = watchAll()[m.id]?.episodes) => seenFrom(accountMark(cinemaEpisodeKey(m.id, season ?? 0, n)), local?.[cinemaLocalKey(season, n)]);

  // ‹2› stateful statements in between stay in cinema.js
  /** يعلّم حلقات موسم واحد: الجهاز والحساب معًا، بلا أن يُفقد موضع توقف. يرجع كم تغيّر. */
  function markEpisodes(m, season, nums, on) {
    const all = watchAll();
    const w = all[m.id] ?? { ...slim(m), episodes: {} };
    w.episodes ??= {};
    const local = w.episodes;
    const changing = nums.filter((n) => epSeen(m, season, n, local) !== on);
    const localKeys = changedKeys(nums.map((n) => cinemaLocalKey(season, n)), (k) => Boolean(local[k]?.done), on);
    applyLocalMarks(local, localKeys, on);
    // «تابع المشاهدة»: بعد آخر حلقة معلّمة إن كانت أبعد مما وصلت إليه
    if (on && nums.length) {
      const last = Math.max(...nums);
      if (!w.episode || season > (w.season ?? 0) || (season === w.season && last >= w.episode)) {
        w.season = season;
        w.episode = last;
        w.at ??= Date.now();
      }
    }
    Object.assign(w, slim(m));
    all[m.id] = w;
    writeJson(userKey('watch', currentUser()), all);
    markAccount(m, changing.map((n) => [season, n]), on);
    return changing.length;
  }

  const seasonSeen = (m, s) => {
    const local = watchAll()[m.id]?.episodes;
    return (s?.episodes ?? []).filter((e) => epSeen(m, s.n, e.n, local)).length;
  };

  const inList = (kind, id) =>
    kind === 'later'
      ? rows('library', (r) => r.series_ref === refOf(id) && !r.removed).length > 0
      : rows('collections', (r) => r.kind === 'favorite' && r.series_ref === refOf(id) && r.member).length > 0;

  function toggleList(kind, m) {
    const on = !inList(kind, m.id);
    rememberType(m);
    if (kind === 'later') ctx.sync?.enqueue(on ? 'library.add' : 'library.remove', on ? descriptor(m) : { seriesRef: refOf(m.id) });
    else ctx.sync?.enqueue('favorite.set', { ...descriptor(m), member: on });
    return on;
  }

  /** عمل من صفوف الحساب: العنوان والغلاف منها، والنوع والخلفية مما عرفه الجهاز. */
  function fromRef(ref, title, cover) {
    const id = ref.slice('cinema:'.length).split(':')[0];
    const local = watchAll()[id] ?? {};
    const work = ctx.sync?.rows?.('works', (w) => w.series_ref === refOf(id))[0];
    return { ...local, id, type: ctx.types[id] ?? local.type ?? null, title: title ?? work?.title ?? local.title ?? id, poster: cover ?? work?.cover_url ?? local.poster ?? null };
  }

  /**
   * رف من الحساب، الأحدث أولًا. المفاتيح: `later` = جدول library («أتابعها»، اسمها القديم «قائمتي»)،
   * `read_later` = «لاحقًا»، `fav` = المفضلة، `completed` = المكتمل، `all` = كلها بلا تكرار.
   * «لاحقًا» و«المكتمل» كانا يُحفظان من ⋮ ولا يظهر لهما تبويب (محفوظات مخفية).
   */
  function shelf(kind) {
    if (kind === 'all') {
      const seen = new Set();
      return ['later', 'read_later', 'fav', 'completed'].flatMap((k) => shelf(k)).filter((m) => !seen.has(m.id) && seen.add(m.id));
    }
    const newest = (a, b) => (b.updated_at ?? b.added_at ?? 0) - (a.updated_at ?? a.added_at ?? 0);
    const list =
      kind === 'later' ? rows('library', (r) => !r.removed)
        : kind === 'completed' ? rows('completions', (r) => r.member)
          : rows('collections', (r) => r.kind === (kind === 'fav' ? 'favorite' : kind) && r.member);
    // موسم المسلسل (`cinema:tt…:2`) والمسلسل عمل واحد في الرف
    const byWork = new Map();
    for (const r of list.sort(newest)) {
      const id = r.series_ref.slice('cinema:'.length).split(':')[0];
      if (!byWork.has(id)) byWork.set(id, r);
    }
    return [...byWork.values()].map((r) => fromRef(r.series_ref, r.series_title, r.cover_url));
  }

  /** «آخر المشاهدات» في الحساب: مرة لكل حلقة في الجلسة. */
  const viewed = new Set();

  function recordView(m, season, n) {
    if (!me()) return;
    const k = `${me()}:${m.id}:${season ?? 0}:${n}`;
    if (viewed.has(k)) return;
    viewed.add(k);
    rememberType(m);
    ctx.sync?.enqueue('view.add', { ...descriptor(m), chapterLabel: m.type === 'series' ? `الموسم ${season} · الحلقة ${n}` : 'فيلم', chapterNumber: m.type === 'series' ? n : null });
  }

  /** من أين يكمل: آخر حلقة غير مكتملة، أو التالية لآخر مكتملة. */
  function resumePoint(m) {
    const w = watchAll()[m.id];
    if (m.type === 'movie') {
      const e = w?.episodes?.['0:1'];
      const resume = Boolean(e && !e.done && e.position > 5000);
      return { season: null, episode: 1, position: resume ? e.position : 0, resume, record: e ?? null };
    }
    if (ctx.state.local?.ref === refOf(m.id)) return localCinemaResume(m.seasons ?? [], ctx.state.season, w);
    const first = m.seasons?.find((s) => s.n !== 0);
    if (!w?.episode) return { season: first?.n ?? 1, episode: first?.episodes[0]?.n ?? 1, position: 0, resume: false, record: null };
    const e = w.episodes?.[`${w.season}:${w.episode}`];
    if (e && !e.done) return { season: w.season, episode: w.episode, position: e.position, resume: true, record: e };
    const eps = m.seasons?.find((s) => s.n === w.season)?.episodes ?? [];
    const next = eps.find((x) => x.n > w.episode);
    if (next) return { season: w.season, episode: next.n, position: 0, resume: true, record: null };
    const nextSeason = m.seasons?.find((s) => s.n > w.season && s.n !== 0);
    return nextSeason
      ? { season: nextSeason.n, episode: nextSeason.episodes[0]?.n ?? 1, position: 0, resume: true, record: null }
      : { season: w.season, episode: w.episode, position: 0, resume: true, record: null };
  }

  /** «أكمل المشاهدة»: من الحساب (كل أجهزتك)، وموضع التوقف من الجهاز إن وُجد. */
  function continuing() {
    const local = watchAll();
    const views = rows('work_views', (r) => !r.removed).sort((a, b) => (b.viewed_at ?? 0) - (a.viewed_at ?? 0));
    const out = new Map();
    for (const v of views) {
      const w = fromRef(v.series_ref, v.series_title, v.cover_url);
      if (out.has(w.id)) continue;
      const m = /الموسم\s+(\d+)\s+·\s+الحلقة\s+(\d+(?:\.\d+)?)/.exec(v.chapter_label ?? '');
      if (m && !local[w.id]) Object.assign(w, { type: w.type ?? 'series', season: Number(m[1]), episode: Number(m[2]), episodes: {} });
      // موضع وصل من جهاز آخر بلا نوع: السجل يقول «الموسم 1 · الحلقة 5»، فليس فيلمًا
      if (m && local[w.id] && !w.type) Object.assign(w, { type: 'series', season: w.season || Number(m[1]), episode: w.episode ?? Number(m[2]) });
      if (!m && !local[w.id]) Object.assign(w, { type: w.type ?? 'movie', season: 0, episode: 1, episodes: {} });
      out.set(w.id, { ...w, at: v.viewed_at ?? w.at });
    }
    // ما شوهد هنا قبل أن يصل الحساب (أو بلا حساب) لا يضيع
    for (const w of Object.values(local)) if (w.at && !out.has(w.id)) out.set(w.id, w);
    return [...out.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  }

  return { continuing, epSeen, inList, markEpisodes, recordView, resumePoint, seasonSeen, shelf, toggleList };
}
