/**
 * الطبقة الثانية من إحصائيات المتابعة: تفاصيل عضو واحد (insights.js هي الدائرة قبلها).
 *
 * «ممتاز ومكثف، لكن التكثيف ما أبيه في البداية» (المالك، 31 ديسمبر 2026): من ضغط على وجه أو شريحة أو سطر جاء إلى هنا. كم تابع،
 * وما أكثر عمل أخذ وقته بغلافه، ومتى، ومن يرى هذا (لك وحدك). ثم أيامك، والأقسام، وبقية الأعمال.
 *
 * الأرقام من insights-model.js، والوقت من `/v1/insights/:id` وحده. ومن يراها: lib/insight-privacy.js، والحكم في الخادم.
 */
import { weaveSeen } from './arrival.js';
import { AUDIENCES, insightChoice, insightFields, totalFields, totalShown } from '../lib/insight-privacy.js';
import { glyph } from './icons.js';
import { reduced, weave } from './motion-system.js';
import { countLabel, wideCards } from './plural.js';
import { createRows } from './settings/rows.js';
import { asButton, moreButton, openWatchMenu } from './watch-menu.js';
import { busiest, countsOf, countsOfContent, dayKey, daysOf, duration, hiddenRefs, lastWeek, localTime, monthOf, rhythmOf, shiftMonth, streakOf, tally, unitsOf, worksOf } from './insights-model.js';

export const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
export const button = (cls, run, label) => { const b = el('button', cls); b.type = 'button'; b.onclick = run; if (label) b.setAttribute('aria-label', label); return b; };

const HIDE_KEY = 'vantara.insights.hidden.v1';
const GONE_KEY = 'vantara.insights.gone.v1';
const SHORT_MS = 10 * 60_000;
const NEXT = 4; // بعد الأول: أربعة في الشاشة الأولى
export const FILTERS = [['all', 'الكل'], ['manga', 'مانجا'], ['anime', 'أنمي'], ['cinema', 'سينما']];
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DAY_LETTERS = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const AUDIENCE_NAMES = { none: 'أنت فقط', some: 'أصدقاء تختارهم', all: 'كل أصدقائك' };
const NOUN = { chapter: 'chapter', episode: 'episode' };

/** الأعمال الأقل من عشر دقائق تُطوى تحت «عرض المزيد». عمل بلا وقت مسجّل وله حلقات مكتملة ليس قصيرًا: وقته سبق العدّاد. */
export function splitShort(content, threshold = SHORT_MS) {
  const long = (r) => r.activeMs >= threshold || (!r.activeMs && r.completed > 0);
  return { main: content.filter(long), short: content.filter((r) => !long(r)) };
}
/** ملصق أكبر للعمل الأول: الرابط المحفوظ بمقاس البطاقة، وهذا الأصل نفسه. ويرجع إليه إن لم يوجد (mountImage). */
export const bigCover = (url) => String(url ?? '').replace(/(anilistcdn\/media\/(?:anime|manga)\/cover\/)(?:medium|small)\//, '$1large/').replace(/(metahub\.space\/poster)\/(?:small|medium)\//, '$1/large/') || null;
/** «سارة»، «سارة وفهد»، «3 أصدقاء». */
export const viewersLabel = (names) => (!names.length ? 'أنت فقط' : names.length <= 2 ? names.join(' و') : countLabel(names.length, 'friend'));

const readSet = (key) => { try { return new Set(JSON.parse(localStorage.getItem(key) ?? '[]')); } catch { return new Set(); } };
const writeSet = (key, set) => { try { localStorage.setItem(key, JSON.stringify([...set])); } catch { /* تفضيل محلي */ } };
const readJson = (key) => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { return {}; } };

/** ضغطة مطولة باللمس، والزر الأيمن بالفأرة: يفتحان الخيارات نفسها التي تفتحها ⋮. */
function holdFor(node, open) {
  let timer = 0, held = false, x = 0, y = 0;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  node.addEventListener('pointerdown', (e) => { held = false; x = e.clientX; y = e.clientY; cancel(); if (e.pointerType !== 'mouse') timer = setTimeout(() => { timer = 0; held = true; open(); }, 480); });
  node.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 8) cancel(); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(t, cancel);
  node.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.pointerType !== 'touch' && !held) open(); });
  node.addEventListener('click', (e) => { if (held) { held = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  return node;
}

/** الرقم كبير ووحدته صغيرة بجانبه، والنص نفسه نص `duration`. */
export function writeTime(node, ms) {
  const parts = duration(ms).match(/\d+|\D+/g) ?? [];
  if (node.childElementCount !== parts.length) node.replaceChildren(...parts.map((p) => el(/\d/.test(p) ? 'b' : 'i')));
  parts.forEach((p, i) => { if (node.children[i].textContent !== p) node.children[i].textContent = p; });
}
/** عدّ الرقم من قيمته الظاهرة إلى الجديدة (نص فقط، إطار واحد لكل تحديث، ويحترم تقليل الحركة). */
export function countTo(node, to, write = writeTime) {
  if (!node) return;
  const from = Number(node.dataset.ms ?? to);
  node.dataset.ms = String(to);
  cancelAnimationFrame(node._raf ?? 0);
  if (reduced() || from === to || !node.isConnected) return void write(node, to);
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / 600); write(node, from + (to - from) * (1 - (1 - k) ** 3)); if (k < 1) node._raf = requestAnimationFrame(step); };
  node._raf = requestAnimationFrame(step);
}
/** أقسام الصفحة بالأسماء، في الطبقتين. */
export function sectionTabs(now, pick) {
  const nav = el('nav', 'ins-tabs');
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', 'القسم');
  nav.dataset.tabMotion = 'self';
  for (const [k, label] of FILTERS) { const b = button('', () => pick(k)); b.textContent = label; b.dataset.k = k; b.setAttribute('role', 'tab'); nav.append(b); }
  return setTab(nav, now);
}
export function setTab(nav, now) { for (const b of nav.children) { const on = b.dataset.k === now; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); } return nav; }
export function faceOf({ name, avatar }, size, cls = 'ins-av') {
  const n = el('span', cls);
  n.style.setProperty('--s', `${size}px`);
  if (avatar) { const i = el('img'); i.src = avatar; i.alt = ''; n.append(i); } else n.textContent = [...name][0]?.toUpperCase() ?? '؟';
  return n;
}

/**
 * @param {{ sync: any, host: HTMLElement, title?: HTMLElement|null, results: Map<string, any>, profileOf: Function, friendIds: () => string[],
 *   failed: () => boolean, retry: () => void, canChoose: () => boolean }} ctx  `results`: ردود `/v1/insights` التي جمعتها الدائرة.
 */
export function createPersonInsights({
  sync, host, title = null, results, profileOf, friendIds, failed, retry, canChoose, mountImage, previewWork, workFromRef, toast,
  openSheet = null, closeSheet = null, mySettings = () => ({}), setMySettings = () => {}, openPrivacy = null, now = () => Date.now(), onHide = () => {},
}) {
  let person = null, filter = 'all', month = null, showAll = false, units = [], chosen = null, hiddenNow = new Set();
  let at = host; // أين تُرسم: صفحتها، أو صفحة الإحصائيات نفسها لحساب بلا سيرفر
  const cards = new Map(); // الشخص والعمل والمكان ← عقدته: غلافها لا يُطلب من جديد مع كل تبويب
  const me = () => sync.user?.userId;
  const local = () => Boolean(sync.localMode);
  const rows = (table, pick) => sync.rows(table, pick) ?? [];
  const face = (uid, size) => faceOf(profileOf(uid), size);
  const mine = () => person === me();
  const contentOf = (uid) => results.get(uid)?.content ?? null;
  const hidden = () => (mine() ? hiddenNow : new Set());

  /** وقت شخص في القسم المختار. ‏null: لا يُعرف (لا خادم الآن، أو لم يشارك وقته). */
  function timeOf(uid, section = filter) {
    const r = results.get(uid);
    if (uid === me() && local()) return localTime(rows, uid, section);
    if (!r) return null;
    if (uid !== me() && !r.timeShared) return null;
    if (section === 'all' && Number.isFinite(r.totalMs)) return r.totalMs;
    return (r.content ?? []).filter((x) => section === 'all' || x.section === section).reduce((t, x) => t + (Number(x.activeMs) || 0), 0);
  }
  const doneBy = (uid, section = filter) => (uid === me() ? countsOf(units, section) : results.get(uid)?.progressShared ? countsOfContent(contentOf(uid), section) : { chapters: 0, episodes: 0, films: 0 });

  function readMine() {
    units = unitsOf(rows, me(), { types: readJson('vantara.cinema.types.v2') });
    const content = contentOf(me()), said = readSet(HIDE_KEY);
    // بلا رد الخادم: ما عُرف مخفيًا آخر مرة يبقى مخفيًا
    hiddenNow = content ? hiddenRefs(units, content, said) : new Set([...said, ...readSet(GONE_KEY)]);
    if (content) writeSet(GONE_KEY, hiddenNow);
  }

  /** يبني صفحة هذا العضو من ما وصل. الصفحة تُفتح بعدها بانتقال الصفحات. */
  function open(uid, section = 'all', { into = host } = {}) {
    if (person !== uid) cards.clear();
    at = into;
    person = uid; filter = section; month = null; showAll = false; chosen = null;
    if (title && into === host) title.textContent = mine() ? 'إحصائياتك' : `إحصائيات ${profileOf(uid).name}`;
    readMine();
    const box = el('div', 'ins ins--person');
    paint(box);
    at.replaceChildren(box);
  }
  /** أعماله بوقتها وحدها، تحت الدائرة لمن اختير فيها (insights.js). `at`: مكانها هناك. */
  function list(uid, section, box) {
    if (person !== uid || filter !== section) showAll = false;
    person = uid; filter = section; at = box;
    readMine();
    paintList();
  }
  function paintList() {
    const r = results.get(person), title = mine() ? 'أعمالك' : `أعمال ${profileOf(person).name}`;
    const works = r?.locked ? [] : worksOf({ content: contentOf(person), units: mine() ? units : [], filter, hidden: hidden() }), max = works[0]?.activeMs || 0, most = Math.max(1, ...works.map((w) => w.completed));
    const said = r?.locked ? sealed() : el('p', 'ins-quiet', r || mine() ? 'لا وقت مسجّل هنا بعد.' : 'لم تصل أعماله. أعد المحاولة بعد قليل.');
    const next = works.length ? shelfOf(title, works, (w) => (max ? w.activeMs / max : w.completed / most)) : [el('h2', null, title), said];
    weaveSeen(at, () => at.replaceChildren(...next));
  }
  /** وصل جديد والصفحة مفتوحة: يتغيّر ما تغيّر في مكانه. */
  function refresh() { if (!person || !at.firstChild) return; readMine(); draw(); }
  function forget() { person = null; cards.clear(); at.replaceChildren(); }

  // ───────────── الرسم: الصفحة نفسها تتغير في مكانها، ولا تُهدم مع كل تبويب ─────────────
  function draw() { const box = at.querySelector('.ins--person'); if (box) weave(box, () => paint(box)); else if (at !== host) paintList(); }
  function paint(box) {
    box.dataset.kind = filter;
    box.dataset.who = mine() ? 'me' : 'friend';
    const days = mine() ? daysOf(units, { filter, hidden: hidden() }) : new Map();
    const works = worksOf({ content: contentOf(person), units: mine() ? units : [], filter, hidden: hidden() });
    const nav = setTab(box.querySelector('.ins-tabs') ?? sectionTabs(filter, pickFilter), filter);
    const top = box.querySelector('.ins-top') ?? el('section', 'ins-top');
    const sum = top.querySelector('.ins-sum') ?? el('div', 'ins-sum');
    paintSum(sum, works);
    if (!works.length && !days.size) {
      top.replaceChildren(...[sum, mine() && viewersLine(), nothing()].filter(Boolean));
      top.dataset.few = '';
      box.replaceChildren(...[nav, note(), top].filter(Boolean));
      return;
    }
    delete top.dataset.few;
    const [first, ...others] = works, next = others.slice(0, NEXT), max = first?.activeMs || 0, most = Math.max(1, ...works.map((w) => w.completed));
    const share = (w) => (max ? w.activeMs / max : w.completed / most);
    const nextBox = el('div', 'ins-next');
    nextBox.append(...next.map((w) => row(w, share(w))));
    const more = el('section', 'ins-more'), side = el('div', 'ins-side');
    side.append(...[filter === 'all' && sections(), mine() && records(days)].filter(Boolean));
    // صديقك بلا أيام (لا تُشارك أبدًا): التفصيل يأخذ مكانها تحت رقمه
    top.replaceChildren(...[sum, first && star(first), mine() && week(days), mine() && viewersLine(), next.length && nextBox, !mine() && side.childElementCount && side].filter(Boolean));
    if (mine()) more.append(...[days.size && calendar(days), side.childElementCount && side].filter(Boolean));
    box.replaceChildren(...[nav, note(), top, more.childElementCount && more, rest(others.slice(NEXT), share)].filter(Boolean));
  }

  function pickFilter(k) { if (k === filter) return; filter = k; showAll = false; month = null; draw(); }

  /** لا خادم الآن: الأعداد من الجهاز صحيحة، والوقت آخر ما وصل. تُقال مرة، ومعها إعادة المحاولة. */
  function note() {
    if (!failed() || !mine()) return null;
    const p = el('p', 'ins-note', results.get(me()) ? 'لم نصل إلى السيرفر. هذا آخر ما وصل.' : 'لم نصل إلى السيرفر، فالوقت غير ظاهر. الأعداد من جهازك.');
    const b = button('ins-link', retry);
    b.textContent = 'أعد المحاولة';
    p.append(' ', b);
    return p;
  }
  function nothing() {
    const box = el('div', 'ins-none');
    const said = { all: 'ما تقرؤه وتشاهده يظهر هنا بغلافه ووقته وأيامه.', manga: 'اقرأ فصلًا ويظهر هنا.', anime: 'شاهد حلقة وتظهر هنا.', cinema: 'شاهد فيلمًا أو حلقة ويظهر هنا.' };
    box.append(el('h2', null, 'لا شيء هنا بعد'), el('p', null, mine() ? said[filter] : 'لا شيء له في هذا القسم.'));
    return box;
  }

  function sealed() {
    const p = el('p', 'ins-quiet ins-sealed');
    p.innerHTML = glyph('lock', { size: 18 });
    p.append(el('span', null, 'خاصة بصاحبها.'));
    return p;
  }

  // ───────────── كم ─────────────
  /** «50 فصلًا»: الرقم وكلمته، وواحد واثنان بلفظهما بلا رقم. */
  function figure(n, noun, name = null) {
    const text = name ?? countLabel(n, noun), m = /^(\d+) (.+)$/.exec(text), box = el('span', 'ins-fig');
    box.append(el('b', null, m ? m[1] : text), ...(m ? [el('small', null, m[2])] : []));
    return box;
  }
  const filmLabel = (n) => (n === 1 ? 'فيلم واحد' : n === 2 ? 'فيلمان' : n % 100 >= 3 && n % 100 <= 10 ? `${n} أفلام` : `${n} فيلمًا`);
  function paintSum(sum, works) {
    const ms = timeOf(person), done = doneBy(person);
    const said = [done.chapters && figure(done.chapters, 'chapter'), done.episodes && figure(done.episodes, 'episode'), done.films && figure(done.films, null, filmLabel(done.films)), works.length && figure(works.length, 'work')].filter(Boolean);
    const label = el('div', 'ins-who');
    if (mine()) label.append(el('span', null, 'وقتك في VANTARA')); else label.append(face(person, 40), el('bdi', null, profileOf(person).name));
    const total = sum.querySelector('.ins-total') ?? el('strong', 'ins-total');
    const counts = el('div', 'ins-figs');
    counts.append(...said);
    sum.replaceChildren(...[label, ms !== null && total, said.length && counts].filter(Boolean));
    if (ms !== null) countTo(total, ms);
  }

  // ───────────── الأعمال ─────────────
  const workOf = (w) => workFromRef(w.ref, w.title, w.cover);
  const nameOf = (w, work) => w.title || (typeof work.title === 'string' ? work.title : work.title?.english) || 'عمل';
  /** «38 د · 10 فصول». الفيلم المكتمل لا يُعدّ «حلقة واحدة». */
  const saysOf = (w) => [w.activeMs ? duration(w.activeMs) : null, w.film ? 'فيلم' : w.completed ? countLabel(w.completed, w.section === 'manga' ? 'chapter' : 'episode') : null].filter(Boolean).join(' · ');
  /** بطاقة العمل تبقى هي نفسها بين التبويبات ما دام مكانها: ما تغيّر فيها يُكتب في مكانه. */
  function card(kind, w, build) {
    const key = `${kind}|${person}|${w.ref}`, kept = cards.get(key);
    if (kept) { kept._w = w; kept._set(w); return kept; }
    const node = build(w);
    cards.set(key, node);
    return node;
  }
  function star(w) {
    return card('star', w, () => {
      const node = asButton(el('div', 'ins-star'), null), work = workOf(w), art = el('span', 'ins-star-art'), copy = el('div', 'ins-star-copy');
      const title = el('strong', null, nameOf(w, work)), says = el('span', 'ins-says');
      title.dir = 'auto';
      art.dataset.world = w.section;
      void mountImage(art, { ...work, coverImage: { ...work.coverImage, extraLarge: bigCover(work.coverImage?.large ?? w.cover) } });
      const name = el('span', 'cw-name');
      name.append(title);
      copy.append(el('small', null, ''), name, says);
      node.append(art, copy);
      node._set = (x) => { says.textContent = saysOf(x); copy.firstChild.textContent = !x.activeMs ? 'الأكثر متابعة' : mine() ? 'أكثر عمل أخذ وقتك' : 'الأكثر وقتًا'; node.setAttribute('aria-label', `${title.textContent}، ${says.textContent}`); };
      return own(node, w, work, name);
    });
  }
  function row(w, part) {
    const node = card('row', w, () => {
      const box = asButton(el('div', 'ins-row'), null), work = workOf(w), cover = el('span', 'ins-cover'), copy = el('div', 'ins-copy');
      box.dataset.ref = w.ref;
      const title = el('strong', null, nameOf(w, work)), says = el('span', 'ins-says'), bar = el('span', 'ins-bar'), fill = el('i');
      title.dir = 'auto';
      cover.dataset.world = w.section;
      void mountImage(cover, work);
      const name = el('span', 'cw-name');
      name.append(title);
      bar.append(fill);
      copy.append(name, says, bar);
      box.append(cover, copy);
      box._fill = fill;
      box._set = (x) => { says.textContent = saysOf(x); box.setAttribute('aria-label', `${title.textContent}، ${says.textContent}`); };
      return own(box, w, work, name);
    });
    // أصغر نصيب يبقى مرئيًا: من تابع دقائق أمام ساعات لا يختفي شريطه
    node._fill.style.transform = `scaleX(${Math.max(0.03, Math.min(1, part)).toFixed(3)})`;
    return node;
  }
  /** لمسة تفتح العمل. وعملك له ⋮ والضغطة المطولة والزر الأيمن: إخفاؤه من إحصائياتك. */
  function own(node, w, work, name) {
    node._w = w;
    node._set(w);
    node.onclick = () => void previewWork(work);
    if (!mine() || local() || !openSheet) return node;
    const open = () => openWatchMenu({ openSheet, closeSheet, el, title: nameOf(node._w, work), tone: node._w.section, items: [{ key: 'open', icon: node._w.section === 'manga' ? 'book' : 'play', label: 'افتح العمل' }, { key: 'hide', icon: 'eyeOff', label: 'أخفِه من إحصائياتك', danger: true }], actions: { open: () => void previewWork(work), hide: () => confirmHide(node._w, work) } });
    name.append(moreButton(el, open, `خيارات ${nameOf(w, work)}`));
    return holdFor(node, open);
  }
  function confirmHide(w, work) {
    openSheet((body) => {
      const title = el('h3', null, 'تخفي هذا العمل من إحصائياتك؟'), text = el('p');
      const name = el('bdi', null, nameOf(w, work));
      text.append(name, ' لا يظهر هنا بعدها، لا لك ولا لغيرك، ولا يمكن إرجاعه. وقتك يبقى محسوبًا كما هو.');
      const actions = el('div', 'sheet-actions'), keep = button('btn btn-secondary', () => closeSheet()), go = button('btn btn-danger', () => { closeSheet(); hide(w); });
      keep.textContent = 'لا، خلّه';
      go.textContent = 'أخفِه';
      actions.append(keep, go);
      body.append(title, text, actions);
    });
  }
  function hide(w) {
    for (const [key, set] of [[HIDE_KEY, readSet(HIDE_KEY)], [GONE_KEY, readSet(GONE_KEY)]]) writeSet(key, set.add(w.ref));
    hiddenNow.add(w.ref);
    draw();
    onHide(at);
    void Promise.resolve(sync.hideInsight?.(w.ref)).then((ok) => {
      toast(ok === false ? 'أُخفي عندك، وسيصل السيرفر لاحقًا' : 'أُخفي العمل، ووقتك كما هو', 2600);
      const cur = results.get(me());
      if (ok && cur?.content) cur.content = cur.content.filter((x) => x.seriesRef !== w.ref);
    });
  }
  /** البقية: سطران أو ثلاثة منها، ثم «عرض الكل». القصيرة (أقل من عشر دقائق) آخرها دائمًا، فلا تسبق ما أخذ وقتك. */
  function shelfOf(title, list, share) {
    const { main, short } = splitShort(list), all = [...main, ...short], grid = el('div', 'ins-list');
    const cap = wideCards() ? 9 : 6, shown = showAll || all.length <= cap + 1 ? all : all.slice(0, cap);
    grid.append(...shown.map((w) => row(w, share(w))));
    if (shown.length === all.length) return [el('h2', null, title), grid];
    const b = button('ins-link ins-all', () => { showAll = true; draw(); });
    b.innerHTML = `<span>عرض الكل</span>${glyph('chevronDown', { size: 16 })}`;
    b.append(el('small', null, countLabel(all.length - shown.length, 'work')));
    return [el('h2', null, title), grid, b];
  }
  function rest(list, share) { if (!list.length) return null; const box = el('section', 'ins-works'); box.append(...shelfOf('بقية الأعمال', list, share)); return box; }

  // ───────────── متى ─────────────
  const unitsText = (n) => (filter === 'manga' ? countLabel(n, 'chapter') : filter === 'anime' ? countLabel(n, 'episode') : `${n}`);
  function week(days) {
    const list = lastWeek(days, now()), top = Math.max(1, ...list.map((d) => d.n)), total = list.reduce((t, d) => t + d.n, 0);
    const box = el('div', 'ins-when'), head = el('div', 'ins-when-head'), bars = el('div', 'ins-week'), rhythm = rhythmOf(units, { filter, hidden: hidden() });
    head.append(el('h2', null, 'آخر 7 أيام'), el('small', null, total ? summary(list.map((d) => days.get(d.key)).filter(Boolean)) : 'لا شيء'));
    for (const d of list) {
      const col = el('span', `ins-day${d.today ? ' is-today' : ''}${d.n ? '' : ' is-empty'}`), bar = el('i');
      bar.style.setProperty('--h', String(d.n ? Math.max(0.08, d.n / top) : 0));
      col.append(el('b', null, d.n ? String(d.n) : ''), bar, el('small', null, d.today ? 'اليوم' : DAY_LETTERS[new Date(d.at).getDay()]));
      col.setAttribute('role', 'img');
      col.setAttribute('aria-label', `${WEEKDAYS[new Date(d.at).getDay()]}: ${d.n ? unitsText(d.n) : 'لا شيء'}`);
      bars.append(col);
    }
    box.append(head, bars);
    if (rhythm.day || rhythm.part) box.append(el('p', 'ins-rhythm', rhythm.day ? `تتابع أكثر يوم ${rhythm.day}${rhythm.part ? `، وغالبًا ${rhythm.part}` : ''}` : `تتابع غالبًا ${rhythm.part}`));
    return box;
  }
  const summary = (list) => doneText(tally(list));
  const monthName = (at) => new Intl.DateTimeFormat('ar', { month: 'long', year: 'numeric', numberingSystem: 'latn' }).format(at);
  const dateName = (at, o = {}) => new Intl.DateTimeFormat('ar', { weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn', ...o }).format(at);
  /** كم في اليوم بأربع درجات من الأبيض، والأعلى أكثر يوم في شهره. */
  const levelOf = (n, top) => (n ? Math.max(1, Math.ceil((n / top) * 4)) : 0);
  /** تقويم الشهر: كل يوم خانة، وسطوعها كم تابعت فيه. والضغطة تقول يومك كله. */
  function calendar(days) {
    const keys = [...days.keys()].sort(), today = dayKey(now()), thisMonth = monthOf(now()).at;
    month ??= monthOf(keys.at(-1).slice(0, 7) === today.slice(0, 7) ? now() : new Date(`${keys.at(-1)}T12:00:00`).getTime()).at;
    const { cells } = monthOf(month), box = el('section', 'ins-cal'), bar = el('div', 'ins-cal-bar'), grid = el('div', 'ins-month'), top = Math.max(1, ...cells.map((c) => (c && days.get(c.key)?.n) || 0));
    const step = (icon, label, n, off) => { const b = button('ins-step', () => { month = shiftMonth(month, n); draw(); }, label); b.innerHTML = glyph(icon, { size: 20 }); b.hidden = off; return b; };
    bar.append(step('back', 'الشهر السابق', -1, keys[0] >= dayKey(month)), step('chevron', 'الشهر التالي', 1, month >= thisMonth), el('strong', null, monthName(month)));
    grid.append(...DAY_LETTERS.map((l, i) => { const n = el('abbr', 'ins-wd', l); n.title = WEEKDAYS[i]; return n; }));
    for (const c of cells) {
      if (!c) { grid.append(el('span', 'ins-cell is-out')); continue; }
      const day = days.get(c.key), n = day ? button('ins-cell', () => openDay(day, c.at), `${WEEKDAYS[new Date(c.at).getDay()]} ${c.day}: ${summary([day])}`) : el('span', 'ins-cell');
      n.dataset.level = String(levelOf(day?.n ?? 0, top));
      if (c.key === today) n.classList.add('is-today');
      if (c.at > now()) n.classList.add('is-next');
      n.append(el('span', null, String(c.day)));
      grid.append(n);
    }
    const key = el('p', 'ins-key');
    key.setAttribute('aria-hidden', 'true');
    key.append(el('span', null, 'أقل'), ...[0, 1, 2, 3, 4].map((l) => { const i = el('i', 'ins-cell'); i.dataset.level = String(l); return i; }), el('span', null, 'أكثر'));
    box.append(el('h2', null, 'أيامك'), bar, grid, key);
    return box;
  }
  const titled = (ref) => { const x = contentOf(me())?.find((c) => c.seriesRef === ref); return workFromRef(ref, x?.title ?? null, x?.coverUrl ?? null); };
  /** «5 فصول، آخرها الفصل 7»، و«حلقتان، آخرهما الحلقة 4». */
  const dayText = (w) => { const last = w.units.at(-1), noun = NOUN[last.kind]; if (w.n === 1 || !noun) return last.label ?? (noun ? countLabel(w.n, noun) : 'فيلم'); return `${countLabel(w.n, noun)}${last.label ? `، ${w.n === 2 ? 'آخرهما' : 'آخرها'} ${last.label}` : ''}`; };
  function openDay(day, at) {
    openSheet?.((body) => {
      const box = el('div', 'st-sheet ins-day-sheet'), list = el('div', 'ins-list');
      for (const w of day.works) {
        const work = titled(w.ref), b = asButton(el('div', 'ins-row')), cover = el('span', 'ins-cover'), copy = el('div', 'ins-copy'), title = el('strong', null, nameOf({ title: null }, work));
        title.dir = 'auto';
        cover.dataset.world = w.section;
        void mountImage(cover, work);
        copy.append(title, el('span', 'ins-says', dayText(w)));
        b.append(cover, copy);
        b.onclick = () => { closeSheet?.(); void previewWork(work); };
        list.append(b);
      }
      box.append(el('h2', null, dateName(at)), list);
      body.append(box);
    });
  }

  // ───────────── التفصيل ─────────────
  /** كل قسم بوقته ونصيبه وما أكمله. والضغطة تفتح تبويبه. */
  function sections() {
    const list = FILTERS.slice(1).map(([k, label]) => ({ k, label, ms: timeOf(person, k) ?? 0, done: doneBy(person, k) }));
    const count = (d) => d.chapters + d.episodes + d.films, top = Math.max(1, ...list.map((s) => s.ms)), most = Math.max(1, ...list.map((s) => count(s.done))), timed = list.some((s) => s.ms);
    if (list.filter((s) => s.ms || count(s.done)).length < 2) return null;
    const box = el('section', 'ins-block');
    box.append(el('h2', null, 'بين الأقسام'));
    for (const s of list) {
      const b = button('ins-line', () => pickFilter(s.k)), bar = el('span', 'ins-bar'), fill = el('i'), part = timed ? s.ms / top : count(s.done) / most;
      fill.style.transform = `scaleX(${(part ? Math.max(0.03, part) : 0).toFixed(3)})`;
      bar.append(fill);
      b.append(el('strong', null, s.label), el('span', 'ins-says', s.ms ? duration(s.ms) : count(s.done) ? doneText(s.done) : 'لا شيء بعد'), bar);
      box.append(b);
    }
    return box;
  }
  const doneText = (d) => [d.chapters && countLabel(d.chapters, 'chapter'), d.episodes && countLabel(d.episodes, 'episode'), d.films && filmLabel(d.films)].filter(Boolean).join('، ');
  function records(days) {
    const s = streakOf(days, now()), top = busiest(days), finished = rows('completions', (r) => r.user_id === me() && r.member && (filter === 'all' || sectionIs(r.series_ref))).length;
    const list = [s.days > 1 && ['أيام تابعت فيها', countLabel(s.days, 'day')], s.current > 1 && ['سلسلتك الآن', countLabel(s.current, 'day')], s.best > Math.max(1, s.current) && ['أطول سلسلة أيام', countLabel(s.best, 'day')], days.size > 1 && top.n > 2 && ['أكثر أيامك', dateName(new Date(`${top.key}T12:00:00`), { weekday: undefined })], finished && ['أعمال أكملتها', countLabel(finished, 'work')]].filter(Boolean);
    if (!list.length) return null;
    const box = el('section', 'ins-block'), grid = el('dl', 'ins-records');
    for (const [name, value] of list) { const cell = el('div'); cell.append(el('dt', null, name), el('dd', null, value)); grid.append(cell); }
    box.append(el('h2', null, 'أرقام أخرى'), grid);
    return box;
  }
  const sectionIs = (ref) => (filter === 'anime' ? String(ref).startsWith('anime:') : filter === 'cinema' ? String(ref).startsWith('cinema:') : !/^(anime|cinema):/.test(String(ref)));
  // ───────────── من يراها ─────────────
  const choice = () => chosen ?? insightChoice(mySettings());
  const viewerNames = (viewers) => { const known = new Set(friendIds()); return viewers.filter((v) => known.has(v)).map((v) => profileOf(v).name); };
  function viewersLine() {
    if (local()) { const p = el('p', 'ins-viewers', ''); p.innerHTML = glyph('device', { size: 20 }); p.append(el('span', null, 'على هذا الجهاز وحده')); return p; }
    const { audience, viewers } = choice(), shut = mySettings().privateAll === true, names = viewerNames(viewers);
    const open = !shut && (audience === 'all' || (audience === 'some' && names.length > 0));
    const b = button('ins-viewers', openViewers);
    b.dataset.open = String(open);
    b.innerHTML = glyph(open ? 'eye' : 'lock', { size: 20 });
    const said = el('bdi', null, open && audience === 'all' ? AUDIENCE_NAMES.all : open ? viewersLabel(names) : AUDIENCE_NAMES.none);
    const text = el('span', null, 'يراها: ');
    text.append(said);
    b.append(text);
    b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev', size: 16 }));
    return b;
  }
  let circle = null;
  const shownTotal = () => circle ?? totalShown(mySettings());
  function openViewers() {
    openSheet?.((sheet) => {
      const box = el('div', 'st-sheet ins-privacy');
      sheet.append(box);
      const save = (audience, viewers) => { chosen = { audience, viewers }; setMySettings(insightFields(audience, viewers)); weave(box, fill); const line = at.querySelector('.ins-viewers'); if (line) weave(line.parentElement, () => line.replaceWith(viewersLine())); };
      const fill = () => {
        const { audience, viewers } = choice(), kit = createRows({ el, glyph, body: box }), people = friendIds();
        const can = AUDIENCES.filter((id) => id !== 'some' || canChoose() || audience === 'some');
        const nodes = [el('h2', null, 'من يرى إحصائياتك'), el('p', 'st-note', 'أعمالك ووقت كل عمل وعدد ما أكملته. وأيامك لك وحدك دائمًا.')];
        if (mySettings().privateAll === true) {
          nodes.push(el('p', 'st-note ins-shut', '«أخفِ كل شيء» مفعّل في الخصوصية، فلا يراها أحد الآن مهما اخترت هنا.'));
          if (openPrivacy) { const b = button('btn btn-secondary', () => { closeSheet?.(); openPrivacy(); }); b.textContent = 'إعدادات الخصوصية'; nodes.push(b); }
        }
        nodes.push(kit.optionList({ title: 'من يرى إحصائياتك', options: can.map((id) => ({ id, name: AUDIENCE_NAMES[id] })), value: audience, pick: (id) => { if (id !== audience) save(id, viewers); } }));
        if (audience === 'some') {
          const list = el('div', 'st-list');
          for (const uid of people) {
            const on = viewers.includes(uid), t = kit.toggle(profileOf(uid).name, on, (v) => save('some', v ? [...viewers, uid] : viewers.filter((x) => x !== uid)));
            t.querySelector('strong').dir = 'auto';
            t.prepend(face(uid, 36));
            list.append(t);
          }
          nodes.push(el('p', 'st-note', people.length ? viewerNames(viewers).length ? 'من تختاره يراها، وغيره لا يرى أعمالك.' : 'لم تختر أحدًا بعد، فلا يراها سواك.' : 'لا أصدقاء في هذا الخادم بعد.'), list);
        }
        // مجموعه في الدائرة شأن آخر: يُرى بلا أعماله، ويقفله هنا من أراد. خادم لا يعرفه لا يُعرض له مفتاح لا يعمل
        if (canChoose()) {
          const sum = el('div', 'st-list ins-total-switch');
          sum.append(kit.toggle('ساعاتي في دائرة السيرفر', shownTotal(), (v) => { circle = v; setMySettings(totalFields(v)); }, { note: 'يرى الأعضاء مجموعك وحده، بلا أعمالك.' }));
          nodes.push(sum);
        }
        box.replaceChildren(...nodes);
      };
      fill();
    });
  }

  return { open, list, refresh, forget, get person() { return person; } };
}
