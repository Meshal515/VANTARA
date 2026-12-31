import { createExpandBanner } from './hero-expand.js';
import { expandingHero, heroDots, portraitHero } from './home-look.js';
import { tagWork } from '../lib/removed-works.js';
import { cardWork } from './card-life.js';
import { countLabel, leftLabel, wideCards } from './plural.js';
import { officialArt, officialBackdrops } from '../lib/official-art.js';
import { createWorkFlow } from './flow.js';
import { DUR, EASE, reduced, run } from './motion-system.js';
import { liveMark } from './logo-mark.js';
import { logoImage, savedLogo } from '../lib/work-logos.js';
/**
 * رئيسية الأنمي — التصميم المعتمد (2026-11): البنر من جدول اليوم، ثم «تابع المشاهدة»، ثم جدول البث.
 *
 * - البنر بنسبة الصورة الأصلية 16:9 (لا قصّ ولا تكبير يضعفها)، وتحته شعار العمل ثم حالته وحلقته،
 *   وفعل واحد صادق: «شاهد الحلقة N» لما نزل، و«افتح العمل» لما لم ينزل بعد.
 * - التشكيلة تحته: الأبعد نزولًا أولًا، ثم الأقرب، ثم «ينزل الآن» (5 دقائق أو أقل)، ثم ما نزل من الأحدث
 *   للأقدم. لمس غلاف يبدّل البنر وشعاره ومعلوماته. الصورة الجديدة لا تظهر قبل فكّها، فلا وميض.
 * - «تابع المشاهدة» بلا حاوية: صورة الحلقة، وشريط التقدم تحتها، والغلاف شارة مقطوعة في حدّها.
 * - جدول البث بلا حاويات: أيام الأسبوع بتواريخها، وكل صف الوقت ثم صورة الحلقة ثم الاسم وحالته.
 *
 * الحركة transform/opacity فقط وتُطفأ مع «تقليل الحركة». البيانات من fetchAnimeHome كما هي.
 */

const SOON_MS = 5 * 60_000;
/** كم ينتظر البنر شعاره قبل أن يظهر باسمه. ما وصل بعدها يحل محل الاسم (logo-mark.js). */
const LOGO_WAIT = 2500;
const DAY_AR = new Intl.DateTimeFormat('ar', { weekday: 'long', timeZone: 'Asia/Riyadh' });

/** حالة حلقة اليوم بالنسبة إلى «الآن». */
export function airingStatus(at, now = Date.now()) {
  const m = Math.round((at - now) / 60_000);
  if (at <= now) return { kind: 'aired', text: 'نزلت' };
  if (at - now <= SOON_MS) return { kind: 'now', text: 'ينزل الآن' };
  if (m < 60) return { kind: 'soon', text: `بعد ${m} ${m >= 3 && m <= 10 ? 'دقائق' : 'دقيقة'}` };
  const h = Math.floor(m / 60);
  const r = m % 60;
  const hours = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ${h <= 10 ? 'ساعات' : 'ساعة'}`;
  return { kind: 'later', text: `بعد ${hours}${r >= 10 ? ` و${r} د` : ''}`, short: h <= 2 ? `بعد ${hours}` : `بعد ${h} س` };
}

/** سطر الموعد في البنر. يوم قليل الحلقات تكمله أعمال الأيام التالية: «اليوم» لما موعده اليوم وحده. */
export function whenSaid(airingAt, st, now, { clock12, meccaDay }) {
  if (st.kind === 'now') return 'ينزل الآن';
  if (st.kind === 'aired') return `نزلت اليوم ${clock12(airingAt)}`;
  return meccaDay(airingAt) === meccaDay(now) ? `التالية اليوم · ${st.text}` : `${DAY_AR.format(new Date(airingAt))} ${clock12(airingAt)}`;
}

/** ترتيب التشكيلة: الأبعد نزولًا أولًا … الأقرب، ثم ما نزل من الأحدث للأقدم. */
export function lineupOrder(items, now = Date.now()) {
  const future = items.filter((m) => m.airingAt > now).sort((a, b) => b.airingAt - a.airingAt);
  const past = items.filter((m) => m.airingAt <= now).sort((a, b) => b.airingAt - a.airingAt);
  return [...future, ...past];
}

/** أقل من ثمان في يوم هادئ: يكمل الصف أقرب ما سينزل بعد اليوم، بوقته «بعد 20 س». فلا نصف صف فارغ ولا يوم بلا بنر. */
export const LINEUP_MIN = 8;
export function withUpcoming(week, items, now = Date.now()) {
  const have = new Set(items.map((m) => String(m.id)));
  const next = week.filter((m) => m.airingAt > now && !have.has(String(m.id))).sort((a, b) => a.airingAt - b.airingAt);
  const out = [...items];
  for (const m of next) {
    if (out.length >= LINEUP_MIN) break;
    if (!have.has(String(m.id))) { have.add(String(m.id)); out.push(m); }
  }
  return out;
}

/** صف اليوم: حلقات اليوم بترتيبها، ثم ما أُكمل به يوم هادئ من الأقرب. فيوم بلا حلقات يبدأ بالأقرب لا بما بعد يومين. */
export const todayRow = (week, todays, now = Date.now()) => [...lineupOrder(todays, now), ...withUpcoming(week, todays, now).slice(todays.length)];

/** البنر الافتراضي: أقرب ما سينزل، وإن لم يبقَ شيء اليوم فآخر ما نزل. */
export function defaultPick(order, now = Date.now()) {
  const future = order.filter((m) => m.airingAt > now);
  return future[future.length - 1] ?? order.find((m) => m.airingAt <= now) ?? order[0] ?? null;
}

/**
 * آخر بنر «اليوم» محسوم: أي عمل اختير لأي افتراضي، وصورته وشعاره. الدخول التالي يرسمه في أول إطار
 * بدل بنر أسود ثم ظهور مفاجئ. يُستعمل فقط إن كان الافتراضي المحسوب الآن هو نفسه (لا عمل من يوم سابق).
 */
export const TODAY_KEY = 'vantara.anime.todayHero.v1';
export function readTodayMemory(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage?.getItem(TODAY_KEY) ?? 'null');
    return v && typeof v === 'object' && v.for != null && v.id != null && typeof v.src === 'string' ? v : null;
  } catch { return null; }
}
export function writeTodayMemory(v, storage = globalThis.localStorage) {
  try { storage?.setItem(TODAY_KEY, JSON.stringify({ for: v.for, id: v.id, src: v.src, logo: v.logo ?? null, at: v.at ?? Date.now() })); } catch { /* تخزين محجوب */ }
}
/** العمل الذي يبدأ به البنر: المحفوظ لنفس الافتراضي إن كان في تشكيلة اليوم، وإلا الافتراضي. */
export function initialPick(order, first, memory) {
  if (!first) return { m: null, memory: null };
  if (memory && String(memory.for) === String(first.id)) {
    const m = order.find((x) => String(x.id) === String(memory.id));
    if (m) return { m, memory };
  }
  return { m: first, memory: null };
}

/** أقل عرض لغلاف يملأ شاشة الجوال: AniList يعطي 460، وبعض الأعمال 230. */
const SHARP_COVER = 400;
export function createAnimeToday(h) {
  const { el, image, glyph, unitLabel, isMovie, openAnime, loadAnimeArt, episodeStill, clock12, meccaDay, dayLabel, minutesLeft, moreButton, openContinueMenu, genreAr, centerInStrip, heroMemory = null, side = null, onHero = null, seriesBackdrop = null } = h;
  const artCache = new Map();
  const artFor = (m) => {
    // انقطاع عابر لا يُحفظ: من يسأل بعده يسأل المصدر من جديد
    if (!artCache.has(m.id)) artCache.set(m.id, loadAnimeArt(m.id).catch(() => null).then((art) => { if (!art) artCache.delete(m.id); return art; }));
    return artCache.get(m.id);
  };
  /** صورة عريضة بجودتها: الصورة العريضة الأصلية، ثم صورة الحلقة. بانر AniList (400px) يُكبَّر فيضعف فلا يُستعمل هنا. */
  /**
   * صور البنر العريضة بترتيب صفحة العمل نفسها (anime.js، paintHero): الرسمي أولًا (lib/official-art.js)،
   * ثم لقطة الحلقة، ثم بنر AniList. كان البنر يأخذ fanart واللقطة فقط، فالعمل الذي له خلفية في
   * صفحته (Ace of the Diamond مثلًا) يظهر هنا بغلافه.
   */
  const wideCandidates = (m, art) => {
    const out = [];
    const add = (src) => { if (src && !out.includes(src)) out.push(src); };
    // الخلفية التي ظهرت فعلًا لهذا العمل (في صفحته أو هنا): ذاكرة صفحة العمل نفسها، فتظهر فورًا
    add(heroMemory?.get(m.id));
    for (const src of officialBackdrops(art)) add(src);
    const shot = episodeStill(m, m.episode, art);
    if (shot.still) add(shot.src);
    add(m.banner);
    return out;
  };
  const wideOf = (m, art) => wideCandidates(m, art)[0] ?? null;
  /** أول صورة عريضة تُحمَّل فعلًا من القائمة بالترتيب (رابط metahub قد يفشل لعمل بلا خلفية). */
  const firstDecoded = async (list) => {
    for (const src of list) if (await decoded(src)) return src;
    return null;
  };
  const decoded = (src) => new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => (img.decode?.() ?? Promise.resolve()).then(() => resolve(img), () => resolve(img));
    img.onerror = () => resolve(null);
    img.src = src;
  });
  /** شعار العمل جاهزًا للعرض من ذاكرة الشعارات الواحدة (lib/work-logos.js). ما تأخر عن المهلة يركّبه المكان الحيّ حين يصل. */
  const logoFor = (url) => logoImage(url).then((ok) => (ok ? url : null));
  const logoSoon = (m) => { const now = savedLogo(`anime:${m.id}`); return now ? logoFor(now) : artFor(m).then((a) => logoFor(a?.logo)); };
  // تصنيف من إضافة بلا اسم عربي عندنا لا يُكتب إنجليزيًا بين العربي
  const genresLine = (m) => (m.genres ?? []).map(genreAr).filter((g) => !/[A-Za-z]/.test(g)).slice(0, 2).join('، ');

  /** ما يحتاجه بنر العمل جاهزًا ومفكوكًا: { src, logo } (logo null = لا شعار له، أو لم يصل في وقته). */
  async function prepare(m) {
    // السينمائي على الجوال: الغلاف الطولي يملأ الشاشة كما في السينما (المالك، 30 ديسمبر: «المفروض غلاف هنا وليس بنر»)،
    // وهو غلاف العمل نفسه الذي تراه في التشكيلة تحته
    if (portraitHero('anime') && m.poster) {
      const wait = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
      const [logo, img] = await Promise.all([wait(logoSoon(m), LOGO_WAIT), wait(decoded(m.poster), 6000)]);
      // غلاف 230 بكسل على شاشة 1080 يتمدد خمس مرات فيتغبّش، ولا نسخة أكبر له في أي مصدر (Demons' Crest، المالك، 31 ديسمبر 2026):
      // صورته العريضة الرسمية أو لقطة حلقته مكانه. ولا شيء منهما: غلافه بمقاسه، لا ممدودًا
      if (!img || img.naturalWidth >= SHARP_COVER) return { src: m.poster, logo, cover: true };
    }
    // بيانات العمل (ومنها معرّف IMDb الذي يأتي منه الشعار والخلفية) قد تتأخر ثواني: كانت المهلة 1.5 ثانية
    // فيُعرض الغلاف والاسم بديلًا نهائيًا لعمل له بنر وشعار. الآن 6 ثوانٍ، والبنر الحالي ثابت حتى يجهز
    // الجديد كله (والغلاف المختار ينبض). بعدها فقط البديل: الغلاف، أو الاسم.
    const deadline = Date.now() + 6000;
    const late = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), Math.max(0, deadline - Date.now())))]);
    // الشعار والصورة يُطلبان معًا: كان الشعار يبدأ بعد الصورة فيطول الانتظار بمجموعهما
    let logo = null;
    const mark = Promise.race([logoSoon(m).then((got) => { logo = got; }), new Promise((r) => setTimeout(r, LOGO_WAIT))]);
    const art0 = await late(artFor(m));
    let [src] = await Promise.all([late(firstDecoded(wideCandidates(m, art0))), mark]);
    // موسم بلا خلفية خاصة: خلفية عمله الأب كما في صفحة العمل (تحتاج علاقاته، وهي في تفاصيله فقط)
    if (!src && seriesBackdrop && m.relations?.length) src = await late(seriesBackdrop(m).then((b) => (b ? decoded(b).then((ok) => (ok ? b : null)) : null)));
    // ما ظهر يُحفظ لصفحة العمل وللمرة القادمة؛ لقطة الحلقة وبنر AniList ليسا خلفية العمل فلا يُحفظان
    if (src && officialBackdrops(art0).includes(src)) heroMemory?.set(m.id, src);
    if (!src) await late(decoded(m.poster));
    return { src: src ?? null, logo };
  }
  /**
   * «اليوم» يُجهَّز قبل دخول القسم (عند فتح التطبيق أو في وقت الخمول): صورة البنر الافتراضي وشعاره يُفكّان
   * ويُحفظ اختياره، فأول دخول يجده في أول إطار.
   */
  async function prewarm(week, now = Date.now()) {
    const day = meccaDay(now);
    const items = (week ?? []).filter((m) => meccaDay(m.airingAt) === day);
    const first = defaultPick(lineupOrder(items.length ? items : withUpcoming(week ?? [], [], now), now), now);
    if (!first) return null;
    const mem = readTodayMemory();
    if (mem && String(mem.for) === String(first.id)) {
      await Promise.all([decoded(mem.src), mem.logo ? logoFor(mem.logo) : null]);
      return mem;
    }
    const ready = await prepare(first);
    if (!ready.src) return null;
    const v = { for: first.id, id: first.id, src: ready.src, logo: ready.logo };
    writeTodayMemory(v);
    return v;
  }

  // ───────────── البنر وتشكيلة اليوم ─────────────
  /** الشعار والسطر والأزرار لعمل: للسينمائي وللمتوسّع معًا. */
  function bodyFor(m, logoSrc) {
    // عمل يكمل المتوسّع وليس من جدول اليوم: لا يُقال عنه إنه نزل
    const st = m.airingAt ? airingStatus(m.airingAt, Date.now()) : null;
    const meta = el('div', 'ah-meta');
    const mark = liveMark(el('div', 'ah-mark'), {
      ref: `anime:${m.id}`, logo: logoSrc, ask: async () => { const art = await artFor(m); return art ? art.logo ?? null : undefined; },
      name: () => Object.assign(el('h2', `ah-name${m.title.length > 26 ? ' ah-name--long' : ''}`, m.title), { dir: 'auto' }),
      picture: (src) => Object.assign(new Image(), { src, alt: m.title, className: 'ah-logo', decoding: 'sync' }),
      // شعارات TVDB يابانية في الغالب: لا تقول أي عمل هذا، فالاسم أول السطر معها
      on: (src) => { if (src.includes('thetvdb.com')) meta.prepend(Object.assign(el('span', 'ah-said', m.title), { dir: 'auto' })); },
    });
    if (st) meta.append(el('span', `ah-st ah-st--${st.kind}`, whenSaid(m.airingAt, st, Date.now(), { clock12, meccaDay })));
    else if (m._why !== '') meta.append(el('span', 'ah-st', m._why ?? 'من أفضل الموسم'));
    if (st && !isMovie(m)) meta.append(el('span', null, unitLabel(m, m.episode)));
    const g = genresLine(m);
    if (g) meta.append(el('span', null, g));
    const aired = st?.kind === 'aired';
    const act = el('button', 'ah-act');
    act.type = 'button';
    act.innerHTML = aired ? `${glyph('play', { size: 15, filled: true })}<span>شاهد ${unitLabel(m, m.episode)}</span>` : '<span>افتح العمل</span>';
    act.onclick = () => void openAnime(m, aired ? { episode: m.episode } : {});
    const row = el('div', 'hl-acts');
    row.append(act, ...(side?.(m) ?? []));
    return [mark, meta, row];
  }

  /** أغلفة تشكيلة اليوم بأوقاتها. */
  function coversFor(order, now, pick) {
    return order.map((m) => {
      // عمل اختير لبنره لا لموعده: سنته وتقييمه مكان الوقت
      const st = m.airingAt ? airingStatus(m.airingAt, now) : { kind: 'pick', text: m.score ? `★ ${Number(m.score).toFixed(1)}` : '' };
      const later = m.airingAt && meccaDay(m.airingAt) !== meccaDay(now) ? DAY_AR.format(new Date(m.airingAt)) : null; // «3:00 م» وحدها لا تقول أي يوم
      const when = later ?? (m.airingAt ? clock12(m.airingAt) : String(m.year ?? ''));
      const c = el('button', `ah-cover ah-cover--${st.kind}`);
      c.type = 'button';
      c._m = m;
      c.setAttribute('role', 'option');
      c.setAttribute('aria-label', [m.title, when, st.text].filter(Boolean).join(' — '));
      const im = el('span', 'ah-cover-img');
      const cover = image(m.posterSmall ?? m.poster);
      cover.loading = 'eager'; // الشريط يمشي إلى أي عمل منها وأنت تقلّب البنر: لا مربع فارغ
      im.append(cover);
      const t = el('b', null, when);
      const sub = el('span', 'ah-cover-st');
      if (st.kind === 'now') sub.append(el('i', 'ah-dot'));
      // تحت الغلاف سطر قصير بعرضه: «بعد 10 س»، والوصف الكامل في البنر
      const short = st.short ?? st.text;
      sub.append(later ? clock12(m.airingAt) : wideCards() ? short.replace(/(\d+) س$/, (_, n) => countLabel(Number(n), 'hour')) : short);
      // الشاشة العريضة جدًا: الغلاف واسمه جنبًا إلى جنب (card-life.css). مخفي في غيرها
      const name = el('span', 'ah-cover-name', m.title);
      name.dir = 'auto';
      c.append(im, name, t, sub);
      c.onclick = () => pick(m);
      return c;
      });
  }

  /** «المتوسّع»: حلقات اليوم بترتيبها ثم أفضل الموسم، والتشكيلة تحته تختار منه. */
  function expandingToday(week, now, fill, chosen) {
    const today = meccaDay(now);
    const todays = lineupOrder(week.filter((m) => meccaDay(m.airingAt) === today), now);
    const order = chosen ?? todayRow(week, todays, now);
    const known = new Set(order.map((m) => String(m.id)));
    const items = chosen ?? [...order, ...fill.filter((m) => !known.has(String(m.id)) && !m.airingAt)].slice(0, Math.max(order.length, 5));
    if (items.length < 2) return cinematicToday(week, now, chosen);
    const s = el('section', 'ah-hero ah-hero--expand');
    const lineup = el('div', 'ah-lineup');
    const mark = (m) => { for (const c of lineup.children) { const on = c._m === m; c.classList.toggle('sel', on); c.setAttribute('aria-selected', String(on)); } };
    const first = chosen ? 0 : Math.max(0, items.indexOf(todays.length ? defaultPick(lineupOrder(todays, now), now) : order[0]));
    const banner = createExpandBanner({
      el, first, label: 'أعمال اليوم',
      items: items.map((m) => ({
        label: m.title, poster: m.poster,
        load: async () => ({ src: (await prepare(m)).src, poster: m.poster }),
        info: async () => bodyFor(m, (await prepare(m)).logo),
        open: () => void openAnime(m),
      })),
      onSelect: (i) => { mark(items[i]); const c = [...lineup.children].find((x) => x._m === items[i]); if (c) centerInStrip(lineup, c, 'center', reduced() ? 'instant' : 'smooth'); },
    });
    s.append(banner.node);
    if (order.length) {
      lineup.setAttribute('role', 'listbox');
      lineup.setAttribute('aria-label', 'حلقات اليوم');
      lineup.append(...coversFor(order, now, (m) => banner.select(items.indexOf(m), true)));
      mark(items[first]);
      s.append(lineup);
    }
    return s;
  }

  /**
   * بنر اليوم بشكله المختار في المظهر. `fill`: من أفضل الموسم، يكمل المتوسّع حين تقل حلقات اليوم. `chosen`: أعمال الصف الذي
   * اختاره المستخدم مصدرًا للبنر مكان جدول اليوم، و`why` سبب ظهورها.
   */
  function todayHero(week, now = Date.now(), { fill = [], chosen = [], why = null } = {}) {
    const picked = chosen.length ? chosen.map((m) => ({ ...m, airingAt: null, _why: why })) : null;
    const again = () => { if (hero?.isConnected) hero.replaceWith(todayHero(week, Date.now(), { fill, chosen, why }) ?? ''); };
    const hero = expandingHero('anime') ? expandingToday(week, now, fill, picked) : cinematicToday(week, now, picked);
    if (hero) onHero?.(hero, again);
    return hero;
  }

  function cinematicToday(week, now, chosen = null) {
    const today = meccaDay(now);
    const todays = week.filter((m) => meccaDay(m.airingAt) === today);
    const order = chosen ?? todayRow(week, todays, now);
    if (!order.length) return null;
    const cover = portraitHero('anime');
    const s = el('section', `ah-hero${cover ? ' is-cover' : ''}`);
    const art = el('div', 'ah-art');
    art.append(el('div', 'ah-art-shade'));
    const lines = el('div', 'flow-lines');
    const lineup = el('div', 'ah-lineup');
    lineup.setAttribute('role', 'listbox');
    lineup.setAttribute('aria-label', chosen ? 'أعمال البنر' : 'حلقات اليوم');
    const stage = el('div', 'ah-stage');
    const lift = el('div', 'ah-lift');
    lift.append(lines);
    stage.append(art, lift);
    const dots = heroDots(el, order.length);
    lift.append(dots.node);
    s.append(stage, lineup);
    // الضغط على الصورة يفتح عملها كبنرات الأقسام الأخرى: كان الزر وحده يفتح، والصورة على الكمبيوتر لا تفعل شيئًا
    stage.onclick = (e) => { if (selected && !e.target.closest?.('button, a')) void openAnime(selected); };
    let selected = null;
    let token = 0;
    let userPicked = false;

    // ما جهز من كل عمل (صورته العريضة وشعاره مفكوكين): لا يظهر عمل قبل أن يجهز كله، فلا اسم فوق صورة آخر ولا نص يتحول
    // شعارًا أمام العين. ما لم يجهز يبقى البنر الحالي ثابتًا والغلاف المختار يُعلَّم «يجهز».
    const prepared = new Map();
    const img = (src, cls) => Object.assign(new Image(), { src, alt: '', className: cls, decoding: 'async' });
    /** الصورة العريضة تأخرت فظهر الغلاف مكانها: تُسأل مرتين بعد حين، وإن وصلت حلّت محله في الطبقة نفسها. */
    async function lateWide(m, layer) {
      for (const ms of [6000, 20_000]) {
        await new Promise((r) => setTimeout(r, ms));
        if (!s.isConnected) return;
        const known = await artFor(m), src = known && await firstDecoded(wideCandidates(m, known));
        if (!src) { if (known) return; continue; }
        if (!s.isConnected) return;
        const old = [...layer.children], wide = img(src, 'ah-art-img');
        layer.classList.remove('ah-art-layer--poster');
        layer.append(wide);
        run(wide, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'none', onDone: () => { for (const n of old) n.remove(); } });
        return;
      }
    }
    function build(i) {
      const m = order[i], { src, logo } = prepared.get(i);
      const layer = el('div', `ah-art-layer${src ? '' : ' ah-art-layer--poster'}`);
      // بلا صورة عريضة: ضوء من ألوان الغلاف، والغلاف نفسه واضحًا في الطرف
      layer.append(...(src ? [img(src, 'ah-art-img')] : [img(m.poster, 'ah-art-amb'), img(m.poster, 'ah-art-poster')]));
      if (!src && !cover) void lateWide(m, layer);
      const root = el('div', 'ah-body');
      const all = bodyFor(m, logo);
      root.append(...all);
      return { art: layer, root, copy: all.slice(0, -1), steady: all.slice(-1), shown: Promise.all([...layer.querySelectorAll('img')].map((n) => n.decode?.().catch(() => {}))) };
    }
    /** هيكل المعلومات بنفس صناديقها المحجوزة (الشعار 72، السطر، الزر): لا تتحرك التشكيلة حين تصل. */
    function bodySkeleton() {
      const mark = el('div', 'ah-mark');
      mark.append(el('span', 'an-skel ah-skel-logo'));
      const meta = el('div', 'ah-meta');
      meta.append(el('span', 'an-skel ah-skel-line'));
      const act = el('span', 'ah-act ah-act--skel an-skel');
      act.setAttribute('aria-hidden', 'true');
      const row = el('div', 'hl-acts');
      row.append(act);
      return [mark, meta, row];
    }
    function mark(i) {
      selected = order[i];
      for (const c of lineup.children) {
        const on = c._m === selected;
        c.classList.toggle('sel', on);
        c.classList.remove('loading');
        c.setAttribute('aria-selected', String(on));
      }
    }
    const coverAt = (i) => [...lineup.children].find((c) => c._m === order[i]);
    const flow = createWorkFlow({
      stage, pictures: art, lines, build, dots,
      // سحب البنر يقلب تشكيلة اليوم بترتيبها ثم يعود من أولها كبنري المانجا والسينما، والغلاف المختار يأتي إلى الوسط
      next: (i, side) => (order.length > 1 ? (i + side + order.length) % order.length : null),
      ready: (i) => prepared.has(i),
      onGrab: () => { userPicked = true; },
      onAim: (i) => { token += 1; mark(i); centerInStrip(lineup, coverAt(i), 'center', reduced() ? 'instant' : 'smooth'); },
      onLate: (i) => void select(order[i], { fromUser: true }),
      onRest: (i) => void neighbours(i),
    });
    /** أول ظهور: يحل محل الهيكل بتلاشٍ واحد. */
    function open(i) {
      const skeleton = [...lines.children];
      flow.set(i);
      skeleton.forEach((n) => n.remove());
      if (skeleton.length) for (const n of [art.querySelector('.ah-art-layer'), ...lines.querySelectorAll('.ah-body > *')]) if (n && !n.closest('.flow-off')) run(n, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move });
      art.classList.remove('ah-art--wait');
    }
    async function select(m, { fromUser = false } = {}) {
      if (fromUser) userPicked = true;
      const i = order.indexOf(m), mine = ++token;
      mark(i);
      const slow = setTimeout(() => { if (mine === token) coverAt(i)?.classList.add('loading'); }, 160);
      const ready = await prepare(m);
      clearTimeout(slow);
      if (mine !== token || !s.isConnected) return;
      coverAt(i)?.classList.remove('loading');
      if (!userPicked && ready.src) writeTodayMemory({ for: first?.id, id: m.id, src: ready.src, logo: ready.logo });
      // ما ظهر لهذا العمل من المحفوظ يبقى كما هو: المحسوم الآن للمرة القادمة، ولا تتبدل صورته أمام العين
      if (!prepared.has(i)) prepared.set(i, ready);
      if (flow.at === null) open(i);
      else if (flow.at !== i || flow.moving) flow.go(i, Math.sign(i - flow.at) || 1, { duration: DUR.expand });
      else neighbours(i);
    }
    function neighbours(i) {
      // الجاران في التشكيلة يُجهَّزان الآن، فالانتقال إليهما فوري. لا أكثر: لا تحميل كل اليوم دفعة
      if (!s.isConnected) return;
      for (const k of [i - 1, i + 1].map((n) => (n + order.length) % order.length)) {
        if (k === i || prepared.has(k)) continue;
        void prepare(order[k]).then((got) => { if (!prepared.has(k)) prepared.set(k, got); if (!flow.moving && flow.at === i && s.isConnected) flow.warm(k); });
      }
    }
    const lineup$ = coversFor(order, now, (m) => void select(m, { fromUser: true }));
    lineup.append(...lineup$);
    const first = chosen ? order[0] : (todays.length ? defaultPick(lineupOrder(todays, now), now) : order[0] ?? null);
    // أول إطار: آخر بنر محسوم لنفس الافتراضي (صورته من كاش الصور وشعاره)، وإلا هيكل بمقاس البنر
    // المحفوظ من شكل آخر (بنر عريض والآن غلاف، أو العكس) لا يُستعمل
    const kept = readTodayMemory(), fits = kept && order.some((m) => String(m.id) === String(kept.id) && (m.poster === kept.src) === cover);
    const start = initialPick(order, first, fits ? kept : null);
    if (start.memory) {
      const i = order.indexOf(start.m);
      prepared.set(i, { src: start.memory.src, logo: start.memory.logo ?? null });
      mark(i);
      flow.set(i);
    } else {
      art.classList.add('ah-art--wait');
      const skeleton = el('div', 'ah-body');
      skeleton.append(...bodySkeleton());
      lines.append(skeleton);
    }
    void select(start.m);
    // الافتراضي بلا صورة عريضة: أقرب ثلاثة قادمة تُفحص فقط، وأقربها بصورة يأخذ مكانه ما لم يختر المستخدم
    void artFor(first).then((a0) => {
      if (cover || start.memory || wideOf(first, a0)) return;
      const next = order.filter((m) => m.airingAt > now).sort((a, b) => a.airingAt - b.airingAt).slice(0, 4);
      return Promise.all(next.map(async (m) => [m, wideOf(m, await artFor(m))])).then((pairs) => {
        const best = pairs.find(([, src]) => src)?.[0];
        if (!userPicked && s.isConnected && best && selected === first) void select(best);
        // لا بنر عريض للافتراضي ولا للقريب: الغلاف بديلًا محسومًا (يُحفظ كي لا يُعاد البحث في كل دخول)
      });
    });
    requestAnimationFrame(() => centerInStrip(lineup, [...lineup.children].find((c) => c._m === first)));
    return s;
  }

  // ───────────── تابع المشاهدة ─────────────
  function continueCard(w) {
    const e = w.episodes?.[w.episode] ?? {};
    const ratio = e.duration ? Math.min(1, e.position / e.duration) : e.done ? 1 : 0;
    const c = tagWork(el('div', 'ah-cw'), `anime:${w.id}`);
    c.tabIndex = 0;
    c.setAttribute('role', 'button');
    c.setAttribute('aria-label', `تابع ${w.title} — ${unitLabel(w, w.episode)}`);
    c.dataset.ref = `anime:${w.id}`;
    cardWork(c, { ref: `anime:${w.id}`, work: { title: w.title, format: w.format, poster: w.poster, banner: w.banner, color: w.color } });
    const stage = el('div', 'ah-cw-img');
    const still = image(w.banner ?? w.poster, 'an-img', { position: w.banner ? 'center' : 'center 22%' });
    const play = el('span', 'ah-cw-play');
    play.innerHTML = glyph('play', { size: 18, filled: true });
    stage.append(still, play);
    const bar = el('div', 'ah-cw-bar');
    const fill = el('i');
    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    bar.append(fill);
    const row = el('div', 'ah-cw-row');
    const poster = el('span', 'ah-cw-poster');
    poster.append(image(w.poster));
    const info = el('div', 'ah-cw-info');
    const name = el('span', 'ah-cw-name');
    const t = el('b', null, w.title);
    t.dir = 'auto';
    name.append(t, moreButton(el, () => openContinueMenu(w), `خيارات ${w.title}`));
    const left = e.done ? 'شوهدت كاملة' : wideCards() ? leftLabel(e.position, e.duration) : minutesLeft(e)?.replace(' د', ' دقيقة') ?? null;
    info.append(name, el('span', 'ah-cw-meta', [unitLabel(w, w.episode), left].filter(Boolean).join(' · ')));
    row.append(poster, info);
    c.append(stage, bar, row);
    const open = () => void openAnime({ id: w.id, title: w.title, format: w.format, poster: w.poster, posterSmall: w.poster, banner: w.banner, color: w.color }, { episode: w.episode });
    c.onclick = open;
    c.onkeydown = (ev) => { if (ev.key === 'Enter' && ev.target === c) open(); };
    // صورة الحلقة نفسها حين تصل، وتُبدَّل بعد أن تُفكّ فلا وميض
    void artFor({ id: w.id }).then(async (art) => {
      const shot = episodeStill({}, w.episode, art);
      if (!shot.still || !c.isConnected) return;
      if (!(await decoded(shot.src)) || !c.isConnected) return;
      still.src = shot.src;
      still.style.objectPosition = 'center';
    });
    return c;
  }

  // ───────────── جدول البث ─────────────
  function schedule(week, now = Date.now(), { more: showAll = null } = {}) {
    const today = meccaDay(now);
    const days = new Map();
    for (const m of week) {
      const k = meccaDay(m.airingAt);
      if (!days.has(k)) days.set(k, []);
      days.get(k).push(m);
    }
    const keys = [...days.keys()].filter((k) => k >= meccaDay(now - 86_400_000)).sort();
    if (!keys.length) return null;
    const s = el('section', 'an-rail ah-wk');
    const head = el('div', 'an-rail-head');
    const titles = el('div', 'an-rail-titles');
    titles.append(el('h2', null, 'جدول البث'), el('span', 'an-rail-sub', 'بتوقيت مكة'));
    head.append(titles);
    // «الكل» في رأسه مثل كل رف (ملاحظة المالك، #323 O-3): كان المدخل الوحيد لآخر حلقات الأنمي، واختفى مع إعادة التصميم
    if (showAll) {
      const all = el('button', 'an-more');
      all.type = 'button';
      all.innerHTML = `<span>الكل</span>${glyph('chevron', { size: 16 })}`;
      all.onclick = showAll;
      head.append(all);
    }
    const tabs = el('nav', 'ah-days');
    tabs.setAttribute('role', 'tablist');
    const list = el('div', 'ah-list');
    const more = el('button', 'ah-more');
    more.type = 'button';
    let current = keys.includes(today) ? today : keys[0];
    let expanded = false;
    const row = (m) => {
      const st = airingStatus(m.airingAt, Date.now());
      const r = el('button', `ah-row ah-row--${st.kind}`);
      r.type = 'button';
      cardWork(r, { ref: `anime:${m.id}`, work: m });
      r.setAttribute('aria-label', `${m.title} — ${clock12(m.airingAt)} — ${st.text}`);
      const [time, period] = clock12(m.airingAt).split(' ');
      const tm = el('span', 'ah-row-tm');
      tm.append(el('b', null, time), el('small', null, /م|PM/i.test(period ?? '') ? 'مساءً' : 'صباحًا'));
      const th = el('span', 'ah-row-th');
      // الصورة تُحسم قبل الظهور (قاعدة المالك): كان الغلاف يظهر ثم تحل محله لقطة الحلقة أمام العين.
      // المكان محجوز، ثم صورة واحدة: لقطة الحلقة، وإلا fanart، وإلا البنر أو الغلاف (مهلة 1.5ث)
      const base = m.banner ?? m.posterSmall ?? m.poster;
      const img = image(null, 'an-img', { fallback: base });
      th.append(img);
      const show = (src, wide) => { if (img.src) return; img.style.objectPosition = wide || m.banner ? 'center' : 'center 22%'; img.src = src; };
      const wait = setTimeout(() => show(base, false), 1500);
      void artFor(m).then(async (art) => {
        const shot = episodeStill(m, m.episode, art);
        const src = shot.still ? shot.src : officialArt(art?.fanart);
        if (src && r.isConnected && (await decoded(src))) { clearTimeout(wait); return show(src, true); }
        clearTimeout(wait);
        show(base, false);
      }, () => { clearTimeout(wait); show(base, false); });
      const tx = el('span', 'ah-row-tx');
      const t = el('b', null, m.title);
      t.dir = 'auto';
      tx.append(t, el('small', null, unitLabel(m, m.episode)), el('em', null, st.text));
      r.append(tm, th, tx);
      r.onclick = () => void openAnime(m, st.kind === 'aired' ? { episode: m.episode } : {});
      return r;
    };
    const show = (k) => {
      current = k;
      for (const b of tabs.children) {
        const on = b.dataset.day === k;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      }
      const all = (days.get(k) ?? []).slice().sort((a, b) => a.airingAt - b.airingAt);
      // الأبرز خمسة بترتيب وقتها، و«الكل» يفتح بقية اليوم في مكانه
      const top = new Set(all.slice().sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0)).slice(0, 5));
      const shown = expanded ? all : all.filter((m) => top.has(m));
      list.replaceChildren(...shown.map(row));
      more.hidden = all.length <= shown.length && !expanded;
      more.textContent = expanded ? 'أقل' : `جدول ${dayLabel(k, today) === 'اليوم' ? 'اليوم' : dayLabel(k, today)} كاملًا · ${all.length} حلقة`;
    };
    for (const k of keys) {
      const d = new Date(`${k}T12:00:00Z`);
      const b = el('button', 'ah-day');
      b.type = 'button';
      b.dataset.day = k;
      b.setAttribute('role', 'tab');
      b.append(el('b', null, dayLabel(k, today)), el('small', null, String(d.getUTCDate())));
      b.onclick = () => { expanded = false; show(k); };
      tabs.append(b);
    }
    more.onclick = () => { expanded = !expanded; show(current); };
    s.append(head, tabs, list, more);
    show(current);
    requestAnimationFrame(() => centerInStrip(tabs, tabs.querySelector('.on'), 'start'));
    return s;
  }

  return { todayHero, continueCard, schedule, prewarm };
}
