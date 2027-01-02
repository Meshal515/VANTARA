// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { available, browseLive, displayName, isAdult, mergeWorkPages } from '../works.js';
import { readKv, writeKv } from '../../lib/chapter-store.js';
import engine from '../../lib/extension-engine.js';
import { countLabel, wideCards } from '../plural.js';
import { rankFriendsReading } from '../friends-reading.js';
import { createFeedSnapshot } from '../feed-snapshot.js';
import { mergeEditions } from '../work-ref.js';
import { fetchMangaPopular } from '../../lib/manga-meta.js';
import { motionActive, fadeIn } from '../page-motion.js';
import { canonicalRefOf } from '../../lib/manga-alias-store.js';
import { awayFrom } from '../arrival.js';
import { mountMangaSourceSections, orderUserSources } from '../latest-hub.js';
import { isNonLatestSource } from '../../addons/latest-providers.js';
import { buildsLibrary, noteSourceTiers } from '../../lib/source-policy.js';
import { unreachable } from '../../lib/reach.js';
import { homePlan } from '../../lib/home-layout.js';
import { mangaWork } from '../../lib/discover-feed.js';
import { createHomeCatalogs } from '../home-catalogs.js';
import { wideCard } from '../home-rows.js';
import { normalizeTitle } from '../../lib/catalog.js';
import { isRemovedAny } from '../../lib/removed-works.js';
import { createHomeStage } from '../home-stage.js';
import { CLEAN_RULES, reviewedOut } from '../../lib/adult-filter.js';

/** «فهد» · «فهد ونورة» · «فهد و3 غيره»: من يقرأ العمل، تحت غلافه. */
export function readersLabel(names) {
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  return names.length === 2 ? `${names[0]} و${names[1]}` : `${names[0]} و${names.length - 1} غيره`;
}

export function createHome(ctx) {
  const { GENRES, deps, el, emptyState, genreAr, historyWorks, libraryWorks, mountImage, openCollection, openNativeAddonSource, openWork, refreshHomeUpdates, renderGrid, renderHero, renderHeroFallback, renderStrip, showAddMangaSource, skeletonCards, sync, titleOf, uniqueById, workFromRef, workOfEvent } = ctx;
  // live: currentPage, handsAt, handsDown, homeCheckedAt, latestPartial, latestRunnerRef, mangaSourcesCtrl, mangaSourcesSection, me, q, root, sourceVerification, state

  // ───────────────────────── الرئيسية ─────────────────────────

  /**
   * أقسام الرئيسية بإيقاع مجلة لا شريطًا مكررًا: لكل نوع تركيبه.
   *   - آخر المشاهدات: بطاقات عريضة تقول أين وقفت.
   *   - الرائج: قائمة مرتّبة بأرقام، ثلاثة صفوف تُسحب أفقيًا.
   *   - آخر التحديثات: شبكة 3×3 ثابتة.
   *   - الباقي: أغلفة طولية.
   */
  const HOME_LAYOUT = {
    history: { kicker: '', layout: 'resume', limit: 12 },
    libraryReading: { kicker: '', layout: 'covers', limit: 14 },
    friends: { kicker: '', layout: 'covers', limit: 14 },
    trending: { kicker: '', layout: 'chart', limit: 12 },
    recent: { kicker: '', layout: 'grid', limit: 5 },
    sourcesNow: { kicker: '', layout: 'grid', limit: 5 },
  };

  /** «رئيسيتي»: ترتيب المستخدم وأسماؤه وأشكاله لهذا الحساب. */
  const planOf = () => homePlan('manga', sync.user?.userId ?? null);
  const catalogs = createHomeCatalogs({
    section: 'manga', el, toast: (t) => ctx.toast?.(t), account: () => sync.user?.userId ?? null, works: (spec) => ctx.catalogWorks(spec), openCatalog: (spec) => ctx.openCatalog(spec), adapt: (x) => x.work ?? mangaWork(x),
    shaped: (shape, title, items, { more } = {}) => {
      const s = sectionBlock(title, null, items, 'own', shape);
      if (more) { const b = el('button', 'link'); b.type = 'button'; b.innerHTML = `<span>الكل</span>${glyph('chevron')}`; b.setAttribute('aria-label', `عرض الكل: ${title}`); b.onclick = more; s.querySelector('.section-head').append(b); }
      return s;
    },
  });
  const SHAPE_LAYOUT = { covers: 'covers', ranked: 'chart', wide: 'wide' };

  function sectionBlock(title, kind, items, layoutKind = kind, shape = null) {
    const own = HOME_LAYOUT[layoutKind] ?? { kicker: '', layout: 'covers', limit: 14 };
    const spec = shape ? { ...own, layout: SHAPE_LAYOUT[shape] } : own;
    const s = el('section', `section section--${spec.layout}`);
    s.dataset.kind = layoutKind ?? 'friends';
    s.addEventListener?.('pointerdown', () => { feedTouchedAt.set(kind, Date.now()); }, { passive: true });
    const h = el('div', 'section-head');
    const titles = el('div', 'section-titles');
    if (spec.kicker) titles.append(el('span', 'section-eyebrow', spec.kicker));
    titles.append(el('h2', null, title));
    h.append(titles);
    if (kind) {
      const b = el('button', 'link');
      b.type = 'button';
      b.innerHTML = `<span>الكل</span>${glyph('chevron')}`;
      b.setAttribute('aria-label', `عرض الكل: ${title}`);
      b.onclick = () => void openCollection(kind);
      h.append(b);
    }
    const strip = el('div', `card-strip card-strip--${spec.layout}`);
    if (spec.layout === 'covers') { strip.dataset.shelf = 'cover'; if (!kind) strip.dataset.shelfAll = ''; }
    // قسم «آخر التحديثات» في رئيسية المانجا يعرض 5 أعمال فقط دائمًا بنفس تصميمه الأصلي
    strip.dataset.limit = String(layoutKind === 'recent' && !wideCards() ? 5 : (spec.layout === 'grid' && globalThis.matchMedia?.('(min-width: 700px)').matches ? 12 : spec.limit));
    s.append(h, strip);
    fill(s, layoutKind, items);
    return s;
  }

  /** يملأ شريط قسم ببطاقات شكله: «العريض» بطاقاته منه (home-rows.js)، والباقي بطاقات المانجا نفسها. */
  function fillStrip(strip, items) {
    if (!strip.classList.contains('card-strip--wide')) return void renderStrip(strip, items);
    strip.className = 'card-strip--wide hr-strip';
    strip.dataset.shelf = 'wide';
    strip.replaceChildren(...items.slice(0, 12).map((w) => wideCard({
      el, title: titleOf(w), life: { ref: String(w.id), work: w }, art: w.wideBanner, mount: w.wideBanner ? null : (frame) => void mountImage(frame, w),
      meta: [w.chapters ? countLabel(w.chapters, 'chapter') : null, (w.genres || []).slice(0, 2).map(genreAr).join('، ')], open: () => void openWork(w),
    })));
  }

  const stage = createHomeStage({ el });
  /**
   * مشاهد الرئيسية للكمبيوتر والآيباد. شكل المانجا على الجوال اعتمده المالك («جوال لا، لا تلمسها نهائيا»)، ومعه الجوال بالعرض.
   * يتبدل حين يتبدل المقاس نفسه (جوال قابل للطي، نافذة تُكبَّر) فتُبنى الأقسام من جديد بشكل واحد.
   */
  const roomy = globalThis.matchMedia?.('(min-width: 700px) and (min-height: 500px)') ?? null;
  const staged = () => Boolean(roomy?.matches);
  // `listen` القشرة: تُلغى مع القشرة. مراقبة بلا إلغاء أبقت كل واجهة قديمة في الذاكرة بعد تبديل الحساب
  ctx.listen(roomy, 'change', () => { if (!ctx.root.isConnected) return; ctx.q('homeSections')?.replaceChildren(); lastHomeRenderSig = ''; renderHome(); });
  /**
   * القسم بمشهده: «تابع القراءة» آخر عمل قرأته كبيرًا فوق البقية، والصف المرقّم («الأكثر قراءة» كما صُمّم) الأول مشهدًا برقمه والقائمة من الثاني.
   * بطاقة المشهد هي بطاقة العمل نفسها في شريط من واحدة، فتُحدَّث بالمطابقة كغيرها ولا تُعاد من جديد.
   */
  function fill(section, kind, items) {
    const strip = section.querySelector(':is(.card-strip, .hr-strip):not(.card-strip--lead)');
    if (!staged()) return fillStrip(strip, items);
    if (kind === 'history') {
      let lead = section.querySelector('.card-strip--lead');
      if (!lead) { lead = el('div', 'card-strip card-strip--lead'); lead.dataset.limit = '1'; strip.before(lead); }
      renderStrip(lead, items.slice(0, 1));
      const card = lead.firstElementChild;
      if (card && !card.querySelector('.hs-amb')) { const amb = el('span', 'hs-amb'); amb.setAttribute('aria-hidden', 'true'); void mountImage(amb, items[0]); card.prepend(amb); }
      items = items.slice(1);
      strip.hidden = !items.length;
    } else if (section.classList.contains('section--chart') && items.length > 3) {
      const first = items[0];
      const old = section.querySelector('.hs-scene');
      if (old?.dataset.workId !== String(first.id)) {
        old?.remove();
        section.classList.add('hs-ranked');
        strip.before(stage.scene({ id: first.id, rank: 1, title: titleOf(first), wide: [first.wideBanner], cover: first.coverImage?.extraLarge ?? first.coverImage?.large, open: () => openWork(first), act: () => void openWork(first, { autoRead: true }), cta: 'ابدأ القراءة', icon: 'book',
          facts: [first.chapters ? countLabel(first.chapters, 'chapter') : null, (first.genres ?? []).slice(0, 2).map(genreAr).join('، ')] }));
      }
      items = items.slice(1);
    }
    fillStrip(strip, items);
  }

  /**
   * ما يقرؤه أصدقاؤك فعلًا: أعمال في «آخر المشاهدات» عندهم خلال أسبوعين،
   * الأكثر أصدقاءً أولًا ثم الأحدث. من سجلّهم نفسه، لا تقدير.
   */
  function friendsReading() {
    if (sync.localMode) return [];
    const friends = deps.friends?.() ?? sync.rows('accounts').map((r) => ({ userId: r.user_id }));
    const friendIds = friends.map((p) => p.userId);
    const faceOf = new Map(friends.map((p) => [p.userId, { displayName: p.displayName, avatarKey: p.avatarKey ?? null }]));
    const nameOf = new Map(friends.map((p) => [p.userId, p.displayName]));
    return rankFriendsReading(sync.rows('work_views'), { me: ctx.me(), friendIds, canonical: canonicalRefOf })
      .map((e) => ({ ...workFromRef(e.ref, e.title, e.cover), _faces: e.readerIds.map((id) => faceOf.get(id)).filter(Boolean).slice(0, 3), _viewLabel: readersLabel(e.readerIds.map((id) => nameOf.get(id)).filter(Boolean)) }))
      .map((w) => ({ ...w, _heroNote: w._viewLabel ? `يقرؤه ${w._viewLabel}` : null }));
  }

  /**
   * البنر من المصدر الذي اختاره صاحبه. كان يُملأ مرة بأول ما يصل ثم لا يُسأل ثانية: مصدر تأخر لحظة أخذ مكانه غيره وبقي، فيأتي
   * «ما يقرؤه أصدقاؤك» مرة ولا يأتي مرة (المالك، 31 ديسمبر 2026). الآن: المختار يحل محل بديله حين يصل، وما عُرض منه آخر مرة يفتح
   * به، فلا يُرى بديل أصلًا إلا لمن لا شيء عنده في مصدره.
   */
  const HERO_MAX = 6;
  let heroFrom = null;
  const heroKey = () => `vantara.manga.hero.v1:${sync.user?.userId ?? 'local'}`;
  const heroWant = () => ({ trending: 'trending', recent: 'recent' }[planOf().hero] ?? 'friends');
  const heroSaved = (want) => {
    try { const v = JSON.parse(globalThis.localStorage?.getItem(heroKey()) ?? 'null'); return v?.from === want && v.rules === CLEAN_RULES && Array.isArray(v.works) ? v.works.filter((w) => typeof w?.ref === 'string' && !isRemovedAny([w.ref])).map((w) => ({ ...workFromRef(w.ref, w.title, w.cover), genres: w.genres ?? [], status: w.status, _heroNote: w.note ?? null })) : []; } catch { return []; }
  };
  const heroOffTarget = () => !ctx.state.heroItems.length || heroFrom !== heroWant();
  function refreshFriendsHero() {
    const want = heroWant(), withCover = (list) => (list ?? []).filter((w) => w.coverImage?.large && !isAdult(w));
    const mine = withCover({ trending: ctx.state.home.trending, recent: ctx.state.home.updates }[want] ?? friendsReading()).slice(0, HERO_MAX);
    const trending = withCover(ctx.state.home.trending);
    let next = mine, from = want;
    if (!mine.length && heroFrom === want && ctx.state.heroItems.length) return;
    if (!mine.length) { next = withCover(heroSaved(want)); from = 'saved'; if (!next.length) { next = trending.slice(0, HERO_MAX); from = 'instead'; } }
    // صديق قرأ عملًا أو اثنين: هما أولًا، والرائج يكمل المعرض فلا يقف غلاف وحده في فراغ
    else if (mine.length < 4) { const has = new Set(mine.map((w) => normalizeTitle(titleOf(w)))); next = [...mine, ...trending.filter((w) => !has.has(normalizeTitle(titleOf(w))))].slice(0, 5); }
    heroFrom = from;
    if (mine.length) try { globalThis.localStorage?.setItem(heroKey(), JSON.stringify({ from: want, rules: CLEAN_RULES, works: next.map((w) => ({ ref: String(w.id), title: titleOf(w), cover: w.coverImage.large, genres: w.genres, status: w.status, note: w._heroNote })) })); } catch { /* يُسأل المصدر نفسه */ }
    if (next.length === ctx.state.heroItems.length && next.every((w, i) => w.id === ctx.state.heroItems[i]?.id)) return;
    // العمل الذي أمامه يبقى أمامه إن بقي في القائمة الجديدة
    const now = ctx.state.heroItems[ctx.state.heroIndex]?.id, at = next.findIndex((w) => w.id === now);
    ctx.state.heroItems = next;
    ctx.state.heroIndex = Math.max(0, at);
    renderHero();
  }

  /**
   * الرئيسية من بيانات حقيقية فقط، كل قسم بمصدره وترتيبه:
   *   - آخر المشاهدات: سجلّك (20% من فصل أو تعليم).
   *   - أعمال تتابعها: مكتبتك.
   *   - يقرأها أصدقاؤك: سجلّات أصدقائك.
   *   - الأكثر رواجًا: «الرائج» عند كل المصادر، مرتّبًا بحضوره فيها وموضعه.
   *   - آخر التحديثات: 5 أعمال من مصدر الحقيقة الموحّد (محرك VANTARA 600 + SQLite المحلي)،
   *     وأسفلها مباشرة أقسام المصادر الآمنة بترتيب مدير الإضافات.
   * لا «مقترحة» ولا «مميزة» بلا معنى: ما لا نعرفه لا نخترعه.
   */
  const homeSnapshots = new Map();

  function homeSnapshot(kind, incoming) {
    // بمفتاح العمل لا بمعرّف البطاقة: بطاقة صار مفتاحها اسمًا آخر بعد دليل جديد تُستبدل في مكانها، لا تبقى بجانب الجديدة
    if (!homeSnapshots.has(kind)) homeSnapshots.set(kind, createFeedSnapshot({ key: (item) => canonicalRefOf(String(item.id)) }));
    // «آخر التحديثات» يتبع الجديد وحده: من فتح بعد أيام كان يرى القديم مجمّدًا وفوقه زر «أعمال جديدة». التجميد لمن
    // لمس القسم قبل قليل فقط، كي لا تتبدل بطاقة تحت إصبعه (الرسم نفسه ينتظر سكون اليد)
    // وسجلك وقائمتك لك: ما حذفته يغيب الآن. كان حذفك يُعد «أعمالًا جديدة» تنتظر زرًا، والبطاقة باقية حتى تضغطه (المالك، 1 يناير 2027)
    const follow = kind === 'history' || kind === 'libraryReading' || kind === 'recent' && Date.now() - (feedTouchedAt.get(kind) ?? 0) > FEED_HOLD_MS;
    return homeSnapshots.get(kind).accept(incoming, { refresh: follow });
  }
  const FEED_HOLD_MS = 10 * 60_000;
  const feedTouchedAt = new Map();

  async function globalPopular(page) {
    // عمل سُئلت عنه مصادرك ولم تجده لا يُعرض في «الأكثر قراءة» (lib/reach.js)
    const mine = (r) => ({ ...r, items: r.items.filter((w) => !unreachable(w.id)) });
    const key = `manga.global-popular.${page}`;
    const kept = (await readKv(key))?.value, cached = kept?.rules === CLEAN_RULES ? kept : null;
    if (cached?.items?.length && Date.now() - cached.at < 6 * 60 * 60_000) return mine(cached);
    try {
      const result = await fetchMangaPopular({ page });
      const ranked = { ...result, at: Date.now(), rules: CLEAN_RULES };
      void writeKv(key, ranked);
      return mine(ranked);
    } catch (error) {
      // بلا شبكة بعد تغيّر القواعد: القديمة بلا ما عُرف رقمه
      if (kept?.items?.length) return mine({ ...kept, items: kept.items.filter((w) => !reviewedOut(w._metaId)) });
      throw error;
    }
  }

  let homeBusy = false;

  // ‹2› stateful statements in between stay in shell.js
  const keepChapterFacts = (items, before) => {
    const prior = new Map(before.map((w) => [String(w.id), w]));
    return items.map((w) => {
      const old = prior.get(String(w.id));
      return old ? {
        ...w,
        chapters: w.chapters ?? old.chapters,
        _work: { ...w._work, editions: mergeEditions(w._work?.editions, old._work?.editions) },
      } : w;
    });
  };

  const recentFromLatest = (fresh, previous) =>
    mergeWorkPages([...keepChapterFacts(fresh, previous), ...previous]).slice(0, 40);

  let latestJob = null;

  let latestResult = null;

  // ‹3› stateful statements in between stay in shell.js
  const latestListeners = new Set();

  function latestFirstPage() {
    if (latestJob) return latestJob;
    if (latestResult && Date.now() - latestResult.at < 60_000) return Promise.resolve(latestResult);
    latestJob = browseLive({ kind: 'latestListing', page: 1 }, ({ items, hasNextPage }) => {
      if (!items.length) return;
      ctx.latestPartial = { items, hasNextPage, page: 1 };
      ctx.state.home.recent = recentFromLatest(items, ctx.state.home.recent);
      for (const listener of latestListeners) listener(ctx.latestPartial);
      if (ctx.state.collection?.kind === 'latestListing' && ctx.state.collection.page === 0) {
        if (!ctx.state.collection.items.length) ctx.state.collection.items = recentFromLatest(items, []);
        renderGrid(ctx.q('collectionGrid'), ctx.state.collection.items);
      }
    }, {
      concurrency: 3,
      // تُحسب للرئيسية ولقائمة «الآن» وحدهما: من فتح عملًا والمصادر ترد لا يُقطع عليه، وما وصل يُرسم حين يرجع
      resting: () => { const waits = [ctx.q('home'), ctx.q('collection')].map(awayFrom); return waits.every(Boolean) ? Promise.race(waits) : null; },
    }).then((result) => {
      latestResult = { ...result, at: Date.now() };
      return latestResult;
    }).finally(() => { latestJob = null; });
    return latestJob;
  }

  /** مصادر أقسام رئيسية المانجا بترتيب مدير الإضافات: العربي الآمن وحده. الإنجليزي يُبحث عنه أو يُتصفح من صفحته (المالك، 2 يناير 2027). */
  async function orderedSafeMangaSources() {
    const list = await engine.sources().catch(() => []);
    noteSourceTiers(list);
    const mapped = [...(list ?? [])]
      .filter((s) => s?.id && !s.disabled && buildsLibrary(s.id) && !isNonLatestSource(s))
      .map((s) => {
        const domain = s.domain ?? s.baseUrl ?? null;
        return {
          id: s.id,
          pkg: s.pkg ?? String(s.id).split('#')[0],
          name: displayName(s.id, s.label ?? s.name),
          icon: s.iconUrl ?? s.icon ?? null,
          lang: s.lang ?? null,
          warning: s.warning ?? null,
          nsfw: Boolean(s.nsfw),
          user: Boolean(s.user),
          filler: Boolean(s.filler),
          supportsLatest: s.supportsLatest !== false,
          installed: s.installed !== false,
          disabled: Boolean(s.disabled),
          domain,
          baseUrl: domain,
          host: (() => { try { return domain ? new URL(/^https?:/i.test(domain) ? domain : `https://${domain}`).hostname.toLowerCase() : null; } catch { return null; } })(),
        };
      });
    return orderUserSources(mapped, { profile: sync.user?.userId || 'local', provider: 'mihon', filterSafe: true });
  }

  function ensureMangaSourcesSection() {
    if (!available()) return null;
    if (!ctx.mangaSourcesSection) {
      ctx.mangaSourcesSection = el('section', 'section section--sources');
      ctx.mangaSourcesSection.dataset.kind = 'mangaSources';
      const inner = el('div');
      ctx.mangaSourcesSection.append(inner);
      ctx.mangaSourcesCtrl = mountMangaSourceSections(inner, {
        section: 'manga',
        el,
        runner: ctx.latestRunnerRef,
        sourceVerification: ctx.sourceVerification,
        getSources: orderedSafeMangaSources,
        mountCover: (art, g) => void mountImage(art, workOfEvent(g)),
        open: (g) => openWork(workOfEvent(g)),
        openSource: (src) => {
          const record = {
            id: src.id,
            sourceId: src.id,
            pkg: src.pkg,
            kind: 'manga',
            name: src.name,
            iconUrl: src.icon,
            homepage: src.baseUrl ?? src.domain,
            baseUrl: src.baseUrl ?? src.domain,
            supportsLatest: src.supportsLatest !== false,
            lang: src.lang,
            warning: src.warning,
            nsfw: src.nsfw,
          };
          // يفتح صفحة المصدر الحالية العاملة أصلًا على تبويب «آخر التحديثات» لهذا المصدر فقط
          void openNativeAddonSource(record, src.id, { tab: 'home' });
        },
        visible: () => ctx.currentPage() === 'home' && ctx.root.dataset.section === 'manga' && Boolean(ctx.mangaSourcesSection?.isConnected),
      });
    }
    return ctx.mangaSourcesSection;
  }

  /** الفهرس يُظهر ما خلفه: ثلاثة أغلفة من كل باب، وسطر يقول ما فيه الآن. */
  function paintIndex() {
    const pick = (list, from = 0) => uniqueById(list ?? []).filter((w) => w.coverImage?.large).slice(from, from + 3);
    const updates = ctx.state.home.updates?.length ? ctx.state.home.updates : ctx.state.home.trending;
    const doors = {
      recent: { works: pick(updates), sub: ctx.state.home.updates?.length ? countLabel(ctx.state.home.updates.length, 'work') + ' تحدّثت' : 'فصول جديدة الآن' },
      trending: { works: pick(ctx.state.home.trending), sub: 'الأكثر قراءة الآن' },
      openCategories: { works: pick(ctx.state.home.trending, 3), sub: GENRES.slice(0, 3).map((g) => g.ar).join('، ') },
      catalogue: { works: pick(ctx.state.home.updates?.length ? ctx.state.home.updates : ctx.state.home.trending, 3), sub: 'كل ما في المصادر' },
    };
    for (const b of ctx.root.querySelectorAll('#mangaHome .shortcut')) {
      const door = doors[b.dataset.index];
      if (!door) continue;
      const sub = b.querySelector('.shortcut-sub');
      if (sub.textContent !== door.sub) sub.textContent = door.sub;
      const art = b.querySelector('.shortcut-art');
      const key = door.works.map((w) => w.id).join('|');
      if (art.dataset.key === key) continue;
      art.dataset.key = key;
      art.replaceChildren(
        ...door.works.map((w) => {
          const c = el('span', 'shortcut-cover');
          void mountImage(c, w);
          return c;
        }),
      );
    }
  }

  const HOME_ORDER = ['browse', 'history', 'libraryReading', 'friends', 'pick', 'trending', 'recent', 'mangaSources'];
  let lastHomeRenderSig = '';
  function computeHomeSig(specs, sourcesSec) {
    const parts = [
      String(ctx.state.heroItems.length),
      String(Boolean(sourcesSec)),
    ];
    for (const [, kind, items] of specs) {
      if (kind === 'pick') {
        parts.push(`pick:${items?.id ?? ''}`);
      } else {
        const arr = Array.isArray(items) ? items : [];
        const head = arr.slice(0, 6).map((w) => `${w?.id ?? ''}:${w?.readChapters ?? w?.progress ?? ''}:${w?.latestUnit ?? ''}`).join(',');
        const pending = homeSnapshots.get(kind)?.pending ?? 0;
        parts.push(`${kind}:${arr.length}:${pending}:${head}`);
      }
    }
    return parts.join('|');
  }

  function renderHome({ ifChanged = false } = {}) {
    if (heroOffTarget()) refreshFriendsHero();
    ctx.root.querySelector('#mangaHome')?.classList.toggle('hs-on', staged());
    const specs = [];
    const history = historyWorks();
    if (history.length) specs.push(['تابع القراءة', 'history', history.slice(0, 20)]);
    // «أعمال تتابعها» تقول أين وقفت في كل عمل، من سجلّ القراءة نفسه
    const stopped = new Map(history.map((w) => [w.id, w._viewLabel]));
    const reading = libraryWorks('reading').map((w) => (w._viewLabel || w._latestChapter || !stopped.get(w.id) ? w : { ...w, _viewLabel: stopped.get(w.id) }));
    if (reading.length) specs.push(['أعمال تتابعها', 'libraryReading', reading]);
    const friends = friendsReading();
    if (friends.length) specs.push(['يقرأها أصدقاؤك', 'friends', friends.slice(0, 20)]);
    // عمل مكتمل من خارج أعلى الترتيب: لا يكرر أول ما في «الأكثر قراءة» ولا ما في البنر
    const inHero = new Set(ctx.state.heroItems.map((w) => normalizeTitle(titleOf(w))));
    const later = ctx.state.home.trending.slice(3).filter((w) => !inHero.has(normalizeTitle(titleOf(w))) && w.status === 'FINISHED' && w.coverImage?.large);
    const finished = later.find((w) => w.wideBanner) ?? later[0];
    if (finished) specs.push(['مكتمل، اقرأه دفعة واحدة', 'pick', finished]);
    if (ctx.state.home.trending.length) specs.push(['الأكثر قراءة', 'trending', ctx.state.home.trending]);
    // قسم «آخر التحديثات» الأصلي من محرك VANTARA 600 + SQLite فقط (5 أعمال، دون السقوط إلى «في المصادر الآن»)
    if (ctx.state.home.updates?.length) specs.push(['آخر التحديثات', 'recent', ctx.state.home.updates]);
    const plan = planOf();
    const sourcesSec = plan.shows('mangaSources') ? ensureMangaSourcesSection() : null;
    if (!specs.length && !sourcesSec) return;
    const host = ctx.q('homeSections');
    const sig = `${computeHomeSig(specs, sourcesSec)}|${JSON.stringify([plan.hero, plan.stamp, HOME_ORDER.map((id) => [plan.shows(id), plan.title(id, ''), plan.shape(id)]), plan.arrange(HOME_ORDER.map((id) => [id, { dataset: {}, id }])).map((n) => n.id)])}`;
    if (ifChanged && sig === lastHomeRenderSig && host?.childElementCount > 0) return;
    lastHomeRenderSig = sig;
    paintIndex();
    const old = new Map([...host.children].filter((s) => s.dataset.kind).map((s) => [s.dataset.kind, s]));
    const built = specs.filter(([, kind]) => plan.shows(kind)).map(([given, kind, items]) => {
      const title = plan.title(kind, given);
      if (kind === 'pick') return [kind, pickBlock(old.get('pick'), title, items)];
      const shape = kind === 'history' || kind === 'recent' ? null : plan.shape(kind);
      if (old.get(kind) && (old.get(kind).dataset.shape ?? '') !== (shape ?? '')) old.delete(kind);
      const snapshot = homeSnapshot(kind, items);
      const section = old.get(kind) ?? sectionBlock(title, kind === 'friends' ? null : kind, snapshot, kind, shape);
      if (shape) section.dataset.shape = shape;
      const heading = section.querySelector('h2');
      if (heading.textContent !== title) heading.textContent = title;
      // قسم يظهر لأول مرة (وصلت بياناته) يدخل بتلاشٍ قصير لا فجأة؛ إعادة الرسم لا تحرّكه
      if (!old.has(kind)) fadeIn(section);
      if (old.has(kind)) fill(section, kind, snapshot);
      const pending = homeSnapshots.get(kind).pending;
      let refresh = section.querySelector('.feed-refresh');
      if (pending && !refresh) {
        refresh = el('button', 'feed-refresh');
        refresh.type = 'button';
        refresh.onclick = () => { homeSnapshots.get(kind).refresh(); renderHome(); };
        section.querySelector('.section-head').append(refresh);
      }
      if (refresh) { refresh.hidden = !pending; refresh.textContent = `${pending} أعمال جديدة`; }
      return [kind, section];
    });
    // أسفل قسم «آخر التحديثات» مباشرة داخل رئيسية المانجا: أقسام المصادر الآمنة
    if (sourcesSec) built.push(['mangaSources', sourcesSec]);
    // «تصفّح» فوق الأقسام كما صُمّم؛ من رتّبه في «رئيسيتي» يأخذ مكانه بينها
    const browse = ctx.root.querySelector('#mangaHome .mg-browse');
    if (browse) browse.hidden = !plan.shows('browse');
    const blocks = catalogs.arrange(plan, browse && plan.ordered ? [['browse', browse], ...built] : built);
    if (browse && !plan.ordered && browse.parentElement === host) host.before(browse);
    if (browse) browse.dataset.row = 'browse';
    // ترتيب الأقسام ثابت كما صُمّم (آخر التحديثات ثم أقسام المصادر)، لا بترتيب وصول بياناتها
    blocks.forEach((block, i) => {
      if (host.children[i] !== block) host.insertBefore(block, host.children[i] ?? null);
    });
    for (const child of [...host.children]) if (!blocks.includes(child)) child.remove();
  }

  // ‹4› stateful statements in between stay in shell.js
  const handsBusy = () => ctx.handsDown > 0 || Date.now() - ctx.handsAt < HANDS_QUIET_MS;

  const HANDS_QUIET_MS = 700;

  let homeRepaintTimer = 0;

  /** RB2: رسم واحد للرئيسية بعد سكون اللمس والتمرير وانتهاء الحركة، مهما تتابعت التغييرات. */
  function repaintHomeWhenIdle() {
    if (homeRepaintTimer) return;
    const tick = () => {
      if (ctx.currentPage() !== 'home') { homeRepaintTimer = 0; return; }
      if (handsBusy() || motionActive(ctx.q('home'))) { homeRepaintTimer = setTimeout(tick, HANDS_QUIET_MS); return; }
      homeRepaintTimer = 0;
      renderHome();
    };
    homeRepaintTimer = setTimeout(tick, 250);
  }

  /** «مكتمل» على الجوال: شريط عريض بضوء من غلاف العمل نفسه، كما كان. */
  function bandBlock(title, w) {
    const s = el('section', `section mg-pick${w.wideBanner ? ' mg-pick--wide' : ''}`);
    s.dataset.kind = 'pick';
    s.dataset.workId = String(w.id);
    const art = el('div', 'mg-pick-art');
    art.setAttribute('aria-hidden', 'true');
    if (w.wideBanner) {
      const img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.src = w.wideBanner;
      art.append(img);
    } else void mountImage(art, w);
    const copy = el('div', 'mg-pick-copy');
    const name = el('h3', null, titleOf(w));
    name.dir = 'auto';
    const facts = [w.chapters ? countLabel(w.chapters, 'chapter') : null, (w.genres || []).slice(0, 2).map(genreAr).join('، ')].filter(Boolean).join(' · ');
    const b = el('button', 'btn btn-primary', 'ابدأ القراءة');
    b.type = 'button';
    b.onclick = (e) => { e.stopPropagation(); void openWork(w, { autoRead: true }); };
    copy.append(el('small', null, title), name);
    if (facts) copy.append(el('p', null, facts));
    copy.append(b);
    s.append(art);
    if (!w.wideBanner) {
      const cover = el('div', 'mg-pick-cover');
      void mountImage(cover, w);
      s.append(cover);
    }
    s.append(copy);
    s.onclick = () => void openWork(w);
    return s;
  }

  /** بطاقة «مكتمل»: عمل واحد يُقرأ دفعة واحدة، بضوء من غلافه نفسه وفعل واحد. */
  function pickBlock(existing, title, w) {
    if (existing?.dataset.workId === String(w.id)) return existing;
    if (!staged()) return bandBlock(title, w);
    const s = el('section', 'section section--pick');
    s.dataset.kind = 'pick';
    s.dataset.workId = String(w.id);
    s.append(stage.scene({ id: w.id, kicker: title, title: titleOf(w), wide: [w.wideBanner], cover: w.coverImage?.extraLarge ?? w.coverImage?.large, open: () => openWork(w), act: () => void openWork(w, { autoRead: true }), cta: 'ابدأ القراءة', icon: 'book',
      facts: [w.chapters ? countLabel(w.chapters, 'chapter') : null, (w.genres || []).slice(0, 2).map(genreAr).join('، ')] }));
    return s;
  }

  function renderHomeSkeleton() {
    ctx.q('homeSections').replaceChildren(
      ...['الأكثر قراءة', 'آخر التحديثات'].map((title) => {
        const s = el('section', 'section');
        s.setAttribute('aria-busy', 'true');
        const h = el('div', 'section-head');
        h.append(el('h2', null, title));
        const strip = el('div', 'card-strip');
        strip.dataset.shelf = 'cover';
        strip.append(...skeletonCards(5));
        s.append(h, strip);
        return s;
      }),
    );
  }

  async function loadHome() {
    if (homeBusy) return;
    homeBusy = true;
    try {
    if (!available()) {
      if (!ctx.state.heroItems.length) renderHeroFallback();
      const box = el('div');
      emptyState(box, { icon: 'layers', title: 'المصادر داخل تطبيق أندرويد', text: 'الكتالوج يُقرأ من مصادرنا العربية بمحرّك التطبيق — افتح VANTARA على الجوال.' });
      renderHome();
      ctx.q('homeSections').append(box.firstElementChild);
      return;
    }
    const kept = (await readKv('home.v4'))?.value, cached = kept?.rules === CLEAN_RULES ? kept : null;
    const hasCache = Boolean(cached?.trending?.length || ctx.state.home.trending.length || ctx.state.home.updates?.length);
    if (hasCache) {
      if (cached?.trending?.length) ctx.state.home.trending = cached.trending;
      renderHome();
    } else {
      if (!ctx.q('homeSections').childElementCount) renderHomeSkeleton();
      if (!ctx.state.heroItems.length) renderHeroFallback();
    }
    let paintTimer = null;
    const paint = () => {
      clearTimeout(paintTimer);
      paintTimer = setTimeout(() => {
        if (ctx.currentPage() === 'home') renderHome();
      }, 120);
    };
    try {
      // الرائج (AniList) + آخر التحديثات من مصدر الحقيقة الموحّد (SQLite / محرك VANTARA 600) بلا latestFirstPage القديم
      const trending = globalPopular(1).then((result) => {
        if (result.items.length) {
          ctx.state.home.trending = result.items;
          paint();
        }
        return result;
      });
      const [tr] = await Promise.all([trending, refreshHomeUpdates({ force: true })]);
      if (tr.items.length) ctx.state.home.trending = tr.items;
      renderHome();
      if (!tr.items.length && !ctx.state.home.updates?.length && !hasCache) throw new Error('empty');
      void writeKv('home.v4', { rules: CLEAN_RULES, trending: ctx.state.home.trending.slice(0, 40) });
    } catch {
      if (hasCache || ctx.state.home.updates?.length) return;
      if (!ctx.state.heroItems.length) renderHeroFallback();
      const box = el('div');
      if (await showAddMangaSource(box)) { ctx.q('homeSections').replaceChildren(box.firstElementChild); return; }
      emptyState(box, {
        icon: 'offline',
        error: true,
        title: 'تعذّر الوصول إلى المصادر',
        text: 'تحقّق من الاتصال ثم أعد المحاولة.',
        action: { label: 'أعد المحاولة', icon: 'refresh', run: () => void loadHome() },
      });
      ctx.q('homeSections').replaceChildren(box.firstElementChild);
    }
    } finally {
      ctx.homeCheckedAt = Date.now();
      homeBusy = false;
    }
  }

  /** رئيسية المانجا كما هي الآن، لمعاينة «رئيسيتي»: ما يقرؤه هو، وما يقرؤه أصدقاؤه، والعمل المكتمل المختار له. */
  function homeMine() {
    const slim = (w) => ({ ref: String(w.id), title: titleOf(w), cover: w.coverImage?.large ?? null, label: w._viewLabel ?? null });
    const rows = sync.localMode ? [] : friendsReading().slice(0, 8), names = new Map((deps.friends?.() ?? []).map((p) => [p.displayName, p]));
    const shownPick = ctx.root.querySelector('#homeSections [data-kind="pick"]')?.dataset.workId, pick = (ctx.state.home.trending ?? []).find((w) => String(w.id) === shownPick);
    return {
      history: historyWorks().slice(0, 8).map(slim),
      friends: rows.map((w) => ({ ...slim(w), readers: (w._faces ?? []).map((f) => f.displayName).filter((n) => names.has(n)) })),
      finished: pick ? { title: titleOf(pick), cover: pick.coverImage?.extraLarge ?? pick.coverImage?.large ?? null, wide: pick.wideBanner ?? null, genres: pick.genres ?? [] } : null,
    };
  }

  return { globalPopular, homeMine, homeSnapshots, latestFirstPage, loadHome, orderedSafeMangaSources, recentFromLatest, refreshFriendsHero, renderHome, repaintHomeWhenIdle };
}
