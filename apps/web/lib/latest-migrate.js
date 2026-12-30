/**
 * هجرة «آخر التحديثات» إلى المخزن المحلي (خطة 27 نوفمبر، المرحلة 3). قرار المالك: **لا تصفير، حرفيًا**.
 *
 * - كل صفحات `/v1/updates` للأقسام الثلاثة تُنسخ كما يراها المستخدم اليوم: نفس المعرّفات والأوقات والأرقام
 *   والمصادر والأغلفة، **مثبّتة** (`pinned`، `origin: 'migrated'`)، فلا يطالها أي تقليم.
 * - خطوط الأساس تُشتق من الأحداث نفسها: أعلى وحدة لكل عمل ولكل مصدر (ترتفع فقط، لا تنزل أبدًا)، فلا يرى الكشف
 *   المحلي أعمالًا قديمة كأنها جديدة.
 * - لقطات «الأحدث» لكل مصدر (`/v1/source-latest`) تُنسخ كذلك.
 * - نقطة استئناف بعد كل صفحة: انقطاع الشبكة أو قتل التطبيق يكمل من حيث وقف، والاكتمال لا يُعاد.
 * - **قراءة فقط من الخادم:** لا كتابة ولا حذف هناك.
 */

import { adultSource, adultTitle, isBlockedKey } from './adult-filter.js';
import { BLOCKED, MIXED, tierOf } from './source-policy.js';

export const MIGRATION_KEY = 'migration.v1';
const SECTIONS = ['manga', 'anime', 'cinema'];
const above = (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.number ?? 0) - (b.number ?? 0);

function filterMigratedSafe(events) {
  const out = [];
  for (const e of events ?? []) {
    if (!e || typeof e !== 'object') continue;
    if (adultTitle(e.title) || isBlockedKey(e.work)) continue;
    if (Array.isArray(e.sources) && e.sources.length) {
      const safeSources = e.sources.filter((src) => {
        const id = src?.s;
        if (!id) return false;
        if (adultSource({ id })) return false;
        if (e.section === 'manga') {
          const t = tierOf(id);
          if (t === BLOCKED) return false;
          if (t === MIXED && /@|mangadex/i.test(String(id))) return false;
        }
        return true;
      });
      if (!safeSources.length) continue;
      out.push(safeSources.length === e.sources.length ? e : { ...e, sources: safeSources });
    } else {
      out.push(e);
    }
  }
  return out;
}

/** يرفع خطوط الأساس لكل عمل ولكل مصدر إلى أعلى وحدة في هذه الأحداث، ولا يخفضها أبدًا. */
export async function raiseMarks(store, events, now = Date.now()) {
  const works = new Map(), sources = new Map();
  for (const e of events) {
    if (e?.kind === 'movie' || !Number.isFinite(e?.number)) continue;
    const unit = { season: Number.isInteger(e.season) ? e.season : null, number: e.number };
    const w = works.get(e.work);
    if (!w || above(unit, w) > 0) works.set(e.work, { work: e.work, section: e.section, ...unit });
    for (const s of e.sources ?? []) {
      if (typeof s?.s !== 'string') continue;
      const k = `${e.work}\u0000${s.s}`, cur = sources.get(k);
      if (!cur || above(unit, cur) > 0) sources.set(k, { work: e.work, sourceId: s.s, ...unit });
    }
  }
  if (!works.size) return { marks: 0, sourceMarks: 0 };
  const have = new Map(((await store.getMarks([...works.keys()])) ?? []).filter((m) => m && m.work).map((m) => [m.work, m]));
  const marks = [...works.values()].filter((m) => !have.has(m.work) || above(m, have.get(m.work)) > 0)
    .map((m) => ({ ...m, baselineAt: have.get(m.work)?.baselineAt ?? now, updatedAt: now }));
  if (marks.length) await store.putMarks(marks);
  const srcMarks = [];
  // كل نداء للمخزن يعبر جسر أندرويد أو ويندوز: دفعات متوازية، لا عمل بعد عمل
  const byWork = new Map();
  for (const m of sources.values()) byWork.set(m.work, [...(byWork.get(m.work) ?? []), m]);
  const list = [...byWork];
  for (let i = 0; i < list.length; i += 40) {
    await Promise.all(list.slice(i, i + 40).map(async ([work, mine]) => {
      const old = new Map(((await store.getSourceMarks(work)) ?? []).filter((m) => m && m.sourceId).map((m) => [m.sourceId, m]));
      for (const m of mine) if (!old.has(m.sourceId) || above(m, old.get(m.sourceId)) > 0) srcMarks.push({ ...m, updatedAt: now });
    }));
  }
  if (srcMarks.length) await store.putSourceMarks(srcMarks);
  return { marks: marks.length, sourceMarks: srcMarks.length };
}

/**
 * `send(path)` → `{status, body}` (نفس `sync.translation`). ترجع حالة الهجرة المحفوظة.
 * `maxPages` حد للصفحات في الجلسة الواحدة؛ ما بقي يكمل في التشغيل التالي من نقطة الاستئناف.
 */
export async function migrateLatest({ store, send, pageLimit = 100, maxPages = 400, now = () => Date.now(), onEvents = null }) {
  const state = (await store.getMeta(MIGRATION_KEY)) ?? { version: 1, startedAt: now(), sections: {}, snapshots: false, done: false };
  if (state.done) return { ...state, skipped: true };
  let pages = 0;
  for (const section of SECTIONS) {
    const s = (state.sections[section] ??= { cursor: null, pages: 0, events: 0, rejected: 0, done: false });
    while (!s.done && pages < maxPages) {
      const q = new URLSearchParams({ section, limit: String(pageLimit), ...(s.cursor ? { before: s.cursor } : {}) });
      const res = await send(`/v1/updates?${q}`);
      if (res?.status !== 200 || !Array.isArray(res.body?.events)) throw Object.assign(new Error('تعذّر قراءة آخر التحديثات من الخادم؛ تكمل الهجرة لاحقًا من حيث وقفت'), { code: 'MIGRATION_PENDING' });
      const events = filterMigratedSafe(res.body.events);
      const put = events.length ? await store.putEvents(events, { pinned: true, origin: 'migrated' }) : { rejected: 0 };
      if (put.rejected) throw Object.assign(new Error('تعذّر حفظ بعض أحداث السجل؛ لم تُقدّم نقطة الاستئناف'), { code: 'MIGRATION_REJECTED' });
      if (events.length) { try { onEvents?.(events); } catch { /* الشاشة لا توقف الهجرة */ } await raiseMarks(store, events, now()); }
      s.events += events.length; s.rejected += put.rejected ?? 0; s.pages++; pages++;
      s.cursor = res.body.next ?? null; s.done = !s.cursor;
      // نقطة الاستئناف بعد كل صفحة مكتوبة
      await store.setMeta(MIGRATION_KEY, state);
    }
  }
  if (!state.snapshots && SECTIONS.every((x) => state.sections[x]?.done)) {
    const res = await send('/v1/source-latest');
    if (res?.status === 200) {
      const rows = (res.body?.sources ?? []).filter((r) => typeof r?.sourceId === 'string' && !adultSource({ id: r.sourceId }))
        .map((r) => ({ sourceId: r.sourceId, payload: r.value ?? null, fetchedAt: Number.isFinite(r.fetchedAt) ? r.fetchedAt : now() }));
      if (rows.length) await store.putSnapshots(rows);
      state.snapshots = true; state.snapshotCount = rows.length;
    }
  }
  state.done = SECTIONS.every((x) => state.sections[x]?.done) && state.snapshots;
  if (state.done) state.finishedAt = now();
  await store.setMeta(MIGRATION_KEY, state);
  return state;
}

/** ما يتأخر جامع الخادم في إدراجه بوقت نشر أقدم: يُعاد قراءته ولا يُفترض أنه وصل. */
const LATE_MS = 60 * 60_000;

/**
 * مرآة متزايدة لما يجمعه الخادم من القواعد الرسمية (الأنمي والسينما)، مثبّتة كالمهاجَرة. تمشي من الرأس حتى **وقت** آخر
 * رأس اكتملت قراءته، لا حتى أول حدث معروف: الحدث قد يعرفه الجهاز من كشفه هو، أو من سحب قُطع بعد حفظ صفحته، ولا يعني
 * أن ما تحته وصل. ما لم يُقرأ بعد فجوات محفوظة تُكمل هنا أو في المرة التالية. الموضع يُحفظ بعد أحداث صفحته، فقطع في
 * أي لحظة يعيد الصفحة ولا يتخطاها. ما قبل بدء هجرة مكتملة نسخته الهجرة.
 */
export async function mirrorServer({ store, send, section, maxPages = 5, pageLimit = 100, onEvents = null, now = Date.now() }) {
  const KEY = `mirror.state.${section}`;
  let added = 0, pages = 0;
  /** يحفظ صفحة ويرجع موضع ما بعدها، أو null إن انتهى ما يلزم. */
  const take = async ({ before = null, until }) => {
    pages++;
    const q = new URLSearchParams({ section, limit: String(pageLimit), ...(before ? { before } : {}) });
    const res = await send(`/v1/updates?${q}`);
    const list = res?.body?.events;
    if (res?.status !== 200 || !Array.isArray(list)) throw new Error('mirror_unavailable');
    const events = filterMigratedSafe(list);
    const known = await Promise.all(events.map((e) => store.getEvent(e.id)));
    const fresh = events.filter((_, k) => !known[k]);
    if (fresh.length) {
      await store.putEvents(fresh, { pinned: true, origin: 'server' });
      try { onEvents?.(fresh); } catch { /* الشاشة لا توقف المرآة */ }
      await raiseMarks(store, fresh);
      added += fresh.length;
    }
    return { newest: Number(list[0]?.at) || 0, next: res.body.next && !(list.at(-1)?.at < until) ? res.body.next : null };
  };
  try {
    const migration = await store.getMeta(MIGRATION_KEY);
    const copied = migration?.sections?.[section]?.done ? Number(migration.startedAt) - LATE_MS : 0;
    const saved = await store.getMeta(KEY);
    let state = saved ?? { top: 0, gaps: [] };
    const until = Math.max(state.top - LATE_MS, copied, 0);
    const head = await take({ until });
    state = { top: Math.max(state.top, Math.min(head.newest, now)), gaps: [...(head.next ? [{ before: head.next, until }] : []), ...state.gaps] };
    if (JSON.stringify(state) !== JSON.stringify(saved)) await store.setMeta(KEY, state);
    while (state.gaps.length && pages < maxPages) {
      const [gap, ...rest] = state.gaps;
      const end = Math.max(gap.until, copied);
      const { next } = Number.parseInt(gap.before, 10) < end ? { next: null } : await take({ before: gap.before, until: end });
      state = { ...state, gaps: next ? [{ ...gap, before: next }, ...rest] : rest };
      await store.setMeta(KEY, state);
    }
    return { added, ok: true };
  } catch { return { added, ok: false }; }
}
