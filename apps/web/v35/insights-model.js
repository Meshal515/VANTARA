/**
 * أرقام «إحصائيات المتابعة» من البيانات الموجودة وحدها (المالك، 31 ديسمبر 2026: «الزبدة»). دوال نقية بلا DOM ولا شبكة.
 *
 * «وحدة» = فصل أو حلقة أو فيلم. متى تابعتها من جداول حسابك على جهازك: القراءات (`chapter_reads`)، والعلامات (`chapter_marks`)،
 * ومواضع المشاهدة (`playback_positions`)، وآخر المشاهدات. والوقت (المدة) من الخادم وحده، ولا يُقدَّر.
 *
 * أمانة الأرقام:
 *  - ما عُلّم دفعة واحدة («علّم كل ما قبله») يُعدّ مكتملًا ولا يُنسب إلى يوم: لم تشاهد خمسين حلقة في لحظة.
 *  - ما أخفيته من إحصائياتك يغيب عن الأعمال والأيام، ويبقى في المجاميع كما هو في الخادم.
 *  - ما حذفته من «آخر المشاهدات» لا يظهر في الأيام: هي سجل مثله.
 */
import { sectionOfRef } from './anime-account.js';
import { workRefOf } from './library-model.js';

const DAY = 86_400_000;
export const duration = (ms) => {
  const value = Math.max(0, Number(ms) || 0);
  const mins = Math.floor(value / 60000);
  if (value > 0 && mins === 0) return 'أقل من دقيقة';
  if (mins < 60) return `${mins} د`;
  return `${Math.floor(mins / 60)} س ${String(mins % 60).padStart(2, '0')} د`;
};

const FILM_LABELS = new Set(['فيلم', 'الفيلم']);
export const dayKey = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const startOfDay = (at) => new Date(at).setHours(0, 0, 0, 0);
/** اليوم على بعد `n` من هذا اليوم. بالتقويم لا بضرب الساعات: يوم التوقيت الصيفي ليس 24 ساعة. */
export const addDays = (at, n) => { const d = new Date(startOfDay(at)); return d.setDate(d.getDate() + n); };

/** أجزاء مفتاح الحلقة، من العلامة (`#ep:س:ح`) أو من الموضع (`#s:س#e:ح`). */
function mediaPart(key) {
  let m = /^(anime:[^#]+)#ep:(\d+(?:\.\d+)?)$/.exec(key);
  if (m) return { ref: m[1], season: null, n: Number(m[2]) };
  m = /^(cinema:[^:#]+)[^#]*#ep:(\d+):(\d+)$/.exec(key) ?? /^(cinema:[^:#]+)[^#]*#s:(\d+)#e:(\d+)$/.exec(key);
  return m ? { ref: m[1], season: Number(m[2]), n: Number(m[3]) } : null;
}
const chapterNo = (row) => { const n = row.chapter_number ?? /#n:(\d+(?:\.\d+)?)$/.exec(String(row.chapter_key))?.[1] ?? null; return n === null || n === '' ? null : Number(n); };

/**
 * وحداتك كلها مرة واحدة.
 * @param {(table: string, pick: (r: any) => boolean) => any[]} rows
 * @returns {{ id: string, ref: string, section: 'manga'|'anime'|'cinema', kind: 'chapter'|'episode'|'film', label: string|null, done: boolean, at: number[] }[]}
 */
export function unitsOf(rows, userId, { types = {} } = {}) {
  const mine = (r) => r.user_id === userId;
  const views = new Map(), units = new Map();
  for (const v of rows('work_views', mine)) { const ref = workRefOf(v.series_ref), old = views.get(ref); if (!old || (v.viewed_at ?? 0) > (old.viewed_at ?? 0)) views.set(ref, v); }
  const deleted = (ref) => Boolean(views.get(ref)?.removed);
  const isFilm = (ref, season) => FILM_LABELS.has(views.get(ref)?.chapter_label) || (ref.startsWith('cinema:') && season === 0 && types[ref.slice(7)] !== 'series');
  const put = (key, ref, unit, { done = false, at = null } = {}) => {
    const u = units.get(key) ?? { id: key, ref, section: sectionOfRef(ref), ...unit, done: false, at: [] };
    u.done ||= done;
    u.label ??= unit.label;
    if (at > 0 && !deleted(ref) && !u.at.includes(at)) u.at.push(at);
    units.set(key, u);
  };
  const media = (key, extra) => {
    const p = mediaPart(String(key));
    if (!p) return;
    if (isFilm(p.ref, p.season)) return put(`${p.ref}#film`, p.ref, { kind: 'film', label: 'فيلم' }, extra);
    put(`${p.ref}#${p.season ?? ''}:${p.n}`, p.ref, { kind: 'episode', label: p.season ? `الموسم ${p.season} · الحلقة ${p.n}` : `الحلقة ${p.n}` }, extra);
  };
  const chapter = (r, extra) => { const n = chapterNo(r); put(String(r.chapter_key), workRefOf(r.series_ref), { kind: 'chapter', label: n === null ? null : `الفصل ${n}` }, extra); };

  for (const r of rows('chapter_reads', mine)) if (Number(r.read_count) > 0 && sectionOfRef(r.series_ref) === 'manga') for (const at of [r.first_read_at, r.last_read_at]) chapter(r, { done: true, at });
  const marks = rows('chapter_marks', (r) => mine(r) && Number(r.read) === 1), together = new Map();
  const stamp = (r) => `${r.series_ref}|${r.updated_at}`;
  for (const r of marks) together.set(stamp(r), (together.get(stamp(r)) ?? 0) + 1);
  for (const r of marks) {
    const extra = { done: true, at: together.get(stamp(r)) === 1 ? r.updated_at : null };
    if (sectionOfRef(r.series_ref) === 'manga') chapter(r, extra); else media(r.chapter_key, extra);
  }
  for (const r of rows('playback_positions', mine)) media(r.media_key, { at: r.watched_at });
  for (const r of rows('completions', (x) => mine(x) && x.member)) { const ref = workRefOf(r.series_ref); if (isFilm(ref, types[ref.slice(7)] === 'movie' ? 0 : null)) put(`${ref}#film`, ref, { kind: 'film', label: 'فيلم' }, { done: true }); }
  // عمل في «آخر المشاهدات» ولا وحدة له في ذلك اليوم (قراءة لم تكتمل): يوم متابعة له
  const seen = new Map();
  for (const u of units.values()) for (const at of u.at) seen.set(`${u.ref}|${dayKey(at)}`, true);
  for (const [ref, v] of views) if (!v.removed && v.viewed_at && !seen.has(`${ref}|${dayKey(v.viewed_at)}`)) { const film = FILM_LABELS.has(v.chapter_label), section = sectionOfRef(ref); put(`${ref}#view`, ref, { kind: film ? 'film' : section === 'manga' ? 'chapter' : 'episode', label: v.chapter_label ?? null }, { at: v.viewed_at }); }
  return [...units.values()];
}
const inSection = (filter) => (x) => filter === 'all' || x.section === filter;

/** ما أكملته: فصولًا وحلقات وأفلامًا. */
export function countsOf(units, filter = 'all') {
  const out = { chapters: 0, episodes: 0, films: 0 };
  for (const u of units) if (u.done && inSection(filter)(u)) out[u.kind === 'chapter' ? 'chapters' : u.kind === 'film' ? 'films' : 'episodes'] += 1;
  return out;
}
/** عدّاد غيرك من رد الخادم (ما سمح به فقط): `completed` لكل عمل. */
export function countsOfContent(content, filter = 'all') {
  const out = { chapters: 0, episodes: 0, films: 0 };
  for (const x of content ?? []) if (inSection(filter)(x)) out[x.section === 'manga' ? 'chapters' : 'episodes'] += Number(x.completed) || 0;
  return out;
}

/**
 * ما أُخفي نهائيًا: ما عُلّم هنا، وما يعرفه الخادم مخفيًا. الخادم لا يرسل قائمته، لكن عملًا له قراءة أو موضع مشاهدة ولا يرجع في
 * رده لا يكون إلا مخفيًا؛ فلا يظهر على جهاز آخر عمل أخفيته من جهازك.
 */
export function hiddenRefs(units, content, local = new Set()) {
  const out = new Set(local);
  if (!content) return out;
  const known = new Set(content.map((x) => workRefOf(x.seriesRef)));
  for (const u of units) if (!known.has(u.ref) && (u.done || u.at.length) && !out.has(u.ref)) out.add(u.ref);
  return out;
}

/** الأعمال مرتبة: الأكثر وقتًا، ثم الأكثر عددًا، ثم الأحدث. وبلا رد من الخادم: من سجل الجهاز، بعددها لا بوقتها. */
export function worksOf({ content = null, units = [], filter = 'all', hidden = new Set() }) {
  const works = new Map(), has = inSection(filter);
  for (const x of content ?? []) {
    const ref = workRefOf(x.seriesRef), prev = works.get(ref);
    if (prev) { prev.activeMs += Number(x.activeMs) || 0; prev.completed += Number(x.completed) || 0; continue; }
    works.set(ref, { ref, section: x.section, title: x.title ?? null, cover: x.coverUrl ?? null, activeMs: Number(x.activeMs) || 0, completed: Number(x.completed) || 0, film: false, last: 0 });
  }
  const done = new Map(), last = new Map(), films = new Set();
  for (const u of units) { if (u.done) done.set(u.ref, (done.get(u.ref) ?? 0) + 1); if (u.kind === 'film') films.add(u.ref); last.set(u.ref, Math.max(last.get(u.ref) ?? 0, ...u.at)); }
  if (!content) for (const ref of new Set([...done.keys(), ...last.keys()])) works.set(ref, { ref, section: sectionOfRef(ref), title: null, cover: null, activeMs: 0, completed: 0, film: false, last: 0 });
  for (const w of works.values()) { w.completed = Math.max(w.completed, done.get(w.ref) ?? 0); w.film = films.has(w.ref); w.last = last.get(w.ref) ?? 0; }
  return [...works.values()].filter((w) => has(w) && !hidden.has(w.ref) && (w.activeMs > 0 || w.completed > 0 || (!content && w.last > 0))).sort((a, b) => b.activeMs - a.activeMs || b.completed - a.completed || b.last - a.last);
}

/** الأيام: مفتاح اليوم ← كم وحدة فيه، وأعماله (الأكثر أولًا، ثم الأحدث). */
export function daysOf(units, { filter = 'all', hidden = new Set() } = {}) {
  const days = new Map();
  for (const u of units) {
    if (!inSection(filter)(u) || hidden.has(u.ref)) continue;
    for (const key of new Set(u.at.map(dayKey))) {
      const day = days.get(key) ?? { key, n: 0, works: new Map() }, w = day.works.get(u.ref) ?? { ref: u.ref, section: u.section, n: 0, at: 0, units: [] };
      const at = Math.max(...u.at.filter((t) => dayKey(t) === key));
      day.n += 1; w.n += 1; w.at = Math.max(w.at, at); w.units.push({ id: u.id, label: u.label, kind: u.kind, done: u.done, at });
      day.works.set(u.ref, w); days.set(key, day);
    }
  }
  for (const day of days.values()) { day.works = [...day.works.values()].sort((a, b) => b.n - a.n || b.at - a.at); for (const w of day.works) w.units.sort((a, b) => a.at - b.at); }
  return days;
}
/** آخر سبعة أيام، الأقدم أولًا، واليوم آخرها. */
export const lastWeek = (days, now = Date.now()) => Array.from({ length: 7 }, (_, i) => { const at = addDays(now, i - 6), key = dayKey(at); return { at, key, n: days.get(key)?.n ?? 0, today: i === 6 }; });

/** شهر تقويم كامل بأسابيع تبدأ بالأحد. الخانات قبل أول الشهر وبعد آخره `null`. */
export function monthOf(at) {
  const first = new Date(new Date(at).getFullYear(), new Date(at).getMonth(), 1), count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = [...Array(first.getDay()).fill(null), ...Array.from({ length: count }, (_, i) => { const t = new Date(first.getFullYear(), first.getMonth(), i + 1).getTime(); return { at: t, key: dayKey(t), day: i + 1 }; })];
  while (cells.length % 7) cells.push(null);
  return { at: first.getTime(), cells };
}
export const shiftMonth = (at, n) => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime(); };

/**
 * كم فصلًا وحلقة وفيلمًا في هذه الأيام، كل واحد مرة وإن عدت إليه في يوم ثانٍ. ما أكملته منها، وإن لم تكمل شيئًا فما بدأته: لا يقول
 * الأسبوع «4 أفلام» والمجموع فوقه «3».
 */
export function tally(list) {
  const units = new Map();
  for (const day of list) for (const w of day.works) for (const u of w.units) units.set(u.id, u);
  const all = [...units.values()], done = all.filter((u) => u.done), out = { chapters: 0, episodes: 0, films: 0 };
  for (const u of done.length ? done : all) out[u.kind === 'chapter' ? 'chapters' : u.kind === 'film' ? 'films' : 'episodes'] += 1;
  return out;
}
/** أكثر يوم تابعت فيه. */
export const busiest = (days) => [...days.values()].sort((a, b) => b.n - a.n || (a.key < b.key ? 1 : -1))[0] ?? null;

/** كم يومًا تابعت فيه، وأطول سلسلة أيام متصلة، والجارية الآن (اليوم أو أمس آخرها). */
export function streakOf(days, now = Date.now()) {
  const keys = [...days.keys()].sort();
  let best = 0, run = 0, prev = null;
  for (const key of keys) { const [y, m, d] = key.split('-').map(Number), at = new Date(y, m - 1, d).getTime(); run = prev !== null && dayKey(addDays(prev, 1)) === key ? run + 1 : 1; best = Math.max(best, run); prev = at; }
  let current = 0, at = days.has(dayKey(now)) ? now : addDays(now, -1);
  while (days.has(dayKey(at))) { current += 1; at = addDays(at, -1); }
  return { days: keys.length, best, current };
}

const WEEKDAY = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const PART = [[5, 'بعد منتصف الليل'], [12, 'صباحًا'], [17, 'عصرًا'], [21, 'مساءً'], [24, 'ليلًا']];
/**
 * «تتابع أكثر يوم الخميس، وغالبًا ليلًا». لا يُقال حتى يكفي ما يُبنى عليه (20 وحدة في 14 يومًا فأكثر)، ويُقال ما غلب فعلًا:
 * يوم تجاوز نصيبه العادل مرة ونصفًا، ووقت فيه 40% فأكثر.
 */
export function rhythmOf(units, { filter = 'all', hidden = new Set() } = {}) {
  const at = units.filter((u) => inSection(filter)(u) && !hidden.has(u.ref)).flatMap((u) => u.at);
  if (at.length < 20 || Math.max(...at) - Math.min(...at) < 13 * DAY) return { day: null, part: null };
  const top = (of) => { const n = new Map(); for (const t of at) n.set(of(t), (n.get(of(t)) ?? 0) + 1); const [name, count] = [...n].sort((a, b) => b[1] - a[1])[0]; return { name, share: count / at.length }; };
  const day = top((t) => WEEKDAY[new Date(t).getDay()]), part = top((t) => PART.find(([h]) => new Date(t).getHours() < h)[1]);
  return { day: day.share >= 1.5 / 7 ? day.name : null, part: part.share >= 0.4 ? part.name : null };
}

/** وقت الحساب المحلي من دفتر جهازه (لا خادم يحسبه). حساب الخادم لا يُحسب هنا: دفتره المحلي للقراءة وحدها. */
export function localTime(rows, userId, filter = 'all') {
  const sum = (table, pick = () => true) => rows(table, (r) => r.user_id === userId && pick(r)).reduce((t, r) => t + Math.max(0, Number(r.active_ms) || 0), 0);
  const of = (section) => sum('usage_sections', (r) => r.section === section), all = sum('usage_daily');
  if (filter === 'all') return all;
  return filter === 'manga' ? Math.max(0, all - of('anime') - of('cinema')) : of(filter);
}
