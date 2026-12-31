// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { episodeCount } from '../anime-episodes.js';
import { glyph } from '../icons.js';
import { SEASON_AR } from '../../lib/anime-meta.js';
import { episodeStill, episodeTitleOf } from '../../lib/anime-art.js';

export function createAnimeEpisodes(ctx) {
  const { artOf, bindLongPress, button, centerInStrip, controlsFor, deps, el, epRecord, image, isMovie, markSeenRange, minutesLeft, openAnime, openEpisodeMenu, openMarkSheet, pageFor, paintCta, paintEpisodeHead, paintHero, paintLook, paintSide, playEpisode, progress, seasonNumber, state, swapWhenReady, toast, toggleSeen, unitLabel } = ctx;

  // ───────────── الحلقات ─────────────
  // صف لكل حلقة: لقطتها 16:9 برقم صغير، عنوان سطر واحد، مدتها أو كم باقي، وشريط
  // رفيع على اللقطة. «شوهدت» علامة ✓ هادئة آخر الصف (لا مربع خلفها، ولا تعتيم للصف).
  // ضغطة مطوّلة: قائمة الحلقة. تبديل «شوهدت» يحدّث صفه وحده.

  const EP_PAGE = 50;

  // ‹2› stateful statements in between stay in anime.js
  function episodeRow(m, n) {
    const row = el('div', 'an-er');
    row.dataset.ep = String(n);
    row.dataset.workId = String(m.id);
    row.dataset.episodeRow = '';
    const main = el('button', 'an-er-main');
    main.type = 'button';
    const workArt = artOf(m);
    const shot = episodeStill(m, n, workArt, { width: 176, dpr: globalThis.devicePixelRatio || 1 });
    const cover = m.posterSmall ?? m.poster ?? m.banner ?? null;
    const art = el('span', `an-er-art${shot.still ? '' : ' an-er-art--cover'}`);
    art.append(image(shot.src, 'an-img', { position: shot.still ? 'center' : 'center 22%', fallback: shot.still ? [...shot.fallbacks, cover].filter(Boolean) : null }));
    const chip = el('span', 'an-er-chip');
    chip.innerHTML = glyph('play', { size: 9, filled: true });
    chip.append(el('b', null, String(n)));
    art.append(chip);
    const copy = el('span', 'an-er-copy');
    const title = episodeTitleOf(m, n, { mal: state.malTitles, art: workArt });
    const name = el('b', 'an-er-title', title || unitLabel(m, n));
    name.dir = 'auto';
    copy.append(name, el('span', 'an-er-sub'));
    main.append(art, copy);
    main.onclick = () => {
      if (main._held) {
        main._held = false;
        return;
      }
      playEpisode(m, n);
    };
    bindLongPress(main, () => openEpisodeMenu(m, n));
    const mark = button('an-er-icon', '', () => toggleSeen(m, n));
    row.append(main, mark);
    paintRow(row, m, n);
    return row;
  }

  /** حالة الصف وحدها (شوهدت، التقدّم، السطر الثاني) بلا إعادة رسمه. */
  function paintRow(row, m, n) {
    const e = epRecord(m, n);
    const ratio = e.duration ? Math.min(1, e.position / e.duration) : 0;
    const watching = ratio > 0 && !e.done;
    row.classList.toggle('seen', e.done);
    row.classList.toggle('watching', watching);
    const art = row.querySelector('.an-er-art');
    let bar = art.querySelector('.an-er-bar');
    if (watching) {
      if (!bar) {
        bar = progress(ratio);
        bar.classList.add('an-er-bar');
        art.append(bar);
      } else bar.firstElementChild.style.width = `${(ratio * 100).toFixed(1)}%`;
    } else bar?.remove();
    row.querySelector('.an-er-sub').textContent = e.done ? (m.duration ? `${m.duration} د` : '') : minutesLeft(e) ?? (m.duration ? `${m.duration} د` : '');
    const icon = row.querySelector('.an-er-icon');
    // لم تُشاهد: حلقة رفيعة فارغة؛ شوهدت: ✓ بلون القسم (لا مربع خلفها)
    if (icon.dataset.on !== String(e.done)) {
      icon.dataset.on = String(e.done);
      icon.innerHTML = e.done ? glyph('check', { size: 18 }) : '<span class="an-er-ring"></span>';
    }
    icon.setAttribute('aria-pressed', String(e.done));
    icon.setAttribute('aria-label', e.done ? `ألغِ «شوهدت» للحلقة ${n}` : `علّم الحلقة ${n} شوهدت`);
  }

  const rowOf = (n) => state.view?.eps.querySelector(`.an-er[data-ep="${n}"]`);

  function repaintRows(m) {
    paintEpisodeList(m);
    paintCta(m);
    paintEpisodeHead(m);
    paintSide(m);
    paintHero(m);
  }

  // ‹3› stateful statements in between stay in anime.js
  /** كل ما قبل الحلقة (وهي) شوهد: لمن بدأ يتابع من منتصفه. */
  function markUpTo(m, n) {
    markSeenRange(m, 1, n, true);
    repaintRows(m);
    toast(`عُلّمت الحلقات 1–${n} شوهدت`);
  }

  // ‹4› stateful statements in between stay in anime.js
  /** Filter and sort the complete set before slicing a bounded visible group. */
  function paintEpisodeList(m) {
    if (!m || isMovie(m)) return;
    const v=state.view;
    if (!v || v.id!==m.id) return;
    if (v.lw) {v.lwSig=null;paintLook(m);return;}
    const list=v.eps.querySelector('.an-er-list');
    if (!list) return;
    const page=pageFor(m);
    controlsFor(m,page);
    const workId = String(m.id);
    const previous=new Map(
      [...list.querySelectorAll('.an-er')]
        .filter((row) => !row.dataset.workId || row.dataset.workId === workId)
        .map((row) => [Number(row.dataset.ep), row]),
    );
    const numbers=v.firstRows?page.numbers.slice(0,v.firstRows):page.numbers;
    const rows=numbers.map(n=>{const row=previous.get(n)??episodeRow(m,n);row.dataset.workId=workId;paintRow(row,m,n);return row});
    // Move retained rows without detaching them, keeping image requests and focus.
    let cursor=list.firstChild;
    for (const row of rows) {if(row!==cursor)list.insertBefore(row,cursor);cursor=row.nextSibling;}
    const keep=new Set(rows);
    for(const row of [...list.children])if(!keep.has(row))row.remove();
    if(!rows.length)list.append(el('p','an-note',state.epQuery?'لا حلقة بهذا الرقم أو الاسم':state.hideSeen?'شاهدت كل الحلقات المتاحة':'لم تُعرض حلقات بعد'));
    paintEpisodeHead(m);
  }

  /** الترتيب والتصفية وتعليم المدى: قائمة واحدة. */
  function openEpisodeTools(m) {
    deps.openSheet((body) => {
      const head = el('div', 'an-sheet-head');
      head.append(el('div', 'an-sheet-kicker', 'الحلقات'), el('div', 'an-sheet-title', 'الترتيب والتصفية'));
      const item = (icon, label, pressed, run) => {
        const b = el('button', 'sheet-item');
        b.type = 'button';
        b.innerHTML = glyph(icon);
        b.append(el('span', null, label));
        b.setAttribute('aria-pressed', String(pressed));
        if (pressed) b.insertAdjacentHTML('beforeend', `<span class="trail">${glyph('check', { size: 20 })}</span>`);
        b.onclick = () => {
          deps.closeSheet();
          run();
          state.episodeRange = 0;
          paintEpisodeList(m);
        };
        return b;
      };
      body.append(
        head,
        item('sort', 'الأقدم أولًا', !state.newestFirst, () => (state.newestFirst = false)),
        item('sort', 'الأحدث أولًا', state.newestFirst, () => (state.newestFirst = true)),
        item('eye', 'أخفِ ما شاهدته', Boolean(state.hideSeen), () => (state.hideSeen = !state.hideSeen)),
      );
      if (episodeCount(m)) {
        const range = el('button', 'sheet-item');
        range.type = 'button';
        range.innerHTML = glyph('layers');
        range.append(el('span', null, 'علّم حلقات: من ← إلى'));
        range.onclick = () => {
          deps.closeSheet();
          openMarkSheet(m, episodeCount(m));
        };
        body.append(range);
      }
    }, { tone: 'anime' });
  }

  /** عناوين MAL وصلت: تُكتب في صفوفها. */
  function patchTitles(m) {
    if (state.view?.lw) return paintLook(m);
    if (state.epQuery) paintEpisodeList(m);
    for (const row of state.view?.eps.querySelectorAll('.an-er') ?? []) {
      const n = Number(row.dataset.ep);
      const title = episodeTitleOf(m, n, { mal: state.malTitles, art: artOf(m) });
      const node = row.querySelector('.an-er-title');
      if (title && node && node.textContent !== title) node.textContent = title;
    }
  }

  /** لقطات ani.zip وصلت: كل صف بغلاف العمل يأخذ لقطته بعد أن تُحمَّل (لا وميض). */
  /** صفوف تعرض لقطة أصغر من المتاح: تُحمَّل الأعلى دقة أولًا ثم تحل محلها بلا وميض. */
  function upgradeStills(m) {
    if (!m) return;
    if (state.view?.lw) return paintLook(m);
    const workArt = artOf(m);
    for (const row of state.view?.eps.querySelectorAll('.an-er') ?? []) {
      if (row.dataset.workId && row.dataset.workId !== String(m.id)) continue;
      const art = row.querySelector('.an-er-art');
      const img = art?.querySelector('img');
      const epNum = Number(row.dataset.ep);
      const shot = episodeStill(m, epNum, workArt, { width: 176, dpr: globalThis.devicePixelRatio || 1 });
      if (!img || !shot.still || img.src === shot.src) continue;
      // لقطة ظهرت لا تُستبدل بلقطة أخرى أمام العين (بلاغ المالك، 30 ديسمبر): الترقية من الغلاف إلى لقطة، أو قبل أن تظهر
      const isHd = Boolean(workArt?.hd?.[String(epNum)]);
      const hasStill = !art.classList.contains('an-er-art--cover');
      if (hasStill && (!isHd || img.dataset.stillTier === 'hd' || img.classList.contains('loaded'))) continue;
      upgradeRowImage(row, img, m, shot, isHd);
    }
  }

  function buildStillCandidates(m, shot, isHd) {
    const seen = new Set();
    const out = [];
    const push = (url, tier, isCover) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      out.push({ url, tier, isCover });
    };
    if (shot.src) push(shot.src, isHd ? 'hd' : shot.still ? 'still' : 'cover', !shot.still);
    for (const fb of shot.fallbacks ?? []) push(fb, 'still', false);
    const cover = m?.posterSmall ?? m?.poster ?? m?.banner ?? null;
    if (cover) push(cover, 'cover', true);
    return out;
  }

  function upgradeRowImage(row, img, m, shot, isHd = false) {
    const candidates = buildStillCandidates(m, shot, isHd);
    if (!candidates.length) return;
    const seq = (img._stillLoadSeq || 0) + 1;
    img._stillLoadSeq = seq;
    const workId = String(m?.id ?? '');
    const isCurrent = () =>
      img._stillLoadSeq === seq &&
      row.isConnected &&
      (!row.dataset.workId || row.dataset.workId === workId);

    const artNode = row.querySelector('.an-er-art');
    const cover = m?.posterSmall ?? m?.poster ?? m?.banner ?? null;
    img.dataset.requestedTier = candidates[0].tier;

    const rect = row.getBoundingClientRect?.();
    const near = rect && rect.bottom > -200 && rect.top < (globalThis.innerHeight || 800) + 200;
    if (near && img.classList.contains('loaded')) {
      const fbUrls = candidates.slice(1).map((c) => c.url);
      swapWhenReady(img, candidates[0].url, { position: 'center', fallback: fbUrls }, () => {
        if (!isCurrent()) return;
        const matched = candidates.find((c) => c.url === img.src) ?? (img.src === cover ? { tier: 'cover', isCover: true } : { tier: 'still', isCover: false });
        img.dataset.stillTier = matched.tier;
        img.style.objectPosition = matched.isCover ? 'center 22%' : 'center';
        artNode?.classList.toggle('an-er-art--cover', matched.isCover);
      });
      return;
    }

    // Off-screen or not-yet-loaded row: drive candidate chain via onload/onerror and ONLY stamp stillTier after real load.
    let idx = 0;
    const loadCandidate = () => {
      if (!isCurrent()) return;
      const cand = candidates[idx];
      if (!cand) {
        img.dataset.stillTier = 'failed';
        img.classList.add('failed');
        artNode?.classList.add('an-er-art--cover');
        return;
      }
      img.onload = () => {
        if (!isCurrent()) return;
        if (typeof img.naturalWidth === 'number' && img.naturalWidth <= 0) {
          idx += 1;
          loadCandidate();
          return;
        }
        img.dataset.stillTier = cand.tier;
        img.classList.remove('failed');
        img.classList.add('loaded');
        img.style.objectPosition = cand.isCover ? 'center 22%' : 'center';
        artNode?.classList.toggle('an-er-art--cover', cand.isCover);
      };
      img.onerror = () => {
        if (!isCurrent()) return;
        idx += 1;
        loadCandidate();
      };
      img.src = cand.url;
    };
    loadCandidate();
  }

  function patchStills(m) {
    if (!m) return;
    if (state.view?.lw) return paintLook(m);
    const workArt = artOf(m);
    for (const row of state.view?.eps.querySelectorAll('.an-er') ?? []) {
      if (row.dataset.workId && row.dataset.workId !== String(m.id)) continue;
      const art = row.querySelector('.an-er-art--cover');
      if (!art) continue;
      const epNum = Number(row.dataset.ep);
      const shot = episodeStill(m, epNum, workArt, { width: 176, dpr: globalThis.devicePixelRatio || 1 });
      if (!shot.still) continue;
      const img = art.querySelector('img');
      if (!img) continue;
      const isHd = Boolean(workArt?.hd?.[String(epNum)]);
      upgradeRowImage(row, img, m, shot, isHd);
    }
    patchTitles(m);
  }

  /**
   * المواسم: السابق ← هذا ← التالي من علاقات AniList (كل موسم عمل مستقل هناك)،
   * ألسنة نصية فوق الحلقات تنتقل بينها بلمسة.
   */
  function seasonsStrip(m) {
    const prev = (m.relations ?? []).filter((r) => r.relation === 'الجزء السابق');
    const next = (m.relations ?? []).filter((r) => r.relation === 'الجزء التالي');
    if (!prev.length && !next.length) return null;
    // أسماء قصيرة «الموسم 4» بدل عناوين طويلة مقصوصة؛ العنوان الكامل للوصول وللتلميح
    const own = seasonNumber(m) ?? (prev.length === 1 && seasonNumber(prev[0]) ? seasonNumber(prev[0]) + 1 : prev.length ? null : 1);
    const label = (r, rel) => {
      if (r.format === 'MOVIE') return 'فيلم';
      const k = r === m ? own : seasonNumber(r) ?? (own && prev.length + next.length <= 2 ? own + rel : null);
      const part = /\bpart\s*(\d+)/i.exec(r.title ?? '')?.[1];
      if (k) return `الموسم ${k}${part ? ` · ج${part}` : ''}`;
      return rel < 0 ? 'الموسم السابق' : rel > 0 ? 'الموسم التالي' : 'هذا الموسم';
    };
    const strip = el('div', 'an-seasons');
    const chip = (r, rel) => {
      const current = r === m;
      const b = el('button', `an-season${current ? ' active' : ''}`);
      b.type = 'button';
      b.title = r.title ?? '';
      b.setAttribute('aria-label', r.title ?? label(r, rel));
      b.append(el('b', null, label(r, rel)));
      const when = [SEASON_AR[r.season], r.year].filter(Boolean).join(' ');
      if (when) b.append(el('span', null, when));
      if (!current) b.onclick = () => void openAnime(r, {preserveEpisodeControls:true});
      else b.setAttribute('aria-current', 'true');
      return b;
    };
    strip.append(...prev.map((r) => chip(r, -1)), chip(m, 0), ...next.map((r) => chip(r, 1)));
    requestAnimationFrame(() => centerInStrip(strip, strip.querySelector('.active')));
    return strip;
  }

  return { EP_PAGE, markUpTo, openEpisodeTools, paintEpisodeList, patchStills, patchTitles, repaintRows, rowOf, seasonsStrip, upgradeStills };
}
