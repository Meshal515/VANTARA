// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import * as engine from '../../lib/anime-engine.js';
import { displayTitle, search as searchMeta } from '../../lib/cinema-meta.js';
import { namesScore, pickCopies, queriesFor, readTitle } from '../../lib/cinema-match.js';
import { STATE, searchState } from '../../lib/source-states.js';
import { reportSource } from '../../lib/source-report.js';
import { matchCriteria, namesOf } from '../../lib/cinema-identity.js';
import { createLocator } from '../../lib/cinema-fast.js';

export function createCinemaSources(ctx) {
  const { playKey, senseMovie } = ctx;
  // live: memory, metrics, state

  const nearCopies = (seen, { title, aliases = [], type }) =>
    seen
      .map((c) => ({ c, score: namesScore([title, ...aliases], c.title), kind: readTitle(c.title).kind }))
      .filter((x) => x.score >= 0.5 && (!x.kind || x.kind === type))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.c);

  const locator = (input, signal) => createLocator({
    searchStream: (query, content, onHit) => engine.searchStream(query, content, onHit, { signal }),
    queries: queriesFor,
    match: (items, c) => pickCopies(items, c),
    near: nearCopies,
    memory: ctx.memory,
    wait: ms => new Promise((resolve, reject) => {
      const finish = () => { signal.removeEventListener('abort', abort); resolve(); };
      const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason ?? new Error('تم إلغاء البحث')); };
      const timer = setTimeout(finish, ms);
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    }),
  })(input);

  // إخوة الاسم من بحث Cinemeta (مرتبًا بالشهرة): نتائج شاشة البحث تُحفظ هنا،
  // وما لم يمرّ بها يُسأل عنه مرة. الاستعلام مفتاح نتائج بحث، لا هوية عمل.
  const peerResults = new Map();

  const peerKey = (t) => String(t ?? '').trim().toLowerCase();

  function peersOf(m) {
    // بكل أسماء العمل: الروسي «Besstydniki» إخوته تحت «Shameless»
    const keys = [...new Set(namesOf(m).slice(0, 3).map(peerKey).filter(Boolean))];
    if (!keys.length) return Promise.resolve([]);
    for (const k of keys) if (!peerResults.has(k)) peerResults.set(k, searchMeta(k).catch(() => { peerResults.delete(k); return null; }));
    return Promise.all(keys.map((k) => peerResults.get(k))).then((lists) => (lists.every((l) => l == null) ? null : [...new Map(lists.flat().filter(Boolean).map((r) => [r.id, r])).values()]));
  }

  /** معايير هوية العمل للمطابقة؛ إخوة الاسم بمهلة قصيرة كي لا يتأخر البحث. */
  const waitFor = (operation, signal, timeout = null) => new Promise((resolve, reject) => {
    const cleanup = () => { signal.removeEventListener('abort', abort); clearTimeout(timer); };
    const abort = () => { cleanup(); reject(signal.reason ?? new Error('تم إلغاء الطلب')); };
    const timer = timeout == null ? null : setTimeout(() => { cleanup(); reject(new Error('انتهت مهلة الطلب')); }, timeout);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(operation).then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
  });

  function identityFor(m, season, signal) {
    return waitFor(peersOf(m), signal, 2500).catch(() => null).then(results => matchCriteria(m, { season, results }));
  }

  /** بحث حيّ لهذا العمل/الموسم، مشترك بين صفحة العمل وورقة السيرفرات والتجهيز المسبق. */
  function locateHandle(m, season) {
    if (m._sourceCopy) return pinnedHandle(m, season, m._sourceCopy);
    const key = playKey(m, season);
    const old = ctx.state.works.get(key);
    if (old && !old.pinned) return old;
    const controller = new AbortController();
    const h = locator({ key, ...matchCriteria(m, { season }), ready: identityFor(m, season, controller.signal) }, controller.signal);
    const cancel = h.cancel;
    h.cancel = () => { controller.abort(); cancel(); };
    h.run = ctx.metrics.start({ key, title: displayTitle(m), kind: m.type });
    if (h.found.fast) h.run.fastPath();
    h.onHit((hit, info) => {
      h.run.hit(hit, info);
      // صحة المصدر من هذا الجهاز: ردّ وطابق، ردّ بلا مطابقة، مهلة، خطأ
      const outcome = hit.skipped ? 'unavailable' : hit.error ? (STATE.SOURCE_TIMEOUT === searchState({ error: hit.error }) ? 'timeout' : /challenge|cloudflare/i.test(hit.error) ? 'challenge' : 'error') : info?.matched ? 'ok' : 'no_match';
      reportSource({ section: 'cinema', sourceId: hit.sourceId, stage: 'search', outcome, reason: hit.error, ms: hit.ms });
    });
    ctx.state.works.set(key, h);
    void h.first.then((found) => found.copies.length && senseMovie(m, found.copies));
    // لم يرد أي مصدر: لا نحفظ «لا شيء»، فالفتحة القادمة تبحث من جديد
    void h.done.then((found) => {
      if (!found.answered && !found.copies.length && ctx.state.works.get(key) === h) ctx.state.works.delete(key);
    });
    return h;
  }

  /** نسخة اختارها الشخص من «نتائج قريبة»: تُحفظ للعمل وتُجهَّز مباشرة. */
  function pinnedHandle(m, season, copy) {
    const key = playKey(m, season);
    ctx.state.works.get(key)?.cancel?.();
    // عمل بهوية رسمية (IMDb) فُتح من مصدر: نسخته المثبتة لا تُحفظ لمفتاح العمل العام، فالبحث العام لاحقًا يجد كل المصادر
    if (!m._officialIdentity) ctx.memory.remember(key, [copy]);
    const found = { copies: [copy], near: [], total: 1, done: true, fast: true, answered: 1, sources: {} };
    const h = { pinned: true, found, first: Promise.resolve(found), done: Promise.resolve(found), onCopies: () => () => {}, onHit: () => () => {}, cancel() {} };
    h.run = ctx.metrics.start({ key, title: displayTitle(m), kind: m.type });
    h.run.fastPath();
    ctx.state.works.set(key, h);
    return h;
  }

  /** النسخ عند أول مطابقة (والمتأخرة تصل للجلسة بعدها). */
  const locate = (m, season) => locateHandle(m, season).first;

  return { locate, locateHandle, peerKey, peerResults, pinnedHandle, waitFor };
}
