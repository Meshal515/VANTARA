/**
 * كلام «التحميلات» وتجميعها، بلا DOM: كلمة واحدة للشيء الواحد («تحميل» لا «تنزيل» مرة وهذا مرة)، والسبب بما يفهمه من يقرؤه
 * ومعه طريق إصلاحه، وعشر حلقات من عمل واحد سطر واحد.
 */
import { ACTIVE_STATES, ERROR_LABEL, STATES, countText, numberLabel } from '../../lib/downloads/model.js';
import { progressRatio } from '../../lib/downloads/units.js';
import { countLabel } from '../plural.js';

const WORD = Object.freeze({
  [STATES.queued]: 'في الانتظار',
  [STATES.scheduled]: 'في الانتظار',
  [STATES.resolving]: 'يجهّز المصدر',
  [STATES.downloading]: 'يُحمَّل الآن',
  [STATES.paused]: 'متوقف',
  [STATES.reconnecting]: 'يعيد الاتصال',
  [STATES.verifying]: 'يتأكد من الملف',
  [STATES.ready]: 'على الجهاز',
  [STATES.failed]: 'لم يكتمل',
  [STATES.noSpace]: 'المساحة لا تكفي',
  [STATES.waitingWifi]: 'ينتظر Wi-Fi',
  [STATES.waitingNetwork]: 'ينتظر الاتصال',
});
export const stateWord = (state) => WORD[state] ?? WORD.queued;

export const isFailed = (i) => i.state === STATES.failed || i.state === STATES.noSpace;
export const isActive = (i) => ACTIVE_STATES.has(i.state);

/** ‏«الموسم 1 · الحلقة 2»، «الفصل 12»، «فيلم». اسم الفيلم فوقه، فلا يُكرَّر تحته. */
export function unitText(item) {
  if (item?.kind === 'movie') return 'فيلم';
  const u = item?.unit ?? {}, n = numberLabel(u.number);
  if (item?.kind === 'manga') return n ? `الفصل ${n}` : u.title || 'فصل';
  const ep = n ? `الحلقة ${n}` : u.title || 'حلقة';
  return u.season > 0 && item?.section === 'cinema' ? `الموسم ${u.season} · ${ep}` : ep;
}

/** أرقام عمل واحد بأقصر كلام صادق: «الحلقات 4 إلى 13»، «الفصول 2، 5»، وإلا عددها. */
export function unitsText(items) {
  if (items.length === 1) return unitText(items[0]);
  const { kind } = items[0];
  const total = countText(kind, items.length);
  if (items.some((i) => !Number.isFinite(i.unit?.number) || i.unit.number == null)) return total;
  const seasons = new Set(items.map((i) => (i.section === 'cinema' ? i.unit.season ?? 0 : 0)));
  if (seasons.size > 1) return total;
  const list = items.map((i) => i.unit.number).sort((a, b) => a - b);
  const [season] = seasons, head = season > 0 ? `الموسم ${season} · ` : '', word = kind === 'manga' ? 'الفصول' : 'الحلقات';
  if (list.length > 2 && list.every((n, i) => !i || n - list[i - 1] === 1)) return `${head}${word} ${numberLabel(list[0])} إلى ${numberLabel(list.at(-1))}`;
  return list.length <= 3 ? `${head}${list.length === 2 ? (kind === 'manga' ? 'الفصلان' : 'الحلقتان') : word} ${list.map(numberLabel).join('، ')}` : `${head}${total}`;
}

const FILM = ['فيلم واحد', 'فيلمان', 'أفلام', 'فيلمًا'];
/** عدد كل نوع بكلمته: «3 حلقات وفيلمان و14 فصلًا». كان المختلط يُعدّ كله بكلمة أول عنصر فيه. */
export function mixedCount(items) {
  const n = (kind) => items.filter((i) => i.kind === kind).length, films = n('movie');
  const film = films === 1 ? FILM[0] : films === 2 ? FILM[1] : `${films} ${films <= 10 ? FILM[2] : FILM[3]}`;
  return [n('episode') && countText('episode', n('episode')), films && film, n('manga') && countText('manga', n('manga'))].filter(Boolean).join(' و');
}

const HTTP = Object.freeze({ 400: 'المصدر لم يقبل الطلب', 401: 'المصدر يطلب تسجيل دخول', 403: 'المصدر منع الوصول', 404: 'لم يعد موجودًا عند المصدر', 405: 'المصدر لا يسمح بهذا', 410: 'لم يعد موجودًا عند المصدر', 429: 'المصدر يطلب التمهّل', 451: 'محجوب في منطقتك' });
const WHY = Object.freeze({ NO_ROUTE: 'لا مصدر يعمل الآن', UNSUPPORTED: 'هذا المصدر لا يسمح بالتحميل', VERIFY: 'الملف وصل ناقصًا', RATE_LIMIT: 'المصدر يطلب التمهّل', UNKNOWN: 'لم يكتمل التحميل', DRM: 'محمي، ولا يُحمَّل' });
/** ‏`fix`: ما يحل السبب فعلًا. إعادة المحاولة لا توسّع القرص، ولا تجتاز صفحة تحقق، ولا تعيد ملفًا حُذف. */
const FIX = Object.freeze({
  space: { key: 'space', label: 'حرّر مساحة' },
  verify: { key: 'verify', label: 'افتح الإضافات' },
  source: { key: 'source', label: 'اختر مصدرًا آخر' },
  retry: { key: 'retry', label: 'أعد المحاولة' },
});
export function failure(item) {
  const code = item.state === STATES.noSpace ? 'NO_SPACE' : item.error?.code ?? 'UNKNOWN';
  const http = /HTTP (\d{3})/.exec(String(item.error?.message ?? ''))?.[1];
  const why = (code === 'SOURCE' && HTTP[http]) || WHY[code] || ERROR_LABEL[code] || WHY.UNKNOWN;
  const gone = code === 'DRM' || code === 'UNSUPPORTED' || (code === 'SOURCE' && (http === '404' || http === '410'));
  const fix = code === 'NO_SPACE' ? FIX.space : code === 'VERIFICATION' ? FIX.verify : gone ? FIX.source : FIX.retry;
  return { code, why, fix };
}

/** نص المحرك كما قاله، لقسم «تفاصيل تقنية» وحده. رسائل المتصفح العامة لا تضيف شيئًا. */
export function technical(error) {
  const raw = String(error?.message ?? '').trim();
  if (!raw || /^(?:TypeError:\s*)?(?:Failed to fetch|NetworkError\b|Load failed|network error|aborted)/i.test(raw)) return null;
  return raw.length > 160 ? `${raw.slice(0, 157)}…` : raw;
}

export const ratioOf = (item) => (item.kind === 'manga' ? progressRatio(item.pages, item.pagesTotal) : progressRatio(item.bytes, item.total));
export const sizeOf = (item) => Number(item.storage?.bytes ?? item.bytes) || 0;

const RANK = { now: 0, wait: 1, paused: 2, failed: 3 };
/** ما طُلب معًا دفعة واحدة، ولو كتبه الجهاز على ثوانٍ. */
const TOGETHER = 60_000;
/**
 * «جاري التحميل» بطاقات، بطاقة لكل عمل: ما يعمل من دفعته وما ينتظر وما اكتمل معًا. فصل ينتهي ويبدأ الذي بعده لا يُخرج بطاقة ويُدخل
 * أخرى، والنسبة لا ترجع إلى الوراء. ما أوقفه وما لم يكتمل من عمل يعمل غيره بطاقتان وحدهما: لكل منهما زر آخر.
 * الترتيب: ما يعمل، ثم المنتظر، ثم المتوقف، ثم ما لم يكتمل. `held`: أعمال بدأت أمامه، تبقى في مكانها وإن أوقفها.
 */
export function arrange(items, { same = (ref) => ref, held = new Set() } = {}) {
  const works = new Map(), cards = [], keep = [...held];
  for (const i of items) if (i.state !== STATES.ready) { const k = same(i.work.ref); if (!works.has(k)) works.set(k, []); works.get(k).push(i); }
  const card = (key, state, list, extra) => cards.push({ key, state, work: list[0].work, section: list[0].section, kind: list[0].kind, items: list, done: 0, total: list.length, ...extra });
  for (const [ref, list] of works) {
    const failed = new Map(), paused = list.filter((i) => i.state === STATES.paused);
    for (const i of list) if (isFailed(i)) { const { code } = failure(i); failed.set(code, [...(failed.get(code) ?? []), i]); }
    let main = list.filter((i) => !isFailed(i) && i.state !== STATES.paused);
    if (held.has(ref) || !main.length) main = [...main, ...paused]; else if (paused.length) card(`${ref}|p`, 'paused', paused);
    if (main.length) {
      const since = Math.min(...main.map((i) => Number(i.createdAt) || Infinity)) - TOGETHER;
      const done = Number.isFinite(since) ? items.filter((i) => i.state === STATES.ready && i.createdAt >= since && same(i.work.ref) === ref).length : 0;
      main.sort((a, b) => Number(isActive(b)) - Number(isActive(a)) || a.order - b.order);
      card(ref, main.some(isActive) ? 'now' : main.some((i) => i.state !== STATES.paused) ? 'wait' : 'paused', main, { done, total: done + main.length });
    }
    for (const [code, bad] of failed) card(`${ref}|${code}`, 'failed', bad);
  }
  const place = (c) => (held.has(c.key) ? RANK.now : RANK[c.state]);
  return cards.sort((a, b) => place(a) - place(b) || (held.has(a.key) && held.has(b.key) ? keep.indexOf(a.key) - keep.indexOf(b.key) : 0) || a.items[0].order - b.items[0].order);
}

/** أكثر من هذا يصير الشريط نقطًا لا تُعدّ: متصل. */
const CUTS = 24;
/**
 * ما تقوله بطاقة: نسبة واحدة، وجملة واحدة. 100% لما صار على الجهاز وحده: كان يُقرأ «100%» و«يتأكد من الملف» و«اكتمل 1 من 2» معًا.
 * `eta` بالثواني لما بقي من الدفعة كلها، و`cuts` قطع الشريط (حلقاتها أو فصولها، وصفحات الفصل الواحد).
 */
export function tell(card) {
  const { items, done, total, kind, state } = card, active = items.filter(isActive), running = active.filter((i) => i.state === STATES.downloading), one = total === 1;
  const parts = items.map(ratioOf), ratio = one ? parts[0] ?? 0 : (done + parts.reduce((n, r) => n + (r ?? 0), 0)) / total;
  const percent = Math.min(99, Math.floor(ratio * 100)), cuts = one ? (kind === 'manga' ? Number(items[0].pagesTotal) || 0 : 0) : total;
  const base = { ratio, percent, cuts: cuts > 1 && cuts <= CUTS ? cuts : 0, sweeping: false, eta: null, text: null, bad: false };
  if (state === 'failed') return { ...base, bad: true, text: failure(items[0]).why };
  if (state === 'paused') return { ...base, text: stateWord(STATES.paused) };
  if (state === 'wait') return { ...base, text: stateWord(items[0].state) };
  // يعمل: انقطاعه يُقال دائمًا، ثم ما يسبق أول وصول، وإلا متى ينتهي، وإلا كم وصل منه
  if (active.length && active.every((i) => i.state === STATES.reconnecting)) return { ...base, text: stateWord(STATES.reconnecting) };
  if (!running.length && (one || !done)) return { ...base, sweeping: one && parts[0] == null, text: stateWord(active[0].state) };
  const known = items.filter((i) => i.total > 0), mean = known.length ? known.reduce((n, i) => n + i.total, 0) / known.length : 0;
  const rate = running.reduce((n, i) => n + (Number(i.speed) || 0), 0), left = items.reduce((n, i) => n + Math.max(0, (i.total > 0 ? i.total : mean) - (Number(i.bytes) || 0)), 0);
  if (kind !== 'manga' && mean > 0 && rate > 0 && running.length && running.every((i) => i.stable)) return { ...base, eta: left / rate };
  if (!one) return { ...base, text: done ? `اكتمل ${done} من ${total}` : stateWord(STATES.downloading) };
  return { ...base, sweeping: parts[0] == null, text: kind === 'manga' && items[0].pagesTotal ? `${items[0].pages ?? 0} من ${countLabel(items[0].pagesTotal, 'page')}` : stateWord(STATES.downloading) };
}

/**
 * ما تُكمله من عمل على الجهاز: ما وقفت في وسطه، وإلا أول ما لم يُشاهد أو يُقرأ بترتيبه، وإلا أوله. `position`: أين وقف في عنصر.
 * يرجع { item, begun }، أو null.
 */
export function nextOf(items, consumed = () => false, position = () => 0) {
  const list = inOrder(items), open = list.filter((i) => !consumed(i)), item = open.filter((i) => position(i) > 0).at(-1) ?? open[0] ?? list[0];
  return item ? { item, begun: open.includes(item) && (position(item) > 0 || (item.kind === 'manga' && open.length < list.length)) } : null;
}
export const inOrder = (items) => [...items].sort((a, b) => (a.unit.season ?? 0) - (b.unit.season ?? 0) || (a.unit.number ?? Infinity) - (b.unit.number ?? Infinity) || a.order - b.order);
/** ‏«تابع الحلقة 3» / «شاهد الفيلم» / «اقرأ الفصل 1». */
export function startWord(item, { begun = false } = {}) {
  if (item.kind === 'movie') return begun ? 'أكمل الفيلم' : 'شاهد الفيلم';
  return `${begun ? 'تابع' : item.kind === 'manga' ? 'اقرأ' : 'شاهد'} ${unitText({ ...item, unit: { ...item.unit, season: null } })}`;
}

const LOW = 2 * 1024 ** 3;
/** المساحة بنظرة: ما أخذته التحميلات من كل ما كان لها. `low`: تكاد تمتلئ، أو الباقي من الطابور أكبر منها. */
export function spaceFacts(items, free) {
  const used = items.reduce((n, i) => n + sizeOf(i), 0);
  const need = items.reduce((n, i) => n + (i.state !== STATES.ready && i.total > 0 ? Math.max(0, i.total - (i.bytes ?? 0)) : 0), 0);
  const known = Number.isFinite(free) && free >= 0;
  return { used, need, free: known ? free : null, ratio: known && used + free > 0 ? used / (used + free) : null, low: known && (free < LOW || need > free) };
}
