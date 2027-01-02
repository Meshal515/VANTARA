/**
 * «آخر التحديثات» — الخط الزمني من ذاكرة VANTARA (`Update Engine`).
 *
 * نفس السلوك في الأقسام الثلاثة (قانون التوحيد): الجديد فوق، القديم تحته ولا
 * يختفي، ثلاث بطاقات في الصف، ووقت نسبي حقيقي على كل بطاقة. الألوان من رموز القسم وحدها.
 * لا يُعاد ترتيب شيء بسبب ردود المصادر: الترتيب وقت ثابت من الخادم.
 */

import { timeline } from '../lib/update-engine.js';
import { decodeEntities, normalizeTitle } from '../lib/catalog.js';
import { loadAliases } from '../lib/manga-alias-store.js';
import { adultSource, adultTitle, isBlockedKey } from '../lib/adult-filter.js';
import { buildsLibrary, isLatestSafeSource } from '../lib/source-policy.js';

/**
 * «آخر التحديثات» عربية، ومعها جديد عمل إنجليزي في مكتبته هو (المالك، 2 يناير 2027: «الإنجليزي الآمن فقط في البحث»). كان كل إنجليزي آمن يمر خلاف القرار
 * المكتوب في groupEvents، فتظهر أغلفة لم يطلبها أحد. المكتبة تعرفها القشرة (`followWorks`).
 */
let followed = () => false;
export const followWorks = (fn) => { followed = typeof fn === 'function' ? fn : () => false; };
/** مصادر حدث مانجا التي تُعرض هنا، أو قائمة فارغة: لا يُعرض. */
export const shownSources = (e, same = null) => {
  const mine = followed(e.work) || Boolean(same && followed(same));
  return (e.sources ?? []).filter((x) => (buildsLibrary(x?.s) || (mine && isLatestSafeSource(x?.s))) && !adultSource({ id: x.s }));
};
import { tagWork } from '../lib/removed-works.js';
import { cardWork } from './card-life.js';
import { episodeUnit, freshLabel, wideCards } from './plural.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Catch-up is persisted by the server, but never masquerades as a live release. */
export function mergeTimelineEvents(visible, incoming, { enteredAt, now = Date.now(), refresh = false }) {
  const known = new Map(visible.map((e) => [e.id, e]));
  let inserted = false;
  for (const event of incoming) {
    const p = event.publishedAt;
    const observed = event.observedAdvance === true && Number.isFinite(event.firstSeenAt) && event.firstSeenAt > 0 && event.firstSeenAt <= now && (event.firstSeenAt >= enteredAt || now - event.firstSeenAt <= 90_000);
    const live = observed || (Number.isFinite(p) && p > 0 && p <= now && (p >= enteredAt || now - p <= 90_000));
    if (known.has(event.id)) known.set(event.id, { ...event, at: known.get(event.id).at });
    else if (refresh || live) { known.set(event.id, event); inserted = true; }
  }
  const events = [...known.values()];
  return inserted ? events.sort((a, b) => b.at - a.at || String(b.id).localeCompare(String(a.id))) : events;
}

/**
 * Reconcile newer pages without dropping older pages: those may be offscreen
 * and expensive to reload (especially covers on mobile PWA and WebView).
 */
function retainOutsideHead(visible,incoming) {
  const dated=incoming.filter(e=>Number.isFinite(e.at));
  if(!dated.length)return visible;
  const floor=dated.reduce((a,b)=>b.at<a.at||(b.at===a.at&&String(b.id)<String(a.id))?b:a);
  const seen=new Set(incoming.map(e=>e.id));
  // The returned head is authoritative down to its last SQL (at,id) cursor.
  // Older pagination remains mounted; an empty/transient response erases nothing.
  return visible.filter(e=>seen.has(e.id)||!Number.isFinite(e.at)||e.at<floor.at||(e.at===floor.at&&String(e.id)<String(floor.id)));
}
export function reconcileTimelineRefresh(visible, incoming, now = Date.now()) {
  return mergeTimelineEvents(retainOutsideHead(visible,incoming), incoming, { enteredAt: 0, now, refresh: true });
}

/** Preserve the first visible card's screen position while newer cards are added above it. */
function scrollingParent(node, view) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (parent === node.ownerDocument?.scrollingElement) break;
    const overflow = view?.getComputedStyle?.(parent)?.overflowY;
    if (/^(auto|scroll|overlay)$/.test(overflow)) return parent;
  }
  return null;
}

export function paintWithScrollAnchor(list, paint, view = list.ownerDocument?.defaultView) {
  const scroller = scrollingParent(list, view);
  const rect = scroller?.getBoundingClientRect();
  const top = Math.max(0, rect ? rect.top + (scroller.clientTop ?? 0) : 0);
  const bottom = Math.min(view?.innerHeight ?? Infinity, rect ? top + scroller.clientHeight : Infinity);
  const anchor = [...list.children].find(node => {
    if (!node.dataset?.eventId || typeof node.getBoundingClientRect !== 'function') return false;
    const rect = node.getBoundingClientRect();
    return rect.bottom > top && rect.top < bottom;
  });
  const id = anchor?.dataset.workKey ?? anchor?.dataset.eventId;
  const before = anchor?.getBoundingClientRect().top;
  paint();
  if (!id || !Number.isFinite(before)) return;
  const retained = [...list.children].find(node => (node.dataset?.workKey ?? node.dataset?.eventId) === id);
  if (!retained) return;
  const delta = retained.getBoundingClientRect().top - before;
  if (Number.isFinite(delta) && Math.abs(delta) > 0.5) {
    if (scroller?.scrollBy) scroller.scrollBy(0, delta);
    else if (scroller) scroller.scrollTop += delta;
    else view?.scrollBy?.(0, delta);
  }
}

const mounted = new WeakMap();
const groupKey = g => `${g.section ?? ''}|${g.work}`;
const eventTime = (g, now = Date.now()) => Number.isFinite(g.publishedAt) && g.publishedAt > 0
  ? agoAr(g.at, now) : `رُصد ${agoAr(g.at, now)}`;

/** «الآن»، «قبل دقيقتين»، «قبل 3 ساعات»، «أمس»… */
export function agoAr(at, now = Date.now()) {
  const d = Math.max(0, now - at);
  if (d < MIN) return 'الآن';
  const plural = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
  if (d < HOUR) return `قبل ${plural(Math.floor(d / MIN), 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}`;
  if (d < DAY) return `قبل ${plural(Math.floor(d / HOUR), 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`;
  const start = new Date(now).setHours(0, 0, 0, 0);
  if (at >= start - DAY) return 'أمس';
  if (d < 7 * DAY) return `قبل ${plural(Math.ceil((start - at) / DAY), 'يوم', 'يومين', 'أيام', 'يومًا')}`;
  return new Date(at).toLocaleDateString('ar', { day: 'numeric', month: 'long', numberingSystem: 'latn' });
}

export function dayOf(at, now = Date.now()) {
  const start = new Date(now).setHours(0, 0, 0, 0);
  if (at >= start) return 'اليوم';
  if (at >= start - DAY) return 'أمس';
  return new Date(at).toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn' });
}

/**
 * حدثٌ سُجّل بعنوان منسوخ من HTML («Don&#039;t Breathe»): يُعرض مفكوكًا، ومفتاح
 * المانجا يُعاد منه فيلتقي بالعمل نفسه (غلافه ونسخه) بدل بطاقة يتيمة بحرف.
 */
export function canonicalEvent(e) {
  const title = decodeEntities(e.title);
  if (title === e.title) return e;
  const work = e.section === 'manga' && String(e.work).startsWith('ext:') ? `ext:${normalizeTitle(title)}` : e.work;
  return { ...e, title, work };
}

/**
 * بطاقة واحدة لكل عمل في مكان أحدث ما نزل منه، ومعها كم وحدة أخرى نزلت قبله
 * («الفصل 201 +2»). كانت الدفعات تُدمج متتالية فقط، فعملٌ تخلّلته أعمال يظهر
 * مرتين وثلاثًا في الشبكة نفسها. الترتيب يبقى صادقًا: أحدث حدث يقرّر الموضع.
 */
export function groupEvents(events, canonical = null) {
  const out = [];
  const byWork = new Map();
  for (const raw of events) {
    let e = canonicalEvent(raw);
    // محتوى للكبار (بعنوانه، أو بما كشفته صفحته سابقًا) لا يظهر في آخر التحديثات
    if (e.section === 'manga' && (adultTitle(e.title) || isBlockedKey(e.work))) continue;
    // قرار المالك (22 نوفمبر): نسخ الإنجليزي والمختلط لا تبني الخط العام، وحدث بلا مصدر عربي آمن لا يظهر (حماية ثانية
    // فوق الخادم، ولأحداث خادم أقدم من القاعدة)
    if (e.section === 'manga') {
      const sources = shownSources(e, canonical?.get(e.work));
      if (!sources.length) continue;
      if (sources.length !== (e.sources ?? []).length) e = { ...e, sources };
    }
    // نفس العمل بأسماء مختلفة («Magic Emperor» و«Demonic Emperor»): مفتاح الهوية الواحدة
    const same = canonical?.get(e.work);
    if (same && same !== e.work) e = { ...e, work: same };
    // المحجوب يُحفظ بمفتاحه الرسمي: حدث باسمه البديل كان يمرّ من الفحص الأول أعلاه
    if (same && e.section === 'manga' && isBlockedKey(e.work)) continue;
    const key = `${e.section ?? ''}|${e.work}`;
    const g = byWork.get(key);
    if (!g) {
      // coverSource: المصدر الذي نشر الغلاف؛ يُطلب الغلاف بمحرّكه وترويساته، لا بمحرّك نسخة أخرى (أغلفة حروف)
      const group = { ...e, coverSource: e.cover ? e.sources?.[0]?.s ?? null : null, events: [e], high: e.number ?? 0, low: e.number ?? 0, sources: e.sources ?? [], units: new Set([`${e.season ?? ''}:${e.number}`]) };
      byWork.set(key, group);
      out.push(group);
      continue;
    }
    const sources=new Map(g.sources.map(s=>[s.s,s]));
    for(const s of e.sources??[])sources.set(s.s,{...s,...sources.get(s.s)});
    g.sources=[...sources.values()];
    if (!g.cover && e.cover) { g.cover = e.cover; g.coverSource = e.sources?.[0]?.s ?? null; }
    // نفس الفصل من مفتاحين قديمين (قبل التصحيح) لا يُعدّ مرتين
    const unit = `${e.season ?? ''}:${e.number}`;
    if (g.units.has(unit)) continue;
    g.units.add(unit);
    g.events.push(e);
    if ((e.season ?? null) === (g.season ?? null)) {
      g.low = Math.min(g.low, e.number ?? 0);
      g.high = Math.max(g.high, e.number ?? 0);
    }
  }
  for (const g of out) delete g.units;
  return out;
}

const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

/** «الفصل 401»، «الفصول 399–401»، «الحلقة 8»، «S02E05»، «متاح الآن». */
export function unitLabel(g, wide = wideCards()) {
  const many = g.events?.length > 1 && g.low !== g.high;
  if (g.kind === 'movie') return 'فيلم';
  if (g.kind === 'chapter') return many ? `الفصول ${fmt(g.low)}–${fmt(g.high)}` : `الفصل ${fmt(g.high)}`;
  if (g.season != null) {
    if (wide) return many ? `الموسم ${g.season} · الحلقات ${fmt(g.low)}–${fmt(g.high)}` : episodeUnit(g.season, fmt(g.high), true);
    const s = String(g.season).padStart(2, '0');
    return many ? `S${s} · E${fmt(g.low)}–${fmt(g.high)}` : `S${s}E${String(fmt(g.high)).padStart(2, '0')}`;
  }
  return many ? `الحلقات ${fmt(g.low)}–${fmt(g.high)}` : `الحلقة ${fmt(g.high)}`;
}

/**
 * يرسم الخط الزمني في `host` ويحمّل المزيد بالتمرير. `open(group)` يفتح العمل.
 * `empty()` ما يُعرض قبل أن يسجّل VANTARA أي تحديث لهذا القسم.
 */
/** سحب للتحديث: الإصبع يُتبع بمقاومة تزداد (منحنى أُسّي)، والتحديث يبدأ بعد العتبة. */
export const PULL_MAX = 84;
export const PULL_TRIGGER = 64;
export function pullDistance(dy) {
  return dy > 0 ? PULL_MAX * (1 - Math.exp(-dy / 140)) : 0;
}

/**
 * سحب للتحديث على اللمس فقط، من أعلى القائمة، بلا أي شكل بصري (قرار المالك، 4 ديسمبر: الشكل يأتي من المصمم).
 * اهتزاز خفيف عند تجاوز العتبة، والإفلات بعدها يحدّث. نقطة ربط للتصميم: `host.dataset.pull` = `pulling` أو `armed`
 * أثناء السحب، و`--pull` (المسافة بالبكسل) و`--pull-p` (0–1) على host؛ تُمسح عند الإفلات. لا scroll ولا rAF.
 */
function attachPullToRefresh({ host, scrollRoot, view, refresh, haptic }) {
  const top = () => (scrollRoot ? scrollRoot.scrollTop : (view?.scrollY ?? 0)) <= 0;
  const yOf = (e) => (e.touches?.[0] ?? e.changedTouches?.[0])?.clientY ?? 0;
  let startY = null, armed = false, busy = false;
  const mark = (state, d = 0) => {
    if (state) host.dataset.pull = state; else delete host.dataset.pull;
    host.style.setProperty('--pull', `${d}px`);
    host.style.setProperty('--pull-p', String(Math.min(1, d / PULL_TRIGGER)));
  };
  const onStart = (e) => {
    if (busy || !top() || e.touches?.length > 1) { startY = null; return; }
    startY = yOf(e); armed = false;
  };
  // إشعار أخذ اللمسة، أو إصبع ثانٍ (تكبير): ليست سحبة تحديث
  const onCancel = () => { if (startY == null) return; startY = null; armed = false; mark(null); };
  const onMove = (e) => {
    if (startY == null) return;
    if (e.touches?.length > 1) return onCancel();
    const dy = yOf(e) - startY;
    if (dy <= 0 || !top()) { if (host.dataset.pull) mark(null); armed = false; return; }
    const d = pullDistance(dy);
    const over = d >= PULL_TRIGGER;
    if (over && !armed) haptic?.('light');
    armed = over;
    mark(over ? 'armed' : 'pulling', d);
  };
  const onEnd = () => {
    if (startY == null) return;
    startY = null;
    mark(null);
    if (!armed) return;
    armed = false; busy = true;
    void Promise.resolve(refresh()).catch(() => {}).finally(() => { busy = false; });
  };
  const opts = { passive: true };
  host.addEventListener('touchstart', onStart, opts);
  host.addEventListener('touchmove', onMove, opts);
  host.addEventListener('touchend', onEnd, opts);
  host.addEventListener('touchcancel', onCancel, opts);
  return () => {
    host.removeEventListener('touchstart', onStart, opts);
    host.removeEventListener('touchmove', onMove, opts);
    host.removeEventListener('touchend', onEnd, opts);
    host.removeEventListener('touchcancel', onCancel, opts);
    mark(null);
  };
}

export function mountTimeline(host, {
  section, el, open, empty, image, mountCover, canonical = null,
  visible = () => host.isConnected, include = () => true,
  onRefresh = null, subscribe = null,
  /** اهتزاز السحب للتحديث (dock.haptic في التطبيق). */
  haptic = null,
  /** لمس؟ الافتراضي من المؤشر (pointer: coarse)؛ الفأرة لا سحب لها. */
  touch = null,
}) {
  mounted.get(host)?.dispose();
  const state = { events: [], next: null, bridgeNext: null, bridgeKnown: null, loading: false, refreshing: false, done: false, token: {}, enteredAt: Date.now(), polled: false };
  const token = state.token, active = () => token === state.token;
  const FIRST_RETRY_MS = 15_000;
  let firstRetryAt = 0;
  host.replaceChildren();
  host.classList.add('up-feed');
  const list = el('div', 'up-list'), more = el('div', 'up-more');
  host.append(list, more);
  const refresh = el('button', 'link', 'تحديث');
  const older = el('button', 'link up-load-more', 'تحميل المزيد');
  const status = el('span', 'up-status');
  status.setAttribute('role', 'status');
  refresh.type = older.type = 'button';
  refresh.onclick = () => void api.refresh();
  older.onclick = () => void load({ asked: true });
  more.append(older, refresh, status);
  let inView = false, autoTimer = null, polling = false, headRevision = 0;
  const view = host.ownerDocument?.defaultView;
  const scrollRoot = scrollingParent(list, view);
  const touchDevice = touch ?? Boolean(view?.matchMedia?.('(pointer: coarse)')?.matches);
  const detachPull = touchDevice ? attachPullToRefresh({ host, scrollRoot, view, refresh: () => api.refresh(), haptic }) : null;
  function controls() {
    refresh.disabled = state.loading || state.refreshing;
    older.disabled = state.loading || state.refreshing;
    older.hidden = (state.done && !state.bridgeNext) || !state.polled;
    refresh.textContent = state.refreshing ? 'جارٍ التحديث…' : 'تحديث';
    older.textContent = state.loading ? 'جارٍ التحميل…' : 'تحميل المزيد';
  }
  // كل ضغطة لها جواب ظاهر: «تحديث» بلا جديد أو «تحميل المزيد» عند النهاية كانا يمرّان بصمت فيبدو الزر معطلًا
  let noteTimer = null;
  function note(text) {
    clearTimeout(noteTimer);
    status.textContent = text;
    noteTimer = setTimeout(() => { if (status.textContent === text) status.textContent = ''; }, 4000);
  }
  function error() {
    // المحاولة التلقائية التالية بعد مهلة من الفشل، لا في الاستطلاع التالي مباشرة (retryFirst)
    if (!state.polled) firstRetryAt = Date.now() + FIRST_RETRY_MS;
    status.textContent = 'تعذّر جلب التحديثات. أعد المحاولة.';
    if (!state.events.length) list.replaceChildren(el('div', 'up-error', 'تعذّر جلب آخر التحديثات. اضغط تحديث لإعادة المحاولة.'));
  }
  function updateCard(b, g) {
    const previous = b._group;
    // New chapters change the event ID, but retain the work's actual DOM and image.
    const art = b.querySelector('.up-art');
    const shown = art.querySelector('img');
    // غلاف ميت على البطاقة ووصل غيره: يُستبدل. والسليم الظاهر لا يُمس فلا يومض
    const dead = Boolean(previous) && previous.cover !== g.cover && Boolean(shown?.complete) && !shown.naturalWidth;
    if (!previous || (!previous.cover && g.cover) || (dead && g.cover)) {
      if (mountCover) mountCover(art, g);
      else if (g.cover) art.replaceChildren(image(g.cover));
    }
    b.querySelector('.up-title').textContent = g.title;
    const unit = b.querySelector('.up-unit');
    unit.textContent = unitLabel({ ...g, low: g.high, events: [g] });
    unit.dir = g.season != null && g.kind !== 'movie' && !wideCards() ? 'ltr' : 'auto';
    let plus = b.querySelector('.up-plus');
    const extra = g.events.length - 1;
    if (extra > 0) {
      if (!plus) { plus = el('span', 'up-plus'); plus.dir = 'ltr'; b.querySelector('.up-line').append(plus); }
      plus.textContent = wideCards() ? freshLabel(extra + 1, g.kind === 'chapter' ? 'chapter' : 'episode') : `+${extra}`;
      plus.dir = wideCards() ? 'rtl' : 'ltr';
    } else plus?.remove();
    b.querySelector('.up-when').textContent = eventTime(g);
    b._group = g;
    b.dataset.eventId = g.id;
    b.dataset.workKey = groupKey(g);
    tagWork(b, g.work, groupKey(g));
    cardWork(b, { ref: String(g.work ?? ''), work: { title: g.title, poster: g.cover, ...(g.section === 'cinema' ? { type: g.kind === 'movie' ? 'movie' : 'series' } : {}) }, fresh: g.events.length });
  }
  function row(g) {
    const b = el('button', 'up-card'); b.type = 'button';
    const title = el('b', 'up-title'); title.dir = 'auto';
    const line = el('span', 'up-line'); line.append(el('span', 'up-unit'));
    b.append(el('span', 'up-art'), title, line, el('span', 'up-when'));
    b.onclick = () => open(b._group);
    updateCard(b, g);
    return b;
  }
  function paint() {
    const before = new Map([...list.children].filter(n => n.dataset?.workKey).map(n => [n.dataset.workKey, n]));
    // include: لسان من قسم (المسلسلات أو الأفلام وحدها من خط السينما في الموحد)
    const next = groupEvents(state.events, canonical?.(state.events) ?? null).filter(include).map(g => {
      const node = before.get(groupKey(g));
      if (node) { updateCard(node, g); return node; }
      return row(g);
    });
    const keep = new Set(next);
    next.forEach((node, i) => { if (list.children[i] !== node) list.insertBefore(node, list.children[i] ?? null); });
    for (const node of [...list.children]) if (!keep.has(node)) node.remove();
    if (!next.length && state.done && !state.bridgeNext) list.replaceChildren(empty());
  }
  function continueVisible() {
    clearTimeout(autoTimer);
    if (!active() || (state.done && !state.bridgeNext) || !inView || !visible() || document.hidden) return;
    // An observer need not fire again while deduplicated pages leave the sentinel visible.
    autoTimer = setTimeout(() => {
      if (!active() || !visible() || document.hidden) return;
      const bounds = more.getBoundingClientRect?.();
      const viewport = scrollRoot?.getBoundingClientRect?.();
      if (bounds && (bounds.top > (viewport?.bottom ?? view?.innerHeight ?? Infinity) + 600 || bounds.bottom < (viewport?.top ?? 0) - 600)) return;
      void load();
    }, 0);
  }
  let pendingEnginePull = false;
  const load = async ({ asked = false } = {}) => {
    if (asked && state.done && !state.bridgeNext && !state.loading) { note('وصلت لآخر التحديثات'); return false; }
    if (!active() || state.loading || state.refreshing || (state.done && !state.bridgeNext)) return false;
    // استطلاع جارٍ بدأ بموضع قديم: ردّه بعد هذه الصفحة كان يعيد مؤشر الفجوة إلى الخلف، فيُهمل
    headRevision += 1;
    state.loading = true; controls(); status.textContent = '';
    if (!state.events.length) list.replaceChildren(...Array.from({ length: 6 }, () => el('div', 'up-skel')));
    let success = false;
    try {
      if (section === 'manga') await loadAliases();
      if (!active()) return false;
      const requestedCursor = state.bridgeNext ?? state.next;
      const page = await timeline(section, { before: requestedCursor, limit: 100 });
      if (!active()) return false;
      if (!page || !Array.isArray(page.events)) { error(); return false; }
      if (page.next && page.next === requestedCursor) { error(); return false; }
      const before = state.events.length;
      state.events = [...new Map([...state.events, ...page.events].map(e => [e.id, e])).values()];
      if (asked && state.events.length === before) note(page.next ? 'لا أقدم في هذه الصفحة، نكمل…' : 'وصلت لآخر التحديثات');
      if (!state.polled) { state.enteredAt = page.snapshotAt ?? state.enteredAt; state.polled = true; }
      if (state.bridgeNext) {
        if (!page.next || page.events.some(e => state.bridgeKnown?.has(e.id))) { state.bridgeNext = null; state.bridgeKnown = null; }
        else state.bridgeNext = page.next;
      } else { state.next = page.next; state.done = !page.next; }
      paintWithScrollAnchor(list, paint);
      success = true;
      return true;
    } catch { if (active()) error(); return false; }
    finally {
      if (active()) {
        state.loading = false;
        controls();
        if (pendingEnginePull && visible()) {
          pendingEnginePull = false;
          void pullHead({ fromEngine: true });
        } else if (success) {
          continueVisible();
        }
      }
    }
  };
  const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
    inView = entries.some(e => e.isIntersecting);
    // قسم آخر أمامك أو التطبيق في الخلفية: لا صفحات تُجلب لقائمة لا تُرى
    if (inView && visible() && !document.hidden) void load();
  }, { root: scrollRoot, rootMargin: '600px' });
  io?.observe(more);
  /**
   * أول تحميل فشل (طلب قُطع والتطبيق في الخلفية، أو شبكة عائدة للتو): كان الخطأ يبقى حتى «تحديث» باليد، لأن
   * الاستطلاع الدوري لا يعمل قبل أول نجاح والمراقب لا يُطلق من جديد (بلاغ المالك بالصورة، 16 نوفمبر). الآن يُعاد
   * وحده: عند الرجوع للتطبيق، وعند عودة الاتصال، وكل FIRST_RETRY_MS ما دامت الصفحة ظاهرة.
   */
  const retryFirst = (force = false) => {
    if (!active() || state.polled || state.loading || state.refreshing || !visible() || document.hidden) return;
    if (!force && Date.now() < firstRetryAt) return;
    firstRetryAt = Date.now() + FIRST_RETRY_MS;
    void load();
  };
  const onWake = () => { if (document.hidden) return; if (state.polled) continueVisible(); else retryFirst(true); };
  document.addEventListener?.('visibilitychange', onWake);
  view?.addEventListener?.('online', onWake);
  const pullHead = async ({ fromEngine = false } = {}) => {
    if (!active() || polling || state.loading || state.refreshing || !visible() || document.hidden) {
      if (fromEngine && active()) pendingEnginePull = true;
      return;
    }
    polling = true;
    const revision = ++headRevision;
    try {
      if (section === 'manga') await loadAliases();
      const requestedCursor = state.bridgeNext;
      const page = await timeline(section, { limit: 100, ...(requestedCursor ? { before: requestedCursor } : {}) });
      // سبقته صفحة أقدم أو تحديث: ردّه يُهمل، ونبضة المحرك تُعاد بعدهما فلا يضيع جديدها
      if (fromEngine && active() && revision !== headRevision) pendingEnginePull = true;
      if (!active() || revision !== headRevision || !page || !Array.isArray(page.events)) return;
      if (requestedCursor && page.next === requestedCursor) return;
      const previous = new Set(state.events.map(e => e.id));
      if (!previous.size && !requestedCursor) {
        state.next = page.next;
        state.done = !page.next;
      } else if (requestedCursor) {
        if (!page.next || page.events.some(e => state.bridgeKnown?.has(e.id))) { state.bridgeNext = null; state.bridgeKnown = null; }
        else state.bridgeNext = page.next;
      } else if (previous.size && page.next && !page.events.some(e => previous.has(e.id))) {
        state.bridgeKnown = previous; state.bridgeNext = page.next;
      }
      // صفحة من فجوة (أكثر من 100 حدث بين جلستين): أحداثها كلها تُعرض. مؤشرها تقدّم، فما يسقط هنا لا يُطلب ثانية
      const refreshAll = !previous.size || Boolean(page.local) || Boolean(requestedCursor);
      state.events = mergeTimelineEvents(requestedCursor ? state.events : retainOutsideHead(state.events, page.events), page.events, { enteredAt: state.enteredAt, now: page.snapshotAt ?? Date.now(), refresh: refreshAll });
      paintWithScrollAnchor(list, paint);
      controls();
    } catch { /* The existing timeline stays visible during a transient outage. */ }
    finally {
      polling = false;
      if (pendingEnginePull && active() && visible() && !state.loading && !state.refreshing) {
        pendingEnginePull = false;
        void pullHead({ fromEngine: true });
      }
    }
  };
  const unsub = typeof subscribe === 'function' ? subscribe(() => { if (active() && visible()) void pullHead({ fromEngine: true }); }) : null;
  const timer = setInterval(async () => {
    if (!host.isConnected || !host.classList.contains('up-feed')) { api.dispose(); return; }
    if (!state.polled) { retryFirst(); return; }
    await pullHead();
  }, 60_000);
  const api = {
    dispose() { state.token = {}; detachPull?.(); clearInterval(timer); clearTimeout(autoTimer); clearTimeout(noteTimer); io?.disconnect(); try { unsub?.(); } catch {} document.removeEventListener?.('visibilitychange', onWake); view?.addEventListener ? view.removeEventListener('online', onWake) : null; },
    loadMore: () => load({ asked: true }),
    async refresh() {
      if (!active() || state.loading || state.refreshing) return false;
      state.refreshing = true; controls(); status.textContent = '';
      const revision=++headRevision;
      try {
        if (typeof onRefresh === 'function') await Promise.resolve(onRefresh()).catch(() => {});
        if (section === 'manga') await loadAliases();
        if (!active() || revision!==headRevision) return false;
        const page = await timeline(section, { limit: 100, force: true });
        if (!active() || revision!==headRevision) return false;
        if (!page || !Array.isArray(page.events)) { error(); return false; }
        if (!state.events.length) { state.next = page.next; state.done = !page.next; }
        else if (!state.bridgeNext && page.next && !page.events.some(e => state.events.some(old => old.id === e.id))) {
          // More than 100 releases may have arrived since the retained pages.
          // Bridge that gap before resuming the original historical cursor.
          state.bridgeKnown = new Set(state.events.map(e => e.id)); state.bridgeNext = page.next;
        }
        const known = new Set(state.events.map(e => e.id));
        state.events = reconcileTimelineRefresh(state.events, page.events, page.snapshotAt ?? Date.now());
        const fresh = state.events.filter(e => !known.has(e.id)).length;
        if (known.size) note(fresh ? `وصل ${fresh} جديد` : 'لا جديد الآن — أنت على آخر تحديث');
        if (!state.polled) { state.enteredAt = page.snapshotAt ?? state.enteredAt; state.polled = true; }
        paintWithScrollAnchor(list, paint);
        return true;
      } catch { if (active()) error(); return false; }
      finally {
        if (active()) {
          state.refreshing = false;
          controls();
          // ما بثّه المحرك أثناء التحديث اليدوي، والصفحة التالية إن كان آخر القائمة ظاهرًا
          if (pendingEnginePull && visible()) { pendingEnginePull = false; void pullHead({ fromEngine: true }); }
          else continueVisible();
        }
      }
    },
  };
  mounted.set(host, api);
  controls();
  void load();
  return api;
}

/**
 * أول N تحديثات (لشريط الرئيسية)، مجمّعة. المخزن يحمل أيضًا أحداثًا لا تُعرض على هذا الجهاز (مصدر غير مثبت)، فصفحة أولى
 * كلها منها لا تعني «لا تحديثات»: يُكمل إلى صفحات أقدم حتى يمتلئ الشريط.
 */
export async function latestGroups(section, n = 14, canonical = null) {
  const events = [];
  let groups = null, before = null;
  for (let i = 0; i < 6; i++) {
    // 40 حدثًا قد تكون عملين أو ثلاثة: الشريط يأخذ صفحة كاملة ليمتلئ. والأسماء البديلة تُحمَّل مع القراءة لا قبلها
    const [page] = await Promise.all([timeline(section, { limit: 100, ...(before ? { before } : {}) }), section === 'manga' ? loadAliases() : null]);
    if (!page) break;
    events.push(...page.events);
    groups = groupEvents(events, canonical?.(events) ?? null);
    if (groups.length >= n || !page.next || !page.local) break;
    before = page.next;
  }
  return groups?.slice(0, n) ?? null;
}
