// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { available, browseLive, isAdult, mergeWorkPages } from '../works.js';
import { readKv, writeKv } from '../../lib/chapter-store.js';
import { countLabel } from '../plural.js';
import { rankFriendsReading } from '../friends-reading.js';
import { createFeedSnapshot } from '../feed-snapshot.js';
import { mergeEditions } from '../work-ref.js';
import { fetchMangaPopular } from '../../lib/manga-meta.js';
import { motionActive, fadeIn } from '../page-motion.js';
import { canonicalRefOf } from '../../lib/manga-alias-store.js';

export function createHome(ctx) {
  const { GENRES, deps, el, emptyState, genreAr, historyWorks, libraryWorks, mountImage, openCollection, openWork, renderGrid, renderHero, renderHeroFallback, renderStrip, showAddMangaSource, skeletonCards, sync, titleOf, uniqueById, workFromRef } = ctx;
  // live: currentPage, handsAt, handsDown, homeCheckedAt, latestPartial, me, q, root, state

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
    recent: { kicker: '', layout: 'grid', limit: 9 },
    sourcesNow: { kicker: '', layout: 'grid', limit: 9 },
  };

  function sectionBlock(title, kind, items, layoutKind = kind) {
    const spec = HOME_LAYOUT[layoutKind] ?? { kicker: '', layout: 'covers', limit: 14 };
    const s = el('section', `section section--${spec.layout}`);
    s.dataset.kind = layoutKind ?? 'friends';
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
    // الشبكة على الشاشة العريضة 12 (صفوف كاملة من 4 أو 6 أعمدة)، وعلى الجوال 3×3
    strip.dataset.limit = String(spec.layout === 'grid' && globalThis.matchMedia?.('(min-width: 700px)').matches ? 12 : spec.limit);
    renderStrip(strip, items);
    s.append(h, strip);
    return s;
  }

  /**
   * ما يقرؤه أصدقاؤك فعلًا: أعمال في «آخر المشاهدات» عندهم خلال أسبوعين،
   * الأكثر أصدقاءً أولًا ثم الأحدث. من سجلّهم نفسه، لا تقدير.
   */
  function friendsReading() {
    const friendIds = (deps.friends?.() ?? sync.rows('accounts').map((r) => ({ userId: r.user_id }))).map((p) => p.userId);
    return rankFriendsReading(sync.rows('work_views'), { me: ctx.me(), friendIds, canonical: canonicalRefOf })
      .map((e) => workFromRef(e.ref, e.title, e.cover));
  }

  function refreshFriendsHero() {
    // أصدقاء لم يقرؤوا شيئًا خلال أسبوعين لا يتركون البانر فراغًا: الرائج مكانهم.
    const withCover = (list) => list.filter((w) => w.coverImage?.large && !isAdult(w));
    const friends = withCover(friendsReading());
    const next = (friends.length ? friends : withCover(ctx.state.home.trending ?? [])).slice(0, 6);
    if (next.length === ctx.state.heroItems.length && next.every((w, i) => w.id === ctx.state.heroItems[i]?.id)) return;
    ctx.state.heroItems = next;
    renderHero();
  }

  /**
   * الرئيسية من بيانات حقيقية فقط، كل قسم بمصدره وترتيبه:
   *   - آخر المشاهدات: سجلّك (20% من فصل أو تعليم).
   *   - أعمال تتابعها: مكتبتك.
   *   - يقرأها أصدقاؤك: سجلّات أصدقائك.
   *   - الأكثر رواجًا: «الرائج» عند كل المصادر، مرتّبًا بحضوره فيها وموضعه.
   *   - آخر التحديثات: أعمال صفحات Latest من المصادر، بترتيب المصدر. رقم الفصل
   *     لا يصل في SManga، لذلك لا ندّعيه حتى يقدمه المصدر بصراحة.
   * لا «مقترحة» ولا «مميزة» بلا معنى: ما لا نعرفه لا نخترعه.
   */
  const homeSnapshots = new Map();

  function homeSnapshot(kind, incoming) {
    // بمفتاح العمل لا بمعرّف البطاقة: بطاقة صار مفتاحها اسمًا آخر بعد دليل جديد تُستبدل في مكانها، لا تبقى بجانب الجديدة
    if (!homeSnapshots.has(kind)) homeSnapshots.set(kind, createFeedSnapshot({ key: (item) => canonicalRefOf(String(item.id)) }));
    return homeSnapshots.get(kind).accept(incoming);
  }

  async function globalPopular(page) {
    const key = `manga.global-popular.${page}`;
    const cached = (await readKv(key))?.value;
    if (cached?.items?.length && Date.now() - cached.at < 6 * 60 * 60_000) return cached;
    try {
      const result = await fetchMangaPopular({ page });
      const ranked = { ...result, at: Date.now() };
      void writeKv(key, ranked);
      return ranked;
    } catch (error) {
      if (cached?.items?.length) return cached;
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
      if (ctx.currentPage() === 'home') renderHome();
      void writeKv('home.v4', { trending: ctx.state.home.trending.slice(0, 40), recent: ctx.state.home.recent.slice(0, 40) });
    }, { concurrency: 3 }).then((result) => {
      latestResult = { ...result, at: Date.now() };
      return latestResult;
    }).finally(() => { latestJob = null; });
    return latestJob;
  }

  /** الفهرس يُظهر ما خلفه: ثلاثة أغلفة من كل باب، وسطر يقول ما فيه الآن. */
  function paintIndex() {
    const pick = (list, from = 0) => uniqueById(list ?? []).filter((w) => w.coverImage?.large).slice(from, from + 3);
    const updates = ctx.state.home.updates?.length ? ctx.state.home.updates : ctx.state.home.recent;
    const doors = {
      recent: { works: pick(updates), sub: ctx.state.home.updates?.length ? countLabel(ctx.state.home.updates.length, 'work') + ' تحدّثت' : 'فصول جديدة الآن' },
      trending: { works: pick(ctx.state.home.trending), sub: 'الأكثر قراءة الآن' },
      openCategories: { works: pick(ctx.state.home.trending, 3), sub: GENRES.slice(0, 3).map((g) => g.ar).join('، ') },
      catalogue: { works: pick(ctx.state.home.recent, 3), sub: 'كل ما في المصادر' },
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

  function renderHome() {
    if (!ctx.state.heroItems.length) refreshFriendsHero();
    paintIndex();
    const specs = [];
    const history = historyWorks();
    if (history.length) specs.push(['تابع القراءة', 'history', history.slice(0, 20)]);
    const reading = libraryWorks('reading');
    if (reading.length) specs.push(['أعمال تتابعها', 'libraryReading', reading]);
    const friends = friendsReading();
    if (friends.length) specs.push(['يقرأها أصدقاؤك', 'friends', friends.slice(0, 20)]);
    // عمل مكتمل من خارج أعلى الترتيب: لا يكرر أول ما في «الأكثر قراءة»
    const later = ctx.state.home.trending.slice(3).filter((w) => w.status === 'FINISHED' && w.coverImage?.large);
    const finished = later.find((w) => w.wideBanner) ?? later[0];
    if (finished) specs.push(['مكتمل، اقرأه دفعة واحدة', 'pick', finished]);
    if (ctx.state.home.trending.length) specs.push(['الأكثر قراءة', 'trending', ctx.state.home.trending]);
    if (ctx.state.home.updates?.length) specs.push(['آخر التحديثات', 'recent', ctx.state.home.updates]);
    else if (ctx.state.home.recent.length) specs.push(['في المصادر الآن', 'sourcesNow', ctx.state.home.recent]);
    if (!specs.length) return;
    const host = ctx.q('homeSections');
    const old = new Map([...host.children].filter((s) => s.dataset.kind).map((s) => [s.dataset.kind, s]));
    const blocks = specs.map(([title, kind, items]) => {
      if (kind === 'pick') return pickBlock(old.get('pick'), title, items);
      const snapshot = homeSnapshot(kind, items);
      const section = old.get(kind) ?? sectionBlock(title, kind === 'friends' ? null : kind, snapshot, kind);
      // قسم يظهر لأول مرة (وصلت بياناته) يدخل بتلاشٍ قصير لا فجأة؛ إعادة الرسم لا تحرّكه
      if (!old.has(kind)) fadeIn(section);
      if (old.has(kind)) renderStrip(section.querySelector('.card-strip'), snapshot);
      const pending = homeSnapshots.get(kind).pending;
      let refresh = section.querySelector('.feed-refresh');
      if (pending && !refresh) {
        refresh = el('button', 'feed-refresh');
        refresh.type = 'button';
        refresh.onclick = () => { homeSnapshots.get(kind).refresh(); renderHome(); };
        section.querySelector('.section-head').append(refresh);
      }
      if (refresh) { refresh.hidden = !pending; refresh.textContent = `${pending} أعمال جديدة`; }
      return section;
    });
    // ترتيب الأقسام ثابت كما صُمّم (آخر التحديثات في الأخير)، لا بترتيب وصول بياناتها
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
      if (!ctx.state.heroItems.length) refreshFriendsHero();
      renderHome();
    };
    homeRepaintTimer = setTimeout(tick, 250);
  }

  /** بطاقة «مكتمل»: عمل واحد يُقرأ دفعة واحدة، بضوء من غلافه نفسه وفعل واحد. */
  function pickBlock(existing, title, w) {
    if (existing?.dataset.workId === String(w.id)) return existing;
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

  function renderHomeSkeleton() {
    ctx.q('homeSections').replaceChildren(
      ...['الأكثر شهرة عالميًا', 'آخر التحديثات في المصادر'].map((title) => {
        const s = el('section', 'section');
        s.setAttribute('aria-busy', 'true');
        const h = el('div', 'section-head');
        h.append(el('h2', null, title));
        const strip = el('div', 'card-strip');
        strip.append(...skeletonCards(5));
        s.append(h, strip);
        return s;
      }),
    );
  }

  async function loadHome() {
    if (homeBusy) return;
    homeBusy = true;
    // خارج `try`: الـ`finally` يحتاجه، ولو عُرّف داخله لرمى ReferenceError فبقي `homeBusy` عالقًا
    let onLatest = null;
    try {
    if (!available()) {
      if (!ctx.state.heroItems.length) renderHeroFallback();
      const box = el('div');
      emptyState(box, { icon: 'layers', title: 'المصادر داخل تطبيق أندرويد', text: 'الكتالوج يُقرأ من مصادرنا العربية بمحرّك التطبيق — افتح VANTARA على الجوال.' });
      renderHome();
      ctx.q('homeSections').append(box.firstElementChild);
      return;
    }
    // آخر رئيسية رأيتها تظهر فورًا، والمصادر تحدّثها وهي تردّ واحدًا واحدًا —
    // لا شاشة تنتظر أبطأ مصدر من ستة عشر. قائمتان حقيقيتان: الرائج والأحدث.
    const cached = (await readKv('home.v4'))?.value;
    const hasCache = Boolean(cached?.trending?.length || cached?.recent?.length || ctx.state.home.trending.length || ctx.state.home.recent.length);
    if (hasCache) {
      if (cached?.trending?.length) ctx.state.home.trending = cached.trending;
      if (cached?.recent?.length) ctx.state.home.recent = recentFromLatest(ctx.state.home.recent, cached.recent.map(({ _latestChapter, ...w }) => w));
      renderHome();
    } else {
      if (!ctx.q('homeSections').childElementCount) renderHomeSkeleton();
      if (!ctx.state.heroItems.length) renderHeroFallback();
    }
    let paintTimer = null;
    let saveTimer = null;
    const paint = () => {
      clearTimeout(paintTimer);
      paintTimer = setTimeout(() => {
        if (ctx.currentPage() === 'home') renderHome();
        // يُحفظ ما وصل فورًا: الفتحة القادمة تبدأ منه ولو علق مصدر للنهاية
        if (!hasCache && !saveTimer) {
          saveTimer = setTimeout(() => {
            saveTimer = null;
            void writeKv('home.v4', { trending: ctx.state.home.trending.slice(0, 40), recent: ctx.state.home.recent.slice(0, 40) });
          }, 1500);
        }
      }, 120);
    };
    const live = (key) => ({ items }) => {
      // أول مصدر يدخل فوق اللقطة المحفوظة فورًا؛ لا ينتظر اثني عشر عملًا.
      if (key === 'recent') ctx.state.home.recent = recentFromLatest(items, ctx.state.home.recent);
      else {
        if (ctx.state.home[key]?.length && items.length < Math.min(ctx.state.home[key].length, 12)) return;
        ctx.state.home[key] = items;
      }
      paint();
    };
    onLatest = ({ items }) => live('recent')({ items });
    latestListeners.add(onLatest);
    try {
      // الرائج (AniList) يُرسم فور وصوله: كان ينتظر أبطأ مصدر في Promise.all، فبقيت الرئيسية هياكل
      // فارغة حتى تنتهي مهلة آخر مصدر (قيس: 78 ث مقابل أقل من ثانية للرائج نفسه).
      const trending = globalPopular(1).then((result) => {
        if (result.items.length) {
          ctx.state.home.trending = result.items;
          paint();
        }
        return result;
      });
      const [tr, re] = await Promise.all([trending, latestFirstPage()]);
      // ردّ فارغ من مصادر متعثّرة لا يمحو بطاقات سبق تأكيدها.
      if (tr.items.length) ctx.state.home.trending = tr.items;
      if (re.items.length) ctx.state.home.recent = recentFromLatest(re.items, ctx.state.home.recent);
      clearTimeout(saveTimer);
      renderHome();
      if (!tr.items.length && !re.items.length && !hasCache) throw new Error('empty');
      void writeKv('home.v4', { trending: ctx.state.home.trending.slice(0, 40), recent: ctx.state.home.recent.slice(0, 40) });
    } catch {
      // عندنا نسخة محفوظة: تبقى كما هي، بلا شاشة خطأ فوقها
      if (hasCache) return;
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
      if (onLatest) latestListeners.delete(onLatest);
      ctx.homeCheckedAt = Date.now();
      homeBusy = false;
    }
  }

  return { globalPopular, homeSnapshots, latestFirstPage, loadHome, recentFromLatest, refreshFriendsHero, renderHome, repaintHomeWhenIdle };
}
