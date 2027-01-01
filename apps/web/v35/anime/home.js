// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { meccaDay } from '../../lib/anime-meta.js';
import { anilistFailureText } from '../anime-discover.js';
import { report as reportUpdate } from '../../lib/update-engine.js';
import { askAnimeLogo, episodeStill, loadAnimeArt } from '../../lib/anime-art.js';
import { officialBackdrops } from '../../lib/official-art.js';
import { moreButton } from '../watch-menu.js';
import { createAnimeToday } from '../anime-today.js';
import { heroSideButtons, mountHomeDepth } from '../home-look.js';
import { createHomeStage, pickOfDay } from '../home-stage.js';
import { homePlan } from '../../lib/home-layout.js';
import { wideCard } from '../home-rows.js';
import { swapRow } from '../motion-system.js';
import { createAddonRowsHome } from '../cinema/addon-rows-view.js';
import { createHomeCatalogs } from '../home-catalogs.js';
import { getAddonRuntime } from '../../addons/runtime.js';
import { anilistIdOf } from '../../lib/addon-anime.js';

export function createAnimeHome($ctx) {
  const { button, centerInStrip, clock12, currentUser, dayLabel, deps, el, emptyBox, episodeCard, genreAr, genreRail, heroMemory, image, isMovie, localWatch, minutesLeft, openAnime, openContinueMenu, openLibrary, posterCard, q, rail, seriesBackdrop, signedIn, unitLabel } = $ctx;
  // live: homeData, inList, openCollection, toast, toggleList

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
  const withLead = (w, section) => stage.lead(section, section.querySelector('.an-strip'), { title: w.title, ref: `anime:${w.id}`, logo: () => askAnimeLogo(w.id) });

  const listName = () => (signedIn() ? 'أتابعها' : 'قائمتي');

  let todayKit = null;

  const today = () => (todayKit ??= createAnimeToday({ el, image, glyph, unitLabel, isMovie, openAnime, loadAnimeArt, episodeStill, clock12, meccaDay, dayLabel, minutesLeft, moreButton, openContinueMenu, genreAr, centerInStrip, heroMemory, seriesBackdrop,
    side: (m) => heroSideButtons({ el, glyph, name: listName(), isOn: () => $ctx.inList(m.id), details: () => void openAnime(m), toggle: () => { const on = $ctx.toggleList(m); $ctx.toast(on ? `أُضيف إلى ${listName()}: ${m.title}` : `أُزيل من ${listName()}`); } }),
    onHero: (hero, again) => mountHomeDepth('anime', hero, () => deps.currentPage() === 'home' && !q('animeHome').hidden, again) }));

  // صورة العمل العريضة وشعاره: الرسمي أولًا (lib/official-art.js)، ثم بانر AniList
  const artOf = (id) => loadAnimeArt(id).catch(() => null);
  const wideOf = (m) => async () => { const a = await artOf(m.id); return [...officialBackdrops(a, ['medium']), m.banner]; };
  const asScene = (m, more) => ({ id: m.id, title: m.title, ref: `anime:${m.id}`, logo: () => askAnimeLogo(m.id), wide: wideOf(m), cover: m.poster, open: () => openAny(m), cta: 'شاهد',
    facts: [stage.rate(m.score), m.year ? String(m.year) : null, (m.genres ?? []).slice(0, 2).map(genreAr).join('، ')], ...more });

  // ───── كتالوجات الإضافات في الأنمي ─────
  /** عمل من إضافة: صفحة الأنمي بمعرّف AniList حين يُربط، وصفحة السينما لعمل برقم IMDb. */
  async function openAddonWork(m) {
    if (!m.addonId) return void deps.openCinema?.(m);
    const id = await anilistIdOf(m);
    if (!id) return void $ctx.toast('لم نجد صفحة هذا العمل. جرّب البحث باسمه.');
    void openAnime({ id, title: m.title, poster: m.poster, posterSmall: m.poster, banner: m.banner });
  }
  const openAny = (m) => (typeof m.id === 'number' && !m.addonId ? void openAnime(m) : void openAddonWork(m));
  const addonRows = createAddonRowsHome({
    section: 'anime', stripClass: 'an-strip', account: () => deps.sync?.user?.userId ?? null, el, getRuntime: deps.addonRuntime ?? getAddonRuntime, button,
    posterCard: (m) => posterCard(m, { onOpen: openAny }),
    rail: (title, items, card, opts) => rail(title, { ...opts, items, card }), shaped: (...args) => shaped(...args),
    // بنر من كتالوج: شعار العمل وصورته يأتيان بمعرّف AniList، فلا يدخله عمل بلا رابط
    heroReady: async (items) => (await Promise.all(items.slice(0, 8).map(async (m) => { const id = await anilistIdOf(m); return id ? { ...m, id, addonId: null } : null; }))).filter(Boolean),
  });

  /** صف أعمال بالشكل الذي اختاره المستخدم في «رئيسيتي»: أغلفة أو عريض أو مرقّم. */
  function shaped(shape, title, items, opts = {}) {
    if (shape === 'ranked') {
      const top = items.slice(0, 11); // الأول مشهد، وعشرة تحته صفّين كاملين على الكمبيوتر
      const best = rail(title, { ...opts, cls: 'an-rail--top', items: top.slice(1), card: (m) => posterCard(m, { rank: top.indexOf(m) + 1, onOpen: openAny }) });
      return stage.ranked(best, best.querySelector('.an-strip'), asScene(top[0]));
    }
    if (shape === 'wide') return rail(title, { ...opts, cls: 'hr-rail--wide', items, card: (m) => wideCard({ el, title: m.title, art: m.banner ?? m.poster, life: { ref: `anime:${m.id}`, work: m }, meta: [m.year, m.score ? `★ ${m.score.toFixed(1)}` : null], open: () => openAny(m) }) });
    return rail(title, { ...opts, items, card: (m) => posterCard(m, { onOpen: openAny }) });
  }

  const catalogs = createHomeCatalogs({
    section: 'anime', el, toast: (t) => $ctx.toast(t), account: () => deps.sync?.user?.userId ?? null, getRuntime: deps.addonRuntime ?? getAddonRuntime, shaped: (...args) => shaped(...args), works: (spec) => deps.catalogWorks?.(spec) ?? [], openCatalog: (spec) => deps.openCatalog?.(spec),
    adapt: (x) => ({ id: x.n, title: x.title, poster: x.cover, posterSmall: x.small, banner: x.wide, score: x.score, year: x.year, genres: x.genres, color: x.color }),
  });

  /** لماذا هذا العمل في البنر: اسم الصف الذي جاء منه. كتالوج الإضافة يُسمّى باسم المستخدم له، أو يُسكت عنه. */
  const HERO_WHY = { season: 'من أفضل الموسم', trending: 'رائج هذا الأسبوع', popular: 'من الأشهر على الإطلاق', top: 'من الأعلى تقييمًا' };
  const heroWhy = (plan) => plan.title(plan.hero, HERO_WHY[plan.hero] ?? '');

  // صف المتابعة ظاهر، وما يقوله، والبيانات التي رُسمت منها الرئيسية
  let contRow = null, contSays = '', painted = null;
  const continueRow = (cont, plan) => (cont.length && plan.shows('continue') ? withLead(cont[0], rail(plan.title('continue', 'تابع المشاهدة'), { cls: 'an-rail--history ah-cw-rail', items: cont.slice(0, HOME_HISTORY), card: (w) => today().continueCard(w), more: () => openLibrary('history') })) : null);
  const ownRow = (row) => { if (row) row.dataset.history = ''; return row; };
  /**
   * عادت الرئيسية إلى عين المستخدم: صف المتابعة يُستبدل وحده إن تغيّر، والرئيسية كاملة فقط إن وصلت بيانات بعد رسمها. كانت تبقى
   * على الحلقة القديمة والتقدّم القديم حتى يُقفل التطبيق (31 ديسمبر 2026).
   */
  function refreshHome(data) {
    if (!data) return;
    const cont = watching(), says = JSON.stringify(cont);
    if (data === painted && says === contSays) return;
    if (data !== painted || !contRow?.isConnected) return void renderHome(data);
    const next = ownRow(continueRow(cont, homePlan('anime', deps.sync?.user?.userId ?? null)));
    contRow = swapRow(contRow, next);
    contSays = says;
  }

  /** تغيّر السجل والرئيسية مرسومة: صف المتابعة وحده. وإن لم تُرسم بعد فترسمه حين تُفتح. */
  const refreshRow = () => { if (painted && contRow?.isConnected) refreshHome(painted); };

  function renderHome(data) {
    const blocks = el('div', 'an-home');
    const plan = homePlan('anime', deps.sync?.user?.userId ?? null);
    // التصميم المعتمد: البنر من جدول اليوم، ثم تابع المشاهدة، ثم جدول الأسبوع (anime-today.js)
    // البنر من الصف الذي اختاره المستخدم في «رئيسيتي»؛ ولو لم يصل بعد فبنر اليوم
    const lists = { season: data.season, trending: data.trending, popular: data.popular, top: data.top };
    const chosen = plan.hero ? (lists[plan.hero] ?? addonRows.heroItems(plan.hero, () => { if ($ctx.homeData()) renderHome($ctx.homeData()); }) ?? []).filter((m) => m?.poster).slice(0, 8) : [];
    const hero = data.week?.length || chosen.length ? today().todayHero(data.week ?? [], Date.now(), { fill: data.season ?? [], chosen, why: chosen.length ? heroWhy(plan) : null }) : null;
    if (hero) blocks.append(hero);
    const rows = [];
    const list = (id, title, items, opts) => { if (items?.length && plan.shows(id)) rows.push([id, shaped(plan.shape(id), plan.title(id, title), items, opts)]); };
    const air = data.week?.length && plan.shows('schedule') ? today().schedule(data.week, Date.now(), { more: deps.openUpdates ? () => deps.openUpdates('anime') : null }) : null;
    // «رائج الآن» و«حلقات جديدة» بديلان حين لا يصل جدول الأسبوع، لا حين يخفيه المستخدم
    const noWeek = !air && !data.week?.length;
    if (noWeek) list('now', 'رائج الآن', data.trending?.slice(0, 12), { more: () => $ctx.openCollection({ kind: 'trending' }) });
    const cont = watching();
    contSays = JSON.stringify(cont);
    contRow = ownRow(continueRow(cont, plan));
    painted = data;
    if (contRow) rows.push(['continue', contRow]);
    if (air) rows.push(['schedule', air]);
    // «حلقات جديدة» صارت داخل جدول البث (أمس واليوم)؛ تبقى شريطًا فقط لمحفوظ قديم بلا جدول
    if (noWeek && data.latest?.length) rows.push(['latest', rail(plan.title('latest', 'حلقات جديدة'), { sub: 'نزلت هذا الأسبوع', cls: 'an-rail--wide', items: data.latest.slice(0, 16), card: episodeCard, more: deps.openUpdates ? () => deps.openUpdates('anime') : undefined })]);
    list('season', 'الأفضل هذا الموسم', data.season, { sub: `موسم ${data.seasonName}`, more: () => $ctx.openCollection({ kind: 'season' }) });
    if (plan.shows('genres')) rows.push(['genres', genreRail()]);
    list('trending', 'رائج هذا الأسبوع', data.trending, { more: () => $ctx.openCollection({ kind: 'trending', title: 'رائج هذا الأسبوع' }) });
    const shownIds = new Set([...(data.season ?? []).slice(0, 10), ...(data.trending ?? []).slice(0, 6)].map((m) => String(m.id)));
    const daily = plan.shows('daily') ? pickOfDay(data.top, { skip: (m) => shownIds.has(String(m.id)) || cont.some((w) => String(w.id) === String(m.id)) }) : null;
    if (daily) rows.push(['daily', stage.scene(asScene(daily, { kicker: plan.title('daily', 'اختيار اليوم من الأعلى تقييمًا'), story: null, cta: 'ابدأه الليلة' }))]);
    list('popular', 'الأشهر على الإطلاق', data.popular, { more: () => $ctx.openCollection({ kind: 'popular' }) });
    list('top', 'الأعلى تقييمًا', data.top?.filter((m) => m !== daily), { more: () => $ctx.openCollection({ kind: 'top' }) });
    // ما اختاره المستخدم من كتالوجات إضافاته: بعد كل الأقسام، أو حيث رتّبها في «رئيسيتي»
    const extra = addonRows.mount(() => true, { layout: plan, split: plan.split });
    if (plan.split) rows.push(...(extra ?? []));
    blocks.append(...catalogs.arrange(plan, rows));
    if (extra && !plan.split) blocks.append(extra);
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
      strip.dataset.shelf = wide ? 'wide' : 'cover';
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

  return { stopAddonRows: addonRows.stop, refreshHome, refreshRow, renderError, renderHome, renderSkeleton, senseAnime, today, watching };
}
