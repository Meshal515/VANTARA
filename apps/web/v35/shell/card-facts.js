/**
 * ما تقوله نافذة البطاقة عن عملها (card-life.js): اسمه وحقائقه وأين وقفت، ومشهده وشعاره، وما تفعله أزراره.
 *
 * ما يُعرف من البطاقة أو من الجهاز يأتي فورًا (`describe`). وما يحتاج الشبكة (`more`) يُطلب عند وقفة المؤشر على بطاقة
 * واحدة، بسلسلة الصور الرسمية نفسها (lib/official-art.js) وبذاكرتها. AniList له ميزانية هنا فوق بوابته العامة: من يمر
 * على خمسين بطاقة لا يأكل حصة من يفتح عملًا.
 */
import { workOf } from '../card-life.js';
import { logoReady, sceneReady } from '../card-window.js';
import { countLabel } from '../plural.js';
import { FORMAT_AR, fetchAnimeDetail } from '../../lib/anime-meta.js';
import { loadAnimeArt } from '../../lib/anime-art.js';
import { GENRES_AR, TYPE_AR, resolveWork } from '../../lib/cinema-meta.js';
import { imdbBackdrop, officialArt, officialBackdrops } from '../../lib/official-art.js';
import { logoOfImdb } from '../../lib/together/art.js';
import { isRemovedAny } from '../../lib/removed-works.js';

/** عداد بسيط: كم طلبًا في الدقيقة للنوافذ وحدها. */
export function budget(max, perMs, now = () => Date.now()) {
  let used = [];
  return () => { const t = now(); used = used.filter((x) => t - x < perMs); if (used.length >= max) return false; used.push(t); return true; };
}

/** «9 حلقات جديدة»، «فصلان جديدان»: الصفة تتبع معدودها. واحدة لا تُذكر: البطاقة نفسها تقولها. */
export const freshLabel = (n, kind) => (n < 2 ? null : `${countLabel(n, kind === 'manga' ? 'chapter' : 'episode')} ${n === 2 ? (kind === 'manga' ? 'جديدان' : 'جديدتان') : kind === 'manga' && n % 100 > 10 ? 'جديدًا' : 'جديدة'}`);
const text = (v) => (typeof v === 'string' ? v : v?.english ?? v?.romaji ?? v?.native ?? '');
const minutes = (ms) => Math.max(1, Math.round(ms / 60_000));

export function createCardFacts(ctx) {
  const { sync } = ctx;
  // live: me, root, anime, cinema, openWork, playAnime, playCinema, ratingFor, artFor, libraryEntry, descriptorOf, titleOf, genreAr, count, options, toast
  const anilist = budget(12, 60_000);
  const found = new Map(); // مرجع ← ما جاء من الشبكة
  const keep = (ref, job) => { found.delete(ref); found.set(ref, job); while (found.size > 80) found.delete(found.keys().next().value); return job; };

  /** هوية البطاقة: عملها المسجَّل، ثم مفاتيحها، ثم مرجعها. */
  function identify(card) {
    const w = card._work ? { ref: String(card._work.id), work: card._work } : workOf(card);
    const ref = String(w?.ref ?? card.dataset.ref ?? card.dataset.work?.split(' ')[0] ?? '');
    const [, kind, id] = /^(anime|cinema):([^:\s]+)/.exec(ref) ?? [];
    if (kind) return { kind, id, ref: `${kind}:${id}`, w: w ?? {} };
    if (!/^(ext|al):\S/.test(ref) || !w) return null;
    // بطاقة تعرف مرجع المانجا واسمها وحدهما: العمل كاملًا من المحفوظ والخادم، وفوقه ما تعرفه البطاقة
    const seen = w.work ?? {};
    const work = seen._work ? seen : { ...ctx.workFromRef(ref, text(seen.title), seen.poster ?? null), ...(seen.genres?.length ? { genres: seen.genres } : {}), wideBanner: seen.wideBanner ?? null, chapters: seen.chapters ?? null, averageScore: seen.score ? seen.score * 10 : null, form: seen.form ?? null, color: seen.color ?? null };
    return { kind: 'manga', id: ref, ref, w: { ...w, work } };
  }
  const nameOf = (card) => card.querySelector('.work-title, .an-card-title, .ah-cw-name > b, .ah-row-tx > b, .cn-poster-title, .cn-wide-title, .cn-chart-copy b, .uv-t1, .uv-rv-t, .uv-slot-title, .ul-title, .up-title, .us-t1, .dw-t, .pf-card-title, strong, b')?.textContent?.trim();
  const genres = (list) => (list ?? []).slice(0, 2).map((g) => GENRES_AR[g] ?? ctx.genreAr(g)).join('، ') || null;
  const viewOf = (ref) => sync.rows('work_views', (r) => r.user_id === ctx.me() && !r.removed && (r.series_ref === ref || r.series_ref?.startsWith(`${ref}:`))).sort((a, b) => (b.viewed_at ?? 0) - (a.viewed_at ?? 0))[0] ?? null;
  const completed = (ref) => sync.rows('completions', (r) => r.user_id === ctx.me() && r.series_ref === ref && r.member).length > 0;

  /** أين وقف في عمل يُشاهد: من سجل هذا الجهاز (بالدقيقة)، وإلا من حسابه (بالحلقة). */
  function watched(kind, id, ref) {
    const w = (kind === 'anime' ? ctx.anime : ctx.cinema)?.watchOf?.(id);
    const n = w?.episode, e = kind === 'anime' ? w?.episodes?.[n] : w?.episodes?.[`${w?.season ?? 0}:${n}`];
    if (w && n != null) {
      const movie = kind === 'anime' ? w.format === 'MOVIE' : w.type === 'movie' || !Number(n);
      const label = movie ? null : kind === 'cinema' && w.season ? `الموسم ${w.season} · الحلقة ${n}` : `الحلقة ${n}`;
      const left = e?.duration && !e.done ? `باقي ${countLabel(minutes(e.duration - e.position), 'minute')}` : null;
      const ratio = e?.duration && !e.done ? Math.min(1, e.position / e.duration) : 0;
      return { movie, season: w.season ?? null, episode: Number(n), position: e?.done ? null : e?.position ?? null, done: Boolean(e?.done), label: [label ?? (e?.done ? 'شوهد' : 'بدأته'), left].filter(Boolean).join(' · '), ratio };
    }
    const v = viewOf(ref);
    return v ? { movie: false, season: null, episode: Number(v.chapter_number) || null, position: null, done: false, label: v.chapter_label ?? 'بدأته', ratio: 0 } : null;
  }

  function library(ref, row) {
    const has = () => sync.rows('library', (r) => r.user_id === ctx.me() && !r.removed && r.series_ref === ref)[0] ?? null;
    return {
      saved: Boolean(has()),
      toggle: ctx.me() ? () => {
        const had = has();
        if (had) sync.enqueue('library.remove', { seriesRef: ref }); else sync.enqueue('library.add', row());
        ctx.toast(had ? 'أُزيل من مكتبتك' : 'أُضيف إلى مكتبتك');
        return !had;
      } : null,
    };
  }

  function animeFacts(card, { id, ref, w }) {
    const m = w.work ?? {};
    const facts = (x) => ({ score: x.score ?? null, form: x.form ?? FORMAT_AR[x.format] ?? null, year: x.year ?? null, genres: genres(x.genres), count: x.episodes && x.format !== 'MOVIE' ? countLabel(x.episodes, 'episode') : null });
    const at = watched('anime', id, ref);
    const plays = Boolean(ctx.anime?.sourcesAvailable?.());
    const next = at?.done && !at.movie ? at.episode + 1 : at?.episode;
    const resumes = plays && next && !at.movie;
    return {
      title: m.title ?? nameOf(card) ?? '', tone: m.color ?? null, facts: facts(m), where: at && { label: at.label, ratio: at.ratio },
      primary: { icon: 'play', label: resumes ? `${at.done ? 'شاهد' : 'أكمل'} الحلقة ${next}` : at?.movie && plays ? 'أكمل الفيلم' : 'شاهد', run: at && plays && next ? () => ctx.playAnime(ref, { title: m.title ?? nameOf(card), cover: m.poster ?? null, chapter: { number: next, label: '' }, play: true }) : () => card.click() },
      async more() {
        const art = await loadAnimeArt(Number(id));
        const [scene, logo] = await Promise.all([sceneReady([...officialBackdrops(art, ['medium']), officialArt(m.banner)].filter(Boolean)), logoReady(art?.logo)]);
        return { scene, logo };
      },
      // التصنيفات والتقييم من AniList لمن لا تعرفهما بطاقته (سجل المشاهدة)، وفي حدود ميزانية النوافذ
      async rest() {
        if (m.genres?.length || (m.score && m.year) || !/^\d+$/.test(id) || !anilist()) return null;
        const d = await fetchAnimeDetail(id, { priority: 'background' });
        return d && facts({ ...m, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)) });
      },
    };
  }

  function cinemaFacts(card, { id, ref, w }) {
    const m = w.work ?? {};
    const facts = (x) => ({ score: x.rating ?? null, form: x.form ?? TYPE_AR[x.type] ?? null, year: x.year ?? null, genres: genres(x.genres), count: x.type === 'series' && x.seasons?.length > 1 ? countLabel(x.seasons.filter((s) => s.n > 0).length, 'season') : null });
    const at = watched('cinema', id, ref);
    const plays = Boolean(ctx.anime?.sourcesAvailable?.()) && /^tt/.test(id);
    const go = at && plays && !at.done && (at.movie || at.episode);
    return {
      title: m.title ?? nameOf(card) ?? '', tone: null, facts: facts(m), where: at && { label: at.label, ratio: at.ratio },
      primary: { icon: 'play', label: !go ? 'شاهد' : at.movie ? 'أكمل الفيلم' : `أكمل الحلقة ${at.episode}`, run: go ? () => ctx.playCinema(ref, { title: m.title ?? nameOf(card), cover: m.poster ?? null, type: m.type ?? null, playAt: { season: at.season, episode: at.movie ? 1 : at.episode, position: at.position ?? 0 } }) : () => card.click() },
      async more() {
        const [scene, logo] = await Promise.all([sceneReady([...new Set([officialArt(m.background), imdbBackdrop(id)])].filter(Boolean)), logoReady(m.logo ?? logoOfImdb(id))]);
        return { scene, logo };
      },
      async rest() {
        if (m.genres?.length && m.type) return null;
        const { work: d } = await resolveWork(id, { title: m.title ?? nameOf(card) ?? null, hint: m.type ?? null });
        return d && facts({ ...d, ...Object.fromEntries(Object.entries(m).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length))) });
      },
    };
  }

  function mangaFacts(card, { ref, w }) {
    const work = w.work, title = ctx.titleOf(work);
    const read = viewOf(ref) ?? (work._viewLabel ? { chapter_label: work._viewLabel, chapter_number: Number(/[\d.]+/.exec(work._viewLabel)?.[0]) || null } : null);
    const n = read?.chapter_number ?? null;
    const label = read ? (n != null ? `الفصل ${n}` : read.chapter_label) : null;
    const facts = (x) => ({ score: x.score ?? (work.averageScore ? work.averageScore / 10 : null), form: work.form ?? null, year: null, genres: genres(work.genres?.length ? work.genres : x.genres), count: work.chapters ? countLabel(work.chapters, 'chapter') : null });
    return {
      title, tone: work.color ?? null, facts: facts({}), where: label ? { label: `وصلت إلى ${label}`, ratio: 0 } : null,
      primary: { icon: 'book', label: n != null ? 'أكمل القراءة' : 'اقرأ', run: () => (n != null ? ctx.openWork(work, { readNumber: Number(n) }) : card.click()) },
      async more() {
        const name = work._work?.title || text(work.title) || title;
        const [rated, art] = await Promise.all([ctx.ratingFor(name), ctx.artFor(name)]).catch(() => [null, null]);
        if (rated?.adult) return { adult: true };
        const scene = await sceneReady([officialArt(work.wideBanner), officialArt(art?.banner)].filter(Boolean));
        return { scene, logo: null, facts: facts({ score: rated?.score, genres: art?.genres }), tone: art?.color ?? null };
      },
    };
  }

  /** وصف العمل على بطاقة، أو null إن لم تكن بطاقة عمل (أو كان محذوفًا من التطبيق). */
  function describe(card) {
    const who = identify(card);
    if (!who || isRemovedAny([who.ref, who.id])) return null;
    const base = who.kind === 'anime' ? animeFacts(card, who) : who.kind === 'cinema' ? cinemaFacts(card, who) : mangaFacts(card, who);
    if (!base.title) return null;
    const cover = who.w.work?.poster ?? who.w.work?.coverImage?.large ?? card.querySelector('img')?.src ?? null;
    const shelf = library(who.ref, () => (who.kind === 'manga' ? ctx.descriptorOf(who.w.work) : { seriesRef: who.ref, seriesTitle: base.title, coverUrl: cover, sourceId: null }));
    const news = Number(who.w.fresh) || Number(who.w.work?._newCount) || 0;
    const { more: job, rest = null } = base;
    const once = (key, fn) => found.get(key) ?? keep(key, fn().then((m) => m, (error) => { found.delete(key); throw error; }));
    const opts = card.querySelector('.cw-more');
    return {
      ref: who.ref, kind: who.kind, ...base, ...shelf,
      fresh: freshLabel(news, who.kind),
      done: completed(who.ref) ? (who.kind === 'manga' ? 'أكملت قراءته' : 'أكملت مشاهدته') : null,
      device: ctx.count(who.ref) > 0,
      open: () => card.click(),
      options: opts ? () => opts.click() : ctx.options?.(who, card) ?? null,
      /** المشهد والشعار: النافذة تنتظرهما قليلًا. و`rest` حقائق تُكمَّل في مكانها إن تأخرت. */
      more: () => once(who.ref, job),
      rest: rest ? () => once(`${who.ref}#rest`, rest) : null,
    };
  }
  // شوهد أو محمّل: رمز صغير على الغلاف. الجدول يُقرأ مرة كل ثانيتين لا مع كل بطاقة من مئات
  let done = null, doneAt = 0;
  function mark(ref) {
    if (!done || Date.now() - doneAt > 2000) { doneAt = Date.now(); done = new Set(sync.rows('completions', (r) => r.user_id === ctx.me() && r.member).map((r) => r.series_ref)); }
    const kept = done.has(ref) ? ['check', ref.startsWith('anime:') || ref.startsWith('cinema:') ? 'شاهدته' : 'قرأته'] : ctx.count(ref) > 0 ? ['downloaded', 'محمّل على جهازك'] : null;
    if (!kept) return null;
    const n = ctx.el('span', 'cl-mark');
    n.innerHTML = ctx.glyph(kept[0], { size: 16 });
    n.setAttribute('role', 'img');
    n.setAttribute('aria-label', kept[1]);
    return n;
  }
  return { describe, identify, mark };
}
