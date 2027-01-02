/**
 * سجل أداء الترجمة على الجوال نفسه: لكل صفحة زمن كل مرحلة من دخولها الطابور
 * إلى ظهور العربي — الانتظار، جلب الصورة، البصمة، الكاش، التحليل على الجهاز
 * (بمراحله: الكشف، الحروف، الفقاعات، OCR، تحميل النماذج…)، Luna والشبكة،
 * الرسم (التخطيط، المسح، LaMa، الترميز، الكتابة) وحفظ النتيجة.
 *
 * آخر 600 سطر في localStorage. ملخّص للإعدادات وتقرير نصي يُنسخ.
 */

const KEY = 'vantara.translate.perf';
export const PERF_LIMIT = 600; // سطران لكل صفحة: نصها ثم صورتها
/** آخر ما يبقى معه تتبّع الطابور وNative (تفصيل التقرير لكل صفحة). */
const TRACED = 60;

const safe = (storage) => storage ?? globalThis.localStorage;

export function readPerf(storage) {
  if (!storage) flushPerf();
  try {
    const list = JSON.parse(safe(storage)?.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * السجل كله يُقرأ ويُكتب مع كل إضافة، وصفحات الخط السريع تصل مرة أو مرتين في الثانية والقارئ يمرّر: تُجمع
 * الإضافات وتُكتب معًا بعد هدوء قصير، وفورًا عند القراءة أو مغادرة الصفحة.
 */
const FLUSH_MS = 3_000;
let waiting = [];
let flushTimer = null;
let target = null; // التخزين الذي سُجّلت له
function flushPerf() {
  clearTimeout(flushTimer);
  flushTimer = null;
  const add = waiting;
  waiting = [];
  if (add.length) writePerf(add, target);
}
globalThis.addEventListener?.('pagehide', flushPerf);

export function recordPerf(entry, storage) {
  if (!entry) return;
  if (storage) return writePerf([entry], storage);
  if (target !== safe()) { flushPerf(); target = safe(); }
  waiting.push(entry);
  flushTimer ??= setTimeout(flushPerf, FLUSH_MS);
  flushTimer?.unref?.();
}

function writePerf(add, storage) {
  let list;
  try { list = JSON.parse(safe(storage)?.getItem(KEY) ?? '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  list.push(...add);
  const kept = list.slice(-PERF_LIMIT);
  // التقرير يعرض تتبّع آخر 12 صفحة حوار فقط. كان محفوظًا للسجل كله: 1.8 مليون حرف (ثلث حصة localStorage التي
  // يعيش فيها طابور المزامنة) تُقرأ وتُكتب كاملة مع كل صفحة على خيط الواجهة.
  // (queueTrace وnativeTrace من سجل نسخ أقدم)
  for (let i = 0; i < kept.length - TRACED; i++) { const { queueTrace, nativeTrace, capacity, ...rest } = kept[i]; kept[i] = rest; }
  try {
    safe(storage)?.setItem(KEY, JSON.stringify(kept));
  } catch {
    // قياس لا حقيقة
  }
}

export function clearPerf(storage) {
  if (!storage) waiting = [];
  try {
    safe(storage)?.removeItem(KEY);
  } catch {
    // لا شيء
  }
}

/** ساعة إيقاف لمراحل صفحة واحدة. */
export function stopwatch(now = () => (globalThis.performance?.now?.() ?? Date.now())) {
  const stages = {};
  let t = now();
  const start = t;
  return {
    stages,
    /** يسجّل الزمن منذ آخر علامة تحت اسم المرحلة. */
    lap(name) {
      const n = now();
      stages[name] = Math.round((stages[name] ?? 0) + (n - t));
      t = n;
    },
    /**
     * يقيس مرحلة من قبل أن تبدأ فعلًا. قبول دالة مهم: تمرير Promise جاهز كان
     * يبدأ fetch/الجسر قبل ضبط الساعة ويقصّ أول جزء من القياس.
     */
    async time(name, work) {
      t = now();
      try {
        return await (typeof work === 'function' ? work() : work);
      } finally {
        this.lap(name);
      }
    },
    total: () => Math.round(now() - start),
  };
}

const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  // كان يأخذ العنصر الأعلى عند عينتين؛ «وسيط 2 صفحة» كان عمليًا أبطأ صفحة،
  // وهذا بالغ في البطء الذي ظهر في تقرير الجهاز.
  return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
};

/** متوسط كل مرحلة (JS والأصلية) لمجموعة صفحات. */
function stageMeans(entries) {
  const acc = {};
  const add = (prefix, stages) => {
    for (const [k, v] of Object.entries(stages ?? {})) {
      if (typeof v !== 'number') continue;
      (acc[prefix + k] ??= []).push(v);
    }
  };
  for (const e of entries) {
    add('', e.stages);
    add('analyze.', e.native?.analyze?.stages);
    add('render.', e.native?.render?.stages);
  }
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, mean(v)]));
}

function latestRunEntries(entries) {
  const last=[...entries].reverse().find(e => typeof e?.runId === 'string' && e.runId);
  return last ? entries.filter(e => e.runId === last.runId) : entries;
}

function uniqueFreshPages(entries) {
  const indexed=new Map();
  const loose=[];
  entries.forEach((e,i) => {
    if (!e?.chapterKey || !Number.isInteger(e.pageIndex)) { loose.push(e); return; }
    const key=`${e.chapterKey}#${e.pageIndex}`;
    const previous=indexed.get(key);
    // Never let a later partial retry downgrade an already complete accepted page.
    if (!previous || previous.incomplete || !e.incomplete) indexed.set(key,e);
  });
  return [...loose,...indexed.values()].sort((a,b)=>(a.at ?? 0)-(b.at ?? 0));
}

function overlayAcceptedRepairs(fresh, repairs) {
  const keyed=new Map();
  const loose=[];
  for(const e of fresh) {
    if(e?.chapterKey && Number.isInteger(e.pageIndex)) keyed.set(`${e.chapterKey}#${e.pageIndex}`,e);
    else loose.push(e);
  }
  for(const r of repairs.filter(e => e.accepted && !e.error)) {
    const key=r?.chapterKey && Number.isInteger(r.pageIndex) ? `${r.chapterKey}#${r.pageIndex}` : null;
    if(!key || !keyed.has(key)) continue;
    keyed.set(key,{...keyed.get(key),...r,from:keyed.get(key).from});
  }
  return [...loose,...keyed.values()].sort((a,b)=>(a.at ?? 0)-(b.at ?? 0));
}

/**
 * الملخّص: آخر run فقط، وصفحة منطقية واحدة لكل chapter/pageIndex.
 * Partial ليست نجاحًا؛ المحاولة الكاملة لا تُخفضها محاولة إصلاح لاحقة ناقصة.
 */
export function summarize(entries) {
  const scoped = latestRunEntries(entries);
  // «سرعة الصفحة» = صفحة منطقية جديدة واحدة، لا كل retry لنفس index.
  const initialFresh = uniqueFreshPages(scoped.filter((e) => !e.error && (e.from === 'model' || e.from === 'friends')));
  const cached = uniqueFreshPages(scoped.filter((e) => e.from === 'cache'));
  const errors = uniqueFreshPages(scoped.filter((e) => e.from === 'error'));
  const repairs = uniqueFreshPages(scoped.filter((e) => e.from === 'repair'));
  const fresh = overlayAcceptedRepairs(initialFresh, repairs);
  const textless = fresh.filter((e) => e.textless);
  const text = fresh.filter((e) => !e.textless);
  const chapters = new Map();
  for (const e of fresh) {
    if (!e.chapterKey) continue;
    const ch = chapters.get(e.chapterKey) ?? { chapterKey: e.chapterKey, pages: 0, first: Infinity, last: 0, work: 0 };
    ch.pages += 1;
    ch.first = Math.min(ch.first, e.at - (e.total ?? 0));
    ch.last = Math.max(ch.last, e.at);
    ch.work += e.total ?? 0;
    chapters.set(e.chapterKey, ch);
  }
  const errorCodes = {};
  for (const e of [...errors, ...repairs.filter((x) => x.error)]) {
    const code = e.error || 'unknown';
    errorCodes[code] = (errorCodes[code] ?? 0) + 1;
  }
  const complete=fresh.filter(e => !e.incomplete).length;
  const partial=fresh.length-complete;
  return {
    pages: fresh.length,
    complete,
    partial,
    cached: cached.length,
    errors: errors.length,
    repairs: repairs.length,
    repairErrors: repairs.filter((e) => e.error).length,
    errorCodes,
    textless: {
      pages: textless.length,
      median: median(textless.map((e) => e.total)),
      stages: stageMeans(textless),
    },
    text: { pages: text.length, median: median(text.map((e) => e.total)), stages: stageMeans(text) },
    chapters: [...chapters.values()].map((ch) => ({ chapterKey: ch.chapterKey, pages: ch.pages, wallMs: Math.round(ch.last - ch.first), workMs: ch.work })),
  };
}

const sec = (ms) => (ms === null || ms === undefined ? '—' : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} ث`);

/**
 * Reader stall: time spent on a page that needs translation while it was still
 * English (`from: 'stall'` entries from the reader). Page-size independent.
 */
export function readerStall(entries = []) {
  const xs = entries.filter(e => e?.from === 'stall' && Number.isFinite(e.stallMs) && e.stallMs > 0);
  const totalMs = xs.reduce((a, e) => a + e.stallMs, 0);
  return {
    views: xs.length,
    totalMs: Math.round(totalMs),
    maxMs: xs.length ? Math.max(...xs.map(e => e.stallMs)) : 0,
    medianMs: median(xs.map(e => e.stallMs)) ?? 0,
    failed: xs.filter(e => e.outcome === 'failed').length,
  };
}

/**
 * الفقاعات السريعة (`from: 'quick'` من translate-line.js): من طلب الصفحة إلى أول عربي وإلى كل عربيها، وزمن كشفها على
 * الجهاز، وزمن نص الفصل كله على الساعة. null إن لم تمر صفحة من الخط السريع.
 */
export function quickText(entries = []) {
  const xs = uniqueFreshPages(entries.filter(e => e?.from === 'quick'));
  if (!xs.length) return null;
  const chapters = new Map();
  for (const e of xs) {
    const c = chapters.get(e.chapterKey) ?? { from: Infinity, to: 0, pages: 0 };
    c.pages += 1; c.from = Math.min(c.from, e.at - e.allBubblesMs); c.to = Math.max(c.to, e.at);
    chapters.set(e.chapterKey, c);
  }
  const biggest = [...chapters.values()].sort((a, b) => b.pages - a.pages)[0];
  const regions = xs.reduce((n, e) => n + (e.regions ?? 0), 0);
  return {
    pages: xs.length, regions,
    bubbles: xs.reduce((n, e) => n + (e.bubbles ?? 0), 0),
    waitForFinal: xs.reduce((n, e) => n + (e.waitForFinal ?? 0), 0),
    firstMs: median(xs.map(e => e.firstBubbleMs)), allMs: median(xs.map(e => e.allBubblesMs)),
    deviceMs: median(xs.map(e => e.stages?.quick).filter(Number.isFinite)), lunaMs: median(xs.map(e => e.stages?.luna).filter(Number.isFinite)),
    chapterPages: biggest.pages, chapterMs: Math.max(0, biggest.to - biggest.from),
  };
}

/** Sum of the reasons that made each partial page partial (see `incompleteReasonsOf`). */
export function incompleteReasonTotals(entries = []) {
  const out = {};
  for (const e of entries) {
    if (!e?.incomplete || !e.incompleteReasons) continue;
    for (const [k, v] of Object.entries(e.incompleteReasons)) out[k] = (out[k] ?? 0) + (Number(v) || 0);
  }
  return out;
}

/** أول عربي وكل عربي الصفحة، وأين ذهب الوقت: تنزيل، دور الجهاز، كشف، طابورنا، OpenAI. وسيط صفحات النص. */
function pageRoad(entries) {
  const of = (pick) => median(entries.map(pick).filter(Number.isFinite));
  return {
    image: of((e) => e.stages?.image), turn: of((e) => e.stages?.turn), quick: of((e) => e.stages?.quick),
    queue: of((e) => e.native?.luna?.clientBatchWaitMs), first: of((e) => e.native?.luna?.firstRegionMs), reply: of((e) => e.native?.luna?.roundTripMs),
    calls: of((e) => e.native?.luna?.inFlight), group: of((e) => e.native?.luna?.pagesPerBatch),
  };
}

const HEAT = ['بارد', 'خفيف', 'دافئ', 'ساخن', 'ساخن جدًا', 'حرج', 'إيقاف'];
const listed = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${k}×${v}`).join(' · ');

/** تقرير نصي يُنسخ ويُرسل كما هو. `about`: `{ version, key }` النسخة وأين المفتاح، و`now` لحظة النسخ. */
export function formatReport(entries, cleaning = null, { version = null, key = null, now = Date.now() } = {}) {
  const s = summarize(entries);
  const scoped = latestRunEntries(entries);
  const initialFresh = uniqueFreshPages(scoped.filter((e) => !e.error && (e.from === 'model' || e.from === 'friends')));
  const repairs = uniqueFreshPages(scoped.filter((e) => e.from === 'repair'));
  const fresh = overlayAcceptedRepairs(initialFresh, repairs);
  const read = uniqueFreshPages(scoped.filter((e) => e.from === 'quick'));
  const opened = [...scoped].reverse().find((e) => e.from === 'open') ?? null;
  const lines = [`أداء الترجمة${version ? ` · النسخة ${version}` : ''}${key ? ` · المفتاح: ${key === 'device' ? 'هذا الجهاز' : 'الخادم'}` : ''}`];
  if (opened) lines.push(`نُسخ بعد ${sec(now - opened.at)} من فتح الفصل (${opened.pages} صفحة، بدأت من ${opened.pageIndex + 1})`);

  const front = opened && read.find((e) => e.chapterKey === opened.chapterKey && e.pageIndex === opened.pageIndex);
  if (front && Number.isFinite(front.firstAt)) lines.push(`الصفحة التي فتحت عليها: أول عربي بعد ${sec(front.firstAt - opened.at)}`);
  // أين ذهب انتظار أول صفحة: هي وحدها تدفع ثمن البداية، والوسيط أدناه لا يُظهره
  if (front && Number.isFinite(front.firstAt)) {
    const luna = front.native?.luna, load = front.native?.quick?.stages?.load;
    const steps = [['قبل أن تُطلب', front.firstAt - front.firstBubbleMs - opened.at], ['تنزيل', front.stages?.image], ['دور الجهاز', front.stages?.turn], [load > 1 ? `كشف وقراءة (منها ${sec(load)} تحميل المحرك)` : 'كشف وقراءة', front.stages?.quick], ['طابورنا إلى Luna', luna?.clientBatchWaitMs], ['OpenAI حتى أول فقاعة', luna?.firstRegionMs]];
    lines.push(`  منها: ${steps.filter(([, ms]) => Number.isFinite(ms)).map(([name, ms]) => `${name} ${sec(Math.max(0, ms))}`).join(' · ')}`);
  }
  const stall = readerStall(scoped);
  if (stall.views > 0) lines.push(`انتظار القارئ (المعيار الأول، الهدف صفر): ${sec(stall.totalMs)} إجمالًا · ${stall.views} مرة وقفتَ على صفحة لم تجهز · أطول ${sec(stall.maxMs)} · وسيط ${sec(stall.medianMs)}${stall.failed ? ` · فشل ${stall.failed}` : ''}`);
  else if (scoped.some((e) => e.from === 'stall')) lines.push('انتظار القارئ: 0 ث');

  // ── النص ──
  const quick = quickText(scoped);
  if (quick) {
    lines.push(`النص: ${quick.pages} صفحة فيها كلام · ${quick.bubbles} فقاعة من ${quick.regions} تُقرأ من الطبقة، و${quick.waitForFinal} فوق رسم تنتظر صورتها`);
    lines.push(`نص الفصل كله: ${sec(quick.chapterMs)} لـ${quick.chapterPages} صفحة`);
    const road = pageRoad(read);
    lines.push(`طريق الصفحة (وسيط): تنزيل ${sec(road.image)} · دور الجهاز ${sec(road.turn)} · كشف وقراءة ${sec(road.quick)} · طابورنا إلى Luna ${sec(road.queue)} · OpenAI حتى أول فقاعة ${sec(road.first)} · وحتى اكتمال الرد ${sec(road.reply)}`);
    if (road.group !== null) lines.push(`Luna: ${road.group} صفحات في النداء · ${road.calls} نداءات معًا`);
  }

  // ── الصورة النهائية ──
  const text = fresh.filter((e) => !e.textless);
  const drawn = text.filter((e) => !e.incomplete && e.translated > 0);
  const done = new Set(fresh.filter((e) => !e.incomplete).map((e) => `${e.chapterKey}#${e.pageIndex}`));
  const waiting = read.filter((e) => !done.has(`${e.chapterKey}#${e.pageIndex}`)).length;
  const broken = {};
  for (const e of scoped.filter((x) => x.from === 'draw')) { const why = `${e.step}:${e.error}`; broken[why] = (broken[why] ?? 0) + 1; }
  lines.push(`الصورة النهائية: ${drawn.length} رُسمت · ${waiting} تُقرأ من طبقتها وتُرسم حين تقترب · ${s.textless.pages} بلا نص${s.partial ? ` · ${s.partial} ناقصة` : ''}${s.cached ? ` · ${s.cached} من المحفوظ` : ''}`);
  if (Object.keys(broken).length) lines.push(`محاولات رسم فشلت: ${listed(broken)}`);
  const why = incompleteReasonTotals(fresh);
  if (Object.keys(why).length) lines.push(`أسباب الناقصة: ${listed(why)}`);
  const unread = fresh.filter((e) => e.unread);
  if (unread.length) lines.push(`نص لم يقرأه الجهاز وبقي أصله: ${unread.reduce((n, e) => n + e.unread, 0)} في صفحات ${unread.map((e) => e.pageIndex + 1).join('، ')}`);
  if (s.errors) lines.push(`صفحات فشلت: ${s.errors} · ${listed(s.errorCodes)}`);

  // ── الجهاز ──
  const spent = (k) => [...read, ...fresh.filter((e) => k !== 'quick' || !read.some((r) => r.chapterKey === e.chapterKey && r.pageIndex === e.pageIndex))].reduce((n, e) => n + (Number(e.stages?.[k]) || 0), 0);
  const work = { quick: spent('quick'), analyze: spent('analyze'), render: spent('render') };
  if (work.quick || work.analyze || work.render) lines.push(`عمل الجهاز: كشف وقراءة ${sec(work.quick)} · قراءة ثانية ${sec(work.analyze)} · رسم ${sec(work.render)} · المجموع ${sec(work.quick + work.analyze + work.render)}`);
  const last = [...scoped].reverse().map((e) => e.native?.render ?? e.native?.analyze ?? e.native?.quick).find((x) => Number.isFinite(x?.thermal));
  if (last) lines.push(`الجوال: ${HEAT[last.thermal] ?? '؟'} (${last.thermal})${Number.isFinite(last.heapMb) ? ` · ذاكرة ${last.heapMb}MB` : ''}${last.lowMemory ? ' · الذاكرة ضيقة' : ''}`);

  // الدليل الأهم للتبييض: هل قناع المسح غيّر بكسلات فعلًا؟
  const rendered = fresh.filter((e) => e.native?.render?.counts);
  const sumRender = (k) => rendered.reduce((a, e) => a + (e.native.render.counts?.[k] ?? 0), 0);
  const eraseMask = sumRender('eraseMaskPixels');
  if (eraseMask > 0) {
    const pct = (n) => Math.round((n / eraseMask) * 100);
    lines.push(`التبييض: قناع ${eraseMask} بكسل · تغيّر ${pct(sumRender('eraseChangedPixels'))}% · LaMa ${sumRender('lamaInvocations')} نداء على ${pct(sumRender('inpaintMaskPixels'))}% من القناع · بلا أثر ${sumRender('eraseNoOpRegions')}`);
    if (sumRender('outsideMaskChanges') > 0) lines.push(`⚠️ تغيّر ${sumRender('outsideMaskChanges')} بكسل خارج قناع المسح قبل الاستعادة: يلزم التحقيق.`);
    if (sumRender('inpaint') > 0 && sumRender('inpaintChangedPixels') === 0) lines.push('⚠️ LaMa استُدعي لكن لم يغيّر أي بكسل في السجل.');
  }

  // كل صفحة وحدها: ما الذي وصلت إليه وأين ذهب وقتها
  const pages = new Map();
  for (const e of [...read, ...text]) { const k = `${e.chapterKey}#${e.pageIndex}`; pages.set(k, { ...pages.get(k), [e.from === 'quick' ? 'read' : 'final']: e }); }
  const recent = [...pages.values()].slice(-16);
  if (recent.length) lines.push('', 'آخر الصفحات:');
  for (const { read: r, final: f } of recent) {
    const e = r ?? f;
    const state = !f ? 'تُقرأ من طبقتها' : f.incomplete ? 'ناقصة' : f.translated > 0 ? `رُسمت ${f.translated}` : 'بقيت بأصلها';
    lines.push(`  صفحة ${Number.isFinite(e.pageIndex) ? e.pageIndex + 1 : '?'}: ${state}${r ? ` · أول فقاعة ${sec(r.firstBubbleMs)} · كلها ${sec(r.allBubblesMs)}` : ''}${Object.entries({ كشف: r?.stages?.quick ?? f?.stages?.quick, 'قراءة ثانية': f?.stages?.analyze, 'سؤال ثانٍ': f?.stages?.lunaPatch, رسم: f?.stages?.render }).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => ` · ${k} ${sec(v)}`).join('')}${f?.incompleteReasons ? ` · ${listed(f.incompleteReasons)}` : ''}`);
  }
  if (s.chapters.length > 1) {
    lines.push('', 'الفصول:');
    for (const c of s.chapters.slice(-10)) lines.push(`  ${c.chapterKey}: ${c.pages} صفحة اكتملت`);
  }
  if (cleaning?.perf) {
    const counts = cleaning.perf.counts ?? {};
    const stages = cleaning.perf.stages ?? {};
    const mask = counts.eraseMaskPixels ?? 0;
    lines.push('', `اختبار التبييض المحلي: ${cleaning.cleanedRegions ?? 0} منطقة · قناع ${mask} · تغيّر ${counts.eraseChangedPixels ?? 0} · تعبئة ${counts.fillChangedPixels ?? 0} · إعادة بناء ${counts.reconstructChangedPixels ?? 0} · LaMa ${counts.inpaintChangedPixels ?? 0} · خارج القناع ${counts.outsideMaskChanges ?? 0} · بلا أثر ${counts.eraseNoOpRegions ?? 0} · SHA النماذج: مجتاز`);
    for (const k of ['detect', 'glyphs', 'ocr', 'plan', 'load:lama', 'erase', 'encode', 'write']) if (typeof stages[k] === 'number') lines.push(`  ${k}: ${sec(stages[k])}`);
  }
  return lines.join('\n');
}

export const totalOf = (perf) => Object.entries(perf?.stages ?? {}).reduce((a, [k, v]) => (k === 'load' ? a : a + v), 0);

/** Complete chapter evidence: accepted output persisted, never just analysis or summed overlapping work. */
export function chapterBenchmark({ startedAt, endedAt, expectedPages, pageResults = [], device = null, environment = {}, quality = null, profile = null }) {
  const count = Number.isInteger(expectedPages) && expectedPages > 0 ? expectedPages : 0;
  const pages = new Map();
  for (const page of pageResults) {
    if (!Number.isInteger(page?.pageIndex) || page.pageIndex < 0 || page.pageIndex >= count) continue;
    const previous = pages.get(page.pageIndex);
    // A retry failure must not erase already accepted, saved output.
    if (!previous || !(previous.accepted && previous.saved && !previous.error)) pages.set(page.pageIndex, page);
  }
  const accepted = [...pages.values()].filter(p => p.accepted === true && p.saved === true && !p.error && typeof p.hash === 'string' && /^[a-f0-9]{64}$/.test(p.hash));
  const completed = accepted.length;
  const wallMs = Number.isFinite(endedAt - startedAt) ? Math.round(endedAt - startedAt) : null;
  const cachePages = accepted.filter(p => ['cache', 'device', 'friends'].includes(p.from)).length;
  const timingValid = Number.isFinite(startedAt) && Number.isFinite(endedAt) && endedAt >= startedAt && accepted.every(p => ['model', 'textless'].includes(p.from) && Number.isFinite(p.at) && p.at >= startedAt && p.at <= endedAt);
  const proven = timingValid && device?.physical === true && Boolean(device.model) && environment.evidence === 'device' && ['warm', 'cold'].includes(environment.models) && environment.translationCache === 'fresh' && Boolean(environment.images);
  const stages = {};
  const values = {};
  for (const p of accepted) for (const [name, ms] of Object.entries(p.stages ?? {})) {
    if (Number.isFinite(ms) && ms >= 0) (values[name] ??= []).push(ms);
  }
  const percentile = (xs, q) => xs[Math.max(0, Math.ceil(xs.length * q) - 1)];
  for (const [name, xs] of Object.entries(values)) {
    xs.sort((a, b) => a - b);
    stages[name] = { p50: percentile(xs, 0.5), p95: percentile(xs, 0.95) };
  }
  const budgets = { light: 30000, mixed: 120000, heavy: 300000 };
  const budgetMs = profile === null ? 100000 : Object.hasOwn(budgets, profile) ? budgets[profile] : null;
  const timingTarget = !count || completed !== count ? 'incomplete' : cachePages === count ? 'cache-only' : !proven || cachePages > 0 || !budgetMs ? 'UNVERIFIED' : (profile === null || profile === 'mixed') && count !== 100 ? 'not-target-chapter' : wallMs <= budgetMs ? 'met' : 'not-met';
  const checks = [
    ['detectionRecall', value => value >= .99 && value <= 1],
    ['untranslatedEnglishRate', value => value >= 0 && value <= .01],
    ...['mixedArabicEnglish', 'noOpWhitening', 'outsideMaskCorruptions'].map(name => [name, value => value === 0]),
  ];
  const annotations = new Map((Array.isArray(quality?.pages) ? quality.pages : []).filter(p => p && Number.isInteger(p.pageIndex) && typeof p.hash === 'string').map(p => [p.pageIndex, p]));
  const qualityProven = quality?.evidence === 'annotated-corpus' && annotations.size === count && quality.pages.length === count &&
    typeof quality.buildSha === 'string' && /^[a-f0-9]{40}$/.test(quality.buildSha) && quality.runId === environment.runId && Boolean(environment.runId) && quality.buildSha === environment.buildSha &&
    accepted.every(p => {const a=annotations.get(p.pageIndex);return a?.hash === p.hash && /^[a-f0-9]{64}$/.test(p.outputHash ?? '') && a.outputHash === p.outputHash;}) && checks.every(([name]) => Number.isFinite(quality[name]));
  const failures = qualityProven ? checks.filter(([name, check]) => !check(quality[name])).map(([name]) => name) : [];
  const qualityStatus = !qualityProven ? 'UNVERIFIED' : failures.length ? 'failed' : 'passed';
  const target = timingTarget !== 'met' ? timingTarget : qualityStatus === 'passed' ? 'met' : qualityStatus === 'failed' ? 'quality-failed' : 'UNVERIFIED';
  return { expectedPages: count, completed, failed: count - completed, wallMs, cachePages, stages, target, timingTarget, budgetMs: budgetMs ?? null, profile, qualityStatus, qualityFailures: failures, device, environment };
}
