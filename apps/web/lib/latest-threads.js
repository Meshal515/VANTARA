/**
 * الخيطان الرفيعان لآخر التحديثات المحلي (خطة 27 نوفمبر، المرحلة 7). الخادم لا يكشف ولا يقرر:
 *
 * 1. **السجل المشترك:** ما يكشفه جهاز يصل كل أعضاء الخادم. يُسحب من الأحدث للأقدم، فأول رد بعد غياب أي مدة يحمل ما
 *    نزل الآن، ثم تُملأ الفجوة في الخلفية من حيث وقفت. **كل حدث يصل يُحفظ هنا** ولو كان مصدره غير مثبت أو مجهول
 *    التصنيف؛ ما يُعرض تقرره الشاشة بسياسة هذا الجهاز (`shownHere`)، فلا يضيع حدث لأن مصدره ثُبّت لاحقًا. محتوى الكبار
 *    وحده لا يُحفظ.
 * 2. **نسخة الحساب:** ما كشفه هذا الجهاز بنفسه يُرفع حدثًا حدثًا بلا روابط (الجديد فقط)، والخادم يدمج أجهزة الحساب
 *    بالمعرّف ولا يستبدل، وتُستعاد في تثبيت جديد من الأحدث للأقدم.
 *
 * وقت الحدث هو وقته الأصلي في كل الطرق. كل قراءة ثم كتابة لقائمة محفوظة تمر بطابور المخزن (`serial`).
 */
import { raiseMarks } from './latest-migrate.js';
import { adultSource, adultTitle, isBlockedKey } from './adult-filter.js';
import { BLOCKED, MIXED, isLatestSafeSource, tierOf } from './source-policy.js';

/** إصدارات سابقة: النسخة كلها في صف واحد يُعاد كتابته مع كل كشف، ومعرّفات ما لم يُرفع منها. تُقرأ مرة لنقل الباقي. */
const OLD_BACKUP_KEY = 'backup.events';
const OLD_PENDING_KEY = 'backup.pending';
/** ما كشفه هذا الجهاز ولم يُرفع بعد، بنصه. ما رُفع لا يُحفظ هنا: هو في الخط الزمني نفسه وعند الخادم. */
const QUEUE_KEY = 'backup.queue.v2';
const QUOTA_KEY = 'backup.quotaAt';
const QUOTA_RETRY_MS = 24 * 3_600_000;
/** v3: كانت أحداث النسخة لمصدر مجهول التصنيف تُرمى ويعبرها المؤشر؛ كل جهاز يستعيد مرة أخرى فيلحقها. */
const RESTORED_KEY = 'backup.restored.v3';
const RESTORE_STATE_KEY = 'backup.restore.state';
// v2 uses a server-write checkpoint; never reuse the old publication-date cursor.
const BACKUP_SYNC_CURSOR_KEY = 'backup.sync.after.v2';
const OUTBOX_KEY = 'signals.outbox';
/** السجل المشترك: `{ top, gaps: [{ after, before, all }] }`. غيابه يعني سحب المتاح كله مرة. */
const SHARED_KEY = 'signals.shared';
const OLD_AFTER_KEY = 'signals.after';
const FRESH_KEY = 'friend.fresh';
const UPLOAD_BATCH = 100;
/** صفحات الفجوة في السحب الواحد (500 صف للصفحة)؛ الباقي يكمل في السحب التالي. */
const GAP_PAGES = 20;
export const FRIEND_FRESH_MS = 2 * 3_600_000;

const SECTIONS = new Set(['manga', 'anime', 'cinema']);
const KINDS = new Set(['chapter', 'episode', 'movie']);

const chains = new WeakMap();
function serial(store, run) {
  const next = (chains.get(store) ?? Promise.resolve()).then(run, run);
  chains.set(store, next.catch(() => {}));
  return next;
}

/**
 * قائمة انتظار محفوظة على أجزاء: الكشف يكتب الجزء الأخير وحده (`segment` عنصر على الأكثر). خادم مهجور أو حصة ممتلئة
 * يُراكم آلاف الأحداث، وكان كل كشف يعيد كتابتها كلها عبر الجسر.
 */
function waitingList(base, keyOf, { segment, merge = (_old, next) => next }) {
  const FULL = `${base}.full`;
  const names = async (store) => [...((await store.getMeta(FULL)) ?? []), base];
  return {
    async add(store, items) {
      let last = (await store.getMeta(base)) ?? [];
      if (last.length >= segment) {
        const full = (await store.getMeta(FULL)) ?? [];
        const name = `${base}.${(Number(full.at(-1)?.slice(base.length + 1)) || 0) + 1}`;
        // الاسم قبل الجزء، والجزء قبل تفريغ الأخير: قطع في المنتصف يكرر ولا يُضيع
        await store.setMeta(FULL, [...full, name]);
        await store.setMeta(name, last);
        last = [];
      }
      const next = new Map(last.map((x) => [keyOf(x), x]));
      for (const x of items) next.set(keyOf(x), merge(next.get(keyOf(x)), x));
      await store.setMeta(base, [...next.values()]);
    },
    /** يرسل دفعات من الأقدم. `send(batch)` يرجع false ليتوقف. ما أُضيف أو تغيّر أثناء الإرسال يبقى. */
    async drain(store, send) {
      for (const name of await serial(store, () => names(store))) {
        const items = (await store.getMeta(name)) ?? [];
        for (let i = 0; i < items.length; i += UPLOAD_BATCH) {
          const batch = items.slice(i, i + UPLOAD_BATCH);
          if (await send(batch) === false) return false;
          const sent = new Map(batch.map((x) => [keyOf(x), JSON.stringify(x)]));
          await serial(store, async () => {
            // الجزء الأخير قد يكون نُقل إلى جزء ممتلئ أثناء الإرسال
            for (const at of name === base ? await names(store) : [name]) {
              const now = (await store.getMeta(at)) ?? [];
              const left = now.filter((x) => sent.get(keyOf(x)) !== JSON.stringify(x));
              if (left.length === now.length) continue;
              await store.setMeta(at, left.length || at === base ? left : null);
              if (!left.length && at !== base) await store.setMeta(FULL, ((await store.getMeta(FULL)) ?? []).filter((n) => n !== at));
            }
          });
        }
      }
      return true;
    },
    async clear(store) {
      for (const name of await names(store)) if ((await store.getMeta(name))?.length) await store.setMeta(name, name === base ? [] : null);
      if ((await store.getMeta(FULL))?.length) await store.setMeta(FULL, []);
    },
  };
}

/** حدث بلا روابط ولا ما لا يلزم: الهوية والوحدة والوقت ومعرّفات المصادر فقط. */
const compact = (e) => ({ id: e.id, work: e.work, section: e.section, kind: e.kind, season: e.season ?? null, number: e.number ?? null, title: e.title, at: e.at, publishedAt: e.publishedAt ?? null, firstSeenAt: e.firstSeenAt ?? e.at, sources: (e.sources ?? []).map((s) => ({ s: s.s })) });
const signalKey = (s) => `${s.eventId}\u0000${s.sourceId}`;
function mergeCompact(old, next) {
  if (!old) return next;
  const sources = [...new Map([...old.sources, ...next.sources].map((s) => [s.s, s])).values()];
  return { ...old, ...next, at: Math.min(old.at, next.at), firstSeenAt: Math.min(old.firstSeenAt, next.firstSeenAt), publishedAt: old.publishedAt && next.publishedAt ? Math.min(old.publishedAt, next.publishedAt) : old.publishedAt ?? next.publishedAt, sources };
}

const backupQueue = waitingList(QUEUE_KEY, (e) => e.id, { segment: 500, merge: mergeCompact });
const outboxQueue = waitingList(OUTBOX_KEY, signalKey, { segment: 1000 });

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

/** ما وصل من الخادم: يُحفظ كما هو إلا محتوى الكبار (عنوانًا أو عملًا أو مصدرًا). */
function storable(e) {
  if (!e || typeof e !== 'object' || !e.id || adultTitle(e.title) || isBlockedKey(e.work)) return null;
  const sources = Array.isArray(e.sources) ? e.sources.filter((x) => x?.s && !adultSource({ id: x.s })) : [];
  return e.sources?.length && !sources.length ? null : { ...e, sources };
}

/** هل يعرض هذا الجهاز الحدث؟ المانجا لمصدر SAFE معروف هنا (عربي، أو إنجليزي)؛ الأنمي والسينما هويتهما رسمية. */
export function shownHere(e) {
  if (e?.section !== 'manga') return Boolean(e);
  return !adultTitle(e.title) && !isBlockedKey(e.work) && (e.sources ?? []).some((x) => isLatestSafeSource(x?.s) && !adultSource({ id: x.s }));
}

/** ما يملأ الشاشة من كل قسم، وحجم الدفعة بعده: كتابة قصيرة تترك للقراءة دورًا بين دفعة وأخرى. */
const SCREENFUL = 20;
const WRITE_BATCH = 100;

/**
 * يحفظ دفعة وصلت: أحدث ما يملأ الشاشة أولًا ثم تُبلَّغ، ثم الباقي على دفعات، ثم خطوط الأساس. كتابة 500 حدث عبر جسر
 * أندرويد ثوانٍ، وكانت الشاشة تنتظرها كلها. المستدعي يقدّم مؤشره بعد انتهاء هذه الدالة وحدها، فقطع في المنتصف يعيد
 * الصفحة ولا يُنقصها. `visible` (في التطبيق `shownHere`): حدث لا يُعرض هنا لا يرفع خط العمل، وإلا حجب فصل 110
 * الإنجليزي المخفي فصل 101 العربي حين يكشفه محرك هذا الجهاز.
 */
async function keep(store, events, origin, { onEvents = null, visible = () => true }) {
  if (!events.length) return;
  const tell = async (list) => { if (typeof onEvents === 'function' && list.length) { try { await onEvents(list); } catch { /* مستمع معطوب لا يوقف الحفظ */ } } };
  const room = new Map();
  const screen = new Set([...events].sort((x, y) => y.at - x.at).filter((e) => {
    const taken = room.get(e.section) ?? 0;
    if (taken >= SCREENFUL || !visible(e)) return false;
    room.set(e.section, taken + 1);
    return true;
  }));
  const first = events.filter((e) => screen.has(e)), rest = events.filter((e) => !screen.has(e));
  if (first.length) {
    const saving = store.putEvents(first, { pinned: true, origin });
    saving.catch(() => {});
    if (store.readsOwnWrites) await tell(first); // المخزن يقرؤها من الآن: الشاشة لا تنتظر الجسر
    const saved = await saving;
    if (!store.readsOwnWrites || saved?.updated) await tell(first); // محفوظ من قبل بوقت أقدم أو بمصدر آخر: الدمج قرار المخزن
  }
  for (let i = 0; i < rest.length; i += WRITE_BATCH) await store.putEvents(rest.slice(i, i + WRITE_BATCH), { pinned: true, origin });
  await tell(rest);
  await raiseMarks(store, events.filter(visible));
}

/** ما بقي من إصدار سابق (معرّفات في قائمة، والنص في النسخة الكاملة) يُنقل مرة إلى الطابور الجديد. */
async function adoptOldQueue(store, atServer = null) {
  const ids = await store.getMeta(OLD_PENDING_KEY);
  if (Array.isArray(ids) && !ids.length) return;
  const old = (await store.getMeta(OLD_BACKUP_KEY)) ?? [];
  const wanted = ids ? new Set(ids) : null;
  const left = old.filter((e) => e?.id && (wanted ? wanted.has(e.id) : !atServer?.has(e.id)));
  if (left.length) await backupQueue.add(store, left.map(compact));
  await store.setMeta(OLD_PENDING_KEY, []);
}

/**
 * يُنادى بالأحداث التي أنشأها الكاشف المحلي: تُنتظر للرفع وتُنشر إشارةً، ولا يسقط منها شيء مهما طال الانقطاع.
 * أحداث التأسيس الأولي (`observedAdvance === false`) لا تُبث إشارات للأصحاب كأنها تحديثات حية جديدة.
 */
export async function recordLocalEvents(store, events) {
  const safe = (events ?? []).map((e) => sanitizeSafeEvent(e)).filter(Boolean);
  if (!safe.length) return;
  await serial(store, async () => {
    await backupQueue.add(store, safe.map(compact));
    // بث إشارات الأصحاب للأحداث المرصودة الحقيقية فقط — ممنوع بث أحداث التأسيس/الاستلحاق كأنها فصول نزلت الآن
    const fresh = safe.filter((e) => e.observedAdvance !== false).flatMap((e) => (e.sources ?? []).map((x) => ({
      eventId: e.id, work: e.work, section: e.section, kind: e.kind, season: e.season ?? null, number: e.number, title: e.title, sourceId: x.s, at: e.at, ...(e.publishedAt ? { dated: true } : {}),
    }))).filter((x) => x.sourceId);
    if (!fresh.length) return;
    await outboxQueue.add(store, fresh);
  });
}

/** حساب بلا خادم لا يرفع شيئًا، وأحداثه في الخط الزمني نفسه: قوائم الانتظار التي راكمها إصدار سابق تُفرَّغ. */
export async function forgetUnsent(store) {
  await serial(store, async () => {
    await outboxQueue.clear(store);
    await backupQueue.clear(store);
    if ((await store.getMeta(OLD_PENDING_KEY))?.length !== 0) await store.setMeta(OLD_PENDING_KEY, []);
    if ((await store.getMeta(OLD_BACKUP_KEY))?.length) await store.setMeta(OLD_BACKUP_KEY, []);
  });
}

/**
 * يرفع الجديد وحده (100 حدث في الطلب) وينشر الإشارات المنتظرة. يرجع ما تم. ما لم يُرفع يبقى للمرة التالية، ورد
 * «quota» من الخادم يُرجَع صريحًا ولا يُقلَّم شيء (ويُعاد السؤال بعد يوم لا مع كل دورة؛ السجل المشترك يحمل الحدث).
 */
export async function pushThreads(store, send) {
  const out = { backup: false, events: 0, signals: 0, quota: false };
  // الإشارات أولًا: هي ما ينتظره الأعضاء، وقد يُغلق التطبيق في أي لحظة
  await outboxQueue.drain(store, async (signals) => {
    const res = await send('/v1/latest/signals', { method: 'POST', body: { v: 2, signals } });
    if (res?.status !== 200) return false;
    out.signals += signals.length;
    return true;
  });
  await serial(store, () => adoptOldQueue(store));
  if (Date.now() - Number((await store.getMeta(QUOTA_KEY)) ?? 0) < QUOTA_RETRY_MS) { out.quota = true; return out; }
  out.backup = await backupQueue.drain(store, async (events) => {
    const res = await send('/v1/latest/backup/events', { method: 'POST', body: { events } });
    if (res?.status === 409) { out.quota = true; await store.setMeta(QUOTA_KEY, Date.now()); }
    if (res?.status !== 200) return false;
    out.events += events.length;
    return true;
  });
  return out;
}

const backupEvents = (body, allow) => (Array.isArray(body?.payload?.events) ? body.payload.events : []).map(storable).filter((e) => e && (typeof allow !== 'function' || allow(e)));

/**
 * يستعيد نسخة الحساب مرة لكل تثبيت، من الأحدث للأقدم: الصفحة الأولى تظهر فورًا والباقي يلحق، وانقطاع يكمل من حيث وقف.
 * مثبّتة ولا تغيّر وقت حدث موجود. خادم أقدم لا يعرف الترتيب: من الأقدم كما كان.
 */
export async function restoreBackup(store, send, { allow = null, onEvents = null, visible } = {}) {
  if (await store.getMeta(RESTORED_KEY)) return { restored: 0, skipped: true };
  const state = (await store.getMeta(RESTORE_STATE_KEY)) ?? { before: '', checkpoint: null, count: 0 };
  const atServer = new Set();
  let after = '', restored = 0, newest = null;
  for (let page = 0; page < 400; page++) {
    const path = newest === false ? `/v1/latest/backup${after ? `?after=${encodeURIComponent(after)}` : ''}`
      : `/v1/latest/backup?order=new${state.before ? `&before=${encodeURIComponent(state.before)}` : ''}`;
    const res = await send(path);
    if (res?.status !== 200) return { restored, ok: false };
    newest ??= res.body?.order === 'new';
    const events = backupEvents(res.body, allow);
    for (const e of events) atServer.add(e.id);
    await keep(store, events, 'backup', { onEvents, visible });
    restored += events.length;
    if (newest) state.checkpoint ??= res.body.checkpoint ?? null;
    if (!res.body?.next) break;
    if (newest) { state.before = res.body.next; state.count = restored; await store.setMeta(RESTORE_STATE_KEY, state); } else after = res.body.next;
  }
  // جهاز كشف أحداثًا بإصدار قبل الرفع التفاضلي: ما ليس عند الخادم يُرفع
  await serial(store, () => adoptOldQueue(store, atServer));
  // المزامنة التفاضلية تكمل من لحظة بدء الاستعادة: لا تُنزّل النسخة نفسها مرتين
  if (state.checkpoint && !(await store.getMeta(BACKUP_SYNC_CURSOR_KEY))) await store.setMeta(BACKUP_SYNC_CURSOR_KEY, state.checkpoint);
  await store.setMeta(RESTORED_KEY, { at: Date.now(), count: restored });
  return { restored, ok: true };
}

/** ما رفعته بقية أجهزة الحساب منذ آخر سحب (حتى أحداث التأسيس التي لا تُبث للأصدقاء)، دون إعادة سحب التاريخ كله. */
export async function syncBackup(store, send, { allow = null, onEvents = null, visible } = {}) {
  if (!send) return { synced: 0, ok: false };
  let after = String((await store.getMeta(BACKUP_SYNC_CURSOR_KEY)) ?? ''), synced = 0;
  for (let page = 0; page < 5; page++) {
    const res = await send(`/v1/latest/backup?delta=1${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if (res?.status !== 200) return { synced, ok: false };
    // Older personal servers do not support write-order checkpoints. Never persist an unsafe event-time cursor.
    if (typeof res.body?.checkpoint !== 'string') return { synced, ok: false, needsServerUpdate: true };
    const { checkpoint, next } = res.body;
    if (next && (next !== checkpoint || checkpoint === after)) return { synced, ok: false };
    const events = backupEvents(res.body, allow);
    await keep(store, events, 'backup', { onEvents, visible });
    synced += events.length;
    if (checkpoint && checkpoint !== after) await store.setMeta(BACKUP_SYNC_CURSOR_KEY, checkpoint);
    if (!next) break;
    after = checkpoint;
  }
  return { synced, ok: true };
}

/** صف من السجل المشترك (بأي من العقدين) إلى حدث، أو null إن كان ناقصًا. `dated: false` وقت رصد لا تاريخ نشر. */
function friendEvent(x, now) {
  const id = String(x?.id ?? x?.eventId ?? '').trim(), work = String(x?.work ?? '').trim(), title = String(x?.title ?? '').trim();
  const sources = (Array.isArray(x?.sources) ? x.sources : [x?.sourceId]).filter((s) => typeof s === 'string' && s.trim()).map((s) => ({ s: s.trim() }));
  if (!id || !work || !title || !sources.length || !SECTIONS.has(x.section) || !KINDS.has(x.kind)) return null;
  if (x.kind !== 'movie' && !(typeof x.number === 'number' && Number.isFinite(x.number) && x.number >= 0)) return null;
  const at = Math.min(Number(x.at) || now, now);
  return {
    id, work, section: x.section, kind: x.kind, season: Number.isInteger(x.season) ? x.season : null, number: x.kind === 'movie' ? 0 : x.number,
    title, at, publishedAt: x.dated === false ? null : at, firstSeenAt: now, observedAdvance: true, sources,
  };
}

const freshCopies = new WeakMap();
async function readFresh(store) {
  if (!freshCopies.has(store)) freshCopies.set(store, (await store.getMeta(FRESH_KEY)) ?? {});
  return freshCopies.get(store);
}
async function noteFresh(store, events, now) {
  const recent = events.filter((e) => now - e.at <= FRIEND_FRESH_MS);
  if (!recent.length) return;
  const fresh = { ...(await readFresh(store)) };
  // بوقت الحدث لا وقت وصوله: خبر عمره أيام وصل الآن لا يؤخر فحص فصل نزل بعده
  for (const e of recent) for (const x of e.sources) fresh[`${x.s}\u0000${e.work}`] = Math.max(e.at, fresh[`${x.s}\u0000${e.work}`] ?? 0);
  for (const k of Object.keys(fresh)) if (now - fresh[k] > FRIEND_FRESH_MS) delete fresh[k];
  freshCopies.set(store, fresh);
  await store.setMeta(FRESH_KEY, fresh);
}

/**
 * آخر رقم وصل من السجل المشترك، نسخة تُقرأ فورًا. قاعدة الجهاز وحدها المرجع: هذه تُطلق الطلب قبل أن ترد، وتُقارن بها حين ترد.
 * `read` ← رقم، أو `null` لحساب بلا نسخة، أو `undefined` حين لا يعمل التخزين.
 */
export function topHint(account, storage = globalThis.localStorage) {
  const key = `vantara.latest.top.v1:${account}`;
  return {
    read() { try { const v = storage.getItem(key); return v == null ? null : Number.isSafeInteger(Number(v)) ? Number(v) : null; } catch { return undefined; } },
    write(top) { try { storage.setItem(key, String(top)); } catch { /* ممتلئ أو ممنوع: يبقى المرجع قاعدة الجهاز */ } },
  };
}

/**
 * يسحب ما كشفه الأعضاء من الأحدث للأقدم. الصفحة الأولى تُحفظ وتُبلَّغ الشاشة بها قبل طلب الثانية، وما بينها وبين آخر ما
 * عندنا فجوة محفوظة تُكمل الآن أو في السحب التالي أو بعد إعادة التشغيل. كل ما يصل يُحفظ (انظر أول الملف).
 */
export async function pullSignals(store, send, { allow = () => true, now = Date.now(), onEvents = null, visible, hint = null } = {}) {
  let accepted = 0, rejected = 0;
  const take = async (list) => {
    const events = list.map((x) => storable(friendEvent(x, now))).filter((e) => e && e.sources.some((x) => allow(e.section, x.s, e.title)));
    accepted += events.length; rejected += list.length - events.length;
    await keep(store, events, 'friend', { onEvents, visible });
    await noteFresh(store, events, now);
  };
  const done = (ok = true) => ({ accepted, rejected, ...(ok ? {} : { ok: false }) });
  const ask = ({ after = 0, before = 0, all = false }) => send(`/v1/latest/signals?v=2${all ? '&all=1' : ''}${before ? `&before=${before}` : ''}&after=${after}`);
  // كان الطلب ينتظر قراءة القاعدة، 140 إلى 650ms من كل فتحة على المحاكي (31 ديسمبر 2026). الآن ينطلقان معًا، ورد طُلب برقم
  // غير الذي في القاعدة يُرمى ويُطلب من جديد: لا يُحفظ إلا ما يكمل ما عندنا
  const guess = hint?.read(), early = guess === undefined ? null : ask({ after: guess ?? 0, all: guess === null });
  early?.catch(() => {});
  const saved = await store.getMeta(SHARED_KEY);
  let state = saved ?? { top: 0, gaps: [] };
  let head = { after: state.top, all: !saved };
  let res = await (early && guess === (saved ? saved.top : null) ? early : ask(head));
  if (res?.status === 200 && res.body?.v === 2 && res.body.reset) { state = { top: 0, gaps: [] }; head = { after: 0, all: true }; res = await ask(head); }
  if (res?.status !== 200) return done(false);
  if (res.body?.v !== 2) return (await pullOldServer(store, send, res, take, head.after)) ? done() : done(false);
  await take(res.body.events ?? []);
  state = { top: Math.max(state.top, Number(res.body.newest) || 0), gaps: [...(res.body.more ? [{ ...head, before: res.body.oldest }] : []), ...state.gaps] };
  await store.setMeta(SHARED_KEY, state);
  hint?.write(state.top);
  for (let page = 0; page < GAP_PAGES && state.gaps.length; page++) {
    const [gap, ...rest] = state.gaps;
    res = await ask(gap);
    if (res?.status !== 200 || res.body?.v !== 2) return done(false);
    await take(res.body.events ?? []);
    state = { ...state, gaps: res.body.more ? [{ ...gap, before: res.body.oldest }, ...rest] : rest };
    await store.setMeta(SHARED_KEY, state);
  }
  return done();
}

/** خادم لم يُحدَّث بعد: من الأقدم، 200 في الرد. `first` رد الطلب الأول، يُستعمل إن كان من الموضع نفسه. */
async function pullOldServer(store, send, first, take, firstAfter) {
  let after = Number(await store.getMeta(OLD_AFTER_KEY)) || 0;
  for (let round = 0; round < 10; round++) {
    const res = round === 0 && after === firstAfter ? first : await send(`/v1/latest/signals?after=${after}`);
    if (res?.status !== 200 || !Array.isArray(res.body?.signals)) return false;
    await take(res.body.signals);
    after = res.body.next ?? after;
    await store.setMeta(OLD_AFTER_KEY, after);
    if (res.body.signals.length < 200) break;
  }
  return true;
}

/** للكاشف: هل وصلت إشارة صديق حديثة لهذا العمل من هذا المصدر؟ (فلا يُطلب فصله) */
export async function friendFresh(store, sourceId, work, now = Date.now()) {
  const at = (await readFresh(store))[`${sourceId}\u0000${work}`];
  return Number.isFinite(at) && now - at <= FRIEND_FRESH_MS;
}
