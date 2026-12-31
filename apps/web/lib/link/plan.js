/**
 * ما يتغير حين يلتقي حسابك وقائمتك في خدمة أخرى. حساب صرف بلا شبكة: يُعرض عليك قبل أول مزامنة، ثم يُنفَّذ كما هو.
 *
 * ثلاث قواعد لا يكسرها خيار:
 *   1. لا حذف في أي جهة: لا عمل يُزال، ولا حلقة تُلغى علامتها، ولا تقييم يُمحى.
 *   2. ما أزلته هنا أو ألغيت علامته لا يرجع من هناك. والتقدم يزيد ولا ينقص.
 *   3. تقييمان مختلفان عند أول لقاء يبقى كلٌّ كما هو. بعده ينتقل ما تغيّر منهما وحده (`seen`: ما كانا عليه آخر مرة).
 */
const DAY = 86_400_000;
const MAX_UNITS = 5000;
/** ما يصل من قائمة قديمة ليس خبرًا عند الأصدقاء (الخادم يعلن ما عمره أقل من يوم). */
const past = (at, now) => Math.min(Number(at) > 0 ? Number(at) : now, now - DAY - 60_000);
const has = (v) => Number(v) > 0;

/**
 * @param {{ mine: Map<string, object>, theirs: Map<string, object>, want: { library: boolean, progress: boolean, rating: boolean },
 *   dir: 'both'|'in'|'out', seen?: Record<string, { m: number, t: number }>, step?: number, now?: number }} o
 */
export function planSync({ mine, theirs, want, dir, seen = {}, step = 0.05, now = Date.now() }) {
  const pull = [], push = [], next = {};
  const inbound = dir !== 'out', outbound = dir !== 'in';
  let arriving = 0, leaving = 0;
  for (const ref of new Set([...mine.keys(), ...theirs.keys()])) {
    const m = mine.get(ref) ?? null, t = theirs.get(ref) ?? null;
    const came = pull.length;
    const about = { seriesRef: ref, ...(t?.title || m?.title ? { seriesTitle: m?.title ?? t.title } : {}), ...(m?.cover || t?.cover ? { coverUrl: m?.cover ?? t.cover } : {}) };
    if (inbound && t) {
      const at = past(t.at, now);
      if (want.library && t.listed && !m?.library) pull.push(['library.add', { ...about, at }]);
      if (want.progress) {
        const keys = t.episodes ? t.episodes.filter((k) => !m?.marks?.has(k)) : numbered(m, t);
        for (let i = 0; i < keys.length; i += 2000) pull.push(['chapter.markMany', { seriesRef: ref, keys: keys.slice(i, i + 2000), read: true, at }]);
        if (t.completed && !m?.done) pull.push(['completed.set', { ...about, member: true, at }]);
      }
    }
    const change = {};
    if (outbound && m) {
      const watched = m.progress > 0 || m.episodes?.length > 0;
      const listed = m.library === 'in' || (m.library !== 'out' && (watched || m.done === 'in'));
      if (!t && want.library && listed) change.add = true;
      if ((t || change.add) && want.progress && !t?.completed) {
        if (m.episodes) { const known = new Set(t?.episodes ?? []); const fresh = m.episodes.filter((e) => !known.has(e.key)); if (fresh.length) change.episodes = fresh; }
        else {
          const top = has(t?.total) ? Math.min(m.progress, t.total) : m.progress;
          if (top > (t?.progress ?? 0)) change.progress = top;
          if (m.done === 'in') change.completed = true;
        }
      }
    }
    if (want.rating) rate(ref, m, t, about, change, t || change.add);
    if (Object.keys(change).length) { leaving += 1; push.push({ ref, ids: { ...(t?.ids ?? {}), ...(m?.ids ?? {}) }, status: t?.status ?? null, started: Boolean(change.progress || t?.progress), ...change }); }
    if (pull.length > came) arriving += 1;
  }
  return { pull, push, seen: next, arriving, leaving };

  function rate(ref, m, t, about, change, there) {
    const a = has(m?.score) ? Number(m.score) : 0, b = has(t?.score) ? Number(t.score) : 0;
    const same = (x, y) => Math.abs(x - y) < step;
    const last = seen[ref];
    let keep = { m: a, t: b };
    if (a && b && !same(a, b)) {
      const mineMoved = last && !same(a, last.m), theirsMoved = last && !same(b, last.t);
      // غيّرت الاثنين معًا: ما اخترته هنا أقرب إليك
      if (mineMoved) { if (outbound) { change.score = a; keep = { m: a, t: a }; } else keep = last; }
      else if (theirsMoved) { if (inbound) { pull.push(['rating.set', { ...about, score: b, at: past(t.at, now) }]); keep = { m: b, t: b }; } else keep = last; }
      else if (last) keep = last;
    } else if (b && !a && inbound && t) { pull.push(['rating.set', { ...about, score: b, at: past(t.at, now) }]); keep = { m: b, t: b }; }
    else if (a && !b && outbound && there) { change.score = a; keep = { m: a, t: a }; }
    if (keep.m || keep.t) next[ref] = keep;
  }
}

/** ما بعد آخر ما وصلتَه إلى ما وصلته هناك. فجوة تركتها وراءك تبقى فجوة، وعلامة ألغيتها بعد ذلك التاريخ تبقى ملغاة. */
function numbered(m, t) {
  const from = Math.floor(m?.progress ?? 0) + 1, to = Math.min(Math.floor(t.progress ?? 0), from + MAX_UNITS), keys = [];
  for (let n = from; n <= to; n++) {
    const key = t.keyOf(n), mark = m?.marks?.get(key);
    if (mark && (mark.read || mark.at > (t.at ?? 0))) continue;
    keys.push(key);
  }
  return keys;
}
