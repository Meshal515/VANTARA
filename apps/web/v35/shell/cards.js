// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { awayFrom, whenSeen } from '../arrival.js';
import { glyph } from '../icons.js';
import { available, describe } from '../works.js';
import { normalizeTitle } from '../../lib/catalog.js';
import { _inflightCovers, announceCover, betterCovers, cachedCover, coverCandidates, coverPreview, coverSources, forgetCover, knownCover, nativeCover, rememberCover } from '../covers.js';
import { fetchAnimeDetail } from '../../lib/anime-meta.js';
import { fetchMangaDexIdentity, fetchMangaMatches } from '../../lib/manga-meta.js';
import { noteVerdicts } from '../../lib/manga-verdict.js';
import { artRatio, isLocalArt, isOfficialArt } from '../../lib/art.js';
import { coverRank } from '../../lib/manga-cover.js';
import { kitsuArt } from '../../lib/kitsu-art.js';
import { blockKey } from '../../lib/adult-filter.js';
import { isRemovedAny, removeWorkEverywhere, tagWork } from '../../lib/removed-works.js';
import { openSure } from '../sure.js';
import { settled } from '../motion-system.js';
import { onLongPress } from '../social-kit.js';
import { markCard, takesPress } from '../card-life.js';
import { releaseNote, wideCards } from '../plural.js';
import { reconcileCardNodes } from '../card-reconcile.js';
import { imageLoadingNode, imageFallbackNode } from '../image-loading.js';
import { ambiguousNames, learnAliases, learnAliasesOf, noteAmbiguousNames, noteOfficialIds, officialIdMap } from '../../lib/manga-alias-store.js';
import { agoAr } from '../updates-view.js';

export function createCards(ctx) {
  const { addSource, descriptorOf, el, genreAr, iAmOwner, inCollection, initialOf, libraryEntry, mountImage, openWork, playableSources, rememberWork, sheetItem, sync, titleOf, toast } = ctx;
  // live: DEX_RETRY_MS, art, closeSheet, dexTried, nearObserver, openSheet, root

  // ───────────────────────── الصور والبطاقات ─────────────────────────

  const isFramedCoverHost = (node) => Boolean(
    node?.classList && (
      node.classList.contains('poster')
      || node.classList.contains('up-art')
      || node.classList.contains('mg-src__cover')
      || node.classList.contains('uv-art')
      || node.classList.contains('uv-rv-art')
      || node.classList.contains('uv-door-cv')
      || node.classList.contains('ul-art')
      || node.classList.contains('ul-recent-art')
      || node.classList.contains('us-art')
      || node.classList.contains('mw-cover')
    ),
  );

  function fallbackArt(container, label) {
    const fill = isFramedCoverHost(container);
    container.replaceChildren(imageFallbackNode(initialOf(label), document, { fill, title: fill ? label : '' }));
  }

  /**
   * الصورة بعد تحميلها فقط، ومكانها هيكلٌ لامع حتى ذلك. التسابق محروس
   * بعلامة: البطاقة المعاد استعمالها لا تعرض صورة طلبٍ قديم.
   *
   * الترتيب: الملف المحفوظ على الجهاز (فوري وبلا شبكة)، ثم المحرّك بترويسات
   * المصدر (ويُحفظ)، ثم الرابط مباشرة، لكل غلاف من أغلفة نسخ العمل. والحرف
   * الأول لا يظهر إلا إن فشل كل ذلك.
   */
  const nearWaiters = new Map();

  // ‹2› stateful statements in between stay in shell.js
  /**
   * عقد نُزعت من الصفحة قبل أن تقترب (قائمة أُعيد رسمها) لا تبقى منتظرة ولا مراقبة (#311 D-016): تُكنس حين
   * تكبر الخريطة، فتبقى محدودة بما في الصفحة فعلًا.
   */
  // البطاقة تطلب غلافها قبل إلحاقها بالقائمة (updates-view وinsights): كنسها في اللحظة نفسها كان يحذف بطاقات الدفعة
  // التي لم تُلحق بعد، فيبقى هيكلها فارغًا للأبد حتى تخرج وترجع (ST1، وصور المالك 16 نوفمبر). يُكنس فقط ما بقي
  // منزوعًا بعد مهلة: المنزوعة فعلًا من قائمة أُعيد رسمها، لا المبنية الآن.
  const registeredAt = new WeakMap();

  const DETACHED_GRACE_MS = 10_000;

  // مرة كل ثانيتين لكل خريطة: قائمة من 800 بطاقة تنتظر كانت تُمر كلها مع كل بطاقة تُضاف (ثلاثمئة ألف مرور في رسم واحد)
  const sweptAt = new WeakMap();
  const sweepDetached = (map, release) => {
    const now = Date.now();
    if (map.size < 120 || now - (sweptAt.get(map) ?? 0) < 2_000) return;
    sweptAt.set(map, now);
    for (const node of [...map.keys()]) {
      if (node.isConnected || now - (registeredAt.get(node) ?? 0) < DETACHED_GRACE_MS) continue;
      map.delete(node); release?.(node);
    }
  };

  function nearViewport(node) {
    if (!ctx.nearObserver) return Promise.resolve();
    return new Promise((resolve) => {
      nearWaiters.get(node)?.();
      sweepDetached(nearWaiters, (n) => ctx.nearObserver.unobserve(n));
      registeredAt.set(node, Date.now());
      nearWaiters.set(node, resolve);
      ctx.nearObserver.observe(node);
    });
  }

  // ‹3› stateful statements in between stay in shell.js
  const failedCanonical = new Map();

  let artActive = 0;

  const artWaiting = [];

  /** مرشحو غلاف عمل: غلاف الخادم الثابت، ثم غلاف البطاقة، ثم أغلفة نسخه من المصادر (لا البنر). */
  function artSources(work) {
    const id = String(work?.id ?? '');
    const row = id ? sync.rows('works', (x) => x.series_ref === id)[0] ?? null : null;
    // غلاف الخادم يُطلب بمصدره المسجّل في صفّ `works` (لا بأول نسخة محلية: قد تكون مصدرًا آخر فيُرفض الطلب)
    return coverSources(work, { canonical: row?.cover_url ?? null, canonicalSource: row?.source_id ?? null, known: knownCover(id) });
  }

  /**
   * لكل غلاف مرشّحان يتسابقان: الرابط الأصلي، وجلب المحرّك بترويسات مصدره. كان الجلب الذي تأخر عن 3.5 ث يُستبدل بالرابط الخام (يرفضه المصدر) فيضيع
   * نجاحه المتأخر؛ الآن ينتظره القرار حتى ميزانيته. القرار بالرابط الأصلي، والملف المحلي كاش يُقرأ بـcachedCover (CV1).
   */
  const racers = (covers) => covers.flatMap((c) => [
    ...(c.sourceId ? [{ url: nativeCover(c.url, c.sourceId, { timeoutMs: 10_000 }), origin: c.url, sid: c.sourceId, rank: coverRank(c.sourceId) }] : []),
    { url: c.url, origin: null, sid: c.sourceId, rank: coverRank(c.sourceId) },
  ]);

  /**
   * عمل غلافه محسوم وعُرفت له نسخة عند مصدر أغلفته أجمل: يُجلب في الخلفية، عملًا بعد عمل، والشاشة بلا أغلفة تنتظر، ويُلبس من فتحة التطبيق التالية
   * (lib/art.js: adopt). المعروض لا يتغير.
   */
  const finerAsked = new Set();
  let finerChain = Promise.resolve();
  function findFinerCover(work) {
    const id = String(work?.id ?? '');
    if (!id || finerAsked.has(id) || !work?._work?.editions?.length || !betterCovers(work, ctx.art.get(id)).length) return Promise.resolve();
    finerAsked.add(id);
    finerChain = finerChain.then(async () => {
      for (let i = 0; i < 40 && (artActive || _inflightCovers() || document.visibilityState === 'hidden'); i += 1) await new Promise((done) => setTimeout(done, 1500));
      const list = betterCovers(work, ctx.art.get(id));
      if (list.length) await ctx.art.decide(id, { sources: racers(list), later: true, deadlineMs: 12_000 });
    }).catch(() => {});
    return finerChain;
  }

  /**
   * يحسم فن العمل مرة (ثلاثة أعمال في آنٍ على الأكثر). أغلفة المصادر بمحرّكها وترويساتها إن أمكن (ملف محفوظ
   * على الجهاز)، والرسمي من AniList للمانجا بطلب التقييم نفسه (ثمانية عناوين في استعلام).
   */
  function decideArt(work) {
    const id = String(work?.id ?? '');
    if (!id) return Promise.resolve(null);
    const known = ctx.art.get(id), cands = artSources(work), own = cands.filter((c) => !isOfficialArt(c.url));
    if (known?.w) return Promise.resolve(known);
    return new Promise((resolve) => {
      const run = async () => {
        artActive += 1;
        try {
          // سياسة أغلفة المانجا (Section 03): أغلفة المصادر الأصلية أولًا (مصدرين على الأكثر بلا ضغط على مصدر واحد)،
          // وAniList/Kitsu احتياطي كسول يُطلب فقط عند فشل المصادر أو عدم توفر أغلفة لديها
          const title = work?._work?.title || work?.title?.english || titleOf(work);
          const mine = cands.find((c) => isOfficialArt(c.url))?.url ?? null;
          const official = mine ? async () => ({ cover: mine, banner: null }) : id.startsWith('ext:') && title ? () => artFor(title).then(async (a) => {
            if (!a?.id) return a;
            const more = await Promise.race([kitsuArt(a.id), new Promise((r) => setTimeout(() => r(null), 1200))]);
            return more ? { ...a, more: [{ cover: more.cover?.url ?? null, banner: more.banner?.url ?? null }] } : a;
          }) : null;
          const sources = racers(own);
          const wideHint = work?.wideBanner || (work?.bannerImage && work.bannerImage !== work.coverImage?.large ? work.bannerImage : null);
          resolve(await ctx.art.decide(id, { official, sources, wideHint }));
        } catch { resolve(null); } finally {
          artActive -= 1;
          artWaiting.shift()?.();
        }
      };
      // ثمانية أعمال تُحسم في آنٍ: الشبكة تحمّل 30 غلافًا بالتوازي في ربع ثانية، وثلاثة فقط كانت تجعل قائمة من
      // ثلاثين تنتظر عشر جولات متتالية
      // 16 لا 8: كل حسم ينتظر الرسمي حتى 6 ث، وطلب AniList يجمع 20 عنوانًا، فثمانية كانت تجعل شاشة من ثلاثين غلافًا
      // تنتظر أربع جولات متتالية (حتى 24 ثانية في «آخر التحديثات»، بلاغ المالك 16 نوفمبر)
      if (artActive < 16) void run();
      else artWaiting.push(run);
    });
  }

  /** يرسم الغلاف المحسوم في حاويته بنسبته الحقيقية. `fade` لظهوره الأول فوق هيكله (لا تبديل لما ظهر). */
  function paintDecided(container, work, d, { position = null, fade = false, onFail = null } = {}) {
    // نسبة الغلاف المتغيرة لصفحة العمل وحدها (.mw-cover)؛ بطاقات القوائم والشبكات تبقى مقفولة 2:3 بلا قفز أثناء السكرول
    if (container?.classList?.contains('mw-cover')) {
      const ratio = artRatio(d);
      if (ratio) container.style.setProperty('--art-ratio', ratio);
    }
    const src = cachedCover(d.cover) ?? d.cover;
    const current = container.querySelector(':scope > img');
    if (current?.getAttribute('src') === src && current.complete && current.naturalWidth > 0) return d.cover;
    const isCardCover = isFramedCoverHost(container) && !container.classList.contains('mw-cover');
    const img = new Image();
    img.alt = '';
    img.decoding = (fade || isCardCover) ? 'async' : 'sync';
    if (fade || isCardCover) img.classList.add('img-fade');
    if (position) img.style.objectPosition = position;
    const revealImg = () => {
      if (!isCardCover) return;
      const done = () => whenSeen(img, () => img.classList.add('loaded'));
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(done));
      } else {
        done();
      }
    };
    // CV1/CV3: فشل الملف المحلي (قلّمه المحرّك) ← إعادة الجلب عبر nativeCover ثم الرابط الأصلي.
    let retriedNative = false;
    img.onerror = () => {
      if (img.getAttribute('src') !== d.cover && !isLocalArt(d.cover)) {
        forgetCover(d.cover);
        const sid = d.sid ?? work?._coverSource ?? work?._work?.editions?.[0]?.sourceId ?? null;
        if (!retriedNative && sid) {
          retriedNative = true;
          void nativeCover(d.cover, sid, { timeoutMs: 4000 }).then((fresh) => {
            if (img.isConnected) img.src = fresh || d.cover;
          });
          return;
        }
        img.src = d.cover;
        return;
      }
      ctx.art.failed(String(work?.id ?? ''));
      onFail?.();
    };
    img.onload = () => {
      ctx.art.shown(String(work?.id ?? ''));
      revealImg();
    };
    img.src = src;
    if (isCardCover) settled(img);
    container.replaceChildren(img);
    if (img.complete && img.naturalWidth > 0) revealImg();
    return d.cover;
  }

  const idOf = (work) => String(work?.id ?? '');

  const animePosters = new Map();

  /** ملصق أنمي بمعرّف AniList، مرة لكل أنمي في الجلسة. */
  function animePoster(id) {
    if (!animePosters.has(id)) {
      // الفشل لا يُحفظ (#311 D-009): كان null يبقى طول الجلسة فلا يظهر ملصق ذلك الأنمي أبدًا
      animePosters.set(id, fetchAnimeDetail(id).then((m) => m?.poster ?? m?.posterSmall ?? null).catch(() => null)
        .then((url) => { if (!url) animePosters.delete(id); return url; }));
    }
    return animePosters.get(id);
  }

  // ‹4› stateful statements in between stay in shell.js
  /**
   * المسار الاحتياطي حين لا يُحسم فن (كل الروابط فشلت، أو أنمي/سينما من السجل بلا ملصق): ملف محفوظ، ثم محرّك
   * المصدر، ثم الرابط، ثم الحرف الأول وطلب التفاصيل في الخلفية. لا يحسم قرارًا ولا يتقدم على قرار.
   */
  async function mountLegacy(container, work, opts, token, canonical) {
    const fill = isFramedCoverHost(container);
    // `late`: غلافٌ ثقيل (ميغابايتان على شبكة جوال) تجاوز المهلة لا يُرمى: يكمل
    // تحميله ويحلّ محل الحرف أو المعاينة حين يصل
    const tryUrl = (url, timeoutMs, late = null) =>
      new Promise((resolve) => {
        const img = new Image();
        let finished = false;
        const done = (ok) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          resolve(ok ? img : null);
        };
        const timer = setTimeout(() => done(false), timeoutMs);
        img.alt = '';
        img.decoding = 'async';
        img.onload = () => {
          if (!finished) return done(true);
          if (late && container.dataset.imageToken === token) late(img);
        };
        img.onerror = () => done(false);
        img.src = url;
      });
    const show = (img, url, remote = url, sourceId = null) => {
      if (id.startsWith('ext:') && canonical && remote !== canonical && failedCanonical.get(id) === canonical) {
        sync.enqueue('work.cover.repair', { seriesRef: id, expectedCover: canonical, coverUrl: remote, sourceId });
      }
      if (opts.position) img.style.objectPosition = opts.position;
      const isCardCover = fill && !container.classList.contains('mw-cover');
      if (isCardCover) img.classList.add('img-fade');
      container.replaceChildren(img);
      if (isCardCover) {
        const done = () => whenSeen(img, () => img.classList.add('loaded'));
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => requestAnimationFrame(done));
        } else {
          done();
        }
      }
      // بطاقات أخرى للعمل نفسه بقيت بحرفه (فشلت قبل أن يُعرف): تأخذه الآن
      for (const [other, waiting] of waitingCovers) {
        if (other === container || String(waiting.id) !== id) continue;
        waitingCovers.delete(other);
        if (other.isConnected) void mountImage(other, waiting);
      }
      return url;
    };
    // الغلاف المعروف لهذا العمل أولًا (من أي شاشة عرفته)، ثم وصف الخادم، ثم القائمة
    const id = String(work?.id ?? '');
    const serverCover = id ? sync.rows('works', (x) => x.series_ref === id)[0]?.cover_url : null;
    const seen = new Set();
    const candidates = [
      ...[serverCover, knownCover(id)].filter(Boolean).map((url) => ({ url, sourceId: work?._work?.editions?.find((e) => e.manga?.thumbnailUrl === url)?.sourceId ?? sync.rows('works', (x) => x.series_ref === id)[0]?.source_id ?? work?._work?.editions?.[0]?.sourceId ?? null })),
      ...coverCandidates(work),
    ].filter((c) => !seen.has(c.url) && seen.add(c.url));
    // أنمي من المجلس أو الحضور بلا غلاف محفوظ: ملصقه من AniList
    if (!candidates.length && id.startsWith('anime:')) {
      const poster = await animePoster(id.slice('anime:'.length));
      if (container.dataset.imageToken !== token) return null;
      if (poster) candidates.push({ url: poster, sourceId: null });
    }
    // المحفوظ أولًا وبلا هيكل لامع: الغلاف الذي رأيته أمس يظهر كما هو
    for (const { url, sourceId } of candidates) {
      const local = cachedCover(url);
      if (!local) continue;
      const img = await tryUrl(local, 2500);
      if (container.dataset.imageToken !== token) return null;
      if (img) {
        rememberCover(id, url);
        return show(img, local, url, sourceId);
      }
      forgetCover(url);
    }
    container.replaceChildren(imageLoadingNode(document, { fill }));
    // ما لم يُحفظ بعد يُجلب حين يقترب من الشاشة: الظاهر أولًا، والشبكة لا
    // تنشغل بستين غلافًا في آخر الصفحة قبل الذي أمامك
    await nearViewport(container);
    if (container.dataset.imageToken !== token) return null;
    // مصدرٌ يعرض مصغّرًا خفيفًا لغلافه الكبير: يظهر فورًا والكبير يحلّ محله
    let previewShown = false;
    const preview = candidates.map((c) => coverPreview(c.url)).find(Boolean);
    // صفحة العمل (`final`): لا معاينة صغيرة يحلّ محلها الكبير أمام العين؛ الهيكل حتى يصل النهائي
    if (preview && !opts.final) {
      const small = await tryUrl(preview, 3000);
      if (container.dataset.imageToken !== token) return null;
      if (small) {
        if (opts.position) small.style.objectPosition = opts.position;
        container.replaceChildren(small);
        previewShown = true;
      }
    }
    for (const { url, sourceId } of candidates) {
      const saved = await nativeCover(url, sourceId);
      if (container.dataset.imageToken !== token) return null;
      const late = (img) => {
        if (opts.final) img.classList.add('img-fade');
        rememberCover(id, url);
        show(img, img.src, url, sourceId);
      };
      const img = (saved && (await tryUrl(saved, 4000))) || (await tryUrl(url, 4500, late));
      if (container.dataset.imageToken !== token) return null;
      if (img) {
        // من الشبكة: يظهر بتلاشٍ واحد فوق الهيكل (المحفوظ والمعروف يظهران فورًا بلا حركة)
        if (opts.final) img.classList.add('img-fade');
        rememberCover(id, url);
        return show(img, img.src, url, sourceId);
      }
      if (url === canonical) failedCanonical.set(id, canonical);
    }
    if (container.dataset.imageToken !== token) return null;
    // كل نسخ العمل فشلت: الغلاف الرسمي بالاسم (AniList ثم Kitsu برقمه) قبل الحرف (بلاغ المالك 16 نوفمبر: «المصدر
    // عنده غلاف، وخلّ مصادر احتياطية كثيرة»). الحرف آخر شيء، والمحاولات الخلفية تكمل بعده.
    if (!id.startsWith('anime:') && !id.startsWith('cinema:')) {
      const official = await officialCover(work);
      if (container.dataset.imageToken !== token) return null;
      const img = official && !seen.has(official) ? await tryUrl(official, 5000) : null;
      if (container.dataset.imageToken !== token) return null;
      if (img) {
        if (opts.final) img.classList.add('img-fade');
        rememberCover(id, official);
        return show(img, official, official, null);
      }
    }
    if (!previewShown) fallbackArt(container, titleOf(work));
    // لا فراغ دائم: الغلاف يُطلب من تفاصيل العمل في الخلفية، والبطاقة تُعاد حين يصل
    waitCover(container, work);
    resolveCoverLater(work);
    retryCoverLater(container, work, token);
    return null;
  }

  /**
   * لم يصل أي غلاف (طلب المالك 16 نوفمبر): مهلة الغلاف الواحد (6 ث في المحرّك) لا تنهي البحث. المرشحون كلهم يُعاد
   * تجريبهم في الخلفية بعد COVER_RETRY_MS، ما دامت البطاقة نفسها في الصفحة وما زالت بحرفها، والأول الذي يصل يثبت
   * (قاعدة «أول غلاف يفوز»). محدود لكل عمل في الجلسة فلا يُستنزف موقع رافض.
   */
  const coverRetries = new Map();

  /** مواعيد إعادة تجريب غلاف لم يصل: بعد 15 ثانية، ثم دقيقة، ثم 5 دقائق. */
  const COVER_RETRY_MS = [15_000, 60_000, 300_000];

  function retryCoverLater(container, work, token) {
    const id = idOf(work);
    if (!id) return;
    const n = coverRetries.get(id) ?? 0;
    if (n >= COVER_RETRY_MS.length) return;
    coverRetries.set(id, n + 1);
    setTimeout(() => {
      if (!container.isConnected || container.dataset.imageToken !== token || container.querySelector(':scope > img')) return;
      void mountImage(container, work);
    }, COVER_RETRY_MS[n]);
  }

  /** الغلاف الرسمي بعنوان العمل: AniList، ثم Kitsu برقم AniList نفسه. null إن لم يُعرف خلال 6 ثوانٍ. */
  async function officialCover(work) {
    const title = work?._work?.title || work?.title?.english || titleOf(work);
    if (!title) return null;
    const timeout = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
    const a = await Promise.race([artFor(title), timeout(6000)]).catch(() => null);
    if (a?.cover) return a.cover;
    if (!a?.id) return null;
    const k = await Promise.race([kitsuArt(a.id), timeout(3000)]).catch(() => null);
    return k?.cover?.url ?? null;
  }

  /** بطاقات بلا غلاف تنتظر معرفته. محدودة: المنزوعة تُكنس حين تُضاف غيرها (#311 D-006). */
  const waitingCovers = new Map();

  const waitCover = (container, work) => { sweepDetached(waitingCovers); registeredAt.set(container, Date.now()); waitingCovers.set(container, work); };

  // ‹5› stateful statements in between stay in shell.js
  const coverTried = new Map();

  let coverActive = 0;

  const coverWaiting = [];

  /** تفاصيل العمل من أوثق نسخة تحمل غلافه غالبًا. مرتين في آنٍ، ومرة لكل عمل كل عشر دقائق. */
  function resolveCoverLater(work) {
    const id = String(work?.id ?? '');
    if (!id || !id.startsWith('ext:') || !available()) return;
    if (Date.now() - (coverTried.get(id) ?? 0) < 10 * 60_000) return;
    coverTried.set(id, Date.now());
    const run = async () => {
      coverActive += 1;
      try {
        const full = await describe(work);
        const url = full?._work?.thumbnailUrl || full?.coverImage?.large || null;
        if (url) {
          rememberWork({ ...full, _work: { ...full._work, thumbnailUrl: url } });
          announceCover(id, url);
          for (const [container, waiting] of waitingCovers) {
            if (String(waiting.id) === id && container.isConnected) { waitingCovers.delete(container); void mountImage(container, { ...full, id }); }
          }
        }
      } catch {
        // المصدر ما ردّ: يُعاد بعد عشر دقائق عند أول ظهور للبطاقة
      } finally {
        coverActive -= 1;
        coverWaiting.shift()?.();
      }
    };
    if (coverActive < 2) void run();
    else coverWaiting.push(run);
  }

  const ratingPromises = new Map();

  const ratingQueue = [];

  let ratingTimer = null;

  // التقييم والفن الرسمي من طلب AniList نفسه (ثمانية عناوين في استعلام): artFor لا يكلّف طلبًا إضافيًا
  const artPromises = new Map();

  const MAX_MATCH_CACHE = 2000;

  function matchFor(title) {
    if (!ratingPromises.has(title)) {
      if (ratingPromises.size >= MAX_MATCH_CACHE) {
        const oldest = ratingPromises.keys().next().value;
        if (oldest !== undefined) {
          ratingPromises.delete(oldest);
          artPromises.delete(oldest);
        }
      }
      let resolveArtOf;
      artPromises.set(title, new Promise((r) => { resolveArtOf = r; }));
      ratingPromises.set(title, new Promise((resolve) => {
        ratingQueue.push({ title, resolve, resolveArt: resolveArtOf });
        ratingTimer ??= setTimeout(flushRatings, 50);
      }));
    }
  }

  function ratingFor(title) {
    if (typeof title !== 'string' || !title.trim()) return Promise.resolve(null);
    matchFor(title);
    return ratingPromises.get(title);
  }

  function artFor(title) {
    if (typeof title !== 'string' || !title.trim()) return Promise.resolve(null);
    matchFor(title);
    return artPromises.get(title);
  }

  /**
   * تغطية المرساة (مهمة التكرار، 22 نوفمبر): كانت هوية AniList تُتعلَّم لعنوان البطاقة وحده، فنسخها بأسماء أخرى (روماجي،
   * عربي) تبقى بلا رقم ولا تجتمع في القوائم التالية. أسماء نسخ البطاقة الظاهرة تدخل الدفعة نفسها (20 عنوانًا للطلب)،
   * إلا ما عُرف رقمه أو غموضه من قبل، وأربعة على الأكثر للبطاقة.
   */
  function learnEditionIdentities(work) {
    const known = officialIdMap();
    const shared = ambiguousNames();
    const titles = [...new Set((work?._work?.editions ?? []).map((e) => e?.manga?.title).filter((t) => typeof t === 'string' && t.trim()))];
    let queued = 0;
    for (const title of titles) {
      const key = normalizeTitle(title);
      if (!key || known.has(key) || shared.has(key) || ratingPromises.has(title)) continue;
      // الاسم العربي لا يعرفه AniList: هويته من MangaDex (links.al) بطابور هادئ
      if (/[؀-ۿ]/.test(title)) { queueDexIdentity(title, key); continue; }
      matchFor(title);
      if (++queued >= 4) break;
    }
  }

  // MangaDex: حدّه خمسة طلبات في الثانية للجميع. طلب كل 400ms، والاسم يُسأل مرة كل أسبوعين على الجهاز
  const DEX_TRIED_KEY = 'vantara.mangadex.arabicIdentity.v1';

  // ‹6› stateful statements in between stay in shell.js
  const dexQueue = new Map();

  let dexRunning = false;

  function queueDexIdentity(title, key) {
    if (dexQueue.has(key) || Date.now() - (ctx.dexTried[key] ?? 0) < ctx.DEX_RETRY_MS || dexQueue.size >= 40) return;
    dexQueue.set(key, title);
    void runDexIdentity();
  }

  async function runDexIdentity() {
    if (dexRunning) return;
    dexRunning = true;
    try {
      for (const [key, title] of dexQueue) {
        dexQueue.delete(key);
        const identity = await fetchMangaDexIdentity(title).catch(() => null);
        ctx.dexTried[key] = Date.now();
        if (identity) { noteOfficialIds([[key, identity.id]]); learnAliases(key, identity.names); }
        try { localStorage.setItem(DEX_TRIED_KEY, JSON.stringify(Object.fromEntries(Object.entries(ctx.dexTried).slice(-3000)))); } catch { /* تخزين ممتلئ */ }
        await new Promise((r) => setTimeout(r, 400));
      }
    } finally {
      dexRunning = false;
    }
  }

  // مطابقة AniList (التقييم والغلاف والبنر الرسمي) لكل ما ظهر من أعمال في طلب واحد: 20 عنوانًا في الطلب وطلبان في
  // آنٍ على الأكثر، بلا انتظار بين الدفعات. القياس الحي: 30 عنوانًا بطلب واحد 170ms، وبدفعات 8 ينتظر بينها 750ms
  // كانت 2.7 ثانية، فتنتظر أغلفة القائمة كلها خلفها.
  const MATCH_BATCH = 20;

  let ratingInFlight = 0;

  async function flushRatings() {
    ratingTimer = null;
    if (ratingInFlight >= 2) return;
    const batch = ratingQueue.splice(0, MATCH_BATCH);
    if (!batch.length) return;
    ratingInFlight += 1;
    if (ratingQueue.length) ratingTimer = setTimeout(flushRatings, 0);
    try {
      const matches = await fetchMangaMatches(batch.map((b) => b.title));
      noteVerdicts([...matches].filter(([, m]) => m?.verdict && m.verdict !== 'unknown').map(([title, m]) => [title, m.verdict]));
      batch.forEach(({ title, resolve, resolveArt }) => { resolve(matches.get(title)?.rating ?? null); const m = matches.get(title); resolveArt(m?.art ? { ...m.art, genres: m.genres ?? [] } : null); });
      // الهوية الرسمية المؤكدة تُتعلَّم (ID1، ID2): المعرّف دليل دمج، وأسماء AniList البديلة أسماء للعمل نفسه. تُستعمل في بناء
      // الفهرس التالي لا في البطاقات الظاهرة الآن (لا يتبدل شيء تحت عينك). الحارسان في matchMangaIdentity وفي الدمج نفسه
      const learnedIds = [], learnedNames = [];
      // اسم لأكثر من عمل في AniList: لا يُدمج به بين مصدرين بعد الآن (canonicalIndex: ambiguous)
      const ambiguousKeys = batch.filter(({ title }) => matches.get(title)?.ambiguous).map(({ title }) => normalizeTitle(title)).filter(Boolean);
      if (ambiguousKeys.length) noteAmbiguousNames(ambiguousKeys);
      for (const { title } of batch) {
        const identity = matches.get(title)?.identity;
        if (!identity) continue;
        const key = normalizeTitle(title);
        learnedIds.push([key, identity.id]);
        learnedNames.push([key, identity.names]);
      }
      learnAliasesOf(learnedNames);
      if (learnedIds.length) noteOfficialIds(learnedIds);
    } catch {
      batch.forEach(({ title, resolve, resolveArt }) => { ratingPromises.delete(title); artPromises.delete(title); resolve(null); resolveArt(null); });
    } finally {
      ratingInFlight -= 1;
    }
    if (ratingQueue.length) ratingTimer ??= setTimeout(flushRatings, 0);
  }

  /**
   * «حذف العمل» (المالك وحده): يُحذف من التطبيق كله عند الجميع — الرئيسيات والقوائم والبحث وآخر التحديثات —
   * ولا يُفتح، ويبقى في أرشيف المالك لإعادته. غير المالك لا يرى الخيار ولا يعرف أن عملًا حُذف.
   */
  function deleteWork(work, after = null) {
    if (!iAmOwner()) return;
    const keys = [work._work?.key, ...(work._work?.keys ?? []), String(work.id)].filter(Boolean);
    const cover = work.coverUrl ?? work.cover ?? work._work?.thumbnailUrl ?? null;
    askDeleteForAll({
      ref: String(work.id), title: titleOf(work), cover, row: () => descriptorOf(work), after,
      remove: () => {
        if (!removeWorkEverywhere(sync, { key: String(work.id), kind: 'manga', keys, title: titleOf(work), cover })) return false;
        for (const node of ctx.root.querySelectorAll('.work-card')) if (node._work && (String(node._work.id) === String(work.id) || keys.includes(node._work._work?.key))) node.remove();
        return true;
      },
    });
  }
  /**
   * الحذف من الخادم عن كل الأعضاء: يُشرح ويُؤكد في كل طريق إليه (البطاقة وصفحة العمل، والأقسام الثلاثة)، ومعه ما يقصده أكثر الناس:
   * إزالته من مكتبته هو. كان يقع بضغطة واحدة (المالك، 31 ديسمبر 2026).
   */
  function askDeleteForAll({ ref, title, cover, remove, after = null }) {
    if (!iAmOwner()) return;
    const mine = Boolean(libraryEntry(ref)?.row);
    openSure({
      openSheet: ctx.openSheet, closeSheet: ctx.closeSheet, el,
      title: 'تحذفه من الخادم للجميع؟', about: title, cover: (box) => ctx.mountCover(box, { ref, title, cover }),
      lines: ['يختفي عن كل الأعضاء: الرئيسية والبحث والمكتبات وآخر التحديثات، ولا يُفتح.', 'تستطيع إرجاعه من الإعدادات ← الخادم ← أعمال محذوفة.'],
      instead: mine ? { label: 'أزله من مكتبتي فقط', run: () => { sync.enqueue('library.remove', { seriesRef: ref }); toast('أُزيل من مكتبتك'); } } : null,
      yes: 'احذفه للجميع',
      run: () => { if (!remove()) return toast('تعذّر حذف العمل. جرّب بعد لحظة'); toast('حُذف من الخادم. تجده في الإعدادات ← الخادم ← أعمال محذوفة'); after?.(); },
    });
  }

  function openCardActions(work) {
    const ref = String(work.id);
    ctx.openSheet((body) => {
      const title = el('h3', null, titleOf(work));
      title.dir = 'auto';
      body.append(title);
      body.append(
        // ما أضفته تزيله من مكانه: كان الضغط يقول «العمل في مكتبتك» ولا طريق لإزالته هنا
        sheetItem('library', libraryEntry(ref)?.row ? 'في «أتابعها» — أزله منها' : 'أضف إلى «أتابعها»', () => {
          ctx.closeSheet();
          const had = Boolean(libraryEntry(ref)?.row);
          if (had) sync.enqueue('library.remove', { seriesRef: ref }); else sync.enqueue('library.add', descriptorOf(work));
          toast(had ? 'أُزيل من «أتابعها»' : 'أُضيف إلى «أتابعها»');
        }, { pressed: !!libraryEntry(ref)?.row }),
        sheetItem('clock', inCollection('read_later', ref) ? 'في «لاحقًا» — أزله منها' : 'اقرأه لاحقًا', () => {
          ctx.closeSheet();
          const had = inCollection('read_later', ref);
          sync.enqueue('readLater.set', { ...descriptorOf(work), member: !had });
          toast(had ? 'أُزيل من «لاحقًا»' : 'أُضيف إلى «لاحقًا»');
        }, { pressed: inCollection('read_later', ref) }),
        ...(ctx.inHistory(ref) ? [sheetItem('trash', 'احذف من آخر المشاهدات', () => { ctx.closeSheet(); ctx.forgetWork(ref); })] : []),
        ...(iAmOwner() ? [sheetItem('trash', 'احذفه من الخادم للجميع…', () => {
          ctx.closeSheet();
          deleteWork(work);
        }, { danger: true })] : []),
      );
    }, { tone: 'manga' });
  }

  /**
   * بطاقة حُجبت بعد ظهورها (AF2): تُخفى في مكانها بـvisibility ولا تُزال، فلا تقفز الشبكة تحت الإصبع؛ وتختفي فعلًا
   * في الرسم التالي للقائمة لأن مفتاحها محجوب. inert يُخرجها من اللمس والتركيز وقارئ الشاشة.
   */
  function hideBlockedCard(a) {
    a.dataset.blocked = '';
    a.inert = true;
    a.setAttribute('aria-hidden', 'true');
    a.onclick = null;
  }

  function card(work, { meta } = {}) {
    const a = el('article', 'work-card');
    // محذوف من التطبيق: لا بطاقة في أي قائمة (المكتبة والسجل لا يمران من فلتر البحث)
    if (isRemovedAny([String(work?.id ?? ''), work?._work?.key, ...(work?._work?.keys ?? [])].filter(Boolean))) { a.hidden = true; a.style.display = 'none'; return a; }
    a.dataset.workId = String(work.id);
    tagWork(a, String(work.id), work?._work?.key, work?._work?.keys ?? []);
    a._work = work;
    markCard(a, String(work.id));
    a.tabIndex = 0;
    a.setAttribute('role', 'link');
    a.setAttribute('aria-label', `${titleOf(work)}، اضغط مطولًا لخيارات المكتبة`);
    // الغلاف غلافٌ فقط؛ التقييم تحت العنوان، والفصول في صفحة العمل.
    const frame = el('div', 'work-card-frame');
    const p = el('div', 'poster');
    const score = el('span', 'work-score');
    score.hidden = true;
    frame.append(p);
    const t = el('div', 'work-title', titleOf(work));
    t.dir = 'auto';
    const m = el('div', 'work-meta');
    setMeta(m, meta ?? latestLabel(work));
    const facts = el('div', 'work-facts');
    facts.append(score);
    // عمل بلا نسخة عربية: وسم لغته بصدق («إنجليزي»، «ياباني»…)؛ العربي بلا وسم (قرار المالك، 16 نوفمبر)
    if (work.foreignLang) facts.append(el('span', 'work-lang', work.foreignLang));
    void mountImage(p, work);
    // «يقرأها أصدقاؤك»: وجوههم على حافة الغلاف
    if (work._faces?.length) {
      const faces = el('div', 'work-faces');
      faces.setAttribute('aria-hidden', 'true');
      faces.append(...work._faces.map((person) => ctx.avatarNode(person, 28)));
      frame.append(faces);
    }
    a.append(frame, t, m, facts);
    if (work._viewAt) {
      // «تابع القراءة»: كتاب مفتوح في طرف البطاقة (المانجا قراءة لا تشغيل)
      const go = el('span', 'work-go');
      go.setAttribute('aria-hidden', 'true');
      go.innerHTML = glyph('book', { size: 18, filled: true });
      a.append(el('div', 'work-when', `آخر قراءة ${agoAr(work._viewAt)}`), go);
    }
    onLongPress(a, () => { if (!takesPress(a)) openCardActions(a._work); });
    void nearViewport(a).then(async () => {
      if (!a.isConnected) return;
      learnEditionIdentities(work);
      void ratingFor(work._work?.title || work.title?.english || titleOf(work)).then((rated) => {
        if (!a.isConnected || !rated) return;
        // AniList يعرف العمل للكبار (هنتاي، إيتشي…): يُحجب ويختفي من هنا ومن كل قائمة بعدها
        if (rated.adult) { for (const k of [work._work?.key, ...(work._work?.keys ?? [])]) blockKey(k); hideBlockedCard(a); return; }
        // غلافه أو رسمه مثير: يختفي من القوائم، ويبقى في مكتبة من أضافه
        if (rated.suggestive) { if (!libraryEntry(String(work.id))) hideBlockedCard(a); return; }
        whenSeen(a, () => {
          score.innerHTML = `${glyph('star', { size: 11, filled: true })}<b>${rated.score.toFixed(1)}</b>`;
          score.title = `تقييم AniList: ${rated.score.toFixed(1)} من 10`;
          score.setAttribute('aria-label', score.title);
          score.hidden = false;
        });
      });
    });
    a.onclick = () => void openWork(a._work);
    a.onkeydown = (e) => {
      if (e.key === 'Enter' && e.target === a) void openWork(a._work);
      if ((e.key === ' ' || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && e.target === a) {
        e.preventDefault();
        openCardActions(a._work);
      }
    };
    return a;
  }

  /** «الفصل 401 · قبل ساعتين»: الوقت من ذاكرة VANTARA حين يكون الحدث منها. */
  function latestLabel(work) {
    const recent = work._latestChapter;
    if (!recent) return work._viewLabel ?? (work.genres || []).slice(0, 2).map(genreAr).join('، ');
    const n = Number(recent.chapterNumber);
    const label = Number.isFinite(n) && n >= 0 ? `الفصل ${n}` : String(recent.name ?? '').slice(0, 44);
    // عدة فصول نزلت للعمل: بطاقة واحدة ورقم خفيف بعددها
    const more = work._newCount > 1 && !wideCards() ? ` +${work._newCount - 1}` : '';
    const when = work._updatePublishedAt > 0 ? agoAr(work._updateAt) : `رُصد ${agoAr(work._updateAt)}`;
    return work._updateAt ? `${label}${more} · ${releaseNote(work._newCount, 'chapter', when)}` : label + more;
  }

  /** «الفصل 121 · قبل ساعة»: جزآن، فيصفّهما كل قسم كما صُمّم (سطر واحد أو الفصل يمينًا والوقت يسارًا). */
  function setMeta(node, label) {
    const text = String(label ?? '');
    if (node.dataset.label === text) return;
    node.dataset.label = text;
    const i = text.indexOf(' · ');
    if (i < 0) { node.textContent = text; return; }
    // «الفصل 28»: الرقم وحده عنصر، فيكبر حيث يكون هو الخبر (آخر التحديثات)
    const main = el('span', 'work-meta-main');
    const unit = /^(\S+)\s+(\d.*)$/.exec(text.slice(0, i));
    if (unit) main.append(el('span', 'work-unit', unit[1]), ' ', el('span', 'work-no', unit[2]));
    else main.textContent = text.slice(0, i);
    node.replaceChildren(main, el('span', 'work-meta-when', text.slice(i + 3)));
  }

  function reconcileCards(target, items) {
    reconcileCardNodes(target, items, card, (node, work) => {
      node._work = work;
      const meta = node.querySelector('.work-meta');
      if (meta) setMeta(meta, latestLabel(work));
    });
  }

  const renderStrip = (target, items) => reconcileCards(target, items.slice(0, Number(target.dataset.limit) || 14));

  const renderGrid = (target, items) => { filling.delete(target); reconcileCards(target, items); };
  /**
   * قائمة تكبر والمستخدم يتصفحها: ما رآه وأول شاشتين الآن، والبقية بطاقات قليلة في كل فراغ من الخيط. كانت مئات البطاقات البعيدة تُبنى
   * في مهمة واحدة مع كل مصدر يرد، فيقف التمرير. ومن غادر القائمة لا يُبنى له شيء حتى يرجع.
   */
  const filling = new WeakMap();
  const spare = (fn) => (typeof globalThis.requestIdleCallback === 'function' ? globalThis.requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 16));
  function growGrid(target, items, { now = 30, step = 8 } = {}) {
    const mine = {};
    let n = Math.max(now, [...target.children].filter((x) => x.dataset.workId).length);
    reconcileCards(target, items.slice(0, n));
    if (n >= items.length) return void filling.delete(target);
    filling.set(target, mine);
    let last = target.lastElementChild;
    const more = () => {
      // رُسمت من جديد أو صار مكانها شيء آخر: هذه الدفعة لم تعد لها
      if (filling.get(target) !== mine || target.lastElementChild !== last) return;
      const away = awayFrom(target.closest('.page'));
      if (away) return void away.then(more);
      target.append(...items.slice(n, n + step).map((work) => card(work)));
      last = target.lastElementChild;
      n += step;
      if (n < items.length) spare(more); else filling.delete(target);
    };
    spare(more);
  }

  const skeletonCards = (n) =>
    Array.from({ length: n }, () => {
      const x = el('div', 'work-card');
      x.setAttribute('aria-hidden', 'true');
      x.innerHTML = '<div class="poster"><div class="skeleton"></div></div><span class="skeleton-line"></span><span class="skeleton-line"></span>';
      return x;
    });

  /** حالة فارغة: رمز الموقف لا شعار التطبيق، وجملة تقول ما العمل. */
  function emptyState(target, { icon = 'library', title, text, action, error = false }) {
    const box = el('div', `empty${error ? ' empty--error' : ''}`);
    const inner = el('div');
    inner.innerHTML = `<div class="empty-art">${glyph(icon)}</div>`;
    inner.append(el('h3', null, title));
    if (text) inner.append(el('p', null, text));
    if (action) {
      const b = el('button', 'btn btn-secondary', action.label);
      b.type = 'button';
      if (action.icon) b.insertAdjacentHTML('afterbegin', glyph(action.icon));
      b.onclick = action.run;
      inner.append(b);
    }
    box.append(inner);
    target.replaceChildren(box);
  }

  // ‹7› stateful statements in between stay in shell.js
  /** «أضف مصدرًا لتقرأ»: مكان قائمة فارغة سببها أن الحساب بلا مصادر مانجا، لا عطل مصدر. */
  async function showAddMangaSource(target) {
    if ((await playableSources('manga')) !== 0) return false;
    emptyState(target, {
      icon: 'layers',
      title: 'أضف مصدرًا لتقرأ',
      text: 'الأعمال تظهر من الكتالوج، والقراءة من مصادر تضيفها أنت.',
      action: { label: 'أضف مصدرًا', icon: 'plus', run: addSource },
    });
    return true;
  }

  return { DEX_TRIED_KEY, askDeleteForAll, openCardActions, artFor, card, decideArt, findFinerCover, deleteWork, emptyState, idOf, isFramedCoverHost, mountLegacy, nearViewport, nearWaiters, growGrid, paintDecided, ratingFor, renderGrid, renderStrip, showAddMangaSource, skeletonCards, waitingCovers };
}
