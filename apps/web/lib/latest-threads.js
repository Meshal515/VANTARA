/**
 * الخيطان الرفيعان لآخر التحديثات المحلي (خطة 27 نوفمبر، المرحلة 7). الخادم لا يكشف ولا يقرر:
 *
 * 1. **نسخة الحساب:** ما كشفه هذا الجهاز بنفسه يُرفع حدثًا حدثًا بلا روابط حين يُكشف (الجديد فقط)، والخادم يدمج
 *    أجهزة الحساب بالمعرّف ولا يستبدل، ويُستعاد مرة في تثبيت جديد. ما سبق الهجرة محفوظ في الخادم أصلًا وتعيده الهجرة نفسها.
 * 2. **إشارات الأصحاب:** ما يكشفه جهاز يصل لبقية الحسابات **ولو لم يُثبَّت مصدره هنا** (قرار المالك، 27 نوفمبر): الإشارة
 *    خبر لا مصدر، فالتطبيق يبقى فارغًا من المصادر. تمر على سياسة هذا الجهاز، وتُكتب حدثًا وترفع خطوط الأساس، وإن كان
 *    المصدر مثبتًا هنا يتخطى الكاشف فحص هذا العمل منه لفترة، فلا يُطرق الموقع مرتين.
 */
import { raiseMarks } from './latest-migrate.js';
import { adultSource, adultTitle, isBlockedKey } from './adult-filter.js';
import { BLOCKED, MIXED, isLatestSafeSource, tierOf } from './source-policy.js';

const BACKUP_KEY = 'backup.events';
/**
 * علامة الاستعادة. v2: كانت الإشارات تُستبعد للحساب كله، فجهاز ثانٍ لصاحب الحساب لا يرى ما كشفه الأول بعد تثبيته.
 * الخادم صار يوصلها لبقية أجهزة الحساب، وكل جهاز يستعيد النسخة مرة أخرى ليلحق ما فاته (مثبّتة، بلا تكرار).
 */
const RESTORED_KEY = 'backup.restored.v2';
/** معرّفات ما كشفه هذا الجهاز ولم يُرفع بعد (رفع تفاضلي: الجديد فقط، لا النسخة كلها بعد كل دورة). */
const PENDING_KEY = 'backup.pending';
const UPLOAD_BATCH = 100;
export const FRIEND_FRESH_MS = 2 * 3_600_000;

/** حدث بلا روابط ولا ما لا يلزم: الهوية والوحدة والوقت ومعرّفات المصادر فقط. */
const compact = (e) => ({ id: e.id, work: e.work, section: e.section, kind: e.kind, season: e.season ?? null, number: e.number ?? null, title: e.title, at: e.at, publishedAt: e.publishedAt ?? null, firstSeenAt: e.firstSeenAt ?? e.at, sources: (e.sources ?? []).map((s) => ({ s: s.s })) });
const signalKey = (s) => `${s.eventId}\u0000${s.sourceId}`;

/** فحص أمان حدث قبل الحفظ أو الاستعادة أو البث: يحجب الكبار/الإباحية والمصادر المحجوبة أو MIXED المصرح بها. */
export function sanitizeSafeEvent(e, { strictSource = false } = {}) {
  if (!e || typeof e !== 'object') return null;
  if (adultTitle(e.title) || isBlockedKey(e.work)) return null;
  if (!Array.isArray(e.sources)) return e;
  const safeSources = e.sources.filter((src) => {
    const id = src?.s;
    if (!id) return false;
    if (adultSource({ id })) return false;
    if (e.section === 'manga') {
      const t = tierOf(id);
      if (t === BLOCKED) return false;
      if (strictSource && !isLatestSafeSource(id)) return false;
      if (!strictSource && t === MIXED && /@|mangadex/i.test(String(id))) return false;
    }
    return true;
  });
  if (e.sources.length > 0 && safeSources.length === 0) return null;
  return safeSources.length === e.sources.length ? e : { ...e, sources: safeSources };
}

/**
 * يُنادى بالأحداث التي أنشأها الكاشف المحلي: تُحفظ للنسخة وتُعلَّم للرفع وتُنشر إشارةً. لا تقليم صامت: كان سقف 1500
 * حدث يمحو الأقدم، و`slice(-500)` يسقط إشارات تراكمت والجهاز بلا شبكة.
 * أحداث التأسيس الأولي (`observedAdvance === false`) لا تُبث إشارات للأصحاب كأنها تحديثات حية جديدة.
 */
export async function recordLocalEvents(store, events) {
  if (!events?.length) return;
  const safe = events.map((e) => sanitizeSafeEvent(e)).filter(Boolean);
  if (!safe.length) return;
  const have = (await store.getMeta(BACKUP_KEY)) ?? [];
  const byId = new Map(have.map((e) => [e.id, e]));
  for (const e of safe) byId.set(e.id, compact(e));
  await store.setMeta(BACKUP_KEY, [...byId.values()].sort((a, b) => b.at - a.at));
  const pending = new Set((await store.getMeta(PENDING_KEY)) ?? []);
  for (const e of safe) pending.add(e.id);
  await store.setMeta(PENDING_KEY, [...pending]);
  // بث إشارات الأصحاب للأحداث المرصودة الحقيقية فقط — ممنوع بث أحداث التأسيس/الاستلحاق كأنها فصول نزلت الآن
  const liveAdvance = safe.filter((e) => e.observedAdvance !== false);
  if (!liveAdvance.length) return;
  const queue = (await store.getMeta('signals.outbox')) ?? [];
  const fresh = liveAdvance.map((e) => ({ eventId: e.id, work: e.work, section: e.section, kind: e.kind, season: e.season ?? null, number: e.number, title: e.title, sourceId: e.sources?.[0]?.s, at: e.at })).filter((s) => s.sourceId);
  const outbox = new Map([...queue, ...fresh].map((s) => [signalKey(s), s]));
  await store.setMeta('signals.outbox', [...outbox.values()]);
}

/**
 * يرفع الجديد وحده (100 حدث في الطلب) وينشر الإشارات المنتظرة. يرجع ما تم. ما لم يُرفع يبقى للمرة التالية، ورد
 * «quota» من الخادم يُرجَع صريحًا ولا يُقلَّم شيء.
 */
export async function pushThreads(store, send) {
  const out = { backup: false, events: 0, signals: 0, quota: false };
  const events = (await store.getMeta(BACKUP_KEY)) ?? [];
  let pending = (await store.getMeta(PENDING_KEY)) ?? null;
  // جهاز رفع النسخة كاملة بإصدار سابق: ما عنده كله يُعلَّم مرة، والخادم يدمج بالمعرّف (التكرار لا يضر)
  if (pending == null) { pending = events.map((e) => e.id); await store.setMeta(PENDING_KEY, pending); }
  const byId = new Map(events.map((e) => [e.id, e]));
  const todo = pending.filter((id) => byId.has(id));
  let sent = 0;
  for (let i = 0; i < todo.length; i += UPLOAD_BATCH) {
    const ids = todo.slice(i, i + UPLOAD_BATCH);
    const res = await send('/v1/latest/backup/events', { method: 'POST', body: { events: ids.map((id) => byId.get(id)) } });
    if (res?.status === 409) { out.quota = true; break; }
    if (res?.status !== 200) break;
    sent += ids.length;
    const left = new Set((await store.getMeta(PENDING_KEY)) ?? []);
    for (const id of ids) left.delete(id);
    await store.setMeta(PENDING_KEY, [...left]);
  }
  out.events = sent;
  out.backup = sent === todo.length;
  const outbox = (await store.getMeta('signals.outbox')) ?? [];
  for (let i = 0; i < outbox.length; i += 100) {
    const batch = outbox.slice(i, i + 100);
    const res = await send('/v1/latest/signals', { method: 'POST', body: { signals: batch } });
    if (res?.status !== 200) break;
    out.signals += batch.length;
    // ما وصل يُحذف بمفتاحه: إشارة أُضيفت أثناء الرفع لا تضيع
    const done = new Set(batch.map(signalKey));
    await store.setMeta('signals.outbox', ((await store.getMeta('signals.outbox')) ?? []).filter((s) => !done.has(signalKey(s))));
  }
  return out;
}

/**
 * يستعيد نسخة الحساب مرة لكل تثبيت (بعد الهجرة)، صفحة صفحة حتى آخرها: ما رفعته كل أجهزة الحساب مدموجًا بالمعرّف،
 * والصف القديم معه. مثبّتة ولا تغيّر وقت حدث موجود، وتمر ببوابة SAFE الإلزامية قبل الحفظ.
 */
export async function restoreBackup(store, send, { allow = null, onEvents = null } = {}) {
  if (await store.getMeta(RESTORED_KEY)) return { restored: 0, skipped: true };
  const all = new Map();
  let after = '';
  for (let page = 0; page < 200; page++) {
    const res = await send(`/v1/latest/backup${after ? `?after=${encodeURIComponent(after)}` : ''}`);
    if (res?.status !== 200) return { restored: 0, ok: false };
    for (const raw of Array.isArray(res.body?.payload?.events) ? res.body.payload.events : []) {
      if (!raw?.id) continue;
      const e = sanitizeSafeEvent(raw);
      if (!e) continue;
      if (typeof allow === 'function' && !allow(e)) continue;
      all.set(e.id, e);
    }
    if (!res.body?.next) break;
    after = res.body.next;
  }
  // جهاز كشف أحداثًا بإصدار قبل الرفع التفاضلي: ما ليس عند الخادم يُعلَّم للرفع (كان يُعلَّم «لا شيء» فلا يُرفع أبدًا)
  const unsent = ((await store.getMeta(BACKUP_KEY)) ?? []).map((e) => e.id).filter((id) => !all.has(id));
  const events = [...all.values()];
  if (events.length) {
    await store.putEvents(events, { pinned: true, origin: 'backup' });
    await raiseMarks(store, events);
    if (typeof onEvents === 'function') {
      try { await onEvents(events); } catch {}
    }
  }
  // ما استُعيد يبقى في النسخة، ولا يُرفع من جديد (موجود عند الخادم)
  if (events.length) {
    const mine = (await store.getMeta(BACKUP_KEY)) ?? [];
    const merged = new Map([...events.map((e) => [e.id, e]), ...mine.map((e) => [e.id, e])]);
    await store.setMeta(BACKUP_KEY, [...merged.values()].sort((a, b) => b.at - a.at));
  }
  if ((await store.getMeta(PENDING_KEY)) == null) await store.setMeta(PENDING_KEY, unsent);
  await store.setMeta(RESTORED_KEY, { at: Date.now(), count: events.length });
  return { restored: events.length, ok: true };
}

// v2 uses a server-write checkpoint; never reuse the old publication-date cursor.
const BACKUP_SYNC_CURSOR_KEY = 'backup.sync.after.v2';
/**
 * مزامنة تفاضلية لنسخة الحساب بين أجهزة الحساب نفسه (مثل Debug وStable على نفس الخادم):
 * `restoreBackup` يعمل مرة واحدة عند التثبيت، أما `syncBackup` فيجلب الأحداث الجديدة التي رفعها جهاز آخر
 * (حتى أحداث التأسيس/الاستلحاق التي لا تُبث كإشارات أصدقاء) دون إعادة سحب التاريخ كله.
 */
export async function syncBackup(store, send, { allow = null, onEvents = null } = {}) {
  if (!send) return { synced: 0, ok: false };
  let after = String((await store.getMeta(BACKUP_SYNC_CURSOR_KEY)) ?? '');
  const added = new Map();
  let lastCursor = after;
  for (let page = 0; page < 5; page++) {
    const res = await send(`/v1/latest/backup?delta=1${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if (res?.status !== 200) return { synced: 0, ok: false };
    // Older personal servers do not support write-order checkpoints. Never persist an unsafe event-time cursor.
    if (typeof res.body?.checkpoint !== 'string') return { synced: 0, ok: false, needsServerUpdate: true };
    const list = Array.isArray(res.body?.payload?.events) ? res.body.payload.events : [];
    for (const raw of list) {
      if (!raw?.id) continue;
      const e = sanitizeSafeEvent(raw);
      if (!e) continue;
      if (typeof allow === 'function' && !allow(e)) continue;
      added.set(e.id, e);
    }
    lastCursor = res.body.checkpoint;
    if (!res.body.next) break;
    if (res.body.next !== lastCursor || lastCursor === after) return { synced: 0, ok: false };
    after = lastCursor;
  }
  const events = [...added.values()];
  if (events.length) {
    await store.putEvents(events, { pinned: true, origin: 'backup' });
    await raiseMarks(store, events);
    if (typeof onEvents === 'function') {
      try { await onEvents(events); } catch {}
    }
  }
  if (lastCursor && lastCursor !== (await store.getMeta(BACKUP_SYNC_CURSOR_KEY))) {
    await store.setMeta(BACKUP_SYNC_CURSOR_KEY, lastCursor);
  }
  return { synced: events.length, ok: true };
}

/**
 * يسحب إشارات الأصحاب الجديدة. تُقبل كلها ما دامت تمر على `allow(section, sourceId, title)` وبوابة SAFE، مثبتًا
 * كان مصدرها أو لا. ما يُقبل يصير حدثًا ويُعلَّم «طازجًا» فيتخطاه الكاشف إن كان المصدر مثبتًا هنا.
 */
export async function pullSignals(store, send, { allow = () => true, now = Date.now(), onEvents = null } = {}) {
  let after = (await store.getMeta('signals.after')) ?? 0, accepted = 0, rejected = 0;
  const delivered = [];
  for (let round = 0; round < 10; round++) {
    const res = await send(`/v1/latest/signals?after=${after}`);
    if (res?.status !== 200 || !Array.isArray(res.body?.signals)) break;
    const list = res.body.signals;
    const VALID_SECTIONS = new Set(['manga', 'anime', 'cinema']);
    const VALID_KINDS = new Set(['chapter', 'episode', 'movie']);
    const ok = list.filter((s) =>
      s && typeof s === 'object'
      && typeof s.eventId === 'string' && s.eventId.trim().length > 0
      && typeof s.work === 'string' && s.work.trim().length > 0
      && typeof s.title === 'string' && s.title.trim().length > 0
      && typeof s.sourceId === 'string' && s.sourceId.trim().length > 0
      && VALID_SECTIONS.has(s.section)
      && VALID_KINDS.has(s.kind)
      && (s.kind === 'movie' || (typeof s.number === 'number' && Number.isFinite(s.number) && s.number >= 0))
      && !adultTitle(s.title)
      && !isBlockedKey(s.work)
      && !adultSource({ id: s.sourceId })
      && allow(s.section, s.sourceId, s.title),
    );
    rejected += list.length - ok.length;
    if (ok.length) {
      const events = ok.map((s) => {
        const at = Math.min(Number(s.at) || now, now);
        return sanitizeSafeEvent({
          id: s.eventId.trim(),
          work: s.work.trim(),
          section: s.section,
          kind: s.kind,
          season: Number.isInteger(s.season) ? s.season : null,
          number: s.kind === 'movie' ? 0 : s.number,
          title: s.title.trim(),
          at,
          publishedAt: at,
          firstSeenAt: now,
          observedAdvance: true,
          sources: [{ s: s.sourceId.trim() }],
        });
      }).filter(Boolean);
      rejected += ok.length - events.length;
      if (events.length) {
        await store.putEvents(events, { pinned: true, origin: 'friend' });
        await raiseMarks(store, events);
        const fresh = (await store.getMeta('friend.fresh')) ?? {};
        for (const e of events) fresh[`${e.sources[0].s}\u0000${e.work}`] = now;
        for (const k of Object.keys(fresh)) if (now - fresh[k] > FRIEND_FRESH_MS) delete fresh[k];
        await store.setMeta('friend.fresh', fresh);
        accepted += events.length;
        delivered.push(...events);
      }
    }
    after = res.body.next ?? after;
    await store.setMeta('signals.after', after);
    if (list.length < 200) break;
  }
  if (delivered.length && typeof onEvents === 'function') {
    try { await onEvents(delivered); } catch {}
  }
  return { accepted, rejected };
}

/** للكاشف: هل وصلت إشارة صديق حديثة لهذا العمل من هذا المصدر؟ (فلا يُطلب فصله) */
export async function friendFresh(store, sourceId, work, now = Date.now()) {
  const fresh = (await store.getMeta('friend.fresh')) ?? {};
  const at = fresh[`${sourceId}\u0000${work}`];
  return Number.isFinite(at) && now - at <= FRIEND_FRESH_MS;
}
