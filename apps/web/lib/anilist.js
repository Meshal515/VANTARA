/**
 * بوابة واحدة لكل طلبات AniList في التطبيق.
 *
 * AniList يحدّ الطلبات لكل عنوان IP (الآن 30 في الدقيقة، ويرد 429 بعدها حتى تمضي الدقيقة). كان كل
 * جزء يطلب وحده (أغلفة المانجا، الأنمي، البحث، المشاهدة معًا، رفيق، صور التصنيفات)، فتستهلك الأغلفة
 * في الخلفية الحد، ثم يفشل ما ضغطه المستخدم: «تعذّر جلب تفاصيل الأنمي» على كل عمل وفي البحث.
 *
 *   - الحد يُقرأ من AniList نفسه (X-RateLimit-Limit/Remaining/Reset، Retry-After) ويُحترم للجميع.
 *   - ما يطلبه المستخدم الآن (`priority: 'user'`) يتقدم الطابور ويُحجز له هامش؛ طلبات الخلفية تنتظر،
 *     وتُترك إن طال انتظارها (لا تزاحم ما بعدها).
 *   - 429: يتوقف الكل حتى موعد الفتح، وطلب المستخدم يُعاد مرة واحدة بعده بدل أن يفشل.
 *   - الطلب نفسه (نفس الاستعلام والمتغيرات) أثناء طيرانه يُشارَك ولا يُكرَّر.
 *
 *   - وما وصل مرة يُحفظ على الجهاز (anilist-shelf.js): الرد نفسه خلال دقائق لا يُطلب ثانية، وحين يرفض AniList أو ينقطع
 *     الاتصال يُعرض المحفوظ بدل «تعذّر الجلب».
 *
 * `anilistFetch(url, init, opts)` بديل `fetch` بالتوقيع نفسه: غير AniList يمر كما هو.
 */
import { createShelf } from './anilist-shelf.js';
import { withDeadline } from './deadline.js';

const HOST = 'graphql.anilist.co';
const WINDOW_MS = 60_000;
/** هامش لا تأخذه الخلفية: ضغطة المستخدم تجد مكانًا دائمًا. */
const USER_RESERVE = 6;
/** طلب خلفية ينتظر أكثر من هذا يُترك (لا يسد الطريق بعد أن فقد معناه). */
const BACKGROUND_PATIENCE_MS = 25_000;
/** أقصى انتظار يُعاد بعده طلب المستخدم بعد 429 (أطول من هذا: يفشل بسبب واضح). */
const USER_RETRY_MAX_MS = 20_000;
const USER_STREAK_FAIRNESS = 6;

export class AnilistBusyError extends Error {
  constructor(retryAt) {
    super('anilist_busy');
    this.name = 'AnilistBusyError';
    this.code = 'anilist_busy';
    this.retryAt = retryAt;
  }
}

export function createAnilistGate({
  fetchImpl = (url, init = {}) => withDeadline((signal) => globalThis.fetch(url, { ...init, signal }), 15_000, init.signal ?? null),
  now = () => Date.now(),
  timer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => { try { clearTimeout(id); } catch {} },
} = {}) {
  // سقف محافظ واقعي عند الإقلاع البارد (30/دقيقة في AniList) يُحدَّث فور أول رد من ترويسة x-ratelimit-limit
  let limit = 30;
  const sent = [];
  let pausedUntil = 0;
  const queue = [];
  const inflight = new Map();
  let pumping = false;
  let wake = null;
  let wakeAt = Infinity;
  let userStreak = 0;

  const prune = () => {
    const edge = now() - WINDOW_MS;
    while (sent.length && sent[0] <= edge) sent.shift();
  };
  const effectiveCap = () => Math.max(1, limit - 1);
  const free = () => {
    prune();
    // هامش واحد: عدّاد AniList يبدأ قبل عدّنا بلحظة، مع حد أدنى 1 حتى لا يتجمّد المستخدم عند limit=1
    return Math.max(0, effectiveCap() - sent.length);
  };
  const nextSlotAt = () => (sent.length ? sent[0] + WINDOW_MS + 5 : now());

  function learn(res) {
    const h = res?.headers;
    if (!h?.get) return;
    const prevLimit = limit;
    const rawLim = h.get('x-ratelimit-limit');
    const lim = rawLim !== null && rawLim !== '' ? Number(rawLim) : NaN;
    if (Number.isFinite(lim) && lim > 0) limit = lim;
    const rawRem = h.get('x-ratelimit-remaining');
    const remaining = rawRem !== null && rawRem !== '' ? Number(rawRem) : NaN;
    const rawReset = h.get('x-ratelimit-reset');
    const reset = rawReset !== null && rawReset !== '' ? Number(rawReset) : NaN;
    const rawRetry = h.get('retry-after');
    const retryAfter = rawRetry !== null && rawRetry !== '' ? Number(rawRetry) : NaN;
    if (res.status === 429) {
      const until = Number.isFinite(retryAfter) && retryAfter > 0 ? now() + retryAfter * 1000 : Number.isFinite(reset) && reset > 0 ? reset * 1000 : now() + WINDOW_MS;
      pausedUntil = Math.max(pausedUntil, until);
    } else if (remaining === 0 && Number.isFinite(reset) && reset > 0) {
      pausedUntil = Math.max(pausedUntil, reset * 1000);
    }
    if (limit > prevLimit && queue.length && !pumping) {
      pump();
    }
  }

  function schedule(ms) {
    const delay = Math.max(0, ms);
    const targetAt = now() + delay;
    if (wake && targetAt >= wakeAt) return;
    if (wake) {
      clearTimer(wake);
      wake = null;
    }
    wakeAt = targetAt;
    wake = timer(() => {
      wake = null;
      wakeAt = Infinity;
      pump();
    }, delay);
  }

  function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (queue.length) {
        // المستخدم أولًا، والأقدم أولًا داخل كل فئة
        queue.sort((a, b) => (a.priority === b.priority ? a.at - b.at : a.priority === 'user' ? -1 : 1));
        const t = now();
        // خلفية طال انتظارها تُترك
        for (let i = queue.length - 1; i >= 0; i--) {
          const job = queue[i];
          if (job.priority !== 'user' && t - job.at > BACKGROUND_PATIENCE_MS) {
            queue.splice(i, 1);
            job.cleanup?.();
            job.reject(new AnilistBusyError(Math.max(pausedUntil, nextSlotAt())));
          }
        }
        if (!queue.length) break;
        if (pausedUntil > t) {
          const waitMs = pausedUntil - t;
          // طلب المستخدم لا يُعلّق دقيقة كاملة أثناء حظر 429 طويل: يفشل فورًا بسبب واضح مع زر إعادة المحاولة
          if (waitMs > USER_RETRY_MAX_MS) {
            for (let i = queue.length - 1; i >= 0; i--) {
              if (queue[i].priority === 'user') {
                const job = queue.splice(i, 1)[0];
                job.cleanup?.();
                job.reject(new AnilistBusyError(pausedUntil));
              }
            }
            if (!queue.length) break;
          }
          return schedule(pausedUntil - t);
        }
        const room = free();
        // Fairness: if user jobs ran consecutively while plenty of room exists above USER_RESERVE, let 1 background job progress.
        let pickIdx = 0;
        if (userStreak >= USER_STREAK_FAIRNESS && room >= USER_RESERVE + 1 && queue[0].priority === 'user') {
          const bgIdx = queue.findIndex((j) => j.priority !== 'user');
          if (bgIdx !== -1) pickIdx = bgIdx;
        }
        const head = queue[pickIdx];
        const needed = head.priority === 'user' ? 1 : USER_RESERVE + 1;
        if (room < needed) {
          // يصحو عند أول مكان فعلي (فقط إذا كان تفريغ نافذة يمكن أن يفي بـneeded)، أو عند انتهاء صبر أقدم طلب خلفية
          const candidates = [];
          if (sent.length > 0 && effectiveCap() >= needed) {
            const slot = nextSlotAt();
            if (slot > t) candidates.push(slot);
          }
          for (const j of queue) {
            if (j.priority !== 'user') candidates.push(j.at + BACKGROUND_PATIENCE_MS + 1);
          }
          const nextAt = candidates.length ? Math.min(...candidates) : t + WINDOW_MS;
          return schedule(Math.max(1, nextAt - t));
        }
        queue.splice(pickIdx, 1);
        userStreak = head.priority === 'user' ? userStreak + 1 : 0;
        sent.push(t);
        head.run();
      }
    } finally {
      pumping = false;
    }
  }

  function enqueue(stateRef, run, signal) {
    if (signal?.aborted) {
      return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    }
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
        if (stateRef.queuedItem === item) stateRef.queuedItem = null;
      };
      const item = {
        get priority() { return stateRef.priority; },
        set priority(v) { stateRef.priority = v; },
        at: now(),
        reject,
        cleanup,
        run: () => {
          cleanup();
          if (signal?.aborted) {
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            return;
          }
          run().then(resolve, reject);
        },
      };
      const onAbort = () => {
        const idx = queue.indexOf(item);
        if (idx !== -1) queue.splice(idx, 1);
        cleanup();
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      stateRef.queuedItem = item;
      signal?.addEventListener('abort', onAbort, { once: true });
      queue.push(item);
      pump();
    });
  }

  async function send(url, init, stateRef, attempt = 0) {
    const res = await enqueue(stateRef, () => fetchImpl(url, init), init.signal);
    learn(res);
    if (res.status === 429) {
      const wait = pausedUntil - now();
      if (stateRef.priority === 'user' && attempt === 0 && wait <= USER_RETRY_MAX_MS) {
        return send(url, init, stateRef, 1);
      }
      throw new AnilistBusyError(pausedUntil);
    }
    return res;
  }

  function awaitWithSignal(promise, callerSignal, onAbortDetach, onSettleRelease) {
    if (!callerSignal) {
      return promise.finally(onSettleRelease);
    }
    if (callerSignal.aborted) {
      onAbortDetach();
      return Promise.reject(callerSignal.reason ?? new DOMException('Aborted', 'AbortError'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        callerSignal.removeEventListener('abort', onAbort);
        onSettleRelease();
        fn(val);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        onAbortDetach();
        reject(callerSignal.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      callerSignal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (v) => done(resolve, v),
        (e) => done(reject, e),
      );
    });
  }

  const isAnilistUrl = (url) => {
    try {
      return new URL(String(url)).hostname === HOST;
    } catch {
      return false;
    }
  };

  /** بديل fetch: AniList يمر من البوابة، وغيره كما هو. */
  async function anilistFetch(url, init = {}, { priority = 'background' } = {}) {
    if (!isAnilistUrl(url)) return fetchImpl(url, init);
    if (init.signal?.aborted) {
      throw init.signal.reason ?? new DOMException('Aborted', 'AbortError');
    }
    const copy = (r) => (typeof r?.clone === 'function' ? r.clone() : r);
    const key = typeof init.body === 'string' && init.body.length > 0 ? init.body : null;
    if (!key) return send(url, init, { priority, queuedItem: null });

    let entry = inflight.get(key);
    if (entry && entry.aborted) {
      inflight.delete(key);
      entry = null;
    }
    if (!entry) {
      const ctrl = new AbortController();
      const { signal: _callerSig, ...restInit } = init;
      const stateRef = { priority, queuedItem: null };
      const promise = send(url, { ...restInit, signal: ctrl.signal }, stateRef);
      entry = {
        promise,
        ctrl,
        stateRef,
        waiters: 0,
        aborted: false,
        promoteToUser() {
          if (stateRef.priority === 'user') return;
          stateRef.priority = 'user';
          if (stateRef.queuedItem) {
            pump();
          }
        },
      };
      inflight.set(key, entry);
      promise.finally(() => {
        if (inflight.get(key) === entry) inflight.delete(key);
      }).catch(() => {});
    } else if (priority === 'user' && entry.stateRef.priority !== 'user') {
      // Prevent priority inversion: promote the shared queued/in-flight background job immediately.
      entry.promoteToUser();
    }

    entry.waiters += 1;
    let released = false;
    const releaseWaiter = (fromAbort) => {
      if (released) return;
      released = true;
      entry.waiters -= 1;
      if (fromAbort && entry.waiters <= 0) {
        entry.aborted = true;
        if (inflight.get(key) === entry) inflight.delete(key);
        entry.ctrl.abort();
      }
    };
    const res = await awaitWithSignal(
      entry.promise,
      init.signal,
      () => releaseWaiter(true),
      () => releaseWaiter(false),
    );
    return copy(res);
  }

  return {
    anilistFetch,
    /** للاختبار والتشخيص. */
    state: () => ({ limit, used: (prune(), sent.length), pausedUntil, queued: queue.length }),
  };
}

/** رد وصل قبل دقائق يكفي: العودة إلى الشاشة نفسها لا تأخذ من حد الدقيقة. */
const FRESH_MS = 5 * 60_000;
/** ما يُحفظ: قراءة عامة بلا حساب. ربط حسابك في AniList وتعديل قائمتك لا يمران بالرف أبدًا. */
const keepable = (url, init) => {
  if (typeof init?.body !== 'string' || !String(url).startsWith(`https://${HOST}`)) return false;
  const h = init.headers, auth = typeof h?.get === 'function' ? h.get('authorization') : h?.Authorization ?? h?.authorization;
  return !auth && !/"query"\s*:\s*"\s*mutation/i.test(init.body);
};

/** البوابة ومعها الرف: الطازج منه، ثم الشبكة، ثم ما حُفظ مهما كان عمره حين لا ترد. */
export function createShelvedFetch({ gate, shelf, now = () => Date.now() }) {
  const answer = (kept) => new Response(kept.text, { status: 200, headers: { 'content-type': 'application/json', 'x-vantara-kept': String(kept.at) } });
  return async function fetchShelved(url, init = {}, opts = {}) {
    if (!shelf.open || !keepable(url, init)) return gate.anilistFetch(url, init, opts);
    if (init.signal?.aborted) throw init.signal.reason ?? new DOMException('Aborted', 'AbortError');
    const kept = await shelf.get(init.body);
    if (kept && (now() - kept.at < FRESH_MS || gate.state().pausedUntil > now())) return answer(kept);
    try {
      const res = await gate.anilistFetch(url, init, opts);
      if (res?.ok) void res.clone().text().then((text) => { if (!/^\s*\{\s*"errors"/.test(text) && /"data"\s*:\s*\{/.test(text)) return shelf.put(init.body, text); }).catch(() => {});
      else if (kept && (res?.status ?? 500) >= 500) return answer(kept);
      return res;
    } catch (error) {
      if (kept && !init.signal?.aborted) return answer(kept);
      throw error;
    }
  };
}

const shared = createAnilistGate();
const shelved = createShelvedFetch({ gate: shared, shelf: createShelf() });
/** البوابة المشتركة للتطبيق كله. */
export const anilistFetch = shelved;
/** fetch لمستعلمي AniList بأولوية المستخدم (فتح عمل، بحث). */
export const anilistUserFetch = (url, init) => shelved(url, init, { priority: 'user' });
export const anilistState = shared.state;
