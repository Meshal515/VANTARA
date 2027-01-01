// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { foldStory, toggleStory } from '../story.js';
import { sameFrame, sharpFrame, sharpNow } from '../../lib/same-frame.js';
import { ACTION_ICON } from '../messages/bits.js';
import { episodeCount, normalizeEpisodeRange, resumeEpisode, stillUpgrade } from '../anime-episodes.js';
import { isDurableArtUrl } from '../../lib/art.js';
import { officialArt, officialBackdrops } from '../../lib/official-art.js';
import { glyph, iconButton } from '../icons.js';
import { FORMAT_AR, SEASON_AR, STATUS_AR, relativeAr } from '../../lib/anime-meta.js';
import { pop } from '../motion.js';
import { paintWorkInsights } from '../work-insights.js';
import { sourceLabel } from '../server-sheet.js';
import { episodeStill, episodeTitleOf } from '../../lib/anime-art.js';
import { workStyleOf } from '../appearance.js';
import { holdMenu, releaseMenu } from '../watch-menu.js';
import { bindLookExtras, heroPlan, renderLook } from '../work-looks.js';
import { mountDepth } from '../depth.js';
import { applyLocalMarks } from '../episode-marks.js';
import { workKind, workMenuEntries } from '../work-menu.js';
import { logoImage, logoReady, savedLogo } from '../../lib/work-logos.js';

export function createAnimeWorkPage($ctx) {
  const { MONTHS_AR, account, animeAddonIdentity, bindLongPress, button, controlsFor, deps, el, genreAr, image, inList, isMovie, localWatch, locateWork, minutesLeft, openAnime, openEpisodeMenu, openMarkSheet, openPreviousSheet, pageFor, paintEpisodeHead, paintSources, playEpisode, posterCard, progress, q, rail, renderEpisodes, saveWatch, seriesBackdrop, shareCurrent, signedIn, state, swapWhenReady, tint, toast, toggleList, toggleSeen, unitLabel, withSeasonHint } = $ctx;
  // live: SOURCE_NAMES, openCollection

  // ───────────── صفحة الأنمي ─────────────
  // تُرسم مرة واحدة بهيكلها كاملًا (البطل بارتفاعه، صندوق الشعار، الزر، الأفعال)،
  // ثم يُملأ كل مكان حين يصل ما يخصّه: التفاصيل، الفن، عناوين الحلقات. لا تُعاد
  // الصفحة كلها أبدًا — كانت تومض: الاسم وغلاف فارغ، ثم الغلاف والشعار، ثم تختفي
  // لحظة وتعود. والصور تظهر بعد فكّ ترميزها فقط، تتلاشى إلى مكانها المحجوز.
  //
  // الترتيب من سؤال «ماذا أفعل الآن؟»: الشعار والسطر الهادئ، ثم «تابع الحلقة N»
  // بتقدّمك، ثم الأفعال رموزًا، ثم المصادر سطرًا، فالقصة، فالحلقات (وموعد القادمة
  // في رأسها)، فالشخصيات، فما يشبهه، فالمعلومات.

  const artOf = (m) => (state.art?.id === m?.id ? state.art : null);

  const SOURCE_AR = { ORIGINAL: 'عمل أصلي', MANGA: 'مانجا', LIGHT_NOVEL: 'رواية خفيفة', WEB_NOVEL: 'رواية ويب', NOVEL: 'رواية', VIDEO_GAME: 'لعبة فيديو', VISUAL_NOVEL: 'رواية مرئية', MANHWA: 'مانهوا', ONE_SHOT: 'قصة قصيرة', OTHER: 'أخرى' };

  // ‹2› stateful statements in between stay in anime.js
  /** من أين يكمل زر المشاهدة: الحلقة غير المكتملة الأخيرة، أو التالية لآخر مكتملة. */
  function resumePoint(m) {
    const watch = localWatch()[m.id];
    if (state.local?.ref === `anime:${m.id}`) {
      // زر المشاهدة على الجهاز: أول حلقة محمّلة لم تكتمل، وإلا الأولى
      const isSeen = signedIn() ? (n) => account.isSeen(m.id, n) : (n) => Boolean(watch?.episodes?.[n]?.done);
      const nums = [...state.local.numbers].sort((a, b) => a - b);
      const n = nums.find((x) => !isSeen(x)) ?? nums[0] ?? 1;
      return { episode: n, resume: Number(watch?.episodes?.[n]?.position) > 0 && !isSeen(n), completed: false, replay: false };
    }
    return resumeEpisode({ m, watch, isSeen: signedIn() ? n => account.isSeen(m.id,n) : n => Boolean(watch?.episodes?.[n]?.done) });
  }

  /** موعد بتوقيت مكة بصيغة 12 ساعة: «السبت 6:30 م». */
  const meccaTime = (ts) =>
    new Date(ts).toLocaleString('ar', { timeZone: 'Asia/Riyadh', weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: true, numberingSystem: 'latn' });

  const seenCountOf = (m) => (signedIn() ? account.seenCount(m.id) : Object.values(localWatch()[m.id]?.episodes ?? {}).filter((e) => e?.done).length);

  /** الهيكل الكامل للصفحة بما يُعرف من البطاقة التي لُمست. */
  function buildWork(m, token, { heroNear = false } = {}) {
    closeMenu();
    state.view?.unbind?.();
    const page = q('anime');
    // لون العمل لم يُعرف بعد: سطح محايد، لا لون التمييز الفاتح؛ كان الهيكل يضيء ثم يعتم حين يصل لونه
    page.style.setProperty('--art', 'var(--surface-2)');
    tint(page, m.color);
    const wrap = el('article', 'aw');
    // نمط الصفحة من إعدادات المظهر: الأساسي (الغلاف في النص) أو أحد الأنماط الأربعة
    // «النمط الموحد» (الإعدادات): هيكل «الأساسي» بلبوس unified-look.css، بلا عمق تمرير
    const unified = deps.unifiedLook?.() ?? false;
    const look = unified ? 'core' : workStyleOf('anime');
    wrap.dataset.style = look;
    if (unified) wrap.dataset.unified = '';

    // الترويسة: رجوع، والشعار صغيرًا حين ينطوي البطل، وفي الجهة المقابلة المفضلة ورشّح والمزيد
    // رموزًا بلا كلام. تبقى ظاهرة مع التمرير؛ صلبة متى انطوى البطل (لا محتوى من خلفها)
    const bar = el('header', 'aw-bar');
    bar.dataset.motionFixed = ''; // شريط ثابت: لا يندفع مع المحتوى (page-motion.js)
    bar.innerHTML = iconButton('back', 'رجوع', { act: 'goBack' });
    const barTitle = el('div', 'aw-bar-title');
    const barText = el('span', 'aw-bar-text', m.title);
    barText.dir = 'auto';
    barTitle.append(barText);
    const tools = el('div', 'aw-tools');
    const menu = el('div', 'aw-menu');
    menu.setAttribute('role', 'menu');
    bar.append(barTitle, tools, menu);

    // البنر خلفية عريضة؛ الغلاف في الوسط عند حافته السفلى، واللوقو تحته، ثم المعلومات ولقطة الحلقة
    const hero = el('div', 'aw-hero');
    const knownRatio = heroRatio.get(m.id);
    if (knownRatio) hero.style.setProperty('--aw-ratio', knownRatio);
    const bg = el('div', 'aw-bg');
    hero.append(bg, el('div', 'aw-shade'));
    const stage = el('div', 'aw-stage');
    const cover = el('div', 'aw-cover');
    // ضغطة مطوّلة على الاسم أو الشعار: «نسخ» و«مشاركة» (نفس ورقة المانجا، `data-copyable`)
    const mark = el('div', 'an-mark');
    mark.id = 'animeTitleMark';
    mark.dataset.copyable = '';
    const h1 = el('h1', 'an-mark-text', m.title);
    h1.dir = 'auto';
    mark.append(h1);
    const meta = el('div', 'aw-meta');
    const genres = el('div', 'aw-genres');
    const side = el('div', 'aw-side');
    const still = el('div', 'aw-still');
    const cta = el('div', 'aw-cta');
    stage.append(cover, mark, meta, genres, side, still, cta);

    const body = el('div', 'aw-body');
    // المصادر تظهر في ورقة السيرفرات عند التشغيل؛ صفحة العمل لا تعرض حالتها (لا رسائل سلبية هنا)
    const sources = el('div', 'an-sources');
    sources.id = 'animeSources';
    const about = el('section', 'aw-about');
    const insightHost = el('div', 'work-insights');
    insightHost.dataset.ref = `anime:${m.id}`;
    const eps = el('section', 'aw-episodes');
    eps.id = 'animeEpisodes';
    const more = el('div', 'aw-below');
    sources.hidden = true;
    body.append(about, insightHost, eps, more, sources);
    // الأنماط الأربعة: كل ما تحت البطل يرسمه work-looks.js كما في تصميمه المعتمد؛ عناصر الأساسي
    // تبقى مخفية لأن بقية الصفحة (الحلقات، التشغيل، التحديثات) تعمل عليها
    const lw = look === 'core' ? null : el('div', 'wl');
    if (lw) {
      stage.hidden = true;
      body.hidden = true;
      wrap.append(bar, hero, lw, sources, stage, body);
    } else {
      // «المحور»: الرأس والجسم في حاوية واحدة؛ على الشاشة العريضة شبكة تضع اللقطة والمعلومات
      // جنبًا إلى جنب (anime.css). على الجوال حاوية عادية لا تغيّر شيئًا
      const main = el('div', 'aw-main');
      main.append(stage, body);
      wrap.append(bar, hero, main);
    }

    state.view = { id: m.id, token, page, wrap, bar, barTitle, tools, menu, hero, bg, stage, mark, meta, genres, cover, side, still, cta, sources, about, insightHost, eps, more, body, look, lw, unified, heroRank: Infinity, heroShownRank: Infinity, heroTried: new Set(), artSettled: false, artDone: false, heroNear: heroNear || Boolean(heroMemory.get(m.id)), whenStill: deps.whenStill ? (fn) => deps.whenStill(page, fn) : null, unbind: null };
    paintCover(m, { pending: true });
    paintMeta(m);
    paintCta(m);
    paintTools(m);
    paintAbout(m, { pending: !m.description });
    eps.append(...Array.from({ length: 3 }, () => el('div', 'an-skel an-skel-ep')));
    paintSide(m);
    page.replaceChildren(wrap);
    paintSources(m);
    paintLogo(m);
    // يبقى مربوطًا حتى يُفتح عمل آخر: الرجوع للصفحة من «الكل» يجدها تنطوي كما تركتها
    // بهويتها لا برقم طلبها: إعادة تلقائية في مكانها (anime.js) تجدد الرقم والصفحة هي نفسها
    const view = state.view;
    const live = () => deps.currentPage() === 'anime' && state.view === view && state.detailToken === view.token;
    // الأنماط: حركة كل نمط بنظام الأساسي نفسه (CSS بخط زمني للتمرير + تسليم الانزلاق في collapse-hero)
    // العمق مع التمرير من جدول depth.js لكل الأنماط، «الأساسي» منها (كان بنسختين يدويتين في anime.css
    // وanime-depth.js). مداه في «الأساسي» ارتفاع البطل ناقص الشريط كما كان.
    const spanOf = () => (lw ? hero.offsetHeight || 300 : Math.max(1, hero.offsetHeight - bar.offsetHeight) || 300);
    const unDepth = unified ? mountDepth('anime', 'unified', { hero, bar, scope: '.v35 .aw[data-style][data-unified]', styleId: 'wl-motion', spanOf: () => hero.offsetHeight || 300, active: live }) : mountDepth('anime', look, { hero, bar, scope: `.v35 .aw[data-style='${look}']`, styleId: 'wl-motion', spanOf, active: live });
    const unExtras = lw ? bindLookExtras(look, lw, { active: live }) : () => {};
    state.view.unbind = () => {
      unDepth();
      unExtras();
      state.view?.episodeControls?.destroy();
      state.view?.unbindEpisodeRails?.();
    };
  }

  /** ما لا يُرى الآن: بعد أن تصل الصفحة، قطعة في كل فراغ (arrival.js). */
  const calmly = (fn) => (deps.whenArrived ? deps.whenArrived(q('anime'), fn, { calm: true }) : fn());
  /** بعد أن تهدأ الصفحة ويفرغ المعالج. */
  const later = (fn) => { if (typeof requestIdleCallback !== 'function' || !deps.whenArrived) return fn(); deps.whenArrived(q('anime'), fn, { calm: true }); };

  /** التفاصيل وصلت: كل مكان يُملأ في موضعه. */
  function fillWork(m, { whole = true } = {}) {
    const v = state.view;
    if (!v || v.id !== m.id) return;
    v.filled = true;
    // شاشة الجوال تنتهي قبل الحلقات: أول ثلاث مع الصفحة تحجز مكانها، والبقية بعد أن تصل
    if (!whole && !v.lw && deps.whenArrived && (globalThis.innerWidth || 0) < 700) {
      v.firstRows = 3;
      calmly(() => { if (state.view !== v) return; v.firstRows = 0; renderEpisodes(v.eps, state.detail ?? m); });
    }
    // لون جاء والصفحة ظاهرة بلا لون: لا تتبدل أرضياتها أمام العين، والصور تغطيها. وفي الفتحة التالية يدخل معها
    if (!deps.workShown?.()) { if (m.color) tint(v.page, m.color); else v.page.style.removeProperty('--art'); }
    const h1 = v.mark.querySelector('h1');
    if (h1 && h1.textContent !== m.title) h1.textContent = m.title;
    v.barTitle.querySelector('.aw-bar-text').textContent = m.title;
    paintMeta(m);
    paintCta(m);
    paintCover(m);
    paintSide(m);
    paintTools(m);
    paintAbout(m);
    renderEpisodes(v.eps, m);
    // ما تحت الحلقات (الشخصيات والمشابه) بعد أن تظهر الصفحة: لا يُرى الآن، وكان بناؤه وتخطيطه يؤخرانها. والرجوع إلى موضع أسفلها
    // يحتاجه من أوله
    if (!v.lw) { if (v.below || state.returning) paintBelow(m); else later(() => { if (state.view === v && v.id === m.id) paintBelow(state.detail ?? m); }); }
    paintHero(m);
    paintLogo(m);
    if (!String(m.id).startsWith('addon-')) calmly(() => { if (state.view === v) void paintWorkInsights(v.insightHost, { sync: deps.sync, ref: `anime:${m.id}`, openProfile: deps.openProfile }); });
  }

  /**
   * صورة البطل: يجب أن تعرف العمل منها فورًا. الخلفية الدعائية من IMDb (metahub) إن
   * عُرفت، ثم خلفية TVDB الدعائية (ani.zip)، ثم الغلاف — مضمون لكل أنمي وفيه شخصياته. بانر AniList شريط 1900×400
   * يُقصّ على الجوال إلى منتصفه (سماء «يوميات الصيدلانية» مثلًا) فلا يُستعمل إلا على
   * الشاشة العريضة التي يناسبها شكله. تُختار مرة بعد استقرار ربط IMDb؛ لا تُستبدل إلا
   * لو كانت الغلافَ ووصل ما هو عريض. الصورة تُفكّ قبل أن تظهر ثم تتلاشى فوق لون العمل.
   */
  /**
   * خلفية البطل التي ظهرت فعلًا لكل عمل: الفتح التالي يرسمها فورًا من كاش الصور بدل انتظار
   * سلسلة ani.zip ← AniList ← Cinemeta (ثوانٍ في عمل جديد بلا IMDb) قبل أن يُعرف رابطها.
   */
  const HERO_KEY = 'vantara.heroPick.v1';

  // نسبة البطل لكل عمل: الفتحة التالية تحجز مقاسه الحقيقي من أول إطار، فلا يتغير ارتفاعه حين تصل صورته
  const RATIO_KEY = 'vantara.heroRatio.v1';

  const heroRatio = {
    get(id) { try { return JSON.parse(globalThis.localStorage?.getItem(RATIO_KEY) ?? '{}')?.[id] ?? null; } catch { return null; } },
    set(id, ratio) {
      try {
        const all = JSON.parse(globalThis.localStorage?.getItem(RATIO_KEY) ?? '{}') ?? {};
        if (all[id] === ratio) return;
        delete all[id];
        all[id] = ratio;
        const keys = Object.keys(all);
        for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete all[k];
        globalThis.localStorage?.setItem(RATIO_KEY, JSON.stringify(all));
      } catch { /* تخزين محجوب: 16:9 */ }
    },
  };

  const heroMemory = {
    get(id) {
      // رابط ويب حقيقي فقط: رابط blob: من عمل محمّل يموت بإغلاق التطبيق (بلاغ المالك، 20 نوفمبر)
      try { const src = JSON.parse(globalThis.localStorage?.getItem(HERO_KEY) ?? '{}')?.[id] ?? null; return isDurableArtUrl(src) ? officialArt(src) : null; } catch { return null; }
    },
    set(id, src) {
      if (src && !isDurableArtUrl(src)) return;
      try {
        const all = JSON.parse(globalThis.localStorage?.getItem(HERO_KEY) ?? '{}') ?? {};
        if (src) all[id] = src;
        else delete all[id];
        const keys = Object.keys(all);
        for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete all[k];
        globalThis.localStorage?.setItem(HERO_KEY, JSON.stringify(all));
      } catch { /* تخزين محجوب: البطل ينتظر الفن كما كان */ }
    },
  };

  /** ما سيعرضه بطل هذا العمل إن فُتح الآن، مما على الجهاز: المحفوظ له، ثم خلفيته الرسمية المعروفة. */
  const heroAhead = (m) => heroMemory.get(m?.id) ?? officialBackdrops(artOf(m))[0] ?? null;

  /**
   * أساس صفحة العمل جاهز: يبدأ انتقال الدخول الآن لا عند المهلة. الأساس ما على الجهاز: هيكلها وما عُرف من تفاصيلها، وبطلها إن كانت صورته
   * معروفة من فتحة سابقة. وما في الشبكة لا يُنتظر: يصل بعدها في مكانه.
   */
  function settleWork(v) {
    if (v && state.view === v && (v.heroShown || !v.heroNear) && !v.settled) {
      v.settled = true;
      deps.workReady?.();
    }
  }

  function paintHero(m) {
    const v = state.view;
    if (!v || v.id !== m?.id) return;
    // الموحد: البطل غلاف العمل نفسه (قرار المالك: لا بحث عن صور أخرى)، بنسبته بلا قص
    // الموحد: الملصق بلا قص (قرار المالك، لوحة 12 نوفمبر). غلاف AniList (~460px) ممدودًا بعرض الشاشة كان سبب
    // الغبش؛ ملصق IMDb الكبير بنسبته نفسها (2:3) أولًا حين يُعرف معرّف IMDb، وغلاف AniList بديله.
    const plan = v.unified ? { episodeStill: false, posterFallback: true, ambient: false, posterOnly: true } : heroPlan(v.look);
    // كم ينتظر البطل حسم أفضل مصدر قبل أن يعرض أفضل ما جهز (المحفوظ لكل عمل يُعرض فورًا)
    const HERO_SETTLE_MS = 2500, HERO_MORE_MS = 2000;
    const current = () => state.detail?.id === v.id ? state.detail : m;
    const targetOf = (work) => plan.episodeStill ? `episode:${resumePoint(work).episode}` : 'work';
    const target = targetOf(m);
    let load = v.heroLoad;
    if (!load) {
      load = v.heroLoad = { target, active: new Map(), tried: new Set(), failed: new Set(), shown: null, ready: null, expired: false, attempts: 0 };
      // مهلة الحسم: البنر لا يُعرض قبل أن يُعرف أفضل مصدر (أو تمضي المهلة)؛ هيكل بمقاسه في الأثناء
      const armDeadline = () => {
        clearTimeout(load.deadline);
        load.expired = false;
        const due = (more) => {
          // الأفضل ينزل الآن: لحظة أخرى خير من بديل يبقى طوال الزيارة، ثم يختلف في التي بعدها (المالك، 31 ديسمبر 2026)
          const coming = more && load.ready && [...load.active.values()].some((t) => t.rank < load.ready.pick.rank);
          if (coming) { load.deadline = setTimeout(due, HERO_MORE_MS, false); return; }
          load.expired = true;
          if (state.view === v && !load.disposed) paintHero(state.detail?.id === v.id ? state.detail : m);
        };
        load.deadline = setTimeout(due, HERO_SETTLE_MS, true);
      };
      load.arm = armDeadline;
      armDeadline();
      v.hero.classList.add('aw-wait');
      const previousUnbind = v.unbind;
      v.unbind = () => {
        clearTimeout(load.deadline);
        load.disposed = true;
        for (const task of [...load.active.values()]) task.cancel();
        previousUnbind?.();
      };
    }
    if (load.disposed) return;
    if (load.target !== target) {
      for (const task of [...load.active.values()]) task.cancel();
      load.target = target;
      load.tried.clear();
      load.failed.clear();
      load.ready = null;
      load.attempts = 0;
      load.arm();
      // The former episode remains visible until this target has decoded artwork.
    }
    const art = artOf(m);
    const imdb = art?.imdb;
    const ep = resumePoint(m).episode;
    const shot = plan.episodeStill ? episodeStill(m, ep, art, { full: true }) : null;
    const known = plan.episodeStill ? null : heroMemory.get(m.id);
    const candidates = [];
    const add = (src, rank, kind, immediate = false) => {
      if (src && !candidates.some(c => c.src === src)) candidates.push({ src, rank, kind, immediate });
    };
    // Ranks describe the source itself; a newly arrived HD map must improve the
    // same episode even when its earlier TVDB frame was already displayed.
    if (plan.posterOnly) {
      if (/^tt\d+$/.test(imdb ?? '')) add(`https://images.metahub.space/poster/large/${imdb}/img`, -1, 'poster');
      add(m.poster ?? m.posterSmall, 0, 'poster', true);
    }
    else if (shot?.still) {
      for (const src of [shot.src, ...(shot.fallbacks ?? [])]) {
        const rank = src === art?.hd?.[String(ep)]?.src ? -4
          : src === art?.hd?.[String(ep)]?.mid ? -3.8
            : src === m.thumbs?.[ep]?.thumbnail ? -3 : -2.8;
        add(src, rank, 'still');
      }
    }
    if (!plan.posterOnly) {
    // الرسمي أولًا (lib/official-art.js): TVDB، ثم metahub الكبيرة، ثم المتوسطة
    const backdropRank = (src) => (src?.includes('/background/large/') ? 0.1 : src?.includes('/background/medium/') ? 0.2 : 0);
    for (const src of officialBackdrops(art)) add(src, backdropRank(src), 'backdrop', src === art?.fanart);
    add(v.seriesBg, 0.3, 'backdrop');
    // Remembered art is an immediate candidate, not an immutable quality lock.
    const knownRank = known?.includes('metahub') ? backdropRank(known) : 0.6;
    add(known, knownRank, 'backdrop', true);
    // A clear banner can appear on every viewport while preferred art is loading.
    add(m.banner, 1, 'backdrop', true);
    if (plan.posterFallback) add(m.poster ?? m.posterSmall, 2, 'poster', true);
    }
    candidates.sort((a, b) => a.rank - b.rank);
    load.candidates = candidates;
    load.artKnown = Boolean(art) || Boolean(v.artDone);
    const shownRank = load.shown?.target === target ? load.shown.rank : Infinity;
    // ما ظهر لا يُستبدل بصورة أخرى أمام العين (قرار المالك). الاستثناء: دقة أعلى للقطة الحلقة نفسها
    const locked = load.shown?.target === target && load.shown.kind !== 'still';
    const usable = c => !locked && c.rank < shownRank && !load.tried.has(c.src) && (!load.shown || load.shown.target !== target || (c.kind === 'still' && sameFrame(load.shown.src, c.src)));
    const alive = () => state.view === v && v.heroLoad === load && !load.disposed && load.target === target && targetOf(current()) === target;
    const refresh = () => { if (state.view === v && !load.disposed) paintHero(current()); };
    const mid = plan.episodeStill ? art?.hd?.[String(ep)]?.mid : null;
    if (mid && !sharpNow(mid)) void sharpFrame(mid).then((sharp) => { if (sharp) refresh(); });

    /** حُسم: لا مصدر أفضل منه ما زال ممكنًا، والفن معروف (أو مضت المهلة)، أو هو المحفوظ لهذا العمل. */
    const decided = (pick) => {
      if (load.expired) return true;
      if (pick.src === known) return true;
      // الفن (IMDb/fanart) لم يصل بعد: قد تأتي منه خلفية أفضل. المرشحون من آخر رسم (لا من رسم بدأ التحميل)
      if (!load.artKnown && !plan.episodeStill) return false;
      // لقطات الحلقات الأوضح في الطريق: تُنتظر لحظة، فلا تظهر لقطة ثم تُستبدل بأخرى أمام العين
      if (v.hdWait && pick.kind === 'still' && pick.rank > -3.8) return false;
      // نسخة أوضح من اللقطة نفسها لا تؤخّرها: تحل محلها بعد ظهورها بلا فرق يُرى
      return !load.candidates.some(c => c.rank < pick.rank && !load.failed.has(c.src) && c.src !== load.ready?.pick.src && !sameFrame(c.src, pick.src));
    };
    function display(pick, img) {
      load.ready = null;
      // هيكل البطل يبقى تحت صورته حتى تكتمل فوقه: رفعه لحظة وصولها كان يعتم مكانها قبل أن تظهر
      v.hero.classList.replace('aw-wait', 'aw-seat');
      setTimeout(() => v.hero.classList.remove('aw-seat'), 460);
      v.bg.append(img);
      load.shown = { ...pick, img, target };
      v.heroRank = v.heroShownRank = pick.rank;
      v.heroShown = true;
      v.heroSrc = pick.kind === 'poster' ? null : pick.src;
      if (plan.ambient) {
        v.bg.parentElement?.style.setProperty('--aw-amb', `url(${JSON.stringify(pick.src)})`);
        requestAnimationFrame(() => { if (state.view === v) v.hero.classList.add('amb'); });
      }
      if (pick.kind === 'backdrop' && pick.rank < 1) heroMemory.set(m.id, pick.src);
      // الموحد إطاره ثابت بنسبة الملصق (2:3): لا يأخذ نسبة صورة ولا يحفظها لأنماط أخرى (كانت نسبة بنر محفوظة من
      // نمط سابق تقصّ ملصق Frieren شريطًا عريضًا)
      if (pick.kind !== 'poster' && !v.unified && img.naturalWidth && img.naturalHeight) {
        const ratio = `${img.naturalWidth} / ${img.naturalHeight}`;
        heroRatio.set(m.id, ratio);
        // مقاس البطل يُحسم قبل أن تُرى الصفحة ولا يتغير بعدها: كان ارتفاعه يتبع نسبة الصورة حين تصل، فيتحرك الغلاف
        // وكل ما تحته ~20px بعد الدخول («الغلاف يهتز»). وصورة وصلت والصفحة ظاهرة تملأ المقاس نفسه كأي زيارة: كانت تُعرض
        // كاملة داخله، فيصير بنر AniList (‏1900×400) شريطًا رفيعًا بحافتين (صور المالك، 31 ديسمبر 2026: «ليش ما يصير مكبر؟»)
        if (!deps.workShown || deps.workShown() === false) v.hero.style.setProperty('--aw-ratio', ratio);
      }
      // An earlier transition's delayed cleanup must never remove a newer image.
      // إطاران لا واحد: التلاشي يحتاج أن تُرسم وهي شفافة أولًا، والإطار الأول يسبق رسمها فكانت تظهر كاملة دفعة واحدة
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (state.view !== v || load.shown?.img !== img) return;
        img.classList.add('in');
        setTimeout(() => {
          if (state.view !== v || load.shown?.img !== img) return;
          for (const oldImg of [...v.bg.querySelectorAll('.aw-bg-img')]) if (oldImg !== img) oldImg.remove();
        }, 600);
      }));
      if (v.lw) paintLook(current());
      for (const pending of [...load.active.values()]) if (pending.rank >= pick.rank) pending.cancel();
      settleWork(v);
      refresh();
    }
    // المُمسَك يُعرض متى حُسم (فشل الأفضل، وصل الفن، أو مضت المهلة)
    if (load.ready && load.shown?.target !== target && alive() && decided(load.ready.pick)) {
      const { pick, img } = load.ready;
      display(pick, img);
      return;
    }

    const start = (pick) => {
      if (!pick || load.active.size >= 2 || load.attempts >= 8) return;
      load.tried.add(pick.src);
      load.attempts++;
      const img = new Image();
      img.alt = '';
      img.className = `aw-bg-img${pick.kind === 'poster' ? ' aw-bg-img--poster' : ''}`;
      img.decoding = 'async';
      img.fetchPriority = pick.rank === candidates[0]?.rank ? 'high' : 'auto';
      const task = { ...pick, img, done: false, timer: null, cancel: null };
      const finish = (cancel = false) => {
        if (task.done) return false;
        task.done = true;
        clearTimeout(task.timer);
        if (load.active.get(pick.src) === task) load.active.delete(pick.src);
        img.onload = img.onerror = null;
        if (cancel) img.removeAttribute('src');
        return true;
      };
      task.cancel = () => finish(true);
      load.active.set(pick.src, task);
      const fail = () => {
        if (!finish(true)) return;
        load.failed.add(pick.src);
        if (pick.src === known) heroMemory.set(m.id, null);
        if (!alive()) return refresh();
        // Parent artwork is optional and must never delay visible fallback art.
        if (pick.src.includes('/background/medium/') && !v.seriesTried) {
          v.seriesTried = true;
          void seriesBackdrop(current()).then(src => {
            if (state.view !== v || load.disposed) return;
            if (src) v.seriesBg = src;
            refresh();
          });
        }
        refresh();
      };
      const show = () => {
        if (task.done) return;
        if (!alive()) { finish(true); refresh(); return; }
        const old = load.shown;
        if (old?.target === target && old.rank <= pick.rank) { finish(true); return; }
        if (old?.target === target && !plan.episodeStill) {
          // ظهر بنر هذا العمل: لا تبديل ثانٍ أمام العين. الأفضل يُحفظ فيُرسم من أول إطار في الفتحة القادمة
          finish(true);
          if (pick.kind === 'backdrop' && pick.rank < 1) heroMemory.set(m.id, pick.src);
          return;
        }
        finish();
        if (old?.target !== target && !decided(pick)) {
          // جاهز لكن قد يصل أفضل منه: يُمسك (مفكوكًا) حتى يُحسم المصدر أو تمضي المهلة
          if (!load.ready || pick.rank < load.ready.pick.rank) load.ready = { pick, img };
          refresh();
          return;
        }
        display(pick, img);
      };
      img.onload = () => {
        // Deadline includes decoding; browsers/doubles which never settle cannot
        // occupy a slot forever. A successful load tolerates decode() rejection.
        // ومتى فُكّت دخلت مع صفحتها، لا بعد أن تنتهي حركتها: كان الدخول يُرى خطوات (مقطع المالك، 1 يناير 2027)
        void Promise.resolve().then(() => img.decode?.()).catch(() => {}).then(show);
      };
      img.onerror = fail;
      task.timer = setTimeout(fail, 6000);
      img.src = pick.src;
    };

    // At most one preferred source and one immediately available fallback compete.
    // Newly arrived better metadata can replace a worse pending request in a full queue.
    // خلفية أفضل بعد أن ظهرت أخرى تُحمَّل وتُحفظ للفتحة القادمة. أما لقطة أخرى للحلقة نفسها فلا تُطلب: لن تُعرض
    const another = c => c.kind === 'still' && load.shown?.target === target && !sameFrame(load.shown.src, c.src);
    const best = candidates.find(c => c.rank < shownRank && !another(c) && (!load.tried.has(c.src) || load.active.has(c.src)));
    if (best && load.active.size >= 2 && !load.active.has(best.src)) {
      const worst = [...load.active.values()].sort((a, b) => b.rank - a.rank)[0];
      if (best.rank < worst.rank) {
        worst.cancel();
        // Preemption is not failure: keep this fallback eligible if preferred art fails.
        load.tried.delete(worst.src);
      }
    }
    if (best && !load.active.has(best.src)) start(best);
    if (!load.shown || load.shown.target !== target) {
      const fallback = candidates.find(c => c.immediate && usable(c) && !load.active.has(c.src));
      if (fallback) start(fallback);
    }
  }

  // ‹3› stateful statements in between stay in anime.js
  /** شعار العنوان (IMDb ← metahub) في صندوقه المحجوز، ونسخة صغيرة للترويسة. */
  function paintLogo(m) {
    const v = state.view;
    // ما عُرف في البنر أو في فتح سابق يظهر مع الصفحة، قبل أن تصل خريطة العمل
    const src = artOf(m)?.logo ?? savedLogo(`anime:${m?.id}`);
    if (!v || v.id !== m?.id || !src || v.mark.querySelector('.an-mark-logo')) return;
    const logo = Object.assign(new Image(), { alt: m.title, className: 'an-mark-logo', decoding: 'async', src });
    v.mark.prepend(logo);
    const ready = () => {
      logo.classList.add('loaded');
      v.mark.classList.add('has-logo');
      v.barTitle.prepend(Object.assign(new Image(), { alt: '', className: 'aw-bar-logo', src }));
      v.barTitle.classList.add('has-logo');
    };
    if (logoReady(src)) ready(); else void logoImage(src).then((ok) => { if (!ok) logo.remove(); else if (v.whenStill) v.whenStill(ready); else ready(); });
  }

  /** الغلاف قطعة مستقلة (لا يُدمج مع البنر). بلا غلاف: يختفي ويعيد التكوين ترتيب نفسه. */
  /** `pending`: التفاصيل لم تصل، فمكان الغلاف محجوز ولو لم يُعرف رابطه: كان يدخل بعد الوصول فينزل الاسم وكل ما تحته 100px. */
  function paintCover(m, { pending = false } = {}) {
    const v = state.view;
    const src = m?.poster ?? m?.posterSmall ?? null;
    if (!v || v.id !== m?.id || v.lw) return;
    v.wrap.classList.toggle('no-cover', !src && !pending);
    if (!src || v.cover.dataset.src === src) return;
    v.cover.dataset.src = src;
    // غلاف القائمة ظاهر ووصل الأكبر من التفاصيل: يُحمَّل ثم يحل محله، لا يختفي ويعود
    const shown = v.cover.querySelector('.an-img.loaded');
    if (shown) return swapWhenReady(shown, src, { position: 'center 20%' });
    v.cover.replaceChildren(image(src, 'an-img', { eager: true, position: 'center 20%' }));
  }

  /**
   * موعد الحلقة القادمة إن كان العمل يُعرض، ولقطة الحلقة التي ستشاهدها. لا يُخترع شيء لملء
   * المكان: بلا موعد يختفي السطر، وعمل لم يُعرض بعد يبقى له زر «يبدأ…» وحده بلا لقطة.
   * الضغط على زر التشغيل وحده يشغّل؛ لمسة الصورة تنبّه للزر فقط، فلا تشغيل بالغلط.
   */
  function paintSide(m) {
    const v = state.view;
    if (!v || v.id !== m?.id) return;
    if (v.lw) return paintLook(m);
    const next = nextAiring(m);
    v.side.replaceChildren();
    if (next) {
      const line = el('span', 'aw-next');
      line.append(el('b', null, `الحلقة ${next.episode ?? ''}`.trim()), el('span', null, next.time));
      v.side.append(line);
    }
    v.side.hidden = !next;
    const aired = m.aired || (m.status === 'FINISHED' ? m.episodes : 0) || 0;
    const upcoming = m.status === 'NOT_YET_RELEASED' && !aired;
    v.still.hidden = upcoming;
    if (upcoming) return v.still.replaceChildren();
    const point = resumePoint(m);
    const shot = episodeStill(m, point.episode, artOf(m), { full: true });
    const title = episodeTitleOf(m, point.episode, { mal: state.malTitles, art: artOf(m) });
    // الصورة الظاهرة تبقى بين إعادات الرسم (وصول الفن ثم الدقة الأعلى): تُستبدل بعد تحميل البديل
    // لا تُعاد من الصفر، فلا تختفي وتعود
    const prev = v.still.querySelector(':scope > .an-img');
    // The play button is a persistent control: detail/artwork refreshes update
    // the image and label without destroying a pressed/focused button.
    const previousCap = v.still.querySelector(':scope > .aw-still-cap');
    const previousPlay = previousCap?.querySelector('.aw-still-play');
    v.still.replaceChildren();
    if (shot?.src) {
      const opts = { eager: true, position: shot.still ? 'center' : 'center 22%', fallback: [...(shot.fallbacks ?? []), m.poster ?? null] };
      if (prev && !prev.classList.contains('failed')) {
        v.still.append(prev);
        // لقطة ظاهرة لا تُبدَّل بإطار آخر من مصدر آخر بعد ظهورها (#323 U-14): الدقة الأعلى للإطار نفسه فقط
        const shown = { src: prev.dataset.want ?? prev.getAttribute('src'), still: prev.dataset.still === '1' };
        if (stillUpgrade(shown, shot)) swapWhenReady(prev, shot.src, opts, (next) => { next.dataset.still = shot.still ? '1' : ''; v.still.classList.toggle('aw-still--cover', !shot.still); });
      } else {
        const img = image(shot.src, 'an-img', opts);
        img.dataset.want = shot.src;
        img.dataset.still = shot.still ? '1' : '';
        v.still.append(img);
        v.still.classList.toggle('aw-still--cover', !shot.still);
      }
    }
    const label = `${point.replay ? 'أعد مشاهدة' : point.resume ? 'تابع' : 'شاهد'} ${unitLabel(m, point.episode)}`;
    // Never infer the episode from sequential watched counts: resume the last
    // started episode (even when 1–9 were skipped and the user started 10).
    const play = previousPlay ?? button('aw-still-play', glyph('play', { size: 22, filled: true }), () => {
      const current = state.detail?.id === m.id ? state.detail : m;
      playEpisode(current, resumePoint(current).episode);
    }, label);
    play.setAttribute('aria-label', label);
    const cap = previousCap ?? el('span', 'aw-still-cap');
    cap.replaceChildren(play, el('b', null, label));
    if (title && typeof title === 'string') {
      const t = el('span', 'aw-still-title', title);
      t.dir = 'auto';
      cap.append(t);
    }
    v.still.append(cap);
    v.still.onclick = (e) => {
      if (e.target.closest('.aw-still-play')) return;
      play.classList.remove('nudge');
      void play.offsetWidth;
      play.classList.add('nudge');
    };
  }

  /** سحب الشريط جانبًا أكثر من ثلث عرضه يُخفيه حتى تُفتح الصفحة من جديد؛ أقل من ذلك يرجع مكانه. */
  function bindDockSwipe(dock) {
    let x0 = null;
    let dx = 0;
    dock.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      x0 = e.clientX;
      dx = 0;
      dock.style.transition = 'none';
      // الإصبع يبقى للشريط حتى لو خرج منه أثناء السحب
      dock.setPointerCapture?.(e.pointerId);
    });
    dock.addEventListener('pointermove', (e) => {
      if (x0 == null) return;
      dx = e.clientX - x0;
      dock.style.transform = `translateX(${dx}px)`;
      dock.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / dock.offsetWidth));
    });
    const end = () => {
      if (x0 == null) return;
      x0 = null;
      dock.style.transition = '';
      if (Math.abs(dx) > dock.offsetWidth / 3) {
        dock.style.transform = `translateX(${Math.sign(dx) * dock.offsetWidth * 1.2}px)`;
        dock.style.opacity = '0';
        if (state.view) state.view.dockGone = true;
        setTimeout(() => { if (state.view?.dockGone) dock.hidden = true; }, 260);
      } else {
        dock.style.transform = '';
        dock.style.opacity = '';
      }
    };
    dock.addEventListener('pointerup', end);
    dock.addEventListener('pointercancel', end);
  }

  /** يجمع ما يعرضه النمط من بيانات العمل ويرسمه (عند الفتح، ووصول التفاصيل والفن والصور الأعلى دقة). */
  function paintLook(m) {
    const v = state.view;
    if (!v?.lw) return;
    const art = artOf(m);
    const point = resumePoint(m);
    const aired = m.aired || (m.status === 'FINISHED' ? m.episodes : 0) || 0;
    const total = episodeCount(m);
    const page = pageFor(m);
    const rec = epRecord(m, point.episode);
    const ratio = !rec.done && rec.duration > 0 ? Math.min(1, rec.position / rec.duration) : null;
    const left = ratio != null ? Math.max(1, Math.round((rec.duration - rec.position) / 60_000)) : null;
    const seen = seenCountOf(m);
    const { label, upcoming } = watchLabel(m);
    const next = nextAiring(m);
    const minutes = (n) => {
      const d = art?.episodes?.[String(n)]?.runtime || m.duration;
      return d ? `${d} د` : '';
    };
    // «معلومات» من المصدر نفسه الذي يعرضه المحور
    const facts = workFacts(m);
    const byId = new Map([...(m.relations ?? []), ...(m.world ?? []).filter((w) => w.kind === 'anime'), ...(m.recommendations ?? [])].map((r) => [String(r.id), r]));
    const shown = Math.max(1, Math.min(total, 25));
    const ctx = {
      m,
      glyph,
      logo: art?.logo ?? null,
      meta: [
        FORMAT_AR[m.format],
        m.season && m.year ? `${SEASON_AR[m.season]} ${m.year}` : m.year,
        m.score ? { html: `★ <b>${m.score.toFixed(1)}</b>` } : null,
        isMovie(m) ? (m.duration ? `${m.duration} دقيقة` : null) : m.episodes ? `${m.episodes} حلقة` : null,
        STATUS_AR[m.status],
      ].filter(Boolean),
      genres: (m.genres ?? []).slice(0, 4).map(genreAr),
      genreKeys: (m.genres ?? []).slice(0, 4),
      facts,
      point,
      label,
      upcoming,
      // الحلقة القادمة بموعدها الحقيقي (AniList)؛ null بلا موعد فلا يظهر شيء
      next,
      total,
      ratio,
      left,
      seenRatio: total ? Math.min(1, seen / total) : 0,
      progressText: isMovie(m) ? (seen ? 'شاهدت الفيلم' : point.record?.position ? 'تقدّم المشاهدة' : 'لم يُشاهد بعد') : seen ? `شاهدت ${seen} من ${m.episodes || aired || '؟'}` : '',
      lineDone: seen ? Math.min(100, ((Math.min(seen, shown) + 0.5) / shown) * 100).toFixed(1) : '0',
      characters: m.characters ?? [],
      // القصة لم تصل بعد: النمط يحجز أسطرها هيكلًا بمقاسها (لا تظهر فجأة فتدفع ما تحتها)
      descPending: !m.description && !v.filled,
      // عدد التوصيات الظاهر في كل نمط كما في تصميمه (الجوال / العريض)؛ الباقي خلف «الكل»
      heroSrc: v.heroSrc ?? null,
      rangeAt: page.pageIndex,
      episodePage: page,
      episodeControls: !isMovie(m),
      epTitle: (n) => {
        const t = episodeTitleOf(m, n, { mal: state.malTitles, art });
        return typeof t === 'string' ? t : null;
      },
      epOverview: (n) => art?.episodes?.[String(n)]?.overview ?? null,
      still: (n, full = false) => episodeStill(m, n, art, { full, width: full ? null : v.look === 'episode' ? Math.max(200, ((globalThis.innerWidth || 390) - (globalThis.innerWidth >= 900 ? 638 : 42)) / 2) : 250, dpr: globalThis.devicePixelRatio || 1 }),
      seen: (n) => epRecord(m, n).done,
      // زر «شوهدت» الجانبي على كل حلقة في كل الأنماط (نفس زر المحور)
      canMark: (n) => !isMovie(m) && (!aired || n <= aired || m.status === 'FINISHED'),
      toggleSeen: (n) => toggleSeen(m, n),
      minutes,
      play: (n) => (upcoming ? soonToast(m) : playEpisode(m, n)),
      openGenre: (g) => $ctx.openCollection({ kind: 'genre', genre: g }),
      open: (id) => {
        const r = byId.get(String(id));
        if (r) void openAnime(r);
      },
      openManga: (title) => deps.openMangaTitle?.(title),
      onRange: (i) => {
        state.episodeRange = i;
        v.lwCenter = true;
        paintLook(m);
      },
    };
    // لا رسم من جديد إن لم يتغيّر ما يُعرض (وصول نفس البيانات، أو تقدّم لم يتغيّر)
    const sig = JSON.stringify([m.title,m.poster,m.posterSmall,m.banner,m.format,m.status,m.episodes,m.duration,m.genres,m.season,m.year,m.score,facts,page.numbers.map(n=>ctx.epTitle(n)),v.look, point, total, ratio, seen, label, next?.episode, next?.rel, art ? Object.keys(art.episodes ?? {}).length : 0, art?.logo, art?.hd ? Object.keys(art.hd).length : 0, v.heroSrc, page.numbers, state.epQuery, state.hideSeen, state.newestFirst, page.pageIndex, page.numbers.map(n => epRecord(m,n).done), m.description?.length, m.characters?.length, m.recommendations?.length, m.world?.length ?? m.relations?.length, state.malTitles ? Object.keys(state.malTitles).length : 0]);
    if (sig === v.lwSig) return;
    v.lwSig = sig;
    renderLook(v.look, v.lw, ctx, { center: v.lwCenter !== false });
    v.lwCenter = false;
    if (!isMovie(m)) {
      const controls = controlsFor(m, page);
      const controlsSlot = v.lw.querySelector('[data-slot="episode-controls"]');
      if (controlsSlot && controls.root.parentElement !== controlsSlot) controlsSlot.append(controls.root);
      paintEpisodeHead(m);
    }
    // نشاط الأصدقاء وتقدّمهم (work-insights) عنصر واحد يُرسم مرة؛ كل نمط يحجز له موضعًا ويُنقل إليه
    const insightsSlot = v.lw.querySelector('[data-slot="insights"]');
    if(insightsSlot && v.insightHost.parentElement !== insightsSlot) insightsSlot.append(v.insightHost);
    // ضغطة مطوّلة (أو الزر الأيمن) على حلقة: نفس قائمة المحور (شوهدت، علّم حتى هنا…)
    for (const b of v.lw.querySelectorAll('.er[data-ep], .sp[data-ep], .wl-track [data-ep]')) bindLongPress(b, () => openEpisodeMenu(m, Number(b.dataset.ep)));
    const dock = v.lw.querySelector('.wl-dock');
    if (dock) {
      dock.hidden = v.dockGone === true;
      bindDockSwipe(dock);
    }
  }

  /** سطر واحد هادئ: النوع · الموسم · ★ · الاستوديو · الحالة. وتحته الأنواع روابطَ. */
  function paintMeta(m) {
    const v = state.view;
    if (!v) return;
    const parts = [];
    const add = (text, cls) => {
      if (!text) return;
      const s = el('span', cls ?? null, String(text));
      s.dir = 'auto';
      parts.push(s);
    };
    add(FORMAT_AR[m.format]);
    add(m.season && m.year ? `${SEASON_AR[m.season]} ${m.year}` : m.year);
    if (m.score) {
      const s = el('span', 'aw-score');
      s.innerHTML = `${glyph('star', { size: 12, filled: true })}<b>${m.score.toFixed(1)}</b>`;
      parts.push(s);
    }
    // عدد الحلقات بدل الاستوديو (الاستوديو في «معلومات» أسفل الصفحة)
    add(isMovie(m) ? (m.duration ? `${m.duration} دقيقة` : null) : m.episodes ? `${m.episodes} حلقة` : null);
    if (m.status) add(STATUS_AR[m.status], `aw-status aw-status--${String(m.status).toLowerCase()}`);
    // الفواصل عناصر بين الأجزاء لا ‎::before‎: جزء لاتيني (الاستوديو، التقييم) لا يقلب موضعها
    v.meta.replaceChildren(...parts.flatMap((part, i) => (i ? [el('i', 'aw-sep', '·'), part] : [part])));
    v.genres.replaceChildren();
    (m.genres ?? []).slice(0, 4).forEach((g, i) => {
      if (i) v.genres.append(el('i', 'aw-sep', '·'));
      v.genres.append(button('aw-genre', genreAr(g), () => $ctx.openCollection({ kind: 'genre', genre: g })));
    });
  }

  /** «تابع الحلقة N» بتقدّمك الحقيقي، وتحته شريط رفيع وسطر: كم باقي، أو كم شاهدت. */
  function paintCta(m) {
    const v = state.view;
    if (!v || v.id !== m.id) return;
    if (v.lw) paintLook(m);
    const { point, aired, upcoming, label } = watchLabel(m);
    const main = button(`aw-play${upcoming ? ' aw-play--soon' : ''}`, `${glyph(upcoming ? 'clock' : 'play', { size: 20, filled: !upcoming })}<span>${label}</span>`, () => {
      if (upcoming) return soonToast(m);
      playEpisode(m, point.episode);
    });
    const line = el('div', 'aw-progress');
    const rec = point.record;
    const seen = seenCountOf(m);
    let ratio = 0;
    let text = '';
    if (rec?.duration && rec.position > 0) {
      ratio = Math.min(1, rec.position / rec.duration);
      text = [minutesLeft(rec), isMovie(m) ? (seen ? 'شاهدت الفيلم' : null) : aired && seen ? `شاهدت ${seen} من ${aired}` : null].filter(Boolean).join(' · ');
    } else if (seen && aired) {
      ratio = Math.min(1, seen / aired);
      text = isMovie(m) ? 'شاهدت الفيلم' : seen >= aired ? `شاهدت كل الحلقات المعروضة (${aired})` : `شاهدت ${seen} من ${aired}`;
    }
    if (text) {
      line.append(progress(ratio), el('span', null, text));
    }
    v.cta.replaceChildren(main, line);
  }

  /**
   * أدوات الترويسة: المفضلة ورشّح رمزين بلا كلام، و«المزيد» نقاطًا ثلاثًا تفتح دوائر تحت
   * بعضها (أتابعها، لاحقًا، علّم حلقات، أفضل 5) كل واحدة باسمها الصغير. الحالة المفعّلة بلون القسم.
   */
  function paintTools(m) {
    const v = state.view;
    if (!v) return;
    const work = () => state.detail ?? m;
    const tool = (icon, label, onClick, { pressed, filled } = {}) => {
      const b = button('aw-tool', glyph(icon, { size: 21, filled: Boolean(filled) }), onClick, label);
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(Boolean(pressed)));
      return b;
    };
    const items = [];
    if (signedIn()) {
      const fav = Boolean(account?.inCollection('favorite', m.id));
      items.push(tool('heart', fav ? 'في المفضلة' : 'المفضلة', () => {
        const now = !account?.inCollection('favorite', m.id);
        account?.setCollection('favorite', work(), now);
        paintTools(m);
        pop(v.tools.querySelector('.aw-tool'));
        toast(now ? 'في المفضلة' : 'أُزيل من المفضلة');
      }, { pressed: fav, filled: fav }));
    }
    // «رشّح» للأصدقاء وحده؛ لا «مشاركة» خارج التطبيق في صفحة العمل (قرار المالك)
    if (deps.share) items.push(tool('send', 'رشّح', () => shareCurrent()));
    // غرفة: جلسة حية الآن، فعل غير الترشيح وبأيقونته (messages/bits.js)
    if (deps.room) { const r = tool('play', 'غرفة معًا', () => deps.room({ ref: `anime:${m.id}`, title: m.title, cover: m.poster ?? m.posterSmall ?? null })); r.innerHTML = ACTION_ICON.room; items.push(r); }
    const moreBtn = tool('more', 'المزيد', () => { buildMenu(); toggleMenu(); });
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.setAttribute('aria-expanded', String(v.menu.classList.contains('open')));
    items.push(moreBtn);
    v.tools.replaceChildren(...items);
    paintMenu(m);
  }

  /** القائمة مغلقة: تُبنى بعد أن تصل الصفحة، أو عند لمس «المزيد». كانت تُبنى ثلاث مرات في كل فتح قبل أن تُرى الصفحة. */
  function paintMenu(m) {
    const v = state.view;
    if (!v) return;
    v.menuFor = m;
    if (v.menu.classList.contains('open')) return buildMenu();
    calmly(() => { if (state.view === v) buildMenu(); });
  }

  function buildMenu() {
    const v = state.view, m = v?.menuFor;
    if (!m) return;
    v.menuFor = null;
    const work = () => state.detail ?? m;
    const entry = (icon, label, onClick, { pressed = false } = {}) => {
      const b = button('aw-menu-item', `<span class="aw-menu-dot">${glyph(icon, { size: 20 })}</span><span class="aw-menu-label">${label}</span>`, () => {
        onClick();
      }, label);
      b.setAttribute('role', 'menuitem');
      if (pressed) b.setAttribute('aria-pressed', 'true');
      return b;
    };
    // الترتيب والأسماء من work-menu.js (واحدة للأقسام الثلاثة)
    const w0 = work();
    const ref = `anime:${m.id}`;
    const total = w0.aired || w0.episodes || 0;
    const movie = isMovie(w0);
    const kind = workKind('anime', { movie });
    const media = signedIn() ? deps.mediaState?.(ref) : null;
    const target = () => ({ ref, title: work().title, cover: m.posterSmall ?? m.poster ?? null, onChange: () => paintMenu(m) });
    const run = {
      library: () => {
        const now = toggleList(work());
        paintMenu(m);
        toast(now ? 'أُضيف إلى «أتابعها»' : 'أُزيل من «أتابعها»');
      },
      later: () => {
        const now = !account?.inCollection('read_later', m.id);
        account?.setCollection('read_later', work(), now);
        paintMenu(m);
        toast(now ? 'في «لاحقًا»' : 'أُزيل من «لاحقًا»');
      },
      mark: () => { closeMenu(); openMarkSheet(work(), total); },
      previous: () => { closeMenu(); movie ? toggleSeen(work(), 1) : openPreviousSheet(work(), total); paintMenu(m); },
      top: () => { closeMenu(); deps.openWorkMenu?.({ ref, title: work().title, cover: m.posterSmall ?? m.poster ?? null }); },
      options: () => { closeMenu(); deps.openWorkOptions?.(target()); },
      download: () => { closeMenu(); if (state.local?.ref === ref) deps.downloads?.manage(ref); else void openDownload(work()); },
    };
    const dl = deps.downloads;
    const spec = workMenuEntries(kind, {
      download: dl?.can(movie ? 'movie' : 'episode') ? { onDevice: dl.count(ref) } : null,
      library: inList(m.id),
      later: Boolean(account?.inCollection('read_later', m.id)),
      top: Boolean(media?.top),
      previous: movie ? epRecord(w0, 1).done : seenCountOf(w0) > 0,
      canMark: total > 0,
      signedIn: signedIn(),
    }).filter((x) => run[x.id] && (x.id !== 'previous' || movie || total > 0) && (x.id !== 'top' || deps.openWorkMenu) && (x.id !== 'options' || deps.openWorkOptions));
    const rows = spec.map((x) => entry(x.icon, x.label, run[x.id], { pressed: x.pressed }));
    rows.forEach((r, i) => r.style.setProperty('--i', String(i)));
    v.menu.replaceChildren(...rows);
  }

  /**
   * «تحميل» من قائمة ⋮: ورقة التنزيل المشتركة (downloads.js) بحلقات هذا العمل.
   * الطلب نفسه الذي يجهّز به التشغيل (نسخ العمل وهويته)، والاختيار اليدوي يثبّت الجلسة
   * على المصدر المختار وحده: لا Torrentio ولا غيره داخل مصدر مباشر لم يختره المستخدم.
   */
  async function openDownload(m) {
    const dl = deps.downloads;
    if (!dl) return;
    const movie = isMovie(m);
    const total = m.aired || m.episodes || 0;
    if (!movie && !total) return toast('لم تصل الحلقات بعد، لحظة');
    const units = movie ? [{ key: 'movie', number: 1 }] : Array.from({ length: total }, (_, i) => ({ key: `e${i + 1}`, number: i + 1 }));
    let current = 1;
    if (!movie) while (current < total && epRecord(m, current).done) current++;
    const work = {
      ref: `anime:${m.id}`, title: m.title, cover: m.poster ?? m.posterSmall ?? null,
      banner: (state.view?.id === m.id ? state.view.heroSrc : null) ?? artOf(m)?.fanart ?? m.banner ?? null,
      logo: artOf(m)?.logo ?? null, color: m.color ?? null, format: m.format ?? null,
    };
    const copiesOf = async () => (await locateWork(m))?.copies ?? [];
    dl.open({
      section: 'anime',
      kind: movie ? 'movie' : 'episode',
      work,
      snapshot: state.detail?.id === m.id ? state.detail : m,
      units,
      current: movie ? 'movie' : `e${current}`,
      sources: async () => (await copiesOf()).map((c) => ({ id: c.sourceId, name: sourceLabel(c.sourceId, { names: $ctx.SOURCE_NAMES, title: c.title }) })),
      build: async (list, choice) => {
        const copies = await copiesOf();
        // سيرفر من إضافة (تورنت، Stremio) لا نسخة له في المصادر: هوية العمل تجلبه كما في التشغيل، فلا يُحصر
        // الطلب في نسخ المصادر ولا يُرفض عمل لم تجده المصادر العربية (كان «لم نجد هذا العمل» قبل سؤال الإضافات)
        const own = choice.mode === 'manual' ? copies.filter((c) => c.sourceId === choice.sourceId) : [];
        const scoped = own.length ? own : copies;
        return list.map((u) => ({
          section: 'anime',
          kind: movie ? 'movie' : 'episode',
          work,
          unit: { key: u.key, number: u.number },
          source: { mode: choice.mode, sourceId: choice.mode === 'manual' ? choice.sourceId : null, sourceName: choice.sourceName ?? null, quality: choice.quality },
          request: { copies: withSeasonHint(m, scoped), identity: animeAddonIdentity(m, u.number), pinned: own.length > 0 || Boolean(m._sourceCopy), episode: movie ? -1 : u.number },
        }));
      },
    });
  }

  function toggleMenu(force) {
    const v = state.view;
    if (!v) return;
    const open = force ?? !v.menu.classList.contains('open');
    v.menu.classList.toggle('open', open);
    v.tools.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', String(open));
    if (open) holdMenu([v.menu, v.tools], closeMenu); else releaseMenu();
  }

  function closeMenu() {
    const v = state.view;
    if (v?.menu.classList.contains('open')) toggleMenu(false);
  }

  /** القصة: ثلاثة أسطر، بخط أصغر واتجاهها من نصّها، و«المزيد» إن كان أطول. */
  function paintAbout(m, { pending = false } = {}) {
    const v = state.view;
    if (!v) return;
    if (pending) {
      // الهيكل بمقاس القصة المطوية نفسها وسطر «المزيد» تحتها: وصول القصة لا يغيّر الارتفاع
      v.about.replaceChildren(el('span', 'an-skel an-skel-text'), el('span', 'aw-link-space'));
      v.about.classList.add('aw-about--held');
      return;
    }
    if (!m.description) {
      v.about.replaceChildren();
      v.about.hidden = true;
      return;
    }
    // التفاصيل تصل مرة ثانية بالقصة نفسها: ما يُقرأ لا يُبنى من جديد (كان يغيب إطارًا ثم يظهر من الصفر، ويطوي ما فتحه القارئ)
    if (v.aboutText === m.description && v.about.querySelector('p')) return;
    v.aboutText = m.description;
    v.about.hidden = false;
    const p = el('p', 'an-synopsis clamped', m.description);
    p.dir = 'auto';
    const more = button('aw-link', 'المزيد', () => toggleStory(p, more));
    v.about.replaceChildren(p, more);
    foldStory(p, more, { now: deps.workShown?.() === true && deps.currentPage() === 'anime' }); // صفحة تُبنى مخفية لا تُقاس
  }

  /**
   * ما يشترك فيه «المحور» والأنماط الأربعة: مصدر واحد لكل وظيفة، والنمط يختار موضعها وشكلها فقط.
   * - workFacts: «معلومات» العمل.
   * - nextAiring: موعد الحلقة القادمة من بيانات AniList (nextAiringEpisode) فقط؛ بلا موعد = null.
   * - watchLabel: نص زر المشاهدة، و«يبدأ…» لعمل لم يُعرض بعد (لا تشغيل هنا).
   */
  function workFacts(m) {
    return [
      ['الاستوديو', m.studio],
      ['الأصل', SOURCE_AR[m.source]],
      ['العرض', [m.start?.year ? [m.start.day, m.start.month ? MONTHS_AR[m.start.month - 1] : null, m.start.year].filter(Boolean).join(' ') : null, STATUS_AR[m.status]].filter(Boolean).join(' · ')],
      isMovie(m) ? ['المدة', m.duration ? `${m.duration} دقيقة` : null] : ['الحلقات', m.episodes ? `${m.episodes}${m.duration ? ` × ${m.duration} دقيقة` : ''}` : null],
      ['أسماء أخرى', [m.romaji !== m.title ? m.romaji : null, m.native].filter(Boolean).join(' · ')],
    ].filter(([, val]) => val);
  }

  function nextAiring(m, now = Date.now()) {
    if (isMovie(m)) return null;
    const n = m?.next;
    if (!n?.at || !(n.at > now)) return null;
    return { episode: n.episode ?? null, at: n.at, rel: relativeAr(n.at, now), time: meccaTime(n.at) };
  }

  function watchLabel(m) {
    const point = resumePoint(m);
    const aired = m.aired || (m.status === 'FINISHED' ? m.episodes : 0) || 0;
    const upcoming = !isMovie(m) && (m.status === 'NOT_YET_RELEASED' || (m.status === 'RELEASING' && episodeCount(m) === 0 && (m.aired === 0 || m.next?.episode === 1)));
    const label = upcoming ? (m.next ? `يبدأ ${relativeAr(m.next.at)}` : 'لم يُعرض بعد') : `${point.replay ? 'أعد مشاهدة' : point.resume ? 'تابع' : 'شاهد'} ${unitLabel(m, point.episode)}`;
    return { point, aired, upcoming, label };
  }

  /** «لم يُعرض بعد»: تنبيه بالموعد بدل التشغيل (نفس سلوك زر المحور). */
  const soonToast = (m) => toast(m.next ? `أول حلقة ${meccaTime(m.next.at)}` : 'لم يُحدَّد موعد العرض بعد');

  /** تحت الحلقات: الشخصيات، ما يكمل القصة، «إذا عجبك هذا»، والمعلومات. */
  function paintBelow(m) {
    const v = state.view;
    if (!v) return;
    v.below = true;
    const blocks = [];
    if (m.characters?.length) {
      const s = el('section', 'aw-cast');
      s.dataset.reveal = '';
      const head = el('div', 'an-rail-head');
      head.append(el('h2', null, 'الشخصيات'));
      const strip = el('div', 'an-strip aw-cast-strip');
      for (const c of m.characters.slice(0, 16)) {
        const p = el('div', 'aw-person');
        const face = el('span', 'aw-face');
        face.append(image(c.image, 'an-img', { position: 'center 20%' }));
        const name = el('span', 'aw-person-name', c.name);
        name.dir = 'auto';
        p.append(face, name);
        if (c.voice) {
          const va = el('span', 'aw-person-va', c.voice);
          va.dir = 'auto';
          p.append(va);
        }
        strip.append(p);
      }
      s.append(head, strip);
      blocks.push(s);
    }
    const others = (m.relations ?? []).filter((r) => r.relation !== 'الجزء السابق' && r.relation !== 'الجزء التالي');
    const world = [...(m.relations ?? []).filter((r) => r.relation === 'الجزء السابق' || r.relation === 'الجزء التالي'), ...others];
    if (world.length) blocks.push(rail('من نفس العالم', { shelf: null, items: world, card: (r) => posterCard(r) }));
    if (m.recommendations?.length) blocks.push(rail('إذا عجبك هذا', { shelf: null, items: m.recommendations, card: (r) => posterCard(r) }));
    const facts = workFacts(m);
    if (facts.length) {
      const s = el('section', 'aw-info');
      s.dataset.reveal = '';
      s.append(el('h2', null, 'معلومات'));
      const dl = el('dl');
      for (const [k, val] of facts) {
        const dd = el('dd', null, val);
        dd.dir = 'auto';
        dl.append(el('dt', null, k), dd);
      }
      s.append(dl);
      blocks.push(s);
    }
    v.more.replaceChildren(...blocks);
  }

  function setSeen(m, n, on) {
    const all = localWatch();
    const w = all[m.id] ?? { id: m.id, episodes: {} };
    Object.assign(w, { title: m.title, poster: m.posterSmall ?? m.poster, banner: m.banner, color: m.color });
    updateSeenRecord(w, n, on);
    all[m.id] = w;
    saveWatch(all);
  }

  function updateSeenRecord(w, n, on) {
    w.episodes ??= {};
    const prev = w.episodes[n] ?? {position:0,duration:0};
    if (on) w.episodes[n] = {...prev,done:true,at:prev.at ?? Date.now()};
    else if (prev.position > 0 || prev.duration > 0) w.episodes[n] = {...prev,done:false};
    else delete w.episodes[n];
  }

  function markSeenRange(m, from, to, on) {
    const range=normalizeEpisodeRange(from,to,episodeCount(m));
    if (!range.count) return 0;
    const keys=[];
    for(let n=range.from;n<=range.to;n++)keys.push(n);
    // سجل الجهاز يتبع دائمًا (تابع المشاهدة والعدّاد يقرآنه)، بلا أن يُفقد موضع توقف أو مدة
    const all=localWatch(), w=all[m.id]??{id:m.id,episodes:{}};
    Object.assign(w,{title:m.title,poster:m.posterSmall??m.poster,banner:m.banner,color:m.color});
    w.episodes??={};
    const changedHere=applyLocalMarks(w.episodes,keys.map(String),on);
    // مؤشر التشغيل الحقيقي (w.episode) لا يتغيّر: «تابع» يتخطى المعلّم عبر isSeen في resumeEpisode
    if(changedHere){all[m.id]=w;saveWatch(all);}
    return signedIn() ? account.markRange(m,range.from,range.to,on) : changedHere;
  }

  /**
   * «شوهدت»: حسابك هو المرجع متى سجّلت دخولك (كل أجهزتك، والإلغاء يلغي فعلًا)،
   * وسجل هذا الجهاز لمن لم يسجّل. سجل الجهاز القديم يُرحَّل للحساب مرة واحدة.
   */
  const seenEp = (m, n, e) => (signedIn() ? account.isSeen(m.id, n) : Boolean(e?.done));

  const epRecord = (m, n) => {
    const e = localWatch()[m.id]?.episodes?.[n];
    return { position: 0, duration: 0, ...(e ?? {}), done: seenEp(m, n, e) };
  };

  return { artOf, buildWork, epRecord, fillWork, heroAhead, heroMemory, markSeenRange, meccaTime, paintCta, paintHero, paintLogo, paintLook, paintSide, resumePoint, seenCountOf, setSeen, settleWork };
}
