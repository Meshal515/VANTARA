/**
 * الرئيسية الموحدة (التصميم المعتمد من المالك): بلا حاويات، بلا ألوان أنواع، كل قسم في مكانه.
 *
 *   البنر: غلاف واحد في المنتصف، والحرير خلفه بلون الغلاف (لون AniList/اللون المحفوظ، فلا قراءة
 *   بكسلات ولا مشكلة CORS). التبديل يحرّك الغلاف والمعلومات في مكانها، فارتفاع البنر ثابت.
 *   الفلتر نص فقط. «تابع» مختلط. جدول البث للأنمي. آخر التحديثات للمانجا والمسلسلات. الرائج مفصول بالنوع.
 *   «الكل» يفتح صفحة فرعية بلا الشريط العلوي.
 *
 * العرض فقط: لا يكتب في المكتبة ولا التقدم. البيانات تأتي من `data` (القشرة تملكها).
 */
import { officialBackdrops } from '../lib/official-art.js';
import { layerIn, layerOut } from './page-motion.js';
import { copyLayers, createFlow, steadyLayers } from './flow.js';
import { liveMark } from './logo-mark.js';
import { savedLogo } from '../lib/work-logos.js';
import { DUR, SWIPE, drag } from './motion-system.js';
import { createSilk } from '../lib/silk.js';
import { heroDots, heroSideButtons } from './home-look.js';
import { paletteFromAccent } from '../lib/silk-palette.js';
import { agoAr } from './updates-view.js';
import { tagWork } from '../lib/removed-works.js';
import { cardWork, takesPress } from './card-life.js';
import { countLabel, episodeUnit, releaseNote, wideCards } from './plural.js';
import { homePlan } from '../lib/home-layout.js';
import { wideCard } from './home-rows.js';
import { createAddonRowsHome } from './cinema/addon-rows-view.js';
import { createHomeCatalogs } from './home-catalogs.js';
import { mangaWork } from '../lib/discover-feed.js';
import { healImage } from '../lib/image-heal.js';
import { arriving, dwell } from './arrival.js';

export const UNIFIED_FILTERS = Object.freeze([['all', 'الكل'], ['manga', 'المانجا'], ['anime', 'الأنمي'], ['cinema', 'السينما']]);
const FILTER_KEY = 'vantara.unified.filter.v1';
const KIND_AR = { manga: 'مانجا', anime: 'أنمي', movie: 'فيلم', series: 'مسلسل', cinema: 'سينما' };
const DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function readFilter(storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage?.getItem(FILTER_KEY) ?? 'null'); return UNIFIED_FILTERS.some(([k]) => k === v) ? v : 'all'; } catch { return 'all'; }
}
function writeFilter(v, storage = globalThis.localStorage) { try { storage?.setItem(FILTER_KEY, JSON.stringify(v)); } catch { /* تفضيل لا أكثر */ } }
const sectionOf = (kind) => (kind === 'movie' || kind === 'series' || kind === 'cinema' ? 'cinema' : kind === 'english' ? 'manga' : kind);
export const passes = (kind, filter) => filter === 'all' || sectionOf(kind) === filter;

/** البنر: يتناوب أنمي، مانجا، سينما، بلا تكرار نوع متتاليًا إلا إن نفد غيره. */
export function heroOrder(pools, filter, max = 7) {
  const order = filter === 'all' ? ['anime', 'manga', 'cinema'] : [filter];
  const out = [];
  for (let i = 0; out.length < max && i < 20; i++) for (const s of order) if (pools[s]?.[i] && out.length < max) out.push(pools[s][i]);
  return out;
}

/** وقت مكة: اليوم يبدأ في السعودية. */
const riyadhDay = (ms) => Math.floor((ms + 3 * 3600_000) / 86_400_000);
function clock(ms) {
  const d = new Date(ms + 3 * 3600_000);
  let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, '0');
  const ap = h < 12 ? 'ص' : 'م'; h = h % 12 || 12;
  return [`${h}:${m}`, ap];
}
export function until(ms, now = Date.now()) {
  const m = Math.max(1, Math.round((ms - now) / 60_000));
  if (m < 60) return `بعد ${m} د`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `بعد ${h} س ${r} د` : `بعد ${h} س`;
}
export function ago(ms, now = Date.now()) {
  const m = Math.max(1, Math.round((now - ms) / 60_000));
  if (wideCards()) return agoAr(ms, now);
  if (m < 60) return `قبل ${m} د`;
  const h = Math.round(m / 60);
  return h < 24 ? `قبل ${h} س` : h < 48 ? 'أمس' : `قبل ${Math.round(h / 24)} أيام`;
}
/** حلقات اليوم (بتوقيت مكة): القادمة أولًا بترتيبها، ثم ما نزل الأحدث فالأقدم. */
export function dayLineup(week, offset, now = Date.now()) {
  const day = riyadhDay(now) + offset;
  const list = (week ?? []).filter((e) => riyadhDay(e.airingAt) === day);
  if (offset !== 0) return list;
  return [...list.filter((e) => e.airingAt > now), ...list.filter((e) => e.airingAt <= now).reverse()];
}

export function createUnifiedView({ el, glyph, data, open, genreAr = (g) => g, reducedMotion = () => false, now = () => Date.now() }) {
  const gen = (list) => (list ?? []).slice(0, 2).map(genreAr).join('، ');
  const st = { filter: readFilter(), hero: 0, day: 0, sub: null, subTab: 'all', upd: 'all', airDay: null, airScrolled: false };
  let host = null, silk = null, silkWrap = null, turning = null, held = null, overlay = null, suspended = false, suspendedScroll = 0;
  const savedBodies = new Map();
  /** «رئيسيتي» للموحدة: الترتيب والأسماء والأشكال ومصدر البنر، وكتالوجات الإضافات المختارة لها. */
  const DESIGNED = homePlan('unified', null, { getItem: () => null });
  const planOf = () => data.plan?.() ?? DESIGNED;
  const openWork = (x) => { const kind = x.type ?? 'anime'; return kind === 'anime' ? (x.addonId ? open.addon?.(x) : open.anime(x)) : open.cinema(x); };
  const addonRows = data.addons ? createAddonRowsHome({
    section: 'unified', stripClass: 'uv-rail', account: data.addons.account, getRuntime: data.addons.getRuntime, el,
    button: (cls, html, go) => { const b = el('button', cls); b.type = 'button'; b.innerHTML = html; b.onclick = go; return b; },
    posterCard: (x) => poster(x, x.type, () => openWork(x)),
    rail: (title, items, card, { sub } = {}) => { const s = el('section', 'uv-sec'); const h = head(title, null, '', sub); const r = rail(); r.append(...items.map(card)); s.append(h, r); return s; },
    shaped: (shape, title, items, { sub } = {}) => { const s = el('section', 'uv-sec'); const h = head(title, null, '', sub); s.append(h, shapedRail(shape, items, null, openWork)); return s; },
  }) : null;
  const catalogs = createHomeCatalogs({
    section: 'unified', el, toast: (t) => data.toast?.(t), account: () => data.addons?.account() ?? null, getRuntime: data.addons?.getRuntime, works: (spec) => data.catalogWorks?.(spec) ?? [], openCatalog: (spec) => open.catalog?.(spec),
    shaped: (shape, title, items, { more } = {}) => { const s = el('section', 'uv-sec'); s.append(head(title, more ?? null), shapedRail(shape, items, null, (x) => (x.type === 'manga' ? open.manga(x.work) : openWork(x)))); return s; },
    adapt: (x) => ({ id: x.n, ref: x.ref, type: x.kind === 'cinema' ? x.type ?? 'movie' : x.kind, title: x.title, poster: x.cover, cover: x.cover, posterSmall: x.small, banner: x.wide, background: x.wide, score: x.score, year: x.year, genres: x.genres ?? [], work: x.kind === 'manga' ? x.work ?? mangaWork(x) : null }),
  });
  const bodyKey = () => `${st.filter}:${st.filter === 'all' ? st.upd : ''}`;
  const trendIdentities = new WeakMap();
  let nextTrendIdentity = 0;
  const trendFingerprint = (list) => JSON.stringify((list ?? []).slice(0, 12).map((item) => {
    const source = item?.raw ?? item;
    let identity = null;
    if (source && typeof source === 'object') {
      if (!trendIdentities.has(source)) trendIdentities.set(source, ++nextTrendIdentity);
      identity = trendIdentities.get(source);
    }
    return [identity, item?.title, item?.poster, item?.cover, item?.score, item?.rating, item?.year, item?.chapters];
  }));

  const txt = (tag, cls, s) => { const n = el(tag, cls, s ?? ''); if (s && /[A-Za-z]/.test(s)) n.dir = 'auto'; return n; };
  const img = (src, cls, alt = '') => {
    if (!src) return el('span', cls);
    const i = el('img', cls); i.alt = alt; i.loading = 'lazy'; i.decoding = 'async'; i.src = src;
    i.onerror = () => { i.style.visibility = 'hidden'; healImage(i, [src], { before: () => { i.style.visibility = ''; } }); };
    return i;
  };
  /**
   * صورة البطاقة: المانجا من محمّل صور القشرة (mountImage: ترويسات المصدر والبدائل والغلاف الموحّد)، لأن
   * أغلفة المصادر لا تُحمَّل بـ<img> مجرد فتبقى البطاقة هيكلًا للأبد؛ والأنمي والسينما بصورة مباشرة.
   */
  const fill = (art, x, kind, src, alt = '') => {
    if (kind === 'manga' && data.cover?.(art, x)) return art;
    art.append(img(src, 'uv-img', alt));
    return art;
  };
  const head = (title, go, more = 'الكل', sub = null) => {
    const h = el('header', 'uv-sh');
    if (sub) { const t = el('div', 'uv-air-titles'); t.append(txt('h2', null, title), txt('span', 'uv-air-sub', sub)); h.append(t); } else h.append(txt('h2', null, title));
    if (go) { const b = el('button', 'uv-all'); b.type = 'button'; b.innerHTML = `${more}${glyph('chevron', { size: 16 })}`; b.onclick = go; h.append(b); }
    return h;
  };
  /** صف يُقلَّب بأسهمه يسع أكثر من صف يُسحب بالإصبع. */
  const rail = (cls = '') => { const r = el('div', `uv-rail ${cls}`); r.dataset.shelf = /wide/.test(cls) ? 'wide' : 'cover'; return r; };
  const sk = (w, h, cls = '') => { const s = el('i', `uv-sk ${cls}`); s.style.width = typeof w === 'number' ? `${w}px` : w; s.style.height = `${h}px`; return s; };

  /* ───── البنر ───── */
  function heroPools() {
    const a = data.animeHome()?.trending ?? [];
    const m = data.mangaPopular() ?? [];
    const c = [...(data.cinema()?.movie ?? []), ...(data.cinema()?.series ?? [])].filter((x) => (x.rating ?? 0) >= 6.8);
    return {
      anime: a.filter((x) => x.poster).map((x) => ({ kind: 'anime', ref: `anime:${x.id}`, title: x.title, cover: x.poster, color: x.color, logo: savedLogo(`anime:${x.id}`), ask: data.askAnimeLogo ? () => data.askAnimeLogo(x.id) : null, meta: [x.score ? x.score.toFixed(1) : '', gen(x.genres)], go: () => open.anime(x) })),
      manga: m.filter((x) => x.cover).map((x) => ({ kind: 'manga', ref: x.raw ? String(x.raw.id) : null, title: x.title, cover: x.cover, color: x.color ?? null, meta: [x.score ? Number(x.score).toFixed(1) : '', gen(x.genres)], go: () => open.manga(x) })),
      cinema: c.filter((x) => x.poster).map((x) => ({ kind: x.type, ref: `cinema:${x.id}`, title: x.title, cover: x.poster, logo: x.logo || (/^tt\d+$/.test(x.id) ? `https://images.metahub.space/logo/medium/${x.id}/img` : null), color: null, meta: [x.year ?? '', x.rating ? x.rating.toFixed(1) : '', gen(x.genres)], go: () => open.cinema(x) })),
    };
  }
  function tint(item) {
    if (!silk) return;
    // عمل بلا لون: حرير فضي محايد. اللون في الواجهة من العمل نفسه أو من اختيار المستخدم، لا من نوع القسم
    const c = item?.color && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : '#9a9a9a';
    silk.setPalette(paletteFromAccent(c));
  }
  /** كلام البنر بمكوّنات بقية الرئيسيات: الشعار أو الاسم، سطر واحد، ثم الأزرار نفسها (home-look.css). */
  function heroInfo(x, on) {
    const box = el('div', `uv-hi${on ? ' on' : ''}`);
    const mark = el('div', 'uv-hmark');
    const meta = el('p', 'uv-hmeta');
    // شعار بلغة أخرى لا يقول أي عمل هذا: الاسم أول السطر معه، ووحده حين لا شعار
    const facts = (named) => { meta.replaceChildren(); [named ? x.title : null, KIND_AR[x.kind], ...x.meta].filter(Boolean).forEach((m, i) => { if (i) meta.append(el('i')); meta.append(txt(named && !i ? 'b' : 'span', null, String(m))); }); };
    facts(Boolean(x.logo));
    liveMark(mark, { ref: x.ref, logo: x.logo, ask: x.ask ?? null, name: () => { facts(false); return txt('h3', 'uv-htitle', x.title); }, picture: (src) => img(src, 'uv-hlogo', x.title), on: () => facts(true) });
    const acts = el('div', 'uv-hacts hl-acts');
    const go = el('button', 'ah-act'); go.type = 'button';
    go.innerHTML = `${glyph(x.kind === 'manga' ? 'book' : 'play', { size: 18, filled: x.kind !== 'manga' })}<span>${x.kind === 'manga' ? 'اقرأ الآن' : 'شاهد'}</span>`;
    go.onclick = x.go;
    acts.append(go);
    if (data.list && x.ref) acts.append(...heroSideButtons({ el, glyph, name: data.list.name(), isOn: () => data.list.has(x.ref), toggle: () => data.list.toggle(x), details: x.go }));
    box.append(mark, meta, acts);
    return box;
  }
  /** أعمال البنر: من الصف الذي اختاره المستخدم في «رئيسيتي» ما دام يناسب الفلتر، وإلا بالتناوب بين الأقسام. */
  function heroList() {
    const pools = heroPools();
    const id = planOf().hero;
    const from = id === 'anime' || id === 'manga' ? pools[id] : id === 'series' || id === 'movie' ? pools.cinema.filter((x) => x.kind === id)
      : id ? (addonRows?.heroItems(id, () => { if (host?.isConnected) render(); }) ?? []).filter((x) => x.poster).map((x) => ({ kind: x.type, title: x.title, cover: x.poster, logo: x.logo ?? null, color: null, meta: [x.year ?? '', x.rating ? Number(x.rating).toFixed(1) : '', gen(x.genres)], go: () => openWork(x) })) : [];
    const fits = from.filter((x) => passes(x.kind, st.filter)).slice(0, 7);
    return fits.length ? fits : heroOrder(pools, st.filter);
  }
  function renderHero() {
    const list = heroList();
    const sec = el('section', 'uv-hero');
    if (!list.length) {
      const reel = el('div', 'uv-reel'); reel.append(sk(200, 300, 'uv-rc-sk'));
      const info = el('div', 'uv-hinfo'); const hi = el('div', 'uv-hi on'); hi.append(el('div', 'uv-hmark'), sk(160, 14), sk(184, 50, 'uv-btn-sk'));
      hi.children[0].append(sk('60%', 30)); info.append(hi);
      sec.append(reel, info);
      return sec;
    }
    st.hero %= list.length;
    const reel = el('div', 'uv-reel');
    const info = el('div', 'uv-hinfo flow-lines');
    const dots = heroDots(el, list.length);
    list.forEach((x, k) => {
      const c = el('button', `uv-rc${k === st.hero ? ' on' : ''}`); c.type = 'button'; c.setAttribute('aria-label', x.title);
      c.append(img(x.cover, 'uv-rcimg', x.title)); c.onclick = () => (k === st.hero ? x.go() : setHero(k));
      reel.append(c);
      info.append(heroInfo(x, k === st.hero));
    });
    // RTL (قرار المالك): السحب يمينًا يأتي بالتالي من اليسار، والخطوط تتقدّم من اليمين لليسار. كان بمنطق الإنجليزية
    // الغلاف وكلامه يمشيان مع الإصبع، والذي يليه يطل من جهته بقدر السحب؛ الإفلات يكمل من حيث وصلا (flow.js)
    const cards = [...reel.children], infos = [...info.querySelectorAll('.uv-hi')];
    const dirOf = (side) => (isRtl(reel) ? side : -side);
    const showing = (k, on) => { for (const n of [cards[k], infos[k]]) n.style.visibility = on ? 'visible' : ''; };
    const copyOf = (k) => [...infos[k].children].slice(0, -1), actsOf = (k) => [...infos[k].children].slice(-1);
    const near = (step) => (st.hero + step + cards.length) % cards.length;
    const flow = createFlow({
      layers: (a, b, side) => {
        const dir = dirOf(side), two = b !== null, W = reel.clientWidth || 360;
        for (const k of [a, b]) if (k !== null) showing(k, true);
        cards[a].style.zIndex = '0';
        if (two) cards[b].style.zIndex = '1';
        info.classList.add('flowing');
        return [
          { node: cards[a], at: (t) => ({ x: dir * W * 0.42 * t, s: 1 - 0.12 * t, o: 1 - t }) },
          ...(two ? [{ node: cards[b], at: (t) => ({ x: -dir * W * 0.42 * (1 - t), s: 0.88 + 0.12 * t, o: t }) }] : []),
          ...copyLayers(copyOf(a), two ? copyOf(b) : [], dir, W), ...steadyLayers(actsOf(a), two ? actsOf(b) : null), ...(two ? dots.layers(a, b) : []),
        ];
      },
      onRest: () => { info.classList.remove('flowing'); cards.forEach((c, k) => { c.style.zIndex = ''; showing(k, false); }); dots.set(st.hero); },
    });
    flow.set(st.hero);
    sec._flow = flow;
    let slop = 0;
    drag(sec, {
      rtl: () => isRtl(reel),
      // الإصبع على البنر يوقف التقليب التلقائي، والمهلة تبدأ من جديد بعد الرفع: كان يقلب تحت الإصبع فتقفز السحبة عملين
      start: () => { held = reel; slop = 0; flow.take(); },
      rest: () => { held = null; if (!flow.moving) flow.back(); if (turning) start(); },
      move: (dx) => {
        if (cards.length < 2) return;
        slop ||= Math.sign(dx) * SWIPE.slop;
        const gone = dx - slop, side = (gone > 0) === isRtl(reel) ? 1 : -1;
        flow.pose(near(side), side, Math.abs(gone) / ((reel.clientWidth || 360) * 0.6));
      },
      end: (step) => { if (step && cards.length > 1) setHero(st.hero + step, step); else flow.back(); },
    });
    info.append(dots.node);
    sec.append(reel, info);
    // الضغط على أي مكان في البنر يفتح عمله، كبنرات الأقسام: كان الغلاف وحده يفتح، والصورة العريضة على الكمبيوتر لا تفعل شيئًا
    sec.onclick = (e) => { if (!e.target.closest?.('button, a')) list[st.hero]?.go(); };
    sec._list = list;
    queueMicrotask(() => tint(list[st.hero]));
    return sec;
  }
  const isRtl = (node) => (node?.ownerDocument?.defaultView?.getComputedStyle?.(node)?.direction ?? 'rtl') === 'rtl';
  function setHero(n, dir) {
    const h = host?.querySelector('.uv-hero'); const list = h?._list; if (!list?.length) return;
    const prev = st.hero, next = ((n % list.length) + list.length) % list.length; if (prev === next) return;
    st.hero = next;
    for (const cls of ['.uv-rc', '.uv-hi']) h.querySelectorAll(cls).forEach((e, k) => e.classList.toggle('on', k === next));
    h._flow.go(next, dir ?? (next > prev ? 1 : -1), { duration: DUR.big });
    tint(list[next]);
  }

  /* ───── الفلتر ───── */
  function tabs(cur, list, onPick) {
    const n = el('nav', 'uv-tabs'); n.setAttribute('role', 'tablist');
    for (const [k, l] of list) {
      const b = el('button', cur === k ? 'on' : '', l); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(cur === k));
      b.onclick = () => onPick(k); n.append(b);
    }
    return n;
  }
  /** العمل كما تعرفه بطاقته: نافذة البطاقة (card-life.js) تقرأه من هنا بلا طلب. */
  const lifeOf = (kind, x, fresh = 0) => (kind === 'manga' ? { ref: x.raw ? String(x.raw.id) : x.ref ?? null, work: x.raw ?? x, fresh: x._newCount ?? 0 } : { ref: `${kind === 'anime' ? 'anime' : 'cinema'}:${x.id}`, work: x, fresh });
  function airCard(e) {
    const t = now(); const done = e.airingAt <= t; const [hm, ap] = clock(e.airingAt);
    const a = tagWork(el('button', `uv-po uv-ac${done ? ' done' : ''}`), `anime:${e.id}`); a.type = 'button'; cardWork(a, lifeOf('anime', e));
    const art = el('span', 'uv-art'); art.append(img(e.poster, 'uv-img', e.title));
    art.append(el('span', 'uv-ep', `حلقة ${e.episode}`));
    const line = el('span', 'uv-t2');
    // بعد أكثر من يوم يكفي الوقت (عنوان اليوم فوقه)، وإلا «بعد…» أو «متاحة»
    const far = !done && e.airingAt - t > 86_400_000;
    line.append(el('em', null, `${hm} ${ap}`));
    if (!far) line.append(document.createTextNode(` · ${done ? 'متاحة' : until(e.airingAt, t)}`));
    a.append(art, txt('b', 'uv-t1', e.title), line);
    a.onclick = () => open.anime(e);
    return a;
  }
  /* ───── جدول البث بتصميم Stable (anime.js على main): أيام بخط تحت المختار، وبطاقات عريضة 16:9
   * والوقت والحلقة تحت الصورة. الصورة: بنر الأنمي، وإلا لقطة الحلقة، وإلا الغلاف؛ تُحسم قبل الظهور. ───── */
  const clock12 = (ts) => new Date(ts).toLocaleTimeString('ar', { timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit', hour12: true, numberingSystem: 'latn' });
  const meccaKey = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
  function airDayLabel(key, today) {
    const d = Math.round((Date.parse(key) - Date.parse(today)) / 86_400_000);
    if (d === 0) return 'اليوم';
    if (d === -1) return 'أمس';
    if (d === 1) return 'غدًا';
    return new Date(`${key}T12:00:00Z`).toLocaleDateString('ar', { weekday: 'long', timeZone: 'UTC' });
  }
  /** «بعد 5 ساعات» / «نزلت قبل ساعتين»: كلمات كاملة كما في الأنمي. */
  function airWhen(at, t) {
    const past = at <= t;
    const m = Math.max(1, Math.round(Math.abs(at - t) / 60_000));
    const h = Math.round(m / 60);
    const span = m < 60 ? (m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`)
      : h < 24 ? (h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`)
        : (Math.round(h / 24) === 1 ? 'يوم' : `${Math.round(h / 24)} أيام`);
    return past ? `نزلت قبل ${span}` : `بعد ${span}`;
  }
  const slotArt = new Map();
  /** صورة البطاقة العريضة: البنر فورًا، وإلا تُطلب لقطة الحلقة (بمهلة) ثم الغلاف. لا تبديل بعد الظهور. */
  /**
   * صورة البطاقة العريضة بسلسلة بنر الأنمي نفسها (anime-today.js، wideCandidates): الخلفية الرسمية من metahub
   * بمعرّف IMDb، ثم fanart، ثم لقطة الحلقة، ثم بنر AniList، والغلاف آخرًا. تُحسم قبل الظهور (مهلة 4ث، والطلب يبدأ مع وصول الجدول
   * للمعرّفات)، وإن تعذّر تحميل صورة تُجرَّب التالية، فلا تبديل صورة ظاهرة بأخرى.
   */
  function slotImage(e, box) {
    const show = (list) => {
      const chain = [...new Set(list.filter(Boolean))];
      if (!chain.length) return;
      const [src, ...rest] = chain;
      const i = el('img', 'uv-slot-img');
      i.alt = '';
      i.decoding = 'async';
      i.loading = 'lazy';
      i.onload = () => {
        // بعض الخلفيات تردّ بصورة فارغة صغيرة بدل 404
        if (rest.length && i.naturalWidth && i.naturalWidth < 200) { i.remove(); show(rest); return; }
        i.classList.add('in');
      };
      i.onerror = () => { i.remove(); show(rest); };
      if (src === e.poster) i.style.objectPosition = 'center 22%';
      i.src = src;
      box.append(i);
    };
    const tail = [e.banner, e.poster];
    if (!data.animeArt) return show(tail);
    if (!slotArt.has(e.id)) {
      const request = Promise.resolve().then(() => data.animeArt(e.id)).catch(() => null).then((art) => {
        if (!art && slotArt.get(e.id) === request) slotArt.delete(e.id);
        return art;
      });
      slotArt.set(e.id, request);
      while (slotArt.size > 100) slotArt.delete(slotArt.keys().next().value);
    }
    let deadline;
    const fallback = new Promise((resolve) => { deadline = setTimeout(() => resolve(null), 4000); });
    void Promise.race([slotArt.get(e.id), fallback]).then((art) => {
      clearTimeout(deadline);
      const list = [];
      list.push(...officialBackdrops(art, ['medium']));
      const shot = art ? data.episodeStill?.(e, e.episode, art, { width: 290, dpr: globalThis.devicePixelRatio || 1 }) : null;
      if (shot?.still) list.push(shot.src);
      show([...list, ...tail]);
    });
  }
  function slot(e) {
    const t = now();
    const aired = e.airingAt <= t;
    const c = el('button', `uv-slot${aired ? ' aired' : ''}`);
    c.type = 'button';
    cardWork(c, lifeOf('anime', e));
    c.setAttribute('aria-label', `${e.title} — الحلقة ${e.episode}`);
    const art = el('span', 'uv-slot-art');
    if (e.color) art.style.setProperty('--art', e.color);
    slotImage(e, art);
    const line = el('span', 'uv-slot-line');
    line.append(el('b', 'uv-slot-time', clock12(e.airingAt)), el('span', null, `الحلقة ${e.episode}`));
    c.append(art, line, txt('span', 'uv-slot-title', e.title), el('span', 'uv-slot-when', airWhen(e.airingAt, t)));
    c.onclick = () => open.anime(e);
    return c;
  }
  function airSchedule(week, title = 'جدول البث') {
    const s = el('section', 'uv-sec uv-sched');
    const h = el('header', 'uv-sh');
    const titles = el('div', 'uv-air-titles');
    titles.append(el('h2', null, title), el('span', 'uv-air-sub', 'بتوقيت مكة'));
    const all = el('button', 'uv-all'); all.type = 'button'; all.innerHTML = `الكل${glyph('chevron', { size: 16 })}`; all.onclick = () => openSub('schedule');
    h.append(titles, all);
    s.append(h);
    if (!week) { s.append(el('div', 'uv-air-days uv-air-days--sk'), skRail(3, 290, 163)); return s; }
    const t = now();
    const today = meccaKey(t);
    const days = new Map();
    for (const e of week) { const k = meccaKey(e.airingAt); if (!days.has(k)) days.set(k, []); days.get(k).push(e); }
    const keys = [...days.keys()].filter((k) => k >= meccaKey(t - 86_400_000)).sort();
    if (!keys.length) { s.append(el('p', 'uv-none', 'لا حلقات هذا الأسبوع')); return s; }
    if (!keys.includes(st.airDay)) st.airDay = keys.includes(today) ? today : keys[0];
    const tabs = el('nav', 'uv-air-days'); tabs.setAttribute('role', 'tablist');
    const strip = el('div', 'uv-rail uv-air-strip');
    strip.dataset.shelf = 'wide';
    const showDay = (k, { scroll }) => {
      st.airDay = k;
      for (const b of tabs.children) { const on = b.dataset.day === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
      const list = days.get(k) ?? [];
      strip.replaceChildren(...list.map(slot));
      // اليوم يبدأ عند «الآن»: آخر ما نزل، وبعده القادم
      if (scroll) {
        const at = k === today ? Math.max(0, list.findIndex((e) => e.airingAt > now()) - 1) : 0;
        const target = strip.children[at];
        // بداية السطر (اليمين) عند البطاقة، بلا تحريك الصفحة رأسيًّا
        requestAnimationFrame(() => {
          if (!target || !strip.isConnected || !at) return;
          const pad = parseFloat(getComputedStyle(strip).paddingInlineStart) || 0;
          strip.scrollBy({ left: target.getBoundingClientRect().right - (strip.getBoundingClientRect().right - pad), behavior: 'instant' });
        });
      }
    };
    for (const k of keys) {
      const b = el('button', '', airDayLabel(k, today)); b.type = 'button'; b.dataset.day = k; b.setAttribute('role', 'tab');
      b.onclick = () => showDay(k, { scroll: true });
      tabs.append(b);
    }
    s.append(tabs, strip);
    showDay(st.airDay, { scroll: !st.airScrolled });
    st.airScrolled = true;
    return s;
  }

  /* ───── آخر التحديثات: أحداث Update Engine الحقيقية، لا أحدث عناصر الكتالوج ───── */
  const UPD = [['all', 'الكل'], ['manga', 'المانجا'], ['anime', 'الأنمي'], ['series', 'المسلسلات'], ['movie', 'الأفلام']];
  function updTabs(cur, onPick) {
    const d = el('div', 'uv-days');
    for (const [k, l] of UPD) { const b = el('button', cur === k ? 'on' : '', l); b.type = 'button'; b.onclick = () => onPick(k); d.append(b); }
    return d;
  }
  function updates(kind) {
    // No catalogue fallback: an item can be newly listed without a newly
    // published chapter. Only Update Engine's recorded release events count.
    const manga = kind === 'series' || kind === 'movie' || kind === 'cinema' || kind === 'anime' ? []
      : (data.mangaUpdates?.() ?? []).filter((w) => Number.isFinite(w._updateAt) && w._updateAt > 0)
        .map((w) => ({ at: w._updateAt, node: () => updItem(w) }));
    const series = kind === 'manga' || kind === 'movie' || kind === 'anime' ? []
      : (data.seriesUpdates?.() ?? []).filter((u) => Number.isFinite(u.released) && u.released > 0)
        .map((u) => ({ at: u.released, node: () => seriesItem(u) }));
    const movies = kind === 'manga' || kind === 'series' || kind === 'anime' ? []
      : (data.movieUpdates?.() ?? []).filter((u) => Number.isFinite(u.at) && u.at > 0 && u.x?.id)
        .map((u) => ({ at: u.at, node: () => movieItem(u) }));
    // حلقات الأنمي من أحداث Update Engine نفسها التي تقرؤها صفحة «آخر تحديثات الأنمي» (#323 U-03)
    const anime = kind !== 'all' && kind !== 'anime' ? []
      : (data.animeUpdates?.() ?? []).filter((u) => Number.isFinite(u.at) && u.at > 0 && u.x?.id != null)
        .map((u) => ({ at: u.at, node: () => animeItem(u) }));
    return [...manga, ...anime, ...series, ...movies].sort((a, b) => b.at - a.at);
  }
  // Two dedicated lines: release unit first, then the complete relative time.
  // Do not place both in a single ellipsized text node on narrow Android screens.
  function updateMeta(unit, when, at) {
    const line = el('span', 'uv-t2 uv-update-meta');
    if (unit) line.append(el('span', 'uv-update-unit', unit));
    if (when) {
      const time = el('time', 'uv-update-when', when);
      const date = new Date(at);
      if (Number.isFinite(date.getTime())) time.dateTime = date.toISOString();
      line.append(time);
    }
    return line;
  }
  function seriesItem(u) {
    const a = el('button', 'uv-po uv-up'); a.type = 'button';
    a.dataset.updateKey = `series:${u.x.id}`; cardWork(a, lifeOf('cinema', { type: 'series', ...u.x }));
    const art = el('span', 'uv-art'); art.append(img(u.x.poster, 'uv-img', u.x.title));
    const line = updateMeta(episodeUnit(u.season, u.episode), ago(u.released, now()), u.released);
    a.append(art, txt('b', 'uv-t1', u.x.title), line);
    a.onclick = () => open.cinema(u.x);
    return a;
  }
  function animeItem(u) {
    const a = el('button', 'uv-po uv-up'); a.type = 'button';
    a.dataset.updateKey = `anime:${u.x.id}`; cardWork(a, lifeOf('anime', u.x, u.more));
    const art = el('span', 'uv-art'); art.append(img(u.x.poster, 'uv-img', u.x.title));
    const extra = Number.isInteger(u.more) && u.more > 1 && !wideCards() ? ` +${u.more - 1}` : '';
    const line = updateMeta(u.episode != null ? `الحلقة ${u.episode}${extra}` : '', releaseNote(u.more, 'episode', ago(u.at, now())), u.at);
    a.append(art, txt('b', 'uv-t1', u.x.title), line);
    a.onclick = () => open.anime(u.x);
    return a;
  }
  function movieItem(u) {
    const a = el('button', 'uv-po uv-up'); a.type = 'button';
    a.dataset.updateKey = `movie:${u.x.id}`; cardWork(a, lifeOf('cinema', { type: 'movie', ...u.x }));
    const art = el('span', 'uv-art'); art.append(img(u.x.poster, 'uv-img', u.x.title));
    // An availability event is NOT proof that a film premiered today.
    const line = updateMeta('فيلم', `رُصد ${agoAr(u.at, now())}`, u.at);
    a.append(art, txt('b', 'uv-t1', u.x.title), line);
    a.onclick = () => open.cinema(u.x);
    return a;
  }
  function updItem(w) {
    const a = el('button', 'uv-po uv-up'); a.type = 'button';
    a.dataset.updateKey = `manga:${w.raw?.id ?? w.title}`; cardWork(a, lifeOf('manga', w));
    const art = fill(el('span', 'uv-art'), w, 'manga', w.cover, w.title);
    const ch = w._latestChapter?.chapterNumber;
    const extra = Number.isInteger(w._newCount) && w._newCount > 1 && !wideCards() ? ` +${w._newCount - 1}` : '';
    const unit = ch != null ? `الفصل ${ch}${extra}` : '';
    const when = w._updateAt
      ? (w._updatePublishedAt > 0 ? agoAr(w._updateAt, now()) : `رُصد ${agoAr(w._updateAt, now())}`)
      : '';
    const line = updateMeta(unit, releaseNote(w._newCount, 'chapter', when), w._updateAt);
    a.append(art, txt('b', 'uv-t1', w.title), line);
    a.onclick = () => open.manga(w);
    return a;
  }
  function poster(x, kind, go) {
    const a = cardWork(el('button', 'uv-po'), lifeOf(kind, x)); a.type = 'button';
    const art = fill(el('span', 'uv-art'), x, kind, x.poster ?? x.cover, x.title);
    const score = x.score ?? x.rating;
    const rest = kind === 'manga' ? (x.chapters ? (wideCards() ? countLabel(x.chapters, 'chapter') : `${x.chapters} فصل`) : '') : String(x.year ?? '');
    const meta = [rest, score ? Number(score).toFixed(1) : ''].filter(Boolean).join(' · ');
    const line = el('span', 'uv-t2');
    // التقييم بنجمته أولًا كبطاقات الأقسام، على العريض
    if (score && wideCards()) { const s = el('span', 'cn-poster-rate'); s.innerHTML = `${glyph('star', { size: 11, filled: true })}<b>${Number(score).toFixed(1)}</b>`; line.append(s, ...(rest ? [` · ${rest}`] : [])); } else line.textContent = meta;
    a.append(art, txt('b', 'uv-t1 uv-2l', x.title), line);
    a.onclick = go;
    return a;
  }
  /** شريط أعمال بالشكل المختار: أغلفة، أو عريض، أو مرقّم. `kind` نوعها، أو null فلكل عمل نوعه. */
  function shapedRail(shape, list, kind, go) {
    const r = rail(shape === 'wide' ? 'hr-uv-wide' : shape === 'ranked' ? 'uv-ranked' : '');
    list.slice(0, shape === 'ranked' ? 10 : wideCards() ? 24 : 12).forEach((x, i) => {
      const k = kind ?? x.type ?? 'anime';
      if (shape === 'wide') {
        const art = x.banner ?? x.background ?? x.raw?.wideBanner ?? null;
        const score = x.score ?? x.rating;
        return void r.append(wideCard({ el, title: x.title, art, life: lifeOf(k, x), mount: art ? null : (f) => fill(f, x, k, x.poster ?? x.cover, ''), meta: [x.year, score ? `★ ${Number(score).toFixed(1)}` : null], open: () => go(x) }));
      }
      const card = poster(x, k, () => go(x));
      if (shape === 'ranked') { const n = el('span', 'uv-rank', String(i + 1)); n.setAttribute('aria-hidden', 'true'); card.prepend(n); }
      r.append(card);
    });
    return r;
  }
  const skRail = (n, w, h) => { const r = rail(); for (let i = 0; i < n; i++) { const c = el('div', 'uv-po'); c.append(sk(w, h, 'uv-art-sk'), sk('70%', 13, 'uv-l1'), sk('45%', 11, 'uv-l2')); r.append(c); } return r; };

  /* ───── آخر المشاهدات: معاينة من أربعة أغلفة (قرار المالك) ─────
   * أغلفة 2:3 بعرض ربع السطر، أصغر من ملصقات الصفوف تحتها فلا تطغى عليها؛ تحتها العنوان سطرًا والتقدّم بلغة
   * النوع. لمسة تفتح العمل، والضغط المطوّل يفتح خياراته (أضف لمكتبتي، أزل من آخر المشاهدات). */
  function pressable(node, onTap, onHold) {
    let timer = 0, held = false, x = 0, y = 0;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    node.addEventListener('pointerdown', (e) => {
      held = false; x = e.clientX; y = e.clientY; cancel();
      if (onHold) timer = setTimeout(() => { timer = 0; node.classList.remove('pressing'); if (takesPress(node)) return; held = true; onHold(); }, 480);
      node.classList.add('pressing');
    });
    node.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 8) { cancel(); node.classList.remove('pressing'); } });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(t, () => { cancel(); node.classList.remove('pressing'); });
    node.addEventListener('contextmenu', (e) => { if (onHold) e.preventDefault(); });
    node.onclick = (e) => { if (held) { held = false; e.preventDefault(); return; } onTap(); };
    return node;
  }
  function recentCover(it) {
    const a = cardWork(el('button', 'uv-rv'), { ref: it.ref, work: { title: it.title, poster: it.cover, ...(it.kind === 'movie' || it.kind === 'series' ? { type: it.kind } : {}) }, options: open.itemMenu ? () => open.itemMenu(it) : null }); a.type = 'button';
    const art = fill(el('span', 'uv-rv-art'), it, it.section, it.cover, it.title);
    a.append(art, txt('b', 'uv-rv-t', it.title || 'عمل'), txt('span', 'uv-rv-s', [KIND_AR[it.kind] ?? KIND_AR[it.section] ?? '', it.label].filter(Boolean).join(' · ')));
    a.setAttribute('aria-label', `${it.title ?? ''}${it.label ? `، ${it.label}` : ''}`);
    return pressable(a, () => open.item(it), open.itemMenu ? () => open.itemMenu(it) : null);
  }
  function recentSection(list) {
    const s = el('section', 'uv-sec uv-sec--recent');
    s.dataset.history = '';
    s.append(head(planOf().title('recent', 'آخر المشاهدات'), open.recent ? () => open.recent() : null, 'عرض الكل'));
    const g = el('div', 'uv-rv-grid');
    g.dataset.shelf = 'cover';
    // أربعة على الجوال كما صُمّمت، وعلى العريض صف يملأ السطر ويُقلَّب
    list.slice(0, wideCards() ? 16 : 4).forEach((it) => g.append(recentCover(it)));
    s.append(g);
    return s;
  }

  /* ───── تصفّح: أربعة أبواب تحت البنر مباشرة ─────
   * شبكة 2×2 بخطوط شعرية لا صناديق (فكرة تصفّح المانجا)، وهوية الموحد: أغلفة صغيرة متراكبة من الأنواع
   * الثلاثة، والاسم، وسطر حيّ، وسهم. الأبواب بارتفاع ثابت فلا يتغيّر شيء حين تصل البيانات. */
  const cov = (x) => x?.cover ?? x?.poster ?? x?.posterSmall ?? x?.coverImage?.large ?? null;
  function browseDoor(label, sub, covers, go) {
    const b = el('button', 'uv-door'); b.type = 'button';
    const art = el('span', 'uv-door-art'); art.setAttribute('aria-hidden', 'true');
    for (const [x, kind] of covers.filter((c) => c?.[0]).slice(0, 3)) art.append(fill(el('span', 'uv-door-cv'), x, kind, cov(x)));
    const t = el('span', 'uv-door-text'); t.append(el('span', 'uv-door-l', label), el('small', 'uv-door-s', sub));
    b.append(art, t);
    b.onclick = go;
    return b;
  }
  const previewMix = (...lists) => {
    const out = [];
    for (let i = 0; i < 3; i++) for (const [list, kind] of lists) if (list?.[i]) out.push([list[i], kind]);
    return out;
  };
  function browseUpdatesDoor() {
    const manga = data.mangaUpdates?.() ?? [];
    const series = data.seriesUpdates?.() ?? [];
    const movies = data.movieUpdates?.() ?? [];
    const anime = data.animeUpdates?.() ?? [];
    const count = manga.length + anime.length + series.length + movies.length;
    const door = browseDoor('آخر التحديثات', count ? `${count} تحديثًا` : 'فصول وحلقات وأفلام',
      previewMix([manga, 'manga'], [anime.map((u) => u.x), 'anime'], [series.map((u) => u.x), 'cinema'], [movies.map((u) => u.x), 'cinema']),
      () => openSub('updates'));
    door.dataset.uvDoor = 'updates';
    return door;
  }
  function browseSection() {
    const a = data.animeHome?.() ?? null;
    const c = data.cinema?.() ?? null;
    const manga = data.mangaPopular?.() ?? [];
    const genres = new Set([...(a?.trending ?? []), ...(c?.movie ?? []), ...(c?.series ?? [])].flatMap((x) => x?.genres ?? []));
    const s = el('section', 'uv-browse');
    s.dataset.row = 'browse';
    s.append(head(planOf().title('browse', 'تصفّح')));
    const grid = el('nav', 'uv-doors'); grid.setAttribute('aria-label', 'تصفّح كل الأعمال');
    grid.append(
      browseUpdatesDoor(),
      browseDoor('الرائج', 'الأنواع الثلاثة', previewMix([a?.trending, 'anime'], [manga, 'manga'], [c?.series, 'cinema']), () => openSub('trending')),
      browseDoor('التصنيفات', 'لكل نوع', previewMix([c?.movie, 'cinema'], [a?.trending?.slice(3), 'anime'], [manga.slice(3), 'manga']), () => (open.categories ? open.categories() : open.browse('anime'))),
      browseDoor('كل الأعمال', 'الأشهر', previewMix([c?.series?.slice(3), 'cinema'], [manga.slice(6), 'manga'], [a?.trending?.slice(6), 'anime']), () => (open.discover ? open.discover() : open.browse('anime'))),
    );
    s.append(grid);
    return s;
  }

  /* ───── الرئيسية ───── */
  // البنر و«تصفّح» يُبنيان مع الصفحة؛ تغيير الفلتر يعيد ما تحت الفلتر وحده (لا يهدم البنر ولا الشريط)
  function renderUpdatesSection() {
    const plan = planOf();
    if (!plan.shows('updates')) return null;
    const allow = st.filter === 'manga' ? 'manga' : st.filter === 'cinema' ? 'cinema' : st.filter === 'anime' ? 'anime' : st.upd;
    const list = updates(allow);
    const s = el('section', 'uv-sec');
    s.dataset.uvRole = 'updates';
    s.dataset.row = 'updates';
    s.append(head(plan.title('updates', 'آخر التحديثات'), () => openSub('updates')));
    if (st.filter === 'all') s.append(updTabs(st.upd, (k) => { const previous = bodyKey(); st.upd = k; repaintBody(previous); }));
    if (!list.length) s.append(el('p', 'uv-none', 'لا تحديثات موثّقة حاليًا'));
    else {
      const r = rail();
      list.slice(0, wideCards() ? 24 : 12).forEach((u) => r.append(u.node()));
      s.append(r);
    }
    return s;
  }
  function renderBody(previousBody = null, retainedScrolls = []) {
    const body = el('div', 'uv-body');
    const plan = planOf();
    const rows = [];
    // «تصفّح» فوق الفلتر كما صُمّم؛ من رتّبه في «رئيسيتي» يأخذ مكانه بين الصفوف
    if (plan.ordered && plan.shows('browse')) rows.push(['browse', browseSection()]);
    const cont = plan.shows('recent') ? (data.continue() ?? []).filter((it) => passes(it.kind ?? it.section, st.filter)) : [];
    if (cont.length) rows.push(['recent', recentSection(cont)]);
    if (plan.shows('schedule') && (st.filter === 'all' || st.filter === 'anime')) rows.push(['schedule', airSchedule(data.animeHome()?.week, plan.title('schedule', 'جدول البث'))]);
    const updateSection = renderUpdatesSection();
    if (updateSection) rows.push(['updates', updateSection]);
    for (const [t, list, kind, go] of trendRows()) {
      if (!plan.shows(kind)) continue;
      const title = plan.title(kind, t);
      const shape = plan.shape(kind);
      const fingerprint = JSON.stringify([title, shape, trendFingerprint(list)]);
      const previous = [...(previousBody?.children ?? [])].find(node => node.dataset.uvTrend === kind);
      if (previous?.dataset.uvFingerprint === fingerprint) {
        for (const rail of previous.querySelectorAll('.uv-rail')) retainedScrolls.push([rail, rail.scrollLeft]);
        rows.push([kind, previous]); continue;
      }
      const s = el('section', 'uv-sec'); s.append(head(title, () => (kind === 'english' ? open.english() : open.browse(sectionOf(kind)))));
      s.dataset.uvTrend = kind; s.dataset.uvFingerprint = fingerprint;
      s.append(list?.length ? shapedRail(shape, list, kind === 'english' ? 'manga' : kind, go) : skRail(4, 120, 180));
      rows.push([kind, s]);
    }
    // كتالوجات إضافات المستخدم: بعد كل الصفوف، أو حيث رتّبها
    const extra = addonRows?.mount((type) => passes(type ?? 'anime', st.filter), { layout: plan, split: plan.split });
    if (plan.split) rows.push(...(extra ?? []));
    body.append(...catalogs.arrange(plan, rows));
    if (extra && !plan.split) body.append(extra);
    if (extra) body.dataset.addons = '';
    return body;
  }
  function trendRows(filter = st.filter) {
    const rows = [];
    if (passes('anime', filter)) rows.push(['الأنمي الرائج', data.animeHome()?.trending, 'anime', (x) => open.anime(x)]);
    if (passes('manga', filter)) rows.push(['المانجا الرائجة', data.mangaPopular(), 'manga', (x) => open.manga(x)]);
    // صف بلا هيكل: يظهر حين يجتمع ما يستحقه، ولا يُعرض له مكان فارغ
    const english = passes('english', filter) ? data.mangaEnglish?.() ?? [] : [];
    if (english.length) rows.push(['إنجليزي فقط', english, 'english', (x) => open.manga(x)]);
    if (passes('series', filter)) rows.push(['مسلسلات', data.cinema()?.series, 'series', (x) => open.cinema(x)]);
    if (passes('movie', filter)) rows.push(['أفلام', data.cinema()?.movie, 'movie', (x) => open.cinema(x)]);
    return rows;
  }
  // Live update feeds must not remount hero, trending rails, dock, or navigation.
  // Only the update door, update shelf and an open Updates modal are reconciled.
  function refreshUpdates() {
    if (!host?.isConnected) return;
    if (signature() !== lastSig) savedBodies.clear();
    const previousDoor = host.querySelector('[data-uv-door="updates"]');
    if (previousDoor) previousDoor.replaceWith(browseUpdatesDoor());
    const previous = host.querySelector('[data-uv-role="updates"]');
    const next = renderUpdatesSection();
    if (previous && next) {
      const existing = new Map([...previous.querySelectorAll('.uv-up[data-update-key]')]
        .map((card) => [card.dataset.updateKey, card]));
      const nextRail = next.querySelector('.uv-rail');
      const oldRail = previous.querySelector('.uv-rail');
      for (const card of [...(nextRail?.querySelectorAll('.uv-up[data-update-key]') ?? [])]) {
        const reused = existing.get(card.dataset.updateKey);
        if (!reused) continue;
        const oldMeta = reused.querySelector('.uv-t2'), newMeta = card.querySelector('.uv-t2');
        if (oldMeta && newMeta && oldMeta.textContent !== newMeta.textContent) oldMeta.replaceWith(newMeta);
        reused.onclick = card.onclick;
        card.replaceWith(reused);
      }
      const scroll = oldRail?.scrollLeft ?? 0;
      previous.replaceWith(next);
      if (nextRail) nextRail.scrollLeft = scroll;
    } else if (next && !previous) {
      host.querySelector('.uv-body')?.append(next);
    } else if (previous && !next) previous.remove();
    if (overlay?.isConnected && st.sub === 'updates' && !suspended) paintSub();
    lastSig = signature();
  }

  function repaintBody(previousKey = bodyKey()) {
    const old = host?.querySelector('.uv-body');
    if (!old) return render();
    const y = host.ownerDocument.defaultView?.scrollY ?? 0;
    const rails = [...old.querySelectorAll('.uv-rail')].map(rail => [rail, rail.scrollLeft]);
    savedBodies.set(previousKey, { node: old, y, rails });
    const key = bodyKey();
    let saved = savedBodies.get(key);
    savedBodies.delete(key);
    // صفوف الإضافات لها مراقب واحد حي: جسم محفوظ فيه صفوف لم تصل يُبنى من جديد، لا يعود هيكلًا للأبد
    if (saved && 'addons' in saved.node.dataset) saved = null;
    old.replaceWith(saved?.node ?? renderBody());
    for (const [rail, left] of saved?.rails ?? []) rail.scrollLeft = left;
    lastSig = signature();
    host.ownerDocument.defaultView?.scrollTo?.(0, saved?.y ?? y);
  }
  function render() {
    if (!host) return;
    savedBodies.clear();
    lastSig = signature();
    const y = host.ownerDocument.defaultView?.scrollY ?? 0;
    const previousBody = host.querySelector('.uv-body');
    const retainedScrolls = [];
    const page = el('div', 'uv');
    const plan = planOf();
    page.append(renderHero(), ...(plan.shows('browse') && !plan.ordered ? [browseSection()] : []));
    const t = tabs(st.filter, UNIFIED_FILTERS, (k) => {
      if (k === st.filter) return;
      const previous = bodyKey();
      st.filter = k; writeFilter(k);
      for (const b of t.children) { const on = b.textContent === UNIFIED_FILTERS.find(([x]) => x === k)[1]; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
      repaintBody(previous);
    });
    page.append(t, renderBody(previousBody, retainedScrolls));
    host.replaceChildren(page);
    for (const [rail, left] of retainedScrolls) rail.scrollLeft = left;
    ensureSilk();
    host.ownerDocument.defaultView?.scrollTo?.(0, y);
  }

  /* ───── الحرير خلف البنر وحده ───── */
  function ensureSilk() {
    const hero = host.querySelector('.uv-hero'); if (!hero) return;
    if (!silkWrap) {
      silkWrap = el('div', 'uv-silk'); silkWrap.setAttribute('aria-hidden', 'true');
      const c = el('canvas'); silkWrap.append(c);
      try { silk = createSilk(c); } catch { silk = null; }
    }
    hero.prepend(silkWrap);
    const list = hero._list; if (list?.length) tint(list[st.hero]);
  }

  /* ───── الصفحات الفرعية: فوق الشاشة، بلا الشريط العلوي ───── */
  function openSub(kind) {
    st.sub = kind;
    st.updAsked = false; // كل فتح لصفحة التحديثات يجلب الأحدث مرة
    overlay?.remove();
    suspended = false;
    overlay = el('div', 'uv-page'); overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
    paintSub();
    (host.closest('.v35') ?? host.ownerDocument.body).append(overlay);
    // الطبقة صفحة بعقد الحركة نفسه: تلاشٍ واندفاع للداخل (page-motion.js)
    overlay.classList.add('in');
    // الطبقة تغطي الرئيسية كلها: خلفيتها المتحركة تتوقف من أول الدخول (لا تُرى حركتها البطيئة في 400ms)
    // ولا تُرسم تحتها، فلا تزاحم حركة الطبقة نفسها. تعود حين تُزال الطبقة.
    silk?.setCovered?.(true);
    layerIn(overlay);
  }
  function closeSub() {
    if (!overlay || suspended) return false;
    const o = overlay; overlay = null; st.sub = null;
    o.classList.remove('in');
    layerOut(o, () => { o.remove(); if (!overlay) silk?.setCovered?.(false); });
    return true;
  }
  function suspend() {
    if (!overlay || suspended) return false;
    suspended = true;
    suspendedScroll = overlay.scrollTop || 0;
    overlay.style.pointerEvents = 'none';
    return true;
  }
  function hideSuspended() {
    if (!suspended || !overlay) return;
    overlay.style.visibility = 'hidden';
    overlay.setAttribute('aria-hidden', 'true');
  }
  function resume() {
    if (!suspended || !overlay) return false;
    suspended = false;
    overlay.style.visibility = '';
    overlay.style.pointerEvents = '';
    overlay.removeAttribute('aria-hidden');
    overlay.scrollTop = suspendedScroll;
    return true;
  }
  function discardSuspended() {
    if (!suspended) return false;
    overlay?.remove();
    overlay = null; suspended = false; st.sub = null;
    silk?.setCovered?.(false);
    return true;
  }
  function paintSub() {
    if (!overlay) return;
    const top = el('div', 'uv-ptop');
    const back = el('button', 'uv-back'); back.type = 'button'; back.setAttribute('aria-label', 'رجوع'); back.innerHTML = glyph('back', { size: 24 }); back.onclick = closeSub;
    const body = el('div', 'uv-pbody');
    if (st.sub === 'schedule') {
      top.append(back, el('h1', null, 'جدول البث'));
      // «نزلت» (كل ما نزل، الأحدث أولًا) و«قادمة» (حتى الأسبوع القادم، الأقرب أولًا)، مقسّمة بالأيام
      const week = data.animeHome()?.week ?? [];
      const t = now();
      const mode = st.airTab ?? 'soon';
      body.append(tabs(mode, [['soon', 'قادمة'], ['aired', 'نزلت']], (k) => { st.airTab = k; paintSub(); }));
      const list = mode === 'aired'
        ? week.filter((e) => e.airingAt <= t).sort((a, b) => b.airingAt - a.airingAt)
        : week.filter((e) => e.airingAt > t && e.airingAt - t <= 7 * 86_400_000).sort((a, b) => a.airingAt - b.airingAt);
      if (!list.length) body.append(el('p', 'uv-none', mode === 'aired' ? 'لم ينزل شيء هذا الأسبوع' : 'لا حلقات قادمة'));
      let day = null, grid = null;
      for (const e of list) {
        const d = riyadhDay(e.airingAt) - riyadhDay(t);
        if (d !== day) { day = d; body.append(el('h3', 'uv-dayhead', d === 0 ? 'اليوم' : d === 1 ? 'غدًا' : d === -1 ? 'أمس' : DAYS_AR[new Date(e.airingAt + 3 * 3600_000).getUTCDay()])); grid = el('div', 'uv-grid'); body.append(grid); }
        grid.append(airCard(e));
      }
    } else if (st.sub === 'trending') {
      // الرائج بالتناوب بين الأنواع (لا يطغى نوع على غيره)، وبفلتر النوع نفسه
      top.append(back, el('h1', null, 'الرائج'));
      const k = st.trendTab ?? 'all';
      body.append(tabs(k, UNIFIED_FILTERS, (x) => { st.trendTab = x; paintSub(); }));
      const pools = trendRows('all').filter(([, , kind]) => kind !== 'english' && (k === 'all' || sectionOf(kind) === k)).map(([, list, kind, go]) => (list ?? []).map((x) => [x, kind, go]));
      const grid = el('div', 'uv-grid');
      const longest = Math.max(0, ...pools.map((l) => l.length));
      for (let i = 0; i < longest; i++) for (const l of pools) if (l[i]) grid.append(poster(l[i][0], l[i][1], () => l[i][2](l[i][0])));
      body.append(grid.childElementCount ? grid : el('p', 'uv-none', 'نجهّز الرائج…'));
    } else {
      top.append(back, el('h1', null, 'آخر التحديثات'));
      body.append(tabs(st.subTab, UPD, (k) => { st.subTab = k; paintSub(); }));
      // لسان قسم: الخط الزمني نفسه الذي في صفحة تحديثات القسم، بتحميل الأقدم من الخادم (#323 O-2)
      if (st.subTab !== 'all' && data.timeline) {
        const feed = el('div', 'uv-timeline');
        body.append(feed);
        data.timeline(feed, st.subTab);
      } else {
        const grid = el('div', 'uv-grid');
        updates(st.subTab).forEach((u) => grid.append(u.node()));
        body.append(grid);
        // «الكل» يجلب أحدث تحديثات الأنمي والسينما عند فتحه كما يفعل لسان كل قسم، ويُعاد رسمه حين تصل: كان يعرض لقطة
        // من آخر رسم للرئيسية، فإن فشلت أو سبقت جاهزية الخادم بقي الأنمي غائبًا (بلاغ المالك)
        if (data.refreshUpdates && !st.updAsked) {
          st.updAsked = true;
          const shown = grid.childElementCount;
          void Promise.resolve(data.refreshUpdates()).then(() => {
            if (st.sub === 'updates' && st.subTab === 'all' && updates('all').length !== shown) paintSub();
          }).catch(() => {});
        }
        // «الكل» أحدث ما في الأقسام معًا؛ الأقدم من لسان كل قسم
        if (data.timeline && grid.childElementCount) {
          const older = el('div', 'uv-older');
          older.append(el('span', null, 'الأقدم في:'));
          for (const [k, l] of UPD.slice(1)) { const b = el('button', 'uv-older-tab', l); b.type = 'button'; b.onclick = () => { st.subTab = k; paintSub(); overlay?.scrollTo?.({ top: 0, behavior: 'instant' }); }; older.append(b); }
          body.append(older);
        }
      }
    }
    // D-029: preserve the tab host and header so the global tab animation
    // targets the NEW content after a tab switch instead of a detached node.
    const previous = overlay.querySelector('.uv-pbody');
    const oldBar = previous?.querySelector('.uv-tabs');
    const newBar = body.querySelector('.uv-tabs');
    if (previous && oldBar && newBar && overlay.querySelector('.uv-ptop h1')?.textContent === top.querySelector('h1')?.textContent) {
      for (const button of oldBar.children) {
        const on = [...newBar.children].some((b) => b.classList.contains('on') && b.textContent === button.textContent);
        button.classList.toggle('on', on);
        button.setAttribute('aria-selected', String(on));
      }
      newBar.replaceWith(oldBar);
      previous.replaceChildren(...body.children);
    } else {
      overlay.replaceChildren(top, body);
    }
  }

  /** بصمة رخيصة لما يُعرض: الفلتر و«تابع» بتقدّمه وأطوال القوائم. */
  let lastSig = '';
  function signature() {
    const n = (x) => (Array.isArray(x) ? x.length : x ? 1 : 0);
    const cont = (data.continue() ?? []).slice(0, 12).map((it) => `${it.ref ?? it.id}@${it.at ?? it.viewedAt ?? ''}:${it.label ?? it.chapterLabel ?? ''}`).join(',');
    const a = data.animeHome?.() ?? null;
    const c = data.cinema?.() ?? null;
    // Include event identities, not just lengths: chapter 125 replacing 124
    // is still a new release even if both snapshots have one row.
    const chapters = (data.mangaUpdates?.() ?? []).slice(0, 24)
      .map((w) => `${w.raw?.id ?? w.title}:${w._updateAt}:${w._latestChapter?.chapterNumber}:${w._newCount}`).join(';');
    const episodes = (data.seriesUpdates?.() ?? []).slice(0, 24)
      .map((u) => `${u.x?.id}:${u.season}:${u.episode}:${u.released}`).join(';');
    const films = (data.movieUpdates?.() ?? []).slice(0, 24)
      .map((u) => `${u.x?.id}:${u.at}`).join(';');
    const animeEps = (data.animeUpdates?.() ?? []).slice(0, 24)
      .map((u) => `${u.x?.id}:${u.episode}:${u.at}`).join(';');
    return [st.filter, cont, n(a?.week), n(a?.trending), n(c?.movie), n(c?.series), chapters, episodes, films, animeEps, n(data.mangaPopular?.()), (data.mangaEnglish?.() ?? []).slice(0, 12).map((w) => w.raw?.id).join()].join('|');
  }

  function start() {
    stop();
    turning = dwell(7, {
      seen: () => {
        const d = host?.ownerDocument, page = host?.closest?.('.page');
        return !(!host?.isConnected || held?.isConnected || d?.hidden || overlay || (d?.defaultView?.scrollY ?? 0) > 200 || (page && (!page.classList.contains('active') || arriving(page))));
      },
      turn: () => setHero(st.hero + 1, 1),
    });
    turning.start();
  }
  function stop() { turning?.stop(); turning = null; }

  return {
    mount(node) { host = node; render(); start(); },
    /** `ifChanged`: يُعاد البناء فقط إن تغيّر ما يُعرض (الرجوع للرئيسية لا يهدم الشرائط ومواضعها). */
    refresh({ ifChanged = false } = {}) {
      if (!host?.isConnected) return;
      if (ifChanged && signature() === lastSig) return;
      render();
    },
    back: closeSub,
    refreshUpdates,
    suspend, hideSuspended, resume, discardSuspended, motionNode: () => overlay,
    destroy() { stop(); addonRows?.stop(); savedBodies.clear(); if (!discardSuspended()) closeSub(); silk?.destroy?.(); silk = null; silkWrap = null; host = null; },
  };
}
