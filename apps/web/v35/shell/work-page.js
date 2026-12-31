// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { uncut } from '../clip-text.js';
import { foldStory } from '../story.js';
import { detailMarkup, genreNames, mangaLook, TABBED_LOOKS } from '../manga-work.js';
import { mountDepth } from '../depth.js';
import { glyph, iconButton } from '../icons.js';
import { endWorkSession, setTranslation, translationOn } from '../reader-translate.js';
import { countMainChapters } from '../../lib/catalog.js';
import { cachedCover, forgetCover, nativeCover, rememberCover } from '../covers.js';
import { readTranslateSettings } from '../../lib/translate-settings.js';
import { artRatio, isLocalArt } from '../../lib/art.js';
import { bandFor } from '../../lib/cover-band.js';
import { settleWide } from '../../lib/manga-wide.js';
import { afterMotion, motionActive } from '../page-motion.js';
import { arriving, whenArrived } from '../arrival.js';
import { imageLoadingNode } from '../image-loading.js';
import { refsOf } from '../../lib/manga-alias-store.js';
import { supports } from '../../lib/capabilities.js';
import { isForeignRow } from '../../lib/translate-learn.js';
import { paintWorkInsights } from '../work-insights.js';
import { unifiedLookOn, workStyleOf } from '../appearance.js';
import { sideDock } from '../side-dock.js';

/** كم ينتظر البنر الرسمي وحده قبل أن يسبقه الغلاف: وصوله في هذا الوقت يقع قبل أن تظهر الصفحة. */
const WIDE_WAIT_MS = 140;
export function createWorkPage(ctx) {
  const { CHAPTER_BATCH, STATUS_AR, artFor, bindDetailTabs, clean, closeDetailMenu, decideArt, el, genreAr, mountImage, openProfile, paintDetailMenu, paintDetailTools, paintSimilarTab, ratingFor, refreshLibraryDetail, renderChapters, renderInfo, renderSources, showPage, sync, titleOf, toast, unique, workReady } = ctx;
  // live: art, artStore, currentPage, desktopPointer, q, state, unbindMangaDepth, workShown

  /** صفحة عمل المانجا من الجهاز: لا بحث ولا مصادر؛ الفصول المحمّلة بأرقامها الأصلية. */
  function openLocalManga(work, local) {
    if (ctx.state.current && String(ctx.state.current.id) !== String(work.id)) endWorkSession(String(ctx.state.current.id));
    const full = { ...work, _chapters: local.rows, _editions: [], _sources: [], _failedSources: [] };
    ctx.state.current = full;
    ctx.state.nextRow = null;
    ctx.state.chapterSource = null;
    ctx.state.chapterNewestFirst = false;
    ctx.state.chapterShown = CHAPTER_BATCH;
    ctx.state.chapterRange = null;
    showPage('detail', { work: { key: `${work.id}|local`, again: () => openLocalManga(work, local) } });
    mountDetail();
    renderDetail(full);
    const fill = () => {
      if (ctx.state.current !== full || ctx.currentPage() !== 'detail') return;
      renderSources(full);
      renderChapters(full);
    };
    const page = ctx.q('detail');
    if (motionActive(page)) afterMotion(page, fill);
    else fill();
  }

  // ‹2› stateful statements in between stay in shell.js
  let classicDock = null;

  function mountDetail() {
    ctx.unbindMangaDepth();
    closeDetailMenu();
    ctx.state.marking = null;
    const page = ctx.q('detail');
    // «النمط الموحد» (الإعدادات): هيكل «المعرض» بلبوس unified-look.css، بلا عمق تمرير
    const unified = unifiedLookOn();
    const look = unified ? 'gallery' : mangaLook(workStyleOf('manga'));
    page.dataset.look = look;
    if (unified) page.dataset.unified = '';
    else delete page.dataset.unified;
    // «ويبتوني» يبني على أساس «المعرض» (data-base) ويختلف بقواعده
    if (TABBED_LOOKS.includes(look)) page.dataset.base = 'gallery';
    else delete page.dataset.base;
    classicDock?.destroy();
    classicDock = null;
    page.innerHTML = detailMarkup(look, { glyph, iconButton, unified });
    ctx.state.detailLook = look;
    // «كلاسيكي» هو صفحة Stable كما هي، وعلى الكمبيوتر كانت عمودين: الغلاف وأفعاله عمود يلتصق بالشاشة بجانب
    // الاسم والفصول (side-dock.js). سقط الاستدعاء مع الأنماط فصار الغلاف بنصف الشاشة وما حوله فارغ؛ يُعاد له
    // وحده، على شاشة الفأرة وحدها (قانون الكمبيوتر). الجوال واللمس: العناصر في أماكنها حرفيًا.
    if (look === 'page' && !unified) {
      classicDock = sideDock(
        () => [ctx.q('detailCover'), page.querySelector('.detail-cta'), page.querySelector('.detail-quick'), ctx.q('detailProgress')],
        { query: ctx.desktopPointer, className: 'detail-side' },
      );
    }
    ctx.state.chapterQuery = '';
    // عمق التمرير من جدول depth.js كبقية الأقسام؛ لكل نمط مانجا صفه (قرار المالك). البطل: أول مسرح في النمط
    const stage = page.querySelector('.mw-stage, .mw-ban, .mw-resume, .detail-head');
    ctx.unbindMangaDepth = mountDepth('manga', unified ? 'unified' : look, { hero: stage ?? page, scope: unified ? '.v35 #detail[data-look][data-unified]' : `.v35 #detail[data-look='${look}']`, styleId: 'mw-motion', prefix: 'mw', hostOf: (h) => h?.closest('#detail'), spanOf: () => stage?.offsetHeight ?? 0, active: () => ctx.currentPage() === 'detail' });
    if (TABBED_LOOKS.includes(look)) bindDetailTabs();
    bindChapterSearch();
    paintDetailTools();
  }

  const lookIs = (look) => ctx.state.detailLook === look;

  function bindChapterSearch() {
    const input = ctx.q('chapterSearch');
    if (!input) return;
    let timer = null;
    input.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // فُتح عمل آخر خلال المهلة: خانته غير هذه، وكلمتها لا تفلتر فصوله
        if (!input.isConnected) return;
        ctx.state.chapterQuery = input.value;
        if (ctx.state.current?._chapters) renderChapters(ctx.state.current);
      }, 120);
    };
  }

  /** «★ 8.4 · 201 فصلًا · 2018» (أو ثلاثة أرقام كبيرة في «الملف»). التقييم من AniList حين يُعرف. */
  function paintStats(w) {
    const host = ctx.q('detailStats');
    if (!host) return;
    const n = w._chapters ? countMainChapters(w._chapters) : Number(w.chapters) || 0;
    // «كلاسيكي»: عدد الفصول الصحيحة كبيرًا كرقم صفحة (Stable)
    const folio = ctx.q('detailFolio');
    if (folio) folio.replaceChildren(...(n ? [el('b', null, String(n))] : []), ...(n ? [el('span', null, n === 1 ? 'فصل' : n === 2 ? 'فصلان' : n <= 10 ? 'فصول' : 'فصلًا')] : []));
    const year = w.startDate?.year ?? null;
    const ref = String(w.id);
    // حقائق من عدة مصادر (lib/manga-facts.js): الحالة بالتصويت، والتقييم من AniList أو MAL؛ وما لا تقييم له
    // يأخذ تقييم السيرفر من 5 (متوسط مستخدمي VANTARA) متى قيّمه أحد. بلا تقييم من أحد: لا نجمة ولا «0.0» (المالك، 30 ديسمبر 2026)
    const facts = ctx.state.detailFacts?.ref === ref ? ctx.state.detailFacts : null;
    if (!facts) {
      ctx.state.detailFacts = { ref, status: null, score: null, server: null };
      const title = w._work?.title || w.title?.english || w.title?.romaji || titleOf(w);
      // تُسأل بعد أن تصل الصفحة: مكانها محجوز، وطلباتها كانت تأخذ من وقت الضغطة
      offscreen(w, () => void Promise.all([
        import('../../lib/manga-facts.js').then((m) => m.mangaFacts({ ref, title, alStatus: w.status, alScore: w.averageScore })).catch(() => null),
        sync.ratingsAvg?.(refsOf(ref)) ?? null,
      ]).then(([f, srv]) => {
        if (ctx.state.detailFacts?.ref !== ref) return;
        Object.assign(ctx.state.detailFacts, { status: f?.status ?? null, score: f?.score ?? null, server: srv ? Number(srv.score) || 0 : 0 });
        if (ctx.state.current && String(ctx.state.current.id) === ref) { paintStats(ctx.state.current); renderInfo(ctx.state.current); }
      }));
    }
    const status = facts?.status ?? w.status;
    const fromSources = Number(w.averageScore) > 0 ? Number(w.averageScore) / 10 : ctx.state.detailScore?.ref === ref ? ctx.state.detailScore.score : null;
    const known = fromSources ?? facts?.score ?? null;
    const server = known == null && facts?.server > 0 ? facts.server : null;
    // التقييم يُسأل عنه مرة: «جارٍ» يحجز مكانه فلا يدفع ما بجانبه حين يصل
    const pending = !(Number(w.averageScore) > 0) && !(ctx.state.detailScore?.ref === ref && ctx.state.detailScore.done);
    const chaptersWord = n === 1 ? 'فصل' : n === 2 ? 'فصلان' : n <= 10 ? 'فصول' : 'فصلًا';
    const reserve = (node) => {
      node.classList.add('mw-hold');
      return node;
    };
    if (lookIs('profile')) {
      // خانة لما يُعرف وحده، لا صفر بنجمة. والتقييم آخرها: هو وحده الذي قد لا يأتي، فكان ذهاب مكانه المحجوز يزحزح الفصول والحالة عمودًا
      // كاملًا بعد أن يراهما (مقطع المالك من جواله، 31 ديسمبر 2026)
      const cell = (value, label, star = false) => {
        const d = el('div');
        const b = el('b');
        if (star && value !== '—') b.innerHTML = '<span class="mw-star">★</span> ';
        b.append(String(value));
        d.append(b, el('small', null, label));
        return d;
      };
      host.replaceChildren(
        ...(n ? [cell(n, chaptersWord)] : facts ? [] : [reserve(cell('00', 'فصلًا'))]),
        ...(STATUS_AR[status] ? [cell(STATUS_AR[status], year ? String(year) : 'الحالة')] : facts ? [] : [reserve(cell('مستمر', 'الحالة'))]),
        ...(known || server != null ? [cell((known ?? server).toFixed(1), known ? 'التقييم' : 'تقييم VANTARA من 5', true)] : pending || !facts ? [reserve(cell('0.0', 'التقييم', true))] : []),
      );
      host.hidden = !host.childElementCount;
    } else {
      const parts = [];
      {
        const s = el('span');
        s.innerHTML = '<span class="mw-star">★</span> ';
        s.append(el('b', null, (known ?? server ?? 0).toFixed(1)));
        if (!known && server != null) s.append(' من 5');
        if (known || server != null) parts.push(s);
        else if (pending) parts.push(reserve(s));
      }
      const c = el('span');
      c.append(el('b', null, n ? String(n) : '000'), ` ${n ? chaptersWord : 'فصلًا'}`);
      // «كلاسيكي»: العدد هو الرقم الكبير بجانب الغلاف، فلا يُكتب مرة أخرى في السطر
      if (!lookIs('page')) parts.push(n ? c : reserve(c));
      if (year) parts.push(el('span', null, String(year)));
      host.replaceChildren(...parts);
    }
    if (!(Number(w.averageScore) > 0) && ctx.state.detailScore?.ref !== ref) {
      ctx.state.detailScore = { ref, score: null, done: false };
      offscreen(w, () => void ratingFor(w._work?.title || w.title?.english || titleOf(w)).then((rated) => {
        if (ctx.state.detailScore?.ref !== ref) return;
        ctx.state.detailScore.done = true;
        if (rated?.score && !rated.adult) ctx.state.detailScore.score = rated.score;
        if (ctx.state.current && String(ctx.state.current.id) === ref) paintStats(ctx.state.current);
      }));
    }
  }

  /** «مانهوا · مكتمل»: نوع العمل إن عُرف بلده، وحالته؛ وإلا تصنيفه الأول. */
  /** الحالة بعد تصويت المصادر (manga-facts) متى وصلت، وإلا ما قاله AniList. */
  const statusOf = (w) => (ctx.state.detailFacts?.ref === String(w?.id) && ctx.state.detailFacts.status) || w?.status;

  function kickerOf(w) {
    const kind = { KR: 'مانهوا', JP: 'مانجا', CN: 'مانها' }[w.countryOfOrigin] ?? null;
    // «الملف»: الحالة خانة كاملة تحت الاسم، فلا تُكتب مرتين
    const parts = [kind, lookIs('profile') && kind ? null : lookIs('profile') ? w.startDate?.year : STATUS_AR[statusOf(w)]].filter(Boolean);
    return parts.length || lookIs('profile') ? parts.join(' · ') : genreNames((w.genres || []).map(genreAr)).slice(0, 1).join('');
  }

  /** القصة: هيكل ثلاثة أسطر حتى تصل النبذة، ثم النص في المساحة نفسها (لا إزاحة). */
  function paintStory(w) {
    const text = clean(w.description);
    const d = ctx.q('description');
    const more = ctx.q('moreToggle');
    if (w.description === undefined && !text) {
      d.innerHTML = '<span class="mw-skel-lines" aria-hidden="true"><i></i><i></i><i></i></span>';
      d.classList.add('clamped');
      more.hidden = false;
      more.textContent = '\u00a0'; // سطره محجوز بلا كلام: حين يصل يظهر كغيره، لا كاملًا في إطار
      more.classList.add('mw-hold');
      return;
    }
    const block = ctx.q('summaryBlock');
    if (block) block.hidden = false;
    const story = text || 'لا توجد نبذة من المصدر.';
    more.classList.remove('mw-hold');
    // الفصول تصل بعد القصة وتعيد رسم الرأس: قصة فتحها القارئ لا تُطوى تحت عينه
    if (d.textContent === story && d.classList.contains('story')) return;
    d.textContent = story;
    d.classList.add('clamped');
    more.textContent = 'المزيد';
    foldStory(d, more, { now: ctx.workShown() && ctx.currentPage() === 'detail' }); // صفحة تُبنى مخفية لا تُقاس
  }

  /** العدد والتصنيف والنبذة تتحدّث مكانها، بلا إعادة الغلاف ولا قفزة. */
  function refreshDetailMeta(w) {
    paintStats(w);
    const kick = ctx.q('detailKicker');
    if (kick) kick.textContent = kickerOf(w);
    paintStory(w);
    offscreen(w, renderInfo);
  }

  /** ما ليس من أول نظرة: بعد أن تصل الصفحة وتهدأ، قطعة قطعة. وصفحة ساكنة تأخذه فورًا. */
  function offscreen(w, fn) {
    const page = ctx.q('detail'), ref = String(w.id);
    if (!arriving(page)) return fn(w);
    whenArrived(page, () => { if (String(ctx.state.current?.id) === ref) fn(ctx.state.current); }, { calm: true });
  }

  /** `carded`: الاسم الذي على البطاقة، حين تُبنى الصفحة مما حُفظ من مصدر يسمي العمل باسم آخر. */
  function renderDetail(w, { carded = null } = {}) {
    // الاسم الذي فتحت به العمل يبقى: كان اسم المصدر يحل محله بعد ثوانٍ (Teenage Mercenary ← Mercenary Enrollment)
    const name = ctx.q('detailTitle'), given = [w.title?.english, w.title?.romaji, w.title].some((t) => typeof t === 'string' && t.trim());
    const title = name.dataset.for === String(w.id) ? uncut(name) ?? name.textContent : carded ?? titleOf(w);
    if (given) name.dataset.for = String(w.id);
    name.textContent = title;
    ctx.q('detailTopTitle').textContent = title;
    const kick = ctx.q('detailKicker');
    if (kick) kick.textContent = kickerOf(w);
    const who = ctx.q('detailWho');
    if (who) who.textContent = unique((w.staff?.edges || []).map((e) => e.node?.name?.full).filter(Boolean)).join(' · ');
    paintStats(w);
    ctx.q('detailGenres').replaceChildren(...genreNames((w.genres || []).map(genreAr)).slice(0, 4).map((name) => el('span', 'mw-chip', name)));

    const cover = ctx.q('detailCover');
    if (cover.dataset.for !== String(w.id)) {
      cover.dataset.for = String(w.id);
      cover.style.removeProperty('--art-bg');
      const glow = ctx.q('detailGlow');
      glow?.classList.remove('ready');
      glow?.removeAttribute('src');
      // الغلاف والبنر يُحسمان في الخفاء ثم يظهران مرة واحدة (lib/manga-art.js): AniList أولًا، والمصدر فقط إن
      // كان أعلى جودة فعلًا. ما حُسم يُحفظ للعمل فلا يتبدل في الفتحة التالية. الهيكل حتى ذلك.
      const banner = ctx.q('detailBanner');
      const bannerBox = banner?.closest('.mw-ban');
      banner?.classList.remove('ready');
      bannerBox?.classList.remove('mw-ban--art', 'mw-ban--cover');
      const ref = String(w.id);
      const live = () => cover.isConnected && cover.dataset.for === ref && String(ctx.state.current?.id) === ref;
      const paintArt = (art) => {
        if (!live()) return;
        const ratio = artRatio(art);
        const shown = ctx.workShown() && ctx.currentPage() === 'detail';
        const fit = Boolean(ratio) && shown && cover.style.getPropertyValue('--art-ratio') !== ratio;
        if (ratio && !shown) cover.style.setProperty('--art-ratio', ratio);
        const sid = art.sid ?? w?._coverSource ?? w?._work?.editions?.[0]?.sourceId ?? null;
        const syncBackdrop = (workingCoverSrc) => {
          if (!live() || !workingCoverSrc) return;
          const detailRoot = cover.closest('#detail') ?? document;
          cover.style.setProperty('--art-bg', `url("${String(workingCoverSrc).replace(/["\\\n]/g, encodeURIComponent)}")`);
          for (const panel of detailRoot.querySelectorAll('[data-wt-panel]')) panel.src = workingCoverSrc;
          for (const g of detailRoot.querySelectorAll('[id="detailGlow"]')) {
            g.onload = () => g.classList.add('ready');
            g.onerror = () => g.classList.remove('ready');
            g.src = workingCoverSrc;
            if (g.complete && g.naturalWidth > 0) g.classList.add('ready');
          }
          if (banner) paintBanner(workingCoverSrc);
        };
        /** الغلاف نفسه بنرًا: بعرضه كله وحادًا، ومقطعه يُحسب قبل أن يُرى (lib/cover-band.js). */
        const asCover = (src) => {
          bannerBox?.classList.replace('mw-ban--art', 'mw-ban--cover') || bannerBox?.classList.add('mw-ban--cover');
          banner.onerror = null;
          banner.onload = () => {
            if (!live()) return;
            const { y, dim } = bandFor(banner, (banner.clientWidth || 390) / (banner.clientHeight || 240));
            bannerBox?.style.setProperty('--ban-y', y.toFixed(3));
            bannerBox?.style.setProperty('--ban-dim', dim.toFixed(3));
            banner.classList.add('ready');
          };
          banner.src = src;
          if (banner.complete && banner.naturalWidth > 0) banner.onload();
        };
        /** صورة عريضة تحل فوق ما هو ظاهر (الغلاف)، بعد أن تُفك وبتلاشٍ واحد. */
        const lift = async (url) => {
          const wide = Object.assign(new Image(), { decoding: 'async', src: url });
          await wide.decode();
          if (!live() || !banner.isConnected) return;
          const old = banner.cloneNode();
          old.removeAttribute('id');
          banner.before(old);
          banner.classList.remove('ready');
          banner.onload = () => { if (!live()) return; bannerBox?.classList.replace('mw-ban--cover', 'mw-ban--art'); banner.classList.add('ready'); setTimeout(() => old.remove(), 420); };
          banner.src = url;
        };
        const paintBanner = (coverSrc) => {
          const now = ctx.artStore.get(ref) ?? art;
          if (now.wide && now.banner) {
            const url = cachedCover(now.banner) ?? now.banner;
            bannerBox?.classList.replace('mw-ban--cover', 'mw-ban--art') || bannerBox?.classList.add('mw-ban--art');
            banner.onload = () => { if (live()) banner.classList.add('ready'); };
            banner.onerror = () => { if (live()) asCover(coverSrc); };
            banner.src = url;
            if (banner.complete && banner.naturalWidth > 0) return void banner.classList.add('ready');
            // لم يصل والصفحة تدخل: الغلاف بنرًا إلى أن يصل فوقه. كان مكانه أسود ثانية كاملة (مقطع المالك من جواله، 31 ديسمبر 2026)
            setTimeout(() => {
              if (!live() || !banner.isConnected || banner.classList.contains('ready') || bannerBox?.classList.contains('mw-ban--cover')) return;
              asCover(coverSrc);
              void lift(url).catch(() => { /* الغلاف يكفي */ });
            }, WIDE_WAIT_MS);
            return;
          }
          asCover(coverSrc);
          if (lookIs('profile') && ctx.artStore.lacksWide(ref)) askWide();
        };
        /** بنره الرسمي يُسأل عنه مرة، ويظهر فوق غلافه حين يُفك. والغلاف لا يتبدل. */
        const askWide = () => void settleWide(ctx.artStore, ref, ctx.state.current ?? w).then((url) => url && lift(url)).catch(() => { /* بلا شبكة: الغلاف بنرًا يكفي، ويُسأل في الفتحة القادمة */ });
        const fallbackToMount = () => {
          ctx.artStore.failed(ref);
          // غلاف عمل غادرته لا يفتح بوابة انتقال العمل الجديد
          if (!live()) return;
          void Promise.resolve(mountImage(cover, w, { final: true })).then((recovered) => {
            if (!live()) return;
            const liveImg = cover.querySelector(':scope > img');
            const working = (typeof recovered === 'string' && recovered) || (liveImg?.complete && liveImg.naturalWidth > 0 ? (liveImg.currentSrc || liveImg.src) : null);
            if (working) syncBackdrop(working);
          }).finally(() => { if (live()) workReady(); });
        };
        const img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.classList.add('img-fade');
        if (fit) img.classList.add('mw-fit');
        let retriedNative = false;
        let triedRaw = false;
        const setCandidate = (nextUrl) => {
          if (!nextUrl || nextUrl === img.getAttribute('src')) return false;
          img.src = nextUrl;
          return true;
        };
        img.onerror = () => {
          if (!live()) return;
          const curSrc = img.getAttribute('src');
          // ملف محلي مقلّم ← إعادة الجلب عبر nativeCover بمحرّك المصدر قبل الرجوع للرابط الخام (Section 02)
          if (curSrc !== art.cover && !isLocalArt(art.cover)) {
            forgetCover(art.cover);
            if (!retriedNative && sid) {
              retriedNative = true;
              void nativeCover(art.cover, sid, { timeoutMs: 4000 }).then((fresh) => {
                if (!live()) return;
                if (fresh && setCandidate(fresh)) return;
                if (!triedRaw) {
                  triedRaw = true;
                  if (setCandidate(art.cover)) return;
                }
                fallbackToMount();
              });
              return;
            }
            if (!triedRaw) {
              triedRaw = true;
              if (setCandidate(art.cover)) return;
            }
            fallbackToMount();
            return;
          }
          if (!retriedNative && sid && !isLocalArt(art.cover)) {
            retriedNative = true;
            void nativeCover(art.cover, sid, { timeoutMs: 4000 }).then((fresh) => {
              if (!live()) return;
              if (fresh && setCandidate(fresh)) return;
              fallbackToMount();
            });
            return;
          }
          fallbackToMount();
        };
        img.onload = () => {
          if (!live()) return;
          if (!img.isConnected) cover.replaceChildren(img);
          syncBackdrop(img.currentSrc || img.src);
          workReady();
        };
        const initialSrc = cachedCover(art.cover) ?? art.cover;
        if (initialSrc === art.cover) triedRaw = true;
        if (!cover.querySelector(':scope > img')) cover.replaceChildren(imageLoadingNode());
        img.src = initialSrc;
        if (img.complete && img.naturalWidth > 0) {
          cover.replaceChildren(img);
          syncBackdrop(img.currentSrc || img.src);
          workReady();
        }
      };
      // القرار نفسه الذي رسمته البطاقة (lib/art.js): محسوم غالبًا قبل الفتح، فيظهر فورًا بنسبته
      const known = ctx.art.get(ref);
      if (known) paintArt(known);
      else {
        cover.replaceChildren(imageLoadingNode());
        void decideArt(w).then((d) => {
          if (!live()) return;
          if (!d?.cover) { workReady(); return void mountImage(cover, w, { final: true }); }
          rememberCover(ref, d.cover);
          paintArt(d);
        });
      }
    }
    paintStory(w);
    refreshLibraryDetail();
    offscreen(w, (now) => {
      paintSimilarTab(now);
      renderInfo(now);
      const insightHost = ctx.q('detailInsights');
      if (insightHost && insightHost.dataset.ref !== String(w.id)) {
        insightHost.dataset.ref = String(w.id);
        insightHost.replaceChildren();
        void paintWorkInsights(insightHost, { sync, ref: String(w.id), openProfile });
      }
    });
  }

  // ‹3› stateful statements in between stay in shell.js
  /**
   * «الترجمة العربية» في قائمة «المزيد»: تظهر فقط لعملٍ فيه فصول ليست عربية والترجمة مفعّلة في الإعدادات.
   * مفعّلة = كل فصل ليس عربيًا تدخله يُقرأ بالعربي.
   */
  function translateAvailable(w) {
    return Boolean(w?._chapters?.some(isForeignRow)) && readTranslateSettings().enabled && supports('translation');
  }

  function renderTranslateToggle(w) {
    if (ctx.state.current === w && ctx.currentPage() === 'detail') paintDetailMenu();
  }

  function toggleReadingTranslation(w) {
    const on = !translationOn(String(w.id));
    setTranslation(String(w.id), on);
    renderTranslateToggle(w);
    toast(on ? 'الترجمة أثناء القراءة شغّالة لهذا العمل' : 'الترجمة أثناء القراءة مقفلة: الفصول الأجنبية تُعرض كما هي');
  }

  return { lookIs, mountDetail, openLocalManga, paintStats, refreshDetailMeta, renderDetail, renderTranslateToggle, statusOf, toggleReadingTranslation, translateAvailable };
}
