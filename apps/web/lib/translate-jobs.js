/**
 * ترجمة الفصول مقدمًا: تختار مصدرًا إنجليزيًا ومن فصل إلى فصل، والجوال يترجم
 * في الخلفية وأنت تقرأ غيره. تفتح الفصل بعدها وهو جاهز بلا انتظار.
 *
 * الطابور محفوظ على الجهاز صفحةً صفحة: انقطع النت، أو قُتل التطبيق، أو أوقفته
 * بيدك، يكمل من الصفحة التي وقف عندها، بلا إعادة ترجمة ولا رصيد إضافي (كل
 * صفحة مترجمة محفوظة ببصمتها أصلًا، على الجهاز وفي الخادم للعائلة كلها).
 *
 * الترجمة نفسها طريق القارئ ذاته (`translate-line.js`)، فما يُجهَّز هنا يجده القارئ جاهزًا: عدة صفحات في الطريق معًا،
 * وصفحات القارئ تسبقها دائمًا. الصفحة منجزة حين يُحفظ عربيها ويغطي كل نصها؛ وما فيه نص فوق رسم يُرسم كاملًا. خدمة
 * أندرويد الأمامية تُبقي التطبيق حيًّا والشاشة مطفأة وتعرض التقدّم.
 */

import { pageLine } from './translate-line.js';
import { chapterBenchmark } from './translate-perf.js';
import { askedLang, isEnglishRow, isForeignRow } from './translate-learn.js';

const JOBS_KEY = 'vantara.translate.jobs';
const PACE_KEY = 'vantara.translate.pace';
/** صفحات في الطريق معًا (واحدة في الكشف، والباقي عند Luna في دفعات). الجهاز نفسه لا يعمل أكثر من صفحة. */
export const LINE_LOOKAHEAD = 18;
/** أخطاء لا تُحل بالانتظار: توقف الطابور وتنتظرك. */
export const BLOCKING = new Set(['translation_locked', 'models_missing', 'translation_not_configured', 'weekly_limit', 'monthly_budget', 'no_credit', 'member_budget', 'key_rejected', 'key_no_credit', 'key_unreadable', 'storage_failed']);
/** أخطاء عابرة: تُعاد بعد مهلة. */
const TRANSIENT = new Set(['offline', 'busy', 'upstream', 'unauthorized', 'http_0', 'http_401', 'http_502', 'http_503', 'too_long', 'bad_output', 'device_failed', 'image_fetch_failed', 'network_failed', 'timeout', 'native_bridge_failed']);
const MAX_PAGE_TRIES = 4;

// ─────────────────────────── النموذج (خالص) ───────────────────────────

/** مصادر العمل بلغة غير العربية، بفصولها. الإنجليزي أولًا: يُقرأ على الجهاز، فهو أسرع وأرخص. */
export function foreignSources(rows = []) {
  const bySource = new Map();
  for (const row of rows) {
    if (!isForeignRow(row) || !row.sourceId) continue;
    const n = Number(row.number);
    if (!Number.isFinite(n) || n < 0) continue;
    const s = bySource.get(row.sourceId) ?? { sourceId: row.sourceId, label: row.sourceLabel ?? row.label ?? row.sourceId, lang: row.lang, numbers: new Set() };
    s.numbers.add(n);
    bySource.set(row.sourceId, s);
  }
  return [...bySource.values()]
    .map((s) => {
      const numbers = [...s.numbers].sort((a, b) => a - b);
      return { sourceId: s.sourceId, label: s.label, lang: s.lang, count: numbers.length, min: numbers[0], max: numbers[numbers.length - 1] };
    })
    .sort((a, b) => isEnglishRow(b) - isEnglishRow(a) || b.count - a.count);
}

/** فصول مصدر بين رقمين (شاملًا)، مرتبة، بلا تكرار للرقم نفسه. */
export function pickChapters(rows = [], sourceId, from, to) {
  const lo = Math.min(Number(from), Number(to));
  const hi = Math.max(Number(from), Number(to));
  const byNumber = new Map();
  for (const row of rows) {
    if (row?.sourceId !== sourceId || !isForeignRow(row)) continue;
    const n = Number(row.number);
    if (!Number.isFinite(n) || n < lo || n > hi || byNumber.has(n)) continue;
    byNumber.set(n, row);
  }
  return [...byNumber.values()].sort((a, b) => a.number - b.number);
}

export function createJob({ ref, title, sourceId, sourceLabel, mode = 'quality', rows, keyOf, pageCounts = {}, now = Date.now() }) {
  return {
    id: `${ref}|${sourceId}|${now.toString(36)}`,
    ref,
    title: title ?? ref,
    sourceId,
    sourceLabel: sourceLabel ?? sourceId,
    mode: mode === 'fast' ? 'fast' : 'quality',
    chapters: rows.map((row) => {
      const key = keyOf(row);
      // ما يلزم لجلب الصفحات فقط: آلاف الفصول تُحفظ على الجهاز، ومعلومات العمل مكررة في كل صف
      return { key, number: row.number, row: { sourceId: row.sourceId, lang: row.lang, number: row.number, chapter: row.chapter }, pages: Number.isFinite(pageCounts[key]) ? pageCounts[key] : null, done: [], failed: [] };
    }),
    status: 'running',
    reason: null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * التقدّم: المترجَم فعلًا وحده. الصفحة الفاشلة ليست منجزة، والفصل المكتمل هو
 * الذي تُرجمت كل صفحاته؛ والفصل الذي لم تصل صفحاته لا يُحسب مكتملًا.
 */
export function progressOf(job) {
  let done = 0;
  let failed = 0;
  let total = 0;
  let chaptersDone = 0;
  let unknown = 0;
  let unreachable = 0;
  for (const c of job.chapters) {
    if (c.unreachable) {
      unreachable += 1;
      continue;
    }
    if (c.pages === null) {
      unknown += 1;
      continue;
    }
    total += c.pages;
    done += Math.min(c.pages, c.done.length);
    failed += c.failed.filter((i) => !c.done.includes(i)).length;
    if (c.pages > 0 && c.done.length >= c.pages) chaptersDone += 1;
  }
  return { done, failed, total, chaptersDone, chaptersTotal: job.chapters.length, unknown, unreachable, ratio: total ? done / total : 0 };
}

/** نص الانتهاء كما هو: كم فصلًا اكتمل فعلًا، وما لم يكتمل. */
export function finishedText(job) {
  const p = progressOf(job);
  const n = p.chaptersDone;
  const chapters = n === 1 ? 'فصل واحد' : n === 2 ? 'فصلين' : `${n} فصول`;
  if (!p.failed && !p.unreachable) return `تمت ترجمة ${chapters}. افتحها وتقرأ على طول.`;
  const parts = [`اكتمل ${chapters} من ${p.chaptersTotal}`];
  if (p.failed) parts.push(`${p.failed} صفحة لم تُترجم (يعيدها القارئ حين تصلها)`);
  if (p.unreachable) parts.push(`${p.unreachable === 1 ? 'فصل' : `${p.unreachable} فصول`} لم تصل صفحاته`);
  return parts.join('، ') + '.';
}

/** العمل التالي: فصل بلا عدد صفحات بعد، أو أول صفحة لم تُنجز في أول فصل ناقص. */
export function nextWork(job, busy = new Set()) {
  for (let c = 0; c < job.chapters.length; c++) {
    const ch = job.chapters[c];
    if (ch.unreachable) continue;
    if (ch.pages === null) return { chapter: c, page: null };
    if (ch.done.length + ch.failed.length >= ch.pages) continue; // فصل منتهٍ: لا تُفتَّش صفحاته في كل دورة
    for (let p = 0; p < ch.pages; p++) {
      if (ch.done.includes(p) || ch.failed.includes(p) || busy.has(`${c}:${p}`)) continue;
      return { chapter: c, page: p };
    }
  }
  return null;
}

export const isFinished = (job) => nextWork(job) === null;

/** الوقت المتوقع بالدقائق من سرعتك الفعلية، أو null قبل أن نعرفها. */
export function estimateMinutes(pages, msPerPage) {
  if (!(msPerPage > 0) || !(pages > 0)) return null;
  return Math.max(1, Math.round((pages * msPerPage) / 60000));
}

// ─────────────────────────── الحفظ ───────────────────────────

/**
 * على القرص: الفصل المكتمل رقم وعدد صفحات لا قائمة صفحاته، وقياس آخر الفصول وحدها. و«آخر تقدّم» مفتاح صغير وحده
 * (`PROGRESS_KEY`)، فطابور بآلاف الفصول لا يُكتب كاملًا كل ثانيتين على خيط الواجهة.
 */
const PROGRESS_KEY = `${JOBS_KEY}.progress`;
const REFS_KEY = `${JOBS_KEY}.refs`;
const isWhole = (ch) => ch.pages > 0 && ch.done.length >= ch.pages;
const packChapter = (ch, measured) => {
  const { done, failed, row, pageResults, benchmark, startedAt, ...rest } = ch;
  if (isWhole(ch)) return { ...rest, whole: 1, ...(measured && benchmark ? { benchmark } : {}) };
  return { ...rest, row, done, failed, ...(startedAt ? { startedAt } : {}), ...(pageResults ? { pageResults } : {}) };
};
const unpackChapter = ({ whole, ...ch }) => (whole ? { ...ch, done: Array.from({ length: ch.pages }, (_, i) => i), failed: [] } : { ...ch, done: ch.done ?? [], failed: ch.failed ?? [] });
const packJob = (job) => {
  const last = new Set(job.chapters.filter(isWhole).slice(-5));
  return { ...job, chapters: job.chapters.map((ch) => packChapter(ch, last.has(ch))) };
};

export function readJobs(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(JOBS_KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    const jobs = list.map((job) => ({ ...job, chapters: (job.chapters ?? []).map(unpackChapter) }));
    const progress = JSON.parse(storage?.getItem(PROGRESS_KEY) ?? 'null');
    const job = progress && jobs.find((j) => j.id === progress.id);
    if (job && progress.at >= (job.updatedAt ?? 0)) {
      job.updatedAt = progress.at;
      for (const [i, ch] of progress.chapters) if (job.chapters[i]) job.chapters[i] = { row: job.chapters[i].row, ...unpackChapter(ch) };
    }
    return jobs;
  } catch {
    return [];
  }
}

/** يرجع false إن لم يتسع التخزين: الطابور يعمل في الذاكرة، وما تُرجم محفوظ ببصمته أصلًا. */
export function writeJobs(jobs, storage = globalThis.localStorage) {
  try {
    storage?.setItem(JOBS_KEY, JSON.stringify(jobs.map(packJob)));
    storage?.setItem(PROGRESS_KEY, 'null');
    storage?.setItem(REFS_KEY, JSON.stringify([...new Set(jobs.map((j) => j.ref))]));
    return true;
  } catch {
    return false;
  }
}

/** لهذا العمل فصول مجهّزة أو تُجهَّز؟ يُسأل كثيرًا (كل صفحة في القارئ)، فلا يُقرأ الطابور كله. */
export function hasJob(ref, storage = globalThis.localStorage) {
  try {
    const refs = JSON.parse(storage?.getItem(REFS_KEY) ?? 'null');
    return Array.isArray(refs) ? refs.includes(ref) : readJobs(storage).some((j) => j.ref === ref);
  } catch {
    return false;
  }
}

export function readPace(storage = globalThis.localStorage) {
  try {
    return JSON.parse(storage?.getItem(PACE_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** متوسط متحرك لزمن الصفحة لكل وضع: التقدير يتعلّم من جوالك أنت. */
export function recordPace(mode, ms, storage = globalThis.localStorage) {
  if (!(ms > 0)) return;
  const pace = readPace(storage);
  const prev = pace[mode];
  pace[mode] = prev > 0 ? Math.round(prev * 0.8 + ms * 0.2) : Math.round(ms);
  try {
    storage?.setItem(PACE_KEY, JSON.stringify(pace));
  } catch {
    // تقدير لا حقيقة
  }
}

// ─────────────────────────── المشغّل ───────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** الجهاز بلا شبكة الآن. الانتظار هنا لا يُحسب محاولة: ليلة بلا نت كانت تعلّم الصفحات فاشلة واحدة بعد أخرى وتنهي الطابور بنقص. */
const offline = () => globalThis.navigator?.onLine === false;

/**
 * `deps`: `{ sync, engine, keyOf, line?, native: { jobProgress, jobFinished, jobStop }, storage?, now? }`
 * يُنشأ مرة في القشرة. `subscribe(fn)` يُخبر الواجهة بكل تغيير.
 */
export function createJobRunner(deps) {
  const { sync, engine, native } = deps;
  const line = () => deps.line ?? pageLine();
  const storage = deps.storage ?? globalThis.localStorage;
  const now = deps.now ?? (() => Date.now());
  let jobs = readJobs(storage);
  let running = false;
  // القشرة دُمّرت (تبديل حساب): قشرة جديدة تكمل الطابور نفسه من التخزين، فلا يترجم اثنان الصفحات نفسها ولا يكتب القديم فوق الجديد
  let disposed = false;
  const listeners = new Set();
  /** صفحات الفصول الجارية. الفصل المكتمل يخرج. */
  const pageLists = new Map();
  const tries = new Map();

  // TJ1: الطابور كله (بصفوف فصوله) كان يُكتب في localStorage بعد كل صفحة. الواجهة تُبلَّغ فورًا كما هي، والحفظ مرة
  // كل ثانيتين على الأكثر ما دامت ترجمة تعمل، وفورًا حين لا يعمل شيء (اكتمل، توقف، أُلغي). إغلاق مفاجئ يُفقد ثانيتين
  // من التقدم فقط، والصفحات المترجمة نفسها محفوظة ببصمتها فلا تُعاد ترجمتها.
  const SAVE_EVERY_MS = 2_000;
  let lastWrite = -Infinity;
  let writeTimer = null;
  const writeNow = () => { clearTimeout(writeTimer); writeTimer = null; lastWrite = now(); writeJobs(jobs, storage); };
  /** ما تغيّر منذ آخر كتابة كاملة: فصول العمل الجاري وحدها. تكاثرت (أو تغيّر عمل آخر) = كتابة كاملة. */
  const touched = new Set();
  let touchedJob = null;
  let whole = true;
  const MAX_TOUCHED = 25;
  const flush = () => {
    if (whole || touched.size > MAX_TOUCHED || !touchedJob) { writeNow(); touched.clear(); whole = false; return; }
    clearTimeout(writeTimer); writeTimer = null; lastWrite = now();
    const { id, chapters } = touchedJob;
    try { storage?.setItem(PROGRESS_KEY, JSON.stringify({ id, at: Math.max(now(), touchedJob.updatedAt ?? 0), chapters: [...touched].map((i) => { const { row, ...ch } = packChapter(chapters[i], false); return [i, ch]; }) })); } catch { whole = true; }
  };
  /** `page`: تقدّم صفحة في عمل جارٍ. غيره (إضافة، إيقاف، اكتمال) يُكتب كاملًا وفورًا. */
  const save = (page = null) => {
    if (disposed) return;
    if (page) {
      if (touchedJob !== page.job) { if (touched.size) whole = true; touchedJob = page.job; }
      touched.add(page.chapter);
    } else whole = true;
    if (!jobs.some((j) => j.status === 'running') || now() - lastWrite >= SAVE_EVERY_MS) flush();
    else writeTimer ??= setTimeout(flush, Math.max(0, SAVE_EVERY_MS - (now() - lastWrite)));
    for (const fn of listeners) fn(jobs);
  };
  const onPageHide = () => { if (writeTimer) flush(); };
  globalThis.addEventListener?.('pagehide', onPageHide);
  const find = (id) => jobs.find((j) => j.id === id);
  const live = (job) => !disposed && job.status === 'running';
  const active = () => jobs.find(live);

  function notify(job) {
    const p = progressOf(job);
    const ch = job.chapters.find((c) => !c.unreachable && (c.pages === null || c.done.length + c.failed.length < c.pages));
    const text = p.total
      ? `${ch ? `فصل ${ch.number} · ` : ''}${p.done}/${p.total} صفحة${p.unknown ? ' (نحسب الباقي)' : ''}`
      : 'نجهّز الفصول…';
    void native.jobProgress({ title: `ترجمة ${job.title}`, text, done: p.done, total: p.total });
  }

  async function pagesOf(job, c) {
    const ch = job.chapters[c];
    // القائمة المخزّنة يشترك فيها كل عمل يترجم الفصل نفسه، لكن عدد الصفحات يُسجَّل لفصل هذا العمل في الحالين.
    // كان الكاش يرجع قبل تسجيله، فيبقى ch.pages = null ويطلب العامل «عدد الصفحات» إلى الأبد بلا انتظار حقيقي:
    // حلقة microtask تجمّد خيط JavaScript (والـWebView كله) عند إضافة عمل ثانٍ لفصل في عمل سابق.
    let list = pageLists.get(ch.key);
    if (!list) {
      list = await engine.pages(ch.row.sourceId, ch.row.chapter);
      if (!list?.length) throw new Error('empty');
      pageLists.set(ch.key, list);
    }
    if (ch.pages !== list.length) {
      ch.pages = list.length;
      ch.done = ch.done.filter((i) => i < list.length);
      ch.failed = ch.failed.filter((i) => i < list.length);
      save({ job, chapter: c });
    }
    return list;
  }

  /** صفحات في الخط الآن وكيف تُنهى: إيقاف العمل يخرجها من الخط ويحرر من ينتظرها. */
  const inLine = new Map();
  let lastDoneAt = 0;
  function throughLine(job, ch, p, image, meta) {
    const key = `job:${job.id}:${ch.key}:${p}`;
    return new Promise((resolve) => {
      const finish = (result) => { inLine.delete(key); resolve(result); };
      inLine.set(key, { job, finish });
      line().add({
        key, chapterKey: ch.key, index: p, meta, sync, via: 'job',
        load: async () => (await image()).src,
        on: {
          final: (r) => finish(r),
          text: (state) => finish({ hash: state.hash, from: 'model', saved: true, incomplete: !state.ready }),
          bubbles: (state) => { if (state.saved && state.ready) finish({ hash: state.hash, from: 'device', saved: true }); },
          fail: (code) => finish({ error: code }),
        },
      });
    });
  }
  function clearLine() {
    for (const [key, { job, finish }] of [...inLine]) if (!live(job)) { line().drop((k) => k === key); finish({ error: 'paused' }); }
  }

  /** صفحة واحدة. يرجع رمز خطأ حاجز إن وُجد، وإلا null. */
  async function translateOne(job, c, p) {
    const ch = job.chapters[c];
    const started = now();
    ch.startedAt ??= started;
    const list = await pagesOf(job, c);
    const meta={seriesRef:job.ref,seriesTitle:job.title,sourceId:ch.row.sourceId,chapterKey:ch.key,
      chapterNumber:Number.isFinite(ch.number) && ch.number>=0?ch.number:null,pageIndex:p,pageCount:list.length,edition:ch.row.chapter?.url ? String(ch.row.chapter.url) : null,sourceLang:askedLang(ch.row.lang),...(job.mode==='fast'?{speed:'fast'}:{})};
    let picture = null;
    const image = () => (picture ??= engine.pageImage(ch.row.sourceId, list[p]).catch((error) => { picture = null; throw error; }));
    const result = await throughLine(job, ch, p, image, meta);
    if (result?.error) return result.error;
    if (!result || result.incomplete) return 'incomplete';
    if (result.saved === false) return 'storage_failed';
    ch.pageResults ??= {};
    ch.pageResults[p] = { pageIndex: p, hash: result.hash ?? '', accepted: true, saved: true, from: result.from, at: now(), stages: result.stages ?? {} };
    ch.benchmark = chapterBenchmark({ startedAt: ch.startedAt, endedAt: now(), expectedPages: ch.pages, pageResults: Object.values(ch.pageResults), device: deps.device, environment: deps.environment });
    if (!ch.done.includes(p)) ch.done.push(p);
    // اكتمل الفصل: خلاصته (benchmark) تكفي. سجل كل صفحة كان يبقى في localStorage مع الطابور إلى أن تُزيله بيدك
    if (ch.done.length >= ch.pages) { delete ch.pageResults; pageLists.delete(ch.key); }
    // عدة صفحات في الطريق معًا: سرعتك الفعلية هي ما بين اكتمال صفحة والتي بعدها، لا عمر الصفحة كله
    if (result.from !== 'device') recordPace(job.mode, now() - Math.max(started, lastDoneAt), storage);
    lastDoneAt = now();
    return null;
  }

  async function loop() {
    if (running) return;
    running = true;
    try {
      for (let job = active(); job; job = active()) {
        notify(job);
        const busy = new Set();
        let blocked = null;
        let transient = false;
        let listing = Promise.resolve(); // قائمة صفحات الفصل التالي: تصل فيبدأ الجميع، لا بعد مهلة
        const worker = async () => {
          for (let turn = 1; live(job) && !blocked; turn += 1) {
            if (turn % 50 === 0) await sleep(0); // دورات بلا انتظار حقيقي لا تحبس الخيط عن اللمس والرجوع
            if (offline()) { await sleep(20_000); continue; }
            const next = nextWork(job, busy);
            if (!next) return;
            // عدد الصفحات أولًا (عامل واحد يكفي؛ الباقون ينتظرون دورهم)
            if (next.page === null) {
              const tag = `${next.chapter}:list`;
              if (busy.has(tag)) {
                await Promise.race([listing, sleep(300)]);
                continue;
              }
              busy.add(tag);
              try {
                await (listing = pagesOf(job, next.chapter).then(() => {}));
              } catch {
                if (offline()) continue;
                // فصل لا تصل صفحاته: يُعدّ منجزًا فاشلًا بدل أن يعلق الطابور
                const ch = job.chapters[next.chapter];
                const n = (tries.get(ch.key) ?? 0) + 1;
                tries.set(ch.key, n);
                if (n >= MAX_PAGE_TRIES) {
                  // لا يُحسب مكتملًا: يُذكر في نص الانتهاء
                  ch.unreachable = true;
                  save();
                } else {
                  transient = true;
                  return;
                }
              } finally {
                busy.delete(tag);
              }
              continue;
            }
            const tag = `${next.chapter}:${next.page}`;
            busy.add(tag);
            let code = null;
            try {
              code = await translateOne(job, next.chapter, next.page);
            } catch {
              code = 'offline';
            }
            busy.delete(tag);
            if(disposed || (code==='paused' && job.status!=='running')) return;
            if (!code) {
              job.updatedAt = now();
              save({ job, chapter: next.chapter });
              notify(job);
              continue;
            }
            if (BLOCKING.has(code)) {
              blocked = code;
              return;
            }
            if (offline()) continue; // انقطع أثناء الصفحة: تُعاد هي نفسها حين يعود
            const n = (tries.get(tag + job.id) ?? 0) + 1;
            tries.set(tag + job.id, n);
            if (TRANSIENT.has(code) && n < MAX_PAGE_TRIES) {
              transient = true;
              return;
            }
            // صفحة ترفضها Luna أو يتعذّر رسمها: تُتخطى، والقارئ يحاولها حين تصلها
            job.chapters[next.chapter].failed.push(next.page);
            save();
          }
        };
        await Promise.all(Array.from({ length: LINE_LOOKAHEAD }, worker));
        await sleep(0);
        if (disposed) return;

        if (blocked) {
          job.status = 'paused';
          job.reason = blocked;
          save();
          // JS1: عمل آخر في الطابور = الخدمة الأمامية تبقى؛ إيقافها ثم بدؤها من الخلفية يُسقط التطبيق على Android 12+
          void native.jobFinished({ title: `توقفت ترجمة ${job.title}`, text: BLOCK_TEXT[blocked] ?? 'افتح التطبيق لتكمل', keepRunning: Boolean(active()) });
          continue;
        }
        if (job.status !== 'running') continue;
        if (isFinished(job)) {
          // الصفحات الفاشلة تُحاول مرة أخيرة قبل الإعلان (عطل عابر طال)
          if (!job.retriedFailed && job.chapters.some((c) => c.failed.length)) {
            job.retriedFailed = true;
            for (const c of job.chapters) c.failed = [];
            for (const key of [...tries.keys()]) if (key.endsWith(job.id)) tries.delete(key);
            save();
            continue;
          }
          job.status = 'done';
          job.reason = null;
          save();
          const p = progressOf(job);
          const complete = !p.failed && !p.unreachable;
          void native.jobFinished({ title: complete ? `جاهزة للقراءة: ${job.title}` : `انتهت ترجمة ${job.title} بنقص`, text: finishedText(job), keepRunning: Boolean(active()) });
          continue;
        }
        if (transient) await sleep(20_000);
      }
    } finally {
      running = false;
      if (!disposed && !active()) void native.jobStop();
    }
  }

  return {
    jobs: () => jobs,
    forWork: (ref) => jobs.filter((j) => j.ref === ref && j.status !== 'canceled'),
    /** القشرة تُدمَّر: ما ينتظر يُحفظ الآن، والحلقة تقف بعد صفحتها (محفوظة ببصمتها)، والمستمعون يُفكّون. */
    dispose() {
      if (disposed) return;
      onPageHide();
      const working = Boolean(active());
      disposed = true;
      clearLine();
      if (working) void native.jobStop();
      listeners.clear();
      globalThis.removeEventListener?.('pagehide', onPageHide);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    add(job) {
      jobs = [...jobs.filter((j) => j.status !== 'canceled'), job];
      save();
      void loop();
      return job;
    },
    pause(id) {
      const job = find(id);
      if (!job || job.status !== 'running') return;
      job.status = 'paused';
      job.reason = null;
      clearLine();
      save();
      if (!active()) void native.jobStop();
    },
    resume(id) {
      const job = find(id);
      if (!job || job.status === 'done') return;
      job.status = 'running';
      job.reason = null;
      save();
      void loop();
    },
    cancel(id) {
      const job = find(id);
      if (job) job.status = 'canceled';
      jobs = jobs.filter((j) => j.id !== id);
      clearLine();
      save();
      if (!active()) void native.jobStop();
    },
    /** بعد فتح التطبيق: ما كان شغّالًا يكمل من حيث وقف. */
    resumeAll() {
      jobs = readJobs(storage);
      if (active()) void loop();
    },
    clearFinished() {
      jobs = jobs.filter((j) => j.status !== 'done');
      save();
    },
  };
}

export const BLOCK_TEXT = {
  storage_failed: 'تعذر حفظ الصفحات على الجهاز. أفرغ مساحة ثم استأنف من نفس الصفحة.',
  models_missing: 'ملفات الترجمة غير محمّلة. حمّلها من الإعدادات ← الترجمة',
  translation_locked: 'لم يفتح لك مالك الخادم الترجمة',
  translation_not_configured: 'لا مفتاح ترجمة. ضعه من الإعدادات، قسم الترجمة، ثم استأنف',
  member_budget: 'وصلت إلى سقفك لهذا الشهر على هذا الخادم. تُكمل أول الشهر القادم من الصفحة نفسها',
  key_rejected: 'مفتاح الترجمة منتهٍ أو مرفوض عند OpenAI. استبدله من الإعدادات ثم استأنف من نفس الصفحة',
  key_no_credit: 'رصيد مفتاح الترجمة منتهٍ. اشحنه ثم استأنف من نفس الصفحة',
  key_unreadable: 'مفتاح الترجمة يحتاج إعادة إدخال من الإعدادات',
  weekly_limit: 'انتهت حصة الترجمة لهذا الأسبوع. تتجدد الخميس ٥ عصرًا، ويكمل من الصفحة نفسها',
  monthly_budget: 'وصلت الترجمة إلى سقف الشهر. تُكمل أول الشهر القادم من الصفحة نفسها',
  no_credit: 'انتهى رصيد الترجمة',
};
