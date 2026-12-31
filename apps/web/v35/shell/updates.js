// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { awayFrom, whenSeen, whenStill } from '../arrival.js';
import { glyph } from '../icons.js';
import { available, browseLive, isAdult, canonicalEventWorks, mergeWorkPages, rankSearchWorks, sourcesVersion } from '../works.js';
import { listingKey, loadListingPage, peekListing, storedListing } from '../live-listing.js';
import { countLabel } from '../plural.js';
import { acceptSearchResults, createFeedSnapshot } from '../feed-snapshot.js';
import { stripIn } from '../motion.js';
import { canonicalRefOf } from '../../lib/manga-alias-store.js';
import { mountTimeline } from '../updates-view.js';
import { haptic } from '../dock.js';
import { backfillEdition, pendingBackfill } from '../covers.js';
import { mergeEditions } from '../work-ref.js';

export function createUpdates(ctx) {
  const { GENRES, el, emptyState, genreAr, globalPopular, growGrid, latestFirstPage, mountImage, openAnimeRef, openCategories, openCinemaRef, openWork, orderedSafeMangaSources, renderGrid, showAddMangaSource, showPage, skeletonCards, titleOf, toast, uniqueById, workFromRef, workOfEvent, writeJson } = ctx;
  // live: currentPage, latestRunnerRef, q, root, searchTerm, searches, state

  // ───────────────────────── آخر التحديثات (Update Engine) ─────────────────────────
  // خط زمني ثابت من ذاكرة VANTARA لكل قسم: نفس الشاشة ونفس السلوك، بلون القسم.

  const UPDATE_TITLES = { manga: 'آخر التحديثات', anime: 'حلقات جديدة', cinema: 'آخر التحديثات' };

  function openUpdates(section) {
    if (ctx.discoverShell?.()?.news(section)) return;
    ctx.state.collection = { kind: 'updates', page: 0, hasNext: false, items: [], genre: null };
    ctx.q('collectionTitle').textContent = UPDATE_TITLES[section] ?? 'آخر التحديثات';
    ctx.q('collectionMore').hidden = true;
    showPage('collection');
    const isVisible = () => ctx.currentPage() === 'collection' && ctx.state.collection?.kind === 'updates' && ctx.root.dataset.section === section;
    // صفحة «آخر التحديثات» الأصلية من Stable (mountTimeline) مُغذّاة مباشرة من محرك VANTARA 600 + SQLite المحلي
    mountTimeline(ctx.q('collectionGrid'), timelineOptions(section, isVisible));
    if (ctx.latestRunnerRef) {
      if (section === 'manga') {
        void ctx.latestRunnerRef.pullNow?.().catch(() => {});
        if (!ctx.latestRunnerRef.running) {
          void orderedSafeMangaSources()
            .then((list) => {
              const top10 = list.slice(0, 10).map((s) => s.id);
              if (top10.length && !ctx.state.home.updates?.length) void ctx.latestRunnerRef.manualRefresh?.(top10);
            })
            .catch(() => {});
        }
      } else if (section === 'anime') {
        void ctx.latestRunnerRef.refreshSource?.('anilist').catch(() => {});
      } else if (section === 'cinema') {
        void ctx.latestRunnerRef.refreshSource?.('cinemeta').catch(() => {});
      }
    }
  }

  /**
   * إعدادات الخط الزمني لقسم: صفحة التحديثات في كل قسم، وألسنة الأقسام في «آخر التحديثات» الموحد (#323 O-2:
   * الأقدم بالتحميل من الخادم، لا أول دفعة فقط). خط واحد وسلوك واحد.
   */
  function timelineOptions(section, visible, include = undefined) {
    const refreshSection = async () => {
      const runner = ctx.latestRunnerRef;
      if (!runner) return;
      if (section === 'manga') {
        const list = await orderedSafeMangaSources().catch(() => []);
        // بُدّل الحساب أثناء الانتظار: مصادر الأول لا تُرسل لمحرك الثاني
        if (runner !== ctx.latestRunnerRef) return;
        await ctx.latestRunnerRef.manualRefresh?.(list.slice(0, 10).map((s) => s.id));
        return;
      }
      if (section === 'anime') {
        await ctx.latestRunnerRef.manualRefresh?.(['anilist']);
        return;
      }
      if (section === 'cinema') {
        await ctx.latestRunnerRef.manualRefresh?.(['cinemeta']);
        return;
      }
      await ctx.latestRunnerRef.manualRefresh?.([]);
    };
    return {
      section,
      el,
      include,
      canonical: section === 'manga' ? canonicalEventWorks : null,
      mountCover: (art, g) => {
        void mountImage(art, g.section === 'manga' ? workOfEvent(g) : workFromRef(g.work, g.title, g.cover));
        if (g.section === 'manga') void restoreEventWork(g).then((found) => { if (found && art.isConnected) void mountImage(art, workOfEvent(g)); });
      },
      visible,
      haptic,
      onRefresh: ctx.latestRunnerRef ? refreshSection : null,
      subscribe: ctx.latestRunnerRef
        ? (fn) => {
            const offEvents = ctx.latestRunnerRef.onEvents?.(fn);
            const offProgress = ctx.latestRunnerRef.onProgress?.((p) => { if (p?.done) fn(); });
            return () => {
              try { offEvents?.(); } catch {}
              try { offProgress?.(); } catch {}
            };
          }
        : null,
      image: (src) => {
        const img = new Image();
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.className = 'up-img';
        img.onload = () => whenSeen(img, () => img.classList.add('loaded'));
        img.src = src;
        return img;
      },
      open: (g) => openUpdate(g),
      empty: () => {
        const box = el('div');
        const busy = Boolean(ctx.latestRunnerRef?.running);
        emptyState(box, {
          icon: 'clock',
          title: busy ? 'جارٍ جلب آخر التحديثات…' : 'لا توجد تحديثات بعد',
          text: busy
            ? 'يقرأ المحرّك التحديثات الآن وستظهر الأعمال تلقائيًا فور وصولها.'
            : section === 'manga'
              ? 'اضغط تحديث لفحص مصادرك المفعّلة، أو أضف مصادر من مدير الإضافات.'
              : 'اضغط تحديث لجلب أحدث الحلقات والإصدارات الآن.',
          action: ctx.latestRunnerRef
            ? {
                label: 'تحديث الآن',
                icon: 'refresh',
                run: () => {
                  const feedRefreshBtn = box.closest('.up-feed')?.querySelector('.up-more button:not(.up-load-more)');
                  if (feedRefreshBtn && !feedRefreshBtn.disabled) {
                    feedRefreshBtn.click();
                    return;
                  }
                  void refreshSection().catch(() => {});
                },
              }
            : null,
        });
        return box;
      },
    };
  }

  // ‹2› stateful statements in between stay in shell.js
  /**
   * حدث مستعاد من نسخة الخادم الاحتياطية يصل بلا غلاف ولا رابط نسخة (الخادم يرفض الروابط). عمله غير المعروف
   * (لا غلاف ولا نسخة محفوظة ولا في `works`) يُسأل عنه مصدرٌ من مصادر الحدث بعنوانه (covers.backfillEdition:
   * حتى ثلاثة مصادر، بميزانية واحدة)، فتُحفظ النسخة في الأعمال المحفوظة على الجهاز والغلاف في فهرس الأغلفة:
   * كل بطاقة ترسمه وصفحة العمل تفتح بنسخته بلا بحث، وبعد إغلاق التطبيق. لا كتابة للخادم هنا.
   * يرجع true إن وُجد جديد.
   */
  async function restoreEventWork(g) {
    const ref = String(g.work ?? '');
    const sources = (g.sources ?? []).map((s) => s?.s).filter(Boolean);
    if (!ref || !sources.length) return false;
    const known = workOfEvent(g);
    if (known._work?.editions?.length && (g.cover || known.coverImage?.large)) return false;
    const edition = await backfillEdition({ work: ref, title: g.title, sources });
    if (!edition) return false;
    const saved = ctx.savedWorks.get(ref);
    ctx.savedWorks.put(ref, {
      key: saved?.key ?? ref.replace(/^ext:/, ''),
      title: saved?.title ?? g.title,
      thumbnailUrl: saved?.thumbnailUrl ?? edition.manga.thumbnailUrl,
      editions: mergeEditions(saved?.editions, [edition]),
    });
    return true;
  }

  async function openUpdate(g) {
    if (g.section === 'anime') return openAnimeRef(g.work, { title: g.title, cover: g.cover });
    if (g.section === 'cinema') return openCinemaRef(g.kind === 'movie' ? g.work : `${g.work}:${g.season ?? 1}`, { title: g.title, cover: g.cover });
    // Keep the familiar work screen; a cached row must never auto-open before
    // its current provider has responded. The target only forces fresh discovery.
    // بيانات العمل متوفرة (نسخة محفوظة أو من الخادم): يُفتح فورًا بلا أي انتظار. وحدث مستعاد لم يُعرف رابطه
    // وله استعلام جارٍ من رسم بطاقته: يُنتظر حتى ثانية وربع فقط بدل بحثٍ ثانٍ داخل صفحة العمل (التي تبحث 7 ث).
    const waiting = workOfEvent(g)._work?.editions?.length ? null : pendingBackfill(String(g.work ?? ''));
    if (waiting) await Promise.race([waiting, new Promise((r) => setTimeout(r, 1250))]);
    void openWork(workOfEvent(g),{expectedChapter:Number.isFinite(g.high)?g.high:null,readLanguage:'ar'});
  }

  // ‹3› stateful statements in between stay in shell.js
  /** آخر ما رُئي في هذه القائمة من الجهاز: يملأ الهياكل قبل أن يرد أي مصدر، وإن سبقه مصدر فلا يُكتب. */
  function fillKept(list) {
    if (list.items.length || !listingKey(list)) return;
    void storedListing(listingKey(list)).then((kept) => {
      if (!kept.length || list.items.length || list !== ctx.state.collection) return;
      list.items = kept;
      renderGrid(ctx.q('collectionGrid'), kept);
    });
  }
  async function loadMoreCollection() {
    // طلب واحد لكل قائمة: الدخول والخروج السريع كان يطلب الصفحة نفسها مرتين
    if (!ctx.state.collection.hasNext || ctx.state.collection.loading) return;
    const requested = ctx.state.collection;
    requested.loading = true;
    const btn = ctx.q('collectionMore');
    btn.disabled = true;
    btn.textContent = 'جارٍ التحميل…';
    try {
      const page = ctx.state.collection.page + 1;
      // من المصادر مباشرة: تُرسم مع أول مصدر يرد (live-listing.js)، لا مع أبطئها
      const live = requested.genre || !(requested.kind === 'globalPopular' || (requested.kind === 'latestListing' && page === 1));
      const r = live
        ? await loadListingPage(requested, requested.genre ? { genre: requested.genre.names, page } : { kind: requested.kind, page }, {
          live: browseLive, merge: mergeWorkPages, current: () => requested === ctx.state.collection, key: listingKey(requested), resting: () => awayFrom(ctx.q('collection')),
          paint: ({ first }) => whenStill(ctx.q('collection'), () => {
            if (requested !== ctx.state.collection) return;
            growGrid(ctx.q('collectionGrid'), requested.items);
            if (first) stripIn([...ctx.q('collectionGrid').children].slice(0, 9));
          }),
        })
        : requested.kind === 'globalPopular' ? await globalPopular(page) : await latestFirstPage();
      if (requested !== ctx.state.collection) return;
      ctx.state.collection.page = r.page;
      ctx.state.collection.hasNext = r.hasNextPage;
      if (!live) ctx.state.collection.items = ctx.root.dataset.section === 'manga' && requested.kind !== 'globalPopular'
        ? mergeWorkPages([...requested.items, ...r.items])
        : uniqueById([...requested.items, ...r.items]);
      // ما وصل والصفحة في طريقها يُضاف حين تصل
      whenStill(ctx.q('collection'), () => {
        if (requested !== ctx.state.collection) return;
        if (!ctx.state.collection.items.length) {
          emptyState(ctx.q('collectionGrid'), {
            icon: 'search',
            title: 'لا نتائج',
            text: ctx.state.collection.genre ? `لم نجد مصدرًا فيه تصنيف «${ctx.state.collection.genre.ar}».` : 'لم تعد المصادر بأعمال هنا.',
          });
        } else if (!live) {
          renderGrid(ctx.q('collectionGrid'), ctx.state.collection.items);
          if (page === 1) stripIn([...ctx.q('collectionGrid').children].slice(0, 9));
        }
      });
      btn.hidden = !ctx.state.collection.hasNext;
    } catch {
      if (requested !== ctx.state.collection) return;
      if (!ctx.state.collection.items.length) {
        emptyState(ctx.q('collectionGrid'), {
          icon: 'offline',
          error: true,
          title: 'تعذّر التحميل',
          action: { label: 'أعد المحاولة', icon: 'refresh', run: () => void loadMoreCollection() },
        });
      } else toast('تعذّر تحميل المزيد');
    } finally {
      requested.loading = false;
      if (requested === ctx.state.collection) {
        btn.disabled = false;
        btn.textContent = 'تحميل المزيد';
      }
    }
  }

  /** أغلفة من أعمال التصنيف مما حمّلته الرئيسية: البلاطة تُري التصنيف لا تسمّيه فقط. */
  function genreCovers(g, used) {
    const pool = uniqueById([...(ctx.state.home.trending || []), ...(ctx.state.home.recent || [])]);
    const match = pool.filter((w) => w.coverImage?.large && (w.genres || []).some((x) => x === g.en || x === g.ar));
    // غلاف لم تأخذه بلاطة قبلها أولًا: لا تتشابه البلاطات
    const picked = [...match.filter((w) => !used.has(w.id)), ...match.filter((w) => used.has(w.id))].slice(0, 2);
    for (const w of picked) used.add(w.id);
    return picked;
  }

  // ‹4› stateful statements in between stay in shell.js
  async function openGenre(g) {
    // فلتر التصنيف في كل مصدر، لا البحث بالكلمة: «مغامرة» في العنوان ليست مغامرة
    const kept = peekListing(listingKey({ genre: g }));
    ctx.state.collection = { kind: 'genre', page: 0, hasNext: true, items: kept, genre: g };
    ctx.q('collectionTitle').textContent = g.ar;
    if (kept.length) renderGrid(ctx.q('collectionGrid'), kept); else ctx.q('collectionGrid').replaceChildren(...skeletonCards(9));
    ctx.q('collectionMore').hidden = true;
    showPage('collection');
    fillKept(ctx.state.collection);
    await loadMoreCollection();
  }

  let discoverLoading = false;
  let discoverVersion = null;
  async function loadMoreDiscover() {
    const btn = ctx.q('discoverMore');
    // مصدر أُضيف أو أُزيل: الكتالوج من أوله، لا خليط من جيلين حتى إعادة تشغيل التطبيق
    if (!discoverLoading && discoverVersion !== sourcesVersion()) {
      if (discoverVersion !== null) Object.assign(ctx.state, { catalog: [], catalogPage: 0, catalogHasNext: true });
      discoverVersion = sourcesVersion();
    }
    let stale = false;
    if (!available()) {
      emptyState(ctx.q('discoverGrid'), { icon: 'layers', title: 'المصادر داخل تطبيق أندرويد', text: 'الاستكشاف يقرأ كتالوج مصادرنا كاملًا من محرّك التطبيق.' });
      btn.hidden = true;
      return;
    }
    if (!ctx.state.catalogHasNext || discoverLoading) return;
    discoverLoading = true;
    btn.disabled = true;
    btn.textContent = 'جارٍ التحميل…';
    if (!ctx.state.catalog.length && !ctx.state.discoverQuery) {
      btn.hidden = true;
      ctx.q('discoverGrid').replaceChildren(...skeletonCards(12));
    }
    try {
      const version = discoverVersion, list = { items: ctx.state.catalog };
      const r = await loadListingPage(list, { kind: 'catalogue', page: ctx.state.catalogPage + 1 }, {
        live: browseLive, merge: mergeWorkPages, current: () => version === sourcesVersion() && ctx.state.catalog === list.items, resting: () => awayFrom(ctx.q('discover')),
        paint: () => { ctx.state.catalog = list.items; if (!ctx.state.discoverQuery) growGrid(ctx.q('discoverGrid'), list.items); },
      });
      stale = discoverVersion !== sourcesVersion();
      if (stale) return;
      ctx.state.catalogPage = r.page;
      ctx.state.catalogHasNext = r.hasNextPage;
      if (!ctx.state.discoverQuery) growGrid(ctx.q('discoverGrid'), ctx.state.catalog);
      btn.hidden = !ctx.state.catalogHasNext || !!ctx.state.discoverQuery;
    } catch {
      // تبحث الآن: فشل الكتالوج لا يمسح نتائجك، ويُعاد حين تمسح البحث
      if (ctx.state.discoverQuery) return;
      if (!ctx.state.catalog.length && await showAddMangaSource(ctx.q('discoverGrid'))) return;
      if (!ctx.state.catalog.length) {
        emptyState(ctx.q('discoverGrid'), {
          icon: 'offline',
          error: true,
          title: 'تعذّر تحميل الكتالوج',
          action: { label: 'أعد المحاولة', icon: 'refresh', run: () => void loadMoreDiscover() },
        });
      } else toast('تعذّر تحميل المزيد');
    } finally {
      discoverLoading = false;
      if (stale) void loadMoreDiscover();
      btn.disabled = false;
      btn.textContent = 'أعمال أكثر';
    }
  }

  /** البحث في الاستكشاف يسأل كل المصادر، لا ما حُمّل منها في الصفحة فقط. */
  let discoverTimer = null;
  function discoverSearch(term) {
    ctx.state.discoverQuery = term.trim();
    ctx.root.querySelector('#discover .search-clear').hidden = !ctx.state.discoverQuery;
    clearTimeout(discoverTimer);
    if (!ctx.state.discoverQuery) {
      renderGrid(ctx.q('discoverGrid'), ctx.state.catalog);
      ctx.q('discoverMore').hidden = !ctx.state.catalogHasNext;
      if (!ctx.state.catalog.length) void loadMoreDiscover();
      return;
    }
    ctx.q('discoverMore').hidden = true;
    const term0 = ctx.state.discoverQuery;
    discoverTimer = setTimeout(() => void runSearch(term0, ctx.q('discoverGrid'), () => ctx.state.discoverQuery), 380);
  }

  // ‹5› stateful statements in between stay in shell.js
  /**
   * نتائج البحث تصل تباعًا من المصادر. كانت تمر بـ«لقطة الخلاصة» (feed-snapshot) فتُجمَّد أول دفعة (أسرع مصدر،
   * وأحدها يعيد «بوروتو» لأي كلمة) وتختبئ النتائج الصحيحة خلف زر «200 نتائج جديدة» (بلاغ المالك 27 نوفمبر).
   * الآن: القائمة تتبع الترتيب بالصلة ما لم تلمسها؛ بعد اللمس أو التمرير يُلحق الجديد في آخرها بلا قفز تحت الإصبع.
   * وأول رسمة تنتظر حتى 600ms كي لا تستقر على مصدر واحد.
   */
  // لكل شبكة دورها: البحث في صفحة «البحث» كان يلغي بحث «الاستكشاف» ويترك شبكته هياكل للأبد
  const searchSeq = new WeakMap();

  async function runSearch(term, grid, stillWanted) {
    const seq = (searchSeq.get(grid) ?? 0) + 1;
    searchSeq.set(grid, seq);
    const alive = () => seq === searchSeq.get(grid) && stillWanted() === term;
    grid.replaceChildren(...skeletonCards(6));
    grid.parentNode?.querySelector('.search-refresh')?.remove();
    const snapshot = createFeedSnapshot({ key: (item) => canonicalRefOf(String(item.id)) });
    // حارس أخير في البحث: عمل للكبار لا يظهر مهما كان مساره. عمل بلا نسخة عربية يظهر بوسم لغته (قرار المالك، 16 نوفمبر)
    const arabicOnly = (items) => items.filter((w) => !w._work || !isAdult(w._work));
    let touched = false;
    const touch = () => { touched = true; };
    grid.addEventListener('pointerdown', touch, { once: true, passive: true });
    const scroller = grid.closest('.page') ?? globalThis;
    const y0 = scroller.scrollTop ?? globalThis.scrollY ?? 0;
    const onScroll = () => { if (Math.abs((scroller.scrollTop ?? globalThis.scrollY ?? 0) - y0) > 24) touch(); };
    scroller.addEventListener?.('scroll', onScroll, { passive: true });
    const paint = (items) => {
      if (!alive()) return;
      renderGrid(grid, acceptSearchResults(snapshot, arabicOnly(items), { touched }));
    };
    // بحث محلي فوري (<15ms) من الأعمال المعروفة على الجهاز أثناء تدفق نتائج المصادر
    const localPool = [
      ...(ctx.state.home?.updates ?? []),
      ...(ctx.state.home?.trending ?? []),
      ...(ctx.state.catalog ?? []),
    ];
    if (localPool.length) {
      const localHits = rankSearchWorks(uniqueById(localPool), { query: term }).slice(0, 12);
      if (localHits.length) paint(localHits);
    }
    const started = performance.now();
    let early = null, earlyTimer = 0;
    try {
      const res = await browseLive({ query: term }, ({ items: partial }) => {
        if (!alive() || !partial.length) return;
        early = partial;
        const wait = 180 - (performance.now() - started);
        if (wait <= 0) paint(partial);
        else earlyTimer ||= setTimeout(() => { earlyTimer = 0; if (early && alive()) paint(early); }, wait);
      }, { shouldContinue: alive });
      // العدّاد و«لا نتائج» على ما يُعرض، لا على ما حُجب
      const items = arabicOnly(res?.items ?? []);
      clearTimeout(earlyTimer);
      if (!alive()) return 0;
      if (items.length) {
        paint(items);
      } else if ((res?.failedSources ?? 0) > 0 && (res?.okSources ?? 0) === 0 && !snapshot.items?.length) {
        emptyState(grid, {
          icon: 'offline',
          error: true,
          title: 'تعذّر البحث الآن',
          text: 'تعذّر الوصول إلى المصادر حاليًا، حاول من جديد.',
          action: { label: 'أعد المحاولة', icon: 'refresh', run: () => void runSearch(term, grid, stillWanted) },
        });
      } else if (!snapshot.items?.length) {
        // بلا أي مصدر السبب ليس الكلمة: «أضف مصدرًا» لا «جرّب اسمًا آخر»
        if (await showAddMangaSource(grid) || !alive()) return 0;
        emptyState(grid, { icon: 'search', title: 'لا نتائج', text: 'جرّب اسمًا آخر، أو الاسم بالإنجليزي.' });
      }
      return items.length || snapshot.items?.length || 0;
    } catch {
      clearTimeout(earlyTimer);
      if (!alive()) return 0;
      emptyState(grid, {
        icon: 'offline',
        error: true,
        title: 'تعذّر البحث الآن',
        action: { label: 'أعد المحاولة', icon: 'refresh', run: () => void runSearch(term, grid, stillWanted) },
      });
    } finally {
      scroller.removeEventListener?.('scroll', onScroll);
      grid.removeEventListener('pointerdown', touch);
    }
  }

  // البحث قبل أن تكتب ليس صفحة فارغة: آخر ما بحثت عنه، والتصنيفات، والرائج
  // يُحفظ البحث النهائي وحده: «بحث» من لوحة المفاتيح، أو عملٌ فُتح من نتائجه — لا كل
  // ما توقّفت عنده الكتابة («Kar»، «Karil»، «Kariel»)
  const SEARCHES_KEY = 'vantara.v35.searches';

  // ‹6› stateful statements in between stay in shell.js
  const recentSearches = () => ctx.searches.list();

  function rememberSearch(term) {
    ctx.searches.remember(term);
  }

  function searchFor(term) {
    ctx.q('searchInput').value = term;
    debouncedSearch(term, { now: true });
  }

  function renderSearchIdle() {
    const host = ctx.q('searchIdle');
    host.replaceChildren();
    const recent = recentSearches();
    if (recent.length) {
      const head = el('div', 'search-head');
      head.append(el('h2', null, 'آخر ما بحثت عنه'));
      const clear = el('button', 'text-btn', 'امسح');
      clear.type = 'button';
      clear.onclick = () => {
        writeJson(SEARCHES_KEY, []);
        renderSearchIdle();
      };
      head.append(clear);
      const row = el('div', 'search-recent');
      for (const t of recent) {
        const b = el('button', 'search-chip');
        b.type = 'button';
        b.innerHTML = glyph('history', { size: 16 });
        const label = el('bdi', null, t);
        b.append(label);
        b.onclick = () => searchFor(t);
        row.append(b);
      }
      host.append(head, row);
    }
    const genresHead = el('div', 'search-head');
    genresHead.append(el('h2', null, 'تصفّح بالتصنيف'));
    const all = el('button', 'text-btn', 'الكل');
    all.type = 'button';
    all.onclick = () => openCategories();
    genresHead.append(all);
    const genres = el('div', 'search-genres');
    for (const g of GENRES.slice(0, 10)) {
      const b = el('button', 'search-genre', g.ar);
      b.type = 'button';
      b.onclick = () => void openGenre(g);
      genres.append(b);
    }
    host.append(genresHead, genres);
    const trending = (ctx.state.home.trending || []).slice(0, 6);
    if (trending.length) {
      const head = el('div', 'search-head');
      head.append(el('h2', null, 'الرائج الآن'));
      const list = el('div', 'search-trend');
      trending.forEach((w, i) => {
        const b = el('button', 'search-trend-row');
        b.type = 'button';
        const cover = el('span', 'search-trend-cover');
        void mountImage(cover, w);
        const copy = el('span', 'search-trend-copy');
        copy.append(el('bdi', 'search-trend-title', titleOf(w)));
        const meta = (w.genres || []).slice(0, 2).map(genreAr).join(' · ');
        if (meta) copy.append(el('span', 'search-trend-meta', meta));
        b.append(el('span', 'search-trend-rank', String(i + 1)), cover, copy);
        b.onclick = () => void openWork(w);
        list.append(b);
      });
      host.append(head, list);
    }
  }

  function showSearchIdle(idle) {
    ctx.q('searchIdle').hidden = !idle;
    ctx.q('searchGrid').hidden = idle;
    if (idle) {
      ctx.q('searchCount').hidden = true;
      renderSearchIdle();
    }
  }

  // ‹7› stateful statements in between stay in shell.js
  function debouncedSearch(term, { now = false } = {}) {
    ctx.searchTerm = term.trim();
    ctx.root.querySelector('#search .search-clear').hidden = !ctx.searchTerm;
    clearTimeout(ctx.state.searchTimer);
    if (!ctx.searchTerm) return showSearchIdle(true);
    ctx.state.searchTimer = setTimeout(
      async () => {
        const t = ctx.searchTerm;
        showSearchIdle(false);
        ctx.q('searchCount').hidden = true;
        const found = await runSearch(t, ctx.q('searchGrid'), () => ctx.searchTerm);
        if (ctx.searchTerm !== t) return;
        if (found) {
          // الكلمة معزولة بـbdi: بحثٌ إنجليزي لا يقلب ترتيب السطر العربي
          ctx.q('searchCount').replaceChildren(document.createTextNode(`${countLabel(found, 'work')} لـ `), el('bdi', null, t));
          ctx.q('searchCount').hidden = false;
        }
      },
      now ? 0 : 330,
    );
  }

  return { SEARCHES_KEY, debouncedSearch, discoverSearch, fillKept, genreCovers, loadMoreCollection, loadMoreDiscover, openGenre, openUpdates, rememberSearch, searchFor, showSearchIdle, timelineOptions };
}
