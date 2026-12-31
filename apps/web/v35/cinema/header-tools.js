// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { foldStory, toggleStory } from '../story.js';
import { ACTION_ICON } from '../messages/bits.js';
import { addonName } from '../server-sheet.js';
import { glyph, iconButton } from '../icons.js';
import { pop, stripIn } from '../motion.js';
import * as engine from '../../lib/anime-engine.js';
import { castKey, castPhotos, catalog, displayTitle } from '../../lib/cinema-meta.js';
import { whenSeen } from '../arrival.js';
import { logoOfImdb } from '../../lib/together/art.js';
import { mountDepth } from '../depth.js';
import { workStyleOf } from '../appearance.js';
import { buildMarkSheet } from '../episode-marks.js';
import { workKind, workMenuEntries } from '../work-menu.js';
import { holdMenu, releaseMenu } from '../watch-menu.js';
import { weave } from '../motion-system.js';
import { createSeasonFirst, episodesAr, seasonNext } from './season-first.js';

export function createCinemaHeaderTools(ctx) {
  const { SOURCE_NAMES, arabize, cachedOverview, cinemaStorageSection, deps, descriptor, el, epSeen, facts, image, inList, locateHandle, markEpisodes, me, paintSources, play, playKey, q, rail, refOf, remainingAr, rememberType, resumePoint, rows, runtimeAr, seasonSeen, seasonsAr, slim, startWarm, text, titleMark, toast, toggleList, watchAll } = ctx;
  // live: button, genreAr, state, sync, types

  const seasonFirst = createSeasonFirst(ctx);

  // ───────────── أدوات الترويسة (نفس نظام aw-tools/aw-menu في الأنمي) ─────────────
  let toolsView = null;

  const inLater = (id) => rows('collections', (r) => r.kind === 'read_later' && r.series_ref === refOf(id) && r.member).length > 0;

  function paintCinemaTools(m) {
    const v = toolsView;
    if (!v || v.m.id !== m.id) return;
    const tool = (icon, label, onClick, { pressed, filled } = {}) => {
      const b = ctx.button('aw-tool', glyph(icon, { size: 21, filled: Boolean(filled) }), onClick, label);
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(Boolean(pressed)));
      return b;
    };
    const fav = inList('fav', m.id);
    const items = [tool('heart', fav ? 'في المفضلة' : 'المفضلة', () => {
      const on = toggleList('fav', ctx.state.detail?.id === m.id ? ctx.state.detail : m);
      paintCinemaTools(m);
      pop(v.tools.querySelector('.aw-tool'));
      toast(on ? 'أُضيف إلى المفضلة' : 'أُزيل من المفضلة');
    }, { pressed: fav, filled: fav })];
    if (deps.share) items.push(tool('send', 'رشّح', () => deps.share({ ref: `cinema:${playKey(m, m.type === 'series' ? ctx.state.season : null)}`, title: displayTitle(m), cover: m.poster ?? null })));
    if (deps.room) { const r = tool('play', 'غرفة معًا', () => deps.room({ ref: `cinema:${playKey(m, m.type === 'series' ? ctx.state.season : null)}`, title: displayTitle(m), cover: m.poster ?? null, wide: m.background ?? null })); r.innerHTML = ACTION_ICON.room; items.push(r); }
    const more = tool('more', 'المزيد', () => { buildCinemaMenu(); toggleCinemaMenu(); });
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', String(v.menu.classList.contains('open')));
    items.push(more);
    v.tools.replaceChildren(...items);
    paintCinemaMenu(m);
  }

  /** القائمة مغلقة: تُبنى بعد أن تصل الصفحة، أو عند لمس «المزيد» (كما في الأنمي والمانجا). */
  function paintCinemaMenu(m) {
    const v = toolsView;
    if (!v || v.m.id !== m.id) return;
    v.menuFor = m;
    if (v.menu.classList.contains('open')) return buildCinemaMenu();
    calmly(() => { if (toolsView === v) buildCinemaMenu(); });
  }

  function buildCinemaMenu() {
    const v = toolsView, m = v?.menuFor;
    if (!m) return;
    v.menuFor = null;
    const work = () => (ctx.state.detail?.id === m.id ? ctx.state.detail : m);
    const entry = (icon, label, onClick, pressed = false) => {
      const b = ctx.button('aw-menu-item', `<span class="aw-menu-dot">${glyph(icon, { size: 20 })}</span><span class="aw-menu-label">${label}</span>`, onClick, label);
      b.setAttribute('role', 'menuitem');
      if (pressed) b.setAttribute('aria-pressed', 'true');
      return b;
    };
    // الترتيب والأسماء من work-menu.js (واحدة للأقسام الثلاثة). `library` اسمه «أتابعها» لا «قائمتي»
    const w0 = work();
    const movie = w0.type === 'movie';
    const kind = workKind('cinema', { movie });
    const ref = refOf(m.id);
    const media = me() ? deps.mediaState?.(ref) : null;
    const seasons = (w0.seasons ?? []).filter((s) => s.episodes?.length);
    const seenAny = movie ? epSeen(w0, 0, 1) : seasons.some((s) => seasonSeen(w0, s) > 0);
    const target = () => ({ ref, title: displayTitle(m), cover: m.poster ?? null, onChange: () => paintCinemaMenu(m) });
    const run = {
      library: () => {
        const on = toggleList('later', work());
        paintCinemaMenu(m);
        toast(on ? 'أُضيف إلى «أتابعها»' : 'أُزيل من «أتابعها»');
      },
      later: () => {
        const later = inLater(m.id);
        rememberType(work());
        ctx.sync?.enqueue('readLater.set', { ...descriptor(work()), member: !later });
        paintCinemaMenu(m);
        toast(!later ? 'في «لاحقًا»' : 'أُزيل من «لاحقًا»');
      },
      mark: () => { toggleCinemaMenu(false); startMarking(work()); },
      previous: () => {
        toggleCinemaMenu(false);
        if (movie) {
          const on = !epSeen(work(), 0, 1);
          markEpisodes(work(), 0, [1], on);
          refreshMarks(work());
          toast(on ? 'علّمته مشاهدًا' : 'أُلغيت مشاهدته');
          paintCinemaMenu(m);
        } else openPreviousSheet(work());
      },
      top: () => { toggleCinemaMenu(false); deps.openWorkMenu?.({ ref: `cinema:${m.id}`, title: displayTitle(m), cover: m.poster ?? null }); },
      options: () => { toggleCinemaMenu(false); deps.openWorkOptions?.(target()); },
      download: () => { toggleCinemaMenu(false); if (ctx.state.local?.ref === ref) deps.downloads?.manage(ref); else void openDownload(work()); },
    };
    const dl = deps.downloads;
    const list = workMenuEntries(kind, {
      download: dl?.can(movie ? 'movie' : 'episode') ? { onDevice: dl.count(ref) } : null,
      library: inList('later', m.id),
      later: me() ? inLater(m.id) : false,
      top: Boolean(media?.top),
      previous: seenAny,
      canMark: seasons.length > 0,
      signedIn: Boolean(me()),
    })
      .filter((x) => (x.id !== 'previous' || movie || seasons.length) && (x.id !== 'top' || deps.openWorkMenu) && (x.id !== 'options' || deps.openWorkOptions) && (x.id !== 'download' || movie || seasons.length))
      .map((x) => entry(x.icon, x.label, run[x.id], x.pressed));
    list.forEach((r, i) => r.style.setProperty('--i', String(i)));
    v.menu.replaceChildren(...list);
  }

  /**
   * «تحميل» للفيلم أو المسلسل: ورقة التنزيل المشتركة بمواسم العمل المعروضة فعلًا.
   * نسخ كل موسم من البحث نفسه الذي يجهّز به التشغيل، والهوية نفسها (IMDb/الموسم/الحلقة).
   * اليدوي يثبّت الجلسة على المصدر المختار وحده.
   */
  async function openDownload(m) {
    const dl = deps.downloads;
    if (!dl) return;
    const movie = m.type === 'movie';
    const now = Date.now();
    const seasons = movie ? [] : (m.seasons ?? []).filter((s) => s.n !== 0 && s.episodes?.length);
    const units = movie
      ? [{ key: 'movie', number: 1 }]
      : seasons.flatMap((s) => s.episodes.filter((e) => !(e.released && e.released > now)).map((e) => ({ key: `s${s.n}e${e.n}`, number: e.n, season: s.n, title: e.name ?? e.title ?? null })));
    if (!units.length) return toast('لم تصل الحلقات بعد، لحظة');
    const point = movie ? null : resumePoint(m);
    const work = {
      ref: refOf(m.id), title: displayTitle(m), cover: m.poster ?? null, banner: m.background ?? null, logo: m.logo ?? null,
      color: m.color ?? null, year: m.year ?? null, format: movie ? 'MOVIE' : 'SERIES',
    };
    const identityFor = (season, n) => ({ canonicalId: m.canonicalId ?? `cinema:${m.id}`, kind: m.type, externalIds: m.externalIds ?? { imdb: /^tt\d+$/.test(m.id) ? m.id : null }, season, episode: n });
    const copiesFor = async (season) => {
      const h = locateHandle(m, season);
      const found = h.pinned ? await h.first : await engine.firstAvailableCopies(h.first, engine.withAddonCopies([], identityFor(season, 1)));
      return { copies: found.copies ?? [], pinned: Boolean(h.pinned) };
    };
    const firstSeason = movie ? undefined : ctx.state.season ?? point?.season ?? seasons[0]?.n;
    dl.open({
      section: 'cinema',
      kind: movie ? 'movie' : 'episode',
      work,
      snapshot: m,
      units,
      seasons: movie ? undefined : seasons.map((s) => ({ n: s.n, label: `الموسم ${s.n}` })),
      season: firstSeason,
      current: movie ? 'movie' : `s${firstSeason}e${point && point.season === firstSeason ? point.episode : 1}`,
      sources: async () => (await copiesFor(firstSeason)).copies.map((c) => ({ id: c.sourceId, name: c.sourceId.startsWith('addon|') ? addonName(c.sourceId) : SOURCE_NAMES[c.sourceId] ?? c.sourceName ?? c.sourceId })),
      build: async (list, choice) => {
        const bySeason = new Map();
        for (const u of list) {
          const k = movie ? 0 : u.season;
          if (!bySeason.has(k)) bySeason.set(k, []);
          bySeason.get(k).push(u);
        }
        const specs = [];
        for (const [season, group] of bySeason) {
          const { copies, pinned } = await copiesFor(movie ? undefined : season);
          // سيرفر من إضافة (تورنت، Stremio) يأتي بهوية العمل كما في التشغيل: لا حصر في نسخ المصادر ولا رفض
          const own = choice.mode === 'manual' ? copies.filter((c) => c.sourceId === choice.sourceId) : [];
          const scoped = own.length ? own : copies;
          const prepared = movie ? scoped : scoped.map((c) => ({ ...c, requestedSeason: season }));
          for (const u of group) {
            specs.push({
              section: 'cinema',
              kind: movie ? 'movie' : 'episode',
              work,
              unit: { key: u.key, number: movie ? null : u.number, season: movie ? null : season, title: u.title ?? null },
              source: { mode: choice.mode, sourceId: choice.mode === 'manual' ? choice.sourceId : null, sourceName: choice.sourceName ?? null, quality: choice.quality },
              request: { copies: prepared, identity: identityFor(movie ? undefined : season, movie ? undefined : u.number), pinned: own.length > 0 || pinned, episode: movie ? -1 : u.number },
            });
          }
        }
        return specs;
      },
    });
  }

  function toggleCinemaMenu(force) {
    const v = toolsView;
    if (!v) return;
    const open = force ?? !v.menu.classList.contains('open');
    v.menu.classList.toggle('open', open);
    v.bar.classList.toggle('menu-open', open);
    v.tools.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', String(open));
    if (open) holdMenu([v.menu, v.tools], () => toggleCinemaMenu(false)); else releaseMenu();
  }

  /** بعد تعليم حلقات: الحلقات والعدّاد وزر المشاهدة يتحدّثون في مكانهم (لا إعادة رسم للصفحة). */
  function refreshMarks(m) {
    const eps = q('cinemaEpisodes');
    if (eps && ctx.state.detail?.id === m.id) renderEpisodes(eps, m);
    const main = q('cinemaPlay');
    // «الموسم أولًا»: الزر للموسم المفتوح، ورسم الحلقات أعلاه حدّثه
    if (main && m.type === 'series' && !main.closest('.cn-detail')?.querySelector('#cinemaSeason')) {
      const p = resumePoint(m);
      const many = (m.seasons ?? []).filter((s) => s.n !== 0).length > 1;
      const span = main.querySelector('span');
      if (span) span.textContent = `${p.resume ? 'تابع' : 'شاهد'} الحلقة ${p.episode}${many ? ` · الموسم ${p.season}` : ''}`;
    }
  }

  /** «علّم حلقات» من قائمة ⋮: ورقة التحديد المشتركة مع الأنمي، بموسم قابل للتبديل. */
  /** «شاهدته سابقًا» للمسلسل: كل ما عُرض في مواسمه (بلا الإضافات) دفعة واحدة، أو مدى من ورقة التعليم. */
  function openPreviousSheet(m) {
    const now = Date.now();
    const seasons = (m.seasons ?? []).filter((s) => s.n !== 0 && s.episodes?.length);
    const aired = (s) => s.episodes.filter((e) => !(e.released && e.released > now)).map((e) => e.n);
    const total = seasons.reduce((n, s) => n + aired(s).length, 0);
    const seen = seasons.reduce((n, s) => n + seasonSeen(m, s), 0);
    deps.openSheet((body) => {
      body.append(el('h3', null, 'مشاهدتك لهذا العمل'));
      const note = el('p', null, seen ? `علّمت ${seen} من ${total} حلقة.` : 'شاهدته من قبل؟ علّم ما شاهدته ويظهر في سجلّك.');
      note.style.marginBottom = '8px';
      body.append(note);
      const item = (icon, label, onClick) => ctx.button('sheet-item', `${glyph(icon)}<span>${label}</span>`, onClick, label);
      body.append(
        item('check', 'نعم، كله', () => {
          deps.closeSheet();
          let n = 0;
          for (const s of seasons) n += markEpisodes(m, s.n, aired(s), true);
          refreshMarks(m);
          toast(n ? `علّمت ${n} حلقة مشاهدة` : 'كلها مشاهدة من قبل');
        }),
        item('eye', 'من حلقة إلى حلقة', () => { deps.closeSheet(); setTimeout(() => startMarking(m), 0); }),
      );
    }, { tone: 'cinema' });
  }

  function startMarking(m) {
    const seasons = (m.seasons ?? []).filter((s) => s.episodes.length);
    if (!seasons.length) return;
    let season = seasons.find((s) => s.n === ctx.state.season) ?? seasons.find((s) => s.n !== 0) ?? seasons[0];
    const totalOf = (s) => s.episodes.length;
    deps.openSheet((body) => {
      const local = watchAll()[m.id]?.episodes;
      let last = 0;
      season.episodes.forEach((e, i) => { if (epSeen(m, season.n, e.n, local)) last = i + 1; });
      buildMarkSheet(body, {
        el,
        button: ctx.button,
        title: displayTitle(m),
        kicker: null,
        total: totalOf(season),
        start: Math.min(totalOf(season), last + 1),
        seasons: seasons.map((s) => ({ n: s.n, label: s.n === 0 ? 'إضافات' : `الموسم ${s.n}`, total: totalOf(s) })),
        season: season.n,
        onSeason: (n) => { season = seasons.find((s) => s.n === n) ?? season; },
        count: () => seasonSeen(m, season),
        apply: (nums, on) => {
          // أرقام الورقة ترتيبية (1..عدد حلقات الموسم) → أرقام الحلقات الفعلية في الموسم
          const real = nums.map((i) => season.episodes[i - 1]?.n).filter((n) => n != null);
          const n = markEpisodes(m, season.n, real, on);
          if (ctx.state.season !== season.n && m.type === 'series') ctx.state.season = season.n;
          refreshMarks(m);
          return n;
        },
      });
    }, { tone: 'cinema' });
  }

  let unbindHero = null;

  function renderDetail(m, { partial = false } = {}) {
    const page = q('cinema');
    let wrap = el('article', 'cn-detail');
    // نمط الصفحة (الإعدادات ← المظهر): الوظائف والعناصر واحدة، والنمط يرتّبها ويلبسها (cinema-looks.css)
    // «النمط الموحد» (الإعدادات): هيكل «الحالي» بلبوس unified-look.css، بلا عمق تمرير
    const unified = deps.unifiedLook?.() ?? false;
    const look = unified ? 'current' : workStyleOf('cinema');
    wrap.dataset.style = look;
    // «الموسم أولًا»: المواسم علب على رف (season-first.js)؛ والفيلم في النمط نفسه مشهد واحد بلا مواسم
    const world = look === 'series' && !unified;
    const seasons = world && m.type === 'series' && !partial ? (m.seasons ?? []).filter((s) => s.episodes.length) : [];
    const season = seasons.find((s) => s.n === ctx.state.season) ?? seasons[0] ?? null;
    // تفاصيله لم تصل: مكان الرف محجوز بملصق البطاقة، فلا تتبدل الصفحة من مشهد إلى رف أمام العين
    const waits = world && partial && m.type === 'series';
    if (unified) wrap.dataset.unified = '';

    const bar = el('div', 'cn-detail-bar');
    bar.dataset.motionFixed = ''; // شريط ثابت: لا يندفع مع المحتوى (page-motion.js)
    bar.innerHTML = iconButton('back', 'رجوع', { act: 'goBack' });
    // حين تنطوي الخلفية مع التمرير: الترويسة صلبة والشعار (أو الاسم) صغيرًا فيها
    const barTitle = el('div', 'cn-bar-title');
    barTitle.append(text('span', 'cn-bar-text', displayTitle(m)));
    if (m.logo) {
      const small = new Image();
      small.alt = '';
      small.className = 'cn-bar-logo';
      small.onload = () => whenSeen(barTitle, () => barTitle.classList.add('has-logo'));
      small.src = m.logo;
      barTitle.prepend(small);
    }
    // أدوات العمل في الترويسة بنظام صفحة عمل الأنمي: كبسولة (المفضلة، رشّح، ⋮) وقائمة ⋮ تحتها
    const tools = el('div', 'aw-tools cn-tools');
    const menu = el('div', 'aw-menu cn-menu');
    menu.setAttribute('role', 'menu');
    bar.append(barTitle, tools, menu);
    if (toolsView?.menu.classList.contains('open')) releaseMenu();
    toolsView = { m, bar, tools, menu };
    paintCinemaTools(m);

    // الخلفية تُحسم قبل العرض: المحفوظة لهذا العمل، أو خلفيته بعد وصول التفاصيل. الرسم الأولي
    // (البطاقة فقط) لا يعرض الملصق ثم يستبدله؛ هيكل بمقاس الخلفية حتى تُحسم، وتلاشٍ واحد
    // نفس العمل (البطاقة ← التفاصيل): صندوق الخلفية نفسه يبقى في مكانه أثناء انتقال الصفحة
    const priorArt = q('cinema')?.querySelector('.cn-detail-art');
    const art = priorArt && priorArt.dataset.work === String(m.id) ? priorArt : el('div', 'cn-detail-art');
    art.dataset.work = String(m.id);
    const remembered = cinemaStorageSection().heroPick.get(m.id);
    // الموحد: البطل ملصق العمل نفسه من أول رسم (قرار المالك: لا بحث عن صور أخرى)، لا الخلفية
    // الموحد: الملصق بلا قص (قرار المالك، لوحة 12 نوفمبر). ملصق IMDb الصغير (240px) ممدودًا بعرض الشاشة كان سبب
    // الغبش؛ الملصق الكبير بمعرّف IMDb (نسبته 2:3 كإطار البطل) من أول رسم، وبدائله عند الفشل فقط. لا تبديل بعد الظهور.
    const unifiedWant = /^tt\d+$/.test(String(m.id)) ? `https://images.metahub.space/poster/large/${m.id}/img`
      : m.poster ? m.poster.replace(/(metahub\.space\/poster)\/(?:small|medium)\//, '$1/large/') : null;
    const want = season || (world && m.type !== 'movie') ? null : unified ? unifiedWant : remembered ?? (partial ? null : m.background ?? m.poster);
    const prior = art === priorArt ? art.querySelector('.cn-img') : null;
    let backdrop = null;
    if (prior && prior.dataset.want === want && (prior.classList.contains('loaded') || prior.classList.contains('kept'))) {
      // نفس الصورة من الرسم السابق (البطاقة ← التفاصيل): تُنقل كما هي بلا إعادة تحميل ولا وميض
      backdrop = prior;
      backdrop.classList.add('kept');
    } else if (want) {
      backdrop = unified
        ? image(want, 'cn-img', { eager: true, fallback: [m.poster && m.poster.replace(/(metahub\.space\/poster)\/small\//, '$1/medium/'), m.poster].filter((u) => u && u !== want) })
        : image(want, 'cn-img', { eager: true, hero: !remembered, ...(remembered ? { fallback: [m.background, m.poster].filter((u) => u && u !== want) } : {}) });
      // الخلفية المحفوظة لم تُحمَّل (رابط مات): تُنسى، والبدائل أعلاه (خلفية العمل ثم ملصقه) تظهر مكانها
      if (remembered && !unified) backdrop.addEventListener('error', () => cinemaStorageSection().heroPick.drop(m.id), { once: true });
      backdrop.dataset.want = want;
      backdrop.addEventListener('load', () => {
        if (!unified && (!partial || remembered)) cinemaStorageSection().heroPick.set(m.id, backdrop.currentSrc || backdrop.src);
      }, { once: true });
    }
    if (season) art.replaceChildren(); // الرف بصوره مكان المشهد
    else if (world) {
      const scene = el('div', 'cn-sw-scene');
      if (backdrop) scene.append(backdrop);
      // قبل أن تصل التفاصيل: ضوء ملصق البطاقة التي ضغطتها، ثم تتفتح صورة الموسم فوقه
      else if (m.poster) scene.append(image(m.poster, 'cn-sw-haze', { eager: true }));
      art.replaceChildren(scene);
    }
    else if (backdrop !== prior || art.querySelector(':scope > .cn-sw-scene')) art.replaceChildren(...(backdrop ? [backdrop] : []));
    // هيكل الخلفية يبقى تحتها حتى تكتمل فوقه: رفعه لحظة وصولها كان يعتم مكانها قبل أن تظهر
    if (!backdrop || season) art.classList.toggle('cn-wait', !season);
    else if (art.classList.contains('cn-wait')) {
      const off = () => setTimeout(() => { if (backdrop.isConnected) art.classList.remove('cn-wait'); }, 460);
      if (backdrop.complete && backdrop.naturalWidth) off(); else backdrop.addEventListener('load', off, { once: true });
    }

    let body = el('div', 'cn-detail-body');
    body.id = 'cinemaBody';
    // «الملصق» و«العرض الأول» (نسخة المحور): ملصق العمل نفسه في الوسط على حافة الخلفية (مقاس محجوز)
    if (look === 'poster' || look === 'premiere') {
      const card = el('div', 'cn-look-poster');
      if (m.poster) card.append(image(m.poster, 'cn-img', { eager: true }));
      body.append(card);
    }
    // الشعار نفسه في الرسم الثاني (البطاقة ثم التفاصيل): عقدته تنتقل كما هي. كان يُبنى من جديد فيغيب وهو ظاهر ثم يعود
    const told = JSON.stringify([m.id, displayTitle(m), m.logo || logoOfImdb(m.id) || '']), before = q('cinema')?.querySelector('.cn-detail-mark');
    const mark = before?.dataset.told === told ? before : titleMark(m, 'cn-detail-mark');
    mark.dataset.told = told;
    body.append(season || waits ? seasonFirst.head(m, mark) : mark);
    // قبل حسم النوع لا يُكتب «فيلم/مسلسل» من البطاقة (قد تكون محفوظة بنوع خاطئ)، فلا ينقلب أمامك
    const line = facts(partial && !ctx.types[m.id] ? { ...m, type: null } : m, { runtime: true });
    if (m.type === 'series' && m.seasons) line.append(el('span', null, seasonsAr(m.seasons.filter((s) => s.n !== 0).length)));
    if (season) body.append(seasonFirst.shelf(m, seasons, (n) => openSeason(body.querySelector('#cinemaEpisodes'), m, n))); else if (waits) body.append(seasonFirst.waiting(m)); else body.append(line);
    // سطر الأنواع محجوز حتى قبل وصول التفاصيل (لا يظهر فجأة فيدفع زر المشاهدة)
    const genres = el('p', 'cn-genre-line', m.genres?.length ? m.genres.slice(0, 4).map(ctx.genreAr).join(' · ') : '');
    if (!season && !waits) body.append(genres);
    // «الشريط العريض»: كريدت العمل بدل سطر الحقائق (السنة، المدة أو المواسم، التقييم، الإخراج)
    if (look === 'marquee') body.append(creditsOf(m));

    if (!partial) {
      const point = resumePoint(m);
      const many = (m.seasons ?? []).filter((s) => s.n !== 0).length > 1;
      const label = m.type === 'movie' ? (point.resume ? 'أكمل الفيلم' : 'شاهد الفيلم') : `${point.resume ? 'تابع' : 'شاهد'} الحلقة ${point.episode}${many ? ` · الموسم ${point.season}` : ''}`;
      const main = ctx.button('cn-btn cn-btn--play cn-btn--block', `${glyph('play', { size: 20, filled: true })}<span>${label}</span>`, () => {
        const p = resumePoint(m);
        play(m, p.season, p.episode, p.position);
      });
      main.id = 'cinemaPlay';
      if (look === 'premiere') stillCard(main, m, point);
      body.append(main);
      if (!season && point.record && !point.record.done && point.record.duration) {
        const ratio = Math.min(1, point.record.position / point.record.duration);
        const p = el('div', 'cn-resume');
        const track = el('span', 'cn-progress');
        const fill = el('i');
        fill.style.width = `${(ratio * 100).toFixed(1)}%`;
        track.append(fill);
        p.append(track, el('span', null, remainingAr(point.record.position, point.record.duration) ?? ''));
        body.append(p);
      }

      const sources = el('div', 'cn-sources');
      sources.id = 'cinemaSources';
      body.append(sources);

      if (m.description) {
        // القصة بالعربية: المحفوظ فورًا، وإلا الأصل يُقرأ حتى تصل من الخادم
        const about = el('section', 'cn-about');
        const ar = cachedOverview(m.id, m.description);
        const p = el('p', `cn-synopsis clamped${ar ? '' : ' cn-pending'}`, ar ?? m.description);
        p.dataset.overview = m.id;
        p.dir = ar ? 'rtl' : 'ltr';
        const more = ctx.button('cn-link', 'المزيد', () => toggleStory(p, more));
        about.append(p, more);
        foldStory(p, more);
        body.append(about);
      }

      if (m.type === 'series') {
        const eps = el('section', 'cn-episodes');
        eps.id = 'cinemaEpisodes';
        // الأنماط الجديدة: المسلسل مقسوم على مواسم، فالمواسم والحلقات ثانيًا بعد التشغيل مباشرة (قبل القصة)
        const about = look !== 'current' ? body.querySelector(':scope > .cn-about') : null;
        if (about) about.before(eps); else body.append(eps);
        renderEpisodes(eps, m);
      }

      // البطولة: دوائر بصور الممثلين (Wikidata). نجوم Cinemeta أولًا بترتيبه، ثم بقية طاقم
      // Wikidata الذين لهم صورة حتى 10؛ والحرف الأول مكان الصورة حتى تصل أو إن لم توجد
      const sec = el('section', 'cn-cast');
      sec.append(el('h2', 'cn-section-title', 'البطولة'));
      const strip = el('div', 'cn-cast-strip');
      sec.append(strip);
      const faces = new Map();
      const addPerson = (name, src = null) => {
        const key = castKey(name);
        if (!key || faces.has(key) || faces.size >= 10) return;
        const person = el('div', 'cn-person');
        const face = el('span', 'cn-face', String(name).trim().charAt(0));
        person.append(face, text('span', 'cn-person-name', name, 'ltr'));
        strip.append(person);
        faces.set(key, face);
        if (src) putFace(face, src);
      };
      const putFace = (face, src) => {
        // بلا loading=lazy: صورة كسولة لم تُضف للصفحة بعد لا تُحمَّل أبدًا
        const img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.onload = () => whenSeen(face, () => face.replaceChildren(img));
        img.src = src;
      };
      for (const name of (m.cast ?? []).slice(0, 10)) addPerson(name);
      sec.hidden = !faces.size;
      body.append(sec);
      void castPhotos(m.id).then((photos) => whenSeen(sec, () => {
        if (!sec.isConnected) return;
        // لا صورة لأحد: الأسماء نفسها بحجم يُقرأ، لا حروف في دوائر رمادية
        sec.classList.toggle('cn-cast--names', !photos.size);
        for (const [key, face] of faces) if (photos.has(key)) putFace(face, photos.get(key).src);
        for (const { name, src } of photos.values()) addPerson(name, src);
        sec.hidden = !faces.size;
      }));
      if (m.director?.length) {
        const dl = el('dl', 'cn-credits');
        dl.append(el('dt', null, 'الإخراج'), text('dd', null, m.director.join('، ')));
        body.append(dl);
      }
      const similarHost = el('div', 'cn-similar');
      similarHost.id = 'cinemaSimilar';
      if (alike?.id === m.id && alike.list.length && (!deps.arriving?.('cinema') || deps.isReopening?.())) similarHost.append(rail('قد يعجبك', alike.list.map(slim), undefined, { shelf: null }));
      body.append(similarHost);
    } else {
      body.append(el('div', 'cn-skel cn-skel-btn'), el('div', 'cn-skel cn-skel-line'), el('div', 'cn-skel cn-skel-line short'));
    }

    if (world && !partial) {
      // «عن العمل» بعد الحلقات: حقائق المسلسل كله وأنواعه وقصته في مكان واحد، والأعلى للموسم المفتوح
      const about = body.querySelector('.cn-about') ?? el('section', 'cn-about');
      about.prepend(el('h2', 'cn-section-title', m.type === 'movie' ? 'القصة' : 'عن المسلسل'), ...(season ? [line, genres] : []));
      const eps = body.querySelector('#cinemaEpisodes');
      if (season && eps) eps.after(about);
      wrap.classList.add('cn-sw');
      wrap.classList.toggle('cn-sp-page', Boolean(season));
    } else if (world) { wrap.classList.add('cn-sw'); wrap.classList.toggle('cn-sp-page', waits); }
    // رسم ثانٍ للعمل نفسه بالنمط نفسه: صفحته وجسمها باقيان، ويدخلهما ما تغيّر. تبديل الجسم كله كان يُدخل الباقي منه من الصفر
    const live = page.querySelector(':scope > .cn-detail');
    if (live && art === priorArt && live.contains(art) && live.dataset.style === look && ('unified' in live.dataset) === unified) {
      const at = live.querySelector(':scope > .cn-detail-body');
      at.replaceChildren(...body.childNodes);
      live.className = wrap.className;
      live.querySelector(':scope > .cn-detail-bar').replaceWith(bar);
      wrap = live;
      body = at;
    } else {
      wrap.append(bar, art, body);
      page.replaceChildren(wrap);
    }
    const shelf = season ? body.querySelector('#cinemaSeason') : null;
    if (shelf) {
      seasonFirst.paint(wrap, m, seasons, season);
      seasonFirst.center(shelf, false);
    }
    unbindHero?.();
    // العمق مع التمرير من depth.js (نفس محرك الأنمي): CSS على المؤلِّف + طبقات الانزلاق من الصف نفسه
    unbindHero = mountDepth('cinema', unified ? 'unified' : look, {
      hero: shelf ?? art, bar, scope: unified ? '.v35 .cn-detail[data-style][data-unified]' : `.v35 .cn-detail[data-style='${look}']`, styleId: 'cn-motion', prefix: 'cn',
      hostOf: (h) => h?.closest('.cn-detail'), spanOf: () => (unified ? art.offsetHeight || 300 : Math.max(1, (shelf ?? art).offsetHeight - bar.offsetHeight)),
      active: () => deps.currentPage() === 'cinema' && ctx.state.detail?.id === m.id,
    });
    if (!partial && ctx.state.local?.ref !== refOf(m.id)) {
      const season = m.type === 'series' ? ctx.state.season : null;
      calmly(() => { if (ctx.state.detail?.id === m.id) startWarm(m); });
      // قطعتان لا تُريان في أول نظرة، وعمل صفحة غادرها صاحبها لا يُسأل عنه
      calmly(() => { if (ctx.state.detail?.id === m.id) void paintSources(m, season); });
      calmly(() => { if (ctx.state.detail?.id === m.id) void arabize(m, season); });
    }
  }

  /** «قد يعجبك»: الأشهر من نفس النوع الأول، بلا العمل نفسه. */
  let alike = null; // آخر «قد يعجبك» وعمله: الصفحة يُعاد رسمها بعد إغلاق المشغّل فكان الصف يختفي
  async function similar(m, token) {
    const genre = m.genres?.[0];
    if (!genre) return;
    try {
      const list = (await catalog(m.type, 'top', { genre })).filter((x) => x.id !== m.id).slice(0, 14);
      if (token !== ctx.state.token) return;
      const host = q('cinemaSimilar');
      alike = { id: m.id, list };
      if (host && list.length) calmly(() => { if (host.isConnected) host.replaceChildren(rail('قد يعجبك', list.map(slim), undefined, { shelf: null })); });
    } catch {
      // إضافة لا تُفشل الصفحة
    }
  }

  /**
   * «العرض الأول» = المحور في الأنمي: زر التشغيل لقطة 16:9 (لقطة الحلقة التي ستكملها، أو خلفية الفيلم) عليها
   * زر دائري واسم ما ستشاهده. الوظيفة والمعرّف نفسهما؛ أول span هو النص الذي يحدّثه refreshMarks.
   */
  function stillCard(main, m, point) {
    main.classList.add('cn-look-still');
    const ep = m.type === 'series' ? m.seasons?.find((s) => s.n === point.season)?.episodes.find((e) => e.n === point.episode) : null;
    const label = main.querySelector('span');
    const sub = el('small', null, ep?.title ? ep.title : m.type === 'series' ? `الموسم ${point.season}` : displayTitle(m));
    sub.dir = 'auto';
    const art = el('i', 'cn-still-art');
    const src = ep?.thumb ?? m.background ?? m.poster;
    if (src) art.append(image(src, 'cn-img', { fallback: m.background ?? m.poster }));
    const go = el('i', 'cn-still-go');
    go.innerHTML = glyph('play', { size: 22, filled: true });
    main.replaceChildren(label, sub, art, go);
  }

  /** كريدت «الشريط العريض»: السنة، والمدة أو المواسم، والتقييم؛ ما يُعرف فقط بلا خانات فارغة. */
  function creditsOf(m) {
    const dl = el('dl', 'cn-look-credits');
    const add = (k, v) => { if (v == null || v === '') return; const d = el('div'); d.append(el('dt', null, k), text('dd', null, String(v))); dl.append(d); };
    add('السنة', m.year ?? null);
    if (m.type === 'series') add('المواسم', (m.seasons ?? []).filter((s) => s.n !== 0).length || null);
    else add('المدة', runtimeAr(m.runtime));
    add('IMDb', Number.isFinite(m.rating) ? m.rating.toFixed(1) : null);
    // الإخراج في سطره كاملًا تحت البطولة (cn-credits): هنا كان يُقص في عمود ضيق
    return dl;
  }

  function seasonPicker(m, host) {
    deps.openSheet((body) => {
      const head = el('div', 'an-sheet-head');
      head.append(el('div', 'an-sheet-kicker', 'المواسم'), text('div', 'an-sheet-title', displayTitle(m)));
      const list = el('div', 'cn-season-list');
      for (const s of m.seasons.filter((x) => x.episodes.length)) {
        const b = ctx.button(`cn-season-row${s.n === ctx.state.season ? ' active' : ''}`, '', () => {
          deps.closeSheet();
          openSeason(host, m, s.n);
        });
        b.append(el('b', null, s.n === 0 ? 'إضافات' : `الموسم ${s.n}`), el('span', null, episodesAr(s.episodes.length)));
        if (s.n === ctx.state.season) b.setAttribute('aria-current', 'true');
        list.append(b);
      }
      body.append(head, list);
    }, { tone: 'cinema' });
  }

  /** تبديل الموسم من القائمة، أو من علبته في «الموسم أولًا»، أو من آخر الحلقات (`far`): حلقاته وتعريبها ومصادره. */
  function openSeason(host, m, n, far = false) {
    if (n === ctx.state.season) return;
    const change = () => {
      ctx.state.season = n;
      ctx.state.epQuery = '';
      renderEpisodes(host, m);
      void arabize(m, n);
      void paintSources(m, n);
    };
    const page = host.closest('.cn-detail'), shelf = page?.querySelector('#cinemaSeason');
    if (!shelf) return change();
    if (!far) {
      // العلب تتبادل العرض، والحلقات تحتها توصل بما كان
      seasonFirst.turn(shelf, () => { weave(host, change); seasonFirst.center(shelf, false); });
      return;
    }
    // غادر الصفحة وهي تخفت: لا يتبدل شيء، ولا تُرفع صفحة أخرى إلى أولها
    const still = () => page.isConnected && deps.currentPage() === 'cinema' && ctx.state.detail?.id === m.id;
    seasonFirst.leap(page, () => {
      if (!still()) return;
      change();
      globalThis.window?.scrollTo?.(0, 0);
      seasonFirst.center(shelf, false);
    });
  }

  /** ما لا يُرى الآن: بعد أن تصل الصفحة، قطعة في كل فراغ (arrival.js). */
  const calmly = (fn) => (deps.whenArrived ? deps.whenArrived(q('cinema'), fn, { calm: true }) : fn());
  // منسّق واحد لكل الصفوف: toLocaleDateString يصنع منسّقًا جديدًا لكل حلقة
  const DAY = new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short', year: 'numeric', numberingSystem: 'latn' });
  function renderEpisodes(host, m) {
    const seasons = (m.seasons ?? []).filter((s) => s.episodes.length);
    const season = seasons.find((s) => s.n === ctx.state.season) ?? seasons[0];
    if (!season) {
      host.replaceChildren(el('p', 'cn-note', 'لا حلقات معروفة لهذا المسلسل بعد.'));
      return;
    }
    // الموسم المفتوح مشهد الصفحة: يُعرف من الصفحة نفسها لا من الإعداد (الموحد يتقدّم على نمط القسم المحفوظ)
    const seriesFirst = Boolean(host.closest?.('.cn-sw')) || (workStyleOf('cinema') === 'series' && !(deps.unifiedLook?.() ?? false));
    const p = seriesFirst ? seasonFirst.progressOf(m, season) : null;
    const nextUp = seriesFirst ? seasonNext(season, p) : null;
    const isNext = (e) => Boolean(nextUp?.started && !nextUp.again && nextUp.episode === e.n);
    // تتسع حلقتك مشهدًا في مكانها، إلا إن كانت لقطتها على علبة الموسم فوقها: لا صورة مرتين
    const sceneOf = seriesFirst ? seasonFirst.artOf(m, season, seasons.length < 2).src : null;
    const head = el('header', 'cn-eps-head');
    head.append(el('h2', null, 'الحلقات'));
    // قاعدة التطبيق: زر واحد باسم الموسم يفتح قائمة المواسم (في كل الأنماط)
    {
      const pick = ctx.button('cn-season-btn', `<span>${season.n === 0 ? 'إضافات' : `الموسم ${season.n}`}</span>${glyph('chevron', { size: 14 })}`, () => seasonPicker(m, host));
      if (seasons.length < 2) pick.disabled = true;
      head.append(pick);
    }
    const watched = watchAll()[m.id]?.episodes ?? {};
    const now = Date.now();
    // العدّاد بمكان محجوز دائمًا (لا يظهر فجأة فيزيح ما تحته)
    const aired = season.episodes.filter((e) => !(e.released && e.released > now)).length;
    const counter = el('p', 'cn-eps-count', seasonSeen(m, season) ? `شاهدت ${seasonSeen(m, season)} من ${aired || season.episodes.length}` : episodesAr(season.episodes.length));
    const list = el('ol', 'cn-eps');
    // «الموسم أولًا»: البحث في الحلقات وترتيبها (مطلوبان في كل نمط جديد)
    const query = seriesFirst ? (ctx.state.epQuery ?? '').trim().toLowerCase() : '';
    const ordered = seriesFirst && ctx.state.epNewestFirst ? [...season.episodes].reverse() : season.episodes;
    const shown = query ? ordered.filter((e) => String(e.n) === query || (e.title ?? '').toLowerCase().includes(query)) : ordered;
    const put = (e) => {
      const raw = watched[`${season.n}:${e.n}`];
      const seen = epSeen(m, season.n, e.n, watched);
      const rec = raw ? { ...raw, done: seen } : seen ? { position: 0, duration: 0, done: true } : null;
      const ratio = rec?.duration ? Math.min(1, rec.position / rec.duration) : 0;
      const upcoming = e.released && e.released > now;
      const li = el('li', `cn-ep${rec?.done ? ' seen' : ''}${upcoming ? ' soon' : ''}${isNext(e) ? (e.thumb === sceneOf ? ' here' : ' now') : ''}`);
      const row = el('button', 'cn-ep-row');
      row.type = 'button';
      row.disabled = Boolean(upcoming);
      const art = el('span', 'cn-ep-art');
      // «الموسم أولًا»: حلقة بلا لقطة رقمها كبير مكانها، لا خلفية العمل نفسها في كل صف
      const bare = seriesFirst && !e.thumb;
      if (bare) { li.classList.add('bare'); art.dataset.no = String(e.n); }
      else art.append(image(e.thumb ?? m.background ?? m.poster, 'cn-img', { fallback: m.background ?? m.poster }));
      if (!upcoming) {
        const playMark = el('span', 'cn-ep-play');
        playMark.innerHTML = glyph('play', { size: 14, filled: true });
        art.append(playMark);
      }
      if (ratio > 0 && !rec?.done) {
        const bar = el('span', 'cn-progress');
        const fill = el('i');
        fill.style.width = `${(ratio * 100).toFixed(1)}%`;
        bar.append(fill);
        art.append(bar);
      }
      const copy = el('span', 'cn-ep-copy');
      const top = el('span', 'cn-ep-top');
      top.append(el('b', 'cn-ep-no', String(e.n)), text('b', 'cn-ep-title', e.title || `الحلقة ${e.n}`));
      copy.append(top);
      const when = e.released ? DAY.format(new Date(e.released)) : null;
      const sub = upcoming ? `تُعرض ${when}` : rec?.done ? 'شوهدت' : remainingAr(rec?.position, rec?.duration) ?? when;
      if (isNext(e)) copy.prepend(el('span', 'cn-ep-kick', ratio > 0 ? 'وقفت هنا' : 'التالية لك'));
      if (sub) copy.append(el('span', 'cn-ep-sub', sub));
      if (e.overview) {
        const key = `${m.id}:${season.n}:${e.n}`;
        const ar = cachedOverview(key, e.overview);
        const over = el('span', `cn-ep-over${ar ? '' : ' cn-pending'}`, ar ?? e.overview);
        over.dataset.overview = key;
        over.dir = ar ? 'rtl' : 'ltr';
        copy.append(over);
      }
      row.append(art, copy);
      row.onclick = () => play(m, season.n, e.n, rec && !rec.done ? rec.position : 0);
      li.append(row);
      // زر «شوهدت» الجانبي: على زاوية لقطة الحلقة، يبدّلها وحدها
      if (!upcoming) {
        const on = Boolean(rec?.done);
        const mark = ctx.button('cn-ep-seen', on ? glyph('check', { size: 16 }) : '<i class="cn-ep-ring"></i>', () => {
          markEpisodes(m, season.n, [e.n], !on);
          refreshMarks(m);
          pop(host.querySelector(`.cn-ep[data-ep="${e.n}"] .cn-ep-seen`));
        }, on ? `ألغِ «شوهدت» للحلقة ${e.n}` : `علّم الحلقة ${e.n} شوهدت`);
        mark.setAttribute('aria-pressed', String(on));
        li.append(mark);
      }
      li.dataset.ep = String(e.n);
      list.append(li);
    };
    // صفحة في طريقها على الجوال: أول ثلاث حلقات تحجز المكان، والبقية تحت الشاشة تأتي بعد أن تصل
    const some = deps.arriving?.('cinema') && (globalThis.innerWidth || 0) < 700 && !deps.isReopening?.() ? 3 : shown.length;
    shown.slice(0, some).forEach(put);
    if (some < shown.length) calmly(() => { if (list.isConnected) shown.slice(some).forEach(put); });
    const first = !host.dataset.painted;
    // إعادة الرسم (بعد تعليم حلقة) تحتفظ بالقصص المعرّبة التي وصلت (لا ترجع هياكل)
    for (const old of host.querySelectorAll('.cn-ep-over[data-overview]:not(.cn-pending)')) {
      const fresh = list.querySelector(`.cn-ep-over.cn-pending[data-overview="${CSS.escape(old.dataset.overview)}"]`);
      if (fresh) { fresh.textContent = old.textContent; fresh.dir = old.dir; fresh.classList.remove('cn-pending'); }
    }
    if (seriesFirst) {
      if (query && !shown.length) list.append(el('li', 'cn-note', 'لا حلقة بهذا الاسم أو الرقم في هذا الموسم.'));
      const top = el('header', 'cn-sf-head');
      top.append(el('h2', null, 'الحلقات'), seriesTools(m, host));
      const onward = query ? null : seasonFirst.onward(m, seasons, season, (n, far) => openSeason(host, m, n, far));
      host.replaceChildren(...[top, list, onward].filter(Boolean));
      const page = host.closest?.('.cn-detail');
      if (page) seasonFirst.paint(page, m, seasons, season);
    } else host.replaceChildren(head, counter, list);
    host.dataset.painted = '1';
    if (first) stripIn([...list.children].slice(0, 6));
  }

  /** البحث (اسم الحلقة أو رقمها) والترتيب في رأس الحلقات. */
  function seriesTools(m, host) {
    const tools = el('div', 'cn-sf-tools');
    const find = ctx.button('icon-btn', glyph('search', { size: 20 }), () => {
      const box = el('input', 'cn-sf-find');
      box.type = 'search'; box.placeholder = 'ابحث بالاسم أو الرقم'; box.value = ctx.state.epQuery ?? '';
      box.setAttribute('aria-label', 'ابحث في الحلقات');
      box.oninput = () => { ctx.state.epQuery = box.value; const at = box.selectionStart; renderEpisodes(host, m); const again = host.querySelector('.cn-sf-find'); again?.focus(); again?.setSelectionRange?.(at, at); };
      tools.replaceChildren(box);
      box.focus();
    }, 'ابحث في الحلقات');
    const order = ctx.button('icon-btn', glyph('sort', { size: 20 }), () => { ctx.state.epNewestFirst = !ctx.state.epNewestFirst; renderEpisodes(host, m); }, ctx.state.epNewestFirst ? 'الأقدم أولًا' : 'الأحدث أولًا');
    if (ctx.state.epQuery) {
      const box = el('input', 'cn-sf-find'); box.type = 'search'; box.value = ctx.state.epQuery; box.setAttribute('aria-label', 'ابحث في الحلقات');
      box.oninput = () => { ctx.state.epQuery = box.value; const at = box.selectionStart; renderEpisodes(host, m); const again = host.querySelector('.cn-sf-find'); again?.focus(); again?.setSelectionRange?.(at, at); };
      tools.append(box, order);
    } else tools.append(find, order);
    return tools;
  }

  return { renderDetail, similar };
}
