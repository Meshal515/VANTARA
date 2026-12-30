/** Bounded metadata/thumbnail queue; decoded page images stay in the native pipeline. */
export const MAX_TEXT_BATCH_WAIT_MS = 40;
export const DEFAULT_TEXT_BATCH_LIMITS = Object.freeze({
  maxPages: 6,
  maxRegions: 48,
  maxSourceChars: 7_000,
  maxSourceTokens: 2_600,
  maxPayloadBytes: 5_900_000,
});

const finite = (value, fallback) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;

export function estimateSourceTokens(page) {
  let ascii = 0;
  let nonAscii = 0;
  for (const region of page?.regions ?? []) {
    const source = typeof region?.source === 'string' ? region.source : '';
    for (const char of source) {
      if ((char.codePointAt(0) ?? 0) <= 0x7f) ascii += 1;
      else nonAscii += 1;
    }
  }
  // Conservative enough for admission: English averages ~4 chars/token while
  // CJK can approach one token per visible character.
  return Math.max(0, Math.ceil(ascii / 4 + nonAscii * 1.25));
}

function pageBudget(page) {
  const regions = Array.isArray(page?.regions) ? page.regions.length : 0;
  const sourceChars = (page?.regions ?? []).reduce((sum, region) => sum + (typeof region?.source === 'string' ? region.source.length : 0), 0);
  return {
    pages: 1,
    regions,
    sourceChars,
    sourceTokens: estimateSourceTokens(page),
    payloadBytes: JSON.stringify(page).length,
  };
}

const addBudget = (a, b) => ({
  pages: a.pages + b.pages,
  regions: a.regions + b.regions,
  sourceChars: a.sourceChars + b.sourceChars,
  sourceTokens: a.sourceTokens + b.sourceTokens,
  payloadBytes: a.payloadBytes + b.payloadBytes,
});

const exceeds = (budget, limits) =>
  budget.pages > limits.maxPages ||
  budget.regions > limits.maxRegions ||
  budget.sourceChars > limits.maxSourceChars ||
  budget.sourceTokens > limits.maxSourceTokens ||
  budget.payloadBytes > limits.maxPayloadBytes;

const reaches = (budget, limits) =>
  budget.pages >= limits.maxPages ||
  budget.regions >= limits.maxRegions ||
  budget.sourceChars >= limits.maxSourceChars ||
  budget.sourceTokens >= limits.maxSourceTokens ||
  budget.payloadBytes >= limits.maxPayloadBytes;

/**
 * Luna scheduler rules:
 * - visible page: direct, zero assembly window;
 * - ahead pages: short bounded assembly window;
 * - a batch dispatches as soon as any page/region/source-char/token/payload limit
 *   is reached (or adding the next compatible page would cross one);
 * - arrival of newer work never restarts the oldest page's deadline.
 */
/**
 * v3 chapter chunking: an ahead page may wait up to `chunkWaitMs` (instead of the
 * 40ms window) while `expectMore(page)` reports more pages of the same chapter
 * still inside native analysis. One provider call then carries several pages,
 * amortising the fixed prompt/latency cost that dominates Luna (≈11s for 22
 * tokens on device). Visible pages never wait; when the hint drops to zero the
 * batch leaves on the next pump (`poke`).
 */
export const MAX_CHUNK_WAIT_MS = 4000;
/** صفحات بلا صورة خفيفة: فصل كامل ينتظر دوره هنا بدل أن يُردّ «مشغول». */
const MAX_PENDING = 24;
const MAX_PENDING_TEXT = 400;
/** بث صامت هذه المدة = خط ميت. أطول من انتظار الخادم صفحة يترجمها غيره (25 ث). */
export const STREAM_IDLE_MS = 45_000;

/** يقرأ NDJSON من الخادم (العقد 1) ويبلّغ عن كل حدث. سطر تالف يُتجاهل، والصمت الطويل يرمي. */
export async function readTranslationEvents(response, onEvent, { idleMs = STREAM_IDLE_MS } = {}) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const line = text => {
    if (!text.trim()) return;
    let event = null;
    try { event = JSON.parse(text); } catch { return; }
    onEvent(event);
  };
  for (;;) {
    let timer;
    const idle = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('stream_idle')), idleMs); });
    let step;
    try { step = await Promise.race([reader.read(), idle]); }
    catch (error) { void reader.cancel().catch(() => {}); throw error; }
    finally { clearTimeout(timer); }
    if (step.done) break;
    buffer += decoder.decode(step.value, { stream: true });
    let from = 0;
    for (let nl = buffer.indexOf('\n'); nl >= 0; nl = buffer.indexOf('\n', from)) { line(buffer.slice(from, nl)); from = nl + 1; }
    buffer = buffer.slice(from);
  }
  line(buffer);
}

export function createTextBatcher(request, {
  waitMs = 40,
  maxInFlight = 2,
  adaptive = false,
  limits: configuredLimits = {},
  chunkWaitMs = 0,
  expectMore = null,
  streamRequest = null,
  thumbnailOf = null,
  idleMs = STREAM_IDLE_MS,
  startInFlight = 6,
} = {}) {
  const limits = {
    maxPages: finite(configuredLimits.maxPages, DEFAULT_TEXT_BATCH_LIMITS.maxPages),
    maxRegions: finite(configuredLimits.maxRegions, DEFAULT_TEXT_BATCH_LIMITS.maxRegions),
    maxSourceChars: finite(configuredLimits.maxSourceChars, DEFAULT_TEXT_BATCH_LIMITS.maxSourceChars),
    maxSourceTokens: finite(configuredLimits.maxSourceTokens, DEFAULT_TEXT_BATCH_LIMITS.maxSourceTokens),
    maxPayloadBytes: finite(configuredLimits.maxPayloadBytes, DEFAULT_TEXT_BATCH_LIMITS.maxPayloadBytes),
  };
  const assemblyMs = Math.max(0, Math.min(MAX_TEXT_BATCH_WAIT_MS, Number(waitMs) || 0));
  const chunkMs = Math.max(0, Math.min(MAX_CHUNK_WAIT_MS, Number(chunkWaitMs) || 0));
  const expecting = page => {
    if (!chunkMs || typeof expectMore !== 'function') return 0;
    try { return Math.max(0, Number(expectMore(page)) || 0); } catch { return 0; }
  };
  const deadlineOf = entry => entry.soon ? assemblyMs : entry.background ? MAX_CHUNK_WAIT_MS : expecting(entry.page) > 0 ? Math.max(assemblyMs, chunkMs) : assemblyMs;
  const pending = [];
  let active = 0;
  let directActive = 0;
  let timer = null;
  // البث نصٌّ خفيف وحد المزوّد 5000 نداء في الدقيقة (أدنى طبقة): يبدأ بستة، ويتراجع للنصف مع أول 429
  let window = adaptive ? Math.min(streamRequest ? startInFlight : 3, maxInFlight) : maxInFlight;
  let cooldownUntil = 0, good = 0, throttles = 0;

  const abortError = () => Object.assign(new Error('Translation cancelled'), { name: 'AbortError' });
  const SOURCE_LANGS = new Set(['en','ja','ko','zh','auto']);
  const semanticLang = page => SOURCE_LANGS.has(page?.sourceLang) ? page.sourceLang : 'auto';
  const semanticMode = page => page?.speed === 'fast' ? 'fast' : 'quality';
  // قراءة ثانية لا تركب مع سؤال أول: لا محرّر لها، فلا تنتظر محرّر غيرها
  const identity = page => JSON.stringify([page.seriesRef, page.chapterKey, semanticLang(page), semanticMode(page), page.regions?.some(r => r.reread) ?? false]);
  const finish = (entry, result, error = null) => {
    entry.signal?.removeEventListener('abort', entry.abort);
    if (entry.cancelled) return;
    if (error) entry.reject(error); else entry.resolve(result);
  };
  const serverPerfOf = result => result?.body?.perf && typeof result.body.perf === 'object' ? result.body.perf : {};
  const withLunaPerf = (entry, result, {
    dispatchedAt,
    requestRoundTripMs,
    budget,
    inFlight,
    pagesPerBatch = budget.pages,
  }) => {
    const server = serverPerfOf(result);
    const serverBatchWaitMs = Math.max(0, Number(server.batchWaitMs) || 0);
    const providerNetworkMs = Math.max(0, Number(server.providerNetworkMs) || 0);
    const clientBatchWaitMs = Math.max(0, dispatchedAt - entry.queuedAt);
    const batchWaitMs = clientBatchWaitMs + serverBatchWaitMs;
    // Additive decomposition: batchWait + request + provider/network equals the
    // observed language wall. request here is client<->worker + worker overhead.
    const requestMs = Math.max(0, requestRoundTripMs - serverBatchWaitMs - providerNetworkMs);
    return {
      ...result,
      lunaPerf: {
        batchWaitMs: Math.round(batchWaitMs),
        clientBatchWaitMs: Math.round(clientBatchWaitMs),
        serverBatchWaitMs: Math.round(serverBatchWaitMs),
        requestMs: Math.round(requestMs),
        roundTripMs: Math.round(Math.max(0, requestRoundTripMs)),
        providerNetworkMs: Math.round(providerNetworkMs),
        pagesPerBatch,
        regionsPerBatch: budget.regions,
        charsPerBatch: budget.sourceChars,
        tokensPerBatch: budget.sourceTokens,
        payloadBytesPerBatch: budget.payloadBytes,
        inFlight,
      },
    };
  };

  const observeResult = (result, roundTripMs) => {
    if (!adaptive) return;
    if (result?.status === 429 || result?.body?.pages?.some(p => p.status === 429)) {
      window = Math.max(1, Math.floor(window / 2));
      good = 0;
      throttles++;
      cooldownUntil = Date.now() + Math.min(30000, Math.max(1000, Number(result?.body?.retryAfterMs) || 1000 * 2 ** Math.min(4, throttles - 1)));
    } else if (result?.status === 200 && roundTripMs < 15000 && ++good >= 3) {
      window = Math.min(maxInFlight, window + 1);
      good = 0;
      throttles = 0;
    }
  };

  async function direct(entry, budget, inFlight, dispatchedAt = Date.now()) {
    const began = Date.now();
    try {
      const result = await request('/v1/translate/text', entry.page);
      const roundTripMs = Date.now() - began;
      observeResult(result, roundTripMs);
      finish(entry, withLunaPerf(entry, result, {
        dispatchedAt,
        requestRoundTripMs: roundTripMs,
        budget,
        inFlight,
        pagesPerBatch: 1,
      }));
    } catch (error) {
      finish(entry, null, error);
    }
  }

  // ───────── البث ─────────
  // صفحة واحدة = رحلة واحدة مهما طلبها من طلب (القارئ والفصل معًا): كل طالب يُعاد له ما وصل ثم يكمل.
  const flights = new Map();
  const heard = new Map();
  const flightKey = page => `${page.pageHash}|${semanticMode(page)}`;
  const rereadOf = page => page.regions?.find(r => r.reread)?.reread ?? null;
  const idsOf = page => (page.regions ?? []).map(r => r.id);

  /** آخر سطور الصفحتين السابقتين بلغتهما الأصلية: دفعات متوازية لا ترى ترجمة ما قبلها، فترى نصه. */
  function linesBefore(page) {
    const chapter = heard.get(page.chapterKey);
    return [2, 1].flatMap(n => chapter?.get(page.pageIndex - n) ?? []).slice(-8);
  }
  function remember(page) {
    if (!page.chapterKey) return;
    if (!heard.has(page.chapterKey)) {
      heard.set(page.chapterKey, new Map());
      if (heard.size > 6) heard.delete(heard.keys().next().value);
    }
    heard.get(page.chapterKey).set(page.pageIndex, (page.regions ?? []).map(r => String(r.source ?? '').slice(0, 300)).filter(Boolean).slice(-5));
  }

  function subscribe(flight, { signal, onRegion }) {
    return new Promise((resolve, reject) => {
      const sub = { resolve, onRegion };
      flight.subs.add(sub);
      for (const region of flight.regions.values()) onRegion?.(region);
      // الإلغاء لما لم يُرسل بعد فقط: ما أُرسل مدفوع، فيكتمل وعده ويُحفظ
      signal?.addEventListener('abort', () => {
        if (flight.sent || !flight.subs.delete(sub)) return;
        reject(abortError());
        if (flight.subs.size) return;
        const at = pending.indexOf(flight);
        if (at >= 0) pending.splice(at, 1);
        flights.delete(flight.key);
        flight.over();
        pump();
      }, { once: true });
    });
  }
  function settle(flight, result) {
    if (flights.get(flight.key) === flight) flights.delete(flight.key);
    for (const sub of flight.subs) sub.resolve(result);
    flight.over();
  }

  async function sendStream(group, budget, direct = false) {
    if (direct) directActive++; else active++;
    const inFlight = active + directActive;
    const dispatchedAt = Date.now();
    for (const flight of group) flight.sent = true;
    const byHash = new Map(group.map(flight => [flight.page.pageHash, flight]));
    const perfOf = (flight, result) => withLunaPerf(flight, result, { dispatchedAt, requestRoundTripMs: Date.now() - dispatchedAt, budget, inFlight });
    const statuses = [];
    const deliver = page => {
      const flight = byHash.get(page.pageHash);
      if (!flight) return;
      byHash.delete(page.pageHash);
      statuses.push({ status: page.status });
      const result = perfOf(flight, { status: page.status, body: page.body });
      settle(flight, { ...result, lunaPerf: { ...result.lunaPerf, firstRegionMs: flight.firstRegionMs } });
    };
    const region = event => {
      const flight = byHash.get(event.pageHash);
      if (!flight) return;
      const value = { id: event.id, arabic: event.arabic ?? null, kind: event.kind, mood: event.mood ?? 'calm', emphasis: event.emphasis ?? [], ...(event.left ? { left: event.left } : {}), ...(event.lang ? { source: event.source, lang: event.lang } : {}) };
      const known = flight.regions.get(value.id);
      if (known && known.arabic === value.arabic) return;
      flight.firstRegionMs ??= Date.now() - dispatchedAt;
      flight.regions.set(value.id, value);
      for (const sub of flight.subs) { try { sub.onRegion?.(value); } catch { /* عرضٌ تعثّر لا يوقف البث */ } }
    };
    let failure = { status: 0, body: { error: 'offline' } };
    try {
      const before = linesBefore(group[0].page);
      const pages = group.map((flight, i) => i === 0 && before.length ? { ...flight.page, before } : flight.page);
      const line = new AbortController();
      const silent = setTimeout(() => line.abort(), idleMs);
      const answer = await streamRequest('/v1/translate/text-batch', { pages, stream: true, ...(group[0].background ? { background: true } : direct ? { urgent: true } : {}) }, { signal: line.signal })
        .finally(() => clearTimeout(silent));
      if (answer.status === 404 || answer.status === 405) {
        // خادم أقدم من الدفعات: كل صفحة وحدها بالمسار القديم
        await Promise.all(group.map(async flight => deliver({ pageHash: flight.page.pageHash, ...(await request('/v1/translate/text', flight.page)) })));
      } else if (answer.status !== 200) {
        failure = { status: answer.status, body: { error: answer.error ?? `http_${answer.status}` } };
      } else if (/ndjson/.test(answer.response.headers.get('content-type') ?? '')) {
        await readTranslationEvents(answer.response, event => { if (event.t === 'region') region(event); else if (event.t === 'page') deliver(event); else if (event.t === 'want') void showFaces(event.look, group[0].page); }, { idleMs });
      } else {
        // خادم بلا بث تجاهل `stream` ورد كعادته
        const body = await answer.response.json();
        for (const page of body?.pages ?? []) deliver(page);
        failure = { status: 502, body: { error: 'bad_output' } };
      }
    } catch { /* انقطاع: ما لم تصل نهايته يرجع offline، والمحفوظ على الخادم يرجع بلا دفع */ }
    for (const flight of [...byHash.values()]) deliver({ pageHash: flight.page.pageHash, ...failure });
    observeResult({ status: 200, body: { pages: statuses } }, Date.now() - dispatchedAt);
    if (direct) directActive--; else active--;
    pump();
  }

  /** الخادم يسأل أحيانًا أن يرى أصحاب الكلام: مصغّرات قليلة إن كانت جاهزة، في الخلفية وبلا أثر إن تعذّر. */
  async function showFaces(hashes, page) {
    if (typeof thumbnailOf !== 'function' || !Array.isArray(hashes)) return;
    try {
      const images = await Promise.all(hashes.slice(0, 4).map(async pageHash => ({ pageHash, image: await thumbnailOf(pageHash) })));
      const pages = images.filter(p => p.image?.data);
      if (pages.length) await streamRequest('/v1/translate/look', { seriesRef: page.seriesRef, seriesTitle: page.seriesTitle ?? null, chapterKey: page.chapterKey, pages }, {});
    } catch { /* الألوان زينة: غيابها لا يمس الترجمة */ }
  }

  function enqueueStream(page, options) {
    const { interactive = false, signal, background = false, soon = false } = options;
    if (signal?.aborted) return Promise.reject(abortError());
    remember(page);
    const key = flightKey(page);
    const open = flights.get(key);
    if (open) {
      const covered = new Set(idsOf(open.page));
      // مناطق لم تكن في الرحلة (تحليل أدق وجد فقاعة): بعدها، والخادم يسأل عن الناقص وحده
      // وقراءة ثانية سؤال آخر: جواب الرحلة الأولى ليس جوابها
      if (rereadOf(page) !== rereadOf(open.page) || !idsOf(page).every(id => covered.has(id))) return open.done.then(() => enqueueStream(page, options));
      const promise = subscribe(open, options);
      if (interactive && !open.sent) {
        const at = pending.indexOf(open);
        if (at >= 0) pending.splice(at, 1);
        void sendStream([open], pageBudget(open.page), true);
      } else if (!background) { open.background = false; open.soon ||= soon; pump(); }
      return promise;
    }
    if (!interactive && pending.length >= (page.image?.data ? MAX_PENDING : MAX_PENDING_TEXT)) return Promise.resolve({ status: 503, body: { error: 'busy' } });
    const flight = { key, page, background, soon, queuedAt: Date.now(), sent: false, subs: new Set(), regions: new Map(), firstRegionMs: null };
    flight.done = new Promise(resolve => { flight.over = resolve; });
    flights.set(key, flight);
    const promise = subscribe(flight, options);
    if (interactive) void sendStream([flight], pageBudget(page), true);
    else { pending.push(flight); pump(); }
    return promise;
  }

  async function send(group, budget) {
    if (streamRequest) return sendStream(group, budget);
    active++;
    const inFlight = active + directActive;
    const dispatchedAt = Date.now();
    const began = dispatchedAt;
    try {
      if (group.length === 1) {
        await direct(group[0], budget, inFlight, dispatchedAt);
        return;
      }

      const result = await request('/v1/translate/text-batch', { pages: group.map(e => e.page) });
      const roundTripMs = Date.now() - began;
      observeResult(result, roundTripMs);

      // Only an unavailable endpoint can safely fall back without risking
      // duplicate paid work. Fallback requests run concurrently rather than
      // serialising a whole chapter.
      if (result.status === 404 || result.status === 405) {
        await Promise.all(group.map(async entry => {
          const oneBudget = pageBudget(entry.page);
          const oneBegan = Date.now();
          try {
            const one = await request('/v1/translate/text', entry.page);
            const oneRoundTripMs = Date.now() - oneBegan;
            observeResult(one, oneRoundTripMs);
            finish(entry, withLunaPerf(entry, one, {
              dispatchedAt,
              requestRoundTripMs: oneRoundTripMs,
              budget: oneBudget,
              inFlight,
              pagesPerBatch: 1,
            }));
          } catch (error) {
            finish(entry, null, error);
          }
        }));
      } else if (result.status !== 200) {
        group.forEach(entry => finish(entry, withLunaPerf(entry, result, {
          dispatchedAt,
          requestRoundTripMs: roundTripMs,
          budget,
          inFlight,
        })));
      } else {
        for (const entry of group) {
          const matches = (result.body?.pages ?? []).filter(p => p.pageHash === entry.page.pageHash && (p.pageIndex === undefined || p.pageIndex === entry.page.pageIndex));
          const pageResult = matches.length === 1
            ? { status: matches[0].status, body: matches[0].body }
            : { status: 502, body: { error: 'bad_output' } };
          finish(entry, withLunaPerf(entry, pageResult, {
            dispatchedAt,
            requestRoundTripMs: roundTripMs,
            budget,
            inFlight,
          }));
        }
      }
    } catch (error) {
      group.forEach(entry => finish(entry, null, error));
    } finally {
      active--;
      pump();
    }
  }

  function planAt(start) {
    const first = pending[start];
    if (!first) return null;
    const key = identity(first.page) + Boolean(first.background);
    const indexes = [start];
    let budget = pageBudget(first.page);
    if (exceeds(budget, limits)) return { indexes, budget, ready: true };

    let ready = reaches(budget, limits);
    for (let i = start + 1; i < pending.length && !ready; i++) {
      const next = pending[i];
      if (identity(next.page) + Boolean(next.background) !== key) continue;
      const combined = addBudget(budget, pageBudget(next.page));
      if (exceeds(combined, limits)) {
        // The next compatible page proves this batch cannot grow further, so
        // dispatch now instead of burning the remainder of the assembly window.
        ready = true;
        break;
      }
      indexes.push(i);
      budget = combined;
      ready = reaches(budget, limits);
    }
    // أي صفحة فيها حان وقتها تأخذ رفيقاتها معها، ولو لم تكن الأولى
    if (!ready) ready = indexes.some((i) => Date.now() - pending[i].queuedAt >= deadlineOf(pending[i]));
    return { indexes, budget, ready };
  }

  function nextReadyPlan() {
    // ما يُقرأ قبل ما يُترجم مقدّمًا، والمقدّمة تترك مكانًا له دائمًا
    return readyPlan(false) ?? (active < Math.max(1, window - 1) ? readyPlan(true) : null);
  }

  function readyPlan(background) {
    const seen = new Set();
    for (let i = 0; i < pending.length; i++) {
      if (Boolean(pending[i].background) !== background) continue;
      const key = identity(pending[i].page);
      if (seen.has(key)) continue;
      seen.add(key);
      const plan = planAt(i);
      if (plan?.ready) return plan;
    }
    return null;
  }

  function scheduleNext() {
    if (!pending.length || active >= window || timer) return;
    // المقدّمة لا تُرسل والمكان الأخير محجوز للقارئ: يوقظها انتهاء نداء، لا مؤقّت بصفر يدور
    const able = active < Math.max(1, window - 1) ? pending : pending.filter((entry) => !entry.background);
    if (!able.length) return;
    const due = Math.min(...able.map(entry => entry.queuedAt + deadlineOf(entry)));
    timer = setTimeout(() => {
      timer = null;
      pump();
    }, Math.max(0, due - Date.now()));
  }

  function pump() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (Date.now() < cooldownUntil) {
      if (pending.length) timer = setTimeout(() => {
        timer = null;
        pump();
      }, Math.max(0, cooldownUntil - Date.now()));
      return;
    }
    while (active < window && pending.length) {
      const plan = nextReadyPlan();
      if (!plan) break;
      const group = plan.indexes.map(index => pending[index]);
      for (const index of [...plan.indexes].sort((a, b) => b - a)) pending.splice(index, 1);
      void send(group, plan.budget);
    }
    scheduleNext();
  }

  return {
    /** Re-evaluate chunk deadlines now (an expected page finished without Luna work). */
    poke() { pump(); },
    /**
     * `onRegion({ id, arabic, kind })` لكل فقاعة لحظة وصولها (مع `streamRequest` وخادم يبث)، والوعد هو
     * الحقيقة النهائية وقد يصحّح ما بُثّ. `background`: ترجمة مقدّمة، دفعات أكبر وبعد كل ما يُقرأ.
     * `soon`: صفحة على وشك أن تُقرأ، لا تنتظر رفيقات لدفعتها.
     */
    enqueueTextPage(page, { interactive = false, signal, onRegion, background = false, soon = false } = {}) {
      if (streamRequest) return enqueueStream(page, { interactive, signal, onRegion, background, soon });
      if (signal?.aborted) return Promise.reject(abortError());

      if (interactive) {
        const entry = { page, queuedAt: Date.now(), signal, resolve: null, reject: null, cancelled: false, abort: null };
        return new Promise((resolve, reject) => {
          entry.resolve = resolve;
          entry.reject = reject;
          entry.abort = () => {
            entry.cancelled = true;
            signal?.removeEventListener('abort', entry.abort);
            reject(abortError());
          };
          signal?.addEventListener('abort', entry.abort, { once: true });
          directActive++;
          void direct(entry, pageBudget(page), active + directActive, entry.queuedAt)
            .finally(() => { directActive--; });
        });
      }

      if (pending.length >= MAX_PENDING) return Promise.resolve({ status: 503, body: { error: 'busy' } });
      return new Promise((resolve, reject) => {
        const entry = { page, signal, resolve, reject, queuedAt: Date.now(), cancelled: false, abort: null };
        entry.abort = () => {
          entry.cancelled = true;
          const index = pending.indexOf(entry);
          if (index >= 0) pending.splice(index, 1);
          signal?.removeEventListener('abort', entry.abort);
          reject(abortError());
          pump();
        };
        signal?.addEventListener('abort', entry.abort, { once: true });
        pending.push(entry);
        pump();
      });
    },
  };
}
