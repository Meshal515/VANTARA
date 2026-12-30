// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { meccaDay } from '../../lib/anime-meta.js';
import { anilistFailureText } from '../anime-discover.js';
import { report as reportUpdate } from '../../lib/update-engine.js';
import { episodeStill, loadAnimeArt } from '../../lib/anime-art.js';
import { moreButton } from '../watch-menu.js';
import { createAnimeToday } from '../anime-today.js';
import { heroSideButtons, mountHomeDepth } from '../home-look.js';
import { createHomeStage, pickOfDay } from '../home-stage.js';

export function createAnimeHome($ctx) {
  const { button, centerInStrip, clock12, currentUser, dayLabel, deps, el, emptyBox, episodeCard, genreAr, genreRail, heroMemory, image, isMovie, localWatch, minutesLeft, openAnime, openContinueMenu, openLibrary, posterCard, q, rail, seriesBackdrop, signedIn, unitLabel } = $ctx;
  // live: openCollection

  // ───────────── الرئيسية ─────────────

  const watching = () => {
    const local = localWatch();
    const entries = new Map(Object.values(local).filter((w) => w?.id && w.episode && !w._remoteOnly).map((w) => [String(w.id), w]));
    // The owner's server history survives reinstall and is visible on every device.
    // A local position is useful for resume, but never stands in for another user's data.
    if (signedIn()) for (const row of deps.sync.rows('work_views', (r) => r.user_id === currentUser() && !r.removed && r.series_ref?.startsWith('anime:'))) {
      const rawId = row.series_ref.slice(6);
      const id = rawId.startsWith("addon-") ? rawId : Number(rawId);
      const episode = Number(row.chapter_number ?? /\d+(?:\.\d+)?/.exec(row.chapter_label ?? '')?.[0]);
      if ((!String(id).startsWith("addon-") && !Number.isFinite(id)) || !Number.isFinite(episode) || episode <= 0) continue;
      // موضع من جهاز آخر (ANX1) لعمل لم يُشغَّل هنا: يُلحق ببطاقة الحساب
      const old = entries.get(String(id)) ?? (local[String(id)]?._remoteOnly ? local[String(id)] : null);
      if (old && !old._remoteOnly && old.at >= row.viewed_at) continue;
      entries.set(String(id), {
        id, episode, at: row.viewed_at, title: row.series_title ?? old?.title ?? `#${id}`,
        poster: row.cover_url ?? old?.poster ?? null, episodes: old?.episodes ?? {},
        format: row.chapter_label === 'الفيلم' ? 'MOVIE' : old?.format ?? null,
      });
    }
    return [...entries.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  };

  const HOME_HISTORY = 13;

  const stage = createHomeStage({ el });
  const withLead = (w, section) => stage.lead(section, section.querySelector('.an-strip'), { title: w.title, logo: async () => (await loadAnimeArt(w.id).catch(() => null))?.logo ?? null });

  const listName = () => (signedIn() ? 'أتابعها' : 'قائمتي');

  let todayKit = null;

  const today = () => (todayKit ??= createAnimeToday({ el, image, glyph, unitLabel, isMovie, openAnime, loadAnimeArt, episodeStill, clock12, meccaDay, dayLabel, minutesLeft, moreButton, openContinueMenu, genreAr, centerInStrip, heroMemory, seriesBackdrop,
    side: (m) => heroSideButtons({ el, glyph, name: listName(), isOn: () => $ctx.inList(m.id), details: () => void openAnime(m), toggle: () => { const on = $ctx.toggleList(m); $ctx.toast(on ? `أُضيف إلى ${listName()}: ${m.title}` : `أُزيل من ${listName()}`); } }),
    onHero: (hero, again) => mountHomeDepth('anime', hero, () => deps.currentPage() === 'home' && !q('animeHome').hidden, again) }));

  // صورة العمل العريضة وشعاره: خلفية metahub بمعرّف IMDb، ثم fanart، ثم بانر AniList
  const artOf = (id) => loadAnimeArt(id).catch(() => null);
  const wideOf = (m) => async () => { const a = await artOf(m.id); return [/^tt\d+$/.test(a?.imdb ?? '') ? `https://images.metahub.space/background/medium/${a.imdb}/img` : null, a?.fanart, m.banner]; };
  const logoOf = (m) => async () => (await artOf(m.id))?.logo ?? null;
  const asScene = (m, more) => ({ id: m.id, title: m.title, logo: logoOf(m), wide: wideOf(m), cover: m.poster, open: () => void openAnime(m), cta: 'شاهد',
    facts: [stage.rate(m.score), m.year ? String(m.year) : null, (m.genres ?? []).slice(0, 2).map(genreAr).join('، ')], ...more });

  function renderHome(data) {
    const blocks = el('div', 'an-home');
    // التصميم المعتمد: البنر من جدول اليوم، ثم تابع المشاهدة، ثم جدول الأسبوع (anime-today.js)
    const hero = data.week?.length ? today().todayHero(data.week, Date.now(), { fill: data.season ?? [] }) : null;
    if (hero) blocks.append(hero);
    const air = data.week?.length ? today().schedule(data.week, Date.now(), { more: deps.openUpdates ? () => deps.openUpdates('anime') : null }) : null;
    if (!air && data.trending?.length) blocks.append(rail('رائج الآن', { items: data.trending.slice(0, 12), card: (m) => posterCard(m), more: () => $ctx.openCollection({ kind: 'trending' }) }));
    const cont = watching();
    if (cont.length) blocks.append(withLead(cont[0], rail('تابع المشاهدة', { cls: 'an-rail--history ah-cw-rail', items: cont.slice(0, HOME_HISTORY), card: (w) => today().continueCard(w), more: () => openLibrary('history') })));
    if (air) blocks.append(air);
    // «حلقات جديدة» صارت داخل جدول البث (أمس واليوم)؛ تبقى شريطًا فقط لمحفوظ قديم بلا جدول
    if (!air && data.latest?.length) blocks.append(rail('حلقات جديدة', { sub: 'نزلت هذا الأسبوع', cls: 'an-rail--wide', items: data.latest.slice(0, 16), card: episodeCard, more: deps.openUpdates ? () => deps.openUpdates('anime') : undefined }));
    if (data.season?.length) {
      const top = data.season.slice(0, 11); // الأول مشهد، وعشرة تحته صفّين كاملين على الكمبيوتر
      const best = rail('الأفضل هذا الموسم', { sub: `موسم ${data.seasonName}`, cls: 'an-rail--top', items: top.slice(1), card: (m) => posterCard(m, { rank: top.indexOf(m) + 1 }), more: () => $ctx.openCollection({ kind: 'season' }) });
      blocks.append(stage.ranked(best, best.querySelector('.an-strip'), asScene(top[0])));
    }
    blocks.append(genreRail());
    if (data.trending?.length) blocks.append(rail('رائج هذا الأسبوع', { items: data.trending, card: (m) => posterCard(m), more: () => $ctx.openCollection({ kind: 'trending', title: 'رائج هذا الأسبوع' }) }));
    const shownIds = new Set([...(data.season ?? []).slice(0, 10), ...(data.trending ?? []).slice(0, 6)].map((m) => String(m.id)));
    const daily = pickOfDay(data.top, { skip: (m) => shownIds.has(String(m.id)) || cont.some((w) => String(w.id) === String(m.id)) });
    if (daily) blocks.append(stage.scene(asScene(daily, { kicker: 'اختيار اليوم من الأعلى تقييمًا', story: null, cta: 'ابدأه الليلة' })));
    if (data.popular?.length) blocks.append(rail('الأشهر على الإطلاق', { items: data.popular, card: (m) => posterCard(m), more: () => $ctx.openCollection({ kind: 'popular' }) }));
    if (data.top?.length) blocks.append(rail('الأعلى تقييمًا', { items: data.top.filter((m) => m !== daily), card: (m) => posterCard(m), more: () => $ctx.openCollection({ kind: 'top' }) }));
    blocks.append(el('p', 'an-credit', 'بيانات الأعمال من AniList · التشغيل من المصادر العربية'));
    q('animeHome').replaceChildren(blocks);
    return blocks;
  }

  function renderSkeleton() {
    const box = el('div', 'an-home');

    for (const wide of [true, false]) {
      const r = el('section', `an-rail${wide ? ' an-rail--wide' : ''}`);
      const head = el('div', 'an-rail-head');
      head.append(el('span', 'an-skel an-skel-line'));
      const strip = el('div', 'an-strip');
      for (let i = 0; i < 5; i++) strip.append(el('div', `an-skel ${wide ? 'an-skel-wide' : 'an-skel-poster'}`));
      r.append(head, strip);
      box.append(r);
    }
    q('animeHome').replaceChildren(box);
  }

  function renderError(retry, error = null) {
    const box = emptyBox('offline', 'تعذّر جلب الأنمي', anilistFailureText(error, 'جلب الأنمي'));
    box.append(button('an-btn an-btn--primary', 'أعد المحاولة', retry));
    q('animeHome').replaceChildren(box);
  }

  // ‹2› stateful statements in between stay in anime.js
  /** مجسّ Update Engine: حلقات AniList (بوقت بثها الحقيقي إن وُجد). */
  function senseAnime(list) {
    for (const m of list) {
      if (!m?.id || !(m.episode > 0)) continue;
      reportUpdate({
        work: `anime:${m.id}`,
        section: 'anime',
        kind: 'episode',
        title: m.title,
        cover: m.poster ?? m.posterSmall ?? null,
        source: { s: 'anilist' },
        units: [{ number: m.episode, ...(m.airedAt ? { publishedAt: m.airedAt } : {}) }],
      });
    }
  }

  return { renderError, renderHome, renderSkeleton, senseAnime, today, watching };
}
